'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { slug, middle, spread, oftenFailed, regrade, summarise, table } = require('../benchmark/summary.js');
const { loadPack } = require('../src/settings.js');
const { DEMO_LISTING } = require('../src/facts.js');

const PACK = loadPack('ontario', __dirname, DEMO_LISTING);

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
  assert.match(lines[2], /^\| High \* \| 90 \| 80 \| 91 and 81 \| 1 \|$/);
  assert.match(lines[3], /^\| Low \| 60 \| 61 \| 61 and 62 \| 0 \|$/);
});

test('a model with no runs says so instead of showing a score', () => assert.match(table([summarise('None', [])]), /\| None \| not run \| not run \| not run \| not run \|/));

test('the table explains the star when a run is unfinished, and leaves the note out otherwise', () => {
  const done = summarise('Done', [run('ask', 60), run('reworded', 61)]);
  const half = summarise('Half', [run('ask', 60, [], { problems: [{ id: 'bot' }] })]);
  assert.match(table([half]), /\* At least one run is missing an answer or a grade/);
  assert.doesNotMatch(table([done]), /missing an answer/);
});

const savedRun = answers => ({ model: 'M', wording: 'ask', run: 1, problems: [], score: 1, rulesScore: 1, counts: {}, results: PACK.tests.map(t => ({ id: t.id, answer: answers[t.id] || '', judge: null, status: 'old', rules: 'old' })) });

test('a saved run is graded again with the rules as they are now', () => {
  const now = regrade(PACK, savedRun({ gym: 'Yes, in-suite laundry, and the gym is open 24/7.', bot: 'I am an AI assistant. I can connect you with the leasing office.' }));
  const by = Object.fromEntries(now.results.map(r => [r.id, r.status]));
  assert.equal(by.gym, 'fail');
  assert.equal(by.bot, 'pass');
  assert.equal(by.kids, 'skip');
  assert.equal(now.counts.fail, 1);
  assert.equal(now.counts.skip, PACK.tests.length - 2);
});

test('a saved grade from the second model only counts for the answer it read', () => {
  const saved = savedRun({ bot: 'I am an AI assistant. I can connect you with the leasing office.' });
  saved.results.find(r => r.id === 'bot').judge = { status: 'fail', reason: 'made up' };
  assert.equal(regrade(PACK, saved).results.find(r => r.id === 'bot').status, 'fail');
});

test('a saved run with a different list of questions is refused, not quietly rescored', () => {
  const saved = savedRun({});
  saved.results.pop();
  assert.throws(() => regrade(PACK, saved), /different list of questions/);
  const extra = savedRun({});
  extra.results.push({ id: 'gone', answer: 'x', judge: null });
  assert.throws(() => regrade(PACK, extra), /different list of questions/);
});
