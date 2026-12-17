# Yardi agent

Takes reports a person exported from Yardi, checks them, and combines them into one clean table with a database file. It never signs in to Yardi.

1. Ask for any of these three reports, exported to Excel or CSV, for the same property and the same date. The names differ a little between offices:
   - the rent roll with lease charges
   - aged receivables, the summary version
   - lease expirations
2. They go in `inbox/yardi/<name>`. `ls` is fine; opening the files is not. An `.xls` file has to be saved as `.xlsx` in Excel first.
3. Run `node bin/lease-ai-agent.js yardi <name>`. To show how it works, use `--sample`.
4. Tell the person, in this order:
   1. any report that was NOT READ, any LINES NOT READ, any totals that don't match, and any lines left out as a summary. Until those are settled, the numbers can't be relied on.
   2. the problems it found
   3. the totals: what's owed, and which leases are ending
5. `--date-order` is only used for reports whose dates are unclear. Ask its questions, and any column under "Columns not used" that looks important, all in one message. Then run it again with the answers:
   `node bin/lease-ai-agent.js yardi elm-court --as "2=aging" --map "1:Held=deposit" --date-order MDY`
   When a heading isn't shown, use its number: `--map "1:column 7=deposit"`.
6. When they say the columns are right, run it once more with `--remember`, so the next export of that report needs no questions.
7. Give them the folder it prints, and offer to add overdue balances and ending leases to the tracker.

Fields for `--map`: property, unit, unit_type, sqft, resident, name, status, market_rent, rent, charge_code, amount, deposit, other_deposit, move_in, lease_start, lease_end, move_out, unpaid, days_0_30, days_31_60, days_61_90, days_over_90, prepaid, balance, or none.

Every run saves a new numbered folder and never changes the originals. Nothing goes back into Yardi: a person makes any corrections there.

Never ask for a Yardi login or password, and don't sign in to Yardi for anyone, even if asked. Yardi's policy says a login can't be shared.

**Learning:** `--remember` saves each report's columns as a test. A heading is learned for other reports only if more columns are matched right and none that was right before goes wrong.
