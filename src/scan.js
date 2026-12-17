'use strict';
/* Reads scanned PDF pages on this computer. No page is sent anywhere: the reader and its English word list are installed packages.
   Reading takes a second or more a page, so it's done once, by the scan command, and what it read is kept for the other agents. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { SettingsError } = require('./settings.js');
const { readBytes, readPages, isScanned, readJson, saveJson, checkInside, SCANS } = require('./files.js');

const VERSION = 1; // raise it when the reading changes, so old results aren't used
const SHORT_SIDE = 1700, LONG_SIDE = 5000; // about 200 dots an inch on a letter page
const HARD = 70, SIDEWAYS = 60; // out of 100. Below the first, parts are probably wrong. Below the second, try turning the page
const TIME_LIMIT_MS = 90e3, SAVE_EVERY = 8, MAX_WORKERS = 4, MAX_SHOWN = 15;
const need = (ok, message) => { if (!ok) throw new SettingsError(message); };
const isPdf = file => path.extname(file).toLowerCase() === '.pdf';
const hashOf = bytes => crypto.createHash('sha256').update(bytes).digest('hex'), cacheFile = hash => path.join(SCANS, `${hash}.json`);
const MAX_TRIES = 2; // a page that can't be read is tried once more on the next run, then listed as not read
const isWaiting = page => !page || (page.failed > 0 && page.failed < MAX_TRIES), isHard = page => page.confidence < HARD || isScanned(page.text);

function loadScan(hash) {
  const saved = readJson(cacheFile(hash), null);
  return saved && saved.version === VERSION && Array.isArray(saved.todo) && saved.pages && typeof saved.pages === 'object' ? saved : null;
}
// Two runs at once each add their pages to what the other saved
function saveScan(hash, todo, pages) {
  const before = loadScan(hash);
  saveJson(cacheFile(hash), { version: VERSION, todo, pages: { ...(before ? before.pages : {}), ...pages } });
}

/* What the other agents use: a file's pages, with the text of any scanned page that has been read.
   scans: pages whose text came from a scan. unsure: those that were hard to read. unread: pages still to be scanned. */
async function readDocument(file) {
  const { pages, scanned } = await readPages(file), saved = scanned.length && isPdf(file) ? loadScan(hashOf(readBytes(file))) : null;
  const read = n => (saved && saved.pages[n] && !saved.pages[n].failed ? saved.pages[n] : null), scans = scanned.filter(read);
  // a stamp or a heading that was real text is kept, above what was read from the picture
  const textOf = (own, n) => (isScanned(own) ? read(n).text : `${own}\n\n${read(n).text}`);
  return {
    pages: pages.map((t, i) => (scans.includes(i + 1) ? textOf(t, i + 1) : t)), scans,
    unsure: scans.filter(n => isHard(read(n))), unread: scanned.filter(n => !read(n)),
  };
}

// ---------- reading ----------
function tools() {
  try { return { tesseract: require('tesseract.js'), english: require('@tesseract.js-data/eng'), canvas: require('@napi-rs/canvas') }; } catch {
    throw new SettingsError('Reading scans needs three more packages. In a copy of the GitHub folder, run: npm install. Anywhere else, run: npm install tesseract.js @tesseract.js-data/eng @napi-rs/canvas');
  }
}
async function startReaders({ tesseract, english }, count) {
  const scheduler = tesseract.createScheduler();
  for (let i = 0; i < count; i++) {
    // a local word list, and nothing downloaded or stored
    const worker = await tesseract.createWorker('eng', 1, { langPath: english.langPath, gzip: true, cacheMethod: 'none', errorHandler: () => {} });
    await worker.setParameters({ debug_file: '/dev/null' });
    scheduler.addWorker(worker);
  }
  return scheduler;
}
async function drawPage(pdf, n, { canvas }) {
  const { renderPageAsImage } = await import('unpdf'), page = await pdf.getPage(n), { width, height } = page.getViewport({ scale: 1 });
  const scale = Math.min(SHORT_SIDE / Math.min(width, height), LONG_SIDE / Math.max(width, height));
  return canvas.loadImage(Buffer.from(await renderPageAsImage(pdf, n, { canvasImport: async () => canvas, scale })));
}
function turn(image, degrees, { canvas }) {
  const onSide = degrees % 180 !== 0, c = canvas.createCanvas(onSide ? image.height : image.width, onSide ? image.width : image.height), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 2, c.height / 2); x.rotate(degrees * Math.PI / 180); x.drawImage(image, -image.width / 2, -image.height / 2);
  return c.toBuffer('image/png');
}
async function readPage(pdf, n, readers, kit) {
  const image = await drawPage(pdf, n, kit);
  let best = null;
  for (const degrees of [0, 90, 270, 180]) {
    const { data } = await readers.addJob('recognize', turn(image, degrees, kit)), found = { text: data.text.trim(), confidence: Math.round(data.confidence) };
    if (!best || found.confidence > best.confidence) best = found;
    if (best.confidence >= SIDEWAYS || isScanned(best.text)) break; // read well, or there are no words to read
  }
  return best;
}
// Reads this file's remaining pages until the time is up
async function readFile(item, readers, kit, isTimeUp) {
  const { getDocumentProxy } = await import('unpdf'), pdf = await getDocumentProxy(new Uint8Array(readBytes(item.file)), { verbosity: 0 });
  const queue = [...item.left], done = {};
  let problem = null; // a save that fails stops every reader, and is reported once
  const keep = () => { try { saveScan(item.hash, item.todo, done); } catch (e) { problem = e; } };
  const work = async () => {
    while (queue.length && !problem && !isTimeUp()) {
      const n = queue.shift();
      try { done[n] = await readPage(pdf, n, readers, kit); } catch { done[n] = { text: '', confidence: 0, failed: ((item.pages[n] || {}).failed || 0) + 1 }; }
      if (Object.keys(done).length % SAVE_EVERY === 0) keep();
    }
  };
  await Promise.all(Array.from({ length: kit.workers }, work));
  if (Object.keys(done).length && !problem) keep();
  await pdf.loadingTask.destroy(); // frees the memory a long file uses
  if (problem) throw problem;
  return done;
}

// ---------- the command ----------
const INBOX = { onboarding: path.join('inbox', 'onboarding'), docs: path.join('inbox', 'docs') };
function findTarget(name) {
  if (!name) return INBOX.docs;
  need(!['.', '..'].includes(name), 'Add a folder inside inbox/docs, or a customer\'s name.');
  if (/[\\/]/.test(name)) return name;
  return [INBOX.onboarding, INBOX.docs].map(p => path.join(p, name)).find(p => fs.existsSync(p)) || path.join(INBOX.onboarding, name);
}
async function plan(file) {
  const hash = hashOf(readBytes(file)), saved = loadScan(hash);
  // Finding the scanned pages means reading the whole file, so that is remembered too
  const todo = saved ? saved.todo : (await readPages(file)).scanned, pages = saved ? saved.pages : {};
  return { file, hash, todo, pages, left: todo.filter(n => isWaiting(pages[n])) };
}
async function scanNow(options, [name]) {
  const { listFiles, showName } = require('./onboard/index.js'); // loaded here, as the onboarding agent uses this file too
  const target = findTarget(name), { here, real } = checkInside(target), inboxes = Object.values(INBOX).map(p => path.join(here, p));
  need(inboxes.some(p => fs.existsSync(p) && [real, path.dirname(real)].some(r => `${r}${path.sep}`.startsWith(`${fs.realpathSync.native(p)}${path.sep}`))), 'The scan command reads files in inbox/docs or inbox/onboarding.');
  // numbered the way the onboarding agent numbers them, as names can be hidden
  const files = (fs.statSync(real).isDirectory() ? listFiles(target) : [{ file: target }]).map((f, i) => ({ ...f, n: i + 1 })).filter(f => !f.link && isPdf(f.file));
  need(files.length, `There are no .pdf files in ${name ? 'that folder' : target}.`);
  const items = [], failed = [];
  for (const { file, n } of files) { try { items.push({ n, ...await plan(file) }); } catch (e) { if (!(e instanceof SettingsError)) throw e; if (/needs Node/.test(e.message)) throw new SettingsError('Reading PDFs needs Node.js 22 or newer. Update Node.js.'); failed.push(n); } }
  const waiting = items.filter(i => i.left.length), total = items.reduce((a, i) => a + i.todo.length, 0);
  const results = new Map();
  if (waiting.length) {
    const kit = { ...tools(), workers: Math.max(1, Math.min(MAX_WORKERS, os.cpus().length - 1)) }, until = Date.now() + (Number(process.env.LEASE_AI_SCAN_MS) || TIME_LIMIT_MS);
    const readers = await startReaders(kit, kit.workers);
    try { for (const item of waiting) { if (Date.now() >= until) break; results.set(item.n, await readFile(item, readers, kit, () => Date.now() >= until)); } } finally { await readers.terminate(); }
  }
  const shown = items.filter(i => i.todo.length).map(i => {
    const pages = { ...i.pages, ...results.get(i.n) }, read = i.todo.filter(n => pages[n] && !pages[n].failed), hard = read.filter(n => isHard(pages[n])), lost = i.todo.filter(n => pages[n] && pages[n].failed);
    const say = (what, list) => (list.length ? `. ${what}: page ${list.slice(0, MAX_SHOWN).join(', ')}${list.length > MAX_SHOWN ? ` and ${list.length - MAX_SHOWN} more` : ''}` : '');
    return { read: read.length, waiting: i.todo.filter(n => isWaiting(pages[n])).length, line: `  File ${i.n}, ${showName({ name: path.basename(i.file) })}: ${read.length} of ${i.todo.length} scanned pages read${say('Hard to read, blank or a drawing', hard)}${say('COULDN\'T BE READ', lost)}` };
  });
  const sofar = shown.reduce((a, s) => a + s.read, 0), fresh = [...results.values()].reduce((a, r) => a + Object.values(r).filter(p => !p.failed).length, 0), more = shown.some(s => s.waiting), gaps = total - sofar;
  return { code: 0, text: [
    ...(failed.length ? [`COULDN'T OPEN ${failed.length} of ${files.length} PDFs (file ${failed.slice(0, MAX_SHOWN).join(', ')}), so nothing in them was checked.`] : []),
    ...(total ? [`${total} scanned pages in ${shown.length} of ${files.length} PDFs. Read ${fresh} now, ${sofar} of ${total} so far.`] : items.length ? [`The ${items.length} PDFs that opened have no scanned pages.`] : []), ...shown.map(s => s.line),
    ...(more ? ['NOT FINISHED. Run the same command again to carry on.'] : total ? [`Finished${gaps ? `, except ${gaps} pages that couldn't be read. A person has to look at those` : ''}. The document and onboarding agents use this text from now on. Words read from a scan can be wrong, so check numbers and dates on the page.`] : []),
  ].join('\n') + '\n' };
}
// A system error holds the file's full path, and the path can hold a name
const scan = (options, words) => scanNow(options, words).catch(e => { throw e instanceof SettingsError || !e.code ? e : new SettingsError(`A file or folder couldn't be read or written (${e.code}).`); });
module.exports = { scan, readDocument };
