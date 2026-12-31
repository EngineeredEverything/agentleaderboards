"""$0 tests for the agent board: metering proxy, caps, paid guard, scoring.

  python3 gauntlet/test_board.py
"""
import json
import os
import sys
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from alb import board as bd                      # noqa: E402
from alb.clients import OpenRouterClient, PaidCallRefused  # noqa: E402
from alb.fake_upstream import FakeUpstream       # noqa: E402
from alb.meter import MeterProxy                 # noqa: E402


def post(base, tok, body):
    req = urllib.request.Request(base + "/chat/completions", data=json.dumps(body).encode(), method="POST",
                                 headers={"authorization": f"Bearer {tok}", "content-type": "application/json"})
    return urllib.request.urlopen(req, timeout=10)


class MeterTest(unittest.TestCase):
    def setUp(self):
        self.up = FakeUpstream()
        self.px = MeterProxy(self.up.url, "REAL-KEY", total_cap_usd=1.0, paid_guard=False).start()

    def tearDown(self):
        self.px.stop()
        self.up.stop()

    def test_pins_model_hides_key_counts_cost(self):
        tok = self.px.new_run("vendor/pinned", 1.0)
        post(self.px.base_url, tok, {"model": "other/expensive", "messages": [{"role": "user", "content": "hi"}]}).read()
        call = self.up.calls[-1]
        self.assertEqual(call["model"], "vendor/pinned")
        self.assertEqual(call["usage_flag"], {"include": True})
        self.assertEqual(call["auth"], "Bearer REAL-KEY")
        led = self.px.close_run(tok)
        self.assertEqual(led["calls"], 1)
        self.assertGreater(led["cost_usd"], 0)
        self.assertEqual(led["priced_by_gateway"], 1)

    def test_streamed_usage_counted(self):
        tok = self.px.new_run("m", 1.0)
        body = post(self.px.base_url, tok, {"stream": True, "messages": [{"role": "user", "content": "x" * 400}]}).read()
        self.assertIn(b"[DONE]", body)
        led = self.px.close_run(tok)
        self.assertEqual(led["calls"], 1)
        self.assertGreater(led["prompt_tokens"], 50)

    def test_unknown_token_refused(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            post(self.px.base_url, "REAL-KEY", {"messages": []})
        self.assertEqual(e.exception.code, 401)
        self.assertEqual(self.up.calls, [])

    def test_run_cap_refuses(self):
        tok = self.px.new_run("m", 0.0000001)
        post(self.px.base_url, tok, {"messages": [{"role": "user", "content": "a" * 4000}]}).read()
        with self.assertRaises(urllib.error.HTTPError) as e:
            post(self.px.base_url, tok, {"messages": [{"role": "user", "content": "b"}]})
        self.assertEqual(e.exception.code, 402)
        self.assertEqual(len(self.up.calls), 1)
        self.assertEqual(self.px.close_run(tok)["refused"], 1)

    def test_board_cap_refuses_across_runs(self):
        self.px.total_cap = 0.0000001
        a = self.px.new_run("m", 1.0)
        post(self.px.base_url, a, {"messages": [{"role": "user", "content": "a" * 4000}]}).read()
        b = self.px.new_run("m", 1.0)
        with self.assertRaises(urllib.error.HTTPError) as e:
            post(self.px.base_url, b, {"messages": []})
        self.assertEqual(e.exception.code, 402)

    def test_price_fallback_when_gateway_gives_no_cost(self):
        up = FakeUpstream(report_cost=False)
        px = MeterProxy(up.url, "K", 1.0, price_fn=lambda m, u, cr, cw, o: (u * 2 + o * 10) / 1e6,
                        paid_guard=False).start()
        try:
            tok = px.new_run("m", 1.0)
            post(px.base_url, tok, {"messages": [{"role": "user", "content": "hello"}]}).read()
            led = px.close_run(tok)
            self.assertEqual(led["priced_by_gateway"], 0)
            self.assertGreater(led["cost_usd"], 0)
        finally:
            px.stop()
            up.stop()

    def test_builtin_client_goes_through_proxy(self):
        tok = self.px.new_run("vendor/pinned:free", 1.0)
        c = OpenRouterClient(api_key=tok, url=self.px.base_url + "/chat/completions", retries=0)
        rep = c.chat("vendor/pinned:free", [{"role": "user", "content": "hi"}])
        self.assertEqual(rep.content, "ok")
        self.assertIsNotNone(rep.cost_usd)
        self.assertEqual(self.up.calls[-1]["auth"], "Bearer REAL-KEY")


class InfraErrorTest(unittest.TestCase):
    def test_429_marks_unscored_and_rerun_replaces(self):
        import tempfile
        from alb.fake_upstream import FakeUpstream
        from alb.tasks import load_tasks
        up = FakeUpstream()
        up.fail_with = 429
        px = MeterProxy(up.url, "K", 1.0, paid_guard=False).start()
        try:
            t = [x for x in load_tasks([Path(__file__).resolve().parent / "tasks" / "public"]) if x.kind == "agent"][0]
            out = Path(tempfile.mkdtemp())
            b = bd.Board(px, "t", out, mode="mock")
            r = b.run_one(t, "mock-quick", "mock/strong", 1)
            self.assertTrue(r.unscored)
            self.assertIn("429", r.error)
            up.fail_with = None
            b.run_one(t, "mock-quick", "mock/strong", 1)
            rows = [json.loads(l) for l in b.path.read_text().splitlines()]
            board = bd.score(rows)
            self.assertEqual(board["unscored_attempts"], 0)
            self.assertEqual(board["pairs"][0]["attempts"], 1)
        finally:
            px.stop()
            up.stop()

    def test_external_prompt_drops_finish_tool(self):
        self.assertEqual(bd.external_prompt("Fix it. Call finish when you are done."), "Fix it. Stop when you are done.")


class PaidGuardTest(unittest.TestCase):
    def test_paid_model_needs_flag(self):
        up = FakeUpstream()
        px = MeterProxy(up.url, "K", 1.0)  # guard on by default
        try:
            os.environ.pop("ALB_ALLOW_PAID", None)
            with self.assertRaises(PaidCallRefused):
                px.new_run("anthropic/some-paid-model", 1.0)
            px.new_run("vendor/model:free", 1.0)  # free is fine
        finally:
            px.server.server_close()
            up.stop()


class ScoreTest(unittest.TestCase):
    def rows(self):
        def r(h, m, t, a, passed, cost, unscored=False):
            return {"harness": h, "model_id": m, "task_id": t, "attempt": a, "passed": passed, "cost_usd": cost,
                    "seconds": 60, "prompt_tokens": 1000, "completion_tokens": 100, "calls": 3, "unscored": unscored}
        return [r("alb-minimal", "x/cheap", "A1", 1, False, 0.01), r("alb-minimal", "x/cheap", "A1", 2, True, 0.01),
                r("alb-minimal", "x/cheap", "A2", 1, False, 0.01), r("alb-minimal", "x/cheap", "A2", 2, False, 0.01),
                r("alb-minimal", "x/pricey", "A1", 1, True, 0.05), r("alb-minimal", "x/pricey", "A1", 2, True, 0.05),
                r("alb-minimal", "x/pricey", "A2", 1, True, 0.05), r("alb-minimal", "x/pricey", "A2", 2, False, 0.05),
                r("aider", "x/cheap", "A1", 1, True, 0.02), r("aider", "x/cheap", "A1", 2, True, 0.02),
                r("aider", "x/cheap", "A2", 1, True, 0.02), r("aider", "x/cheap", "A2", 2, True, 0.02),
                r("aider", "x/never", "A1", 1, False, 0.0, unscored=True)]

    def test_cost_per_finished_and_ranking(self):
        b = bd.score(self.rows())
        by = {(p["harness"], p["model"]): p for p in b["pairs"]}
        cheap = by[("alb-minimal", "x/cheap")]
        self.assertEqual(cheap["finished"], 1)
        self.assertAlmostEqual(cheap["cost_per_finished_task_usd"], 0.04)   # $0.04 spent, 1 finished
        self.assertAlmostEqual(by[("alb-minimal", "x/pricey")]["cost_per_finished_task_usd"], round(0.20 / 3, 4))
        self.assertEqual(b["pairs"][0]["harness"], "aider")                 # $0.02 per finish, 100%
        self.assertTrue(b["pairs"][0]["frontier"])
        self.assertFalse(cheap["frontier"])
        self.assertNotIn(("aider", "x/never"), by)                          # unscored attempts left out
        self.assertEqual(b["unscored_attempts"], 1)
        eff = [e for e in b["harness_effect"] if e["harness"] == "aider"][0]
        self.assertEqual(eff["finish_rate_change_pts"], 75.0)
        self.assertEqual(eff["cost_per_finished_vs_baseline"], 0.5)
        ar = bd.agent_results(b, "2027-01-10")
        self.assertEqual(ar[0]["agent"], "Aider")
        self.assertEqual(ar[0]["score_pct"], 100.0)
        self.assertEqual(ar[0]["cost_per_solve_usd"], 0.02)
        for k in ("benchmark", "agent", "model", "score_pct", "source_url"):
            self.assertIn(k, ar[0])
        self.assertIn("never finished", bd.markdown({"pairs": [dict(cheap, finished=0, cost_per_finished_task_usd=None,
                                                                   frontier=False)]}))


if __name__ == "__main__":
    unittest.main(verbosity=1)
