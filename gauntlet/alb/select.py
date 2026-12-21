"""Keep the tasks that best separate models; drop the ones that don't.

The idea follows tinyBenchmarks (Polo et al., 2024): a small, well-chosen set
predicts the full-set score closely. With only 12 or so models per run a full
IRT fit is too noisy, so v0 uses classical item analysis, which needs no extra
packages and is easy to check by hand:

  difficulty      share of models that solved the task (mean score)
  discrimination  item-rest correlation: does solving this task go with a high
                  score on the rest of the set?

A task every model passes or every model fails tells us nothing and costs the
same as a useful one, so it is flagged for retirement. Selection keeps each
category's share of tasks so the ALB weights still mean the same thing. Switch
to a 2-parameter IRT fit once results from about 30 models exist.
"""
from __future__ import annotations

import math
from collections import defaultdict


def _corr(xs, ys):
    n = len(xs)
    if n < 3:
        return 0.0
    mx, my = sum(xs) / n, sum(ys) / n
    sx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    sy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if sx == 0 or sy == 0:
        return 0.0
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / (sx * sy)


def item_stats(results: list[dict]) -> list[dict]:
    grid = defaultdict(dict)   # task -> model -> score
    cat = {}
    for r in results:
        if r.get("unscored"):
            continue
        grid[r["task_id"]].setdefault(r["model_id"], []).append(1.0 if r.get("passed") else 0.0)
        cat[r["task_id"]] = r["category"]
    grid = {t: {m: sum(v) / len(v) for m, v in ms.items()} for t, ms in grid.items()}
    models = sorted({m for ms in grid.values() for m in ms})
    totals = {m: sum(grid[t].get(m, 0.0) for t in grid) for m in models}
    out = []
    for t, ms in grid.items():
        xs = [ms.get(m, 0.0) for m in models]
        rest = [totals[m] - ms.get(m, 0.0) for m in models]
        p = sum(xs) / len(xs)
        out.append({"task_id": t, "category": cat[t], "difficulty": round(p, 3),
                    "discrimination": round(_corr(xs, rest), 3),
                    "flag": ("everyone passes" if p >= 0.999 else "everyone fails" if p <= 0.001 else "")})
    return sorted(out, key=lambda s: (s["category"], -s["discrimination"]))


def select(stats: list[dict], keep: int) -> list[str]:
    by_cat = defaultdict(list)
    for s in stats:
        by_cat[s["category"]].append(s)
    total = len(stats)
    chosen = []
    for c, items in by_cat.items():
        quota = max(1, round(keep * len(items) / total))
        useful = [s for s in items if not s["flag"]] or items
        useful.sort(key=lambda s: -s["discrimination"])
        chosen += [s["task_id"] for s in useful[:quota]]
    return sorted(chosen)
