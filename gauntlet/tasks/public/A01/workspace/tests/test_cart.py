import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cart import Cart


class CartTests(unittest.TestCase):
    def test_quantity_counts(self):
        c = Cart(); c.add("A", 250, qty=3)
        self.assertEqual(c.subtotal(), 750)

    def test_discount(self):
        c = Cart(); c.add("A", 1000)
        self.assertEqual(c.total(discount_percent=10), 900)

    def test_no_discount_no_tax(self):
        c = Cart(); c.add("A", 199, qty=2)
        self.assertEqual(c.total(), 398)


if __name__ == "__main__":
    unittest.main()
