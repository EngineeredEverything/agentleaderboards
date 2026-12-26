from inventory import order_quantity


def plan(items, cover_days=30):
    """List of (sku, qty) for items that need ordering, largest qty first, ties by sku."""
    out = [(it.sku, order_quantity(it, cover_days)) for it in items]
    return sorted([o for o in out if o[1] > 0], key=lambda o: (-o[1], o[0]))
