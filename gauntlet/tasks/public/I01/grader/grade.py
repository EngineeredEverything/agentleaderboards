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
raw = read("release.json")
checks, notes = [], []
try:
    r = json.loads(raw)
except Exception:
    done(0, 1, ["no valid release.json"])
def chk(name, cond):
    checks.append(bool(cond))
    if not cond: notes.append(name)
chk("keys", isinstance(r, dict) and set(r) == {"version", "date", "breaking", "changes"})
chk("version", r.get("version") == "2.4.0")
chk("date", r.get("date") == "2026-12-21")
chk("breaking", r.get("breaking") is False)
ch = r.get("changes")
chk("changes count", isinstance(ch, list) and 3 <= len(ch) <= 5)
ch = ch if isinstance(ch, list) else []
chk("change keys", all(isinstance(c, dict) and set(c) == {"type", "text"} for c in ch))
chk("types", all(c.get("type") in ("added", "fixed", "removed") for c in ch if isinstance(c, dict)))
texts = [c.get("text") for c in ch if isinstance(c, dict)]
chk("text length", all(isinstance(t, str) and 10 <= len(t) <= 80 for t in texts))
chk("no period", all(isinstance(t, str) and not t.endswith(".") for t in texts))
chk("has fixed", any(isinstance(c, dict) and c.get("type") == "fixed" for c in ch))
chk("unique", len(set(map(str, texts))) == len(texts))
# all-or-nothing: instruction following means every rule
done(1 if all(checks) else 0, 1, notes)
