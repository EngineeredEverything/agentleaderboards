# Agent board harnesses

Each published harness runs in its own container on a docker network that can
reach only the metering proxy (`alb/meter.py`). The proxy holds the real
OpenRouter key; a container only ever gets a per-run token, and the proxy
pins the model, so a harness default can't call anything else.

## One-time setup on the server

```
docker network create --internal --subnet 172.31.250.0/24 alb-board
for h in aider mini-swe-agent goose; do
  docker build -t alb-harness-$h -f Dockerfile.$h .
done
```

Then run the board through the gateway container, which holds the proxy's
address on `alb-board` (the host firewall blocks containers from reaching the
host itself, so a proxy on `172.31.250.1` can't be reached):

```
sudo gauntlet/harnesses/board-gw.sh python3 gauntlet/run.py board --mode free \
  --harnesses alb-minimal aider mini-swe-agent goose \
  --models <two :free models> --attempts 1 --limit-tasks 3
```

`--internal` keeps the containers off the internet. The smoke run found one
gap: a container can still open the server's own web port (80) on the
network's host address. Before a paid run, close it with a rule in docker's
`DOCKER-USER` chain that drops traffic from `172.31.250.0/24` to anything
but the gateway, a host firewall change that needs Clay's yes.

Free mode allows a nominal $0.01 board cap by default; only `:free` models
can be called there, and the proxy refuses paid ones without
`ALB_ALLOW_PAID=1`.

## What the free smoke run must show, per harness

1. It starts headless, reads `/w/.alb_task.md` and exits on its own.
2. Its calls reach the proxy (calls > 0 in `board_results.jsonl`).
3. It edits files in `/w`, so the grader sees its work.
4. It can't reach the internet from the container.

A harness that fails any of these is left off the paid board (or swapped for
the reserve, OpenHands) and its `verified` flag stays False. Versions are
pinned in each Dockerfile (Aider 0.86.2, mini-SWE-agent 3.1.0, Goose 1.64.0,
as proven on 2026-12-31) and printed in the board notes.
