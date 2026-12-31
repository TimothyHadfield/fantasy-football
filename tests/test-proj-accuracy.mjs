// ESPN's projections, measured (js/proj-accuracy.js; docs/december-wave-plan.md, phase F).
//
//   node test-proj-accuracy.mjs
//
// PA_MODULE: another copy of the module, to see the suite fail on a mutation.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO } from './repo.mjs';

const mod = (p) => import(pathToFileURL(path.join(REPO, p)).href);
const { projAccuracy, groupOf, weekInterval, t95, tP, printedRow, MIN_GAMES, TOP } = process.env.PA_MODULE
  ? await import(pathToFileURL(process.env.PA_MODULE).href) : await mod('js/proj-accuracy.js');
const { generateDemoWeekRosters } = await mod('js/demo-rosters.js');

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log(`FAIL ${msg}`); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const near = (a, b, msg, by = 1e-9) => ok(typeof a === 'number' && Math.abs(a - b) < by, `${msg}: got ${a}, want ${b}`);

const line = (playerId, projected, actual, more = {}) => ({
  playerId, name: `P${playerId}`, position: 'RB', proTeam: 'DAL', started: false, lineupSlotId: 20,
  projected, actual, played: true, ...more,
});
const week = (...players) => [{ id: 1, players }];
const run = (entries) => projAccuracy({ weekTeams: new Map(entries), weeks: entries.map(([w]) => w) });

// ---- three players, three weeks, by hand ----
//
//   week 1   A 10 -> 14  +4    B 8 -> 6   -2              sum  2
//   week 2   A 10 ->  7  -3    B 8 -> 12  +4   C 5 -> 5 0  sum  1
//   week 3   A 10 -> 16  +6                               sum  6
//
//   6 games, projected 51 (8.5), scored 60 (10.0), average miss 9/6 = +1.5
//   size 19/6; beaten 3 of 6 (an equal score is not a beat)
//   by week, less 1.5 a game: 2-3 = -1, 1-4.5 = -3.5, 6-1.5 = 4.5
//   squares 1 + 12.25 + 20.25 = 33.5; x 3/2 = 50.25; root 7.08872; / 6 = 1.181454
//   t on 2 = 4.303, half 5.083797: from -3.583797 to 6.583797, so it spans 0
//   By player-week it would be: squares 6.25+12.25+20.25+6.25+2.25+20.25 = 67.5,
//   se sqrt(67.5/5/6) = 1.5 and t on 5 = 2.571: half 3.8565. Not this one.
const hand = [
  [1, week(line(1, 10, 14), line(2, 8, 6, { started: true }))],
  [2, week(line(1, 10, 7), line(2, 8, 12), line(3, 5, 5))],
  [3, week(line(1, 10, 16))],
];
{
  const o = run(hand);
  eq(o.positions.length, 1, 'by hand: one position');
  const r = o.positions[0];
  eq([r.position, r.n, r.beat, r.range.weeks, r.chance], ['RB', 6, 3, 3, true], 'by hand: counts');
  near(r.proj, 8.5, 'by hand: projected');
  near(r.act, 10, 'by hand: scored');
  near(r.miss, 1.5, 'by hand: average miss');
  near(r.size, 19 / 6, 'by hand: average size');
  near(r.range.lo, -3.583797, 'by hand: range, low end', 1e-5);
  near(r.range.hi, 6.583797, 'by hand: range, high end', 1e-5);
  eq(o.all.n, 6, 'by hand: All');
  eq(printedRow(r), { proj: 8.5, act: 10, miss: 1.5, size: 3.2, beat: 50 }, 'by hand: printed');
}

// ---- the interval ----
eq([1, 2, 11, 12, 16, 30, 60].map(t95), [12.706, 4.303, 2.201, 2.179, 2.12, 2.042, 2.042], 't, by degrees of freedom');
eq([t95(0), weekInterval([{ week: 1, miss: 5 }, { week: 1, miss: 6 }])], [null, null], 'one week has no interval');
{
  // Weekly averages 1, 2, 6, the same count each: exactly the t interval of 1, 2, 6.
  // mean 3, sd sqrt(7), se sqrt(7/3) = 1.527525. 1.96 would clear 0 (0.006); t on 2 does not.
  const g = [[1, 0], [1, 2], [2, 1], [2, 3], [3, 5], [3, 7]].map(([w, miss]) => ({ week: w, miss }));
  const i = weekInterval(g);
  near(i.lo, 3 - 4.303 * Math.sqrt(7 / 3), 'equal weeks: the t interval of the weekly averages', 1e-9);
  near(i.hi, 3 + 4.303 * Math.sqrt(7 / 3), 'equal weeks: the high end', 1e-9);
  // Two weeks, +3 and -1, forty players each: one wild week is not forty observations.
  const wild = run([1, 2].map((w) => [w, week(...Array.from({ length: 40 }, (_, k) => line(k, 10, w === 1 ? 13 : 9)))]));
  ok(wild.positions[0].chance, 'one wild week could be chance, however many players');
  const sure = run([1, 2, 3, 4].map((w) => [w, week(line(1, 10, 12 + w / 10))]));
  ok(!sure.positions[0].chance, 'the same miss every week is not');
  const low = run([1, 2, 3, 4].map((w) => [w, week(line(1, 10, 8 - w / 10))]));
  ok(!low.positions[0].chance, 'nor the same one below');
  ok(run([[1, week(line(1, 10, 12))]]).positions[0].chance, 'one week: could be chance');
}

// ---- the positions together (Holm) ----
{
  // Twelve weeks of m +/- 1: se = sqrt(1/11), so t = m * sqrt(11). t 2.5 on 11
  // degrees is p .0295: passes alone, and .059 among two does not.
  const fam = (...ms) => run(Array.from({ length: 12 }, (_, i) => [i + 1, week(...ms.map(([position, t], k) =>
    line(k + 1, 10, 10 + t / Math.sqrt(11) + (i % 2 ? 1 : -1), { position })))]));
  const marks = (o) => o.positions.map((r) => r.chance);
  eq(marks(fam(['RB', 2.5])), [false], 'alone: passes');
  eq(marks(fam(['RB', 2.5], ['WR', 0.1])), [true, true], 'passes alone, not among two');
  eq(marks(fam(['QB', 0.1], ['RB', 0.2], ['WR', 2.85], ['TE', 1.9], ['K', 2.3], ['DST', 0.5])), Array(6).fill(true), 'six positions, two pass alone: none does together');
  eq(marks(fam(['RB', 9], ['WR', 2.5])), [false, false], 'step down: the second is judged among what is left');
  eq(marks(fam(['RB', 2.5], ['WR', 2.4])), [true, true], 'and stops at the first that could be chance');
  eq(marks(fam(['RB', 2.5], ['WR', -9], ['TE', 0])), [true, false, true], 'below zero counts the same');
  const two = fam(['RB', 2.5], ['WR', 2.5]);
  eq([two.all.chance, two.all.range.lo > 0], [false, true], 'All is judged alone');
  eq(marks(two), [true, true], 'while its two positions are not');
  ok(!fam(['RB', 2.5], ['WR', 0.1]).positions[0].range.lo.toFixed(2).startsWith('-'), 'the printed range stays the position\u2019s own');
  ok(Math.abs(tP(2.201, 11) - 0.05) < 1e-4 && Math.abs(tP(4.303, 2) - 0.05) < 1e-4 && Math.abs(tP(12.706, 1) - 0.05) < 1e-4 &&
    Math.abs(tP(2.042, 30) - 0.05) < 1e-4, 'p against the printed t table');
  eq([tP(0, 5), tP(Infinity, 5), tP(-2.5, 11) === tP(2.5, 11)], [1, 0, true], 'p: none, certain, either side');
}

// ---- which group ----
const g = (...a) => groupOf(line(1, ...a)).group;
eq(g(10, 0, { played: false }), 'out', 'known not to have played');
eq(g(10, null, { played: false }), 'out', 'known not to have played, no score');
eq(g(10, 0, { played: true }), 'game', 'a real 0 is a miss');
eq(g(10, 0, { played: undefined }), 'zero', 'not known and 0: its own group');
eq(g(10, 0, { played: null }), 'zero', 'null is not known');
eq(g(10, 3, { played: undefined }), 'game', 'not known and a score: they played');
eq(g(10, -2, { played: undefined }), 'game', 'a negative score is a score');
eq(g(10, null, { played: true }), 'unread', 'no score held');
eq(g(10, null, { played: undefined }), 'unread', 'no score, not known');
eq(g(null, 9), 'none', 'no projection');
eq(g(0, 9), 'none', 'a projection of 0');
eq(g(0, 0, { played: false }), 'none', 'a bye is not "did not play"');
eq(g(-1, 2, { position: 'DST' }), 'game', 'a projection below 0 is one');
// Before the game, never the score that replaced it: a game over in a week not yet final.
{
  const p = groupOf(line(1, 21, 21, { done: true, pregame: 12.5 }));
  eq([p.group, p.proj, p.act], ['game', 12.5, 21], 'the projection from before the game');
  eq(groupOf(line(1, 21, 21, { done: true, pregame: null })).group, 'none', 'and none means none');
}
{
  const o = run([1, 2].map((w) => [w, week(line(1, 10, 12), line(2, 10, 0, { played: false }), line(3, 10, 0, { played: undefined }),
    line(4, 10, null, { played: undefined }), line(5, 0, 8), line(6, 0, 0, { played: false }))]));
  const r = o.positions[0];
  eq([r.n, r.out, r.zero, r.unread, r.zeroScored], [2, 2, 2, 2, 2], 'each counted apart');
  near(r.miss, 2, 'and none of them is in the miss');
  near(r.size, 2, 'or its size');
  eq([o.all.n, o.all.out, o.all.zero], [2, 2, 2], 'All the same');
}

// ---- positions, starters and bench, duplicates ----
{
  const o = run([1, 2].map((w) => [w, week(
    line(1, 10, 12, { position: 'DST' }), line(2, 8, 7, { position: 'K', started: true }), line(3, 20, 25, { position: 'QB', started: true }),
    line(4, 9, 8, { position: 'TE', lineupSlotId: 21 }), line(5, 9, 8, { position: 'WR' }), line(6, 9, 8), line(7, 3, 1, { position: 'P' }))]));
  eq(o.positions.map((r) => r.position), ['QB', 'RB', 'WR', 'TE', 'K', 'DST', 'P'], 'K, D/ST, bench and IR are all in, in the site\'s order');
  eq(o.positions.map((r) => r.n), [2, 2, 2, 2, 2, 2, 2], 'two games each');
  eq(run([[1, [...week(line(1, 10, 12)), { id: 2, players: [line(1, 10, 12)] }]]]).all.n, 1, 'one player once a week');
  const split = run([[1, [{ id: 1, starters: [line(1, 10, 12)], bench: [line(2, 10, 12)] }]]]);
  eq(split.all.n, 2, 'starters + bench are read the same');
}

// ---- weeks not counted ----
for (const [name, bad] of [
  ['no rosters', undefined], ['empty', []], ['no players', week()],
  ['read while going on', week(line(1, 10, 4, { done: false }), line(2, 9, 8))],
  ['a starter with no score', week(line(1, 10, null, { started: true, played: undefined }), line(2, 9, 8))],
]) {
  const held = new Map(hand);
  if (bad === undefined) held.delete(2); else held.set(2, bad);
  const o = projAccuracy({ weekTeams: held, weeks: [1, 2, 3] });
  eq([o.weeks, o.left, o.all.n], [[1, 3], [2], 3], `${name}: week 2 is left out and named`);
}
eq(projAccuracy({ weekTeams: new Map(hand), weeks: [1, 2] }).all.n, 5, 'a week not finished is not counted');
eq(projAccuracy({ weekTeams: null, weeks: [1] }).left, [1], 'no rosters at all');
eq(run([[1, week(line(1, 10, null, { started: true, played: false }), line(2, 9, 8))]]).weeks, [1], 'a starter known not to have played loses no week');

// ---- the two lists ----
{
  // Players 1..24: five games, off by id - 12.5. 25: four games, far off. 26: exact.
  const o = run([1, 2, 3, 4, 5].map((w) => [w, week(
    ...Array.from({ length: 24 }, (_, i) => line(i + 1, 20, 20 + (i + 1) - 12.5)),
    ...(w < 5 ? [line(25, 20, 60)] : [line(25, 20, 0, { played: false })]),
    line(26, 20, 20, { position: 'K' }))]));
  eq([MIN_GAMES, TOP], [5, 10], 'ten of five games');
  eq(o.over.map((r) => r.playerId), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'too high: worst first');
  eq(o.under.map((r) => r.playerId), [24, 23, 22, 21, 20, 19, 18, 17, 16, 15], 'too low: worst first, four games is not enough');
  ok([...o.over, ...o.under].every((r) => r.n === 5), 'n is the games');
  const few = run([1, 2, 3, 4, 5].map((w) => [w, week(line(1, 20, 19), line(2, 20, 20), line(3, 20, 22))]));
  eq([few.over.map((r) => r.playerId), few.under.map((r) => r.playerId)], [[1], [3]], 'nobody on the wrong list, and nobody exact');
  const sat = run([1, 2, 3, 4, 5, 6].map((w) => [w, week(line(1, 20, w < 6 ? 19 : 0, { played: w < 6 }))]));
  eq(sat.over.map((r) => [r.playerId, r.n, r.miss]), [[1, 5, -1]], 'a week they did not play is not in their figures');
  const moved = run([1, 2, 3, 4, 5].map((w) => [w, week(line(1, 20, 19, { proTeam: w < 4 ? 'DAL' : 'NYJ' }))]));
  eq([moved.over[0].proTeam, moved.over[0].week], ['NYJ', 5], 'as they are in the latest week');
}

// ---- printed ----
eq(printedRow({ n: 3, proj: 10.04, act: 10.35, miss: 0.31, size: 2.25, beat: 1 }), { proj: 10, act: 10.4, miss: 0.4, size: 2.3, beat: 33 },
  'the printed miss is the two printed averages, subtracted');
ok(Object.is(printedRow({ n: 1, proj: 10.04, act: 10.01, size: 0.03, beat: 0 }).miss, 0), 'never −0');
ok(Object.is(printedRow({ n: 1, proj: -0.04, act: 1, size: 1, beat: 1 }).proj, 0), 'nor in an average');
eq(printedRow({ n: 0 }).miss, null, 'nothing counted, nothing printed');

// ---- a real-sized season: the sample league, 13 weeks, 160 rostered ----
{
  const weeks = Array.from({ length: 13 }, (_, i) => i + 1);
  const held = new Map(weeks.map((w) => [w, generateDemoWeekRosters(w).teams]));
  const o = projAccuracy({ weekTeams: held, weeks });
  eq([o.weeks.length, o.positions.map((r) => r.position)], [13, ['QB', 'RB', 'WR', 'TE', 'K', 'DST']], 'sample: read whole');
  // The long way.
  let n = 0, miss = 0;
  for (const w of weeks) for (const t of held.get(w)) for (const p of t.players) if (p.projected && p.actual) { n++; miss += p.actual - p.projected; }
  eq([o.all.n, o.all.n > 1500], [n, true], 'sample: games');
  near(o.all.miss, miss / n, 'sample: average miss');
  eq([o.over.length, o.under.length], [10, 10], 'sample: ten and ten');
  eq(JSON.stringify(projAccuracy({ weekTeams: held, weeks: [...weeks].reverse() })), JSON.stringify(o), 'the order weeks are given in changes nothing');
}

// ---- is ESPN right: against his own average (F2) ----
{
  // Real, week 5: 12.9, 31.3, 16.7, 32.8 before it (23.425), projected 15.46, scored 1.9:
  // 13.56 off against 21.525, so ESPN closer by 7.97.
  const real = [[1, 15, 12.9], [2, 15, 31.3], [3, 15, 16.7], [4, 15, 32.8], [5, 15.45567942, 1.9]];
  const o = run(real.map(([w, proj, act]) => [w, week(line(1, proj, act))]));
  // Week 4 counts as well, on three: average 20.3, off by 12.5; ESPN off by 17.8: +5.3.
  eq(o.versus.n, 2, 'own average: from the fourth game on');
  near(o.versus.diff, ((13.55567942 - 21.525) + (17.8 - 12.5)) / 2, 'own average: the two games, by hand');
  near(13.55567942 - 21.525, -7.97, 'own average: the example', 0.005);
  // A week he sat, or had no projection, is not an earlier game.
  const gap = run([[1, week(line(1, 10, 10))], [2, week(line(1, 10, 20))], [3, week(line(1, 10, 0, { played: false }))], [4, week(line(1, 0, 40))],
    [5, week(line(1, 10, 12))], [6, week(line(1, 10, 13))]]);
  eq(gap.versus.n, 1, 'own average: a week sat out or not projected is not an earlier game');
  near(gap.versus.diff, 3 - 1, 'own average: 10, 20, 12 is 14');
}

// ---- is ESPN right: the higher projection (F3) ----
{
  const pairsOf = (w, copies, ...two) => [w, week(...Array.from({ length: copies }, (_, i) => two.map((p, k) =>
    line(1000 * w + 2 * i + k, p[0], p[1], { position: `X${i}` }))).flat())];
  const only = (o) => o.gaps.map((g) => [g.from, g.to, g.n, g.won]);
  eq(only(run([pairsOf(1, 200, [10.5, 9.9], [9.4, 3.8])])), [[1, 2, 200, 200]], 'by gap: 10.50 (9.90) over 9.40 (3.80) is in 1 to 2, won');
  eq(only(run([pairsOf(1, 199, [10.5, 9.9], [9.4, 3.8])])), [], 'by gap: under 200 pairs is not printed');
  eq(only(run([pairsOf(1, 200, [10.5, 9.9], [9.4, 3.8]), pairsOf(2, 50, [10.5, 7], [9.4, 7])])), [[1, 2, 200, 200]], 'by gap: a tie is not a pair at all');
  eq(only(run([pairsOf(1, 200, [6.1, 9.9], [4.9, 3.8])])), [], 'by gap: both have to be projected 5 or more');
  eq(only(run([pairsOf(1, 100, [8, 3], [6, 9]), pairsOf(2, 100, [8, 9], [6, 3])])), [[2, 4, 200, 100]], 'by gap: exactly 2 is in 2 to 4');
  ok(run([pairsOf(1, 100, [8, 3], [6, 9]), pairsOf(2, 100, [8, 9], [6, 3])]).gaps[0].chance, 'by gap: 50% could be chance');
}

// ---- the frozen season: public league 1241838, weeks 1-16, against a separate
//      script's answers off ESPN's raw replies (never this module's own) ----
{
  const { readFileSync } = await import('node:fs');
  const fx = JSON.parse(readFileSync(path.join(REPO, 'tests/fixtures/proj-accuracy-1241838-2026.json'), 'utf8')).weeks;
  const o = run(Object.entries(fx).map(([w, l]) => [Number(w), week(...l.map(([id, position, projected, actual, played, slot]) =>
    line(id, projected, actual, { position, played: played === null ? null : Boolean(played), lineupSlotId: slot, started: ![20, 21].includes(slot) })))]));
  const half = (r) => (r.hi - r.lo) / 2;
  const at = (k) => o.positions.find((r) => r.position === k);
  eq([o.weeks.length, o.left], [16, []], 'frozen: sixteen weeks, all read');
  for (const [k, n, miss, h] of [['QB', 267, -0.54, 1.02], ['RB', 658, -0.48, 0.83], ['WR', 810, -0.22, 0.25], ['TE', 274, -0.54, 0.53], ['K', 163, -1.23, 0.78], ['DST', 230, 0.43, 0.93]]) {
    eq(at(k).n, n, `frozen, ${k}: games`);
    near(at(k).miss, miss, `frozen, ${k}: average miss`, 0.0051);
    near(half(at(k).range), h, `frozen, ${k}: its range`, 0.0051);
  }
  // The plan's table said 2,403 and 1,652: one WR it counted was projected, sat
  // out and has a 0. That is not a game here, nor in the separate script's own
  // position table (2,402).
  eq([o.all.n, o.all.out], [2402, 1], 'frozen: all games');
  near(o.all.miss, -0.37, 'frozen: all, average miss', 0.0051);
  near(half(o.all.range), 0.26, 'frozen: all, range', 0.0051);
  eq(o.versus.n, 1651, 'frozen: games with three before them');
  near(o.versus.diff, -0.35, 'frozen: ESPN against his own average', 0.0051);
  near(half(o.versus.range), 0.18, 'frozen: its range', 0.0051);
  eq(o.versus.chance, false, 'frozen: more than luck');
  for (const [k, diff, h] of [['QB', -0.76, 0.44], ['RB', -0.33, 0.30], ['WR', -0.23, 0.29], ['TE', -0.42, 0.47], ['K', 0.13, 0.34], ['DST', -0.58, 0.36]]) {
    near(o.versus.positions[k].diff, diff, `frozen, ${k}: against his own average`, 0.0051);
    near(half(o.versus.positions[k].range), h, `frozen, ${k}: the range of it`, 0.0051);
  }
  eq(o.gaps.map((g) => [g.from, g.n]), [[0, 6882], [1, 6177], [2, 9471], [4, 8327], [7, 5119]], 'frozen: pairs in each gap');
  [[51.28, 1.21], [56.65, 1.54], [63.22, 1.82], [70.29, 2.28], [81.19, 2.76]].forEach(([share, h], i) => {
    near(o.gaps[i].share, share, `frozen, gap ${i}: the higher one won`, 0.0051);
    near(half(o.gaps[i].range), h, `frozen, gap ${i}: its range`, 0.0101);
  });
}

console.log(fail ? `\n${pass} passed, ${fail} FAILED` : `\nAll ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
