# Tracker agent

Keeps a list of open work: repairs, renewals, documents to chase, calls to return.

- **What's open or late:** `node bin/lease-ai-agent.js tracker`. Lead with what's late.
- **Add:** `node bin/lease-ai-agent.js tracker add 'Fix the kitchen tap' --kind repair --unit 204`. Add `--due 2027-02-01` if there's a real deadline. Use the same few kinds each time, because it learns per kind.
- **Finish:** `node bin/lease-ai-agent.js tracker done 12`

After a rent roll, a document question or a reply that leaves work to do, offer to add it. Add several only after the person agrees to the list. Leave out names and contact details: the unit number is enough.

A due date here is a reminder, not a legal deadline. For a notice period or a tribunal date, ask the person for the date and use `--due`.

**Learning:** finishing a job teaches it how long that kind really takes. After four finished jobs of one kind it replays them, and changes its estimate only if the new one would have been closer.
