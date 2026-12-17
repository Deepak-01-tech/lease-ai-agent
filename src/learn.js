'use strict';
/* The self-improvement loop every agent here shares. It tries changes, measures each one on every saved case,
   keeps the best only if it beats the current version, then starts the next round from that improved version.
   It changes saved data (word groups, column names, timings, instructions). It never edits code or safety rules. */
const fs = require('node:fs');
const path = require('node:path');
const { SettingsError } = require('./settings.js');
const { readJson, saveJson, OWNER_FOLDER } = require('./files.js');

const MAX_ROUNDS = 20, MAX_HISTORY = 200;
const LOCK_TRIES = 200, LOCK_WAIT_MS = 50;
const FOLDER = 'learned';
const fileFor = agent => path.join(FOLDER, `${agent}.json`);
const EMPTY = { version: 1, rules: [], cases: [], previous: null, history: [] };

function climb({ start, candidates, apply, measure, better, rounds = MAX_ROUNDS }) {
  const first = measure(start), kept = [];
  let best = { state: start, result: first };
  for (let round = 0; round < rounds; round++) {
    const tries = candidates(best).map(change => { const state = apply(best.state, change); return { change, state, result: measure(state) }; });
    const winner = tries.filter(t => better(t.result, best.result)).reduce((a, b) => (!a || better(b.result, a.result) ? b : a), null);
    if (!winner) break;
    best = winner;
    kept.push(winner.change);
  }
  return { state: best.state, before: first, after: best.result, kept };
}

// Results are [{id, ok}]. Better means more cases right and none lost that was right before.
const right = rows => rows.filter(r => r.ok).length;
function betterCases(next, current) {
  const ok = new Map(next.map(r => [r.id, r.ok]));
  return right(next) > right(current) && current.every(r => !r.ok || ok.get(r.id));
}

// Two runs at once would each save over the other, so the second waits for the first.
async function locked(agent, work) {
  const file = path.join(FOLDER, `${agent}.lock`);
  fs.mkdirSync(FOLDER, { recursive: true, mode: OWNER_FOLDER });
  for (let tries = 0; ; tries++) {
    try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); break; } catch (e) {
      if (e.code !== 'EEXIST') throw new SettingsError(`Can't write to the ${FOLDER} folder: ${e.message}`);
      if (tries >= LOCK_TRIES) throw new SettingsError(`Another run is still saving. Try again, and if nothing else is running, delete ${file}.`);
      await new Promise(r => setTimeout(r, LOCK_WAIT_MS));
    }
  }
  try { return await work(); } finally { fs.rmSync(file, { force: true }); }
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
function load(agent) {
  const saved = readJson(fileFor(agent), {}), lists = ['rules', 'cases', 'history'];
  if (!isObject(saved) || lists.some(k => saved[k] !== undefined && !Array.isArray(saved[k])) || (saved.cases || []).some(c => !isObject(c))) throw new SettingsError(`${fileFor(agent)} is damaged. Fix it, or move it away to start again.`);
  return { ...EMPTY, ...saved };
}
// next is {rules, cases}. What was there before is kept for one undo.
function save(agent, before, next, entry) {
  const pick = m => ({ rules: m.rules, cases: m.cases }), changed = JSON.stringify(pick(next)) !== JSON.stringify(pick(before));
  const memory = { ...before, ...pick(next), previous: changed ? pick(before) : before.previous, history: [...before.history, { at: new Date().toISOString(), ...entry }].slice(-MAX_HISTORY) };
  saveJson(fileFor(agent), memory);
  return memory;
}
function undo(agent) {
  const memory = load(agent);
  if (!memory.previous) return null;
  const next = { ...memory, ...memory.previous, previous: null, history: [...memory.history, { at: new Date().toISOString(), note: 'Undid the last change' }].slice(-MAX_HISTORY) };
  saveJson(fileFor(agent), next);
  return next;
}

module.exports = { climb, betterCases, right, load, save, undo, locked, FOLDER };
