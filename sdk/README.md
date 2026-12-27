# Agentleaderboards router SDK (v0.1, draft)

Pick a model per request from Agentleaderboards' public rankings and live
prices. Runs inside your app: it downloads `/api/v1/route/all.json` (cached,
ETag-aware), labels the request with free local rules, and returns the best
model for your limits. It never calls a model and never sends your prompt.

Get it (one file each, no packages to install):

```sh
curl -O https://agentleaderboards.com/sdk/python/alb_router.py   # Python 3.9+
curl -O https://agentleaderboards.com/sdk/js/alb-router.mjs      # Node 18+, Deno, browsers
```

This is the most private way to route: the only request it makes is a GET for
the public rankings file, with no prompt, key or identifier in it.

Python (3.9+, standard library only):

```python
from alb_router import Router
r = Router()
pick = r.choose("Fix this KeyError in my parser", max_cost_per_call=0.02, min_quality=0.9)
print(pick.model, pick.fallbacks, pick.reason)

# or label it yourself (e.g. with your own small classifier)
pick = r.choose(label="extraction", max_cost_per_call=0.02, min_quality=0.9, in_tokens=1500, out_tokens=300)

# keep one model for a whole conversation (protects prompt-cache savings)
pick = r.choose(prompt, session=conversation_id)

# record outcomes locally, then see cost per successful task for your app
r.report(pick, success=True, cost_usd=0.004)
```

JavaScript (Node 18+, Deno, browsers):

```js
import { Router } from "./alb-router.mjs";
const r = new Router();
const pick = await r.choose({ prompt, maxCostPerCall: 0.02, minQuality: 0.9 });
```

Command line:

```sh
python3 sdk/python/alb_router.py "Write a poem about the tide" --max-cost 0.01
python3 sdk/python/alb_router.py --export litellm --label coding     # LiteLLM complexity tiers
python3 sdk/python/alb_router.py --export openrouter --label coding  # OpenRouter models array
```

Labels: coding, agentic, math, reasoning, writing, creative, long_document,
extraction, legal, medicine, chat. Quality and cost rules are in [DESIGN.md](DESIGN.md).

Tests: `python3 -m unittest discover -s sdk/python/tests` and
`node --test sdk/js/test/*.test.mjs` (the JS test checks it picks exactly what
the Python version picks).


New in the 1.4 export: `cached_tokens=` prices the part of your prompt that hits the provider's cache at the cached rate (where the model lists one), and `needs_json=True` keeps only models that declare JSON mode or structured outputs. Both are declared by the catalogue, not measured.
