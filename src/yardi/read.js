'use strict';
/* Reads one report exported from Yardi: a rent roll, an aged receivables report or a lease expiration report.
   Yardi doesn't publish its report layouts, and offices change them. So this finds columns by name, adds the rows up
   against the report's own totals, and lists every line it couldn't read. It never drops a line without saying so. */
const { normHeader, parseDate, parseMoney, detectDateOrder } = require('../rentroll/engine.js');

const FIELDS = {
  property: { type: 'text', names: ['property', 'property code', 'property name', 'prop', 'building'] },
  unit: { type: 'text', names: ['unit', 'unit code', 'unit no', 'unit number', 'unit id', 'apt', 'suite'] },
  unit_type: { type: 'text', names: ['unit type', 'floorplan', 'floor plan'] },
  sqft: { type: 'number', names: ['unit sq ft', 'sq ft', 'sqft', 'unit sqft', 'square feet', 'square footage'] },
  resident: { type: 'text', names: ['resident', 'resident code', 'resident id', 'tenant code', 'tenant id', 'customer', 'customer code', 'ownercode', 'owner code', 'owner id'] },
  name: { type: 'text', names: ['name', 'resident name', 'tenant name', 'customer name', 'tenant'] },
  status: { type: 'text', names: ['status', 'resident status', 'tenant status'] },
  market_rent: { type: 'money', names: ['market rent', 'market', 'unit market rent'] },
  rent: { type: 'money', names: ['actual rent', 'rent', 'lease rent', 'current rent', 'monthly rent', 'contract rent'] },
  charge_code: { type: 'text', names: ['charge code', 'charge', 'code'] },
  amount: { type: 'money', names: ['amount', 'charge amount', 'lease charges', 'monthly amount'] },
  deposit: { type: 'money', names: ['resident deposit', 'deposit', 'security deposit', 'deposit on hand', 'deposits held'] },
  other_deposit: { type: 'money', names: ['other deposit', 'other deposits'] },
  move_in: { type: 'date', names: ['move in', 'move in date'] },
  lease_start: { type: 'date', names: ['lease from', 'lease start', 'lease begin', 'lease from date', 'lease start date'] },
  lease_end: { type: 'date', names: ['lease expiration', 'lease to', 'lease end', 'lease expires', 'expiration', 'expiration date', 'lease expiration date', 'lease to date', 'lease end date'] },
  move_out: { type: 'date', names: ['move out', 'move out date'] },
  unpaid: { type: 'money', names: ['total unpaid charges', 'unpaid charges', 'total charges', 'current owed'] },
  days_0_30: { type: 'money', names: ['0 30 days', '0 30', '0 30 owed', '0 to 30 days'] },
  days_31_60: { type: 'money', names: ['31 60 days', '31 60', '31 60 owed', '31 to 60 days'] },
  days_61_90: { type: 'money', names: ['61 90 days', '61 90', '61 90 owed', '61 to 90 days'] },
  days_over_90: { type: 'money', names: ['over 90 days', 'over 90', 'over 90 owed', '90 days', '90', '91 days'] },
  prepaid: { type: 'money', names: ['prepays', 'prepaid', 'prepayments', 'pre payments', 'prepayment', 'prepay', 'less prepayments', 'less prepays', 'less prepaid'] },
  balance: { type: 'money', names: ['balance', 'total owed', 'net balance', 'ending balance', 'balance due', 'total balance'] },
};
const TYPES = { rentroll: 'rent roll', aging: 'aged receivables', leases: 'lease expirations' };
const BUCKETS = ['days_0_30', 'days_31_60', 'days_61_90', 'days_over_90'];
const ofType = type => Object.keys(FIELDS).filter(k => FIELDS[k].type === type);
const MONEY = ofType('money'), DATES = ofType('date');
const MAX_TOP = 40, MAX_SPAN = 3, MIN_KNOWN = 3;
const MAX_AMOUNT = 1e6; // a bigger one in a single row is more likely a phone number than money
const CENT = 0.011;
const round2 = n => Math.round(n * 100) / 100;
const same = (a, b) => Math.abs(a - b) < CENT;
const text = v => String(v ?? '').trim(), key = v => text(v).toLowerCase();
const filled = row => row.flatMap((c, i) => (text(c) ? [i] : []));

// ---------- columns ----------
// rules are the headings a person has taught it: [{header, field}]. A field of null means "leave this one out".
function matchColumns(headers, rules = []) {
  const taught = headers.map(h => rules.find(r => h && r.header === h)), first = taught.map((r, i) => !!r && !!r.field && taught.findIndex(x => x && x.field === r.field) === i);
  const used = new Set(taught.filter((r, i) => first[i]).map(r => r.field));
  return headers.map((h, i) => {
    if (taught[i]) return first[i] ? taught[i].field : null; // one column for each field
    const field = Object.keys(FIELDS).find(k => !used.has(k) && FIELDS[k].names.includes(h));
    if (field) used.add(field);
    return field || null;
  });
}
// The names can be stacked over two or three rows: "Market" above "Rent"
const stack = (rows, at, span) => { const part = rows.slice(at, at + span), width = Math.max(0, ...part.map(r => r.length)); return Array.from({ length: width }, (_, j) => part.map(r => text(r[j])).filter(Boolean).join(' ')); };
function findHeader(rows, rules) {
  let best = null;
  for (let at = 0; at < Math.min(rows.length, MAX_TOP); at++) for (let span = 1; span <= MAX_SPAN && at + span <= rows.length; span++) {
    const titles = stack(rows, at, span), headers = titles.map(normHeader), map = matchColumns(headers, rules), known = map.filter(Boolean).length;
    const fits = known >= MIN_KNOWN && ['unit', 'resident', 'name'].some(k => map.includes(k));
    if (fits && (!best || known > best.known || (known === best.known && span < best.span))) best = { at, span, titles, headers, map, known };
  }
  return best;
}
function typeOf(map, title) {
  const has = k => map.includes(k);
  if (BUCKETS.filter(has).length >= 2) return 'aging';
  if (has('lease_end') && /expir/i.test(title)) return 'leases';
  if (has('unit') && (has('market_rent') || has('deposit') || (has('charge_code') && has('amount')))) return 'rentroll';
  return has('lease_end') ? 'leases' : null;
}

// ---------- lines that aren't a resident ----------
const TOTAL = /^(grand |sub ?)?totals?\b|\btotals?:?$/i, SUMMARY = /^summary\b/i, IGNORE = /^(page \d+( of \d+)?|as of\b.*|month year\b.*|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{4}|user ?id\b.*|\d{1,2}\/\d{1,2}\/\d{4}( \d{1,2}:\d\d.*)?)$/i;
const SECTION = /^(current|future|past|former|previous|notice|vacant|applicants?|evict\w*)\b.*\b(residents?|applicants?|tenants?|vacant)\b/i;
const UNIT = /^((unit|apt|suite|ste)\.? ?)?#?(\d{1,4}-)?[a-z]{0,4}-?\d{1,5}-?[a-z]{0,2}$/i; // a unit number by itself on a line, and not a note
const sectionOf = t => (/^(future|applicant)/i.test(t) ? 'future' : /^(past|former|previous|moved|cancel|denied)/i.test(t) ? 'past' : 'current');
const propertyIn = t => { const m = t.match(/^(.+?)\s*\(([\w.-]{1,20})\)$/); return m && { name: m[1], code: m[2] }; };
const asOfIn = line => (line.match(/\bas (?:of|at)\b(?: date)?\s*[=:]?\s*([\w/.,-]+(?: \d{1,2},? \d{4})?)/i) || [])[1];

// ---------- rows ----------
function readValue(field, cell, order) {
  const raw = text(cell);
  if (!raw) return { value: null };
  if (FIELDS[field].type === 'date') { const value = parseDate(raw, order); return { value, bad: !value && raw !== '-' }; }
  if (FIELDS[field].type === 'text') return { value: raw };
  const n = parseMoney(raw), ok = n !== null && Math.abs(n) < MAX_AMOUNT;
  return { value: ok ? n : null, bad: !ok && raw !== '-' };
}
const label = k => k.replace(/^days_/, '').replace(/_/g, ' ');
function readRecord(row, map, order) {
  const out = {}, bad = [];
  map.forEach((field, i) => { if (!field) return; const r = readValue(field, row[i], order); out[field] = r.value; if (r.bad) bad.push(field); });
  return { out, bad };
}

/* One pass over the lines. Each is a resident, a further charge for the resident above, a total, a heading, or it goes in `unread`. */
function walk(rows, head, map, type, order, top) {
  const col = k => map.indexOf(k), at = (row, k) => (col(k) < 0 ? '' : text(row[col(k)]));
  const records = [], totals = [], unread = [], problems = [], left = [];
  const hasPerson = (row, at0) => (at0 !== col('unit') && UNIT.test(at(row, 'unit'))) || (at0 !== col('resident') && /\d/.test(at(row, 'resident')) && parseMoney(at(row, 'resident')) === null);
  const heading = Array.from({ length: head.span }, (_, k) => rows[head.at + k].map(text).join('|')), before = new Set(rows.slice(0, head.at).map(r => r.map(text).join('|')));
  let property = top.property, section = 'current', current = null, stopped = false;
  const addCharge = (record, row, line) => {
    const r = readValue('amount', col('amount') < 0 ? '' : row[col('amount')], order);
    if (r.bad || r.value === null) { problems.push({ line, unit: record.unit, problem: 'A charge has no amount that can be read.' }); return; }
    record.charges.push({ line, code: at(row, 'charge_code'), amount: r.value });
  };
  for (let i = head.at + head.span; i < rows.length; i++) {
    const row = rows[i], line = i + 1, cells = filled(row);
    if (!cells.length) continue;
    const whole = row.map(text).join('|'), first = text(row[cells[0]]), alone = cells.length === 1;
    if (heading.includes(whole)) { stopped = false; continue; }
    if (before.has(whole) || (alone && IGNORE.test(first))) continue;
    if (alone && SECTION.test(first)) { section = sectionOf(first); current = null; continue; }
    if (alone && propertyIn(first)) { property = propertyIn(first); section = 'current'; current = null; stopped = false; continue; }
    const person = hasPerson(row, cells[0]); // "Total Fitness" with a unit beside it is a tenant, not a total
    if (SUMMARY.test(first) && !person) stopped = true;
    if (stopped) { (person || UNIT.test(at(row, 'unit')) ? unread : left).push(line); continue; }
    const unitTotal = type === 'rentroll' && cells[0] === col('charge_code') && /^totals?$/i.test(first);
    if (unitTotal) {
      const printed = readValue('amount', row[col('amount')], order).value, sum = current && round2(current.charges.reduce((a, c) => a + c.amount, 0));
      if (!current) unread.push(line); else if (printed !== null && !same(printed, sum)) problems.push({ line, unit: current.unit, problem: `The charges add up to a different amount than the total printed for this unit (${round2(sum - printed)} apart).` });
      continue;
    }
    if (TOTAL.test(first) && !person) { totals.push({ line, row, after: records.length, property, section }); current = null; continue; }
    const unit = at(row, 'unit'), who = at(row, 'resident') || at(row, 'name'), isCharge = type === 'rentroll' && !unit && !who && at(row, 'charge_code');
    if (isCharge) { if (current) addCharge(current, row, line); else unread.push(line); continue; }
    // some exports repeat the unit and the person on every charge line
    if (type === 'rentroll' && current && at(row, 'charge_code') && unit && key(unit) === key(current.unit) && key(who) === key(current.resident || current.name)) { addCharge(current, row, line); continue; }
    const isRow = alone ? cells[0] === col('unit') && UNIT.test(first) : type === 'rentroll' || type === 'leases' ? unit || who : (unit || who) && MONEY.some(k => at(row, k));
    if (!isRow) { unread.push(line); continue; }
    const { out, bad } = readRecord(row, map, order);
    const own = out.property ? propertyIn(out.property) || { code: out.property, name: null } : property;
    current = { ...out, line, section: out.status ? sectionOf(out.status) : section, under: section, property_code: own ? own.code : null, property_name: own ? own.name : null, charges: [] };
    records.push(current);
    for (const field of bad) problems.push({ line, unit: current.unit, problem: `The ${label(field)} can't be read, so it was left empty.` });
    if (type === 'rentroll' && at(row, 'charge_code')) addCharge(current, row, line);
  }
  return { records, totals, unread, problems, left };
}

// ---------- the report's own totals ----------
const amountOf = (record, k) => (k === 'amount' ? record.charges.reduce((a, c) => a + c.amount, 0) : record[k] || 0);
function checkTotals(walked, map) {
  const fields = MONEY.filter(k => map.includes(k)), problems = [];
  const checked = new Set();
  let previous = 0;
  for (const t of walked.totals) {
    const printed = fields.map(k => [k, parseMoney(t.row[map.indexOf(k)])]).filter(([, v]) => v !== null), soFar = walked.records.slice(0, t.after);
    // a total can cover the lines since the last one, this property, this section, or everything so far
    const inProperty = t.property ? soFar.filter(r => r.property_code === t.property.code) : soFar, since = soFar.slice(previous);
    if (!since.length && printed.every(([, v]) => v === 0)) continue; // a group with nobody in it
    const all = [since, inProperty, inProperty.filter(r => r.under === t.section), soFar], scopes = all.some(l => l.length) ? all.filter(l => l.length) : [soFar];
    const off = scopes.map(list => printed.map(([k, v]) => [k, round2(list.reduce((a, r) => a + amountOf(r, k), 0) - v)]).filter(([, d]) => !same(d, 0))).reduce((a, b) => (b.length < a.length ? b : a));
    for (const [k] of printed) checked.add(k);
    for (const [k, d] of off) problems.push({ line: t.line, unit: null, total: true, problem: `The total printed for ${label(k)} doesn't match: the lines above add up to ${Math.abs(d)} ${d > 0 ? 'more' : 'less'}.` });
    previous = t.after;
  }
  return { problems, checked: [...checked] };
}

// ---------- one report ----------
// options: rules, type, mapFor(headers, map) and dateOrderFor(headers)
function readReport(rows, { rules = [], type: chosen, mapFor = (h, m) => m, dateOrderFor = () => null } = {}) {
  const head = findHeader(rows, rules);
  if (!head) return { problem: 'a table with no column names this agent knows' };
  const map = mapFor(head.headers, head.map), top = rows.slice(0, head.at).map(r => r.map(text).filter(Boolean).join(' ')).filter(Boolean), title = top.join(' ');
  const type = chosen || typeOf(map, title), base = { headers: head.headers, titles: head.titles, map };
  if (!type) return { ...base, problem: 'not a rent roll, aged receivables or lease expiration report' };
  if (type === 'aging' && map.includes('charge_code')) return { ...base, problem: 'the detail version of aged receivables. Export the summary version, with one line for each resident' };
  const missing = { rentroll: ['unit'], aging: ['balance'], leases: ['lease_end'] }[type].filter(k => !map.includes(k));
  if (missing.length) return { ...base, type, problem: `a ${TYPES[type]} report with no ${missing.map(label).join(' or ')} column` };
  const asOfText = top.map(asOfIn).find(Boolean) || '';
  const dates = detectDateOrder([asOfText, ...rows.slice(head.at + head.span).flatMap(r => DATES.filter(k => map.includes(k)).map(k => text(r[map.indexOf(k)])))]), given = dates.ambiguous || dates.mixed ? dateOrderFor(head.headers) : null, order = given || dates.order; // dates that are clear by themselves are never overruled
  const property = top.map(propertyIn).find(Boolean) || null;
  const walked = walk(rows, head, map, type, order, { property }), totals = checkTotals(walked, map);
  // "Resident" can hold a code (t0001234) or a name. A name has no digits.
  const codes = walked.records.map(r => r.resident).filter(Boolean), isNames = !map.includes('name') && codes.filter(c => /\d/.test(c)).length < codes.length / 2;
  const records = walked.records.map(r => (isNames ? { ...r, name: r.resident, resident: null } : r)).map(r => ({ ...r, vacant: [r.resident, r.name].some(v => /^vacant$/i.test(text(v))) || (type === 'rentroll' && !r.resident && !r.name) }));
  return { ...base, type, order, asOf: parseDate(asOfText, order), records, unread: walked.unread, left: walked.left, totalsChecked: totals.checked, problems: [...walked.problems, ...totals.problems], askDates: (dates.ambiguous && !given) || !!dates.mixed, dateOrderUsed: given, mixedDates: !!dates.mixed };
}

module.exports = { FIELDS, TYPES, BUCKETS, MONEY, matchColumns, findHeader, readReport, same, round2, label };
