// ESPN'S PROJECTIONS, measured (docs/december-wave-plan.md, phase F). Pure.
//
// Tim, 2026-11-30: "build all the improvements you genuenily think should be
// built." For every rostered player in every finished week: the score minus what
// ESPN projected BEFORE the game (js/start-avg.js `startWeek`: never the score
// that replaces `projected` once a game is over). A record of what happened: it
// changes no projection anywhere.
//
// WHERE EACH PLAYER-WEEK GOES (`groupOf`), in this order:
//   none     no projection, or one of exactly 0: a bye, or ESPN had already said
//            they would not play. There was no forecast to be wrong about. Chosen
//            on the projection alone, so a player who then scored is left out by
//            the same rule (and counted, `zeroScored`).
//   out      known not to have played (`played` false) and no points
//   unread   projected, and no score held
//   zero     a score of 0 and `played` not known (an older copy): a real 0 or a
//            player who sat out, and nothing says which. Its own group.
//   game     everything else: a miss. A real 0 (`played` true) is one, and so is
//            any score but 0 with `played` not known: they must have played.
//
// THE INTERVAL is by WEEK, not by player-week: one strange Sunday moves a whole
// position at once. The average is the plain average over games; its standard
// error is the week-clustered one (each week's summed deviations, squared, with
// the W/(W-1) correction), and the multiplier is Student's t on W-1 weeks, not
// 1.96. With the same number of games every week this is exactly the t interval
// of the weekly averages. The positions are judged together (`judge`): six looks
// at .05 each would find something by luck in one season in four. All is alone.

import { startWeek } from './start-avg.js';

/** Fewer games than this: a player is in no list. */
export const MIN_GAMES = 5;
export const TOP = 10;
export const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'DST'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round1 = (v) => Math.round(v * 10) / 10 + 0;
const sum = (xs) => xs.reduce((a, v) => a + v, 0);
// Scores and projections are sums of decimals: an equal pair is not a beat.
const SAME = 1e-9;

// Student's t, two-sided 95%, 1 to 30 degrees of freedom.
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
  2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];
/** Past the table, the last entry (a little wide, never a little narrow). */
export const t95 = (df) => (df >= 1 ? T95[Math.min(df, T95.length) - 1] : null);

/** Two-sided p of a Student's t on `df` whole degrees of freedom (the closed series). */
export function tP(t, df) {
  if (!Number.isFinite(t)) return 0;
  const a = Math.atan(Math.abs(t) / Math.sqrt(df));
  const s = Math.sin(a), c = Math.cos(a), c2 = c * c;
  const odd = df % 2 === 1;
  let term = odd ? c : 1;
  let total = odd && df === 1 ? 0 : term;
  for (let k = odd ? 3 : 2; k <= df - 2; k += 2) {
    term *= c2 * ((k - 1) / k);
    total += term;
  }
  return Math.max(0, 1 - (odd ? (2 / Math.PI) * (a + s * total) : s * total));
}

/**
 * Which rows "could be chance", judged TOGETHER (Holm): smallest p first against
 * .05 / rows left, stopping at the first that fails. A row with no interval
 * counts in the family and never passes. Sets `chance` on each.
 */
function judge(rows) {
  const left = rows.filter((r) => r.n).sort((x, y) => x.p - y.p);
  let passing = true;
  left.forEach((r, i) => {
    passing = passing && r.p <= 0.05 / (left.length - i);
    r.chance = !passing;
  });
}

const men = (t) => (t ? t.players || [...(t.starters || []), ...(t.bench || [])] : []);

/** One player-week of a finished week: which group, and its two numbers. */
export function groupOf(p) {
  const { proj, act } = startWeek(p, true);
  if (!isNum(proj) || proj === 0) return { group: 'none', scored: isNum(act) && act !== 0 };
  if (p.played === false && (act === null || act === 0)) return { group: 'out' };
  if (act === null) return { group: 'unread' };
  if (act === 0 && p.played !== true) return { group: 'zero' };
  return { group: 'game', proj, act, miss: act - proj };
}

/**
 * The 95% interval of the average miss, by week.
 * @param {Array<{week:number, miss:number}>} games
 * @returns {{lo:number, hi:number, weeks:number, p:number}|null} null on fewer than two weeks
 */
export function weekInterval(games) {
  const byWeek = new Map();
  const mean = sum(games.map((g) => g.miss)) / games.length;
  for (const g of games) byWeek.set(g.week, (byWeek.get(g.week) || 0) + (g.miss - mean));
  const w = byWeek.size;
  if (w < 2) return null;
  const se = Math.sqrt((w / (w - 1)) * sum([...byWeek.values()].map((e) => e * e))) / games.length;
  const half = t95(w - 1) * se;
  return { lo: mean - half, hi: mean + half, weeks: w, p: mean === 0 ? 1 : tP(mean / se, w - 1) };
}

/** Count, means, share beaten, interval. `chance`, alone: the interval spans 0, or there isn't one. */
function summary(games) {
  const n = games.length;
  if (!n) return { n: 0, proj: null, act: null, miss: null, size: null, beat: null, range: null, p: 1, chance: true };
  const mean = (f) => sum(games.map(f)) / n;
  const range = weekInterval(games);
  return {
    n,
    proj: mean((g) => g.proj),
    act: mean((g) => g.act),
    miss: mean((g) => g.miss),
    size: mean((g) => Math.abs(g.miss)),
    beat: games.filter((g) => g.miss > SAME).length,
    range,
    p: range ? range.p : 1,
    chance: !range || (range.lo <= 0 && range.hi >= 0),
  };
}

/** Was this week read after it was over? A partly read week would count half-played scores. */
function readWhole(list) {
  const all = list.flatMap(men);
  if (!all.length || all.some((p) => p.done === false)) return false;
  return !all.some((p) => p.started && groupOf(p).group === 'unread');
}

/**
 * @param {Object} o
 * @param {Map<number, Array>} o.weekTeams week -> that week's rosters
 * @param {number[]} o.weeks the finished weeks
 * @returns {{weeks:number[], left:number[], positions:Array, all:Object, over:Array, under:Array, versus:Object, gaps:Array}}
 *   `versus`: `{n, diff, range, chance, positions}`, below zero = ESPN closer than his own average.
 *   `gaps`: `{from, to, n, won, share, range, chance}`, `share` the % of pairs the higher projection won.
 *   A position row: `{position, n, proj, act, miss, size, beat, range, chance, out, zero, unread, zeroScored}`.
 *   A player row: `{playerId, name, position, proTeam, proTeamId, week, n, proj, act, miss, size, beat}`, `week` the
 *   latest one held. `over` = projected too high, worst first; `under` = too low.
 */
export function projAccuracy({ weekTeams, weeks }) {
  const held = weekTeams || new Map();
  const used = [];
  const left = [];
  const rows = [];
  const seen = new Set();
  for (const week of [...new Set(weeks || [])].sort((a, b) => a - b)) {
    const list = held.get(week) || [];
    if (!readWhole(list)) { left.push(week); continue; }
    used.push(week);
    for (const p of list.flatMap(men)) {
      const key = `${p.playerId}:${week}`;
      if (seen.has(key)) continue;      // once a week, whoever's roster it is
      seen.add(key);
      rows.push({ p, week, ...groupOf(p) });
    }
  }

  const total = (list) => ({
    ...summary(list.filter((r) => r.group === 'game')),
    out: list.filter((r) => r.group === 'out').length,
    zero: list.filter((r) => r.group === 'zero').length,
    unread: list.filter((r) => r.group === 'unread').length,
    zeroScored: list.filter((r) => r.group === 'none' && r.scored).length,
  });
  const at = new Map();
  for (const r of rows) {
    if (!at.has(r.p.position)) at.set(r.p.position, []);
    at.get(r.p.position).push(r);
  }
  const rank = (k) => (POSITIONS.includes(k) ? POSITIONS.indexOf(k) : POSITIONS.length);
  const positions = [...at.keys()].sort((a, b) => rank(a) - rank(b))
    .map((position) => ({ position, ...total(at.get(position)) }))
    .filter((r) => r.n || r.out || r.zero);
  judge(positions);

  const byMan = new Map();
  for (const r of rows) {
    if (r.group !== 'game') continue;
    if (!byMan.has(r.p.playerId)) byMan.set(r.p.playerId, []);
    byMan.get(r.p.playerId).push(r);
  }
  const players = [...byMan.values()].filter((l) => l.length >= MIN_GAMES).map((l) => {
    const last = l[l.length - 1];
    const { n, proj, act, miss, size, beat } = summary(l);
    return {
      playerId: last.p.playerId, name: last.p.name, position: last.p.position, proTeam: last.p.proTeam, proTeamId: last.p.proTeamId ?? null,
      week: last.week, n, proj, act, miss, size, beat,
    };
  }).sort((a, b) => a.miss - b.miss || b.n - a.n || String(a.name).localeCompare(String(b.name)));
  const games = rows.filter((r) => r.group === 'game');
  return {
    weeks: used,
    left,
    versus: versusAverage(games),
    gaps: byGap(games),
    positions,
    all: total(rows),
    over: players.filter((r) => r.miss < 0).slice(0, TOP),
    under: players.filter((r) => r.miss > 0).reverse().slice(0, TOP),
  };
}

// IS ESPN RIGHT (docs: the plan of 2026-12-31, F2 and F3), off the same
// player-weeks as everything above.
//
// AGAINST HIS OWN AVERAGE: |scored - ESPN| - |scored - the average of his earlier
// games|, a game at a time; below zero, ESPN was closer. An earlier game is one
// held here: on a roster that week, with a projection above 0. So his average
// leans on ESPN to know which weeks he was expected to play.
//
// BY GAP: two players at one position in one week, both projected GAP_FLOOR or
// more: did the higher projection score more? A tied score is not a pair, on
// either side. The pairs share players, so the interval is by week again, here
// around an even 50%, and the gaps are judged together.

/** Earlier games a player needs before his average is set against ESPN. */
export const EARLIER = 3;
export const GAP_FLOOR = 5;
export const GAPS = [[0, 1], [1, 2], [2, 4], [4, 7], [7, Infinity]];
/** Fewer pairs than this: the gap is not printed. */
export const MIN_PAIRS = 200;

function versusAverage(games) {
  const earlier = new Map();
  const out = [];
  for (const g of games) {            // in week order
    const had = earlier.get(g.p.playerId) || [];
    if (had.length >= EARLIER) {
      out.push({ week: g.week, position: g.p.position, miss: Math.abs(g.miss) - Math.abs(g.act - sum(had) / had.length) });
    }
    earlier.set(g.p.playerId, [...had, g.act]);
  }
  const row = (list) => {
    const range = weekInterval(list);
    return {
      n: list.length, diff: list.length ? sum(list.map((r) => r.miss)) / list.length : null, range,
      chance: !range || (range.lo <= 0 && range.hi >= 0),
    };
  };
  return { ...row(out), positions: Object.fromEntries(POSITIONS.map((k) => [k, row(out.filter((r) => r.position === k))])) };
}

function byGap(games) {
  const lists = GAPS.map(() => []);
  const groups = new Map();
  for (const g of games) {
    if (g.proj < GAP_FLOOR) continue;
    const key = `${g.week}:${g.p.position}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(g);
  }
  for (const list of groups.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [hi, lo] = list[i].proj >= list[j].proj ? [list[i], list[j]] : [list[j], list[i]];
        if (hi.act === lo.act) continue;
        const gap = hi.proj - lo.proj;
        // `miss`: how far from an even chance this one pair is, in points of a percent.
        lists[GAPS.findIndex(([from, to]) => gap >= from && gap < to)].push({ week: hi.week, miss: hi.act > lo.act ? 50 : -50 });
      }
    }
  }
  const rows = GAPS.map(([from, to], i) => {
    const list = lists[i];
    const n = list.length;
    const range = weekInterval(list);
    return {
      from, to, n, won: list.filter((r) => r.miss > 0).length,
      share: n ? 50 + sum(list.map((r) => r.miss)) / n : null,
      range: range && { ...range, lo: 50 + range.lo, hi: 50 + range.hi },
      p: range ? range.p : 1,
    };
  }).filter((r) => r.n >= MIN_PAIRS);
  judge(rows);
  return rows;
}

/** A row as PRINTED: the two averages rounded first, the miss is the one minus the other. */
export function printedRow(r) {
  if (!r.n) return { proj: null, act: null, miss: null, size: null, beat: null };
  const proj = round1(r.proj);
  const act = round1(r.act);
  return { proj, act, miss: round1(act - proj), size: round1(r.size), beat: Math.round((r.beat / r.n) * 100) };
}
