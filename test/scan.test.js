'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli } = require('./helpers.js');

const canRead = typeof Iterator !== 'undefined'; // reading PDFs needs Node.js 22
const LEASE = ['RESIDENTIAL TENANCY AGREEMENT', 'The landlord and tenant agree as follows.', 'Tenant: Zed Quillfeather', 'Term commencing March 1, 2026 and ending February 28, 2027.', 'The monthly rent is $1,800.00.', 'The tenant may keep two cats in the unit at any time.'];
// A photo of typed lines on a page, the way a scanner makes them
function photo(lines, turned = false) {
  const { createCanvas } = require('@napi-rs/canvas'), c = createCanvas(turned ? 1650 : 1275, turned ? 1275 : 1650), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#111'; x.font = '30px Helvetica, Arial, sans-serif';
  if (turned) { x.translate(c.width, 0); x.rotate(Math.PI / 2); }
  lines.forEach((l, i) => x.fillText(l, 100, 160 + i * 70));
  return { jpeg: c.toBuffer('image/jpeg', 90), width: c.width, height: c.height };
}
// a photo can have a stamp: real text on top of the picture
function scannedPdf(photos) {
  const parts = [Buffer.from('%PDF-1.4\n')], at = [], add = (n, head, body) => { at[n] = Buffer.concat(parts).length; parts.push(Buffer.from(`${n} 0 obj\n${head}\n`), ...(body ? [Buffer.from('stream\n'), body, Buffer.from('\nendstream\n')] : []), Buffer.from('endobj\n')); };
  add(1, '<< /Type /Catalog /Pages 2 0 R >>');
  add(2, `<< /Type /Pages /Count ${photos.length} /Kids [${photos.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  photos.forEach((p, i) => {
    const n = 3 + i * 3, w = p.width * 0.48, h = p.height * 0.48, draw = Buffer.from(`q ${w} 0 0 ${h} 0 0 cm /I Do Q${p.stamp ? ` BT /F 10 Tf 40 20 Td (${p.stamp}) Tj ET` : ''}`);
    add(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /I ${n + 1} 0 R >> /Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${n + 2} 0 R >>`);
    add(n + 1, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
    add(n + 2, `<< /Length ${draw.length} >>`, draw);
  });
  const start = Buffer.concat(parts).length;
  parts.push(Buffer.from(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size ${at.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`));
  return Buffer.concat(parts);
}
function put(t, files) {
  const dir = folder(t);
  for (const [name, bytes] of Object.entries(files)) { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, bytes); }
  return dir;
}

test('scan: a scanned lease can be searched and quoted afterwards, and says it came from a scan', { skip: !canRead }, async t => {
  const dir = put(t, { 'inbox/docs/lease.pdf': scannedPdf([photo(LEASE)]) });
  assert.match((await cli(dir, ['docs'])).out, /looks scanned.*scan command/);
  const r = await cli(dir, ['scan']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Read 1 now, 1 of 1 so far/);
  assert.match((await cli(dir, ['scan'])).out, /Read 0 now, 1 of 1 so far/);
  assert.match((await cli(dir, ['docs', 'Can I keep cats?'])).out, /\[lease\.pdf, page 1.*READ FROM A SCAN\]\n.*two cats/);
  fs.writeFileSync(path.join(dir, 'q.json'), JSON.stringify([{ doc: 'lease.pdf', page: 1, quote: 'The tenant may keep two cats in the unit at any time.' }]));
  assert.match((await cli(dir, ['quotes', 'q.json'])).out, /FOUND .*read from a scan, so compare/);
  const kept = fs.readdirSync(path.join(dir, 'data/scans'));
  assert.equal(fs.statSync(path.join(dir, 'data/scans', kept[0])).mode & 0o777, 0o600);
});
test('scan: a page scanned sideways is turned and read', { skip: !canRead }, async t => {
  const dir = put(t, { 'inbox/docs/side.pdf': scannedPdf([photo(LEASE, true)]) });
  const r = await cli(dir, ['scan']);
  assert.doesNotMatch(r.out, /hard to read/i);
  assert.match((await cli(dir, ['docs', 'Can I keep cats?'])).out, /two cats/);
});
test('scan: a blank page is reported as hard to read, not as finished text', { skip: !canRead }, async t => {
  const dir = put(t, { 'inbox/docs/a.pdf': scannedPdf([photo(LEASE), photo([])]) });
  assert.match((await cli(dir, ['scan'])).out, /2 of 2 scanned pages read\. Hard to read, blank or a drawing: page 2/);
  assert.match((await cli(dir, ['docs'])).out, /a\.pdf: page 2 was hard to read/);
});
test('scan: when time runs out it says so, and carries on next time', { skip: !canRead }, async t => {
  const dir = put(t, { 'inbox/docs/a.pdf': scannedPdf([photo(LEASE)]) });
  assert.match((await cli(dir, ['scan'], { LEASE_AI_SCAN_MS: '1' })).out, /0 of 1 so far[\s\S]*NOT FINISHED/);
  assert.match((await cli(dir, ['scan'])).out, /1 of 1 so far[\s\S]*Finished/);
});
test('scan: a customer’s scanned lease is sorted, its facts are marked, and names stay off the screen', { skip: !canRead }, async t => {
  const dir = put(t, { 'inbox/onboarding/elm/Zed Quillfeather.pdf': scannedPdf([photo(LEASE)]) });
  const before = await cli(dir, ['onboard', 'elm']), code = before.out.match(/--check (\w+)/)[1], s = await cli(dir, ['scan', 'elm']), after = await cli(dir, ['onboard', 'elm']);
  assert.match(before.out, /0 sorted, 1 to check[\s\S]*Run the scan command/);
  assert.equal(s.code, 0, s.err);
  assert.match(after.out, /1 sorted, 0 to check/);
  assert.match(after.out, /Rent \$1,800 {2}CHECK: read from a scan/);
  for (const r of [before, s, after]) assert.doesNotMatch(r.out + r.err, /zed|quill/i);
  assert.match((await cli(dir, ['onboard', 'elm', '--as', '1=lease', '--save', '--check', code])).err, /changed/);
});
test('scan: only reads the document and onboarding inboxes', async t => {
  const dir = put(t, { 'inbox/rentrolls/a.pdf': 'x', 'b.pdf': 'x', 'inbox/docs/note.txt': 'x' }), outside = put(t, { 'c.pdf': 'x' });
  for (const name of ['inbox/rentrolls', 'b.pdf', './', '..', '.', 'inbox', outside, 'nobody', undefined]) assert.equal((await cli(dir, ['scan', ...(name ? [name] : [])])).code, 2, name);
  fs.mkdirSync(path.join(dir, 'data/scans'), { recursive: true }); fs.writeFileSync(path.join(dir, 'data/scans/a.json'), '[]');
  assert.equal((await cli(dir, ['quotes', 'data/scans/a.json'])).code, 2);
});
test('scan: a damaged PDF is counted, and a damaged saved scan is read again', { skip: !canRead }, async t => {
  const dir = put(t, { 'inbox/docs/a.pdf': scannedPdf([photo(LEASE)]), 'inbox/docs/bad.pdf': 'not a pdf' });
  assert.match((await cli(dir, ['scan'])).out, /COULDN'T OPEN 1 of 2 PDFs \(file 2\)/);
  const f = path.join(dir, 'data/scans', fs.readdirSync(path.join(dir, 'data/scans'))[0]);
  fs.writeFileSync(f, '{"version":0}');
  assert.match((await cli(dir, ['scan'])).out, /Read 1 now/);
});
test('scan: a scanned page with a stamp on it is still read', { skip: !canRead }, async t => {
  const dir = put(t, { 'inbox/docs/a.pdf': scannedPdf([{ ...photo(LEASE), stamp: 'Scanned by Acme Copy Center batch 0001 ref 77' }]) });
  assert.match((await cli(dir, ['docs'])).out, /looks scanned/);
  await cli(dir, ['scan']);
  assert.match((await cli(dir, ['docs', 'Can I keep cats?'])).out, /two cats/);
  assert.match((await cli(dir, ['docs', 'Who is Acme Copy Center?'])).out, /Acme/);
});
const saved = dir => path.join(dir, 'data/scans', fs.readdirSync(path.join(dir, 'data/scans'))[0]);
const change = (dir, edit) => { const s = JSON.parse(fs.readFileSync(saved(dir), 'utf8')); edit(s.pages); fs.writeFileSync(saved(dir), JSON.stringify(s)); };
test('scan: text from a badly read page is marked wherever it appears', { skip: !canRead }, async t => {
  const pdf = scannedPdf([photo(LEASE)]), dir = put(t, { 'inbox/docs/a.pdf': pdf, 'inbox/onboarding/elm/a.pdf': pdf });
  await cli(dir, ['scan']); change(dir, p => { p[1].confidence = 41; });
  fs.writeFileSync(path.join(dir, 'q.json'), JSON.stringify([{ doc: 'a.pdf', page: 1, quote: 'The tenant may keep two cats in the unit at any time.' }]));
  assert.match((await cli(dir, ['docs', 'Can I keep cats?'])).out, /\[a\.pdf, page 1.*HARD TO READ SCAN/);
  assert.match((await cli(dir, ['quotes', 'q.json'])).out, /HARD TO READ scan/);
  assert.match((await cli(dir, ['onboard', 'elm'])).out, /Rent \$1,800 {2}CHECK: read from a HARD TO READ scan/);
});
test('scan: a page that fails is tried once more, then listed as not read', { skip: !canRead }, async t => {
  const dir = put(t, { 'inbox/docs/a.pdf': scannedPdf([photo(LEASE), photo(LEASE)]) });
  await cli(dir, ['scan']); change(dir, p => { p[1] = { text: '', confidence: 0, failed: 1 }; });
  assert.match((await cli(dir, ['docs'])).out, /page 1 looks scanned/);
  assert.match((await cli(dir, ['scan'])).out, /Read 1 now, 2 of 2/);
  change(dir, p => { p[1] = { text: '', confidence: 0, failed: 2 }; });
  assert.match((await cli(dir, ['scan'])).out, /Read 0 now, 1 of 2[\s\S]*COULDN'T BE READ: page 1[\s\S]*except 1 pages/);
});
test('scan: only damaged PDFs, or nowhere to save, is never called finished', { skip: !canRead || process.getuid?.() === 0 }, async t => {
  assert.doesNotMatch((await cli(put(t, { 'inbox/docs/bad.pdf': 'x' }), ['scan'])).out, /no scanned|finished/i);
  const dir = put(t, { 'inbox/docs/a.pdf': scannedPdf(Array(3).fill(photo(LEASE))), 'data/scans/x': '' });
  fs.chmodSync(path.join(dir, 'data/scans'), 0o500);
  const r = await cli(dir, ['scan']);
  fs.chmodSync(path.join(dir, 'data/scans'), 0o700);
  assert.equal(r.code, 2);
  assert.match(r.err, /Can't save/);
  assert.doesNotMatch(r.err, /TypeError| at /);
});
