// SYNERGY: how well two players at one position fit together.
//
// Tim, 2026-12-01: "certain players that are unrelated completely on seperate
// teams, but are the same position and happen to line up with each other really
// well, where their schedule is aligned in such a way where one's easy weeks are
// lined up with the other's hard/bye weeks and vice versa." And: "a player who
// is the backup for another player has a particular relationship where if the
// starter goes down, the backup goes up". docs/synergy-plan.md.
//
// Pure: no DOM, no fetching, no storage (tests/test-synergy.mjs). The page part
// is js/synergy-page.js.
//
//   a week counts as   ESPN's projection; a 0 or a bye = the position's waiver
//                      line (the site's rule, value.js `filledWeek`)
//   Together           the mean over the weeks of the better of the two
//   Random             the same two with their weeks shuffled: the mean over
//                      EVERY pair of weeks (w, v) of max(a(w), b(v)). Exact.
//   Synergy            Together − Random, both rounded first, so the figure
//                      printed is the two printed ends subtracted

import { filledWeek } from './value.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = (x) => Math.round((x + Number.EPSILON) * 10) / 10;
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Fewer weeks than this cannot line up or fail to. */
export const MIN_WEEKS = 2;

/**
 * One player's weeks as they count, or null when any of them is unknown: a week
 * not read (`undefined`) or one ESPN gave no number for is never a 0.
 *
 * @param {(week:number)=>number|null|undefined} proj ESPN's projection
 * @param {number[]} weeks
 * @param {number|null} bye their team's bye week, when known
 * @param {number|null} fill the position's waiver line; null = not known, and
 *   then nobody has a figure
 * @returns {Array<{week:number, proj:number|null, used:number, filled:boolean}>|null}
 */
export function runOf(proj, weeks, bye, fill) {
  if (num(fill) === null) return null;
  const out = [];
  for (const week of weeks || []) {
    const v = proj(week);
    if (v === undefined) return null;
    const used = filledWeek(v, num(bye) !== null && Number(bye) === Number(week), fill);
    if (used === null) return null;
    const isBye = num(bye) !== null && Number(bye) === Number(week);
    out.push({ week, proj: num(v), used, filled: isBye || used !== v, bye: isBye });
  }
  return out;
}

/**
 * Two runs over the same weeks (`runOf`).
 * @returns {{ together, random, synergy, raw:{together,random}, weeks:number }|null}
 */
export function pair(a, b) {
  if (!a || !b || a.length !== b.length || a.length < MIN_WEEKS) return null;
  if (a.some((x, i) => x.week !== b[i].week)) return null;
  const together = mean(a.map((x, i) => Math.max(x.used, b[i].used)));
  let sum = 0;
  for (const x of a) for (const y of b) sum += Math.max(x.used, y.used);
  const random = sum / (a.length * b.length);
  const t = round1(together);
  const r = round1(random);
  return { together: t, random: r, synergy: round1(t - r) + 0, raw: { together, random }, weeks: a.length };
}

/** What a pair makes over the better of the two started every week. */
export function gainOver(a, b) {
  const p = pair(a, b);
  return p ? p.raw.together - Math.max(mean(a.map((x) => x.used)), mean(b.map((x) => x.used))) : null;
}

/** Best Together first; a tie on the printed figure goes to the better Synergy, then the raw figure. */
export function byTogether(x, y) {
  return y.together - x.together || y.synergy - x.synergy || y.raw.together - x.raw.together;
}

/** Where one man has the job. Several WRs play at once: which of them is whose backup cannot be told. */
export const BACKUP_POS = ['QB', 'RB', 'TE'];
/** Weeks needed on each side, without the starter and with. */
export const BACKUP_MIN = 2;
/** The starter's projection over the other's, in weeks both played. */
export const BACKUP_ROLE = 1.5;

/**
 * THE BACKUP: finished weeks only. Facts, never a forecast. The rule, what it
 * was measured against and what it drops: docs/synergy-plan.md.
 *
 * A line is `{ played: true|false|null, actual, proj, team }` or null when no
 * read holds the player that week. A week counts only if both lines name the
 * same NFL team THAT week and both have ESPN's projection from before the game:
 * unknown is never "missed". A bye is nobody's missed week.
 *
 * A pair: (1) in weeks both played, ESPN projected the starter at least
 * BACKUP_ROLE times the other (the role, never who scored more); (2) BACKUP_MIN
 * weeks without and with; (3) without the starter the other both SCORED more
 * (on the figures printed) and was PROJECTED higher.
 *
 * @param {{ weeks:number[], a:(w)=>object|null, b:(w)=>object|null, bye?:number|null }} o
 * @returns {{ starter:'a'|'b', without:number, withBoth:number, n:number, nBoth:number }|null}
 */
export function backup({ weeks, a, b, bye = null }) {
  const on = (l) => l.played === true && num(l.actual) !== null;
  const rows = [];
  for (const w of weeks || []) {
    if (num(bye) !== null && Number(bye) === Number(w)) continue;
    const r = { a: a(w), b: b(w) };
    if (!r.a || !r.b || !(r.a.team > 0) || r.a.team !== r.b.team) continue;
    if (num(r.a.proj) === null || num(r.b.proj) === null) continue;
    rows.push(r);
  }
  const both = rows.filter((r) => on(r.a) && on(r.b));
  if (both.length < BACKUP_MIN) return null;
  const avg = (rs, key, f) => mean(rs.map((r) => r[key][f]));
  const starter = avg(both, 'a', 'proj') >= avg(both, 'b', 'proj') ? 'a' : 'b';
  const other = starter === 'a' ? 'b' : 'a';
  // To the tenth, as every figure a reader could check: a projection's fourth decimal decides nothing.
  const role = round1(avg(both, starter, 'proj'));
  if (!(role > 0) || role + 1e-9 < BACKUP_ROLE * round1(avg(both, other, 'proj'))) return null;
  const out = rows.filter((r) => r[starter].played === false && on(r[other]));
  if (out.length < BACKUP_MIN) return null;
  const without = round1(avg(out, other, 'actual'));
  const withBoth = round1(avg(both, other, 'actual'));
  if (!(without > withBoth) || !(round1(avg(out, other, 'proj')) > round1(avg(both, other, 'proj')))) return null;
  return { starter, without, n: out.length, withBoth, nBoth: both.length };
}
