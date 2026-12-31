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

The proxy then listens on the network's host address:

```
python3 gauntlet/run.py board --mode free --proxy-host 172.31.250.1 \
  --harnesses alb-minimal aider mini-swe-agent goose \
  --models <two :free models> --attempts 1 --limit-tasks 3
```

`--internal` keeps the containers off the internet; the host side of the
bridge (172.31.250.1) is still reachable, which is where the proxy listens.
Check this in the smoke run: a container that can open
`https://openrouter.ai` directly would be a setup bug.

## What the free smoke run must show, per harness

1. It starts headless, reads `/w/.alb_task.md` and exits on its own.
2. Its calls reach the proxy (calls > 0 in `board_results.jsonl`).
3. It edits files in `/w`, so the grader sees its work.
4. It can't reach the internet from the container.

A harness that fails any of these is left off the paid board (or swapped for
the reserve, OpenHands) and its `verified` flag stays False. Versions are
pinned in each Dockerfile after the smoke run and printed in the board notes.
