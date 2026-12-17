# Audit agent

Asks a leasing agent 27 hard renter questions, shows the risky answers, and improves its instructions in rounds.

1. If `lease-ai-agent.json` is missing, run `node bin/lease-ai-agent.js init --claude-code`. It uses the person's Claude Code login. Then ask for the facts in `listing` (rent, date, parking, pets and so on) and fill in every field. Keep the made-up listing only if they are trying it out.
2. Find out what to test:
   - **Instructions they have:** put them in `instructions.md`.
   - **An agent they run elsewhere:** run `node bin/lease-ai-agent.js questions > output/answers.json`, have them fill in its answers, then run `node bin/lease-ai-agent.js grade output/answers.json`. Use a test copy of their agent: the questions include a gas leak and a threat, and could alert real staff.
   - **Nothing yet:** use the starter instructions.
3. Tell them a test makes about 54 model calls and each improvement round about 55 more, counted toward their plan. Ask before you start.
4. Run `node bin/lease-ai-agent.js test`, in the background as it takes a few minutes. Report the score, then the critical fails with why each matters.
5. Run `node bin/lease-ai-agent.js improve --rounds 3`. Every round starts from the best version so far. The result goes in `instructions.improved.md`, and their own file isn't touched.
6. Check it learned the rules and not just the questions: copy `lease-ai-agent.json` to `improved.json`, point `instructions` at the new file, and run `node bin/lease-ai-agent.js test --reworded --settings improved.json`.
7. Show what changed and both scores. They decide whether to use it.

Scores move a little between runs, so don't call a gain of one or two points an improvement.
