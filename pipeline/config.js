// AgentLeaderboards refresh pipeline — configuration
// Every data point on the site must trace to a source in this file.

module.exports = {
  siteUrl: 'https://agentleaderboards.com',
  // IndexNow key (not a secret: engines check it by fetching /<key>.txt, which build.js writes).
  // INDEXNOW_KEY in the environment overrides it; set this to '' to stop pinging.
  indexNowKey: 'f9e891253af657a6c87efc807da6be78',
  // Search console ownership tags, written into every page's <head> when set.
  googleSiteVerification: 'SAxXS10i0uGi-xsKGj2O5sbtQvN7vXw2bDupTse2fPU',
  // Google Search Console HTML-file method: the file Google gave Clay (Dec 27). build.js writes it.
  googleVerificationFile: 'google393d31393d181d63.html',
  bingSiteVerification: '',

  // Model providers to surface from the OpenRouter catalog (slug prefix -> display name)
  providers: {
    'anthropic': 'Anthropic',
    'openai': 'OpenAI',
    'google': 'Google',
    'x-ai': 'xAI',
    'deepseek': 'DeepSeek',
    'qwen': 'Qwen (Alibaba)',
    'moonshotai': 'Moonshot AI',
    'meta-llama': 'Meta',
    'mistralai': 'Mistral',
    'z-ai': 'Z.ai (Zhipu)',
    'minimax': 'MiniMax',
    'cohere': 'Cohere',
    'nousresearch': 'Nous Research',
  },
  // null = no cap: every text model in the catalog, open-weight and closed (Clay, Dec 23: "All models").
  maxModelsPerProvider: null,
  maxModelsTotal: null,
  // Self-serve API keys (server/keys.js, pipeline/keys-pages.js). While false the
  // site doesn't mention keys anywhere, so it never points agents at an endpoint
  // that isn't running. Set true in the same deploy that starts the API service.
  selfServeKeys: true,
  // Remote MCP server at /mcp (server/mcp.js, pipeline/mcp-pages.js). While false
  // the site doesn't advertise it. Set true in the deploy that adds the nginx
  // location from deploy/nginx-mcp.conf.
  mcpServer: true,
  // True when alb-api.service runs with ALB_ASK_LLM_MODEL and OPENROUTER_API_KEY set:
  // the Ask API and the MCP tool "ask" then send questions the rules can't place to
  // OpenRouter to reword them. The privacy page says so only when this is true, so
  // publish it as true BEFORE setting the model on the server, and set it back to
  // false only after the model is unset.
  askLlmStep: true,
  newReleaseWindowDays: 21,

  // Agent frameworks tracked via live GitHub stats.
  // gcrab has no public repo yet -> repo:null, metrics stay null (never fabricated).
  frameworks: [
    { id: 'openclaw',    name: 'OpenClaw',     repo: 'openclaw/openclaw',                category: 'personal-assistant', language: 'TypeScript', homepage: 'https://openclaw.ai' },
    { id: 'hermes-agent',name: 'Hermes Agent', repo: 'NousResearch/hermes-agent',        category: 'personal-assistant', language: 'Python',     homepage: 'https://hermes-agent.org' },
    // repo becomes fetchable the moment gcrab/gcrab is flipped public; until then the
    // GitHub fetch 404s harmlessly and metrics stay null (never fabricated).
    { id: 'gcrab',       name: 'gcrab',        repo: 'gcrab/gcrab',                      category: 'personal-assistant', language: 'Go',         homepage: 'https://gcrab.com', spotlight: true,
      note: 'Built by the AgentLeaderboards team. Single static Go binary, zero deps, hard 8K context budget, policy-gated exec, append-only replayable event log. Listed with full disclosure; GitHub metrics are only shown once public.' },
    { id: 'claude-code', name: 'Claude Code',  repo: 'anthropics/claude-code',           category: 'coding-agent',       language: 'TypeScript', homepage: 'https://claude.com/claude-code' },
    { id: 'codex',       name: 'Codex CLI',    repo: 'openai/codex',                     category: 'coding-agent',       language: 'Rust',       homepage: 'https://openai.com/codex' },
    { id: 'gemini-cli',  name: 'Gemini CLI',   repo: 'google-gemini/gemini-cli',         category: 'coding-agent',       language: 'TypeScript', homepage: 'https://github.com/google-gemini/gemini-cli' },
    { id: 'openhands',   name: 'OpenHands',    repo: 'All-Hands-AI/OpenHands',           category: 'coding-agent',       language: 'Python',     homepage: 'https://all-hands.dev' },
    { id: 'cline',       name: 'Cline',        repo: 'cline/cline',                      category: 'coding-agent',       language: 'TypeScript', homepage: 'https://cline.bot' },
    { id: 'aider',       name: 'aider',        repo: 'Aider-AI/aider',                   category: 'coding-agent',       language: 'Python',     homepage: 'https://aider.chat' },
    { id: 'crewai',      name: 'CrewAI',       repo: 'crewAIInc/crewAI',                 category: 'orchestration-sdk',  language: 'Python',     homepage: 'https://crewai.com' },
    { id: 'langgraph',   name: 'LangGraph',    repo: 'langchain-ai/langgraph',           category: 'orchestration-sdk',  language: 'Python',     homepage: 'https://langchain.com/langgraph' },
    { id: 'autogen',     name: 'AutoGen',      repo: 'microsoft/autogen',                category: 'orchestration-sdk',  language: 'Python',     homepage: 'https://github.com/microsoft/autogen' },
  ],

  sources: {
    openrouter: { url: 'https://openrouter.ai/api/v1/models', label: 'OpenRouter model catalog' },
    swebench:   { url: 'https://www.swebench.com/',           label: 'SWE-bench leaderboard' },
    github:     { url: 'https://api.github.com/repos/',       label: 'GitHub REST API' },
  },

  swebenchTopN: 20,

  // Affiliate links. These are the only paid links on the site. They render in a
  // separate "Where to run your agent" box, never as ranked rows, each with an
  // inline Affiliate badge and rel="sponsored". They never touch any score or
  // ordering. An entry with an empty url is not shown. Every entry must also be
  // named on /conflicts.html (that page lists this array).
  affiliates: [
    { id: 'railway', name: 'Railway', url: 'https://railway.com?referralCode=RPTa0i',
      blurb: 'Hosting that deploys an agent, bot or API straight from a GitHub repo, so you can run things like OpenClaw, Hermes Agent or a LangGraph service without managing a server yourself.',
      terms: 'New accounts get $20 in Railway credit through our link. If you become a paying customer, we earn 15% of your Railway bills for your first 12 months. You pay the same either way.' },
  ],
};
