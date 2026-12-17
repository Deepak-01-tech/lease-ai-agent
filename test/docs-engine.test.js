/* Run: node --test test/docs-engine.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const { DOCS, EVAL, HELDOUT } = require('../src/docs/sample.js');
const Q = require('../src/docs/qa.js');

const ix = Q.buildIndex(DOCS);
const failures = set => Q.evaluate(ix, set).filter(e => e.outcome === 'wrong' || e.outcome === 'missed').map(e => e.q);

// Questions the search is known to get wrong. Remove one when it's fixed; a new one fails the test.
const KNOWN = {
  tuning: ['How much is in the reserve fund?'],
  heldOut: ['Can I rent my unit out for a weekend?', 'Do I need permission to replace my flooring?', 'What does the corporation’s insurance cover?'],
};

test('the tuning set has no new failures', () => {
  assert.deepEqual(failures(EVAL).filter(q => !KNOWN.tuning.includes(q)), []);
});
test('the held-out set has no new failures', () => {
  assert.deepEqual(failures(HELDOUT).filter(q => !KNOWN.heldOut.includes(q)), []);
});
test('it refuses every question the documents do not answer', () => {
  const traps = [...EVAL, ...HELDOUT].filter(e => e.none);
  assert.equal(traps.length, 10);
  for (const { q } of traps) assert.notEqual(Q.answer(ix, q).status, 'answer', q);
});
test('every quote it gives is on the page it cites', () => {
  let quotes = 0;
  for (const { q } of [...EVAL, ...HELDOUT]) {
    for (const x of Q.answer(ix, q).quotes || []) { quotes++; assert.ok(Q.verifyQuote(ix, x.doc, x.page, x.quote), `${q}: ${x.quote}`); }
  }
  assert.ok(quotes >= 40, `only ${quotes} quotes checked`);
});
test('a changed quote, or the right quote on the wrong page, fails the check', () => {
  const quote = 'A resident may keep no more than two pets in a unit, being ordinary domestic dogs, cats, birds or fish.';
  assert.ok(Q.verifyQuote(ix, 'rules', 1, quote));
  assert.ok(!Q.verifyQuote(ix, 'rules', 1, quote.replace('two', 'three')));
  assert.ok(!Q.verifyQuote(ix, 'rules', 2, quote));
  assert.ok(!Q.verifyQuote(ix, 'nope', 1, quote));
});
test('a document someone adds can be searched and quoted', () => {
  const doc = Q.docFromPages('d1', 'House rules', ['Residents may keep two chickens on the balcony at any time.']);
  const own = Q.buildIndex([doc]);
  const a = Q.answer(own, 'Can I keep chickens?');
  assert.match(a.quotes[0].quote, /two chickens/);
  assert.ok(Q.verifyQuote(own, 'd1', 1, a.quotes[0].quote));
});
