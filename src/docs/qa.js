// Retrieval and answer engine for the condo document Q&A agent. Pure functions, no DOM.
(function (root) {
const STOP = new Set('a an the and or but if of to in on at by for from with without as is are was were be been being do does did can could may might must shall should will would i me my mine we our you your it its this that these those there here what which who whom whose when where why how much many any some all no not yes am have has had get got allowed permitted allow permit ok okay please tell know about into than then so up down out over under just also only very more most each per run use using need want happen happens put make take go going goes coming long mean lot like condo condos condominium'.split(' '));
// Concept groups: a phrase in the text adds a concept token, so different words for one idea match.
const BASE_CONCEPTS = [
 ['pet', /\b(pets?|dogs?|cats?|animals?|puppy|kittens?|birds?|fish)\b/g],
 ['bbq', /\b(bbqs?|barbe?cues?|grills?|propane|charcoal)\b/g],
 ['shortstay', /\b(airbnb|vrbo|short[- ]term|booking platforms?|nightly rentals?)\b/g],
 ['lease', /\b(lease[sd]?|leasing|rent(ing)? (it |my unit )?out|tenants?|landlord)\b/g],
 ['move', /\b(mov(e|es|ing|ers?)|move[- ]in|move[- ]out|deliver(y|ies))\b/g],
 ['cost', /\b(fees?|costs?|charges?|prices?|how much|deposit)\b/g],
 ['fees', /\b(condo fees?|maintenance fees?|common expenses?|monthly fees?)\b/g],
 ['increase', /\b(increas(e|es|ed|ing)|going up|go up|rais(e|es|ed|ing)|higher)\b/g],
 ['noise', /\b(nois(e|y)|quiet|loud|music(al)?|instruments?)\b/g],
 ['reno', /\b(renos?|renovat(e|es|ion|ions|ing)|contractors?|construction|flooring)\b/g],
 ['smoke', /\b(smok(e|es|ing)|vap(e|es|ing)|cannabis|weed|marijuana|cigarettes?)\b/g],
 ['deduct', /\b(deductibles?)\b/g],
 ['water', /\b(leak(s|ed|ing|y)?|flood(s|ed|ing)?|water)\b/g],
 ['window', /\b(windows?)\b/g],
 ['business', /\b(business|home office|work from home|clients?|customers?)\b/g],
 ['visitor', /\b(visitors?|guests?)\b/g],
 ['park', /\b(park(ing|ed)?|cars?|vehicles?)\b/g],
 ['bike', /\b(bikes?|bicycles?|e-?bikes?)\b/g],
 ['board', /\b(board|directors?)\b/g],
 ['late', /\b(late|arrears|overdue|unpaid|behind on)\b/g],
 ['records', /\b(records?|minutes)\b/g],
 ['special', /\b(special assessments?)\b/g],
 ['elevator', /\b(elevators?|lifts?)\b/g],
 ['reserve', /\b(reserve fund|reserves?)\b/g],
 ['party', /\b(party room|parties|party|events?)\b/g],
 ['amenity', /\b(amenit(y|ies)|gym|pool|fitness|guest suites?)\b/g],
 ['garbage', /\b(garbage|trash|chute|recycling|organics)\b/g],
 ['screen', /\b(privacy screens?|enclos(e|ed|ure)|railings?)\b/g],
 ['balcony', /\b(balcon(y|ies)|terraces?|patio)\b/g],
 ['insure', /\b(insur(e|ed|ance))\b/g],
 ['repair', /\b(repair(s|ed|ing)?|fix(es|ed|ing)?|maint(ain|ains|enance))\b/g],
 ['meeting', /\b(meetings?|agm|vote|voting|proxy)\b/g],
 ['budget', /\b(budget|2027)\b/g],
 ['replace', /\b(replac(e|ed|es|ing|ement)|moderniz(e|ed|ation)|renew(al)?|redo(ne)?)\b/g],
 ['who', /\b(who|responsible|liable)\b/g],
 // general words for the same idea, kept because they found more right pages in real condo and strata rules
 ['alterations', /\b(alter(s|ing|ation|ations)?|renovat(e|es|ion|ions|ing)|renos?|remodel(l?ing)?)\b/g],
 ['fine', /\b(fin(e|es|ed)|penalt(y|ies)|contraven(e|es|ed|tion|tions)|break(ing)? (a|the) (by-?law|rule)s?|breach(es)?)\b/g],
 ['blinds', /\b(curtains?|drap(es|eries|ery)|blinds?|window coverings?)\b/g],
 ['disposal', /\b(garbage|trash|refuse|rubbish|waste|dispos(e|ed|al|ing)|discard(ed)?|throw(ing)? (out|away)|dump(ed|ing)?)\b/g],
 ['gym', /\b(gym|fitness|exercise|weight room|work ?out)\b/g],
 ['night', /\b(night|nighttime|evening|quiet hours?|(10|11)(:\d\d)? ?p\.?m)\b/g],
 ['floor', /\b(floor(ing|s)?|carpet(s|ing)?|hardwood|laminate|tiles?|underlay)\b/g],
 ['antenna', /\b(satellite|antennas?|dish(es)?|aerials?)\b/g],
 ['furniture', /\b(furniture|mattress(es)?|appliances?|couch(es)?|sofas?|household (goods|items|refuse|garbage))\b/g],
 ['rooms', /\b((party|amenity|social|meeting|recreation|games|common) rooms?|lounge|club ?house)\b/g],
 ['smoking', /\b(marijuana|marihuana|cannabis|weed|smok(e|es|ing)|vap(e|es|ing|our|or)|e-?cigarettes?)\b/g],
 ['stays', /\b(airbnb|vrbo|short[- ]term|vacation rentals?|hotels?|licen[cs]es? to occupy|temporary accommodation)\b/g],
 ['storage', /\b(stor(e|es|ed|age|ing)|kept|keep(ing)?)\b/g],
 ['guests', /\b(friends?|guests?|visitors?|invitees?)\b/g],
 ['washer', /\b(washing machines?|washers?|dishwashers?|appliances?)\b/g],
 ['trades', /\b(business(es)?|commercial|day ?cares?|home[- ]based|professions?|trades?)\b/g],
 ['wildlife', /\b(pigeons?|seagulls?|rodents?|wildlife|squirrels?|raccoons?|birds?)\b/g],
 ['entry', /\b(enter(s|ing|ed)?|entry|access|inspect(ion|ions|ing)?)\b/g],
 ['fire', /\b(fires?|fireworks?|candles?|flammables?|inflammable|explosives?|fireplaces?)\b/g],
 ['petwaste', /\b(poop|excrement|feces|faeces|droppings|pet waste|defecat(e|es|ed|ing|ion))\b/g],
 ['halls', /\b(hallways?|corridors?|lobb(y|ies)|stairwells?|stairs|walkways?)\b/g],
 ['trailers', /\b(rvs?|recreational vehicles?|trailers?|boats?|campers?|motor ?homes?)\b/g],
 ['council', /\b(council|council members?|board|directors?)\b/g],
 ['reptiles', /\b(snakes?|reptiles?|lizards?|exotic|spiders?)\b/g],
 ['fixing', /\b(repair(s|ing)?|mechanical|fix(ing)?|oil changes?|servic(e|ing))\b/g],
];
// extra: [id, regex] concepts learned from corrections
function create(extra = []) {
const CONCEPTS = [...BASE_CONCEPTS, ...extra];
function stem(w) {
 if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
 if (w.length > 4 && /(ss|x|ch|sh)es$/.test(w)) return w.slice(0, -2);
 if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
 if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
 if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
 return w;
}
function norm(s) { return String(s).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"'); }
function tokens(text) {
 const t = norm(text), out = [];
 for (const m of t.matchAll(/[a-z0-9][a-z0-9'.-]*/g)) {
  let w = m[0].replace(/'s$/, '').replace(/[.'-]+$/, '');
  if (!w || STOP.has(w)) continue;
  for (const part of w.split('-')) if (part && !STOP.has(part)) out.push(stem(part));
 }
 for (const [id, re] of CONCEPTS) { const n = (t.match(re) || []).length; for (let i = 0; i < n; i++) out.push('#' + id); }
 return out;
}
function sentences(text) { return String(text).match(/[^.!?]+(?:\.(?=\s|$)|[!?]|$)(?:\s+|$)|[^.!?]+\.\d[^.!?]*\./g)?.map(s => s.trim()).filter(Boolean) || [text]; }
function splitSentences(text) {
 // split on '. ' followed by a capital letter, keeping amounts like $0.71 together
 return String(text).split(/(?<=[.!?])\s+(?=[A-Z$0-9])/).map(s => s.trim()).filter(Boolean);
}

function buildIndex(docs) {
 const chunks = [];
 docs.forEach(d => d.pages.forEach(p => p.sections.forEach((s, i) => chunks.push({ id: `${d.id}:${p.n}:${i}`, doc: d.id, docTitle: d.title, short: d.short || d.title, page: p.n, section: s.h, text: s.t, toks: tokens((d.title + '. ') + (s.h ? s.h + '. ' : '') + s.t) }))));
 const df = {}; chunks.forEach(c => { c.tf = {}; c.toks.forEach(t => c.tf[t] = (c.tf[t] || 0) + 1); Object.keys(c.tf).forEach(t => df[t] = (df[t] || 0) + 1); c.len = c.toks.length; });
 const N = chunks.length, avg = chunks.reduce((a, c) => a + c.len, 0) / Math.max(1, N);
 const idf = t => Math.log(1 + (N - (df[t] || 0) + .5) / ((df[t] || 0) + .5));
 return { docs, chunks, df, N, avg, idf };
}
function search(ix, query, k = 5) {
 const q = [...new Set(tokens(query))];
 const k1 = 1.2, b = .75;
 const scored = ix.chunks.map(c => {
  let s = 0; const hit = [];
  for (const t of q) { const f = c.tf[t]; if (!f) continue; const w = ix.idf(t) * (t[0] === '#' ? 1.1 : 1); s += w * f * (k1 + 1) / (f + k1 * (1 - b + b * c.len / ix.avg)); hit.push(t); }
  return { c, score: s, hit };
 }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
 return { terms: q, results: scored.slice(0, k) };
}
// The question as units of meaning: each content word with the concepts it triggers, so "Airbnb" counts as covered by "short-term rentals".
function units(query) {
 const t = norm(query), out = [], seen = new Set();
 for (const m of t.matchAll(/[a-z0-9][a-z0-9'.-]*/g)) {
  const w = m[0].replace(/'s$/, '').replace(/[.'-]+$/, '');
  if (!w || STOP.has(w)) continue;
  const u = new Set(); w.split('-').forEach(p => p && !STOP.has(p) && u.add(stem(p)));
  for (const [id, re] of CONCEPTS) { re.lastIndex = 0; if (new RegExp(re.source).test(w)) { u.add('#' + id); seen.add(id); } }
  if (u.size) out.push([...u]);
 }
 // a phrase concept ("condo fees") joins the unit of a word inside it, instead of counting as a new idea
 for (const [id, re] of CONCEPTS) {
  if (seen.has(id)) continue;
  for (const m of t.matchAll(new RegExp(re.source, 'g'))) {
   const ws = m[0].split(/\s+/).map(x => stem(x.replace(/[.'-]+$/, '')));
   const u = out.find(u => ws.some(w => u.includes(w)));
   if (u) u.push('#' + id); else out.push(['#' + id]);
   break;
  }
 }
 return out;
}
function coverage(ix, query, c) {
 let tot = 0, got = 0;
 for (const u of units(query)) {
  const known = u.filter(t => ix.df[t]);
  const w = known.length ? Math.max(...known.map(t => ix.idf(t))) : Math.log(1 + ix.N * 2);
  tot += w; if (u.some(t => c.tf[t])) got += w;
 }
 return tot ? got / tot : 0;
}
function bestSentences(ix, question, c, max = 2) {
 const us = units(question);
 const wt = u => { const k = u.filter(t => ix.df[t]); return k.length ? Math.max(...k.map(t => ix.idf(t))) : 0; };
 const ss = splitSentences(c.text).map((s, i) => {
  const tf = {}; tokens(s).forEach(t => tf[t] = 1);
  let sc = 0; us.forEach(u => { if (u.some(t => tf[t])) sc += wt(u); });
  return { s, i, sc };
 });
 const top = ss.slice().sort((a, b) => b.sc - a.sc || a.i - b.i);
 if (!top.length || top[0].sc <= 0) return [ss[0]?.s].filter(Boolean);
 const pick = [top[0]];
 if (max > 1 && top[1] && top[1].sc >= top[0].sc * .6) pick.push(top[1]);
 return pick.sort((a, b) => a.i - b.i).map(x => x.s);
}
const RULES = { minScore: 3.2, minCover: .5 };
// The question's words that a passage doesn't use in any form, so the reader can be told
function missingWords(ix, question, c) {
 const missing = units(question).filter(u => !u.some(t => c.tf[t])).flat();
 return [...new Set(norm(question).match(/[a-z0-9][a-z0-9'.-]*/g) || [])].map(w => w.replace(/'s$/, '').replace(/[.'-]+$/, '')).filter(w => w && !STOP.has(w) && w.split('-').some(p => missing.includes(stem(p))));
}
function answer(ix, question, opts = {}) {
 const steps = [];
 let r = search(ix, question, 5);
 steps.push({ tool: 'search_documents', args: { query: question }, results: r.results });
 // rerank: prefer the passage that covers the most of the question, not just the one with the most matching words
 r.results.forEach(x => x.cov = coverage(ix, question, x.c));
 const ranked = r.results.slice().sort((a, b) => b.score * (.4 + b.cov) - a.score * (.4 + a.cov));
 let top = ranked[0], cov = top ? top.cov : 0;
 steps[0].ranked = ranked;
 // the score floor is tuned for a full document set; a handful of passages makes BM25 scores small, so coverage alone decides there
 const floor = ix.chunks.length < 20 ? 0 : RULES.minScore;
 const ok = () => top && top.score >= floor && cov >= RULES.minCover;
 if (!ok() && r.terms.length) {
  // second try: search with only the words that exist in the documents
  const known = r.terms.filter(t => ix.df[t]);
  const unknown = r.terms.filter(t => !ix.df[t] && t[0] !== '#');
  steps.push({ note: 'retry', unknown });
 }
 if (!ok()) return { status: 'none', question, terms: r.terms, top, cov, steps, related: r.results.slice(0, 2) };
 // quotes: best sentences from the top passage, plus the second passage if it is nearly as strong and covers the question too
 const quotes = bestSentences(ix, question, top.c).map(s => ({ doc: top.c.doc, page: top.c.page, section: top.c.section, quote: s }));
 const second = ranked[1];
 if (second && second.score >= top.score * .8 && coverage(ix, question, second.c) >= RULES.minCover && second.c.id !== top.c.id)
  bestSentences(ix, question, second.c, 1).forEach(s => quotes.push({ doc: second.c.doc, page: second.c.page, section: second.c.section, quote: s }));
 return { status: 'answer', question, terms: r.terms, top, cov, steps, quotes };
}
function pageText(ix, doc, page) {
 const d = ix.docs.find(x => x.id === doc); const p = d && d.pages.find(x => x.n === Number(page));
 return p ? p.sections.map(s => (s.h ? s.h + '\n' : '') + s.t).join('\n\n') : null;
}
// Amounts stay in one piece ("1,850" is 1850, "0.71" is 0p71), so "$50" can't be found inside "$500" or "$1" inside "$1,850".
const squash = s => norm(s).replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/(\d)\.(?=\d)/g, '$1p').replace(/[^\p{L}\p{N}$%]+/gu, ' ').trim();
const hasWords = (text, q) => ` ${squash(text)} `.includes(` ${q} `);
// a word split at the end of a line: "stor- age"
const joinLines = s => s.replace(/(\p{Ll})- (?=\p{Ll})/gu, '$1');
function verifyQuote(ix, doc, page, quote) {
 const t = pageText(ix, doc, page); if (!t || !quote) return false;
 const q = squash(quote); return q.includes(' ') && (hasWords(t, q) || hasWords(joinLines(t), q)); // one word on its own proves nothing
}
// The whole sentence a quote was cut from, or null when the quote already is one.
function fullSentence(ix, doc, page, quote) {
 const q = squash(quote), s = splitSentences(pageText(ix, doc, page) || '').find(x => hasWords(x, q) || hasWords(joinLines(x), q));
 return s && squash(s) !== q && squash(joinLines(s)) !== q ? s.replace(/\s+/g, ' ') : null;
}
function evaluate(ix, set) {
 return set.map(e => {
  const a = answer(ix, e.q), r = a.steps[0].ranked || [];
  const rank = e.none ? null : r.findIndex(x => x.c.doc === e.doc && x.c.page === e.page);
  const answered = a.status === 'answer';
  let outcome;
  if (e.none) outcome = answered ? 'wrong' : 'refused';
  else if (!answered) outcome = 'missed';
  else outcome = a.top.c.doc === e.doc && a.top.c.page === e.page ? 'right' : 'wrong';
  return { q: e.q, expect: e.none ? null : { doc: e.doc, page: e.page }, none: !!e.none, rank: rank == null ? null : rank, got: answered ? { doc: a.top.c.doc, page: a.top.c.page } : null, outcome, score: a.top ? a.top.score : 0, cov: a.cov };
 });
}
// Turn page texts (e.g. from a PDF) into the same shape as the sample documents
function docFromPages(id, title, pageTexts) {
 return { id, title, short: title.length > 22 ? title.slice(0, 20) + '…' : title, pages: pageTexts.map((txt, i) => {
  const paras = String(txt).replace(/\r/g, '').split(/\n\s*\n|(?<=\.)\s*\n(?=[A-Z0-9])/).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x.length > 2);
  const sections = []; let cur = '', h = '';
  const flush = () => { if (cur.trim()) sections.push({ h, t: cur.trim() }); else if (h) sections.push({ h: '', t: h }); cur = ''; h = ''; };
  for (const p of paras) {
   // a short line with no closing punctuation reads as a heading and starts a new section
   if (p.length < 70 && !/[.!?:;,]$/.test(p) && p.split(' ').length <= 10) { flush(); h = p; continue; }
   if ((cur + ' ' + p).split(' ').length > 110 && cur) { const hh = h; flush(); h = hh; cur = p; } else cur += ' ' + p;
  }
  flush();
  return { n: i + 1, sections: sections.length ? sections : [{ h: '', t: '(No text on this page. It may be a scanned image.)' }] };
 }) };
}
return { units, tokens, stem, search, answer, missingWords, buildIndex, evaluate, verifyQuote, fullSentence, pageText, splitSentences, docFromPages, RULES, coverage };
}
const api = { create, ...create() };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CondoQA = api;
})(typeof self !== 'undefined' ? self : this);
