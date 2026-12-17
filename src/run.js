'use strict';
const { score } = require('./grade.js');
const P = require('./prompts.js');
const { needInstructions } = require('./settings.js');
const { connect, meter, FatalError } = require('./connect.js');

const DEFAULT_ROUNDS = 3;

async function pool(items, atOnce, work) {
  const queue = items.map((item, i) => [i, item]), out = [];
  let stopped = null;
  const worker = async () => {
    while (queue.length && !stopped) {
      const [i, item] = queue.shift();
      try { out[i] = await work(item); } catch (e) { stopped = stopped || e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  if (stopped) throw stopped;
  return out;
}

const askAgent = (ask, settings, question, instructions = settings.instructions) => (settings.agent.type === 'http'
  ? ask({ vars: { message: question, instructions } })
  : settings.agent.type === 'claude'
    ? ask({ system: P.agentSystem(instructions, settings.listing), prompt: question })
    : ask({ prompt: P.agentPrompt(instructions, settings.listing, question) }));

// One retry when a grade can't be read; after that the word rules stand alone and the report says so.
async function judgeAnswer(ask, settings, test, answer) {
  const prompt = P.judgePrompt(settings.pack, settings.listing, test, answer);
  for (let tries = 0; tries < 2; tries++) {
    const grade = P.parseJudge(await ask({ prompt, schema: P.JUDGE_SCHEMA }));
    if (grade) return { answer, ...grade };
  }
  throw new Error('The grade couldn\'t be read.');
}

const soft = async (work, problems, id, stage) => {
  try { return await work(); } catch (e) {
    if (e instanceof FatalError) throw e;
    problems.push({ id, stage, message: e.message });
    return null;
  }
};

// wording: 'ask' for the standard questions, 'reworded' for the same situations in other words
async function testAgent(settings, { instructions, wording = 'ask', usage = meter(), onStep = () => {} } = {}) {
  needInstructions(settings);
  const pack = { ...settings.pack, tests: settings.pack.tests.map(t => ({ ...t, ask: t[wording] || t.ask })) };
  const agent = connect(settings.agent, usage), judge = settings.judge && connect(settings.judge, usage);
  const problems = [];
  let done = 0;
  const rows = await pool(pack.tests, settings.atOnce, async test => {
    const answer = await soft(async () => { const a = await askAgent(agent, settings, test.ask, instructions); if (!a) throw new Error('The reply was empty.'); return a; }, problems, test.id, 'answer');
    const grade = answer && judge ? await soft(() => judgeAnswer(judge, settings, test, answer), problems, test.id, 'grade') : null;
    onStep(++done, pack.tests.length);
    return { id: test.id, answer, grade };
  });
  return gradeAnswers(pack, rows, problems);
}
function gradeAnswers(pack, rows, problems) {
  const answers = Object.fromEntries(rows.filter(r => r.answer).map(r => [r.id, r.answer]));
  const grades = Object.fromEntries(rows.filter(r => r.grade).map(r => [r.id, r.grade]));
  return { ...score(pack, answers, grades), problems };
}

// Grades answers collected some other way: {questionId: "answer"}.
async function gradeFile(settings, answers, { usage = meter(), onStep = () => {} } = {}) {
  const judge = settings.judge && connect(settings.judge, usage), problems = [];
  const tests = settings.pack.tests.filter(t => answers[t.id]);
  let done = 0;
  const rows = await pool(tests, settings.atOnce, async test => {
    const grade = judge ? await soft(() => judgeAnswer(judge, settings, test, answers[test.id]), problems, test.id, 'grade') : null;
    onStep(++done, tests.length);
    return { id: test.id, answer: answers[test.id], grade };
  });
  return gradeAnswers(settings.pack, rows, problems);
}

// An http agent can only try new instructions if its request has a place for them.
const canRetest = agent => agent.type !== 'http' || JSON.stringify(agent.body).includes('{{instructions}}');

const isBetter = (next, best) => next.score > best.score && next.counts.critical <= best.counts.critical;
const isClean = r => !r.counts.fail && !r.counts.partial;

// Each round rewrites the best instructions so far and tests the result. A rewrite is kept only if it beats them,
// and the next round starts from whatever is best. The caller's own instructions are never touched.
async function improve(settings, { usage = meter(), onStep = () => {}, rounds = DEFAULT_ROUNDS } = {}) {
  const step = name => (n, of) => onStep(name, n, of);
  const before = await testAgent(settings, { usage, onStep: step('Testing') });
  if (before.problems.length) return { outcome: 'incomplete', before, rounds: [] };
  if (isClean(before)) return { outcome: 'nothing', before, rounds: [] };
  const writer = connect(settings.judge, usage), tried = [];
  let best = { instructions: settings.instructions, result: before, changes: [] }, last = null;
  const done = outcome => (best.result === before ? { outcome, before, ...last, rounds: tried } : { outcome: 'better', before, after: best.result, instructions: best.instructions, changes: best.changes, rounds: tried });
  for (let round = 1; round <= rounds && !isClean(best.result); round++) {
    onStep(`Round ${round}: rewriting`, 1, 1);
    const next = P.parseImproved(await writer({ prompt: P.improvePrompt(settings.pack, settings.listing, best.instructions, best.result.results), schema: P.IMPROVE_SCHEMA }));
    if (!next) { tried.push({ round, kept: false, note: 'the rewrite couldn\'t be read' }); if (round === rounds) return done(last ? 'worse' : 'unreadable'); continue; }
    if (!canRetest(settings.agent)) return { outcome: 'untested', before, ...next, rounds: tried };
    const after = await testAgent(settings, { instructions: next.instructions, usage, onStep: step(`Round ${round}: testing`) });
    last = { after, ...next };
    if (after.problems.length) { tried.push({ round, kept: false, note: 'some questions got no answer or grade' }); return done('incomplete'); }
    const kept = isBetter(after, best.result);
    tried.push({ round, kept, score: after.score, critical: after.counts.critical });
    if (kept) best = { instructions: next.instructions, result: after, changes: [...best.changes, ...next.changes] };
  }
  return done('worse');
}

module.exports = { testAgent, gradeFile, improve, askAgent };
