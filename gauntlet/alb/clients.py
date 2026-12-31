"""Model clients: OpenRouter (real) and Mock (free, offline).

Every client returns a Reply with the token usage the cost log needs.
"""
from __future__ import annotations

import hashlib
import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"


@dataclass
class Reply:
    content: str
    tool_calls: list[dict] = field(default_factory=list)
    prompt_tokens: int = 0
    completion_tokens: int = 0
    reasoning_tokens: int = 0
    cached_tokens: int = 0
    cache_write_tokens: int = 0
    cost_usd: float | None = None     # what the gateway says it billed, if it says
    latency_ms: int = 0
    model_version: str = ""
    error: str = ""


class PaidCallRefused(RuntimeError):
    pass


def is_free_model(model: str) -> bool:
    return model.endswith(":free")


class OpenRouterClient:
    """Chat completions through OpenRouter, the one gateway for every model so
    prices and conditions are the same for all of them.

    Paid models are refused unless ALB_ALLOW_PAID=1 is set. That flag is only
    for a run whose budget Clay has approved.
    """

    def __init__(self, api_key: str | None = None, max_tokens: int = 16000, retries: int = 4,
                 url: str | None = None):
        # url: the agent board points this at its metering proxy (alb/meter.py),
        # which holds the real key; the key here is then a per-run token.
        self.url = url or OPENROUTER_URL
        self.api_key = api_key or os.environ.get("OPENROUTER_API_KEY", "")
        if not self.api_key:
            raise RuntimeError("OPENROUTER_API_KEY is not set")
        self.max_tokens = max_tokens
        self.retries = retries

    def chat(self, model: str, messages: list[dict], tools: list[dict] | None = None) -> Reply:
        if not is_free_model(model) and os.environ.get("ALB_ALLOW_PAID") != "1":
            raise PaidCallRefused(f"{model} is a paid model; set ALB_ALLOW_PAID=1 only for an approved run")
        body = {"model": model, "messages": messages, "temperature": 0,
                "max_tokens": self.max_tokens, "usage": {"include": True}}
        if tools:
            body["tools"] = tools
        data = json.dumps(body).encode()
        last_err = ""
        for attempt in range(self.retries + 1):
            req = urllib.request.Request(self.url, data=data, method="POST", headers={
                "Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json",
                "X-Title": "Agentleaderboards Gauntlet"})
            t0 = time.time()
            try:
                with urllib.request.urlopen(req, timeout=300) as r:
                    payload = json.loads(r.read())
                return self._parse(payload, int((time.time() - t0) * 1000))
            except urllib.error.HTTPError as e:
                last_err = f"HTTP {e.code}: {e.read()[:300]!r}"
                if e.code in (429, 500, 502, 503, 504) and attempt < self.retries:
                    # Free-tier providers queue and rate-limit hard: back off
                    # 10, 20, 40, 80 s, or as long as Retry-After asks (max 120 s).
                    wait = 10 * 2 ** attempt
                    try:
                        wait = max(wait, min(120, int(e.headers.get("Retry-After", "0"))))
                    except (TypeError, ValueError):
                        pass
                    time.sleep(wait)
                    continue
                break
            except (urllib.error.URLError, TimeoutError) as e:
                last_err = str(e)
                if attempt < self.retries:
                    time.sleep(10 * 2 ** attempt)
                    continue
                break
        return Reply(content="", error=last_err)

    @staticmethod
    def _parse(p: dict, latency_ms: int) -> Reply:
        if "error" in p:
            return Reply(content="", error=json.dumps(p["error"])[:500], latency_ms=latency_ms)
        msg = (p.get("choices") or [{}])[0].get("message", {}) or {}
        u = p.get("usage") or {}
        ctd = u.get("completion_tokens_details") or {}
        ptd = u.get("prompt_tokens_details") or {}
        return Reply(
            content=msg.get("content") or "",
            tool_calls=msg.get("tool_calls") or [],
            prompt_tokens=int(u.get("prompt_tokens") or 0),
            completion_tokens=int(u.get("completion_tokens") or 0),
            reasoning_tokens=int(ctd.get("reasoning_tokens") or 0),
            cached_tokens=int(ptd.get("cached_tokens") or 0),
            cache_write_tokens=int(ptd.get("cache_write_tokens") or 0),
            cost_usd=(float(u["cost"]) if u.get("cost") is not None else None),
            latency_ms=latency_ms, model_version=p.get("model", ""),
        )


def _est_tokens(text: str) -> int:
    return max(1, len(text) // 4)


class MockClient:
    """Offline stand-in so the whole pipeline can be tested for $0.

    Mock model names:
      mock/oracle        answers every task with its reference solution
      mock/blank         answers nothing (every task should fail)
      mock/noisy-<pct>   oracle on about <pct>% of tasks, blank on the rest,
                         chosen by a stable hash so runs repeat exactly
      mock/down          every call fails like a provider 429 (tests unscored handling)
    Token counts are rough (characters / 4) and only exercise the cost log.
    """

    def __init__(self, tasks_by_prompt: dict[str, "object"]):
        self.tasks_by_prompt = tasks_by_prompt

    def _task_for(self, messages):
        first_user = next(m["content"] for m in messages if m["role"] == "user")
        return self.tasks_by_prompt[first_user]

    @staticmethod
    def _solves(model: str, task_id: str) -> bool:
        if model == "mock/oracle":
            return True
        if model.startswith("mock/noisy-"):
            pct = int(model.rsplit("-", 1)[1])
            h = int(hashlib.sha256(f"{model}:{task_id}".encode()).hexdigest()[:8], 16) % 100
            return h < pct
        return False

    def chat(self, model: str, messages: list[dict], tools: list[dict] | None = None) -> Reply:
        if model == "mock/down":
            return Reply(content="", error="HTTP 429: mock rate limit")
        task = self._task_for(messages)
        solve = self._solves(model, task.id)
        prompt_text = "".join(str(m.get("content") or "") for m in messages)
        if task.kind == "single":
            text = (task.reference / "answer.md").read_text() if solve else "I don't know."
            return self._reply(text, [], prompt_text)
        # agent: scripted tool use, one step per assistant turn
        step = sum(1 for m in messages if m["role"] == "assistant")
        plan = []
        if solve:
            ref_files = sorted(p for p in (task.reference / "files").rglob("*") if p.is_file())
            plan.append(("list_dir", {"path": "."}))
            for f in ref_files:
                rel = str(f.relative_to(task.reference / "files"))
                plan.append(("write_file", {"path": rel, "content": f.read_text()}))
            plan.append(("run_tests", {}))
        plan.append(("finish", {"summary": "done" if solve else "gave up"}))
        name, args = plan[min(step, len(plan) - 1)]
        call = {"id": f"call_{step}", "type": "function",
                "function": {"name": name, "arguments": json.dumps(args)}}
        return self._reply("", [call], prompt_text, out_extra=json.dumps(args))

    @staticmethod
    def _reply(text, calls, prompt_text, out_extra=""):
        return Reply(content=text, tool_calls=calls, prompt_tokens=_est_tokens(prompt_text),
                     completion_tokens=_est_tokens(text + out_extra), cost_usd=0.0,
                     latency_ms=1, model_version="mock")
