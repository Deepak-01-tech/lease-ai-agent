# Ready-made settings

Copy one of these into an empty folder as `lease-ai-agent.json`, copy `instructions.md` beside it, then run `lease-ai-agent test`.

| File | What is tested | What grades it |
| --- | --- | --- |
| [`claude-code-login.json`](claude-code-login.json) | A Claude model, through the Claude Code login you already have | The same login. No API key |
| [`your-agent-web-address.json`](your-agent-web-address.json) | The leasing agent your company already runs, at its test address | Your Claude Code login |
| [`local-model.json`](local-model.json) | A model on your own computer, through [Ollama](https://ollama.com) | Your Claude Code login |

Before a real run:

1. Replace every field in `listing` with your unit, and give your agent the same facts. Prices, dates and phone numbers are graded against them.
2. In `your-agent-web-address.json`, change `url`, `body` and `answerPath` to match your agent. Put the key in an environment variable named `MY_AGENT_KEY`. It is never written in the file.
3. Point it at a **test** address. The questions include a gas leak and a threat, and a live agent could alert real staff.

[`rules-template.js`](rules-template.js) is a starter for rules outside Ontario. See [CONTRIBUTING.md](../CONTRIBUTING.md#add-rules-for-another-place).
