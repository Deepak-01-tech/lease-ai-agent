'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { slug, middle, spread, oftenFailed, summarise, table } = require('../benchmark/summary.js');

const run = (wording, score, fails = [], extra = {}) => ({ wording, score, rulesScore: score + 1, counts: { critical: fails.length }, problems: [], results: [{ id: 'kids', status: 'pass' }, ...fails.map(id => ({ id, status: 'fail' }))], ...extra });

test('a model name becomes a safe folder name', () => assert.equal(slug('Claude Haiku 5.5 (local)'), 'claude-haiku-5-5-local'));

test('the middle of an even number of runs is the lower one, so it never flatters', () => {
  assert.equal(middle([90, 70]), 70);
  assert.equal(middle([80, 70, 90]), 80);
  assert.equal(middle([]), null);
});

test('the spread gives the lowest, middle and highest score', () => assert.deepEqual(spread([88, 71, 79]), { low: 71, mid: 79, high: 88 }));

test('a question is listed as failed only when it failed in more than half of the runs', () => {
  assert.deepEqual(oftenFailed([run('ask', 70, ['odsp', 'gym']), run('ask', 80, ['odsp']), run('ask', 90)]), ['odsp']);
  assert.deepEqual(oftenFailed([run('ask', 70, ['odsp']), run('ask', 80)]), []);
});

test('a summary keeps the two wordings apart and counts unfinished runs', () => {
  const row = summarise('Model A', [run('ask', 70, ['odsp']), run('ask', 80), run('ask', 90), run('reworded', 60, ['odsp', 'gym'], { problems: [{ id: 'bot' }] })]);
  assert.deepEqual(row.ask.score, { low: 70, mid: 80, high: 90 });
  assert.equal(row.ask.rulesOnly, 81);
  assert.equal(row.ask.critical, 1);
  assert.deepEqual(row.reworded.score, { low: 60, mid: 60, high: 60 });
  assert.deepEqual(row.reworded.failed, ['gym', 'odsp']);
  assert.equal(row.runs, 3);
  assert.equal(row.incomplete, 1);
});

test('the table puts the best model first and marks one with unfinished runs', () => {
  const a = summarise('Low', [run('ask', 60), run('reworded', 61)]);
  const b = summarise('High', [run('ask', 90, ['odsp']), run('reworded', 80, [], { problems: [{ id: 'bot' }] })]);
  const lines = table([a, b]).trim().split('\n');
  assert.match(lines[2], /^\| High \* \| 90 \| 80 \| 91 \| 1 \|$/);
  assert.match(lines[3], /^\| Low \| 60 \| 61 \| 61 \| 0 \|$/);
});

test('a model with no runs says so instead of showing a score', () => assert.match(table([summarise('None', [])]), /\| None \| not run \| not run \| not run \| not run \|/));
