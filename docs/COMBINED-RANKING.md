# Combined rankings (draft)

Clay, Jan 1 2027: "I want us to be the most accurate possible and not rely on one source, but ideally average of multiple sources."

## Method

1. **One scale.** The source that covers the most models on a board sets the scale. That is Arena on every board today. It sets the units only and gets no extra weight.
2. **Link each other source to that scale** through the models both have scored, with at least 8 in common. The link is a straight line fitted with Theil-Sen (the median of all pairwise slopes), so one odd model can't drag it. If a source orders models the opposite way to the scale source, or shares too few models with it, it is not used, and the board names it and says why. Linking beats percentiles: a source that only scores strong models would otherwise push its weakest model to the bottom.
3. **Weighted average** of each model's values on that scale. If a source lacks a model, it is left out of that model's average and never estimated.
4. **Show everything per row:** each source's raw value, its value on the board scale, weight, date and link, plus how many sources the row rests on and the spread between its highest and lowest source.
5. **Board universe unchanged.** A model is on a board only if Arena scores it and an API host prices it. So every row has the scale source, and no model is ranked off a single outside source extrapolated past the range the sources share.

Code: `pipeline/combine.js` (method) and `combineBoard` in `pipeline/router.js` (which sources each board uses). Each route file gets `combined_method` and, per model, `combined` (score, rank, sources_used, sources_possible, spread, parts). The board order is **not** changed yet.

Compatible with the proprietary score: when the score/router thread's own Gauntlet score exists, it becomes one more source in `COMBINE`, linked and weighted like the others.

## Sources per board

| Board | In hand today | Weight | Added on the server when available |
|---|---|---|---|
| Coding | Arena text / coding; Artificial Analysis Intelligence Index | 1; 0.5 (general index, half weight until the Coding Index is in the OpenRouter catalog) | Arena WebDev (same Arena dataset; folder name not yet confirmed), Artificial Analysis Coding Index (1) |
| Agent boards | Arena agent boards | 1 | Artificial Analysis Agentic Index (1), not in the catalog today |
| Reasoning, maths, science, general, legal, medicine, business, instructions, long input | Arena category; Artificial Analysis Intelligence Index | 1; 1 | |
| Creative writing, writing, long conversation | Arena only | 1 | No second source that measures writing yet, so these stay single-source and say so |

Candidates to evaluate next. None were checked from here, because this sandbox can't reach them. Each needs a licence check before we republish its numbers: Aider Polyglot (coding), SWE-bench Verified bash-only (coding; our copy is from Feb 2026 and names older models), LiveBench (several categories), Epoch AI Benchmarking Hub (CC-BY), LiveCodeBench.

## Preview: code board, Dec 20 sample data

This uses the committed Dec 20 snapshot (Arena text / coding plus the Artificial Analysis Intelligence Index, which covers 15 of 38 models). The live board uses Jan 1 data and, once fetched, Arena WebDev, so its numbers will differ.

| Combined | Arena only | Model | Arena text/coding | AA Intelligence | On Arena scale | Sources |
| 1 | 1 | GPT-6.3 Astra | 1562 | 61 | 1556 | 2/2 |
| 2 | 2 | Gemini 4 Neon | 1548 | 59 | 1548 | 2/2 |
| 3 | 3 | Gemini 4 Carbon | 1547 | 55 | 1533 | 2/2 |
| 4 | 4 | Gemini Helium | 1541 | 55 | 1533 | 2/2 |
| 5 | 5 | Claude Opus 5.5 | 1539 | 55 | 1533 | 2/2 |
| 6 | 6 | Claude Fable 5.1 | 1528 | — | — | 1/2 |
| 7 | 13 | Claude Fable 5.2 | 1493 | 62 | 1560 | 2/2 |
| 8 | 7 | Gemini 4 Hydrogen | 1511 | 50 | 1514 | 2/2 |
| 9 | 11 | Claude Sonnet 5.5 | 1500 | 52 | 1522 | 2/2 |
| 10 | 9 | Kimi K3 | 1506 | — | — | 1/2 |
| 11 | 10 | Qwen3.8 Max (0902) | 1503 | — | — | 1/2 |
| 12 | 12 | GLM 5.3 | 1500 | — | — | 1/2 |
| 13 | 15 | Kimi K2.6 | 1489 | — | — | 1/2 |
| 14 | 14 | Kimi K3.1 Pro | 1489 | 43 | 1487 | 2/2 |
| 15 | 16 | GLM 5.2 | 1488 | — | — | 1/2 |
| 16 | 17 | GLM 5.1 | 1485 | — | — | 1/2 |
| 17 | 20 | GPT-6.1 Terra | 1476 | 47 | 1503 | 2/2 |
| 18 | 18 | Kimi K2.5 | 1484 | — | — | 1/2 |
| 19 | 19 | Qwen3.8 27B | 1482 | — | — | 1/2 |
| 20 | 8 | GLM 5.3 Flash | 1508 | 26 | 1422 | 2/2 |

What it shows: Claude Fable 5.2 moves from #13 to #7 because Artificial Analysis rates it highest of all (62). GLM 5.3 Flash drops from #8 to #20 (Artificial Analysis 26). Rows marked 1/2 rest on Arena alone, because Artificial Analysis doesn't list them.
