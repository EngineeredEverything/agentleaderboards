# History archive

The server keeps every day permanently. Nothing is deleted.

| What | Where (on the server) | Written by |
| --- | --- | --- |
| Daily canonical snapshot: every model, price, release date, capability score, route, framework, SWE-bench board, and each source's URL and `retrieved_at` | `data/history/YYYY-MM-DD.json` (gzipped to `.json.gz` after 30 days) | `pipeline/run.sh` |
| The code that built each day | `build.commit` inside each snapshot (plus `build.schema_version`) | `pipeline/build.js` |
| Raw source files exactly as fetched (OpenRouter, LMArena, SWE-bench, GitHub, categories) | `data/archive/raw/YYYY-MM-DD.tar.gz` | `pipeline/run.sh` |
| Checksums of each day's files | `data/archive/MANIFEST.sha256` | `pipeline/run.sh` |
| Corrections to past data | `data/CORRECTIONS.md` (append only: date, what was wrong, what changed, which days) | by hand |

Model retirement dates are not stored separately: a model's last day is the last snapshot that lists it.

Neither `data/history/` nor `data/archive/` is in git; they live only on the production server and its backups.
