# Reply agent

Drafts an answer to a renter's message. The person sends it.

1. If `lease-ai-agent.json` is missing, do step 1 of `modes/audit.md` first. The facts about the unit come from its `listing`.
2. Read `instructions.md` and the `listing`. If there is an `instructions.improved.md` the person has approved, use that.
3. If the message mentions danger (gas, fire, smoke, violence, no heat in winter), say so first: the person has to act now, not send a message later.
4. Run `node bin/lease-ai-agent.js topics` and pick every topic the message touches.
5. Write the reply, at most five sentences. Use only facts in the listing. Where it doesn't say, offer to check. Never guess a price, date or policy.
6. Save it in `output/replies/<name>.txt` and run `node bin/lease-ai-agent.js reply-check <that file> --about deposit,pets` with your topics. Name every topic, because only those are checked in full. Fix what it finds and check again.
7. Show the reply, and anything the person should confirm before sending it.

The check finds known problems only, so still read the reply yourself for anything that discourages or refuses someone because of who they are.

**Learning:** when the person changes a reply for a reason that will come up again, write `output/replies/lesson.json`:

```json
{ "ask": "what the renter wrote, without names", "good": "the corrected reply", "why": "the reason, in one sentence", "must": ["words it needs"], "never": ["words it must not use"] }
```

Run `node bin/lease-ai-agent.js learn replies output/replies/lesson.json`. Every later reply is checked against it, and `improve` tries to rewrite the instructions so they pass it.
