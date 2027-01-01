"""Task format and loading.

A task is a directory holding:

  task.json      metadata (see REQUIRED below)
  prompt.md      what the model is told
  workspace/     files the model starts with (copied into a fresh temp dir)
  grader/        hidden grader files; never shown to the model
  grader/grade.py  called as `python3 grade.py <workdir>`; prints {"score": 0..1}
  reference/     a known-good answer, used by the self-test and the mock client
                 single tasks: reference/answer.md (the full reply)
                 agent tasks:  reference/files/... (final state of edited files)

Task kinds:
  single  one request, one reply. The reply is saved to answer.md in the
          workdir; a ```lang path=NAME``` fenced block in the reply is also
          written to NAME so code tasks can be graded by tests.
  agent   a tool loop (list_dir, read_file, write_file, run_tests, finish)
          inside the workdir, capped at max_turns.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path

CATEGORIES = ("coding", "agent_tool_use", "reasoning", "instruction_following", "kids")
REQUIRED = ("id", "category", "kind", "split", "created_at", "canary", "max_turns")


@dataclass
class Task:
    id: str
    category: str
    kind: str
    split: str
    created_at: str
    canary: str
    max_turns: int
    path: Path
    prompt: str
    answer_file: str | None = None
    test_command: list[str] = field(default_factory=list)
    meta: dict = field(default_factory=dict)

    @property
    def workspace(self) -> Path:
        return self.path / "workspace"

    @property
    def grader_dir(self) -> Path:
        return self.path / "grader"

    @property
    def reference(self) -> Path:
        return self.path / "reference"

    @property
    def batchable(self) -> bool:
        # Single-turn tasks can go through OpenRouter's batch API (about half
        # price). Agent tasks need live replies to each tool call.
        return self.kind == "single"


def load_task(path: Path) -> Task:
    meta = json.loads((path / "task.json").read_text())
    missing = [k for k in REQUIRED if k not in meta]
    if missing:
        raise ValueError(f"{path}: task.json missing {missing}")
    if meta["category"] not in CATEGORIES:
        raise ValueError(f"{path}: unknown category {meta['category']}")
    if meta["kind"] not in ("single", "agent"):
        raise ValueError(f"{path}: kind must be single or agent")
    if meta["split"] not in ("public", "private"):
        raise ValueError(f"{path}: split must be public or private")
    prompt = (path / "prompt.md").read_text()
    if meta["canary"] not in prompt:
        # The canary string travels with every prompt so leaked tasks can be
        # spotted in training data or model output.
        prompt = prompt.rstrip() + f"\n\n<!-- {meta['canary']} -->\n"
    return Task(
        id=meta["id"], category=meta["category"], kind=meta["kind"],
        split=meta["split"], created_at=meta["created_at"], canary=meta["canary"],
        max_turns=int(meta["max_turns"]), path=path, prompt=prompt,
        answer_file=meta.get("answer_file"), test_command=meta.get("test_command", []),
        meta=meta,
    )


def task_dirs(roots: list[Path]) -> list[Path]:
    out = []
    for root in roots:
        if not root.exists():
            continue
        for d in sorted(root.iterdir()):
            if (d / "task.json").exists():
                out.append(d)
    return out


def load_tasks(roots: list[Path], only: set[str] | None = None) -> list[Task]:
    tasks = [load_task(d) for d in task_dirs(roots)]
    ids = [t.id for t in tasks]
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes:
        raise ValueError(f"duplicate task ids: {sorted(dupes)}")
    if only:
        tasks = [t for t in tasks if t.id in only]
    return tasks


def default_roots(base: Path) -> list[Path]:
    """Public tasks live in the repo. Private tasks live outside it, at
    ALB_PRIVATE_TASKS, because the repo may be public."""
    roots = [base / "tasks" / "public"]
    priv = os.environ.get("ALB_PRIVATE_TASKS")
    if priv:
        roots.append(Path(priv))
    return roots
