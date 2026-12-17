# Document agent

Answers questions from the PDFs and text files in `inbox/docs`, with exact quotes.

1. Run `node bin/lease-ai-agent.js docs` to list the files. Tell the person about anything under "Not searched", such as Word files. For scanned pages, offer to run `node bin/lease-ai-agent.js scan` first, again and again until it says Finished.
2. Run `node bin/lease-ai-agent.js docs 'the question'`. "POSSIBLE ANSWER" names the words the best passage leaves out: check it's about the same thing. If nothing fits, try twice more with words the document might use.
3. Read all the passages, not just the first: the right one is often second or third. Answer only from them. If they don't answer the question, say the documents don't say, and name the closest passage.
4. Before you reply, write every quote to `output/answers/<name>.json` as `[{"doc": "rules.pdf", "page": 3, "quote": "..."}]` and run `node bin/lease-ai-agent.js quotes <that file>`. Remove or fix any quote it can't find. If it shows a "Cut from" line, read the whole sentence: the missing words can reverse the meaning.
5. Reply with the answer in one or two sentences, then each quote with its document and page. If two documents disagree, show both. Don't answer from a HARD TO READ SCAN alone: name the page and ask the person to look. If a passage says READ FROM A SCAN, tell the person to compare the quote with the page, above all numbers and dates: a scan can be misread.

Use `--sample` on every command to demonstrate with invented documents, or `--in <folder>` for another folder inside this one. Write the files with the Write tool, and run one command at a time.

**Learning:** when the search missed the right page, or the person corrects you, write `output/answers/lesson.json`:

```json
{ "question": "Who pays for hydro?", "doc": "lease.pdf", "page": 2, "same": [["hydro", "electricity"]] }
```

`same` lists words that mean the same thing in these documents. Offer two to five different groups, as the tool keeps only those that help. If the documents don't answer the question, use `"none": true` in place of `doc` and `page`. Run `node bin/lease-ai-agent.js learn docs output/answers/lesson.json`. If the question is still wrong, try other groups, at most three times.
