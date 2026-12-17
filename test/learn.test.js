'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli } = require('./helpers.js');
const { climb, betterCases, load, save, undo } = require('../src/learn.js');

test('the loop builds each round on the last, and stops when nothing helps', () => {
  const r = climb({ start: 0, candidates: () => [1, 2, 5], apply: (s, c) => s + c, measure: s => Math.abs(12 - s), better: (a, b) => a < b });
  assert.deepEqual([r.state, r.kept, r.before, r.after], [12, [5, 5, 2], 12, 0]);
});
test('a change that fixes two cases but breaks one that was right is refused', () => {
  const rows = (...ok) => ok.map((x, id) => ({ id, ok: x }));
  assert.equal(betterCases(rows(false, true, true), rows(true, false, false)), false);
  assert.equal(betterCases(rows(true, true, false), rows(true, false, false)), true);
  assert.equal(betterCases(rows(true, false), rows(true, false)), false);
});
test('undo takes back the last change, with the corrections behind it', t => {
  const here = process.cwd();
  process.chdir(folder(t)); t.after(() => process.chdir(here));
  save('x', load('x'), { rules: ['a'], cases: [{ id: 1 }] }, {});
  save('x', load('x'), { rules: ['a', 'b'], cases: [{ id: 1 }, { id: 2 }] }, {});
  const back = undo('x');
  assert.deepEqual([back.rules, back.cases], [['a'], [{ id: 1 }]]);
  assert.equal(undo('x'), null);
});
test('a damaged memory file is named, never repeated or overwritten', async t => {
  for (const text of ['{"rules":{}}', '{"cases":[null]}', 'null', 'Jane Doe, 416 555 0100']) {
    const dir = folder(t); fs.mkdirSync(path.join(dir, 'learned')); fs.writeFileSync(path.join(dir, 'learned/rentroll.json'), text);
    const r = await cli(dir, ['rentroll', 'a.csv']), l = await cli(dir, ['learn', 'rentroll']);
    assert.equal(l.code, 2, text); assert.match(l.err, /rentroll\.json/); assert.doesNotMatch(l.err + r.err, /Jane|416/);
    assert.equal(fs.readFileSync(path.join(dir, 'learned/rentroll.json'), 'utf8'), text);
  }
});
test('learn: shows progress for every agent and refuses unknown ones', async t => {
  const dir = folder(t), r = await cli(dir, ['learn']);
  for (const a of ['rentroll', 'docs', 'replies', 'tracker', 'onboard', 'yardi']) assert.ok(r.out.includes(a));
  assert.equal((await cli(dir, ['learn', 'nope'])).code, 2);
  assert.match((await cli(dir, ['learn', 'docs', '--undo'])).out, /no change to undo/);
  assert.equal((await cli(dir, ['learn', 'tracker', '--undo'])).code, 2);
});
