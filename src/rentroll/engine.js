/* Rent roll onboarding agent: pure engine (no DOM). Works in browser and Node. */
(function (root) {
  'use strict';

  // ---------- canonical schema ----------
  const FIELDS = [
    { key: 'property', label: 'Property', type: 'text', syn: ['property', 'building', 'bldg', 'prop', 'site', 'complex', 'property name', 'property code', 'building name', 'address', 'property address', 'immeuble', 'adresse', 'propriete', 'batiment'] },
    { key: 'unit', label: 'Unit', type: 'unit', required: true, syn: ['unit', 'apt', 'apartment', 'suite', 'ste', 'unit no', 'unit number', 'apt no', 'unit id', 'door', 'logement', 'appartement', 'app', 'no logement', 'no dapp', 'no dappartement'] },
    { key: 'tenant', label: 'Tenant', type: 'name', syn: ['tenant', 'tenants', 'resident', 'residents', 'occupant', 'occupants', 'lessee', 'name', 'tenant name', 'resident name', 'primary tenant', 'leaseholder', 'locataire', 'locataires', 'nom', 'nom du locataire', 'who'] },
    { key: 'email', label: 'Email', type: 'email', syn: ['email', 'e mail', 'email address', 'contact email', 'courriel', 'adresse courriel'] },
    { key: 'phone', label: 'Phone', type: 'phone', syn: ['phone', 'tel', 'telephone', 'mobile', 'cell', 'phone number', 'contact', 'contact number', 'cellulaire'] },
    { key: 'status', label: 'Status', type: 'status', syn: ['status', 'unit status', 'occupancy', 'occ status', 'lease status', 'state', 'statut', 'etat', 'occupation'] },
    { key: 'lease_start', label: 'Lease start', type: 'date', syn: ['lease start', 'starts', 'start', 'start date', 'lease from', 'from', 'move in', 'move in date', 'commencement', 'lease begin', 'begin date', 'debut du bail', 'debut de bail', 'debut', 'date debut', 'date d entree'] },
    { key: 'lease_end', label: 'Lease end', type: 'date', syn: ['lease end', 'ends', 'end', 'end date', 'lease to', 'to', 'expiry', 'expiration', 'lease expiry', 'term end', 'expires', 'fin du bail', 'fin de bail', 'fin', 'date fin', 'echeance'] },
    { key: 'rent', label: 'Monthly rent', type: 'money', syn: ['rent', 'monthly rent', 'actual rent', 'current rent', 'rent amount', 'charged rent', 'lease rent', 'contract rent', 'monthly charge', 'monthly amount', 'base rent', 'loyer', 'loyer mensuel', 'loyer actuel'] },
    { key: 'market_rent', label: 'Market rent', type: 'money', syn: ['market rent', 'mkt rent', 'asking rent', 'market', 'list rent', 'loyer du marche'] },
    { key: 'deposit', label: 'Deposit held', type: 'money', syn: ['deposit', 'security deposit', 'lmr', 'last month rent', 'last months rent', 'rent deposit', 'lmr deposit', 'deposit held', 'security held', 'damage deposit', 'depot', 'depot de garantie'] },
    { key: 'balance', label: 'Balance owing', type: 'money', syn: ['balance', 'arrears', 'amount owing', 'outstanding', 'ar balance', 'past due', 'owing', 'balance due', 'solde', 'arrerages', 'montant du'] },
    { key: 'bedrooms', label: 'Bedrooms', type: 'beds', syn: ['beds', 'bedrooms', 'br', 'bed', 'bdrm', 'unit type', 'type', 'floorplan', 'floor plan', 'chambres', 'nb chambres', 'type de logement'] },
    { key: 'sqft', label: 'Sq ft', type: 'int', syn: ['sqft', 'sq ft', 'square feet', 'sf', 'area', 'size', 'superficie', 'pi2', 'pieds carres'] },
  ];
  const F = Object.fromEntries(FIELDS.map(f => [f.key, f]));
  // words a French export uses and an English one doesn't
  const FRENCH = new Set(['adresse', 'no dapp', 'no dappartement', 'nom du locataire', 'debut de bail', 'fin de bail', 'immeuble', 'propriete', 'batiment', 'logement', 'appartement', 'no logement', 'locataire', 'locataires', 'nom', 'courriel', 'adresse courriel', 'cellulaire', 'statut', 'etat', 'debut du bail', 'debut', 'date debut', 'date d entree', 'fin du bail', 'fin', 'date fin', 'echeance', 'loyer', 'loyer mensuel', 'loyer actuel', 'loyer du marche', 'depot', 'depot de garantie', 'solde', 'arrerages', 'montant du', 'chambres', 'nb chambres', 'type de logement', 'superficie', 'pi2', 'pieds carres']);
  // amounts that aren't a month's rent, a deposit or a balance, however much the name looks like one
  const OTHER_MONEY = /\b(annual|annually|yearly|year|yr|annuel|annuelle|annualized|annum|weekly|biweekly|week|semaine|hebdomadaire|daily|paid|payment|paye|previous|prior|old|new|proposed|future|ancien|nouveau|subsidy|subsidized|psf|per sq ft|per sqft|per sf|parking|stationnement|storage|locker|pet)\b/;
  // "Rent (incl. parking)" is still the rent
  const otherMoney = norm => OTHER_MONEY.test(norm.replace(/\b(incl|including|includes|included|inclus|y compris|avec|with)\b.*$/, ''));
  const DATE_WORDS = /\b(date|start|starts|end|ends|from|to|begin|begins|commencement|expiry|expires|expiration|move|lease|debut|fin|bail|echeance|entree)\b/;

  const PROVINCES = {
    ON: { name: 'Ontario', cite: 'Residential Tenancies Act, s. 106', maxDeposit: 1, note: 'A rent deposit can be at most one month\u2019s rent.' },
    BC: { name: 'British Columbia', cite: 'Residential Tenancy Act, s. 19', maxDeposit: 0.5, note: 'A security deposit can be at most half a month\u2019s rent.' },
    QC: { name: 'Quebec', cite: 'Civil Code of Qu\u00e9bec, art. 1904', maxDeposit: 0, note: 'A landlord can\u2019t require a deposit beyond the first month\u2019s rent.' },
  };

  // ---------- small helpers ----------
  const deaccent = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const normHeader = s => deaccent(s).toLowerCase().replace(/[#]/g, ' no ').replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\b(no|nbr|num)\b/g, 'no').trim();
  const quoted = v => `\u201c${String(v).replace(/[\u201c\u201d]/g, '"')}\u201d`; // so a quote mark inside a cell can't end the quote early
  const EXCEL_ERROR = /^#(n\/?a|ref!?|value!?|name\??|null!?|num!?|div\/0!?)$/i;
  const blank = v => v == null || String(v).trim() === '' || EXCEL_ERROR.test(String(v).trim()) || /^(-|n\/a|na|null|none|\u2014)$/i.test(String(v).trim());
  const round2 = n => Math.round(n * 100) / 100;
  const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const money = n => n == null ? '' : (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-CA', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let p = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const c = [i];
      for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = c;
    }
    return p[n];
  }
  // "Rent 2026-2027", "Balance as of 12/01/2026" and "Tenant Name(s)" are still rent, balance and tenant name
  const stems = new Map();
  function stemHeader(h) {
    if (!stems.has(h)) stems.set(h, h.replace(/\b(as of|as at|en date du|au)\b.*\d.*$/, '').replace(/\b(\d{1,2} \d{1,2} )?(19|20)\d\d( \d{1,2} \d{1,2})?\b/g, '').split(' ').filter(w => w && w !== 's').map(w => (w.length > 3 ? w.replace(/([^s])s$/, '$1') : w)).join(' '));
    return stems.get(h);
  }
  function headerSim(header, name) {
    return compare(stemHeader(header), stemHeader(name));
  }
  function compare(h, syn) {
    if (!h) return 0;
    if (h === syn) return 1;
    const ht = h.split(' '), st = syn.split(' ');
    const inter = st.filter(t => ht.includes(t)).length;
    const jac = inter / new Set([...ht, ...st]).size;
    let s = jac * 0.9;
    if (inter === st.length && st.length > 0) s = Math.max(s, 0.72 + 0.18 * (st.length / ht.length));
    const short = Math.min(h.length, syn.length), long = Math.max(h.length, syn.length);
    if (short >= 4 && short / long * 0.92 > s) s = Math.max(s, (1 - lev(h, syn) / long) * 0.92);
    return Math.min(1, s);
  }

  // ---------- CSV ----------
  function sniffDelimiter(text) {
    const lines = text.split(/\r?\n/).slice(0, 25).filter(Boolean);
    let best = ',', bs = -1;
    for (const d of [',', ';', '\t', '|']) {
      const counts = lines.map(l => l.split(d).length - 1).filter(c => c > 0);
      // the separator that shows the column names beats the one that's merely common, as in "12, rue Principale"
      const s = (counts.length ? counts.length * median(counts) : 0) + 1e4 * Math.max(0, ...lines.map(l => knownHeaders(l.split(d).map(c => c.trim().replace(/^"|"$/g, ''))))) ;
      if (s > bs) { bs = s; best = d; }
    }
    return best;
  }
  function parseCSV(text, delim) {
    text = text.replace(/^\uFEFF/, '');
    delim = delim || sniffDelimiter(text);
    const rows = []; let row = [], cell = '', q = false, line = 1, from = 0, badQuote = null;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\n') line++;
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else {
            q = false;
            // closed on a later line, with text straight after it: an earlier stray quote mark swallowed the rows between
            if (line > from && i + 1 < text.length && ![delim, '\n', '\r'].includes(text[i + 1])) badQuote = badQuote || from;
          }
        } else cell += ch;
      } else if (ch === '"' && cell === '') { q = true; from = line; }
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    if (q) badQuote = badQuote || from;
    return { rows: rows.map(r => r.map(c => c.trim())), delim, badQuote };
  }

  // ---------- value parsers ----------
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, janv: 1, fev: 2, fevr: 2, mars: 3, avr: 4, mai: 5, juin: 6, juil: 7, aout: 8, oct_: 10, nov_: 11, dec_: 12 };
  const monthOf = w => MONTHS[w] || MONTHS[w.slice(0, 4)] || MONTHS[w.slice(0, 3)];
  function mkDate(y, m, d) {
    if (y < 100) y += y < 70 ? 2000 : 1900;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null;
    if (y < 1950 || y > 2100) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  // order: 'MDY' | 'DMY' | 'YMD' (26-03-01)
  function parseDate(v, order) {
    if (blank(v)) return null;
    let s = deaccent(String(v)).trim().toLowerCase().replace(/\s+00:00(:00)?$/, '').replace(/t00:00:00.*$/, '');
    let m;
    if (/^\d{5}(\.\d+)?$/.test(s)) { const n = +s; if (n > 20000 && n < 80000) { const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5); return mkDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); } return null; }
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return mkDate(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) {
      const a = +m[1], b = +m[2], y = +m[3];
      if (order === 'YMD' && m[3].length === 2) return mkDate(a, b, y);
      if (a > 12) return mkDate(y, b, a);
      if (b > 12) return mkDate(y, a, b);
      return order === 'DMY' ? mkDate(y, b, a) : mkDate(y, a, b);
    }
    if ((m = s.match(/^(\d{1,2})[\s-]+([a-z]{3,9})\.?[\s-,]+(\d{2,4})$/))) { const mo = monthOf(m[2]); return mo ? mkDate(+m[3], mo, +m[1]) : null; }
    if ((m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(st|nd|rd|th)?,?\s+(\d{2,4})$/))) { const mo = monthOf(m[1]); return mo ? mkDate(+m[4], mo, +m[2]) : null; }
    if ((m = s.match(/^(?:le\s+)?(\d{1,2})(?:er)?\s+([a-z]{3,9})\.?\s+(\d{4})$/))) { const mo = monthOf(m[2]); return mo ? mkDate(+m[3], mo, +m[1]) : null; }
    return null;
  }
  const eitherWay = v => { const m = String(v).trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}$/); return !!m && +m[1] <= 12 && +m[2] <= 12 && +m[1] !== +m[2]; };
  // returns {order, ambiguous}
  function detectDateOrder(values) {
    let mdy = 0, dmy = 0, slash = 0;
    // 27-06-30 is June 2027 or the 27th of June 2030. Leases start on the first and end on the last day of a month, which
    // shows the likely reading, but that is a guess, so the person is always asked.
    const cells = values.map(v => String(v || '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/)).filter(Boolean);
    if (cells.length && cells.every(m => m[1].length === 2 && +m[2] <= 12 && m[3].length === 2) && cells.some(m => +m[1] > 12)) {
      if (cells.some(m => +m[1] > 31)) return { order: 'YMD', ambiguous: false, slash: cells.length, evidence: cells.length };
      const edge = (y, m, d) => { const date = mkDate(+y, +m, +d); return !!date && (+d === 1 || +d === new Date(Date.UTC(+date.slice(0, 4), +m, 0)).getUTCDate()); };
      const share = fn => cells.filter(fn).length / cells.length, yearFirst = share(m => edge(m[1], m[2], m[3])), dayFirst = share(m => edge(m[3], m[2], m[1]));
      const clear = Math.max(yearFirst, dayFirst) >= .8 && Math.min(yearFirst, dayFirst) <= .5;
      const recent = cells.every(m => +m[1] >= 20 && +m[1] <= 40);
      return { order: (clear ? yearFirst > dayFirst : recent) ? 'YMD' : 'DMY', ambiguous: true, contested: true, unsure: (!clear || cells.length < 3) && recent, slash: cells.length };
    }
    for (const v of values) {
      const m = String(v || '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
      if (!m) continue; slash++;
      if (+m[1] > 12) dmy++; else if (+m[2] > 12) mdy++;
    }
    if (dmy && !mdy) return { order: 'DMY', ambiguous: false, slash, evidence: dmy };
    if (mdy && !dmy) return { order: 'MDY', ambiguous: false, slash, evidence: mdy };
    if (mdy && dmy) return { order: 'MDY', ambiguous: true, mixed: true, slash };
    return { order: 'MDY', ambiguous: slash > 0, slash };
  }
  function parseMoney(v) {
    if (blank(v)) return null;
    let s = String(v).trim().replace(/\u00a0/g, ' ');
    if (/^\$\s*-\s*$/.test(s)) return 0; // how Excel's accounting format shows zero
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
    s = s.replace(/\b(cad|usd|ca)\b/gi, '').replace(/[$\s]/g, '').replace(/^\+/, '');
    if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
    if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 1.850 is 1850 where a dot marks thousands
    else s = s.replace(/,/g, '');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const n = round2(parseFloat(s));
    return neg ? -n : n;
  }
  function parseInt2(v) {
    if (blank(v)) return null;
    const s = String(v).replace(/[,\s]/g, '').replace(/(sq\.?ft|sf|pi2|ft2)$/i, '');
    return /^\d+(\.0+)?$/.test(s) ? Math.round(+s) : null;
  }
  // "approx 700", "650.5": read when there's one clear number
  function parseSqft(v) { const found = blank(v) ? [] : String(v).replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(\.\d+)?/g) || []; return parseInt2(v) ?? (found.length === 1 ? Math.round(+found[0]) : null); }
  // 4.5 is a Quebec room count. Anywhere else a half is usually a bathroom, so it's left for a person.
  function parseBeds(v, quebec = true) {
    if (blank(v) || (!quebec && /^\d[.,]5$/.test(String(v).trim()))) return null;
    const s = deaccent(String(v)).toLowerCase().trim().replace(/\s*\u00bd/g, ' 1/2').replace(/^(\d)[.,]5$/, '$1 1/2');
    if (/^(bach|bachelor|studio|stdo|0\s*br|jr|junior)/.test(s)) return 0;
    let m = s.match(/^(\d)\s*1\/2/); if (m) return Math.max(0, +m[1] - 2); // QC style "4 1/2" = 2 bedrooms
    m = s.match(/^(\d)\s*(\+|\s*plus)?\s*(den|d)?\s*(br|bd|bdr|bdrm|bed|beds|bedroom|bedrooms|ch|chambres?|cc)?\b/);
    if (m) return +m[1];
    m = s.match(/(\d)\s*(br|bed|bdrm|ch)/); if (m) return +m[1];
    return null;
  }
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
  function parsePhone(v) {
    if (blank(v)) return null;
    let d = String(v).replace(/\D/g, '');
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    if (d.length !== 10) return { ok: false, raw: String(v) };
    return { ok: true, val: `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` };
  }
  const STATUS = [
    ['Occupied', /^(occ|occupied|o|leased|current|active|rented|in place|occupied no notice|occupe|occupee|loue|mtm|month to month|month-to-month|m2m)$/],
    ['Notice given', /^(ntv|notice|notice given|on notice|vacating|n|avis|avis de depart|depart|notice to vacate|(occupied |occ )?(ntv|ntvl|notice)( (un)?rented)?)$/],
    ['Vacant', /^(vac|vacant|v|empty|available|avail|unrented|libre|disponible|vacant (un)?rented( (not )?ready)?)$/],
    ['Offline', /^(down|offline|model|admin|renovation|reno|renov|renovations|hors service|en renovation|non louable)$/],
  ];
  // In a column called "Occupied" or "Vacant", Y and N answer that question instead of being codes.
  function parseStatus(v, header = '') {
    if (blank(v)) return null;
    const s = deaccent(String(v)).toLowerCase().trim().replace(/[._-]/g, ' ').replace(/\s+/g, ' ');
    const asks = header.match(/\b(occupied|occupe|occupee|leased|rented|loue)\b/) ? ['Occupied', 'Vacant'] : /\b(vacant|vacancy|libre)\b/.test(header) ? ['Vacant', 'Occupied'] : null;
    if (asks && /^(y|yes|true|oui|o|n|no|false|non)$/.test(s)) return { val: asks[/^(y|yes|true|oui|o)$/.test(s) ? 0 : 1], mtm: false };
    for (const [label, re] of STATUS) if (re.test(s)) return { val: label, mtm: /mtm|month|m2m/.test(s) };
    return null;
  }
  function normUnit(v) {
    if (blank(v)) return null;
    // the word goes only when a unit number follows it, so "North 1" and "Stella 4" stay whole
    let s = String(v).trim().replace(/^(?:unit|apt|apartment|suite|ste|app|appartement|logement|no)(?:\.\s*|\s+|\s*#\s*|(?=\d))(?=#?\s*(?:[a-z]{0,3}-?\d|[a-z]$))/i, '').replace(/^#\s*/, '').replace(/\s+/g, ' ').toUpperCase();
    s = s.replace(/^0+(?=\d)/, '');
    return s || null;
  }
  const SMALL = new Set(['de', 'du', 'van', 'von', 'der', 'la', 'le', 'da', 'di', 'bin', 'al']);
  const PARTICLE = new Set([...SMALL, 'st', 'ste', 'del', 'de', 'dos', 'das', 'los', 'el', 'ben', 'abu', 'ter', 'ten']);
  function tc(w) {
    return w.split(/([-'\u2019])/).map(p => {
      if (!p || /[-'\u2019]/.test(p)) return p;
      const l = p.toLowerCase();
      if (/^(ii|iii|iv)$/.test(l)) return l.toUpperCase();
      if (SMALL.has(l)) return l;
      if (/^mc[a-z]{2,}/.test(l)) return 'Mc' + l[2].toUpperCase() + l.slice(3);
      return l[0].toUpperCase() + l.slice(1);
    }).join('');
  }
  const BUSINESS = /\b(inc|ltd|lt[e\u00e9]e|corp|llc|llp|lp|co|company|limited|incorporated|corporation|holdings|clinic|trust|estate|foundation|society|church|enr|bros|services|group|properties|management|enterprises|solutions|store|shop|restaurant|cafe|salon)\b|\bc\/o\b/i;
  const SUFFIX = /^(jr|sr|ii|iii|iv|esq|md|phd)\.?$/i;
  // "Na" and "Null" are surnames; "n/a", "NA" and "null" are blanks
  const noName = v => blank(v) && !/^(Na|Null)$/.test(String(v ?? '').trim());
  // "John Smith, Jane Doe" may be two people, where "De la Cruz, Maria Elena" is one
  function maybeTwo(v) {
    const m = String(v ?? '').trim().match(/^([^,&\n]+),\s*([^,&\n]+)$/);
    return !!m && !BUSINESS.test(v) && !SUFFIX.test(m[2]) && /\S\s+\S/.test(m[1].trim()) && /\S\s+\S/.test(m[2].trim()) && !PARTICLE.has(deaccent(m[1]).toLowerCase().trim().split(/\s+/)[0]);
  }
  function normName(v) {
    if (noName(v)) return null;
    let s = String(v).trim().replace(/,\s*\n\s*/g, ', ').replace(/\s*\n\s*/g, ' & ').replace(/\s+/g, ' ');
    if (maybeTwo(v)) return s;
    if (BUSINESS.test(s)) return s;
    let swapped = false;
    const parts = s.split(/\s*(?:&|\/|;| and | et )\s*/i).filter(Boolean);
    const fixed = parts.map(p => {
      const m = p.match(/^([^,]+),\s*([^,]+)$/);
      if (m && !SUFFIX.test(m[2])) { p = `${m[2]} ${m[1]}`; swapped = true; }
      const allCaps = p === p.toUpperCase() && /[A-Z]/.test(p), allLow = p === p.toLowerCase();
      return (allCaps || allLow) ? p.split(' ').map(tc).join(' ') : p;
    });
    // "Smith, John & Jane" style: second part a lone first name -> share surname
    if (swapped && fixed.length === 2 && !fixed[1].includes(' ') && fixed[0].includes(' ')) {
      const sur = fixed[0].split(' ').slice(-1)[0];
      return `${fixed[0].split(' ').slice(0, -1).join(' ')} & ${fixed[1]} ${sur}`;
    }
    return fixed.join(' & ');
  }
  const looksLikeName = v => /^[\p{L} .,'\u2019&/-]+$/u.test(String(v)) && /\p{L}{2,}/u.test(String(v));

  // Rent rolls often write "VACANT" or "Model suite" where the tenant goes.
  const EMPTY = /^(vacant|vacancy|vacante?|unoccupied|inoccupe|available|avail|for rent|for lease|to rent|to let|a louer|unrented|not rented|vacated|moved out|no tenant|empty)\b/;
  const NOT_SURE = /^(tbd|tba|to be (determined|confirmed)|super|superintendent|caretaker|concierge|property manager|resident manager|staff)$/;
  const PLAIN_REST = /^(\W|\d|\b(unit|suite|apt|now|immediately|from|as of|since|on|in|until|for|rent|ready|reno|renos|renovation|down|offline|under|st|nd|rd|th|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]{0,6}\b)*$/;
  const tidy = v => deaccent(String(v ?? '')).toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  // "Vacant - leased to someone": empty, but a person should read the rest
  const moreThanEmpty = v => { const s = tidy(v), m = s.match(EMPTY); return !!m && !PLAIN_REST.test(s.slice(m[0].length)); };
  function notATenant(v) {
    const s = tidy(v);
    if (/^vacante?,\s*[a-z]/.test(s) && !/^vacante?,\s*(reno|down|offline|available|ready)/.test(s)) return null; // a surname
    if (EMPTY.test(s) || /^(empty|libre|disponible)$/.test(s)) return /\b(reno|renos|renovation|down|offline)\b/.test(s) ? 'Offline' : 'Vacant';
    return /^(model( (suite|unit|apt))?|down|offline|(under |en )?reno(vation)?s?|hors service|admin( unit)?|office use)$/.test(s) ? 'Offline' : null;
  }

  // ---------- table detection ----------
  // How many cells are column names this tool knows. A row of tenants has none.
  const MAX_HEADING = 60;
  const SYNONYMS = [...new Set(FIELDS.flatMap(f => f.syn.map(stemHeader)))];
  const known = c => {
    const text = String(c ?? '');
    if (blank(text) || text.length > MAX_HEADING) return false;
    const h = normHeader(text);
    return !/^column \d+$/.test(h) && SYNONYMS.some(x => compare(stemHeader(h), x) >= .85);
  };
  const knownHeaders = row => row.filter(known).length;
  const HEADER_WORDS = new Set(FIELDS.flatMap(f => f.syn.flatMap(s => s.split(' '))));
  // ordinary words in column names. A heading made only of these can be repeated without giving away a person's name.
  const PLAIN_WORDS = new Set([...HEADER_WORDS, ...'a account acct actual additional adjusted admin age agreement all allowance amenities amenity amt annual annualized approved as assigned at average avg back bal base bath bathroom bathrooms baths beginning bill billed billing biweekly by card charge charges cheque class closing code codes collected column comment comments concession concessions condition correct cost count credit current customer d daily date day days deposited description desc details detail discount due each electric electricity end ending entry estimated exp expected expiration extra fee fees final first flag floor flr fob fobs for free full furnished future gas gl gross group guarantor heat held hydro id in incl included includes including income increase info insurance interest internet invoice item key keys last late laundry ledger legal level line loc locker loss ltl manager market max maximum method min minimum mo mode model month monthly months mthly mtm n net new next no not note notes notice number occupied of office old on one opening or other out owed owes owner p paid park parking partial past pay payable payment payments pays pd per percent period pet pets prepaid previous prior proposed psf ready received receivable recurring ref reference remaining remarks renewal renewals renew rental rented rents required reserved review room rooms s sched schedule scheduled section sec security services sign signed since source space spaces special spot stall status storage sublet subsidized subsidy sum summary tax taxes tenancy term terms the this total totals type un up updated use utilities utility vacancy vacant vacated value vehicle washer water week weekly wifi with year yearly years yes yr zone paye paid le la les du de des et au aux par mois annee an remarque remarques stationnement rangement chauffage electricite eau inclus compris y avec augmentation renouvellement avis paiement total numero type etage taille roll cover sheet sheet1 sheet2 sheet3 data export list tenants residential commercial building property'.split(' ')]);
  const plainHeading = c => { const text = String(c); return !/@/.test(text) && text.replace(DATE_PART, '').replace(/\D/g, '').length < 7 && normHeader(text).split(' ').every(w => /\d/.test(w) || w.length < 2 || PLAIN_WORDS.has(w)); };
  const DATE_PART = /\b((19|20)\d\d([-/.]\d{1,2}[-/.]\d{1,2})?|\d{1,2}[-/.]\d{1,2}[-/.](19|20)\d\d)\b/g;
  // an email, a phone number, a date or an amount is a value, so that row isn't the column names. Years and "31-60 days" can head a column.
  const isValue = c => { const s = String(c).trim(); return /@/.test(s) || s.replace(DATE_PART, '').replace(/\D/g, '').length >= 7 || parseDate(s, 'MDY') !== null || (/^[\d\s$.,()-]+$/.test(s) && /\d/.test(s) && !/^(19|20)\d\d(\s*-\s*(19|20)?\d\d)?$|^\d{1,2}\s*-\s*\d{2,3}$/.test(s)); };
  function isHeaderRow(row) {
    const cells = row.filter(c => !blank(c));
    // "Property:, All, Status:, Current" is a line of report filters
    const labels = cells.filter(c => /:\s*$/.test(String(c))).length;
    if (cells.length < 2 || (labels < cells.length && labels * 2 >= cells.length)) return false;
    // months and "30, 60, 90+" can head a column too, when enough of the other cells are clearly column names
    const values = cells.filter(isValue), dated = c => /^\d{1,3}\+?$/.test(String(c).trim()) || (/\D/.test(String(c).trim()) && parseDate(c, 'MDY') !== null);
    if (values.length && !(values.every(dated) && new Set(cells.filter(c => !isValue(c) && known(c)).map(normHeader)).size >= 3)) return false;
    const names = cells.filter(known).length;
    if (names < 2) return false;
    const odd = cells.filter(c => !known(c) && !plainHeading(c) && !isValue(c)).length;
    const card = cells.length >= 4 && cells.every((c, i) => (i % 2 ? !known(c) : known(c))); // "Tenant, John Smith, Unit, Basement"
    return odd < names || (names >= 3 && !card);
  }
  function headerScore(row) {
    const cells = row.filter(c => !blank(c));
    if (cells.length < 3) return 0;
    let words = 0, numeric = 0;
    for (const c of cells) {
      if (/^[\d$(),.\s/-]+$/.test(c)) numeric++;
      if (normHeader(c).split(' ').some(w => HEADER_WORDS.has(w))) words++;
    }
    return words * 2 + cells.length - numeric * 3;
  }
  // "Total", "Total rent:", "Building total", "12 units". "Total Wellness Clinic" is a tenant, so a looser match needs the column too.
  const TOTAL_RE = /^(grand\s+|sub-?\s*)?(totals?|totaux)\s*([:(\u2013-].*|(for|of|du|de|rent|rents|units?|occupied|vacant|monthly|general|g\u00e9n\u00e9ral|loyers?)\b.*)?$|^sous-?\s?total|\btotals?\s*:?$|^summary\s*:?$|^\d+\s+(units?|suites|logements)$/i;
  const MAYBE_TOTAL = /^(grand\s+|sub-?\s*)?(totals?|totaux|summary)\b/i;
  const UNIT_LIKE = /^(unit|apt|apartment|suite|ste|app|no|logement)\b|^#?\s*[a-z]{0,4}[- ]?\d{1,5}[- ]?[a-z]{0,2}$|^(\d{1,4}-)\d{1,5}[a-z]?$|^(basement|bsmt|main|main floor|upper|lower|front|rear|back|garage|coach house|laneway|loft|studio|ground|ph|penthouse|attic|garden|rez-de-chaussee|sous-sol|[a-z])$/i;
  const BUILDING = /\d|\b(st|street|ave|avenue|rd|road|blvd|dr|drive|cres|crescent|court|crt|place|pl|way|lane|tower|towers|building|bldg|house|manor|apartments|terrace|rue|immeuble|gardens?|park|plaza|heights|square|estates|villas?|residences?|lofts|condos|jardins)\b/i;
  const GROUP = /\b(residents?|tenants?|current|vacant|occupied|notice|units?|residential|commercial|retail|floor|parking|bedrooms?|beds?)\b/i;
  const PAGE = /^(page|printed|generated|report|run|as of|confidential|prepared)\b/i;
  const AVERAGE = /^(average|avg|mean|moyenne|somme|sum)\b/i;
  const AS_OF = /\b(?:as of|as at|au|en date du)\s*[:=]?\s*(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|[a-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}|\d{1,2}(?:er)?[- ][a-z]{3,9}\.?[- ]\d{2,4})/i;
  function findAsOf(lines, order) {
    for (const line of lines) { const m = deaccent(line).slice(0, 300).match(AS_OF), date = m && parseDate(m[1], order); if (date) return date; }
    return null;
  }

  // "Market, Actual" over "Rent, Rent": the line above is what tells the repeated names apart
  function withLineAbove(row, above = []) {
    const times = row.reduce((m, h) => (blank(h) ? m : m.set(normHeader(h), (m.get(normHeader(h)) || 0) + 1)), new Map()), repeated = (h, i) => !blank(h) && times.get(normHeader(h)) > 1 && !blank(above[i]);
    const usable = above.filter(c => !blank(c)).length > 1 && above.every(c => blank(c) || (plainHeading(c) && !isValue(c)));
    return usable ? row.map((h, i) => (repeated(h, i) ? `${above[i]} ${h}` : h)) : row;
  }
  const layout = row => { const cells = row.map(normHeader); while (cells.length && !cells[cells.length - 1]) cells.pop(); return cells.join('|'); };
  function detectTable(rows) {
    const log = [];
    // the first row of column names, so a second table further down can't push the first one out
    let hi = rows.slice(0, 40).findIndex(isHeaderRow), best = -1;
    const found = hi >= 0;
    if (!found) hi = 0;
    for (let i = 0; !found && i < Math.min(rows.length, 20); i++) { const s = headerScore(rows[i]); if (s > best) { best = s; hi = i; } }
    const preamble = rows.slice(0, hi).map(r => r.filter(c => !blank(c)).join(' ')).filter(Boolean);
    // "Market" over "Rent": two lines of column names, where each leaves gaps the other fills
    const under = rows[hi + 1] || [], two = found && isHeaderRow(under) && layout(under) !== layout(rows[hi]) && (under.some((c, i) => blank(c) && !blank(rows[hi][i])) && under.length >= rows[hi].length - 1);
    const top = two ? Array.from({ length: Math.max(under.length, rows[hi].length) }, (_, i) => [rows[hi][i], under[i]].filter(c => !blank(c)).join(' ')) : withLineAbove(rows[hi], rows[hi - 1]);
    let header = Array.from(top, (h, i) => blank(h) ? `Column ${i + 1}` : h);
    // drop fully empty trailing columns
    const start = hi + 1 + (two ? 1 : 0), body0 = rows.slice(start), repeats = new Set([layout(rows[hi]), ...(two ? [layout(under)] : [])]);
    let second = null;
    let width = header.length;
    while (width > 1 && blank(top[width - 1]) && body0.every(r => blank(r[width - 1]))) width--;
    header = header.slice(0, width);
    // a second "Notes" becomes "Notes (2)", so neither column hides the other
    const names = new Set();
    header = header.map(h => { let name = h; for (let n = 2; names.has(normHeader(name)); n++) name = `${h} (${n})`; names.add(normHeader(name)); return name; });
    const data = [], dropped = { blank: 0, repeat: 0, total: [] };
    body0.forEach((r, k) => {
      const row = header.map((_, j) => r[j] ?? '');
      const lineNo = start + 1 + k; // 1-based line in file
      if (row.every(blank)) { dropped.blank++; return; }
      if (repeats.has(layout(r))) { dropped.repeat++; return; }
      if (found && !second && isHeaderRow(r)) second = lineNo;
      const first = row.find(c => !blank(c)) || '';
      if (TOTAL_RE.test(String(first).trim())) { dropped.total.push(lineNo); return; }
      data.push({ line: lineNo, cells: row, over: r.slice(width).some(c => !blank(c)) });
    });
    if (preamble.length) log.push(`Skipped ${preamble.length} title line${preamble.length > 1 ? 's' : ''} above the table: \u201c${preamble.join(' \u00b7 ').slice(0, 90)}\u201d.`);
    log.push(`Found the header on line ${hi + 1}: ${header.length} columns.`);
    if (dropped.blank) log.push(`Dropped ${dropped.blank} blank row${dropped.blank > 1 ? 's' : ''}.`);
    if (dropped.repeat) log.push(`Dropped ${dropped.repeat} repeated header row${dropped.repeat > 1 ? 's' : ''} (page breaks in the export).`);
    if (dropped.total.length) log.push(`Left out the totals row on line ${dropped.total.join(', ')} so it isn\u2019t loaded as a unit.`);
    return { header, data, preamble, dropped, headerLine: hi + 1, found, second, log };
  }

  // ---------- profiling ----------
  function profileColumn(name, values) {
    const vals = values.filter(v => !blank(v));
    const n = vals.length || 1;
    const share = fn => vals.filter(fn).length / n;
    const order = detectDateOrder(vals);
    const norm = normHeader(name), isDate = v => parseDate(v, order.order) != null && (!/^\d{5}/.test(String(v).trim()) || DATE_WORDS.test(norm)); // 45292 is a date only under a date heading
    const nums = vals.map(parseMoney).filter(x => x != null);
    const uniq = new Set(vals.map(v => String(v).toLowerCase())).size;
    const p = {
      name, norm, filled: vals.length, total: values.length,
      unique: uniq, uniqueShare: uniq / n,
      date: share(isDate), dateOrder: order,
      money: share(v => parseMoney(v) != null && /\d/.test(v)),
      moneySym: share(v => /[$]|cad|\d,\d{3}|\.\d{2}\b/i.test(v)),
      int: share(v => parseInt2(v) != null),
      beds: share(v => parseBeds(v) != null),
      email: share(v => EMAIL_RE.test(String(v).trim())),
      phone: share(v => { const p = parsePhone(v); return p && p.ok; }),
      phoneish: share(v => String(v).replace(/\D/g, '').length >= 7 && /^[\d\s().+x-]+$/i.test(String(v).trim())),
      status: share(v => parseStatus(v, norm) != null),
      nameShare: share(v => looksLikeName(v) && /\s|,/.test(String(v).trim())),
      unit: share(v => String(v).trim().length <= 12 && /\d/.test(v) && !/[$@]/.test(v) && parseDate(v, 'MDY') == null),
      median: median(nums),
      sample: vals.slice(0, 4),
    };
    p.kind = p.email > .7 ? 'email' : p.date > .7 ? 'date' : p.status > .7 ? 'status' : p.phone > .6 ? 'phone' : p.money > .8 ? (p.moneySym > .3 ? 'money' : 'number') : p.nameShare > .6 && p.uniqueShare > .5 ? 'names' : 'text';
    return p;
  }

  // value-fit score of a profiled column for a field, with reason
  function valueFit(p, f) {
    const pct = x => Math.round(x * 100) + '%';
    switch (f.type) {
      case 'date': return [p.date, `${pct(p.date)} of values read as dates`];
      case 'money': {
        if (p.money < .5 || p.kind === 'date' || p.kind === 'phone') return [p.money * .3, `${pct(p.money)} of values read as amounts`];
        let s = p.money, why = `${pct(p.money)} read as amounts`;
        const md = p.median;
        if (f.key === 'rent' || f.key === 'market_rent') { if (md >= 400 && md <= 12000) { s += .1; why += `, typical ${money(md)}`; } else s *= .5; }
        if (f.key === 'balance') { if (md != null && md < 400) { s += .1; why += ', mostly small or zero'; } else s *= .7; }
        if (f.key === 'deposit') { if (md != null && md >= 200 && md <= 12000) s += .05; }
        if (p.moneySym > .3) s += .05;
        return [Math.min(1, s), why];
      }
      case 'int': { const ok = p.int > .7 && p.median >= 250 && p.median <= 6000; return [ok ? p.int : p.int * .3, ok ? `whole numbers around ${Math.round(p.median)}` : `${pct(p.int)} whole numbers`]; }
      case 'beds': { const ok = p.beds > .7 && p.kind !== 'money'; return [ok ? p.beds : p.beds * .3, `${pct(p.beds)} read as bedroom counts`]; }
      case 'email': return [p.email, `${pct(p.email)} are email addresses`];
      case 'phone': return [p.kind === 'date' ? 0 : Math.max(p.phone, p.phoneish * .85), `${pct(p.phone)} are 10-digit phone numbers`];
      case 'status': return [p.status, `${pct(p.status)} are known status codes`];
      case 'name': return [p.nameShare * (p.uniqueShare > .6 ? 1 : .6), `${pct(p.nameShare)} look like people\u2019s names`];
      case 'unit': return [p.unit * (p.uniqueShare > .8 ? 1 : .55), `short IDs, ${pct(p.uniqueShare)} unique`];
      case 'text': return [p.kind === 'text' && p.uniqueShare < .3 ? .75 : .2, `it holds ${p.unique} distinct value${p.unique > 1 ? 's' : ''}`];
    }
    return [0, ''];
  }

  const isNamed = norm => norm !== '' && !/^column \d+$/.test(norm); // a column with no heading says nothing about other files
  // aliases: {header, field} pairs learned from corrections; field null means "keep this column aside"
  function suggestMapping(profiles, aliases = []) {
    const cands = [];
    profiles.forEach((p, ci) => {
      const learned = isNamed(p.norm) && aliases.find(a => a.header === p.norm);
      FIELDS.forEach(f => {
        if (learned) { if (learned.field === f.key) cands.push({ ci, field: f.key, score: .99, hs: 1, vs: 1, why: ['learned from an earlier correction'] }); return; }
        if (isValue(p.name)) return; // a month or "30" over a column doesn't say what's in it
        if (['money', 'int'].includes(f.type) && otherMoney(p.norm)) return;
        let hs = 0, hsyn = '';
        for (const s of f.syn) { const x = headerSim(p.norm, s); if (x > hs) { hs = x; hsyn = s; } }
        if (!p.filled && hs < .85) return; // an empty column is only what its name says
        const [vs, vwhy] = valueFit(p, f);
        let score = hs >= .5 ? .55 * hs + .45 * vs : Math.min(.58, .25 * hs + .75 * vs * .8);
        if (hs >= .95 && vs < .3) score = Math.min(score, .6);
        if (/^move in/.test(hsyn)) score -= .02; // "Lease start" wins when a file has both
        const why = [];
        if (hs >= .5) why.push(hs >= .95 ? `header \u201c${p.name}\u201d is a known name for ${f.label.toLowerCase()}` : `header \u201c${p.name}\u201d resembles \u201c${hsyn}\u201d`);
        else why.push(`header doesn\u2019t say; judged on the values`);
        why.push(vwhy);
        cands.push({ ci, field: f.key, score, hs, vs, why });
      });
    });
    cands.sort((a, b) => b.score - a.score);
    const map = new Array(profiles.length).fill(null), used = new Set(), detail = new Array(profiles.length).fill(null);
    for (const c of cands) {
      if (c.score < .38 || map[c.ci] || used.has(c.field)) continue;
      map[c.ci] = c.field; used.add(c.field); detail[c.ci] = c;
    }
    // runner-up per column (for "why not")
    profiles.forEach((p, ci) => {
      const alt = cands.find(c => c.ci === ci && c.field !== map[ci]);
      if (detail[ci]) detail[ci].alt = alt; else detail[ci] = { ci, field: null, score: 0, alt, why: [`no field scored above the bar; best guess ${alt ? F[alt.field].label : 'none'} at ${alt ? Math.round(alt.score * 100) : 0}%`] };
    });
    return { map, detail };
  }

  // Excel runs text that starts with = + - or @ as a formula. A leading apostrophe keeps it as text; plain numbers and phone numbers are safe.
  const runnable = s => /^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/.test(s) && !/^\s*[+-]?[\d\s.,()$%-]*$/.test(s);
  const csvCell = v => { if (v == null) return ''; const s = runnable(String(v)) ? `'${v}` : String(v); return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

  // ---------- the run ----------
  const MIN_RENT = 200, MAX_RENT = 15000;
  function run(input, opts = {}) {
    const t0 = Date.now();
    const read = typeof input === 'string' ? parseCSV(input) : { rows: input, delim: null };
    const parsed = { ...read, rows: read.rows.map(r => r.map(c => (typeof c === 'string' ? c.replace(/[^\S\n]{9,}/g, ' ') : c))) };
    const steps = {};
    const table = detectTable(parsed.rows);
    steps.read = { log: [parsed.delim ? `Read the file: ${parsed.rows.length} lines, ${({ ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' })[parsed.delim]} separated.` : `Read the sheet: ${parsed.rows.length} rows.`, ...table.log] };

    const cols = table.header.map((h, j) => table.data.map(r => r.cells[j]));
    const profiles = table.header.map((h, j) => profileColumn(h, cols[j]));
    steps.profile = { profiles, log: profiles.map(p => `\u201c${p.name}\u201d: ${p.filled}/${p.total} filled, reads as ${p.kind}${p.kind === 'date' ? ` (${p.dateOrder.order === 'DMY' ? 'day first' : 'month first'}${p.dateOrder.ambiguous ? ', order unclear' : ''})` : ''}${p.median != null && /money|number/.test(p.kind) ? `, median ${money(p.median)}` : ''}.`) };

    // one date order for the whole file: an unambiguous column settles the ambiguous ones
    const dateCols = profiles.filter(p => p.kind === 'date');
    const settled = dateCols.find(p => !p.dateOrder.ambiguous && p.dateOrder.slash);
    const unsureYears = p => p && p.dateOrder.unsure && !settled && !opts.dateHint;
    const sug = suggestMapping(profiles, opts.aliases);
    const map = opts.mapping ? opts.mapping.slice() : sug.map;
    const detail = sug.detail;
    const isFrench = profiles.filter(p => FRENCH.has(p.norm)).length >= 3;
    const province = opts.province || (isFrench ? 'QC' : 'ON');
    const mapped = map.filter(Boolean).length;
    steps.map = { map, detail, isFrench, log: [`Mapped ${mapped} of ${profiles.length} columns to the standard rent roll format.`, ...(isFrench ? ['Headers are in French; matched them against French terms and set the province rules to Quebec.'] : []), ...profiles.map((p, i) => map[i] ? `\u201c${p.name}\u201d \u2192 ${F[map[i]].label} (${Math.round((detail[i]?.field === map[i] ? detail[i].score : 1) * 100)}%).` : `\u201c${p.name}\u201d kept aside as an extra column.`)] };

    const col = k => map.indexOf(k);
    const leaning = dateCols.find(p => p.dateOrder.contested && !p.dateOrder.unsure);
    const fileOrder = settled ? settled.dateOrder.order : (opts.dateHint || (leaning ? leaning.dateOrder.order : isFrench ? 'DMY' : 'MDY'));
    // a column that can start with the year or the day keeps its own likely reading, unless last time or a sure column says otherwise
    const readAs = d => (!d.ambiguous || (d.contested && (!d.unsure || fileOrder === 'MDY')) ? (d.contested && opts.dateHint && opts.dateHint !== 'MDY' ? opts.dateHint : d.order) : fileOrder);
    const orderFor = k => { const j = col(k); if (j < 0) return fileOrder; return opts.dateOrder?.[k] || readAs(profiles[j].dateOrder); };
    // how each date column is read, and which column settled it when its own values don't
    const dateOrders = profiles.map((p, j) => {
      if (p.kind !== 'date') return null;
      const d = p.dateOrder, chosen = opts.dateOrder?.[map[j]];
      const settledBy = d.ambiguous && !d.mixed && !d.contested && settled ? settled.name : null;
      return { header: p.name, order: chosen || readAs(d), unclear: !chosen && d.ambiguous && !settledBy, settledBy };
    });
    const asOf = opts.asOf || findAsOf(table.preamble, opts.dateOrder?.lease_end || fileOrder);

    // rows that aren't units: totals, and headings that name a building or a group
    const skipped = { total: [...table.dropped.total], heading: [], property: 0 }, propertyAt = col('property'), unitAt = col('unit'), tenantAt = col('tenant'), records = [], from = new Set();
    // a list of houses has an address for each one and no unit column
    const houses = unitAt < 0 && propertyAt >= 0 && profiles[propertyAt].filled > 0 && profiles[propertyAt].uniqueShare === 1;
    let building = null, buildingLine = 0;
    for (const row of table.data) {
      const filled = row.cells.flatMap((c, j) => blank(c) ? [] : [j]), first = filled[0], text = String(row.cells[first]).trim();
      const unitText = unitAt >= 0 ? String(row.cells[unitAt] ?? '').trim() : '', named = first !== unitAt && UNIT_LIKE.test(unitText) && tenantAt >= 0 && !blank(row.cells[tenantAt]);
      const adds = t => MAYBE_TOTAL.test(t) || AVERAGE.test(t);
      if ((adds(text) && map[first] !== 'tenant' && !named) || adds(unitText)) { skipped.total.push(row.line); continue; }
      if (filled.length === 1 && (PAGE.test(text) || AS_OF.test(deaccent(text)) || /\brent roll\b/i.test(text) || table.preamble.includes(text))) { skipped.heading.push(row.line); continue; }
      const alone = filled.length === 1 && !row.over && ['unit', 'property', null].includes(map[first]) && (first === 0 || map[first]);
      if (alone && (!houses || !/\d/.test(text)) && profiles.length > 2 && (map[first] === 'property' || !UNIT_LIKE.test(deaccent(text)))) { skipped.heading.push(row.line); if (map[first] === 'property' || (BUILDING.test(text) && !GROUP.test(text))) { building = text; buildingLine = row.line; } else if (!GROUP.test(text)) building = null; continue; }
      const own = propertyAt >= 0 && !blank(row.cells[propertyAt]) ? String(row.cells[propertyAt]).trim() : null;
      if (own) { building = own; buildingLine = row.line; } else if (building) { skipped.property++; from.add(buildingLine); }
      records.push({ ...row, building: own || building });
    }

    // normalise
    let fixes = 0; const fixLog = {}; const bump = (k, n = 1) => { fixes += n; fixLog[k] = (fixLog[k] || 0) + n; };
    const out = records.map((r, idx) => {
      const raw = {}, o = { _line: r.line, _row: idx + 1, _issues: [], _shifted: !!r.over };
      FIELDS.forEach(f => { const j = col(f.key); raw[f.key] = j >= 0 ? r.cells[j] : ''; const ov = opts.overrides?.[`${r.line}:${f.key}`]; if (houses && f.key === 'unit') raw.unit = r.cells[propertyAt]; if (ov != null) { raw[f.key] = ov; o._edited = (o._edited || []).concat(f.key); } });
      o._extra = r.cells;
      const issue = (sev, field, msg, rule, fix) => o._issues.push({ sev, field, msg, rule, fix: fix ?? null });
      for (const f of FIELDS) if (EXCEL_ERROR.test(String(raw[f.key] ?? '').trim())) issue('warn', f.key, `${f.label} holds an Excel error, so it was left blank`, 'excel');
      if (/\n/.test(raw.tenant ?? '') && /\d{3}/.test(raw.tenant)) issue('error', 'tenant', 'The tenant cell runs over two lines and holds numbers. A stray quote mark may have joined two rows', 'joined');
      if (r.over) issue('error', null, 'This row has more values than there are columns, so they may have shifted. Look for a comma inside an amount or a name, and fix the file', 'width');
      o.property = blank(raw.property) ? r.building : String(raw.property).trim();
      o.unit = normUnit(raw.unit); if (o.unit && o.unit !== String(raw.unit).trim()) bump('Unit numbers cleaned');
      if (/^(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}-[a-z]{3})$/i.test(String(raw.unit).trim())) issue('error', 'unit', `Unit ${quoted(raw.unit)} looks like a date. Excel may have changed a unit number like 1-2`, 'unit-date');
      const noTenant = notATenant(raw.tenant);
      if (noTenant && moreThanEmpty(raw.tenant)) issue('warn', 'tenant', `The tenant cell says the unit is empty and then says more: ${quoted(raw.tenant)}`, 'vacant-text');
      if (NOT_SURE.test(tidy(raw.tenant))) issue('warn', 'tenant', 'The tenant cell may not name a tenant', 'not-a-tenant');
      if (maybeTwo(raw.tenant)) issue('warn', 'tenant', 'The tenant cell may name two people, so it was kept as written', 'two-names');
      o.tenant = noTenant ? null : normName(raw.tenant); if (o.tenant && o.tenant !== String(raw.tenant).trim()) bump('Names put in first-last order and proper case');
      if (!blank(raw.email)) { const e = String(raw.email).trim().toLowerCase(); if (EMAIL_RE.test(e)) { o.email = e; if (e !== String(raw.email).trim()) bump('Emails lower-cased'); } else { o.email = null; issue('warn', 'email', `Email ${quoted(raw.email)} isn\u2019t a valid address`, 'email'); } } else o.email = null;
      if (!blank(raw.phone)) { const p = parsePhone(raw.phone); if (p.ok) { o.phone = p.val; if (p.val !== String(raw.phone).trim()) bump('Phone numbers formatted'); } else { o.phone = null; issue('warn', 'phone', `Phone ${quoted(raw.phone)} doesn\u2019t have 10 digits`, 'phone'); } } else o.phone = null;
      for (const k of ['lease_start', 'lease_end']) {
        if (blank(raw[k])) { o[k] = null; continue; }
        if (k === 'lease_end' && /\bmonths?\s*-?\s*to\s*-?\s*months?\b|\b(mtm|m2m)\b|^\s*(month|monthly|mensuel)\s*$|\bmois\s*[a\u00e0]\s*mois\b/i.test(raw[k])) { o[k] = null; o._mtmText = true; bump('“Month to month” moved out of the date column'); continue; }
        o[k] = parseDate(raw[k], orderFor(k));
        if (!o[k]) issue('warn', k, `${F[k].label} ${quoted(raw[k])} isn\u2019t a real date`, 'date');
        else if (profiles[col(k)]?.dateOrder.mixed && eitherWay(raw[k])) issue('warn', k, `${F[k].label} ${quoted(raw[k])} could be day first or month first, and this column has both. Read as ${o[k]}`, 'date-mixed');
        else if (unsureYears(profiles[col(k)]) && !opts.dateOrder?.[k]) issue('warn', k, `${F[k].label} ${quoted(raw[k])} could start with the year or the day. Read as ${o[k]}`, 'date-mixed');
        else if (o[k] !== String(raw[k]).trim()) bump('Dates converted to YYYY-MM-DD');
      }
      for (const k of ['rent', 'market_rent', 'deposit', 'balance']) {
        if (blank(raw[k])) { o[k] = null; continue; }
        o[k] = parseMoney(raw[k]);
        if (o[k] == null) { const guess = parseMoney(String(raw[k]).replace(/[oO]/g, '0').replace(/[lI]/g, '1')); issue(k === 'rent' ? 'error' : 'warn', k, `${F[k].label} ${quoted(raw[k])} isn\u2019t an amount${guess != null ? `; looks like a typo for ${money(guess)}` : ''}`, 'money', guess != null ? String(guess) : null); }
        else if (String(o[k]) !== String(raw[k]).trim()) bump('Amounts stripped of $, commas and text');
      }
      o.bedrooms = parseBeds(raw.bedrooms, province === 'QC'); if (!blank(raw.bedrooms) && o.bedrooms == null) issue('info', 'bedrooms', `Couldn\u2019t read bedrooms from ${quoted(raw.bedrooms)}`, 'beds'); else if (o.bedrooms != null && String(o.bedrooms) !== String(raw.bedrooms).trim()) bump('Unit types turned into bedroom counts');
      o.sqft = parseSqft(raw.sqft); if (!blank(raw.sqft) && o.sqft == null) issue('info', 'sqft', `Couldn\u2019t read square feet from ${quoted(raw.sqft)}`, 'sqft-text');
      o._notUnit = !houses && !blank(raw.unit) && !UNIT_LIKE.test(deaccent(String(raw.unit).trim())) && !(o.tenant && looksLikeName(o.tenant));
      if (o._notUnit) issue('warn', 'unit', 'This may be an income or summary line, not a unit', 'not-a-unit');
      const st = parseStatus(raw.status, profiles[col('status')]?.norm);
      o.mtm = !!(st && st.mtm) || !!o._mtmText;
      if (st) { o.status = st.val; if (st.val !== String(raw.status).trim()) bump('Status codes standardised'); }
      else if (!blank(raw.status)) { o.status = null; issue('warn', 'status', `Status ${quoted(raw.status)} isn\u2019t a known code`, 'status'); }
      else if (col('status') < 0 || blank(raw.status)) {
        o.status = noTenant || (o.tenant ? 'Occupied' : 'Vacant'); o._inferredStatus = true; bump('Status filled in from tenant name');
      }
      return o;
    });
    steps.clean = { fixes, fixLog, log: Object.entries(fixLog).map(([k, n]) => `${k}: ${n}.`) };
    if (!fixes) steps.clean.log.push('Nothing needed fixing.');

    // validate
    const prov = PROVINCES[province];
    const today = asOf || opts.today || null;
    const occ = o => o.status === 'Occupied' || o.status === 'Notice given';
    const keyOf = o => `${o.property || ''}|${o.unit || ''}`;
    const groups = {};
    out.forEach(o => { if (o.unit) (groups[keyOf(o)] = groups[keyOf(o)] || []).push(o); });
    const rentsByBeds = {};
    out.forEach(o => { if (o.rent > 0 && occ(o) && !o._shifted) { const b = o.bedrooms ?? 'all'; (rentsByBeds[b] = rentsByBeds[b] || []).push(o.rent); } });
    const midRent = median(out.filter(o => o.rent > 0 && !o._shifted).map(o => o.rent)), midByBeds = Object.fromEntries(Object.entries(rentsByBeds).map(([b, list]) => [b, median(list)]));
    out.forEach(o => {
      const issue = (sev, field, msg, rule, fix) => o._issues.push({ sev, field, msg, rule, fix: fix ?? null });
      if (!o.unit) issue('error', 'unit', 'No unit number, so this row can\u2019t be loaded', 'unit-missing');
      const g = o.unit ? groups[keyOf(o)] : [];
      if (g.length > 1) {
        const act = g.filter(occ);
        if (act.length > 1 && act.includes(o)) issue('error', 'unit', `Unit ${o.unit} has ${act.length} active leases (lines ${act.map(x => x._line).join(', ')})`, 'dup');
        else if (g.indexOf(o) > 0) issue('warn', 'unit', `Unit ${o.unit} appears ${g.length} times (lines ${g.map(x => x._line).join(', ')})`, 'dup');
      }
      if (o.lease_start && o.lease_end && o.lease_end < o.lease_start) issue('error', 'lease_end', `Lease ends (${o.lease_end}) before it starts (${o.lease_start})`, 'dates');
      if (occ(o) && !o.tenant) issue('error', 'tenant', `Marked ${o.status.toLowerCase()} but no tenant is named`, 'occ-no-tenant');
      if (o.status === 'Vacant' && o.tenant) issue('warn', 'status', `Marked vacant but ${o.tenant} is listed as tenant`, 'vac-tenant');
      if (o.status === 'Vacant' && o.balance > 0) issue('info', 'balance', `Vacant unit still carries a ${money(o.balance)} balance (former tenant?)`, 'vac-balance');
      if (occ(o) && (o.rent == null || o.rent === 0) && !o._issues.some(i => i.field === 'rent')) issue('warn', 'rent', 'Occupied but no rent is charged', 'no-rent');
      if (o.rent < 0) issue('error', 'rent', `Monthly rent is negative (${money(o.rent)})`, 'negative', String(-o.rent));
      for (const k of ['deposit', 'market_rent']) if (o[k] < 0) issue('warn', k, `${F[k].label} is negative (${money(o[k])})`, 'negative', String(-o[k]));
      if (o.rent > 0) {
        const ref = midByBeds[o.bedrooms ?? 'all'] || midRent;
        if (ref && (o.rent > ref * 1.9 || o.rent < ref * 0.45)) {
          const g = [o.rent / 10, o.rent * 10, o.rent / 100].find(x => x > ref * .6 && x < ref * 1.6);
          issue(g ? 'error' : 'warn', 'rent', `Rent ${money(o.rent)} is far from the ${o.bedrooms != null ? o.bedrooms + '-bedroom' : 'building'} median of ${money(ref)}${g ? `; likely a typo for ${money(round2(g))}` : ''}`, 'outlier', g ? String(round2(g)) : null);
        }
      }
      // the check above compares rents with each other, so it can't see a whole column that's wrong
      if (o.rent > 0 && (o.rent < MIN_RENT || o.rent > MAX_RENT) && !o._issues.some(i => i.rule === 'outlier')) issue('warn', 'rent', `${money(o.rent)} is an unusual amount for a month\u2019s rent. Check the rent column`, 'rent-range');
      if (o.market_rent > 0 && (o.market_rent < MIN_RENT || o.market_rent > MAX_RENT)) issue('warn', 'market_rent', `${money(o.market_rent)} is an unusual market rent for a month`, 'rent-range');
      if (o.deposit > 0 && o.rent > 0) {
        if (prov.maxDeposit === 0) issue('warn', 'deposit', `${money(o.deposit)} deposit held. ${prov.note} (${prov.cite})`, 'deposit');
        else if (o.deposit > o.rent * prov.maxDeposit + 0.5) issue('warn', 'deposit', `Deposit ${money(o.deposit)} is above ${prov.maxDeposit === 1 ? 'one month\u2019s' : 'half a month\u2019s'} rent of ${money(o.rent)}. ${prov.note} (${prov.cite})`, 'deposit');
      }
      if (o.rent > 0 && o.balance > o.rent) issue('warn', 'balance', `Owes ${money(o.balance)}, more than a month\u2019s rent`, 'arrears');
      if (o.balance < 0) issue('info', 'balance', `Credit of ${money(-o.balance)} on account`, 'credit');
      o._expired = !!(today && occ(o) && ((o.lease_end && o.lease_end < today) || o.mtm));
      if (today && o.status === 'Occupied' && o.lease_start && o.lease_start > today) issue('warn', 'lease_start', `Lease starts ${o.lease_start}, after the ${today} report date, but the unit is marked occupied`, 'future');
      if (o.sqft != null && (o.sqft < 200 || o.sqft > 6000)) issue('warn', 'sqft', `${o.sqft} sq ft looks wrong for an apartment`, 'sqft');
      o._sev = o._issues.some(i => i.sev === 'error') ? 'error' : o._issues.some(i => i.sev === 'warn') ? 'warn' : 'ok';
    });
    const counts = { rows: out.length, ready: out.filter(o => o._sev === 'ok').length, review: out.filter(o => o._sev === 'warn').length, blocked: out.filter(o => o._sev === 'error').length };
    const issues = out.flatMap(o => o._issues.map(i => ({ ...i, line: o._line, unit: o.unit, row: o._row })));
    const byRule = {}; issues.forEach(i => { byRule[i.rule] = (byRule[i.rule] || 0) + 1; });
    const expired = out.filter(o => o._expired).length;
    const insights = [];
    if (expired) insights.push(`${expired} of ${out.filter(occ).length} occupied units are past their lease end and now run month to month. In ${PROVINCES[province].name} the tenancy simply continues, so this isn\u2019t an error, but it\u2019s the renewal list.`);
    const PERSONAL = 1e6; // seven digits in one cell is more likely a phone number or a SIN than an amount
    const owing = out.filter(o => o.balance > 0 && o.balance < PERSONAL), arrears = owing.reduce((s, o) => s + o.balance, 0);
    if (arrears) insights.push(`${money(round2(arrears))} owed across ${owing.length} unit${owing.length === 1 ? '' : 's'}.`);
    const units = out.filter(o => !o._notUnit), vac = units.filter(o => o.status === 'Vacant').length;
    if (units.length) insights.push(`${vac} vacant of ${units.length} (${Math.round(100 * vac / units.length)}% vacancy).`);
    const gap = out.filter(o => o.rent > 0 && o.market_rent > o.rent && o.market_rent < PERSONAL && occ(o));
    if (gap.length) insights.push(`Rent sits ${money(round2(gap.reduce((s, o) => s + o.market_rent - o.rent, 0)))} a month below market across ${gap.length} occupied units.`);
    steps.check = { issues, byRule, insights, log: [`Checked ${out.length} rows against ${PROVINCES[province].name} rules${today ? `, as of ${today}` : ''}.`, `${counts.blocked} row${counts.blocked === 1 ? '' : 's'} blocked, ${counts.review} to review, ${counts.ready} ready.`] };

    // questions for a person
    const questions = [];
    ['lease_start', 'lease_end'].forEach(k => {
      const j = col(k); if (j < 0) return;
      const d = profiles[j].dateOrder;
      if (d.ambiguous && settled && !d.mixed && !d.contested) { steps.clean.log.push(`Read \u201c${profiles[j].name}\u201d ${fileOrder === 'DMY' ? 'day first' : 'month first'}, the same as \u201c${settled.name}\u201d, whose dates settle it.`); return; }
      const read = { DMY: 'day first', YMD: 'year first' }[orderFor(k)] || 'month first';
      if (d.mixed || (d.ambiguous && !opts.dateOrder?.[k])) questions.push({ id: 'date-' + k, kind: 'date', field: k, text: d.contested ? `The dates in \u201c${profiles[j].name}\u201d could start with the year or the day. I read them ${read}.` : d.mixed ? `\u201c${profiles[j].name}\u201d mixes day-first and month-first dates. Where it wasn\u2019t clear I read them ${read}; check the rows I flagged.` : `Every date in \u201c${profiles[j].name}\u201d could be read either way (like 03/04). I read them ${read}${opts.dateHint ? ', like last time' : leaning ? `, like \u201c${leaning.name}\u201d` : isFrench ? ', as Quebec systems usually do' : ', as most Canadian systems do'}.`, options: ['MDY', 'DMY'] });
    });
    profiles.forEach((p, j) => {
      const d = detail[j]; if (!map[j] || !d || d.field !== map[j]) return;
      if (d.score < (['rent', 'deposit'].includes(map[j]) ? .8 : .62)) questions.push({ id: 'map-' + j, kind: 'map', col: j, text: `I mapped \u201c${p.name}\u201d to ${F[map[j]].label} with ${Math.round(d.score * 100)}% confidence because ${d.why[d.why.length - 1]}. Is that right?` });
    });
    if (col('rent') >= 0 && col('market_rent') >= 0) questions.push({ id: 'rent-pick', kind: 'map', col: col('rent'), text: `There are two rent columns. I used \u201c${table.header[col('rent')]}\u201d as the rent the tenant pays and \u201c${table.header[col('market_rent')]}\u201d as market rent.` });
    profiles.forEach((p, j) => { if (!map[j] && p.filled) questions.push({ id: 'extra-' + j, kind: 'extra', col: j, text: `\u201c${p.name}\u201d doesn\u2019t match any standard field. I kept it as an extra column in the export.` }); });
    if (isFrench && !opts.province) questions.push({ id: 'province', kind: 'info', text: 'The column names are in French, so I used Quebec\u2019s rules. Is the building in Quebec?' });
    if (skipped.heading.length) questions.push({ id: 'headings', kind: 'info', text: `Line ${skipped.heading.join(', ')} ${skipped.heading.length > 1 ? 'look like headings' : 'looks like a heading'}, so I didn\u2019t load ${skipped.heading.length > 1 ? 'them' : 'it'} as a unit. Is that right?` });
    if (skipped.property) questions.push({ id: 'building', kind: 'info', text: `${skipped.property} row${skipped.property > 1 ? 's have' : ' has'} no building name, so I used the one from line ${[...from].join(', ')}. Is that right?` });
    if (!asOf) questions.push({ id: 'asof', kind: 'info', text: 'The file doesn\u2019t say what date it\u2019s as of, so I checked expiring leases against today.' });
    if (out.some(o => o._inferredStatus)) questions.push({ id: 'status-inferred', kind: 'info', text: 'Some units have no status, so I set them to occupied when a tenant is named and vacant when not.' });
    if (houses) questions.push({ id: 'houses', kind: 'info', text: 'There is no unit column and every address is different, so I used the address as the unit. Is that right?' });
    const missingReq = FIELDS.filter(f => f.required && col(f.key) < 0 && !houses);
    missingReq.forEach(f => questions.unshift({ id: 'req-' + f.key, kind: 'map', text: `I couldn\u2019t find a ${f.label.toLowerCase()} column. Pick one below or the rows can\u2019t load.` }));

    // export
    const edited = new Set(out.flatMap(o => o._edited || []));
    const usedFields = FIELDS.filter(f => col(f.key) >= 0 || f.key === 'status' || (houses && f.key === 'unit') || edited.has(f.key) || (f.key === 'property' && out.some(o => o.property)));
    const extras = table.header.flatMap((h, j) => (map[j] ? [] : [j]));
    const hasMtm = out.some(o => o.mtm);
    const head = [...usedFields.map(f => f.key), ...(hasMtm ? ['month_to_month'] : []), ...extras.map(j => 'extra_' + normHeader(table.header[j]).replace(/ /g, '_')), 'load_status', 'notes'];
    const toCsv = list => [head.join(',')].concat(list.map(o => [...usedFields.map(f => o[f.key]), ...(hasMtm ? [o.mtm ? 'yes' : ''] : []), ...extras.map(j => o._extra[j]), ({ ok: 'ready', warn: 'review', error: 'blocked' })[o._sev], o._issues.map(i => i.msg).join(' | ')].map(csvCell).join(','))).join('\n');
    const template = { name: opts.templateName || 'rent-roll-mapping', province, header_line: table.headerLine, date_order: Object.fromEntries(['lease_start', 'lease_end'].filter(k => col(k) >= 0).map(k => [k, orderFor(k)])), columns: Object.fromEntries(table.header.map((h, j) => [h, map[j] || null])) };
    steps.export = { log: [`Wrote ${counts.ready + counts.review} rows in the standard format: ${counts.ready} ready to load, ${counts.review} with notes.${counts.blocked ? ` Kept ${counts.blocked} held-back row${counts.blocked === 1 ? '' : 's'} out, in a separate file.` : ''}`, 'Saved the column mapping as a template so the next export from this client loads in one step.'] };

    const score = out.length ? Math.round(100 * (counts.ready + .6 * counts.review) / out.length) : 0;
    return { insights, skipped, badQuote: parsed.badQuote || null, table, profiles, dateOrders, map, detail, suggested: sug.map, rows: out, counts, issues, questions, province, asOf, steps, csv: toCsv(out.filter(o => o._sev !== 'error')), heldCsv: toCsv(out.filter(o => o._sev === 'error')), template, score, fields: FIELDS, ms: Date.now() - t0 };
  }

  const api = { FIELDS, PROVINCES, knownHeaders, plainHeading, isNamed, parseCSV, parseDate, detectDateOrder, parseMoney, parseBeds, parsePhone, parseStatus, normName, normUnit, detectTable, profileColumn, suggestMapping, run, headerSim, normHeader, csvCell };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Onboard = api;
})(typeof self !== 'undefined' ? self : this);
