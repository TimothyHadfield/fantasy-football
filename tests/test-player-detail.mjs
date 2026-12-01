// The player menu's arithmetic (js/player-detail.js), every figure recomputed a
// different way: ranks by sorting, the percentile by counting pairs, the SD by
// the pairwise-difference identity, the curve by integrating it.
//
//   node test-player-detail.mjs

import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO } from './repo.mjs';

const D = await import(pathToFileURL(path.join(REPO, 'js/player-detail.js')));
let pass = 0;
let fail = 0;
const ok = (name, cond, got = '') => {
  if (cond) pass++;
  else { fail++; console.log(`  FAIL ${name} ${got}`); }
};
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

// A real-sized group: 250 men, one decimal, ties and negatives in it.
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const big = Array.from({ length: 250 }, () => Math.round((rnd() + rnd() + rnd() - 0.4) * 80) / 10);
const r1 = (v) => Number(v.toFixed(1));

for (const low of [false, true]) {
  const sorted = [...big].sort((a, b) => (low ? a - b : b - a));
  let bad = 0;
  for (const v of big) {
    const p = D.placeOf(big, v, low);
    const first = sorted.indexOf(v) + 1;
    const ties = sorted.lastIndexOf(v) + 1 - first;
    // Against every OTHER man: 1 ahead, half a tie.
    let score = 0;
    let skipped = false;
    for (const x of big) {
      if (x === v && !skipped) { skipped = true; continue; }
      score += x === v ? 0.5 : (low ? v < x : v > x) ? 1 : 0;
    }
    if (p.rank !== first || p.tied !== ties || p.n !== 250 || !near(p.pct, (100 * score) / 249)) bad++;
  }
  ok(`rank, ties and percentile of all 250 (${low ? 'low' : 'high'} is best)`, bad === 0, bad);
}
const t = D.placeOf([9, 7, 7, 7, 2], 7);
ok('three tied for 2nd of 5, 50th percentile', t.rank === 2 && t.tied === 2 && t.n === 5 && t.pct === 50, JSON.stringify(t));
ok('the best is 100, the worst 0', D.placeOf([3, 2, 1], 3).pct === 100 && D.placeOf([3, 2, 1], 1).pct === 0);
ok('alone: 1st of 1 and no percentile', D.placeOf([4], 4).rank === 1 && D.placeOf([4], 4).pct === null);
ok('two that print alike are tied', D.placeOf([7.04, 6.96, 3], 6.96).rank === 1 && D.placeOf([7.04, 6.96, 3], 6.96).tied === 1);
ok('a missing number is out of the group, never a 0', D.placeOf([5, null, undefined, NaN, 3], 3).n === 2);
ok('no number, no place', D.placeOf([1, 2], null) === null && D.placeOf([1, 2], 9) === null);
ok('never -0', Object.is(D.round1(-0.04), 0));

// Mean by running update; SD by the mean squared difference of every pair.
const m = D.momentsOf(big);
let run = 0;
big.forEach((v, i) => { run += (v - run) / (i + 1); });
let pairs = 0;
for (let i = 0; i < big.length; i++) for (let j = 0; j < i; j++) pairs += (big[i] - big[j]) ** 2;
ok('mean', near(m.mean, run, 1e-8), `${m.mean} ${run}`);
ok('SD', near(m.sd, Math.sqrt(pairs / (250 * 249)), 1e-8), m.sd);
ok('one man has no SD', D.momentsOf([4]).sd === null && D.momentsOf([]).mean === null);

const d = D.distribution(big);
ok('every man is in one bar', d.bars.reduce((a, b) => a + b.n, 0) === 250);
let wrong = 0;
for (const b of d.bars) if (b.n !== big.filter((v) => v > b.from - 1e-6 && v < b.to - 1e-6).length) wrong++;
ok('each bar holds the men in its range', wrong === 0, wrong);
ok('the bars cover the group and three SDs', d.lo <= Math.min(...big) && d.hi >= Math.max(...big) && d.lo <= m.mean - 3 * m.sd + 1e-9 && d.hi >= m.mean + 3 * m.sd - 1e-9);
let area = 0;
for (let i = 1; i < d.curve.length; i++) area += ((d.curve[i].y + d.curve[i - 1].y) / 2) * (d.curve[i].x - d.curve[i - 1].x);
ok('the curve holds as many men as the bars (250 x bar width)', Math.abs(area / d.width - 250) < 1.5, area / d.width);
const peak = d.curve.reduce((a, p) => (p.y > a.y ? p : a));
ok('and peaks at the mean', Math.abs(peak.x - m.mean) <= (d.hi - d.lo) / 80, peak.x);
ok('one SD out is e^-1/2 of the peak', near(D.normalAt(m.mean + m.sd, m.mean, m.sd) / D.normalAt(m.mean, m.mean, m.sd), Math.exp(-0.5)));
ok('7 men: dots, no bars, no curve', D.distribution([1, 2, 3, 4, 5, 6, 7]).bars === null && D.distribution([1, 2, 3, 4, 5, 6, 7]).curve === null && D.distribution([1, 2, 3, 4, 5, 6, 7]).dots.length === 7);
ok('8 men: bars and a curve', D.distribution([1, 2, 3, 4, 5, 6, 7, 8]).bars !== null);
ok('8 men all alike: dots', D.distribution(Array(8).fill(3)).bars === null);
ok('nobody: nothing', D.distribution([null]) === null);

// A week.
const g = (o) => D.weekOf({ proj: 12.34, act: 15.67, played: true, bye: false, ...o });
ok('a game: printed difference is the printed ends', g({}).kind === 'game' && g({}).proj === 12.3 && g({}).act === 15.7 && g({}).diff === 3.4);
ok('12.34 to 15.64 is +3.3 as printed', g({ act: 15.64 }).diff === 3.3);
ok('a bye', g({ proj: 0, act: 0, played: null, bye: true }).kind === 'bye');
ok('a bye with no line', g({ proj: null, act: null, played: null, bye: true }).kind === 'bye');
ok('a D/ST projected in its bye by ESPN, no score, is still no game', g({ proj: 0, act: null, bye: true }).kind === 'bye');
ok('out: no 0 and no difference', (() => { const r = g({ proj: 0, act: 0, played: false }); return r.kind === 'out' && r.act === null && r.proj === null && r.diff === null; })());
ok('ruled out late: the proj stays, no score', (() => { const r = g({ act: 0, played: false }); return r.kind === 'out' && r.proj === 12.3 && r.diff === null; })());
ok('a real 0 is a score', g({ act: 0 }).kind === 'game' && g({ act: 0 }).diff === -12.3);
ok('a 0 nobody can say was played: shown, no difference', g({ act: 0, played: null }).act === 0 && g({ act: 0, played: null }).diff === null);
ok('a negative D/ST score', g({ proj: 5, act: -4 }).diff === -9);
ok('no projection: a score and no difference', g({ proj: null }).act === 15.7 && g({ proj: null }).diff === null);
ok('projected 0 and played anyway: no proj, no difference', g({ proj: 0 }).proj === null && g({ proj: 0 }).diff === null);
ok('not read', D.weekOf(null).kind === 'unread' && D.weekOf(null).act === null);
ok('ESPN has no line: did not play', g({ proj: null, act: null, played: null, none: true }).kind === 'out');

// A season of thirteen weeks.
const acts = [12.12, 0, 22.48, 7.7, 15.66, 9.04, null, 18.3, 3.96, 11.1, 14.02, 0, 20.2];
const prj = [11.5, 12, 13.1, 12.4, 12.2, 12.9, null, 12.6, 12.1, 11.9, 12.04, 0, 12.5];
const rows = acts.map((a, i) => ({ week: i + 1, ...D.weekOf({ proj: prj[i], act: a, played: a === null ? null : i === 1 || i === 11 ? false : true, bye: i === 6 }) }));
const s = D.scoringOf(rows);
const real = acts.filter((a) => a);
ok('ten games: no bye, no week out', s.n === 10 && s.known, s.n);
ok('season points', s.total === r1(real.reduce((a, b) => a + b, 0)), s.total);
ok('best and worst, with their weeks', s.best.week === 3 && s.best.act === 22.5 && s.worst.week === 9 && s.worst.act === 4);
let pp = 0;
for (let i = 0; i < real.length; i++) for (let j = 0; j < i; j++) pp += (real[i] - real[j]) ** 2;
ok('weekly swing', s.swing === r1(Math.sqrt(pp / (real.length * (real.length - 1)))), s.swing);
const ps = prj.filter((_, i) => acts[i]);
const pm = r1(ps.reduce((a, b) => a + b, 0) / 10);
const am = r1(real.reduce((a, b) => a + b, 0) / 10);
ok('score vs proj is the two printed averages subtracted', s.proj === pm && s.act === am && s.vsProj === r1(am - pm), `${s.proj} ${s.act} ${s.vsProj}`);
ok('beat proj', s.missed === 10 && s.beat === real.filter((a, i) => a > ps[i]).length, s.beat);
const four = D.scoringOf(rows.slice(0, 5));
ok('four games: no swing, no score vs proj, no box', four.n === 4 && four.swing === null && four.vsProj === null && four.box === null);
ok('a week not read: no season total', D.scoringOf([...rows, { week: 14, ...D.weekOf(null) }]).total === null);
ok('no games at all (a rookie): no 0s', (() => { const z = D.scoringOf([]); return z.total === null && z.best === null && z.swing === null && z.vsProj === null; })());

ok('touchdowns: the games that say', JSON.stringify(D.touchdownsIn([{ td: 2 }, null, { td: 0 }, {}])) === '{"td":2,"games":2}');
ok('touchdowns: none say', D.touchdownsIn([null, {}]) === null);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
