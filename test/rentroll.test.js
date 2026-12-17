'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli, read, learned } = require('./helpers.js');

const ROLL = 'Door,Tenant,Pays,Held\n101,Ana Lee,1800,1800\n102,Bo Li,1750,1750\n103,Cy Ma,17500,1700\n';

test('rentroll: names and contact details never reach the screen, and the files have them', async t => {
  const dir = folder(t), r = await cli(dir, ['rentroll', '--sample']);
  assert.equal(r.code, 0);
  assert.match(r.out, /42 rows: 29 ready, 8 to review, 5 held back/);
  const clean = read(dir, 'output/rentrolls/sample-1/clean.csv').trim().split('\n').map(l => l.split(','));
  const at = k => clean[0].indexOf(k);
  const people = clean.slice(1).flatMap(c => [c[at('tenant')], c[at('email')], c[at('phone')]]).filter(Boolean);
  assert.ok(people.length > 60);
  for (const p of people) assert.ok(!r.out.includes(p), p);
});
test('rentroll: a name in the wrong column is hidden too', async t => {
  const dir = folder(t, { 'a.csv': 'Unit,Tenant,Status,Rent,Lease End,Phone\n1,Ana Lee,Occupied,Zed Quill,Zed Quill,Zed Quill\n2,Bo Li,Zed Quill,1800,2027-01-01,416 555 0100\nZed Quill,Cy Ma,Occupied,1700,2027-01-01,416 555 0101\n' });
  const r = await cli(dir, ['rentroll', 'a.csv']);
  assert.match(r.out, /hidden/);
  assert.doesNotMatch(r.out + r.err, /quill/i);
});
test('rentroll: a file without column names is refused before any tenant is printed', async t => {
  const r = await cli(folder(t, { 'a.csv': '101,Ana Lee,1800\n102,Bo Li,1750\n' }), ['rentroll', 'a.csv']);
  assert.equal(r.code, 2);
  assert.doesNotMatch(r.out + r.err, /Ana|Bo Li/);
});
test('rentroll: a correction is remembered, and helps with a different file', async t => {
  const dir = folder(t, { 'a.csv': ROLL, 'b.csv': 'Suite,Occupant,Pays,Held\n1,Di Wu,1800,1800\n2,Ed Xu,1750,1750\n3,Fay Yu,1700,1700\n' });
  assert.match((await cli(dir, ['rentroll', 'b.csv'])).out, /Held -> market_rent/);
  const fixed = await cli(dir, ['rentroll', 'a.csv', '--map', 'Held=deposit', '--fix', '4:rent=1750', '--remember']);
  assert.equal(fixed.code, 0, fixed.err);
  assert.match(fixed.out, /Learned: "held" is deposit/);
  assert.match((await cli(dir, ['rentroll', 'b.csv'])).out, /Held -> deposit/);
  assert.match((await cli(dir, ['rentroll', 'a.csv'])).out, /layout you confirmed before/);
  assert.doesNotMatch(read(dir, 'learned/rentroll.json'), /Ana|Bo Li|Cy Ma/);
  assert.equal((await cli(dir, ['learn', 'rentroll', '--undo'])).code, 0);
  assert.match((await cli(dir, ['rentroll', 'b.csv'])).out, /Held -> market_rent/);
  assert.doesNotMatch((await cli(dir, ['rentroll', 'a.csv'])).out, /confirmed before/, 'undo forgets the layout too');
});
test('rentroll: "Ends" is the lease end, and the report date can be corrected', async t => {
  const dir = folder(t, { 'a.csv': 'As of 12/01/2026,,,\nUnit,Tenant,Rent,Ends\n1,Ana Lee,1800,31/08/2027\n2,Bo Li,1750,30/06/2027\n' });
  const r = await cli(dir, ['rentroll', 'a.csv']);
  assert.match(r.out, /Ends -> lease_end/);
  assert.match(r.out, /as of 2026-01-12 \(the date in the file/);
  assert.match((await cli(dir, ['rentroll', 'a.csv', '--as-of', '2026-12-01'])).out, /as of 2026-12-01\./);
});
test('rentroll: earlier results are never replaced', async t => {
  const dir = folder(t, { 'a.csv': ROLL });
  await cli(dir, ['rentroll', 'a.csv']); await cli(dir, ['rentroll', 'a.csv']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'output/rentrolls')), ['a-1', 'a-2']);
});
test('rentroll: wrong options say what to do', async t => {
  const dir = folder(t, { 'a.csv': ROLL, 'a.xls': 'x', 'bad.xlsx': 'not excel', 'empty.csv': '' });
  for (const args of [[], ['no.csv'], ['a.xls'], ['bad.xlsx'], ['empty.csv'], ['a.csv', '--province', 'XX'], ['a.csv', '--map', 'Nope=rent'], ['a.csv', '--map', 'Pays=salary'], ['a.csv', '--map', 'Pays'], ['a.csv', '--fix', 'rent=5'], ['a.csv', '--fix', '99:rent=5'], ['a.csv', '--date-order', 'DYM'], ['a.csv', '--as-of', '2027-02-30'], ['a.csv', '--province', 'constructor'], ['a.csv', '--sheet', 'x'], ['--sample', '--remember']]) {
    const r = await cli(dir, ['rentroll', ...args]);
    assert.equal(r.code, 2, args.join(' ') + r.out + r.err);
    assert.ok(r.err.trim().length > 10 && !/\bat .*\.js/.test(r.err), r.err);
  }
});
test('rentroll: phone numbers, SINs and names in any column stay off the screen', async t => {
  const dir = folder(t, { 'a.csv': [
    'Unit,Tenant,Status,Rent,Deposit,Balance,Sq Ft,Lease End,Beds,Email',
    '101,Ana Lee,Occupied,1800,1800,0,700,2027-01-01,1,“Zed” zed.quill@home.ca',
    '102,Bo Li,Occupied,4165550101,416 555 0102,(416) 555-0103,416 555 0104,416-555-0105,416-555-0106,b@x.ca',
    'Zed Qu 2,Cy Ma,Occupied,x” Zed Quill 647-555-0103 “y,1,1,1,123-456-789,1,c@x.ca',
    'Zed Qu 2,Di Wu,Occupied,1800,1,1,700,2027-01-01,1,d@x.ca',
    '555-0107,Ed Xu,Occupied,1800,1,1,700,2027-01-01,1,e@x.ca'].join('\n') });
  const r = await cli(dir, ['rentroll', 'a.csv']);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.out + r.err, /zed|quill|@/i);
  assert.doesNotMatch(r.out.replace(/\D/g, ''), /416555|4165550|647555|5550107|123456789/);
});
test('rentroll: rows of tenants are never taken for the column names', async t => {
  for (const text of ['A,John Smith,Occupied,Elm\nB,Mary Wong,Occupied,Oak\n', '4B,Jane Doe,Occupied,Smith Co\n5C,Raj Patel,Occupied,Lee Kim\n', 'Suite A,Mai Du,Nom Vo,Elm\nSuite B,Bo Li,x,Oak\n']) {
    const r = await cli(folder(t, { 'a.csv': text }), ['rentroll', 'a.csv']);
    assert.equal(r.code, 2, r.out);
    assert.doesNotMatch(r.out + r.err, /Smith|Wong|Doe|Mai/);
  }
});
test('rentroll: what it remembers has no phone numbers', async t => {
  const dir = folder(t, { 'a.csv': 'Unit,Tenant,Mobile,Rent\n1,Ana Lee,4165550101,1800\n2,Bo Li,4165550102,1850\n' });
  assert.equal((await cli(dir, ['rentroll', 'a.csv', '--remember'])).code, 0);
  assert.doesNotMatch(read(dir, 'learned/rentroll.json'), /416555|Ana/);
});
test('rentroll: only a province the person gave is remembered', async t => {
  const dir = folder(t, { 'bc.csv': 'Unit,Tenant,Rent,Deposit\n1,Ana Lee,1800,1800\n2,Bo Li,1850,1850\n' });
  await cli(dir, ['rentroll', 'bc.csv', '--remember']);
  assert.equal(learned(dir, 'rentroll').cases[0].province, null);
  assert.match((await cli(dir, ['rentroll', 'bc.csv', '--province', 'BC', '--remember'])).out, /with British Columbia rules/);
  const later = (await cli(dir, ['rentroll', 'bc.csv'])).out;
  assert.match(later, /Rules: British Columbia/);
  assert.match(later, /0 ready, 2 to review/);
});
test('rentroll: a remembered date order is said out loud, and still asked about', async t => {
  const dir = folder(t, { 'a.csv': 'Unit,Tenant,Lease Start,Rent\n1,Ana Lee,03/01/2026,1800\n' });
  await cli(dir, ['rentroll', 'a.csv', '--date-order', 'DMY', '--remember']);
  const r = await cli(dir, ['rentroll', 'a.csv']);
  assert.match(r.out, /Unclear dates were read day first, like last time/);
  assert.match(r.out, /could be read either way/);
  assert.match(read(dir, 'output/rentrolls/a-2/clean.csv'), /2026-01-03/);
});
test('rentroll: a column with no heading teaches nothing about other files', async t => {
  const dir = folder(t, { 'a.csv': 'Unit,Tenant,Rent,\n1,Ana Lee,1800,1800\n2,Bo Li,1750,1750\n' });
  const r = await cli(dir, ['rentroll', 'a.csv', '--map', 'Column 4=deposit', '--remember']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(learned(dir, 'rentroll').rules, []);
});
test('rentroll: files saved by Excel as Unicode text are read, and other binary files refused', async t => {
  const dir = folder(t);
  fs.writeFileSync(path.join(dir, 'u.csv'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Unit\tTenant\tRent\n1\tZoé Lee\t1800\n', 'utf16le')]));
  fs.writeFileSync(path.join(dir, 'b.csv'), Buffer.from('Unit,Tenant,Rent\n1,A\0B,1800\n'));
  assert.equal((await cli(dir, ['rentroll', 'u.csv'])).code, 0);
  assert.match(read(dir, 'output/rentrolls/u-1/clean.csv'), /Zoé Lee/);
  assert.equal((await cli(dir, ['rentroll', 'b.csv'])).code, 2);
});
test('rentroll: a stray quote mark stops the run instead of losing rows', async t => {
  const r = await cli(folder(t, { 'a.csv': 'Unit,Tenant,Rent\n101,"John ""Jack"" Smith,1850\n102,Bo Li,1800\n' }), ['rentroll', 'a.csv']);
  assert.equal(r.code, 2);
  assert.match(r.err, /quote mark on line 2/);
});
test('rentroll: a workbook with several tables asks which sheet, and a cover page is skipped', async t => {
  const dir = folder(t);
  for (const f of ['two-sheets.xlsx', 'cover.xlsx']) fs.copyFileSync(path.join(__dirname, 'files', f), path.join(dir, f));
  const both = await cli(dir, ['rentroll', 'two-sheets.xlsx']);
  assert.equal(both.code, 2);
  assert.match(both.err, /sheet 1 "Old 2024", sheet 2 "Current"/);
  assert.equal((await cli(dir, ['rentroll', 'two-sheets.xlsx', '--sheet', 'current'])).code, 0);
  assert.match(read(dir, 'output/rentrolls/two-sheets-1/clean.csv'), /Mary Wong/);
  assert.match((await cli(dir, ['rentroll', 'cover.xlsx'])).out, /Read sheet 2 "Rent Roll"/);
});

test('rentroll: a second table stops the run, and --last-line reads the first one', async t => {
  const dir = folder(t, { 'a.csv': 'Unit,Tenant,Rent\n101,John Smith,1800\n102,Jane Doe,1850\n\nUnit,Tenant,Deposit,Rent\n201,Ann Lee,1900,1900\n' });
  const r = await cli(dir, ['rentroll', 'a.csv']);
  assert.equal(r.code, 2);
  assert.match(r.err, /second table.*line 5.*--last-line 4/);
  assert.match((await cli(dir, ['rentroll', 'a.csv', '--last-line', '4'])).out, /^2 rows: 2 ready/);
  assert.equal((await cli(dir, ['rentroll', 'a.csv', '--last-line', 'x'])).code, 2);
});
test('rentroll: totals, column names and unit names can’t give away a person', async t => {
  const files = {
    'sin.csv': 'Unit,Tenant,Rent,Balance\n1,Ana Lee,1800,046454286\n2,Bo Li,1800,5550123\n',
    'card.csv': 'Tenant,John Smith,Unit,Basement\nPhone,416-555-0123,Rent,1800\n',
    'heading.csv': 'Unit,Tenant,Rent,Contact Jane Doe re: changes\n1,Ana Lee,1800,x\n',
    'unit.csv': 'Unit,Tenant,Rent\nJ Smith,J,1800\nJ Smith,J,1800\n',
  };
  const dir = folder(t, files);
  for (const f of Object.keys(files)) {
    const r = await cli(dir, ['rentroll', f]);
    assert.doesNotMatch(r.out + r.err, /46,?454|5,?550,?123|smith|jane|\bdoe\b/i, f);
  }
  assert.match((await cli(dir, ['rentroll', 'heading.csv', '--map', 'column 4=none'])).out, /column 4 \(heading not shown\) -> extra column/);
});
test('rentroll: only opens files inside this folder', async t => {
  const dir = folder(t), outside = folder(t, { 'roll.csv': ROLL });
  fs.symlinkSync(path.join(outside, 'roll.csv'), path.join(dir, 'link.csv'));
  for (const file of [path.join(outside, 'roll.csv'), 'link.csv']) {
    const r = await cli(dir, ['rentroll', file]);
    assert.equal(r.code, 2, file);
    assert.match(r.err, /outside this folder.*inbox/);
  }
  assert.ok(!fs.existsSync(path.join(dir, 'output')));
});
test('rentroll: only the person who ran it can read what it saves', { skip: process.platform === 'win32' && 'Windows has no file modes' }, async t => {
  const dir = folder(t, { 'roll.csv': ROLL }), mode = p => (fs.statSync(path.join(dir, p)).mode & 0o777).toString(8);
  assert.equal((await cli(dir, ['rentroll', 'roll.csv', '--remember'])).code, 0);
  for (const p of ['output/rentrolls', 'output/rentrolls/roll-1', 'learned']) assert.equal(mode(p), '700', p);
  for (const p of ['output/rentrolls/roll-1/clean.csv', 'output/rentrolls/roll-1/held-back.csv', 'output/rentrolls/roll-1/issues.csv', 'learned/rentroll.json']) assert.equal(mode(p), '600', p);
});
test('rentroll: lettered units never break a tenant’s name into view', async t => {
  const dir = folder(t, { 'a.csv': 'Unit,Tenant,Status,Rent,Lease End\nA,Ana Abbott,Vacant,1500,2027-03-31\nJ,John Smith,Vacant,1450,2027-03-31\nSmith,John SMITH,Vacant,1450,2027-03-31\n' });
  const r = await cli(dir, ['rentroll', 'a.csv']);
  assert.match(r.out, /Marked vacant but a tenant is named/);
  assert.doesNotMatch(r.out, /ohn|bbott|mith/i);
});
test('rentroll: --date-order always wins, and can be year first', async t => {
  const dir = folder(t, { 'a.csv': 'Unit,Tenant,Rent,Lease start,Lease end\n1,John Smith,1500,18-07-01,28-06-30\n2,Ana Lee,1550,22-07-01,27-06-30\n3,Bo Li,1550,15-09-01,27-08-31\n' });
  assert.equal((await cli(dir, ['rentroll', 'a.csv', '--date-order', 'YMD'])).code, 0);
  assert.match(read(dir, 'output/rentrolls/a-1/clean.csv'), /2018-07-01,2028-06-30/);
  assert.equal((await cli(dir, ['rentroll', 'a.csv', '--date-order', 'DMY'])).code, 0);
  assert.match(read(dir, 'output/rentrolls/a-2/clean.csv') + read(dir, 'output/rentrolls/a-2/held-back.csv'), /2001-07-18/);
});
