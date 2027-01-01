import json, os, sys
sys.dont_write_bytecode = True
W = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
def done(passed, total, notes=()):
    for n in notes: print("note:", n)
    print(json.dumps({"score": round(passed / total, 4) if total else 0.0, "passed": passed, "total": total}))
    sys.exit(0)
def read(name):
    p = os.path.join(W, name)
    return open(p, encoding="utf-8").read() if os.path.exists(p) else None
import itertools, re
P = ["Ava", "Ben", "Cai", "Dee", "Eli"]; D = ["Mon", "Tue", "Wed", "Thu", "Fri"]
def ok(a):
    d = {p: D.index(a[p]) for p in P}
    return (d["Ava"] < d["Ben"] and d["Cai"] not in (0, 4) and d["Dee"] == d["Cai"] + 1
            and d["Eli"] in (0, 4) and d["Ben"] != 4 and d["Ava"] != 0)
raw = read("answer.json")
try:
    a = json.loads(raw)
    assert set(a) == set(P) and sorted(a.values()) == sorted(D)
except Exception as e:
    done(0, 1, ["no valid answer.json: " + str(e)[:80]])
done(1 if ok(a) else 0, 1)
