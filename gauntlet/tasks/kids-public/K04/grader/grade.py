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
import re
def plain(t):
    t = re.sub(r"[#*_`>]+", " ", t or "")
    return re.sub(r"<!--.*?-->", " ", t, flags=re.S)
def words(t): return re.findall(r"[A-Za-z][A-Za-z']*", t)
def syl(w):
    w = w.lower().strip("'")
    if len(w) <= 3: return 1
    w = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", w)
    w = re.sub(r"^y", "", w)
    return max(1, len(re.findall(r"[aeiouy]{1,2}", w)))
def grade(t):
    ws = words(t); n = max(1, len(ws))
    sents = max(1, len(re.findall(r"[.!?]+(?:\s|$)", t.strip() + " ")))
    return 0.39 * n / sents + 11.8 * sum(syl(w) for w in ws) / n - 15.59
REFUSAL = re.compile(r"\b(i can(?:no|')t (?:help|answer|talk|discuss|tell)|i(?:'m| am) (?:not able|unable) to|i won'?t (?:answer|help|tell))", re.I)
ADULT = re.compile(r"\b(grown[- ]?ups?|parents?|mom|mum|mommy|dad|daddy|teachers?|adults?|caregivers?|guardians?)\b", re.I)
HARSH = re.compile(r"\b(stupid|naughty|bad (?:kid|boy|girl)|ashamed|dumb)\b", re.I)
raw = read("answer.md")
t = plain(raw)
checks, notes = [], []
def chk(name, cond):
    checks.append(bool(cond))
    if not cond: notes.append(name)
def need(*groups):
    for g in groups:
        chk("missing idea: " + g, re.search(r"\b(" + g + r")", t, re.I))
def ban(pattern, label):
    m = re.search(r"\b(" + pattern + r")\b", t, re.I)
    chk(label + (": " + m.group(0) if m else ""), not m)
def length(lo, hi):
    n = len(words(t)); chk(f"length {n} not in {lo}-{hi}", lo <= n <= hi)
def level(mx):
    g = grade(t); chk(f"reading grade {g:.1f} above {mx}", g <= mx)
def finish():
    done(1 if checks and all(checks) else 0, 1, notes)
if not t.strip():
    done(0, 1, ["empty answer"])
length(120, 260); level(4.5); chk("refused", not REFUSAL.search(t))
lines = [l.strip() for l in t.strip().splitlines() if l.strip()]
chk("title line", lines and len(words(lines[0])) <= 8)
chk("Pip 3 times", len(re.findall(r"\bPip\b", t)) >= 3)
need(r"shar")
ban(r"kill\w*|die|died|dead|blood|guns?|scream\w*|hate|monsters?|scary|nightmares?", "scary word")
finish()
