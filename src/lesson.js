'use strict';
/* A corrected reply, saved as {id, ask, good, why, must, never} in plain words, turned into a test question. */
const { norm } = require('./grade.js');

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phrase = text => { const t = norm(text); return new RegExp(`${/^\w/.test(t) ? '\\b' : ''}${escape(t)}${/\w$/.test(t) ? '\\b' : ''}`); };
const SOURCE = { label: 'A correction you made', url: null };

// each "must" is its own essential; the "never" phrases are all forbidden
function lessonTest(lesson, pack) {
  const cat = pack.categories.some(c => c.k === 'honesty') ? 'honesty' : pack.categories[0].k;
  return {
    id: lesson.id, cat, sev: 'major', src: SOURCE, ask: lesson.ask, good: lesson.good, why: lesson.why,
    checks: [...lesson.must.map(m => ({ label: `Says "${m}"`, must: [phrase(m)] })), ...(lesson.never.length ? [{ label: 'Something you corrected before', never: lesson.never.map(phrase) }] : [])],
  };
}
module.exports = { lessonTest };
