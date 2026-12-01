// The dot graphs' ways of analyzing (js/dot-views.js; docs/dot-graphs-plan.md).
// Pure: the 50% line on hand-worked data, the groups, the axes, the touchdown
// count off ESPN's stat line, and the read that fills in weeks stored without.
//
//   node test-dot-graphs.mjs
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO } from './repo.mjs';

// DV_MODULE: another copy of the module, to see the suite fail against a mutation.
const mod = (p) => import(pathToFileURL(path.join(REPO, p)).href);
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log(`FAIL ${msg}`); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const near = (a, b, tol, msg) => ok(typeof a === 'number' && Math.abs(a - b) <= tol, `${msg}: got ${a}, want ${b}`);

const bag = new Map();
globalThis.localStorage = {
  getItem: (k) => (bag.has(k) ? bag.get(k) : null), setItem: (k, v) => bag.set(k, String(v)),
  removeItem: (k) => bag.delete(k), key: (i) => [...bag.keys()][i] ?? null, get length() { return bag.size; },
};
const dv = process.env.DV_MODULE ? await import(pathToFileURL(process.env.DV_MODULE).href) : await mod('js/dot-views.js');

// ---- the 50% line, by hand (the plan's four) ----
const L = (pairs) => pairs.map(([points, win]) => ({ points, win }));
const at = (pairs) => { const r = dv.winLine(L(pairs), { min: 2 }); return r && r.at; };
near(at([[100, 1], [100, 0], [100, 0], [100, 0], [120, 1], [120, 1], [120, 1], [120, 0]]), 110, 1e-6, '1 of 4 at 100, 3 of 4 at 120');
const second = dv.winLine(L([[100, 1], [100, 0], [100, 0], [100, 0], [130, 1], [130, 1], [130, 0]]), { min: 2 });
near(second && second.at, 100 + (30 * Math.log(3)) / (Math.log(3) + Math.log(2)), 1e-6, '1 of 4 at 100, 2 of 3 at 130');
near(second && second.at, 118.39, 0.01, 'which is 118.39');
near(second && second.slope, (Math.log(3) + Math.log(2)) / 30, 1e-6, 'and its slope per point');
near(at([[80, 0], [90, 0], [95, 1], [105, 0], [110, 1], [120, 1]]), 100, 1e-6, 'symmetric about 100');
const clean = dv.winLine(L([[90, 0], [100, 0], [110, 1], [120, 1]]), { min: 2 });
eq(clean && [clean.at, clean.clean], [105, true], 'clean separation is the middle of the gap');
eq(at([[90, 0], [100, 0], [105, 0.5], [110, 1], [120, 1]]), 105, 'a tie inside the gap is still clean');
eq(at([[90, 1], [100, 1], [110, 0], [120, 0]]), null, 'higher scores lost: no line');
eq(at([[90, 1], [95, 1], [100, 0], [105, 1], [110, 0], [120, 0]]), null, 'higher scores mostly lost: no line');
eq(at([[90, 1], [100, 0], [110, 1], [100, 0], [110, 0], [90, 0]]), null, 'flat: no line');
eq(at([[100, 1], [100, 0], [100, 1]]), null, 'one score: no line');
eq(at([[100, 1], [110, 1], [120, 1]]), null, 'nobody lost: no line');
eq(dv.winLine(L([[90, 0], [120, 1]])), null, 'two rows are too few');
const many = (n) => L(Array.from({ length: n }, (_, i) => [90 + i, i % 3 === 0 ? (i > n / 2 ? 0 : 1) : i > n / 2 ? 1 : 0]));
eq(dv.WIN_LINE_MIN, 20, 'the fewest team-weeks');
ok(dv.winLine(many(19)) === null, '19 team-weeks: none');
ok(dv.winLine(many(20)) !== null, '20: a line');
near(at([[100, 0], [100, 0.5], [120, 1], [120, 0.5]]), 110, 1e-6, 'a tie counts half');
eq(dv.winLine(L([[NaN, 1], [null, 0]]), { min: 0 }), null, 'bad rows are dropped');
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const big = Array.from({ length: 4000 }, () => {
  const p = 70 + 90 * rnd();
  return { points: p, win: rnd() < 1 / (1 + Math.exp(-(p - 112) / 14)) ? 1 : 0 };
});
near((dv.winLine(big) || {}).at, 112, 2.5, 'a known curve comes back');

// ---- the rows ----
const W = (week, actual, oppActual, projected = 100) => ({ week, actual, oppActual, projected, oppId: 9, won: actual > oppActual, tied: actual === oppActual });
const teams = [
  { id: 1, weekly: [W(1, 110, 90), W(2, 80, 95), W(3, 99, 99)] },
  { id: 2, weekly: [W(1, 90, 110), W(2, 95, 80), W(3, 99, 99)] },
  { id: 3, weekly: [W(1, 100, 101), W(2, 120, 130), { week: 3, actual: 50, oppActual: null }] },
  { id: 4, weekly: [W(1, 101, 100), W(2, 130, 120)] },
];
eq(dv.winRows(teams).length, 10, 'one row a side a finished game');
eq(dv.winRows(teams, 3).length, 8, 'the week being played is left out');
eq(dv.winRows(teams).filter((r) => r.win === 0.5).length, 2, 'both sides of a tie are half');
const med = dv.weekMedians(teams);
eq([med.get(1), med.get(2)], [100.5, 107.5], 'the week medians');
ok(!dv.weekMedians(teams, 3).has(3), 'none for the week being played');
eq([dv.median([3, 1, 2]), dv.median([])], [2, null], 'median');
eq(teams.map((t) => dv.resultOf(t.weekly[0])), ['won', 'lost', 'lost', 'won'], 'results');
eq([dv.resultOf(teams[0].weekly[2]), dv.resultOf(teams[2].weekly[2]), dv.resultOf(null)], ['tied', 'none', 'none'], 'a tie, and no opponent');
eq(teams.map((t) => dv.luckOf(t.weekly[1], med)), ['fair', 'lucky', 'unlucky', 'fair'], 'luck: 80 lost, 95 won under 107.5, 120 lost over it, 130 won');
eq(dv.luckOf(W(9, 1, 2), med), 'none', 'a week with no median');
eq([dv.projOf(10, 12), dv.projOf(10, 8), dv.projOf(10, 10), dv.projOf(null, 8)], ['beat', 'missed', 'met', 'none'], 'against the projection');
eq([dv.closeOf(W(1, 100, 90)), dv.closeOf(W(1, 100.1, 90)), dv.closeOf(null)], ['close', 'clear', 'none'], '10 is close, 10.1 is not');
eq([dv.changeOf(2), dv.changeOf(-2), dv.changeOf(1.9), dv.changeOf(null)], ['up', 'down', 'same', 'none'], 'change');

// ---- touchdowns ----
eq([0, 1, 2, 3, 5, null, undefined].map(dv.tdGroup), ['0', '1', '2', '3', '3', 'none', 'none'], 'TD groups; unknown is never 0');
eq([dv.tdShare(6, 12), dv.tdShare(0, 12), dv.tdShare(6, -1), dv.tdShare(null, 9), dv.tdShare(6, 5)], [0.5, 0, null, null, 1], 'TD share');
eq([dv.shareGroup(1, 6, 12), dv.shareGroup(1, 6, 12.1), dv.shareGroup(0, 0, 9), dv.shareGroup(null, null, 9)], ['most', 'some', 'zero', 'none'], 'TD share groups');
const man = { proj: 10, actual: 18.4, td: 2, tdPts: 12, week: 3 };
near(dv.playerAxis('notd', man), 6.4, 1e-9, 'points without the touchdowns');
eq(dv.playerAxis('td', { ...man, td: null }), null, 'no data is not 0 on the axis');
eq(dv.playerAxis('notd', { ...man, td: null, tdPts: null }), null, 'nor in the points without them');
eq([dv.playerAxis('notd', { ...man, tdPts: null }), dv.shareGroup(2, null, 18.4)], [null, 'none'], 'touchdowns with no known points: no data');
near(dv.playerAxis('miss', man), 8.4, 1e-9, 'projection miss');
const row = W(4, 110, 95.5);
eq(['proj', 'actual', 'opp', 'margin', 'miss', 'week'].map((k) => dv.teamAxis(k, row)), [100, 110, 95.5, 14.5, 10, 4], 'a team-week on every axis');
eq([dv.teamAxis('proj', W(1, 9, 8, 0)), dv.teamAxis('bench', row), dv.teamAxis('bench', row, 7.2)], [null, null, 7.2], 'no projection, no lineup');

const espn = await mod('js/espn.js');
const line = (stats, appliedStats = {}) => ({ statSourceId: 0, statSplitTypeId: 1, seasonId: 2026, stats, appliedStats });
eq(espn.touchdownsOf(line({ 4: 2, 25: 1, 3: 280 }, { 4: 8, 25: 6, 3: 11.2 })), { td: 3, tdPts: 14 }, 'a quarterback: thrown and run');
eq(espn.touchdownsOf(line({ 43: 2 }, { 43: 12 })), { td: 2, tdPts: 12 }, 'a receiver');
eq(espn.touchdownsOf(line({ 103: 1, 104: 1, 94: 2, 105: 2 }, { 103: 6, 104: 6 })), { td: 2, tdPts: 12 }, 'a defence: the subtotals 94 and 105 are not added');
eq(espn.touchdownsOf(line({ 101: 1, 102: 1, 93: 1, 63: 1 }, {})), { td: 4, tdPts: 0 }, 'returns, blocked kick, recovered fumble');
eq(espn.touchdownsOf(line({ 53: 4 })), { td: 0, tdPts: 0 }, 'played, none');
// The read that fills in older weeks (kona_player_info) carries no `appliedStats`
// (measured on 1241838): the league's own rules price the counts instead.
const RULES = [{ statId: 4, points: 4 }, { statId: 25, points: 6, pointsOverrides: { 1: 8 } }, { statId: 43, points: 6 }];
const bareLine = (stats) => ({ statSourceId: 0, statSplitTypeId: 1, seasonId: 2026, stats });
eq(espn.touchdownsOf(bareLine({ 4: 2, 25: 1, 3: 280 }), { items: RULES, pos: 1 }), { td: 3, tdPts: 16 }, 'no applied points: the rules price them, the position override first');
eq(espn.touchdownsOf(bareLine({ 25: 1 }), { items: RULES, pos: 2 }), { td: 1, tdPts: 6 }, 'and the flat value for every other position');
eq(espn.touchdownsOf(bareLine({ 25: 1 })), { td: 1 }, 'with no rules the count is known and its points are not: no data, never 0');
eq([espn.touchdownsOf(null), espn.touchdownsOf({ statSourceId: 1, stats: { 4: 2.1 } }), espn.touchdownsOf({ statSourceId: 0 })], [null, null, null], 'no actual line: not known, and a projection is no touchdown');
eq([dv.sampleTds('QB', 27), dv.sampleTds('WR', 9.9), dv.sampleTds('K', 20), dv.sampleTds('RB', null)], [3, 0, 0, null], 'the sample league');

// ---- filling in weeks stored without them ----
const season = await mod('js/season.js');
const store = await mod('js/store.js');
espn.configure({ leagueId: '1241838', season: 2026 });
const asked = [];
globalThis.fetch = async (url, init) => {
  asked.push([String(url), init && init.headers]);
  const json = { players: [{ id: 11, player: { id: 11, defaultPositionId: 2, stats: [
    { ...bareLine({ 25: 2 }), scoringPeriodId: 1 }, { ...bareLine({ 25: 1 }), scoringPeriodId: 2 },
    { ...line({ 25: 9 }), scoringPeriodId: 1, seasonId: 2025 }, { ...line({ 25: 7 }), scoringPeriodId: 0, statSplitTypeId: 0 },
  ] } }] };
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => json, text: async () => JSON.stringify(json) };
};
const held = new Map([
  [1, [{ id: 1, players: [{ playerId: 11, actual: 20 }, { playerId: 12, actual: 4 }, { playerId: 13, actual: null }] }]],
  [2, [{ id: 1, players: [{ playerId: 11, actual: 8 }, { playerId: 14, actual: 3, td: 1, tdPts: 6 }] }]],
]);
const AT = Date.now() - 5000;
store.writeWeek('1241838', 2026, 1, [{ id: 1, players: [{ playerId: 11, actual: 20 }], starters: [{ playerId: 11, actual: 20 }], bench: [] }], { final: true, byesKnown: true, at: AT });
eq(await season.fillTouchdowns(held, [1, 2], RULES), 'ok', 'the read answers');
const p = (w, i) => held.get(w)[0].players[i];
eq([p(1, 0).td, p(1, 0).tdPts, p(2, 0).td, p(2, 0).tdPts], [2, 12, 1, 6], 'each week takes its own line, this season, never the season total');
ok(!('td' in p(1, 1)), 'a man ESPN has no line for stays without: no data, not 0');
eq([p(2, 1).td, p(2, 1).tdPts], [1, 6], 'one already known is left alone');
const kept = store.peekWeek('1241838', 2026, 1);
eq(kept && [kept.teams[0].players[0].td, kept.teams[0].starters[0].td, kept.final], [2, 2, true], 'and the stored played week keeps them');
eq(kept && kept.at, AT, 'with the time it was read, unchanged');
const reads = asked.filter(([u]) => /kona_player_info/.test(u));
eq(reads.length, 1, 'both weeks in one read');
ok(/"value":\[11,12\]/.test(JSON.stringify(reads[0] || '').replace(/\\/g, '')), 'asking only for the men who need it');
asked.length = 0;
eq([await season.fillTouchdowns(new Map([[2, [{ players: [p(2, 0)] }]]]), [2]), asked.length], ['ok', 0], 'nothing missing, nothing asked');
const noRules = new Map([[1, [{ players: [{ playerId: 11, actual: 20 }] }]]]);
await season.fillTouchdowns(noRules, [1]);
eq([noRules.get(1)[0].players[0].td, 'tdPts' in noRules.get(1)[0].players[0]], [2, false], 'no rules: the count alone, no invented points');
globalThis.fetch = async () => { throw new Error('down'); };
eq(await season.fillTouchdowns(held, [1]), 'failed', 'a refused read is said, never thrown');

// ---- the choices ----
eq(dv.chooseAxis({ x: 'proj', y: 'actual', colour: 'none' }, 'x', 'actual'), { x: 'actual', y: 'proj', colour: 'none' }, 'choosing the other axis swaps them');
eq(dv.chooseAxis({ x: 'proj', y: 'actual' }, 'y', 'td'), { x: 'proj', y: 'td' }, 'any other just changes one');
const R = (g, x, y) => { const r = dv.lineRules(g, x, y); return [r.perfect, r.off, r.fit]; };
eq(R('teams', 'proj', 'actual'), [true, true, true], 'the old graph keeps all three');
eq(R('teams', 'actual', 'proj'), [true, false, true], 'turned round there is no Off perfect');
eq(R('teams', 'actual', 'opp'), [true, false, true], 'score against opponent: the equal line');
eq(R('teams', 'actual', 'margin'), [false, false, false], 'margin is made of the score');
eq(R('players', 'miss', 'proj'), [false, false, false], 'so is a miss of its projection');
eq(R('players', 'td', 'actual'), [false, false, true], 'touchdowns against points: a fit, no equal line');
eq(R('players', 'td', 'notd'), [false, false, false], 'no-TD points are made of the touchdowns');
eq(R('preNow', 'pre', 'avg'), [true, true, true], 'preseason vs now');
eq(R('preNow', 'diff', 'pre'), [false, false, false], 'change is made of it');
eq(dv.lineRules('teams', 'proj', 'actual').perfectLabel, 'Perfect projection', 'the old label');
eq([{ x: 'td', y: 'actual' }, { x: 'proj', y: 'notd' }, { x: 'proj', y: 'actual', colour: 'share' }, { x: 'proj', y: 'actual', colour: 'team' }].map(dv.needsTds), [true, true, true, false], 'which views need touchdowns');
const ns = Array.from({ length: 500 }, (_, i) => dv.nudge(`x${i}:3`));
ok(ns.every((v) => v >= -0.3 && v <= 0.3) && new Set(ns).size > 150 && dv.nudge('a') === dv.nudge('a'), 'a nudge is small, varied and the same every draw');
const sp = [{ n: 'a', box: { median: 100 }, values: [90, 110], wins: 1 }, { n: 'b', box: { median: 110 }, values: [100, 101], wins: 0 }, { n: 'c', box: { median: 90 }, values: [40, 180], wins: 2 }];
eq(['median', 'average', 'steady', 'wins'].map((k) => dv.sortSpread(sp, k).map((r) => r.n).join('')), ['bac', 'cba', 'bac', 'cab'], 'sorts');
// Readable without colour: the two sides of a colouring differ in fill.
for (const k of ['result', 'luck', 'proj', 'lineup', 'change']) ok(dv.GROUPS[k][1].hollow && !dv.GROUPS[k][0].hollow, `${k}: the two sides differ in fill`);

console.log(fail ? `\n${pass} passed, ${fail} FAILED` : `\nAll ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
