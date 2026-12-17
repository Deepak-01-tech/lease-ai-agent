'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli } = require('./helpers.js');

test('the commands Claude runs without asking stay out of rent rolls and other folders', async t => {
  const dir = folder(t), outside = folder(t, { 'secret.txt': 'Jane Doe, 416 555 0100', 'l.json': 'Jane Doe' });
  for (const d of ['inbox/rentrolls', 'output/rentrolls/a-1']) { fs.mkdirSync(path.join(dir, d), { recursive: true }); fs.writeFileSync(path.join(dir, d, 'roll.txt'), 'Jane Doe, 416 555 0100'); }
  fs.symlinkSync(path.join(dir, 'inbox/rentrolls'), path.join(dir, 'link'));
  for (const args of [
    ['docs', '--in', 'inbox/rentrolls', 'Jane'],
    ['docs', '--in', 'inbox/RentRolls', 'Jane'],
    ['docs', '--in', 'output/rentrolls/a-1', 'Jane'],
    ['docs', '--in', 'link', 'Jane'],
    ['docs', '--in', outside, 'Jane'],
    ['docs', '--in', '..', 'Jane'],
    ['quotes', 'inbox/rentrolls/roll.txt'],
    ['learn', 'docs', path.join(outside, 'l.json')],
    ['reply-check', 'inbox/rentrolls/roll.txt'],
    ['learn', 'replies', 'inbox/rentrolls/roll.txt'],
    ['topics', '--settings', 'inbox/rentrolls/roll.txt'],
  ]) {
    const r = await cli(dir, args);
    assert.equal(r.code, 2, args.join(' ') + r.out);
    assert.doesNotMatch(r.out + r.err, /Jane Doe|416/);
  }
});
