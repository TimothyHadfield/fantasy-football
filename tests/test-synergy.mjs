// Synergy (Players page): Together, Random, Synergy and the Backup line —
// js/synergy.js. docs/synergy-plan.md's hand examples; every figure is worked
// by hand below.
//
//   node test-synergy.mjs

import { readFileSync } from 'node:fs';
import { moduleUrl, REPO } from './repo.mjs';

const { runOf, pair, gainOver, backup, byTogether, MIN_WEEKS } = await import(moduleUrl('js/synergy.js'));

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

// ---- the backup: weeks 1–8, bye 5. The starter is out in 3 and 4.
const line = (played, actual) => ({ played, actual });
const S = [line(true, 20), line(true, 16), line(false, 0), line(false, 0), line(false, 0), line(true, 18), line(null, 0), line(true, 14)];
const B = [line(true, 4), line(true, 6), line(true, 15), line(true, 18), line(false, 0), line(true, 2), line(true, 30), line(false, 0)];
const WEEKS = [1, 2, 3, 4, 5, 6, 7, 8];
const bk = (a, b, bye = 5) => backup({ weeks: WEEKS, a: (w) => a[w - 1], b: (w) => b[w - 1], bye });
// without: (15 + 18) / 2 = 16.5; both played: weeks 1, 2, 6 = (4 + 6 + 2) / 3 = 4
is(bk(S, B), { starter: 'a', without: 16.5, n: 2, withBoth: 4, nBoth: 3 }, 'without the starter 16.5 (2), with 4.0 (3)');
is(bk(B, S), { starter: 'b', without: 16.5, n: 2, withBoth: 4, nBoth: 3 }, 'the same pair the other way round');
{
  const B5 = B.slice();
  B5[4] = line(true, 40);   // a line on the bye (a read can carry anything): not a missed week
  is(bk(S, B5).n, 2, 'a bye is not a missed week');
  is(bk(S, B5, null).n, 3, '(with the bye unknown it is a week they did not play)');
}
is(bk(S.map((l) => (l.played ? l : line(null, 0))), B), null, 'played unknown (an older copy): no figure, never "missed"');
is(bk(S.map((l) => (l.played === false ? null : l)), B), null, 'no line held: no figure');
is(bk(S.map(() => line(true, 20)), B), null, 'a starter who missed nothing: no figure');
is(bk(S, B.map((l, i) => (i === 2 || i === 3 ? line(false, 0) : l))), null, 'a backup who did not play then: no figure');
{
  const zero = B.slice();
  zero[3] = line(true, 0);  // played and scored nothing: a real 0 -> (15 + 0) / 2
  is([bk(S, zero).without, bk(S, zero).n], [7.5, 2], 'a real 0 counts');
}
// Never together: the starter in weeks 1–2, the backup in 3–4.
is(backup({ weeks: [1, 2, 3, 4], a: (w) => line(w < 3, w < 3 ? 15 : 0), b: (w) => line(w >= 3, w >= 3 ? 10 : 0) }),
  { starter: 'a', without: 10, n: 2, withBoth: null, nBoth: 0 }, 'never both played: the one figure alone');

// ---- the box asks ESPN for nothing
{
  const src = readFileSync(`${REPO}/js/synergy-page.js`, 'utf8');
  is(/fetch|season\.js|espn\.js/i.test(src.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), false, 'js/synergy-page.js makes no read');
}

console.log(fail ? `\n${fail} of ${pass + fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
