'use strict';
/* Rent roll agent. The full files stay on the PC; what it prints leaves out names, emails and phone numbers,
   because an AI model reads what it prints. */
const fs = require('node:fs');
const path = require('node:path');
const E = require('./engine.js');
const SAMPLES = require('./samples.json');
const { SettingsError } = require('../settings.js');
const { readTable, newFolder, today, checkInside, OWNER_FILE } = require('../files.js');
const { climb, betterCases, right, load, save, locked } = require('../learn.js');

const FIELDS = new Map(E.FIELDS.map(f => [f.key, f]));
const MAX_LISTED = 60, MAX_HEADER = 40, MIN_ROWS = 3, MIN_COLUMNS = 3;
const need = (ok, message) => { if (!ok) throw new SettingsError(message); };
const digits = text => String(text).replace(/\D/g, '').length;
const layoutId = headers => headers.map(E.normHeader).join('|');

// ---------- what it has learned ----------
const PERSONAL = 1e6; // seven digits or more could be a phone number or a SIN, so it isn't saved
const BUILT_IN = SAMPLES.map(s => { const r = E.run(s.text, { today: '2026-12-17' }); return caseFrom(r, `sample-${s.id}`); });
function caseFrom(r, id, settings = {}) {
  return { id, headers: r.table.header, profiles: r.profiles.map(({ sample, ...p }) => ({ ...p, median: p.median >= PERSONAL ? null : p.median })), map: r.map, ...settings };
}
const measure = cases => aliases => cases.flatMap(c => {
  const { map } = E.suggestMapping(c.profiles, aliases);
  return c.map.map((want, i) => ({ id: `${c.id}:${i}`, ok: map[i] === want }));
});
function improve(memory) {
  const cases = [...BUILT_IN, ...memory.cases];
  return climb({
    start: memory.rules, measure: measure(cases), better: betterCases,
    candidates: ({ state }) => cases.flatMap(c => { const { map } = E.suggestMapping(c.profiles, state); return c.map.flatMap((field, i) => (map[i] === field || !E.isNamed(c.profiles[i].norm) ? [] : [{ header: c.profiles[i].norm, field }])); }),
    apply: (rules, lesson) => [...rules.filter(r => r.header !== lesson.header), lesson],
  });
}
function learnNow(before, next = before) {
  const r = improve(next);
  save('rentroll', before, { ...next, rules: r.state }, { from: right(r.before), to: right(r.after), of: r.after.length, kept: r.kept.map(k => `"${k.header}" is ${k.field || 'an extra column'}`) });
  return r;
}

// ---------- options ----------
function splitPair(text, flag) {
  const i = text.lastIndexOf('=');
  need(i > 0, `${flag} has to look like ${flag === '--map' ? '"Header=field"' : '"15:rent=1850"'}.`);
  return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
}
function applyMap(headers, map, changes = []) {
  return changes.reduce((now, change) => {
    const [header, field] = splitPair(change, '--map'), number = (header.match(/^column (\d+)$/i) || [])[1], exact = headers.findIndex(h => E.normHeader(h) === E.normHeader(header)), at = exact < 0 && number ? Number(number) - 1 : exact;
    need(at >= 0 && at < headers.length, `There is no column called "${header}".`);
    need(field === 'none' || FIELDS.has(field), `"${field}" isn't a field. Use one of: ${[...FIELDS.keys()].join(', ')}, or none.`);
    return now.map((f, i) => (i === at ? (field === 'none' ? null : field) : f === field ? null : f));
  }, map);
}
function readFixes(fixes = []) {
  return Object.fromEntries(fixes.map(fix => {
    const i = fix.indexOf('='), m = (i < 0 ? fix : fix.slice(0, i)).trim().match(/^(\d+):(\w+)$/);
    need(i > 0 && m && FIELDS.has(m[2]), '--fix has to look like "15:rent=1850": the line, the field and the new value.');
    return [`${m[1]}:${m[2]}`, fix.slice(i + 1).trim()];
  }));
}

// ---------- output ----------
// An AI model reads this, and a cell can hold anything, such as a phone number in the rent column. So text from a cell
// is repeated only when it's a short amount or a date, and no number long enough to be a phone number or SIN gets through.
const PLAIN = /^[\d\s.,$()\/-]*[oOlI]?[\d\s.,$()\/-]*$/, DATE = /^((19|20)\d\d[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](19|20)\d\d)$/;
const LONG = 7, LONG_TOTAL = 9; // totals add many rows up, so they can be longer
const NUMBER = /\$?\(?\d(?:[\s.\-()/]{0,2}\d|,\d)+/g;
const noLongNumbers = (text, most = LONG) => String(text).replace(NUMBER, n => (digits(n) >= most && !DATE.test(n.replace(/[()$]/g, '').trim()) ? '(hidden)' : n));
const canRepeat = value => PLAIN.test(value) && (digits(value) < LONG || DATE.test(value.trim()));
const isUnit = unit => /^(\d{1,4}-)?[A-Z]{0,4}[- ]?\d{1,5}[- ]?[A-Z]{0,2}$/i.test(unit || '') && digits(unit) < LONG;
const unitName = unit => (isUnit(unit) ? `unit ${unit}` : 'unit (unclear)');
// a heading can hold a name too ("Contact Jane Doe re: changes"), so only ones made of ordinary words are repeated
const header = (text, i) => (E.plainHeading(text) && String(text).length <= MAX_HEADER ? String(text).replace(/\s+/g, ' ') : `column ${i + 1} (heading not shown)`);
function hidden(issue, row) {
  if (issue.rule === 'vac-tenant') return 'Marked vacant but a tenant is named';
  const unit = row.unit && !isUnit(row.unit) ? issue.msg.split(`Unit ${row.unit} `).join('Unit (unclear) ') : issue.msg;
  const said = row.tenant ? unit.split(row.tenant).join('someone') : unit;
  return noLongNumbers(said.replace(/“([^”]*)”/g, (all, value) => (['email', 'phone', 'tenant'].includes(issue.field) || !canRepeat(value) ? '(hidden)' : all)));
}
const lines = list => `line${list.length > 1 ? 's' : ''} ${list.join(', ')}`;
function summary(r, { dir, notes, confirmed, givenDate }) {
  const questions = r.questions.filter(q => !confirmed || q.kind === 'info' || q.kind === 'date');
  const sev = { error: 'BLOCKED', warn: 'REVIEW', info: 'NOTE' }, rows = new Map(r.rows.map(o => [o._line, o]));
  const list = [...r.issues].sort((a, b) => Object.keys(sev).indexOf(a.sev) - Object.keys(sev).indexOf(b.sev));
  const suggested = i => (i.fix && digits(i.fix) < LONG ? `  [suggested: --fix "${i.line}:${i.field}=${i.fix}"]` : '');
  const at = name => { const i = r.table.header.indexOf(name); return header(name, i); };
  return [
    `${r.counts.rows} rows: ${r.counts.ready} ready, ${r.counts.review} to review, ${r.counts.blocked} held back.`,
    ...(r.table.preamble.length ? [`Skipped ${r.table.preamble.length} line${r.table.preamble.length > 1 ? 's' : ''} above the column names, which are on line ${r.table.headerLine}.`] : []),
    ...(r.skipped.total.length ? [`Left out as totals: ${lines(r.skipped.total)}.`] : []),
    `Rules: ${E.PROVINCES[r.province].name}. Checked as of ${r.asOf ? `${r.asOf}${givenDate ? '' : ' (the date in the file; if that\'s wrong, use --as-of)'}` : `${today()} (the file gives no date)`}.`, ...notes, '',
    'Columns:', ...r.table.header.map((h, i) => `  ${header(h, i)} -> ${r.map[i] || 'extra column'}${!confirmed && r.map[i] === r.suggested[i] && r.map[i] ? ` (${Math.round(r.detail[i].score * 100)}%)` : ''}`), '',
    ...(list.length ? ['Problems:', ...list.slice(0, MAX_LISTED).map(i => `  ${sev[i.sev]} line ${i.line}, ${unitName(i.unit)}: ${hidden(i, rows.get(i.line))}${suggested(i)}`), ...(list.length > MAX_LISTED ? [`  ...and ${list.length - MAX_LISTED} more in issues.csv`] : []), ''] : []),
    ...(r.insights.length ? ['Totals:', ...r.insights.map(x => `  ${noLongNumbers(x, LONG_TOTAL)}`), ''] : []),
    ...(questions.length ? ['Ask the person:', ...questions.map(q => `  ${noLongNumbers(q.text.replace(/“([^”]*)”/g, (_, name) => `“${at(name)}”`))}`), ''] : []),
    `Saved in ${dir}: clean.csv, held-back.csv, issues.csv`,
    'Names, emails and phone numbers are left out above. The saved files have them.',
  ].join('\n') + '\n';
}
function writeFiles(r, dir) {
  const issues = [['line', 'unit', 'result', 'field', 'problem', 'suggested'], ...r.issues.map(i => [i.line, i.unit, { error: 'blocked', warn: 'review', info: 'note' }[i.sev], i.field, i.msg, i.fix])];
  const files = { 'clean.csv': r.csv, 'held-back.csv': r.heldCsv, 'issues.csv': issues.map(row => row.map(E.csvCell).join(',')).join('\n') };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), `﻿${text}\n`, { flag: 'wx', mode: OWNER_FILE });
}

// A workbook can hold last year's roll, or one sheet per building. With more than one table, the person has to choose.
function pickSheet(sheets, wanted, file) {
  const found = s => s.rows.length > 0 && E.detectTable(s.rows).found, filled = r => r.filter(c => String(c ?? '').trim()).length;
  // a sheet this tool can't read may still be this year's roll, so a sizeable one counts too
  const tables = sheets.filter(s => found(s) || s.rows.filter(r => filled(r) >= MIN_COLUMNS).length >= MIN_ROWS);
  const name = s => `sheet ${sheets.indexOf(s) + 1}${E.plainHeading(s.name) ? ` "${s.name}"` : ' (name not shown)'}`, names = list => list.map(name).join(', ');
  if (wanted) {
    const picked = sheets.find(s => s.name.toLowerCase() === wanted.toLowerCase()) || (/^\d+$/.test(wanted) && sheets[Number(wanted) - 1]);
    need(picked, `There is no sheet called "${wanted}". It has: ${names(sheets)}.`);
    return { input: picked.rows, notes: [`Read ${name(picked)}.`] };
  }
  need(tables.length < 2, `${file} has ${tables.length} sheets with a table: ${names(tables)}. Ask which one to use, then add --sheet with its name or number. Run it once for each sheet you need.`);
  const only = tables[0] || sheets.find(s => s.rows.some(r => r.some(Boolean))) || sheets[0];
  return { input: only.rows, notes: sheets.length > 1 ? [`Read ${name(only)}. The others (${names(sheets.filter(s => s !== only))}) have no table.`] : [] };
}
async function open(options, file) {
  if (options.sample) return { input: SAMPLES[0].text, notes: [] };
  checkInside(file);
  const read = await readTable(file);
  need(read.sheets || !options.sheet, '--sheet is for Excel files.');
  return read.sheets ? pickSheet(read.sheets, options.sheet, file) : { input: read.input, notes: [] };
}
const FIRST = { DMY: 'day first', MDY: 'month first', YMD: 'year first' };

async function rentroll(options, [file]) {
  need(file || options.sample, 'Add a file, like: lease-ai-agent rentroll inbox/rentrolls/elm-st.csv. Or try --sample.');
  need(!options.province || Object.hasOwn(E.PROVINCES, options.province), `--province has to be one of: ${Object.keys(E.PROVINCES).join(', ')}.`);
  need(!options['date-order'] || Object.hasOwn(FIRST, options['date-order']), '--date-order has to be DMY (day first), MDY (month first) or YMD (year first).');
  need(!options['as-of'] || E.parseDate(options['as-of'], 'MDY') === options['as-of'], '--as-of has to be a real date like 2027-02-01.');
  need(!(options.sample && options.remember), '--remember is for your own files, not the sample.');
  const { input, notes } = await open(options, file);
  const { rows: all, badQuote } = typeof input === 'string' ? E.parseCSV(input) : { rows: input, badQuote: null }, last = options['last-line'];
  need(!last || /^[1-9]\d*$/.test(last), '--last-line has to be a line number, like 40.');
  const rows = last ? all.slice(0, Number(last)) : all;
  need(rows.some(r => r.some(Boolean)), `${file} is empty.`);
  need(!badQuote, `A quote mark on line ${badQuote} is never closed properly, so the rows after it would be lost. Fix that line and try again.`);
  const { header: names, found, second } = E.detectTable(rows);
  need(found, 'Couldn\'t find the row with the column names. Add one at the top of the table, with names like Unit, Tenant, Rent.');
  need(!second, `There is a second table, with its own column names, on line ${second}. Reading both as one would mix up the columns. Ask what it is. To read only the first table, add --last-line ${second - 1}. To read the second, put it in its own file.`);
  const memory = options.sample ? { rules: [], cases: [] } : load('rentroll'), known = memory.cases.find(c => c.id === layoutId(names));
  const province = options.province || (known && known.province) || undefined, order = options['date-order'];
  const opts = { today: today(), aliases: memory.rules, province, overrides: readFixes(options.fix), asOf: options['as-of'], dateOrder: order && { lease_start: order, lease_end: order }, dateHint: known && known.dateOrder };
  const r = E.run(rows, { ...opts, mapping: applyMap(names, known ? known.map : E.run(rows, opts).map, options.map) });
  const loaded = new Set(r.rows.map(o => String(o._line))), stray = Object.keys(opts.overrides).find(k => !loaded.has(k.split(':')[0]));
  need(!stray, `There is no unit on line ${stray && stray.split(':')[0]}.`);
  const dir = newFolder(path.join('output', 'rentrolls'), options.sample ? 'sample' : file);
  writeFiles(r, dir);
  const before = known ? [`Used the column layout you confirmed before${known.dateOrder && !order ? `. Unclear dates were read ${FIRST[known.dateOrder]}, like last time` : ''}.`] : [];
  const text = summary(r, { dir, notes: [...notes, ...before], confirmed: !!known || !!options.remember, givenDate: !!options['as-of'] });
  if (!options.remember) return { code: 0, text };
  // only what the person said is remembered, so a default province is never taken for an answer
  const lesson = caseFrom(r, layoutId(names), { province: province || null, dateOrder: order || (known && known.dateOrder) || null });
  return { code: 0, text: text + await locked('rentroll', () => remember(lesson)) };
}
function remember(lesson) {
  const memory = load('rentroll');
  return `\nRemembered this layout for next time${lesson.province ? `, with ${E.PROVINCES[lesson.province].name} rules` : ''}.\n${learned(learnNow(memory, { ...memory, cases: [...memory.cases.filter(c => c.id !== lesson.id), lesson] }))}`;
}
const learned = r => `Column matching: ${right(r.before)} of ${r.before.length} right before, ${right(r.after)} of ${r.after.length} now.\n${r.kept.length ? r.kept.map(k => `  Learned: "${k.header}" is ${k.field || 'an extra column'}`).join('\n') : '  Nothing new to learn.'}\n`;

// For the onboarding agent: the same reading, with the columns a person confirmed before
async function readRoll(file) {
  const { input } = await open({}, file), { rows, badQuote } = typeof input === 'string' ? E.parseCSV(input) : { rows: input, badQuote: null };
  const { header, found, second } = E.detectTable(rows), memory = load('rentroll'), known = memory.cases.find(c => c.id === layoutId(header));
  need(found && !second && !badQuote, 'This rent roll needs the rentroll command first.');
  return { run: E.run(rows, { today: today(), aliases: memory.rules, province: (known && known.province) || undefined, dateHint: known && known.dateOrder, mapping: known && known.map }), confirmed: !!known };
}

module.exports = { unitName, readRoll, rentroll, improve, learnRentroll: () => ({ code: 0, text: learned(learnNow(load('rentroll'))) }), hidden };
