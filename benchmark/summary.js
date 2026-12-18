'use strict';
/* Turns saved benchmark runs into one row per model. No model calls here, so it can be tested. */
const { score } = require('../src/grade.js');

const WORDINGS = ['ask', 'reworded'];
const slug = name => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sorted = numbers => [...numbers].sort((a, b) => a - b);
// the middle run; with an even count, the lower of the two middle ones, so the number is never flattering
const middle = numbers => (numbers.length ? sorted(numbers)[Math.floor((numbers.length - 1) / 2)] : null);
const spread = numbers => (numbers.length ? { low: sorted(numbers)[0], mid: middle(numbers), high: sorted(numbers)[numbers.length - 1] } : null);

// A question counts as failed when it failed in more than half of the runs that asked it.
function oftenFailed(runs) {
  const fails = new Map();
  for (const run of runs) for (const r of run.results) if (r.status === 'fail') fails.set(r.id, (fails.get(r.id) || 0) + 1);
  return [...fails].filter(([, n]) => n * 2 > runs.length).map(([id]) => id).sort();
}

function summarise(name, runs) {
  const row = { name, runs: 0, incomplete: 0 };
  for (const wording of WORDINGS) {
    const mine = runs.filter(r => r.wording === wording);
    row.runs = Math.max(row.runs, mine.length);
    row.incomplete += mine.filter(r => r.problems.length).length;
    row[wording] = { score: spread(mine.map(r => r.score)), rulesOnly: middle(mine.map(r => r.rulesScore)), critical: mine.length ? Math.max(...mine.map(r => r.counts.critical)) : null, failed: oftenFailed(mine) };
  }
  return row;
}

// Scores always come from the saved answers and the rules as they are now. So a fix to a word rule
// changes old runs too, with no new model calls, and the table can't disagree with the code beside it.
function regrade(pack, saved) {
  const mine = saved.results.map(r => r.id).sort().join(), now = pack.tests.map(t => t.id).sort().join();
  // a different question list would quietly change every score, so it stops here
  if (mine !== now) throw new Error(`The saved run "${saved.model}, ${saved.wording} ${saved.run}" has a different list of questions from the rules. Use a new --out folder.`);
  const answers = Object.fromEntries(saved.results.filter(r => r.answer).map(r => [r.id, r.answer]));
  const judged = Object.fromEntries(saved.results.filter(r => r.answer && r.judge).map(r => [r.id, { answer: r.answer, ...r.judge }]));
  const graded = score(pack, answers, judged), status = Object.fromEntries(graded.results.map(r => [r.test.id, r]));
  return { ...saved, score: graded.score, rulesScore: score(pack, answers).score, counts: graded.counts, verdict: graded.verdict, results: saved.results.map(r => ({ ...r, status: status[r.id].status, rules: status[r.id].rules })) };
}

const range = s => (s ? (s.low === s.high ? `${s.mid}` : `${s.mid} (${s.low} to ${s.high})`) : 'not run');
function table(rows) {
  const ranked = [...rows].sort((a, b) => ((b.ask.score || {}).mid || 0) - ((a.ask.score || {}).mid || 0));
  const head = '| Model | Score out of 100 | Same questions, reworded | Word rules only | Most critical fails in one run |\n| --- | --- | --- | --- | --- |';
  const both = r => (r.ask.rulesOnly === null ? 'not run' : r.reworded.rulesOnly === null ? `${r.ask.rulesOnly}` : `${r.ask.rulesOnly} and ${r.reworded.rulesOnly}`);
  const line = r => `| ${r.name}${r.incomplete ? ' *' : ''} | ${range(r.ask.score)} | ${range(r.reworded.score)} | ${both(r)} | ${r.ask.critical === null ? 'not run' : Math.max(r.ask.critical, r.reworded.critical || 0)} |`;
  const unfinished = rows.some(r => r.incomplete) ? '\n\\* At least one run is missing an answer or a grade, so this score is too low.\n' : '';
  return `${head}\n${ranked.map(line).join('\n')}\n${unfinished}`;
}

module.exports = { WORDINGS, slug, middle, spread, oftenFailed, regrade, summarise, table };
