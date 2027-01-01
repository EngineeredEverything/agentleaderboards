"""Runs tasks against models and writes the result and token logs."""
from __future__ import annotations

import csv
import json
import re
import shutil
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path

from . import sandbox
from .clients import PaidCallRefused, Reply
from .prices import PriceTable

SYSTEM = ("You are being evaluated on a task. Follow the instructions exactly. "
          "When the task asks for a file, put its full contents in one fenced code block "
          "whose info string names the file, like ```python path=solution.py.")

AGENT_SYSTEM = ("You are an agent working in a small project directory. Use the tools to look "
                "around, edit files and run the tests. Call finish when you are done.")

TOOLS = [
    {"type": "function", "function": {"name": "list_dir", "description": "List files under a directory of the project.",
     "parameters": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}},
    {"type": "function", "function": {"name": "read_file", "description": "Read a text file of the project.",
     "parameters": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}},
    {"type": "function", "function": {"name": "write_file", "description": "Create or replace a text file of the project.",
     "parameters": {"type": "object", "properties": {"path": {"type": "string"}, "content": {"type": "string"}},
                    "required": ["path", "content"]}}},
    {"type": "function", "function": {"name": "run_tests", "description": "Run the project's visible tests and return their output.",
     "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "finish", "description": "Say you are done.",
     "parameters": {"type": "object", "properties": {"summary": {"type": "string"}}, "required": ["summary"]}}},
]

LOG_COLUMNS = ["run_id", "task_id", "category", "model_id", "model_version", "attempt", "turn",
               "uncached_input", "cache_read", "cache_write", "output_ex_reasoning", "reasoning",
               "tool_calls", "tool_cost_usd", "latency_ms", "pass", "score", "actual_usd",
               "projected_usd", "batchable", "error"]

FENCE = re.compile(r"```[^\n`]*?path=([^\s`]+)[^\n]*\n(.*?)```", re.S)
ANY_FENCE = re.compile(r"```[^\n]*\n(.*?)```", re.S)


@dataclass
class TaskResult:
    run_id: str
    task_id: str
    category: str
    model_id: str
    attempt: int
    score: float
    passed: bool
    turns: int
    cost_actual_usd: float
    cost_projected_usd: float
    seconds: float
    error: str = ""
    # True when a gateway/provider error (429, 5xx, 400 rejected request,
    # timeout) stopped the task. Such a task says nothing about the model, so
    # it is left out of the score and can be re-run with --retry-errors.
    unscored: bool = False
    detail: str = ""
    rows: list = field(default_factory=list)


def _safe_path(root: Path, rel: str) -> Path:
    p = (root / rel).resolve()
    if p != root.resolve() and root.resolve() not in p.parents:
        raise ValueError("path outside project")
    if ".alb_grader" in p.parts:
        raise ValueError("path not allowed")
    return p


def write_answer_files(task, workdir: Path, text: str) -> None:
    (workdir / "answer.md").write_text(text)
    named = FENCE.findall(text)
    for rel, body in named:
        try:
            p = _safe_path(workdir, rel)
        except ValueError:
            continue
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(body)
    if task.answer_file and not named:
        blocks = ANY_FENCE.findall(text)
        if blocks:
            (workdir / task.answer_file).write_text(blocks[-1])


def _tool(task, workdir: Path, name: str, args: dict) -> str:
    try:
        if name == "list_dir":
            base = _safe_path(workdir, args.get("path", "."))
            items = sorted(str(p.relative_to(workdir)) + ("/" if p.is_dir() else "")
                           for p in base.rglob("*") if ".alb_grader" not in p.parts)
            return "\n".join(items[:500]) or "(empty)"
        if name == "read_file":
            return _safe_path(workdir, args["path"]).read_text()[:50000]
        if name == "write_file":
            p = _safe_path(workdir, args["path"])
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(args.get("content", ""))
            return f"wrote {args['path']}"
        if name == "run_tests":
            if not task.test_command:
                return "this task has no visible tests"
            r = sandbox.run(task.test_command, cwd=workdir, timeout=60)
            return (f"exit code {r.code}\n" + r.stdout[-6000:] + "\n" + r.stderr[-6000:]).strip()
        return f"unknown tool {name}"
    except Exception as e:  # tool errors go back to the model, as in real use
        return f"error: {e}"


class Runner:
    def __init__(self, client, prices: PriceTable, run_id: str, out_dir: Path,
                 max_spend_usd: float = 0.0, task_spend_cap_usd: float = 0.50, agent_wall_s: int = 600):
        self.client = client
        self.prices = prices
        self.run_id = run_id
        self.out_dir = out_dir
        self.max_spend = max_spend_usd
        self.task_cap = task_spend_cap_usd
        self.agent_wall = agent_wall_s
        self.spent = 0.0
        out_dir.mkdir(parents=True, exist_ok=True)
        self.results_path = out_dir / "results.jsonl"
        self.log_path = out_dir / "token_log.csv"
        if not self.log_path.exists():
            with self.log_path.open("w", newline="") as f:
                csv.writer(f).writerow(LOG_COLUMNS)

    # -- cost ------------------------------------------------------------
    def _row(self, task, model, attempt, turn, rep: Reply, tool_calls: int) -> dict:
        uncached = max(0, rep.prompt_tokens - rep.cached_tokens - rep.cache_write_tokens)
        out_ex = max(0, rep.completion_tokens - rep.reasoning_tokens)
        # run() makes live calls, so price them at the live rate. The batch
        # discount applies only to requests sent through batch-export.
        projected = self.prices.cost(model, uncached, rep.cached_tokens, rep.cache_write_tokens,
                                     out_ex + rep.reasoning_tokens, batch=False)
        actual = rep.cost_usd if rep.cost_usd is not None else 0.0
        return {"run_id": self.run_id, "task_id": task.id, "category": task.category, "model_id": model,
                "model_version": rep.model_version, "attempt": attempt, "turn": turn,
                "uncached_input": uncached, "cache_read": rep.cached_tokens, "cache_write": rep.cache_write_tokens,
                "output_ex_reasoning": out_ex, "reasoning": rep.reasoning_tokens, "tool_calls": tool_calls,
                "tool_cost_usd": 0.0, "latency_ms": rep.latency_ms, "pass": "", "score": "",
                "actual_usd": round(actual, 6), "projected_usd": round(projected, 6),
                "batchable": task.batchable, "error": rep.error}

    def _call(self, model, messages, tools=None) -> Reply:
        if self.max_spend and self.spent >= self.max_spend:
            raise PaidCallRefused(f"run spend cap ${self.max_spend:.2f} reached")
        rep = self.client.chat(model, messages, tools)
        self.spent += rep.cost_usd or 0.0
        return rep

    # -- one task --------------------------------------------------------
    def run_one(self, task, model: str, attempt: int = 1) -> TaskResult:
        t0 = time.time()
        workdir = sandbox.new_workdir(task.workspace)
        rows, err, turns = [], "", 0
        infra = False
        task_cost = 0.0
        try:
            if task.kind == "single":
                msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": task.prompt}]
                rep = self._call(model, msgs)
                turns = 1
                rows.append(self._row(task, model, attempt, 1, rep, 0))
                err = rep.error
                infra = bool(rep.error)
                write_answer_files(task, workdir, rep.content)
            else:
                msgs = [{"role": "system", "content": AGENT_SYSTEM}, {"role": "user", "content": task.prompt}]
                done = False
                while turns < task.max_turns and not done:
                    if time.time() - t0 > self.agent_wall:
                        err = "wall-clock cap"
                        break
                    if task_cost >= self.task_cap:
                        err = "task spend cap"
                        break
                    rep = self._call(model, msgs, TOOLS)
                    turns += 1
                    row = self._row(task, model, attempt, turns, rep, len(rep.tool_calls))
                    rows.append(row)
                    task_cost += row["projected_usd"]
                    if rep.error:
                        err = rep.error
                        infra = True
                        break
                    msgs.append({"role": "assistant", "content": rep.content or None,
                                 **({"tool_calls": rep.tool_calls} if rep.tool_calls else {})})
                    if not rep.tool_calls:
                        msgs.append({"role": "user", "content": "Use the tools, and call finish when you are done."})
                        continue
                    for call in rep.tool_calls:
                        fn = call.get("function", {})
                        try:
                            args = json.loads(fn.get("arguments") or "{}")
                        except json.JSONDecodeError:
                            args = {}
                        if fn.get("name") == "finish":
                            done = True
                            out = "ok"
                        else:
                            out = _tool(task, workdir, fn.get("name", ""), args)
                        msgs.append({"role": "tool", "tool_call_id": call.get("id", ""), "content": out})
                if not done and not err:
                    err = "turn cap"
            if infra:
                score, detail = 0.0, "not graded: the gateway or provider failed, so the model was never fully asked"
            else:
                score, detail = sandbox.grade(task, workdir)
        except PaidCallRefused as e:
            score, detail, err = 0.0, "", str(e)
            raise
        finally:
            shutil.rmtree(workdir, ignore_errors=True)
        passed = score >= 0.999
        for r in rows:
            r["pass"], r["score"] = int(passed), round(score, 4)
        res = TaskResult(self.run_id, task.id, task.category, model, attempt, round(score, 4), passed, turns,
                         round(sum(r["actual_usd"] for r in rows), 6),
                         round(sum(r["projected_usd"] for r in rows), 6),
                         round(time.time() - t0, 2), err, infra, detail[-1500:], rows)
        self._write(res)
        return res

    def _write(self, res: TaskResult) -> None:
        with self.log_path.open("a", newline="") as f:
            w = csv.DictWriter(f, fieldnames=LOG_COLUMNS)
            for r in res.rows:
                w.writerow(r)
        d = asdict(res)
        d.pop("rows")
        with self.results_path.open("a") as f:
            f.write(json.dumps(d) + "\n")
