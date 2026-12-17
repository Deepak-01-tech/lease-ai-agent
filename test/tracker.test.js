'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli, read } = require('./helpers.js');
const { learnKind } = require('../src/tracker.js');

test('tracker: adds, shows late work first, and finishes', async t => {
  const dir = folder(t), run = (...a) => cli(dir, ['tracker', ...a]);
  assert.match((await run('add', 'Fix the tap', '--kind', 'repair', '--unit', '204', '--today', '2027-01-01')).out, /#1, due 2027-01-08/);
  await run('add', 'Renew the lease', '--kind', 'renewal', '--due', '2027-01-03', '--today', '2027-01-01');
  assert.match((await run('--today', '2027-01-05')).out, /2 open.*\n.*#2 LATE by 2 days.*\n.*#1 due/);
  assert.match((await run('done', '1', '--today', '2027-01-04')).out, /after 3 days/);
  for (const args of [['done', '1'], ['done', '9'], ['add'], ['add', 'x', '--due', '2027-02-30'], ['fly']]) assert.equal((await run(...args)).code, 2, args.join(' '));
});
test('tracker: learns how long a kind of job takes, only when that would have been closer', () => {
  const jobs = days => days.map((d, i) => ({ id: i + 1, kind: 'repair', opened: '2027-01-01', closed: new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10) }));
  const slow = learnKind(jobs([20, 21, 22, 23, 24]), 'repair');
  assert.ok(slow.state && slow.after < slow.before);
  assert.equal(learnKind(jobs([7, 7, 7, 7]), 'repair').state, null);
  assert.equal(learnKind(jobs([20, 21, 22]), 'repair'), null);
});
test('tracker: words without quotes are kept, and odd kinds are only names', async t => {
  const dir = folder(t), run = (...a) => cli(dir, ['tracker', ...a]);
  await run('add', 'fix', 'the', 'kitchen', 'tap', '--kind', 'constructor', '--unit', '204');
  assert.match((await run()).out, /constructor: fix the kitchen tap \(unit 204\)/);
  assert.match((await run('add', 'x', '--kind', 'constructor')).out, /the starting guess/);
});
test('tracker: two people adding at once both get saved', async t => {
  const dir = folder(t);
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => cli(dir, ['tracker', 'add', `job ${i}`])));
  assert.deepEqual(all.map(r => r.code), Array(8).fill(0));
  assert.deepEqual(JSON.parse(read(dir, 'data/tracker.json')).items.map(i => i.id), [1, 2, 3, 4, 5, 6, 7, 8]);
});
test('tracker: today is the date where the office is', async t => {
  const dir = folder(t), zone = 'Pacific/Kiritimati', want = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
  await cli(dir, ['tracker', 'add', 'x'], { TZ: zone });
  assert.equal(JSON.parse(read(dir, 'data/tracker.json')).items[0].opened, want);
});
test('tracker: a damaged list is refused and left alone', async t => {
  for (const text of ['null', '{"items":[null]}', '{"items":[{"id":"a","what":"x","kind":"y","opened":"2027-01-01","due":"2027-01-02"}]}']) {
    const dir = folder(t); fs.mkdirSync(path.join(dir, 'data')); fs.writeFileSync(path.join(dir, 'data/tracker.json'), text);
    const r = await cli(dir, ['tracker', 'add', 'x']);
    assert.equal(r.code, 2); assert.match(r.err, /damaged/); assert.equal(read(dir, 'data/tracker.json'), text);
  }
});
test('tracker: a removed item is gone, teaches nothing, and its number isn’t used again', async t => {
  const dir = folder(t), run = (...a) => cli(dir, ['tracker', ...a]);
  for (let i = 0; i < 5; i++) await run('add', `practice ${i}`, '--kind', 'repair', '--today', '2027-01-01');
  for (const id of ['1', '2', '3', '4']) await run('done', id, '--today', '2027-01-30');
  assert.equal((await run('remove', '1', '99')).code, 2);
  assert.match((await run()).out, /1 open, 4 finished/);
  assert.match((await run('remove', '1', '#2', '3', '5', '1')).out, /Removed #1, #2, #3, #5/);
  assert.match((await run()).out, /Nothing open\. 1 finished/);
  assert.equal((await run('done', '5')).code, 2);
  assert.match((await cli(dir, ['learn', 'tracker'])).out, /Nothing to learn yet/);
  assert.match((await run('add', 'new')).out, /#6/);
  assert.equal((await run('remove')).code, 2);
});
