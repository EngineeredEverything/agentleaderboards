// Run: node --test sdk/js/test/  (checks the JS router gives the same answers as the Python one)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Router, classify } from "../alb-router.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SNAP = path.join(here, "..", "..", "..", "api", "v1", "route", "all.json");
const PY = path.join(here, "..", "..", "python", "alb_router.py");
const snapshot = JSON.parse(readFileSync(SNAP, "utf8"));

const CASES = [
  { prompt: "Traceback (most recent call last):\n  File \"app.py\", line 3\nKeyError: 'id'" },
  { prompt: "Write a short poem about the tide" },
  { prompt: "Extract the invoice number and total and return only valid JSON" },
  { prompt: "Solve for x: 3x + 7 = 22, then prove it is unique" },
  { prompt: "hello there" },
  { label: "coding", maxCost: 0.02, minQuality: 0.9 },
  { label: "agentic", minQuality: 0.9 },
  { label: "chat", minQuality: 0.6 },
];

function py(c) {
  const args = [PY, c.prompt || "", "--snapshot", SNAP];
  if (c.label) args.push("--label", c.label);
  if (c.maxCost != null) args.push("--max-cost", String(c.maxCost));
  if (c.minQuality != null) args.push("--min-quality", String(c.minQuality));
  return JSON.parse(execFileSync("python3", ["-I", ...args], { encoding: "utf8" }));
}

for (const c of CASES) {
  test(`same pick as Python: ${c.label || c.prompt.slice(0, 30)}`, async () => {
    const r = new Router({ snapshot });
    const js = await r.choose({ prompt: c.prompt, label: c.label, maxCostPerCall: c.maxCost, minQuality: c.minQuality });
    const p = py(c);
    assert.equal(js.label, p.label);
    assert.equal(js.model, p.model);
    assert.deepEqual(js.fallbacks, p.fallbacks);
    assert.equal(js.est_cost_per_call, p.est_cost_per_call);
  });
}

test("classify matches labels", () => {
  assert.equal(classify("book a table", { tools: [{ type: "function" }] }).label, "agentic");
  assert.equal(classify("hello").difficulty, "easy");
});

test("limits must be real numbers, and an empty allow list allows nothing", async () => {
  const r = new Router({ snapshot, fetchImpl: null, maxAgeMs: 1e12 });
  for (const bad of [{ minQuality: NaN }, { maxCostPerCall: NaN }, { inTokens: -5 }, { outTokens: -1 }, { maxCostPerCall: "0.02" }]) {
    await assert.rejects(r.choose({ label: "coding", ...bad }), /must be a number/, JSON.stringify(bad));
  }
  assert.equal((await r.choose({ label: "coding", allow: [] })).model, null);
  assert.equal((await r.choose({ label: "coding", providers: [] })).model, null);
  assert.equal(typeof (await r.choose({ label: "coding" })).snapshot.stale, "boolean");
});
