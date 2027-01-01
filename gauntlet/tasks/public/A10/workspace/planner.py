from inventory import order_quantity


def plan(items, cover_days=30):
    """List of (sku, qty) for items that need ordering, largest qty first, ties by sku."""
    raise NotImplementedError
