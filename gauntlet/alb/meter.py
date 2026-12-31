"""Metering proxy for the agent board.

Outside agent harnesses (Aider, mini-SWE-agent, OpenHands...) call a model
through an OpenAI-compatible endpoint and report tokens in their own ways, or
not at all. To price every harness the same way, each run points its harness at
this proxy instead of OpenRouter:

  harness --(run token)--> MeterProxy --(real key)--> OpenRouter

The proxy
  * holds the real API key; a harness only ever sees a per-run token,
  * pins the model: whatever model name the harness sends, the run's model is
    the one called, so a harness default can't spend on another model,
  * asks OpenRouter to return usage and cost (usage: {include: true}) and adds
    up tokens and dollars per run, streamed or not,
  * refuses calls once the run's cap or the whole board's cap is reached
    (HTTP 402), so a looping harness can't run up a bill,
  * writes nothing to disk and logs no prompt text.

Standard library only. Tested against a fake upstream (gauntlet/alb/fake_upstream.py).
"""
from __future__ import annotations

import json
import secrets
import threading
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


@dataclass
class Ledger:
    model: str
    cap_usd: float
    calls: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    cached_tokens: int = 0
    reasoning_tokens: int = 0
    cost_usd: float = 0.0          # gateway-reported where given, else projected from list price
    priced_by_gateway: int = 0     # calls whose cost came from the gateway
    refused: int = 0               # calls refused at a cap
    errors: int = 0                # upstream errors (4xx/5xx, network)
    infra_errors: int = 0          # rate limits (429), 5xx and network failures: not the pair's fault
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def add(self, usage: dict, price_fn) -> None:
        with self.lock:
            self.calls += 1
            pt = int(usage.get("prompt_tokens") or 0)
            ct = int(usage.get("completion_tokens") or 0)
            cached = int((usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0)
            reasoning = int((usage.get("completion_tokens_details") or {}).get("reasoning_tokens") or 0)
            self.prompt_tokens += pt
            self.completion_tokens += ct
            self.cached_tokens += cached
            self.reasoning_tokens += reasoning
            if usage.get("cost") is not None:
                self.cost_usd += float(usage["cost"])
                self.priced_by_gateway += 1
            elif price_fn:
                self.cost_usd += price_fn(self.model, max(0, pt - cached), cached, 0, ct)

    def summary(self) -> dict:
        return {k: getattr(self, k) for k in ("model", "cap_usd", "calls", "prompt_tokens", "completion_tokens",
                                               "cached_tokens", "reasoning_tokens", "cost_usd", "priced_by_gateway",
                                               "refused", "errors", "infra_errors")} | {"cost_usd": round(self.cost_usd, 6)}


class MeterProxy:
    def __init__(self, upstream: str, api_key: str, total_cap_usd: float, price_fn=None,
                 host: str = "127.0.0.1", port: int = 0, timeout: int = 300, paid_guard: bool = True):
        # paid_guard: same rule as the Lite runner. A paid model needs
        # ALB_ALLOW_PAID=1, set only for a run whose budget Clay approved.
        # Only the $0 tests against the fake upstream turn it off.
        self.paid_guard = paid_guard
        self.upstream = upstream.rstrip("/")
        self._key = api_key
        self.total_cap = total_cap_usd
        self.price_fn = price_fn
        self.timeout = timeout
        self.runs: dict[str, Ledger] = {}
        self._lock = threading.Lock()
        proxy = self

        class H(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):  # no access log: it could carry nothing useful and we keep no prompt text
                pass

            def _json(self, code, obj):
                b = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)

            def _ledger(self):
                tok = (self.headers.get("authorization") or "").removeprefix("Bearer ").strip()
                return proxy.runs.get(tok)

            def do_GET(self):
                led = self._ledger()
                if not led:
                    return self._json(401, {"error": {"message": "unknown run token"}})
                if self.path.rstrip("/").endswith("/models"):
                    return self._json(200, {"object": "list", "data": [{"id": led.model, "object": "model"}]})
                return self._json(404, {"error": {"message": "not found"}})

            def do_POST(self):
                try:
                    self._post()
                except (BrokenPipeError, ConnectionResetError):
                    pass  # the harness hung up early; its usage so far is already counted

            def _post(self):
                led = self._ledger()
                if not led:
                    return self._json(401, {"error": {"message": "unknown run token"}})
                n = int(self.headers.get("content-length") or 0)
                try:
                    body = json.loads(self.rfile.read(n) or b"{}")
                except json.JSONDecodeError:
                    return self._json(400, {"error": {"message": "bad json"}})
                if not self.path.rstrip("/").endswith("/chat/completions"):
                    return self._json(404, {"error": {"message": "only /v1/chat/completions is metered"}})
                if led.cost_usd >= led.cap_usd or proxy.spent() >= proxy.total_cap:
                    with led.lock:
                        led.refused += 1
                    return self._json(402, {"error": {"message": "spend cap reached for this run or board",
                                                      "type": "insufficient_quota"}})
                body["model"] = led.model                      # pin the model
                body["usage"] = {"include": True}              # OpenRouter returns tokens and cost
                stream = bool(body.get("stream"))
                if stream:
                    body.setdefault("stream_options", {})["include_usage"] = True
                req = urllib.request.Request(proxy.upstream + "/chat/completions", data=json.dumps(body).encode(),
                                             headers={"authorization": f"Bearer {proxy._key}",
                                                      "content-type": "application/json"}, method="POST")
                try:
                    resp = urllib.request.urlopen(req, timeout=proxy.timeout)
                except urllib.error.HTTPError as e:
                    with led.lock:
                        led.errors += 1
                        if e.code == 429 or e.code >= 500:
                            led.infra_errors += 1
                    data = e.read()
                    self.send_response(e.code)
                    self.send_header("content-type", e.headers.get("content-type", "application/json"))
                    self.send_header("content-length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                except (urllib.error.URLError, TimeoutError) as e:
                    with led.lock:
                        led.errors += 1
                        led.infra_errors += 1
                    return self._json(502, {"error": {"message": f"upstream unreachable: {type(e).__name__}"}})
                if not stream:
                    data = resp.read()
                    try:
                        led.add(json.loads(data).get("usage") or {}, proxy.price_fn)
                    except json.JSONDecodeError:
                        pass
                    self.send_response(resp.status)
                    self.send_header("content-type", "application/json")
                    self.send_header("content-length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                # Streamed: pass each line through, read usage from the chunk that carries it.
                self.send_response(resp.status)
                self.send_header("content-type", "text/event-stream")
                self.send_header("transfer-encoding", "chunked")
                self.end_headers()
                usage = None
                for line in resp:
                    s = line.decode(errors="replace").strip()
                    if s.startswith("data:") and s[5:].strip() not in ("", "[DONE]"):
                        try:
                            u = json.loads(s[5:]).get("usage")
                            if u:
                                usage = u
                        except json.JSONDecodeError:
                            pass
                    self.wfile.write(f"{len(line):x}\r\n".encode() + line + b"\r\n")
                self.wfile.write(b"0\r\n\r\n")
                led.add(usage or {}, proxy.price_fn)

        self.server = ThreadingHTTPServer((host, port), H)
        self.server.daemon_threads = True
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    @property
    def base_url(self) -> str:
        host = self.server.server_address[0]
        return f"http://{host}:{self.port}/v1"

    def start(self) -> "MeterProxy":
        self.thread.start()
        return self

    def stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def new_run(self, model: str, cap_usd: float) -> str:
        import os
        from .clients import PaidCallRefused, is_free_model
        if self.paid_guard and not is_free_model(model) and os.environ.get("ALB_ALLOW_PAID") != "1":
            raise PaidCallRefused(f"{model} is a paid model; set ALB_ALLOW_PAID=1 only for an approved run")
        tok = "alb-run-" + secrets.token_hex(12)
        with self._lock:
            self.runs[tok] = Ledger(model=model, cap_usd=cap_usd)
        return tok

    def close_run(self, tok: str) -> dict:
        with self._lock:
            led = self.runs.get(tok)
        return led.summary() if led else {}

    def spent(self) -> float:
        return sum(l.cost_usd for l in self.runs.values())
