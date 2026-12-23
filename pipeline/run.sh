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

# Archive history permanently. Nothing here is ever deleted, so any past day
# can be rebuilt and cited. See data/HISTORY.md.
DAY="$(date -u +%F)"
mkdir -p ../data/history ../data/archive/raw
# 1. Today's canonical snapshot (models, prices, release dates, scores, routes,
#    sources with retrieved_at, and data.build = the commit that made it).
cp ../data/leaderboard.json "../data/history/$DAY.json"
# 2. Today's raw source files exactly as fetched, so a future method can be
#    re-run on old measurements. Kept once per day; a rerun overwrites the same day.
tar czf "../data/archive/raw/$DAY.tar.gz" -C ../data sources || echo "WARN: raw archive failed"
# 3. Compress dailies older than 30 days to save disk (loadHistory reads .json.gz).
CUTOFF="$(date -u -d '30 days ago' +%F)"
for f in ../data/history/*.json; do
  [ -e "$f" ] || continue
  b="$(basename "$f" .json)"
  [[ "$b" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || continue
  if [[ "$b" < "$CUTOFF" ]]; then gzip -9 -f "$f" || echo "WARN: gzip $f failed"; fi
done
# 4. Checksums, so later copies can be verified against today's files.
( cd ../data && sha256sum "history/$DAY.json" "archive/raw/$DAY.tar.gz" 2>/dev/null >> archive/MANIFEST.sha256 ) || true

# 5. Living tapestry: re-export the last 30 days of rank history for every board
#    from the archive (now including today), check that every day shared with
#    yesterday's export is unchanged, then rebuild so /lab/ shows today.
#    A failure keeps yesterday's weave; the rest of the site is already built.
PREV_WEAVE="$(mktemp -d)"
cp ../data/weave/*-observations.json "$PREV_WEAVE"/ 2>/dev/null || true
if node history-export.js --all-boards --days 30; then
  node ../scripts/weave-daily-check.js "$PREV_WEAVE" ../data/weave || echo "WARN: tapestry export changed an earlier day (see CHANGED lines above)"
  node build.js || echo "WARN: rebuild after tapestry export failed; site keeps the earlier build"
else
  echo "WARN: tapestry export failed; lab keeps yesterday's weave"
fi
rm -rf "$PREV_WEAVE"

echo "=== refresh finished $(date -u +%FT%TZ) ==="
