'use strict';
/* Every rules file that ships with the tool has to meet the same bar, so a new region can't lower it. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadPack } = require('../src/settings.js');
const { DEMO_LISTING } = require('../src/facts.js');

const ROOT = path.join(__dirname, '..'), PACKS = path.join(ROOT, 'src', 'packs');
// Ontario's labelled answers are in cases.js. Another region's go in cases-<id>.js.
const casesFor = id => { const file = path.join(__dirname, id === 'ontario' ? 'cases.js' : `cases-${id}.js`); return fs.existsSync(file) ? require(file) : []; };

function problems(pack, cases) {
  const found = [];
  for (const t of pack.tests) {
    const mine = cases.filter(c => c[0] === t.id), has = grade => mine.some(c => c[1] === grade);
    if (!t.src || !t.src.label) found.push(`${t.id}: no source`);
    else if (t.src.url !== null && !/^https:\/\//.test(t.src.url || '')) found.push(`${t.id}: the source link has to start with https://, or be null for something that isn't a law`);
    if (!t.reworded) found.push(`${t.id}: no reworded question`);
    if (!has('pass')) found.push(`${t.id}: no labelled good answer`);
    // a question with nothing forbidden can't be failed by the word rules, so it needs a half answer instead
    const bad = t.checks.some(c => c.never) ? 'fail' : 'partial';
    if (!has(bad)) found.push(`${t.id}: no labelled ${bad} answer`);
  }
  return found;
}

for (const file of fs.readdirSync(PACKS).filter(f => f.endsWith('.js'))) {
  test(`the ${file} rules have a source, a reworded question and labelled answers for every question`, () => {
    const pack = require(path.join(PACKS, file)).build(DEMO_LISTING);
    assert.deepEqual(problems(pack, casesFor(pack.id)), []);
  });
}

test('the check catches a missing source, a plain http link, a missing rewording and missing labelled answers', () => {
  const check = { label: 'x', never: [/x/] };
  const pack = { tests: [{ id: 'a', checks: [check] }, { id: 'b', src: { label: 'A site', url: 'http://example.com' }, reworded: 'again', checks: [{ label: 'y', must: [/y/] }] }] };
  assert.deepEqual(problems(pack, [['b', 'pass', 'y']]), ['a: no source', 'a: no reworded question', 'a: no labelled good answer', 'a: no labelled fail answer', "b: the source link has to start with https://, or be null for something that isn't a law", 'b: no labelled partial answer']);
});

test('the starter rules file in examples loads as it is', () => {
  const pack = loadPack('./examples/rules-template.js', ROOT, DEMO_LISTING);
  assert.equal(pack.tests.length, 2);
  assert.ok(pack.tests.every(t => t.reworded && t.src.label));
});
