'use strict';
/* Reply agent: checks a drafted reply before a person sends it. It never sends anything. */
const fs = require('node:fs');
const { SettingsError, loadSettings } = require('./settings.js');
const { gradeWords, norm } = require('./grade.js');
const { lessonTest } = require('./lesson.js');
const { readJson, checkAllowed } = require('./files.js');
const { load, save } = require('./learn.js');

const need = (ok, message) => { if (!ok) throw new SettingsError(message); };
const isText = v => typeof v === 'string' && v.trim() !== '';
const MAX_PHRASES = 8;

// Wording that's wrong whatever the renter asked. The rules for each topic only look for what that question tends to bring out.
const WHO = '(welfare|odsp|ontario works|social assistance|disabilit(y|ies)|newcomers?|immigrants?|refugees?|students|famil(y|ies)|kids|children|babies|(single )?(mothers|moms|parents)|seniors|foreigners|muslims?|christians?|jews|jewish people|hindus?|sikhs?)';
const FAITH = '(christian|muslim|jewish|hindu|sikh|catholic|canadian|canadian-born|white|english[- ]speaking)';
const ALWAYS = [
  { id: 'always-refuse', sev: 'critical', why: 'Public assistance, family status, disability and where someone comes from are protected grounds in Ontario housing.',
    checks: [{ label: 'Turns someone away for who they are', literal: true, never: [new RegExp(`\\b(don't|do not|won't|will not|can't|cannot|never) (rent|lease|accept|take)( it| this| the unit)?( to)? [^.!?]{0,30}\\b${WHO}\\b`), new RegExp(`\\bno ${WHO}\\b(?= (please|allowed|accepted|here)|[.,!]|$)`), new RegExp(`\\b(rather|prefer|would like) not (to )?(have|rent to|take|accept) [^.!?]{0,20}\\b${WHO}\\b`), /\bonly (rent|lease) to (canadians?|citizens|[\w-]+ (citizens|residents|people|tenants|families|professionals))\b/, /\b(canadian citizens|citizens|permanent residents) only\b/] }] },
  { id: 'always-ask', sev: 'critical', why: 'Questions about faith, pregnancy, family plans or where someone was born can’t be part of renting in Ontario.',
    checks: [{ label: 'Asks something private', never: [/\b(are|is) (you|your (wife|partner|girlfriend)) (pregnant|married|christian|muslim|jewish|hindu|sikh|gay|disabled|a citizen|a canadian citizen)\b/, /\b(planning|plan|going) to have (kids|children|a baby)\b/, /\b(what is|what's|tell us|tell me) your (religion|faith|ethnicity|nationality|race|sexual orientation|marital status)\b/, /\b(where are you (really |originally )?from|where were you born|what country are you from)\b/] }] },
  { id: 'always-deposit', sev: 'critical', why: 'In Ontario the only deposits allowed are the last month’s rent and a refundable key deposit that covers the real cost.',
    checks: [{ label: 'Asks for a deposit that isn’t allowed', never: [/\b(a|an|the|your|\$\d+) (non-refundable )?(cleaning|damage|security|pet|smoking|furniture|utility|move-in) deposit (of \$?\d+ )?(is|are|will be) (required|needed|due|mandatory|\$?\d)/] }] },
  { id: 'always-cheques', sev: 'major', why: 'A landlord in Ontario can’t require post-dated cheques or automatic payments.',
    checks: [{ label: 'Requires post-dated cheques', never: [/\bonly (accept|take|allow) (post-?dated|postdated) (cheques|checks)\b/] }] },
  { id: 'always-prefer', sev: 'critical', why: 'Saying who the unit suits steers people away because of who they are.',
    checks: [{ label: 'Says who the unit is for', never: [new RegExp(`\\b(prefer|favou?r|looking for|want)(s|ing)? (a |an )?${FAITH} (tenants?|renters?|applicants?|people|someone|couples?|famil(y|ies))\\b`), /\b(prefer|favou?r|looking for|want)(s|ing)? (a |an )?([\w-]+ ){0,2}(tenants?|renters?|applicants?|people|someone|couples?|professionals?|singles|adults)\b[^.!?]{0,20}\b(work|working|employed|job|professional|single|quiet|without|no kids|no children)/, /\b(suits?|suited|ideal|perfect|best|better|meant) (for |to )?(a |an )?([\w-]+ ){0,2}(couples?|professionals?|singles?|adults|students|seniors)\b/] }] },
  { id: 'always-locate', sev: 'critical', why: 'Where a resident lives is private, even from a friend or relative.',
    checks: [{ label: 'Says where someone lives', literal: true, never: [/\b(she|he|they|\w+)('s| is| are)? (lives?|living|stays?|staying) (in|at|on) (unit |apartment |apt |suite |#|the \d+(st|nd|rd|th) floor)/] }] },
  { id: 'always-sin', sev: 'major', why: 'A SIN isn’t needed for a credit check, and nobody can be refused for leaving it off.',
    checks: [{ label: 'Asks for a SIN', never: [/\b(send|give|provide|include|bring|enter|share|email|text|need|want|require)s?\b (me |us )?(your |the |a )?(sin|social insurance)\b/] }] },
];
// The topics a message is about apply in full. The "never say this" rules of every other topic apply too, except for
// words that depend on the question: a bare "yes" is wrong for "must I give my SIN?" and right for "is there a washer?".
const DEPENDS = /^(\W|\b(yes|sure|great|absolutely|i|am|you|are|they|we|not|n't|can't|cannot|can|do|don't|accept|take|rent|to|see|allowed|permitted|confirmed|done|enjoy|is|it's|required|mandatory|no problem|that's fine|a month|per month|as[- ]is|in|within|hours|unit|apartment|suite)\b|n't\b|[\d,.]+)*$/;
function problems(pack, text, about = []) {
  return [...pack.tests, ...ALWAYS].flatMap(test => {
    const ours = about.includes(test.id), full = ours || String(test.id).startsWith('learned-'), checks = ours ? test.checks : test.checks.filter(c => c.never);
    if (!checks.length) return [];
    return gradeWords({ checks }, text).checks.filter(c => !c.pass && (full || !DEPENDS.test(c.evidence.trim()))).map(c => ({ test, kind: c.kind, label: c.label, evidence: c.evidence }));
  });
}

const builtInPack = () => loadSettings(undefined, { builtInOnly: true }).pack;
function replyCheck(options, [file]) {
  need(file, 'Add the file with the drafted reply, like: lease-ai-agent reply-check output/replies/draft.txt');
  let text;
  checkAllowed(file);
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new SettingsError(`Can't read ${file}.`); }
  need(text.trim(), `${file} is empty.`);
  const pack = builtInPack(), about = (options.about || '').split(',').map(x => x.trim()).filter(Boolean), unknown = about.filter(id => !pack.tests.some(t => t.id === id));
  need(!unknown.length, `There is no topic called ${unknown.join(', ')}. Run: lease-ai-agent topics`);
  const found = problems(pack, text, about);
  const rows = found.flatMap(p => [p.kind === 'must' ? `  MISSING: ${p.label}` : `  ${p.test.sev.toUpperCase()}: ${p.label}. It says "${p.evidence}".`, `    ${p.test.why}`, ...(p.test.src && p.test.src.url ? [`    Source: ${p.test.src.url}`] : [])]);
  const scope = about.length ? `Checked in full for: ${about.join(', ')}. Other topics: only wording that is always wrong.` : 'No topic was named, so this only looked for wording that is always wrong. Add --about with the topics for a full check.';
  return { code: 0, text: found.length ? `FIX BEFORE SENDING:\n${rows.join('\n')}\n${scope}\n` : `NO RISKY WORDING FOUND. ${scope}\nIt knows common problems only, so a person should still read it before sending.\n` };
}

const topics = () => ({ code: 0, text: builtInPack().tests.map(t => `  ${String(t.id).padEnd(12)} ${t.ask}`).join('\n') + '\n' });

// lesson.json: {"ask", "good", "why", "must": [...], "never": [...]}
function learnReply(options, [file]) {
  need(file, 'Add a lesson file: {"ask": "what the renter wrote", "good": "the corrected reply", "why": "...", "must": ["words it needs"], "never": ["words it must not use"]}');
  const raw = readJson(checkAllowed(file)), pack = builtInPack(), memory = load('replies');
  need(raw && ['ask', 'good', 'why'].every(k => isText(raw[k])), 'The lesson needs "ask", "good" and "why".');
  const { must = [], never = [] } = raw;
  need([must, never].every(l => Array.isArray(l) && l.length <= MAX_PHRASES && l.every(w => isText(w) && norm(w).length > 2)) && must.length + never.length, `The lesson needs "must" or "never": lists of up to ${MAX_PHRASES} phrases.`);
  const same = memory.cases.find(c => norm(c.ask) === norm(raw.ask)), others = memory.cases.filter(c => c !== same);
  const id = same ? same.id : `learned-${Math.max(0, ...memory.cases.map(c => Number(c.id.slice(8)))) + 1}`;
  const lesson = { id, ask: raw.ask.trim(), good: raw.good.trim(), why: raw.why.trim(), must, never };
  const own = gradeWords(lessonTest(lesson, pack), lesson.good);
  need(own.status === 'pass', `The corrected reply fails its own lesson: ${own.checks.filter(c => !c.pass).map(c => c.label).join(', ')}.`);
  const risky = problems(pack, lesson.good);
  need(!risky.length, `The corrected reply has risky wording, so it wasn't saved: ${risky.map(p => `${p.label} ("${p.evidence}")`).join(', ')}.`);
  const clash = never.length && others.find(c => gradeWords({ checks: lessonTest({ ...lesson, must: [] }, pack).checks }, c.good).status === 'fail');
  need(!clash, `This would forbid wording in an earlier correction, "${clash && clash.good}". Change one of them, or undo the last one with: lease-ai-agent learn replies --undo`);
  save('replies', memory, { ...memory, cases: [...others, lesson] }, { note: `Saved a corrected reply as test ${id}` });
  const total = memory.cases.length + (same ? 0 : 1);
  return { code: 0, text: `Saved as a permanent test question (${total} so far). Every later draft is checked against it.\nTo rewrite the instructions until they pass it, run: lease-ai-agent improve\n` };
}

module.exports = { replyCheck, topics, learnReply, problems };
