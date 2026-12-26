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
EXPECT = json.loads("{\"full_at\": \"10:05\", \"litres_per_hour\": 4300}")
try: r = json.loads(read("answer.json"))
except Exception: done(0, 1, ["no valid answer.json"])
def same(a, b):
    if isinstance(b, float) or isinstance(a, float):
        try: return abs(float(a) - float(b)) < 1e-6
        except Exception: return False
    if isinstance(b, dict):
        return isinstance(a, dict) and set(a) == set(b) and all(same(a[k], b[k]) for k in b)
    if isinstance(b, list):
        return isinstance(a, list) and len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    return a == b
done(1 if same(r, EXPECT) else 0, 1)
