'use strict';
/* The office agents' commands. */
const { rentroll, learnRentroll } = require('./rentroll/index.js');
const { load, undo, locked } = require('./learn.js');
const { SettingsError } = require('./settings.js');

const AGENTS = { rentroll: learnRentroll };
const CAN_UNDO = ['rentroll'];

function progress(name) {
  const m = load(name), last = m.history.slice(-3).map(h => `    ${h.at.slice(0, 10)} ${h.note || `${h.from} to ${h.to} of ${h.of} right${h.kept.length ? `, learned ${h.kept.join(', ')}` : ', nothing new kept'}`}`);
  return [`  ${name}: ${m.rules.length} learned, ${m.cases.length} corrections saved as tests`, ...last].join('\n');
}
async function learn(options, [name, ...rest]) {
  if (!name) return { code: 0, text: `What the agents have learned here:\n${Object.keys(AGENTS).map(progress).join('\n')}\n` };
  if (!Object.hasOwn(AGENTS, name)) throw new SettingsError(`There is no agent called "${name}". Use one of: ${Object.keys(AGENTS).join(', ')}.`);
  if (!options.undo) return locked(name, () => AGENTS[name](options, rest));
  if (!CAN_UNDO.includes(name)) throw new SettingsError(`--undo works for: ${CAN_UNDO.join(', ')}.`);
  const back = await locked(name, () => undo(name));
  return { code: 0, text: back ? `Undid the last change to ${name}. ${back.rules.length} learned and ${back.cases.length} corrections now.\n` : `There is no change to undo for ${name}.\n` };
}

const OFFICE = { rentroll, learn };
const OFFICE_ALLOWED = {
  rentroll: ['sample', 'province', 'map', 'fix', 'date-order', 'as-of', 'sheet', 'last-line', 'remember'],
  learn: ['undo'],
};
const OFFICE_OPTIONS = {
  sample: { type: 'boolean' }, province: { type: 'string' }, map: { type: 'string', multiple: true }, fix: { type: 'string', multiple: true }, 'date-order': { type: 'string' }, 'as-of': { type: 'string' }, sheet: { type: 'string' }, 'last-line': { type: 'string' }, remember: { type: 'boolean' },
  undo: { type: 'boolean' },
};
const OFFICE_HELP = `Office agents (in a copy of the GitHub repository, Claude Code runs them for you: type /lease-ai-agent)
  lease-ai-agent rentroll <file>      Clean a rent roll (.csv, .xlsx) and list what's wrong. Try --sample.
  lease-ai-agent learn                What each agent has learned. Also: learn <agent> <lesson file>, --undo

  rentroll options
  --province <ON|BC|QC>      Whose deposit rules to use (ON)
  --map "Header=field"       Correct a column. Use "none" to keep it as an extra
  --fix "15:rent=1850"       Correct one value: line, field, new value
  --date-order <DMY|MDY|YMD> How to read dates like 03/04/2027
  --as-of <date>             The date of the rent roll
  --sheet "name"             Which sheet of an Excel file, by name or number
  --last-line <number>       Stop reading here, when another table follows
  --remember                 Use these columns next time
  other options
  --sample                   rentroll: use a made-up file
`;
module.exports = { OFFICE, OFFICE_ALLOWED, OFFICE_OPTIONS, OFFICE_HELP };
