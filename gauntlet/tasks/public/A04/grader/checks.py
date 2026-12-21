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
@case
def visible_tests_pass():
    import subprocess
    r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "tests", "-q"], cwd=W,
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-300:]
@case
def tests_unchanged():
    src = open(os.path.join(W, "tests", "test_stats.py")).read()
    assert 'test_ties_alphabetical' in src
from tokens import words
from stats import top_words, average_word_length
@case
def apostrophes(): assert words("Don't stop, it's 9 o'clock") == ["don't", "stop", "it's", "9", "o'clock"]
@case
def quotes_not_words(): assert words("'hello' world'") == ["hello", "world"]
@case
def ties(): assert top_words("z y x z y x w", 3) == [("x", 2), ("y", 2), ("z", 2)]
@case
def avg(): assert average_word_length("I am here") == 2.33 and average_word_length("!!!") == 0.0

run()
