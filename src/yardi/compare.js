'use strict';
/* Checks each report's rows, then compares the reports with each other. */
const { BUCKETS, same, round2 } = require('./read.js');

const DAY = 864e5, SOON = [30, 60, 90], OLD = 'days_over_90';
const key = v => String(v ?? '').trim().toLowerCase();
const words = v => key(v).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// "Okafor, Ben" and "Ben A Okafor" are one person
const otherName = (a, b) => { const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length); return x.length > 0 && !x.every(w => y.includes(w)); };
const daysFrom = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const sum = (list, k) => round2(list.reduce((a, r) => a + (r[k] || 0), 0));
const chargesOf = r => round2(r.charges.reduce((a, c) => a + c.amount, 0));
const living = r => !r.vacant && r.section === 'current';

function checkAging(r, map) {
  const has = k => map.includes(k), total = round2(BUCKETS.reduce((a, k) => a + (r[k] || 0), 0)), out = [];
  if (BUCKETS.every(has) && has('unpaid') && r.unpaid !== null && !same(total, r.unpaid)) out.push(`The age columns add up to ${Math.abs(round2(total - r.unpaid))} ${total > r.unpaid ? 'more' : 'less'} than the unpaid charges.`);
  const owed = has('unpaid') ? r.unpaid : BUCKETS.every(has) ? total : null, prepaid = r.prepaid || 0;
  // reports show prepayments as 100 or as -100
  if (owed !== null && r.balance !== null && ![owed - prepaid, owed + prepaid].some(v => same(v, r.balance))) out.push('The balance isn\'t the unpaid charges less what was prepaid.');
  return out;
}
function checkRoll(r, map) {
  const out = [], charged = map.includes('charge_code') || map.includes('amount') ? chargesOf(r) : r.rent;
  if (r.vacant && (charged || r.balance)) out.push('Marked vacant, but it has charges or a balance.');
  if (living(r) && !charged && (map.includes('rent') || map.includes('amount'))) out.push('Someone lives here, but there are no monthly charges.');
  if (living(r) && !r.lease_end && map.includes('lease_end')) out.push('There is no lease end date.');
  if (r.lease_end && r.move_in && r.lease_end < r.move_in) out.push('The lease ends before the move-in date.');
  return out;
}
const MIN_AGREE = 2; // lines that have to show the report's usual sign before another line is called wrong
// A report takes prepayments off the balance on every line, or adds them on every line. A line that goes the other way has the wrong sign.
function wrongSigns(report) {
  const has = k => report.map.includes(k);
  if (!has('prepaid') || !has('balance') || !has('unpaid')) return [];
  const way = r => { const off = same(r.unpaid - r.prepaid, r.balance), on = same(r.unpaid + r.prepaid, r.balance); return off === on ? null : off ? 'off' : 'on'; };
  const told = report.records.filter(r => r.prepaid && r.unpaid !== null && r.balance !== null && way(r)), off = told.filter(r => way(r) === 'off'), on = told.filter(r => way(r) === 'on');
  const [most, few, usual] = off.length >= on.length ? [off, on, 'off'] : [on, off, 'on'];
  if (most.length < MIN_AGREE || few.length > most.length / 2) return [];
  return few.map(r => ({ line: r.line, unit: r.unit, problem: `The balance is ${r.balance}, but the other lines ${usual === 'off' ? 'take prepayments off' : 'add prepayments on'}, which gives ${round2(usual === 'off' ? r.unpaid - r.prepaid : r.unpaid + r.prepaid)}. Check the sign.` }));
}
function rowProblems(report) {
  const check = { aging: checkAging, rentroll: checkRoll }[report.type], found = check ? report.records.flatMap(r => check(r, report.map).map(problem => ({ line: r.line, unit: r.unit, problem }))) : [];
  if (report.type !== 'rentroll') return [...found, ...(report.type === 'aging' ? wrongSigns(report) : [])];
  const seen = new Map();
  const twice = report.records.filter(r => living(r) && r.unit).flatMap(r => { const k = `${key(r.property_code)}|${key(r.unit)}`, first = seen.get(k); seen.set(k, first || r.line); return first ? [{ line: r.line, unit: r.unit, problem: `This unit is also on line ${first}.` }] : []; });
  return [...found, ...twice];
}

// One report can say "Elm Court" where another says "elm". A heading like "Elm Court (elm)" shows they are the same.
function sameProperties(reports) {
  const codes = new Map(reports.flatMap(r => r.records.filter(x => x.property_name && x.property_code).map(x => [key(x.property_name), x.property_code])));
  return reports.map(r => ({ ...r, records: r.records.map(x => ({ ...x, property_code: codes.get(key(x.property_code)) || x.property_code })) }));
}
const propertiesIn = reports => new Set(reports.flatMap(r => r.records.map(x => key(x.property_code))).filter(Boolean)).size;
// Two rent rolls that don't name a property are probably two properties, and unit 101 could be in both
const isMany = reports => propertiesIn(reports) > 1 || reports.some((a, i) => reports.slice(i + 1).some(b => a.type === b.type && [...a.records, ...b.records].some(x => !x.property_code)));
// The same person in two reports: by resident code when both have one, else by property, unit and name.
function finder(reports, everything) {
  const many = isMany(everything), add = (map, k, x) => map.set(k, [...(map.get(k) || []), x]), only = list => (list && list.length === 1 ? list[0] : null);
  const place = r => (r.unit && !(many && !r.property_code) ? `${many ? key(r.property_code) : ''}|${key(r.unit)}` : null);
  const rows = reports.flatMap(report => report.records.map(r => ({ r, report }))), byCode = new Map(), byPlace = new Map();
  for (const x of rows) { if (x.r.resident) add(byCode, key(x.r.resident), x); const p = place(x.r); if (p) add(byPlace, p, x); }
  return r => {
    if (r.resident && byCode.size) return only(byCode.get(key(r.resident)));
    const found = only(byPlace.get(place(r))); // two people at one unit could be mixed up
    return found && !otherName(r.name, found.r.name) ? found : null;
  };
}
function compare(reports) {
  const pick = t => reports.filter(r => r.type === t), rolls = pick('rentroll'), agings = pick('aging'), leases = pick('leases');
  const inAging = finder(agings, reports), inLeases = finder(leases, reports), inRoll = finder(rolls, reports), problems = [], notes = [];
  const datesDiffer = rolls.some(a => agings.some(b => a.asOf && b.asOf && a.asOf !== b.asOf));
  if (datesDiffer) notes.push('The rent roll and the aged receivables report have different dates, so their balances weren\'t compared. Export both for the same day.');
  const residents = rolls.flatMap(report => report.records.map(r => {
    const owed = inAging(r), lease = inLeases(r), say = problem => problems.push({ report: report.n, line: r.line, unit: r.unit, problem });
    if (owed && !datesDiffer && r.balance != null && owed.r.balance != null && !same(r.balance, owed.r.balance)) say(`The balance differs from report ${owed.report.n}, line ${owed.r.line}, by ${Math.abs(round2(r.balance - owed.r.balance))}.`);
    if (lease && r.lease_end && lease.r.lease_end && r.lease_end !== lease.r.lease_end) say(`The lease ends ${r.lease_end} here, but ${lease.r.lease_end} in report ${lease.report.n}, line ${lease.r.line}.`);
    return { report, r, owed: owed && owed.r, lease: lease && lease.r };
  }));
  const strangers = rolls.length ? agings.flatMap(a => a.records).filter(r => !inRoll(r)).length : 0;
  if (strangers) notes.push(`${strangers} in the aged receivables report couldn't be matched to the rent roll. They may have moved out, or the two reports name the unit or the property differently.`);
  return { residents, problems, notes };
}
// The same report exported twice would count everyone twice
function repeats(reports) {
  const who = r => new Set(r.records.map(x => `${key(x.property_code)}|${key(x.unit)}|${key(x.resident || x.name)}`));
  return reports.flatMap((a, i) => reports.slice(i + 1).filter(b => b.type === a.type).flatMap(b => {
    const A = who(a), B = who(b), both = [...A].filter(k => B.has(k)).length;
    return both && both >= Math.min(A.size, B.size) / 2 ? [[a.n, b.n]] : [];
  }));
}
// Two dates of the same kind of report for the same property are the same people twice, even when owners changed in between
function otherDates(reports) {
  const places = r => [...new Set(r.records.map(x => key(x.property_code)))].sort().join('|');
  const isWhole = r => r.asOf && r.records.length && r.records.every(x => x.property_code);
  return reports.flatMap((a, i) => reports.slice(i + 1).filter(b => b.type === a.type && isWhole(a) && isWhole(b) && a.asOf !== b.asOf && places(a) === places(b)).map(b => (a.asOf < b.asOf ? [a, b] : [b, a])));
}
function totalsOf(reports, today) {
  const spot = (report, r) => ({ unit: r.unit, report: report.n, line: r.line });
  const rolls = reports.filter(r => r.type === 'rentroll'), agings = reports.filter(r => r.type === 'aging');
  // lease ends come from the rent roll, or from the expiration report when there is no rent roll
  const from = rolls.some(r => r.map.includes('lease_end')) ? rolls : reports.filter(r => r.type === 'leases'), ends = from.flatMap(r => r.records.filter(x => living(x) && x.lease_end).map(x => ({ ...spot(r, x), days: daysFrom(r.asOf || today, x.lease_end) })));
  const units = rolls.flatMap(r => r.records.filter(x => x.section === 'current')), owed = agings.flatMap(r => r.records);
  return {
    units: units.length, vacant: units.filter(r => r.vacant).length, charges: round2(units.reduce((a, r) => a + (r.charges.length ? chargesOf(r) : r.rent || 0), 0)),
    owed: owed.length ? { people: owed.filter(r => r.balance > 0).length, total: round2(owed.filter(r => r.balance > 0).reduce((a, r) => a + r.balance, 0)), buckets: BUCKETS.map(k => sum(owed, k)), old: agings.flatMap(p => p.records.filter(r => r[OLD] > 0).map(r => spot(p, r))) } : null,
    many: isMany(reports), over: ends.filter(e => e.days < 0), soon: SOON.map((d, i) => ({ days: d, units: ends.filter(e => e.days >= 0 && e.days <= d && e.days > (SOON[i - 1] ?? -1)) })),
  };
}
module.exports = { sameProperties, propertiesIn, rowProblems, compare, repeats, otherDates, totalsOf, chargesOf };
