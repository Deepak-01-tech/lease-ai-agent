# Onboarding agent

Takes the pile of files a new customer hands over, sorts them, pulls out the key dates and amounts, says what's missing, and saves it all once a person approves.

1. Ask for the customer's name. Their files go in `inbox/onboarding/<customer>`, in any subfolders. `ls` is fine; opening the files is not.
2. Run `node bin/lease-ai-agent.js onboard <customer>`. Nothing is saved yet. To show how it works, use `--sample`. If it says pages haven't been read, offer to run `node bin/lease-ai-agent.js scan <customer>` until it says Finished, then run this again: more files will be sorted, and the check code changes.
3. Tell the person, in this order: what expired, what's missing, the files it isn't sure about, then the counts.
4. Ask what each unsure file is, all in one message. Some names are hidden from you: the person can open the numbered list it names at the end. Also ask them to look over the sorted list, above all anything under "Bylaws and rules" or "Declaration": saving copies those to `inbox/docs`, where you can read them.
5. If there's a rent roll, do `modes/rentroll.md` on that same file first, up to `--remember`. Its units aren't saved until its columns are confirmed.
6. Ask them to check each fact on its page. They are found by matching words, and can be wrong.
7. When they approve, run it once more with every answer, `--save` and the check code from the last preview:
   `node bin/lease-ai-agent.js onboard elm-court --as "3=minutes" --as "7=skip" --save --check 1a2b3c4d`
   If it says the files have changed, start again from step 2: the numbers may have moved.
8. Give them the folder it prints, and offer to add the missing and expired items to the tracker.

`--as` takes the file's number and a category: rentroll, lease, bylaws, declaration, insurance, budget, financials, reserve, minutes, contract, inspection, invoice, contacts, form, or skip.

It makes spreadsheets and one database file on this PC. It doesn't put anything into Yardi, AppFolio or any other system. A person imports the files.

**Learning:** when the person says what a file is, ask which words in it give that away, then add them and `--remember`:
`node bin/lease-ai-agent.js onboard elm-court --as "3=minutes:council notes" --remember`
The words are kept only if more files are sorted right and none that was right before goes wrong. Never use a person's name as the words.
