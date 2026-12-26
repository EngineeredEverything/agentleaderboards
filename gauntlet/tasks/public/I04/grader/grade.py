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
raw = read("order.csv")
expect = "sku_name,qty,unit_price,line_total\n\"Gadget \"\"Pro\"\"\",1,120.00,120.00\n\"Widget, large\",3,4.50,13.50\nBolt,100,0.05,5.00\nNut,250,0.02,5.00\n"
done(1 if raw == expect else 0, 1, [] if raw == expect else ["mismatch"])
