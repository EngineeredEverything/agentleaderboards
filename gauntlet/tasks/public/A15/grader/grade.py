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
EXPECT = json.loads("{\"flags\": {\"beta\": true, \"dark_mode\": true}, \"limits\": {\"rps\": 80, \"burst\": 100}, \"name\": \"atlas\", \"notes\": \"tuned for load test\", \"owners\": [\"ana\", \"kai\", \"lee\"], \"version\": \"1.5.0\"}")
raw = read("merged.json")
try: r = json.loads(raw)
except Exception: done(0, 2, ["no valid merged.json"])
content = r == EXPECT
order = list(r) == sorted(r) if isinstance(r, dict) else False
done(int(content) + int(order and content), 2, ([] if content else ["content"]) + ([] if order else ["key order"]))
