'use strict';
/* Made-up reports, laid out the way Yardi exports usually look. Every person here is invented, and the mistakes are planted. */
const ROLL = `Rent Roll with Lease Charges,,,,,,,,,,,,,
Elm Court (elm),,,,,,,,,,,,,
As Of = 12/31/2026,,,,,,,,,,,,,
Month Year = 12/2026,,,,,,,,,,,,,
Unit,Unit Type,Unit,Resident,Name,Market,Charge,Amount,Resident,Other,Move In,Lease,Move Out,Balance
,,Sq Ft,,,Rent,Code,,Deposit,Deposit,,Expiration,,
Current/Notice/Vacant Residents,,,,,,,,,,,,,
101,1br,640,t0000101,"Marlow, Ida","1,850.00",rent,"1,790.00","1,790.00",0.00,03/15/2024,03/31/2027,,0.00
,,,,,,park,75.00,,,,,,
,,,,,,Total,"1,865.00",,,,,,
102,1br,640,t0000102,"Okafor, Ben","1,850.00",rent,"1,815.00","1,815.00",0.00,07/01/2025,01/20/2027,,"1,815.00"
,,,,,,Total,"1,815.00",,,,,,
103,2br,820,t0000103,"Reyes, Lucia","2,300.00",rent,"2,240.00","2,240.00",200.00,09/01/2022,08/31/2026,,"4,555.00"
,,,,,,park,75.00,,,,,,
,,,,,,Total,"2,315.00",,,,,,
104,2br,820,VACANT,VACANT,"2,300.00",,0.00,0.00,0.00,,,,0.00
201,1br,640,t0000201,"Petrov, Anna","1,875.00",rent,"1,825.00","1,825.00",0.00,11/01/2025,02/28/2027,02/28/2027,-50.00
,,,,,,Total,"1,825.00",,,,,,
Future Residents/Applicants,,,,,,,,,,,,,
104,2br,820,t0000301,"Lindqvist, Per","2,300.00",rent,"2,295.00",500.00,0.00,02/01/2027,01/31/2028,,0.00
,,,,,,Total,"2,295.00",,,,,,
Total,Elm Court,,,,"12,475.00",,"10,115.00","8,170.00",200.00,,,,"6,320.00"
Summary Groups,,Square Footage,Market Rent,Lease Charges,,,,,,,,,
Occupied Units,,"2,740","7,875.00","7,820.00",,,,,,,,,
`;
const AGING = `Aged Receivables,,,,,,,,,,,
As of 12/31/2026,,,,,,,,,,,
Property,Unit,Resident,Name,Status,Total Unpaid Charges,0-30 days,31-60 days,61-90 days,Over 90 days,Prepays,Balance
elm,102,t0000102,"Okafor, Ben",Current,"1,815.00","1,815.00",0.00,0.00,0.00,0.00,"1,815.00"
elm,103,t0000103,"Reyes, Lucia",Current,"4,630.00","2,315.00",0.00,"1,200.00","1,115.00",0.00,"4,630.00"
elm,201,t0000201,"Petrov, Anna",Notice,0.00,0.00,0.00,0.00,0.00,-50.00,-50.00
elm,105,t0000088,"Haddad, Sam",Past,640.00,0.00,0.00,0.00,640.00,0.00,640.00
Total elm,,,,,"7,085.00","4,130.00",0.00,"1,200.00","1,755.00",-50.00,"7,035.00"
`;
const LEASES = `Resident Lease Expirations,,,,,,
Elm Court (elm),,,,,,
Unit,Resident,Name,Rent,Lease From,Lease To,Move Out
101,t0000101,"Marlow, Ida","1,790.00",04/01/2026,03/31/2027,
102,t0000102,"Okafor, Ben","1,815.00",07/01/2025,01/31/2027,
103,t0000103,"Reyes, Lucia","2,240.00",09/01/2025,08/31/2026,
201,t0000201,"Petrov, Anna","1,825.00",11/01/2025,02/28/2027,02/28/2027
`;
module.exports = [{ name: 'rent roll.csv', text: ROLL }, { name: 'aged receivables.csv', text: AGING }, { name: 'lease expirations.csv', text: LEASES }];
