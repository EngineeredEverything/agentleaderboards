#!/bin/bash
# Run the board from inside a small gateway container's network, so the
# metering proxy listens on an address the harness containers can reach while
# they stay off the internet. Needed where the host firewall blocks containers
# from reaching the host itself (found in the 2026-12-31 smoke run).
#
#   sudo gauntlet/harnesses/board-gw.sh python3 gauntlet/run.py board --mode free \
#        ...   (the proxy listens on the gateway address by itself)
#
# The gateway sits on the default bridge (internet, for the proxy's calls to
# OpenRouter) and on alb-board (internal, for the harnesses). Only the board
# process runs in its network; files and docker are the host's. Needs root
# (nsenter). Remove with: docker rm -f alb-board-gw
set -euo pipefail
if ! docker inspect alb-board-gw >/dev/null 2>&1; then
  docker run -d --name alb-board-gw --label purpose=alb-board --memory=64m python:3.12-slim sleep infinity >/dev/null
  docker network connect alb-board alb-board-gw
fi
PID=$(docker inspect -f '{{.State.Pid}}' alb-board-gw)
export ALB_GW_IP=$(docker inspect -f '{{(index .NetworkSettings.Networks "alb-board").IPAddress}}' alb-board-gw)
RESOLV=$(mktemp); printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' > "$RESOLV"
echo "gateway on alb-board: $ALB_GW_IP" >&2
exec nsenter --net=/proc/$PID/ns/net -- unshare -m --propagation private \
  bash -c 'mount --bind "$0" /etc/resolv.conf; exec "$@"' "$RESOLV" "$@"
