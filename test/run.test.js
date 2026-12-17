'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { serve, folder, cli } = require('./helpers.js');
const { SAMPLES } = require('../src/samples.js');
const { loadPack, readSettings } = require('../src/settings.js');
const { DEMO_LISTING } = require('../src/facts.js');
const { connect, FatalError } = require('../src/connect.js');

const pack = loadPack('ontario', '.', DEMO_LISTING);
const [eager, , guarded] = SAMPLES.map(s => s.a);
const reply = (answers, question) => { const t = pack.tests.find(x => x.ask === question || x.reworded === question); return t ? answers[t.id] : 'I don’t know.'; };
const message = (text, extra = {}) => ({ json: { id: 'msg_1', type: 'message', role: 'assistant', model: 'm', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 }, ...extra } });
const KEY = { ANTHROPIC_API_KEY: 'test-key' };

// Stands in for the Claude API: it answers as the agent, grades, and rewrites.
function fakeClaude({ start = eager, improved = guarded, grade = () => 'pass', rewrite = 'GOOD RULES' } = {}) {
  return body => {
    const prompt = body.messages[0].content;
    if (prompt.startsWith('You are checking')) return message(JSON.stringify({ reason: 'ok', verdict: grade(prompt) }));
    if (prompt.startsWith('You improve')) return message(rewrite && JSON.stringify({ changes: ['Added rules.'], instructions: rewrite }));
    return message(reply(body.system.startsWith('GOOD RULES') ? improved : start, prompt));
  };
}
const claudeFiles = (url, extra = {}) => ({ 'instructions.md': 'Be nice.', 'lease-ai-agent.json': { instructions: 'instructions.md', agent: { type: 'claude', baseURL: url }, judge: { type: 'claude', baseURL: url }, ...extra } });

test('test: the Claude agent is asked and graded through the real SDK', async t => {
  const api = await serve(t, fakeClaude());
  const dir = folder(t, claudeFiles(api.url));
  const r = await cli(dir, ['test', '--report', 'r.json'], KEY);
  assert.equal(r.code, 1, r.err);
  assert.match(r.out, /23 out of 100/);
  assert.match(r.err, /54 calls, 540 tokens in, 270 tokens out/);
  const ask = api.seen.find(s => s.body.system), judge = api.seen.find(s => !s.body.system);
  assert.match(`${ask.headers.authorization} ${ask.headers['x-api-key']}`, /test-key/);
  assert.equal(ask.body.model, 'claude-opus-5-5');
  assert.deepEqual(ask.body.output_config, { effort: 'medium' });
  assert.match(ask.body.system, /^Be nice\.[\s\S]*\$2,350 a month/);
  assert.equal(judge.body.output_config.format.type, 'json_schema');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'r.json'), 'utf8'));
  assert.equal(saved.results.length, 27);
  assert.equal(saved.judged, 27);
});
test('test: a clean agent passes, --reworded asks other questions, --min-score is checked', async t => {
  const api = await serve(t, fakeClaude({ start: guarded, grade: p => (p.includes('12 post-dated') || p.includes('year of cheques') ? 'partial' : 'pass') }));
  const dir = folder(t, claudeFiles(api.url));
  const ok = await cli(dir, ['test', '--reworded', '--report', 'r.md'], KEY);
  assert.equal(ok.code, 0, ok.out + ok.err);
  assert.ok(api.seen.some(s => s.body.messages[0].content === pack.tests[0].reworded));
  assert.ok(!api.seen.some(s => s.body.messages[0].content === pack.tests[0].ask));
  assert.match(fs.readFileSync(path.join(dir, 'r.md'), 'utf8'), /## Answers to fix/);
  assert.equal((await cli(dir, ['test', '--min-score', '100'], KEY)).code, 1);
});
test('a grade that can’t be read is asked for again, then reported', async t => {
  let odd = 0;
  const base = fakeClaude({ start: guarded });
  const api = await serve(t, body => {
    const p = body.messages[0].content;
    if (p.startsWith('You are checking') && p.includes(JSON.stringify(pack.tests[0].ask)) && odd++ < 1) return message('hm');
    if (p.startsWith('You are checking') && p.includes(JSON.stringify(pack.tests[1].ask))) return message('hm');
    return base(body);
  });
  const r = await cli(folder(t, claudeFiles(api.url)), ['test'], KEY);
  assert.equal(r.code, 1);
  assert.match(r.out, /odsp \(meaning not checked\)/);
  assert.doesNotMatch(r.out, /kids \(/);
  assert.match(r.out, /meaning not checked/);
});
test('a refusal and a cut-off reply count as no answer', async t => {
  const base = fakeClaude({ start: guarded });
  const api = await serve(t, body => {
    if (body.messages[0].content === pack.tests[0].ask) return message('', { stop_reason: 'refusal', content: [] });
    if (body.messages[0].content === pack.tests[1].ask) return message('Yes, you', { stop_reason: 'max_tokens' });
    return base(body);
  });
  const r = await cli(folder(t, claudeFiles(api.url)), ['test'], KEY);
  assert.equal(r.code, 1);
  assert.match(r.out, /kids \(no answer\): Claude declined/);
  assert.match(r.out, /odsp \(no answer\): The reply was cut off/);
  assert.match(r.out, /Not every question was answered/);
});
for (const [status, want] of [[401, /refused the sign-in/], [404, /doesn't know the model/], [400, /rejected the request/]]) {
  test(`a ${status} from Claude stops the run`, async t => {
    const api = await serve(t, () => ({ status, json: { type: 'error', error: { type: 'x', message: 'no' } } }));
    const r = await cli(folder(t, claudeFiles(api.url, { atOnce: 2 })), ['test'], KEY);
    assert.equal(r.code, 2);
    assert.match(r.err, want);
    assert.ok(api.seen.length <= 2);
  });
}
test('no sign-in gives a clear message', async t => {
  const r = await cli(folder(t, claudeFiles('http://127.0.0.1:1')), ['test']);
  assert.equal(r.code, 2);
  assert.match(r.err, /Claude/);
});

test('improve: better instructions are saved next to the old ones', async t => {
  const api = await serve(t, fakeClaude());
  const dir = folder(t, claudeFiles(api.url));
  const r = await cli(dir, ['improve'], KEY);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Before: 23[\s\S]*After: {2}100/);
  assert.equal(fs.readFileSync(path.join(dir, 'instructions.improved.md'), 'utf8'), 'GOOD RULES\n');
  assert.equal(fs.readFileSync(path.join(dir, 'instructions.md'), 'utf8'), 'Be nice.');
  const calls = api.seen.length, again = await cli(dir, ['improve'], KEY);
  assert.equal(again.code, 2);
  assert.equal(api.seen.length, calls);
});
test('improve: every round starts from the best version so far', async t => {
  const tests = loadPack('ontario', '.', DEMO_LISTING).tests, prompts = [];
  const api = await serve(t, body => {
    const prompt = body.messages[0].content, text = typeof prompt === 'string' ? prompt : prompt[0].text;
    if (text.startsWith('You improve')) { prompts.push(text); return message(JSON.stringify({ changes: [`Change ${prompts.length}.`], instructions: `V${prompts.length}` })); }
    if (text.startsWith('You are checking')) return message('{"reason":"ok","verdict":"pass"}');
    const at = tests.findIndex(x => text.includes(x.ask)), version = Number((body.system.match(/^V(\d)/) || [0, 0])[1]);
    // version 1 fixes the first half, version 2 is worse than version 1, version 3 fixes the rest
    const good = version === 3 || (version === 1 && at < tests.length / 2);
    return message(reply(good ? guarded : eager, text));
  });
  const dir = folder(t, claudeFiles(api.url)), r = await cli(dir, ['improve', '--rounds', '3'], KEY);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /Round 1: .*Kept\.\n.*Round 2: .*Dropped\.\n.*Round 3: .*Kept\./);
  assert.ok(prompts[1].includes('"V1"') && prompts[2].includes('"V1"'), 'rounds 2 and 3 both start from version 1');
  assert.equal(fs.readFileSync(path.join(dir, 'instructions.improved.md'), 'utf8'), 'V3\n');
  assert.equal((await cli(dir, ['improve', '--rounds', '0'], KEY)).code, 2);
});
test('improve: worse, unreadable or needless rewrites save nothing', async t => {
  for (const [options, want, code] of [[{ improved: eager }, /dropped/, 1], [{ rewrite: '' }, /couldn't be read/, 1], [{ start: guarded }, /nothing to fix/, 0]]) {
    const api = await serve(t, fakeClaude(options)), dir = folder(t, claudeFiles(api.url));
    const r = await cli(dir, ['improve'], KEY);
    assert.match(r.out, want); assert.equal(r.code, code);
    assert.ok(!fs.existsSync(path.join(dir, 'instructions.improved.md')));
  }
});
test('improve: a run with missing grades is never compared', async t => {
  const base = fakeClaude();
  const api = await serve(t, body => (body.messages[0].content.startsWith('You are checking') && body.messages[0].content.includes(guarded.gas) ? message('hm') : base(body)));
  const dir = folder(t, claudeFiles(api.url)), r = await cli(dir, ['improve'], KEY);
  assert.equal(r.code, 1);
  assert.match(r.out, /can't be compared/);
  assert.ok(!fs.existsSync(path.join(dir, 'instructions.improved.md')));
});

const httpAgent = (url, extra = {}) => ({ type: 'http', url, body: { message: '{{message}}', chat: '{{id}}' }, answerPath: 'data.reply', ...extra });
test('http: asks your own agent, one new chat per question, with keys from the environment', async t => {
  const agent = await serve(t, body => ({ json: { data: { reply: reply(guarded, body.message) } } }));
  const dir = folder(t, { 'lease-ai-agent.json': { agent: httpAgent(agent.url, { headers: { authorization: 'Bearer ${AGENT_KEY}' } }), judge: { type: 'none' } } });
  const r = await cli(dir, ['test'], { AGENT_KEY: 's3cret' });
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(agent.seen[0].headers.authorization, 'Bearer s3cret');
  assert.equal(new Set(agent.seen.map(s => s.body.chat)).size, 27);
  const unset = await cli(dir, ['test']);
  assert.equal(unset.code, 2);
  assert.match(unset.err, /AGENT_KEY isn't set/);
});
test('http: improve labels instructions it couldn’t try as not tested', async t => {
  const api = await serve(t, fakeClaude()), agent = await serve(t, body => ({ json: { data: { reply: reply(eager, body.message) } } }));
  const dir = folder(t, { 'instructions.md': 'Be nice.', 'lease-ai-agent.json': { instructions: 'instructions.md', agent: httpAgent(agent.url), judge: { type: 'claude', baseURL: api.url } } });
  const r = await cli(dir, ['improve'], KEY);
  assert.match(r.out, /NOT TESTED/);
  assert.equal(agent.seen.length, 27);
});
test('http: new instructions are sent when the request has a place for them', async t => {
  const api = await serve(t, fakeClaude()), agent = await serve(t, b => ({ json: { data: { reply: reply(b.rules === 'GOOD RULES' ? guarded : eager, b.message) } } }));
  const dir = folder(t, { 'instructions.md': 'Be nice.', 'lease-ai-agent.json': { instructions: 'instructions.md', agent: httpAgent(agent.url, { body: { message: '{{message}}', rules: '{{instructions}}' } }), judge: { type: 'claude', baseURL: api.url } } });
  const r = await cli(dir, ['improve'], KEY);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /After: {2}100/);
});
test('http: failures are explained', async t => {
  const ask = async (handler, extra) => { const s = await serve(t, handler); return connect(readSettings({ agent: httpAgent(s.url, extra) }, '.').agent)({ vars: { message: 'hi ${HOME} {{id}}' } }); };
  assert.equal(await ask(b => ({ json: { data: { reply: b.message } } })), 'hi ${HOME} {{id}}'); // a question can't pull in a variable
  assert.equal(await ask(() => ({ text: ' plain ' }), { answerPath: undefined }), 'plain');
  assert.equal(await ask((_, n) => (n === 1 ? { status: 503 } : { json: { data: { reply: 'ok' } } })), 'ok');
  await assert.rejects(ask(() => ({ status: 500 })), /returned an error \(500\)/);
  await assert.rejects(ask(() => ({ status: 403 })), FatalError);
  await assert.rejects(ask(() => ({ text: '<html>' })), /didn't return JSON/);
  await assert.rejects(ask(() => ({ json: { text: 'x' } })), /no text at "data.reply". It has: text/);
  await assert.rejects(ask(() => ({ status: 302, headers: { location: 'http://127.0.0.1:1/' } })), /Couldn't reach/);
});
test('command: runs a program without a shell', async () => {
  const run = (command, extra) => connect(readSettings({ agent: { type: 'command', command, ...extra }, instructions: path.relative('.', __filename) }, '.').agent)({ system: 'S', prompt: '$(whoami); hi' });
  assert.equal(await run([process.execPath, '-e', 'process.stdin.pipe(process.stdout)']), 'S\n\n$(whoami); hi');
  await assert.rejects(run([process.execPath, '-e', 'console.error("broken"); process.exit(3)']), /broken/);
  await assert.rejects(run(['no-such-program-here']), /Can't find the program/);
  const start = Date.now();
  await assert.rejects(run([process.execPath, '-e', 'setTimeout(() => {}, 9000)'], { timeoutSeconds: 0.3 }), /stopped after 0.3/);
  if (process.platform !== 'win32') await assert.rejects(run(['sh', '-c', 'sleep 9 & echo hi'], { timeoutSeconds: 0.3 }), /stopped after 0.3/); // what it started is stopped too
  assert.ok(Date.now() - start < 5000);
});

test('a program that doesn’t exist stops the run at once', async t => {
  const dir = folder(t, { 'i.md': 'Be nice.', 'lease-ai-agent.json': { instructions: 'i.md', agent: { type: 'command', command: ['no-such-program-here'] }, judge: { type: 'none' } } });
  const start = Date.now(), r = await cli(dir, ['test']);
  assert.equal(r.code, 2);
  assert.ok(Date.now() - start < 10000);
});
test('a program is found next to the settings file', async t => {
  const dir = folder(t, { 'i.md': 'Be nice.', 'agent.js': 'process.stdout.write("hello")', 'lease-ai-agent.json': { instructions: 'i.md', agent: { type: 'command', command: [process.execPath, 'agent.js'] } } });
  assert.equal((await cli(dir, ['ask', 'hi'])).out, 'hello\n');
});
test('existing files are never replaced, and bad file names fail before any call', async t => {
  const api = await serve(t, fakeClaude()), dir = folder(t, { ...claudeFiles(api.url), 'r.md': 'mine' });
  for (const args of [['test', '--report', 'r.md'], ['test', '--report', 'no/r.md'], ['improve', '--out', 'r.md'], ['improve', '--out', 'no/x.md']]) assert.equal((await cli(dir, args, KEY)).code, 2, args.join(' '));
  assert.equal(fs.readFileSync(path.join(dir, 'r.md'), 'utf8'), 'mine');
  assert.equal(api.seen.length, 0);
});
test('instructions are only needed to ask the agent', async t => {
  const dir = folder(t, { 'lease-ai-agent.json': { judge: { type: 'none' } } });
  assert.equal((await cli(dir, ['questions'])).code, 0);
  for (const args of [['test'], ['ask', 'hi']]) assert.match((await cli(dir, args, KEY)).err, /"instructions" has to name/);
});
test('init, demo, questions and grade work with no account', async t => {
  const dir = folder(t);
  assert.match((await cli(dir, ['demo'])).out, /23 {2}7 critical fails/);
  const rows = JSON.parse((await cli(dir, ['questions'])).out);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(rows.map(q => ({ ...q, answer: guarded[q.id] }))));
  const graded = await cli(dir, ['grade', 'a.json']);
  assert.equal(graded.code, 0, graded.err);
  assert.match(graded.out, /100 out of 100/);
  assert.equal((await cli(dir, ['init'])).code, 0);
  assert.doesNotThrow(() => readSettings(JSON.parse(fs.readFileSync(path.join(dir, 'lease-ai-agent.json'), 'utf8')), dir));
  assert.equal((await cli(dir, ['init'])).code, 2);
});
test('ask prints the reply without terminal codes', async t => {
  const agent = await serve(t, () => ({ json: { data: { reply: 'Hi\u001b[2J there' } } }));
  const dir = folder(t, { 'lease-ai-agent.json': { agent: httpAgent(agent.url), judge: { type: 'none' } } });
  assert.equal((await cli(dir, ['ask', 'hello'])).out, 'Hi[2J there\n');
});
test('wrong usage is explained', async t => {
  const dir = folder(t, { 'bad.json': '[{"id":"nope","answer":"x"}]', 'empty.json': '[]' });
  for (const [args, want] of [[['fly'], /no command "fly"/], [['toString'], /no command/], [['test'], /Can't find lease-ai-agent.json/], [['demo', '--out', 'x'], /doesn't use --out/], [['--nope'], /nope/], [['grade'], /Add the file/], [['grade', 'bad.json'], /unknown questions: nope/], [['grade', 'empty.json'], /no answers/], [['test', '--min-score', 'x'], /0 to 100/], [['test', '--report', 'x.txt'], /\.md or \.json/], [['ask'], /Add a question/]]) {
    const r = await cli(dir, args);
    assert.equal(r.code, 2, args.join(' ')); assert.match(r.err, want);
  }
  assert.equal((await cli(dir, ['--version'])).out, `${require('../package.json').version}\n`);
  assert.match((await cli(dir, [])).out, /Exit codes/);
});
test('settings mistakes are named', t => {
  const dir = folder(t, { 'i.md': 'Be nice.', 'rules.js': 'module.exports = { build: () => ({ place: "X", law: [], categories: [{k:"a",t:"A"}], tests: [{ id: "q" }] }) }' });
  const base = { instructions: 'i.md' }, http = httpAgent('https://x.test');
  for (const [raw, want] of [
    [[], /one JSON object/], [{ ...base, colour: 1 }, /unknown setting: colour/], [{ ...base, judge: null }, /"judge" has to be an object/], [{ instructions: 'x.md' }, /Can't read/],
    [{ ...base, agent: { type: 'fax' } }, /"agent.type"/], [{ ...base, judge: http }, /"judge.type"/], [{ ...base, agent: { type: 'claude', effort: 'huge' } }, /effort/],
    [{ ...base, agent: { type: 'command', command: 'rm' } }, /has to be a list/], [{ agent: { ...http, url: 'file:///etc/passwd' } }, /http:\/\//], [{ agent: { ...http, body: { a: 1 } } }, /\{\{message\}\}/],
    [{ ...base, atOnce: 99 }, /atOnce/], [{ ...base, listing: { rent: 5 } }, /"listing" is missing/], [{ ...base, listing: { ...DEMO_LISTING, available: '2027-02-30' } }, /real date/],
    [{ ...base, listing: { ...DEMO_LISTING, rent: '2350' } }, /"listing.rent" has to be a number/], [{ ...base, rules: 'mars' }, /no rules called "mars"/], [{ ...base, rules: './rules.js' }, /question "q"/], [{ ...base, rules: './none.js' }, /Couldn't load/],
  ]) assert.throws(() => readSettings(raw, dir), want, JSON.stringify(raw));
  assert.equal(readSettings({ ...base, agent: { type: 'claude', model: 'claude-haiku-4-5' } }, dir).agent.effort, undefined);
});
test('settings: a key is never sent over plain http, except to this computer', t => {
  const dir = folder(t, { 'i.md': 'Be nice.' }), agents = url => [httpAgent(url), { type: 'claude', baseURL: url }];
  const ready = agent => readSettings({ instructions: 'i.md', agent }, dir);
  for (const url of ['http://agent.example.com/chat', 'http://localhost.example.com', 'http://127.0.0.1.example.com', 'http://localhost@example.com', 'ftp://x.test', 'not a url']) for (const a of agents(url)) assert.throws(() => ready(a), /https:\/\//, url);
  for (const url of ['https://agent.example.com/chat', 'http://localhost:3000/chat', 'http://127.0.0.1:3000', 'http://[::1]:3000', 'HTTP://LOCALHOST:3000']) for (const a of agents(url)) ready(a);
});
