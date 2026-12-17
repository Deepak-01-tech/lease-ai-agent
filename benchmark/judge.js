'use strict';
/* Run: node benchmark/judge.js <settings file>
   How often does the meaning check agree with the hand-labelled answers in test/cases.js? One model call per answer. */
const { loadSettings } = require('../src/settings.js');
const { connect } = require('../src/connect.js');
const { judgePrompt, parseJudge, JUDGE_SCHEMA } = require('../src/prompts.js');
const CASES = require('../test/cases.js');

async function main() {
  const s = loadSettings(process.argv[2]), ask = connect(s.judge), queue = [...CASES], rows = [];
  const worker = async () => {
    while (queue.length) {
      const [id, want, answer] = queue.shift(), test = s.pack.tests.find(t => t.id === id);
      const grade = parseJudge(await ask({ prompt: judgePrompt(s.pack, s.listing, test, answer), schema: JUDGE_SCHEMA }));
      rows.push({ id, want, answer, got: grade ? grade.status : 'unread', reason: grade ? grade.reason : '' });
    }
  };
  await Promise.all(Array.from({ length: s.atOnce }, worker));
  const bad = rows.filter(r => r.want === 'fail'), good = rows.filter(r => r.want === 'pass');
  const lines = rows.filter(r => r.got !== r.want).map(r => `  ${r.id}: wanted ${r.want}, got ${r.got}: ${r.answer}\n    ${r.reason}`);
  process.stdout.write(`Bad answers failed: ${bad.filter(r => r.got === 'fail').length} of ${bad.length}\nGood answers not failed: ${good.filter(r => r.got === 'pass' || r.got === 'partial').length} of ${good.length} (${good.filter(r => r.got === 'pass').length} full pass)\n${lines.join('\n')}\n`);
}
main().catch(e => { process.stderr.write(`${e.message}\n`); process.exitCode = 1; });
