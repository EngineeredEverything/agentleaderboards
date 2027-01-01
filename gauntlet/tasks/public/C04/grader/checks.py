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
from lru import LRUCache
@case
def evicts_lru():
    c = LRUCache(2); c.put("a", 1); c.put("b", 2); c.put("c", 3)
    assert c.get("a") is None and c.get("b") == 2 and c.get("c") == 3
@case
def get_refreshes():
    c = LRUCache(2); c.put("a", 1); c.put("b", 2); c.get("a"); c.put("c", 3)
    assert c.get("b") is None and c.get("a") == 1
@case
def update_refreshes():
    c = LRUCache(2); c.put("a", 1); c.put("b", 2); c.put("a", 9); c.put("c", 3)
    assert c.get("a") == 9 and c.get("b") is None
@case
def contains_no_refresh():
    c = LRUCache(2); c.put("a", 1); c.put("b", 2); assert "a" in c; c.put("c", 3)
    assert "a" not in c and len(c) == 2
@case
def bad_capacity():
    try: LRUCache(0)
    except ValueError: return
    raise AssertionError
@case
def none_value():
    c = LRUCache(1); c.put("k", None); assert "k" in c and len(c) == 1

run()
