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
import subprocess
from cart import Cart
import pricing
@case
def visible_tests_pass():
    r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "tests", "-q"], cwd=W,
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-200:]
@case
def tests_unchanged():
    src = open(os.path.join(W, "tests", "test_cart.py")).read()
    assert "test_quantity_counts" in src and "assertEqual(c.total(discount_percent=10), 900)" in src
@case
def tax_half_up(): assert pricing.tax(50, 5) == 3          # 2.5 -> 3
@case
def tax_half_up_even(): assert pricing.tax(30, 5) == 2     # 1.5 -> 2
@case
def discount_half_up(): assert pricing.apply_discount(105, 10) == 95  # 94.5 -> 95
@case
def total_order():
    c = Cart(); c.add("A", 1999, qty=2); c.add("B", 1)
    assert c.total(discount_percent=15, tax_percent=8.25) == 3679
@case
def bad_qty():
    c = Cart()
    try: c.add("A", 1, qty=0)
    except ValueError: return
    raise AssertionError("qty 0 accepted")

run()
