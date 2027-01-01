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
import timeutil as m
from datetime import timezone, timedelta
@case
def naive_vs_aware(): assert m.is_before("2026-01-01T10:00:00", "2026-01-01T12:00:00+01:00")
@case
def zulu(): assert m.parse_ts("2026-03-01T00:00:00Z").utcoffset() == timedelta(0)
@case
def offset_equal_instant(): assert not m.is_before("2026-01-01T12:00:00+02:00", "2026-01-01T10:00:00Z")
@case
def naive_is_utc(): assert m.parse_ts("2026-01-01T09:30:00").hour == 9
@case
def offset_converted(): assert m.parse_ts("2026-01-01T09:30:00-05:00").hour == 14
@case
def sort_mixed():
    ev = [{"id": 1, "at": "2026-05-01T10:00:00+03:00"}, {"id": 2, "at": "2026-05-01T08:00:00Z"},
          {"id": 3, "at": "2026-05-01T06:30:00"}]
    assert [e["id"] for e in m.sort_events(ev)] == [3, 1, 2]
@case
def sort_stable():
    ev = [{"id": "a", "at": "2026-05-01T10:00:00Z"}, {"id": "b", "at": "2026-05-01T12:00:00+02:00"}]
    assert [e["id"] for e in m.sort_events(ev)] == ["a", "b"]
@case
def not_before_self(): assert not m.is_before("2026-01-01T00:00:00Z", "2026-01-01T00:00:00")

run()
