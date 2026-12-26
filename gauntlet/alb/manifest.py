"""Commit and reveal for the private task set.

Before each run we publish one SHA-256 over every private task's files (the
"commitment"). When tasks are retired and published later, anyone can recompute
their hashes and check they were in the committed set, so we can't quietly swap
tasks after seeing results.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path


def task_hash(task_dir: Path) -> str:
    h = hashlib.sha256()
    for p in sorted(task_dir.rglob("*")):
        if p.is_file() and "__pycache__" not in p.parts:
            h.update(str(p.relative_to(task_dir)).encode() + b"\0")
            h.update(hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()


def build(task_dirs: list[Path], version: str, salt: str) -> dict:
    """salt is a secret random string kept with the private tasks and revealed
    with them; it stops anyone guessing a task by hashing candidate files."""
    leaves = sorted(hashlib.sha256((salt + task_hash(d)).encode()).hexdigest() for d in task_dirs)
    root = hashlib.sha256("".join(leaves).encode()).hexdigest()
    return {"gauntlet_version": version, "task_count": len(leaves), "commitment": root, "leaves": leaves}


def verify(task_dir: Path, salt: str, manifest: dict) -> bool:
    return hashlib.sha256((salt + task_hash(task_dir)).encode()).hexdigest() in manifest["leaves"]


if __name__ == "__main__":
    import sys
    m = build([Path(p) for p in sys.argv[3:]], sys.argv[1], sys.argv[2])
    print(json.dumps(m, indent=2))
