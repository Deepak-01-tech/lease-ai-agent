'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli, learned } = require('./helpers.js');

const docsIn = (t, files) => { const dir = folder(t); fs.mkdirSync(path.join(dir, 'inbox/docs'), { recursive: true }); for (const [n, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'inbox/docs', n), v); return dir; };

// The smallest PDF with one line of text per page.
function pdf(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap((text, i) => { const s = text ? `BT /F1 12 Tf 40 700 Td (${text}) Tj ET` : ''; return [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`]; })];
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const pos = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return pos; });
  const xref = out.length;
  return Buffer.from(`${out}xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size ${at.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`, 'latin1');
}

test('docs: finds the page in a real PDF, and says which pages are scanned', async t => {
  const dir = docsIn(t, { 'lease.pdf': pdf(['The tenant may keep two cats in the unit at any time.', '', 'Electricity is paid by the tenant directly to the supplier.']) });
  const r = await cli(dir, ['docs', 'Can I keep cats?']);
  if (typeof Iterator === 'undefined') { assert.equal(r.code, 2); assert.match(r.err, /needs Node\.js 22/); return; }
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /\[lease\.pdf, page 1/);
  assert.match(r.out, /page 2 looks scanned/);
});
test('docs: says so when the documents don’t answer', async t => {
  const r = await cli(folder(t), ['docs', '--sample', 'Is there a gym dress code?']);
  assert.equal(r.code, 0);
  assert.match(r.out, /NO CLEAR ANSWER|NOTHING FOUND/);
});
test('quotes: an altered quote or a wrong page is caught', async t => {
  const dir = docsIn(t, { 'rules.txt': 'Residents may keep two cats in a unit.\fGuests may park for three nights.' });
  const check = async list => { fs.writeFileSync(path.join(dir, 'q.json'), JSON.stringify(list)); return cli(dir, ['quotes', 'q.json']); };
  const bad = /NOT FOUND/;
  const quote = 'Residents may keep two cats in a unit.';
  assert.match((await check([{ doc: 'rules.txt', page: 1, quote }])).out, /All 1 quotes/);
  assert.match((await check([{ doc: 'rules.txt', page: 1, quote: quote.replace('two', 'ten') }])).out, bad);
  assert.match((await check([{ doc: 'rules.txt', page: 2, quote }])).out, bad);
  assert.equal((await check([])).code, 2);
});
const OTHER_PAGES = ['The landlord repairs the roof and the boiler.', 'Snow is cleared from the walkway by noon.', 'Smoking is not allowed in the lobby.', 'The gym opens at six in the morning.', 'Bicycles belong in the storage room.', 'Garbage goes down the chute before ten.', 'Keys are replaced for forty dollars.', 'Windows are washed every spring.', 'The elevator must be booked for moving.', 'Guests may park for three nights.'];
async function teach(t, page2, same) {
  const dir = docsIn(t, { 'lease.txt': [OTHER_PAGES[0], page2, ...OTHER_PAGES.slice(1)].join('\f') });
  assert.match((await cli(dir, ['docs', 'Who pays for hydro?'])).out, /^NO/, 'not answered before the lesson');
  fs.writeFileSync(path.join(dir, 'l.json'), JSON.stringify({ question: 'Who pays for hydro?', doc: 'lease.txt', page: 2, same }));
  const r = await cli(dir, ['learn', 'docs', 'l.json']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /Dropped.*zebra = walrus/);
  assert.match((await cli(dir, ['docs', 'Who pays for hydro?'])).out, /^LIKELY ANSWER/, 'answered after it');
  return learned(dir, 'docs').rules;
}
test('docs: learns a word group that helps and drops one that doesn’t', async t => {
  assert.deepEqual(await teach(t, 'The tenant pays the electricity supplier directly each month.', [['hydro', 'electricity'], ['zebra', 'walrus']]), [['hydro', 'electricity']]);
});
test('docs: learns several groups at once when no single one is enough', async t => {
  const rules = await teach(t, 'Electricity is settled by the occupant with the supplier each month.', [['hydro', 'electricity'], ['pays', 'settled'], ['zebra', 'walrus']]);
  assert.deepEqual(rules, [['hydro', 'electricity'], ['pays', 'settled']]);
});
test('docs: a word group that answers the question but breaks a known one is refused', async t => {
  const dir = docsIn(t, { 'lease.txt': [OTHER_PAGES[0], 'The tenant pays the electricity supplier directly each month.', ...OTHER_PAGES.slice(1)].join('\f') });
  const teachWith = async same => { fs.writeFileSync(path.join(dir, 'l.json'), JSON.stringify({ question: 'Who pays for hydro?', doc: 'lease.txt', page: 2, same: [same] })); return (await cli(dir, ['learn', 'docs', 'l.json'])).out; };
  const harmful = await teachWith(['hydro', 'electricity', 'president', 'board']);
  assert.match(harmful, /Dropped/); assert.match(harmful, /still wrong/);
  assert.match(await teachWith(['hydro', 'electricity']), /answered correctly now/, 'the same words without the harmful ones are kept');
});
test('quotes: a cut-off amount is refused, and a cut sentence is shown whole', async t => {
  const dir = docsIn(t, { 'lease.txt': 'The move-in deposit is $500. The tenant pays rent of $1,850 each month. No more than one pet is allowed in any unit. There is no late fee.' });
  const check = async quote => { fs.writeFileSync(path.join(dir, 'q.json'), JSON.stringify([{ doc: 'lease.txt', page: 1, quote }])); return (await cli(dir, ['quotes', 'q.json'])).out; };
  for (const q of ['The move-in deposit is $50', 'The tenant pays rent of $1', 'rent of $1,85', 'tenant']) assert.match(await check(q), /NOT FOUND/, q);
  for (const q of ['deposit is $500', 'rent of $1,850', 'no late fee']) assert.match(await check(q), /^ {2}FOUND/, q);
  assert.match(await check('more than one pet is allowed in any unit'), /Cut from: No more than one pet/);
});
test('docs: files it can’t search are listed, and one broken PDF doesn’t stop the rest', async t => {
  const dir = docsIn(t, { 'rules.txt': 'Residents may keep two cats in a unit.', 'lease.docx': 'x', 'bad.pdf': 'not a pdf' });
  fs.mkdirSync(path.join(dir, 'inbox/docs/Elm'));
  const r = await cli(dir, ['docs', 'can', 'I', 'keep', 'cats']);
  assert.equal(r.code, 0, r.err);
  for (const want of [/rules\.txt, page 1/, /Not searched:/, /lease\.docx: not a/, /Elm: a folder/, /bad\.pdf/]) assert.match(r.out, want);
});
test('docs: invisible characters in a document are removed', async t => {
  const r = await cli(docsIn(t, { 'a.txt': 'Cats\u{E0041}\u202E\u200B are fine in every unit of the building.' }), ['docs', 'cats']);
  assert.match(r.out, /Cats are fine/);
});

test('quotes: accents, curly quotes, dashes and line breaks don’t matter, and changed words do', async t => {
  const dir = docsIn(t, { 'bail.txt': 'Le locataire doit déposer les clés à la réception. The “common elements” aren’t for stor-\nage of bicycles. Fees are $1,250.00 – payable on the\nfirst day of each month. The co-owner pays 12.5% of the repair.' });
  const check = async quote => { fs.writeFileSync(path.join(dir, 'q.json'), JSON.stringify([{ doc: 'bail.txt', page: 1, quote }])); return (await cli(dir, ['quotes', 'q.json'])).out; };
  for (const q of ['doit déposer les clés à la réception', '"common elements" aren\'t for storage of bicycles', 'Fees are $1,250.00 - payable on the first day of each month', 'co-owner pays 12.5% of the repair']) assert.match(await check(q), /^ {2}FOUND/, q);
  for (const q of ['Fees are $1,250.50', 'Fees are $250.00', 'co-owner pays 2.5% of the repair', 'co-owner pays 12% of the repair', 'elements are for storage of bicycles', 'first day of each year']) assert.match(await check(q), /NOT FOUND/, q);
});
test('docs: says when the best passage leaves out a word from the question', async t => {
  const dir = docsIn(t, { 'rules.txt': 'Residents may bring guests to the barbeque area until 10 pm.\fThe pool closes at 9 pm.\fBicycles go in the bike room.' });
  const r = await cli(dir, ['docs', 'Can I bring guests to the pool?']);
  assert.match(r.out, /^POSSIBLE ANSWER.*"pool"/);
  assert.match(r.out, /barbeque/);
  assert.match((await cli(dir, ['docs', 'When does the pool close?'])).out, /^LIKELY ANSWER/);
});
