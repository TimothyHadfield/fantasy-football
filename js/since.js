// SINCE YOU LAST LOOKED: Home's box of what changed between two visits.
//
// docs/december-wave-plan.md, D and its AFTER REVIEW. Nothing here reads ESPN
// or draws anything: js/home-page.js hands in what the page already holds, and
// the storage.
//
// TWO RECORDS a league, season and team: `base` (what the box compares with)
// and `latest` (the last visit). A visit replaces `latest`; `base` moves up to
// the old `latest` only when that one is at least six hours old. So a reload
// or a day of hopping between pages never wipes the box.
//
// A record is a reading, so UNKNOWN IS NOT A CHANGE: a team whose roster was
// not read, a week that was not held, odds that could not be worked out are
// simply absent, and nothing is ever concluded from an absence.

export const ROTATE_MS = 6 * 60 * 60 * 1000;
export const TOP_MOVES = 3;
const VERSION = 1;

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const round1 = (n) => Math.round(n * 10) / 10;
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** Another league, season or team is another key, and so starts over. */
export function keyOf({ leagueId, season, teamId }) {
  return `ff.since.${VERSION}.${leagueId}.${season}.${teamId ?? 'none'}`;
}

/**
 * One visit, as it is kept.
 *
 * @param {Object} o
 * @param {number} o.at        when the visit was
 * @param {number} o.readAt    when the rosters were read from ESPN
 * @param {*}      o.teamId    your team, or null
 * @param {number} o.teamCount how many teams the league has
 * @param {Array}  o.teams     the current week's squads, as ESPN sent them
 * @param {Map<number, Array>} [o.weeks] week -> squads, for the weeks still to come
 * @param {{playoffs:number, title:number}|null} [o.odds]
 * @returns {Object|null} null when no roster was read
 */
export function makeRecord({ at, readAt, teamId = null, teamCount, teams, weeks = new Map(), odds = null }) {
  const squads = {};
  const men = {};
  const mine = [];
  for (const t of teams || []) {
    const players = ((t && t.players) || []).filter((p) => p && p.playerId !== null && p.playerId !== undefined);
    // A squad with nobody on it was not read: ESPN has no empty roster in season.
    if (!players.length) continue;
    squads[t.id] = players.map((p) => p.playerId);
    for (const p of players) men[p.playerId] = [p.name || '', p.position || ''];
    if (teamId !== null && String(t.id) === String(teamId)) mine.push(...players.map((p) => p.playerId));
  }
  if (!Object.keys(squads).length) return null;

  const proj = {};
  const own = new Set(mine.map(String));
  for (const [w, list] of weeks) {
    for (const t of list || []) {
      for (const p of (t && t.players) || []) {
        if (!p || !own.has(String(p.playerId)) || !isNum(p.projected)) continue;
        (proj[p.playerId] = proj[p.playerId] || {})[w] = p.projected;
      }
    }
  }
  const o = odds && isNum(odds.playoffs) && isNum(odds.title) ? { playoffs: odds.playoffs, title: odds.title } : null;
  return { at, readAt: isNum(readAt) ? readAt : at, teamId, teamCount, squads, men, proj, odds: o };
}

/** A stored record, or null when it is not one. */
function checked(r) {
  if (!isObj(r) || !isNum(r.at) || !isNum(r.readAt) || !isNum(r.teamCount)) return null;
  if (!isObj(r.squads) || !isObj(r.men) || !isObj(r.proj)) return null;
  if (!Object.keys(r.squads).length || !Object.values(r.squads).every(Array.isArray)) return null;
  if (!Object.values(r.men).every(Array.isArray) || !Object.values(r.proj).every(isObj)) return null;
  if (r.odds !== null && !(isObj(r.odds) && isNum(r.odds.playoffs) && isNum(r.odds.title))) return null;
  return r;
}

/** `{ base, latest }` as stored, or null: nothing kept, unreadable or blocked. */
export function readPair(storage, key) {
  try {
    const raw = JSON.parse(storage.getItem(key));
    const base = checked(raw && raw.base);
    const latest = checked(raw && raw.latest);
    return base && latest ? { base, latest } : null;
  } catch {
    return null;
  }
}

export function writePair(storage, key, pair) {
  try {
    storage.setItem(key, JSON.stringify(pair));
    return true;
  } catch {
    return false;
  }
}

/**
 * What this visit keeps, and what it compares.
 *
 * @returns {{pair:Object, then:Object|null, now:Object}} `then` is null on the
 *   first visit: there is nothing to compare with and so no box.
 */
export function step(pair, now) {
  if (!pair) return { pair: { base: now, latest: now }, then: null, now };
  const { base, latest } = pair;
  // An older reading than the one already kept (a page that fell back to the
  // synced copy) undoes nothing and is not kept.
  if (now.readAt < latest.readAt) return { pair, then: base, now: latest };
  const rotate = now.at - latest.at >= ROTATE_MS;
  const keep = { ...now, squads: { ...latest.squads, ...now.squads }, men: { ...now.men } };
  // A team not read this time keeps the men it was last seen with, so a move
  // made meanwhile still shows on a later visit.
  for (const [id, men] of Object.entries(latest.squads)) {
    if (now.squads[id]) continue;
    for (const p of men) if (!keep.men[p] && latest.men[p]) keep.men[p] = latest.men[p];
  }
  // Within one sitting, odds and weeks this load did not hold are not lost.
  if (!rotate) {
    if (!keep.odds) keep.odds = latest.odds;
    keep.proj = Object.fromEntries(Object.keys(now.proj).concat(Object.keys(latest.proj))
      .map((id) => [id, { ...latest.proj[id], ...now.proj[id] }]));
  }
  const then = rotate ? latest : base;
  return { pair: { base: then, latest: keep }, then, now };
}

const ownersOf = (r) => {
  const out = new Map();
  for (const [team, men] of Object.entries(r.squads)) for (const p of men) out.set(String(p), team);
  return out;
};
const whole = (r) => Object.keys(r.squads).length >= r.teamCount;

/**
 * Every man who changed hands: `{ id, name, position, from, to }`, team ids as
 * strings, null for the wire. Team to team is a move and is not called a trade:
 * a drop and a claim by somebody else look the same from here.
 *
 * Added needs every squad of `then` read, dropped every squad of `now`: a man
 * absent from a partial reading may be on the team that was not read.
 */
export function rosterMoves(then, now) {
  const was = ownersOf(then);
  const is = ownersOf(now);
  const out = [];
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    const from = was.get(id) ?? null;
    const to = is.get(id) ?? null;
    if (from === to) continue;
    if (from === null && !whole(then)) continue;
    if (to === null && !whole(now)) continue;
    const [name, position] = now.men[id] || then.men[id] || ['', ''];
    out.push({ id: Number(id), name, position, from, to });
  }
  return out;
}

/**
 * Your players' projection moves, biggest first, over the weeks still to come
 * in BOTH records. A week only one of them holds, for that man, is left out.
 *
 * @param {function} [fill] id -> what a 0 counts as (his position's waiver
 *        line; Tim, 2026-10-22), the same number at both ends, or null
 */
export function projMoves(then, now, { fill = () => null, top = TOP_MOVES } = {}) {
  const out = [];
  for (const id of Object.keys(now.proj)) {
    const a = then.proj[id];
    const b = now.proj[id];
    if (!a) continue;
    const weeks = Object.keys(b).filter((w) => isNum(a[w]) && isNum(b[w])).map(Number).sort((x, y) => x - y);
    if (!weeks.length) continue;
    const base = fill(Number(id));
    const pts = (v) => (v === 0 && isNum(base) ? base : v);
    const sum = (o) => round1(weeks.reduce((s, w) => s + pts(o[w]), 0));
    const from = sum(a);
    const to = sum(b);
    const diff = round1(to - from);
    if (!diff) continue;
    const [name, position] = now.men[id] || then.men[id] || ['', ''];
    out.push({ id: Number(id), name, position, from, to, diff, weeks });
  }
  return out
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff) || x.id - y.id)
    .slice(0, top);
}

/** A chance to the whole percent the page prints, so equal print is no change. */
const printed = (p) => (p > 0 && p < 0.005 ? '<1' : p < 1 && p >= 0.995 ? '>99' : String(Math.round(p * 100)));

/** Your two odds, then and now, or null when either end is unknown or both print the same. */
export function oddsMoves(then, now) {
  if (!then.odds || !now.odds) return null;
  const rows = ['playoffs', 'title'].map((k) => ({ k, from: then.odds[k], to: now.odds[k] }));
  return rows.some((r) => printed(r.from) !== printed(r.to)) ? rows : null;
}

/** Everything the box says, or null on a first visit. */
export function changes(then, now, opts) {
  if (!then) return null;
  const odds = oddsMoves(then, now);
  const proj = projMoves(then, now, opts);
  const moves = rosterMoves(then, now);
  // "Nothing changed" is only said when the rosters could all be compared.
  const complete = whole(then) && whole(now);
  return { since: then.at, odds, proj, moves, complete, nothing: !odds && !proj.length && !moves.length };
}

/** The moves by team, yours first: `{ team, added, dropped, moved }`. */
export function byTeam(moves, teamId = null) {
  const rows = new Map();
  const of = (t) => {
    if (!rows.has(t)) rows.set(t, { team: t, added: [], dropped: [], moved: [] });
    return rows.get(t);
  };
  for (const m of moves) {
    if (m.from === null) of(m.to).added.push(m);
    else if (m.to === null) of(m.from).dropped.push(m);
    else of(m.to).moved.push(m);
  }
  const mine = (r) => Number(teamId !== null && r.team === String(teamId));
  return [...rows.values()].sort((a, b) => mine(b) - mine(a));
}

/** "14–17", or "14, 16" with a gap. */
export function weekSpan(weeks) {
  const w = [...new Set(weeks)].sort((a, b) => a - b);
  if (w.length < 2) return w.join('');
  return w[w.length - 1] - w[0] === w.length - 1 ? `${w[0]}–${w[w.length - 1]}` : w.join(', ');
}
