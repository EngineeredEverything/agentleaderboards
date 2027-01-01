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
from wrap import wrap
@case
def greedy(): assert wrap("the quick brown fox jumps", 10) == ["the quick", "brown fox", "jumps"]
@case
def exact_fit(): assert wrap("abc def", 7) == ["abc def"]
@case
def paragraphs(): assert wrap("one two\n\n\n  three\nfour", 8) == ["one two", "", "three", "four"]
@case
def long_word(): assert wrap("supercalifragilistic ok", 8) == ["supercal", "ifragili", "stic ok"]
@case
def blank(): assert wrap("   \n\n ", 5) == [] and wrap("", 3) == []
@case
def bad_width():
    try: wrap("x", 0)
    except ValueError: return
    raise AssertionError
@case
def no_trailing(): assert all(l == l.rstrip() for l in wrap("a b c d e f g h", 3))

run()
