"""Agent harnesses for the agent board: who drives the model through a task.

The board measures harness and model pairs on the same agent tasks. Every
harness reaches its model only through the metering proxy (alb/meter.py), so
cost is counted the same way for all of them, and only the pinned model can be
called.

Kinds
  builtin   our own minimal tool loop (alb/runner.py): the baseline, and the
            harness the Lite model ranking already uses
  external  a published open-source harness run headless in a container, with
            its OpenAI-compatible base URL pointed at the proxy
  mock      a $0 stand-in that exercises the same plumbing in tests

External commands are written from each project's documented headless mode
and are marked verified=False until the free smoke run on the server has run
each one end to end on a :free model. Smoke run 2026-12-31 (two :free models,
3 tasks): Aider 0.86.2, mini-SWE-agent 3.1.0 and Goose 1.64.0 all started
headless, called only through the proxy, edited files and had no internet,
after the flag fixes below. A harness that fails the smoke run is
left off the board rather than scored as failing every task.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

HERE = Path(__file__).resolve().parent


@dataclass
class Harness:
    name: str
    kind: str                     # builtin | external | mock
    project: str = ""             # where it comes from, for the board's footnotes
    image: str = ""               # container image (external), built from gauntlet/harnesses/Dockerfile.<name>
    cmd: list[str] = field(default_factory=list)    # argv template, inside the container
    env: dict[str, str] = field(default_factory=dict)  # env template
    verified: bool = False
    note: str = ""

    def argv(self, **v) -> list[str]:
        return [c.format(**v) for c in self.cmd]

    def environ(self, **v) -> dict[str, str]:
        return {k: s.format(**v) for k, s in self.env.items()}


# {base} = proxy base URL (…/v1), {token} = per-run token, {model} = pinned model id,
# {prompt_file} = /w/.alb_task.md (the task prompt, written into the workdir)
OAI_ENV = {"OPENAI_API_BASE": "{base}", "OPENAI_BASE_URL": "{base}", "OPENAI_API_KEY": "{token}"}

REGISTRY: dict[str, Harness] = {
    "alb-minimal": Harness(
        "alb-minimal", "builtin", project="Agentleaderboards (this repo)", verified=True,
        note="Five tools (list, read, write, run tests, finish), no planning or retries. The baseline."),
    "aider": Harness(
        "aider", "external", verified=True, project="https://github.com/Aider-AI/aider", image="alb-harness-aider",
        # Without git Aider has no repo map and sees only files named on the command line, so name them all.
        cmd=["sh", "-c", 'exec aider --model "openai/{model}" --message-file {prompt_file} --yes-always '
             "--no-git --no-auto-commits --no-show-model-warnings --no-check-update --no-pretty "
             "$(find . -type f -not -path '*/.*' -not -path '*/__pycache__/*')"],
        env=OAI_ENV,
        note="Pair-programming CLI; one non-interactive message, edits files in place."),
    "mini-swe-agent": Harness(
        "mini-swe-agent", "external", verified=True, project="https://github.com/SWE-agent/mini-swe-agent",
        image="alb-harness-mini-swe-agent",
        # 3.x has no --task-file: the prompt is passed as --task text. It also refuses to start on a
        # model litellm doesn't know unless a context window is set (-c drops the default mini.yaml, so name it).
        cmd=["sh", "-c", 'exec mini --model "openai/{model}" --task "$(cat {prompt_file})" --yolo --exit-immediately '
             "-c mini.yaml -c model.context_window=200000"],
        env=OAI_ENV | {"MSWEA_COST_TRACKING": "ignore_errors", "MSWEA_CONFIGURED": "true"},
        note="Bash-only agent from the SWE-bench team; the bash-only SWE-bench reference."),
    "goose": Harness(
        "goose", "external", verified=True, project="https://github.com/block/goose", image="alb-harness-goose",
        cmd=["goose", "run", "--no-session", "-i", "{prompt_file}"],
        env={"GOOSE_PROVIDER": "openai", "GOOSE_MODEL": "{model}", "OPENAI_HOST": "{host}",
             "OPENAI_BASE_PATH": "v1/chat/completions", "OPENAI_API_KEY": "{token}", "GOOSE_MODE": "auto"},
        note="General agent CLI with built-in developer tools."),
    # Swap-in if one of the three fails the smoke run (heavier: needs its own sandbox runtime).
    "openhands": Harness(
        "openhands", "external", project="https://github.com/All-Hands-AI/OpenHands", image="alb-harness-openhands",
        cmd=["python", "-m", "openhands.core.main", "-f", "{prompt_file}"],
        env={"LLM_MODEL": "openai/{model}", "LLM_BASE_URL": "{base}", "LLM_API_KEY": "{token}",
             "RUNTIME": "local", "WORKSPACE_BASE": "/w"},
        note="Reserve: full agent platform, runs if one of the first three can't."),
    # $0 test stand-ins
    "mock-careful": Harness("mock-careful", "mock", verified=True,
                            note="Test only: 6 calls per task, solves more often."),
    "mock-quick": Harness("mock-quick", "mock", verified=True,
                          note="Test only: 2 calls per task, solves less often."),
}

# The first board: the baseline plus three published harnesses.
DEFAULT_BOARD = ["alb-minimal", "aider", "mini-swe-agent", "goose"]


def get(name: str) -> Harness:
    if name not in REGISTRY:
        raise KeyError(f"unknown harness {name!r}; known: {', '.join(REGISTRY)}")
    return REGISTRY[name]


def run_external(h: Harness, workdir: Path, prompt: str, model: str, base: str, token: str,
                 timeout: int = 900) -> tuple[int, str]:
    """Run an external harness on one task. Returns (exit code, last output).

    Container: the task workdir mounted at /w, no host env, 2 CPUs, 4 GB, and a
    network that reaches only the metering proxy (ALB_BOARD_NETWORK, set up as
    in gauntlet/harnesses/README.md). The harness never sees the real key.
    """
    (workdir / ".alb_task.md").write_text(prompt)
    host = base.rsplit("/v1", 1)[0]
    v = {"base": base, "token": token, "model": model, "prompt_file": "/w/.alb_task.md", "host": host}
    net = os.environ.get("ALB_BOARD_NETWORK", "alb-board")
    full = ["docker", "run", "--rm", f"--network={net}", "--memory=4g", "--cpus=2", "--pids-limit=512",
            # Run as the host user so the board can clean up the workdir; a scratch home for tool caches.
            f"--user={os.getuid()}:{os.getgid()}", "--tmpfs", "/tmp", "-e", "HOME=/tmp",
            "-v", f"{workdir}:/w", "-w", "/w"]
    for k, val in h.environ(**v).items():
        full += ["-e", f"{k}={val}"]
    full += [h.image] + h.argv(**v)
    try:
        p = subprocess.run(full, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout[-3000:] + "\n" + p.stderr[-2000:]).strip()
    except subprocess.TimeoutExpired:
        return -9, "harness timed out"
    finally:
        (workdir / ".alb_task.md").unlink(missing_ok=True)


def run_mock(h: Harness, task, workdir: Path, model: str, base: str, token: str, attempt: int) -> tuple[int, str]:
    """Calls the proxy like a real harness would, then (if this pair 'solves'
    the task) leaves the reference files, so the real grader decides."""
    import json
    import urllib.request
    calls = 6 if h.name == "mock-careful" else 2
    for i in range(calls):
        body = {"model": "whatever-the-harness-defaults-to", "stream": i % 2 == 1,
                "messages": [{"role": "user", "content": task.prompt + (" step" * 40 * (i + 1))}]}
        req = urllib.request.Request(base + "/chat/completions", data=json.dumps(body).encode(), method="POST",
                                     headers={"authorization": f"Bearer {token}", "content-type": "application/json"})
        try:
            urllib.request.urlopen(req, timeout=30).read()
        except Exception as e:  # a 402 at the cap ends the run, as it would for a real harness
            return 1, f"stopped: {e}"
    import hashlib
    strength = {"mock/strong": 0.9, "mock/mid": 0.6, "mock/weak": 0.25}.get(model, 0.0)
    strength = min(1.0, strength + (0.1 if h.name == "mock-careful" else 0.0))
    roll = int(hashlib.sha256(f"{h.name}|{model}|{task.id}|{attempt}".encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    if roll < strength:
        ref = task.reference / "files"
        if ref.exists():
            shutil.copytree(ref, workdir, dirs_exist_ok=True)
    return 0, "mock done"
