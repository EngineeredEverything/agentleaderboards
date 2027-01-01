"""Per-model prices, read from the site's own /api/v1/models.json.

`cost()` answers "what would this call cost at list price?", so a dry run on a
free variant (model:free) still projects what the paid model would cost.
"""
from __future__ import annotations

import json
from pathlib import Path

BATCH_DISCOUNT = 0.5  # OpenRouter batch API: "generally 50% of the standard price"


class PriceTable:
    def __init__(self, models_json: Path, overrides: dict | None = None):
        self.p: dict[str, dict] = {}
        if models_json.exists():
            for m in json.loads(models_json.read_text()).get("models", []):
                if m.get("price_input_per_mtok") is None or m.get("price_output_per_mtok") is None:
                    continue
                self.p[m["id"]] = {
                    "in": float(m["price_input_per_mtok"]),
                    "out": float(m["price_output_per_mtok"]),
                    # Not every model lists cache prices yet; fall back to the
                    # input price, which over-estimates rather than under.
                    "cache_read": m.get("price_cache_read_per_mtok"),
                    "cache_write": m.get("price_cache_write_per_mtok"),
                }
        self.p.update(overrides or {})

    def add_openrouter_catalog(self, path: Path) -> int:
        """Fill gaps from a saved copy of https://openrouter.ai/api/v1/models
        (prices there are USD per token). Site prices win where both exist."""
        n = 0
        for m in json.loads(Path(path).read_text()).get("data", []):
            mid, pr = m.get("id", ""), m.get("pricing") or {}
            if ":" in mid or mid in self.p or pr.get("prompt") is None or pr.get("completion") is None:
                continue
            try:
                rates = {"in": float(pr["prompt"]) * 1e6, "out": float(pr["completion"]) * 1e6,
                         "cache_read": (float(pr["input_cache_read"]) * 1e6 if pr.get("input_cache_read") else None),
                         "cache_write": (float(pr["input_cache_write"]) * 1e6 if pr.get("input_cache_write") else None)}
            except (TypeError, ValueError):
                continue
            if rates["in"] <= 0 and rates["out"] <= 0:
                continue
            self.p[mid] = rates
            n += 1
        return n

    def known(self, model: str) -> bool:
        return self._base(model) in self.p

    @staticmethod
    def _base(model: str) -> str:
        return model.split(":", 1)[0]

    def rates(self, model: str) -> dict | None:
        return self.p.get(self._base(model))

    def cost(self, model, uncached_in, cache_read, cache_write, output, batch=False) -> float:
        r = self.rates(model)
        if not r:
            return 0.0
        cr = r["cache_read"] if r.get("cache_read") is not None else r["in"]
        cw = r["cache_write"] if r.get("cache_write") is not None else r["in"]
        usd = (uncached_in * r["in"] + cache_read * cr + cache_write * cw + output * r["out"]) / 1e6
        return usd * (BATCH_DISCOUNT if batch else 1.0)
