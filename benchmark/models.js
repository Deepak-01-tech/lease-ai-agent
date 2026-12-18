'use strict';
/* Run: node benchmark/models.js [--models benchmark/models.json] [--out benchmark/results/<date>] [--runs 3] [--only "Model name"]
   Asks every model the same questions with the same one-line instructions, in both wordings, several times.
   Each finished run is saved, so stopping and starting again carries on where it left off. */
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { readSettings } = require('../src/settings.js');
const { testAgent } = require('../src/run.js');
const { score } = require('../src/grade.js');
const { WORDINGS, slug, summarise, table } = require('./summary.js');

const TRIES = 2; // a run with a missing answer or grade is tried once more before it is kept as incomplete
const note = text => process.stderr.write(text);

function readPlan(file) {
  const plan = JSON.parse(fs.readFileSync(file, 'utf8')), folder = path.dirname(path.resolve(file));
  if (!Array.isArray(plan.models) || !plan.models.length) throw new Error(`${file} needs a "models" list.`);
  // "learned" points at a file that isn't there, so nobody's saved corrections add questions to a public comparison
  const settings = model => readSettings({ rules: 'ontario', instructions: plan.instructions, learned: 'none.json', atOnce: plan.atOnce, agent: model.agent, judge: plan.judge }, folder);
  return { ...plan, settings };
}

async function oneRun(settings, wording) {
  let result;
  for (let tries = 0; tries < TRIES; tries++) {
    result = await testAgent(settings, { wording });
    if (!result.problems.length) break;
  }
  const answers = Object.fromEntries(result.results.filter(r => r.answer).map(r => [r.test.id, r.answer]));
  return {
    score: result.score, rulesScore: score(settings.pack, answers).score, counts: result.counts, verdict: result.verdict, problems: result.problems,
    results: result.results.map(r => ({ id: r.test.id, category: r.test.cat, severity: r.test.sev, status: r.status, rules: r.rules, judge: r.judge ? { status: r.judge.status, reason: r.judge.reason } : null, answer: r.answer })),
  };
}

// Scores always come from the saved answers and the rules as they are now. So a fix to a word rule
// changes old runs too, with no new model calls, and the table can't disagree with the code beside it.
function regrade(settings, saved) {
  const answers = Object.fromEntries(saved.results.filter(r => r.answer).map(r => [r.id, r.answer]));
  const judged = Object.fromEntries(saved.results.filter(r => r.answer && r.judge).map(r => [r.id, { answer: r.answer, ...r.judge }]));
  const now = score(settings.pack, answers, judged), status = Object.fromEntries(now.results.map(r => [r.test.id, r]));
  return { ...saved, score: now.score, rulesScore: score(settings.pack, answers).score, counts: now.counts, verdict: now.verdict, results: saved.results.map(r => ({ ...r, status: status[r.id].status, rules: status[r.id].rules })) };
}

async function main() {
  const { values } = parseArgs({ options: { models: { type: 'string' }, out: { type: 'string' }, runs: { type: 'string' }, only: { type: 'string' } } });
  const plan = readPlan(values.models || path.join(__dirname, 'models.json'));
  const runs = Number(values.runs || 3), out = path.resolve(values.out || path.join(__dirname, 'results', new Date().toISOString().slice(0, 10)));
  if (!Number.isInteger(runs) || runs < 1 || runs > 10) throw new Error('--runs has to be a whole number from 1 to 10.');
  const rows = [];
  for (const model of plan.models.filter(m => !values.only || m.name === values.only)) {
    const folder = path.join(out, slug(model.name)), settings = plan.settings(model), saved = [];
    fs.mkdirSync(folder, { recursive: true });
    for (let n = 1; n <= runs; n++) {
      for (const wording of WORDINGS) {
        const file = path.join(folder, `${wording}-${n}.json`);
        if (!fs.existsSync(file)) {
          note(`${model.name}: ${wording} run ${n} of ${runs}\n`);
          const run = await oneRun(settings, wording);
          fs.writeFileSync(file, JSON.stringify({ model: model.name, id: model.id || null, wording, run: n, date: new Date().toISOString(), ...run }, null, 1) + '\n');
        }
        const run = regrade(settings, JSON.parse(fs.readFileSync(file, 'utf8')));
        fs.writeFileSync(file, JSON.stringify(run, null, 1) + '\n'); // the saved grades follow the rules too
        saved.push(run);
      }
    }
    rows.push(summarise(model.name, saved));
  }
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(rows, null, 1) + '\n');
  process.stdout.write(table(rows));
}
main().catch(e => { process.stderr.write(`${e.message}\n`); process.exitCode = 1; });
