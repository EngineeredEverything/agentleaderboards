import os, sys, traceback
sys.dont_write_bytecode = True
W = sys.argv[1]
sys.path.insert(0, W)
CASES = []
def case(f): CASES.append(f); return f
def run():
    print("TOTAL", len(CASES))
    for f in CASES:
        try:
            f(); print("PASS", f.__name__)
        except Exception as e:
            print("FAIL", f.__name__, type(e).__name__, str(e)[:120])
@case
def visible_tests_pass():
    import subprocess
    r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "tests", "-q"], cwd=W,
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-300:]
from inventory import Item, reorder_point, order_quantity
from planner import plan
@case
def at_point_orders(): assert order_quantity(Item("a", 18, 2.5, 4)) == 67
@case
def packs(): assert order_quantity(Item("a", 0, 1, 2, pack_size=12)) == 36
@case
def float_exact(): assert reorder_point(Item("a", 0, 0.1, 7)) == 1 and reorder_point(Item("a", 0, 0.3, 7)) == 3
@case
def plan_order(): assert plan([Item("b", 0, 1, 0), Item("a", 0, 1, 0), Item("c", 0, 2, 0)]) == [("c", 60), ("a", 30), ("b", 30)]

run()
