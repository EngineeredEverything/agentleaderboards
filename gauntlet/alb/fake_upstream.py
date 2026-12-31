"""A fake OpenAI-compatible upstream for testing the metering proxy at $0.

Answers /chat/completions with a short reply and an OpenRouter-style usage
block (tokens plus cost), streamed or not. Tokens are counted roughly from the
request size so longer harness transcripts cost more, as they would for real.
"""
from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PRICE_IN, PRICE_OUT = 1.0, 4.0   # pretend $ per million tokens


class FakeUpstream:
    def __init__(self, report_cost: bool = True):
        self.calls = []
        self.fail_with = None   # set to an HTTP status (e.g. 429) to fail every call
        up = self

        class H(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
                up.calls.append({"model": body.get("model"), "usage_flag": body.get("usage"),
                                 "auth": self.headers.get("authorization"), "stream": bool(body.get("stream"))})
                if up.fail_with:
                    b = json.dumps({"error": {"message": "rate limited", "code": up.fail_with}}).encode()
                    self.send_response(up.fail_with)
                    self.send_header("content-type", "application/json")
                    self.send_header("content-length", str(len(b)))
                    self.end_headers()
                    self.wfile.write(b)
                    return
                pt = max(1, len(json.dumps(body.get("messages", []))) // 4)
                ct = 50
                usage = {"prompt_tokens": pt, "completion_tokens": ct, "total_tokens": pt + ct,
                         "prompt_tokens_details": {"cached_tokens": 0},
                         "completion_tokens_details": {"reasoning_tokens": 0}}
                if report_cost:
                    usage["cost"] = (pt * PRICE_IN + ct * PRICE_OUT) / 1e6
                msg = {"role": "assistant", "content": "ok"}
                if not body.get("stream"):
                    b = json.dumps({"id": "x", "object": "chat.completion", "model": body.get("model"),
                                    "choices": [{"index": 0, "message": msg, "finish_reason": "stop"}],
                                    "usage": usage}).encode()
                    self.send_response(200)
                    self.send_header("content-type", "application/json")
                    self.send_header("content-length", str(len(b)))
                    self.end_headers()
                    self.wfile.write(b)
                    return
                chunks = [{"choices": [{"index": 0, "delta": {"role": "assistant", "content": "ok"}}]},
                          {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]},
                          {"choices": [], "usage": usage}]
                data = b"".join(f"data: {json.dumps(c)}\n\n".encode() for c in chunks) + b"data: [DONE]\n\n"
                self.send_response(200)
                self.send_header("content-type", "text/event-stream")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/v1"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()
