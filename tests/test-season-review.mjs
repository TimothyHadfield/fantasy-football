// THE SEASON REVIEW's pure logic (js/season-review.js).
//
// Tim, 2026-12-15: "One thing is fantasy the regular season ended so we could
// do some stuff with that." The review prints numbers the site already has, so
// what this suite pins is that each one IS the owning page's number:
//
//   1. a small league counted by hand (three weeks, four teams, one pickup,
//      one trade): record, place, best and worst week, left on the bench, the
//      pickup's and the trade's started points, the awards;
//   2. the sample season: every team's record, points and weeks recounted here
//      from the games, LUCK = js/stats.js's own, bench = the Week recap's
//      `missedPoints` week by week, the one sample trade recounted from the
//      rosters;
//   3. the public league 1241838 (tests/schedule-1241838-2026.json, ESPN's own
//      scores through week 11, read 2026-11-30): record and points for are
//      ESPN's, team for team;
//   4. the draft: the sample league's Drafted, Perfect and +/− and each
//      manager's steal and miss are the figures read off draft.html, and
//      "Best draft" is the top of the Drafted ones; an auction has neither.
//
// SR_MODULE=<path> runs the same checks against another copy of the module
// (how the fail-first run was made: a naive copy fails them).

import path from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { REPO, HERE, moduleUrl } from './repo.mjs';

const modPath = process.env.SR_MODULE || path.join(REPO, 'js/season-review.js');
const sr = await import(pathToFileURL(modPath).href);
const ws = await import(moduleUrl('js/week-summary.js'));
const { computeLeagueStats } = await import(moduleUrl('js/stats.js'));

let pass = 0;
let fail = 0;
const ok = (c, msg, extra = '') => {
  if (c) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ` — ${String(extra).slice(0, 300)}` : ''}`); }
};
const eq = (a, b, msg) => ok(Object.is(a, b), msg, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const near = (a, b, msg, tol = 0.051) => ok(typeof a === 'number' && Math.abs(a - b) <= tol, msg, `got ${a}, want ${b}`);
const round1 = (v) => Math.round(v * 10) / 10;

const SLOT_POS = { 0: 'QB', 2: 'RB', 4: 'WR' };
/** One roster entry in js/season.js's shape (a QB, RB, WR league; 20 = bench, 21 = IR). */
const man = (playerId, name, position, slot, actual, projected = 10) => ({
  playerId, name, position, proTeam: 'KC', proTeamId: 12,
  lineupSlotId: slot, slot: SLOT_POS[slot] || (slot === 21 ? 'IR' : 'Bench'), started: slot !== 20 && slot !== 21,
  projected, actual, injuryStatus: 'ACTIVE',
});

// ------------------------------------------------------------ 1. by hand
{
  // Ana adds the wire WR (90) in week 2, then swaps RBs with Bo in week 3.
  // Cy's add of 91 is made after his week-1 game, so he shows from week 2.
  const W = new Map([
    [1, [
      { id: 1, name: 'Ana', players: [
        man(11, 'Ana QB', 'QB', 0, 20), man(12, 'Ana RB', 'RB', 2, 10), man(13, 'Ana WR', 'WR', 4, 5),
        man(14, 'Ana WR2', 'WR', 20, 15), man(15, 'Ana RB2', 'RB', 20, 4)] },          // 35; best 20+10+15 = 45
      { id: 2, name: 'Bo', players: [
        man(21, 'Bo QB', 'QB', 0, 15), man(22, 'Bo RB', 'RB', 2, 20), man(23, 'Bo WR', 'WR', 4, 10),
        man(24, 'Bo WR2', 'WR', 20, 12)] },                                            // 45; best 47
      { id: 3, name: 'Cy', players: [
        man(31, 'Cy QB', 'QB', 0, 30), man(32, 'Cy RB', 'RB', 2, 10), man(33, 'Cy WR', 'WR', 4, 10)] },   // 50
      { id: 4, name: 'Di', players: [
        man(41, 'Di QB', 'QB', 0, 10), man(42, 'Di RB', 'RB', 2, 10), man(43, 'Di WR', 'WR', 4, 10)] },   // 30
    ]],
    [2, [
      { id: 1, name: 'Ana', players: [
        man(11, 'Ana QB', 'QB', 0, 18), man(12, 'Ana RB', 'RB', 2, 12), man(90, 'Wire WR', 'WR', 4, 22),
        man(13, 'Ana WR', 'WR', 20, 8), man(14, 'Ana WR2', 'WR', 20, 3)] },            // 52; best 52
      { id: 2, name: 'Bo', players: [
        man(21, 'Bo QB', 'QB', 0, 10), man(22, 'Bo RB', 'RB', 2, 8), man(23, 'Bo WR', 'WR', 4, 9),
        man(24, 'Bo WR2', 'WR', 20, 1)] },                                             // 27
      { id: 3, name: 'Cy', players: [
        man(31, 'Cy QB', 'QB', 0, 20), man(32, 'Cy RB', 'RB', 2, 10), man(91, 'Late WR', 'WR', 4, 10)] }, // 40
      { id: 4, name: 'Di', players: [
        man(41, 'Di QB', 'QB', 0, 20), man(42, 'Di RB', 'RB', 2, 20), man(43, 'Di WR', 'WR', 4, 20)] },   // 60
    ]],
    [3, [
      { id: 1, name: 'Ana', players: [
        man(11, 'Ana QB', 'QB', 0, 25), man(22, 'Bo RB', 'RB', 2, 14), man(13, 'Ana WR', 'WR', 4, 6),
        man(90, 'Wire WR', 'WR', 20, 30), man(14, 'Ana WR2', 'WR', 21, 40)] },         // 45; best 25+14+30 = 69 (IR's 40 out)
      { id: 2, name: 'Bo', players: [
        man(21, 'Bo QB', 'QB', 0, 12), man(12, 'Ana RB', 'RB', 2, 16), man(23, 'Bo WR', 'WR', 4, 7),
        man(24, 'Bo WR2', 'WR', 20, 7.5)] },                                           // 35; best 35.5
      { id: 3, name: 'Cy', players: [
        man(31, 'Cy QB', 'QB', 0, 10), man(32, 'Cy RB', 'RB', 2, 10), man(91, 'Late WR', 'WR', 4, 10)] }, // 30
      { id: 4, name: 'Di', players: [
        man(41, 'Di QB', 'QB', 0, 15), man(42, 'Di RB', 'RB', 2, 15), man(43, 'Di WR', 'WR', 4, 10)] },   // 40
    ]],
  ]);
  // Each score is the started men's points, added up here.
  const pts = (w, id) => W.get(w).find((t) => t.id === id).players.filter((p) => p.started).reduce((a, p) => a + p.actual, 0);
  const game = (week, h, a) => ({
    week, homeId: h, awayId: a, homeActual: pts(week, h), awayActual: pts(week, a),
    homeProjected: 40, awayProjected: 40,
  });
  const played = [game(1, 1, 2), game(1, 3, 4), game(2, 1, 3), game(2, 2, 4), game(3, 1, 4), game(3, 2, 3)];
  same(played.map((g) => [g.homeActual, g.awayActual]), [[35, 45], [50, 30], [52, 40], [27, 60], [45, 40], [35, 30]],
    'the hand league: six games, scores as written in the comments');
  const league = {
    season: 2026, name: 'Hand league', isDemo: false,
    teams: [{ id: 1, name: 'Ana' }, { id: 2, name: 'Bo' }, { id: 3, name: 'Cy' }, { id: 4, name: 'Di' }],
    played,
  };
  const moves = [
    { id: 'm1', kind: 'adddrop', week: 2, at: 1, teamId: 1, adds: [90], drops: [15], trade: null },
    { id: 'm2', kind: 'add', week: 1, at: 2, teamId: 3, adds: [91], drops: [], trade: null },
    { id: 'm3', kind: 'add', week: 2, at: 3, teamId: 4, adds: [99], drops: [], trade: null },      // gone before a roster shows him
    { id: 'm4', kind: 'drop', week: 2, at: 4, teamId: 2, adds: [], drops: [77], trade: null },
    { id: 'm5', kind: 'trade', week: 3, at: 5, teamId: 1, adds: [], drops: [], trade: { withTeamId: 2, gives: [12], gets: [22] } },
  ];
  const R = sr.buildReview({ league, weeks: [1, 2, 3], seasonWeeks: 3, weekTeams: W, moves });
  const T = (id) => R.teams.find((t) => t.id === id);

  eq(R.complete, true, 'three weeks of a three-week season: complete');
  eq(R.through, 3, 'through week 3');
  same(R.teams.map((t) => [t.name, sr.recordText(t.record), t.place, t.points]),
    [['Ana', '2-1', 1, 132], ['Bo', '2-1', 2, 107], ['Cy', '1-2', 4, 120], ['Di', '1-2', 3, 130]],
    'record, place (wins, then points for) and points: Ana 2-1 132 first, Bo 2-1 107, Di 1-2 130, Cy 1-2 120');
  same(T(1).best, { week: 2, points: 52, opp: 'Cy', oppPoints: 40, result: 'W' }, 'Ana\'s best week: 52 in week 2, a win over Cy');
  same(T(1).worst, { week: 1, points: 35, opp: 'Bo', oppPoints: 45, result: 'L' }, 'Ana\'s worst week: 35 in week 1, a loss to Bo');

  // LUCK is js/stats.js's, untouched.
  const own = computeLeagueStats({ season: 2026, name: 'Hand league', isDemo: false, weeks: 3, teams: league.teams, games: played, injuries: [] });
  ok(R.teams.every((t) => Object.is(t.luck, own.teams.find((x) => x.id === t.id).luckScore)),
    'LUCK is computeLeagueStats\' luckScore, every team', JSON.stringify(R.teams.map((t) => t.luck)));

  // Left on the bench: 45−35, 52−52, 69−45.
  same(T(1).bench.weeks.map((w) => [w.week, w.missed]), [[1, 10], [2, 0], [3, 24]], 'Ana left 10, 0 and 24 on the bench (her IR man could not start)');
  eq(T(1).bench.total, 34, 'Ana left 34 on the bench');
  eq(T(2).bench.total, 2.5, 'Bo left 2 + 0 + 0.5');
  eq(T(3).bench.total, 0, 'no bench, nothing left on it');

  // The pickup: Wire WR started week 2 (22); his 30 on the bench in week 3 is not the team's.
  eq(T(1).pickups.length, 1, 'Ana made one pickup');
  same([T(1).pickup.name, T(1).pickup.points, T(1).pickup.starts, T(1).pickup.weeks, T(1).pickup.week],
    ['Wire WR', 22, 1, 2, 2], 'Wire WR: 22 points in 1 start over 2 weeks held');
  same([T(3).pickup.name, T(3).pickup.points, T(3).pickup.starts], ['Late WR', 20, 2],
    'a man added after his week-1 game counts from week 2: 10 + 10');
  eq(T(4).pickup, null, 'a man who never shows on a roster is no pickup');
  eq(T(2).pickups.length, 0, 'a drop is not a pickup');

  // The trade, from both sides: each man by what he started for his NEW team.
  eq(T(1).trades.length, 1, 'Ana made one trade');
  const tr = T(1).trades[0];
  same([tr.week, tr.partner, tr.got.map((p) => p.name), tr.gotPoints, tr.gave.map((p) => p.name), tr.gavePoints],
    [3, 'Bo', ['Bo RB'], 14, ['Ana RB'], 16], 'Ana got Bo RB (14 since) and gave Ana RB (16 for Bo since)');
  const tb = T(2).trades[0];
  same([tb.partner, tb.got.map((p) => p.name), tb.gotPoints, tb.gavePoints], ['Ana', ['Ana RB'], 16, 14],
    'and Bo\'s side is the mirror');
  eq(T(3).trades.length, 0, 'Cy traded with nobody');

  // The awards: one figure each.
  same(R.awards.map((a) => [a.key, a.label, a.name, a.text, a.detail]), [
    ['record', 'Best record', 'Ana', '2-1', ''],
    ['points', 'Most points', 'Ana', '132.0', ''],
    ['high', 'Highest week', 'Di', '60.0', 'Week 2'],
    ['low', 'Lowest week', 'Bo', '27.0', 'Week 2'],
    ['lucky', 'Luckiest', R.awards[4].name, sr.signedText(Math.max(...R.teams.map((t) => t.luck))), ''],
    ['unlucky', 'Unluckiest', R.awards[5].name, sr.signedText(Math.min(...R.teams.map((t) => t.luck))), ''],
    ['bench', 'Most left on the bench', 'Ana', '34.0', ''],
    ['pickup', 'Best pickup', 'Ana', '22.0', 'Wire WR'],
  ], 'the eight awards, each the top or bottom of one figure');
  eq(T(R.awards[4].teamId).luck, Math.max(...R.teams.map((t) => t.luck)), 'the luckiest holds the highest LUCK');

  // A week still being played is not handed in, and nothing of it counts.
  const R2 = sr.buildReview({ league, weeks: [1, 2], seasonWeeks: 3, weekTeams: W, moves });
  eq(R2.complete, false, 'two of three weeks: not complete');
  same(R2.teams.map((t) => sr.recordText(t.record)), ['1-1', '1-1', '1-1', '1-1'], 'only the handed-in weeks count toward the record');
  eq(R2.teams.find((t) => t.id === 1).trades.length, 1, 'a trade made in an uncounted week is still listed');
  eq(R2.teams.find((t) => t.id === 1).trades[0].gotPoints, 0, 'with nothing scored since');
  eq(R2.teams.find((t) => t.id === 1).bench.total, 10, 'and the bench total stops at week 2');

  // Nothing played, or no rosters and no moves read.
  const R0 = sr.buildReview({ league, weeks: [], seasonWeeks: 3 });
  same([R0.teams.length, R0.awards.length, R0.through], [0, 0, null], 'no finished week: no teams, no awards');
  const R3 = sr.buildReview({ league, weeks: [1, 2, 3], seasonWeeks: 3 });
  same([R3.teams[0].bench, R3.teams[0].pickups, R3.teams[0].trades], [null, null, null], 'rosters and moves not read: those pieces are null, not zero');
  same(R3.awards.map((a) => a.key), ['record', 'points', 'high', 'low', 'lucky', 'unlucky'], 'and their awards are left out');

  // The words.
  same(sr.factsOf(R, T(1)).map((r) => r.join(': ')), [
    'Record: 2-1 · 1st of 4',
    `Luck: ${sr.signedText(T(1).luck)} · ${sr.placeText(T(1).luckPlace)} luckiest`,
    'Points: 132.0',
    'Best week: 52.0 · week 2',
    'Worst week: 35.0 · week 1',
    'Left on the bench: 34.0',
    'Best pickup: Wire WR · 22.0',
  ], 'the image\'s rows');
  const text = sr.reviewText(R, T(1), { leagueName: 'Hand league', season: 2026 });
  ok(text.includes('Week 3 with Bo: got Bo RB (14.0), gave Ana RB (16.0)'), 'the text copy carries the trade', text);
  ok(text.includes('Highest week: Di, 60.0 (Week 2)'), 'and the awards', text);
  ok(!/DEMO/.test(text), 'a real league\'s text has no demo line');
  ok(sr.reviewText(R, T(1), { leagueName: 'x', season: 2026, isDemo: true }).startsWith('DEMO DATA'), 'a demo one starts with it');
  same([1, 2, 3, 4, 11, 12, 13, 21, 22].map(sr.placeText), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd'], 'ordinals');
  same([sr.signedText(4.25), sr.signedText(-4.25), sr.signedText(0), sr.signedText(null)], ['+4.3', '−4.3', '0.0', '—'], 'signed figures use a real minus');
  eq(sr.pointsText(1401.46), '1,401.5', 'points: one decimal, thousands separated');
}

// ------------------------------------------------------------ 2. the sample season
{
  const { generateDemoLeague } = await import(moduleUrl('js/demo.js'));
  const { generateDemoWeekRosters } = await import(moduleUrl('js/demo-rosters.js'));
  const season = await import(moduleUrl('js/season.js'));
  const d = generateDemoLeague();
  const weeks = [...new Set(d.games.map((g) => g.week))].sort((a, b) => a - b);
  const weekTeams = new Map(weeks.map((w) => [w, generateDemoWeekRosters(w).teams]));
  const world = await season.fetchDecisionWorld({ demo: true });
  const league = { season: d.season, name: d.name, isDemo: true, teams: d.teams.map((t) => ({ id: t.id, name: t.name })), played: d.games };
  const R = sr.buildReview({
    league, weeks, seasonWeeks: weeks.length, weekTeams, moveTeams: world.rosters, moves: world.moves,
    nameOf: (id) => world.players.get(id) || null,
  });
  eq(weeks.join(), '1,2,3,4,5,6,7,8,9,10,11,12,13', 'the sample regular season is thirteen weeks');
  eq(R.teams.length, 10, 'ten teams');
  eq(R.complete, true, 'and it is complete');

  // Recounted here from the games, not by the module.
  const row = new Map(d.teams.map((t) => [t.id, { w: 0, l: 0, t: 0, pf: 0, hi: null, lo: null }]));
  for (const g of d.games) {
    for (const [id, mine, theirs] of [[g.homeId, g.homeActual, g.awayActual], [g.awayId, g.awayActual, g.homeActual]]) {
      const r = row.get(id);
      r.pf += mine;
      if (mine > theirs) r.w++; else if (mine < theirs) r.l++; else r.t++;
      if (!r.hi || mine > r.hi.pts) r.hi = { week: g.week, pts: mine };
      if (!r.lo || mine < r.lo.pts) r.lo = { week: g.week, pts: mine };
    }
  }
  ok(R.teams.every((t) => { const r = row.get(t.id); return t.record.w === r.w && t.record.l === r.l && t.record.t === r.t; }),
    'every sample team\'s record is the games counted here', JSON.stringify(R.teams.map((t) => t.record)));
  ok(R.teams.every((t) => Math.abs(t.points - row.get(t.id).pf) < 0.051), 'and its points for');
  ok(R.teams.every((t) => { const r = row.get(t.id); return t.best.week === r.hi.week && t.best.points === round1(r.hi.pts) && t.worst.week === r.lo.week && t.worst.points === round1(r.lo.pts); }),
    'and its best and worst week', JSON.stringify(R.teams.map((t) => [t.best.week, t.worst.week])));
  const order = [...row.entries()].sort((a, b) => (b[1].w + b[1].t / 2) - (a[1].w + a[1].t / 2) || b[1].pf - a[1].pf).map((e) => e[0]);
  same(R.teams.slice().sort((a, b) => a.place - b.place).map((t) => t.id), order, 'places run by wins, then points for');

  // LUCK: the Stats and Summary pages' own figure for the whole sample season.
  const own = computeLeagueStats(d);
  ok(R.teams.every((t) => Object.is(t.luck, own.teams.find((x) => x.id === t.id).luckScore)),
    'every sample team\'s LUCK is the Stats page\'s', JSON.stringify(R.teams.map((t) => t.luck)));

  // Bench: the Week recap's missed points (perfect hindsight), week by week.
  let benchOk = true;
  const totals = new Map();
  for (const t of R.teams) {
    let sum = 0;
    for (const w of weeks) {
      const teams = weekTeams.get(w);
      const m = ws.missedPoints(teams.find((x) => x.id === t.id), ws.slotsOf(teams)).missedPerfect;
      const mine = t.bench.weeks.find((x) => x.week === w);
      if (!mine || mine.missed !== m) benchOk = false;
      sum += m;
    }
    totals.set(t.id, round1(sum));
    if (t.bench.total !== round1(sum) || t.bench.weeks.length !== 13) benchOk = false;
  }
  ok(benchOk, 'every team\'s bench figure is the recap\'s missed points for each of the 13 weeks, added up');
  ok(R.teams.every((t) => t.bench.total > 0 && t.bench.weeks.every((w) => w.missed >= 0)), 'never negative, and nobody set thirteen perfect lineups');
  const benchAward = R.awards.find((a) => a.key === 'bench');
  eq(benchAward.value, Math.max(...totals.values()), 'the bench award goes to the largest of those totals');

  // The one sample trade (week 5: team 1 gives 1004, gets 1019 from team 2), recounted from the rosters.
  const started = (teamId, playerId, from) => round1(weeks.filter((w) => w >= from).reduce((a, w) => {
    const p = world.rosters.get(w).find((t) => t.id === teamId).players.find((q) => q.playerId === playerId);
    return a + (p && p.started ? p.actual : 0);
  }, 0));
  const trades = world.moves.filter((m) => m.trade);
  same(trades.map((m) => [m.week, m.teamId, m.trade.withTeamId, m.trade.gives, m.trade.gets]), [[5, 1, 2, [1004], [1019]]],
    'the sample season has one trade');
  const t1 = R.teams.find((t) => t.id === 1).trades;
  eq(t1.length, 1, 'team 1 shows it');
  same([t1[0].week, t1[0].got.map((p) => p.playerId), t1[0].gave.map((p) => p.playerId)], [5, [1019], [1004]], 'who came and who went');
  eq(t1[0].gotPoints, started(1, 1019, 5), 'what the man who came has started for since');
  eq(t1[0].gavePoints, started(2, 1004, 5), 'and what the man who went has started for the other side');
  ok(t1[0].gotPoints > 0 && t1[0].gavePoints > 0, 'both scored something', `${t1[0].gotPoints} / ${t1[0].gavePoints}`);
  const t2 = R.teams.find((t) => t.id === 2).trades;
  same([t2[0].gotPoints, t2[0].gavePoints], [t1[0].gavePoints, t1[0].gotPoints], 'team 2\'s side is the mirror');
  eq(R.teams.filter((t) => t.trades.length).length, 2, 'and nobody else traded');

  // Every pickup's figure is what he started for from the add on, recounted here.
  let pickOk = true;
  let n = 0;
  for (const t of R.teams) {
    for (const p of t.pickups) {
      n++;
      let sum = 0;
      let seen = false;
      for (const w of weeks.filter((x) => x >= p.week)) {
        const q = world.rosters.get(w).find((x) => x.id === t.id).players.find((x) => x.playerId === p.playerId);
        if (!q) { if (seen || w > p.week) break; continue; }
        seen = true;
        if (q.started && q.lineupSlotId !== 21) sum += q.actual || 0;
      }
      if (p.points !== round1(sum)) pickOk = false;
    }
    if (t.pickups.length && t.pickup && t.pickup.points !== Math.max(...t.pickups.map((p) => p.points))) pickOk = false;
  }
  ok(n > 20, 'the sample season has pickups to count', String(n));
  ok(pickOk, 'each pickup\'s points are his started points while he stayed, and the best is the largest');
  same(R.awards.map((a) => a.key), ['record', 'points', 'high', 'low', 'lucky', 'unlucky', 'bench', 'pickup'], 'all eight awards are given');
}

// ------------------------------------------------------------ 3. league 1241838
{
  const fx = JSON.parse(readFileSync(path.join(HERE, 'schedule-1241838-2026.json'), 'utf8'));
  const league = {
    season: 2026, name: 'Public test league', isDemo: false,
    teams: fx.teams.map((t) => ({ id: t.id, name: `Team ${t.id}` })),
    played: fx.games.map((g) => ({
      week: g.week, homeId: g.homeId, awayId: g.awayId, homeActual: g.homeScore, awayActual: g.awayScore,
      homeProjected: 0, awayProjected: 0,
    })),
  };
  const weeks = [...new Set(fx.games.map((g) => g.week))].sort((a, b) => a - b);
  const R = sr.buildReview({ league, weeks, seasonWeeks: 14 });
  eq(R.through, 11, 'eleven finished weeks');
  eq(R.complete, false, 'of fourteen: not complete');
  ok(fx.teams.every((e) => {
    const t = R.teams.find((x) => x.id === e.id);
    return t.record.w === e.espnRecord[0] && t.record.l === e.espnRecord[1] && t.record.t === e.espnRecord[2];
  }), 'every record is ESPN\'s own', JSON.stringify(R.teams.map((t) => [t.id, t.record])));
  ok(fx.teams.every((e) => Math.abs(R.teams.find((x) => x.id === e.id).points - e.espnPF) < 0.051), 'every points for is ESPN\'s own');
  same(R.teams.slice().sort((a, b) => a.place - b.place).map((t) => t.id), [8, 10, 2, 7, 6, 1, 3, 4, 9, 5],
    'places by wins then points (the Stats order; ESPN seeds 7 over 10 and 2 head to head)');
  const t8 = R.teams.find((t) => t.id === 8);
  same([sr.recordText(t8.record), t8.place, sr.pointsText(t8.points)], ['8-3', 1, '1,401.5'], 'team 8: 8-3, first, 1,401.5 points');

  // The highest and lowest single score of the 110, found here.
  let hi = null;
  let lo = null;
  for (const g of fx.games) {
    for (const [id, s] of [[g.homeId, g.homeScore], [g.awayId, g.awayScore]]) {
      if (!hi || s > hi.s) hi = { id, s, week: g.week };
      if (!lo || s < lo.s) lo = { id, s, week: g.week };
    }
  }
  const award = (key) => R.awards.find((a) => a.key === key);
  // Read off the fixture by eye: team 8 scored 185.58 in week 8, team 7 scored 65.08 in week 9.
  const HILO = [8, '185.6', 'Week 8', 7, '65.1', 'Week 9'];
  same([award('high').teamId, award('high').value, award('high').detail], [hi.id, round1(hi.s), `Week ${hi.week}`], 'Highest week is the top score of the season');
  same([award('low').teamId, award('low').value, award('low').detail], [lo.id, round1(lo.s), `Week ${lo.week}`], 'Lowest week is the bottom one');
  same([award('high').teamId, award('high').text, award('high').detail, award('low').teamId, award('low').text, award('low').detail],
    HILO, 'and they are the ones read off the fixture by hand');
  same([award('points').teamId, award('points').text], [8, '1,401.5'], 'Most points: team 8');
  same([award('record').teamId, award('record').text], [8, '8-3'], 'Best record: team 8');
  near(t8.best.points, Math.max(...fx.games.filter((g) => g.homeId === 8 || g.awayId === 8).map((g) => (g.homeId === 8 ? g.homeScore : g.awayScore))), 'team 8\'s best week is its top score');
}

// ------------------------------------------------------------ 4. the draft
//
// The Draft box and the "Best draft" award print the Draft page's own figures,
// through the module that page calls (js/draft-world.js). The literals below
// were READ OFF draft.html on the sample league (Perfect draft, "Best avg week",
// teams Autumn, Mitchel and Watkins; their Best steal and Biggest miss tiles) on
// 2026-12-15, BEFORE the calculation moved out of js/draft-page.js:
//
//   Autumn   Drafted 110.3  Perfect 142.5  +/− +32.2   steal +1.6 Ravens D/ST   miss −1.1 C. Marchetti
//   Mitchel  Drafted 103.4  Perfect 144.0  +/− +40.6   steal +1.6 H. Beaumont   miss −2.8 L. Marchetti
//   Watkins  Drafted 132.2  Perfect 144.5  +/− +12.3   steal +5.6 K. Beaumont   miss −1.1 D. Quillen
//
// (tests/draft-review-check.mjs pins the page itself.) A copy of the module
// that reads another goal, or leaves the draft out, fails these.
try {
  const dw = await import(moduleUrl('js/draft-world.js'));
  const { generateDemoLeague } = await import(moduleUrl('js/demo.js'));
  const landed = new Set();
  const world = await dw.demoDraftWorld({ onPerfect: (_made, teamId) => landed.add(teamId) });
  const d = generateDemoLeague();
  const weeks = [...new Set(d.games.map((g) => g.week))].sort((a, b) => a - b);
  const league = { season: d.season, name: d.name, isDemo: true, teams: d.teams.map((t) => ({ id: t.id, name: t.name })), played: d.games };

  eq(typeof sr.draftOf, 'function', 'the module reads a manager\'s draft');
  eq(sr.draftGoal(world), 'avg', 'the box is the Draft page\'s "Best avg week"');
  eq(sr.draftGoal({ perfectWeekly: false }), 'value', 'and its "Most value" where no week can be scored');

  // Before any search has run: the real draft and the two ends are there at once.
  const ends = (x) => [x.steal.name, x.steal.overall, x.steal.valueDiff, x.miss.name, x.miss.overall, x.miss.valueDiff];
  const first = sr.draftOf(world, 1);
  same([first.state, first.goal, first.weeks, first.key, first.picks.length], ['ok', 'avg', 16, 'valueDiff', 16],
    'Autumn: sixteen picks, read on the average week over all sixteen weeks');
  same([first.pending, first.real, first.perfect, first.diff], [true, 110.3, null, null], 'Drafted 110.3 at once; the perfect draft still being searched for');
  eq(sr.draftText(first), '110.3 a week', 'and the image says only what is known');
  same(ends(first), ['Ravens D/ST', 61, 1.6, 'Cassius Marchetti', 60, -1.1], 'her steal and miss are the Draft page\'s tiles');
  const four = sr.draftOf(world, 4);
  same([four.real, ...ends(four)], [103.4, 'Holden Beaumont', 84, 1.6, 'Lamont Marchetti', 4, -2.8], 'Mitchel: 103.4, and his two ends');
  const ten = sr.draftOf(world, 10);
  same([ten.real, ...ends(ten)], [132.2, 'Kaden Beaumont', 50, 5.6, 'Deveon Quillen', 31, -1.1], 'Watkins: 132.2, and his two ends');

  // The award: the top of that same Drafted figure, with no search run for it.
  const DRAFTED = [[1, 110.3], [2, 112.6], [3, 110.4], [4, 103.4], [5, 87.7], [6, 119], [7, 112], [8, 90.1], [9, 109.5], [10, 132.2]];
  same(league.teams.map((t) => [t.id, dw.draftedFigure(world, t.id, 'avg')]), DRAFTED, 'every manager\'s Drafted figure');
  ok(league.teams.every((t) => dw.draftedFigure(world, t.id, 'avg') === dw.perfectFigures(world, t.id, 'avg').real),
    'which is the Draft page\'s Drafted tile for each of them');
  const R = sr.buildReview({ league, weeks, seasonWeeks: weeks.length, draftWorld: world });
  const award = R.awards.find((a) => a.key === 'draft');
  same(award && [award.label, award.teamId, award.name, award.value, award.text, award.detail],
    ['Best draft', 10, 'Watkins', 132.2, '132.2', 'a week'], 'Best draft: Watkins, 132.2 a week');
  eq(award && award.value, Math.max(...DRAFTED.map((r) => r[1])), 'the top of the ten');
  eq(R.teams.find((t) => t.id === 10).name, 'Watkins', 'named as the review names that team');
  const plain = sr.buildReview({ league, weeks, seasonWeeks: weeks.length });
  ok(!plain.awards.some((a) => a.key === 'draft'), 'no draft read: no Best draft award');
  eq(plain.awards.length, R.awards.length - 1, 'and every other award is as it was');

  // The searches end (they run in slices, off the page's first drawing).
  const until = Date.now() + 120000;
  while (!(landed.has(1) && landed.has(4) && landed.has(10)) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
  ok(landed.has(1) && landed.has(4) && landed.has(10), 'the page is told when each perfect draft is found');
  const after = (id) => { const x = sr.draftOf(world, id); return [x.pending, x.real, x.perfect, x.diff, sr.draftText(x)]; };
  same(after(1), [false, 110.3, 142.5, 32.2, '110.3 a week · perfect 142.5'], 'Autumn: perfect 142.5, +32.2');
  same(after(4), [false, 103.4, 144, 40.6, '103.4 a week · perfect 144.0'], 'Mitchel: perfect 144.0, +40.6');
  same(after(10), [false, 132.2, 144.5, 12.3, '132.2 a week · perfect 144.5'], 'Watkins: perfect 144.5, +12.3');
  ok([1, 4, 10].every((id) => { const x = sr.draftOf(world, id); return x.diff === round1(x.perfect - x.real); }), '+/− is Perfect less Drafted, as printed');

  // On the image and in the text copy.
  const T1 = R.teams.find((t) => t.id === 1);
  const line = { text: sr.draftText(sr.draftOf(world, 1)) };
  same(sr.factsOf(R, T1, line).find((r) => r[0] === 'Draft'), ['Draft', '110.3 a week · perfect 142.5'], 'the image gets the draft\'s line');
  ok(!sr.factsOf(R, T1).some((r) => r[0] === 'Draft'), 'and none before the draft is read');
  ok(sr.reviewText(R, T1, { leagueName: d.name, season: d.season, isDemo: true, draft: line }).includes('Draft: 110.3 a week · perfect 142.5'), 'the text copy too');

  // AN AUCTION (the public test league 1241838 is one): the perfect draft is
  // for snake drafts only, so the box says so and the award is left out.
  const auction = { auction: true, isDemo: false, name: 'Auction league', teams: league.teams, draft: { type: 'auction', picks: [] } };
  eq(sr.draftOf(auction, 1).state, 'auction', 'an auction: the box says so');
  eq(sr.draftAward(auction, league.teams), null, 'and there is no Best draft');
  ok(!sr.buildReview({ league, weeks, seasonWeeks: weeks.length, draftWorld: auction }).awards.some((a) => a.key === 'draft'), 'not in the awards either');
  eq(sr.draftText(sr.draftOf(auction, 1)), '', 'nor on the image');
  // A whole auction world (one the Draft page built) reads the same way.
  eq(sr.draftOf({ ...world, draft: { ...world.draft, type: 'auction' } }, 1).state, 'auction', 'whatever else the world holds');

  // NO DRAFT: not read, not held yet, or nothing connected.
  eq(sr.draftOf(null, 1).state, 'none', 'no draft read');
  eq(sr.draftOf({ empty: true, draft: { type: 'snake', picks: [] } }, 1).state, 'none', 'a league that has not drafted');
  eq(sr.draftAward(null, league.teams), null, 'no award from no draft');
  eq(sr.draftText({ state: 'none' }), '', 'and no line');
} catch (err) {
  ok(false, 'the draft section ran', err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err);
}

console.log(`\ntest-season-review: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
