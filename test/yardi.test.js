'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli, read, learned } = require('./helpers.js');
const { parseCSV } = require('../src/rentroll/engine.js');
const { readReport } = require('../src/yardi/read.js');
const { rowProblems, compare, totalsOf, sameProperties } = require('../src/yardi/compare.js');
const SAMPLE = require('../src/yardi/sample.js');

const sqlite = (() => { try { return require('node:sqlite').DatabaseSync; } catch { return null; } })();
const [ROLL, AGING, LEASES] = SAMPLE.map(s => s.text);
const readText = (text, options) => readReport(parseCSV(text).rows, options);
const NAMES = /marlow|okafor|reyes|petrov|lindqvist|haddad|t0000/i;
function office(t, files = { 'rent roll.csv': ROLL, 'aging.csv': AGING, 'leases.csv': LEASES }) {
  const dir = folder(t);
  for (const [name, text] of Object.entries(files)) { const f = path.join(dir, 'inbox/yardi/elm', name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  return dir;
}
const AGED = 'Unit,Resident,Name,Total Unpaid Charges,0-30 days,31-60 days,61-90 days,Over 90 days,Prepays,Balance\n';

test('yardi: names stacked over two rows, charge lines and sections are read', () => {
  const r = readText(ROLL);
  assert.deepEqual([r.type, r.asOf, r.records.length, r.unread, r.problems, r.totalsChecked], ['rentroll', '2026-12-31', 6, [], [], ['market_rent', 'amount', 'deposit', 'other_deposit', 'balance']]);
  const ida = r.records[0], last = r.records[5];
  assert.deepEqual([ida.unit, ida.market_rent, ida.deposit, ida.move_in, ida.lease_end, ida.property_code, ida.charges.map(c => [c.code, c.amount])], ['101', 1850, 1790, '2024-03-15', '2027-03-31', 'elm', [['rent', 1790], ['park', 75]]]);
  assert.deepEqual([last.section, last.unit, r.records[3].vacant, r.records[4].balance], ['future', '104', true, -50]);
});
test('yardi: a line it can’t read is listed, and wrong totals are reported', () => {
  const r = readText(ROLL.replace('102,1br', 'see note about the boiler,,,,,,,,,,,,,\n102,1br').replace('"6,320.00"', '"9,320.00"').replace(',,,,,,Total,"1,865.00"', ',,,,,,Total,"1,900.00"'));
  assert.deepEqual(r.unread, [11]);
  assert.equal(r.records.length, 6);
  assert.match(r.problems.find(p => p.total).problem, /balance doesn't match: the lines above add up to 3000 less/);
  assert.match(r.problems.find(p => !p.total).problem, /35 apart/);
});
test('yardi: an amount that can’t be read is left empty and reported, never guessed', () => {
  const r = readText(AGED + '1,t1,A,100,100,0,0,0,0,ask Bo\n2,t2,B,5,5,0,0,0,0,4165550199\n');
  assert.deepEqual(r.records.map(x => x.balance), [null, null]);
  assert.equal(r.problems.filter(p => /balance can't be read/.test(p.problem)).length, 2);
});
test('yardi: two properties in one report, each with its own heading, summary and total', () => {
  const second = ROLL.split('\n').slice(0, -1).join('\n').replace('Elm Court (elm)', 'Oak Place (oak)').replace('Total,Elm Court', 'Total,Oak Place');
  const r = readText(`${ROLL}${second}\n`);
  assert.deepEqual([r.records.length, r.records.filter(x => x.property_code === 'oak').length, r.unread, r.problems, r.totalsChecked.length], [12, 6, [], [], 5]);
  assert.deepEqual(rowProblems(r), []); // unit 101 in both buildings isn't a repeat
});
test('yardi: a page break that repeats the column names is skipped', () => {
  const lines = ROLL.split('\n'), r = readText([...lines.slice(0, 9), 'Page 1 of 2', ...lines.slice(0, 6), ...lines.slice(9)].join('\n'));
  assert.deepEqual([r.records.length, r.records[0].charges.length, r.unread, r.problems], [6, 2, [], []]);
});
test('yardi: a month heading is not a unit, and a bare unit number is', () => {
  const r = readText(LEASES.replace('102,t', 'January 2027,,,,,,\n102,t') + '305,,,,,,\n');
  assert.deepEqual([r.records.map(x => x.unit), r.unread], [['101', '102', '103', '201', '305'], []]);
});
test('yardi: age columns that don’t add up, and either sign for prepayments', () => {
  const r = readText(AGED + '1,t1,A,100,100,0,0,0,20,80\n2,t2,B,100,100,0,0,0,-20,80\n3,t3,C,100,60,0,0,0,0,100\n4,t4,D,100,100,0,0,0,0,90\n');
  assert.deepEqual(rowProblems(r).map(p => [p.line, /age columns/.test(p.problem)]), [[4, true], [5, false]]);
});
test('yardi: reports for different dates aren’t compared on balance', () => {
  const at = (text, n) => ({ ...readText(text), n }), far = compare([at(ROLL, 1), at(AGING.replace('12/31/2026', '11/30/2026'), 2)]), near = compare([at(ROLL, 1), at(AGING, 2)]);
  assert.deepEqual([far.problems.length, near.problems.length], [0, 1]);
  assert.match(far.notes.join(), /different dates/);
});
test('yardi: two people at one unit without codes aren’t matched to the wrong one', () => {
  const roll = readText('Unit,Name,Market Rent,Rent,Balance\n1,Ann,10,10,5\n'), aging = readText('Unit,Name,0-30 days,31-60 days,Balance\n1,Bob,7,0,7\n1,Ann,5,0,5\n');
  assert.deepEqual(compare([{ ...roll, n: 1 }, { ...aging, n: 2 }]).problems, []);
});
test('yardi: names and codes stay off the screen, and the files have everything', async t => {
  const dir = office(t), r = await cli(dir, ['yardi', 'elm']);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.out + r.err, NAMES);
  assert.match(r.out, /3 reports: 3 read, 0 not read/);
  assert.match(r.out, /differs from report 1, line 5, by 75|balance differs/i);
  const csv = read(dir, 'output/yardi/elm-1/residents.csv');
  assert.match(csv, /Okafor/);
  assert.equal(csv.trim().split('\n').length, 7);
  assert.equal(fs.statSync(path.join(dir, 'output/yardi/elm-1/residents.csv')).mode & 0o777, 0o600);
  if (sqlite) { const db = new sqlite(path.join(dir, 'output/yardi/elm-1/yardi.db')); assert.equal(db.prepare('SELECT SUM(amount) AS s FROM charges').get().s, 10115); db.close(); }
  await cli(dir, ['yardi', 'elm']);
  assert.ok(fs.existsSync(path.join(dir, 'output/yardi/elm-2')));
});
test('yardi: names in headings, file names, units and stray lines stay off the screen', async t => {
  const text = 'Unit,Name,Market Rent,Rent,Balance,Zed Quill 416-555-0199\nZed Quill,Zed Quill,10,x Zed,5,1\ncall Zed Quill 416 555 0199\n1,Ann,10,10,0,1\n1,Bo,10,10,0,1\n';
  const dir = office(t, { 'Zed Quill roll.csv': text, 'Zed Quill/other 4165550199.docx': 'x' }), r = await cli(dir, ['yardi', 'elm']);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.out + r.err, /zed|quill|555/i);
  assert.match(r.out, /LINES NOT READ: 3/);
  for (const bad of [['--map', '1:Zed Quill=rent'], ['--map', '2:Zed Quill=rent'], ['--as', '1=zed']]) { const b = await cli(dir, ['yardi', 'elm', ...bad]); assert.equal(b.code, 2); if (bad[0] === '--map') assert.doesNotMatch(b.err, /zed/i); }
});
test('yardi: the same report twice is refused until one is left out', async t => {
  const dir = office(t, { 'a.csv': AGING, 'b.csv': AGING }), r = await cli(dir, ['yardi', 'elm']);
  assert.equal(r.code, 2);
  assert.match(r.err, /counted twice/);
  assert.ok(!fs.existsSync(path.join(dir, 'output/yardi')));
  assert.equal((await cli(dir, ['yardi', 'elm', '--as', '1=skip'])).code, 0);
});
test('yardi: files it can’t use are named as not read', async t => {
  const dir = office(t, { 'a.xls': 'x', 'b.pdf': 'x', 'c.csv': 'hello,there\n1,2\n', 'd.csv': AGING.replace('Status', 'Charge Code'), 'e.csv': '' }), r = await cli(dir, ['yardi', 'elm']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /5 reports: 0 read, 5 not read/);
  assert.match(r.out, /save it as \.xlsx/);
  assert.match(r.out, /Export the summary version/);
  assert.match(r.out, /Nothing was saved/);
});
test('yardi: a corrected column is remembered, used in other layouts, and can be undone', async t => {
  const held = text => text.replace('Balance', 'Still Due'), dir = office(t, { 'a.csv': held(AGING) });
  assert.match((await cli(dir, ['yardi', 'elm'])).out, /no balance column/);
  const r = await cli(dir, ['yardi', 'elm', '--map', '1:Still Due=balance', '--remember']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Learned: .* is balance/);
  fs.writeFileSync(path.join(dir, 'inbox/yardi/elm/a.csv'), 'Unit,Name,0-30 days,31-60 days,Still Due\n1,Ann,5,0,5\n');
  assert.match((await cli(dir, ['yardi', 'elm'])).out, /1 read, 0 not read/);
  assert.equal(learned(dir, 'yardi').cases.length, 1);
  assert.match((await cli(dir, ['learn', 'yardi', '--undo'])).out, /Undid/);
  assert.match((await cli(dir, ['yardi', 'elm'])).out, /0 read, 1 not read/);
});
test('yardi: unclear dates are asked about, and the answer is remembered', async t => {
  const text = 'Unit,Name,Lease From,Lease To\n1,Ann,01/03/2026,02/04/2027\n', dir = office(t, { 'a.csv': text });
  assert.match((await cli(dir, ['yardi', 'elm'])).out, /which comes first/);
  await cli(dir, ['yardi', 'elm', '--date-order', 'DMY', '--remember']);
  const r = await cli(dir, ['yardi', 'elm']);
  assert.doesNotMatch(r.out, /which comes first/);
  assert.match(read(dir, 'output/yardi/elm-3/leases.csv'), /2027-04-02/);
});
test('yardi: stays inside this folder, and other commands can’t open its files', async t => {
  const dir = office(t), outside = folder(t, { 'a.csv': AGING });
  for (const args of [['yardi', outside], ['yardi', '..'], ['yardi', 'nope'], ['yardi', '.'], ['yardi'], ['docs', '--in', 'inbox/yardi', 'Okafor'], ['quotes', 'inbox/yardi/elm/aging.csv']]) {
    const r = await cli(dir, args);
    assert.equal(r.code, 2, args.join(' '));
    assert.doesNotMatch(r.out + r.err, NAMES);
  }
});

// ---------- found in review ----------
const FLAT = 'Unit,Resident,Name,Market Rent,Rent,Lease Expiration,Balance\n';
const run = (...texts) => compare(texts.map((x, i) => ({ ...readText(x), n: i + 1 })));
test('yardi: a second property after a summary is read, and people inside a summary are listed', () => {
  const r = readText(`${FLAT}Elm Court (elm),,,,,,\n101,t1,Ann,10,10,2027-01-31,0\nTotal Elm Court,,,10,10,,0\nSummary Groups,,,,,,\nOccupied Units,,,10,10,,\nOak Lane (oak),,,,,,\n101,t2,Bo,20,20,2027-01-31,0\nTotal Oak Lane,,,20,20,,0\nSummary Groups,,,,,,\n102,t3,Cy,20,20,2027-01-31,0\n`);
  assert.deepEqual([r.records.map(x => x.property_code), r.left, r.unread, r.problems], [['elm', 'oak'], [5, 6, 10], [11], []]);
});
test('yardi: a tenant called Total or Summary is still a tenant', () => {
  const r = readText('Name,Unit,Market Rent,Rent,Balance\nTotal Fitness LLC,1,10,10,0\nSummary Print Co,2,10,10,0\nAnn,3,10,10,0\nTotal,,30,30,0\n');
  assert.deepEqual([r.records.length, r.unread, r.left, r.problems], [3, [], [], []]);
});
test('yardi: the status column says who is past or future', () => {
  const r = { ...readText('Unit,Name,Status,Market Rent,Rent,Lease Expiration\n1,Ann,Current,10,10,2027-01-31\n2,Bo,Past,10,10,2026-01-31\n3,Cy,Future,10,10,2028-01-31\n4,Di,Notice,10,10,2027-01-31\n'), n: 1 };
  assert.deepEqual(r.records.map(x => x.section), ['current', 'past', 'future', 'current']);
  const t = totalsOf([r], '2027-01-01');
  assert.deepEqual([t.units, t.charges, t.over], [2, 20, []]);
});
test('yardi: two properties that aren’t named are never matched by unit number', () => {
  const r = run('Unit,Name,Market Rent,Rent,Balance\n101,A One,10,10,50\n', 'Unit,Name,Market Rent,Rent,Balance\n101,E Five,10,10,0\n', 'Unit,Name,0-30 days,31-60 days,Balance\n101,A One,50,0,50\n');
  assert.deepEqual([r.problems, r.residents.map(x => x.owed)], [[], [null, null]]);
});
test('yardi: a different name at the same unit isn’t a match, but the same name turned round is', () => {
  const aging = name => `Unit,Name,0-30 days,31-60 days,Balance\n1,${name},7,0,7\n`, roll = 'Unit,Name,Market Rent,Rent,Balance\n1,"Okafor, Ben",10,10,5\n';
  assert.deepEqual([run(roll, aging('Ann Lee')).problems.length, run(roll, aging('Ben A Okafor')).problems.length], [0, 1]);
});
test('yardi: a property named in full in one report and by code in another is the same property', () => {
  const texts = [ROLL, AGING.replace(/^elm,/gm, 'Elm Court,').replace(/t0000\d+/g, '')], reports = sameProperties(texts.map((x, i) => ({ ...readText(x), n: i + 1 })));
  assert.equal(compare(reports).problems.length, 1);
});
test('yardi: lease ends come from the expiration report when the rent roll has none', () => {
  const reports = ['Unit,Name,Market Rent,Rent\n1,Ann,10,10\n', 'Unit,Name,Lease From,Lease To\n1,Ann,2025-01-01,2026-12-01\n'].map((x, i) => ({ ...readText(x), n: i + 1 }));
  assert.deepEqual(totalsOf(reports, '2027-01-01').over.map(x => x.unit), ['1']);
});
test('yardi: a unit repeated on each of its charge lines is one unit', () => {
  const r = readText('Unit,Resident,Name,Market Rent,Charge Code,Amount,Balance\n1,t1,Ann,10,rent,10,0\n1,t1,Ann,10,park,2,0\n2,t2,Bo,10,rent,10,0\n');
  assert.deepEqual(r.records.map(x => x.charges.length), [2, 1]);
});
test('yardi: a printed total of zero isn’t accepted for lines that add up to more', () => {
  assert.equal(readText(AGED + '1,t1,A,100,100,0,0,0,0,100\n2,t2,B,50,50,0,0,0,0,50\nTotal,,,,,,,,,0.00\n').problems.length, 1);
  assert.deepEqual(readText(ROLL.replace('Total,Elm Court', 'Total,Elm Court').replace('Summary Groups', 'Past Residents,,,,,,,,,,,,,\nTotal,Past Residents,,,,0.00,,0.00,0.00,0.00,,,,0.00\nSummary Groups')).problems, []);
});
test('yardi: --date-order only settles unclear dates', () => {
  const at = text => readText(text, { dateOrderFor: () => 'DMY' }).records[0].lease_end, head = 'Unit,Name,Lease From,Lease To\n';
  assert.deepEqual([at(`${head}1,Ann,01/03/2026,02/04/2027\n`), at(`${head}1,Ann,01/03/2026,02/04/2027\n2,Bo,01/31/2026,02/28/2027\n`)], ['2027-04-02', '2027-02-04']);
});
test('yardi: a column that isn’t there is never compared', async t => {
  const r = await cli(office(t, { 'a.csv': ROLL.replace('Balance', 'Zed'), 'b.csv': AGING }), ['yardi', 'elm']);
  assert.doesNotMatch(r.out, /NaN|undefined/);
});
test('yardi: file endings and resident codes in names stay off the screen, and links are listed', async t => {
  const dir = office(t, { 'notes.Zed-Quill': 'x', 'rent roll t000123.csv': FLAT.replace('Balance', 'Contact t00155') + '1,t1,Ann,10,10,,0\n' });
  fs.symlinkSync(path.join(dir, 'inbox/yardi/elm/notes.Zed-Quill'), path.join(dir, 'inbox/yardi/elm/z.csv'));
  const r = await cli(dir, ['yardi', 'elm']);
  assert.doesNotMatch(r.out + r.err, /zed|quill|t000123|t00155/i);
  assert.match(r.out, /a link, so it was not opened/);
});

// The layout a real Yardi "Aged Receivables Report Detail by Owner" has for a condo. Every name and number is made up.
const OWNERS = (asOf, extra = '') => `Aged Receivables Report Detail by Owner
Maple Court Condominium (mc123)
Age As of: ${asOf}

Unit,OwnerCode,Status,Name,Total Unpaid Charges,0-30 days,31-60 days,61-90 days,Over 90 days,Less Prepayments,Balance
0101,t0000101,Current,Zed Quillfeather,500.00,500.00,0.00,0.00,0.00,0.00,500.00
0102,t0000102,Current,Ada Plumtree,0.00,0.00,0.00,0.00,0.00,25.44,-25.44
0103,t0000103,Current,Bo Finchley,300.00,0.00,0.00,0.00,300.00,100.00,200.00
${extra}Total mc123 - Maple Court Condominium,,,,800.00,500.00,0.00,0.00,300.00,125.44,674.56
`;
test('yardi: reads the owner code and "Less Prepayments" the way a condo report prints them', async t => {
  const dir = office(t, { 'a.csv': OWNERS('06/07/2026') }), r = await cli(dir, ['yardi', 'elm']);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.out, /Columns not used|DON'T MATCH|isn't the unpaid charges/);
  assert.match(r.out, /Owed: \$700 by 2 people/);
  const saved = fs.readFileSync(path.join(dir, 'output/yardi/elm-1/balances.csv'), 'utf8');
  assert.match(saved, /t0000102/);
  assert.match(saved, /25\.44/);
});
test('yardi: a credit printed as money owed is caught by the report’s own total', async t => {
  const dir = office(t, { 'a.csv': OWNERS('06/07/2026').replace('25.44,-25.44', '25.44,25.44') }), r = await cli(dir, ['yardi', 'elm']);
  assert.match(r.out, /ITS OWN TOTALS DON'T MATCH[\s\S]*The total printed for balance doesn't match: the lines above add up to 50\.88 more/);
});
test('yardi: two months of the same property are never added together', async t => {
  const dir = office(t, { 'june.csv': OWNERS('06/07/2026'), 'july.csv': OWNERS('07/07/2026').replace('Zed Quillfeather', 'Cy Marlowe') }), r = await cli(dir, ['yardi', 'elm']);
  assert.equal(r.code, 2);
  assert.match(r.err, /Nothing was saved\. Reports 1 and 2 are both aged receivables for the same property, on different dates \(2026-07-07 and 2026-06-07\)/);
  assert.match(r.err, /--as "2=skip"/);
  assert.doesNotMatch(r.out + r.err, /Quill|Marlowe|Plumtree/);
  const one = await cli(dir, ['yardi', 'elm', '--as', '2=skip']);
  assert.equal(one.code, 0, one.err);
  assert.match(one.out, /by 2 people/);
});
test('yardi: reports for two different properties on different dates are still combined', async t => {
  const dir = office(t, { 'a.csv': OWNERS('06/07/2026'), 'b.csv': OWNERS('07/07/2026').replace(/mc123/g, 'ob456').replace(/Maple Court/g, 'Oak Bend') }), r = await cli(dir, ['yardi', 'elm']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /by 4 people/);
});
const CREDITS = wrong => OWNERS('06/07/2026', `0104,t0000104,Current,Cy Marlowe,0.00,0.00,0.00,0.00,0.00,40.00,${wrong ? '40.00' : '-40.00'}\n`).replace('125.44,674.56', '165.44,634.56');
test('yardi: a credit with the wrong sign is named by its row, when the rest of the report shows the sign', async t => {
  const good = await cli(office(t, { 'a.csv': CREDITS(false) }), ['yardi', 'elm']);
  assert.doesNotMatch(good.out, /Problems|DON'T MATCH/);
  const r = await cli(office(t, { 'a.csv': CREDITS(true) }), ['yardi', 'elm']);
  assert.match(r.out, /line 9, unit 0104: The balance is 40, but the other lines take prepayments off, which gives -40\. Check the sign/);
  assert.doesNotMatch(r.out, /unit 010[123]: The balance/);
});
test('yardi: with only one line to go by, no sign is called wrong', async t => {
  const r = await cli(office(t, { 'a.csv': OWNERS('06/07/2026').replace('25.44,-25.44', '25.44,25.44').replace('100.00,200.00', '0.00,300.00').replace('125.44,674.56', '25.44,825.44') }), ['yardi', 'elm']);
  assert.doesNotMatch(r.out, /Check the sign|Problems/);
});
