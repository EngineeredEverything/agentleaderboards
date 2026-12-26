# Agentleaderboards Gauntlet (v0)

Our own model test: code-graded tasks, one gateway, same conditions for every
model, producing the ALB Score and the cost per solved task the router uses.
Method: [METHODOLOGY.md](METHODOLOGY.md). Python 3.10+, standard library only.

Not wired into the site build. Nothing here runs on the server or touches
`api/` or the HTML.

## Quick start

```sh
# 1. Graders work: each task's reference answer passes, an empty one fails ($0)
python3 gauntlet/run.py selftest

# 2. Whole pipeline offline with fake models ($0)
python3 gauntlet/run.py run --mode mock --models mock/oracle mock/noisy-50 mock/blank --out /tmp/alb
python3 gauntlet/run.py score  --results /tmp/alb/*/results.jsonl
python3 gauntlet/run.py select --results /tmp/alb/*/results.jsonl --keep 8

# 3. Practice run on OpenRouter's free variants ($0, needs an OpenRouter key)
OPENROUTER_API_KEY=... python3 gauntlet/run.py run --mode free \
    --models <provider/model>:free <provider/model>:free --out gauntlet/out
python3 gauntlet/run.py project --log gauntlet/out/<run>/token_log.csv \
    --token-source <provider/model>:free --models <paid models to price>

# Re-run only the tasks a provider error left unscored
python3 gauntlet/run.py run --mode free --models ... --retry-errors gauntlet/out/<run>/results.jsonl

# 4. Batch bodies for the single-turn tasks (writes files, sends nothing)
python3 gauntlet/run.py batch-export --models a/b c/d --out /tmp/batch
```

Private tasks live outside this repository (it is public). Point
`ALB_PRIVATE_TASKS` at their folder to include them.

## Guard rails

- `--mode free` accepts only `:free` model ids.
- Paid calls are refused unless `ALB_ALLOW_PAID=1` **and** `--max-spend` are
  set. Use them only for a run whose budget has been approved.
- Per-task caps: 14 agent turns, 600 s, $0.50 projected spend.
- Set `ALB_SANDBOX=docker` for any run with real models, so model-written code
  runs with no network. `config.json` records which sandbox a run used.
- A task stopped by a gateway or provider error (429, 5xx, a rejected request)
  is marked `unscored`, isn't graded and is left out of the score; `score`
  shows `complete: false` until it is re-run. Only complete scores are publishable.
- `project` refuses to count a model it has no price for (pass `--price-catalog`
  with a saved copy of openrouter.ai/api/v1/models).

## Layout

```
gauntlet/
  run.py              CLI: selftest, run, score, select, batch-export, project
  alb/tasks.py        task format and loader
  alb/clients.py      OpenRouter client (paid guard) and offline mock
  alb/runner.py       single-turn and tool-loop runs, token log
  alb/sandbox.py      local or docker execution, hidden graders
  alb/prices.py       list prices from api/v1/models.json, batch discount
  alb/scorer.py       ALB Score, bootstrap interval, fresh-only, cost per solved task
  alb/select.py       task difficulty/discrimination and selection
  alb/manifest.py     commit-and-reveal hash of the private set
  tasks/public/       the 13 published tasks (of 60)
```

## Token log

`token_log.csv` has one row per model call (finance's dry-run format):
`run_id, task_id, category, model_id, model_version, attempt, turn,
uncached_input, cache_read, cache_write, output_ex_reasoning, reasoning,
tool_calls, tool_cost_usd, latency_ms, pass, score, actual_usd, projected_usd,
batchable, error`. `projected_usd` prices the call at the paid model's list
price (a `:free` variant is priced as its paid sibling) at the live rate,
since `run` makes live calls. `project` applies the batch discount to
single-turn tasks unless `--no-batch` is given.
