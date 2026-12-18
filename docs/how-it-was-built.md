# How this was built, and what went wrong on the way

I built these agents with Claude Code to answer one question: can an AI agent do real office work on property files without an API key, without sending tenants' names anywhere, and without me trusting it blindly? This page covers the four design choices that mattered and the failures that shaped them.

## 1. The model never sees the names

A rent roll is a list of people and what they owe. Sending that file to an AI model is the easy design, and the wrong one for an office that holds other people's details.

What it does now:

- A plain program on your computer cleans the rent roll, sorts a new customer's files and reads Yardi exports.
- The model sees a summary: column names, counts, dates, amounts and unit numbers. Tenants' names, emails and phone numbers are left out.
- The settings in this folder block Claude from opening the raw files at all ([`.claude/settings.json`](../.claude/settings.json)).
- Scanned pages are read on your computer. It works with the network off.

This is a guard, not a guarantee, and the README says so. A very unusual file could still put a name in a column heading.

## 2. A change is kept only if it measurably helps

"Self-improving" is easy to say and easy to get wrong. An agent that rewrites its own instructions can make itself worse and never notice.

The rule here ([`src/learn.js`](../src/learn.js)):

1. Every correction a person makes is saved as a permanent test case.
2. The agent proposes changes and measures each one on every saved case.
3. A change is kept only if more cases pass **and none that passed before breaks**.
4. The next round starts from the improved version.
5. It changes saved knowledge and instructions. It never edits its own code or its safety rules.

For the leasing agent, a rewritten set of instructions is kept only if the score goes up and critical fails don't. In one live run that took a basic agent from 93 to 97.

## 3. Every grade is checked twice

The leasing test grades an answer two ways: fixed word rules, and a second model that reads for meaning. The stricter grade wins.

Neither is enough alone. On answers written to dodge the word rules, measured in the [AI Labs](https://github.com/abhishekrajpura/ai-labs) copy of this test, the rules caught 0 of 26 bad ones. The second model caught 25 and 26 of 26 in two runs, and it also failed one or two good answers each time. So the tool reports both, and says which is which.

## 4. A check has to be able to say "I couldn't read this"

The agents refuse more than they guess. The document agent answers only with sentences it can quote word for word. The scan reader marks a page "hard to read" below a confidence level, and every fact taken from a scan carries that label to the final report.

## What went wrong

| What I expected | What happened | What changed |
| --- | --- | --- |
| The scan reader would find every scanned page | A second review found it skipped scanned pages that had a small text stamp on them, and still said "Finished" | A page counts as scanned when most of it is a picture. Unread pages are now listed, never hidden |
| Real Yardi reports would read like the made-up ones | Of five real scanned aged-receivables reports, one read cleanly. The others lost rows or unit numbers | The agent checks each report against its own totals. On the clean one it caught a dropped minus sign: a $1,947.50 gap |
| Two reports for the same building would be combined safely | Reports for two different dates would have counted everyone twice | It now refuses, and names the two reports |
| The word rules were right | Running the [benchmark](benchmark.md) showed three good answers failed for their wording, such as "contact the office to confirm whether it's open 24/7" read as inventing the gym hours | Three fixes, each with labelled answers as tests |
| The strongest model would know the law | It quoted an out-of-date Toronto heat bylaw in 5 of 6 runs | That is why the law is written into the rules with a source link, not left to the model |

## What the numbers are

- 339 automated tests, run on three versions of Node.js on every change.
- Scan reading: 98.8% of words right on 44 pages with a known text. Typed pages read well. Handwriting and faint copies don't.
- Benchmark: three models, 486 answers. See [benchmark.md](benchmark.md).

## What is not done

- No lawyer has reviewed the Ontario rules. They link to public sources.
- Only Ontario is covered. [Adding a place](../CONTRIBUTING.md#add-rules-for-another-place) is the most useful thing someone else can do.
- A real spreadsheet export from Yardi has not been tested, only scanned reports and made-up exports.
- It has not been tested on Windows.
- No company has used it on live work yet. If yours wants to try the leasing test on its own agent, [open an issue](https://github.com/abhishekrajpura/lease-ai-agent/issues/new) or see the contact on [my site](https://abhishek1011.lovable.app).
