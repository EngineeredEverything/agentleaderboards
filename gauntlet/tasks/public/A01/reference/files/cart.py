from pricing import apply_discount, tax


class Cart:
    def __init__(self):
        self.items = []

    def add(self, sku, price_cents, qty=1):
        if qty <= 0:
            raise ValueError("qty must be positive")
        self.items.append((sku, price_cents, qty))

    def subtotal(self):
        return sum(price * qty for _, price, qty in self.items)

    def total(self, discount_percent=0, tax_percent=0):
        """Discount first, then tax on the discounted amount."""
        sub = apply_discount(self.subtotal(), discount_percent)
        return sub + tax(sub, tax_percent)
