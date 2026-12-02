// Checks the draft room's board by position, js/draft-board.js (Tim,
// 2026-12-02: "show a draft board or something so I can easily see how many
// players from each position I've already drafted").
//
//   node test-draft-board.mjs
//
// The count against the league's starting slots (QB RB RB WR WR TE FLEX D/ST K),
// and the grid: a 10-team, 16-round snake at its real size, then a followed
// auction whose picks carry ESPN team ids and no snake order.

import { moduleUrl } from './repo.mjs';

const B = await import(moduleUrl('js/draft-board.js'));
const M = await import(moduleUrl('js/draft-model.js'));

let pass = 0;
let fail = 0;
const ok = (cond, name, detail = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${name}${detail ? ` — ${String(detail).slice(0, 400)}` : ''}`); }
};
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const said = (list) => list.map((c) => `${c.label} ${c.have}/${c.need} ${c.state}`);

// ------------------------------------------------------------------ the count
eq(said(B.positionCounts([])), ['QB 0/1 empty', 'RB 0/2 empty', 'WR 0/2 empty', 'TE 0/1 empty', 'FLEX 0/1 empty', 'K 0/1 empty', 'D/ST 0/1 empty'],
  'count: nothing drafted, every slot empty, in the order QB RB WR TE FLEX K D/ST');
// Tim's own example: QB 1/1, RB 3/2, WR 2/2, TE 0/1.
eq(said(B.positionCounts(['RB', 'WR', 'RB', 'QB', 'WR', 'RB'])),
  ['QB 1/1 full', 'RB 3/2 full', 'WR 2/2 full', 'TE 0/1 empty', 'FLEX 1/1 full', 'K 0/1 empty', 'D/ST 0/1 empty'],
  'count: the third RB is over his two slots and fills FLEX');
eq(said(B.positionCounts(['RB', 'WR'])), ['QB 0/1 empty', 'RB 1/2 part', 'WR 1/2 part', 'TE 0/1 empty', 'FLEX 0/1 empty', 'K 0/1 empty', 'D/ST 0/1 empty'],
  'count: one of two is part filled, and FLEX takes nobody yet');
eq(said(B.positionCounts(['TE', 'TE', 'QB', 'QB', 'DST', 'K'])).filter((s) => /^(QB|TE|FLEX|K|D\/ST)/.test(s)),
  ['QB 2/1 full', 'TE 2/1 full', 'FLEX 1/1 full', 'K 1/1 full', 'D/ST 1/1 full'], 'count: a second TE is FLEX, a second QB is not');
eq(B.positionCounts(['RB', 'RB', 'RB', 'RB', 'WR', 'WR', 'WR']).find((c) => c.pos === 'FLEX').have, 3, 'count: FLEX counts every RB/WR/TE past his slots');

// ---------------------------------------------------- the grid, a real snake
const teams = 10;
const rounds = 16;
const slot = 4;
const drafted = [];
for (let o = 1; o <= 47; o++) drafted.push({ playerId: 1000 + o, overall: o, mine: M.slotAtPick(o, teams) === slot });
const g = B.boardGrid({ drafted, teams, rounds, slot, current: 48 });
eq([g.cols.length, g.rows.length], [10, 16], 'grid: ten teams across, sixteen rounds down');
eq(g.cols.map((c) => c.mine), [false, false, false, true, false, false, false, false, false, false], 'grid: my column is slot 4');
eq(g.rows[0].map((c) => c.d && c.d.overall), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'grid: round 1 runs left to right');
eq(g.rows[1].map((c) => c.d && c.d.overall), [20, 19, 18, 17, 16, 15, 14, 13, 12, 11], 'grid: round 2 snakes back');
eq(g.rows[4].map((c) => (c.d ? c.d.overall : c.next ? 'next' : null)), [41, 42, 43, 44, 45, 46, 47, 'next', null, null], 'grid: round 5 so far, pick 48 on the clock');
eq(g.rows.flat().filter((c) => c.d).length, 47, 'grid: every pick once');
eq(g.rows.flat().filter((c) => c.d && c.d.mine).every((c) => c.mine), true, 'grid: each of my picks sits in my column');
eq(B.boardGrid({ drafted: [], teams, rounds, slot, current: 1 }).rows[0].map((c) => c.next), [true, false, false, false, false, false, false, false, false, false],
  'grid: an empty draft, pick 1 on the clock, my column still marked');

// ---------------------------------------- a followed auction (ESPN team ids)
// Nominations in no snake order; team 8 is mine; 7 teams have bought so far.
const order = [3, 8, 5, 3, 1, 9, 8, 2, 7, 5, 8];
const auc = order.map((teamId, i) => ({ playerId: 500 + i, overall: i + 1, teamId, mine: teamId === 8 }));
const a = B.boardGrid({ drafted: auc, teams, rounds, slot, current: auc.length + 1 });
eq(a.cols.length, 10, 'auction: still ten columns before every team has bought');
eq(a.cols.findIndex((c) => c.mine), 1, 'auction: my column is team 8 (second to buy)');
eq(a.rows.map((r) => r[1].d && r[1].d.playerId).slice(0, 4), [501, 506, 510, null], 'auction: my three men down my column, in the order bought');
eq(a.rows.flat().filter((c) => c.next).length, 0, 'auction: no snake pick is marked on the clock');

// ---------------------------------------------------------------- the names
eq([B.cellName("Ja'Marr Chase", 'WR'), B.cellName('Travis Etienne Jr.', 'RB'), B.cellName('Steelers D/ST', 'DST'), B.cellName('Kenneth Walker III', 'RB')],
  ["Chase", 'Etienne', 'Steelers', 'Walker'], 'names: the last name; a D/ST is its team');

console.log(fail ? `\n${fail} failed, ${pass} passed` : `\nAll ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
