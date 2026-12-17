'use strict';
// Draws the picture at the top of the README, in a light and a dark version: node docs/make-flow.js
const fs = require('node:fs');
const path = require('node:path');

const ROWS = [
  ['A messy rent roll', 'Rent roll', ['Clean file, with', 'the mistakes listed']],
  ['Leases and condo rules', 'Documents', ['Answers with', 'word-for-word quotes']],
  ['A renter’s message', 'Replies', ['Draft reply, checked', 'for risky wording']],
  ['Your leasing bot', 'Audit', ['27 hard questions scored,', 'instructions improved']],
  ['Repairs and renewals', 'Tracker', ['One list, with what’s', 'late at the top']],
  ['A new customer’s files', 'Onboarding', ['Sorted files, key dates', 'and gaps listed']],
  ['Reports from Yardi', 'Yardi reports', ['Checked totals, and', 'one combined table']],
];
const THEMES = {
  light: { ink: '#1f2328', soft: '#59636e', line: '#8c959f', box: '#ffffff', edge: '#d1d9e0', agent: '#0b5c4a', agentInk: '#ffffff', you: '#fff1c2', youEdge: '#b98900', youInk: '#3d2e00' },
  dark: { ink: '#f0f6fc', soft: '#9198a1', line: '#6e7681', box: '#151b23', edge: '#3d444d', agent: '#1a7a63', agentInk: '#ffffff', you: '#3b2f0b', youEdge: '#d4a72c', youInk: '#ffe9a8' },
};
const W = 880, TOP = 64, STEP = 72, BOX = 56;
const COL = { give: [8, 236], agent: [296, 188], get: [536, 336] };
const END = TOP + ROWS.length * STEP;

function draw(c) {
  const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 17}" font-weight="${o.weight || 400}" fill="${o.fill || c.ink}" text-anchor="${o.anchor || 'start'}">${s}</text>`;
  const box = ([x, w], y, h, fill, edge) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${edge}" stroke-width="1.5"/>`;
  const arrow = d => `<path d="${d}" fill="none" stroke="${c.line}" stroke-width="2" marker-end="url(#a)"/>`;
  const right = ([x, w]) => x + w, middle = ([x, w]) => x + w / 2;
  const heads = [['give', 'You give it'], ['agent', 'The agent'], ['get', 'You get back']].map(([k, s]) => text(COL[k][0] + 2, 40, s, { size: 18, weight: 700, fill: c.soft }));
  const rows = ROWS.map(([give, agent, get], i) => {
    const y = TOP + i * STEP, mid = y + BOX / 2;
    return [box(COL.give, y, BOX, c.box, c.edge), text(COL.give[0] + 16, mid + 6, give), arrow(`M${right(COL.give) + 4} ${mid}H${COL.agent[0] - 8}`),
      box(COL.agent, y, BOX, c.agent, c.agent), text(middle(COL.agent), mid + 6, agent, { weight: 700, size: 18, fill: c.agentInk, anchor: 'middle' }), arrow(`M${right(COL.agent) + 4} ${mid}H${COL.get[0] - 8}`),
      box(COL.get, y, BOX, c.box, c.edge), text(COL.get[0] + 16, mid - 4, get[0]), text(COL.get[0] + 16, mid + 17, get[1])].join('\n');
  });
  const y = END + 24, mid = y + 34, check = [536, 336], learn = [196, 288];
  const loop = [arrow(`M${middle(check)} ${END - STEP + BOX + 4}V${y - 8}`),
    box(check, y, 68, c.you, c.youEdge), text(check[0] + 16, y + 29, 'You check it', { weight: 700, size: 18, fill: c.youInk }), text(check[0] + 16, y + 52, 'Nothing is sent for you', { fill: c.youInk }),
    arrow(`M${check[0] - 4} ${mid}H${right(learn) + 8}`),
    box(learn, y, 68, c.box, c.agent), text(learn[0] + 16, y + 29, 'Your correction is tested', { weight: 700, size: 18 }), text(learn[0] + 16, y + 52, 'Kept only if it helps', { fill: c.soft }),
    arrow(`M${middle(COL.agent)} ${y - 4}V${END - STEP + BOX + 8}`)];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y + 80}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" role="img" aria-labelledby="t">
<title id="t">What you give each of the seven agents, what you get back, and how your corrections improve them</title>
<defs><marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${c.line}"/></marker></defs>
${[...heads, ...rows, ...loop].join('\n')}
</svg>
`;
}
for (const [name, colors] of Object.entries(THEMES)) fs.writeFileSync(path.join(__dirname, `flow-${name}.svg`), draw(colors));
