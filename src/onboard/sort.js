'use strict';
/* Decides what kind of file each one is, from its name, its headings and its first pages. */
const E = require('../rentroll/engine.js');

// [phrase, weight]. A heavy phrase nearly settles it. A light one only helps.
const CATEGORIES = {
  rentroll: { label: 'Rent roll', words: [['rent roll', 5], ['tenant roll', 4], ['tenancy schedule', 5], ['unit availability', 2]] },
  lease: { label: 'Lease', words: [['residential tenancy agreement', 5], ['lease agreement', 5], ['tenancy agreement', 5], ['standard form of lease', 5], ['rental agreement', 4], ['offer to lease', 4], ['lease renewal', 4], ['the landlord and tenant agree', 3], ['landlord', 1], ['lease', 1]] },
  bylaws: { label: 'Bylaws and rules', words: [['bylaws', 4], ['bylaw', 3], ['by-laws', 4], ['by-law', 3], ['rules and regulations', 5], ['house rules', 5], ['rules', 2], ['an owner, tenant, occupant or visitor must not', 4], ['common property', 1], ['standard bylaws', 3]] },
  declaration: { label: 'Declaration or plan', words: [['declaration', 3], ['condominium act', 1], ['strata plan', 1], ['schedule of unit entitlement', 4], ['common interests', 2], ['registered plan', 2]] },
  insurance: { label: 'Insurance', words: [['certificate of insurance', 6], ['summary of coverages', 6], ['insurance', 2], ['policy period', 4], ['policy number', 3], ['deductible', 2], ['named insured', 4], ['insurer', 2], ['coverage', 1]] },
  budget: { label: 'Budget', words: [['budget', 4], ['proposed budget', 5], ['operating budget', 5], ['approved budget', 5], ['fee schedule', 4]] },
  financials: { label: 'Financial statements', words: [['financial statement', 5], ['financial statements', 5], ['balance sheet', 5], ['income statement', 5], ['statement of financial position', 6], ['statement of operations', 4], ['general ledger', 5], ['bank reconciliation', 5], ['bank statement', 5], ['aged receivables', 5], ['arrears', 3], ['accounts payable', 2], ['trial balance', 5]] },
  reserve: { label: 'Reserve study', words: [['depreciation report', 6], ['reserve fund study', 6], ['reserve study', 6], ['capital plan', 3], ['contingency reserve fund', 1], ['component inventory', 3], ['reserve fund analysis', 5], ['future funding of the reserve fund', 5]] },
  minutes: { label: 'Meeting minutes and notices', words: [['minutes', 4], ['council meeting', 4], ['annual general meeting', 4], ['special general meeting', 4], ['board meeting', 4], ['notice of meeting', 5], ['agm', 3], ['sgm', 3], ['called to order', 5], ['quorum', 2], ['proxy', 3], ['agenda', 3]] },
  contract: { label: 'Vendor contract', words: [['service agreement', 5], ['maintenance agreement', 5], ['management agreement', 5], ['service contract', 5], ['contractor', 2], ['scope of work', 3], ['snow removal', 2], ['landscaping', 2], ['elevator maintenance', 3], ['contract', 2], ['quotation', 3], ['quote', 3], ['estimate', 3], ['bid', 2], ['proposal', 2], ['letter of engagement', 4]] },
  inspection: { label: 'Inspection or engineering', words: [['inspection report', 5], ['inspection', 2], ['fire safety plan', 5], ['building condition', 5], ['engineering report', 5], ['technical safety', 3], ['deficiencies', 2], ['warranty', 2], ['envelope', 2]] },
  invoice: { label: 'Invoice', words: [['invoice', 5], ['amount due', 3], ['bill to', 3], ['remittance', 3], ['purchase order', 4], ['utility bill', 4], ['account number', 1]] },
  contacts: { label: 'Owner or contact list', words: [['owner list', 5], ['contact list', 5], ['owners list', 5], ['emergency contact', 3], ['resident list', 5], ['strata roll', 5], ['vendor list', 5]] },
  form: { label: 'Form or letter', words: [['application form', 4], ['form b', 4], ['form f', 4], ['information certificate', 5], ['status certificate', 6], ['dear', 1], ['request form', 4], ['information form', 4], ['move-in', 1], ['registration form', 4], ['disclosure form', 6], ['service request', 6], ['permission to renovate', 6], ['complaint', 3]] },
};
const NEEDED = ['rentroll', 'lease', 'bylaws', 'insurance', 'financials', 'budget', 'reserve', 'minutes', 'contract', 'contacts'];
const NAME = 3, TITLE = 2, BODY = 1, MOST_HITS = 3, TITLE_LENGTH = 500, BODY_LENGTH = 12000;
const SURE = 8, LEAD = 1.3;

const flat = s => ` ${String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
const hits = (text, phrase) => text.split(` ${phrase} `).length - 1;
// learned: [{category, words}]
const phrasesOf = learned => Object.entries(CATEGORIES).flatMap(([category, c]) => [...c.words, ...learned.filter(l => l.category === category).map(l => [l.words, 6])].map(([words, weight]) => ({ category, words, flat: flat(words).trim(), weight })));

// What the sorting looks at. The columns of a table say more than its words.
function viewOf({ name, pages = [], rows = null }) {
  const body = rows ? rows.slice(0, 40).map(r => r.join(' ')).join(' ') : pages.slice(0, 3).join(' ');
  return { name: flat(name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2')), title: flat(body.slice(0, TITLE_LENGTH)), body: flat(body.slice(0, BODY_LENGTH)), table: rows ? tableKind(rows) : null };
}
function tableKind(rows) {
  if (!rows.length) return null;
  const { found, header, data } = E.detectTable(rows);
  if (!found || !data.length) return null;
  const { map } = E.run(rows), has = k => map.includes(k);
  if (header.length > 2 && has('unit') && has('rent') && (has('tenant') || has('lease_end') || has('status'))) return 'rentroll';
  return (has('email') || has('phone')) && !has('rent') ? 'contacts' : null;
}
function sortFile(view, learned = []) {
  const scores = new Map(), why = new Map();
  const add = (category, points, words) => { scores.set(category, (scores.get(category) || 0) + points); why.set(category, [...(why.get(category) || []), { words, points }]); };
  if (view.table) add(view.table, 20, 'its columns');
  for (const p of phrasesOf(learned)) {
    const points = p.weight * (NAME * Math.min(1, hits(view.name, p.flat)) + TITLE * Math.min(1, hits(view.title, p.flat)) + BODY * Math.min(MOST_HITS, hits(view.body, p.flat)) / MOST_HITS);
    if (points) add(p.category, points, p.words);
  }
  const ranked = [...scores].sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { category: null, sure: false, why: null };
  const [[category, best], second] = ranked;
  return { category, sure: best >= SURE && (!second || best >= second[1] * LEAD), why: why.get(category).sort((a, b) => b.points - a.points)[0].words };
}

module.exports = { CATEGORIES, NEEDED, viewOf, sortFile, flat };
