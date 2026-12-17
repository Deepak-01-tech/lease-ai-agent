'use strict';
/* The office agents' commands: rent rolls, documents, replies, tracker, onboarding, Yardi reports and learning. */
const { rentroll, learnRentroll } = require('./rentroll/index.js');
const { docs, quotes, learnDocs } = require('./docs/index.js');
const { replyCheck, topics, learnReply } = require('./replies.js');
const { tracker, learnTracker } = require('./tracker.js');
const { onboard, learnOnboard } = require('./onboard/index.js');
const { yardi, learnYardi } = require('./yardi/index.js');
const { scan } = require('./scan.js');
const { load, undo, locked } = require('./learn.js');
const { SettingsError } = require('./settings.js');

const AGENTS = { rentroll: learnRentroll, docs: learnDocs, replies: learnReply, tracker: () => learnTracker(), onboard: () => learnOnboard(), yardi: () => learnYardi() };
const CAN_UNDO = ['rentroll', 'docs', 'replies', 'onboard', 'yardi']; // the tracker only repeats what its finished jobs say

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

const OFFICE = { rentroll, docs, quotes, 'reply-check': replyCheck, topics, tracker, onboard, yardi, scan, learn };
const OFFICE_ALLOWED = {
  rentroll: ['sample', 'province', 'map', 'fix', 'date-order', 'as-of', 'sheet', 'last-line', 'remember'], docs: ['in', 'sample'], quotes: ['in', 'sample'],
  'reply-check': ['about'], topics: [], tracker: ['kind', 'due', 'unit', 'today'], onboard: ['sample', 'as', 'save', 'check', 'remember'], yardi: ['sample', 'as', 'map', 'date-order', 'remember'], scan: [], learn: ['in', 'undo'],
};
const OFFICE_OPTIONS = {
  sample: { type: 'boolean' }, province: { type: 'string' }, map: { type: 'string', multiple: true }, fix: { type: 'string', multiple: true }, 'date-order': { type: 'string' }, 'as-of': { type: 'string' }, sheet: { type: 'string' }, 'last-line': { type: 'string' }, remember: { type: 'boolean' },
  in: { type: 'string' }, about: { type: 'string' }, kind: { type: 'string' }, due: { type: 'string' }, unit: { type: 'string' }, today: { type: 'string' }, undo: { type: 'boolean' }, as: { type: 'string', multiple: true }, save: { type: 'boolean' }, check: { type: 'string' },
};
const OFFICE_HELP = `Office agents (in a copy of the GitHub repository, Claude Code runs them for you: type /lease-ai-agent)
  lease-ai-agent rentroll <file>      Clean a rent roll (.csv, .xlsx) and list what's wrong. Try --sample.
  lease-ai-agent docs "question"      Find the passages that answer it in inbox/docs. Try --sample.
  lease-ai-agent quotes <file>        Check that quotes are really on the pages they name.
  lease-ai-agent reply-check <file>   Check a drafted reply for risky wording. "topics" lists the topics.
  lease-ai-agent tracker              Open work, late first. Also: tracker add "what", tracker done <number>, tracker remove <number>
  lease-ai-agent scan [name]          Read the scanned pages in inbox/docs, or in a customer's files
  lease-ai-agent onboard <customer>   Sort a new customer's files and find what's missing. Try --sample.
  lease-ai-agent yardi <folder>       Check and combine reports exported from Yardi. Try --sample.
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
  onboard options
  --as "3=minutes"            Say what a file is. "3=minutes:council notes" also teaches it the words
  --save --check <code>      Save it all, once a person has approved. The code is in the preview
  --remember                 Learn from the --as corrections
  yardi options
  --as "2=aging"             Say what a report is: rentroll, aging, leases, or skip
  --map "2:Held=deposit"     Correct a column. Use "none" to leave it out
  --date-order, --remember   The same as for rentroll
  other options
  --sample                   rentroll, docs, quotes, onboard, yardi: use made-up files
  --in <folder>              docs, quotes, learn docs: another folder here (inbox/docs)
  --about <topics>           reply-check: topics to check in full, like deposit,pets
  --kind, --unit, --due      tracker add: the kind of job, the unit and the deadline
`;
module.exports = { OFFICE, OFFICE_ALLOWED, OFFICE_OPTIONS, OFFICE_HELP };
