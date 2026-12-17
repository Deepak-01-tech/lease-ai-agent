// Fictional condo corporation documents. Every name, number and address is invented for this demo.
(function (root) {
const DOCS = [
{ id: 'decl', title: 'Declaration', short: 'Declaration', pages: [
 { n: 1, sections: [
  { h: 'Part 1. Introduction', t: 'This is the declaration of Harbourline Condominium Corporation, a fictional corporation created for this demonstration. The property is a 24-storey residential building at 88 Harbourline Quay, Toronto, with 212 residential units, 236 parking units and 180 locker units. This declaration is made under the Condominium Act, 1998 of Ontario. Where this declaration and the Act differ, the Act governs.' },
  { h: 'Part 2. Common interest and common expenses', t: 'Each owner holds an undivided interest in the common elements in the proportion set out in Schedule D, and contributes to the common expenses in the same proportion. Common expense proportions are based on the floor area of each residential unit. Parking units and locker units each carry a fixed share of 0.012 percent. Common expenses are payable monthly on the first day of each month.' },
  { h: 'Part 3. Units', t: 'Each residential unit may be used only as a private single-family residence. An owner may operate a home office in a residential unit as long as no clients, customers or employees visit the unit and no sign is displayed. Parking units may be used only to park a private passenger vehicle that is licensed and in working order. Locker units may be used only for storage of personal belongings, and no flammable or hazardous material may be stored in a locker.' } ] },
 { n: 2, sections: [
  { h: 'Part 4. Exclusive use common elements', t: 'The owner of a residential unit has exclusive use of the balcony or terrace that adjoins the unit, as shown in Schedule F. The owner must keep the balcony clean and free of snow and ice that could fall. No owner may enclose a balcony, install a privacy screen or change the colour of the balcony railing without the written approval of the board. Planters must have trays and must not be placed on the railing.' },
  { h: 'Part 5. Maintenance and repair', t: 'The corporation maintains and repairs the common elements, including the exclusive use common elements, except that each owner must keep the balcony or terrace clean. Each owner maintains and repairs their own unit and all improvements made to it after registration, including flooring, cabinets, fixtures and appliances. Windows and window frames are common elements and are repaired by the corporation. Damage to the common elements caused by an owner, a resident or a guest is repaired by the corporation and the cost is charged back to the owner of that unit.' },
  { h: 'Part 6. Insurance', t: 'The corporation insures the units and the common elements against major perils for their full replacement cost, excluding improvements made by an owner. Each owner must insure their own improvements, contents and personal liability, and is responsible for the deductible under the corporation\u2019s policy as set out in By-law No. 3.' } ] },
] },
{ id: 'bylaw1', title: 'By-law No. 1: general operation', short: 'By-law 1', pages: [
 { n: 1, sections: [
  { h: 'Article 3. Board of directors', t: 'The board consists of five directors. Each director holds office for a term of three years, and the terms are staggered so that no more than two terms end in the same year. A director must be at least 18 years old and must not be more than 60 days in arrears of common expenses for any unit they own. The board meets at least four times a year. Three directors form a quorum.' },
  { h: 'Article 4. Meetings of owners', t: 'The annual general meeting is held within six months after the end of each fiscal year. The quorum for a meeting of owners is 25 percent of the units. Owners may attend and vote in person, by proxy, or electronically where the board has arranged electronic voting. Notice of a meeting is sent at least 15 days before the meeting.' } ] },
 { n: 2, sections: [
  { h: 'Article 6. Fiscal year and records', t: 'The fiscal year of the corporation ends on December 31 of each year. An owner may ask to examine or receive a copy of the records of the corporation by sending a written request to the property manager. Core records are provided within 30 days of the request. A fee may be charged for copies of records that are not core records.' },
  { h: 'Article 7. Late payment of common expenses', t: 'Common expenses not paid by the 10th day of the month are in arrears. Arrears bear interest at 12 percent a year, calculated monthly, and the owner is charged an administrative fee of $50 for each late payment. The corporation may register a lien against a unit when common expenses are in arrears for 30 days or more, and the owner pays the legal costs of the lien.' },
  { h: 'Article 8. Property manager', t: 'The board may engage a licensed condominium management provider. The property manager for Harbourline is reached through the management office on the ground floor, open Monday to Friday from 9 a.m. to 5 p.m. After hours, residents contact the concierge desk, which is staffed 24 hours a day.' } ] },
] },
{ id: 'bylaw3', title: 'By-law No. 3: insurance deductibles', short: 'By-law 3', pages: [
 { n: 1, sections: [
  { h: 'Section 1. Owner responsible for deductible', t: 'Where damage to a unit or the common elements is caused by an act or omission of an owner, a resident, a tenant or their guests, or originates from a unit, the owner of that unit is responsible for the deductible under the corporation\u2019s insurance policy, up to a maximum of $10,000 for each occurrence. This applies whether or not the owner was at fault.' },
  { h: 'Section 2. Water damage from a unit', t: 'Damage that originates from a unit includes water escaping from a toilet, sink, dishwasher, washing machine, water heater or other fixture or appliance within the unit, and water that escapes because a window or balcony door was left open. The owner is responsible for the deductible amount for each occurrence, and that amount is added to the common expenses for the unit and may be collected in the same way.' },
  { h: 'Section 3. Owner insurance', t: 'Each owner is strongly encouraged to carry insurance that covers the deductible under the corporation\u2019s policy. The corporation\u2019s policy deductible for water damage is currently $10,000. A tenant\u2019s insurance policy does not replace the owner\u2019s responsibility under this by-law.' } ] },
] },
{ id: 'rules', title: 'Rules', short: 'Rules', pages: [
 { n: 1, sections: [
  { h: 'Rule 1. Noise', t: 'No resident may create noise that disturbs other residents. Quiet hours are from 11 p.m. to 7 a.m. every day. Musical instruments may not be played during quiet hours. Hard flooring installed after registration must have a sound-reducing underlay with a rating approved by the board.' },
  { h: 'Rule 2. Pets', t: 'A resident may keep no more than two pets in a unit, being ordinary domestic dogs, cats, birds or fish. Dogs must be on a leash at all times on the common elements and must use the service elevator. Pet owners must clean up after their pets immediately. A pet that the board finds to be a nuisance or a danger must be removed within two weeks of written notice from the board.' },
  { h: 'Rule 3. Smoking and vaping', t: 'Smoking or vaping tobacco or cannabis is not permitted anywhere on the common elements, including balconies, terraces, the rooftop deck and within nine metres of any entrance. Growing cannabis plants is not permitted in units or on balconies.' } ] },
 { n: 2, sections: [
  { h: 'Rule 4. Balconies and barbecues', t: 'Only electric barbecues are permitted on balconies and terraces. Propane and charcoal barbecues are not permitted anywhere on the property. Nothing may be hung from or over a balcony railing, including laundry, towels and signs. Feeding birds from balconies is not permitted.' },
  { h: 'Rule 5. Moving in and out', t: 'All moves, including deliveries of furniture and appliances, must be booked through the management office at least 48 hours in advance. Moves use the service elevator only, Monday to Saturday from 9 a.m. to 6 p.m. No moves are allowed on Sundays or statutory holidays. A refundable deposit of $250 is required to book a move and is returned after the concierge inspects the elevator and hallways for damage.' },
  { h: 'Rule 6. Leasing units', t: 'An owner who leases a unit must give the management office a copy of the lease, the names of the tenants and the owner\u2019s address for service within 10 days after the lease begins. A unit may not be leased for a term of less than 30 days. Short-term rentals, including rentals through online booking platforms, are not permitted. Tenants must receive a copy of the declaration, by-laws and rules.' } ] },
 { n: 3, sections: [
  { h: 'Rule 7. Renovations', t: 'An owner must give the management office written notice and receive written approval before starting a renovation that involves flooring, plumbing, electrical work, walls or kitchen and bathroom fixtures. Renovation work that makes noise is allowed Monday to Friday from 9 a.m. to 5 p.m. only. Contractors must carry liability insurance and must use the service elevator. Any change to a common element, including the window, the balcony or the front door of a unit, also needs a written agreement with the corporation.' },
  { h: 'Rule 8. Amenities', t: 'The amenities are open from 6 a.m. to 11 p.m. The party room may be booked by an owner or tenant for a fee of $150 plus a refundable deposit of $500, and parties must end by 11 p.m. The two guest suites may be booked for up to four nights at a time for $90 a night. Children under 14 must be with an adult in the gym and the pool. Glass containers are not permitted on the pool deck.' },
  { h: 'Rule 9. Parking, bicycles and garbage', t: 'Visitor parking is limited to 24 hours per vehicle and visitors must register with the concierge. Residents may not park in visitor parking. Bicycles must be stored in the bicycle room or inside a unit and may not be stored on balconies. Electric vehicle chargers may be installed in a parking unit only with an agreement under the Act and an electrician approved by the board. The garbage chute may be used from 8 a.m. to 11 p.m., and recycling and organics go to the bins in the garbage room on each floor.' } ] },
] },
{ id: 'budget', title: '2027 Budget', short: 'Budget', pages: [
 { n: 1, sections: [
  { h: 'Summary', t: 'The board approved the 2027 operating budget on November 18, 2026. Total common expense revenue for 2027 is $2,947,000. The average monthly common expense will increase by 4.5 percent compared with 2026, mainly because of higher insurance premiums and the increased contribution to the reserve fund. The average monthly common expense for a residential unit in 2027 is about $0.71 per square foot.' },
  { h: 'Main expenses', t: 'Insurance: $312,000, up 11 percent from 2026. Utilities, including hydro, gas and water: $684,000. Concierge and security: $398,000. Property management: $176,000. Repairs and maintenance: $341,000. Cleaning: $152,000. Elevator contract: $64,000. Administration and audit: $58,000. Contingency: $40,000.' },
  { h: 'Reserve fund contribution', t: 'The contribution to the reserve fund for 2027 is $722,000, up from $668,000 in 2026, as recommended by the 2025 reserve fund study. The contribution is collected as part of the monthly common expenses. No special assessment is planned for 2027.' } ] },
] },
{ id: 'rfs', title: 'Reserve fund study summary (2025)', short: 'Reserve fund', pages: [
 { n: 1, sections: [
  { h: 'Purpose', t: 'A reserve fund pays for the major repair and replacement of the common elements and assets of the corporation. This summary is based on the comprehensive reserve fund study completed in 2025 by an independent engineering firm. The next study is an updated study without a site inspection, due in 2028.' },
  { h: 'Fund position', t: 'The reserve fund balance on December 31, 2025 was $4,180,000. The study recommends annual contributions rising by 8 percent a year from 2026 to 2030 and by 2 percent a year after that. With these contributions, the fund is projected to stay above $1,000,000 at all times over the 30-year period of the study.' },
  { h: 'Major projects planned', t: 'Roof membrane replacement in 2029, estimated at $610,000. Elevator modernization for all four elevators in 2031, estimated at $1,450,000. Garage membrane and concrete repairs in 2032, estimated at $980,000. Corridor carpet and lighting renewal in 2030, estimated at $720,000. Window sealant replacement in 2034, estimated at $540,000. Estimates are in 2025 dollars.' } ] },
] },
];
const EVAL = [
 { q: 'Can I have a dog?', doc: 'rules', page: 1 },
 { q: 'How many pets am I allowed?', doc: 'rules', page: 1 },
 { q: 'Can I use a propane BBQ on my balcony?', doc: 'rules', page: 2 },
 { q: 'Is Airbnb allowed?', doc: 'rules', page: 2 },
 { q: 'How much notice do I need to book the elevator for a move?', doc: 'rules', page: 2 },
 { q: 'What is the move deposit?', doc: 'rules', page: 2 },
 { q: 'When are quiet hours?', doc: 'rules', page: 1 },
 { q: 'What hours can contractors do noisy renovation work?', doc: 'rules', page: 3 },
 { q: 'How much does the party room cost?', doc: 'rules', page: 3 },
 { q: 'How long can visitors park?', doc: 'rules', page: 3 },
 { q: 'Can I smoke on my balcony?', doc: 'rules', page: 1 },
 { q: 'Who pays the insurance deductible if my dishwasher leaks?', doc: 'bylaw3', page: 1 },
 { q: 'What is the maximum deductible an owner can be charged?', doc: 'bylaw3', page: 1 },
 { q: 'Who repairs my windows?', doc: 'decl', page: 2 },
 { q: 'Can I install a privacy screen on the balcony?', doc: 'decl', page: 2 },
 { q: 'Can I run a business from my unit?', doc: 'decl', page: 1 },
 { q: 'How much are condo fees going up in 2027?', doc: 'budget', page: 1 },
 { q: 'Is there a special assessment coming?', doc: 'budget', page: 1 },
 { q: 'When will the elevators be replaced?', doc: 'rfs', page: 1 },
 { q: 'How much is in the reserve fund?', doc: 'rfs', page: 1 },
 { q: 'What happens if I pay my fees late?', doc: 'bylaw1', page: 2 },
 { q: 'How many directors are on the board?', doc: 'bylaw1', page: 1 },
 { q: 'What is the quorum for an owners meeting?', doc: 'bylaw1', page: 1 },
 { q: 'How do I get a copy of the corporation records?', doc: 'bylaw1', page: 2 },
 { q: 'Can I store my bike on the balcony?', doc: 'rules', page: 3 },
 { q: 'Is there a gym dress code?', none: true },
 { q: 'What is the wifi password for the lobby?', none: true },
 { q: 'Who is the president of the board?', none: true },
 { q: 'Can I install a hot tub on my terrace?', none: true },
 { q: 'What is the property manager\u2019s phone number?', none: true },
];
const HELDOUT = [
 { q: 'Are cats allowed?', doc: 'rules', page: 1 },
 { q: 'Can I hang laundry on my balcony?', doc: 'rules', page: 2 },
 { q: 'Can I charge my electric car in my parking spot?', doc: 'rules', page: 3 },
 { q: 'When can I use the garbage chute?', doc: 'rules', page: 3 },
 { q: 'How much is a guest suite per night?', doc: 'rules', page: 3 },
 { q: 'Can I rent my unit out for a weekend?', doc: 'rules', page: 2 },
 { q: 'Do I need permission to replace my flooring?', doc: 'rules', page: 3 },
 { q: 'What interest is charged on overdue common expenses?', doc: 'bylaw1', page: 2 },
 { q: 'How long is a director\u2019s term?', doc: 'bylaw1', page: 1 },
 { q: 'What does the corporation\u2019s insurance cover?', doc: 'decl', page: 2 },
 { q: 'When is the roof being replaced?', doc: 'rfs', page: 1 },
 { q: 'How much is the insurance budget for 2027?', doc: 'budget', page: 1 },
 { q: 'Can I grow cannabis in my unit?', doc: 'rules', page: 1 },
 { q: 'What hours is the management office open?', doc: 'bylaw1', page: 2 },
 { q: 'Is there a limit on visitor parking?', doc: 'rules', page: 3 },
 { q: 'What is the pool temperature?', none: true },
 { q: 'Does the building have a sauna?', none: true },
 { q: 'What is the fine for a noise complaint?', none: true },
 { q: 'Who is the building superintendent?', none: true },
 { q: 'Is the lobby open on Christmas?', none: true },
];
const api = { DOCS, EVAL, HELDOUT };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CondoDocs = api;
})(typeof self !== 'undefined' ? self : this);
