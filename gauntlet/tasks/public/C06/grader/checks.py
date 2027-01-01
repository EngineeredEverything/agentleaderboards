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
from semver import compare, sort_versions
@case
def core(): assert compare("1.10.0", "1.9.9") == 1 and compare("2.0.0", "2.0.0") == 0
@case
def pre_before_release(): assert compare("1.0.0-alpha", "1.0.0") == -1 and compare("1.0.0", "1.0.0-alpha") == 1
@case
def build_ignored(): assert compare("1.0.0+a", "1.0.0+b") == 0
@case
def spec_order():
    seq = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2",
           "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"]
    for a, b in zip(seq, seq[1:]):
        assert compare(a, b) == -1, (a, b)
@case
def sorting():
    assert sort_versions(["1.0.0", "0.9.0", "1.0.0-rc.1", "1.0.0+x"]) == ["0.9.0", "1.0.0-rc.1", "1.0.0", "1.0.0+x"]
@case
def invalid():
    for bad in ("1.2", "01.2.3", "1.2.3-", "1.2.3-a..b", "v1.2.3", "1.2.3-01"):
        try: compare(bad, "1.0.0")
        except ValueError: continue
        raise AssertionError(bad)

run()
