// THE PLAYER MENU, the arithmetic (Tim, 2026-12-01: "if you click on a specific
// player, open that player up in some new menu that shows details on that
// player ... past proj and whatnot, scoring, maybe a visual bell graph that
// shows a virtical line of where they are in relatoin to the rest of the
// league in various different categories"). Pure: js/player-detail-page.js
// draws it. No number the site already has is worked out here; Value, averages
// and projections are handed in by the page from their own functions.

import { stdev, boxStats } from './stats.js';
import { groupOf, printedRow, MIN_GAMES } from './proj-accuracy.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** As printed: one decimal, never -0. Everything is ranked on what is printed. */
export const round1 = (v) => (isNum(v) ? Math.round(v * 10) / 10 + 0 : null);

/** Fewer men than this: dots, no bars and no curve. */
export const CURVE_MIN = 8;
/** Fewer games than this: no spread is said (js/proj-accuracy.js uses the same five). */
export const GAMES_MIN = MIN_GAMES;

/**
 * Where one value sits in its group (itself included). Equal printed values
 * share the better rank; the percentile is the share of the OTHERS they are
 * ahead of, a tie counting half.
 *
 * @returns {{rank:number, n:number, tied:number, pct:number|null}|null}
 */
export function placeOf(values, own, lowerBetter = false) {
  const v = round1(own);
  if (v === null) return null;
  const all = values.map(round1).filter((x) => x !== null);
  const better = all.filter((x) => (lowerBetter ? x < v : x > v)).length;
  const same = all.filter((x) => x === v).length;
  if (!same) return null;
  const n = all.length;
  const worse = n - better - same;
  return { rank: better + 1, n, tied: same - 1, pct: n > 1 ? (100 * (worse + (same - 1) / 2)) / (n - 1) : null };
}

/** The group's mean and SD (sample), off the printed values. */
export function momentsOf(values) {
  const all = values.map(round1).filter((x) => x !== null);
  if (!all.length) return { n: 0, mean: null, sd: null };
  return { n: all.length, mean: all.reduce((a, b) => a + b, 0) / all.length, sd: stdev(all) };
}

/** The normal density. */
export const normalAt = (x, mean, sd) =>
  Math.exp(-((x - mean) ** 2) / (2 * sd * sd)) / (sd * Math.sqrt(2 * Math.PI));

/**
 * The real values in equal bars, and the normal curve over them in the same
 * units (how many men a bar of that width would hold). `curve` null when there
 * are too few men, or they are all the same.
 */
export function distribution(values) {
  const all = values.map(round1).filter((x) => x !== null).sort((a, b) => a - b);
  const { n, mean, sd } = momentsOf(all);
  if (!n) return null;
  if (n < CURVE_MIN || !sd) {
    const pad = Math.max(1, (all[n - 1] - all[0]) * 0.1);
    return { n, mean, sd, lo: all[0] - pad, hi: all[n - 1] + pad, bars: null, curve: null, dots: all };
  }
  // Freedman-Diaconis is jumpy on small groups: a round width near a third of an SD.
  const raw = Math.max(sd / 3, (all[n - 1] - all[0]) / 40);
  const p10 = 10 ** Math.floor(Math.log10(raw));
  const width = Math.max(0.1, [1, 2, 5, 10].map((k) => k * p10).find((w) => w >= raw - 1e-12));
  const at = (v) => Math.floor(v / width + 1e-9);
  const first = Math.min(at(all[0]), at(mean - 3 * sd));
  const last = Math.max(at(all[n - 1]), at(mean + 3 * sd));
  const bars = [];
  for (let i = first; i <= last; i++) bars.push({ from: i * width, to: (i + 1) * width, n: 0 });
  for (const v of all) bars[at(v) - first].n += 1;
  const lo = bars[0].from;
  const hi = bars[bars.length - 1].to;
  const curve = [];
  for (let i = 0; i <= 80; i++) {
    const x = lo + ((hi - lo) * i) / 80;
    curve.push({ x, y: normalAt(x, mean, sd) * n * width });
  }
  return { n, mean, sd, lo, hi, width, bars, curve, dots: null };
}

/**
 * One finished week, as the menu says it.
 * @param {{proj, act, played, bye, status}|null} g null = not read
 *   `none` true: ESPN was asked and has no line for that week.
 */
export function weekOf(g) {
  if (!g) return { kind: 'unread', proj: null, act: null, diff: null };
  const proj = round1(g.proj);
  const act = round1(g.act);
  const played = g.played ?? null;
  if (g.bye && (played === false || !act) && !(proj > 0)) return { kind: 'bye', proj: null, act: null, diff: null };
  if (act === null) {
    // A projection of 0 is ESPN saying they will not play: said in words, not as a 0.
    return { kind: g.none ? 'out' : 'noscore', proj: proj > 0 || proj < 0 ? proj : null, act: null, diff: null };
  }
  if (act === 0 && (played === false || (played === null && !proj))) {
    return { kind: 'out', proj: proj ? proj : null, act: null, diff: null };
  }
  const { group } = groupOf({ projected: g.proj, actual: g.act, played });
  const shown = proj === null || proj === 0 ? null : proj;
  return {
    kind: 'game',
    proj: shown,
    act,
    // A printed difference is the two printed ends.
    diff: group === 'game' && shown !== null ? round1(act - shown) : null,
    miss: group === 'game',
    // Unrounded, for the averages: rounding each week first would move them.
    raw: { proj: g.proj, act: g.act },
  };
}

/** A season of `weekOf` rows ({week, ...}) in the figures the Scoring switch prints. */
export function scoringOf(rows) {
  const games = rows.filter((r) => r.kind === 'game');
  const scores = games.map((r) => r.raw.act);
  const known = rows.every((r) => r.kind !== 'unread' && r.kind !== 'noscore');
  const top = (sign) => games.reduce((b, r) => (!b || sign * r.raw.act > sign * b.raw.act ? r : b), null);
  const missed = games.filter((r) => r.miss);
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const acc = printedRow({
    n: missed.length,
    proj: missed.length ? sum(missed.map((r) => r.raw.proj)) / missed.length : null,
    act: missed.length ? sum(missed.map((r) => r.raw.act)) / missed.length : null,
    size: 0,
    beat: missed.filter((r) => r.raw.act - r.raw.proj > 1e-9).length,
  });
  return {
    n: games.length,
    known,
    total: known && games.length ? round1(sum(scores)) : null,
    best: top(1),
    worst: top(-1),
    swing: games.length >= GAMES_MIN ? round1(stdev(scores)) : null,
    box: boxStats(scores, GAMES_MIN),
    beat: missed.filter((r) => r.raw.act - r.raw.proj > 1e-9).length,
    missed: missed.length,
    vsProj: missed.length >= GAMES_MIN ? acc.miss : null,
    proj: acc.proj,
    act: acc.act,
  };
}

/** The touchdowns held for a man's games: null when none of them says. */
export function touchdownsIn(lines) {
  const held = lines.filter((l) => l && isNum(l.td));
  if (!held.length) return null;
  return { td: held.reduce((a, l) => a + l.td, 0), games: held.length };
}
