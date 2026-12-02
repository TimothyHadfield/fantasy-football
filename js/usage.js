// USAGE: what a player was given and what he made of it (Player lab, Tim,
// 2026-12-01: "a brand new player-analysis page with usage graphs").
//
// Pure. It turns ESPN's weekly stat lines into named counts (carries, targets,
// catches, yards ...) and the plain ratios, shares and within-position ranks the
// lab draws. Nothing here is a made-up score: every figure is a count ESPN
// publishes, one count over another, a share of a total, or a rank.
//
// THE STAT IDS, read off real lines (public league 1241838, 2026-12-01,
// docs/usage-data-research.md) and pinned by tests/test-usage.mjs:
//   0 pass attempts · 1 completions · 3 pass yards · 4 pass TDs · 20 interceptions
//   23 carries · 24 rush yards · 25 rush TDs
//   53 catches (41 is the same count) · 42 receiving yards · 43 receiving TDs
//   58 targets · 59 yards after catch · 64 times sacked · 72 fumbles lost
//   211 / 212 / 213 passing / rushing / receiving first downs
//
// A week with NO actual line, or a line whose stat map is empty, is a week he
// did not play: it is left out of every count and average, never read as a 0.

import { placeOf } from './player-detail.js';
import { quartile } from './stats.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const clean = (v, dp = 2) => { const r = Number(v.toFixed(dp)); return Object.is(r, -0) ? 0 : r; };

/** The positions the lab covers. Kickers and defences are not read. */
export const SKILL_POSITIONS = ['QB', 'RB', 'WR', 'TE'];
export const POSITION_OF = { 1: 'QB', 2: 'RB', 3: 'WR', 4: 'TE', 5: 'K', 16: 'DST' };
export const isSkill = (pos) => SKILL_POSITIONS.includes(pos);

/** Name -> ESPN stat id. The order is the stored order (passing last: a runner's row ends early). */
export const STAT_IDS = {
  car: 23, ruYd: 24, ruTd: 25,
  tgt: 58, rec: 53, reYd: 42, reTd: 43, yac: 59,
  fdRu: 212, fdRe: 213, fumL: 72,
  patt: 0, cmp: 1, paYd: 3, paTd: 4, int: 20, sack: 64, fdPa: 211,
};
export const COLS = Object.keys(STAT_IDS);

/** Fewer games than this: no per-game figure, no rank, no dot. */
export const MIN_GAMES = 3;

/**
 * One ESPN stat map as named counts, or null when he did not play.
 * A count ESPN leaves out of the map is a 0 (it omits zeros).
 */
export function decodeLine(stats) {
  if (!stats || typeof stats !== 'object' || !Object.keys(stats).length) return null;
  const u = {};
  for (const key of COLS) u[key] = num(stats[STAT_IDS[key]]) ?? 0;
  if (!u.rec) u.rec = num(stats[41]) ?? 0;
  return u;
}

// ------------------------------------------------- where the points come from

const YARD_STATS = new Set([3, 24, 42]);
const CATCH_STATS = new Set([53]);
/** js/espn.js `touchdownsOf`'s list: passing, rushing, receiving, fumble and return scores. */
const TD_STATS = new Set([4, 25, 43, 63, 93, 101, 102, 103, 104]);

/**
 * A week's score split by what earned it: the league's own scoring items times
 * the counts. `other` is the rest of ESPN's score (turnovers, two-point plays,
 * bonuses), so the four always add up to the score printed.
 * @param {Object} stats  ESPN's stat map for the week
 * @param {Array<{statId:number, points:number, pointsOverrides?:Object}>} items
 * @param {number} posId  ESPN defaultPositionId (an item can pay a position differently)
 * @param {number} total  ESPN's score for the week
 */
export function pointsSplit(stats, items, posId, total) {
  const out = { yards: 0, catches: 0, tds: 0, other: 0 };
  for (const item of items || []) {
    const n = num(stats && stats[item.statId]);
    if (!n) continue;
    const each = num(item.pointsOverrides && item.pointsOverrides[posId]) ?? num(item.points) ?? 0;
    const id = Number(item.statId);
    if (YARD_STATS.has(id)) out.yards += n * each;
    else if (CATCH_STATS.has(id)) out.catches += n * each;
    else if (TD_STATS.has(id)) out.tds += n * each;
  }
  out.yards = clean(out.yards);
  out.catches = clean(out.catches);
  out.tds = clean(out.tds);
  out.other = clean((num(total) ?? 0) - out.yards - out.catches - out.tds);
  return out;
}

// ------------------------------------------------------------- one player

/**
 * One raw `kona_player_info` entry (js/espn.js `fetchPlayersWeeks`) as the lab
 * holds a player: `w[week] = { pts, proj, u, split }`. `u` and `split` are null
 * in a week he did not play; `proj` is ESPN's projection from before the game.
 */
export function readEntry(entry, { weeks, items, teamOf = null } = {}) {
  const p = (entry && entry.player) || entry;
  if (!p || !Number.isFinite(Number(p.id))) return null;
  const want = new Set((weeks || []).map(Number));
  const posId = Number(p.defaultPositionId);
  const w = {};
  for (const line of p.stats || []) {
    if (Number(line.statSplitTypeId) !== 1) continue;
    const wk = Number(line.scoringPeriodId);
    if (!want.has(wk)) continue;
    const at = w[wk] || (w[wk] = { pts: null, proj: null, u: null, split: null });
    if (Number(line.statSourceId) === 1) at.proj = num(line.appliedTotal);
    else if (Number(line.statSourceId) === 0) {
      const u = decodeLine(line.stats);
      if (!u) continue;
      at.u = u;
      at.pts = num(line.appliedTotal) ?? 0;
      at.split = pointsSplit(line.stats, items, posId, at.pts);
    }
  }
  return {
    id: Number(p.id), name: String(p.fullName || ''), posId, pos: POSITION_OF[posId] || '',
    teamId: Number(p.proTeamId) || 0, team: teamOf ? teamOf(Number(p.proTeamId)) || '' : '', w,
  };
}

/** A player as one short array for storage, and back. Did-not-play weeks keep only the projection. */
export function pack(P) {
  const rows = Object.keys(P.w).map(Number).sort((a, b) => a - b).map((wk) => {
    const x = P.w[wk];
    if (!x.u) return [wk, null, x.proj];
    const row = [wk, x.pts, x.proj, x.split.yards, x.split.catches, x.split.tds, ...COLS.map((k) => x.u[k])];
    while (row.length > 6 && row[row.length - 1] === 0) row.pop();
    return row;
  });
  return [P.id, P.name, P.posId, P.teamId, P.team, rows];
}

export function unpack(a) {
  const [id, name, posId, teamId, team, rows] = a;
  const w = {};
  for (const row of rows || []) {
    const [wk, pts, proj, yards, catches, tds, ...cols] = row;
    if (pts === null || pts === undefined) { w[wk] = { pts: null, proj: proj ?? null, u: null, split: null }; continue; }
    const u = {};
    COLS.forEach((k, i) => { u[k] = cols[i] ?? 0; });
    w[wk] = { pts, proj: proj ?? null, u, split: { yards, catches, tds, other: clean(pts - yards - catches - tds) } };
  }
  return { id, name, posId, pos: POSITION_OF[posId] || '', teamId, team, w };
}

/** The weeks he played, in order: `[{ week, pts, proj, u, split }]`. */
export function playedWeeks(P, weeks = null) {
  const list = weeks ? weeks.map(Number) : Object.keys(P.w).map(Number).sort((a, b) => a - b);
  return list.filter((wk) => P.w[wk] && P.w[wk].u).map((wk) => ({ week: wk, ...P.w[wk] }));
}

/** Season sums over the weeks he played: every count, the score and its four parts, and `g` games. */
export function totalsOf(P, weeks = null) {
  const t = { g: 0, pts: 0, yards: 0, catches: 0, tds: 0, other: 0 };
  for (const k of COLS) t[k] = 0;
  for (const x of playedWeeks(P, weeks)) {
    t.g += 1;
    t.pts += x.pts;
    for (const k of COLS) t[k] += x.u[k];
    for (const k of ['yards', 'catches', 'tds', 'other']) t[k] += x.split[k];
  }
  for (const k of ['pts', 'yards', 'catches', 'tds', 'other']) t[k] = clean(t[k]);
  return t;
}

// ----------------------------------------------------------------- figures

const QB = (pos) => pos === 'QB';

/** Touches: carries plus catches. A quarterback's are his pass attempts plus carries. */
export const touchesOf = (u, pos) => (QB(pos) ? u.patt + u.car : u.car + u.rec);
/** Yards from scrimmage: rushing plus receiving. A quarterback's are passing plus rushing. */
export const yardsOf = (u, pos) => (QB(pos) ? u.paYd + u.ruYd : u.ruYd + u.reYd);
/** Touchdowns he scored himself: rushing plus receiving, and a quarterback's passing ones. */
export const touchdownsOf = (u, pos) => u.ruTd + u.reTd + (QB(pos) ? u.paTd : 0);

/**
 * Every figure the lab prints, by key. `min` is the least of `den` it takes
 * before the ratio is printed at all (below it: "—"); `per: 'g'` is a per-game
 * count. `lower` = a smaller number is the better one; `plain` = neither good
 * nor bad, so it is drawn without the red/green scale.
 */
export const FIGURES = {
  ypc: { label: 'Yards per carry', num: 'ruYd', den: 'car', min: 20, of: 'carries', dp: 1 },
  ypt: { label: 'Yards per target', num: 'reYd', den: 'tgt', min: 15, of: 'targets', dp: 1 },
  catchRate: { label: 'Catch rate', num: 'rec', den: 'tgt', min: 15, of: 'targets', pct: true },
  ypr: { label: 'Yards per catch', num: 'reYd', den: 'rec', min: 10, of: 'catches', dp: 1 },
  yacShare: { label: 'YAC share', num: 'yac', den: 'reYd', min: 100, of: 'receiving yards', pct: true, plain: true },
  cmpPct: { label: 'Completion %', num: 'cmp', den: 'patt', min: 50, of: 'attempts', pct: true },
  ypa: { label: 'Yards per attempt', num: 'paYd', den: 'patt', min: 50, of: 'attempts', dp: 1 },
  tdInt: { label: 'TD : INT', num: 'paTd', den: 'int', min: 1, of: 'interceptions', dp: 1, pair: true },
  sackG: { label: 'Sacks a game', num: 'sack', per: 'g', dp: 1, lower: true },
  carG: { label: 'Carries', num: 'car', per: 'g', dp: 1 },
  tgtG: { label: 'Targets', num: 'tgt', per: 'g', dp: 1 },
  attG: { label: 'Attempts', num: 'patt', per: 'g', dp: 1 },
  ruYdG: { label: 'Rush yards', num: 'ruYd', per: 'g', dp: 1 },
  touchG: { label: 'Touches', fn: touchesOf, per: 'g', dp: 1 },
  ydG: { label: 'Yards', fn: yardsOf, per: 'g', dp: 1 },
  td: { label: 'Touchdowns', fn: touchdownsOf, dp: 0 },
  paTd: { label: 'Pass TDs', num: 'paTd', dp: 0 },
  ptsG: { label: 'Points', num: 'pts', per: 'g', dp: 1 },
};

/** The efficiency bars, by position. */
export const EFFICIENCY = {
  QB: ['cmpPct', 'ypa', 'tdInt', 'sackG'],
  RB: ['ypc', 'ypt', 'catchRate', 'ypr', 'yacShare'],
  WR: ['ypt', 'catchRate', 'ypr', 'yacShare', 'ypc'],
  TE: ['ypt', 'catchRate', 'ypr', 'yacShare', 'ypc'],
};

/** The radar's axes, by position. Each is drawn as a rank within the position. */
export const RADAR = {
  QB: ['attG', 'cmpPct', 'ypa', 'paTd', 'ruYdG', 'ptsG'],
  RB: ['carG', 'ypc', 'tgtG', 'ydG', 'td', 'ptsG'],
  WR: ['tgtG', 'catchRate', 'ypt', 'ydG', 'td', 'ptsG'],
  TE: ['tgtG', 'catchRate', 'ypt', 'ydG', 'td', 'ptsG'],
};

/** One figure off a player's season sums, or null below its threshold. */
export function figure(key, tot, pos) {
  const f = FIGURES[key];
  if (!f || !tot || !tot.g) return null;
  const top = f.fn ? f.fn(tot, pos) : tot[f.num];
  if (f.per === 'g') return tot.g >= MIN_GAMES ? top / tot.g : null;
  if (!f.den) return tot.g >= MIN_GAMES ? top : null;
  const under = tot[f.den];
  return under >= f.min && under > 0 ? top / under : null;
}

/** A figure as printed: "5.6", "74%", "12 : 3", or "—". */
export function figureText(key, value, tot = null) {
  const f = FIGURES[key];
  if (f && f.pair && tot) return `${tot[f.num]} : ${tot[f.den]}`;
  if (value === null || value === undefined || !f) return '—';
  if (f.pct) return `${Math.round(value * 100)}%`;
  return clean(value, f.dp ?? 1).toFixed(f.dp ?? 1);
}

/** What a ratio is made of, in words: "151 yards on 27 carries". */
export function figureBasis(key, tot, pos) {
  const f = FIGURES[key];
  if (!f || !tot) return '';
  const top = f.fn ? f.fn(tot, pos) : tot[f.num];
  if (f.per === 'g') return `${clean(top, 1)} in ${tot.g} game${tot.g === 1 ? '' : 's'}`;
  if (!f.den) return `${tot.g} game${tot.g === 1 ? '' : 's'}`;
  return `${clean(top, 1)} over ${clean(tot[f.den], 1)} ${f.of}`;
}

/** One week's own ratio (any volume at all), or null: yards per carry of a single game. */
export function weekRatio(key, u) {
  const f = FIGURES[key];
  if (!f || !f.den || !u || !(u[f.den] > 0)) return null;
  return u[f.num] / u[f.den];
}

/** The middle value (median) of the numbers given, or null under three of them. */
export function middleOf(values) {
  const s = values.filter((v) => num(v) !== null).sort((a, b) => a - b);
  return s.length >= 3 ? quartile(s, 0.5) : null;
}

/**
 * A figure across a group: every player's value, the group's middle, and where
 * one of them stands. `group` is `[{ id, tot, pos }]`, all one position.
 * @returns {{ values:Map<number,number>, n:number, middle:number|null,
 *   place:(id:number)=>({rank:number,n:number,tied:number,pct:number|null}|null) }}
 */
export function across(key, group) {
  const values = new Map();
  for (const g of group) {
    const v = figure(key, g.tot, g.pos);
    if (v !== null) values.set(g.id, v);
  }
  const list = [...values.values()];
  const lower = Boolean(FIGURES[key] && FIGURES[key].lower);
  return {
    values, n: list.length, middle: middleOf(list),
    place: (id) => (values.has(id) ? placeOf(list, values.get(id), lower) : null),
  };
}

// ------------------------------------------------------------- boom / bust

/** Fewer played weeks than this: no floor, middle or ceiling. */
export const SPREAD_MIN = 5;

/**
 * His weekly scores summed up: floor = the score he beat in three weeks of
 * four (lower quartile), middle = the median, ceiling = the upper quartile.
 * Plus how many weeks beat ESPN's projection from before the game.
 */
export function spreadOf(played) {
  const scores = played.map((x) => x.pts).filter((v) => num(v) !== null).sort((a, b) => a - b);
  const judged = played.filter((x) => num(x.pts) !== null && num(x.proj) !== null);
  const over = judged.filter((x) => x.pts >= x.proj).length;
  const has = scores.length >= SPREAD_MIN;
  return {
    n: scores.length,
    floor: has ? quartile(scores, 0.25) : null,
    middle: has ? quartile(scores, 0.5) : null,
    ceiling: has ? quartile(scores, 0.75) : null,
    over, under: judged.length - over, judged: judged.length,
  };
}

// -------------------------------------------------------------- sample data

/** The sample league's scoring: standard PPR. */
export const DEMO_ITEMS = [
  { statId: 3, points: 0.04, pointsOverrides: {} }, { statId: 4, points: 4, pointsOverrides: {} },
  { statId: 20, points: -2, pointsOverrides: {} }, { statId: 24, points: 0.1, pointsOverrides: {} },
  { statId: 25, points: 6, pointsOverrides: {} }, { statId: 42, points: 0.1, pointsOverrides: {} },
  { statId: 43, points: 6, pointsOverrides: {} }, { statId: 53, points: 1, pointsOverrides: {} },
  { statId: 72, points: -2, pointsOverrides: {} },
];

function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A made-up stat map, in ESPN's own ids, for a sample player who scored `pts`:
 * the counts are invented but they price back to his score under DEMO_ITEMS, so
 * the sample league runs through the same decode as a real one.
 */
export function demoLine(pos, pts, seed) {
  const r = rng(seed);
  const tenths = Math.max(0, Math.round((num(pts) ?? 0) * 10));
  const s = { 210: 1 };
  const put = (id, v) => { if (v) s[id] = v; };
  if (pos === 'QB') {
    let ptd = tenths >= 260 ? 3 : tenths >= 170 ? 2 : tenths >= 90 ? 1 : 0;
    const picks = r() < 0.3 ? 1 : r() < 0.08 ? 2 : 0;
    let rush = Math.round(r() * 26);
    let left = tenths - ptd * 40 + picks * 20 - rush;
    while (left < 0 && ptd > 0) { ptd -= 1; left += 40; }
    if (left < 0) { rush = Math.max(0, rush + left); left = tenths - ptd * 40 + picks * 20 - rush; }
    const pass = Math.max(0, Math.round(left / 0.4 / 5) * 5);
    rush = tenths - ptd * 40 + picks * 20 - Math.round(pass * 0.4);
    const att = Math.max(pass ? 12 : 0, Math.round(pass / (6.3 + r() * 1.9)));
    const cmp = Math.round(att * (0.57 + r() * 0.15));
    put(0, att); put(1, cmp); put(3, pass); put(4, ptd); put(20, picks);
    put(23, Math.max(1, Math.round(Math.abs(rush) / 4.6) + 1)); put(24, rush);
    put(64, Math.round(r() * 3.6)); put(211, Math.round(cmp * 0.48)); put(212, Math.max(0, Math.round(rush / 11)));
    return s;
  }
  const back = pos === 'RB';
  let td = tenths >= 230 ? (r() < 0.6 ? 2 : 1) : tenths >= 125 ? (r() < 0.6 ? 1 : 0) : (r() < 0.08 ? 1 : 0);
  while (td > 0 && td * 60 > tenths) td -= 1;
  let rec = back ? Math.round(r() * 5) : Math.round((tenths - td * 60) / (22 + r() * 12));
  while (rec > 0 && tenths - td * 60 - rec * 10 < 0) rec -= 1;
  const yards = tenths - td * 60 - rec * 10;
  let reYd = back ? Math.min(yards, Math.round(rec * (4 + r() * 6))) : yards;
  if (!rec) reYd = 0;
  const ruYd = yards - reYd;
  const car = ruYd ? Math.max(1, Math.round(ruYd / (3.5 + r() * 1.7))) : 0;
  const reTd = back ? (td && reYd > ruYd ? 1 : 0) : (rec ? td : 0);
  const tgt = rec + Math.round(rec * (0.25 + r() * 0.45)) + (r() < 0.35 ? 1 : 0);
  put(23, car); put(24, ruYd); put(25, td - reTd);
  put(53, rec); put(41, rec); put(42, reYd); put(43, reTd); put(58, tgt);
  put(59, Math.max(0, Math.round(reYd * (back ? 0.75 + r() * 0.3 : 0.25 + r() * 0.3))));
  put(212, Math.max(0, Math.round(ruYd / 21))); put(213, Math.round(rec * (back ? 0.35 : 0.58)));
  return s;
}
