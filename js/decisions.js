// Decisions review: replay the season as if one decision had gone the other way.
//
// Tim, 2026-10-05: "have a list of all the decisions they've made, and what
// would have happened if they hadn't made that that decision ... Because we
// know what every single player scored every single week, we can accurately
// create these 'mirror universes' as if they were real." Full ask, the contract
// and the replay rules: docs/decisions-review-plan.md.
//
// Pure functions only — no DOM, no fetching. The page assembles one `world`
// (rosters, games, moves and every named player's weekly points) and every
// display reads the one `mirror` object this file returns, so two charts can
// never disagree about the same hypothetical.
//
// HOW A MIRROR IS BUILT. The real week rosters are the baseline and are never
// rebuilt from the move list. The replay only tracks the players whose owner in
// the mirror DIFFERS from real life (the "divergence"), stamped with the week
// each difference starts to count. A week's mirror roster is the real roster
// with those few men taken out or put in. Two things follow, both wanted:
//   - a team-week the decision never reaches is the real one, to the decimal;
//   - a move ESPN's feed does not list (a commissioner edit) cannot corrupt
//     anything, because nothing depends on the feed being complete.
//
// IDS. Player and team ids are compared with ===, so `world` must use one type
// for each throughout (ESPN's numbers).
//
// THE WEEK IN PLAY (`world.partialWeek`). Tim, 2026-10-05: "Could you just
// display everything you're able to, like we do across the rest of the cite?"
// and, later that day: "just show what you have right now, so if my bench QB
// scored 8 more than my starter, then my dif should show +8, along with any of
// the other differences. If the information is partial (not all the bench
// players have played yet), then just put a little 'live' sign by the week
// number". The last week of `world.weeks` may be one ESPN has not closed: its
// rosters then carry `done` on every man (and his PRE-GAME projection), and so
// does `players.get(id).byWeek[week]`.
//
//   POINTS are always worked out. A man's VALUE that week is his score once he
//   has finished and his pre-game projection until then (the world carries no
//   game clock, so points so far are not blended in). `realTotal` is the points
//   the team's finished starters have (its real score once its matchup is
//   over); `total` is that plus, for each lineup change, the value of the man
//   in less the value of the man out. A starter carries `known` and `value`.
//
//   A RESULT COUNTS only when the game is final in both worlds — a score on
//   each side, and every starter of both teams finished in the real lineups
//   and in the mirror's. Any other game is left out of `games`, `flips` and
//   both `records`, is listed in `pending`, and its two team-weeks carry
//   `pending: true`.
//
//   `live: true` marks a team-week with anything still to come: a man on its
//   roster (real or mirror, bench included, IR left out) who has not finished,
//   or a pending matchup.
//
// Every other week is exactly what it was.
//
// ALL USERS. Tim, 2026-10-05: "add a button by the user selection that says
// 'all users'. This allows you to have all users to have done a reasonable
// lineup or perfect lineup and see the results." A lineup decision whose
// `teamId` is ALL_TEAMS sets EVERY team's lineup by the one rule, each from the
// roster it really had — the same per-team rules, the week in play included.
//
// AUTOMATIC DECISIONS. Tim, 2026-12-01: "if I don't have a QB after the trade,
// it assumes I just don't pick one up at all", and "keep any mistakes that that
// player made that don't relate to the specific "what if" change. If they do
// relate, assume the most reasonable, simple action." Only a slot whose real
// starter is gone, and the men received, are decided again, on that week's
// pre-game projections; a slot the team cannot fill is filled with a pickup off
// `world.wire` (the week's free agents) or, where that week's wire is not held,
// at `world.floors`, marked `estimated`. The rules: docs/decisions-review-plan.md,
// "Automatic decisions". `mirror(…, { automatic: false })` leaves them all out.
//
// Slot eligibility comes from js/espn.js rather than being restated here, for
// the reason js/forecast.js gives: a second copy of the table is how the flex
// quietly starts accepting a quarterback.

import { optimalLineup } from './forecast.js';
import { SLOT_ELIGIBILITY, SLOT_LABELS } from './espn.js';
import { slotFloor } from './floor.js';

/**
 * The noise constants, in one table so Tim can tune them by eye. They are
 * judgement, not measurement (the plan says so), which is why none of them is
 * buried in a formula.
 */
export const NOISE = {
  touchedPerWeek: 0.10,   // teams the decision touched: 0 in the first affected week, then this much a week
  otherFreeWeeks: 2,      // everyone else: this many affected weeks with no noise at all
  otherPerWeek: 0.03,     // ...then this much a week ("the longer the weeks, the more likely")
  freedPoints: 20,        // a freed player: points over a team's weakest replaceable starter that make noise 1
  freedMax: 0.6,          // ...capped here
  dim: 0.65,              // the page's dimming: opacity = 1 - dim * noise (display only, not used in here)
};

/** A lineup decision's `teamId` when it is every team's at once ("All users"). */
export const ALL_TEAMS = 'all';

const BENCH_SLOT = 20;
const IR_SLOT = 21;

/** "The mirror agrees with real life from here on" in a player's timeline. */
const REAL = Symbol('real');

const num = (v) => (Number.isFinite(v) ? v : 0);
// ESPN scores carry two decimals; rounding there stops 58 - 21 + 8 reading as
// 45.00000000000001 and, more to the point, stops a real tie being missed.
const round2 = (v) => Math.round(v * 100) / 100;
const sum = (list, key) => list.reduce((a, p) => a + num(p[key]), 0);
const isDone = (p) => p.done === true;
const gameKey = (g) => `${g.week}|${g.homeId}|${g.awayId}`;
const eligible = (slotId, position) => (SLOT_ELIGIBILITY[slotId] || []).includes(position);
const breadth = (slotId) => (SLOT_ELIGIBILITY[slotId] || []).length;

function teamLabel(world, teamId) {
  const t = (world.teams || []).find((x) => x.id === teamId);
  return t ? (t.name || t.teamName || `Team ${teamId}`) : `Team ${teamId}`;
}

function playerName(world, playerId) {
  const p = world.players && world.players.get(playerId);
  return (p && p.name) || `Player ${playerId}`;
}

function realRoster(world, teamId, week) {
  const list = (world.rosters && world.rosters.get(week)) || [];
  const entry = list.find((t) => t.id === teamId);
  return entry ? entry.players || [] : [];
}

/**
 * A team's real roster for a week — the list the what-if trade pickers offer.
 * It is the roster that week was SCORED with, so a trade "this week" swaps
 * exactly the men shown.
 *
 * @returns {Array} copies of the roster entries, [] when the week is not held
 */
export function rosterAt(world, teamId, week) {
  return realRoster(world, teamId, week).map((p) => ({ ...p }));
}

/**
 * A record from a list of games. Ties are their own number, as on Summary.
 *
 * @param {Array} games each with homeId/awayId/homeActual/awayActual/week
 * @param {*} teamId
 * @param {Iterable<number>} [weeks] count only these weeks (rule 5: a week
 *        counts only when every game in it is final)
 * @returns {{w:number, l:number, t:number}}
 */
export function recordOf(games, teamId, weeks = null) {
  const only = weeks ? new Set(weeks) : null;
  const rec = { w: 0, l: 0, t: 0 };
  for (const g of games || []) {
    if (only && !only.has(g.week)) continue;
    const r = resultOf(g, teamId);
    if (r === 'W') rec.w++;
    else if (r === 'L') rec.l++;
    else if (r === 'T') rec.t++;
  }
  return rec;
}

function resultOf(g, teamId) {
  const home = g.homeId === teamId;
  if (!home && g.awayId !== teamId) return null;
  const mine = home ? g.homeActual : g.awayActual;
  const theirs = home ? g.awayActual : g.homeActual;
  if (!Number.isFinite(mine) || !Number.isFinite(theirs)) return null;
  return mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
}

// ------------------------------------------------------------------- replay

/**
 * Rule 1: the week a move starts to count for one player. A man whose NFL game
 * had already kicked off when the move was made had his week settled on the
 * roster he was on, so the move counts for him from the next week. A bye (no
 * kickoff) counts from the week of the move.
 */
function effectiveWeek(world, playerId, move) {
  const p = world.players && world.players.get(playerId);
  const kick = p && p.byWeek && p.byWeek[move.week] ? p.byWeek[move.week].kickoff : null;
  return Number.isFinite(kick) && Number.isFinite(move.at) && kick <= move.at ? move.week + 1 : move.week;
}

function kindOf(move) {
  if (move.kind) return move.kind;
  if (move.trade) return 'trade';
  const a = (move.adds || []).length;
  const d = (move.drops || []).length;
  return a && d ? 'adddrop' : a ? 'add' : 'drop';
}

/**
 * Walk the real moves in time order with one of them undone (or a what-if
 * trade slipped in), tracking only the players whose mirror owner differs
 * from the real one.
 *
 * `owner` in a timeline entry is a team id, `null` (nobody has him in the
 * mirror) or REAL (the two worlds agree again).
 *
 * @returns {{timeline:Map, skipped:Array, firstWeek:number|null, touched:Set}}
 */
function replay(world, { undoMove = null, whatIf = null }) {
  const moves = world.moves || [];
  const now = new Map();        // playerId -> mirror owner, only where it differs from real
  const timeline = new Map();   // playerId -> [{ from, owner }] in time order
  const skipped = [];
  const touched = new Set();
  let firstWeek = null;

  const stamp = (pid, from, owner) => {
    if (!timeline.has(pid)) timeline.set(pid, []);
    timeline.get(pid).push({ from, owner });
  };
  const diverge = (pid, from, owner) => { now.set(pid, owner); stamp(pid, from, owner); };
  const agree = (pid, from) => { now.delete(pid); stamp(pid, from, REAL); };
  // The real move happens, the mirror one does not: the mirror keeps whoever
  // had him. If he had already diverged, his mirror owner simply stays put.
  const stay = (pid, from, realOwnerBefore) => { if (!now.has(pid)) diverge(pid, from, realOwnerBefore); };
  const affects = (week) => { if (firstWeek === null || week < firstWeek) firstWeek = week; };

  const tradeSides = (m) => (m.trade ? [
    ...(m.trade.gives || []).map((pid) => ({ pid, from: m.teamId })),
    ...(m.trade.gets || []).map((pid) => ({ pid, from: m.trade.withTeamId })),
  ] : []);

  // The decision itself: nothing in it happens in the mirror.
  const undo = (m) => {
    touched.add(m.teamId);
    if (m.trade) touched.add(m.trade.withTeamId);
    for (const { pid, from } of tradeSides(m)) { const e = effectiveWeek(world, pid, m); affects(e); stay(pid, e, from); }
    for (const pid of m.adds || []) { const e = effectiveWeek(world, pid, m); affects(e); stay(pid, e, null); }
    for (const pid of m.drops || []) { const e = effectiveWeek(world, pid, m); affects(e); stay(pid, e, m.teamId); }
  };

  // Rule 2: a later real move, item by item.
  const apply = (m) => {
    const sides = tradeSides(m);
    if (sides.length) {
      // A trade needs every man where it expects him, or none of it happens.
      const missing = sides.find(({ pid, from }) => now.has(pid) && now.get(pid) !== from);
      if (missing) {
        skipped.push({
          moveId: m.id, teamId: m.teamId, week: m.week, playerId: missing.pid, kept: [],
          reason: `${playerName(world, missing.pid)} was not on ${teamLabel(world, missing.from)}`,
        });
        touched.add(m.teamId);
        touched.add(m.trade.withTeamId);
        for (const { pid, from } of sides) stay(pid, effectiveWeek(world, pid, m), from);
      } else {
        for (const { pid } of sides) if (now.has(pid)) agree(pid, effectiveWeek(world, pid, m));
      }
    }
    let blocked = null;   // the first skipped add of this move, if any
    for (const pid of m.adds || []) {
      if (!now.has(pid)) continue;                       // free in both worlds: the add happens
      const holder = now.get(pid);
      // Free in the mirror, or already his: either way the two worlds agree again.
      if (holder === null || holder === m.teamId) { agree(pid, effectiveWeek(world, pid, m)); continue; }
      const entry = {
        moveId: m.id, teamId: m.teamId, week: m.week, playerId: pid, kept: [],
        reason: `${playerName(world, pid)} was not free (${teamLabel(world, holder)} still had them)`,
      };
      skipped.push(entry);
      if (!blocked) blocked = entry;
      touched.add(m.teamId);
    }
    for (const pid of m.drops || []) {
      if (blocked) {
        // Coordinator's rule, 2026-10-05: a manager whose pickup could not
        // happen would not have cut a man for nothing, so the drop beside a
        // skipped add does not happen either. He keeps whoever he holds in
        // the mirror; the move is listed once, naming the men kept.
        if (!now.has(pid) || now.get(pid) === m.teamId) {
          stay(pid, effectiveWeek(world, pid, m), m.teamId);
          blocked.kept.push(pid);
        }
        continue;
      }
      if (!now.has(pid)) continue;                       // held in both worlds: the drop happens
      const holder = now.get(pid);
      if (holder === null || holder === m.teamId) agree(pid, effectiveWeek(world, pid, m));
      // Otherwise he is not this team's to drop in the mirror: a no-op, and the
      // add beside it still stands (it was handled on its own above).
    }
  };

  // A what-if trade is placed after the last real move that counts for its
  // week, so the men swapped are exactly the ones on that week's rosters (the
  // pickers' lists) and a waiver add earlier that week is not undone by it.
  let whatIfAfter = -1;
  if (whatIf) {
    moves.forEach((m, i) => {
      const ids = [...tradeSides(m).map((s) => s.pid), ...(m.adds || []), ...(m.drops || [])];
      if (ids.some((pid) => effectiveWeek(world, pid, m) <= whatIf.week)) whatIfAfter = i;
    });
  }
  const runWhatIf = () => {
    touched.add(whatIf.teamId);
    touched.add(whatIf.withTeamId);
    affects(whatIf.week);
    for (const pid of whatIf.gives || []) diverge(pid, whatIf.week, whatIf.withTeamId);
    for (const pid of whatIf.gets || []) diverge(pid, whatIf.week, whatIf.teamId);
  };

  if (whatIf && whatIfAfter === -1) runWhatIf();
  moves.forEach((m, i) => {
    if (undoMove && m.id === undoMove.id) undo(m);
    else apply(m);
    if (whatIf && i === whatIfAfter) runWhatIf();
  });

  return { timeline, skipped, firstWeek, touched };
}

/** Who differs from real life in one week: playerId -> mirror owner (or null). */
function divergenceAt(timeline, week) {
  const out = new Map();
  for (const [pid, entries] of timeline) {
    let owner = REAL;
    for (const e of entries) if (e.from <= week) owner = e.owner;   // time order: the last one that counts wins
    if (owner !== REAL) out.set(pid, owner);
  }
  return out;
}

// ------------------------------------------------------------------ lineups

const asStarter = (p, slotId) => ({ p, slotId });

/**
 * Rule 3: the lineup of a team whose roster differs in the mirror, changed as
 * little as possible. Real starters still on the roster keep their slots; a
 * slot a departed starter left takes the highest-projected eligible man from
 * the bench (arrivals included); an arrival otherwise starts only if his
 * projection beats the weakest starter in a slot he can fill.
 *
 * @param {Array} real the real roster
 * @param {Array} kept real roster entries still on the mirror roster
 * @param {Array} arrivals men on the mirror roster who were not on the real one
 * @param {number[]} slots the league's lineup slots
 * @returns {Array<{p:object, slotId:number}>}
 */
function minimalLineup(real, kept, arrivals, slots) {
  const keptSet = new Set(kept);
  const realStarters = real.filter((p) => p.started);
  let lineup = realStarters.filter((p) => keptSet.has(p)).map((p) => asStarter(p, p.lineupSlotId));
  const vacated = realStarters.filter((p) => !keptSet.has(p)).map((p) => p.lineupSlotId)
    .sort((a, b) => breadth(a) - breadth(b));

  // IR-slot players are not eligible to start.
  const byProjection = (a, b) => num(b.projected) - num(a.projected) || (a.playerId > b.playerId ? 1 : -1);
  let pool = [...kept.filter((p) => !p.started && p.lineupSlotId !== IR_SLOT), ...arrivals].sort(byProjection);

  let hole = false;
  const filled = [];
  for (const slotId of vacated) {
    const pick = pool.find((p) => eligible(slotId, p.position));
    if (!pick) { hole = true; break; }
    pool = pool.filter((p) => p !== pick);
    filled.push(asStarter(pick, slotId));
  }

  if (hole) {
    // The plan is silent here: a vacated slot nobody on the bench can fill
    // (his WR left and the only spare men are backs, while a WR sits in the
    // FLEX). Leaving it empty would be a lineup no manager sets, so the kept
    // starters all still start but may shift slots to let the bench in.
    const KEEP = 1e6;   // a kept starter always outranks a bench man for a slot
    const bench = [...kept.filter((p) => !p.started && p.lineupSlotId !== IR_SLOT), ...arrivals].sort(byProjection);
    const cands = [
      ...lineup.map(({ p }) => ({ ref: p, position: p.position, projected: num(p.projected) + KEEP })),
      ...bench.map((p) => ({ ref: p, position: p.position, projected: num(p.projected) })),
    ];
    lineup = optimalLineup(cands, realStarters.map((p) => p.lineupSlotId)).starters.map((s) => asStarter(s.ref, s.slotId));
    pool = bench.filter((p) => !lineup.some((s) => s.p === p));
  } else {
    lineup = [...lineup, ...filled];
  }

  return seatArrivals(lineup, pool.filter((p) => arrivals.includes(p)), slots);
}

/** Arrivals not yet starting, best first: an empty league slot, else the weakest starter they out-project. */
function seatArrivals(lineup, waiting, slots) {
  for (const a of waiting) {
    // A league slot the team has nobody in at all is his for the taking.
    const open = slots.slice();
    for (const s of lineup) { const i = open.indexOf(s.slotId); if (i !== -1) open.splice(i, 1); }
    const empty = open.filter((slotId) => eligible(slotId, a.position)).sort((x, y) => breadth(x) - breadth(y))[0];
    if (empty !== undefined) { lineup.push(asStarter(a, empty)); continue; }

    let weakest = null;
    for (const s of lineup) {
      if (!eligible(s.slotId, a.position)) continue;
      if (!weakest || num(s.p.projected) < num(weakest.p.projected)) weakest = s;
    }
    if (weakest && num(a.projected) > num(weakest.p.projected)) {
      lineup = lineup.map((s) => (s === weakest ? asStarter(a, s.slotId) : s));
    }
  }
  return lineup;
}

// -------------------------------------------------------- automatic decisions

const canPlay = (p) => num(p.projected) > 0;

/**
 * The fewest starters that must shift for a man of `pool` to come in when
 * `slotId` is empty: breadth first, so the first answer moves the fewest; among
 * the answers that few, the best-projected man. Null when no shift does it.
 */
function shiftIn(lineup, slotId, pool) {
  let edge = [{ slotId, moves: [] }];
  const seen = new Set();
  while (edge.length) {
    const next = [];
    for (const at of edge) {
      for (const s of lineup) {
        if (seen.has(s) || !eligible(at.slotId, s.p.position) || s.slotId === at.slotId) continue;
        seen.add(s);
        next.push({ slotId: s.slotId, moves: [...at.moves, { s, to: at.slotId }] });
      }
    }
    let best = null;
    for (const at of next) {
      const p = pool.find((x) => eligible(at.slotId, x.position));
      if (p && (!best || num(p.projected) > num(best.p.projected))) best = { p, at };
    }
    if (best) {
      const to = new Map(best.at.moves.map((m) => [m.s, m.to]));
      return { p: best.p, lineup: [...lineup.map((s) => (to.has(s) ? asStarter(s.p, to.get(s)) : s)), asStarter(best.p, best.at.slotId)] };
    }
    edge = next;
  }
  return null;
}

/**
 * A free agent good enough to pass over your own man for the slot: projected at
 * least DOUBLE, and by 5 or more. Nobody starts a backup projected 2 with a man
 * at 17 free; anything closer, the bench is the simple action.
 */
const farBetter = (free, p) => num(free.projected) >= 2 * num(p.projected) && num(free.projected) >= num(p.projected) + 5;

/** No free agent was ever projected 20 (19.21 at most on 1241838), so a man above this can't be doubled. */
const CLOSE_TO_STARTER = 10;

/**
 * Rules 1-4 of "Automatic decisions": `minimalLineup`, where a man who cannot
 * play that week (0 projected) fills nothing, the fewest starters shift, and
 * `pickUp(slotId)` is asked for whoever is still missing. `pickUp(slotId, p)`
 * asks only for a man `farBetter` than `p`, who would come in otherwise.
 */
function automaticLineup(real, kept, arrivals, slots, pickUp) {
  const keptSet = new Set(kept);
  const realStarters = real.filter((p) => p.started);
  let lineup = realStarters.filter((p) => keptSet.has(p)).map((p) => asStarter(p, p.lineupSlotId));
  const vacated = realStarters.filter((p) => !keptSet.has(p)).map((p) => p.lineupSlotId)
    .sort((a, b) => breadth(a) - breadth(b));
  const byProjection = (a, b) => num(b.projected) - num(a.projected) || (a.playerId > b.playerId ? 1 : -1);
  const bench = [...kept.filter((p) => !p.started && p.lineupSlotId !== IR_SLOT), ...arrivals].sort(byProjection);
  let pool = bench.filter(canPlay);
  const take = (p) => { pool = pool.filter((x) => x !== p); };

  const empty = [];
  for (const slotId of vacated) {
    const p = pool.find((x) => eligible(slotId, x.position));
    const free = p && pickUp(slotId, p);
    if (free) lineup.push(asStarter(free, slotId));
    else if (p) { take(p); lineup.push(asStarter(p, slotId)); } else empty.push(slotId);
  }
  const wanting = [];
  for (const slotId of empty) {
    const got = shiftIn(lineup, slotId, pool);
    const free = got && pickUp(slotId, got.p);
    if (free) lineup.push(asStarter(free, slotId));
    else if (got) { take(got.p); lineup = got.lineup; } else wanting.push(slotId);
  }
  for (const slotId of wanting) {
    const p = pickUp(slotId);
    if (p) { lineup.push(asStarter(p, slotId)); continue; }
    // Nobody to be had: a man projected 0 stands in, sliding a starter if need be.
    const idle = bench.filter((x) => !lineup.some((s) => s.p === x));
    const own = idle.find((x) => eligible(slotId, x.position));
    if (own) lineup.push(asStarter(own, slotId));
    else lineup = (shiftIn(lineup, slotId, idle) || { lineup }).lineup;
  }
  return seatArrivals(lineup, bench.filter((p) => arrivals.includes(p) && !lineup.some((s) => s.p === p)), slots);
}

/** The order teams claim in: worst real record before `week`, fewer points, lower id. */
function waiverOrder(world, week) {
  const before = (world.games || []).filter((g) => g.week < week && Number.isFinite(g.homeActual) && Number.isFinite(g.awayActual));
  const of = new Map((world.teams || []).map((t) => {
    const r = recordOf(before, t.id);
    const games = r.w + r.l + r.t;
    const pts = before.reduce((a, g) => a + (g.homeId === t.id ? g.homeActual : g.awayId === t.id ? g.awayActual : 0), 0);
    return [t.id, { pct: games ? (r.w + r.t / 2) / games : 0, pts }];
  }));
  return (world.teams || []).map((t) => t.id).sort((a, b) =>
    of.get(a).pct - of.get(b).pct || of.get(a).pts - of.get(b).pts || (a > b ? 1 : -1));
}

/**
 * One week's men nobody has, in either world, best-projected first; null when
 * that week's wire is not held. A man a real manager dropped only after his game
 * kicked off was still that manager's.
 */
function freeAgents(world, week, div) {
  const wire = world.wire instanceof Map ? world.wire.get(week) : null;
  if (!wire) return null;
  const taken = new Set();
  for (const t of (world.rosters && world.rosters.get(week)) || []) for (const p of t.players || []) taken.add(p.playerId);
  for (const [pid, owner] of div) if (owner !== null) taken.add(pid);
  for (const m of world.moves || []) {
    if (m.week !== week) continue;
    for (const pid of m.drops || []) if (effectiveWeek(world, pid, m) > week) taken.add(pid);
  }
  return wire.filter((p) => canPlay(p) && !taken.has(p.playerId))
    .sort((a, b) => b.projected - a.projected || (a.playerId > b.playerId ? 1 : -1));
}

/**
 * Rule 4: the lineup a team "should" have set from the roster it really had.
 * `key` is 'projected' (reasonable) or 'actual' (perfect hindsight). The real
 * lineup is returned untouched whenever it already scores as well on `key`,
 * so a tie in projection counts as matching and shows no swap.
 */
function bestLineup(real, slots, key) {
  const realStarters = real.filter((p) => p.started);
  const realLineup = realStarters.map((p) => asStarter(p, p.lineupSlotId));
  // Real starters first: optimalLineup's sort is stable, so on an equal number
  // the man who really started keeps his place and no phantom swap is shown.
  const cands = [...realStarters, ...real.filter((p) => !p.started && p.lineupSlotId !== IR_SLOT)]
    .map((p) => ({ ref: p, position: p.position, projected: num(p[key]) }));
  const best = optimalLineup(cands, slots).starters.map((s) => asStarter(s.ref, s.slotId));
  const score = (lineup) => lineup.reduce((a, s) => a + num(s.p[key]), 0);
  return score(best) > score(realLineup) + 1e-9 ? best : realLineup;
}

/**
 * Hindsight in THE WEEK IN PLAY: the best lineup among what is known. Finished
 * men are ranked on their scores; a starter still playing is left where he is,
 * and a bench man still playing is never started — his score is not known.
 */
function hindsightSoFar(real, slots) {
  const realStarters = real.filter((p) => p.started);
  const realLineup = realStarters.map((p) => asStarter(p, p.lineupSlotId));
  const fixed = realStarters.filter((p) => !isDone(p));
  const open = slots.slice();
  for (const p of fixed) { const i = open.indexOf(p.lineupSlotId); if (i !== -1) open.splice(i, 1); }
  const cands = [...realStarters.filter(isDone), ...real.filter((p) => !p.started && p.lineupSlotId !== IR_SLOT && isDone(p))]
    .map((p) => ({ ref: p, position: p.position, projected: num(p.actual) }));
  const best = [
    ...fixed.map((p) => asStarter(p, p.lineupSlotId)),
    ...optimalLineup(cands, open).starters.map((s) => asStarter(s.ref, s.slotId)),
  ];
  const act = (lineup) => lineup.reduce((a, s) => a + (isDone(s.p) ? num(s.p.actual) : 0), 0);
  return act(best) > act(realLineup) + 1e-9 ? best : realLineup;
}

function lineupFor(real, slots, kind, inPlay = false) {
  const realLineup = real.filter((p) => p.started).map((p) => asStarter(p, p.lineupSlotId));
  const reasonable = bestLineup(real, slots, 'projected');
  if (kind === 'lineup-reasonable') return reasonable;
  if (inPlay) return hindsightSoFar(real, slots);
  // Hindsight can never do worse than what happened or than the projections'
  // pick; said outright rather than left to the solver, whose greedy fill is
  // only proven optimal for slot sets that nest.
  const act = (lineup) => lineup.reduce((a, s) => a + num(s.p.actual), 0);
  let best = bestLineup(real, slots, 'actual');
  if (act(reasonable) > act(best) + 1e-9) best = reasonable;
  return act(best) > act(realLineup) + 1e-9 ? best : realLineup;
}

/**
 * `inPlay`: the week in play, where a man still playing has no score to print.
 * He is then `known: false`, and `value` is what he counts for meanwhile.
 */
function shapeStarters(lineup, slots, realIds, inPlay = false) {
  const order = (slotId) => { const i = slots.indexOf(slotId); return i === -1 ? 99 : i; };
  return lineup
    .map(({ p, slotId }) => ({
      playerId: p.playerId, name: p.name, position: p.position,
      slot: SLOT_LABELS[slotId] ?? String(slotId), slotId,
      actual: inPlay && !isDone(p) ? null : num(p.actual), projected: num(p.projected),
      isNew: !realIds.has(p.playerId),
      // Off the wire to fill a slot the decision emptied; `estimated` is the
      // positional floor, where that week's wire is not held.
      ...(p.pickup ? { pickup: true } : {}),
      ...(p.estimated ? { estimated: true, noProj: true } : {}),
      // The feed sent no projection: he ranks as 0, and a page prints none.
      ...(Number.isFinite(p.projected) ? {} : { noProj: true }),
      ...(inPlay ? { done: isDone(p), known: isDone(p), value: valueNow(p) } : {}),
    }))
    .sort((a, b) => order(a.slotId) - order(b.slotId) || b.projected - a.projected || (a.playerId > b.playerId ? 1 : -1));
}

// ------------------------------------------------------------ the week in play

const partialWeekOf = (world) => (Number.isFinite(world.partialWeek) ? world.partialWeek : null);

/** A man's worth in the week in play: his score once finished, his pre-game projection until then. */
function valueNow(p) {
  return isDone(p) ? num(p.actual) : num(p.projected);
}

// ------------------------------------------------------------------- mirror

function resolve(world, decision) {
  const d = decision || {};
  if (d.kind === 'whatif-trade') return { mode: 'whatif', whatIf: d };
  if (d.kind === 'lineup-reasonable' || d.kind === 'lineup-perfect') return { mode: 'lineup', kind: d.kind, teamId: d.teamId, week: d.week ?? null };
  const moveId = d.moveId !== undefined ? d.moveId : (typeof d.id === 'string' && d.id.startsWith('move:') ? d.id.slice(5) : d.id);
  const undoMove = (world.moves || []).find((m) => m.id === moveId || String(m.id) === String(moveId));
  return undoMove ? { mode: 'undo', undoMove } : { mode: 'none' };
}

/**
 * One mirror universe: the season with one decision changed.
 *
 * @param {object} world see docs/decisions-review-plan.md, "The contract"
 * @param {object} decision an entry from `listDecisions` or `lineupDecision`, or
 *        `{ kind:'whatif-trade', week, teamId, withTeamId, gives, gets }`
 * @returns {{teams:Map, games:Array, flips:Array, records:Map, skipped:Array,
 *            noise:Map, over:Array, pending:Array, pickups:Array, asks:Array}} `asks`: the
 *            weeks whose free agents could change this. `over` (not in the plan's
 *            contract) lists the team-weeks left above `world.limits.roster`,
 *            for the note. `pending` is `[{ week, homeId, awayId }]`: the games
 *            of the week in play that are not final in both worlds yet (see
 *            "THE WEEK IN PLAY" at the top); [] in a world with no such week.
 */
export function mirror(world, decision, { automatic = true } = {}) {
  const plan = resolve(world, decision);
  const slots = world.slots || [];
  const weeks = world.weeks || [];
  const finalWeeks = new Set(weeks);
  const partial = partialWeekOf(world);
  const teamIds = (world.teams || []).map((t) => t.id);

  const { timeline, skipped, firstWeek, touched } = plan.mode === 'undo' || plan.mode === 'whatif'
    ? replay(world, plan)
    : { timeline: new Map(), skipped: [], firstWeek: null, touched: new Set() };

  const gameOf = (teamId, week) => (world.games || []).find((g) => g.week === week && (g.homeId === teamId || g.awayId === teamId));
  const teams = new Map(teamIds.map((id) => [id, { byWeek: {} }]));
  const over = [];
  const unfinished = new Set();   // in the week in play: teams starting a man still to finish, in either world
  const waiting = new Set();      // ...and teams with ANY man still to finish, bench included
  const divergence = new Map();
  const limit = world.limits && world.limits.roster;
  const pickups = [];
  const asks = new Set();
  let held = new Map();           // teamId -> the men it picked up last week

  for (const week of weeks) {
    const div = divergenceAt(timeline, week);
    divergence.set(week, div);

    // Who is on each mirror roster the decision reached.
    const reached = new Map();    // teamId -> { real, kept, arrivals }
    if (plan.mode !== 'lineup' && div.size) {
      for (const teamId of teamIds) {
        const real = realRoster(world, teamId, week);
        const kept = real.filter((p) => !div.has(p.playerId) || div.get(p.playerId) === teamId);
        const arrivals = arrivalsOf(world, teamId, week, real, div, week === partial);
        reached.set(teamId, { real, kept, arrivals });
      }
    }
    const automated = new Map();  // teamId -> the lineup with its pickups
    const holds = new Map();
    if (automatic && reached.size) {
      let pool;                   // the week's free agents, only once somebody asks
      const freeNow = () => (pool === undefined ? (pool = freeAgents(world, week, div)) : pool);
      const needy = waiverOrder(world, week).filter((id) => {
        const r = reached.get(id);
        if (r.kept.length === r.real.length && !r.arrivals.length) return false;
        let weak = false;         // a man of his would come in, and a far better one is free
        automated.set(id, automaticLineup(r.real, r.kept, r.arrivals, slots, (slotId, p) => {
          if (!p) return null;
          if (num(p.projected) <= CLOSE_TO_STARTER) {
            asks.add(week);
            const x = (freeNow() || []).find((f) => eligible(slotId, f.position));
            if (x && farBetter(x, p)) weak = true;
          }
          return null;
        }));
        const plain = minimalLineup(r.real, r.kept, r.arrivals, slots);
        const gone = r.real.filter((p) => p.started && !r.kept.includes(p)).map((p) => p.lineupSlotId);
        // A hole: a touched slot with nobody in it, or filled by a man off the
        // bench or received who cannot play that week.
        const hole = gone.length > 0 && (plain.length < r.real.filter((p) => p.started).length ||
          plain.some((s) => !canPlay(s.p) && !(s.p.started && r.kept.includes(s.p))));
        if (hole) asks.add(week);
        return hole || weak;
      });
      const free = needy.length ? freeNow() : null;
      const gone = new Set();     // men already picked up this week
      const asked = new Set();
      for (const teamId of [...needy.filter((id) => held.has(id)), ...needy.filter((id) => !held.has(id))]) {
        asked.add(teamId);
        const r = reached.get(teamId);
        const mine = held.get(teamId) || new Set();
        // A man another team still needing one holds is not to be had.
        const spoken = new Set(needy.filter((id) => !asked.has(id) && held.has(id)).flatMap((id) => [...held.get(id)]));
        const got = [];
        const pickUp = (slotId, instead = null) => {
          let p = null;
          if (free) {
            for (const x of free) {
              if (gone.has(x.playerId) || spoken.has(x.playerId) || !eligible(slotId, x.position)) continue;
              if (!p) p = x;
              else if (x.projected < p.projected) break;
              else if (mine.has(x.playerId) && !mine.has(p.playerId)) p = x;
            }
          } else if (!instead) {
            const f = slotFloor(slotId, world.floors);
            if (f && f.value > 0) p = { playerId: `floor:${slotId}:${got.length}`, name: 'Pickup', position: f.position, projected: f.value, actual: f.value, estimated: true };
          }
          if (!p || (instead && !farBetter(p, instead))) return null;
          const man = {
            ...p, slot: SLOT_LABELS[BENCH_SLOT], lineupSlotId: BENCH_SLOT, started: false, pickup: true,
            ...(week === partial ? { done: p.done === true } : {}),
          };
          gone.add(man.playerId);
          got.push({ man, slotId });
          return man;
        };
        automated.set(teamId, automaticLineup(r.real, r.kept, r.arrivals, slots, pickUp));
        if (!got.length) continue;
        holds.set(teamId, new Set(got.filter((g) => !g.man.estimated).map((g) => g.man.playerId)));
        // Rule 8: named, never replayed — he was not starting.
        const starting = new Set(automated.get(teamId).map((s) => s.p));
        const usual = (p) => {
          const by = (world.players && world.players.get(p.playerId) || {}).byWeek || {};
          const got = weeks.filter((w) => w <= week && by[w] && by[w].projected > 0).map((w) => by[w].projected);
          return got.length ? got.reduce((a, v) => a + v, 0) / got.length : 0;
        };
        const spare = [...r.kept, ...r.arrivals].filter((p) => p.lineupSlotId !== IR_SLOT && !starting.has(p))
          .sort((a, b) => usual(a) - usual(b) || (a.playerId > b.playerId ? 1 : -1));
        const size = [...r.kept, ...r.arrivals].filter((p) => p.lineupSlotId !== IR_SLOT).length;
        got.forEach(({ man, slotId }, i) => pickups.push({
          teamId, week, slotId, playerId: man.playerId, name: man.name, position: man.position,
          projected: man.projected, estimated: man.estimated === true,
          drop: Number.isFinite(limit) && size + i + 1 > limit && spare[i] ? spare[i].playerId : null,
        }));
      }
    }
    held = holds;

    for (const teamId of teamIds) {
      const real = realRoster(world, teamId, week);
      const realStarters = real.filter((p) => p.started);
      const realLineup = realStarters.map((p) => asStarter(p, p.lineupSlotId));
      const realIds = new Set(realStarters.map((p) => p.playerId));
      let lineup = realLineup;

      if (plan.mode === 'lineup') {
        // Rule 4: only the picked team changes (or, for ALL_TEAMS, every team
        // alike), in the picked week (or every week).
        if ((plan.teamId === ALL_TEAMS || teamId === plan.teamId) && (plan.week === null || plan.week === week)) {
          lineup = lineupFor(real, slots, plan.kind, week === partial);
        }
      } else if (div.size) {
        const { kept, arrivals } = reached.get(teamId);
        if (week === partial && arrivals.some((p) => !isDone(p))) waiting.add(teamId);
        // Rule 3: a roster the decision did not reach keeps its real lineup.
        if (kept.length !== real.length || arrivals.length) {
          lineup = automated.get(teamId) || minimalLineup(real, kept, arrivals, slots);
          const size = kept.length + arrivals.length;
          if (Number.isFinite(limit) && size > limit && size > real.length) over.push({ teamId, week, size, limit, extra: size - real.length });
        }
      }

      const ids = new Set(lineup.map((s) => s.p.playerId));
      const changed = ids.size !== realIds.size || [...ids].some((id) => !realIds.has(id));
      const mine = lineup.map((s) => s.p);
      const inPlay = week === partial;
      if (inPlay && !(realStarters.every(isDone) && mine.every(isDone))) unfinished.add(teamId);
      if (inPlay && !real.filter((p) => p.lineupSlotId !== IR_SLOT).every(isDone)) waiting.add(teamId);

      const g = gameOf(teamId, week);
      const home = g && g.homeId === teamId;
      const gameActual = g ? (home ? g.homeActual : g.awayActual) : null;
      const gameProjected = g ? (home ? g.homeProjected : g.awayProjected) : null;
      // The week in play, matchup not over: the points its finished starters have.
      const realTotal = inPlay && !(Number.isFinite(gameActual) && realStarters.every(isDone))
        ? round2(sum(realStarters.filter(isDone), 'actual'))
        : Number.isFinite(gameActual) ? gameActual : round2(sum(realStarters, 'actual'));
      const worth = (list) => (inPlay ? list.reduce((a, p) => a + valueNow(p), 0) : sum(list, 'actual'));
      const realProjected = Number.isFinite(gameProjected) ? gameProjected : round2(sum(realStarters, 'projected'));

      teams.get(teamId).byWeek[week] = {
        // The real total plus the difference the lineup makes, never a fresh
        // sum: ESPN's total is the one Tim checks against, and an untouched
        // team-week has to equal it exactly.
        total: changed ? round2(realTotal + (worth(mine) - worth(realStarters))) : realTotal,
        realTotal,
        projected: changed ? round2(realProjected + (sum(mine, 'projected') - sum(realStarters, 'projected'))) : realProjected,
        realProjected,
        changed,
        starters: shapeStarters(changed ? lineup : realLineup, slots, realIds, inPlay),
        realStarters: shapeStarters(realLineup, slots, realIds, inPlay),
      };
    }
  }

  // THE WEEK IN PLAY: a result counts only when the game is final in both worlds.
  const pending = [];
  const pendingKeys = new Set();
  if (partial !== null && finalWeeks.has(partial)) {
    const hold = (teamId) => {
      const cell = teams.get(teamId) && teams.get(teamId).byWeek[partial];
      if (cell) cell.pending = true;
    };
    const playing = new Set();
    for (const g of world.games || []) {
      if (g.week !== partial) continue;
      playing.add(g.homeId);
      playing.add(g.awayId);
      if (Number.isFinite(g.homeActual) && Number.isFinite(g.awayActual) &&
        !unfinished.has(g.homeId) && !unfinished.has(g.awayId)) continue;
      pending.push({ week: g.week, homeId: g.homeId, awayId: g.awayId });
      pendingKeys.add(gameKey(g));
      hold(g.homeId);
      hold(g.awayId);
    }
    // A team with no game that week has only its own men to wait for.
    for (const teamId of unfinished) if (!playing.has(teamId)) hold(teamId);
    // Live: anything of this team-week still to come.
    for (const teamId of teamIds) {
      const cell = teams.get(teamId).byWeek[partial];
      if (cell && (cell.pending || waiting.has(teamId))) cell.live = true;
    }
  }

  // Rule 5: only the weeks held are replayed; other games pass through. A
  // pending game is null here so the list still lines up with `world.games`.
  const replayed = (world.games || []).map((g) => {
    if (!finalWeeks.has(g.week)) return { ...g };
    if (pendingKeys.has(gameKey(g))) return null;
    const h = teams.get(g.homeId) && teams.get(g.homeId).byWeek[g.week];
    const a = teams.get(g.awayId) && teams.get(g.awayId).byWeek[g.week];
    return {
      ...g,
      homeActual: h ? h.total : g.homeActual, awayActual: a ? a.total : g.awayActual,
      homeProjected: h ? h.projected : g.homeProjected, awayProjected: a ? a.projected : g.awayProjected,
    };
  });

  // One entry per team per flipped game, so a page can filter on its own team.
  const flips = [];
  (world.games || []).forEach((g, i) => {
    if (!finalWeeks.has(g.week) || !replayed[i]) return;
    for (const [teamId, oppId] of [[g.homeId, g.awayId], [g.awayId, g.homeId]]) {
      const was = resultOf(g, teamId);
      const is = resultOf(replayed[i], teamId);
      if (was && is && was !== is) flips.push({ week: g.week, teamId, oppId, real: was, mirror: is });
    }
  });

  // Both records count the same games: a pending one is in neither.
  const games = replayed.filter(Boolean);
  const counted = (world.games || []).filter((g) => !pendingKeys.has(gameKey(g)));
  const records = new Map(teamIds.map((id) => [id, {
    real: recordOf(counted, id, finalWeeks),
    mirror: recordOf(games, id, finalWeeks),
  }]));

  const noise = new Map(teamIds.map((id) => [id, {}]));
  for (const week of weeks) {
    for (const teamId of teamIds) {
      noise.get(teamId)[week] = noiseFor(world, { teamId, week, firstWeek, touched, div: divergence.get(week), teams });
    }
  }

  return { teams, games, flips, records, skipped, noise, over, pending, pickups, asks: [...asks] };
}

/** The men on a team's mirror roster that week who were not on its real one. */
function arrivalsOf(world, teamId, week, real, div, inPlay) {
  const arrivals = [];
  for (const [pid, owner] of div) {
    if (owner !== teamId || real.some((p) => p.playerId === pid)) continue;
    const info = (world.players && world.players.get(pid)) || {};
    // A player the feed has no line for that week counts as 0 and 0.
    const wk = (info.byWeek && info.byWeek[week]) || {};
    arrivals.push({
      playerId: pid, name: info.name || `Player ${pid}`, position: info.position,
      slot: SLOT_LABELS[BENCH_SLOT], lineupSlotId: BENCH_SLOT, started: false,
      projected: num(wk.projected), actual: num(wk.actual),
      ...(inPlay ? { done: wk.done === true } : {}),
    });
  }
  return arrivals;
}

/**
 * How unsure one team-week of the mirror is, 0..1: `1 - Π(1 - sᵢ)` over the
 * plan's sources. A lineup decision has no first affected week, so it is 0
 * everywhere: nobody else could have reacted to a lineup.
 */
function noiseFor(world, { teamId, week, firstWeek, touched, div, teams }) {
  if (firstWeek === null || week < firstWeek) return 0;
  const since = week - firstWeek;
  const sources = [];

  // Time. A team with a skipped move runs on the decision's clock: the plan
  // lists it with the touched teams and gives them one rule.
  sources.push(touched.has(teamId)
    ? since * NOISE.touchedPerWeek
    : Math.max(0, since - NOISE.otherFreeWeeks + 1) * NOISE.otherPerWeek);

  // A freed player: unowned in the mirror, really on somebody's roster. Every
  // team but the one that really had him might have picked him up.
  for (const [pid, owner] of div) {
    if (owner !== null) continue;
    const realOwner = (world.teams || []).find((t) => realRoster(world, t.id, week).some((p) => p.playerId === pid));
    if (!realOwner || realOwner.id === teamId) continue;
    const info = (world.players && world.players.get(pid)) || {};
    const points = num(info.byWeek && info.byWeek[week] && info.byWeek[week].actual);
    const starters = teams.get(teamId).byWeek[week].starters;
    const open = (world.slots || []).slice();
    let lowest = null;
    for (const s of starters) {
      const i = open.indexOf(s.slotId);
      if (i !== -1) open.splice(i, 1);
      // The week in play: a starter still playing is measured at his value.
      const scored = s.known === false ? s.value : s.actual;
      if (eligible(s.slotId, info.position) && (lowest === null || scored < lowest)) lowest = scored;
    }
    // A slot he could fill that the team left empty is a starter scoring 0.
    if (open.some((slotId) => eligible(slotId, info.position)) && (lowest === null || lowest > 0)) lowest = 0;
    if (lowest === null) continue;
    sources.push(Math.min(NOISE.freedMax, Math.max(0, (points - lowest) / NOISE.freedPoints)));
  }

  const quiet = sources.reduce((a, s) => a * (1 - Math.min(1, Math.max(0, s))), 1);
  return Math.round((1 - quiet) * 1e4) / 1e4;
}

// ---------------------------------------------------------------- decisions

const names = (world, ids) => ids.map((id) => playerName(world, id)).join(' and ');

function moveLabel(world, move, teamId) {
  if (move.trade) {
    // Said from the side of whoever is being reviewed.
    const mine = move.teamId === teamId;
    const gives = mine ? move.trade.gives : move.trade.gets;
    const gets = mine ? move.trade.gets : move.trade.gives;
    return `Traded ${names(world, gives || [])} for ${names(world, gets || [])}`;
  }
  const adds = move.adds || [];
  const drops = move.drops || [];
  if (adds.length && drops.length) return `Added ${names(world, adds)}, dropped ${names(world, drops)}`;
  return adds.length ? `Added ${names(world, adds)}` : `Dropped ${names(world, drops)}`;
}

/** The swaps that differ in one team-week: who sat and who started instead. */
function swapsOf(week, cell) {
  const realIds = new Set(cell.realStarters.map((p) => p.playerId));
  const mineIds = new Set(cell.starters.map((p) => p.playerId));
  const outs = cell.realStarters.filter((p) => !mineIds.has(p.playerId));
  const ins = cell.starters.filter((p) => !realIds.has(p.playerId));
  const swaps = [];
  for (const out of outs) {
    // Pair like with like where it can be, so the line reads as one swap.
    let i = ins.findIndex((p) => p.position === out.position);
    if (i === -1) i = ins.length ? 0 : -1;
    const inn = i === -1 ? null : ins.splice(i, 1)[0];
    swaps.push({ week, out: out.name, in: inn ? inn.name : null, outId: out.playerId, inId: inn ? inn.playerId : null });
  }
  for (const inn of ins) swaps.push({ week, out: null, in: inn.name, outId: null, inId: inn.playerId });
  return swaps;
}

/**
 * WHERE ONE TEAM-WEEK'S DIFFERENCE COMES FROM (Tim, 2026-10-06: "it's really
 * hard to know where that data is coming from or the specifics on when the user
 * started someone with less points"). The men who really started and do not in
 * the mirror, each beside the man who starts instead, with the points each
 * counts for that week — a score, or in the week in play the `value` of a man
 * still playing (then `known: false`).
 *
 * A pair is made by lineup slot first, then by position, then with whoever is
 * left; a man with nobody opposite him stands alone (`out` or `in` null). The
 * slot named is the one the real starter held.
 *
 * `diff` is the cell's own `total - realTotal`, `sum` the rows added up, and
 * `rest` what the rows do NOT explain. The engine builds a changed total as the
 * real one plus the men in less the men out, so `rest` is 0; it is handed back
 * so a page can print the gap rather than parts that do not add up.
 *
 * @param {object} cell `mirror.teams.get(teamId).byWeek[week]`
 * @returns {{rows:Array<{slot:string, slotId:number, out:object|null,
 *           in:object|null, diff:number}>, sum:number, diff:number, rest:number}}
 *          each man is `{ playerId, name, position, points, known }`
 */
export function weekSwaps(cell) {
  if (!cell) return { rows: [], sum: 0, diff: 0, rest: 0 };
  const real = cell.realStarters || [];
  const mine = cell.starters || [];
  const realIds = new Set(real.map((p) => p.playerId));
  const mineIds = new Set(mine.map((p) => p.playerId));
  const outs = real.filter((p) => !mineIds.has(p.playerId));
  const ins = mine.filter((p) => !realIds.has(p.playerId));
  const man = (p) => (p ? {
    playerId: p.playerId, name: p.name, position: p.position,
    points: num(p.value !== undefined ? p.value : p.actual), known: p.known !== false,
    ...(p.pickup ? { pickup: true } : {}),
    ...(p.estimated ? { estimated: true } : {}),
  } : null);

  const partner = new Map();
  const matches = [
    (out, inn) => inn.slotId === out.slotId,
    (out, inn) => inn.position === out.position,
    () => true,
  ];
  for (const match of matches) {
    for (const out of outs) {
      if (partner.has(out)) continue;
      const i = ins.findIndex((inn) => match(out, inn));
      if (i !== -1) partner.set(out, ins.splice(i, 1)[0]);
    }
  }

  const row = (out, inn) => {
    const a = man(out);
    const b = man(inn);
    return {
      slot: (out || inn).slot, slotId: (out || inn).slotId, out: a, in: b,
      diff: round2((b ? b.points : 0) - (a ? a.points : 0)),
    };
  };
  const rows = [...outs.map((out) => row(out, partner.get(out) || null)), ...ins.map((inn) => row(null, inn))];
  const sum = round2(rows.reduce((a, r) => a + r.diff, 0));
  const diff = round2(num(cell.total) - num(cell.realTotal));
  return { rows, sum, diff, rest: round2(diff - sum) };
}

/**
 * One lineup decision, ready to hand to `mirror`: `kind` is 'lineup-reasonable'
 * (highest projections) or 'lineup-perfect' (hindsight).
 *
 * `teamId` may be ALL_TEAMS: every team's lineup set by that rule at once. Each
 * swap in `detail` then names its `teamId` too.
 *
 * `week` null is every week held, THE WEEK IN PLAY included — hindsight there
 * judges only the men who have finished (`hindsightSoFar`). A number is that
 * one week alone.
 *
 * @returns {{id:string, kind:string, week:number|null, label:string,
 *           detail:Array, empty:boolean, teamId:*}}
 */
export function lineupDecision(world, kind, teamId, week = null) {
  const all = teamId === ALL_TEAMS;
  const said = { 'lineup-reasonable': 'highest projections', 'lineup-perfect': 'perfect hindsight' };
  const what = week === null
    ? (all ? 'Every team, every week' : "Every week's lineup")
    : (all ? `Every team, week ${week}` : `Week ${week} lineup`);
  const decision = {
    id: `${kind}:${teamId}:${week === null ? 'all' : week}`, kind, week,
    label: `${what}, ${said[kind]}`,
    detail: [], empty: true, teamId,
  };
  const m = mirror(world, decision);
  for (const t of all ? world.teams || [] : [{ id: teamId }]) {
    const cells = m.teams.get(t.id);
    for (const w of world.weeks || []) {
      const cell = cells && cells.byWeek[w];
      if (!cell || !cell.changed) continue;
      decision.detail.push(...swapsOf(w, cell).map((s) => (all ? { ...s, teamId: t.id } : s)));
    }
  }
  decision.empty = decision.detail.length === 0;
  return decision;
}

/**
 * Every decision one team made, each ready to hand to `mirror`.
 *
 * Order: the team's moves in time order, then its two lineup entries, highest
 * projections and perfect hindsight, each over EVERY week (`week` null), then
 * the same two for each week alone. The lineup is the decision (not each of
 * the ~28 lineup moves ESPN logs a week); the swaps that differ are its
 * `detail`.
 *
 * The Decisions page shows only the two whole-season entries (Tim, 2026-10-05:
 * "simplify the lineup button to just be a choice between 'perfect hindsight'
 * or 'reasonable' and they select for all weeks, nothing else"). The one-week
 * entries stay here for the callers that judge a single week.
 *
 * `teamId` ALL_TEAMS lists the two whole-season entries alone, for every team
 * at once: a move belongs to one team.
 *
 * Besides the plan's fields each entry carries `teamId`, and a move carries
 * `moveId` and `at`, which is what `mirror` reads.
 *
 * @returns {Array<{id:string, kind:string, week:number|null, label:string,
 *           detail:Array|null, empty:boolean, teamId:*, moveId?:*, at?:number}>}
 */
export function listDecisions(world, teamId) {
  const out = [];
  const anyChanged = (m) => [...m.teams.values()].some((t) => Object.values(t.byWeek).some((c) => c.changed));

  for (const move of teamId === ALL_TEAMS ? [] : world.moves || []) {
    const mine = move.teamId === teamId || (move.trade && move.trade.withTeamId === teamId);
    if (!mine) continue;
    const decision = {
      id: `move:${move.id}`, kind: kindOf(move), week: move.week,
      label: moveLabel(world, move, teamId), detail: null, empty: false,
      teamId, moveId: move.id, at: move.at,
    };
    // Empty when no lineup anywhere changes: undoing the pickup of a man who
    // never started is a different roster and the same season.
    decision.empty = !anyChanged(mirror(world, decision));
    out.push(decision);
  }

  for (const kind of ['lineup-reasonable', 'lineup-perfect']) out.push(lineupDecision(world, kind, teamId));
  for (const week of teamId === ALL_TEAMS ? [] : world.weeks || []) {
    for (const kind of ['lineup-reasonable', 'lineup-perfect']) out.push(lineupDecision(world, kind, teamId, week));
  }

  return out;
}
