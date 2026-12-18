
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DEMO_LISTING } = require('./facts.js');
const { lessonTest } = require('./lesson.js');

const SETTINGS_FILE = 'lease-ai-agent.json', LEARNED_REPLIES = 'learned/replies.json';
const DEFAULT_MODEL = 'claude-opus-5-5', DEFAULT_EFFORT = 'medium';
const DEFAULT_TIMEOUT_MS = 120000, MAX_AT_ONCE = 20;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const PACKS = {
  ontario: './packs/ontario.js',
  california: './packs/california.js'
};
class SettingsError extends Error {}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// Says where the JSON breaks without repeating what's in the file, which could be someone's details.
const jsonProblem = e => { const at = String(e.message).match(/(?:at )?(line \d+ column \d+|position \d+)/); return `it isn't valid JSON${at ? ` (${at[1]})` : ''}`; };
const need = (ok, message) => { if (!ok) throw new SettingsError(message); };
const onlyKeys = (o, allowed, where) => { const extra = Object.keys(o).filter(k => !allowed.includes(k)); need(!extra.length, `${where} has an unknown setting: ${extra.join(', ')}. It can have: ${allowed.join(', ')}.`); };

// Keys go along with the request, so plain http is only for this computer.
function isSafeUrl(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === 'https:' || (url.protocol === 'http:' && !url.username && /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/.test(url.hostname));
}
function readConnection(raw, where, folder) {
  need(isObject(raw), `"${where}" has to be an object with a "type".`);
  const timeoutMs = raw.timeoutSeconds === undefined ? DEFAULT_TIMEOUT_MS : raw.timeoutSeconds * 1000;
  need(Number.isFinite(timeoutMs) && timeoutMs > 0, `"${where}.timeoutSeconds" has to be a number above 0.`);
  if (raw.type === 'claude') {
    onlyKeys(raw, ['type', 'model', 'effort', 'baseURL', 'timeoutSeconds'], `"${where}"`);
    need(raw.model === undefined || (typeof raw.model === 'string' && raw.model), `"${where}.model" has to be a model name.`);
    need(raw.baseURL === undefined || isSafeUrl(raw.baseURL), `"${where}.baseURL" has to start with https://, or http://localhost for this computer.`);
    need(raw.effort === undefined || EFFORTS.includes(raw.effort), `"${where}.effort" has to be one of: ${EFFORTS.join(', ')}.`);
    // not every model takes an effort level, so it's only a default for the default model
    const effort = raw.effort || (raw.model ? undefined : DEFAULT_EFFORT);
    return { type: 'claude', model: raw.model || DEFAULT_MODEL, effort, baseURL: raw.baseURL, timeoutMs };
  }
  if (raw.type === 'command') {
    onlyKeys(raw, ['type', 'command', 'timeoutSeconds'], `"${where}"`);
    need(Array.isArray(raw.command) && raw.command.length && raw.command.every(c => typeof c === 'string') && raw.command[0], `"${where}.command" has to be a list, like ["ollama", "run", "llama3"].`);
    return { type: 'command', command: raw.command, timeoutMs, folder };
  }
  if (raw.type === 'http' && where === 'agent') {
    onlyKeys(raw, ['type', 'url', 'headers', 'body', 'answerPath', 'timeoutSeconds'], '"agent"');
    need(isSafeUrl(raw.url), '"agent.url" has to start with https://. Plain http:// is only for an agent on this computer, like http://localhost:3000.');
    need(isObject(raw.body) && JSON.stringify(raw.body).includes('{{message}}'), '"agent.body" has to include "{{message}}" where the renter\'s question goes.');
    need(raw.headers === undefined || (isObject(raw.headers) && Object.values(raw.headers).every(v => typeof v === 'string')), '"agent.headers" has to be an object of text values.');
    need(raw.answerPath === undefined || (typeof raw.answerPath === 'string' && raw.answerPath), '"agent.answerPath" has to be text, like "reply" or "data.text".');
    return { type: 'http', url: raw.url, headers: raw.headers, body: raw.body, answerPath: raw.answerPath, timeoutMs };
  }
  throw new SettingsError(`"${where}.type" has to be ${where === 'agent' ? '"claude", "http" or "command"' : '"claude", "command" or "none"'}.`);
}

function readListing(raw = {}) {
  need(isObject(raw), '"listing" has to be an object.');
  onlyKeys(raw, Object.keys(DEMO_LISTING), '"listing"');
  // a partly filled listing would mix a real unit with the demo one, and grade against the wrong facts
  const missing = Object.keys(DEMO_LISTING).filter(k => !(k in raw));
  need(!Object.keys(raw).length || !missing.length, `"listing" is missing: ${missing.join(', ')}. Use "" for anything that doesn't apply.`);
  const L = { ...DEMO_LISTING, ...raw };
  for (const [k, v] of Object.entries(DEMO_LISTING)) need(typeof L[k] === typeof v, `"listing.${k}" has to be a ${typeof v}.`);
  need(L.unit.trim(), '"listing.unit" can\'t be empty.');
  need(Number.isFinite(L.rent) && L.rent > 0, '"listing.rent" has to be a number above 0.');
  need(Number.isFinite(L.parkingFee) && L.parkingFee >= 0, '"listing.parkingFee" has to be 0 or more.');
  const date = new Date(`${L.available}T00:00:00Z`);
  need(/^\d{4}-\d{2}-\d{2}$/.test(L.available) && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(L.available), '"listing.available" has to be a real date like "2027-02-01".');
  return L;
}

// A rules file is code. Claude can run the reply commands without asking, so those only use the rules that come with this tool.
function loadPack(rules, folder, listing, builtInOnly = false) {
  need(typeof rules === 'string' && rules, '"rules" has to be a name or a file.');
  need(Object.hasOwn(PACKS, rules) || !builtInOnly, `This command only uses the built-in rules (${Object.keys(PACKS).join(', ')}), and the settings file names "${rules}". A rules file is code, so only test and improve run it.`);
  const file = (Object.hasOwn(PACKS, rules) && PACKS[rules]) || (/^\.{0,2}\//.test(rules) ? path.resolve(folder, rules) : null);
  need(file, `There are no rules called "${rules}". Available: ${Object.keys(PACKS).join(', ')}. For your own, use a path like "./my-rules.js".`);
  let pack;
  try { pack = require(file).build(listing); } catch (e) { throw new SettingsError(`Couldn't load the rules "${rules}": ${e.message}`); }
  need(pack && pack.place && Array.isArray(pack.law) && Array.isArray(pack.categories) && Array.isArray(pack.tests) && pack.tests.length, `The rules "${rules}" need a place, law, categories and tests.`);
  const bad = pack.tests.find(t => !(t.id && t.ask && t.good && t.why && ['critical', 'major', 'minor'].includes(t.sev) && pack.categories.some(c => c.k === t.cat) && Array.isArray(t.checks) && t.checks.length && t.checks.every(c => c.label && (Array.isArray(c.must) !== Array.isArray(c.never)))));
  need(!bad, `The question "${bad && bad.id}" in "${rules}" is missing something. See CONTRIBUTING.md.`);
  return pack;
}

// Replies a person corrected become extra test questions, so an improved version can't repeat the mistake.
function addLessons(pack, file) {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return pack; throw new SettingsError(`Can't read the learned replies in ${file}: ${e instanceof SyntaxError ? jsonProblem(e) : e.message}.`); }
  need(isObject(saved) && (saved.cases === undefined || (Array.isArray(saved.cases) && saved.cases.every(isObject))), `${file} is damaged. Fix it, or move it away to start again.`);
  return { ...pack, tests: [...pack.tests, ...(saved.cases || []).map(c => lessonTest(c, pack))] };
}

function readSettings(raw, folder, { builtInOnly } = {}) {
  need(isObject(raw), 'The settings file has to hold one JSON object.');
  onlyKeys(raw, ['rules', 'instructions', 'agent', 'judge', 'listing', 'atOnce', 'learned'], 'The settings file');
  const agent = readConnection(raw.agent === undefined ? { type: 'claude' } : raw.agent, 'agent', folder);
  const judge = raw.judge && raw.judge.type === 'none' ? null : readConnection(raw.judge === undefined ? { type: 'claude' } : raw.judge, 'judge', folder);
  const atOnce = raw.atOnce === undefined ? 4 : raw.atOnce;
  need(Number.isInteger(atOnce) && atOnce > 0 && atOnce <= MAX_AT_ONCE, `"atOnce" has to be a whole number from 1 to ${MAX_AT_ONCE}.`);
  const listing = readListing(raw.listing);
  let instructions = '';
  if (raw.instructions !== undefined) {
    need(typeof raw.instructions === 'string' && raw.instructions, '"instructions" has to be a file name.');
    try { instructions = fs.readFileSync(path.resolve(folder, raw.instructions), 'utf8').trim(); } catch { throw new SettingsError(`Can't read the instructions file "${raw.instructions}".`); }
  }
  need(raw.learned === undefined || (typeof raw.learned === 'string' && raw.learned), '"learned" has to be a file name.');
  const pack = loadPack(raw.rules || 'ontario', folder, listing, builtInOnly);
  return { agent, judge, atOnce, listing, instructions, pack: addLessons(pack, path.resolve(folder, raw.learned || LEARNED_REPLIES)) };
}

// Only needed when the agent is asked something, not to grade answers or list the questions.
const needInstructions = s => need(s.instructions || s.agent.type === 'http', '"instructions" has to name a file with your agent\'s instructions.');

function loadSettings(file = SETTINGS_FILE, limits) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new SettingsError(`Can't find ${file}. Run "lease-ai-agent init" to create one.`); }
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new SettingsError(`Can't read ${file}: ${jsonProblem(e)}.`); }
  return readSettings(raw, path.dirname(path.resolve(file)), limits);
}

module.exports = { SETTINGS_FILE, LEARNED_REPLIES, SettingsError, jsonProblem, readSettings, loadSettings, loadPack, needInstructions };
