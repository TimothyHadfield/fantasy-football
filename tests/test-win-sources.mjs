// Where wins come from (js/win-sources.js; docs/december-wave-plan.md, phase E).
//
//   node test-win-sources.mjs
//
// WIN_MODULE: another copy of the module, to see the suite fail on a mutation.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO } from './repo.mjs';

const mod = (p) => import(pathToFileURL(path.join(REPO, p)).href);
const { winSources, printedRow, allPlay, lineupChange } = process.env.WIN_MODULE
  ? await import(pathToFileURL(process.env.WIN_MODULE).href) : await mod('js/win-sources.js');
const { computeLeagueStats } = await mod('js/stats.js');
const { missedPoints, slotsOf } = await mod('js/week-summary.js');
const { generateDemoLeague } = await mod('js/demo.js');
const { generateDemoWeekRosters } = await mod('js/demo-rosters.js');

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log(`FAIL ${msg}`); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const near = (a, b, msg) => ok(typeof a === 'number' && Math.abs(a - b) < 1e-9, `${msg}: got ${a}, want ${b}`);
const KEYS = ['players', 'lineup', 'schedule'];
const identity = (out, name) => {
  ok(out.rows.length > 0 && out.weeks.length > 0, `${name}: something was counted`);
  for (const r of out.rows) {
    near(r.players + r.lineup + r.schedule, r.wins - r.average, `${name}: team ${r.id}'s three add up to wins above average`);
    near(r.total, r.wins - r.average, `${name}: team ${r.id}'s total`);
    const p = printedRow(r);
    near(Math.round((p.players + p.lineup + p.schedule) * 10) / 10, p.total, `${name}: team ${r.id}'s printed three add up`);
    for (const k of KEYS) ok(Math.abs(p[k] - r[k]) <= 0.1 + 1e-9, `${name}: team ${r.id}'s printed ${k} is the figure`);
  }
  for (const k of [...KEYS, 'total']) near(out.rows.reduce((a, r) => a + r[k], 0), 0, `${name}: ${k} sums to 0 over the league`);
};

// ---- 4 teams, 3 weeks, by hand ----
//
// One RB starts. `start` = [projected, scored] of the man started, `sat` = the
// bench man's. Best = who the PROJECTIONS would have started.
//
//   week 1  A 100 beat B 90, C 80 beat D 70. D sat a man projected higher who
//           scored 95. Real order A B C D; best order A 100, D 95, B 90, C 80.
//             W  A 1    B 0    C 1    D 0
//             X  A 3/3  B 2/3  C 1/3  D 0
//             Y  A 3/3  B 1/3  C 0    D 2/3
//   week 2  C 70 beat A 60, B 110 tied D 110. B started a man projected LOWER
//           and it paid: the projections' man scored 50.
//             W  A 0    B 1/2    C 1    D 1/2
//             X  A 0    B 2.5/3  C 1/3  D 2.5/3
//             Y  A 1/3  B 0      C 2/3  D 3/3      (60, 50, 70, 110)
//   week 3  A 85 beat D 80, B 95 beat C 75. Everyone started their best.
//             W  A 1    B 1    C 0    D 0
//             X = Y: A 2/3  B 3/3  C 0  D 1/3
//
//   sums    W  A 2     B 3/2   C 2    D 1/2
//           X  A 5/3   B 5/2   C 2/3  D 7/6
//           Y  A 2     B 4/3   C 2/3  D 2        average 3/2
const [A, B, C, D] = [1, 2, 3, 4];
const man = (playerId, started, [projected, actual]) => ({
  playerId, position: 'RB', started, lineupSlotId: started ? 2 : 20, projected, actual,
});
const roster = (id, start, sat) => ({ id, players: [man(id * 10 + 1, false, sat), man(id * 10, true, start)] });
const hand = () => new Map([
  [1, [roster(A, [90, 100], [5, 140]), roster(B, [90, 90], [5, 0]), roster(C, [90, 80], [5, 0]), roster(D, [60, 70], [65, 95])]],
  [2, [roster(A, [90, 60], [5, 0]), roster(B, [60, 110], [80, 50]), roster(C, [90, 70], [5, 0]), roster(D, [90, 110], [90, 10])]],
  [3, [roster(A, [90, 85], [5, 0]), roster(B, [90, 95], [5, 0]), roster(C, [90, 75], [5, 200]), roster(D, [90, 80], [5, 0])]],
]);
const league = (games, n = 4) => Array.from({ length: n }, (_, i) => ({
  id: i + 1, name: `T${i + 1}`,
  weekly: games.filter((g) => g[1] === i + 1 || g[3] === i + 1).map(([week, h, hp, a, ap]) => {
    const [me, it] = h === i + 1 ? [hp, ap] : [ap, hp];
    return { week, actual: me, oppId: h === i + 1 ? a : h, oppActual: it, won: me > it, tied: me === it };
  }),
}));
const GAMES = [[1, A, 100, B, 90], [1, C, 80, D, 70], [2, A, 60, C, 70], [2, B, 110, D, 110], [3, A, 85, D, 80], [3, B, 95, C, 75]];
const teams = league(GAMES);
const out = winSources({ teams, weekTeams: hand(), weeks: [1, 2, 3] });
const WANT = {
  [A]: { wins: 2, real: 5 / 3, best: 2, players: 1 / 2, lineup: -1 / 3, schedule: 1 / 3, total: 1 / 2 },
  [B]: { wins: 3 / 2, real: 5 / 2, best: 4 / 3, players: -1 / 6, lineup: 7 / 6, schedule: -1, total: 0 },
  [C]: { wins: 2, real: 2 / 3, best: 2 / 3, players: -5 / 6, lineup: 0, schedule: 4 / 3, total: 1 / 2 },
  [D]: { wins: 1 / 2, real: 7 / 6, best: 2, players: 1 / 2, lineup: -5 / 6, schedule: -2 / 3, total: -1 },
};
eq([out.weeks, out.left], [[1, 2, 3], []], 'all three weeks count');
for (const r of out.rows) {
  eq([r.games, r.average], [3, 1.5], `team ${r.id}: three games, average half of them`);
  for (const [k, v] of Object.entries(WANT[r.id])) near(r[k], v, `by hand, team ${r.id} ${k}`);
}
identity(out, 'by hand');
eq(printedRow(out.rows[0]), { wins: 2, average: 1.5, real: 1.7, best: 2, players: 0.5, lineup: -0.3, schedule: 0.3, total: 0.5 }, 'printed A');
eq(printedRow(out.rows[1]), { wins: 1.5, average: 1.5, real: 2.5, best: 1.3, players: -0.2, lineup: 1.2, schedule: -1, total: 0 }, 'printed B');

// ---- all-play, and the best lineup ----
eq([...allPlay(new Map([[1, 10], [2, 10], [3, 5]]))], [[1, 0.75], [2, 0.75], [3, 0]], 'an all-play tie is half');
eq([...allPlay(new Map([[1, 0.1 + 0.2], [2, 0.3]]))], [[1, 0.5], [2, 0.5]], 'a tie is not broken by float noise');
const RB1 = [2];
near(lineupChange([man(1, true, [10, 4]), man(2, false, [12, 9])], RB1), 5, 'the projections\' man, on real points');
near(lineupChange([man(1, true, [10, 4]), man(2, false, [8, 30])], RB1), 0, 'never hindsight');
near(lineupChange([man(2, false, [10, 30]), man(1, true, [10, 4])], RB1), 0, 'projected the same: the real starter stays');
near(lineupChange([man(1, true, [10, 4]), { ...man(2, false, [12, 9]), lineupSlotId: 21 }], RB1), 0, 'a man in the IR slot cannot start');
near(lineupChange([man(1, false, [7, 6])], RB1), 6, 'an empty slot is filled');
near(lineupChange([man(1, true, [10, 4]), man(2, false, [null, 9])], RB1), 0, 'no projection starts nobody');
near(lineupChange([man(2, false, [10, 30]), man(1, true, [10, 4]), { ...man(3, true, [5, 1]), position: 'WR' }, { ...man(4, false, [6, 3]), position: 'WR' }], [2, 4]), 2,
  'one better man in: a tie elsewhere still keeps its real starter');
// RB/WR and WR/TE do not nest: the solver spends the WR on the first and leaves
// the second empty. Worse on projections than what was really set, so the real stays.
near(lineupChange([man(1, true, [8, 5]), { ...man(2, true, [10, 6]), position: 'WR' }], [3, 5]), 0, 'a worse pick than the real lineup changes nothing');

// ---- everyone starts their best: Lineup is 0 for every team ----
{
  const best = hand();
  for (const list of best.values()) for (const t of list) for (const p of t.players) if (!p.started) p.projected = 1;
  const o = winSources({ teams, weekTeams: best, weeks: [1, 2, 3] });
  for (const r of o.rows) near(r.lineup, 0, `everyone at their best: team ${r.id} Lineup 0`);
  ok(o.rows.some((r) => Math.abs(r.players) > 0.1) && o.rows.some((r) => Math.abs(r.schedule) > 0.1), 'and the other two are not');
  identity(o, 'everyone at their best');
}
// A score ESPN adjusted (a correction, a home edge) is not a lineup mistake.
{
  const t2 = league(GAMES.map(([w, h, hp, a, ap]) => [w, h, hp + 3, a, ap]));
  const best = hand();
  for (const list of best.values()) for (const t of list) for (const p of t.players) if (!p.started) p.projected = 1;
  for (const r of winSources({ teams: t2, weekTeams: best, weeks: [1, 2, 3] }).rows) near(r.lineup, 0, `an adjusted score: team ${r.id} Lineup 0`);
}

// ---- weeks that are not counted ----
const without = (change, name) => {
  const h = hand();
  change(h);
  const o = winSources({ teams, weekTeams: h, weeks: [1, 2, 3] });
  eq([o.weeks, o.left], [[1, 3], [2]], `${name}: week 2 is left out for everyone, and named`);
  ok(o.rows.every((r) => r.games === 2 && r.average === 1), `${name}: two games each`);
  near(o.rows[0].wins, 2, `${name}: A's wins are the counted weeks'`);
  identity(o, name);
};
without((h) => h.delete(2), 'no rosters');
without((h) => h.set(2, []), 'empty rosters');
without((h) => h.get(2).pop(), 'one team missing');
without((h) => { h.get(2)[0].players = []; }, 'one team empty');
without((h) => { h.get(2)[0].players.forEach((p) => { p.projected = null; }); }, 'one team without projections');
without((h) => { h.get(2)[0].players.forEach((p) => { p.actual = null; }); }, 'one team without points');
{
  const o = winSources({ teams, weekTeams: hand(), weeks: [1, 3] });
  eq([o.weeks, o.left], [[1, 3], []], 'a week not finished is not counted and is not missing');
  identity(o, 'week 2 not finished');
  eq(winSources({ teams, weekTeams: hand(), weeks: [1, 2, 3, 4] }).left, [], 'a week with no games is nothing');
  eq(winSources({ teams, weekTeams: null, weeks: [1, 2, 3] }).weeks, [], 'no rosters at all: nothing counted');
  eq(winSources({ teams: [], weekTeams: hand(), weeks: [1] }), null, 'no teams');
  const twice = league([...GAMES, [2, A, 60, B, 110]]);
  eq(winSources({ teams: twice, weekTeams: hand(), weeks: [1, 2, 3] }).left, [2], 'two games in a week: left out');
  // An older copy's shape: starters and bench, no `players`.
  const split = new Map([...hand()].map(([w, l]) => [w, l.map((t) => ({ id: t.id, starters: t.players.filter((p) => p.started), bench: t.players.filter((p) => !p.started) }))]));
  near(winSources({ teams, weekTeams: split, weeks: [1, 2, 3] }).rows[1].lineup, 7 / 6, 'starters + bench are read the same');
}

// ---- an odd league: a team on bye is in nobody's all-play ----
{
  // Week 1, E has no game but a huge roster score; week 2, D is off; week 3, C.
  const E = 5;
  const t5 = league([[1, A, 100, B, 90], [1, C, 80, D, 70], [2, A, 60, C, 70], [2, B, 110, E, 40], [3, A, 85, D, 80], [3, B, 95, E, 120]], 5);
  const h = hand();
  h.get(1).push(roster(E, [90, 300], [5, 0]));
  h.get(2).push(roster(E, [90, 40], [5, 0]));
  h.get(3).push(roster(E, [90, 120], [5, 0]));
  const o = winSources({ teams: t5, weekTeams: h, weeks: [1, 2, 3] });
  eq(o.rows.map((r) => r.games), [3, 3, 2, 2, 2], 'games are the games played');
  eq(o.rows.map((r) => r.average), [1.5, 1.5, 1, 1, 1], 'average is half of them');
  near(o.rows[0].real, 1 + 1 / 3 + 1 / 3, 'A beat three of three in week 1: E, on bye, is not one of them');
  identity(o, 'odd league');
  // A bye team's roster unread is no reason to lose the week.
  h.get(1).pop();
  eq(winSources({ teams: t5, weekTeams: h, weeks: [1, 2, 3] }).left, [], 'the bye team\'s roster is not needed');
}

// ---- a real-sized season: the sample league, 10 teams, 13 weeks, 16 men ----
{
  const stats = computeLeagueStats(generateDemoLeague());
  const held = new Map(stats.weekNumbers.map((w) => [w, generateDemoWeekRosters(w).teams]));
  const o = winSources({ teams: stats.teams, weekTeams: held, weeks: stats.weekNumbers });
  eq([o.weeks.length, o.left.length, o.rows.length], [13, 0, 10], 'the sample season is read whole');
  for (const r of o.rows) {
    const t = stats.teams.find((x) => x.id === r.id);
    near(r.wins, t.wins + t.ties / 2, `sample: ${r.name}'s wins are the standings'`);
    // All-play again, the long way.
    let x = 0;
    for (const w of stats.weekNumbers) {
      const of = (tm) => tm.weekly.find((row) => row.week === w).actual;
      for (const other of stats.teams) if (other !== t) x += of(t) > of(other) ? 1 : of(t) === of(other) ? 0.5 : 0;
    }
    near(r.real, x / 9, `sample: ${r.name}'s all-play`);
  }
  ok(o.rows.some((r) => Math.abs(r.lineup) > 0.2), 'sample: Lineup is not all zero');
  identity(o, 'sample');
  // The same lineup the recap's "Reasonable" finds (to its tenth).
  for (const [w, list] of held) {
    const slots = slotsOf(list);
    for (const t of list) {
      ok(Math.abs(lineupChange(t.players, slots) - missedPoints(t, slots).missedReasonable) < 0.11, `sample: week ${w}, team ${t.id} is the recap's Reasonable`);
    }
  }
}

console.log(fail ? `\n${pass} passed, ${fail} FAILED` : `\nAll ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
