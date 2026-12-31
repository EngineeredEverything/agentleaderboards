#!/usr/bin/env python3
"""Agentleaderboards Gauntlet, v0.

  python3 gauntlet/run.py selftest
      Every task: the reference answer must pass and an empty answer must fail.

  python3 gauntlet/run.py run --mode mock --models mock/oracle mock/blank mock/noisy-60
      $0 offline run of the whole pipeline.

  OPENROUTER_API_KEY=... python3 gauntlet/run.py run --mode free --models some/model:free ...
      $0 run on OpenRouter's free model variants. Logs real token counts and
      projects what the paid version of each model would have cost.

  python3 gauntlet/run.py run --mode paid ...
      Refused unless ALB_ALLOW_PAID=1 and --max-spend are set. Only for a run
      whose budget has been approved.

  python3 gauntlet/run.py score  --results out/*/results.jsonl
  python3 gauntlet/run.py select --results ... --keep 40
  python3 gauntlet/run.py batch-export --models a/b c/d --out batch/
  python3 gauntlet/run.py project --log out/x/token_log.csv --models a/b c/d

  python3 gauntlet/run.py board --mode mock
      $0 agent board run: harness x model pairs on the agent tasks, every call
      through the metering proxy (alb/meter.py), against a fake upstream.
  python3 gauntlet/run.py board --mode paid --harnesses alb-minimal aider ... --models a/b ... --max-spend 50
      Real board. Refused unless ALB_ALLOW_PAID=1 and --max-spend are set.
  python3 gauntlet/run.py board-score --results out/<run>/board_results.jsonl
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
from collections import defaultdict
from pathlib import Path

BASE = Path(__file__).resolve().parent
REPO = BASE.parent
sys.path.insert(0, str(BASE))

from alb import scorer, select as sel                          # noqa: E402
from alb.clients import MockClient, OpenRouterClient, is_free_model  # noqa: E402
from alb.prices import PriceTable                              # noqa: E402
from alb.runner import SYSTEM, Runner                          # noqa: E402
from alb.tasks import default_roots, load_tasks                # noqa: E402

MODELS_JSON = REPO / "api" / "v1" / "models.json"


def _tasks(args):
    roots = [Path(r) for r in args.tasks] if getattr(args, "tasks", None) else default_roots(BASE)
    only = set(args.only) if getattr(args, "only", None) else None
    return load_tasks(roots, only)


def cmd_selftest(args):
    tasks = _tasks(args)
    client = MockClient({t.prompt: t for t in tasks})
    out = Path(args.out or f"/tmp/alb-selftest-{int(time.time())}")
    r = Runner(client, PriceTable(MODELS_JSON), "selftest", out)
    bad = 0
    for t in tasks:
        good = r.run_one(t, "mock/oracle")
        blank = r.run_one(t, "mock/blank")
        ok = good.passed and not blank.passed
        bad += not ok
        print(f"{'OK  ' if ok else 'FAIL'} {t.id:<6} {t.category:<22} {t.kind:<6} "
              f"reference={good.score:.2f} blank={blank.score:.2f}"
              + ("" if ok else f"\n      {good.detail[-400:]}"))
    print(f"\n{len(tasks) - bad}/{len(tasks)} tasks grade correctly")
    return 1 if bad else 0


def cmd_run(args):
    tasks = _tasks(args)
    if args.mode == "mock":
        bad = [m for m in args.models if not m.startswith("mock/")]
        if bad:
            sys.exit(f"mock mode takes mock/ models only: {bad}")
        client = MockClient({t.prompt: t for t in tasks})
    else:
        if args.mode == "free":
            bad = [m for m in args.models if not is_free_model(m)]
            if bad:
                sys.exit(f"free mode takes :free models only: {bad}")
        else:
            if os.environ.get("ALB_ALLOW_PAID") != "1" or not args.max_spend:
                sys.exit("paid mode needs ALB_ALLOW_PAID=1 and --max-spend (an approved budget)")
        client = OpenRouterClient()
    prices = _prices(args)
    if args.mode != "mock":
        unpriced = [m for m in args.models if not prices.known(m)]
        if unpriced:
            print("warning: no paid price on file for " + ", ".join(unpriced) + "; their token logs can't be "
                  "projected. Pass --price-catalog with a saved copy of openrouter.ai/api/v1/models, or pick "
                  "free models that have a paid sibling.", file=sys.stderr)
    by_id = {t.id: t for t in tasks}
    if args.retry_errors:
        prev = Path(args.retry_errors)
        run_id = prev.parent.name
        out = prev.parent
        done_ok = {(r["model_id"], r["task_id"], r["attempt"]) for r in scorer.load_results([prev]) if not r.get("unscored")}
        todo = sorted({(r["model_id"], r["task_id"], r["attempt"]) for r in scorer.load_results([prev])
                       if r.get("unscored")} - done_ok)
        todo = [(m, by_id[t], a) for m, t, a in todo if t in by_id and m in args.models]
    else:
        run_id = args.run_id or time.strftime("%Y%m%d-%H%M%S") + f"-{args.mode}"
        out = Path(args.out) / run_id
        todo = [(m, t, a) for m in args.models for t in tasks for a in range(1, args.attempts + 1)]
    runner = Runner(client, prices, run_id, out, max_spend_usd=args.max_spend or 0.0)
    cfg = out / ("config.json" if not args.retry_errors else f"config-retry-{int(time.time())}.json")
    cfg.write_text(json.dumps({
        "run_id": run_id, "mode": args.mode, "models": args.models, "attempts": args.attempts,
        "tasks": sorted({t.id for _, t, _ in todo}), "system_prompt": SYSTEM, "temperature": 0,
        "gateway": "openrouter" if args.mode != "mock" else "mock",
        "sandbox": os.environ.get("ALB_SANDBOX", "local"),
        "docker_image": (os.environ.get("ALB_DOCKER_IMAGE", "python:3.12-slim")
                         if os.environ.get("ALB_SANDBOX") == "docker" else None),
        "retry_of": args.retry_errors, "started": time.time()}, indent=2))
    errors = 0
    for model, t, a in todo:
        res = runner.run_one(t, model, a)
        errors += res.unscored
        print(f"{model:<40} {t.id:<6} try {a}  " + ("UNSCORED (gateway error)" if res.unscored else f"score={res.score:.2f}")
              + f"  turns={res.turns:<2} projected=${res.cost_projected_usd:.4f}" + (f"  [{res.error[:80]}]" if res.error else ""))
    print(f"\nresults: {out}/results.jsonl\ntoken log: {out}/token_log.csv\nspent (gateway-reported): ${runner.spent:.4f}")
    if errors:
        print(f"{errors} task(s) unscored because the gateway or provider failed. They are left out of the score. "
              f"Re-run them with: --retry-errors {out}/results.jsonl")


def _prices(args):
    prices = PriceTable(MODELS_JSON)
    if getattr(args, "price_catalog", None):
        prices.add_openrouter_catalog(Path(args.price_catalog))
    return prices


def cmd_score(args):
    results = scorer.load_results([Path(p) for p in args.results])
    released = {}
    if MODELS_JSON.exists():
        released = {m["id"]: m.get("released", "") for m in json.loads(MODELS_JSON.read_text())["models"]}
    created = {t.id: t.created_at for t in _tasks(args)}
    rows = scorer.score(results, released, created)
    print(json.dumps(rows, indent=2))


def cmd_select(args):
    results = scorer.load_results([Path(p) for p in args.results])
    stats = sel.item_stats(results)
    for s in stats:
        print(f"{s['task_id']:<6} {s['category']:<22} solved={s['difficulty']:.2f} "
              f"discrimination={s['discrimination']:+.2f} {s['flag']}")
    print("\nkeep:", " ".join(sel.select(stats, args.keep)))


def cmd_batch_export(args):
    """Write OpenRouter batch request bodies for the single-turn tasks (about
    half price). Nothing is sent. Body shape per OpenRouter's Sept 2026
    announcement: {endpoint, model, requests:[{custom_id, body}]}; check it
    against their docs before the first paid use."""
    tasks = [t for t in _tasks(args) if t.batchable]
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for model in args.models:
        body = {"endpoint": "/v1/chat/completions", "model": model, "requests": [
            {"custom_id": f"{t.id}:1", "body": {"model": model, "temperature": 0, "max_tokens": 16000,
             "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": t.prompt}]}}
            for t in tasks]}
        p = out / (model.replace("/", "__").replace(":", "_") + ".json")
        p.write_text(json.dumps(body, indent=1))
        print(f"{p}  ({len(tasks)} requests)")


def cmd_project(args):
    """Project a run's cost at list price from a real token log.

    Uses the mean tokens per task per category seen in the log, scales to the
    task mix asked for, and prices each model, batch discount on single-turn
    tasks. This is how January's budget estimate gets real numbers."""
    rows = list(csv.DictReader(open(args.log)))
    per_task = defaultdict(lambda: defaultdict(lambda: [0, 0, 0, 0]))  # model->(cat,batch)->...
    seen = defaultdict(set)
    for r in rows:
        key = (r["category"], r["batchable"] == "True")
        acc = per_task[r["model_id"]][key]
        acc[0] += int(r["uncached_input"]) + int(r["cache_read"]) + int(r["cache_write"])
        acc[1] += int(r["output_ex_reasoning"]) + int(r["reasoning"])
        seen[(r["model_id"], key)].add((r["task_id"], r["attempt"]))
    prices = _prices(args)
    mix = json.loads(args.mix)
    total = 0.0
    missing = [m for m in args.models if not prices.known(m)]
    for model in args.models:
        if model in missing:
            print(f"{model:<40} {'—':>9}  no price on file; left out of the total")
            continue
        src = args.token_source or model
        m_total = 0.0
        for (cat, batch), acc in per_task.get(src, {}).items():
            n = len(seen[(src, (cat, batch))]) or 1
            tin, tout = acc[0] / n, acc[1] / n
            per = prices.cost(model, tin, 0, 0, tout, batch=batch and not args.no_batch)
            m_total += per * mix.get(cat, 0)
        total += m_total
        print(f"{model:<40} ${m_total:8.4f}")
    print(f"{'total':<40} ${total:8.4f}" + (f"  (incomplete: {len(missing)} model(s) unpriced)" if missing else ""))
    return 1 if missing else 0


def cmd_board(args):
    from alb import board as bd, harnesses
    from alb.meter import MeterProxy
    tasks = [t for t in _tasks(args) if t.kind == "agent"]
    if args.limit_tasks:
        tasks = tasks[: args.limit_tasks]
    if not tasks:
        sys.exit("no agent tasks found")
    hs = args.harnesses or (["mock-careful", "mock-quick"] if args.mode == "mock" else harnesses.DEFAULT_BOARD)
    for h in hs:
        harnesses.get(h)
    fake = None
    if args.mode == "mock":
        from alb.fake_upstream import FakeUpstream
        models = args.models or ["mock/strong", "mock/mid", "mock/weak"]
        fake = FakeUpstream()
        proxy = MeterProxy(fake.url, "fake-key", total_cap_usd=args.max_spend or 1.0, paid_guard=False)
    else:
        models = args.models
        if not models:
            sys.exit("--models is required outside mock mode")
        if args.mode == "free":
            bad = [m for m in models if not is_free_model(m)]
            if bad:
                sys.exit(f"free mode takes :free models only: {bad}")
        elif os.environ.get("ALB_ALLOW_PAID") != "1" or not args.max_spend:
            sys.exit("paid mode needs ALB_ALLOW_PAID=1 and --max-spend (an approved budget)")
        key = os.environ.get("OPENROUTER_API_KEY", "")
        if not key:
            sys.exit("OPENROUTER_API_KEY is not set")
        unverified = [h for h in hs if not harnesses.get(h).verified and harnesses.get(h).kind == "external"]
        if unverified and args.mode == "paid" and not args.allow_unverified:
            sys.exit(f"harnesses not yet proven in a free smoke run: {unverified} (run --mode free first)")
        prices = _prices(args)
        # Free models cost $0, so a $0 cap would stop the board before its first call.
        cap = args.max_spend if args.mode == "paid" else (args.max_spend or 0.01)
        proxy = MeterProxy("https://openrouter.ai/api/v1", key, total_cap_usd=cap,
                           price_fn=lambda m, u, cr, cw, o: prices.cost(m, u, cr, cw, o),
                           host=args.proxy_host)
    proxy.start()
    run_id = args.run_id or time.strftime("board-%Y%m%d-%H%M%S")
    out = Path(args.out) / run_id
    b = bd.Board(proxy, run_id, out, per_run_cap_usd=args.run_cap, mode=args.mode)
    plan = [(h, m, t, a) for h in hs for m in models for t in tasks for a in range(1, args.attempts + 1)]
    todo = []
    print(f"{len(plan)} runs: {len(hs)} harnesses x {len(models)} models x {len(tasks)} tasks x {args.attempts}")
    try:
        for i, (h, m, t, a) in enumerate(plan, 1):
            if proxy.spent() >= proxy.total_cap:
                print(f"board spend cap ${proxy.total_cap:.2f} reached after {i - 1} runs; stopping")
                break
            r = b.run_one(t, h, m, a)
            print(f"[{i}/{len(plan)}] {h:<14} {m:<32} {t.id} #{a} {'PASS' if r.passed else 'fail'}"
                  f"{' (unscored)' if r.unscored else ''} ${r.cost_usd:.4f}  total ${proxy.spent():.2f}")
            if r.unscored:
                todo.append((h, m, t, a))
        # Attempts spoiled by rate limits or gateway errors say nothing about the pair: try them again.
        for rnd in range(args.retries):
            if not todo or proxy.spent() >= proxy.total_cap:
                break
            print(f"retry round {rnd + 1}: {len(todo)} unscored attempts, after {args.retry_wait}s")
            time.sleep(args.retry_wait)
            again, todo = todo, []
            for h, m, t, a in again:
                if proxy.spent() >= proxy.total_cap:
                    break
                r = b.run_one(t, h, m, a)
                print(f"[retry] {h:<14} {m:<32} {t.id} #{a} {'PASS' if r.passed else 'fail'}"
                      f"{' (unscored)' if r.unscored else ''} ${r.cost_usd:.4f}  total ${proxy.spent():.2f}")
                if r.unscored:
                    todo.append((h, m, t, a))
    finally:
        proxy.stop()
        if fake:
            fake.stop()
    if not b.path.exists():
        print("no attempts ran; nothing to score")
        return 1
    board = bd.score(scorer.load_results([b.path]))
    (out / "board.json").write_text(json.dumps(board, indent=2))
    (out / "board.md").write_text(bd.markdown(board) + "\n")
    (out / "agent-results.json").write_text(json.dumps(bd.agent_results(board, time.strftime("%Y-%m-%d")), indent=2))
    print(bd.markdown(board))
    print(f"\nspent ${proxy.spent():.4f}; results in {out}")


def cmd_board_score(args):
    from alb import board as bd
    board = bd.score(scorer.load_results([Path(p) for p in args.results]))
    print(json.dumps(board, indent=2) if args.json else bd.markdown(board))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    def common(p):
        p.add_argument("--tasks", nargs="*", help="task roots (default: tasks/public + $ALB_PRIVATE_TASKS)")
        p.add_argument("--only", nargs="*")
    p = sub.add_parser("selftest"); common(p); p.add_argument("--out"); p.set_defaults(f=cmd_selftest)
    p = sub.add_parser("run"); common(p)
    p.add_argument("--mode", choices=["mock", "free", "paid"], required=True)
    p.add_argument("--models", nargs="+", required=True)
    p.add_argument("--attempts", type=int, default=1)
    p.add_argument("--max-spend", type=float, default=0.0)
    p.add_argument("--out", default=str(BASE / "out"))
    p.add_argument("--run-id")
    p.add_argument("--retry-errors", metavar="RESULTS_JSONL",
                   help="re-run only the tasks a previous run left unscored, into the same run folder")
    p.add_argument("--price-catalog", help="saved copy of openrouter.ai/api/v1/models, to price models the site lacks")
    p.set_defaults(f=cmd_run)
    p = sub.add_parser("score"); common(p); p.add_argument("--results", nargs="+", required=True); p.set_defaults(f=cmd_score)
    p = sub.add_parser("select"); common(p); p.add_argument("--results", nargs="+", required=True)
    p.add_argument("--keep", type=int, default=40); p.set_defaults(f=cmd_select)
    p = sub.add_parser("batch-export"); common(p); p.add_argument("--models", nargs="+", required=True)
    p.add_argument("--out", required=True); p.set_defaults(f=cmd_batch_export)
    p = sub.add_parser("project"); p.add_argument("--log", required=True)
    p.add_argument("--models", nargs="+", required=True)
    p.add_argument("--price-catalog", help="saved copy of openrouter.ai/api/v1/models, to price models the site lacks")
    p.add_argument("--no-batch", action="store_true", help="price single-turn tasks at the live rate (no batch discount)")
    p.add_argument("--token-source", help="model id in the log whose token counts to reuse (e.g. a :free variant)")
    p.add_argument("--mix", default='{"coding": 21, "agent_tool_use": 18, "reasoning": 12, "instruction_following": 9}',
                   help="tasks per category in the run (default: the 60-task Lite mix)")
    p.set_defaults(f=cmd_project)
    p = sub.add_parser("board"); common(p)
    p.add_argument("--mode", choices=["mock", "free", "paid"], required=True)
    p.add_argument("--harnesses", nargs="+")
    p.add_argument("--models", nargs="+")
    p.add_argument("--attempts", type=int, default=2)
    p.add_argument("--max-spend", type=float, default=0.0, help="cap for the whole board, enforced by the proxy")
    p.add_argument("--run-cap", type=float, default=0.75, help="cap per harness run on one task")
    p.add_argument("--limit-tasks", type=int, default=0)
    p.add_argument("--retries", type=int, default=2, help="rounds of re-running attempts spoiled by rate limits")
    p.add_argument("--retry-wait", type=int, default=60, help="seconds to wait before each retry round")
    p.add_argument("--allow-unverified", action="store_true", help="paid run with a harness not yet smoke-tested")
    p.add_argument("--proxy-host", default=os.environ.get("ALB_GW_IP", "127.0.0.1"),
                   help="address the proxy listens on; the docker board network's gateway for external harnesses")
    p.add_argument("--out", default=str(BASE / "out"))
    p.add_argument("--run-id")
    p.add_argument("--price-catalog")
    p.set_defaults(f=cmd_board)
    p = sub.add_parser("board-score"); p.add_argument("--results", nargs="+", required=True)
    p.add_argument("--json", action="store_true"); p.set_defaults(f=cmd_board_score)
    args = ap.parse_args()
    sys.exit(args.f(args) or 0)


if __name__ == "__main__":
    main()
