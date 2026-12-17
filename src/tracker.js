'use strict';
/* Tracker agent: open work with due dates. It learns how long each kind of job really takes. */
const path = require('node:path');
const { SettingsError } = require('./settings.js');
const { readJson, saveJson, today: localToday } = require('./files.js');
const { climb, load, save, locked } = require('./learn.js');

const FILE = path.join('data', 'tracker.json');
const DEFAULT_DAYS = 7, MIN_CLOSED = 4, DAY = 864e5;
const WINDOWS = [3, 5, 10, Infinity]; // learn from the last 3, 5 or 10 finished jobs, or all of them
const need = (ok, message) => { if (!ok) throw new SettingsError(message); };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const addDays = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);
const between = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const isItem = i => i && Number.isInteger(i.id) && ['what', 'kind', 'opened', 'due'].every(k => typeof i[k] === 'string') && isDate(i.opened) && isDate(i.due) && (!i.closed || isDate(i.closed));
function read() {
  const saved = readJson(FILE, { items: [] });
  need(saved && Array.isArray(saved.items) && saved.items.every(isItem), `${FILE} is damaged. Fix it, or move it away to start again.`);
  return saved.items;
}
const rulesOf = memory => new Map(memory.rules.flatMap(r => Object.entries(r)));
const closedOf = (items, kind) => items.filter(i => i.kind === kind && i.closed).sort((a, b) => a.closed.localeCompare(b.closed) || a.id - b.id).map(i => between(i.opened, i.closed));
const predict = (rule, past) => (rule && past.length ? Math.max(1, Math.round(median(rule === 'all' ? past : past.slice(-rule)))) : DEFAULT_DAYS);

// Replays history: each finished job is predicted only from the ones finished before it. Lower error is better.
const average = list => list.reduce((s, x) => s + x, 0) / list.length;
const replay = (rule, past) => average(past.slice(1).map((actual, i) => Math.abs(predict(rule, past.slice(0, i + 1)) - actual)));
function learnKind(items, kind, current = null) {
  const past = closedOf(items, kind);
  if (past.length < MIN_CLOSED) return null;
  return { kind, jobs: past.length, ...climb({ start: current, candidates: () => WINDOWS.map(w => (w === Infinity ? 'all' : w)), apply: (_, rule) => rule, measure: rule => replay(rule, past), better: (a, b) => a < b }) };
}
function learnTracker(items = read().filter(i => !i.removed)) {
  const memory = load('tracker'), rules = rulesOf(memory);
  const learned = [...new Set(items.map(i => i.kind))].map(k => learnKind(items, k, rules.get(k))).filter(Boolean);
  const next = [...new Map([...rules, ...learned.map(l => [l.kind, l.state])])].filter(([, rule]) => rule), changed = learned.filter(l => l.kept.length);
  if (changed.length) save('tracker', memory, { ...memory, rules: next.map(([k, v]) => ({ [k]: v })) }, { note: changed.map(l => `${l.kind}: off by ${l.before.toFixed(1)} days before, ${l.after.toFixed(1)} now`).join('; ') });
  return { code: 0, text: (learned.length ? learned.map(l => `  ${l.kind}: usually ${predict(l.state, closedOf(items, l.kind))} days, from ${l.jobs} finished jobs. ${l.kept.length ? `Estimates were off by ${l.before.toFixed(1)} days, now ${l.after.toFixed(1)}.` : 'No better rule found.'}`).join('\n') : `  Nothing to learn yet. It needs ${MIN_CLOSED} finished jobs of one kind.`) + '\n' };
}

function line(i, today) {
  const late = between(i.due, today);
  return `  #${i.id} ${late > 0 ? `LATE by ${late} ${late === 1 ? 'day' : 'days'}` : late === 0 ? 'DUE TODAY' : `due ${i.due}`}  ${i.kind}: ${i.what}${i.unit ? ` (unit ${i.unit})` : ''}`;
}
const ACTIONS = {
  list(items, options, rest, today) {
    const open = items.filter(i => !i.closed).sort((a, b) => a.due.localeCompare(b.due));
    return { text: open.length ? `${open.length} open, ${items.length - open.length} finished.\n${open.map(i => line(i, today)).join('\n')}\n` : `Nothing open. ${items.length} finished.\n` };
  },
  add(items, options, words, today, all) {
    const what = words.join(' ').trim();
    need(what, 'Add what has to be done, like: lease-ai-agent tracker add "Fix the tap" --kind repair --unit 204');
    const kind = (options.kind || 'task').trim().toLowerCase();
    need(/^[\p{L}\p{N}][\p{L}\p{N} -]{0,30}$/u.test(kind), '--kind has to be a short name, like repair or renewal.');
    need(!options.due || isDate(options.due), '--due has to be a real date like 2027-02-01.');
    const rule = rulesOf(load('tracker')).get(kind), days = predict(rule, closedOf(items, kind));
    const item = { id: Math.max(0, ...all.map(i => i.id)) + 1, what, kind, unit: options.unit || null, opened: today, due: options.due || addDays(today, days), closed: null };
    return { items: [...items, item], text: `Added #${item.id}, due ${item.due}${options.due ? '' : ` (${days} days: ${rule ? `what a ${kind} usually takes here` : 'the starting guess'})`}.\n` };
  },
  done(items, options, [id], today) {
    const item = items.find(i => String(i.id) === String(id).replace(/^#/, ''));
    need(item, `There is no item ${id || 'without a number'}.`);
    need(!item.closed, `#${item.id} is already finished.`);
    need(today >= item.opened, `#${item.id} was opened on ${item.opened}, after ${today}.`);
    const next = items.map(i => (i === item ? { ...i, closed: today } : i));
    return { items: next, learn: true, text: `Finished #${item.id} after ${between(item.opened, today)} days.\n` };
  },
  // for a mistake or a practice item. It never counts as a finished job, so nothing is learned from it
  remove(items, options, ids, today) {
    const found = ids.map(id => items.find(i => String(i.id) === String(id).replace(/^#/, ''))), wanted = [...new Set(found)];
    need(ids.length && found.every(Boolean), `There is no item ${ids.find((_, n) => !found[n]) || 'without a number'}. Nothing was removed.`);
    return { items: items.map(i => (wanted.includes(i) ? { ...i, removed: today } : i)), text: `Removed ${wanted.map(i => `#${i.id}`).join(', ')}.\n` };
  },
};
async function tracker(options, [action = 'list', ...rest]) {
  need(Object.hasOwn(ACTIONS, action), `The tracker can: ${Object.keys(ACTIONS).join(', ')}.`);
  const today = options.today || localToday();
  need(isDate(today), '--today has to be a real date like 2027-02-01.');
  const run = () => {
    const all = read(), gone = all.filter(i => i.removed), r = ACTIONS[action](all.filter(i => !i.removed), options, rest, today, all);
    if (r.items) saveJson(FILE, { items: [...gone, ...r.items].sort((a, b) => a.id - b.id) }); // a removed item stays in the file, so its number isn't used again
    return { code: 0, text: r.text + (r.learn ? learnTracker(r.items).text : '') };
  };
  return action === 'list' ? run() : locked('tracker', run);
}

module.exports = { tracker, learnTracker, learnKind };
