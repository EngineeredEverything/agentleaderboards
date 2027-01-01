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
import subprocess
CHECKS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "checks.py")
r = subprocess.run([sys.executable, "-I", CHECKS, W], capture_output=True, text=True, timeout=60)
lines = [l for l in r.stdout.splitlines() if l.startswith(("PASS ", "FAIL "))]
total = int(next((l.split()[1] for l in r.stdout.splitlines() if l.startswith("TOTAL ")), len(lines) or 1))
passed = sum(1 for l in lines if l.startswith("PASS "))
done(passed, total, [l for l in lines if l.startswith("FAIL ")][:10] + ([r.stderr[-300:]] if r.returncode and not lines else []))
