'use strict';
/* A made-up customer. Each file also says what it is, so the sorting is always tested on these. */
const ROLL = require('../rentroll/samples.json')[0].text;
const file = (name, category, ...pages) => ({ name, category, pages });
module.exports = [
  { name: 'Maple Court export.csv', category: 'rentroll', text: ROLL },
  file('Suite 204 signed.pdf', 'lease', 'RESIDENTIAL TENANCY AGREEMENT (Standard Form of Lease)\nThe landlord and tenant agree as follows. The term is fixed, commencing March 1, 2026 and ending February 28, 2027.', 'The monthly rent is $2,150.00. The tenant paid a rent deposit of $2,150.00.'),
  file('Corporation documents.pdf', 'bylaws', 'RULES AND REGULATIONS\n1. Pets. No more than two pets are allowed in a unit. 2. Noise. Quiet hours are from 11 pm to 7 am.', 'An owner, tenant, occupant or visitor must not smoke on the common property. These bylaws are in force.'),
  file('Registered 2009.pdf', 'declaration', 'DECLARATION made under the Condominium Act\nThe proportions of the common interests are set out in Schedule D. Registered plan 1234.'),
  file('COI 2026.pdf', 'insurance', 'CERTIFICATE OF INSURANCE\nNamed insured: Maple Court. Policy number: ABC-1. Policy period: June 1, 2025 to June 1, 2026.', 'Deductible: water damage $25,000. All property, replacement cost $18,500,000.'),
  file('FY2027 approved.pdf', 'budget', 'APPROVED OPERATING BUDGET for the year ending December 31, 2027\nTotal operating expenses $412,300'),
  file('October package.pdf', 'financials', 'UNAUDITED FINANCIAL STATEMENTS\nBalance sheet as at October 31, 2026. Reserve fund $640,250.15. Income statement to follow.'),
  file('Engineer study.pdf', 'reserve', 'RESERVE FUND STUDY (Class 3)\nComponent inventory and 30 year cash flow. Opening balance $598,000'),
  file('Sept board.pdf', 'minutes', 'MINUTES of the board meeting held on September 14, 2026\nThe meeting was called to order at 7 pm. A quorum was present.'),
  file('Otis.pdf', 'contract', 'ELEVATOR MAINTENANCE AGREEMENT\nThis service agreement is effective January 1, 2025 and expires December 31, 2027. The contractor is paid a monthly fee of $780.'),
  file('Roof 2025.pdf', 'inspection', 'INSPECTION REPORT\nRoof membrane. Deficiencies were found at two drains. The warranty is still in force.'),
  file('0098812.pdf', 'invoice', 'INVOICE\nBill to: Maple Court. Amount due: $1,240.00. Please send remittance within 30 days.'),
  { name: 'People.csv', category: 'contacts', text: 'Name,Unit,Email,Phone\nAna Example,101,ana@example.com,416-555-0101\nBo Example,102,bo@example.com,416-555-0102\n' },
  file('Parking.pdf', 'form', 'RESIDENT INFORMATION FORM\nPlease complete this registration form and return it to the office.'),
];
