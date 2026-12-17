'use strict';
/* Pulls dates and amounts out of a customer's documents, each with its page and the words around it. */
const E = require('../rentroll/engine.js');

const DATE = '(\\d{4}-\\d{1,2}-\\d{1,2}|[A-Z][A-Za-z]{2,8}\\.? \\d{1,2}(?:st|nd|rd|th|ST|ND|RD|TH)?,? ?\\d{4}|\\d{1,2}(?:st|nd|rd|th|ST|ND|RD|TH)? (?:day of )?[A-Z][A-Za-z]{2,8},? \\d{4}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4})';
const MONEY = '(\\$\\s?\\d[\\d,]*(?:\\.\\d\\d)?)';
const date = words => new RegExp(`(?:${words})[^\\d$]{0,40}?${DATE}`, 'g'), money = words => new RegExp(`(?:${words})[^\\d$]{0,60}?${MONEY}`, 'g');
// any case for the label, but the month keeps its capital
const any = s => s.replace(/[a-z]/g, c => `[${c}${c.toUpperCase()}]`);
const FACTS = {
  lease: [['Rent', 'money', money(any('monthly rent|rent of|rent is|total rent|base rent|rent payable'))], ['Deposit', 'money', money(any('security deposit|rent deposit|deposit of'))], ['Lease start', 'date', date(any('commencing|commences|start date|starts on|starting|begins on|beginning'))], ['Lease end', 'date', date(any('ending|ends on|end date|expires|expiring|expiry date'))]],
  insurance: [['Policy end', 'date', new RegExp(`(?:(?:${any('expiry date|expiration date|expires|expiry')})[^\\d$]{0,30}?${DATE}|(?:${any('policy period|policy term')})[^$]{0,60}?${any(' to ')}[^\\d$]{0,12}${DATE})`, 'g')], ['Water damage deductible', 'money', money(any('water damage|water escape|sewer backup'))], ['Insured value', 'money', money(any('all property|replacement cost|building limit|total insured value'))]],
  contract: [['Contract start', 'date', date(any('commencing|commences|effective date|effective|start date'))], ['Contract end', 'date', date(any('ending|expires|end date|expiry date|terminates on'))], ['Price', 'money', money(any('per month|monthly fee|monthly charge|total price|contract price|fee of'))]],
  reserve: [['Reserve balance', 'money', money(any('reserve fund balance|opening balance|current balance|contingency reserve fund'))]],
  financials: [['Period end', 'date', date(any('period ending|period ended|month ended|year ended|year ending|as at|as of'))], ['Reserve balance', 'money', money(any('reserve fund|contingency reserve'))]],
  budget: [['Year end', 'date', date(any('year ending|fiscal year ending|period ending'))], ['Total expenses', 'money', money(any('total operating expenses|total expenses'))]],
  // minutes are full of other dates, so only the first page counts: "held on" or a weekday first, then any date
  minutes: [['Meeting date', 'date', new RegExp(`(?:${any('held on|held|meeting date|date of meeting|date:|monday|tuesday|wednesday|thursday|friday|saturday|sunday')})[^\\d$]{0,25}?${DATE}`, 'g'), new RegExp(DATE, 'g')]],
};
const AROUND = 60, MOST = 3;

// A date like 03/04/2027 is kept as written, because it can be read two ways.
function readValue(kind, text) {
  if (kind === 'money') { const n = E.parseMoney(text); return n === null ? null : { value: String(n), clear: true }; }
  const tidy = text.replace(/(\d)(st|nd|rd|th)\b/i, '$1').replace(/,(?=\d{4})/, ', ').replace(/ day of /, ' '), slash = tidy.match(/^(\d{1,2})[/.](\d{1,2})[/.]\d{4}$/);
  const iso = E.parseDate(tidy, slash && +slash[1] > 12 ? 'DMY' : 'MDY');
  return iso && { value: slash && +slash[1] <= 12 && +slash[2] <= 12 && slash[1] !== slash[2] ? text : iso, clear: !slash || +slash[1] > 12 || +slash[2] > 12 || slash[1] === slash[2] };
}
function factsFrom(category, pages) {
  return (FACTS[category] || []).flatMap(([label, kind, re, otherwise]) => {
    const search = (list, by) => list.flatMap((page, i) => {
      const text = page.replace(/\s+/g, ' ');
      return [...text.matchAll(by)].map(m => ({ read: readValue(kind, m.slice(1).find(Boolean)), page: i + 1, words: text.slice(Math.max(0, m.index - AROUND), m.index + m[0].length + AROUND).trim() }));
    }).filter(f => f.read);
    const first = pages.slice(0, 1), likely = otherwise && search(first, re), found = !otherwise ? search(pages, re) : (likely.length ? likely : search(first, otherwise)).slice(0, 1);
    // the end date that counts is the latest one, and an unclear one could be later still
    const later = (a, b) => Number(a.read.clear) - Number(b.read.clear) || b.read.value.localeCompare(a.read.value);
    const all = [...new Map(found.map(f => [f.read.value, f])).values()], different = (/ end$/.test(label) ? [...all].sort(later) : all).slice(0, MOST);
    return different.map(f => ({ label, kind, value: f.read.value, page: f.page, words: f.words, check: !f.read.clear ? 'could be day first or month first' : different.length > 1 ? 'the file gives more than one' : '' }));
  });
}
module.exports = { factsFrom };
