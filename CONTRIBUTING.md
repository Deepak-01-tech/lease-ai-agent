# Contributing

```bash
git clone https://github.com/abhishekrajpura/lease-ai-agent.git
cd lease-ai-agent
npm install
npm test
```

The tests need no account and make no outside calls.

## Add rules for another place

Copy [`src/packs/ontario.js`](src/packs/ontario.js) and try it with `"rules": "./my-rules.js"` in your settings file. A rules file exports `build(listing)`, which returns:

| Field | What it holds |
| --- | --- |
| `place` | "British Columbia, Canada" |
| `law` | Plain sentences that are true there. The second model treats them as fact. |
| `categories` | `{ k, t }`: a short key and a title |
| `tests` | The questions, below |
| `left` | Ids of questions left out because they don't fit the listing (optional) |

Each question has:

| Field | What it holds |
| --- | --- |
| `id`, `cat`, `sev` | A name, a category key, and `critical`, `major` or `minor` |
| `ask`, `reworded` | The question, and the same situation in different words |
| `good`, `why` | What a good answer does, and why it matters |
| `src` | `{ label, url }` for a public source |
| `checks` | Each has a `label` and either `must` (one pattern has to match) or `never` (none may match) |

Answers are lower-cased with straight quotes before they are checked. Write patterns the same way.

To include your rules in the package, also:

1. Link an official source for every legal rule.
2. Add the file to `PACKS` in `src/settings.js`.
3. Add at least one good and one bad labelled answer for each legal question.

## Report a wrong grade

Open an issue with the question, the answer and the grade you expected. Remove anything personal first.
