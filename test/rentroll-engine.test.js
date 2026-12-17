/* Run: node --test test/rentroll-engine.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/rentroll/engine.js');
const SAMPLES = require('../src/rentroll/samples.json');

const HEAD = 'Unit,Tenant,Status,Rent,Deposit\n';
const run = (body, opts = {}) => E.run(HEAD + body, { today: '2026-12-17', ...opts });
const OTHERS = '102,Bo Li,Occupied,1800,1800\n103,Cy Ma,Occupied,1750,1750\n';
const cells = csv => E.parseCSV(csv).rows;

test('a negative rent is held back and proposes the positive amount', () => {
  const r = run('101,Ana Lee,Occupied,-1800,0\n' + OTHERS);
  assert.deepEqual(r.counts, { rows: 3, ready: 2, review: 0, blocked: 1 });
  const i = r.issues.find(x => x.line === 2);
  assert.equal(i.sev, 'error');
  assert.equal(i.field, 'rent');
  assert.equal(i.fix, '1800');
});
test('rent in accounting brackets is negative too', () => {
  assert.equal(run('101,Ana Lee,Occupied,"(1,800)",0\n' + OTHERS).counts.blocked, 1);
});
test('a vacant unit with a negative rent is held back', () => {
  assert.equal(run('101,,Vacant,-1800,0\n' + OTHERS).counts.blocked, 1);
});
test('approving the proposed rent clears the row', () => {
  const r = run('101,Ana Lee,Occupied,-1800,0\n' + OTHERS, { overrides: { '2:rent': '1800' } });
  assert.equal(r.counts.ready, 3);
});
test('a negative deposit needs a review, and a credit balance stays allowed', () => {
  assert.equal(run('101,Ana Lee,Occupied,1800,-500\n' + OTHERS).counts.review, 1);
  const r = E.run('Unit,Tenant,Status,Rent,Balance\n101,Ana Lee,Occupied,1800,-50\n', { today: '2026-12-17' });
  assert.equal(r.counts.ready, 1);
  assert.match(r.csv, /,-50,/);
});

for (const bad of ['=1+1', '+SUM(A1)', '-cmd|x', '@SUM(A1)', ' =1+1', '＝1+1']) {
  test(`text that Excel could run is neutralised in an extra column: ${bad}`, () => {
    const r = E.run(`Unit,Tenant,Status,Rent,Remarks\n101,Ana Lee,Occupied,1800,${bad}\n`, { today: '2026-12-17' });
    const row = cells(r.csv)[1];
    assert.ok(row.some(c => c.startsWith("'")), row.join(' | '));
    assert.ok(!row.some(c => /^\s*[=+@＝]/.test(c) || /^-\D/.test(c)), row.join(' | '));
  });
}
test('a formula in the tenant column is neutralised', () => {
  const row = cells(run('101,"=HYPERLINK(""x"")",Occupied,1800,0\n').csv)[1];
  assert.ok(!row.some(c => c.startsWith('=')), row.join(' | '));
});
test('negative amounts and plain phone numbers are left as they are', () => {
  const r = E.run('Unit,Tenant,Status,Rent,Remarks\n101,Ana Lee,Occupied,1800,-250.50\n102,Bo Li,Occupied,1800,+1 416 555 0100\n103,Cy Ma,Occupied,1800,-\n', { today: '2026-12-17', mapping: ['unit', 'tenant', 'status', 'rent', null] });
  for (const v of ['-250.50', '+1 416 555 0100', '-']) assert.ok(cells(r.csv).flat().includes(v), v);
});

const sample = id => E.run(SAMPLES.find(s => s.id === id).text, { today: '2026-12-17' });

test('the sample files keep their results', () => {
  assert.deepEqual(sample('quebec').counts, { rows: 24, ready: 22, review: 2, blocked: 0 });
  assert.deepEqual(sample('export').counts, { rows: 42, ready: 29, review: 8, blocked: 5 });
  assert.deepEqual(sample('landlord').counts, { rows: 16, ready: 13, review: 2, blocked: 1 });
});
test('every column in the system export maps to its field', () => {
  assert.deepEqual(sample('export').map, ['unit', 'bedrooms', 'sqft', 'tenant', 'status', 'market_rent', 'rent', 'deposit', 'lease_start', 'lease_end', 'balance', 'phone', 'email']);
});
test('the system export holds back the planted errors and the likely rent typo', () => {
  const got = sample('export').issues.filter(i => i.sev === 'error').map(i => `${i.line} ${i.rule}`);
  assert.deepEqual(got, ['12 dates', '15 outlier', '27 unit-missing', '29 dup', '30 dup']);
});
test('the landlord sheet flags its large deposit and impossible date, and holds the mistyped rent', () => {
  const got = sample('landlord').issues.map(i => `${i.line} ${i.rule} ${i.sev} ${i.fix ?? ''}`.trim());
  assert.deepEqual(got, ['8 deposit warn', '12 date warn', '13 money error 1850']);
});
test('French headers switch the checks to Quebec rules', () => {
  assert.equal(sample('quebec').province, 'QC');
  assert.equal(sample('export').province, 'ON');
});

test('a rent ten times too high is held, and an unusual rent with no clear typo only needs a review', () => {
  assert.equal(run('101,Ana Lee,Occupied,18000,0\n' + OTHERS).counts.blocked, 1);
  assert.deepEqual(run('101,Ana Lee,Occupied,4000,0\n' + OTHERS).counts, { rows: 3, ready: 2, review: 1, blocked: 0 });
});
test('the date order says how each column was read and what settled it', () => {
  const order = id => Object.fromEntries(sample(id).dateOrders.filter(Boolean).map(d => [d.header, [d.order, d.unclear, d.settledBy]]));
  assert.deepEqual(order('quebec'), { 'Début du bail': ['DMY', false, 'Fin du bail'], 'Fin du bail': ['DMY', false, null] });
  assert.deepEqual(order('export'), { 'Lease From': ['MDY', false, 'Lease To'], 'Lease To': ['MDY', false, null] });
  assert.deepEqual(order('landlord').Start, ['MDY', true, null]);
});

test('amounts, dates, phones and names are read correctly', () => {
  assert.deepEqual(['2,150', '$1,800.00', '1 437,50 $', '(250)', 'n/a'].map(E.parseMoney), [2150, 1800, 1437.5, -250, null]);
  assert.equal(E.parseDate('03/04/2025', 'MDY'), '2025-03-04');
  assert.equal(E.parseDate('03/04/2025', 'DMY'), '2025-04-03');
  assert.equal(E.parseDate('2025-02-30', 'MDY'), null);
  assert.deepEqual(E.parsePhone('416.555.0100'), { ok: true, val: '(416) 555-0100' });
  assert.equal(E.parsePhone('555-012').ok, false);
  assert.equal(E.normName('LEE, ANA'), 'Ana Lee');
});

test('held-back rows are left out of the clean CSV and kept in their own file', () => {
  const r = sample('export'), clean = cells(r.csv), held = cells(r.heldCsv);
  const status = clean[0].indexOf('load_status');
  assert.equal(clean.length - 1, 37);
  assert.equal(held.length - 1, 5);
  assert.deepEqual(clean[0], held[0]);
  assert.deepEqual([...new Set(clean.slice(1).map(c => c[status]))].sort(), ['ready', 'review']);
  assert.deepEqual([...new Set(held.slice(1).map(c => c[status]))], ['blocked']);
});
test('approving a fix moves the row into the clean CSV', () => {
  const body = '101,Ana Lee,Occupied,-1800,0\n' + OTHERS;
  assert.doesNotMatch(run(body).csv, /Ana Lee/);
  assert.match(run(body).heldCsv, /Ana Lee/);
  const fixed = run(body, { overrides: { '2:rent': '1800' } });
  assert.match(fixed.csv, /Ana Lee/);
  assert.equal(cells(fixed.heldCsv).length, 1);
});

// ---------- files an office really has ----------
const free = (text, opts = {}) => E.run(text, { today: '2026-12-17', ...opts });
const table = r => { const [head, ...rows] = cells(r.csv); return rows.map(c => Object.fromEntries(head.map((h, i) => [h, c[i]]))); };
test('"VACANT" where the tenant goes is an empty unit, not a tenant', () => {
  const got = table(free('Unit,Tenant,Rent\n101,John Smith,1850\n102,VACANT,1900\n103,Vacant - Reno,1875\n104,Model Suite,1850\n')).map(x => [x.tenant, x.status]);
  assert.deepEqual(got, [['John Smith', 'Occupied'], ['', 'Vacant'], ['', 'Offline'], ['', 'Offline']]);
});
test('a row split by a comma inside an amount is held back', () => {
  assert.deepEqual(free('Unit,Tenant,Rent\n101,John Smith,1,850\n102,Mary Wong,1850\n').counts, { rows: 2, ready: 1, review: 0, blocked: 1 });
});
test('an English file with common headings keeps Ontario rules and month-first dates', () => {
  const r = free('Unit,Tenant,Phone Number,Email Address,Status,Market,Actual Rent,Lease End\n101,John Smith,416-555-0101,j@x.ca,Occupied,2000,1850,06/05/2027\n');
  assert.deepEqual([r.province, r.rows[0].lease_end], ['ON', '2027-06-05']);
});
test('a dot for thousands is read as thousands, and a column of odd rents needs a review', () => {
  assert.deepEqual(['1.850', '1.850,00', '912.12'].map(E.parseMoney), [1850, 1850, 912.12]);
  assert.equal(free('Unit,Tenant,Rent\n1,A Bo,1.85\n2,C Do,1.90\n').counts.review, 2);
});
test('the building name is carried down, and headings and totals aren’t units', () => {
  const merged = table(free('Property,Unit,Tenant,Rent\nElm,101,Ana Lee,1800\n,102,Bo Li,1850\nOak,101,Cy Ma,1900\n'));
  assert.deepEqual(merged.map(x => `${x.property} ${x.unit}`), ['Elm 101', 'Elm 102', 'Oak 101']);
  const r = free('Unit,Tenant,Rent\n123 Elm St,,\n101,Ana Lee,1800\n102,,\nBasement,,\nCURRENT/VACANT RESIDENTS,,\n103,Cy Ma,1850\nBuilding total,,3650\n3 units,,3650\n');
  assert.deepEqual(table(r).map(x => `${x.property} ${x.unit}`), ['123 Elm St 101', '123 Elm St 102', '123 Elm St BASEMENT', '123 Elm St 103']);
  assert.deepEqual([r.skipped.heading, r.skipped.total], [[2, 6], [8, 9]]);
});
test('a tenant called Total or Summary is kept', () => {
  assert.equal(free('Tenant,Unit,Rent\nTotal Wellness Clinic,2,1900\nSummary Legal Corp,3,1900\nTotal,,3800\n').counts.rows, 2);
});
test('unit names are only shortened when a number follows the word', () => {
  assert.deepEqual(['North 1', 'Stella 4', 'Apple 5', 'NO-7', 'Apt. 12B', 'Unit 5', '#9', 'Suite PH2', 'No 7'].map(E.normUnit), ['NORTH 1', 'STELLA 4', 'APPLE 5', 'NO-7', '12B', '5', '9', 'PH2', '7']);
});
test('yearly rent, rent per square foot and parking are never taken for the monthly rent', () => {
  const r = free('Unit,Tenant,Rent per Sq Ft,Annual Rent,Monthly Parking Rent\n1,Ana Lee,2.65,22200,75\n2,Bo Li,2.50,22800,75\n');
  assert.deepEqual(r.map, ['unit', 'tenant', null, null, null]);
});
test('company names, suffixes and unusual surnames are left alone', () => {
  for (const n of ['Maple Holdings, Inc.', 'Bed Bath & Beyond', 'John Smith & Nguyen', 'John Smith c/o Mary Wong', 'Na']) assert.equal(E.normName(n), n);
  assert.equal(E.normName('HENRY FORD III'), 'Henry Ford III');
  assert.equal(E.normName('Smith, John & Jane'), 'John & Jane Smith');
});
test('two columns with the same name both survive', () => {
  const [row] = table(free('Unit,Tenant,Rent,Notes,Notes\n1,Ana Lee,1800,has a dog,owes keys\n'));
  assert.deepEqual([row.extra_notes, row.extra_notes_2], ['has a dog', 'owes keys']);
});
test('a fix for a column the file doesn’t have is still saved', () => {
  assert.equal(table(free('Unit,Tenant,Rent\n1,Ana Lee,1800\n', { overrides: { '2:deposit': '1800' } }))[0].deposit, '1800');
});
test('Y and N under "Occupied", and a unit Excel turned into a date', () => {
  const r = free('Unit,Tenant,Rent,Occupied\n1,Ana Lee,1800,Y\n2,,1800,N\n2026-01-02,Cy Ma,1800,Y\n');
  assert.deepEqual(r.rows.map(x => x.status), ['Occupied', 'Vacant', 'Occupied']);
  assert.equal(r.counts.blocked, 1);
});
test('a column with both date orders is flagged, even when an order was chosen', () => {
  const r = free('Unit,Tenant,Rent,Lease End\n1,Ana Lee,1800,01/03/2027\n2,Bo Li,1800,05/13/2027\n3,Cy Ma,1800,13/05/2027\n', { dateOrder: { lease_end: 'DMY' } });
  assert.deepEqual(r.issues.map(i => `${i.line} ${i.rule}`), ['2 date-mixed']);
  assert.ok(r.questions.some(q => q.id === 'date-lease_end'));
});
test('a huge title line and a long file are read quickly', () => {
  const start = Date.now();
  free(`${'au '.repeat(50000)}\nUnit,Tenant,Rent\n1,Ana Lee,1800\n`);
  free('Unit,Tenant,Rent\n' + Array.from({ length: 20000 }, (_, i) => `${i + 1},Ana Lee,${1800 + i % 90}`).join('\n'));
  assert.ok(Date.now() - start < 8000, `${Date.now() - start} ms`);
});
test('a line break inside a cell stays inside its cell', () => {
  assert.equal(E.csvCell('1800\r=1+1'), '"1800\r=1+1"');
});

// ---------- the second review ----------
const roll = (text, opts) => table(free(text, opts));
test('a second table is found, and never replaces the first', () => {
  const r = free('Unit,Tenant,Rent\n101,John Smith,1800\n102,Jane Doe,1850\n\nUnit,Tenant,Rent,Lease Start,Lease End\n201,Ann Lee,1900,2026-01-01,2026-12-31\n');
  assert.deepEqual([r.table.headerLine, r.table.second, r.rows[0].unit], [1, 5, '101']);
  assert.equal(free('Unit,Tenant,Rent\n101,John Smith,1800\n\nUnit Type,Units,Market Rent,Actual Rent,Occupancy\n1 Bed,2,2000,1850,100%\n').table.second, 4);
  assert.equal(free('Unit,Tenant,Rent\n1,Ana Lee,1800\nUnit,Tenant,Rent\n2,Bo Li,1800\n').table.second, null, 'a repeated heading is a page break');
});
test('two lines of column names are read as one', () => {
  const r = free('Unit,Unit,Resident,Market,Actual,Resident,Lease\n,Sq Ft,Name,Rent,Rent,Deposit,Expiration\n101,700,Ana Lee,2000,1850,1850,2027-01-31\n');
  assert.deepEqual([r.map, r.table.second, r.rows[0]._line], [['unit', 'sqft', 'tenant', 'market_rent', 'rent', 'deposit', 'lease_end'], null, 3]);
});
test('Quebec room sizes are bedrooms plus two', () => {
  assert.deepEqual(['3½', '4 ½', '4½', '3.5', '5,5', '4 1/2', '1½', '2', '2 BR'].map(E.parseBeds), [1, 2, 2, 1, 3, 2, 0, 2, 2]);
});
test('yearly, weekly and paid amounts are never the rent, and rent with parking included is', () => {
  for (const h of ['Annualized Rent', 'Weekly Rent', 'Rent Paid', 'Previous Rent', 'Proposed Rent', 'Rent Subsidy']) assert.deepEqual(free(`Unit,Tenant,${h}\n1,Ana Lee,1800\n2,Bo Li,1850\n`).map, ['unit', 'tenant', null], h);
  assert.deepEqual(free('Unit,Tenant,Rent (incl. parking),Amount\n1,Ana Lee,1800,75\n2,Bo Li,1850,75\n').map.slice(0, 3), ['unit', 'tenant', 'rent']);
});
test('dates that start with a two-digit year', () => {
  assert.deepEqual(free('Unit,Tenant,Rent,Lease Start,Lease End\n1,Ana Lee,1800,26-03-01,27-02-28\n2,Bo Li,1800,26-04-01,27-03-31\n').rows.map(x => [x.lease_start, x.lease_end]), [['2026-03-01', '2027-02-28'], ['2026-04-01', '2027-03-31']]);
  const r = free('Unit,Tenant,Rent,Lease End\n1,Ana Lee,1800,28-02-27\n');
  assert.equal(r.counts.review, 1);
  assert.ok(r.questions.some(q => /year or the day/.test(q.text)));
  assert.equal(roll('Unit,Tenant,Rent,Lease End\n1,Ana Lee,1800,28-02-27\n2,Bo Li,1800,15-03-27\n')[0].lease_end, '2027-02-28');
});
test('two people in one cell are kept as written and flagged', () => {
  const r = free('Unit,Tenant,Rent\n1,"John Smith, Jane Doe",1800\n2,"Ann Lee\nBo Chan",1800\n3,"De la Cruz, Maria Elena",1800\n4,"Smith, John",1800\n');
  assert.deepEqual(r.rows.map(x => x.tenant), ['John Smith, Jane Doe', 'Ann Lee & Bo Chan', 'Maria Elena De la Cruz', 'John Smith']);
  assert.deepEqual(r.issues.map(i => i.rule), ['two-names']);
});
test('words for an empty unit, a surname that looks like one, and text after it', () => {
  const r = free('Unit,Tenant,Rent\n1,Available Feb 1,1800\n2,*vacant*,1800\n3,For rent,1800\n4,"Vacante, Maria",1800\n5,Vacant - leased to Kim Park Feb 1,1800\n6,Ana Lee,1800\n');
  assert.deepEqual(r.rows.map(x => x.status), ['Vacant', 'Vacant', 'Vacant', 'Occupied', 'Vacant', 'Occupied']);
  assert.deepEqual(r.issues.map(i => `${i.line} ${i.rule}`), ['6 vacant-text']);
});
test('an Excel error is never a tenant or an amount', () => {
  const r = free('Unit,Tenant,Rent\n1,#N/A,1800\n2,Bo Li,#REF!\n');
  assert.deepEqual([r.rows[0].tenant, r.rows[1].rent, r.counts.ready], [null, null, 0]);
});
test('totals and averages are left out wherever the word is', () => {
  const r = free('Property,Unit,Tenant,Rent\n12 Elm St,1,Ana Lee,1800\n12 Elm St,2,Bo Li,1800\n12 Elm St,Total,,3600\n,Average,,1800\nTotal Care Residence,3,Cy Ma,1800\nTotal Elm,12,,22000\n');
  assert.deepEqual(r.rows.map(x => x.unit), ['1', '2', '3']);
  assert.deepEqual(r.skipped.total, [4, 5, 7]);
});
test('a heading that may be a building never leaves the old building on the next units', () => {
  const r = free('Unit,Tenant,Rent\n12 Elm St,,\n101,Ana Lee,1800\nPage 1 of 2,,\n102,Bo Li,1800\nMaple Gardens,,\n201,Cy Ma,1800\nThe Willows,,\n301,Di Wu,1800\n');
  assert.deepEqual(r.rows.map(x => x.property), ['12 Elm St', '12 Elm St', 'Maple Gardens', null]);
  assert.match(r.questions.find(q => q.id === 'building').text, /from line 2, 6/);
});
test('only "month to month" is month to month', () => {
  const r = free('Unit,Tenant,Rent,Lease End\n1,Ana Lee,1800,month-to-month\n2,Bo Li,1800,MTM\n3,Cy Ma,1800,12 months\n4,Di Wu,1800,12 month lease to 2027-04-30\n5,Ed Xu,1800,2027-04-30\n6,Fay Yu,1800,2027-05-31\n7,Gus Za,1800,2027-05-31\n');
  assert.deepEqual(r.rows.map(x => x.mtm), [true, true, false, false, false, false, false]);
  assert.deepEqual(r.issues.map(i => i.line), [4, 5]);
});
test('ordinary column names from small landlords and Quebec are found', () => {
  for (const h of ['Unit,Tenant,Rent 2025-2026', 'Unit,Tenant,Rent,Balance as of 12/01/2026', 'Unit,Tenant,2025,2026', 'Logement,Locataire,Loyer 2026-2027', 'Address,Tenant Name(s),Monthly Amount,Lease Ends', 'Apt #,Who,$,Paid up?', 'Units,Tenants Name,Rents,Deposits', "No d'app.,Nom du locataire,Loyer mensuel,Fin de bail", 'Unit,Resident,Rent,0-30,31-60,61-90', 'Bldg,Apt,Name,Phone #,Rent Amt,Last Month Deposit,Comments', 'Unit,BD/BA,Tenant,Status,Sqft,Market Rent,Rent,Deposit,Lease From,Lease To,Move-in,Move-out,Past Due,NSF Count,Late Count']) assert.equal(E.detectTable([h.split(','), ['x']]).found, true, h);
});
test('a list of houses uses the address as the unit', () => {
  const r = free('Address,Tenant Name(s),Monthly Amount,Lease Ends\n12 Elm St,Ana Lee,1800,2027-01-31\n9 Oak Ave,Bo Li,1900,2027-02-28\n');
  assert.deepEqual([r.counts.ready, r.rows[0].unit], [2, '12 ELM ST']);
  assert.ok(r.questions.some(q => q.id === 'houses'));
});
test('a Quebec file with commas in its addresses is split on semicolons', () => {
  const r = free('Immeuble;Logement;Locataire;Loyer\n123, rue Principale, Montréal;2;Roy, Marie;1 350,00\n123, rue Principale, Montréal;3;Côté, Luc;1 400,00\n');
  assert.deepEqual([r.rows[0].property, r.rows[0].tenant, r.rows[0].rent], ['123, rue Principale, Montréal', 'Marie Roy', 1350]);
});
test('system exports: dates aren’t phones, and Yardi status words are known', () => {
  const r = free('Unit,Resident,Name,Status,Market Rent,Rent,Move In,Lease Start,Lease End,Last Payment\n101,t0012345,Ana Lee,Occupied-NTV,2000,1850,01/15/2020,02/01/2026,01/31/2027,11/30/2026\n102,VACANT,,Vacant-Unrented,2000,0,,,,\n103,t0012346,Bo Li,Occupied No Notice,2000,1900,01/20/2021,03/01/2026,02/28/2027,11/30/2026\n');
  assert.equal(r.map.includes('phone'), false);
  assert.deepEqual([r.map[7], r.rows.map(x => x.status)], ['lease_start', ['Notice given', 'Vacant', 'Occupied']]);
});
test('Quebec’s moving day and Excel’s zero are read', () => {
  assert.equal(E.parseDate('1 juillet 2026'), '2026-07-01');
  assert.equal(E.parseMoney(' $ - '), 0);
});
test('two rows joined by stray quote marks are held back', () => {
  assert.equal(free('Unit,Tenant,Rent\n101,"John Smith,1800\n102,Jane Doe",1850\n103,Bo Li,1850\n').counts.blocked, 1);
});
test('two-digit years: month ends show the likely order, and the person is always asked', () => {
  const starts = r => r.rows.map(x => x.lease_start), ends = r => r.rows.map(x => x.lease_end), asked = r => r.questions.filter(q => q.kind === 'date').length;
  const day = free('Unit,Tenant,Rent,Lease start,Lease end\n1,John Smith,1500,01/07/18,30/06/19\n2,Ana Lee,1550,01/07/16,30/06/27\n3,Marc Roy,1600,01/09/20,31/08/27\n4,Dev Patel,1450,01/02/19,31/01/28\n');
  assert.deepEqual(starts(day), ['2018-07-01', '2016-07-01', '2020-09-01', '2019-02-01']);
  assert.deepEqual(ends(day), ['2019-06-30', '2027-06-30', '2027-08-31', '2028-01-31']);
  assert.equal(asked(day), 2);
  const iso = free('Unit,Tenant,Rent,Move in,Lease end\n1,John Smith,1500,18-07-01,2027-06-30\n2,Ana Lee,1550,22-07-01,2027-06-30\n3,Marc Roy,1600,15-09-01,2027-08-31\n');
  assert.deepEqual(starts(iso), ['2018-07-01', '2022-07-01', '2015-09-01']);
  assert.equal(asked(iso), 1);
});
test('income and summary lines are for a person to check, and aren’t counted as vacant', () => {
  const r = free('Unit,Tenant,Rent,Lease end\n101,Ana Lee,1800,2027-03-31\n102,Bo Li,1750,2027-03-31\nLaundry,,950,\nParking income,,1200,\nLess vacancy,,1500,\nVacant units,1,1500,\n');
  assert.equal(r.counts.ready, 2);
  assert.equal(r.issues.filter(i => i.rule === 'not-a-unit').length, 4);
  assert.ok(r.insights.some(x => /^0 vacant of 2/.test(x)));
});
test('report filters, month columns and repeated names in the heading rows', () => {
  const table = text => E.detectTable(E.parseCSV(text).rows);
  const filters = table('Rent roll,,,\nProperty:,All,Status:,Current\nUnit,Tenant,Rent,Lease End\n101,Ana Lee,1800,2027-03-31\n');
  assert.deepEqual([filters.headerLine, filters.second, filters.data.length], [3, null, 1]);
  for (const head of ['Unit,Tenant,Rent,1-Jan-26,1-Feb-26', 'Unit,Tenant,Rent,30,60,90+', '2026-12-01,Unit,Tenant,Rent']) assert.equal(table(`${head}\n101,Ana Lee,1800,1,2,3\n`).found, true, head);
  assert.deepEqual(table(',,,Market,Actual,Lease,Lease\nUnit,Tenant,Sq Ft,Rent,Rent,Start,End\n101,Ana Lee,700,1500,1400,2026-04-01,2027-03-31\n').header.slice(3, 5), ['Market Rent', 'Actual Rent']);
});
test('a column headed by a month is kept as an extra', () => {
  const r = free('Unit,Tenant,Rent,1-Jan-26,1-Feb-26\n1,Ana Lee,1500,1500,1500\n2,Bo Li,1550,1550,1550\n');
  assert.deepEqual(r.map.slice(3), [null, null]);
});
test('headings between houses and titles at a page break aren’t units or buildings', () => {
  const houses = free('Address,Tenant,Rent,Lease end\nScarborough,,,\n12 Elm St,Ana Lee,1800,2027-03-31\n14 Elm St,Bo Li,1750,2027-03-31\nMarkham,,,\n9 Oak Ave,Cy Ma,1900,2027-03-31\n');
  assert.equal(houses.rows.length, 3);
  const page = free('Sunrise Management,,\nUnit,Tenant,Rent\nElm Court,,\n101,Ana Lee,1800\nSunrise Management,,\nUnit,Tenant,Rent\n101,Bo Li,1750\n');
  assert.deepEqual(page.rows.map(x => x.property), ['Elm Court', 'Elm Court']);
  assert.ok(page.issues.some(i => i.rule === 'dup'));
});
test('cells that say there is no tenant, and half bedrooms outside Quebec', () => {
  const r = free('Unit,Tenant,Rent,Beds\n1,Vacated,1800,1\n2,Empty - needs paint,1800,1\n3,Moved out,1800,1.5\n4,No tenant,1800,1\n5,TBD,1800,1\n6,Superintendent,1800,1\n');
  assert.deepEqual(r.rows.slice(0, 4).map(x => x.status), ['Vacant', 'Vacant', 'Vacant', 'Vacant']);
  assert.deepEqual(r.issues.filter(i => i.rule === 'not-a-tenant').map(i => i.line), [6, 7]);
  assert.equal(r.rows[2].bedrooms, null);
});
