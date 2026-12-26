import math
from dataclasses import dataclass


@dataclass
class Item:
    sku: str
    on_hand: int
    daily_use: float
    lead_days: int
    safety_days: int = 3
    pack_size: int = 1


def reorder_point(item):
    """Stock level at which to reorder: daily_use * (lead_days + safety_days), rounded up to a whole unit."""
    return math.ceil(item.daily_use * (item.lead_days + item.safety_days) - 1e-9)


def order_quantity(item, cover_days=30):
    """How many units to order now. 0 if on_hand is above the reorder point. Otherwise enough to bring stock
    up to daily_use * (lead_days + cover_days), rounded UP to a whole number of packs (pack_size units each)."""
    if item.on_hand > reorder_point(item):
        return 0
    need = item.daily_use * (item.lead_days + cover_days) - item.on_hand
    if need <= 0:
        return 0
    return math.ceil(need / item.pack_size - 1e-9) * item.pack_size
