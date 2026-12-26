from decimal import Decimal, ROUND_HALF_UP


def _half_up(x):
    return int(x.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def apply_discount(amount_cents, percent):
    """Amount after a percent discount, rounded half up to the nearest cent."""
    return _half_up(Decimal(amount_cents) * (Decimal(100) - Decimal(str(percent))) / Decimal(100))


def tax(amount_cents, rate_percent):
    """Tax on an amount, rounded half up to the nearest cent."""
    return _half_up(Decimal(amount_cents) * Decimal(str(rate_percent)) / Decimal(100))
