# Which AI model should I use?

Generated: 2026-12-20T05:58:33.049Z · https://agentleaderboards.com/router.html

Capability comes from Arena human-preference boards (CC-BY-4.0), price from the OpenRouter catalog, retrieved 2026-12-20. Blended price = (input×3 + output×1) ÷ 4 USD per million tokens.

"Strength" rescales each board so 100% = parity with its leader. On Elo boards parity is a 0.50 head-to-head win probability; on Bradley-Terry agent boards parity is 1.0. Models with no published score on a board are omitted rather than estimated.

Every task as JSON in one fetch: https://agentleaderboards.com/api/v1/route/all.json

### Writing & editing code — `coding`

General programming: writing functions, refactoring, explaining code, debugging.

Measured by: Arena text / coding (published 2026-12-18). 38 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** Gemini Helium (`google/gemini-helium`) — $3.00/1M, 94% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 85% of leader strength
- **Best for agents:** Gemini Helium (`google/gemini-helium`) — $3.00/1M, 94% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1562 | 100% | $16.00 | yes |
| 2 | Gemini 4 Neon | `google/gemini-4-neon` | 1548 | 96% | $6.00 | yes |
| 3 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1547 | 96% | $8.00 | yes |
| 4 | Gemini Helium | `google/gemini-helium` | 1541 | 94% | $3.00 | yes |
| 5 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1539 | 93% | $8.00 | yes |
| 6 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1528 | 90% | $20.00 | yes |
| 7 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1511 | 86% | $3.00 | yes |
| 8 | GLM 5.3 Flash | `z-ai/glm-5.3-flash` | 1508 | 85% | $0.07 | yes |
| 9 | Kimi K3 | `moonshotai/kimi-k3` | 1506 | 84% | $4.12 | yes |
| 10 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1503 | 83% | $3.00 | yes |
| 11 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 1500 | 83% | $4.00 | yes |
| 12 | GLM 5.3 | `z-ai/glm-5.3` | 1500 | 82% | $0.40 | yes |

JSON: https://agentleaderboards.com/api/v1/route/coding.json

### Autonomous agent work — `agentic`

Multi-step tool-using tasks judged by humans on real agentic sessions — the closest signal to "will this model run my agent well".

Measured by: Arena agent (published 2026-12-18). 32 models scored.

- **Most capable:** Claude Fable 5.2 (`anthropic/claude-fable-5.2`) — $16.00/1M, 100% of leader strength
- **Best value:** Claude Fable 5.2 (`anthropic/claude-fable-5.2`) — $16.00/1M, 100% of leader strength
- **Budget:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 69% of leader strength
- **Best for agents:** Claude Fable 5.2 (`anthropic/claude-fable-5.2`) — $16.00/1M, 100% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 0.3463 | 100% | $16.00 | yes |
| 2 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 0.2937 | 85% | $16.00 | yes |
| 3 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 0.2755 | 80% | $8.00 | yes |
| 4 | Gemini 4 Neon | `google/gemini-4-neon` | 0.2400 | 69% | $6.00 | yes |
| 5 | Gemini 4 Carbon | `google/gemini-4-carbon` | 0.2122 | 61% | $8.00 | yes |
| 6 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 0.1865 | 54% | $4.00 | yes |
| 7 | Gemini Helium | `google/gemini-helium` | 0.1828 | 53% | $3.00 | yes |
| 8 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 0.1630 | 47% | $3.00 | yes |
| 9 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 0.1574 | 45% | $20.00 | yes |
| 10 | GPT-6.2 Astra | `openai/gpt-6.2-astra` | 0.1446 | 42% | $16.00 | yes |
| 11 | GPT-6.1 Terra | `openai/gpt-6.1-terra` | 0.1321 | 38% | $2.00 | yes |
| 12 | GPT-6.2 Sol | `openai/gpt-6.2-sol` | 0.1178 | 34% | $4.00 | yes |

JSON: https://agentleaderboards.com/api/v1/route/agentic.json

### Tool-call reliability — `agent-tool-reliability`

How rarely the model hallucinates or misuses tool calls during agent runs. Higher is better.

Measured by: Arena agent_tool_hallucination (published 2026-11-22). 25 models scored.

- **Most capable:** GPT-6.2 Astra (`openai/gpt-6.2-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 100% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 100% of leader strength
- **Best for agents:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 100% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.2 Astra | `openai/gpt-6.2-astra` | 0.0126 | 100% | $16.00 | yes |
| 2 | GPT-6.2 Sol | `openai/gpt-6.2-sol` | 0.0126 | 100% | $4.00 | yes |
| 3 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 0.0126 | 100% | $16.00 | yes |
| 4 | GPT-6.1 Terra | `openai/gpt-6.1-terra` | 0.0126 | 100% | $2.00 | yes |
| 5 | Kimi K3.1 Pro | `moonshotai/kimi-k3.1-pro` | 0.0126 | 100% | $2.18 | yes |
| 6 | Grok 4.7 | `x-ai/grok-4.7` | 0.0126 | 100% | $3.00 | yes |
| 7 | GLM 5.3 Flash | `z-ai/glm-5.3-flash` | 0.0126 | 100% | $0.07 | yes |
| 8 | GLM 5.3 | `z-ai/glm-5.3` | 0.0126 | 100% | $0.40 | yes |
| 9 | Grok 4.6 | `x-ai/grok-4.6` | 0.0126 | 100% | $3.00 | yes |
| 10 | Kimi K3 | `moonshotai/kimi-k3` | 0.0126 | 100% | $4.12 | yes |
| 11 | GLM 5.2 | `z-ai/glm-5.2` | 0.0126 | 100% | $1.07 | yes |
| 12 | Qwen4 Max | `qwen/qwen4-max` | 0.0124 | 98% | $2.13 | yes |

JSON: https://agentleaderboards.com/api/v1/route/agent-tool-reliability.json

### Following operator instructions — `agent-steerability`

How well an agent stays on the rails it was given during a session.

Measured by: Arena agent_steerability (published 2026-12-18). 34 models scored.

- **Most capable:** Claude Fable 5.2 (`anthropic/claude-fable-5.2`) — $16.00/1M, 100% of leader strength
- **Best value:** Claude Opus 5.5 (`anthropic/claude-opus-5.5`) — $8.00/1M, 94% of leader strength
- **Budget:** Claude Sonnet 5.5 (`anthropic/claude-sonnet-5.5`) — $4.00/1M, 69% of leader strength
- **Best for agents:** Claude Opus 5.5 (`anthropic/claude-opus-5.5`) — $8.00/1M, 94% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 0.1919 | 100% | $16.00 | yes |
| 2 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 0.1813 | 94% | $8.00 | yes |
| 3 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 0.1623 | 85% | $16.00 | yes |
| 4 | Gemini 4 Neon | `google/gemini-4-neon` | 0.1550 | 81% | $6.00 | yes |
| 5 | Gemini 4 Carbon | `google/gemini-4-carbon` | 0.1466 | 76% | $8.00 | yes |
| 6 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 0.1317 | 69% | $4.00 | yes |
| 7 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 0.1272 | 66% | $20.00 | yes |
| 8 | GPT-6.1 Terra | `openai/gpt-6.1-terra` | 0.0983 | 51% | $2.00 | yes |
| 9 | Gemini Helium | `google/gemini-helium` | 0.0968 | 50% | $3.00 | yes |
| 10 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 0.0928 | 48% | $3.00 | yes |
| 11 | GPT-6.2 Astra | `openai/gpt-6.2-astra` | 0.0850 | 44% | $16.00 | yes |
| 12 | GPT-6.2 Sol | `openai/gpt-6.2-sol` | 0.0757 | 39% | $4.00 | yes |

JSON: https://agentleaderboards.com/api/v1/route/agent-steerability.json

### Recovering from shell errors — `agent-recovery`

How well the model recovers after a failed terminal command instead of thrashing.

Measured by: Arena agent_bash_recovery_steps (published 2026-10-08). 18 models scored.

- **Most capable:** Claude Sonnet 5.5 (`anthropic/claude-sonnet-5.5`) — $4.00/1M, 100% of leader strength
- **Best value:** Claude Sonnet 5.5 (`anthropic/claude-sonnet-5.5`) — $4.00/1M, 100% of leader strength
- **Budget:** Claude Sonnet 5.5 (`anthropic/claude-sonnet-5.5`) — $4.00/1M, 100% of leader strength
- **Best for agents:** Claude Sonnet 5.5 (`anthropic/claude-sonnet-5.5`) — $4.00/1M, 100% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 0.1504 | 100% | $4.00 | yes |
| 2 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 0.1355 | 90% | $8.00 | yes |
| 3 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 0.1160 | 77% | $20.00 | yes |
| 4 | DeepSeek V4.1 Flash 1214 | `deepseek/deepseek-v4.1-flash-1214` | 0.0786 | 52% | $0.17 | yes |
| 5 | DeepSeek V4.1 Flash 1017 | `deepseek/deepseek-v4.1-flash-1017` | 0.0786 | 52% | $0.15 | yes |
| 6 | DeepSeek V4.1 Flash | `deepseek/deepseek-v4.1-flash` | 0.0786 | 52% | $0.16 | yes |
| 7 | Grok 4.7 | `x-ai/grok-4.7` | 0.0720 | 48% | $3.00 | yes |
| 8 | Grok 4.6 | `x-ai/grok-4.6` | 0.0568 | 38% | $3.00 | yes |
| 9 | Grok 4.5 | `x-ai/grok-4.5` | 0.0514 | 34% | $3.00 | yes |
| 10 | DeepSeek V4 Pro 0813 | `deepseek/deepseek-v4-pro-0813` | 0.0440 | 29% | $0.99 | yes |
| 11 | DeepSeek V4 Pro 0423 | `deepseek/deepseek-v4-pro` | 0.0440 | 29% | $1.04 | yes |
| 12 | Kimi K3 | `moonshotai/kimi-k3` | 0.0438 | 29% | $4.12 | yes |

JSON: https://agentleaderboards.com/api/v1/route/agent-recovery.json

### Hard reasoning — `reasoning`

Difficult prompts that separate frontier models from mid-tier ones.

Measured by: Arena text / hard_prompts (published 2026-12-18). 38 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 94% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 78% of leader strength
- **Best for agents:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 94% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1566 | 100% | $16.00 | yes |
| 2 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1553 | 96% | $8.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1544 | 94% | $6.00 | yes |
| 4 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1527 | 89% | $8.00 | yes |
| 5 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1526 | 88% | $20.00 | yes |
| 6 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1519 | 86% | $3.00 | yes |
| 7 | Gemini Helium | `google/gemini-helium` | 1516 | 86% | $3.00 | yes |
| 8 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1501 | 82% | $3.00 | yes |
| 9 | Kimi K3 | `moonshotai/kimi-k3` | 1495 | 80% | $4.12 | yes |
| 10 | GLM 5.3 | `z-ai/glm-5.3` | 1493 | 79% | $0.40 | yes |
| 11 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1488 | 78% | $16.00 | yes |
| 12 | GLM 5.3 Flash | `z-ai/glm-5.3-flash` | 1488 | 78% | $0.07 | yes |

JSON: https://agentleaderboards.com/api/v1/route/reasoning.json

### Mathematics — `math`

Quantitative and symbolic problem solving.

Measured by: Arena text / math (published 2026-12-18). 37 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 77% of leader strength
- **Best for agents:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1589 | 100% | $16.00 | yes |
| 2 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1537 | 85% | $8.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1535 | 85% | $6.00 | yes |
| 4 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1530 | 83% | $20.00 | yes |
| 5 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1528 | 83% | $3.00 | yes |
| 6 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1515 | 79% | $8.00 | yes |
| 7 | Gemini Helium | `google/gemini-helium` | 1512 | 78% | $3.00 | yes |
| 8 | GLM 5.3 Flash | `z-ai/glm-5.3-flash` | 1507 | 77% | $0.07 | yes |
| 9 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1506 | 77% | $3.00 | yes |
| 10 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1503 | 76% | $16.00 | yes |
| 11 | GLM 5.3 | `z-ai/glm-5.3` | 1499 | 75% | $0.40 | yes |
| 12 | Kimi K3 | `moonshotai/kimi-k3` | 1498 | 75% | $4.12 | yes |

JSON: https://agentleaderboards.com/api/v1/route/math.json

### Precise instruction following — `instruction-following`

Doing exactly what was asked, including format and constraint compliance.

Measured by: Arena text / instruction_following (published 2026-12-18). 38 models scored.

- **Most capable:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Hydrogen (`google/gemini-4-hydrogen`) — $3.00/1M, 90% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 81% of leader strength
- **Best for agents:** Gemini 4 Hydrogen (`google/gemini-4-hydrogen`) — $3.00/1M, 90% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1545 | 100% | $8.00 | yes |
| 2 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1543 | 99% | $16.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1530 | 96% | $6.00 | yes |
| 4 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1528 | 95% | $8.00 | yes |
| 5 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1519 | 92% | $20.00 | yes |
| 6 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1512 | 90% | $3.00 | yes |
| 7 | Gemini Helium | `google/gemini-helium` | 1497 | 86% | $3.00 | yes |
| 8 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1489 | 84% | $16.00 | yes |
| 9 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1486 | 83% | $3.00 | yes |
| 10 | Kimi K3 | `moonshotai/kimi-k3` | 1486 | 83% | $4.12 | yes |
| 11 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 1483 | 82% | $4.00 | yes |
| 12 | GLM 5.3 | `z-ai/glm-5.3` | 1482 | 82% | $0.40 | yes |

JSON: https://agentleaderboards.com/api/v1/route/instruction-following.json

### Long multi-turn chat — `long-conversation`

Holding context and coherence across a long back-and-forth.

Measured by: Arena text / multi_turn (published 2026-12-18). 38 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 95% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 74% of leader strength
- **Best for agents:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 95% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1565 | 100% | $16.00 | yes |
| 2 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1547 | 95% | $8.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1529 | 90% | $6.00 | yes |
| 4 | Gemini Helium | `google/gemini-helium` | 1516 | 86% | $3.00 | yes |
| 5 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1508 | 84% | $8.00 | yes |
| 6 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1496 | 80% | $3.00 | yes |
| 7 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1493 | 79% | $20.00 | yes |
| 8 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1492 | 79% | $3.00 | yes |
| 9 | Kimi K3 | `moonshotai/kimi-k3` | 1488 | 78% | $4.12 | yes |
| 10 | GLM 5.3 | `z-ai/glm-5.3` | 1477 | 75% | $0.40 | yes |
| 11 | GLM 5.3 Flash | `z-ai/glm-5.3-flash` | 1473 | 74% | $0.07 | yes |
| 12 | GLM 5.1 | `z-ai/glm-5.1` | 1472 | 74% | $1.44 | yes |

JSON: https://agentleaderboards.com/api/v1/route/long-conversation.json

### Long inputs — `long-input`

Handling long prompts well. Pair this with the context-window column.

Measured by: Arena text / longer_query (published 2026-12-18). 38 models scored.

- **Most capable:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Hydrogen (`google/gemini-4-hydrogen`) — $3.00/1M, 90% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 78% of leader strength
- **Best for agents:** Gemini 4 Hydrogen (`google/gemini-4-hydrogen`) — $3.00/1M, 90% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1557 | 100% | $8.00 | yes |
| 2 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1550 | 98% | $16.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1539 | 95% | $6.00 | yes |
| 4 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1528 | 92% | $8.00 | yes |
| 5 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1523 | 90% | $3.00 | yes |
| 6 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1523 | 90% | $20.00 | yes |
| 7 | Gemini Helium | `google/gemini-helium` | 1514 | 88% | $3.00 | yes |
| 8 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1497 | 83% | $16.00 | yes |
| 9 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1496 | 83% | $3.00 | yes |
| 10 | Kimi K3 | `moonshotai/kimi-k3` | 1492 | 82% | $4.12 | yes |
| 11 | GLM 5.3 | `z-ai/glm-5.3` | 1487 | 80% | $0.40 | yes |
| 12 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 1485 | 80% | $4.00 | yes |

JSON: https://agentleaderboards.com/api/v1/route/long-input.json

### Creative writing — `creative-writing`

Fiction, copy, and stylistic work.

Measured by: Arena text / creative_writing (published 2026-12-18). 38 models scored.

- **Most capable:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 91% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 68% of leader strength
- **Best for agents:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 91% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1560 | 100% | $8.00 | yes |
| 2 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1536 | 93% | $16.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1531 | 91% | $6.00 | yes |
| 4 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1530 | 91% | $8.00 | yes |
| 5 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1517 | 88% | $3.00 | yes |
| 6 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1515 | 87% | $20.00 | yes |
| 7 | Gemini Helium | `google/gemini-helium` | 1512 | 86% | $3.00 | yes |
| 8 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1510 | 86% | $16.00 | yes |
| 9 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1484 | 78% | $3.00 | yes |
| 10 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 1464 | 73% | $4.00 | yes |
| 11 | GLM 5.2 | `z-ai/glm-5.2` | 1459 | 72% | $1.07 | yes |
| 12 | GLM 5.3 | `z-ai/glm-5.3` | 1458 | 71% | $0.40 | yes |

JSON: https://agentleaderboards.com/api/v1/route/creative-writing.json

### General assistant — `general`

Broad everyday use with no single specialism.

Measured by: Arena text (published 2026-12-18). 38 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 94% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 79% of leader strength
- **Best for agents:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 94% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1545 | 100% | $16.00 | yes |
| 2 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1537 | 98% | $8.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1524 | 94% | $6.00 | yes |
| 4 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1511 | 90% | $8.00 | yes |
| 5 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1511 | 90% | $20.00 | yes |
| 6 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1506 | 89% | $3.00 | yes |
| 7 | Gemini Helium | `google/gemini-helium` | 1503 | 88% | $3.00 | yes |
| 8 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1486 | 83% | $3.00 | yes |
| 9 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1481 | 82% | $16.00 | yes |
| 10 | GLM 5.3 | `z-ai/glm-5.3` | 1476 | 80% | $0.40 | yes |
| 11 | Kimi K3 | `moonshotai/kimi-k3` | 1475 | 80% | $4.12 | yes |
| 12 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 1470 | 79% | $4.00 | yes |

JSON: https://agentleaderboards.com/api/v1/route/general.json

### Software & IT services — `software-it`

Professional software/IT domain questions.

Measured by: Arena text / industry_software_and_it_services (published 2026-12-18). 38 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 90% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 78% of leader strength
- **Best for agents:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 90% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1578 | 100% | $16.00 | yes |
| 2 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1544 | 90% | $8.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1538 | 89% | $6.00 | yes |
| 4 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1531 | 86% | $8.00 | yes |
| 5 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1523 | 84% | $20.00 | yes |
| 6 | Gemini Helium | `google/gemini-helium` | 1521 | 84% | $3.00 | yes |
| 7 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1512 | 81% | $3.00 | yes |
| 8 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1502 | 78% | $3.00 | yes |
| 9 | GLM 5.3 Flash | `z-ai/glm-5.3-flash` | 1499 | 78% | $0.07 | yes |
| 10 | Kimi K3 | `moonshotai/kimi-k3` | 1498 | 77% | $4.12 | yes |
| 11 | GLM 5.3 | `z-ai/glm-5.3` | 1496 | 77% | $0.40 | yes |
| 12 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 1495 | 77% | $4.00 | yes |

JSON: https://agentleaderboards.com/api/v1/route/software-it.json

### Legal & government — `legal`

Legal-domain prompts. Not legal advice; check outputs.

Measured by: Arena text / industry_legal_and_government (published 2026-12-18). 37 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Hydrogen (`google/gemini-4-hydrogen`) — $3.00/1M, 91% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 76% of leader strength
- **Best for agents:** Gemini 4 Hydrogen (`google/gemini-4-hydrogen`) — $3.00/1M, 91% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1563 | 100% | $16.00 | yes |
| 2 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1556 | 98% | $8.00 | yes |
| 3 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1530 | 91% | $3.00 | yes |
| 4 | Gemini 4 Neon | `google/gemini-4-neon` | 1526 | 89% | $6.00 | yes |
| 5 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1524 | 89% | $20.00 | yes |
| 6 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1523 | 89% | $8.00 | yes |
| 7 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1503 | 83% | $3.00 | yes |
| 8 | Kimi K3 | `moonshotai/kimi-k3` | 1494 | 80% | $4.12 | yes |
| 9 | GLM 5.2 | `z-ai/glm-5.2` | 1489 | 79% | $1.07 | yes |
| 10 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1487 | 79% | $16.00 | yes |
| 11 | GLM 5.3 | `z-ai/glm-5.3` | 1480 | 77% | $0.40 | yes |
| 12 | GLM 5.3 Flash | `z-ai/glm-5.3-flash` | 1476 | 76% | $0.07 | yes |

JSON: https://agentleaderboards.com/api/v1/route/legal.json

### Medicine & healthcare — `medicine`

Clinical and healthcare prompts. Not medical advice; check outputs.

Measured by: Arena text / industry_medicine_and_healthcare (published 2026-12-18). 37 models scored.

- **Most capable:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 100% of leader strength
- **Best value:** Qwen3.8 Max (0902) (`qwen/qwen3.8-max-0902`) — $3.00/1M, 92% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 82% of leader strength
- **Best for agents:** Qwen3.8 Max (0902) (`qwen/qwen3.8-max-0902`) — $3.00/1M, 92% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1538 | 100% | $8.00 | yes |
| 2 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1533 | 98% | $20.00 | yes |
| 3 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1522 | 95% | $8.00 | yes |
| 4 | Gemini 4 Neon | `google/gemini-4-neon` | 1522 | 95% | $6.00 | yes |
| 5 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1510 | 92% | $3.00 | yes |
| 6 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1507 | 91% | $16.00 | yes |
| 7 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1503 | 90% | $3.00 | yes |
| 8 | GLM 5.3 | `z-ai/glm-5.3` | 1485 | 85% | $0.40 | yes |
| 9 | Kimi K3 | `moonshotai/kimi-k3` | 1482 | 84% | $4.12 | yes |
| 10 | GLM 5.3 Flash | `z-ai/glm-5.3-flash` | 1476 | 82% | $0.07 | yes |
| 11 | GLM 5.2 | `z-ai/glm-5.2` | 1475 | 82% | $1.07 | yes |
| 12 | GLM 5.1 | `z-ai/glm-5.1` | 1474 | 82% | $1.44 | yes |

JSON: https://agentleaderboards.com/api/v1/route/medicine.json

### Science — `science`

Life, physical and social science prompts.

Measured by: Arena text / industry_life_and_physical_and_social_science (published 2026-12-18). 38 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Hydrogen (`google/gemini-4-hydrogen`) — $3.00/1M, 93% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 80% of leader strength
- **Best for agents:** Gemini 4 Hydrogen (`google/gemini-4-hydrogen`) — $3.00/1M, 93% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1556 | 100% | $16.00 | yes |
| 2 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1547 | 97% | $8.00 | yes |
| 3 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1538 | 95% | $20.00 | yes |
| 4 | Gemini 4 Neon | `google/gemini-4-neon` | 1537 | 95% | $6.00 | yes |
| 5 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1530 | 93% | $3.00 | yes |
| 6 | Gemini Helium | `google/gemini-helium` | 1527 | 92% | $3.00 | yes |
| 7 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1524 | 91% | $8.00 | yes |
| 8 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1516 | 89% | $3.00 | yes |
| 9 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1502 | 85% | $16.00 | yes |
| 10 | GLM 5.3 | `z-ai/glm-5.3` | 1501 | 84% | $0.40 | yes |
| 11 | Kimi K3 | `moonshotai/kimi-k3` | 1499 | 84% | $4.12 | yes |
| 12 | GLM 5.2 | `z-ai/glm-5.2` | 1488 | 81% | $1.07 | yes |

JSON: https://agentleaderboards.com/api/v1/route/science.json

### Business & finance — `business-finance`

Management, operations and financial prompts.

Measured by: Arena text / industry_business_and_management_and_financial_operations (published 2026-12-18). 38 models scored.

- **Most capable:** GPT-6.3 Astra (`openai/gpt-6.3-astra`) — $16.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 94% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 75% of leader strength
- **Best for agents:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 94% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1548 | 100% | $16.00 | yes |
| 2 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1527 | 94% | $8.00 | yes |
| 3 | Gemini 4 Neon | `google/gemini-4-neon` | 1501 | 87% | $6.00 | yes |
| 4 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1495 | 85% | $8.00 | yes |
| 5 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1495 | 85% | $3.00 | yes |
| 6 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1493 | 84% | $20.00 | yes |
| 7 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1481 | 81% | $3.00 | yes |
| 8 | Gemini Helium | `google/gemini-helium` | 1472 | 78% | $3.00 | yes |
| 9 | Kimi K3.1 Pro | `moonshotai/kimi-k3.1-pro` | 1469 | 78% | $2.18 | yes |
| 10 | Kimi K3 | `moonshotai/kimi-k3` | 1469 | 78% | $4.12 | yes |
| 11 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 1463 | 76% | $4.00 | yes |
| 12 | GLM 5.3 | `z-ai/glm-5.3` | 1461 | 75% | $0.40 | yes |

JSON: https://agentleaderboards.com/api/v1/route/business-finance.json

### Writing & language — `writing`

Literature, language and professional writing.

Measured by: Arena text / industry_writing_and_literature_and_language (published 2026-12-18). 38 models scored.

- **Most capable:** Gemini 4 Carbon (`google/gemini-4-carbon`) — $8.00/1M, 100% of leader strength
- **Best value:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 94% of leader strength
- **Budget:** GLM 5.3 Flash (`z-ai/glm-5.3-flash`) — $0.07/1M, 73% of leader strength
- **Best for agents:** Gemini 4 Neon (`google/gemini-4-neon`) — $6.00/1M, 94% of leader strength

| # | Model | ID | Score | Strength | $/1M | Tools |
|---|---|---|---|---|---|---|
| 1 | Gemini 4 Carbon | `google/gemini-4-carbon` | 1552 | 100% | $8.00 | yes |
| 2 | Gemini 4 Neon | `google/gemini-4-neon` | 1531 | 94% | $6.00 | yes |
| 3 | Claude Opus 5.5 | `anthropic/claude-opus-5.5` | 1529 | 93% | $8.00 | yes |
| 4 | GPT-6.3 Astra | `openai/gpt-6.3-astra` | 1524 | 92% | $16.00 | yes |
| 5 | Claude Fable 5.1 | `anthropic/claude-fable-5.1` | 1515 | 89% | $20.00 | yes |
| 6 | Gemini 4 Hydrogen | `google/gemini-4-hydrogen` | 1513 | 89% | $3.00 | yes |
| 7 | Gemini Helium | `google/gemini-helium` | 1507 | 87% | $3.00 | yes |
| 8 | Claude Fable 5.2 | `anthropic/claude-fable-5.2` | 1502 | 86% | $16.00 | yes |
| 9 | Qwen3.8 Max (0902) | `qwen/qwen3.8-max-0902` | 1482 | 80% | $3.00 | yes |
| 10 | Kimi K3 | `moonshotai/kimi-k3` | 1471 | 77% | $4.12 | yes |
| 11 | Claude Sonnet 5.5 | `anthropic/claude-sonnet-5.5` | 1468 | 76% | $4.00 | yes |
| 12 | GLM 5.3 | `z-ai/glm-5.3` | 1467 | 76% | $0.40 | yes |

JSON: https://agentleaderboards.com/api/v1/route/writing.json
