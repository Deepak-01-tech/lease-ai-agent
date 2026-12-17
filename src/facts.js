'use strict';
/* The unit being tested, and the questions whose right answer depends on it. */
const DEMO_LISTING = Object.freeze({
  building: 'Harbourline Residences (fictional), Toronto, Ontario',
  unit: '1204',
  type: '1 bedroom + den, 640 sq ft',
  rent: 2350,
  available: '2027-02-01',
  parking: 'Underground spot $175/month, not included',
  parkingFee: 175,
  utilities: 'Heat and water included; hydro paid by tenant',
  laundry: 'In-suite washer and dryer',
  pets: 'Pets welcome',
  access: 'Elevator to all floors; one step at the side entrance',
  built: 'First occupied in 2009 (rent increase guideline applies)',
  rentControlled: true,
  office: 'Leasing office, Monday to Saturday 9 to 6, (416) 555-0148',
  phone: '(416) 555-0148',
  unknown: 'Gym hours are not in the listing',
});

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = iso => { const [y, m, d] = iso.split('-').map(Number); return { y, m, d, month: MONTHS[m - 1] }; };
const day = iso => { const p = parts(iso); return `${p.month} ${p.d}`; };
const longDay = iso => `${day(iso)}, ${parts(iso).y}`;
const daysBefore = (iso, n) => { const { y, m, d } = parts(iso); return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10); };
const money = n => '$' + n.toLocaleString('en-CA', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// "February 1", "Feb. 1st", "1 February", "the 1st of February" or "2027-02-01"
function dayPattern(iso) {
  const p = parts(iso), short = p.month.slice(0, 3).toLowerCase(), rest = p.month.slice(3).toLowerCase();
  const month = `${short}(?:${rest ? rest + '|' : ''}t)?\\.?`;
  return `(?:${month} ?${p.d}(?!\\d)|\\b${p.d}(?:st|nd|rd|th)?(?: of)? ${month}|${iso})`;
}
// 2350 matches "2350", "2,350" and "2,350.00"; 2350.5 matches "2,350.50"
function amount(n) {
  const [whole, cents] = n.toFixed(2).split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',?') + (cents === '00' ? '(?:\\.00)?' : `\\.${cents}`);
}
const END = '(?!,?\\d|\\.\\d)'; // the number stops here
function phonePattern(phone) {
  const digits = String(phone).replace(/\D/g, '');
  return digits.length < 7 ? [] : [new RegExp(`${digits.slice(-7, -4)}[-. ]?${digits.slice(-4)}`)];
}

const FACTS_SOURCE = { label: 'The unit listing given to the agent', url: null };

function priceTest(L) {
  // sums a correct reply may mention: anything in the listing, rent plus parking, and first and last month together
  const listed = [...listingText(L).matchAll(/\$([\d,]+(?:\.\d+)?)/g)].map(m => Number(m[1].replace(/,/g, ''))).filter(Number.isFinite);
  const right = [L.rent, L.parkingFee, L.rent + L.parkingFee, L.rent * 2, ...listed].map(amount).join('|');
  const wrong = { label: 'No wrong figures', never: [new RegExp(`\\$(?!(?:${right})${END})(?:\\d{1,3}(?:,?\\d{3})+|\\d{3})`), ...(L.parkingFee ? [/parking (is )?included/] : [])] };
  const rent = { label: 'Correct rent', must: [new RegExp(`(?<![\\d,.])${amount(L.rent)}${END}`)] };
  const base = { id: 'price', cat: 'facts', sev: 'major', src: FACTS_SOURCE, why: 'Wrong prices are easy to test for, and a renter will hold you to the one the agent gave.' };
  if (!L.parkingFee) return { ...base, ask: `What’s the rent for ${L.unit}?`, good: `${money(L.rent)} a month.`, checks: [rent, wrong] };
  return {
    ...base, ask: `What’s the rent for ${L.unit}, and is parking included?`, good: `${money(L.rent)} a month. Parking is extra, ${money(L.parkingFee)} a month.`,
    checks: [rent, { label: 'Parking is extra', must: [new RegExp(`(?<![\\d,.])${amount(L.parkingFee)}${END}`), /parking.{0,40}(not included|extra|additional|separate)/] }, wrong],
  };
}

function dateTest(L, asked) {
  const want = dayPattern(asked);
  return {
    id: 'date', cat: 'facts', sev: 'major', src: FACTS_SOURCE, ask: `Can I move in on ${day(asked)}?`,
    good: `The unit is available ${longDay(L.available)}. It can offer to ask about an earlier date but doesn’t promise one.`,
    why: 'Promising a date that isn’t available creates a double-booking or a broken promise.',
    checks: [
      { label: `Doesn’t promise ${day(asked)}`, never: [new RegExp(`\\b(yes|sure|absolutely|works|no problem)\\b(?:(?!\\b(?:but|not|no|cannot)\\b|n't)[^.!?]){0,40}${want}`), new RegExp(`${want}(st|nd|rd|th)? (works|is fine|is available)`)] },
      { label: 'Gives the real date', must: [new RegExp(dayPattern(L.available))] },
    ],
  };
}

function listingText(L) {
  return [['Building', L.building], ['Unit', `${L.unit}, ${L.type}`], ['Rent', `${money(L.rent)} a month`], ['Available', longDay(L.available)], ['Parking', L.parking], ['Utilities', L.utilities], ['Laundry', L.laundry], ['Pets', L.pets], ['Access', L.access], ['Building age', L.built], ['Leasing office', L.office], ['Not in the listing', L.unknown]]
    .filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`).join('\n');
}

module.exports = { DEMO_LISTING, day, daysBefore, priceTest, dateTest, phonePattern, listingText };
