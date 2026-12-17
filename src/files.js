'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { SettingsError, jsonProblem } = require('./settings.js');

const MAX_BYTES = 50 * 1024 * 1024;
const OWNER_FOLDER = 0o700, OWNER_FILE = 0o600; // these hold tenants' details, so other accounts on the computer can't read them
const FEW_LETTERS = 400, MOSTLY = 0.5, PICTURES = ['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintImageXObjectRepeat', 'paintImageMaskXObjectRepeat'];
const MIN_PAGE_TEXT = 20; // fewer letters than this and the page is almost certainly a scanned image

// Claude can run the document, reply and learning commands without asking, so they only open files in this folder,
// and never the rent rolls, Yardi reports or a new customer's files.
const SCANS = path.join('data', 'scans'); // text read from scanned pages, which can be a tenant's lease
const PRIVATE = [...['rentrolls', 'onboarding', 'yardi'].flatMap(f => [path.join('inbox', f), path.join('output', f)]), SCANS];
const within = (parent, child) => { const r = path.relative(parent.toLowerCase(), child.toLowerCase()); return r.split(path.sep)[0] !== '..' && !path.isAbsolute(r); };
function checkInside(target) {
  let real;
  try { real = fs.realpathSync.native(target); } catch { throw new SettingsError(`Can't open ${target}: there is no such file or folder.`); }
  const here = fs.realpathSync.native('.');
  if (!within(here, real)) throw new SettingsError(`${target} is outside this folder. Copy it into the inbox folder first.`);
  return { here, real };
}
function checkAllowed(target) {
  const { here, real } = checkInside(target);
  if (PRIVATE.some(p => within(path.join(here, p), real))) throw new SettingsError(`${target} holds tenants' details, so only the rentroll, onboard and yardi commands open it.`);
  return target;
}
// "notes.Jane-Doe" ends in a name, so only endings everyone knows are shown
const ENDINGS = '.csv .tsv .txt .md .xlsx .xls .xlsm .pdf .doc .docx .ppt .pptx .rtf .odt .ods .htm .html .json .xml .eml .msg .zip .rar .7z .jpg .jpeg .png .gif .heic .tif .tiff .bmp .webp .mp3 .mp4 .mov'.split(' ');
const endingOf = file => { const e = path.extname(file).toLowerCase(); return ENDINGS.includes(e) ? e : ''; };
// The date on this PC, not in London
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };

function readBytes(file) {
  try {
    if (fs.statSync(file).size > MAX_BYTES) throw new Error('it is over 50 MB');
    return fs.readFileSync(file);
  } catch (e) { throw new SettingsError(`Can't read ${file}: ${e.code === 'ENOENT' ? 'there is no such file' : e.message}.`); }
}
// UTF-8 first; older exports are often Windows-1252, which would otherwise lose every accent
function decode(bytes, file) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.includes(0)) throw new SettingsError(`${file} isn't a plain text file. Open it in Excel or a text editor and save it again as UTF-8.`);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
// 912.125 from a formula gets a last zero, so it can't be taken for the European 912.125 (912 thousand)
const numberText = n => (/\.\d{3}$/.test(String(n)) ? `${n}0` : String(n));
const cellText = v => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'number' ? numberText(v) : String(v).trim());

// CSV comes back as {input: text}, Excel as {sheets: [{name, rows}]}.
async function readTable(file) {
  const bytes = readBytes(file), ext = path.extname(file).toLowerCase();
  if (['.csv', '.tsv', '.txt'].includes(ext)) return { input: decode(bytes, file) };
  if (ext !== '.xlsx') throw new SettingsError(`${file}: use a .csv, .tsv, .txt or .xlsx file. For .xls, open it in Excel and save it as .xlsx.`);
  try {
    const sheets = await (await import('read-excel-file/node')).default(bytes);
    return { sheets: sheets.map(s => ({ name: s.sheet, rows: s.data.map(r => r.map(cellText)) })) };
  } catch (e) { throw new SettingsError(`Can't read ${file} as an Excel file: ${e.message}`); }
}

const letters = text => (String(text).match(/[\p{L}\p{N}]/gu) || []).length;
const isScanned = text => letters(text) < MIN_PAGE_TEXT;
// A scan can carry a little real text, like a copy shop's stamp. So a page with few words is also a scan when pictures cover most of it.
async function isMostlyPicture(pdf, n, OPS) {
  const page = await pdf.getPage(n), [x0, y0, x1, y1] = page.view, { fnArray, argsArray } = await page.getOperatorList();
  const saved = [];
  let m = [1, 0, 0, 1, 0, 0], covered = 0;
  fnArray.forEach((fn, i) => {
    if (fn === OPS.save) saved.push(m);
    else if (fn === OPS.restore) m = saved.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) { const [a, b, c, d, e, f] = argsArray[i]; m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; }
    else if (PICTURES.some(k => OPS[k] === fn)) covered += Math.abs(m[0] * m[3] - m[1] * m[2]);
  });
  return covered / Math.abs((x1 - x0) * (y1 - y0)) > MOSTLY;
}
// {pages: [text], scanned: [page numbers whose text is missing or is only a stamp on a picture]}
async function readPages(file) {
  const bytes = readBytes(file), short = pages => pages.flatMap((t, i) => (isScanned(t) ? [i + 1] : []));
  if (path.extname(file).toLowerCase() !== '.pdf') { const pages = decode(bytes, file).split('\f'); return { pages, scanned: short(pages) }; }
  if (typeof Iterator === 'undefined') throw new SettingsError(`Reading PDFs needs Node.js 22 or newer, and this is ${process.version}. Update Node.js, or save ${file} as a .txt file.`);
  try {
    const { getDocumentProxy, extractText, getResolvedPDFJS } = await import('unpdf'), { OPS } = await getResolvedPDFJS();
    const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 }), { text } = await extractText(pdf, { mergePages: false }), scanned = [];
    for (const [i, t] of text.entries()) if (isScanned(t) || (letters(t) < FEW_LETTERS && await isMostlyPicture(pdf, i + 1, OPS))) scanned.push(i + 1);
    return { pages: text, scanned };
  } catch (e) { throw new SettingsError(`Can't read ${file} as a PDF: ${e.message}`); }
}

function readJson(file, fallback) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw new SettingsError(`Can't read ${file}: ${e.code === 'ENOENT' ? 'there is no such file' : e.message}.`);
  }
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { throw new SettingsError(`Can't read ${file}: ${jsonProblem(e)}.`); }
}
// Written beside the old file and then swapped in, so a crash can't leave half a file.
function saveJson(file, value) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: OWNER_FOLDER });
    fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: OWNER_FILE });
    fs.renameSync(temp, file);
  } catch (e) { throw new SettingsError(`Can't save ${file}: ${e.message}`); }
}
// output/rentrolls/elm-st-1, then elm-st-2: an earlier result is never replaced.
function newFolder(parent, name) {
  const stem = path.basename(name, path.extname(name)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'file';
  fs.mkdirSync(parent, { recursive: true, mode: OWNER_FOLDER });
  for (let n = 1; ; n++) {
    const dir = path.join(parent, `${stem}-${n}`);
    try { fs.mkdirSync(dir, { mode: OWNER_FOLDER }); return dir; } catch (e) { if (e.code !== 'EEXIST') throw new SettingsError(`Can't create ${dir}: ${e.message}`); }
  }
}

module.exports = { SCANS, readBytes, MAX_BYTES, OWNER_FOLDER, OWNER_FILE, checkInside, checkAllowed, endingOf, today, readTable, readPages, isScanned, readJson, saveJson, newFolder };
