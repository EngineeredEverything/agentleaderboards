"""Agentleaderboards router: pick a model per request, on your own machine.

    from alb_router import Router
    r = Router()                                   # downloads /api/v1/route/all.json, caches it
    label = r.classify("Fix this Traceback ...")  # free local "intuition": label + difficulty
    pick = r.choose(label=label.label, max_cost_per_call=0.02, min_quality=0.9,
                    in_tokens=1200, out_tokens=800)
    pick.model, pick.fallbacks, pick.reason

Nothing here calls a model or sends your prompt anywhere. The only network call
is a GET of the public ranking snapshot (with ETag caching), and you can pass a
local file instead. Standard library only; Python 3.9+.

Labels are a fixed list shared by the classifier, the API and (from January) the
Agentleaderboards Gauntlet, so a cheap classifier's output can be used directly
as the query. See LABELS.

Quality, as min_quality uses it, follows the site's own standing rules:
  * Text boards (Arena Elo): quality = 2 x the chance of beating the board
    leader head to head. 1.0 = even with the leader; 0.9 = wins 45% of votes.
  * Agent boards (Arena agent scores): there is no win chance, so quality is
    stated in tiers: 1.0 leader, 0.9 "near parity" (95% interval overlaps the
    leader's), 0.6 "budget tier" (measurably above the average model), 0 below.
Cost per successful task needs real pass rates; until the Gauntlet's first run
(January 2027) cost_per_success is None and the pick explains why.
"""
from __future__ import annotations

import json
import math
import os
import re
import time
import urllib.request
from dataclasses import asdict, dataclass, field
from pathlib import Path

__version__ = "0.1.0"
DEFAULT_BASE = "https://agentleaderboards.com"

# label -> (route board on the site, Gauntlet category or None, description)
LABELS = {
    "coding":        ("coding", "coding", "Write, fix, refactor or explain code"),
    "agentic":       ("agentic", "agent_tool_use", "Multi-step work with tools, function calls, browsing, shell"),
    "math":          ("math", "reasoning", "Maths and quantitative problems"),
    "reasoning":     ("reasoning", "reasoning", "Hard logic, planning, puzzles, analysis"),
    "writing":       ("writing", None, "Professional writing, editing, translation"),
    "creative":      ("creative-writing", None, "Fiction, marketing copy, style"),
    "long_document": ("long-input", None, "Long inputs: summarise or answer over big documents"),
    "extraction":    ("instruction-following", "instruction_following", "Pull fields out, classify, follow a strict format"),
    "legal":         ("legal", None, "Contracts, law and compliance questions"),
    "medicine":      ("medicine", None, "Health and medical questions"),
    "chat":          ("general", None, "Everyday questions and conversation"),
}

DIFFICULTY_MIN_QUALITY = {"easy": 0.6, "medium": 0.9, "hard": 1.0}


# --------------------------------------------------------------------------- intuition
@dataclass
class Intuition:
    label: str
    difficulty: str          # easy | medium | hard
    confidence: float        # 0..1; below 0.6 the label falls back to "chat"
    signals: list = field(default_factory=list)
    est_tokens: int = 0


_SIG = [
    # (label, weight, regex, signal name)
    ("coding", 3, r"```|Traceback \(most recent call last\)|\bat [\w.$]+\([\w.]+:\d+\)|^\s*(def|class|import|from|function|const|let|var|public|#include)\b", "code or stack trace"),
    ("coding", 2, r"\b(python|javascript|typescript|rust|golang|java|c\+\+|sql|regex|bug|compile|refactor|unit tests?|pull request|stack ?trace|exception)\b", "programming words"),
    ("coding", 1, r"\.(py|js|ts|tsx|go|rs|java|rb|php|cs|cpp|sql|sh|yaml|json)\b", "file names"),
    ("agentic", 3, r"\b(use (the )?tools?|call (the )?(api|tool|function)|browse|search the web|run (this|the) command|execute|step[- ]by[- ]step plan and do)\b", "asks to act"),
    ("math", 3, r"\\frac|\\int|\\sum|\$[^$]+\$|\b(prove|integral|derivative|equation|matrix|probability|theorem|solve for)\b", "maths notation"),
    ("math", 1, r"(\d+\s*[-+*/^=]\s*\d+.*){2,}", "arithmetic"),
    ("reasoning", 2, r"\b(why|trade-?offs?|step by step|reason|logic puzzle|plan|analy[sz]e|compare|pros and cons|which is better)\b", "reasoning words"),
    ("writing", 2, r"\b(translate|translation|proofread|rewrite|edit (this|my)|email|cover letter|report|summary for)\b", "writing task"),
    ("creative", 3, r"\b(story|poem|lyrics|novel|fiction|slogan|tagline|ad copy|character|screenplay|joke)\b", "creative task"),
    ("extraction", 3, r"\b(extract|classify|categori[sz]e|label (each|these)|return (only )?(valid )?json|json schema|fill (in )?the fields|parse (this|these|the following) (into|as))\b", "strict format"),
    ("coding", 2, r"\b(pytest|jest|npm|pip install|test suite|failing tests?|linter|type errors?)\b", "dev tools"),
    ("agentic", 3, r"\b(use the \w+ tool|(edit|update|change) the files?|re-?run (it|them|the tests?)|until (it passes|green|the tests pass)|then (write|save|send|post|commit|upload) (it|them|the))\b", "multi-step actions"),
    ("extraction", 3, r"\b(pull (out )?(the )?[\w ]{0,40}\bfrom (this|the|these)|invoice number|receipts?|fill in the form)\b", "pull fields"),
    ("long_document", 3, r"\b(\d{2,4}[- ]page|(whole|entire) (book|document|report|transcript)|summari[sz]e (this|the) (book|document|report|transcript|paper|pdf))\b", "long document"),
    ("legal", 3, r"\b(contracts?|clauses?|lawsuit|statutes?|liabilit(y|ies)|nda|terms of service|legal advice|court|lease agreement)\b", "legal words"),
    ("medicine", 3, r"\b(symptoms?|diagnos\w*|dosage|medications?|clinical|patients?|side effects?|blood tests?)\b", "medical words"),
]
_HARD = r"\b(prove|optimi[sz]e|architecture|design a|edge cases|production|security|concurren|race condition|formal|rigorous|from scratch)\b"
_EASY = r"^(hi|hello|thanks|what is|what's|who is|define|translate this word)\b"


def classify(prompt: str = "", *, tools: list | None = None, system: str = "") -> Intuition:
    """Label a request with no model call. Rules only: about a millisecond.

    Signals follow what routers and Arena's own category tagging use: code and
    stack traces, tool schemas, maths notation, format demands, length.
    """
    text = f"{system}\n{prompt}" if system else (prompt or "")
    low = text.lower()
    est_tokens = max(1, len(text) // 4)
    scores = {k: 0.0 for k in LABELS}
    signals = []
    if tools:
        scores["agentic"] += 4
        signals.append("tool schemas attached")
    for label, w, rx, name in _SIG:
        if re.search(rx, text if label == "coding" else low, re.M | re.I):
            scores[label] += w
            signals.append(name)
    if est_tokens > 8000:
        scores["long_document"] += 5
        signals.append(f"long input (~{est_tokens} tokens)")
    best = max(scores, key=lambda k: scores[k])
    total = sum(scores.values())
    if total == 0:
        label, conf = "chat", 0.5
    else:
        conf = scores[best] / total
        conf = min(0.95, conf * min(1.0, scores[best] / 3))
        label = best if conf >= 0.6 or scores[best] >= 3 else "chat"
    hard = bool(re.search(_HARD, low)) or est_tokens > 4000 or label in ("agentic",) and est_tokens > 1500
    # Short prompts are only "easy" for light labels: a one-line "fix this bug" can still need a strong model.
    easy = label in ("chat", "extraction", "writing") and (
        (est_tokens < 60 and not re.search(_HARD, low)) or bool(re.search(_EASY, low.strip())))
    difficulty = "hard" if hard else "easy" if easy else "medium"
    return Intuition(label, difficulty, round(conf, 2), signals, est_tokens)


# --------------------------------------------------------------------------- choosing
@dataclass
class Choice:
    model: str | None
    fallbacks: list
    label: str
    board: str
    quality: float | None
    tier: str | None
    est_cost_per_call: float | None
    cost_per_success: float | None
    price: dict | None
    reason: str
    evidence: dict
    snapshot: dict

    def to_dict(self):
        return asdict(self)


def stale_snapshot(snap: dict, now: float | None = None) -> bool:
    """True when the rankings are over two days old (the site rebuilds daily, prices every 15 minutes)."""
    from datetime import datetime
    try:
        t = datetime.fromisoformat(str(snap.get("generated_at")).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return True
    return (now if now is not None else time.time()) - t > 48 * 3600


class Router:
    def __init__(self, base_url: str = DEFAULT_BASE, snapshot_path: str | None = None,
                 cache_dir: str | None = None, max_age_s: int = 6 * 3600, timeout: int = 15):
        self.base = base_url.rstrip("/")
        self.snapshot_path = snapshot_path
        self.cache_dir = Path(cache_dir or os.path.join(os.path.expanduser("~"), ".cache", "alb-router"))
        self.max_age = max_age_s
        self.timeout = timeout
        self._data = None
        self._loaded_at = 0.0
        self._sessions = {}

    # -- snapshot --------------------------------------------------------
    def snapshot(self) -> dict:
        # Reload after max_age so a long-running app keeps getting new prices.
        if self._data is None or (not self.snapshot_path and time.time() - self._loaded_at >= self.max_age):
            self._data = self._load()
            self._loaded_at = time.time()
        return self._data

    def _load(self) -> dict:
        if self.snapshot_path:
            return json.loads(Path(self.snapshot_path).read_text())
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        body, meta = self.cache_dir / "all.json", self.cache_dir / "all.meta.json"
        m = json.loads(meta.read_text()) if meta.exists() else {}
        fresh = body.exists() and time.time() - m.get("fetched", 0) < self.max_age
        if fresh:
            return json.loads(body.read_text())
        req = urllib.request.Request(self.base + "/api/v1/route/all.json",
                                     headers={"User-Agent": f"alb-router-py/{__version__}"})
        if body.exists() and m.get("etag"):
            req.add_header("If-None-Match", m["etag"])
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                raw = r.read()
                data = json.loads(raw)  # parse first: never cache a broken download
                if not isinstance(data, dict) or not isinstance(data.get("tasks"), dict):
                    raise ValueError("rankings file has no tasks")
                tmp = body.with_suffix(".json.tmp")
                tmp.write_bytes(raw)
                tmp.replace(body)
                meta.write_text(json.dumps({"fetched": time.time(), "etag": r.headers.get("ETag")}))
                return data
        except urllib.error.HTTPError as e:
            if e.code == 304 and body.exists():
                meta.write_text(json.dumps({**m, "fetched": time.time()}))
                return json.loads(body.read_text())
            if body.exists():
                return json.loads(body.read_text())  # stale beats nothing; snapshot.generated_at says how stale
            raise
        except (OSError, ValueError):
            if body.exists():
                return json.loads(body.read_text())
            raise

    def classify(self, prompt: str = "", **kw) -> Intuition:
        return classify(prompt, **kw)

    # -- quality, the site's way -------------------------------------------
    @staticmethod
    def _is_elo(board: dict) -> bool:
        return str((board.get("capability_metric") or {}).get("scale", "")).lower().startswith("elo")

    def _quality(self, m: dict, board: dict, leader: dict) -> tuple[float, str]:
        c = m["capability"]
        if m["id"] == leader["id"]:
            return 1.0, "leader"
        if self._is_elo(board):
            w = c.get("win_prob_vs_leader")
            if w is None:
                return 0.0, "below"
            q = round(min(1.0, 2 * w), 3)
            return q, "near_parity" if w >= 0.45 else "budget_tier" if w >= 0.30 else "below"
        lc = leader["capability"]
        if c.get("ci_upper") is not None and lc.get("ci_lower") is not None and c["ci_upper"] >= lc["ci_lower"]:
            return 0.9, "near_parity"
        if c.get("ci_lower") is not None and c["ci_lower"] > 0:
            return 0.6, "budget_tier"
        return 0.0, "below"

    # -- the query -----------------------------------------------------------
    def choose(self, prompt: str | None = None, *, label: str | None = None, difficulty: str | None = None,
               max_cost_per_call: float | None = None, max_price_per_mtok: float | None = None,
               min_quality: float | None = None, in_tokens: int | None = None, out_tokens: int = 800,
               needs_tools: bool = False, min_context: int | None = None, modalities: list | None = None,
               allow: list | None = None, deny: list | None = None, providers: list | None = None,
               prefer: str = "cheapest", session: str | None = None, tools: list | None = None,
               cached_tokens: int = 0, needs_json: bool = False) -> Choice:
        """Best model for a label under your limits.

        prefer="cheapest": the cheapest model that meets min_quality (default).
        prefer="best": the highest-quality model that fits the cost limits.
        cached_tokens: how many of in_tokens you expect to hit the provider's prompt
        cache; priced at the cached rate where the snapshot lists one.
        needs_json: only models that declare JSON mode or structured outputs.
        session: reuse the same pick for a conversation, so you don't throw away
        prompt-cache savings or change voice mid-conversation.
        """
        if session and session in self._sessions:
            return self._sessions[session]
        intu = None
        if label is None:
            intu = classify(prompt or "", tools=tools)
            label = intu.label
            difficulty = difficulty or intu.difficulty
            needs_tools = needs_tools or bool(tools)
        if label not in LABELS:
            raise ValueError(f"unknown label {label!r}; use one of {sorted(LABELS)}")
        # A limit that isn't a real number would silently switch that limit off
        # (NaN compares False), and negative tokens make costs negative.
        for k, v in dict(max_cost_per_call=max_cost_per_call, max_price_per_mtok=max_price_per_mtok,
                         min_quality=min_quality, in_tokens=in_tokens, out_tokens=out_tokens,
                         cached_tokens=cached_tokens, min_context=min_context).items():
            if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0):
                raise ValueError(f"{k} must be a number of 0 or more")
        if min_quality is None:
            min_quality = DIFFICULTY_MIN_QUALITY.get(difficulty or "medium", 0.9)
        if in_tokens is None:
            in_tokens = intu.est_tokens if intu else (max(1, len(prompt) // 4) if prompt else 1000)
        snap = self.snapshot()
        board_id, gauntlet_cat, _ = LABELS[label]
        board = snap["tasks"].get(board_id)
        if not board:
            raise LookupError(f"snapshot has no board {board_id!r}")
        models = board["models"]
        leader = min(models, key=lambda m: m["capability"]["rank_on_board"])

        rows, dropped = [], {}
        def drop(why):
            dropped[why] = dropped.get(why, 0) + 1
        for m in models:
            p = m["price"]
            cached = min(max(cached_tokens, 0), in_tokens)
            cache_rate = p.get("cache_read_per_mtok")
            cache_rate = p["input_per_mtok"] if cache_rate is None else cache_rate
            cost = ((in_tokens - cached) * p["input_per_mtok"] + cached * cache_rate
                    + out_tokens * p["output_per_mtok"]) / 1e6
            q, tier = self._quality(m, board, leader)
            # `is not None`: an empty allow list allows nothing, as in the JS version.
            # It used to mean "no limit", so a caller whose allowlist came out empty got any model.
            if allow is not None and m["id"] not in allow: drop("not in allow list"); continue
            if deny and m["id"] in deny: drop("deny list"); continue
            if providers is not None and m.get("provider", "").lower() not in {x.lower() for x in providers}: drop("provider"); continue
            if needs_tools and not m.get("tool_calling"): drop("no tool calling"); continue
            if needs_json and not (m.get("json_mode") or m.get("structured_outputs")): drop("no JSON mode"); continue
            if min_context and (m.get("context_length") or 0) < min_context: drop("context too short"); continue
            if min_context is None and in_tokens + out_tokens > (m.get("context_length") or 0): drop("context too short"); continue
            if modalities and not set(modalities) <= set(m.get("input_modalities") or []): drop("modality"); continue
            if max_price_per_mtok is not None and p["blended_per_mtok"] > max_price_per_mtok: drop("over price limit"); continue
            if max_cost_per_call is not None and cost > max_cost_per_call: drop("over cost limit"); continue
            if q + 1e-9 < min_quality: drop("below quality floor"); continue
            rows.append((m, q, tier, cost))

        snapshot_info = {"generated_at": snap.get("generated_at"), "stale": stale_snapshot(snap), "board_generated_at": board.get("generated_at"),
                         "capability_metric": (board.get("capability_metric") or {}).get("name"),
                         "price_source": (board.get("price_metric") or {}).get("source")}
        if not rows:
            c = Choice(None, [], label, board_id, None, None, None, None, None,
                       f"No model on the {board_id} board meets these limits ({dropped}). Relax max cost or min quality.",
                       {"dropped": dropped, "intuition": asdict(intu) if intu else None}, snapshot_info)
            return c
        if prefer == "best":
            rows.sort(key=lambda r: (-r[1], r[3], r[0]["capability"]["rank_on_board"]))
        else:
            rows.sort(key=lambda r: (r[3], -r[1], r[0]["capability"]["rank_on_board"]))
        top = rows[0]
        # fallbacks: next best rows from other providers first, then anyone
        fb, seen = [], {top[0].get("provider")}
        for r in rows[1:]:
            if r[0].get("provider") not in seen:
                fb.append(r[0]["id"]); seen.add(r[0].get("provider"))
            if len(fb) == 2:
                break
        for r in rows[1:]:
            if len(fb) == 2:
                break
            if r[0]["id"] not in fb:
                fb.append(r[0]["id"])
        m, q, tier, cost = top
        why = (f"{'Cheapest' if prefer != 'best' else 'Strongest'} of {len(rows)} models on the "
               f"'{board.get('label', board_id)}' board that meet your limits: quality {q:.0%} of the leader "
               f"({tier.replace('_', ' ')}), about ${cost:.4f} for {in_tokens} in / {out_tokens} out tokens.")
        if gauntlet_cat is None:
            gnote = "No Gauntlet tasks for this label yet, so cost per successful task stays unknown."
        else:
            gnote = "Cost per successful task arrives with the Gauntlet's first paid run (January 2027)."
        choice = Choice(m["id"], fb, label, board_id, q, tier, round(cost, 6), None, m["price"], why,
                        {"rank_on_board": m["capability"]["rank_on_board"], "score": m["capability"]["score"],
                         "ci": [m["capability"].get("ci_lower"), m["capability"].get("ci_upper")],
                         "measured_variant": m["capability"].get("measured_variant"),
                         "leader": leader["id"], "candidates": len(rows), "dropped": dropped,
                         "cost_per_success_note": gnote, "intuition": asdict(intu) if intu else None},
                        snapshot_info)
        if session:
            self._sessions[session] = choice
        return choice

    # -- exports for gateways you already use ---------------------------------
    def openrouter_models(self, label: str, n: int = 3, **limits) -> list:
        """Ordered `models` array for OpenRouter's fallback routing."""
        c = self.choose(label=label, **limits)
        return [x for x in [c.model] + c.fallbacks if x][:n]

    def litellm_tiers(self, label: str = "chat", **limits) -> str:
        """A LiteLLM complexity-router `tiers:` block filled from the rankings
        (SIMPLE/MEDIUM/COMPLEX/REASONING). Paste it under your auto_router config."""
        plan = {"SIMPLE": ("chat", 0.6), "MEDIUM": (label, 0.9), "COMPLEX": (label, 1.0), "REASONING": ("reasoning", 1.0)}
        lines = ["tiers:"]
        for tier, (lab, q) in plan.items():
            c = self.choose(label=lab, min_quality=q, **limits)
            lines.append(f"  {tier}: openrouter/{c.model}" if c.model else f"  # {tier}: no model meets limits")
        return "\n".join(lines) + "\n"

    # -- outcome log (local) -------------------------------------------------
    def report(self, choice: Choice, success: bool, *, cost_usd: float | None = None, latency_ms: int | None = None,
               path: str | None = None, app: str = "unnamed") -> dict:
        """Record whether the picked model did the job. Written to a local JSONL
        file only (never the prompt). The planned feedback endpoint would accept
        these same rows, so your results can sharpen the scores later."""
        row = {"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "app": app, "label": choice.label,
               "model": choice.model, "success": bool(success), "cost_usd": cost_usd, "latency_ms": latency_ms,
               "quality_at_pick": choice.quality, "snapshot": choice.snapshot.get("generated_at"), "sdk": __version__}
        p = Path(path or (self.cache_dir / "outcomes.jsonl"))
        p.parent.mkdir(parents=True, exist_ok=True)
        with p.open("a") as f:
            f.write(json.dumps(row) + "\n")
        return row


def outcome_summary(path: str) -> dict:
    """Cost per successful task per label and model, from your own outcome log."""
    agg = {}
    for line in Path(path).read_text().splitlines():
        r = json.loads(line)
        k = (r["label"], r["model"])
        a = agg.setdefault(k, {"runs": 0, "successes": 0, "cost": 0.0})
        a["runs"] += 1
        a["successes"] += 1 if r["success"] else 0
        a["cost"] += r.get("cost_usd") or 0.0
    out = {}
    for (label, model), a in sorted(agg.items()):
        out.setdefault(label, {})[model] = {
            "runs": a["runs"], "success_rate": round(a["successes"] / a["runs"], 3),
            "cost_per_success": (round(a["cost"] / a["successes"], 6) if a["successes"] else None)}
    return out


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(description="Pick a model with Agentleaderboards rankings (runs locally).")
    ap.add_argument("prompt", nargs="?", default="")
    ap.add_argument("--label", choices=sorted(LABELS))
    ap.add_argument("--max-cost", type=float, help="max USD per call")
    ap.add_argument("--min-quality", type=float)
    ap.add_argument("--out-tokens", type=int, default=800)
    ap.add_argument("--prefer", choices=["cheapest", "best"], default="cheapest")
    ap.add_argument("--snapshot", help="local copy of /api/v1/route/all.json")
    ap.add_argument("--export", choices=["openrouter", "litellm"])
    a = ap.parse_args()
    r = Router(snapshot_path=a.snapshot)
    if a.export == "litellm":
        print(r.litellm_tiers(a.label or "chat"), end="")
    elif a.export == "openrouter":
        print(json.dumps(r.openrouter_models(a.label or classify(a.prompt).label)))
    else:
        print(json.dumps(r.choose(a.prompt, label=a.label, max_cost_per_call=a.max_cost, min_quality=a.min_quality,
                                  out_tokens=a.out_tokens, prefer=a.prefer).to_dict(), indent=2))
