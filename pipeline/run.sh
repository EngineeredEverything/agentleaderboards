#!/bin/bash
# AgentLeaderboards daily refresh: fetch live sources -> rebuild site + API.
set -uo pipefail
cd "$(dirname "$0")"

echo "=== refresh started $(date -u +%FT%TZ) ==="
node fetch.js || { echo "FATAL: fetch stage has no usable snapshots"; exit 1; }
# LMArena boards need parquet; fetched separately in Python. A failure here keeps
# the last-good snapshot and the build still runs (capability data just ages).
python3 fetch_lmarena.py || echo "WARN: LMArena fetch failed, keeping last-good snapshot"
node build.js || { echo "FATAL: build stage failed"; exit 1; }
# Ping IndexNow (Bing etc.) with the sitemap URLs; does nothing unless INDEXNOW_KEY is set
node indexnow.js || echo "WARN: IndexNow ping failed"

# Archive today's canonical snapshot for future trend lines
mkdir -p ../data/history
cp ../data/leaderboard.json "../data/history/$(date -u +%F).json"
# keep a year of dailies
ls -1t ../data/history/*.json 2>/dev/null | tail -n +366 | xargs -r rm --

echo "=== refresh finished $(date -u +%FT%TZ) ==="
