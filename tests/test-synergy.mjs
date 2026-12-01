// Synergy (Players page): Together, Random, Synergy and the Backup line —
// js/synergy.js. docs/synergy-plan.md's hand examples; every figure is worked
// by hand below.
//
//   node test-synergy.mjs

import { readFileSync } from 'node:fs';
import { moduleUrl, REPO } from './repo.mjs';

const { runOf, pair, gainOver, backup, byTogether, MIN_WEEKS, BACKUP_POS, weeksFor, pastFor, standIn } = await import(moduleUrl('js/synergy.js'));

let pass = 0;
let fail = 0;
function is(got, want, msg) {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) pass++;
  else { fail++; console.log(`FAIL: ${msg}\n   got ${a}, wanted ${b}`); }
}

const FILL = 6;
const run = (xs, bye = null, fill = FILL) => runOf((w) => xs[w - 1], xs.map((_, i) => i + 1), bye, fill);
const fig = (p) => p && [p.together, p.random, p.synergy];
const P = (a, b) => fig(pair(run(a), run(b)));

// ---- the plan's hand examples
is(P([20, 10, 20, 10], [10, 20, 10, 20]), [20, 17.5, 2.5], 'alternating pair: 20, 17.5, +2.5');
is(P([20, 10, 20, 10], [20, 10, 20, 10]), [15, 17.5, -2.5], 'the same weeks: 15, 17.5, -2.5');
// A flat player: 12 against 20, 10, 8, 14 -> (20 + 12 + 12 + 14) / 4 = 14.5 both ways.
is(P([12, 12, 12, 12], [20, 10, 8, 14]), [14.5, 14.5, 0], 'a flat player has no Synergy');
is(P([12, 12, 12], [12, 12, 12]), [12, 12, 0], 'two flat players: 0');
// Always better: (20+22+21)/3 = 21 either way.
is(P([20, 22, 21], [5, 9, 7]), [21, 21, 0], 'one always better: 0');
// Three weeks, by hand: A 18 9 12, B 8 15 11. Together (18+15+12)/3 = 15.
// Random: 18+18+18 + 9+15+11 + 12+15+12 = 128 / 9 = 14.22 -> 14.2; 15 − 14.2 = 0.8
is(P([18, 9, 12], [8, 15, 11]), [15, 14.2, 0.8], 'three weeks by hand');

// ---- symmetry, on real-looking rows (public league D/ST and QB, 2026 weeks 13–17)
const REAL = [[7.0, 3.5, 5.7, 6.1, 6.7], [3.3, 6.9, 7.7, 3.2, 3.3], [4.9, 4.0, 5.4, 9.1, 7.7], [7.5, 5.6, 6.8, 3.5, 2.5], [22.8, 18.0, 21.1, 16.1, 15.1]];
for (const a of REAL) for (const b of REAL) is(P(a, b), P(b, a), `symmetric: ${a} / ${b}`);
// Bengals + Giants: (7.0+6.9+7.7+6.1+6.7)/5 = 34.4/5 = 6.88 -> 6.9
is(P(REAL[0], REAL[1])[0], 6.9, 'Bengals + Giants Together 6.9');

// ---- rounded first, then subtracted: Together 10.45 -> 10.5, Random 10.35 or so
{
  const p = pair(run([10, 10.9]), run([9, 5]));
  // Together (10+10.9)/2 = 10.45 -> 10.5; Random the same 10.45 -> 10.5
  is(fig(p), [10.5, 10.5, 0], 'half up');
  for (const a of REAL) for (const b of REAL) {
    const q = pair(run(a), run(b));
    is(q.synergy, Math.round((q.together - q.random) * 10) / 10 + 0, 'the printed difference is the printed ends subtracted');
  }
  // Raw +0.0375, but 6.0 (5.9625... ) style splits must follow the print: 12.06 -> 12.1, 12.04 -> 12.0.
  const r = pair(run([12.2, 11.9, 12.0]), run([11.8, 12.1, 11.9]));
  // Together (12.2+12.1+12.0)/3 = 12.1; Random (12.2*3 + 11.9+12.1+11.9 + 12.0+12.1+12.0)/9 = 108.6/9 = 12.0667 -> 12.1
  is(fig(r), [12.1, 12.1, 0], 'raw +0.03 prints as 0.0, like its two ends');
}

// ---- byes and zeros are the waiver line
is(run([10, 0, 12]).map((r) => r.used), [10, FILL, 12], 'a 0 is the line');
is(run([10, 4, 12]).map((r) => r.used), [10, 4, 12], 'a low real projection is kept');
is(run([10, 7.7, 12], 2).map((r) => [r.used, r.filled, r.bye]), [[10, false, false], [FILL, true, true], [12, false, false]], 'a D/ST projected in its bye');
is(run([10, null, 12], 2).map((r) => r.used), [10, FILL, 12], 'no number in the bye week is still the bye');
// Bye covered: A 10 [bye 6] 10 with B 10 10 10 -> flat, 0. With B dipping in another week:
const covered = pair(run([10, 0, 10, 10], 2), run([10, 10, 0, 10], 3));
const shared = pair(run([10, 0, 10, 10], 2), run([10, 0, 10, 10], 2));
// covered: 10 every week = 10; shared: (10+6+10+10)/4 = 9. Random both: (15 pairs of 10 + one of 6)/16 = 9.75 -> 9.8
is(fig(covered), [10, 9.8, 0.2], 'a covered bye raises it');
is(fig(shared), [9, 9.8, -0.8], 'a shared bye lowers it');

// ---- unknown is never 0
is(runOf((w) => (w === 2 ? undefined : 10), [1, 2, 3], null, FILL), null, 'an unread week: unknown');
is(runOf((w) => (w === 2 ? null : 10), [1, 2, 3], null, FILL), null, 'no number: unknown');
is(runOf((w) => (w === 2 ? undefined : 10), [1, 2, 3], 2, FILL), null, 'an unread bye week is still unread');
is(run([10, 11], null, null), null, 'no line: no figure');
is(pair(null, run([1, 2])), null, 'an unknown run has no pair');
is(MIN_WEEKS, 2, 'two weeks at least');
is(pair(run([10]), run([12])), null, 'one week has no Synergy');
is(pair(run([10, 12]), run([10, 12, 14])), null, 'two different runs of weeks are not compared');
is(pair(run([10, 12]), runOf((w) => w, [2, 3], null, FILL)), null, 'nor the same count of other weeks');

// ---- over the better one alone, and the order
is(gainOver(run([20, 10, 20, 10]), run([10, 20, 10, 20])), 5, 'Together 20 over 15 alone');
is(gainOver(run([12, 12]), run([8, 8])), 0, 'nothing over the better one');
{
  const rows = [P([20, 20], [1, 1]), P([20, 10], [10, 20]), P([12, 8], [8, 12])]
    .map(([together, random, synergy]) => ({ together, random, synergy, raw: { together } }));
  is(rows.slice().sort(byTogether).map((r) => [r.together, r.synergy]), [[20, 2.5], [20, 0], [12, 1]], 'Together first, then Synergy');
}

// ---- the backup: weeks 1-8, bye 5. The starter is out in 3 and 4.
const TEAM = 12;
const line = (played, actual, proj = 12, team = TEAM) => ({ played, actual, proj, team });
const S = [line(true, 20), line(true, 16), line(false, 0, 0), line(false, 0, 0), line(false, 0, 0), line(true, 18), line(null, 0), line(true, 14)];
const B = [line(true, 4, 4), line(true, 6, 4), line(true, 15, 10), line(true, 18, 10), line(false, 0, 0), line(true, 2, 4), line(true, 30, 4), line(false, 0, 4)];
const WEEKS = [1, 2, 3, 4, 5, 6, 7, 8];
const bk = (a, b, bye = 5) => backup({ weeks: WEEKS.slice(0, a.length), a: (w) => a[w - 1], b: (w) => b[w - 1], bye });
// without: (15 + 18) / 2 = 16.5; both played: weeks 1, 2, 6 = (4 + 6 + 2) / 3 = 4
is(bk(S, B), { starter: 'a', without: 16.5, n: 2, withBoth: 4, nBoth: 3 }, 'without the starter 16.5 (2), with 4.0 (3)');
is(bk(B, S), { starter: 'b', without: 16.5, n: 2, withBoth: 4, nBoth: 3 }, 'the same pair the other way round');
{
  const B5 = B.slice();
  B5[4] = line(true, 40, 4);   // a line on the bye (a read can carry anything): not a missed week
  is(bk(S, B5).n, 2, 'a bye is not a missed week');
  is(bk(S, B5, null).n, 3, '(with the bye unknown it is a week they did not play)');
}
is(bk(S.map((l) => (l.played ? l : line(null, 0))), B), null, 'played unknown (an older copy): no figure, never "missed"');
is(bk(S.map((l) => (l.played === false ? null : l)), B), null, 'no line held: no figure');
is(bk(S.map(() => line(true, 20)), B), null, 'a starter who missed nothing: no figure');
is(bk(S, B.map((l, i) => (i === 2 || i === 3 ? line(false, 0, 4) : l))), null, 'a backup who did not play then: no figure');
{
  const zero = B.slice();
  zero[3] = line(true, 0, 10);  // played and scored nothing: a real 0 -> (15 + 0) / 2
  is([bk(S, zero).without, bk(S, zero).n], [7.5, 2], 'a real 0 counts');
}
// Never together: the starter in weeks 1-2, the backup in 3-4.
is(bk([1, 2, 3, 4].map((w) => line(w < 3, w < 3 ? 15 : 0)), [1, 2, 3, 4].map((w) => line(w >= 3, w >= 3 ? 10 : 0, 8))),
  null, 'never both played: nothing says who the starter is');

// ---- pairs that are not one (each was drawn on the live site, 2026-12-01)
// [scored, projected, team]; '-' = did not play, null = no line. Scores and teams are ESPN's on public
// league 1241838; the projections are round ones near ESPN's (Walker and Johnson: ESPN's own).
const weeksOf = (team, ...ws) => ws.map((x) => (x === null ? null : x === '-' ? line(false, 0, 0, team) : line(true, x[0], x[1], x[2] ?? team)));
{
  // One good game is not a starter (Pierce, week 6) and the man who started is not raised by his absence.
  const barkley = weeksOf(21, [8.5, 14], [2.5, 14], [8.5, 13], [1.5, 13], '-', '-', [14.1, 13], [11.9, 13], [8.2, 13], null, [13.5, 13], [0.7, 12]);
  const pierce = weeksOf(21, null, null, null, null, [2.2, 5], [13.0, 8], [11.3, 3], '-', '-', null, '-', '-');
  const weeks = [...Array(12).keys()].map((i) => i + 1);
  is(backup({ weeks, a: (w) => barkley[w - 1], b: (w) => pierce[w - 1], bye: 10 }), null, 'a starter of one game: no line');
}
{
  // Brissett: team 22 to week 8, team 33 since; Jackson 33 all year, out 5-7 and 9-12.
  const brissett = weeksOf(33, ...[16.5, 6.5, 25.6, 10.4, 24.8, 6.9, 16.5, 3.5].map((v) => [v, 14, 22]), null, [11.8, 14], [13.7, 14], [14.4, 14]);
  const jackson = weeksOf(33, [25, 21], [14.8, 21], [20.4, 22], [18.9, 22], '-', '-', '-', [0, 21], '-', '-', '-', '-');
  const weeks = [...Array(12).keys()].map((i) => i + 1);
  is(backup({ weeks, a: (w) => brissett[w - 1], b: (w) => jackson[w - 1] }), null, 'a traded player: weeks on the other team are not weeks with them');
  // The same weeks had they been teammates throughout: 14.7 without (6) against 12.5 with (5): so it is the team that hides it.
  const stayed = brissett.map((l, i) => l && { ...l, team: 33, proj: i < 4 || i === 7 ? 2 : 14 });
  is(backup({ weeks, a: (w) => stayed[w - 1], b: (w) => jackson[w - 1] })?.n, 6, '(teammates all year, it would show)');
}
is(bk(S.map((l, i) => ({ ...l, team: i < 2 ? 30 : TEAM })), B), null, 'one shared week with: the weeks before the move are gone');
is(bk(S.map((l) => ({ ...l, team: null })), B), null, 'the team of a week unknown (an older copy): no line');
is(bk(S.map((l) => ({ ...l, team: undefined })), B.map((l) => ({ ...l, team: undefined }))), null, 'both unknown is not "the same team"');
is(bk(S.map((l) => ({ ...l, proj: null })), B), null, 'no projection held: the role is not known, no line');
// Both play: a pair of quarterbacks, or of co-starters, projected alike.
is(bk(S, B.map((l, i) => (l.played && ![2, 3].includes(i) ? { ...l, proj: 9 } : l))), null, 'both playing: 12 against 9 is not a starter and a backup');
is(bk(S, B.map((l, i) => (l.played && ![2, 3].includes(i) ? { ...l, proj: 8 } : l))).n, 2, '(12 against 8 is: exactly one and a half times)');
is(bk(S.map((l) => (l.played ? { ...l, proj: 11.1 } : l)), B.map((l, i) => (l.played && ![2, 3].includes(i) ? { ...l, proj: 7.4001 } : l))), null, 'the exact ratio: 11.1 against 7.4001 falls');
is(bk(S, B.map((l, i) => (l.played && ![2, 3].includes(i) ? { ...l, proj: 0 } : l))).starter, 'a', 'a backup ESPN projects at 0');
is(bk(S.map((l) => ({ ...l, proj: 0 })), B.map((l) => ({ ...l, proj: 0 }))), null, 'both at 0: nobody is the starter');
// The starter is the larger role even when the backup has scored more a game.
is(bk(S.map((l) => (l.played ? { ...l, actual: 3 } : l)), B)?.starter, 'a', 'the starter is who ESPN projects, not who scored more');
// Too few weeks, on each side.
is(bk(S.map((l, i) => (i === 3 ? line(true, 15) : l)), B), null, 'one week without: no line');
is(bk(S, B.map((l, i) => (i === 1 || i === 5 ? line(false, 0, 4) : l))), null, 'one week with: no line');
// Not raised: the starter's absence has to lift the other.
is(bk(S, B.map((l, i) => (i === 2 || i === 3 ? { ...l, actual: 3 } : l))), null, 'scored less without: no line');
is(bk(S, B.map((l, i) => (i === 2 || i === 3 ? { ...l, actual: 4.04 } : l))), null, 'the same on the printed figures: no line');
is(bk(S, B.map((l, i) => (i === 2 || i === 3 ? { ...l, proj: 4 } : l))), null, 'ESPN did not project them higher: no line');
is(BACKUP_POS, ['QB', 'RB', 'TE'], 'not WR (several play at once), K or D/ST');
{
  // Emmett Johnson behind Kenneth Walker III, weeks 1-12 as ESPN had them (bye 5):
  // without 32.1, 22.3, 17.6 = 24.0; with 7.8 4.5 1.7 1.5 3.4 2.7 22.8 9.4 = 53.8 / 8 = 6.7
  const walker = weeksOf(12, [32.6, 13.3], [20.8, 16.4], [20.3, 19.3], [30.4, 18.9], null, [26.9, 21.9], [7.7, 17.7], [10.4, 18.4], [34.3, 21.5], '-', '-', '-');
  const johnson = weeksOf(12, [7.8, 2.6], [4.5, 5.8], [1.7, 5.4], [1.5, 4.6], null, [3.4, 4.7], [2.7, 4.5], [22.8, 4.1], [9.4, 6.3], [32.1, 16.7], [22.3, 18.9], [17.6, 16.3]);
  const weeks = [...Array(12).keys()].map((i) => i + 1);
  is(backup({ weeks, a: (w) => johnson[w - 1], b: (w) => walker[w - 1], bye: 5 }),
    { starter: 'b', without: 24, n: 3, withBoth: 6.7, nBoth: 8 }, 'Johnson without Walker 24.0 (3), with 6.7 (8)');
}
// The team is read off that week's own line, never off the man.
{
  const { gameTeamField, parseFreeAgent } = await import(moduleUrl('js/espn.js'));
  const act = (o) => ({ statSourceId: 0, statSplitTypeId: 1, scoringPeriodId: 3, appliedTotal: 5, stats: { 210: 1 }, ...o });
  const fa = (stats) => parseFreeAgent({ player: { id: 1, defaultPositionId: 1, proTeamId: 33, stats } }, 3);
  is([fa([act({ proTeamId: 22 })]).gameTeam, fa([act({ proTeamId: 22 })]).proTeamId], [22, 33], 'a wire line: the team that week, and today\'s');
  is(['gameTeam' in fa([act({ proTeamId: 0 })]), 'gameTeam' in fa([])], [false, false], 'absent when the line does not say, or there is none');
  is(gameTeamField({ statSourceId: 1, proTeamId: 22 }), {}, 'a projection line says nothing');
  const src = readFileSync(`${REPO}/js/season.js`, 'utf8');
  is(/espn\.gameTeamField\(weekActual\)/.test(src), true, 'and the rosters read keeps it');
}

// ---- the box asks ESPN for nothing
{
  const src = readFileSync(`${REPO}/js/synergy-page.js`, 'utf8');
  is(/fetch|season\.js|espn\.js/i.test(src.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), false, 'js/synergy-page.js makes no read');
}

// ---- WHICH WEEKS (Tim, 2026-12-01): Regular, Playoffs, All season. docs/synergy-plan.md's ground
// truth, through the real box: ESPN's own weeks on 1241838 (14 regular, playoffs 15–17, 12 finished).
{
  const { bootDom } = await import('./cap-harness.mjs');
  const html = readFileSync(`${REPO}/waivers.html`, 'utf8');
  const { document } = bootDom({ html });
  const { draw } = await import(moduleUrl('js/synergy-page.js'));
  const $ = (id) => document.getElementById(id);
  const D = [16.83950007, 19.79421746, 0, 0, 20.49637898, 19.94028509, 0, 22.80336272, 19.81102593, 17.67019536, 19.56187622, 21.93917275, 22.76245735, 17.98368569, 21.05638738, 16.03604573, 15.1057387];
  const DS = [17.66, 14.74, 0, 0, 32.26, 21, null, 14.98, 14.56, 20.76, 17.06, 7.1];
  const G = [15.78437663, 17.0130448, 16.61992624, 17.30625869, 19.40997557, 0, 18.48000875, 16.09276594, 19.41132402, 17.28817744, 14.77321515, 17.02026689, 18.67485899, 21.3889957, 15.61238087, 16.97118183, 16.92577154];
  const GS = [16.44, 29.78, 19.36, 20.48, 28.94, null, 18.02, 9.04, 5.3, 20.42, 20.36, 15.82];
  const ALL = Array.from({ length: 17 }, (_, i) => i + 1);
  /** @param o { done: weeks finished, under, score(men's actuals), drop: {id:[weeks with no projection kept]}, gt: {id:{week:team}} } */
  const world = (o = {}) => {
    const done = ALL.slice(0, o.done ?? 12);
    const men = [
      { playerId: 1, name: 'Jayden Daniels', position: 'QB', proTeamId: 28, xs: D, act: DS },
      { playerId: 2, name: 'Jared Goff', position: 'QB', proTeamId: 8, xs: G, act: GS },
      ...(o.extra || []),
    ];
    const past = (p, w) => {
      if (!done.includes(w)) return 'wait';
      if ((o.unread || []).includes(w)) return 'wait';
      const act = o.score ? o.score(p, w) : p.act[w - 1] ?? null;
      const gone = o.drop && (o.drop[p.playerId] || []).includes(w);
      return { projected: o.score ? act : p.xs[w - 1], actual: act, pre: gone ? null : p.xs[w - 1], played: act !== null,
        gameTeam: (o.gt && o.gt[p.playerId] && o.gt[p.playerId][w]) ?? (act === null ? null : p.proTeamId) };
    };
    const squad = o.noSquads ? [] : [{ id: 7, name: 'Mine', players: [men[0]] }];
    return {
      weeks: ALL, isPlayoff: (w) => w > 14, team: 7, underWay: (w) => w === o.under,
      proj: (p, wire, w) => p.xs[w - 1], past, back: o.back || (() => undefined), refresh: async () => {}, ask: null, load: () => {},
      state: {
        token: {}, currentWeek: Math.min(done.length + 1, 18), playedWeeks: done, byes: { 28: 7, 8: 6, 9: 8 }, failedWeeks: new Set(), failedRosterWeeks: new Set(),
        pool: new Map(men.slice(o.noSquads ? 0 : 1).map((m) => [m.playerId, m])),
        rosterWeeks: new Map(ALL.map((w) => [w, squad])), weekData: new Map(ALL.map((w) => [w, new Map()])),
        value: { base: o.base === null ? null : o.base },
      },
    };
  };
  const base = (await import(moduleUrl('js/value.js')));
  const LINES = { v: base.BASE_VERSION, lines: { QB: { waiver: 16.86, starter: 18.5 } } };
  is(base.fillOf(LINES, 'QB'), 16.86, 'the waiver line as the page holds it');
  const choose = (m) => [...$('synWeeks').querySelectorAll('button')].find((b) => b.dataset.weeks === m).dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
  const cells = () => [...$('synTable').querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].slice(0, 3).map((td) => td.textContent.trim()));
  const show = (o, m) => { draw(world({ base: LINES, ...o })); choose(m); return cells().filter((r) => r[0].startsWith('Jared Goff'))[0] || null; };
  const key = () => $('synKey').textContent;

  is(show({}, 'regular'), ['Jared Goff', '22.1', '+0.7'], 'Regular, weeks 13–14: by hand');
  is(key(), 'Weeks 13–14', 'and says which weeks');
  is(show({}, 'playoffs'), ['Jared Goff', '18.3', '+0.2'], 'Playoffs, weeks 15–17: by hand');
  is(show({}, 'all'), ['Jared Goff', '19.4', '−0.1'], 'All season, weeks 1–17, the past as projected: by hand');
  is(key(), 'Weeks 1–17', 'all seventeen');

  // THE SCORE IS NEVER READ: every finished week's score (and "projected", which can stand in for one) at 999.
  for (const m of ['regular', 'playoffs', 'all']) {
    const plain = show({}, m);
    is(show({ score: () => 999 }, m), plain, `${m}: a huge actual score in every finished week changes nothing`);
    is(show({ score: () => 0 }, m), plain, `${m}: nor a 0`);
  }
  // No projection kept for Goff in weeks 2 and 9: left out of both players' weeks, and said. Never 29.78 or 5.3.
  {
    const left = ALL.filter((w) => ![2, 9].includes(w));
    const use = (xs, bye, w) => (w === bye || !(xs[w - 1] > 0) ? 16.86 : xs[w - 1]);
    const A = left.map((w) => use(D, 7, w)); const B = left.map((w) => use(G, 6, w));
    const t = A.reduce((s, a, i) => s + Math.max(a, B[i]), 0) / 15;
    const r = A.reduce((s, a) => s + B.reduce((z, b) => z + Math.max(a, b), 0), 0) / 225;
    const r1 = (x) => Math.round(x * 10) / 10; const d = r1(r1(t) - r1(r));
    is(show({ drop: { 2: [2, 9] } }, 'all'), ['Jared Goff 15 weeks', r1(t).toFixed(1), `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}`], 'a week with no projection kept is left out, and said');
    is(show({ drop: { 2: [2, 9] }, back: (p, w) => ({ pre: p.xs[w - 1], gameTeam: p.proTeamId, played: true, actual: 999 }) }, 'all'),
      ['Jared Goff', '19.4', '−0.1'], 'the line asked for fills it, with its projection');
  }
  // Daniels played weeks 1–12 for team 9, whose bye is week 8: that week is the waiver line (and week 7, projected 0, still is).
  {
    const gt = { 1: Object.fromEntries(ALL.slice(0, 12).map((w) => [w, 9])) };
    show({ gt }, 'all');
    const tr = [...$('synTable').querySelectorAll('tbody tr')][0];
    const t = ALL.reduce((s, w) => s + Math.max([3, 4, 7, 8].includes(w) ? 16.86 : D[w - 1], [6].includes(w) ? 16.86 : G[w - 1]), 0) / 17;
    is(Math.abs(Number(tr.querySelectorAll('td')[1].getAttribute('data-v')) - Math.round(t * 10) / 10) < 1e-9, true, 'a finished week\'s bye is that week\'s team');
    const same = runOf((w) => G[w - 1], ALL, (w) => (w === 2 ? 2 : 6), 16.86);
    is(same.map((x) => x.bye).indexOf(true) + 1, 2, 'a bye that is not the same every week');
  }
  // A week under way is not a week to come, but All season keeps it, as projected.
  is([show({ under: 13 }, 'regular'), key()], [null, 'One week left: needs two.'], 'week 13 under way: one regular week left');
  is(show({ under: 13 }, 'all'), ['Jared Goff', '19.4', '−0.1'], 'and All season is the same seventeen');
  // The regular season over; everything over.
  is([show({ done: 14 }, 'regular'), key()], [null, 'No regular-season weeks left.'], 'Regular once it is over');
  is(show({ done: 14 }, 'playoffs'), ['Jared Goff', '18.3', '+0.2'], 'Playoffs go on');
  is([show({ done: 17 }, 'playoffs'), key()], [null, 'No playoff weeks left.'], 'and end');
  is(show({ done: 17 }, 'all'), ['Jared Goff', '19.4', '−0.1'], 'All season still stands, every week as projected');
  // A finished week not read yet: nothing is drawn off the rest of them.
  is([show({ unread: [5] }, 'all'), key()], [null, 'Reading weeks…'], 'a week on its way: no partial figure');
  // PRESEASON, after the draft: no week finished. Regular is all 14, All season all 17, nothing from a past.
  is(show({ done: 0 }, 'regular') !== null && key(), 'Weeks 1–14', 'preseason: Regular is weeks 1–14');
  is(show({ done: 0 }, 'all'), ['Jared Goff', '19.4', '−0.1'], 'preseason: All season is ESPN\'s seventeen weeks');
  // PRESEASON, nobody drafted: no line can exist, so it is estimated and the box works.
  const flat = (id, v) => ({ playerId: id, name: `Arm ${id}`, position: 'QB', proTeamId: 0, xs: ALL.map(() => v), act: [] });
  const arms = Array.from({ length: 28 }, (_, i) => flat(100 + i, 30 - i));
  {
    draw(world({ done: 0, base: null, noSquads: true, extra: arms }));
    choose('all');
    is(cells().length, 0, 'nobody is yours: nothing is chosen for you');
    $('synPick').value = '1';
    $('synPick').dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    is([cells().length > 10, /Weeks 1–17.*waiver line estimated/.test(key())], [true, true], 'before a draft: the list is there, and the line is said to be an estimate');
  }
  // By hand: 30 arms 30, 29 … 1 in ten teams hold 22: the three best left are 8, 7, 6 = 7. Eight teams hold 18: 12, 11, 10 = 11.
  const down = Array.from({ length: 30 }, (_, i) => 30 - i);
  is([standIn(down, 'QB'), standIn(down, 'QB', 8), standIn([5, 4, 0, null], 'QB'), standIn([], 'QB')], [7, 11, 4.5, null], 'the stand-in line');
  // pure: which weeks, and which past ones the Backup line reads
  const W = { weeks: ALL, isPlayoff: (w) => w > 14, over: (w) => w < 4, underWay: (w) => w === 4, from: 4 };
  is([weeksFor('regular', W), weeksFor('playoffs', W), weeksFor('all', W).length], [[5, 6, 7, 8, 9, 10, 11, 12, 13, 14], [15, 16, 17], 17], 'the weeks of each choice');
  is(['regular', 'playoffs', 'all'].map((m) => pastFor(m, [13, 14, 15, 16], W.isPlayoff)), [[13, 14], [15, 16], [13, 14, 15, 16]], 'the Backup line follows');
  is(runOf((w) => (w === 2 ? null : 10), [1, 2, 3], null, FILL, (w) => w < 3).map((x) => x.used), [10, null, 10], 'a gap is kept as one');
  is(runOf((w) => (w === 3 ? null : 10), [1, 2, 3], null, FILL, (w) => w < 3), null, 'a week to come without a number still has no figure');
  is(runOf((w) => (w === 2 ? undefined : 10), [1, 2, 3], null, FILL, (w) => w < 3), null, 'nor a finished one not read');

  // ---- the draft room: the same box, fed by js/synergy-draft.js, with no league (byes only)
  {
    const room = bootDom({ html: readFileSync(`${REPO}/draft.html`, 'utf8') }).document;
    const { drawRoom } = await import(moduleUrl('js/synergy-draft.js'));
    const el = (id) => room.getElementById(id);
    const p = (id, name, pos, proj, bye) => ({ id, name, pos, team: 'X', bye, proj });
    const players = [p(1, 'Mine One', 'QB', 340, 7), p(2, 'Mine Two', 'TE', 170, 5),
      p(3, 'Same Bye', 'QB', 323, 7), p(4, 'Other Bye', 'QB', 323, 6), p(5, 'End One', 'TE', 153, 9), p(6, 'Back', 'RB', 200, 9),
      ...Array.from({ length: 30 }, (_, i) => p(50 + i, `Deep ${i}`, 'QB', 238 - i, 11)), ...Array.from({ length: 25 }, (_, i) => p(90 + i, `Tight ${i}`, 'TE', 102 - i, 11))];
    const at = (mine, taken = []) => drawRoom({ players, mine, available: players.filter((x) => !mine.includes(x.id) && !taken.includes(x.id)), teams: 10, live: false, league: null, weeksOf: null });
    const rows = () => [...el('synTable').querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()));
    at([]);
    is(el('synPanel').hidden, true, 'no pick yet: hidden');
    at([1, 2]);
    is(el('synPanel').hidden, false, 'a pick: there');
    const got = rows();
    is([got.find((r) => r[0] === 'Other Bye')?.[3], got.find((r) => r[0] === 'End One')?.[3]], ['M. One', 'M. Two'], 'every available player with the pick they fit');
    is([got.some((r) => r[0] === 'Back'), got.some((r) => r[0].startsWith('Mine'))], [false, false], 'no position of yours, and none of your own');
    const s = (n) => Number(got.find((r) => r[0] === n)[2].replace('−', '-'));
    is(s('Other Bye') > s('Same Bye'), true, 'another bye fits better than the same one');
    const syn = got.map((r) => Number(r[2].replace('−', '-')));
    is(syn.every((v, i) => !i || v <= syn[i - 1]), true, 'best Synergy first');
    is(/Weeks 1–17, byes only/.test(el('synKey').textContent), true, 'all season, and said to be byes only');
    // Other Bye by hand: 20 and 19 a week; the line is the three best left after 22 of 33 QBs: Deep 18–20 = 220, 219, 218 / 17 = 12.88.
    // Together (16 × 20 + 19) / 17 = 19.94 -> 19.9; Random (16 × 20 × 17 + 16 × 19 + 12.88) / 289 = 19.92 -> 19.9; Synergy 0.0
    is(got.find((r) => r[0] === 'Other Bye').slice(1, 3), ['19.9', '0.0'], 'by hand');
    at([1, 2], [4]);
    is(rows().some((r) => r[0] === 'Other Bye'), false, 'taken: gone from the list');
    // Same Bye: (16 × 20 + 12.88) / 17 = 19.58 -> 19.6, and the line stays that of the whole pool when the rest are gone.
    at([1], players.filter((x) => x.name.startsWith('Deep')).map((x) => x.id));
    is(rows().find((r) => r[0] === 'Same Bye')[1], '19.6', 'the line does not move as players go');
    at([1]);
    is(rows().every((r) => r[3] === 'M. One'), true, 'one pick');

    // WITHIN REACH: the first 40 of the board, and at a position of yours ten at least.
    {
      const wide = [p(1, 'Mine One', 'QB', 340, 7), p(2, 'Mine Two', 'TE', 170, 5),
        ...Array.from({ length: 12 }, (_, i) => p(200 + i, `Arm ${i}`, 'QB', 323 - i, 7)),
        ...Array.from({ length: 60 }, (_, i) => p(300 + i, `Runner ${i}`, 'RB', 250 - i, 9)),
        ...Array.from({ length: 12 }, (_, i) => p(400 + i, `End ${i}`, 'TE', 150 - i, 5)),
        p(500, 'Late Gem', 'QB', 340, 6)];
      const go = (mine, taken = []) => drawRoom({ players: wide, mine, available: wide.filter((x) => !mine.includes(x.id) && !taken.includes(x.id)), teams: 10, live: false, league: null, weeksOf: null });
      const names = () => rows().map((r) => r[0]);
      go([1, 2]);
      is(names().includes('Late Gem'), false, 'the bottom of the board is not listed, however well he fits');
      is([names().filter((n) => n.startsWith('Arm')).length, names().filter((n) => n.startsWith('End')).length], [12, 10], 'the men of the first 40, or ten at a position of yours');
      is(/10 of 22/.test(el('synKey').textContent), true, 'and "10 of N" counts them');
      go([1, 2], [400, 401, ...wide.slice(2, 4).map((x) => x.id)]);
      is([names().includes('End 11'), names().includes('Late Gem')], [true, false], 'picks made: the next ones come into reach');
      go([1, 2], wide.filter((x) => x.name.startsWith('Runner') || (x.name.startsWith('Arm') && x.id < 203)).map((x) => x.id));
      is(names()[0], 'Late Gem', 'in reach: listed, and first');
    }

    // THE LOAD: nothing before a pick; then one request a position, all its weeks, one at a time, never inside the render.
    {
      const was = globalThis.fetch;
      const asked = []; let open = 0; let most = 0; let silent = false;
      globalThis.fetch = async (url, o = {}) => {
        const filter = JSON.parse((o.headers && (o.headers['x-fantasy-filter'] || o.headers['X-Fantasy-Filter'])) || 'null');
        asked.push({ url: String(url), filter }); most = Math.max(most, ++open);
        await new Promise((r) => setTimeout(r, 5));
        open--;
        const ids = (filter && filter.players.filterIds.value) || [];
        const body = /kona_player_info/.test(url) ? { players: ids.map((id) => ({ id, player: { id, fullName: 'x', proTeamId: 1, defaultPositionId: 1,
          stats: silent ? [] : ALL.map((w) => ({ seasonId: 2026, statSourceId: 1, statSplitTypeId: 1, scoringPeriodId: w, appliedTotal: w === (id === 600 ? 3 : 4) ? 2 : 20, proTeamId: 0 }))
            .concat({ seasonId: 2025, statSourceId: 1, statSplitTypeId: 1, scoringPeriodId: 1, appliedTotal: 99, proTeamId: 0 }).reverse() } })) }
          : { settings: { proTeams: [], scheduleSettings: {} }, schedule: [], teams: [], members: [], status: {} };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } };
      };
      const real = [p(800, 'Foot', 'K', 150, null), ...Array.from({ length: 12 }, (_, i) => p(600 + i, `Arm ${i}`, 'QB', 340 - i, null)), p(700, 'End', 'TE', 170, 5), ...Array.from({ length: 3 }, (_, i) => p(701 + i, `End ${i}`, 'TE', 160 - i, 5))];
      const go = (mine, n = 1) => drawRoom({ players: real, mine, available: real.filter((x) => !mine.includes(x.id)), teams: 10, live: true,
        league: { leagueId: String(9000 + n), season: 2026 }, weeksOf: () => ({ weeks: ALL, poWeeks: [15, 16, 17], finished: [], currentWeek: 1 }) });
      const pool = () => asked.filter((a) => /kona_player_info/.test(a.url));
      const rest = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 10)); };
      go([]); await rest();
      is(asked.length, 0, 'no pick: nothing is asked');
      go([600]);
      is(asked.length, 0, 'the render itself asks nothing');
      await rest();
      is(pool().length, 1, 'one request for the position, all seventeen weeks');
      is(pool()[0]?.filter.players.filterStatsForCurrentSeasonScoringPeriodId.value.length, 17, 'every week in it');
      go([600]); await rest();
      is(pool().length, 1, 'the next render asks nothing again');
      go([600, 700]); await rest();
      is([pool().length, asked.length < 12, most], [2, true, 1], 'a new position: one more, one at a time');
      // week 1 last year was 99: never read. Arm 0 has his 2 in week 3, everybody else in week 4: Together 20 flat,
      // Random (289 x 20 - 18) / 289 = 19.94 -> 19.9, Synergy +0.1. No bye, so no line.
      is(rows().find((r) => r[0] === 'Arm 1')?.slice(1, 3), ['20.0', '+0.1'], 'the weeks read, by hand');
      silent = true;
      go([600, 700, 800]); await rest();
      const failed = asked.length; (await import(moduleUrl('js/espn.js'))).clearReadCache();
      go([600, 700, 800]); await rest();
      is([failed > 3, asked.length === failed], [true, true], 'a position that cannot be read is not asked for again at every render');
      go([600], 2); await rest();
      is(/byes only/.test(el('synKey').textContent), true, 'ESPN sends no weeks: byes only, and said');
      const n = asked.length;
      go([600], 2); await rest();
      is(asked.length, n, 'and it is not asked again at every render');
      globalThis.fetch = was;
    }
  }
}
console.log(fail ? `\n${fail} of ${pass + fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
