# What the agents have learned

- **Show it:** `node bin/lease-ai-agent.js learn`
- **Undo the last change:** `node bin/lease-ai-agent.js learn <rentroll|docs|replies> --undo`. It takes back one change, with the correction behind it. Ask first.
- **Try again with everything saved so far:** `node bin/lease-ai-agent.js learn rentroll` or `learn tracker`. The tracker has no undo, because it only repeats what its finished jobs show.

It is all in the `learned` folder on this PC, and isn't uploaded with the code.

Be straight about what this is: the agents improve their saved knowledge and instructions, tested each time. They don't retrain the AI model or rewrite their own code.
