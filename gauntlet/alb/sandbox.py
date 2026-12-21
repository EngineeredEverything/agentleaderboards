"""Where model-written code and graders run.

Two backends:
  local   subprocess in a temp dir, with CPU, memory and file-size limits and a
          wall-clock timeout. Good enough for the mock and free dry runs.
  docker  `docker run --network=none` with the workdir mounted, read-only root,
          memory and CPU caps. Use this for any run that executes code written
          by a real model (set ALB_SANDBOX=docker).
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

DOCKER_IMAGE = os.environ.get("ALB_DOCKER_IMAGE", "python:3.12-slim")


@dataclass
class RunResult:
    code: int
    stdout: str
    stderr: str
    timed_out: bool


def _limits():  # runs in the child before exec (local backend only)
    import resource
    resource.setrlimit(resource.RLIMIT_CPU, (30, 30))
    resource.setrlimit(resource.RLIMIT_AS, (1 << 30, 1 << 30))       # 1 GB
    resource.setrlimit(resource.RLIMIT_FSIZE, (20 << 20, 20 << 20))  # 20 MB files
    os.setsid()


def new_workdir(task_workspace: Path) -> Path:
    d = Path(tempfile.mkdtemp(prefix="alb-"))
    if task_workspace.exists():
        shutil.copytree(task_workspace, d, dirs_exist_ok=True)
    return d


def run(cmd: list[str], cwd: Path, timeout: int = 60) -> RunResult:
    backend = os.environ.get("ALB_SANDBOX", "local")
    if backend == "docker":
        full = ["docker", "run", "--rm", "--network=none", "--read-only",
                "--tmpfs", "/tmp", "--memory=1g", "--cpus=1", "--pids-limit=128",
                "-v", f"{cwd}:/w", "-w", "/w"]
        full += [DOCKER_IMAGE] + [("python3" if c == sys.executable else c) for c in cmd]
        cmd, preexec, run_cwd = full, None, None
    else:
        preexec, run_cwd = _limits, cwd
    env = {"PATH": "/usr/bin:/bin", "PYTHONDONTWRITEBYTECODE": "1", "HOME": str(cwd)}
    try:
        p = subprocess.run(cmd, cwd=run_cwd, capture_output=True, text=True,
                           timeout=timeout, preexec_fn=preexec, env=env)
        return RunResult(p.returncode, p.stdout[-20000:], p.stderr[-20000:], False)
    except subprocess.TimeoutExpired as e:
        out = (e.stdout or b"")
        out = out.decode(errors="replace") if isinstance(out, bytes) else out
        return RunResult(-9, out[-20000:], "timed out", True)


def grade(task, workdir: Path, timeout: int = 120) -> tuple[float, str]:
    """Run the task's hidden grader against the workdir. Returns (score, detail).

    The grader directory is copied in only after the model has finished, so the
    model never sees it.
    """
    import json
    gdir = workdir / ".alb_grader"
    # Remove anything the model planted under this name (e.g. a fake json.py
    # that the grader would import) before copying the real grader in.
    if gdir.is_symlink() or gdir.is_file():
        gdir.unlink()
    shutil.rmtree(gdir, ignore_errors=True)
    shutil.copytree(task.grader_dir, gdir, dirs_exist_ok=True)
    try:
        # Relative paths so the same command works locally and inside docker (-w /w).
        r = run([sys.executable, "-I", ".alb_grader/grade.py", "."], cwd=workdir, timeout=timeout)
        line = (r.stdout.strip().splitlines() or ["{}"])[-1]
        try:
            score = float(json.loads(line).get("score", 0.0))
        except (ValueError, AttributeError):
            score = 0.0
        score = max(0.0, min(1.0, score))
        detail = (r.stdout[-2000:] + ("\n" + r.stderr[-1000:] if r.stderr else "")).strip()
        return score, detail
    finally:
        shutil.rmtree(gdir, ignore_errors=True)
