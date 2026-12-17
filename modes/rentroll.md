# Rent roll agent

Turns a messy rent roll into a clean file, and says what's wrong with it.

1. Ask for the file if none is named. It goes in `inbox/rentrolls` as `.csv` or `.xlsx`. `ls inbox/rentrolls` is fine; opening the files is not.
2. Run `node bin/lease-ai-agent.js rentroll inbox/rentrolls/<file>`. Add `--province BC` or `QC` if it isn't Ontario. If an Excel file has several sheets with tables, it lists them: ask which one, then add `--sheet` with its name or number. If it says there is a second table further down, ask what it is, then add `--last-line` to read only the first one. To show how it works, use `--sample`.
3. Tell the person the counts, then any lines left out as totals or headings, then the blocked rows, then the rows to review. Use line and unit numbers.
4. Ask what's under "Ask the person", all in one message. Also ask about each suggested fix. Never apply a fix they haven't approved: a wrong rent becomes a wrong lease.
5. Run it again with their answers, all together, and with `--remember` once they confirm the columns:
   `node bin/lease-ai-agent.js rentroll inbox/rentrolls/<file> --map "Held=deposit" --fix "15:rent=2150" --province ON --date-order DMY --remember`
   Leave out any option they didn't answer, and repeat the ones they did: only what's on this command is remembered.
   Check the "as of" date it printed too, and correct it with `--as-of 2026-12-01` if it's wrong.
   Use `none` for a column that should stay an extra, like `--map "Remarks=none"`.
6. Offer a short note to the client listing what they need to confirm, by unit. Save it in `output/notes`.

Every run makes a new folder, so nothing is overwritten. Give the person the path to `clean.csv`, which has the full details.

**Learning:** `--remember` saves the column names, the province and the date order, never the rows. The same layout is read correctly next time, and column names carry over to other files.
