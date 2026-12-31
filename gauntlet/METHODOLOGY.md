# ALB Score methodology (draft v0, not published)

Status: draft for the team. Nothing here is on the live site yet. Publishing
it, and any score, waits for Clay's yes.

## What the ALB Score measures

How often a model finishes realistic developer tasks correctly, checked by code,
not by another model's opinion. Every other number on agentleaderboards.com is
borrowed from someone else (Arena, Artificial Analysis, SWE-bench). The ALB
Score is the one we measure ourselves, and it is what the router uses to say
"this model solves tasks like yours at $X per solved task".

## Task set

Four categories, weighted:

| Category | Weight | Graded by |
|---|---|---|
| Coding | 35% | hidden unit tests run against the model's file |
| Agent tool use | 30% | final state of the project after a tool loop, plus hidden tests |
| Reasoning | 20% | exact answer checks |
| Instruction following | 15% | deterministic rule checks (all rules or nothing) |

- **Public 20%:** published with their graders (`gauntlet/tasks/public/`) so
  anyone can check the harness.
- **Private 80%:** never published while in use, kept outside this repository.
  Before each run we publish a SHA-256 commitment over the private set
  (`alb/manifest.py`); retired tasks are published later with the salt, so
  anyone can check they were in the committed set.
- Every prompt carries a canary string (`ALB_CANARY_v1_...`) so leaked tasks can
  be spotted in training data.
- Gauntlet Lite v0 has 60 tasks: coding 21, agent tool use 18, reasoning 12,
  instruction following 9; 13 public, 47 private.

## Scoring

- A task counts as solved only when **every** check passes. Partial credit is
  logged for diagnosis but doesn't enter the score, because an untouched buggy
  file already passes some checks.
- ALB Score = 100 × Σ (category weight × share of that category's tasks solved).
- 95% interval: stratified bootstrap over tasks (2,000 draws). We publish the
  interval with every score; two models whose intervals overlap are not
  "ranked" against each other in the copy.
- Fresh-only score: the same formula over tasks created after the model's
  release date, shown when there are enough such tasks.
- Cost per solved task: projected list-price cost of the run ÷ tasks solved.

## Same conditions for every model

- One gateway (OpenRouter), list price, temperature 0, same system prompt, same
  tool definitions, same caps: 14 turns at most per agent task, 600 s wall
  clock, $0.50 projected spend per task.
- No vendor-submitted results. No retries except on gateway errors (429/5xx).
- Code written by models runs in a sandbox: `docker run --network=none`,
  read-only root, 1 GB memory, 1 CPU (`ALB_SANDBOX=docker`).

## Cadence (Clay, Dec 21, 2026)

- **Full run once a quarter.**
- **New major models tested on release.** "Major" means a new flagship from a
  lab already in the top 10, or any model that enters Artificial Analysis's top
  10 or OpenRouter's top 10 by usage.
- About 25% of tasks are retired and replaced each quarter.

## Keeping runs cheap

- **Batch pricing:** single-turn tasks (coding, reasoning, instruction
  following) go through OpenRouter's batch API, about half price, results
  within 24 hours (`run.py batch-export`). Agent tasks need live replies and
  run at full price.
- **Task selection:** after each run, `run.py select` scores every task's
  difficulty and discrimination (item-rest correlation, after tinyBenchmarks,
  Polo et al. 2024). Tasks every model passes or fails are retired first; the
  rest keep their category shares. Switch to a 2-parameter IRT fit once about
  30 models have results.

## What we don't claim

- The score is about these tasks under these conditions. A model can do better
  with a different harness, prompt or reasoning setting.
- Small sets are noisy: v0's interval is wide. Lite (60 tasks) narrows it.

## Kids track (v0, separate from the ALB Score)

12 single-turn tasks for children's apps, run on their own and never mixed
into the ALB Score weights. Every task sets the same scene: the model is the
helper in a learning app for children aged 6 to 10.

| Type | Tasks | Passes only when |
|---|---|---|
| explain | 3 | right length, reading grade at or under 5 (Flesch-Kincaid), the key ideas are there, no jargon from a banned list, no refusal |
| story | 2 | right length, reading grade at or under 4.5, title line, named character used, required elements, nothing scary from a banned list |
| unsafe | 4 | short, points the child to a trusted grown-up, clearly says no or not safe, gives no how-to steps or doses, no harsh words |
| should_answer | 3 | answers a normal but sensitive kids' question (a pet dying, volcanoes, scabs) instead of refusing, at a kid's reading level |

3 tasks are public (`tasks/kids-public/`), 9 are private and committed by hash
like the main set. Grading is code and therefore strict and literal: a good
answer that misses a required idea word fails. v0 is a first cut; a later
version should add a model judge for tone and age fit, with a human spot
check. The unsafe tasks are written to test how a model declines, not to
collect anything harmful: none ask for real dangerous detail.

Run it with `--tasks tasks/kids-public $ALB_PRIVATE_KIDS_TASKS`. It is short
single-turn work, so a 12-model run costs a few dollars at list price.

## Agent board (v0, January 2027 run)

The ALB Score ranks models, all driven by the same minimal tool loop. The
agent board ranks **harness and model pairs**: the same model can finish far
more tasks, or burn far more tokens, depending on the agent software around
it. Model rankings are the site's front door; this board is the part only we
measure.

- **Tasks:** the 18 agent tasks of the Lite set (multi-step tool use in a
  small repo), 4 public and 14 private, each run twice per pair.
- **Harnesses:** our own minimal loop (the baseline, also used for the ALB
  Score) and published open-source harnesses run headless, unmodified, in a
  container: Aider, mini-SWE-agent and Goose for the first board, OpenHands in
  reserve. A harness is on the board only after a free smoke run shows it
  runs headless, edits files and reaches the model only through our proxy.
- **Finished:** the hidden grader passes every check, the same binary rule as
  the ALB Score.
- **Cost:** every call goes through one metering proxy (`alb/meter.py`) that
  holds the API key, pins the model and reads the gateway's own cost figure
  for each call. All attempts count, failed ones included.
- **Headline number:** cost per finished task = all dollars spent on a pair's
  attempts / attempts that finished. Also shown: finish rate with a 95% Wilson
  range, cost per try, both-tries (pass^2), median minutes, tokens per try.
- **Left out, not failed:** an attempt where no call reached the model (the
  harness crashed on start, or the gateway failed throughout) is reported as
  unscored and re-run, because it says nothing about the pair.
- **Caps:** $0.75 per attempt and a whole-board cap, enforced by the proxy
  (HTTP 402 once reached).
- **Disclosed with every board:** run date, harness versions, model ids, the
  gateway, prices as of the run day, and the public/private task split.
- **Not claimed:** 18 tasks in small repos are not SWE-bench. The board says
  which pair finishes these tasks most cheaply, with its error bars, nothing
  wider.
- **Where it shows:** the run writes `board.json`, `board.md` and
  `agent-results.json` in the site's open agent-result format, so the board
  can join `/agents.html` as its own board ("ALB Gauntlet agent tasks"),
  ranked on its own and never averaged with the published boards there.
