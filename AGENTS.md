# Lease AI Agent

Seven agents for a property office, run from this folder by an AI coding tool such as Claude Code. There is no API key: they use the login the person already has.

When someone asks for property work (a rent roll, a document question, a reply to a renter, a leasing agent test, open repairs or renewals, a new customer's files, reports exported from Yardi), read `.claude/skills/lease-ai-agent/SKILL.md` and follow it. In Claude Code they can also type `/lease-ai-agent`.

- Never open files in the `rentrolls`, `onboarding` or `yardi` folders inside `inbox` and `output`, or in `data/scans`. They hold people's personal details.
- Never send anything to anyone. Draft it and let the person send it.

When working on the code itself: run `npm test`, and read `CONTRIBUTING.md`.
