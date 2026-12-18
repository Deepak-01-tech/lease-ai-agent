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
const { WORDINGS, slug, regrade, summarise, table } = require('./summary.js');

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

// Written to a temporary file first, so stopping halfway never leaves a broken file behind.
function save(file, run) {
  fs.writeFileSync(`${file}.part`, JSON.stringify(run, null, 1) + '\n');
  fs.renameSync(`${file}.part`, file);
}
const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function main() {
  const { values } = parseArgs({ options: { models: { type: 'string' }, out: { type: 'string' }, runs: { type: 'string' }, only: { type: 'string' } } });
  const plan = readPlan(values.models || path.join(__dirname, 'models.json'));
  const runs = Number(values.runs || 3), out = path.resolve(values.out || path.join(__dirname, 'results', today()));
  if (!Number.isInteger(runs) || runs < 1 || runs > 10) throw new Error('--runs has to be a whole number from 1 to 10.');
  if (values.only && !plan.models.some(m => m.name === values.only)) throw new Error(`There is no model called "${values.only}". The names are: ${plan.models.map(m => m.name).join(', ')}.`);
  const rows = [];
  for (const model of plan.models) {
    // --only asks one model. The others still go in the table, from what is already saved.
    const asking = !values.only || model.name === values.only;
    const folder = path.join(out, slug(model.name)), settings = plan.settings(model), saved = [];
    if (asking) fs.mkdirSync(folder, { recursive: true });
    for (let n = 1; n <= runs; n++) {
      for (const wording of WORDINGS) {
        const file = path.join(folder, `${wording}-${n}.json`);
        let run = read(file);
        // a run that is missing, damaged, or short of an answer or a grade is asked again
        if (asking && (!run || run.problems.length)) {
          note(`${model.name}: ${wording} run ${n} of ${runs}\n`);
          run = { model: model.name, id: model.id || null, wording, run: n, date: new Date().toISOString(), ...await oneRun(settings, wording) };
        }
        if (!run) continue;
        run = regrade(settings.pack, run);
        save(file, run); // the saved grades follow the rules too
        saved.push(run);
      }
    }
    if (saved.length) rows.push(summarise(model.name, saved));
  }
  save(path.join(out, 'summary.json'), rows);
  process.stdout.write(table(rows));
}
main().catch(e => { process.stderr.write(`${e.message}\n`); process.exitCode = 1; });
