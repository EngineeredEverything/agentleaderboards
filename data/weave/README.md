# Weave observations (the living tapestry)

Input for `pipeline/weave.js`, which draws the lab prototype at `/lab/tapestry.html` (not linked, noindex) and the print export `/lab/tapestry-print.svg`.

| File | What | Written by |
| --- | --- | --- |
| `<board>-observations.json` | Real observations for one board, e.g. `agentic-observations.json` | `pipeline/history-export.js`, on the production server (it needs `data/history/`) |
| `demo-agentic-observations.json` | **Demonstration data**: fictional models, seeded trajectories. Every render of it is labelled "Demonstration data" | `node pipeline/weave-demo.js` (same seed, same bytes) |
| `corrections.json` (optional) | Corrections to apply as a new data revision | by hand |

`pipeline/build.js` builds the lab page from the real file for a board when it exists, otherwise from the demonstration file (agentic only).

## Running the export (server)

```
cd <site repo on the server>
node pipeline/history-export.js                  # agentic, last 30 days, ending on the newest daily
node pipeline/history-export.js --board coding --days 60
node pipeline/history-export.js --all-boards     # one file per board in the newest snapshot
node pipeline/build.js                           # rebuild so /lab/ uses the real file
```

Options: `--end YYYY-MM-DD`, `--history <dir>`, `--out <dir>`, `--no-scan` (skip reading the whole archive for `first_observed`). It only reads `data/history/` and only writes `data/weave/`.

## Schema (`schema: agentleaderboards/weave-observations`, `schema_version: 1`)

Top level:

- `demo` — `true` only for demonstration data. Renderers must label it.
- `board`, `board_label`, `metric` `{name, scale, higher_is_better}`.
- `range` `{from, to, days}`: every calendar day in the window is listed in `days`, observed or not.
- `observed_days`, `missing_days` (dates, listed explicitly, never filled in).
- `exported_at`, `exporter` `{script, commit}`.
- `revision`, `revisions[]`, `corrections[]`: see below.
- `methodologies` — version → `{metric, scale, source, ranking}`. The version is `m-` plus a hash of that description, so any change in what decides the ordering becomes a new version and a visible seam.
- `models_index` — model id → `{name, provider, provider_name, first_observed, first_observed_basis}`. `first_observed` is the first archived daily that ranks the model on this board (with `--no-scan`, the first day in the window, and the basis says so).
- `days[]`, one line per day so a re-export diffs cleanly:
  - observed: `{date, status: "observed", build_commit|null, methodology_version, source: {name, url, published, retrieved_at, license}, models: [{id, name, provider, provider_name, rank, arena_rank, score, ci_lower, ci_upper, released}]}`
  - missing: `{date, status: "missing", reason}` and no models.

Ids are the site's model ids (OpenRouter ids) and never change; `provider` is the id's prefix (`anthropic`, `openai`, ...). `rank` is the model's position in that day's published board (`routes[board].models[]`), `arena_rank` its rank on the source's full board. Scores and CIs are copied unrounded.

## Rules the renderer relies on

- Rank only in the history band. Scores and CIs are for inspection (the stitch popover). Distance behind the leader is used only for today's ascent.
- A missing day is a gap (hatched, strands dotted across it). Nothing is carried forward silently.
- A model's strand starts at its first observation. A model already on the board when the window starts gets a short frayed stub, never an invented earlier path.
- Models stay in the weave after they leave the top ten or the board (a tie-off knot marks the last day).
- Days between source publications repeat the same published board; the bottom rail marks each new publication.

## Corrections and revisions

Published snapshots are never edited. To correct a value, add an entry to `corrections.json`:

```json
[{ "board": "agentic", "revision": 2, "found": "2026-12-20", "date": "2026-12-03", "model_id": "provider/model", "field": "score", "to": 0.2512, "note": "why" }]
```

and log it in `data/CORRECTIONS.md`. The export applies it, records the replaced value as `from`, and raises `revision`. `atRevision(obs, n)` in `pipeline/weave-data.js` rebuilds any earlier revision exactly, so a printed revision stays reproducible: the print margin states the data revision, the art version (`weave-1`) and a hash of the observations file.

## Stability

x is measured from a fixed epoch (2026-01-01) in fixed day widths, y from rank 1 in fixed row heights, and texture variation is seeded by model ids and dates. A day's section depends only on that day and the observed day before it, so adding a day never moves earlier stitches. `npm run test:weave` checks this byte for byte, plus determinism and the export.
