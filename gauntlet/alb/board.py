"""The agent board: cost per finished task for harness and model pairs.

Each pair runs the same agent tasks, each task more than once. A task is
finished only when its hidden grader passes every check (the same binary rule
as the ALB Score). Every call goes through the metering proxy, so the dollars
are the gateway's own figures for every harness alike.

Headline number per pair:
    cost per finished task = all dollars spent on the pair's attempts
                             / attempts that finished
A cheap pair that rarely finishes costs more per finished task than a pricier
one that usually does; that is the point of the board.
"""
from __future__ import annotations

import json
import math
import re
import shutil
import time
from collections import defaultdict
from dataclasses import asdict, dataclass
from pathlib import Path

from . import harnesses, sandbox
from .meter import MeterProxy


@dataclass
class PairResult:
    run_id: str
    harness: str
    model_id: str
    task_id: str
    category: str
    attempt: int
    passed: bool
    score: float
    cost_usd: float
    calls: int
    prompt_tokens: int
    completion_tokens: int
    cached_tokens: int
    seconds: float
    unscored: bool
    error: str = ""


class Board:
    def __init__(self, proxy: MeterProxy, run_id: str, out_dir: Path, per_run_cap_usd: float = 0.75,
                 mode: str = "mock", wall_s: int = 900):
        self.proxy, self.run_id, self.out = proxy, run_id, out_dir
        self.per_run_cap = per_run_cap_usd
        self.mode = mode
        self.wall = wall_s
        out_dir.mkdir(parents=True, exist_ok=True)
        self.path = out_dir / "board_results.jsonl"

    def run_one(self, task, harness_name: str, model: str, attempt: int) -> PairResult:
        h = harnesses.get(harness_name)
        t0 = time.time()
        tok = self.proxy.new_run(model, self.per_run_cap)
        workdir = sandbox.new_workdir(task.workspace)
        err = ""
        try:
            if self.mode == "mock" or h.kind == "mock":
                mh = h if h.kind == "mock" else harnesses.get("mock-careful" if h.name == "alb-minimal" else "mock-quick")
                code, out = harnesses.run_mock(mh, task, workdir, model, self.proxy.base_url, tok, attempt)
                score, _ = sandbox.grade(task, workdir)
            elif h.kind == "builtin":
                # Our loop grades in its own workdir, the same way.
                code, out, score = self._builtin(task, model, tok, attempt)
            else:
                code, out = harnesses.run_external(h, workdir, external_prompt(task.prompt), model,
                                                   self.proxy.base_url, tok,
                                                   timeout=self.wall)
                score, _ = sandbox.grade(task, workdir)
            if code != 0:
                err = out[-300:]
        finally:
            shutil.rmtree(workdir, ignore_errors=True)
        led = self.proxy.close_run(tok)
        # A harness that never reached the model (crashed on start, or the
        # gateway failed on every call) says nothing about the pair: leave it
        # out of the board rather than count it as a failed task.
        passed = score >= 0.999
        unscored = led.get("calls", 0) == 0 or (led.get("infra_errors", 0) > 0 and not passed)
        if unscored and not err:
            err = ("no model call reached the gateway" if led.get("calls", 0) == 0
                   else f"{led['infra_errors']} rate-limit or gateway errors")
        res = PairResult(self.run_id, harness_name, model, task.id, task.category, attempt,
                         passed and not unscored, round(score, 4), round(led.get("cost_usd", 0.0), 6),
                         led.get("calls", 0), led.get("prompt_tokens", 0), led.get("completion_tokens", 0),
                         led.get("cached_tokens", 0), round(time.time() - t0, 2), unscored, err)
        with self.path.open("a") as f:
            f.write(json.dumps(asdict(res)) + "\n")
        return res

    def _builtin(self, task, model, tok: str, attempt: int) -> tuple[int, str, float]:
        """Our own tool loop, reaching the model through the proxy."""
        from .clients import OpenRouterClient
        from .prices import PriceTable
        from .runner import Runner
        client = OpenRouterClient(api_key=tok, url=self.proxy.base_url + "/chat/completions")
        r = Runner(client, PriceTable(Path("/nonexistent")), self.run_id, self.out / "builtin",
                   task_spend_cap_usd=self.per_run_cap, agent_wall_s=self.wall)
        res = r.run_one(task, model, attempt)
        return (1 if res.error else 0), res.error, res.score


def external_prompt(prompt: str) -> str:
    """Task prompts end with "Call finish when done", our loop's own tool.
    Published harnesses have no such tool; they stop on their own."""
    return re.sub(r"\s*Call finish when (?:you are )?done\.", " Stop when you are done.", prompt)


# ---------------------------------------------------------------- scoring
def _wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return 0.0, 0.0
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, c - h), min(1.0, c + h)


def score(rows: list[dict]) -> dict:
    # A re-run of an unscored attempt is appended later; the last row for each attempt counts.
    last = {}
    for r in rows:
        last[(r["harness"], r["model_id"], r["task_id"], r["attempt"])] = r
    rows = list(last.values())
    by = defaultdict(list)
    for r in rows:
        if not r.get("unscored"):
            by[(r["harness"], r["model_id"])].append(r)
    pairs = []
    for (h, m), rs in by.items():
        n = len(rs)
        k = sum(1 for r in rs if r["passed"])
        cost = sum(r["cost_usd"] for r in rs)
        tasks = defaultdict(list)
        for r in rs:
            tasks[r["task_id"]].append(bool(r["passed"]))
        kmin = min(len(v) for v in tasks.values())
        lo, hi = _wilson(k, n)
        secs = sorted(r["seconds"] for r in rs)
        pairs.append({
            "harness": h, "model": m, "attempts": n, "finished": k,
            "finish_rate": round(k / n, 4), "finish_rate_95ci": [round(lo, 4), round(hi, 4)],
            "cost_per_finished_task_usd": round(cost / k, 4) if k else None,
            "cost_per_attempt_usd": round(cost / n, 4),
            "total_cost_usd": round(cost, 4),
            "pass_hat_k": ({"k": kmin, "value": round(sum(all(v[:kmin]) for v in tasks.values()) / len(tasks), 4)}
                           if kmin > 1 else None),
            "median_minutes": round(secs[len(secs) // 2] / 60, 2),
            "tokens_per_attempt": round(sum(r["prompt_tokens"] + r["completion_tokens"] for r in rs) / n),
            "calls_per_attempt": round(sum(r["calls"] for r in rs) / n, 1),
        })
    # Rank: finished first (a pair that never finishes has no cost per finished task), then cheapest per finish.
    pairs.sort(key=lambda p: (p["cost_per_finished_task_usd"] is None, p["cost_per_finished_task_usd"] or 0,
                              -p["finish_rate"]))
    for i, p in enumerate(pairs, 1):
        p["rank"] = i
    # Pareto: no other pair finishes at least as often for less per finished task.
    for p in pairs:
        p["frontier"] = p["cost_per_finished_task_usd"] is not None and not any(
            q is not p and q["cost_per_finished_task_usd"] is not None
            and q["finish_rate"] >= p["finish_rate"] and q["cost_per_finished_task_usd"] < p["cost_per_finished_task_usd"]
            for q in pairs)
    # Harness effect: same model, each harness against the baseline loop.
    effect = []
    for m in sorted({p["model"] for p in pairs}):
        base = next((p for p in pairs if p["model"] == m and p["harness"] == "alb-minimal"), None)
        for p in pairs:
            if p["model"] == m and base and p is not base:
                effect.append({"model": m, "harness": p["harness"],
                               "finish_rate_change_pts": round(100 * (p["finish_rate"] - base["finish_rate"]), 1),
                               "cost_per_finished_vs_baseline": (round(p["cost_per_finished_task_usd"] / base["cost_per_finished_task_usd"], 2)
                                                                 if p["cost_per_finished_task_usd"] and base["cost_per_finished_task_usd"] else None)})
    unscored = sum(1 for r in rows if r.get("unscored"))
    return {"pairs": pairs, "harness_effect": effect, "unscored_attempts": unscored,
            "tasks": sorted({r["task_id"] for r in rows}), "rule": "finished = every grader check passes"}


HARNESS_NAMES = {"alb-minimal": "ALB minimal loop", "aider": "Aider", "mini-swe-agent": "mini-SWE-agent",
                 "goose": "Goose", "openhands": "OpenHands"}


def agent_results(board: dict, run_date: str, version: str = "lite-v0", evidence_url: str | None = None) -> list[dict]:
    """The board's rows in the site's open agent-result format
    (/api/v1/schema/agent-result.json, pipeline/agents.js), so the first run
    can sit on /agents.html as one more board, ranked on its own."""
    out = []
    for p in board["pairs"]:
        lo, hi = p["finish_rate_95ci"]
        out.append({
            "benchmark": "alb-gauntlet-agent", "benchmark_version": version,
            "agent": HARNESS_NAMES.get(p["harness"], p["harness"]), "model": p["model"],
            "model_org": p["model"].split("/", 1)[0] if "/" in p["model"] else None,
            "effort": None, "setup": "Agentleaderboards Gauntlet agent tasks, each attempt capped at $0.75",
            "score_pct": round(100 * p["finish_rate"], 2), "ci95_pts": round(100 * (hi - lo) / 2, 2),
            "solved": p["finished"], "trials": p["attempts"], "cost_usd": p["total_cost_usd"],
            "cost_per_solve_usd": p["cost_per_finished_task_usd"], "avg_seconds": round(60 * p["median_minutes"]),
            "date": run_date, "checked": True, "evidence_url": evidence_url,
            "source_url": "https://agentleaderboards.com/methodology.html",
        })
    return out


def markdown(board: dict) -> str:
    out = ["| # | Harness | Model | Finished | 95% range | Cost per finished task | Cost per try | Both tries | Median min |",
           "|---|---|---|---|---|---|---|---|---|"]
    for p in board["pairs"]:
        cpf = f"${p['cost_per_finished_task_usd']:.3f}" if p["cost_per_finished_task_usd"] is not None else "never finished"
        lo, hi = p["finish_rate_95ci"]
        both = f"{100 * p['pass_hat_k']['value']:.0f}%" if p["pass_hat_k"] else "n/a"
        out.append(f"| {p['rank']}{'*' if p['frontier'] else ''} | {p['harness']} | {p['model']} | "
                   f"{p['finished']}/{p['attempts']} ({100 * p['finish_rate']:.0f}%) | {100 * lo:.0f}-{100 * hi:.0f}% | "
                   f"{cpf} | ${p['cost_per_attempt_usd']:.3f} | {both} | {p['median_minutes']} |")
    out.append("\n\\* on the cost/finish frontier: no other pair finishes as often for less.")
    return "\n".join(out)
