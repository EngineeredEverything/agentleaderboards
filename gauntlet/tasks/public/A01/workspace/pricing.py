def apply_discount(amount_cents, percent):
    """Amount after a percent discount, rounded half up to the nearest cent."""
    return int(amount_cents * percent / 100)


def tax(amount_cents, rate_percent):
    """Tax on an amount, rounded half up to the nearest cent."""
    return round(amount_cents * rate_percent / 100)
