'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { SettingsError, jsonProblem } = require('./settings.js');

const MAX_BYTES = 50 * 1024 * 1024;
const OWNER_FOLDER = 0o700, OWNER_FILE = 0o600; // these hold tenants' details, so other accounts on the computer can't read them
const MIN_PAGE_TEXT = 20; // fewer letters than this and the page is almost certainly a scanned image

// Claude can run the document, reply and learning commands without asking, so they only open files in this folder,
// and never the rent rolls, Yardi reports or a new customer's files.
const PRIVATE = ['rentrolls', 'onboarding', 'yardi'].flatMap(f => [path.join('inbox', f), path.join('output', f)]);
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

async function readPages(file) {
  const bytes = readBytes(file);
  if (path.extname(file).toLowerCase() !== '.pdf') return decode(bytes, file).split('\f');
  if (typeof Iterator === 'undefined') throw new SettingsError(`Reading PDFs needs Node.js 22 or newer, and this is ${process.version}. Update Node.js, or save ${file} as a .txt file.`);
  try {
    const { getDocumentProxy, extractText } = await import('unpdf');
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 }), { mergePages: false });
    return text;
  } catch (e) { throw new SettingsError(`Can't read ${file} as a PDF: ${e.message}`); }
}
const isScanned = text => (String(text).match(/[\p{L}\p{N}]/gu) || []).length < MIN_PAGE_TEXT;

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

module.exports = { MAX_BYTES, OWNER_FOLDER, OWNER_FILE, checkInside, checkAllowed, endingOf, today, readTable, readPages, isScanned, readJson, saveJson, newFolder };
