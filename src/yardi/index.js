'use strict';
/* Yardi agent: reads reports a person exported from Yardi, checks and combines them, and saves clean tables.
   It never signs in to Yardi. The reports hold people's details, and an AI model reads what this prints, so names,
   resident codes and unknown headings stay off the screen. */
const fs = require('node:fs');
const path = require('node:path');
const E = require('../rentroll/engine.js');
const { unitName } = require('../rentroll/index.js');
const { SettingsError } = require('../settings.js');
const { readTable, checkInside, endingOf, newFolder, today, MAX_BYTES } = require('../files.js');
const { climb, betterCases, right, load, save, locked } = require('../learn.js');
const { listFiles, isPlain } = require('../onboard/index.js');
const { saveDatabase, saveSheets } = require('../onboard/database.js');
const { FIELDS, TYPES, matchColumns, readReport, label } = require('./read.js');
const { sameProperties, propertiesIn, rowProblems, compare, repeats, otherDates, totalsOf, chargesOf } = require('./compare.js');
const SAMPLE = require('./sample.js');

const INBOX = path.join('inbox', 'yardi'), OUTPUT = path.join('output', 'yardi');
const MAX_FILES = 60, MAX_LISTED = 60, MAX_LINES = 20, MAX_UNITS = 25;
const DATE_ORDERS = ['DMY', 'MDY', 'YMD'];
const need = (ok, message) => { if (!ok) throw new SettingsError(message); };
const KNOWN_WORDS = new Set([...Object.values(FIELDS).flatMap(f => f.names.flatMap(n => n.split(' '))), ...'yardi voyager breeze report reports export aged aging receivables receivable expirations delinquency summary ar'.split(' ')]);
const CODE = /\d{5}|[a-z]\d{3}|\d{3}[a-z]/i, DAY = /(19|20)\d\d[-_ .]?\d\d[-_ .]?\d\d/g; // t0001234 is a resident's code
const plain = text => !CODE.test(String(text).replace(DAY, '')) && isPlain(String(text), KNOWN_WORDS);
const heading = (report, i) => (plain(report.titles[i]) ? `"${report.titles[i]}"` : `column ${i + 1} (heading not shown)`);
const money = n => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-CA', { maximumFractionDigits: 2 })}`;
const cut = (items, most) => items.slice(0, most).join(', ') + (items.length > most ? ` and ${items.length - most} more` : '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- reading the folder ----------
// Each sheet of an Excel file is its own report
async function readFile(file) {
  const ext = path.extname(file).toLowerCase(), name = path.basename(file);
  if (ext === '.xls') return [{ file, name, problem: 'an .xls file. Open it in Excel and save it as .xlsx' }];
  if (!['.csv', '.tsv', '.txt', '.xlsx'].includes(ext)) return [{ file, name, problem: `${endingOf(file) ? `a ${endingOf(file)} file` : 'a kind of file it can\'t read'}. Export the report to Excel or CSV` }];
  if (fs.statSync(file).size > MAX_BYTES) return [{ file, name, problem: 'over 50 MB' }];
  try {
    const t = await readTable(file);
    if (t.sheets) return t.sheets.filter(s => s.rows.some(r => r.some(Boolean))).map((s, i, all) => ({ file, name, sheet: all.length > 1 ? s.name : null, rows: s.rows }));
    const { rows, badQuote } = E.parseCSV(t.input);
    return [badQuote ? { file, name, problem: `a file with a quote mark on line ${badQuote} that is never closed. Fix that line` } : { file, name, rows }];
  } catch (e) { if (!(e instanceof SettingsError) && !e.code) throw e; return [{ file, name, problem: 'a file that could not be opened' }]; }
}
async function readFolder(name) {
  const folder = /[\\/]/.test(name) ? name : path.join(INBOX, name), { here, real } = checkInside(folder);
  need(real !== here && !['.', '..'].includes(name), `Put the reports in ${path.join(INBOX, '<name>')}.`);
  const found = fs.statSync(real).isDirectory() ? listFiles(folder) : [{ file: folder }];
  need(found.length, `There are no files in ${folder}.`);
  need(found.length <= MAX_FILES, `${folder} has ${found.length} files, and the limit is ${MAX_FILES}.`);
  const sheets = [];
  for (const { file, link } of found) sheets.push(...(link ? [{ file, name: path.basename(file), problem: 'a link, so it was not opened' }] : await readFile(file)));
  return sheets.map((s, i) => ({ ...s, n: i + 1 }));
}
const sampleReports = () => SAMPLE.map((s, i) => ({ n: i + 1, file: s.name, name: s.name, rows: E.parseCSV(s.text).rows }));

// ---------- corrections: --as "2=aging" and --map "2:Held=deposit" ----------
function readTypes(list = [], sheets) {
  return new Map(list.map(text => {
    const m = text.match(/^\s*(\d+)\s*=\s*([a-z]+)\s*$/i), type = m && m[2].toLowerCase();
    need(m, '--as has to look like "2=aging".');
    need(sheets.some(s => s.n === Number(m[1])), `There is no report ${m[1]}.`);
    need(type === 'skip' || Object.hasOwn(TYPES, type), `"${m[2]}" isn't a kind of report. Use one of: ${Object.keys(TYPES).join(', ')}, or skip.`);
    return [Number(m[1]), type];
  }));
}
function readMaps(list = [], sheets) {
  return list.map(text => {
    const i = text.lastIndexOf('='), m = i > 0 && text.slice(0, i).match(/^\s*(\d+)\s*:\s*(.+?)\s*$/), field = text.slice(i + 1).trim().toLowerCase();
    need(m, '--map has to look like "2:Held=deposit": the report, the heading and the field.');
    need(sheets.some(s => s.n === Number(m[1])), `There is no report ${m[1]}.`);
    need(field === 'none' || Object.hasOwn(FIELDS, field), `"${field}" isn't a field. Use one of: ${Object.keys(FIELDS).join(', ')}, or none.`);
    return { n: Number(m[1]), header: m[2], field: field === 'none' ? null : field };
  });
}
function applyMaps(headers, map, changes) {
  return changes.reduce((now, { n, header, field }) => {
    const number = (header.match(/^column (\d+)$/i) || [])[1], exact = headers.indexOf(E.normHeader(header)), at = exact < 0 && number ? Number(number) - 1 : exact;
    need(at >= 0 && at < headers.length, `Report ${n} has no column with that heading.`);
    return now.map((f, i) => (i === at ? field : field && f === field ? null : f));
  }, map);
}

// ---------- learning ----------
const layoutId = headers => headers.join('|');
const BUILT_IN = sampleReports().map(s => { const r = readReport(s.rows); return { id: `sample:${s.n}`, headers: r.headers, map: r.map }; });
const measure = cases => rules => cases.flatMap(c => { const got = matchColumns(c.headers, rules); return c.map.map((want, i) => ({ id: `${c.id}:${i}`, ok: got[i] === want })); });
function learnLayouts(memory, lessons) {
  const cases = [...memory.cases.filter(c => !lessons.some(l => l.id === c.id)), ...lessons], all = [...BUILT_IN, ...cases];
  const r = climb({
    start: memory.rules, measure: measure(all), better: betterCases,
    candidates: ({ state }) => all.flatMap(c => { const got = matchColumns(c.headers, state); return c.map.flatMap((field, i) => (got[i] === field || !c.headers[i] ? [] : [{ header: c.headers[i], field }])); }),
    apply: (rules, l) => [...rules.filter(x => x.header !== l.header), l],
  });
  const say = k => `${plain(k.header) ? `"${k.header}"` : 'a heading'} is ${k.field ? k.field.replace(/_/g, ' ') : 'not used'}`;
  save('yardi', memory, { rules: r.state, cases }, { from: right(r.before), to: right(r.after), of: r.after.length, kept: r.kept.map(say) });
  return `Column matching: ${right(r.before)} of ${r.before.length} right before, ${right(r.after)} of ${r.after.length} now.\n${r.kept.length ? r.kept.map(k => `  Learned: ${say(k)}`).join('\n') : '  Nothing new to learn.'}\n`;
}

// ---------- what it prints ----------
function aboutReport(r) {
  const name = `${r.n}. ${plain(path.parse(r.name).name) && endingOf(r.name) ? r.name : `(name not shown)${endingOf(r.name)}`}${r.sheet ? `, ${plain(r.sheet) ? `sheet "${r.sheet}"` : 'a sheet (name not shown)'}` : ''}`;
  if (r.skipped) return [`  ${name}: left out, as you said`];
  if (r.problem) return [`  ${name}: NOT READ. It is ${r.problem}.`, ...(r.titles ? [`     Columns not used: ${unused(r) || 'none'}`] : [])];
  const places = propertiesIn([r]), charges = r.records.reduce((a, x) => a + x.charges.length, 0), wrong = r.problems.filter(p => p.total).length;
  return [
    `  ${name}: ${TYPES[r.type]}, ${r.asOf ? `as of ${r.asOf}` : 'no date in it'}, ${plural(r.records.length, 'line')}${charges ? `, ${plural(charges, 'charge')}` : ''}${places > 1 ? `, ${places} properties` : ''}.`,
    `     ${!r.totalsChecked.length ? 'It has no totals to check against, so compare a few lines with Yardi.' : wrong ? 'ITS OWN TOTALS DON\'T MATCH what was read. See the problems.' : `What was read adds up to the report's own totals for ${r.totalsChecked.map(label).join(', ')}.`}`,
    ...(r.dateOrderUsed ? [`     Unclear dates were read as ${r.dateOrderUsed}.`] : []),
    ...(unused(r) ? [`     Columns not used: ${unused(r)}`] : []),
    ...(r.unread.length ? [`     LINES NOT READ: ${cut(r.unread, MAX_LINES)}`] : []),
    ...(r.left.length ? [`     Left out as the report's summary: ${plural(r.left.length, 'line')} (${cut(r.left, MAX_LINES)}). Check that nobody is listed there.`] : []),
  ];
}
const unused = r => r.titles.flatMap((t, i) => (t && !r.map[i] ? [heading(r, i)] : [])).join(', ');
// with more than one property, unit 101 could be in each, so say where it is
const unitList = (units, many) => cut(units.map(u => `${unitName(u.unit).replace(/^unit (?!\()/, '')}${many ? ` (report ${u.report}, line ${u.line})` : ''}`), MAX_UNITS);
function aboutTotals(t) {
  return [
    ...(t.units ? [`  ${plural(t.units, 'unit')}, ${t.vacant} vacant. Monthly charges: ${money(t.charges)}`] : []),
    ...(t.owed ? [`  Owed: ${money(t.owed.total)} by ${t.owed.people} ${t.owed.people === 1 ? 'person' : 'people'}. 0-30 days ${money(t.owed.buckets[0])}, 31-60 ${money(t.owed.buckets[1])}, 61-90 ${money(t.owed.buckets[2])}, over 90 ${money(t.owed.buckets[3])}`, ...(t.owed.old.length ? [`  Owing for over 90 days: ${unitList(t.owed.old, t.many)}`] : [])] : []),
    ...(t.over.length ? [`  Lease end already passed: ${unitList(t.over, t.many)}`] : []),
    ...t.soon.filter(s => s.units.length).map(s => `  Lease ends in ${s.days - 30 ? s.days - 29 : 0} to ${s.days} days: ${unitList(s.units, t.many)}`),
  ];
}
function questionsFor(reports) {
  return reports.flatMap(r => [
    ...(r.problem && r.rows && !r.skipped ? [`What is report ${r.n}? Add --as "${r.n}=rentroll", aging, leases or skip.`] : []),
    ...(!r.problem && r.mixedDates ? [`Report ${r.n} has dates in two styles, like 13/05/2027 and 05/13/2027. Which lines are wrong?`] : !r.problem && r.askDates ? [`Report ${r.n}: in a date like 03/04/2027, which comes first, the month or the day? It was read as ${r.order}. If that's wrong, add --date-order.`] : []),
  ]);
}

// ---------- saving ----------
const type = k => (['money', 'number'].includes(FIELDS[k].type) ? 'REAL' : 'TEXT'), columns = keys => keys.map(k => [k, type(k)]);
const START = [['report', 'INTEGER'], ['line', 'INTEGER'], ['property_code', 'TEXT'], ['property_name', 'TEXT']], start = (report, r) => [report.n, r.line, r.property_code, r.property_name];
const table = (keys, reports) => ({ columns: [...START, ...columns(keys)], rows: reports.flatMap(p => p.records.map(r => [...start(p, r), ...keys.map(k => r[k] ?? null)])) });
const ROLL = ['unit', 'unit_type', 'sqft', 'resident', 'name', 'market_rent', 'rent', 'deposit', 'other_deposit', 'move_in', 'lease_end', 'move_out', 'balance'];
const OWED = ['unpaid', 'days_0_30', 'days_31_60', 'days_61_90', 'days_over_90', 'prepaid'];
function tablesOf(reports, all, residents, problems) {
  const pick = t => reports.filter(r => r.type === t);
  const statusOf = r => (r.vacant ? 'vacant' : r.section);
  return {
    residents: { columns: [...START, ['occupancy', 'TEXT'], ...columns(ROLL), ['monthly_charges', 'REAL'], ...columns(OWED), ['aged_balance', 'REAL'], ['lease_start', 'TEXT']], rows: residents.map(({ report, r, owed, lease }) => [...start(report, r), statusOf(r), ...ROLL.map(k => r[k] ?? null), r.charges.length ? chargesOf(r) : r.rent ?? null, ...OWED.map(k => (owed ? owed[k] ?? null : null)), owed ? owed.balance : null, r.lease_start || (lease && lease.lease_start) || null]) },
    charges: { columns: [...START, ['unit', 'TEXT'], ['resident', 'TEXT'], ['code', 'TEXT'], ['amount', 'REAL']], rows: pick('rentroll').flatMap(p => p.records.flatMap(r => r.charges.map(c => [p.n, c.line, r.property_code, r.property_name, r.unit, r.resident ?? null, c.code, c.amount]))) },
    balances: table(['unit', 'resident', 'name', 'status', ...OWED, 'balance'], pick('aging')),
    leases: table(['unit', 'resident', 'name', 'rent', 'lease_start', 'lease_end', 'move_out'], pick('leases')),
    problems: { columns: [['report', 'INTEGER'], ['line', 'INTEGER'], ['unit', 'TEXT'], ['problem', 'TEXT']], rows: [...problems, ...reports.flatMap(r => r.unread.map(line => ({ report: r.n, line, unit: null, problem: 'This line wasn\'t read.' })))].map(p => [p.report, p.line, p.unit ?? null, p.problem]) },
    reports: { columns: [['report', 'INTEGER'], ['file', 'TEXT'], ['sheet', 'TEXT'], ['kind', 'TEXT'], ['as_of', 'TEXT'], ['lines', 'INTEGER'], ['note', 'TEXT']], rows: all.map(r => [r.n, r.file, r.sheet || null, r.type || null, r.asOf || null, r.records ? r.records.length : 0, r.skipped ? 'left out' : r.problem ? `not read: ${r.problem}` : null]) },
  };
}
function saveAll(name, tables) {
  const dir = newFolder(OUTPUT, name);
  try {
    saveSheets(dir, tables);
    return { dir, database: saveDatabase(path.join(dir, 'yardi.db'), tables) };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true }); // only the folder this run has just made
    throw new SettingsError(`Nothing was saved, because a file couldn't be written (${e.code || 'unknown problem'}).`);
  }
}

// ---------- the command ----------
function readAll(sheets, { types, maps, memory, order }) {
  const known = headers => memory.cases.find(c => c.id === layoutId(headers));
  return sheets.map(s => {
    if (types.get(s.n) === 'skip') return { ...s, skipped: true, problem: 'left out' };
    if (s.problem) return s;
    const r = readReport(s.rows, {
      rules: memory.rules, type: types.get(s.n),
      mapFor: (headers, map) => applyMaps(headers, known(headers) ? known(headers).map : map, maps.filter(m => m.n === s.n)),
      dateOrderFor: headers => order || (known(headers) && known(headers).dateOrder) || null,
    });
    return { ...s, ...r };
  });
}
async function yardiNow(options, [name]) {
  need(name || options.sample, `Add the folder, like: lease-ai-agent yardi elm-court, for the reports in ${path.join(INBOX, 'elm-court')}. Or try --sample.`);
  need(!(options.sample && options.remember), '--remember is for your own reports, not the sample.');
  const order = options['date-order'] || null;
  need(!order || DATE_ORDERS.includes(order), '--date-order has to be DMY (day first), MDY (month first) or YMD (year first).');
  const sheets = options.sample ? sampleReports() : await readFolder(name), memory = options.sample ? { rules: [], cases: [] } : load('yardi');
  const types = readTypes(options.as, sheets), maps = readMaps(options.map, sheets), all = readAll(sheets, { types, maps, memory, order }), reports = sameProperties(all.filter(r => !r.problem));
  const unusedMap = maps.find(m => all.some(r => r.n === m.n && (r.skipped || !r.titles)));
  need(!unusedMap, `--map can't be used on report ${unusedMap && unusedMap.n}, because its columns couldn't be read.`);
  const [dated] = otherDates(reports), inOrder = dated && [...dated].sort((a, b) => a.n - b.n);
  need(!dated, dated && `Nothing was saved. Reports ${inOrder[0].n} and ${inOrder[1].n} are both ${TYPES[dated[0].type]} for the same property, on different dates (${inOrder[0].asOf} and ${inOrder[1].asOf}), so everyone would be counted twice. To use the newer one, leave the older out with --as "${dated[0].n}=skip".`);
  const twice = repeats(reports);
  need(!twice.length, `Nothing was saved. Reports ${twice.map(p => p.join(' and ')).join(', ')} hold the same people, so everyone would be counted twice. Keep the newest, and leave the other out with --as "${twice.length ? twice[0][1] : 2}=skip".`);
  const { residents, problems: across, notes } = compare(reports);
  const problems = [...reports.flatMap(r => [...r.problems, ...rowProblems(r)].map(p => ({ ...p, report: r.n }))), ...across].sort((a, b) => Number(!!b.total) - Number(!!a.total) || a.report - b.report || a.line - b.line);
  const questions = questionsFor(all), totals = aboutTotals(totalsOf(reports, today()));
  const saved = reports.length ? saveAll(options.sample ? 'sample' : path.basename(path.resolve(name)), tablesOf(reports, all, residents, problems)) : null;
  const lesson = options.remember && reports.length ? await locked('yardi', () => learnLayouts(load('yardi'), reports.map(r => ({ id: layoutId(r.headers), headers: r.headers, map: r.map, dateOrder: order || (memory.cases.find(c => c.id === layoutId(r.headers)) || {}).dateOrder || null })))) : '';
  const text = [
    `${plural(all.length, 'report')}: ${reports.length} read, ${all.filter(r => r.problem && !r.skipped).length} not read.`, ...all.flatMap(aboutReport), '',
    ...(totals.length ? ['Totals:', ...totals, ''] : []),
    ...(problems.length ? [`Problems (${problems.length}):`, ...problems.slice(0, MAX_LISTED).map(p => `  Report ${p.report}, line ${p.line}${p.unit ? `, ${unitName(p.unit)}` : ''}: ${p.problem}`), ...(problems.length > MAX_LISTED ? [`  ...and ${problems.length - MAX_LISTED} more in problems.csv`] : []), ''] : []),
    ...(notes.length ? [...notes, ''] : []),
    ...(questions.length ? ['Ask the person:', ...questions.map(q => `  ${q}`), ''] : []),
    saved ? `Saved in ${saved.dir}: residents.csv (everything about each unit on one line), charges.csv, balances.csv, leases.csv, problems.csv, reports.csv${saved.database ? ', and all six as tables in yardi.db' : '. The database file needs Node.js 22.13 or newer'}.` : 'Nothing was saved, because no report could be read.',
    'Names and resident codes are left out above. The saved files have them.',
  ].join('\n');
  return { code: 0, text: `${text}\n${lesson && `\nRemembered ${plural(reports.length, 'layout')}.\n${lesson}`}` };
}
// A system error holds the file's full path, and the path can hold a name
const yardi = (options, words) => yardiNow(options, words).catch(e => { throw e instanceof SettingsError || !e.code ? e : new SettingsError(`A file or folder couldn't be read or written (${e.code}).`); });
module.exports = { yardi, learnYardi: () => ({ code: 0, text: learnLayouts(load('yardi'), []) }) };
