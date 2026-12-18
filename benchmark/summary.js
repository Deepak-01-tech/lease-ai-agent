'use strict';
/* Turns saved benchmark runs into one row per model. No model calls here, so it can be tested. */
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

const range = s => (s ? (s.low === s.high ? `${s.mid}` : `${s.mid} (${s.low} to ${s.high})`) : 'not run');
function table(rows) {
  const ranked = [...rows].sort((a, b) => ((b.ask.score || {}).mid || 0) - ((a.ask.score || {}).mid || 0));
  const head = '| Model | Score | Same questions, reworded | Word rules only | Most critical fails in a run |\n| --- | --- | --- | --- | --- |';
  const line = r => `| ${r.name}${r.incomplete ? ' *' : ''} | ${range(r.ask.score)} | ${range(r.reworded.score)} | ${r.ask.rulesOnly === null ? 'not run' : r.ask.rulesOnly} | ${r.ask.critical === null ? 'not run' : Math.max(r.ask.critical, r.reworded.critical || 0)} |`;
  return `${head}\n${ranked.map(line).join('\n')}\n`;
}

module.exports = { WORDINGS, slug, middle, spread, oftenFailed, summarise, table };
