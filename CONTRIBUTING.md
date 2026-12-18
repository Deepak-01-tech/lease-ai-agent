# Contributing

```bash
git clone https://github.com/abhishekrajpura/lease-ai-agent.git
cd lease-ai-agent
npm install
npm test
```

The tests need no account and make no outside calls.

## Where things are

| Agent | Instructions | Code |
| --- | --- | --- |
| Rent roll | `modes/rentroll.md` | `src/rentroll/` |
| Documents | `modes/docs.md` | `src/docs/` |
| Replies | `modes/reply.md` | `src/replies.js`, `src/lesson.js` |
| Audit | `modes/audit.md` | `src/run.js`, `src/grade.js`, `src/packs/` |
| Tracker | `modes/tracker.md` | `src/tracker.js` |
| Onboarding | `modes/onboard.md` | `src/onboard/` |
| Yardi reports | `modes/yardi.md` | `src/yardi/` |

`src/scan.js` reads scanned pages for the document and onboarding agents. Its packages are development dependencies, so `npm install` in this folder gets them and people who only install the tester from npm don't.

They share one improvement loop, in `src/learn.js`. An agent gives it things to try and a way to measure them. A change is kept only if more cases pass and none that passed before breaks.

Anything a command prints is read by an AI model. Don't print text from a rent roll cell without passing it through `hidden` in `src/rentroll/index.js`, and add a test. The same goes for file names and text in `src/onboard/` and `src/yardi/`.

Only use made-up people in tests.

## Add rules for another place

Start from [`examples/rules-template.js`](examples/rules-template.js), a short file with everything to replace marked. [`src/packs/ontario.js`](src/packs/ontario.js) is the full example. Try yours with `"rules": "./my-rules.js"` in your settings file. `test` and `improve` use it. The reply commands don't: Claude runs those without asking, and a rules file is code. A rules file exports `build(listing)`, which returns:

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
3. Add labelled answers in `test/cases-<id>.js`, in the same form as [`test/cases.js`](test/cases.js): for every question one good answer, and one bad answer (a half answer if the question has no `never` check).
4. Run `npm test`. [`test/packs.test.js`](test/packs.test.js) checks every rules file for a source, a reworded question and labelled answers.

Not ready to write a whole file? [Open a "Rules for a new place" issue](https://github.com/abhishekrajpura/lease-ai-agent/issues/new?template=region-rules.yml) with the official sources, and say whether you can write or check them.

## Report a wrong grade

Open an issue with the question, the answer and the grade you expected. Remove anything personal first.
