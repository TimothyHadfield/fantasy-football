// The draft, looked back on: what each pick is worth now, against where he went.
//
// Tim, 2026-10-08: "I also want to expand the draft section to show what our
// draft looked like and allow the user to select a specific user and see which
// big misses or steals they had based on current season proj and information."
//
// Pure functions only — no DOM, no fetching (tests/test-draft-review.mjs).
// js/draft-page.js reads the draft and the weeks and draws what these return.
//
// THE THREE NUMBERS ON A PICK
//
//   drafted at   his overall pick. In an AUCTION there is no pick order worth
//                the name (it is the order men were put up for bidding), so it
//                is his PRICE'S rank: the dearest man is 1, and men who cost
//                the same share the middle of the places they fill.
//   worth now    his place among everyone drafted if the same men were drafted
//                again today, by value (below).
//   difference   drafted at − worth now. Above zero he went later than he is
//                worth (a steal); below zero, earlier (a miss).
//
// THE OTHER COMPARISON (Tim, 2026-10-08: "instead of showing where the players
// should have been drafted, show where they were drafted relative to where they
// were ranked at the start of the season. for example if Jahmar gibbs was
// drafted 5th, then his number should show +4, because he was ranked #1 at the
// start of the season. If a player was drafted earlier than they were ranked
// then put it negative (-)"):
//
//   preseason    his place among everyone drafted by ESPN's own draft rank
//                (`draftRanksByRankType.PPR.rank`, which ESPN sets before the
//                season). AMONG THE MEN DRAFTED, not ESPN's number itself:
//                measured on league 1241838, its ranks run to 981 (16 of the
//                170 drafted are past 250 — every kicker and defence), so a
//                defence taken 140th would read −380. Gibbs is ESPN's 1 and
//                the first of the drafted either way.
//   difference   drafted at − preseason (`preDiff`). Above zero he went later
//                than he was ranked; below zero, earlier.
//
// VALUE is his season as it stands — points scored in the weeks that are over
// plus ESPN's projection for every week left — MINUS THE BAR AT HIS POSITION,
// so a quarterback's bigger totals do not make every quarterback a steal.
//
// THE BAR comes off the league's own lineup, the way js/trade.js sets its
// replacement level: fill every starting slot in the league with the best men
// drafted (the league's slots, once per team — `optimalLineup`), and whoever is
// left at a position is its backups. The bar is THE MIDDLE BACKUP (the better
// of the two when there are two): the man who would really take a starter's
// place.
//
// Why not the BEST backup, which is js/trade.js's bar exactly? Measured on the
// real league this was written against (1241838, 170 picks, 2026-10-08):
// against the best backup every starter is above zero and every backup below
// it, so the twenty kickers and defences that start rank 41st to 107th — and,
// having cost a dollar each, 8 of the 20 biggest "steals" in the league were
// kickers and defences. Against the middle backup a bench running back is
// worth more than a kicker, as he is in any real draft: they rank 78th to
// 138th, and 2 of the 20 are defences (the two best ones). Both bars are
// returned (`bar`, `starterBar`), and `against` picks one.

//
// "VS WORTH NOW" ON VALUE (Tim, 2026-10-09: "Instead of basing the "vs worth
// now" on position in the draft, base it off of their current value - their
// expected value based on their rank in the draft. … list all the players based
// on preseason rank, and then take their expected value (before the season
// started). This expected value can fluctuate quite a bit so make a smoothed
// equation line based on these numbers. … Then, to get the expected value just
// plug in that player's preseason rank in the draft."):
//
//   the line        the men drafted in ESPN's preseason-rank order (`pre`, 1 the
//                   best ranked), each at his PRESEASON Value — js/value.js's
//                   `valueOf` on what ESPN projected him for a week before the
//                   season — made into ONE line that never rises and never goes
//                   under 0 (`expectedCurve`).
//   expected        that line read at WHERE HE WAS DRAFTED (`at`: his pick, or
//                   his price's rank in an auction). Read at his own preseason
//                   rank it would grade the player; read at the slot it grades
//                   the pick, which is what a steal or a miss is.
//   value now       his Value today (js/season.js `fetchPlayerValues`).
//   difference      value now − expected (`valueDiff`), in points a week.
//
// All of it only when the league's frozen lines are known (`worth.base`);
// without them every row's three new numbers are null and nothing else moves.

import { optimalLineup, simulateSeason } from './forecast.js';
import { standingsKey } from './capture.js';
import { valueOf, isBase } from './value.js';
import { SLOT_ELIGIBILITY } from './espn.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = (v) => Math.round(v * 10) / 10;

// ------------------------------------------------------------------ the draft

/**
 * ESPN's `mDraftDetail` payload, as the picks the page draws.
 *
 * @returns {{ type:'snake'|'auction', done:boolean, order:number[],
 *   picks:Array<{overall:number, round:number, roundPick:number, teamId:number,
 *   playerId:number, bid:number|null, keeper:boolean}> }}
 *   `picks` in pick order; `order` is the teams left to right (a snake's first
 *   round; an auction's `pickOrder`). A pick nobody has made yet is left out.
 */
export function parseDraft(raw) {
  const dd = (raw && raw.draftDetail) || {};
  const settings = (raw && raw.settings && raw.settings.draftSettings) || {};
  const list = Array.isArray(dd.picks) ? dd.picks : [];
  const said = String(settings.type || '').toUpperCase();
  const type = said === 'AUCTION' || (!said && list.some((p) => Number(p && p.bidAmount) > 0))
    ? 'auction' : 'snake';

  const picks = list
    .filter((p) => p && Number(p.teamId) > 0 && Number(p.overallPickNumber) > 0 &&
      Number.isFinite(Number(p.playerId)) && Number(p.playerId) !== 0)
    .map((p) => ({
      overall: Number(p.overallPickNumber),
      round: Number(p.roundId) || 0,
      roundPick: Number(p.roundPickNumber) || 0,
      teamId: Number(p.teamId),
      playerId: Number(p.playerId),
      bid: type === 'auction' ? (Number(p.bidAmount) || 0) : null,
      keeper: p.keeper === true,
    }))
    .sort((a, b) => a.overall - b.overall);

  const seen = [];
  for (const p of picks) if (!seen.includes(p.teamId)) seen.push(p.teamId);
  const listed = type === 'auction' && Array.isArray(settings.pickOrder)
    ? settings.pickOrder.map(Number).filter((id) => seen.includes(id)) : [];
  const order = [...listed, ...seen.filter((id) => !listed.includes(id))];

  return { type, done: dd.drafted === true, order, picks };
}

/**
 * Where each man was drafted: `Map<playerId, number>`.
 * A snake: his overall pick. An auction: his price's rank (see the top).
 */
export function draftedAt(picks, type) {
  const out = new Map();
  if (type !== 'auction') {
    for (const p of picks || []) out.set(p.playerId, p.overall);
    return out;
  }
  const byPrice = (picks || []).slice().sort((a, b) => b.bid - a.bid || a.overall - b.overall);
  for (let i = 0; i < byPrice.length;) {
    let j = i;
    while (j + 1 < byPrice.length && byPrice[j + 1].bid === byPrice[i].bid) j++;
    // Places i+1 … j+1 are shared: everyone in them stands at their middle.
    const at = Math.round((i + 1 + j + 1) / 2);
    for (let k = i; k <= j; k++) out.set(byPrice[k].playerId, at);
    i = j + 1;
  }
  return out;
}

/**
 * Each drafted man's place among the men drafted, by ESPN's preseason rank:
 * `Map<playerId, number>`, 1 the best ranked. Equal ranks go in pick order; a
 * man ESPN did not rank (no rank, or 0) has no place.
 *
 * @param {Array} picks
 * @param {Map<number, number>|Object<number, number>|null} ranks playerId -> ESPN's rank
 */
export function preseasonPlaces(picks, ranks) {
  const get = (id) => {
    const v = ranks instanceof Map ? ranks.get(id) ?? ranks.get(String(id)) : ranks ? ranks[id] : null;
    return num(v) !== null && v > 0 ? v : null;
  };
  const ranked = (picks || []).map((p) => ({ p, rank: get(p.playerId) })).filter((x) => x.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.p.overall - b.p.overall);
  const out = new Map();
  ranked.forEach((x, i) => out.set(x.p.playerId, { place: i + 1, rank: x.rank }));
  return out;
}

/**
 * The board: one column a team (in `order`), one row a round.
 *
 * Row r of a column is that team's r-th pick — in a snake that IS round r; in
 * an auction it is the r-th dearest man it bought.
 *
 * @returns {{ teamIds:number[], rows:Array<Array<object|null>> }} `rows[r][c]`
 *   is the pick (one of `picks`' own objects) or null where a team has fewer.
 */
export function boardOf(draft) {
  const cols = new Map(draft.order.map((id) => [id, []]));
  for (const p of draft.picks) {
    if (!cols.has(p.teamId)) cols.set(p.teamId, []);
    cols.get(p.teamId).push(p);
  }
  if (draft.type === 'auction') {
    for (const list of cols.values()) list.sort((a, b) => b.bid - a.bid || a.overall - b.overall);
  }
  const teamIds = [...cols.keys()];
  const depth = Math.max(0, ...teamIds.map((id) => cols.get(id).length));
  const rows = Array.from({ length: depth }, (_, r) => teamIds.map((id) => cols.get(id)[r] || null));
  return { teamIds, rows };
}

// ------------------------------------------------------------- a man's season

/**
 * One man's season as it stands.
 *
 * @param {Object<number, {counts:number|null, done:boolean}>} byWeek what each
 *   week counts for him and whether it is behind him. A week with no entry
 *   counts nothing.
 * @param {number[]} weeks every week of the season
 * @returns {{ soFar:number, rest:number, total:number }}
 */
export function seasonOf(byWeek, weeks) {
  let soFar = 0;
  let rest = 0;
  for (const w of weeks || []) {
    const e = byWeek && byWeek[w];
    const v = e ? num(e.counts) : null;
    if (v === null) continue;
    if (e.done) soFar += v; else rest += v;
  }
  return { soFar, rest, total: soFar + rest };
}

// -------------------------------------------------------------------- the bar

/** The league's lineup from the lineups in use: the most of each slot any team starts. */
export function slotsFromLineups(teams) {
  const most = new Map();
  for (const t of teams || []) {
    const mine = new Map();
    for (const p of t.players || []) {
      if (!p.started) continue;
      mine.set(p.lineupSlotId, (mine.get(p.lineupSlotId) || 0) + 1);
    }
    for (const [slot, n] of mine) if (n > (most.get(slot) || 0)) most.set(slot, n);
  }
  const slots = [];
  for (const [slot, n] of [...most].sort((a, b) => a[0] - b[0])) {
    for (let i = 0; i < n; i++) slots.push(Number(slot));
  }
  return slots;
}

/**
 * The bar at each position — see "THE BAR" at the top.
 *
 * @param {Array<{position:string, total:number}>} pool everyone drafted
 * @param {number[]} slots ONE team's starting lineup, as lineupSlotIds
 * @param {number} teams how many teams fill it
 * @returns {Map<string, {bar:number, starterBar:number, starters:number, backups:number}>}
 *   `starterBar` is the best backup (js/trade.js's bar); with no backup at all
 *   both bars are the worst starter, as there.
 */
export function leagueBars(pool, slots, teams) {
  const men = (pool || []).filter((p) => p && p.position && num(p.total) !== null);
  const league = [];
  for (let i = 0; i < teams; i++) league.push(...(slots || []));
  const starting = new Map();
  for (const s of optimalLineup(men.map((p) => ({ position: p.position, projected: p.total })), league).starters) {
    starting.set(s.position, (starting.get(s.position) || 0) + 1);
  }

  const byPos = new Map();
  for (const p of men) {
    if (!byPos.has(p.position)) byPos.set(p.position, []);
    byPos.get(p.position).push(p.total);
  }
  const out = new Map();
  for (const [position, totals] of byPos) {
    totals.sort((a, b) => b - a);
    const n = Math.min(starting.get(position) || 0, totals.length);
    const backups = totals.slice(n);
    const worstStarter = totals[totals.length - 1];
    out.set(position, {
      bar: backups.length ? backups[Math.floor((backups.length - 1) / 2)] : worstStarter,
      starterBar: backups.length ? backups[0] : worstStarter,
      starters: n,
      backups: backups.length,
    });
  }
  return out;
}

// ------------------------------------------------- the expected-value line

/**
 * How far each side of a place the line is averaged over, for `n` places: about
 * a fortieth of the draft, at least 1. Twice over (see `expectedCurve`).
 */
export const curveRadius = (n) => Math.max(1, Math.round(n / 40));

/**
 * The expected-value line: what a place in the draft was worth before the
 * season — see "VS WORTH NOW ON VALUE" at the top.
 *
 * Three steps, each of which keeps the line from ever rising:
 *   1. the nearest never-rising line to the points (pool-adjacent-violators:
 *      wherever a later place is worth more than an earlier one, the run is
 *      replaced by its average). It comes out as flat steps;
 *   2. a place with no point is filled from the line either side of it;
 *   3. each place becomes the average of itself and its neighbours
 *      (`curveRadius` each side, fewer near an end), done twice, which turns
 *      the steps into slopes. An average of never-rising runs never rises.
 *
 * @param {Array<{place:number, value:number|null}>} points one a man drafted:
 *   his place by ESPN's preseason rank among the drafted (1 the best), and his
 *   preseason Value — null when ESPN had no preseason projection for him (he is
 *   skipped, and still counts as a place)
 * @param {Object} [o]
 * @param {number} [o.radius] the averaging in step 3 (0 for none)
 * @returns {{n:number, y:number[]}|null} `y[i]` is place `i + 1`; null with no
 *   point at all
 */
export function expectedCurve(points, { radius = null } = {}) {
  const all = (points || []).filter((p) => p && Number.isFinite(p.place) && p.place >= 1);
  const pts = all.filter((p) => num(p.value) !== null)
    .map((p) => ({ x: Math.round(p.place), y: Math.max(0, p.value) }))
    .sort((a, b) => a.x - b.x);
  if (!pts.length) return null;
  const n = Math.max(...all.map((p) => Math.round(p.place)));

  // 1. Pool adjacent violators, for a line that never rises.
  const blocks = [];
  for (const p of pts) {
    blocks.push({ sum: p.y, w: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (a.sum / a.w >= b.sum / b.w) break;
      a.sum += b.sum; a.w += b.w;
      blocks.pop();
    }
  }
  const fit = [];
  for (const b of blocks) for (let i = 0; i < b.w; i++) fit.push(b.sum / b.w);

  // 2. Every place 1..n: the fitted places, and straight lines between them.
  const y = new Array(n).fill(null);
  pts.forEach((p, i) => { y[p.x - 1] = fit[i]; });
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (y[i] === null) continue;
    if (last < 0) for (let k = 0; k < i; k++) y[k] = y[i];
    else for (let k = last + 1; k < i; k++) y[k] = y[last] + ((y[i] - y[last]) * (k - last)) / (i - last);
    last = i;
  }
  for (let k = last + 1; k < n; k++) y[k] = y[last];

  // 3. The light smoothing.
  const r = radius === null ? curveRadius(n) : Math.max(0, Math.round(radius));
  let out = y;
  for (let pass = 0; pass < 2 && r > 0; pass++) {
    const src = out;
    out = src.map((_, i) => {
      // Near an end the window narrows to what there is on BOTH sides, so the
      // first and last places keep their own height (a window hanging over the
      // end would pull the top of the draft down) and the line still never rises.
      const k = Math.min(r, i, n - 1 - i);
      let sum = 0;
      for (let j = i - k; j <= i + k; j++) sum += src[j];
      return sum / (2 * k + 1);
    });
  }
  return { n, y: out.map((v) => Math.max(0, v)) };
}

/**
 * The line read at a place: held at its ends, and a place between two whole
 * ones (an auction's shared places) read off the straight line between them.
 * @returns {number|null} unrounded; null with no line or no place
 */
export function expectedAt(curve, place) {
  if (!curve || !Array.isArray(curve.y) || !curve.y.length || num(place) === null) return null;
  const p = Math.min(curve.y.length, Math.max(1, place));
  const lo = Math.floor(p);
  const hi = Math.ceil(p);
  const a = curve.y[lo - 1];
  return lo === hi ? a : a + (curve.y[hi - 1] - a) * (p - lo);
}

/**
 * Each team's total: the Value today of every man it DRAFTED, wherever he is
 * now. `Map<teamId, number>` to the tenth, in the order teams first picked; a
 * man with no Value adds nothing.
 *
 * `key` is which Value is added up: `valueNow` (today), or `valuePre` — each
 * man's OWN preseason Value, for the "vs preseason rank" view (Tim, 2026-10-09:
 * "put the value at the top … as what it was proj to be based on preseason
 * predictions (which is different than the preseason expected value we talked
 * about before)").
 */
export function teamValues(rows, key = 'valueNow', ownerOf = null) {
  const out = new Map();
  for (const r of rows || []) {
    // OWN NOW (`ownerOf`, playerId -> the team holding him today): a man counts
    // for that team instead, and a man nobody holds counts for nobody.
    const team = ownerOf ? ownerOf.get(r.playerId) : r.teamId;
    if (team === undefined || team === null) continue;
    out.set(team, (out.get(team) || 0) + (num(r[key]) ?? 0));
  }
  for (const [id, v] of out) out.set(id, round1(v));
  return out;
}

// ------------------------------------------------ the men nobody drafted
//
// Tim, 2026-10-22: "make sure that if the selection is on drafted, then it
// calculates the total value of the players the user drafted, but if it's on
// own now, it calculates the total value of the players that the user currently
// owns. … also because the players that user currently owns might've been
// undrafted, list them at the very bottom under that user's collumn bellow the
// last round of the draft."

/**
 * The men on a squad today whom nobody drafted, each once, in squad order.
 * @param {Array<{id:number, players:Array<{playerId:number}>}>} squads the week in play's
 * @param {Array<{playerId:number}>} picks the draft's
 * @returns {Array<{teamId:number, playerId:number}>}
 */
export function undraftedOwned(squads, picks) {
  const drafted = new Set((picks || []).map((p) => p.playerId));
  const seen = new Set();
  const out = [];
  for (const t of squads || []) {
    for (const p of t.players || []) {
      if (!p || drafted.has(p.playerId) || seen.has(p.playerId)) continue;
      seen.add(p.playerId);
      out.push({ teamId: t.id, playerId: p.playerId });
    }
  }
  return out;
}

/**
 * An undrafted man as a row of the review (`reviewDraft`'s shape), so the
 * board, a card and a total read him as they read a pick. Nothing was spent on
 * him, so NOTHING WAS EXPECTED OF HIM: `expected` is 0 (when there is a line at
 * all) and his difference is his Value today. He has no pick, no price, no
 * place and no rank, so every figure made of those is null.
 *
 * @param {Object} o
 * @param {boolean} o.valued whether the expected-value line exists (`reviewDraft(...).curve`)
 */
export function undraftedRow({ teamId, playerId, name = '', position = '', soFar = null, rest = null, total = null,
  valueNow = null, valuePre = null, valued = false }) {
  const now = valued ? num(valueNow) : null;
  return {
    overall: null, round: null, roundPick: null, teamId, playerId, bid: null, keeper: false, undrafted: true,
    at: null, name, position, soFar: num(soFar), rest: num(rest), total: num(total),
    value: null, now: null, diff: null,
    espnRank: null, pre: null, preDiff: null,
    valueNow: now, expected: valued ? 0 : null, valueDiff: now === null ? null : round1(now),
    valuePre: num(valuePre),
  };
}

/**
 * The mean of the numbers in a list, unrounded; null when it holds none. What
 * is not a finite number (null, undefined, a dash) is left out, not counted 0.
 */
export function meanOf(values) {
  const xs = (values || []).map(num).filter((v) => v !== null);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/**
 * THE BOARD'S "AVG" COLUMN (Tim, 2026-10-10: "add a column on the far left
 * that is just the avg of that row or that line of drafting"): for each row of
 * the board, the mean across teams of one figure of its picks.
 *
 * @param {Array<Array<object|null>>} boardRows `boardOf(draft).rows`
 * @param {Array} rows `reviewDraft(...).rows` (the picks with their figures)
 * @param {string} key the figure on show: `diff`, `valueDiff`, `expected`,
 *   `valueNow` or `preDiff`
 * @returns {Array<number|null>} one a row, unrounded. An empty slot and a pick
 *   with no such figure are left out; a row with none is null.
 */
export function roundAverages(boardRows, rows, key = 'diff') {
  const byId = new Map((rows || []).map((r) => [r.playerId, r]));
  return (boardRows || []).map((row) => meanOf((row || []).map((pk) => {
    const r = pk ? byId.get(pk.playerId) : null;
    return r ? r[key] : null;
  })));
}

// ----------------------------------------------------------------- the review

/**
 * Every pick with its three numbers.
 *
 * @param {Object} o
 * @param {ReturnType<typeof parseDraft>} o.draft
 * @param {Map<number, {name:string, position:string, soFar:number, rest:number, total:number}>} o.players
 *   by playerId; a drafted man who is not in it gets no rank and no difference
 * @param {number[]} o.slots one team's starting lineup
 * @param {number} [o.teams] defaults to the teams that drafted
 * @param {'bar'|'starterBar'} [o.against] which bar value is measured from
 * @param {Map|Object|null} [o.ranks] playerId -> ESPN's preseason rank
 * @param {Object|null} [o.worth] the league's Value, when its lines are known:
 *   `{ base, now, pre }` — `base` js/value.js's frozen lines; `now` playerId ->
 *   his Value today; `pre` playerId -> what ESPN projected him for a week
 *   before the season (points, not Value). Each a Map or a function.
 * @returns {{ rows:Array, bars:Map, ranked:number, curve:Object|null }} `rows`
 *   in pick order, each the pick plus `{ at, name, position, soFar, rest, total,
 *   value, now, diff, espnRank, pre, preDiff, valueNow, expected, valueDiff,
 *   valuePre }` (`value`, `now`, `diff` null for a man with no numbers; the next
 *   three null for a man ESPN did not rank; the next three null without `worth`
 *   or without a line — see the top; `valuePre`, his own preseason Value — the
 *   raw point the line is drawn through, not the line — null without `worth` or
 *   for a man ESPN projected nothing before the season); `ranked` is how many
 *   men have a place; `curve` is the expected-value line (`expectedCurve`).
 */
export function reviewDraft({ draft, players, slots, teams = null, against = 'bar', ranks = null, worth = null }) {
  const at = draftedAt(draft.picks, draft.type);
  const pre = preseasonPlaces(draft.picks, ranks);
  const read = (src, id) => num(typeof src === 'function' ? src(id) : src instanceof Map ? src.get(id) : null);
  const rows = draft.picks.map((pk) => {
    const p = players.get(pk.playerId) || null;
    const known = Boolean(p && p.position && num(p.total) !== null);
    return {
      ...pk,
      at: at.get(pk.playerId),
      name: (p && p.name) || '',
      position: (p && p.position) || '',
      soFar: known ? p.soFar : null,
      rest: known ? p.rest : null,
      total: known ? p.total : null,
      value: null, now: null, diff: null,
      // ESPN's preseason rank, his place by it among the drafted, and the difference.
      espnRank: pre.has(pk.playerId) ? pre.get(pk.playerId).rank : null,
      pre: pre.has(pk.playerId) ? pre.get(pk.playerId).place : null,
      preDiff: pre.has(pk.playerId) ? at.get(pk.playerId) - pre.get(pk.playerId).place : null,
      // His Value today, what his slot was expected to be worth, and the difference.
      valueNow: null, expected: null, valueDiff: null,
      // What ESPN's own preseason projection made him worth (not the line).
      valuePre: null,
    };
  });

  // VS WORTH NOW ON VALUE — see the top.
  let curve = null;
  if (worth && isBase(worth.base)) {
    for (const r of rows) r.valuePre = r.position ? valueOf(worth.base, r.position, read(worth.pre, r.playerId)) : null;
    curve = expectedCurve(rows.filter((r) => r.pre !== null).map((r) => ({ place: r.pre, value: r.valuePre })));
    for (const r of curve ? rows : []) {
      const e = expectedAt(curve, r.at);
      r.valueNow = read(worth.now, r.playerId);
      r.expected = e === null ? null : round1(e);
      // The printed difference is its two printed ends subtracted.
      r.valueDiff = r.valueNow === null || r.expected === null ? null : round1(r.valueNow - r.expected);
    }
  }

  const pool = rows.filter((r) => r.total !== null);
  const bars = leagueBars(pool, slots, teams || draft.order.length);
  for (const r of pool) r.value = r.total - bars.get(r.position)[against];
  // A strict order: value, then points, then the earlier pick.
  const order = pool.slice().sort((a, b) => b.value - a.value || b.total - a.total || a.overall - b.overall);
  order.forEach((r, i) => { r.now = i + 1; r.diff = r.at - r.now; });

  return { rows, bars, ranked: order.length, curve };
}

/**
 * One team's picks, with its best steal and its biggest miss (null when it has
 * none). `key` is the difference they are the ends of: `diff` (worth now, by
 * place), `valueDiff` (worth now, on Value) or `preDiff` (preseason rank).
 *
 * `plain` is for a figure that is not a difference (`expected`, `valueNow` —
 * the "Expected value" and "Value now" views): the two ends are then simply
 * the team's highest and lowest, whatever their sign; of equals, the earlier pick.
 */
export function teamReview(rows, teamId, key = 'diff', { plain = false } = {}) {
  const picks = (rows || []).filter((r) => String(r.teamId) === String(teamId));
  const rated = picks.filter((r) => r[key] !== null && r[key] !== undefined);
  const best = rated.reduce((a, r) => (a === null || r[key] > a[key] ? r : a), null);
  const worst = rated.reduce((a, r) => (a === null || r[key] < a[key] ? r : a), null);
  return {
    picks,
    steal: best && (plain || best[key] > 0) ? best : null,
    miss: worst && (plain || worst[key] < 0) ? worst : null,
  };
}

// ------------------------------------------------------------ the perfect draft
//
// Tim, 2026-10-22: "could you add a hypothetical "perfect draft" that
// automatically selects the most currently valuable players that you could've
// drafted for that round, and then shifts all the players down to even out the
// draft? Make sure it only selects the player that was between that pick and
// your current pick. For example, I picked Omarian Hampton at 14 and Jenty at
// 27. The perfect draft simply chooses the player with the highest value
// between position 12-26 and shifts all the players down accordingly. this
// means that I would hypothetically choose Walker (pos 23), and positions 14-22
// would shift so that it all lines up acordingly."
//
// And, after the first build re-drafted every team (Tim, 2026-10-22: "What I
// wanted was that the perfect draft is rhetrospectively chosen based on the
// curren't player's value and optimized only for the current user selected.
// It's basically trying to say that if the user that is currently selected
// drafted the best ("best" based on current player value), for each round of
// the draft that they were actually in, what would their team look like?"):
//
// ONLY THE SELECTED TEAM picks, and (first build, 2026-10-22) it picked one
// pick at a time: at its pick P, the man worth most from P to its next pick.
// ("include youre next draft position as a potential selection. This will
// hopefully remove "traps" where the user picks twice in a row so the
// calculation just keeps the origional first pick.")
//
// THE TRUE MAXIMUM, AND THREE WAYS TO MEASURE "PERFECT" (Tim, 2026-11-29:
// "could you also improve our algorithm with the perfect draft to optimize for
// the absolute max value we could get, assuming reasonable decisions from the
// other users? … make a couple different settings on how to measure "perfect".
// for now, make it so You can optimize for max value (what we talked about),
// or maximum lowest weekly score (making the the lowest weekly score you would
// get if you played the specific players with the highest proj, and were
// limited by the positions. (this is more realistic because you have to
// ballence position in the draft with your team, not just select the players
// with the highest value). Also allow to filter "perfect" by highest avg
// scoring (if you played the players with the highest proj on your team each
// week.)"). docs/perfect-draft-plan.md.
//
// WHO IS AVAILABLE ("reasonable decisions from the other users"), the same for
// every goal: the other managers get no hindsight. They keep drafting in the
// order they really did — each takes the earliest man of the real order still
// on the board. At each of its own picks the selected team may take ANY man
// still on the board; the men it passes over each slide one pick later
// (`shiftUp`'s move), so every slot stays filled and the others keep their
// order. NO MAN'S NUMBERS CHANGE: only where he sits on the board.
//
// THE RULE THAT FOLLOWS (`fits`): number the men by where they were really
// taken. A team picking at p1 < p2 < … < pk can finish with a set of k men if
// and only if, for every j, at most j − 1 of them were really taken before
// pick pj — it cannot end up holding two men who were both gone by its second
// pick. tests/test-perfect-draft.mjs proves it against every re-draft played
// out pick by pick.
//
//   'value'  MOST VALUE: the largest summed worth. EXACT. The rule is a nest of
//            "at most j − 1 of the first pj − 1 men" limits (a laminar matroid),
//            where going through the men from the highest worth down and
//            keeping each one that still fits is the true maximum. Of equals,
//            the team's own picks first, then the earlier man, so nothing moves
//            needlessly.
//   'low'    BEST WORST WEEK: the roster whose lowest weekly score is highest.
//   'avg'    BEST AVERAGE WEEK: the roster whose average weekly score is highest.
//            A week's score is `rosterWeeks`: the men drafted are held all
//            season, ESPN's projection picks the best legal lineup (`lineupOf`,
//            the what-if's own), a played week scores what that lineup scored
//            and a week to come its projection. Neither has a simple rule, so
//            they are SEARCHED (`perfectSearchSteps`): BEST FOUND, not proven.

/** The three ways to measure "perfect", as stored. */
export const PERFECT_GOALS = ['value', 'low', 'avg'];

const sameTeam = (a, b) => String(a) === String(b);
/** Ids in one fixed order, so a roster's lineups never depend on the order it was handed in. */
const idOrder = (a, b) => (Number(a) - Number(b)) || String(a).localeCompare(String(b));

/** The draft in pick order, and the team's slots as places in that order (a man's place: where he was really taken). */
function seatsOf(picks, teamId) {
  const slots = (picks || []).slice().sort((a, b) => a.overall - b.overall);
  const mine = [];
  slots.forEach((p, i) => { if (sameTeam(p.teamId, teamId)) mine.push(i); });
  return { slots, mine };
}

/** THE RULE, on places in ascending order: the j-th man is not from before the team's j-th slot. */
const fits = (sorted, mine) => sorted.length <= mine.length && sorted.every((r, j) => r >= mine[j]);

/** `sorted` with `m` put in its place (a new array). */
function withMan(sorted, m) {
  const out = sorted.slice();
  let i = out.length;
  while (i > 0 && out[i - 1] > m) i--;
  out.splice(i, 0, m);
  return out;
}

/**
 * The draft played out: at its j-th slot the team takes the man from place
 * `seq[j]`; every other slot takes the earliest man still on the board.
 * @returns {number[]|null} slot -> the place its man came from; null when a man
 *   the team wants is already gone
 */
function playOut(n, mine, seq) {
  const taken = new Uint8Array(n);
  const men = new Array(n);
  let head = 0;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (j < mine.length && mine[j] === i) {
      const m = seq[j++];
      if (!(m >= 0 && m < n) || taken[m]) return null;
      taken[m] = 1;
      men[i] = m;
    } else {
      while (taken[head]) head++;
      taken[head] = 1;
      men[i] = head;
    }
  }
  return men;
}

/**
 * WHICH OF ITS PICKS TAKES WHOM, for a set the rule allows: the seating nearest
 * the real draft. Pick by pick, the team's own man of that pick when it holds
 * him and the rest can still be had; else the earliest newcomer; else another
 * of its own men early. (The rest can be had when taking them earliest-first works.)
 */
function seat(n, mine, set) {
  const left = new Set(set);
  const homes = new Set(mine);
  const seq = [];
  for (let j = 0; j < mine.length; j++) {
    const rest = [...left].sort((a, b) => a - b);
    const tryInOrder = [
      ...(left.has(mine[j]) ? [mine[j]] : []),
      ...rest.filter((m) => !homes.has(m)),
      ...rest.filter((m) => homes.has(m) && m !== mine[j]),
    ];
    const took = tryInOrder.find((c) => playOut(n, mine, [...seq, c, ...rest.filter((m) => m !== c)]));
    if (took === undefined) return null;
    seq.push(took);
    left.delete(took);
  }
  return seq;
}

/** A roster's men as places in the real draft, ascending; null when it is not a roster of the team's size made of drafted men. */
function placesOf(slots, mine, ids) {
  const place = new Map(slots.map((p, i) => [String(p.playerId), i]));
  const set = new Set();
  for (const id of ids || []) {
    const at = place.get(String(id));
    if (at === undefined) return null;
    set.add(at);
  }
  return set.size === mine.length && (ids || []).length === mine.length ? [...set].sort((a, b) => a - b) : null;
}

/**
 * CAN THE TEAM FINISH WITH THESE MEN? (the rule above)
 * @param {Array<{overall:number, teamId:number, playerId:number}>} picks the real draft
 * @param {Array} ids as many drafted men as the team has picks
 */
export function perfectLegal(picks, teamId, ids) {
  const { slots, mine } = seatsOf(picks, teamId);
  const set = placesOf(slots, mine, ids);
  return Boolean(set) && fits(set, mine);
}

/**
 * THE BOARD ON WHICH THE TEAM ENDS WITH THESE MEN — `perfectOrder`'s shape.
 * Each of its own men it still holds stays at his own pick where that can be
 * (the earliest picks first), so only the men who must move do.
 * @returns {Array<object>|null} null when the rule does not allow the roster
 */
export function perfectBoard(picks, teamId, ids) {
  const { slots, mine } = seatsOf(picks, teamId);
  const set = placesOf(slots, mine, ids);
  if (!set || !fits(set, mine)) return null;
  const seq = seat(slots.length, mine, set);
  const men = seq && playOut(slots.length, mine, seq);
  if (!men) return null;
  return slots.map((p, i) => ({ ...p, playerId: slots[men[i]].playerId, from: slots[men[i]].overall }));
}

/**
 * MOST OF A FIGURE THE RULE ALLOWS, as places: the men from the highest figure
 * down, each kept when the set still fits. Of equals: the team's own picks,
 * then the earlier man.
 */
function bestSet(n, mine, figureAt) {
  const home = new Set(mine);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => {
    const fa = figureAt(a);
    const fb = figureAt(b);
    if (fa !== fb) return fb > fa ? 1 : -1;
    return (home.has(b) ? 1 : 0) - (home.has(a) ? 1 : 0) || a - b;
  });
  let chosen = [];
  for (const m of order) {
    if (chosen.length === mine.length) break;
    const trial = withMan(chosen, m);
    if (fits(trial, mine)) chosen = trial;
  }
  return chosen;
}

/**
 * The perfect draft's order for one team on MOST VALUE: the true maximum of
 * its picks' summed worth (see above).
 *
 * @param {Array<{overall:number, teamId:number, playerId:number}>} picks in pick order
 * @param {function(number):number|null} worthOf playerId -> what he is worth;
 *   a man with none is never taken over a man with one
 * @param {number|string} teamId the team that picks perfectly; no other does
 * @returns {Array<object>} one a slot, in pick order: the slot's own pick
 *   (overall, round, roundPick, teamId, bid, keeper) with the man who fills it
 *   (`playerId`) and where he was really taken (`from`, his overall pick)
 */
export function perfectOrder(picks, worthOf, teamId) {
  const { slots, mine } = seatsOf(picks, teamId);
  const worth = slots.map((p) => {
    const v = num(worthOf ? worthOf(p.playerId) : null);
    return v === null ? -Infinity : v;
  });
  const set = bestSet(slots.length, mine, (i) => worth[i]);
  return perfectBoard(picks, teamId, set.map((i) => slots[i].playerId)) || slots.map((p) => ({ ...p, from: p.overall }));
}

// ------------------------------------------------ a roster's weeks (goals 2, 3)

/** The weeks that count: those ESPN projected at least one of these men for. */
export function countedWeeks(weeks, manOf, ids) {
  const men = (ids || []).map((id) => (manOf ? manOf(id) : null)).filter(Boolean);
  return (weeks || []).filter((w) => men.some((m) => m.byWeek && m.byWeek[w] && num(m.byWeek[w].proj) !== null));
}

/** One man's week as `lineupOf` takes it: ESPN's projection picks the lineup, `counts` is what the week scores. */
const weekEntry = (id, m, w) => {
  const e = m.byWeek ? m.byWeek[w] : null;
  return { playerId: id, position: m.position, proj: e ? num(e.proj) : null, act: e ? num(e.counts) : null };
};

/**
 * A ROSTER HELD ALL SEASON, WEEK BY WEEK: each week the best legal lineup by
 * ESPN's projection (`lineupOf`) and what it scores — what it really scored in
 * a played week, its projection in a week to come.
 *
 * @param {Array} ids the men
 * @param {function(number):{position:string, byWeek:Object}|null} manOf a man's
 *   weeks: `byWeek[w] = {proj, act, counts, done}` (js/draft-page.js `assemble`)
 * @param {number[]} weeks the weeks that count (`countedWeeks`)
 * @param {number[]} slots one team's starting lineup
 * @returns {Array<{week:number, pts:number, proj:number, starters:Array}>}
 */
export function rosterWeeks(ids, manOf, weeks, slots) {
  const men = (ids || []).slice().sort(idOrder).map((id) => ({ id, m: manOf ? manOf(id) : null }))
    .filter((x) => x.m && x.m.position);
  return (weeks || []).map((w) => {
    const lu = lineupOf(men.map(({ id, m }) => weekEntry(id, m, w)), slots);
    return { week: w, pts: lu.act, proj: lu.proj, starters: lu.starters.map((s) => s.playerId) };
  });
}

/** What goals 2 and 3 are measured on: the lowest week, the average week (and the total, the weeks). */
export function rosterFigures(rows) {
  const pts = (rows || []).map((r) => num(r && r.pts)).filter((v) => v !== null);
  if (!pts.length) return { low: null, avg: null, total: 0, weeks: 0 };
  const total = pts.reduce((a, b) => a + b, 0);
  return { low: Math.min(...pts), avg: total / pts.length, total, weeks: pts.length };
}

// ------------------------------------ the weeks already played (the Draft room)
//
// Tim, 2026-11-30: "in the draft room, if you draft midway through the season,
// show what you would have scored each week if you played the player with the
// highest proj for all the weeks that have already finished."
//
// THE SAME WEEKLY LINEUPS as goals 2 and 3 (`rosterWeeks`), over the finished
// weeks only: each week the best legal lineup by that week's projection, scored
// with what those men really scored. An empty slot scores nothing, so the
// figures climb as the team fills. A man with no projection in a week sits that
// week out — his score never picks him.

/**
 * @param {Array} ids the men drafted so far
 * @param {function(number):{position:string, byWeek:Object}|null} manOf as `rosterWeeks`
 * @param {number[]} weeks the FINISHED weeks
 * @param {number[]} slots one team's starting lineup
 * @returns {{ rows: Array<{week:number, pts:number, starters:Array}>, avg: number|null, without: Array }}
 *   `avg` the plain average of those weeks; `without` the men with no weekly
 *   numbers at all, who are left out
 */
export function playedWeeks(ids, manOf, weeks, slots) {
  const rows = rosterWeeks(ids, manOf, weeks, slots).map(({ week, pts, starters }) => ({ week, pts, starters }));
  const without = (weeks || []).length ? (ids || []).filter((id) => {
    const m = manOf ? manOf(id) : null;
    return !m || !m.position || !weeks.some((w) => m.byWeek && m.byWeek[w] && num(m.byWeek[w].proj) !== null);
  }) : [];
  return { rows, avg: rosterFigures(rows).avg, without };
}

/**
 * WHOSE PICKS ARE MINE in a draft the room is following. The site's own team
 * for that league comes first: the one the connection holds (js/connection.js
 * `savedConfig().teamId`, what every page pre-picks "your team" from) when the
 * draft is the connected league's. Otherwise the room's own "your slot": the
 * team that made that pick of a snake's first round, once it has. Null when
 * neither says — an auction has no slots.
 *
 * @param {Object} o
 * @param {{type:string, picks:Array}|null} o.draft `parseDraft(...)`
 * @param {string|number} o.leagueId the league being followed
 * @param {number} o.slot the room's "your slot" (1 = first pick)
 * @param {{leagueId, teamId}|null} o.connection `savedConfig()`
 * @returns {number|null} the team id
 */
export function followedTeam({ draft, leagueId, slot, connection }) {
  const own = connectionTeam(connection, leagueId);
  if (own !== null) return own;
  if (!draft || draft.type !== 'snake') return null;
  const at = (draft.picks || []).find((p) => p.overall === Number(slot));
  return at ? at.teamId : null;
}

/** The connection's team, when the league being followed is the connected one; else null. */
function connectionTeam(connection, leagueId) {
  return connection && connection.teamId !== null && connection.teamId !== undefined && connection.teamId !== '' &&
    String(connection.leagueId) === String(leagueId) && Number.isFinite(Number(connection.teamId))
    ? Number(connection.teamId) : null;
}

/**
 * MY SLOT in a draft the room is following: the turn line's half of
 * `followedTeam`, so "Your next pick" and the roster speak of ONE team. When
 * the draft is the connected league's and a snake, the slot is the connection's
 * team's place in ESPN's own order (`draftSettings.pickOrder`; if ESPN sends no
 * order, that team's pick of round 1 once it is made), whatever number was
 * typed in Setup. In every other case the typed slot stands: another league,
 * no team chosen, an auction (it has no slots), an order not known yet.
 *
 * @param {Object} o
 * @param {Object|null} o.raw ESPN's draft payload (`espn.fetchDraft()`)
 * @param {string|number} o.leagueId the league being followed
 * @param {number} o.slot the slot typed in Setup (1 = first pick)
 * @param {{leagueId, teamId}|null} o.connection `savedConfig()`
 * @returns {{ slot:number, own:boolean }} `own`: the slot is ESPN's, not the typed one
 */
export function followedSlot({ raw, leagueId, slot, connection }) {
  const typed = { slot: Number(slot), own: false };
  const teamId = connectionTeam(connection, leagueId);
  const draft = parseDraft(raw);
  if (teamId === null || !raw || draft.type !== 'snake') return typed;
  const listed = raw.settings && raw.settings.draftSettings && raw.settings.draftSettings.pickOrder;
  const at = Array.isArray(listed) ? listed.map(Number).indexOf(teamId) : -1;
  if (at >= 0) return { slot: at + 1, own: true };
  const first = draft.picks.find((p) => p.round === 1 && p.teamId === teamId && p.roundPick > 0);
  return first ? { slot: first.roundPick, own: true } : typed;
}

/**
 * ONE KEY FOR A MAN BY NAME, for a pool that carries no ESPN ids (the practice
 * pool, js/draft-demo.js): lower case, letters and digits only, a trailing
 * Jr / Sr / II–V dropped, with his position. Null without a name.
 */
export function nameKey(name, position) {
  const words = String(name || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  while (words.length > 1 && /^(jr|sr|ii|iii|iv|v)$/.test(words[words.length - 1])) words.pop();
  return words.length ? `${words.join('')}|${position || ''}` : null;
}

/** `nameKey` -> ESPN id over these men. A key two men share finds neither: a wrong man's weeks are worse than none. */
export function nameIndex(men) {
  const index = new Map();
  const twice = new Set();
  for (const m of men || []) {
    const key = nameKey(m && m.name, m && m.position);
    if (key === null || m.playerId === null || m.playerId === undefined) continue;
    if (index.has(key) && index.get(key) !== m.playerId) twice.add(key);
    else index.set(key, m.playerId);
  }
  for (const key of twice) index.delete(key);
  return index;
}

// ------------------------------------------------------------- the search
//
// BEST WORST WEEK / BEST AVERAGE WEEK (rebuilt 2026-12-01; Tim: "there's some
// issues with the perfect draft when prioritizing points, especially with
// player's lower in the draft. It picks players with no value and don't ever
// start over better players or a second defence which would cover for the
// times the other defence does poorly"). docs/perfect-draft-plan.md §7.
//
// WHAT IS COMPARED, in this order (`full` below; a later figure only ever breaks a tie):
//   1 the goal's figure (the lowest week, or the season total = the average)
//   2 best worst week only: the season total
//   3 COVER: for every week and every starting spot in turn, the week again
//     with that spot's man out, added up. The wire is there to fall back on: at
//     each position a man projected for, and scoring, the league's frozen
//     waiver line. So a man below the line adds nothing, and a second defence,
//     quarterback or back who would be played over the wire does. It is decided
//     on the projection and counts the score, as the goals' own lineups do. (A
//     floor under the SCORE instead would pay for a lucky week nobody would
//     have started him in: hindsight the goals never use.) Every spot of the
//     lineup counts once, so filling a hole never adds a term.
//   4 the men's Season value
// Only then NOTHING MOVES NEEDLESSLY: one of the team's own men takes a
// newcomer's place when none of the figures above falls.
//
// THE SEARCH. From each of a few rosters (the Most value answer, the real
// draft, the most season points) ONE MAN IS SWAPPED AT A TIME until no swap
// helps (`climb`). Then, `PERFECT_KICKS` times: two to four men are changed by a seeded
// dice and it climbs again; after a run with nothing better it sets off from a
// far-off roster. Best worst week first climbs, four times in five, on how far
// the weeks fall short of a mark a little over the best found (a worst week
// alone gives a climb nothing to follow: one man seldom lifts it, two or three
// do). Last, the best finish is polished on all the figures above with every
// swap of ONE man and of every PAIR (`polish`). No clock and no real dice in
// it: the same draft gives the same answer. BEST FOUND, not proven.
//
// EVERY LINEUP IS `lineupOf`'s: the men best projected first (ties in id
// order), the slots narrowest first, each taking the best man left. The search
// keeps them as numbers (`weekBook`), and a man coming in is walked down the
// slots: he takes the first one whose man he beats, who is then walked down the
// rest. That is the same greedy lineup with one man more, whatever the slots;
// the suite checks it against `lineupOf` set by set. The answer's figures are
// worked out afresh by `rosterWeeks`.
//
// IT RUNS IN SLICES (`perfectSearchSteps` is a generator) so a page can let the
// phone breathe between them; `perfectSearch` runs it straight through.

/** How many times the search is shaken, by goal. */
export const PERFECT_KICKS = { low: 1200, avg: 250 };
/** … how many shakes with nothing better before it sets off from elsewhere. */
const PERFECT_STALE = 25;
/** What Best worst week's first climb aims at: the best worst week found, and this much over it. */
const PERFECT_MARKS = [0.5, 3, 8, 15];
/** How many rosters level on the goal are polished. */
const PERFECT_LEVEL = 6;
const SEARCH_EPS = 1e-9;
const NO_RANK = 0x3fffffff;

function seededDice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * THE MEN'S WEEKS AS NUMBERS, and `lineupOf`'s lineups on them. A "book" is one
 * roster's lineups: `occ` (who fills each slot of each week, −1 nobody) and
 * `score` (each week's). Men are named by their place in `ids`.
 *
 * @param {Array} ids
 * @param {function} manOf as `rosterWeeks`
 * @param {number[]} weeks
 * @param {number[]} slots one team's starting lineup
 * @param {function(string):number|null} [waiverOf] position -> the league's frozen waiver line
 */
export function weekBook(ids, manOf, weeks, slots, waiverOf = null) {
  const n = ids.length;
  const W = weeks.length;
  const men = ids.map((id) => {
    const m = manOf ? manOf(id) : null;
    return m && m.position ? m : null;
  });
  // The slots as `optimalLineup` fills them, and the men of the wire: at each
  // position one more than the lineup could ever play, at its line every week.
  const spots = (slots || []).map((id, i) => ({ id, i, for: SLOT_ELIGIBILITY[id] || [] }))
    .filter((s) => s.for.length).sort((a, b) => a.for.length - b.for.length || a.i - b.i);
  const S = spots.length;
  const positions = [...new Set([...spots.flatMap((s) => s.for), ...men.filter(Boolean).map((m) => m.position)])];
  const P = positions.length;
  const wire = [];
  positions.forEach((pos, p) => {
    const line = num(waiverOf ? waiverOf(pos) : null);
    const room = spots.filter((s) => s.for.includes(pos)).length;
    if (line !== null && room) for (let i = 0; i <= room; i++) wire.push({ p, line });
  });
  const N = n + wire.length;
  const posOf = new Int32Array(N);
  const may = new Uint8Array(P * S);
  positions.forEach((pos, p) => spots.forEach((s, j) => { if (s.for.includes(pos)) may[p * S + j] = 1; }));
  for (let i = 0; i < N; i++) posOf[i] = i < n ? (men[i] ? positions.indexOf(men[i].position) : -1) : wire[i - n].p;

  const rank = new Int32Array(W * N).fill(NO_RANK);
  const pts = new Float64Array(W * N);
  const canon = ids.map((_, i) => i).sort((a, b) => idOrder(ids[a], ids[b]));
  weeks.forEach((w, wi) => {
    const list = [];
    for (const i of canon) {
      if (!men[i]) continue;
      const e = weekEntry(ids[i], men[i], w);
      if (e.proj === null) continue;
      pts[wi * N + i] = e.act ?? 0;
      list.push({ i, proj: e.proj });
    }
    wire.forEach((x, j) => { pts[wi * N + n + j] = x.line; list.push({ i: n + j, proj: x.line }); });
    list.sort((a, b) => b.proj - a.proj).forEach((x, r) => { rank[wi * N + x.i] = r; });
  });

  const line = new Int32Array(N + S);
  const at = new Int32Array(N + S);
  const pick = new Int32Array(S);
  /** The week's lineup of the men in `line` (best first, `c` of them): each slot's man in `pick` as a place in `line`, his slot in `at`. */
  const fill = (wi, c) => {
    const b = wi * N;
    let total = 0;
    for (let z = 0; z < c; z++) at[z] = S;
    for (let s = 0; s < S; s++) {
      pick[s] = -1;
      for (let z = 0; z < c; z++) {
        if (at[z] !== S || !may[posOf[line[z]] * S + s]) continue;
        pick[s] = z;
        at[z] = s;
        total += pts[b + line[z]];
        break;
      }
    }
    return total;
  };
  const sortIn = (b, c, i) => {
    const r = rank[b + i];
    if (r === NO_RANK) return c;
    let z = c;
    while (z > 0 && rank[b + line[z - 1]] > r) { line[z] = line[z - 1]; z--; }
    line[z] = i;
    return c + 1;
  };

  const slotOf = new Int32Array(N);
  // (By slot: the positions it takes, as numbers.)
  const takes = spots.map((s) => Int32Array.from(s.for.map((pos) => positions.indexOf(pos))));
  const barsOf = (bk, wi) => {
    const o = wi * P;
    for (let p = 0; p < P; p++) bk.bar[o + p] = -1;
    for (let s = 0; s < S; s++) {
      const y = bk.occ[wi * S + s];
      const r = y < 0 ? NO_RANK : rank[wi * N + y];
      const of = takes[s];
      for (let q = 0; q < of.length; q++) if (r > bk.bar[o + of[q]]) bk.bar[o + of[q]] = r;
    }
  };

  return {
    n, W, P, posOf,
    book: () => ({ occ: new Int32Array(W * S), score: new Float64Array(W), bar: new Int32Array(W * P) }),
    known: (i) => men[i] !== null,
    /** A roster's lineups, from nothing. */
    make(bk, set) {
      for (let wi = 0; wi < W; wi++) {
        let c = 0;
        for (let q = 0; q < set.length; q++) c = sortIn(wi * N, c, set[q]);
        bk.score[wi] = fill(wi, c);
        for (let s = 0; s < S; s++) bk.occ[wi * S + s] = pick[s] < 0 ? -1 : line[pick[s]];
      }
    },
    copy(to, from) { to.occ.set(from.occ); to.score.set(from.score); },
    /** What a man must be ranked above, by week and position, to get into the lineup at all. */
    bars(bk) { for (let wi = 0; wi < W; wi++) barsOf(bk, wi); },
    /** Into `to`: `from` (the book of `set`, its bars made) with man `out` gone: his place goes to the best man left, whose own place goes to the next, … */
    takeOut(to, from, set, out) {
      to.occ.set(from.occ);
      to.score.set(from.score);
      to.bar.set(from.bar);
      for (let wi = 0; wi < W; wi++) {
        const b = wi * N;
        let t = 0;
        while (t < S && from.occ[wi * S + t] !== out) t++;
        if (t === S) continue;
        for (let q = 0; q < set.length; q++) slotOf[set[q]] = S;
        for (let s = 0; s < S; s++) if (from.occ[wi * S + s] >= 0) slotOf[from.occ[wi * S + s]] = s;
        let last = out;
        for (let s = t; s < S && last >= 0; s++) {
          if (from.occ[wi * S + s] !== last) continue;
          let next = -1;
          let r = NO_RANK;
          for (let q = 0; q < set.length; q++) {
            const m = set[q];
            if (slotOf[m] > s && rank[b + m] < r && may[posOf[m] * S + s]) { next = m; r = rank[b + m]; }
          }
          to.occ[wi * S + s] = next;
          last = next;
        }
        to.score[wi] += (last < 0 ? 0 : pts[b + last]) - pts[b + out];
        barsOf(to, wi);
      }
    },
    /** What the week scores with man `x` come in (the book, and its bars, as they are). */
    withIn(bk, wi, x) {
      const b = wi * N;
      if (rank[b + x] >= bk.bar[wi * P + posOf[x]]) return bk.score[wi];
      let c = x;
      for (let s = 0; s < S; s++) {
        if (!may[posOf[c] * S + s]) continue;
        const y = bk.occ[wi * S + s];
        if (y < 0) return bk.score[wi] + pts[b + x];
        if (rank[b + c] < rank[b + y]) c = y;
      }
      return c === x ? bk.score[wi] : bk.score[wi] + pts[b + x] - pts[b + c];
    },
    /** Man `x` put into the book for good (its bars are then stale). */
    bringIn(bk, x) {
      for (let wi = 0; wi < W; wi++) {
        const b = wi * N;
        if (rank[b + x] === NO_RANK) continue;
        let c = x;
        let out = true;
        for (let s = 0; s < S; s++) {
          if (!may[posOf[c] * S + s]) continue;
          const y = bk.occ[wi * S + s];
          if (y >= 0 && rank[b + c] >= rank[b + y]) continue;
          bk.occ[wi * S + s] = c;
          if (y < 0) { out = false; break; }
          c = y;
        }
        if (!out) bk.score[wi] += pts[b + x];
        else if (c !== x) bk.score[wi] += pts[b + x] - pts[b + c];
      }
    },
    /** COVER, as above. */
    cover(set) {
      let sum = 0;
      for (let wi = 0; wi < W; wi++) {
        const b = wi * N;
        let c = 0;
        for (let q = 0; q < set.length; q++) c = sortIn(b, c, set[q]);
        for (let i = n; i < N; i++) c = sortIn(b, c, i);
        const total = fill(wi, c);
        for (let t = 0; t < S; t++) {
          sum += total;
          const gone = pick[t];
          if (gone < 0) continue;
          // His place goes to the best man left, whose own place goes to the next, …
          let last = gone;
          for (let s = t; s < S; s++) {
            if (pick[s] !== last) continue;
            let next = -1;
            for (let z = 0; z < c; z++) if (at[z] > s && may[posOf[line[z]] * S + s]) { next = z; break; }
            last = next;
            if (next < 0) break;
          }
          sum += (last < 0 ? 0 : pts[b + line[last]]) - pts[b + line[gone]];
        }
      }
      return sum;
    },
  };
}

/**
 * The search, a slice at a time.
 *
 * @param {Object} o
 * @param {Array} o.picks the real draft
 * @param {number|string} o.teamId the team that re-drafts
 * @param {'value'|'low'|'avg'} o.goal
 * @param {function} o.manOf as `rosterWeeks`
 * @param {number[]} o.weeks the weeks that count
 * @param {number[]} o.slots one team's starting lineup
 * @param {function(number):number|null} [o.worthOf] what Most value adds up (a start, the 'value' answer, the last tie-break)
 * @param {function(string):number|null} [o.waiverOf] position -> its frozen waiver line (cover; without it an empty spot is worth nothing)
 * @param {number} [o.kicks] shakes (`PERFECT_KICKS`)
 * @yields {number} how many slices are done
 * @returns {{ goal:string, ids:Array, low:number|null, avg:number|null, total:number, weeks:number, slices:number, cover:number|null }}
 *   `ids` in the order the men were really taken; the figures are `rosterFigures(rosterWeeks(ids, …))`
 */
export function* perfectSearchSteps({ picks, teamId, goal = 'low', manOf, weeks, slots, worthOf = null, waiverOf = null, kicks = null, seed = 1 }) {
  const { slots: seats, mine } = seatsOf(picks, teamId);
  const n = seats.length;
  const k = mine.length;
  const W = (weeks || []).length;
  const idAt = seats.map((p) => p.playerId);
  let slices = 0;
  let B = null;
  const answer = (set) => {
    const ids = set.map((i) => idAt[i]);
    return { goal, ids, ...rosterFigures(rosterWeeks(ids, manOf, weeks, slots)), slices, cover: B ? B.cover(set) : null };
  };
  const worth = seats.map((p) => {
    const v = num(worthOf ? worthOf(p.playerId) : null);
    return v === null ? -Infinity : v;
  });
  const byWorth = worthOf ? bestSet(n, mine, (i) => worth[i]) : mine.slice();
  if (goal === 'value' || !k || !W) return answer(byWorth);

  B = weekBook(idAt, manOf, weeks, slots, waiverOf);
  const low = goal === 'low';
  const dice = seededDice(seed);
  const bk = B.book();
  const two = B.book();
  const held = B.book();
  const order = new Int32Array(W);
  const inRoster = new Uint8Array(n);

  /** The earliest place a set one or more short may still take a man from (THE RULE, `fits`). */
  const earliest = (rest) => {
    let from = mine[0];
    let c = 0;
    for (let j = 0; j < k; j++) {
      while (c < rest.length && rest[c] < mine[j]) c++;
      if (c >= j) from = mine[j];
    }
    return from;
  };
  /** A book's goal: what it maximises (`lo`; best average week has none), and the season total. */
  const goalOf = (score) => {
    let lo = low ? Infinity : 0;
    let tot = 0;
    for (let wi = 0; wi < W; wi++) { tot += score[wi]; if (low && score[wi] < lo) lo = score[wi]; }
    return { lo, tot };
  };
  /** > 0: goal a is better, < 0 b is, 0 they are level. */
  const overGoal = (a, b) => (a.lo > b.lo + SEARCH_EPS ? 1 : a.lo < b.lo - SEARCH_EPS ? -1
    : a.tot > b.tot + SEARCH_EPS ? 1 : a.tot < b.tot - SEARCH_EPS ? -1 : 0);
  /** The weakest weeks first, so a swap that cannot help is dropped at once. */
  const weakestFirst = (score) => {
    for (let wi = 0; wi < W; wi++) {
      let z = wi;
      while (z > 0 && score[order[z - 1]] > score[wi]) { order[z] = order[z - 1]; z--; }
      order[z] = wi;
    }
  };
  /** Book `b` with man `x` in: its goal in `got`; false when it is below `floor`'s lowest week. */
  const got = { lo: 0, tot: 0 };
  const tryIn = (b, x, floor) => {
    let lo = low ? Infinity : 0;
    let tot = 0;
    for (let q = 0; q < W; q++) {
      const s = B.withIn(b, order[q], x);
      tot += s;
      if (low && s < lo) { if (s < floor - SEARCH_EPS) return false; lo = s; }
    }
    got.lo = lo;
    got.tot = tot;
    return true;
  };
  /** How far the weeks fall short of a mark (as they are, or squared). */
  const short = (d, squared) => (d <= 0 ? 0 : squared ? d * d : d);

  /**
   * The climb from one roster: `{ set, g }` when no single swap helps. With a
   * `mark` (best worst week) it climbs on how little the weeks fall short of it.
   */
  function* climb(start, mark = null, squared = false) {
    let cur = start;
    B.make(held, cur);
    B.bars(held);
    let g = goalOf(held.score);
    let gap = 0;
    if (mark !== null) for (let wi = 0; wi < W; wi++) gap += short(mark - held.score[wi], squared);
    let idle = 0;
    let at = Math.floor(dice() * k);
    while (idle < k) {
      const out = cur[at++ % k];
      const rest = cur.filter((m) => m !== out);
      for (const m of cur) inRoster[m] = 1;
      B.takeOut(bk, held, cur, out);
      if (low) weakestFirst(bk.score);
      else for (let wi = 0; wi < W; wi++) order[wi] = wi;
      let best = -1;
      for (let x = earliest(rest); x < n; x++) {
        if (inRoster[x] || !B.known(x)) continue;
        if (mark !== null) {
          let t = 0;
          for (let q = 0; q < W && t < gap; q++) t += short(mark - B.withIn(bk, order[q], x), squared);
          if (t < gap - SEARCH_EPS) { gap = t; best = x; }
        } else if (tryIn(bk, x, g.lo) && overGoal(got, g) > 0) {
          g = { lo: got.lo, tot: got.tot };
          best = x;
        }
      }
      for (const m of cur) inRoster[m] = 0;
      if (best >= 0) {
        cur = withMan(rest, best);
        B.make(held, cur);
        B.bars(held);
        idle = 0;
      } else idle++;
      yield ++slices;
    }
    return { set: cur, g };
  }

  /** One man out and another the rule allows in, by the dice. */
  const shake = (set) => {
    const gone = Math.floor(dice() * k);
    const rest = set.filter((_, i) => i !== gone);
    const free = [];
    for (let x = earliest(rest); x < n; x++) if (!rest.includes(x) && B.known(x)) free.push(x);
    return free.length ? withMan(rest, free[Math.floor(dice() * free.length)]) : set;
  };

  /** Everything that is compared, and how (see the top). */
  const full = (set, g) => ({ set, g, cover: B.cover(set), value: set.reduce((a, i) => a + (worth[i] === -Infinity ? 0 : worth[i]), 0) });
  const fullOf = (set) => { B.make(bk, set); return full(set, goalOf(bk.score)); };
  const beats = (a, b) => {
    const o = overGoal(a.g, b.g);
    if (o) return o > 0;
    if (Math.abs(a.cover - b.cover) > 1e-6) return a.cover > b.cover;
    return a.value > b.value + SEARCH_EPS;
  };

  /** Every swap of one man, on everything that is compared, until none helps. */
  function* polishOne(start) {
    let cur = start;
    for (let idle = 0, at = 0; idle < k; at++) {
      const before = cur;
      const rest = cur.set.filter((_, i) => i !== at % k);
      B.make(two, rest);
      B.bars(two);
      for (let wi = 0; wi < W; wi++) order[wi] = wi;
      if (low) weakestFirst(two.score);
      for (let x = earliest(rest); x < n; x++) {
        if (before.set.includes(x) || !B.known(x)) continue;
        if (!tryIn(two, x, cur.g.lo) || overGoal(got, cur.g) < 0) continue;
        const trial = full(withMan(rest, x), { lo: got.lo, tot: got.tot });
        if (beats(trial, cur)) cur = trial;
      }
      idle = cur === before ? idle + 1 : 0;
      yield ++slices;
    }
    return cur;
  }

  /** Every swap of a pair as well, until none helps. */
  function* polishPairs(start) {
    let cur = start;
    const pairs = (k * (k - 1)) / 2;
    let i = 0;
    let j = 1;
    let tried = 0;
    for (let idle = 0; idle < pairs;) {
      const a = i;
      const b = j;
      if (++j >= k) { if (++i >= k - 1) i = 0; j = i + 1; }
      const before = cur;
      const rest = before.set.filter((_, q) => q !== a && q !== b);
      for (let x = earliest(rest); x < n; x++) {
        if (before.set.includes(x) || !B.known(x)) continue;
        B.make(bk, rest);
        B.bringIn(bk, x);
        B.bars(bk);
        for (let wi = 0; wi < W; wi++) order[wi] = wi;
        if (low) weakestFirst(bk.score);
        const withX = withMan(rest, x);
        for (let y = Math.max(x + 1, earliest(withX)); y < n; y++) {
          if (before.set.includes(y) || !B.known(y)) continue;
          if (!tryIn(bk, y, cur.g.lo) || overGoal(got, cur.g) < 0) continue;
          const trial = full(withMan(withX, y), { lo: got.lo, tot: got.tot });
          if (beats(trial, cur)) cur = trial;
        }
        if (++tried % 4 === 0) yield ++slices;
      }
      if (cur === before) idle++;
      else { cur = yield* polishOne(cur); idle = 0; }
    }
    return cur;
  }

  // THE STARTS, and the best finish among them.
  const starts = [];
  const seen = new Set();
  const addStart = (set) => {
    const s = set.slice().sort((a, b) => a - b);
    if (s.length !== k || !fits(s, mine) || seen.has(s.join())) return;
    seen.add(s.join());
    starts.push(s);
  };
  const points = idAt.map((id) => {
    const m = manOf ? manOf(id) : null;
    return m ? weeks.reduce((a, w) => a + (weekEntry(id, m, w).act ?? 0), 0) : 0;
  });
  addStart(byWorth);
  addStart(mine);
  addStart(bestSet(n, mine, (i) => points[i]));
  let best = null;
  let level = [];
  const take = (end) => {
    const o = best ? overGoal(end.g, best.g) : 1;
    if (o > 0) { best = end; level = [end]; }
    else if (o === 0 && level.length < PERFECT_LEVEL && !level.some((l) => l.set.join() === end.set.join())) level.push(end);
  };
  for (const s of starts) take(yield* climb(s));

  // THE SHAKES.
  const shakes = kicks ?? PERFECT_KICKS[goal] ?? 0;
  let cur = best;
  let stale = 0;
  for (let t = 0; t < shakes; t++) {
    let set = cur.set;
    for (let r = 2 + Math.floor(dice() * 3); r > 0; r--) set = shake(set);
    if (low && dice() < 0.8) {
      const mark = best.g.lo + PERFECT_MARKS[Math.floor(dice() * PERFECT_MARKS.length)];
      set = (yield* climb(set, mark, dice() < 0.5)).set;
    }
    const end = yield* climb(set);
    const o = overGoal(end.g, cur.g);
    if (o >= 0) cur = end;
    take(end);
    stale = o > 0 ? 0 : stale + 1;
    if (stale > PERFECT_STALE) {
      stale = 0;
      set = mine;
      for (let r = 0; r < 10; r++) set = shake(set);
      cur = yield* climb(set);
      take(cur);
    }
  }

  // THE POLISH: cover and Season value among the rosters level on the goal.
  let top = null;
  for (const l of level) {
    const end = yield* polishOne(fullOf(l.set));
    if (!top || beats(end, top)) top = end;
  }
  top = yield* polishPairs(top);

  // NOTHING MOVES NEEDLESSLY: one of the team's own men takes a newcomer's place when nothing above falls.
  for (const h of mine) {
    if (top.set.includes(h)) continue;
    yield ++slices;
    for (const m of top.set) {
      if (mine.includes(m)) continue;
      const set = withMan(top.set.filter((x) => x !== m), h);
      if (!fits(set, mine)) continue;
      const trial = fullOf(set);
      if (beats(top, trial)) continue;
      top = trial;
      break;
    }
  }
  return answer(top.set);
}

/** The search straight through (`perfectSearchSteps`). */
export function perfectSearch(o) {
  const it = perfectSearchSteps(o);
  for (;;) {
    const step = it.next();
    if (step.done) return step.value;
  }
}

/**
 * THE SHIFT, the one both the perfect draft and the what-if make: the man in
 * place `k` moves up to place `i`, and the men in places `i … k − 1` each slide
 * one place later, so every slot stays filled and the others keep their order.
 * Nothing moves when `k` is not after `i`. Changes `men` in place and returns it.
 */
export function shiftUp(men, i, k) {
  if (Number.isInteger(i) && Number.isInteger(k) && k > i && i >= 0 && k < men.length) {
    men.splice(i, 0, men.splice(k, 1)[0]);
  }
  return men;
}

/**
 * The review's rows as the perfect draft has them: each man in his new slot
 * (`overall`, `round`, `roundPick`, and the slot's team) and where he was
 * really taken (`from`). EVERY FIGURE OF HIS IS LEFT AS IT IS — `at`, expected
 * value, Value now, both differences — so he shows what he shows on Drafted.
 * Snake drafts only: an auction has no pick order.
 *
 * @param {ReturnType<typeof reviewDraft>} rv
 * @param {Array<object>} order `perfectOrder(...)`
 */
export function perfectRows(rv, order) {
  const byId = new Map(((rv && rv.rows) || []).map((r) => [r.playerId, r]));
  return (order || []).map((slot) => {
    const r = byId.get(slot.playerId);
    if (!r) return null;
    return {
      ...r,
      overall: slot.overall, round: slot.round, roundPick: slot.roundPick, teamId: slot.teamId, from: slot.from,
    };
  }).filter(Boolean);
}

// ------------------------------------------------------------------ what if
//
// Tim, 2026-10-26: "add a "what if" feature in the draft section where you can
// click on a single player while a user is selected, and then you can replace
// that player with any other player that was drafted after that player and the
// what if will calculate the outcomes as if that user drafted that player. Add
// a "what if" box underneath the draft board that shows each user's record, avg
// scoring, etc. do a similar thing to the perfect draft where the player they
// take, shift all the other players down between the two player so it lines up
// correctly. … allow the user to keep switching their draft picks with other
// players as much as they want. When they're done allow the player to go back
// to normal aswell. Add as many details as you can to the simulated season in
// the what if box."
//
// THE BOARD. A swap is `{overall, playerId}`: at that pick, its team takes that
// man, who was on the board LATER; the men in between each slide one pick later
// (`shiftUp`, the perfect draft's own shift). Swaps stack: each is made on the
// board the earlier ones left, in the order they were made, so undo is "drop
// the last one" and back to normal is "none". A swap whose man is not later on
// that board (an earlier swap moved him up past it) is skipped.
//
// THE SEASON. Every slot whose man changed is one change for the team that
// owns the slot: out goes the man it really drafted there, in comes the man
// the what-if puts there. Week by week, against the real schedule:
//   - THE ROSTER: the team's real squad that week, with each man it drafted
//     swapped for his what-if man — only in weeks it really still held him (a
//     man it traded or dropped takes his replacement with him), and only when
//     the new man is free that week: on nobody's squad, or on one losing him
//     to a swap that same week. Otherwise that swap is off for the week, so
//     no man ever plays for two teams.
//   - A PLAYED WEEK'S SCORE: the real score, plus what the change does to the
//     lineup — ESPN's own projections pick the best legal lineup of the squad
//     with the change and without it, and the difference between what those
//     two lineups ACTUALLY scored is added. An unchanged squad scores exactly
//     its real score; the manager's own choices stay in it. Injured reserve
//     is left out of both.
//   - A WEEK STILL TO COME (and the week under way): the best lineup's
//     projection, with and without the change, played out by the site's season
//     simulation (js/forecast.js `simulateSeason`: same spread, same seed for
//     both) for the playoff chance. Only played weeks make the record.
// Standings: win percentage (a tie half a win), then points for — ESPN's order,
// js/capture.js `standingsKey`.

const IR_SLOT = 21;

/**
 * The board after a list of swaps, in pick order: each slot's own pick with
 * the man who fills it (`playerId`) and where he was really taken (`from`) —
 * `perfectOrder`'s shape, so `perfectRows` and `boardOf` read it as they read that.
 *
 * @param {Array<{overall:number, teamId:number, playerId:number}>} picks the real draft
 * @param {Array<{overall:number, playerId:number}>} swaps in the order made
 */
export function whatIfOrder(picks, swaps) {
  const slots = (picks || []).slice().sort((a, b) => a.overall - b.overall);
  const from = new Map(slots.map((p) => [p.playerId, p.overall]));
  const men = slots.map((p) => p.playerId);
  for (const s of swaps || []) {
    const i = slots.findIndex((p) => p.overall === Number(s && s.overall));
    const k = men.findIndex((id) => String(id) === String(s && s.playerId));
    shiftUp(men, i, k);
  }
  return slots.map((p, i) => ({ ...p, playerId: men[i], from: from.get(men[i]) }));
}

/** The swaps of a list that `whatIfOrder` really makes (each on the board the ones before it left). */
export function whatIfApplied(picks, swaps) {
  const out = [];
  for (const s of swaps || []) {
    const order = whatIfOrder(picks, out);
    const i = order.findIndex((p) => p.overall === Number(s && s.overall));
    const k = order.findIndex((p) => String(p.playerId) === String(s && s.playerId));
    if (i >= 0 && k > i) out.push({ overall: Number(s.overall), playerId: order[k].playerId });
  }
  return out;
}

/** Who can be taken at a pick on a (what-if) board: every man after it, in board order. */
export function whatIfCandidates(order, overall) {
  const list = order || [];
  const i = list.findIndex((p) => p.overall === Number(overall));
  return i < 0 ? [] : list.slice(i + 1);
}

/**
 * Each team's changes: `Map<teamId, Array<{overall, out, in}>>` — at each of
 * its slots whose man the what-if changed, the man it really drafted (`out`)
 * and the what-if's man (`in`). A team with no change has no entry.
 */
export function whatIfChanges(picks, order) {
  const real = new Map((picks || []).map((p) => [p.overall, p]));
  const out = new Map();
  for (const slot of order || []) {
    const r = real.get(slot.overall);
    if (!r || String(r.playerId) === String(slot.playerId)) continue;
    const key = r.teamId;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push({ overall: slot.overall, out: r.playerId, in: slot.playerId });
  }
  return out;
}

/**
 * A week's swaps that are on: `Map<teamId, Array<{out, in}>>` — see "THE
 * SEASON" above. A swap is on when the team holds its `out` man that week and
 * its `in` man is free (on no squad, or leaving his own through a swap that is on).
 *
 * @param {Array<{id:number, players:Array<{playerId:number}>}>} teams the week's real squads
 * @param {Map<number, Array<{out:number, in:number}>>} changes `whatIfChanges(...)`
 */
export function whatIfWeekSwaps(teams, changes) {
  const holder = new Map();
  for (const t of teams || []) for (const p of t.players || []) holder.set(String(p.playerId), String(t.id));
  let on = [];
  for (const [teamId, list] of changes || []) {
    for (const c of list) if (holder.get(String(c.out)) === String(teamId)) on.push({ teamId, ...c });
  }
  for (;;) {
    const leaving = new Set(on.map((c) => String(c.out)));
    const keep = on.filter((c) => !holder.has(String(c.in)) || leaving.has(String(c.in)));
    if (keep.length === on.length) break;
    on = keep;
  }
  const out = new Map();
  for (const c of on) {
    if (!out.has(c.teamId)) out.set(c.teamId, []);
    out.get(c.teamId).push({ out: c.out, in: c.in });
  }
  return out;
}

/**
 * The best legal lineup by ESPN's projection (js/forecast.js `optimalLineup`),
 * with what it projected and what its men actually scored.
 * @param {Array<{playerId, position, proj, act}>} pool
 */
export function lineupOf(pool, slots) {
  const men = (pool || []).filter((p) => p && p.position && num(p.proj) !== null)
    .map((p) => ({ ...p, projected: p.proj }));
  const { starters } = optimalLineup(men, slots);
  return {
    starters,
    proj: starters.reduce((a, p) => a + p.proj, 0),
    act: starters.reduce((a, p) => a + (num(p.act) ?? 0), 0),
  };
}

/**
 * The season again, with the draft's changes — see "THE SEASON" above.
 *
 * @param {Object} o
 * @param {Array} o.teamIds
 * @param {Array<{week, homeId, awayId, homeScore, awayScore, final:boolean}>} o.games
 *   the regular season; `final` = the game is decided
 * @param {Map<number, Array>} o.rosters week -> that week's real squads (js/season.js shape)
 * @param {number[]} o.slots one team's starting lineup
 * @param {Map} o.changes `whatIfChanges(...)`
 * @param {function(number):{position:string, byWeek:Object}|null} o.manOf a drafted man's
 *   weeks: `byWeek[w] = {proj, act, counts, done}` (js/draft-page.js `assemble`)
 * @param {Object|null} [o.playoff] `{teams, weeks}`: how many make it, and the bracket's weeks
 * @param {number|null} [o.sigma] the league's spread; no sim without it
 * @returns {{ teams: Array, changed: Set, left: number, simulated: boolean }}
 *   one entry a team, in `teamIds` order: `{ teamId, real, whatIf, weeks }`;
 *   `real`/`whatIf` = `{ w, l, t, games, pf, pa, avg, best, worst, rank, pPlayoffs }`;
 *   `weeks` one a played or coming game: `{ week, oppId, final, real:{pts, opp, res},
 *   whatIf:{pts, opp, res}, delta, ins, outs }` (`ins`/`outs`: the swapped men
 *   with what they scored and whether the lineup started them)
 */
export function whatIfSeason({ teamIds, games, rosters, slots, changes, manOf, playoff = null, sigma = null, runs = 4000, seed = 1 }) {
  const ids = (teamIds || []).slice();
  const key = (id) => String(id);
  const weekCache = new Map();

  /** One week, both ways: per team `{ real, whatIf, ins, outs, swapped }` (lineups as `lineupOf`). */
  const weekOf = (w, final) => {
    const ck = `${w}|${final}`;
    if (weekCache.has(ck)) return weekCache.get(ck);
    const teams = (rosters && rosters.get(w)) || [];
    const on = whatIfWeekSwaps(teams, changes);
    const out = new Map();
    for (const t of teams) {
      const pool = (t.players || []).filter((p) => p && p.lineupSlotId !== IR_SLOT).map((p) => ({
        playerId: p.playerId,
        position: p.position,
        proj: num(final ? (p.done === true ? p.pregame : p.projected) : p.projected),
        act: final ? (num(p.actual) ?? 0) : null,
      }));
      const swaps = on.get(t.id) || on.get(Number(t.id)) || on.get(String(t.id)) || [];
      const outIds = new Set(swaps.map((s) => String(s.out)));
      const ins = swaps.map((s) => {
        const m = manOf ? manOf(s.in) : null;
        const e = m && m.byWeek ? m.byWeek[w] : null;
        return {
          playerId: s.in,
          position: (m && m.position) || '',
          proj: e ? num(final ? e.proj : e.counts) : null,
          act: final ? (e ? num(e.act) ?? 0 : 0) : null,
        };
      });
      const real = lineupOf(pool, slots);
      const wi = swaps.length ? lineupOf([...pool.filter((p) => !outIds.has(String(p.playerId))), ...ins], slots) : real;
      const startedIn = (lu, id) => lu.starters.some((s) => String(s.playerId) === String(id));
      out.set(key(t.id), {
        real, whatIf: wi, swapped: swaps.length > 0,
        ins: ins.map((p) => ({ playerId: p.playerId, act: p.act, proj: p.proj, start: startedIn(wi, p.playerId) })),
        outs: swaps.map((s) => {
          const p = pool.find((x) => String(x.playerId) === String(s.out)) || {};
          return { playerId: s.out, act: p.act ?? null, proj: p.proj ?? null, start: startedIn(real, s.out) };
        }),
      });
    }
    weekCache.set(ck, out);
    return out;
  };

  const blank = () => ({ w: 0, l: 0, t: 0, games: 0, pf: 0, pa: 0, best: null, worst: null });
  const stand = new Map(ids.map((id) => [key(id), { real: blank(), whatIf: blank(), weeks: [] }]));
  const changed = new Set();
  const remaining = { real: [], whatIf: [] };
  let left = 0;

  for (const g of games || []) {
    if (g.homeId === null || g.homeId === undefined || g.awayId === null || g.awayId === undefined) continue;
    const h = stand.get(key(g.homeId));
    const a = stand.get(key(g.awayId));
    if (!h || !a) continue;
    const wk = weekOf(g.week, g.final === true);
    const side = (id) => wk.get(key(id)) || null;
    const hs = side(g.homeId);
    const as = side(g.awayId);
    if (hs && hs.swapped) changed.add(key(g.homeId));
    if (as && as.swapped) changed.add(key(g.awayId));

    if (g.final !== true) {
      left++;
      for (const v of ['real', 'whatIf']) {
        remaining[v].push({
          week: g.week, homeId: g.homeId, awayId: g.awayId,
          homeProj: hs ? hs[v].proj : null, awayProj: as ? as[v].proj : null,
        });
      }
      for (const [me, mine, them, theirs] of [[h, hs, g.awayId, as], [a, as, g.homeId, hs]]) {
        me.weeks.push({
          week: g.week, oppId: them, final: false,
          real: { pts: mine ? mine.real.proj : null, opp: theirs ? theirs.real.proj : null, res: null },
          whatIf: { pts: mine ? mine.whatIf.proj : null, opp: theirs ? theirs.whatIf.proj : null, res: null },
          delta: mine ? mine.whatIf.proj - mine.real.proj : 0,
          ins: mine ? mine.ins : [], outs: mine ? mine.outs : [],
        });
      }
      continue;
    }

    const real = { home: num(g.homeScore) ?? 0, away: num(g.awayScore) ?? 0 };
    // A changed side: its real score plus what the change does to its lineup's actual points.
    const shift = (s) => (s && s.swapped ? s.whatIf.act - s.real.act : 0);
    const wi = { home: real.home + shift(hs), away: real.away + shift(as) };
    const res = (mine, theirs) => (mine > theirs + 1e-9 ? 'W' : theirs > mine + 1e-9 ? 'L' : 'T');
    for (const [me, mine, them, theirs, my, their] of [
      [h, hs, g.awayId, as, 'home', 'away'], [a, as, g.homeId, hs, 'away', 'home']]) {
      for (const v of ['real', 'whatIf']) {
        const pts = v === 'real' ? real[my] : wi[my];
        const opp = v === 'real' ? real[their] : wi[their];
        const s = me[v];
        const r = res(pts, opp);
        if (r === 'W') s.w++; else if (r === 'L') s.l++; else s.t++;
        s.games++;
        s.pf += pts;
        s.pa += opp;
        if (!s.best || pts > s.best.pts) s.best = { week: g.week, pts };
        if (!s.worst || pts < s.worst.pts) s.worst = { week: g.week, pts };
      }
      me.weeks.push({
        week: g.week, oppId: them, final: true,
        real: { pts: real[my], opp: real[their], res: res(real[my], real[their]) },
        whatIf: { pts: wi[my], opp: wi[their], res: res(wi[my], wi[their]) },
        delta: wi[my] - real[my],
        ins: mine ? mine.ins : [], outs: mine ? mine.outs : [],
      });
    }
  }

  // Ranks: the standings each way.
  for (const v of ['real', 'whatIf']) {
    const order = ids.slice().sort((x, y) => {
      const a = stand.get(key(x))[v];
      const b = stand.get(key(y))[v];
      return standingsKey(b, b.pf) - standingsKey(a, a.pf);
    });
    order.forEach((id, i) => {
      const s = stand.get(key(id))[v];
      s.rank = i + 1;
      s.avg = s.games ? s.pf / s.games : null;
    });
  }

  // The playoff chance, our model: the site's season simulation, both ways, same spread and seed.
  let simulated = false;
  for (const s of stand.values()) { s.real.pPlayoffs = null; s.whatIf.pPlayoffs = null; }
  if (playoff && Number.isFinite(sigma) && sigma > 0 && ids.length) {
    for (const v of ['real', 'whatIf']) {
      const banked = new Map(ids.map((id) => {
        const s = stand.get(key(id))[v];
        return [id, { wins: s.w + s.t / 2, pointsFor: s.pf }];
      }));
      const proj = new Map();
      for (const w of playoff.weeks || []) {
        const wk = weekOf(w, false);
        proj.set(w, new Map(ids.map((id) => [id, wk.has(key(id)) ? wk.get(key(id))[v].proj : null])));
      }
      const res = simulateSeason({
        teamIds: ids, banked, games: remaining[v], sigma, runs, seed,
        playoff: { teams: playoff.teams, weeks: playoff.weeks || [], proj },
      });
      if (!res) continue;
      simulated = true;
      for (const t of res.teams) stand.get(key(t.teamId))[v].pPlayoffs = t.pPlayoffs;
    }
  }

  return {
    teams: ids.map((id) => ({ teamId: id, ...stand.get(key(id)) })),
    changed, left, simulated,
  };
}

// ------------------------------------------------------------ the sample draft

/** What was expected of a sample man before the season, over the bar at his position. */
function sampleWorth(list, slots) {
  const pool = list.flatMap((t) => (t.players || []).map((p) => ({ position: p.position, total: num(p.seasonProjected) ?? 0 })));
  const bars = leagueBars(pool, slots, list.length);
  return (p) => (num(p.seasonProjected) ?? 0) - ((bars.get(p.position) || {}).bar || 0);
}

/**
 * The sample league's preseason ranks, which no one ever published: every man
 * in it best first by the same worth `sampleDraft` drafts on. `Map<playerId, rank>`.
 */
export function sampleRanks(teams, slots) {
  const list = teams || [];
  const worth = sampleWorth(list, slots);
  const all = list.flatMap((t) => t.players || []).slice().sort((a, b) => worth(b) - worth(a) || a.playerId - b.playerId);
  return new Map(all.map((p, i) => [p.playerId, i + 1]));
}

/**
 * A draft for the sample league, which never had one: a snake in the order the
 * teams are listed, each team taking its own men best first by what was
 * expected of them before the season (`seasonProjected` over the bar).
 *
 * @param {Array<{id:number, players:Array}>} teams week 1's squads
 * @param {number[]} slots one team's starting lineup
 * @returns {ReturnType<typeof parseDraft>}
 */
export function sampleDraft(teams, slots) {
  const list = teams || [];
  const worth = sampleWorth(list, slots);
  const lists = list.map((t) => (t.players || []).slice().sort((a, b) => worth(b) - worth(a) || a.playerId - b.playerId));
  const rounds = Math.max(0, ...lists.map((l) => l.length));
  const n = list.length;
  const picks = [];
  for (let r = 0; r < rounds; r++) {
    for (let k = 0; k < n; k++) {
      const col = r % 2 === 0 ? k : n - 1 - k;
      const p = lists[col][r];
      if (!p) continue;
      picks.push({
        overall: r * n + k + 1, round: r + 1, roundPick: k + 1,
        teamId: list[col].id, playerId: p.playerId, bid: null, keeper: false,
      });
    }
  }
  return { type: 'snake', done: true, order: list.map((t) => t.id), picks };
}
