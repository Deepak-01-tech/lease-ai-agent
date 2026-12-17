'use strict';
/* Onboarding agent: sorts a new customer's files, pulls out the key facts, and saves them once a person has approved.
   These files hold people's details, and an AI model reads what this prints, so names in file names and text stay off the screen. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const E = require('../rentroll/engine.js');
const { readRoll } = require('../rentroll/index.js');
const { SettingsError } = require('../settings.js');
const { readTable, checkInside, endingOf, newFolder, today, MAX_BYTES, OWNER_FOLDER, OWNER_FILE } = require('../files.js');
const { readDocument } = require('../scan.js');
const { climb, betterCases, right, load, save, locked } = require('../learn.js');
const { CATEGORIES, NEEDED, viewOf, sortFile, flat } = require('./sort.js');
const { factsFrom } = require('./facts.js');
const { saveDatabase, saveSheets } = require('./database.js');
const SAMPLE = require('./sample.js');

const INBOX = path.join('inbox', 'onboarding'), OUTPUT = path.join('output', 'onboarding'), DOCS = path.join('inbox', 'docs');
const MAX_FILES = 500, MAX_DEPTH = 8, MAX_LISTED = 80, MAX_WORDS = 40, MAX_PAGES = 15, MAX_COPY_NAME = 60;
const TABLES = ['.csv', '.tsv', '.xlsx'], TEXTS = ['.pdf', '.txt', '.md'], SEARCHABLE = ['bylaws', 'declaration'];
const need = (ok, message) => { if (!ok) throw new SettingsError(message); };
const isSafe = (word, more) => word === '' || /^\d{1,6}$/.test(word) || E.plainHeading(word) || SAFE_WORDS.has(word) || !!(more && more.has(word));
const SAFE_WORDS = new Set([...Object.values(CATEGORIES).flatMap(c => [c.label, ...c.words.map(([w]) => w)]).flatMap(w => flat(w).trim().split(' ')), ...'coi study board january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec q1 q2 q3 q4 fy final draft signed scan scanned copy approved updated new old package'.split(' ')]);
// 416-555-0199 is a phone number even though each part of it is short. Dates are fine.
const FULL_DATE = /(?<!\d)(19|20)\d\d[-_ .]?(0[1-9]|1[0-2])[-_ .]?(0[1-9]|[12]\d|3[01])(?!\d)/g;
const isPlain = (text, more) => text.replace(FULL_DATE, '').replace(/\D/g, '').length < 7 && flat(text).trim().split(' ').every(w => isSafe(w, more));
const showWords = words => (isPlain(words) ? `"${words}"` : 'words not shown');
const showName = f => (isPlain(path.parse(f.name).name) && (endingOf(f.name) || !path.extname(f.name)) ? f.name : `(name not shown)${endingOf(f.name)}`);
const hashOf = bytes => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);

// ---------- reading the folder ----------
function listFiles(folder, depth = 0) {
  need(depth < MAX_DEPTH, `This customer's folder has folders inside folders more than ${MAX_DEPTH} deep. Move the deepest ones up.`);
  return fs.readdirSync(folder, { withFileTypes: true }).filter(d => !d.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap(d => (d.isDirectory() ? listFiles(path.join(folder, d.name), depth + 1) : [{ file: path.join(folder, d.name), link: !d.isFile() }]));
}
async function readOne({ file, link }, i) {
  const base = { n: i + 1, file, name: path.basename(file) }, ext = path.extname(file).toLowerCase();
  if (link) return { ...base, note: 'a link, so it was not opened' };
  try {
    if (fs.statSync(file).size > MAX_BYTES) return { ...base, note: 'over 50 MB, so it was sorted by its name only' };
    const hash = hashOf(fs.readFileSync(file));
    if (TABLES.includes(ext)) { const t = await readTable(file); return { ...base, hash, rows: t.sheets ? t.sheets.flatMap(s => s.rows) : E.parseCSV(t.input).rows }; }
    if (!TEXTS.includes(ext)) return { ...base, hash, note: ext === '.zip' ? 'a zip file. Unzip it first' : `sorted by its name only, as ${endingOf(file) || 'this kind of'} files can't be read` };
    const { pages, scans, unsure, unread } = await readDocument(file), many = list => (list.length === pages.length ? 'every page' : `page ${list.slice(0, MAX_PAGES).join(', ')}${list.length > MAX_PAGES ? ` and ${list.length - MAX_PAGES} more` : ''}`);
    const notes = [...(unread.length ? [`${many(unread)} looks scanned and hasn't been read. Run the scan command on this customer first`] : []), ...(unsure.length ? [`${many(unsure)} was hard to read from the scan`] : [])];
    return { ...base, hash, pages, scans, unsure, note: notes.join('; ') };
  } catch (e) { return { ...base, note: 'could not be opened' }; }
}
async function readFolder(customer) {
  const folder = customer.includes(path.sep) || customer.includes('/') ? customer : path.join(INBOX, customer);
  const { here, real } = checkInside(folder);
  need(real !== here && fs.statSync(real).isDirectory(), `${folder} isn't a customer's folder. Put their files in ${path.join(INBOX, '<customer>')}.`);
  const found = listFiles(folder);
  need(found.length, `There are no files in ${folder}.`);
  need(found.length <= MAX_FILES, `${folder} has ${found.length} files, and the limit is ${MAX_FILES}. Split it into smaller folders.`);
  const files = [];
  for (const [i, f] of found.entries()) files.push(await readOne(f, i));
  return files;
}
const sampleFiles = () => SAMPLE.map((s, i) => ({ n: i + 1, file: s.name, name: s.name, hash: hashOf(s.name), note: '', ...(s.text ? { rows: E.parseCSV(s.text).rows } : { pages: s.pages }) }));

// ---------- corrections: --as "3=minutes" or --as "3=minutes:council notes" ----------
function readChanges(list = [], files) {
  return new Map(list.map(text => {
    const m = text.match(/^\s*(\d+)\s*=\s*([a-z]+)\s*(?::\s*(.+))?$/i), category = m && m[2].toLowerCase(), file = m && files.find(f => f.n === Number(m[1]));
    need(m, '--as has to look like "3=minutes", or "3=minutes:council notes" to teach it the words.');
    need(file, `There is no file ${m[1]}.`);
    need(category === 'skip' || Object.hasOwn(CATEGORIES, category), `"${m[2]}" isn't a category. Use one of: ${Object.keys(CATEGORIES).join(', ')}, or skip.`);
    const words = m[3] ? flat(m[3]).trim() : null;
    need(!m[3] || (!m[3].includes('@') && m[3].replace(/\D/g, '').length < 7), 'The words after ":" can\'t be an email address or a phone number.');
    need(words === null || (words.length > 2 && words.length <= MAX_WORDS && !/\d{4,}/.test(words)), `The words after ":" have to be 3 to ${MAX_WORDS} letters, with no long numbers.`);
    need(words === null || Object.values(viewOf(file)).some(v => typeof v === 'string' && v.includes(` ${words} `)), `File ${file.n} doesn't have those words in its name or first pages.`);
    return [file.n, { category, words }];
  }));
}

// ---------- learning ----------
const BUILT_IN = sampleFiles().map((f, i) => ({ id: `sample:${i}`, view: viewOf(f), category: SAMPLE[i].category }));
const measure = cases => rules => cases.map(c => { const s = sortFile(c.view, rules); return { id: c.id, ok: s.sure && s.category === c.category }; });
function learnSorting(memory, files, changes) {
  const lessons = [...changes].filter(([, c]) => c.category !== 'skip').map(([n, c]) => ({ ...c, hash: files.find(f => f.n === n).hash })).filter(c => c.hash);
  const cases = [...memory.cases.filter(c => !lessons.some(l => l.hash === c.hash)), ...lessons.map(({ hash, category }) => ({ hash, category }))];
  // a saved case can only be tried again while its file is still here
  const tests = [...BUILT_IN, ...cases.flatMap(c => { const f = files.find(x => x.hash === c.hash); return f ? [{ id: c.hash, view: viewOf(f), category: c.category }] : []; })];
  const offered = lessons.filter(l => l.words).map(({ category, words }) => ({ category, words }));
  const has = (rules, l) => rules.some(r => r.category === l.category && r.words === l.words);
  const r = climb({ start: memory.rules, measure: measure(tests), better: betterCases, candidates: ({ state }) => offered.filter(l => !has(state, l)), apply: (rules, l) => [...rules.filter(x => x.words !== l.words), l] });
  save('onboard', memory, { rules: r.state, cases }, { from: right(r.before), to: right(r.after), of: r.after.length, kept: r.kept.map(k => `${showWords(k.words)} means ${k.category}`) });
  return `Sorting: ${right(r.before)} of ${r.before.length} right before, ${right(r.after)} of ${r.after.length} now.\n${r.kept.length ? r.kept.map(k => `  Learned: ${showWords(k.words)} means ${CATEGORIES[k.category].label}`).join('\n') : `  Nothing new kept.${offered.length ? '' : ' Add the words that give it away, like --as "3=minutes:council notes".'}`}\n`;
}

// ---------- what it found ----------
async function rollsOf(files, isSample) {
  const rolls = [];
  for (const f of files.filter(x => x.category === 'rentroll' && !x.copyOf)) {
    if (!f.rows) { rolls.push({ f, problem: 'It isn\'t a spreadsheet, so its units can\'t be read.' }); continue; }
    try { rolls.push({ f, ...(isSample ? { run: E.run(f.rows, { today: today() }), confirmed: true } : await readRoll(f.file)) }); } catch (e) { if (!(e instanceof SettingsError)) throw e; rolls.push({ f, problem: 'It needs a person.' }); }
  }
  return rolls;
}
function review(files, changes, learned) {
  const first = new Map();
  return files.map(f => {
    const change = changes.get(f.n), sorted = sortFile(viewOf(f), learned), copyOf = f.hash && first.get(f.hash);
    if (f.hash && !copyOf) first.set(f.hash, f.n);
    return { ...f, copyOf: copyOf || null, category: change ? change.category : sorted.category, sure: !!change || sorted.sure, why: change ? 'you said so' : sorted.why };
  });
}
const list = items => items.slice(0, MAX_LISTED).concat(items.length > MAX_LISTED ? [`  ...and ${items.length - MAX_LISTED} more`] : []);
const money = v => `$${Number(v).toLocaleString('en-CA')}`;
const isLate = f => /end$/i.test(f.label) && ['insurance', 'contract'].includes(f.category) && /^\d{4}-/.test(f.value) && f.value < today();
// The latest end date in a file is the one that counts, so an old policy period beside it isn't called expired.
const expired = facts => facts.filter(f => isLate(f) && !facts.some(o => o.n === f.n && o.label === f.label && (o.value > f.value || !/^\d{4}-/.test(o.value))));
function report({ files, facts, rolls, missing }) {
  const by = Object.keys(CATEGORIES).map(k => [k, files.filter(f => f.category === k && !f.copyOf)]).filter(([, l]) => l.length), unsure = files.filter(f => !f.copyOf && f.category !== 'skip' && !f.sure), copies = files.filter(f => f.copyOf), notes = files.filter(f => f.note && !f.copyOf), late = expired(facts);
  return [
    `${files.length} files: ${files.filter(f => f.sure && !f.copyOf && f.category !== 'skip').length} sorted, ${unsure.length} to check, ${copies.length} copies.`, '',
    ...by.flatMap(([k, l]) => [`${CATEGORIES[k].label} (${k}):`, ...list(l.map(f => `  ${f.n}. ${showName(f)}${f.sure ? '' : '  CHECK'}`))]), '',
    ...(rolls.length ? ['Rent rolls:', ...rolls.map(r => (r.problem ? `  File ${r.f.n}: ${r.problem} Run the rentroll command on it.` : `  File ${r.f.n}: ${r.run.counts.rows} rows, ${r.run.counts.ready} ready, ${r.run.counts.review} to review, ${r.run.counts.blocked} held back.${r.confirmed ? '' : ' Its columns aren\'t confirmed, so no units will be saved. Run the rentroll command on it with --remember first.'}`)), ''] : []),
    ...(facts.length ? ['Facts found. Check each one on its page:', ...list(facts.map(f => `  File ${f.n}, page ${f.page}: ${f.label} ${f.kind === 'money' ? money(f.value) : f.value}${f.check ? `  CHECK: ${f.check}` : ''}`)), ''] : []),
    ...(late.length ? ['Expired, going by the latest end date found in each file:', ...late.map(f => `  File ${f.n}: ${f.label.toLowerCase()} was ${f.value}`), ''] : []),
    ...(missing.length ? [`Missing: ${missing.map(k => CATEGORIES[k].label).join(', ')}.`, ''] : []),
    ...(unsure.length ? ['Ask the person what these are:', ...list(unsure.map(f => `  File ${f.n}, ${showName(f)}: ${f.category ? `looks like ${CATEGORIES[f.category].label}, because of ${showWords(f.why)}` : 'no idea'}`)), ''] : []),
    ...(copies.length ? [`Copies, used once: ${copies.slice(0, MAX_LISTED).map(f => `file ${f.n} is the same as ${f.copyOf}`).join(', ')}.`, ''] : []),
    ...(notes.length ? ['Not fully read:', ...list(notes.map(f => `  File ${f.n}: ${f.note}`)), ''] : []),
  ];
}

// ---------- saving ----------
const UNIT_FIELDS = E.FIELDS.map(f => f.key), NUMBERS = ['rent', 'market_rent', 'deposit', 'balance', 'bedrooms', 'sqft'];
function tablesOf({ files, facts, rolls, missing }) {
  const units = rolls.filter(r => r.run && r.confirmed).flatMap(r => r.run.rows.filter(o => o._sev !== 'error').map(o => [r.f.n, o._line, ...UNIT_FIELDS.map(k => o[k] ?? null), o._sev === 'ok' ? 'ready' : 'review']));
  return {
    files: { columns: [['file', 'INTEGER'], ['path', 'TEXT'], ['category', 'TEXT'], ['confirmed', 'INTEGER'], ['copy_of', 'INTEGER'], ['note', 'TEXT']], rows: files.map(f => [f.n, f.file, f.category, f.sure ? 1 : 0, f.copyOf, f.note || null]) },
    facts: { columns: [['file', 'INTEGER'], ['page', 'INTEGER'], ['category', 'TEXT'], ['fact', 'TEXT'], ['value', 'TEXT'], ['words_around_it', 'TEXT'], ['check_this', 'TEXT']], rows: facts.map(f => [f.n, f.page, f.category, f.label, f.value, f.words, f.check || null]) },
    units: { columns: [['file', 'INTEGER'], ['line', 'INTEGER'], ...UNIT_FIELDS.map(k => [k, NUMBERS.includes(k) ? 'REAL' : 'TEXT']), ['load_status', 'TEXT']], rows: units },
    missing: { columns: [['category', 'TEXT'], ['what', 'TEXT']], rows: missing.map(k => [k, CATEGORIES[k].label]) },
  };
}
// Bylaws and rules go where the document agent can search them. The originals stay where they are.
function copyDocs(files, name, made) {
  const wanted = files.filter(f => SEARCHABLE.includes(f.category) && !f.copyOf && f.pages);
  if (!wanted.length) return null;
  const dir = newFolder(DOCS, name);
  made.push(dir);
  for (const f of wanted) { const to = path.join(dir, `${f.n}-${path.parse(f.name).name.slice(0, MAX_COPY_NAME)}${path.extname(f.name).toLowerCase()}`); fs.copyFileSync(f.file, to, fs.constants.COPYFILE_EXCL); fs.chmodSync(to, OWNER_FILE); }
  return { dir, count: wanted.length };
}
function saveAll(result, name, isSample) {
  const unsure = result.files.filter(f => !f.copyOf && f.category !== 'skip' && !f.sure);
  need(!unsure.length, `Nothing was saved. Ask the person about file ${unsure.slice(0, MAX_LISTED).map(f => f.n).join(', ')}, then add --as "3=minutes" for each, with its own number and category, or "3=skip" to leave it out.`);
  fs.mkdirSync(OUTPUT, { recursive: true, mode: OWNER_FOLDER });
  const dir = newFolder(OUTPUT, name), tables = tablesOf(result), made = [dir];
  let database, copied;
  try {
    saveSheets(dir, tables);
    database = saveDatabase(path.join(dir, 'customer.db'), tables);
    copied = isSample ? null : copyDocs(result.files, name, made);
  } catch (e) {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true }); // only the folders this run has just made
    throw new SettingsError(`Nothing was saved, because a file couldn't be written (${e.code || 'unknown problem'}).`);
  }
  return [`Saved in ${dir}: files.csv, facts.csv, units.csv (${tables.units.rows.length} units), missing.csv${database ? ', and all four as tables in customer.db' : '. The database file needs Node.js 22.13 or newer'}.`, ...(copied ? [`Copied ${copied.count} bylaws, rules or declarations to ${copied.dir}. Search them with: docs --in "${copied.dir}" "question"`] : []), 'The original files were not moved or changed.'];
}

// Names are hidden on screen, so the person gets a list that says which file each number is. Every run replaces it.
function saveNumbers(files, name) {
  const to = path.join(OUTPUT, `${flat(name).trim().replace(/ /g, '-') || 'customer'}-file-numbers.csv`);
  fs.mkdirSync(OUTPUT, { recursive: true, mode: OWNER_FOLDER });
  const temp = `${to}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `\uFEFF${[['number', 'file', 'category'], ...files.map(f => [f.n, f.file, f.category])].map(r => r.map(E.csvCell).join(',')).join('\n')}\n`, { flag: 'wx', mode: OWNER_FILE });
  fs.renameSync(temp, to);
  return `Which file is which number, with full names: ${to}. Every run rewrites this list. Only the person should open it.`;
}

// The numbers follow the files' order, so a file added after the preview would move a correction onto the wrong one.
const codeOf = files => hashOf(JSON.stringify(files.map(f => [f.file, f.hash || null, (f.scans || []).length]))).slice(0, 8);

async function onboardNow(options, [customer]) {
  need(customer || options.sample, `Add the customer's folder, like: lease-ai-agent onboard elm-court, for the files in ${path.join(INBOX, 'elm-court')}. Or try --sample.`);
  need(!(options.sample && options.remember), '--remember is for your own files, not the sample.');
  need(!options.remember || options.as, '--remember saves your corrections, so it needs --as.');
  const read = options.sample ? sampleFiles() : await readFolder(customer), changes = readChanges(options.as, read), memory = options.sample ? { rules: [], cases: [] } : load('onboard');
  const code = codeOf(read);
  if (options.save && !options.sample) {
    need(options.check, `Nothing was saved. Run it without --save first, and when the person approves, add --save --check with the code it prints.`);
    need(options.check === code, 'Nothing was saved. The files in this folder have changed since that preview, so the numbers may have moved. Run it again without --save, and check the list.');
  }
  const files = review(read, changes, memory.rules), kept = files.filter(f => f.category && f.category !== 'skip' && !f.copyOf);
  const facts = kept.filter(f => f.pages).flatMap(f => factsFrom(f.category, f.pages).map(x => ({ n: f.n, category: f.category, ...x, check: [x.check, (f.unsure || []).includes(x.page) ? 'read from a HARD TO READ scan' : (f.scans || []).includes(x.page) ? 'read from a scan' : ''].filter(Boolean).join(', ') })));
  const result = { files, facts, rolls: await rollsOf(files, options.sample), missing: NEEDED.filter(k => !kept.some(f => f.category === k)) };
  const lesson = options.remember ? await locked('onboard', () => learnSorting(load('onboard'), read, changes)) : '';
  const name = options.sample ? 'sample' : path.basename(path.resolve(customer));
  const end = options.save ? saveAll(result, name, options.sample) : [`Nothing is saved yet. When the person has approved this, run it again with the same --as answers and --save --check ${code}`];
  return { code: 0, text: [...report(result), ...end, ...(options.sample ? [] : [saveNumbers(files, name)]), 'Names are left out above. The saved files have them.'].join('\n') + `\n${lesson && `\n${lesson}`}` };
}
// A system error holds the file's full path, and the path can hold a name
const onboard = (options, words) => onboardNow(options, words).catch(e => { throw e instanceof SettingsError || !e.code ? e : new SettingsError(`A file or folder couldn't be read or written (${e.code}).`); });
function progress() { const m = load('onboard'); return { code: 0, text: `Sorting: ${m.rules.length} learned. To teach it more, correct a file with: onboard <customer> --as "3=minutes:council notes" --remember\n` }; }
module.exports = { listFiles, isPlain, showName, onboard, learnOnboard: progress };
