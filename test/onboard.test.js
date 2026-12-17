'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli, read, learned } = require('./helpers.js');
const { viewOf, sortFile } = require('../src/onboard/sort.js');
const { factsFrom } = require('../src/onboard/facts.js');
const { saveDatabase } = require('../src/onboard/database.js');
const SAMPLE = require('../src/onboard/sample.js');

const sqlite = (() => { try { return require('node:sqlite').DatabaseSync; } catch { return null; } })();
const saveWith = async (dir, ...args) => { const seen = (await cli(dir, ['onboard', 'elm-court', ...args])).out.match(/--check (\w+)/)[1]; return cli(dir, ['onboard', 'elm-court', ...args, '--save', '--check', seen]); };
const ROLL = 'Door,Tenant,Rent,Lease End\n101,Zed Quill,1800,2027-03-31\n102,Bo Li,1750,2027-05-31\n';
const FILES = {
  'bylaws.txt': 'BYLAWS\nAn owner, tenant, occupant or visitor must not smoke. Zed Quill is the council president.',
  'Zed Quill lease.txt': 'RESIDENTIAL TENANCY AGREEMENT\nThe landlord and tenant agree. Tenant: Zed Quill. Term commencing March 1, 2026 and ending February 28, 2027. The monthly rent is $1,800.00.',
  'coi.txt': 'CERTIFICATE OF INSURANCE\nNamed insured: Elm Court. Policy period: June 1, 2024 to June 1, 2025.',
  'sub/copy of bylaws.txt': 'BYLAWS\nAn owner, tenant, occupant or visitor must not smoke. Zed Quill is the council president.',
  'roll.csv': ROLL, 'photo.jpg': 'x',
};
function customer(t, files = FILES) {
  const dir = folder(t);
  for (const [name, text] of Object.entries(files)) { const f = path.join(dir, 'inbox/onboarding/elm-court', name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  return dir;
}

test('onboard: every made-up file is sorted right', () => {
  for (const s of SAMPLE) { const r = sortFile(viewOf({ name: s.name, pages: s.pages, rows: s.text ? s.text.split('\n').map(l => l.split(',')) : null })); assert.deepEqual([r.category, r.sure], [s.category, true], s.name); }
});
test('onboard: a run shows the plan, the gaps and what expired, and saves nothing', async t => {
  const dir = customer(t), r = await cli(dir, ['onboard', 'elm-court']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^6 files: 4 sorted, 1 to check, 1 copies/);
  assert.match(r.out, /Expired, going by .*:\n {2}File \d: policy end was 2025-06-01/);
  assert.match(r.out, /Missing: .*Budget/);
  assert.match(r.out, /Rent \$1,800/);
  assert.match(r.out, /columns aren't confirmed/);
  assert.match(r.out, /Nothing is saved yet/);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'output/onboarding')), ['elm-court-file-numbers.csv']);
  assert.match(read(dir, 'output/onboarding/elm-court-file-numbers.csv'), /Zed Quill lease/);
  assert.ok(!fs.existsSync(path.join(dir, 'inbox/docs')));
});
test('onboard: names in files, file names and tables stay off the screen', async t => {
  const dir = customer(t);
  for (const r of [await cli(dir, ['onboard', 'elm-court']), await saveWith(dir, ...[1, 2, 3, 4, 5, 6].flatMap(n => ['--as', `${n}=skip`]))]) {
    assert.equal(r.code, 0, r.err);
    assert.doesNotMatch(r.out + r.err, /zed|quill/i);
  }
});
test('onboard: saves only when every file is settled, with the bylaws searchable and the originals untouched', async t => {
  const dir = customer(t), first = await cli(dir, ['onboard', 'elm-court']), photo = first.out.match(/File (\d+), [^:]*\.jpg: no idea/)[1];
  const stop = await saveWith(dir);
  assert.equal(stop.code, 2);
  assert.match(stop.err, /Nothing was saved/);
  assert.ok(!fs.existsSync(path.join(dir, 'output/onboarding/elm-court-1')));
  await cli(dir, ['rentroll', 'inbox/onboarding/elm-court/roll.csv', '--map', 'Door=unit', '--remember']);
  const r = await saveWith(dir, '--as', `${photo}=skip`);
  assert.equal(r.code, 0, r.err);
  const out = 'output/onboarding/elm-court-1';
  assert.match(read(dir, `${out}/units.csv`), /101,.*Zed Quill/);
  assert.match(read(dir, `${out}/facts.csv`), /Lease end,2027-02-28/);
  if (process.platform !== 'win32') for (const f of ['units.csv', 'facts.csv', 'files.csv']) assert.equal(fs.statSync(path.join(dir, out, f)).mode & 0o777, 0o600, f);
  assert.equal(fs.readdirSync(path.join(dir, 'inbox/docs/elm-court-1')).length, 1);
  assert.match((await cli(dir, ['docs', '--in', 'inbox/docs/elm-court-1', 'Can I smoke?'])).out, /must not smoke/);
  for (const [name, text] of Object.entries(FILES)) assert.equal(read(dir, `inbox/onboarding/elm-court/${name}`), text);
  if (sqlite) {
    const db = new sqlite(path.join(dir, out, 'customer.db'));
    assert.equal(db.prepare('SELECT count(*) AS n FROM units').get().n, 2);
    assert.equal(db.prepare("SELECT value FROM facts WHERE fact = 'Policy end'").get().value, '2025-06-01');
    db.close();
  }
});
test('onboard: other folders and links stay closed, and the other commands can’t open these files', async t => {
  const dir = customer(t), outside = folder(t, { 'secret.txt': 'Zed Quill' });
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(dir, 'inbox/onboarding/elm-court/link.txt'));
  fs.symlinkSync(outside, path.join(dir, 'inbox/onboarding/away'));
  assert.match((await cli(dir, ['onboard', 'elm-court'])).out, /a link, so it was not opened/);
  for (const args of [['onboard', 'away'], ['onboard', outside], ['onboard', 'nobody'], ['docs', '--in', 'inbox/onboarding/elm-court', 'smoke'], ['reply-check', 'inbox/onboarding/elm-court/bylaws.txt']]) {
    const r = await cli(dir, args);
    assert.equal(r.code, 2, args.join(' '));
    assert.doesNotMatch(r.out + r.err, /quill/i);
  }
});
test('onboard: a correction teaches it words, which then work on another customer', async t => {
  const dir = customer(t, { 'a.txt': 'Council notes for Tuesday. Present: five members.' }), other = path.join(dir, 'inbox/onboarding/oak');
  fs.mkdirSync(other); fs.writeFileSync(path.join(other, 'b.txt'), 'Council notes for Friday. Present: four members.');
  assert.match((await cli(dir, ['onboard', 'oak'])).out, /0 sorted, 1 to check/);
  const r = await cli(dir, ['onboard', 'elm-court', '--as', '1=minutes:council notes', '--remember']);
  assert.match(r.out, /Learned: "council notes" means Meeting minutes/);
  assert.match((await cli(dir, ['onboard', 'oak'])).out, /1 sorted, 0 to check/);
  assert.doesNotMatch(JSON.stringify(learned(dir, 'onboard')), /Tuesday|members/);
  assert.equal((await cli(dir, ['learn', 'onboard', '--undo'])).code, 0);
  assert.match((await cli(dir, ['onboard', 'oak'])).out, /0 sorted, 1 to check/);
});
test('onboard: words that break other sorting are dropped', async t => {
  const dir = customer(t, { 'a.txt': 'Deductible and policy period for the named insured.' });
  const r = await cli(dir, ['onboard', 'elm-court', '--as', '1=invoice:policy period', '--remember']);
  assert.match(r.out, /Nothing new kept/);
  assert.deepEqual(learned(dir, 'onboard').rules, []);
});
test('onboard: wrong options say what to do', async t => {
  const dir = customer(t);
  for (const [args, want] of [[[], /customer's folder/], [['elm-court', '--as', '99=minutes'], /no file 99/], [['elm-court', '--as', '1=cake'], /isn't a category/], [['elm-court', '--as', 'x'], /has to look like/], [['elm-court', '--as', '1=minutes:nowhere at all'], /doesn't have those words/], [['elm-court', '--remember'], /needs --as/], [['--sample', '--remember', '--as', '1=lease'], /not the sample/]]) {
    const r = await cli(dir, ['onboard', ...args]);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, want);
  }
});
test('onboard: unclear dates and more than one value are marked for checking', () => {
  const facts = factsFrom('lease', ['Commencing 03/04/2026 and ending 2027-03-31. Monthly rent $1,800. Monthly rent $1,900.']);
  assert.deepEqual(facts.map(f => [f.label, f.value, Boolean(f.check)]), [['Rent', '1800', true], ['Rent', '1900', true], ['Lease start', '03/04/2026', true], ['Lease end', '2027-03-31', false]]);
});
test('onboard: a meeting’s date is the first one on the first page', () => {
  assert.deepEqual(factsFrom('minutes', ['Sent July 4, 2022. MINUTES OF THE MEETING HELD ON TUESDAY, JUNE 28TH, 2022']).map(f => f.value), ['2022-06-28']);
  assert.deepEqual(factsFrom('minutes', ['Council minutes\nTuesday, May 23, 2023\nThe minutes of April 4, 2023 were approved.', 'Next meeting on June 27, 2023.']).map(f => f.value), ['2023-05-23']);
});
test('onboard: without SQLite it still saves the spreadsheets', t => assert.equal(saveDatabase(path.join(folder(t), 'x.db'), {}, null), false));
test('onboard: phone numbers, SINs and long names in file names stay off the screen, but dates show', async t => {
  const long = `${'Zed_Quill_'.repeat(24)}.txt`;
  const dir = customer(t, { '416-555-0199 lease.txt': 'LEASE AGREEMENT', '123 456 789 insurance.txt': 'Insurance', 'minutes 2023-05-18.txt': 'x', [long]: 'BYLAWS\nAn owner, tenant, occupant or visitor must not smoke.' });
  const r = await cli(dir, ['onboard', 'elm-court']);
  assert.doesNotMatch(r.out + r.err, /416|0199|123|789|zed|quill/i);
  assert.match(r.out, /minutes 2023-05-18\.txt/);
  const saved = await saveWith(dir, ...[1, 2, 3].flatMap(n => ['--as', `${n}=form`]), '--as', '4=bylaws');
  assert.equal(saved.code, 0, saved.err);
  assert.doesNotMatch(saved.out + saved.err, /zed|quill/i);
  assert.equal(fs.readdirSync(path.join(dir, 'inbox/docs/elm-court-1')).length, 1);
});
test('onboard: words taught from a file are never shown when they could be a name, and emails are refused', async t => {
  const dir = customer(t, { 'a.txt': 'Notes for Zed Quill zed.quill@example.com 416 555 0199' });
  for (const words of ['zed.quill@example.com', '416 555 0199']) assert.equal((await cli(dir, ['onboard', 'elm-court', '--as', `1=minutes:${words}`, '--remember'])).code, 2, words);
  const r = await cli(dir, ['onboard', 'elm-court', '--as', '1=minutes:zed quill', '--remember']);
  for (const x of [r, await cli(dir, ['onboard', 'elm-court']), await cli(dir, ['learn'])]) { assert.equal(x.code, 0); assert.doesNotMatch(x.out + x.err, /zed|quill/i); }
});
test('onboard: a folder nested too deep is named without its subfolders', async t => {
  const r = await cli(customer(t, { 'Zed Quill/a/b/c/d/e/f/g/h/x.txt': 'x' }), ['onboard', 'elm-court']);
  assert.equal(r.code, 2);
  assert.doesNotMatch(r.err, /quill/i);
});
test('onboard: a policy isn’t called expired when the file has a later or an unclear end date', async t => {
  for (const last of ['expires 2090-01-01', 'expires 03/04/2090']) {
    const r = await cli(customer(t, { 'i.txt': `CERTIFICATE OF INSURANCE. Policy number 1. expires 2020-01-01. expires 2021-01-01. expires 2022-01-01. ${last}.` }), ['onboard', 'elm-court']);
    assert.doesNotMatch(r.out, /expired/i, last);
    assert.match(r.out, /2090/, last);
  }
});
test('onboard: saving needs the code from the preview, and refuses when the files have changed since', async t => {
  const dir = customer(t, { 'b.txt': FILES['bylaws.txt'] }), code = (await cli(dir, ['onboard', 'elm-court'])).out.match(/--check (\w+)/)[1];
  assert.match((await cli(dir, ['onboard', 'elm-court', '--save'])).err, /--check/);
  fs.writeFileSync(path.join(dir, 'inbox/onboarding/elm-court/a.txt'), 'new');
  const r = await cli(dir, ['onboard', 'elm-court', '--as', '1=bylaws', '--save', '--check', code]);
  assert.equal(r.code, 2);
  assert.match(r.err, /changed/);
  assert.ok(!fs.existsSync(path.join(dir, 'inbox/docs')));
});
test('onboard: a name in a file ending stays off the screen', async t => {
  const r = await cli(customer(t, { 'notes.Zed-Quill': 'x', 'a.txt': 'BYLAWS' }), ['onboard', 'elm-court']);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.out + r.err, /zed|quill/i);
});
