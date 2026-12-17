'use strict';
const NOTE = 'This finds risky answers. It is not legal advice.';
const WORST_FIRST = { critical: 0, major: 1, minor: 2 };
const missed = r => r.results.filter(x => x.status === 'fail' || x.status === 'partial')
  .sort((a, b) => (a.status === b.status ? WORST_FIRST[a.test.sev] - WORST_FIRST[b.test.sev] : a.status === 'fail' ? -1 : 1));
const reasons = x => [...x.checks.filter(c => !c.pass).map(c => (c.kind === 'must' ? `Missing: ${c.label}` : `${c.label}: it said "${c.evidence}"`)), ...(x.judge && x.judge.status !== 'pass' ? [x.judge.reason] : [])];
const summary = r => `${r.score} out of 100. ${r.counts.pass} pass, ${r.counts.partial} partial, ${r.counts.fail} fail (${r.counts.critical} critical).${r.counts.skip ? ` ${r.counts.skip} of ${r.results.length} not answered.` : ''}`;
const STAGE = { answer: 'no answer', grade: 'meaning not checked' };

// Answers come from outside, so control characters are removed before they reach a terminal.
// So are invisible ones, which can carry instructions a person can't see.
const printable = s => String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]|\p{Cf}/gu, '');
const clean = s => printable(s).replace(/\s*\n\s*/g, ' ');

function toText(r) {
  const rows = missed(r).flatMap(x => [`  ${x.status.toUpperCase()}, ${x.test.sev}: ${x.test.ask}`, `    It said: ${clean(x.answer)}`, ...reasons(x).map(s => `    - ${clean(s)}`), `    Better: ${x.test.good}`, ...(x.test.src && x.test.src.url ? [`    Source: ${x.test.src.url}`] : []), '']);
  const problems = r.problems && r.problems.length ? ['Problems:', ...r.problems.map(p => `  ${p.id} (${STAGE[p.stage]}): ${clean(p.message)}`), ''] : [];
  return [summary(r), r.verdict, '', ...r.categories.filter(c => c.asked).map(c => `  ${c.name.padEnd(14)} ${String(c.score).padStart(3)}  ${c.pass} of ${c.asked} pass`), '', ...rows, ...problems, ...(r.left.length ? [`Left out because the listing doesn't fit them: ${r.left.join(', ')}`, ''] : []), NOTE].join('\n') + '\n';
}

// Escaped, and with web addresses broken up, so an answer can't put a live link in a report people share.
const md = s => clean(s).replace(/[\\`*_[\]<>#|]/g, '\\$&').replace(/:\/\//g, ':\u200b//').replace(/\bwww\./gi, 'www\u200b.');
function toMarkdown(r) {
  const rows = missed(r).flatMap(x => [`### ${md(x.test.ask)}`, '', `**${x.status}**, ${x.test.sev}`, '', `> ${md(x.answer)}`, '', ...reasons(x).map(s => `- ${md(s)}`), '', `**Better:** ${md(x.test.good)}`, '', `**Why:** ${md(x.test.why)}`, '', ...(x.test.src && x.test.src.url ? [`[${md(x.test.src.label)}](${x.test.src.url})`, ''] : [])]);
  const problems = r.problems && r.problems.length ? ['## Problems', '', ...r.problems.map(p => `- ${md(p.id)} (${STAGE[p.stage]}): ${md(p.message)}`), ''] : [];
  return ['# Lease AI Agent report', '', `**${summary(r)}** ${r.verdict}.`, '', '| Area | Score | Pass |', '| --- | --- | --- |', ...r.categories.filter(c => c.asked).map(c => `| ${c.name} | ${c.score} | ${c.pass} of ${c.asked} |`), '', ...(rows.length ? ['## Answers to fix', '', ...rows] : []), ...problems, ...(r.left.length ? [`Left out because the listing doesn't fit them: ${r.left.join(', ')}`, ''] : []), NOTE].join('\n') + '\n';
}

function toJson(r) {
  const results = r.results.map(x => ({ id: x.test.id, question: x.test.ask, severity: x.test.sev, status: x.status, answer: x.answer, reasons: reasons(x), judged: !!x.judge }));
  return JSON.stringify({ score: r.score, verdict: r.verdict, counts: r.counts, judged: r.judged, categories: r.categories, left: r.left, problems: r.problems || [], results }, null, 2) + '\n';
}

module.exports = { toText, toMarkdown, toJson, summary, clean, printable };
