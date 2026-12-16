// The Player lab's decode and arithmetic (js/usage.js), against a REAL read:
// tests/fixtures/usage-1241838-2026.json is public league 1241838's own answer
// for four players, taken 2026-12-01, every weekly actual line untouched.
//
// Ground truth (Tim's brief, checked against the box scores):
//   Bijan Robinson, week 12, 2026: 27 carries, 151 yards, 5.6 a carry,
//     2 catches on 2 targets, 32 receiving yards.
//   CeeDee Lamb, week 12: 10 targets, 7 catches, 134 yards.
//
// Everything else is recomputed a second way: ESPN's OWN derived stats in the
// same line (39 yards a carry, 60 yards a catch, 21 completion %), the league's
// scoring items priced here item by item, quartiles by hand.
//
//   node test-usage.mjs

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO, HERE } from './repo.mjs';

const U = await import(pathToFileURL(path.join(REPO, 'js/usage.js')).href);
const fx = JSON.parse(readFileSync(path.join(HERE, 'fixtures/usage-1241838-2026.json'), 'utf8'));

let pass = 0;
let fail = 0;
const ok = (name, cond, got = '') => {
  if (cond) pass++;
  else { fail++; console.log(`  FAIL ${name} ${got}`); }
};
const near = (a, b, e = 1e-9) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < e;

const raw = (name) => fx.players.find((p) => p.fullName === name);
const line = (name, week) => raw(name).stats.find((s) => s.scoringPeriodId === week && s.statSourceId === 0);
const WEEKS = Array.from({ length: 12 }, (_, i) => i + 1);

// ------------------------------------------------------------ the fixture is real
ok('four players, real sizes', fx.players.length === 4 && fx.scoringItems.length === 47, `${fx.players.length} ${fx.scoringItems.length}`);
ok('never the private league', fx.league === 1241838);
ok('a real line carries ESPN\'s many ids, not just the ones read', Object.keys(line('Bijan Robinson', 12).stats).length >= 25);

// ------------------------------------------------------------ ground truth
const bijan = U.decodeLine(line('Bijan Robinson', 12).stats);
ok('Bijan wk 12: 27 carries', bijan.car === 27, bijan.car);
ok('Bijan wk 12: 151 rushing yards', bijan.ruYd === 151, bijan.ruYd);
ok('Bijan wk 12: 5.6 a carry', U.figureText('ypc', U.weekRatio('ypc', bijan)) === '5.6', U.figureText('ypc', U.weekRatio('ypc', bijan)));
ok('Bijan wk 12: 2 catches', bijan.rec === 2, bijan.rec);
ok('Bijan wk 12: 2 targets', bijan.tgt === 2, bijan.tgt);
ok('Bijan wk 12: 32 receiving yards', bijan.reYd === 32, bijan.reYd);
ok('Bijan wk 12: 1 rushing TD, none caught', bijan.ruTd === 1 && bijan.reTd === 0, `${bijan.ruTd} ${bijan.reTd}`);
ok('Bijan wk 12: 18 yards after catch', bijan.yac === 18, bijan.yac);
ok('Bijan wk 12: first downs 8 rushing, 1 receiving', bijan.fdRu === 8 && bijan.fdRe === 1, `${bijan.fdRu} ${bijan.fdRe}`);
ok('Bijan wk 12: 29 touches, 183 yards', U.touchesOf(bijan, 'RB') === 29 && U.yardsOf(bijan, 'RB') === 183);

const lamb = U.decodeLine(line('CeeDee Lamb', 12).stats);
ok('Lamb wk 12: 10 targets', lamb.tgt === 10, lamb.tgt);
ok('Lamb wk 12: 7 catches', lamb.rec === 7, lamb.rec);
ok('Lamb wk 12: 134 receiving yards', lamb.reYd === 134, lamb.reYd);
ok('Lamb wk 12: no carry, so no yards a carry', lamb.car === 0 && U.weekRatio('ypc', lamb) === null);
ok('Lamb wk 12: catch rate 70%', U.figureText('catchRate', U.weekRatio('catchRate', lamb)) === '70%');
ok('Lamb wk 12: 48 yards after catch, 6 first downs', lamb.yac === 48 && lamb.fdRe === 6, `${lamb.yac} ${lamb.fdRe}`);

const allen = U.decodeLine(line('Josh Allen', 12).stats);
ok('Allen wk 12: 10 of 21 for 81, 2 interceptions, sacked twice',
  allen.patt === 21 && allen.cmp === 10 && allen.paYd === 81 && allen.int === 2 && allen.sack === 2, JSON.stringify(allen));
ok('Allen wk 12: 7 carries for 43', allen.car === 7 && allen.ruYd === 43);
ok('Allen wk 12: 28 plays, 124 yards', U.touchesOf(allen, 'QB') === 28 && U.yardsOf(allen, 'QB') === 124);

const chase = U.decodeLine(line('Ja\'Marr Chase', 12).stats);
ok('Chase wk 12: 1 catch on 5 targets for 15', chase.rec === 1 && chase.tgt === 5 && chase.reYd === 15, JSON.stringify(chase));

ok('no line, or an empty one, is not a game', U.decodeLine(null) === null && U.decodeLine({}) === null && U.decodeLine(undefined) === null);

// ------------------------------------- every real line against ESPN's own ratios
let lines = 0;
let badYpc = 0, badYpr = 0, badCmp = 0, badDup = 0;
for (const p of fx.players) {
  for (const s of p.stats.filter((x) => x.statSourceId === 0)) {
    lines += 1;
    const u = U.decodeLine(s.stats);
    const ypc = U.weekRatio('ypc', u);
    if (s.stats[39] !== undefined && !(ypc !== null && Math.abs(ypc - s.stats[39]) < 0.0006)) badYpc += 1;
    const ypr = U.weekRatio('ypr', u);
    if (s.stats[60] !== undefined && !(ypr !== null && Math.abs(ypr - s.stats[60]) < 0.0006)) badYpr += 1;
    const cmp = U.weekRatio('cmpPct', u);
    if (s.stats[21] !== undefined && u.patt > 0 && !(cmp !== null && Math.abs(cmp * 100 - s.stats[21]) < 0.006)) badCmp += 1;
    // ESPN repeats three counts under a second id: 40 rush yards, 61 receiving yards, 22 pass yards.
    if ((s.stats[40] ?? 0) !== u.ruYd || (s.stats[61] ?? 0) !== u.reYd || (s.stats[22] ?? 0) !== u.paYd) badDup += 1;
  }
}
ok('45 real weekly lines read', lines === 45, lines);
ok('yards a carry equals ESPN\'s own (stat 39) on every line', badYpc === 0, badYpc);
ok('yards a catch equals ESPN\'s own (stat 60) on every line', badYpr === 0, badYpr);
ok('completion % equals ESPN\'s own (stat 21) on every line', badCmp === 0, badCmp);
ok('yards equal ESPN\'s duplicate ids (40, 61, 22) on every line', badDup === 0, badDup);

// ------------------------------------------------- where the points come from
const split = (name, week) => {
  const s = line(name, week);
  return U.pointsSplit(s.stats, fx.scoringItems, raw(name).defaultPositionId, s.appliedTotal);
};
const same = (a, b) => ['yards', 'catches', 'tds', 'other'].every((k) => near(a[k], b[k], 1e-9));
ok('Bijan wk 12: 18.3 yardage + 1 catches + 6 touchdowns = 25.3',
  same(split('Bijan Robinson', 12), { yards: 18.3, catches: 1, tds: 6, other: 0 }), JSON.stringify(split('Bijan Robinson', 12)));
ok('Lamb wk 9: a lost fumble is "other" (-2), 28.5 in all',
  same(split('CeeDee Lamb', 9), { yards: 19.5, catches: 5, tds: 6, other: -2 }), JSON.stringify(split('CeeDee Lamb', 9)));
ok('Allen wk 5: two-point play and interception cancel in "other", 30.5 in all',
  same(split('Josh Allen', 5), { yards: 20.5, tds: 10, catches: 0, other: 0 }), JSON.stringify(split('Josh Allen', 5)));
ok('Lamb wk 3: a two-point catch is "other" (+2)', near(split('CeeDee Lamb', 3).other, 2), JSON.stringify(split('CeeDee Lamb', 3)));
ok('a tight end\'s catch pays his own rate (1, not 0.5)',
  near(U.pointsSplit({ 53: 4, 42: 30 }, fx.scoringItems, 4, 7).catches, 4) && near(U.pointsSplit({ 53: 4, 42: 30 }, fx.scoringItems, 3, 5).catches, 2));
let badSum = 0, badOther = 0;
for (const p of fx.players) {
  for (const s of p.stats.filter((x) => x.statSourceId === 0)) {
    const got = U.pointsSplit(s.stats, fx.scoringItems, p.defaultPositionId, s.appliedTotal);
    if (!near(got.yards + got.catches + got.tds + got.other, s.appliedTotal, 1e-6)) badSum += 1;
    // "other", priced here item by item from the items the three groups do not hold.
    let rest = 0;
    for (const it of fx.scoringItems) {
      if ([3, 24, 42, 53, 4, 25, 43, 63, 93, 101, 102, 103, 104].includes(it.statId)) continue;
      rest += (s.stats[it.statId] || 0) * (it.pointsOverrides[p.defaultPositionId] ?? it.points);
    }
    if (!near(got.other, rest, 0.006)) badOther += 1;
  }
}
ok('the four parts add up to ESPN\'s score on all 45 lines', badSum === 0, badSum);
ok('"other" is exactly the league\'s remaining items on all 45 lines', badOther === 0, badOther);

// --------------------------------- the items reach the split on a real league
// Seen on league 1241838, 2026-12-02: Josh Allen's "Points by source" read
// 100% Other. The page took the scoring items off `capture.normalizeSchedule`'s
// copy of the schedule, which does not carry them, so every split was priced
// with no items at all. They come off the schedule as read.
{
  const capture = await import(pathToFileURL(path.join(REPO, 'js/capture.js')).href);
  const schedule = { leagueName: 'The Keeper League', teams: [], games: [], scoringItems: fx.scoringItems };
  const normal = capture.normalizeSchedule(schedule, { isDemo: false });
  const itemsOf = typeof U.scoringItemsOf === 'function' ? U.scoringItemsOf : () => null;
  ok('the league\'s 47 scoring items are read off the schedule as read', itemsOf(schedule) === fx.scoringItems, String(itemsOf(schedule) && itemsOf(schedule).length));
  ok('no schedule, or one with no items, gives none (never a throw)', Array.isArray(itemsOf(null)) && itemsOf(null).length === 0 && Array.isArray(itemsOf(normal)) && itemsOf(normal).length === 0);
  const shareOther = (items) => {
    const P = U.readEntry({ player: raw('Josh Allen') }, { weeks: WEEKS, items });
    const t = U.totalsOf ? U.totalsOf(P, WEEKS) : null;
    let pts = 0, other = 0;
    for (const x of U.playedWeeks(P, WEEKS)) { pts += x.pts; other += x.split.other; }
    return { share: other / pts, t };
  };
  ok('Allen priced with no items is the bug: every point is "other"', near(shareOther([]).share, 1, 1e-9), shareOther([]).share);
  ok('Allen priced with the schedule\'s items: under a tenth of his points are "other"',
    Math.abs(shareOther(itemsOf(schedule) || []).share) < 0.1, shareOther(itemsOf(schedule) || []).share);
  const src = readFileSync(path.join(REPO, 'js/player-lab-page.js'), 'utf8');
  ok('the lab page takes the items off the schedule as read, not off the normalized copy',
    /U\.scoringItemsOf\(schedule\)/.test(src) && !/data\.scoringItems/.test(src));
  ok('copies kept before the fix (v 1, every split "other") are not trusted', /got\.v === KEEP_V/.test(src) && /const KEEP_V = 2;/.test(src));
}

// ------------------------------------------------------------- a whole player
const read = (name) => U.readEntry({ player: raw(name) }, { weeks: WEEKS, items: fx.scoringItems, teamOf: (id) => `T${id}` });
const B = read('Bijan Robinson');
ok('entry: id, name, position, team', B.id === 4430807 && B.name === 'Bijan Robinson' && B.pos === 'RB' && B.team === 'T1', JSON.stringify([B.id, B.pos, B.team]));
const played = U.playedWeeks(B, WEEKS);
ok('his bye (week 11) is not a game: 11 played', played.length === 11 && !played.some((x) => x.week === 11), played.map((x) => x.week).join());
ok('the bye week has ESPN\'s projection (0) and no score', B.w[11] && B.w[11].u === null && B.w[11].pts === null && B.w[11].proj === 0, JSON.stringify(B.w[11]));
ok('week 12: score 25.3 against 16.1 projected', B.w[12].pts === 25.3 && near(B.w[12].proj, 16.1104155, 1e-6), `${B.w[12].pts} ${B.w[12].proj}`);
const bt = U.totalsOf(B, WEEKS);
const sumOf = (name, id) => raw(name).stats.filter((s) => s.statSourceId === 0).reduce((a, s) => a + (s.stats[id] || 0), 0);
const ptsOf = (name) => raw(name).stats.filter((s) => s.statSourceId === 0).reduce((a, s) => a + s.appliedTotal, 0);
ok('season carries, yards, targets are the lines\' sums', bt.car === sumOf('Bijan Robinson', 23) && bt.ruYd === sumOf('Bijan Robinson', 24) && bt.tgt === sumOf('Bijan Robinson', 58),
  `${bt.car} ${bt.ruYd} ${bt.tgt}`);
ok('season points are ESPN\'s scores summed', near(bt.pts, ptsOf('Bijan Robinson'), 1e-6), `${bt.pts} ${ptsOf('Bijan Robinson')}`);
ok('season parts add up to season points', near(bt.yards + bt.catches + bt.tds + bt.other, bt.pts, 1e-6));
ok('season yards a carry = yards / carries', near(U.figure('ypc', bt, 'RB'), sumOf('Bijan Robinson', 24) / sumOf('Bijan Robinson', 23)));
ok('weeks outside the ones asked are left out', U.totalsOf(B, [12]).g === 1 && U.totalsOf(B, [12]).car === 27 && U.totalsOf(B, [11]).g === 0);

const L = read('CeeDee Lamb');
const lt = U.totalsOf(L, WEEKS);
ok('Lamb: 12 games, 2 carries all season', lt.g === 12 && lt.car === sumOf('CeeDee Lamb', 23) && lt.car < 20, `${lt.g} ${lt.car}`);
ok('under 20 carries there is no yards a carry, printed as a dash', U.figure('ypc', lt, 'WR') === null && U.figureText('ypc', null) === '—');
ok('Lamb: catch rate = catches / targets', near(U.figure('catchRate', lt, 'WR'), sumOf('CeeDee Lamb', 53) / sumOf('CeeDee Lamb', 58)));
ok('Lamb: YAC share = yards after catch / receiving yards', near(U.figure('yacShare', lt, 'WR'), sumOf('CeeDee Lamb', 59) / sumOf('CeeDee Lamb', 42)));
ok('Lamb: targets a game', near(U.figure('tgtG', lt, 'WR'), sumOf('CeeDee Lamb', 58) / 12));

const A = read('Josh Allen');
const at = U.totalsOf(A, WEEKS);
ok('Allen: 11 games (bye week 7)', at.g === 11 && A.w[7].u === null, at.g);
ok('Allen: completion % and yards an attempt', near(U.figure('cmpPct', at, 'QB'), sumOf('Josh Allen', 1) / sumOf('Josh Allen', 0)) &&
  near(U.figure('ypa', at, 'QB'), sumOf('Josh Allen', 3) / sumOf('Josh Allen', 0)));
ok('Allen: TD : INT printed as the two counts', U.figureText('tdInt', U.figure('tdInt', at, 'QB'), at) === `${sumOf('Josh Allen', 4)} : ${sumOf('Josh Allen', 20)}`,
  U.figureText('tdInt', U.figure('tdInt', at, 'QB'), at));
ok('Allen: sacks a game', near(U.figure('sackG', at, 'QB'), sumOf('Josh Allen', 64) / 11));
ok('a quarterback\'s touchdowns count his passing ones', U.touchdownsOf(at, 'QB') === sumOf('Josh Allen', 4) + sumOf('Josh Allen', 25) + sumOf('Josh Allen', 43));
ok('under three games: no per-game figure', U.figure('ptsG', U.totalsOf(B, [1, 2]), 'RB') === null && U.figure('ptsG', U.totalsOf(B, [1, 2, 3]), 'RB') !== null);
ok('no interception: the ratio has no number, the counts still print', U.figure('tdInt', { g: 5, paTd: 9, int: 0 }, 'QB') === null &&
  U.figureText('tdInt', null, { paTd: 9, int: 0 }) === '9 : 0');

// ------------------------------------------------------------ storage round trip
for (const name of ['Bijan Robinson', 'CeeDee Lamb', 'Josh Allen', 'Ja\'Marr Chase']) {
  const P = read(name);
  const back = U.unpack(JSON.parse(JSON.stringify(U.pack(P))));
  ok(`${name}: stored and read back unchanged`, JSON.stringify(back) === JSON.stringify(P));
  ok(`${name}: under 1.3 KB stored`, JSON.stringify(U.pack(P)).length < 1300, JSON.stringify(U.pack(P)).length);
}

// ------------------------------------------------------- middle, rank, spread
ok('middle of an odd count', U.middleOf([9, 1, 5]) === 5);
ok('middle of an even count is halfway', U.middleOf([1, 2, 3, 10]) === 2.5);
ok('under three numbers there is no middle', U.middleOf([4, 6]) === null && U.middleOf([4, null, NaN]) === null);
const group = [
  { id: 1, pos: 'RB', tot: { g: 10, ruYd: 500, car: 100 } },   // 5.0
  { id: 2, pos: 'RB', tot: { g: 10, ruYd: 420, car: 100 } },   // 4.2
  { id: 3, pos: 'RB', tot: { g: 10, ruYd: 300, car: 100 } },   // 3.0
  { id: 4, pos: 'RB', tot: { g: 10, ruYd: 90, car: 10 } },     // 9.0 on 10 carries: under the line
  { id: 5, pos: 'RB', tot: { g: 10, ruYd: 610, car: 100 } },   // 6.1
];
const ac = U.across('ypc', group);
ok('a group\'s figure leaves out players under the threshold', ac.n === 4 && !ac.values.has(4), ac.n);
ok('the group\'s middle', near(ac.middle, 4.6), ac.middle);
ok('rank within the group: best is 1st of 4', ac.place(5).rank === 1 && ac.place(5).n === 4 && ac.place(3).rank === 4 && ac.place(4) === null);
ok('percentile: best 100, worst 0', ac.place(5).pct === 100 && ac.place(3).pct === 0);
const sg = U.across('sackG', [{ id: 1, pos: 'QB', tot: { g: 4, sack: 4 } }, { id: 2, pos: 'QB', tot: { g: 4, sack: 12 } }, { id: 3, pos: 'QB', tot: { g: 4, sack: 8 } }]);
ok('fewer sacks ranks higher', sg.place(1).rank === 1 && sg.place(2).rank === 3);

const sp = U.spreadOf(played);
const sorted = played.map((x) => x.pts).sort((a, b) => a - b);   // 11 scores: quartiles land between ranks
const q = (p) => { const pos = (sorted.length - 1) * p; const lo = Math.floor(pos); return sorted[lo] + (pos - lo) * ((sorted[Math.ceil(pos)]) - sorted[lo]); };
ok('floor, middle, ceiling are the quartiles of his 11 scores', near(sp.floor, q(0.25)) && near(sp.middle, q(0.5)) && near(sp.ceiling, q(0.75)), JSON.stringify(sp));
ok('middle of Bijan\'s 11 weeks is 15.7', sp.middle === 15.7, sp.middle);
const beat = played.filter((x) => x.pts >= x.proj).length;
ok('weeks over and under the projection add up', sp.over === beat && sp.over + sp.under === 11 && sp.judged === 11, JSON.stringify(sp));
ok('under five weeks: no floor or ceiling', U.spreadOf(played.slice(0, 4)).floor === null && U.spreadOf(played.slice(0, 4)).n === 4);

// ---------------------------------------------------------------- sample lines
let off = 0, worst = 0, odd = 0, same2 = 0, lines2 = 0;
for (const pos of ['QB', 'RB', 'WR', 'TE']) {
  for (let t = 0; t <= 420; t += 1) {
    const pts = t / 10;
    const seed = 1000 * t + pos.length;
    const s = U.demoLine(pos, pts, seed);
    const u = U.decodeLine(s);
    const got = U.pointsSplit(s, U.DEMO_ITEMS, 1, pts);
    lines2 += 1;
    worst = Math.max(worst, Math.abs(got.other));
    // "Other" is then his interceptions alone (-2 each), to within the tenth a yard is worth.
    if (Math.abs(got.other + 2 * u.int) > 0.1001) off += 1;
    if (u.cmp > u.patt || u.rec > u.tgt || u.car < 0 || u.tgt < 0 || u.patt < 0 || u.yac > Math.max(u.reYd * 1.2, 0) + 1) odd += 1;
    if (JSON.stringify(U.demoLine(pos, pts, seed)) === JSON.stringify(s)) same2 += 1;
  }
}
ok('a sample line prices back to its score (within a tenth) at every score 0 to 42', off === 0, `${off} off, worst ${worst}`);
ok('a sample line is possible football (catches within targets, completions within attempts)', odd === 0, odd);
ok('a sample line is the same every time', same2 === lines2, `${same2}/${lines2}`);

// ------------------------------------------- the nightly usage file (displays 8 to 10)
// The real file (data/usage-2026.json, nflverse, 610 players) through the real loader.
const F = await import(pathToFileURL(path.join(REPO, 'js/usage-file.js')).href);
const doc = JSON.parse(readFileSync(path.join(REPO, 'data/usage-2026.json'), 'utf8'));
const UF = F.decodeUsage(doc);
const BIJAN = 4430807, LAMB = 4241389;
ok('usage file: the real one, 600+ players', UF.ids().length >= 600, UF.ids().length);
const bw = UF.week(BIJAN, 12), lw = UF.week(LAMB, 12);
ok('usage file: Bijan wk 12 82% of snaps', near(bw.sp, 0.82), bw.sp);
ok('usage file: Lamb wk 12 88% of snaps, 35.7% target share', near(lw.sp, 0.88) && near(lw.ts, 0.357), `${lw.sp} ${lw.ts}`);
const bu = U.lineFromUsage(bw), lu = U.lineFromUsage(lw);
ok('file line: Bijan wk 12 27 carries, 151 yards, 5.6 a carry', bu.car === 27 && bu.ruYd === 151 && U.figureText('ypc', U.weekRatio('ypc', bu)) === '5.6', JSON.stringify(bu));
ok('file line: Bijan wk 12 2 of 2 for 32', bu.tgt === 2 && bu.rec === 2 && bu.reYd === 32, JSON.stringify(bu));
ok('file line: Lamb wk 12 10 targets, 7 catches, 134 yards', lu.tgt === 10 && lu.rec === 7 && lu.reYd === 134, JSON.stringify(lu));
ok('file line: marked partial (no touchdowns or passing in the file)', bu.partial === true && bu.ruTd === 0 && bu.patt === 0);
// The two sources agree on every week of the four real players (ESPN lines vs the file).
let agree = 0, disagree = 0;
for (const p of fx.players) {
  for (const s of p.stats.filter((x) => x.statSourceId === 0 && x.statSplitTypeId === 1)) {
    const r = UF.week(p.id, s.scoringPeriodId);
    if (!r) continue;
    const e = U.decodeLine(s.stats), f = U.lineFromUsage(r);
    if (['car', 'ruYd', 'tgt', 'rec', 'reYd'].every((k) => e[k] === f[k])) agree += 1; else disagree += 1;
  }
}
ok('ESPN and the file agree on carries, yards, targets and catches every week', agree >= 40 && disagree === 0, `${agree} agree, ${disagree} not`);

const ls = U.usageSeason(UF, LAMB);
const lambRows = doc.players[String(LAMB)].w;
let teamT = 0, mineT = 0;
for (const row of UF.player(LAMB).weeks) {
  mineT += row.tgt;
  for (const id of Object.keys(doc.players)) { const r = UF.week(id, row.w); if (r && r.team === row.team) teamT += r.tgt; }
}
ok('season: Lamb\'s games are his rows', ls.g === lambRows.length && ls.team === 'DAL', `${ls.g} ${ls.team}`);
ok('season target share = his targets / his team\'s targets in his weeks', near(ls.ts, mineT / teamT), `${ls.ts} ${mineT}/${teamT}`);
ok('season depth = air yards / targets', near(ls.adot, ls.ay / ls.tgt));
const spAvg = UF.player(LAMB).weeks.filter((r) => typeof r.sp === 'number');
ok('season snap share = the average of his weeks', near(ls.sp, spAvg.reduce((a, r) => a + r.sp, 0) / spAvg.length));
const few = U.usageSeason(UF, BIJAN, [12]);
ok('under 15 targets: no target share, depth or rank', few.ts === null && few.adot === null && few.ays === null);
const acr = U.usageAcross(UF, 'ts', 'WR');
const lp = acr.place(LAMB);
const higher = [...acr.values.values()].filter((v) => Math.round(v * 1000) > Math.round(ls.ts * 1000)).length;
ok('target share rank among receivers with 15+ targets', lp && lp.n === acr.values.size && lp.n > 60 && lp.rank <= higher + 1, JSON.stringify(lp));
ok('only receivers are ranked with receivers', [...acr.values.keys()].every((id) => UF.player(id).pos === 'WR'));
const split2 = U.teamSplit(UF, 'ATL', UF.weeks, 'all');
const splitRz = U.teamSplit(UF, 'ATL', UF.weeks, 'rz');
ok('team split: shares add to 1', near(split2.reduce((a, o) => a + o.share, 0), 1, 1e-9) && near(splitRz.reduce((a, o) => a + o.share, 0), 1, 1e-9));
ok('team split: Bijan leads Atlanta\'s red-zone work', splitRz[0].id === BIJAN, splitRz[0].name);
ok('team split: his red-zone count is his rows summed', splitRz[0].v === UF.player(BIJAN).weeks.filter((r) => r.team === 'ATL').reduce((a, r) => a + r.rzc + r.rzt, 0));

// The sample league's made-up file agrees with the sample lines it was built on.
const sampleP = [
  { id: 11, name: 'A', pos: 'WR', team: 'DAL', w: { 1: { u: { car: 0, ruYd: 0, tgt: 9, rec: 6, reYd: 80 } }, 2: { u: null } } },
  { id: 12, name: 'B', pos: 'RB', team: 'DAL', w: { 1: { u: { car: 18, ruYd: 90, tgt: 3, rec: 2, reYd: 11 } }, 2: { u: { car: 12, ruYd: 40, tgt: 1, rec: 1, reYd: 5 } } } },
];
const DU = U.demoUsageDoc(sampleP, [1, 2]);
ok('sample file: a week not played has no row', DU.week(11, 2) === null && DU.week(11, 1) !== null);
ok('sample file: same targets, carries, yards as the lines', DU.week(11, 1).tgt === 9 && DU.week(12, 1).car === 18 && DU.week(12, 1).ry === 90 && DU.week(11, 1).rey === 80);
ok('sample file: shares are fractions', [DU.week(11, 1), DU.week(12, 1), DU.week(12, 2)].every((r) => r.sp > 0 && r.sp <= 1 && r.ts >= 0 && r.ts <= 1));

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
