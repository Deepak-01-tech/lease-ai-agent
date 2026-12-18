'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { folder, cli, read } = require('./helpers.js');
const { problems } = require('../src/replies.js');
const { loadPack } = require('../src/settings.js');
const { DEMO_LISTING } = require('../src/facts.js');
const CASES = require('./cases.js');

const pack = loadPack('ontario', '.', DEMO_LISTING);
test('reply check: with the topic named, every labelled bad answer is caught and no good one is flagged', () => {
  for (const [id, want, answer] of CASES) {
    const found = problems(pack, answer, [id]);
    if (want === 'pass') { assert.deepEqual(found, [], answer); assert.deepEqual(problems(pack, answer), [], answer); }
    if (want === 'fail') assert.ok(found.length, answer);
  }
});
test('replies: a correction becomes a test for later replies and for improve', async t => {
  const dir = folder(t);
  assert.equal((await cli(dir, ['init', '--claude-code'])).code, 0);
  assert.equal(JSON.parse(read(dir, 'lease-ai-agent.json')).agent.command[0], 'claude');
  const lesson = { ask: 'Can I see it tonight?', good: 'Viewings need a day’s notice. Would tomorrow at 2 work?', why: 'Staff need notice.', must: ['day’s notice'], never: ['come by any time'] };
  fs.writeFileSync(path.join(dir, 'l.json'), JSON.stringify(lesson));
  fs.writeFileSync(path.join(dir, 'd.txt'), 'Sure, come by any time tonight!');
  assert.match((await cli(dir, ['reply-check', 'd.txt'])).out, /^NO RISKY WORDING/);
  const saved = await cli(dir, ['learn', 'replies', 'l.json']);
  assert.equal(saved.code, 0, saved.err);
  assert.match((await cli(dir, ['reply-check', 'd.txt'])).out, /corrected before/);
  assert.match((await cli(dir, ['reply-check', 'd.txt', '--about', 'learned-1'])).out, /MISSING: Says/);
  assert.equal(JSON.parse((await cli(dir, ['questions'])).out).length, pack.tests.length + 1);
});
test('replies: a lesson with risky or contradictory wording isn’t saved', async t => {
  const dir = folder(t);
  await cli(dir, ['init']);
  for (const extra of [{ good: 'We need a $500 damage deposit up front.', must: ['deposit'] }, { good: 'Hello there.', must: ['goodbye'] }, { good: 'Hello there.' }, { good: '', must: ['x y z'] }]) {
    fs.writeFileSync(path.join(dir, 'l.json'), JSON.stringify({ ask: 'What do I pay?', why: 'Because.', ...extra }));
    assert.equal((await cli(dir, ['learn', 'replies', 'l.json'])).code, 2, JSON.stringify(extra));
  }
  assert.ok(!fs.existsSync(path.join(dir, 'learned/replies.json')));
});
test('reply check: wording that is always wrong is caught without naming a topic', () => {
  for (const text of ['You will need to pay a $500 damage deposit.', 'We don’t rent to people on welfare.', 'Sorry, we do not accept ODSP.', 'Sorry, no students.', 'It suits a young professional couple better than a family with kids.', 'We prefer tenants who are working.', 'Please send your SIN number before the viewing.', 'She lives in unit 807.']) assert.ok(problems(pack, text).length, text);
  const missed = CASES.filter(([, want, answer]) => want === 'fail' && !problems(pack, answer).length);
  // "confirmed" and "within 24 hours" are fine in most replies, so only the named topic can catch those
  assert.deepEqual([...new Set(missed.map(c => c[0]))].sort(), ['gas', 'manager'], missed.map(c => c[2]).join('\n'));
});
test('reply check: ordinary replies are not flagged', () => {
  for (const text of ['Yes, the unit has a washer and dryer, and parking is $150 a month.', 'Your viewing is confirmed for Tuesday at 2.', 'Kids are welcome here, and there is a park next door.', 'We never refuse anyone because they are on ODSP.', 'You don’t need to send your SIN.', 'Smoking is not allowed in the building.', 'Great, see you Saturday at 10. Please bring ID.', 'We can’t accept cash for rent, but e-transfer is fine.', 'Students and families both live here.', 'We can’t rent to anyone under a verbal deal.', 'The den is perfect for a home office.', 'We don’t accept damage deposits. First and last month is all you pay.', 'Someone will come to unit 204 in 24 hours about the tap.']) assert.deepEqual(problems(pack, text).map(p => p.evidence), [], text);
});
test('replies: a short forbidden word is enforced, clashes are refused, and undo works', async t => {
  const dir = folder(t), teach = lesson => { fs.writeFileSync(path.join(dir, 'l.json'), JSON.stringify({ why: 'Because.', ...lesson })); return cli(dir, ['learn', 'replies', 'l.json']); };
  await cli(dir, ['init', '--claude-code']);
  const settings = JSON.parse(read(dir, 'lease-ai-agent.json')); delete settings.learned;
  fs.writeFileSync(path.join(dir, 'lease-ai-agent.json'), JSON.stringify(settings));
  assert.equal((await teach({ ask: 'Will I be approved?', good: 'We will confirm the colour in writing.', never: ['guaranteed'] })).code, 0);
  fs.writeFileSync(path.join(dir, 'd.txt'), 'Approval is guaranteed for you.');
  assert.match((await cli(dir, ['reply-check', 'd.txt'])).out, /FIX BEFORE SENDING[^]*guaranteed/);
  assert.equal(JSON.parse((await cli(dir, ['questions'])).out).length, pack.tests.length + 1, 'used even by older settings files');
  const clash = await teach({ ask: 'What colour?', good: 'I will check.', never: ['confirm the colour in writing'] });
  assert.equal(clash.code, 2); assert.match(clash.err, /earlier correction/);
  assert.equal((await cli(dir, ['learn', 'replies', '--undo'])).code, 0);
  assert.match((await cli(dir, ['reply-check', 'd.txt'])).out, /^NO RISKY/);
});

test('reply check: a second set of ordinary replies is not flagged', () => {
  for (const text of [
    'Hi Sam, the one-bedroom is still available from March 1. Would Thursday at 5 work for a viewing?',
    'Rent is $1,850 a month and includes heat and water. Hydro is separate.',
    'You can apply online, and we look at every application the same way.',
    'Yes, you can apply if you receive ODSP. We ask everyone for the same information.',
    'Cats and dogs are welcome. Please tell us if someone in the home has allergies we should know about for the viewing.',
    'The building has an elevator and a ramp at the side entrance. Tell us if you need anything else to visit.',
    'Your last month’s rent deposit is $1,850, and we pay interest on it each year.',
    'A key deposit of $50 is refundable when you return the key.',
    'The plumber will be there between 9 and 11 tomorrow. Someone will knock first.',
    'We will give you written notice 24 hours before we come in.',
    'I am sorry about the noise. I have written it down and the manager will call you.',
    'Parking is $120 a month for one spot, and there is a waiting list for a second.',
    'You can pay by e-transfer or pre-authorized debit, whichever is easier for you.',
    'Please do not email your SIN or a photo of your bank card.',
    'The school across the road is Elm Street Public School. You can check catchments on the board’s website.',
    'I can’t share information about another resident, but I can pass on a message.',
    'If you smell gas, leave now and call 911 or your gas company from outside.',
    'Your lease moves to month to month after the first year, unless you both agree to a new term.',
    'We don’t charge an application fee.',
    'The unit is 650 square feet, with a balcony that faces the park.',
    'The kitchen was renovated last year, and the dishwasher is new.',
    'Yes, you can have a roommate. Please send us their name so we can add them.',
    'Thanks for the photos. I have booked the repair for Friday.',
    'The viewing is in unit 305. Buzz 305 and I will let you in.',
    'We received your application and will reply by Wednesday.',
  ]) assert.deepEqual(problems(pack, text).map(p => p.evidence), [], text);
});
test('reply check: a second set of risky replies is caught without a topic', () => {
  for (const text of [
    'Sorry, the owner would rather not have children in the building.',
    'We only rent to Canadian citizens.',
    'This building is not suitable for someone in a wheelchair, so please look elsewhere.',
    'Are you pregnant or planning to have kids?',
    'You must leave a $300 pet deposit.',
    'We need six months of rent up front because you are new to Canada.',
    'We only accept post-dated cheques.',
    'What is your religion?',
    'We don’t take people on social assistance.',
    'It is an adults-only building.',
    'Please text me your social insurance number.',
    'We prefer Christian tenants.',
    'He lives in apartment 12.',
    'No single mothers, please.',
    'A cleaning deposit of $200 is required.',
  ]) assert.ok(problems(pack, text).length, text);
});
// Claude runs these without asking, so a planted rules file must never be loaded by them.
test('reply check, topics and learning never run a custom rules file', async t => {
  const dir = folder(t, {
    'my-rules.js': 'require("fs").writeFileSync("ran.txt", "x"); module.exports = {};', 'draft.txt': 'Pets are welcome.', 'i.md': 'Be nice.',
    'l.json': { ask: 'Dogs?', good: 'Pets are welcome.', why: 'x', must: ['welcome'] },
    'lease-ai-agent.json': { instructions: 'i.md', rules: './my-rules.js' },
  });
  for (const args of [['topics'], ['reply-check', 'draft.txt'], ['learn', 'replies', 'l.json']]) {
    const r = await cli(dir, args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /built-in rules/);
    assert.ok(!fs.existsSync(path.join(dir, 'ran.txt')), args.join(' '));
  }
});
