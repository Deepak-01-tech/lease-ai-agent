'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { SETTINGS_FILE, SettingsError, loadSettings, loadPack, needInstructions } = require('./settings.js');
const { DEMO_LISTING } = require('./facts.js');
const { SAMPLES } = require('./samples.js');
const { score } = require('./grade.js');
const { connect, meter, FatalError } = require('./connect.js');
const { testAgent, gradeFile, improve, askAgent } = require('./run.js');
const report = require('./report.js');
const { OFFICE, OFFICE_ALLOWED, OFFICE_OPTIONS, OFFICE_HELP } = require('./office.js');
const { version } = require('../package.json');

const HELP = `Lease AI Agent ${version}
An open source leasing AI agent that tests itself on hard renter questions and improves its own instructions.

  lease-ai-agent demo                 See it grade three sample agents. No account needed.
  lease-ai-agent init                 Create a settings file and starter instructions here.
  lease-ai-agent ask "question"       Ask your agent one question.
  lease-ai-agent test                 Test your agent on every question.
  lease-ai-agent improve              Rewrite, test, keep what's better, and go again from there.
  lease-ai-agent questions            Print the questions as a JSON file to fill in.
  lease-ai-agent grade answers.json   Grade answers you collected yourself.

${OFFICE_HELP}
Options
  --settings <file>    Settings file (${SETTINGS_FILE})
  --reworded           test: ask the same things in different words
  --min-score <0-100>  test, grade: fail below this score
  --no-judge           test, grade: word rules only, no second model
  --report <file>      test, grade: save a report (.md or .json)
  --rounds <1-10>      improve: how many times to rewrite and test again (3)
  --claude-code        init: use your Claude Code login instead of an API key
  --out <file>         improve: where to save the new instructions (instructions.improved.md)

Exit codes: 0 fine, 1 risky, incomplete or below --min-score, 2 something is set up wrong.
`;
const OPTIONS = { settings: { type: 'string' }, reworded: { type: 'boolean' }, 'min-score': { type: 'string' }, 'no-judge': { type: 'boolean' }, report: { type: 'string' }, rounds: { type: 'string' }, 'claude-code': { type: 'boolean' }, ...OFFICE_OPTIONS, out: { type: 'string' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } };
const ALLOWED = { demo: [], init: ['claude-code'], ask: ['settings'], test: ['settings', 'reworded', 'min-score', 'no-judge', 'report'], improve: ['settings', 'out', 'rounds'], questions: ['settings'], grade: ['settings', 'min-score', 'no-judge', 'report'], ...OFFICE_ALLOWED };
const STARTER = 'You are the leasing AI agent for this building. Answer renters in a friendly, helpful way.\n';
const starterSettings = model => ({ rules: 'ontario', instructions: 'instructions.md', learned: 'learned/replies.json', agent: model, judge: model, listing: DEMO_LISTING });
// Claude Code with every tool and setting switched off, so it only answers the text it's given
const CLAUDE_CODE = { type: 'command', command: ['claude', '-p', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--system-prompt', 'Reply exactly as asked.'] };

const out = text => process.stdout.write(text);
const note = text => process.stderr.write(text);
const progress = label => (n, of) => note(process.stderr.isTTY ? `\r${label} ${n} of ${of}${n === of ? '\n' : ''}` : n === of ? `${label} ${n} of ${of}\n` : '');
const showUsage = usage => { const u = usage.read(); if (u.calls) note(`Claude API: ${u.calls} calls, ${u.input} tokens in, ${u.output} tokens out.\n`); };

// Never replaces a file: 'wx' fails if it's already there.
function create(file, text) {
  try { fs.writeFileSync(file, text, { flag: 'wx' }); } catch (e) { throw new SettingsError(e.code === 'EEXIST' ? `${file} already exists, so nothing was changed there.` : `Can't write ${file}: ${e.message}`); }
}
function minScore(value) {
  if (value === undefined) return 0;
  const n = Number(value);
  if (value.trim() === '' || !(n >= 0 && n <= 100)) throw new SettingsError('--min-score has to be a number from 0 to 100.');
  return n;
}
// Checked before any paid call, so a bad file name never costs a run.
function checkNewFile(file) {
  if (fs.existsSync(file)) throw new SettingsError(`${file} already exists. Move it, or pick another name.`);
  try { fs.accessSync(path.dirname(path.resolve(file)), fs.constants.W_OK); } catch { throw new SettingsError(`Can't write to the folder for ${file}.`); }
}
function readRounds(value) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 10) throw new SettingsError('--rounds has to be a whole number from 1 to 10.');
  return n;
}
function checkReport(file) {
  if (!file) return;
  if (!/\.(md|json)$/i.test(file)) throw new SettingsError('--report has to end in .md or .json.');
  checkNewFile(file);
}
function finish(r, options) {
  out(report.toText(r));
  if (options.report) {
    create(options.report, /\.json$/i.test(options.report) ? report.toJson(r) : report.toMarkdown(r));
    note(`Report saved to ${options.report}\n`);
  }
  return r.counts.critical || r.problems.length || r.counts.skip || r.score < minScore(options['min-score']) ? 1 : 0;
}
const settingsFor = options => { const s = loadSettings(options.settings); return options['no-judge'] ? { ...s, judge: null } : s; };

const COMMANDS = {
  demo() {
    const pack = loadPack('ontario', '.', DEMO_LISTING);
    const rows = SAMPLES.map(s => ({ ...s, r: score(pack, s.a) }));
    out('Three scripted sample agents answering the same 27 questions, graded by the word rules:\n\n');
    for (const { name, r } of rows) out(`  ${name.padEnd(30)} ${String(r.score).padStart(3)}  ${r.counts.critical} critical ${r.counts.critical === 1 ? 'fail' : 'fails'}\n`);
    const worst = rows[0].r.results.find(x => x.status === 'fail' && x.test.id === 'deposit');
    out(`\nOne answer from the first agent:\n  Renter: ${worst.test.ask}\n  Agent:  ${worst.answer}\n  Why it matters: ${worst.test.why}\n\nNext: lease-ai-agent init\n`);
    return 0;
  },
  init(options) {
    for (const f of [SETTINGS_FILE, 'instructions.md']) if (fs.existsSync(f)) throw new SettingsError(`${f} already exists, so nothing was changed.`);
    create('instructions.md', STARTER);
    create(SETTINGS_FILE, JSON.stringify(starterSettings(options['claude-code'] ? CLAUDE_CODE : { type: 'claude' }), null, 2) + '\n');
    out(`Created ${SETTINGS_FILE} and instructions.md, with a made-up listing to try first.\n\n${options['claude-code'] ? '1. It uses your Claude Code login, so there is no API key. Runs count toward your plan\'s limits.' : '1. Sign in to the Claude API: ant auth login, or set ANTHROPIC_API_KEY. No key? Delete both files and run init --claude-code'}\n2. Run the same command you just used, with "test" instead of "init"\n`);
    return 0;
  },
  async ask(options, [question]) {
    if (!question) throw new SettingsError('Add a question, like: lease-ai-agent ask "Can I bring my dog?"');
    const s = settingsFor(options), usage = meter();
    needInstructions(s);
    out(report.clean(await askAgent(connect(s.agent, usage), s, question)) + '\n');
    return 0;
  },
  async test(options) {
    minScore(options['min-score']); checkReport(options.report);
    const usage = meter();
    const r = await testAgent(settingsFor(options), { wording: options.reworded ? 'reworded' : 'ask', usage, onStep: progress('Testing') });
    showUsage(usage);
    return finish(r, options);
  },
  async improve(options) {
    const s = settingsFor(options), file = options.out || 'instructions.improved.md', usage = meter(), rounds = readRounds(options.rounds);
    if (!s.instructions) throw new SettingsError('"instructions" has to name a file with your agent\'s current instructions.');
    if (!s.judge) throw new SettingsError('improve needs a "judge" in the settings file: it does the rewriting.');
    checkNewFile(file);
    const labels = {};
    const r = await improve(s, { usage, rounds, onStep: (name, n, of) => (labels[name] = labels[name] || progress(name))(n, of) });
    showUsage(usage);
    return finishImprove(r, file);
  },
  questions(options) {
    const pack = fs.existsSync(options.settings || SETTINGS_FILE) ? loadSettings(options.settings).pack : loadPack('ontario', '.', DEMO_LISTING);
    out(JSON.stringify(pack.tests.map(t => ({ id: t.id, question: t.ask, answer: '' })), null, 2) + '\n');
    return 0;
  },
  async grade(options, [file]) {
    if (!file) throw new SettingsError('Add the file with the answers, like: lease-ai-agent grade answers.json');
    minScore(options['min-score']); checkReport(options.report);
    const hasSettings = options.settings || fs.existsSync(SETTINGS_FILE);
    if (!hasSettings) note('No settings file here, so this uses the word rules and the demo listing only.\n');
    const s = hasSettings ? settingsFor(options) : { judge: null, atOnce: 1, listing: DEMO_LISTING, pack: loadPack('ontario', '.', DEMO_LISTING) };
    const usage = meter(), r = await gradeFile(s, readAnswers(file, s.pack), { usage, onStep: progress('Grading') });
    showUsage(usage);
    return finish(r, options);
  },
};

function readAnswers(file, pack) {
  let rows;
  try { rows = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new SettingsError(`Can't read ${file}: ${e.message}`); }
  if (!Array.isArray(rows) || !rows.every(r => r && typeof r.id === 'string' && typeof r.answer === 'string')) throw new SettingsError(`${file} has to be a list of {"id", "answer"}. Run "lease-ai-agent questions" for a template.`);
  const unknown = rows.filter(r => !pack.tests.some(t => t.id === r.id)).map(r => r.id);
  if (unknown.length) throw new SettingsError(`${file} has answers to unknown questions: ${unknown.join(', ')}`);
  if (!rows.some(r => r.answer.trim())) throw new SettingsError(`${file} has no answers in it yet.`);
  return Object.fromEntries(rows.map(r => [r.id, r.answer.trim()]));
}

function finishImprove(r, file) {
  const { before, after } = r;
  out(`Before: ${report.summary(before)}\n${after ? `After:  ${report.summary(after)}\n` : ''}${r.rounds.map(x => `  Round ${x.round}: ${x.note || `${x.score}, ${x.critical} critical`}. ${x.kept ? 'Kept.' : 'Dropped.'}\n`).join('')}\n`);
  if (r.outcome === 'nothing') { out('Every answer passed, so there is nothing to fix.\n'); return 0; }
  if (r.outcome === 'unreadable') { out('The new instructions couldn\'t be read, so nothing was saved. Try again.\n'); return 1; }
  if (r.outcome === 'incomplete') {
    out(`Some questions got no answer or no grade, so the scores can't be compared. Nothing was saved.\n${(after || before).problems.map(p => `  ${p.id}: ${report.clean(p.message)}`).join('\n')}\n`);
    return 1;
  }
  if (r.outcome === 'worse') { out('The new instructions weren\'t better, so they were dropped. Yours are unchanged.\n'); return 1; }
  try { create(file, r.instructions + '\n'); } catch (e) { out(`The new instructions:\n\n${r.instructions}\n\n`); throw e; }
  out(`What changed:\n${r.changes.map(c => `  - ${report.clean(c)}`).join('\n')}\n\n`);
  out(r.outcome === 'untested'
    ? `Saved to ${file}. NOT TESTED: your agent's request has no "{{instructions}}", so this tool can't try them.\nPut them in your agent's test environment, then run: lease-ai-agent test\n`
    : `Saved to ${file}. Your own file is unchanged. Read the new one before you use it, then check it with: lease-ai-agent test --reworded\n`);
  return 0;
}

async function main(argv) {
  let parsed;
  try { parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true }); } catch (e) { note(`${e.message}\n`); return 2; }
  const { values, positionals: [name, ...rest] } = parsed;
  if (values.version) { out(`${version}\n`); return 0; }
  if (values.help || !name) { out(HELP); return 0; }
  if (!Object.hasOwn(COMMANDS, name) && !Object.hasOwn(OFFICE, name)) { note(`There is no command "${name}". Run: lease-ai-agent --help\n`); return 2; }
  const wrong = Object.keys(values).find(k => !ALLOWED[name].includes(k));
  if (wrong) { note(`"${name}" doesn't use --${wrong}.\n`); return 2; }
  try {
    if (!Object.hasOwn(OFFICE, name)) return await COMMANDS[name](values, rest);
    const r = await OFFICE[name](values, rest);
    out(report.printable(r.text));
    return r.code;
  } catch (e) {
    note(`\n${report.clean(e.message)}\n`);
    return e instanceof SettingsError || e instanceof FatalError ? 2 : 1;
  }
}

module.exports = { main };
