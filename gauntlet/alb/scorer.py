"""ALB Score: category-weighted task score with a confidence interval.

ALB Score = 100 x sum over categories of (weight x share of tasks solved in
that category; a task is solved only when every check passes). Weights: coding 35%, agent tool use 30%, reasoning 20%, instruction
following 15%. If a model has no tasks in a category the weights of the rest
are rescaled, and the report says so.

The 95% interval is a stratified bootstrap over tasks (resample tasks within
each category, 2,000 draws), so it shows how much the score depends on which
tasks happened to be in the set.
"""
from __future__ import annotations

import json
import random
from collections import defaultdict
from pathlib import Path

WEIGHTS = {"coding": 0.35, "agent_tool_use": 0.30, "reasoning": 0.20, "instruction_following": 0.15}


def load_results(paths: list[Path]) -> list[dict]:
    out = []
    for p in paths:
        for line in p.read_text().splitlines():
            if line.strip():
                out.append(json.loads(line))
    return out


def _per_task(results: list[dict]) -> dict:
    """model -> category -> task -> mean score over attempts."""
    acc = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    for r in results:
        if r.get("unscored"):
            continue
        # Binary: a task counts only when every check passes. Partial credit
        # stays in results.jsonl as a diagnostic, because an untouched buggy
        # file can already pass some checks.
        acc[r["model_id"]][r["category"]][r["task_id"]].append(1.0 if r.get("passed") else 0.0)
    return {m: {c: {t: sum(v) / len(v) for t, v in ts.items()} for c, ts in cats.items()}
            for m, cats in acc.items()}


def _weighted(cat_scores: dict[str, list[float]]) -> tuple[float, list[str]]:
    present = {c: w for c, w in WEIGHTS.items() if cat_scores.get(c)}
    missing = [c for c in WEIGHTS if c not in present]
    total_w = sum(present.values()) or 1.0
    s = sum(w / total_w * (sum(cat_scores[c]) / len(cat_scores[c])) for c, w in present.items())
    return 100.0 * s, missing


def score(results: list[dict], released: dict[str, str] | None = None,
          created: dict[str, str] | None = None, draws: int = 2000, seed: int = 7) -> list[dict]:
    per = _per_task(results)
    rng = random.Random(seed)
    cost = defaultdict(lambda: [0.0, 0.0, 0])   # projected, actual, solved
    unscored = defaultdict(set)
    for r in results:
        if r.get("unscored"):
            unscored[r["model_id"]].add(r["task_id"])
        c = cost[r["model_id"]]
        c[0] += r.get("cost_projected_usd", 0.0)
        c[1] += r.get("cost_actual_usd", 0.0)
        c[2] += 1 if r.get("passed") else 0
    rows = []
    for model, cats in per.items():
        cat_lists = {c: list(ts.values()) for c, ts in cats.items()}
        point, missing = _weighted(cat_lists)
        boots = []
        for _ in range(draws):
            sample = {c: [rng.choice(v) for _ in v] for c, v in cat_lists.items()}
            boots.append(_weighted(sample)[0])
        boots.sort()
        lo, hi = boots[int(0.025 * draws)], boots[int(0.975 * draws) - 1]
        fresh = None
        if released and created and released.get(model.split(":")[0]):
            rel = released[model.split(":")[0]]
            fresh_lists = {c: [s for t, s in ts.items() if created.get(t, "") > rel] for c, ts in cats.items()}
            fresh_lists = {c: v for c, v in fresh_lists.items() if v}
            if fresh_lists:
                fresh = round(_weighted(fresh_lists)[0], 1)
        n = sum(len(v) for v in cat_lists.values())
        # A task errored on one attempt but scored on another still counts.
        missing_tasks = sorted(unscored[model] - {t for ts in cats.values() for t in ts})
        proj, act, solved = cost[model]
        rows.append({
            "model_id": model, "alb_score": round(point, 1), "ci95": [round(lo, 1), round(hi, 1)],
            "fresh_only_score": fresh, "tasks": n, "solved": solved,
            "categories": {c: round(100 * sum(v) / len(v), 1) for c, v in cat_lists.items()},
            "missing_categories": missing,
            "unscored_tasks": missing_tasks,
            # Not publishable until every task has a real answer.
            "complete": not missing_tasks and not missing,
            "projected_cost_usd": round(proj, 4), "actual_cost_usd": round(act, 4),
            "projected_cost_per_solved_task_usd": (round(proj / solved, 4) if solved else None),
        })
    for model in set(unscored) - set(per):
        rows.append({"model_id": model, "alb_score": None, "ci95": None, "fresh_only_score": None,
                     "tasks": 0, "solved": 0, "categories": {}, "missing_categories": list(WEIGHTS),
                     "unscored_tasks": sorted(unscored[model]), "complete": False,
                     "projected_cost_usd": 0.0, "actual_cost_usd": 0.0,
                     "projected_cost_per_solved_task_usd": None})
    rows.sort(key=lambda r: -(r["alb_score"] if r["alb_score"] is not None else -1))
    return rows
