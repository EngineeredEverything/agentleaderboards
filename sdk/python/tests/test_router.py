import json, os, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from alb_router import Router, classify, outcome_summary, LABELS

SNAP = os.path.join(HERE, "..", "..", "..", "api", "v1", "route", "all.json")


class ClassifyTests(unittest.TestCase):
    def test_traceback_is_coding(self):
        self.assertEqual(classify("Traceback (most recent call last):\n  File \"a.py\"\nKeyError: 'x'").label, "coding")

    def test_tools_are_agentic(self):
        self.assertEqual(classify("book me a table", tools=[{"type": "function"}]).label, "agentic")

    def test_math(self):
        self.assertEqual(classify("Solve for x: 3x + 7 = 22, then prove it is unique").label, "math")

    def test_extraction(self):
        self.assertEqual(classify("Extract the invoice number and total and return only valid JSON").label, "extraction")

    def test_creative(self):
        self.assertEqual(classify("Write a short poem about the tide").label, "creative")

    def test_chat_fallback(self):
        r = classify("hello there")
        self.assertEqual((r.label, r.difficulty), ("chat", "easy"))

    def test_long_document(self):
        self.assertEqual(classify("word " * 40000).label, "long_document")

    def test_labels_cover_boards(self):
        snap = json.load(open(SNAP))
        for label, (board, _, _) in LABELS.items():
            self.assertIn(board, snap["tasks"], label)


class ChooseTests(unittest.TestCase):
    def setUp(self):
        self.r = Router(snapshot_path=SNAP, cache_dir=tempfile.mkdtemp())

    def test_cost_and_quality_limits(self):
        c = self.r.choose(label="coding", max_cost_per_call=0.02, min_quality=0.9, in_tokens=1200, out_tokens=800)
        self.assertIsNotNone(c.model)
        self.assertLessEqual(c.est_cost_per_call, 0.02)
        self.assertGreaterEqual(c.quality, 0.9)
        self.assertIsNone(c.cost_per_success)

    def test_cheapest_is_cheapest(self):
        c = self.r.choose(label="chat", min_quality=0.6, in_tokens=500, out_tokens=300)
        board = json.load(open(SNAP))["tasks"]["general"]
        costs = []
        for m in board["models"]:
            q, _ = self.r._quality(m, board, min(board["models"], key=lambda x: x["capability"]["rank_on_board"]))
            if q >= 0.6 and 800 <= (m.get("context_length") or 0):
                costs.append((500 * m["price"]["input_per_mtok"] + 300 * m["price"]["output_per_mtok"]) / 1e6)
        self.assertAlmostEqual(c.est_cost_per_call, round(min(costs), 6), places=6)

    def test_best_mode(self):
        c = self.r.choose(label="coding", prefer="best", min_quality=0)
        board = json.load(open(SNAP))["tasks"]["coding"]
        leader = min(board["models"], key=lambda m: m["capability"]["rank_on_board"])
        self.assertEqual(c.model, leader["id"])

    def test_agent_board_tiers(self):
        c = self.r.choose(label="agentic", min_quality=0.9, needs_tools=True)
        self.assertIn(c.tier, ("leader", "near_parity"))

    def test_impossible(self):
        c = self.r.choose(label="coding", max_cost_per_call=0.0000001, min_quality=1.0)
        self.assertIsNone(c.model)
        self.assertIn("Relax", c.reason)

    def test_fallbacks_distinct(self):
        c = self.r.choose(label="reasoning", min_quality=0.6)
        self.assertNotIn(c.model, c.fallbacks)
        self.assertEqual(len(set(c.fallbacks)), len(c.fallbacks))

    def test_session_sticky(self):
        a = self.r.choose("write a poem", session="s1")
        b = self.r.choose("Traceback (most recent call last):", session="s1")
        self.assertEqual(a.model, b.model)

    def test_prompt_path(self):
        c = self.r.choose("Fix this bug in my python function that raises KeyError", max_cost_per_call=0.05)
        self.assertEqual(c.label, "coding")

    def test_unknown_label(self):
        with self.assertRaises(ValueError):
            self.r.choose(label="cooking")

    def test_exports(self):
        self.assertTrue(self.r.litellm_tiers("coding").startswith("tiers:\n  SIMPLE: openrouter/"))
        self.assertGreaterEqual(len(self.r.openrouter_models("coding", min_quality=0.6)), 2)


class OutcomeTests(unittest.TestCase):
    def test_report_and_summary(self):
        r = Router(snapshot_path=SNAP, cache_dir=tempfile.mkdtemp())
        p = os.path.join(tempfile.mkdtemp(), "o.jsonl")
        c = r.choose(label="coding", min_quality=0.6)
        r.report(c, True, cost_usd=0.01, path=p)
        r.report(c, False, cost_usd=0.01, path=p)
        row = json.loads(open(p).readline())
        self.assertNotIn("prompt", row)
        s = outcome_summary(p)["coding"][c.model]
        self.assertEqual((s["runs"], s["success_rate"], s["cost_per_success"]), (2, 0.5, 0.02))


class PriceFieldTests(unittest.TestCase):
    """Snapshot fields added in route export 1.4: cached price and JSON mode."""
    def _router(self, tweak):
        snap = json.load(open(SNAP))
        for b in snap["tasks"].values():
            for m in b["models"]:
                tweak(m)
        path = os.path.join(tempfile.mkdtemp(), "all.json")
        json.dump(snap, open(path, "w"))
        return Router(snapshot_path=path, cache_dir=tempfile.mkdtemp())

    def test_cached_tokens_use_cached_rate(self):
        def tweak(m): m["price"]["cache_read_per_mtok"] = m["price"]["input_per_mtok"] / 10
        r = self._router(tweak)
        full = r.choose(label="coding", min_quality=0.6, in_tokens=20000, out_tokens=500)
        cached = r.choose(label="coding", min_quality=0.6, in_tokens=20000, out_tokens=500, cached_tokens=18000,
                          allow=[full.model])
        self.assertLess(cached.est_cost_per_call, full.est_cost_per_call)

    def test_missing_cached_rate_falls_back_to_input(self):
        r = Router(snapshot_path=SNAP, cache_dir=tempfile.mkdtemp())
        a = r.choose(label="coding", min_quality=0.6, in_tokens=20000)
        b = r.choose(label="coding", min_quality=0.6, in_tokens=20000, cached_tokens=20000, allow=[a.model])
        if a.price.get("cache_read_per_mtok") is None:
            self.assertEqual(a.est_cost_per_call, b.est_cost_per_call)

    def test_needs_json_filters(self):
        def tweak(m):
            m["json_mode"] = m["structured_outputs"] = m["id"].startswith("openai/")
        r = self._router(tweak)
        c = r.choose(label="coding", min_quality=0.0, needs_json=True)
        self.assertTrue(c.model.startswith("openai/"))


class ClassifierSampleTests(unittest.TestCase):
    """Same samples as test/route-prompt.test.js, so Python and JS stay in step."""
    WANT = {
        "run the test suite with pytest, read the failures, edit the files and re-run until green": "agentic",
        "use the browser tool to find the price, then write it to the sheet": "agentic",
        "pull the invoice number and total from this receipt": "extraction",
        "summarise this 300-page report": "long_document",
        "Fix this bug: Traceback (most recent call last): KeyError user_id": "coding",
        "write a short poem about the sea": "creative",
        "Write a python function to parse dates": "coding",
        "Is this NDA clause about liability enforceable?": "legal",
        "What are the side effects of this medication?": "medicine",
        "solve for x: 3x + 2 = 11": "math",
        "hi, how are you?": "chat",
        "translate this email into Spanish": "writing",
        "extract the names and emails, return only valid JSON": "extraction",
    }

    def test_samples(self):
        for p, want in self.WANT.items():
            self.assertEqual(classify(p).label, want, p)


class SafetyTests(unittest.TestCase):
    def setUp(self):
        self.r = Router(snapshot_path=SNAP, cache_dir=tempfile.mkdtemp())

    def test_empty_allow_list_allows_nothing(self):
        self.assertIsNone(self.r.choose(label="coding", allow=[]).model)
        self.assertIsNone(self.r.choose(label="coding", providers=[]).model)

    def test_limits_must_be_real_numbers(self):
        for bad in (dict(min_quality=float("nan")), dict(max_cost_per_call=float("nan")),
                    dict(in_tokens=-5), dict(out_tokens=-1), dict(max_cost_per_call="0.02")):
            with self.assertRaises(ValueError, msg=str(bad)):
                self.r.choose(label="coding", **bad)

    def test_snapshot_reports_staleness(self):
        c = self.r.choose(label="coding")
        self.assertIn("stale", c.snapshot)

    def test_broken_download_is_not_cached(self):
        import io, urllib.request
        import alb_router
        d = tempfile.mkdtemp()
        class Resp(io.BytesIO):
            headers = {}
            def __enter__(self): return self
            def __exit__(self, *a): pass
        real = urllib.request.urlopen
        urllib.request.urlopen = lambda req, timeout=None: Resp(b'{"tasks":')
        try:
            with self.assertRaises(ValueError):
                alb_router.Router(cache_dir=d).snapshot()
            self.assertFalse(os.path.exists(os.path.join(d, "all.json")))
        finally:
            urllib.request.urlopen = real


if __name__ == "__main__":
    unittest.main()
