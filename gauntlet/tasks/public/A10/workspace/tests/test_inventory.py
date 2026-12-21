import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from inventory import Item, reorder_point, order_quantity
from planner import plan


class T(unittest.TestCase):
    def test_reorder_point(self):
        self.assertEqual(reorder_point(Item("a", 0, 2.5, 4)), 18)

    def test_above_point(self):
        self.assertEqual(order_quantity(Item("a", 100, 2, 4)), 0)

    def test_plan(self):
        self.assertEqual(plan([Item("a", 0, 1, 1), Item("b", 100, 1, 1)]), [("a", 31)])


if __name__ == "__main__":
    unittest.main()
