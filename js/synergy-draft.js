// SYNERGY IN THE DRAFT ROOM (Tim, 2026-12-01: "I want it to be a tool that is
// best early in the season, especially the draft"; docs/synergy-plan.md).
//
// The Players page's own box and engine (js/synergy-page.js, js/synergy.js),
// fed the room: your picks against the players still available. Hidden until
// you have a pick. This file only finds the weekly projections.
//
// WHERE THEY COME FROM. The room's pool carries season totals, so the league
// being followed, else the one connected, is read: one request for each position
// you own (READ men, every week; the waiver line needs the depth), from your
// first pick there on, one at a time and after the room has drawn, kept six
// hours. On a synced copy, with no league, or if ESPN refuses, the season's
// projection is spread evenly and only byes separate players.
//
// WHO IS LISTED: the players you could reasonably take now. The first RANGE of
// the room's own board, and at each position you own the next on it until there
// are DEEP. So a late-round player cannot top round 2.

import * as espn from './espn.js';
import * as season from './season.js';
import * as capture from './capture.js';
import * as draftReview from './draft-review.js';
import { loadBaseline } from './proj-trend.js';
import { draw } from './synergy-page.js';

/** How deep each position is read, the best first. Under 100 with your picks: one request. */
const READ = { QB: 40, RB: 84, WR: 90, TE: 40, K: 32, DST: 32 };
const BASELINE_POSITIONS = { 1: 'QB', 2: 'RB', 3: 'WR', 4: 'TE', 5: 'K', 16: 'DST' };
/** How far down the board the list reaches, and the fewest at a position you own. */
const RANGE = 40;
const DEEP = 10;
const RETRY_MS = 60 * 1000;
const KEEP = 'ff.syndraft.1';
const FRESH_MS = 6 * 60 * 60 * 1000;
const FLAT_WEEKS = Array.from({ length: 17 }, (_, i) => i + 1);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

let room = null;   // what the last render handed over
let key = null;
/** lines: ESPN id -> { byWeek: { week: [projected, gameTeam] }, team } */
let data = null;

const fresh = () => ({ token: {}, flat: false, busy: false, ready: false, weeks: FLAT_WEEKS, po: [15, 16, 17], finished: [],
  currentWeek: 0, underWay: null, byes: {}, names: null, lines: new Map(), done: new Set() });

function readKept(k) {
  try {
    const kept = JSON.parse(localStorage.getItem(KEEP));
    return kept && kept.key === k && Date.now() - kept.at < FRESH_MS ? kept : null;
  } catch { return null; }
}

function keep() {
  const { weeks, po, finished, currentWeek, underWay, byes, lines, done } = data;
  try {
    localStorage.setItem(KEEP, JSON.stringify({ key, at: data.at, weeks, po, finished, currentWeek, underWay, byes, lines: [...lines], done: [...done] }));
  } catch { /* full or private: read again next time */ }
}

/** A pool player's ESPN id, or null: the practice pool has names only. */
function idOf(p) {
  if (room.live) return Number(p.id);
  const id = data.names ? data.names.get(draftReview.nameKey(p.name, p.pos)) : undefined;
  return id === undefined ? null : Number(id);
}

const mine = () => room.players.filter((p) => room.mine.includes(p.id));
const positions = () => [...new Set(mine().map((p) => p.pos))].filter((pos) => READ[pos]);

/** The ids one position still lacks. */
function lacking(pos) {
  const at = room.players.filter((p) => p.pos === pos);
  const top = at.slice().sort((a, b) => b.proj - a.proj).slice(0, READ[pos]);
  const ids = [...top, ...at.filter((p) => room.mine.includes(p.id))].map(idOf).filter((id) => id !== null);
  return [...new Set(ids)].filter((id) => !data.lines.has(id)).slice(0, 100);
}

/** The league's weeks, its byes and (practice) who each name is. Once a room. */
async function open(mineData, lg) {
  if (!room.live) {
    const base = await loadBaseline();
    mineData.names = draftReview.nameIndex(Object.entries((base && base.players) || {})
      .map(([id, b]) => ({ playerId: Number(id), name: b.n, position: BASELINE_POSITIONS[b.p] })));
  }
  if (mineData.lines.size) return;
  espn.configure(lg);
  const w = room.weeksOf(capture.normalizeSchedule(await season.fetchSchedule(), { isDemo: false }));
  espn.configure(lg);
  const byes = await espn.fetchByeWeeks();
  Object.assign(mineData, { weeks: w.weeks, po: w.poWeeks, finished: [...w.finished], currentWeek: w.currentWeek ?? 0, byes, at: Date.now() });
}

async function readPos(d, lg, ids) {
  const got = new Map(ids.map((id) => [id, { byWeek: {}, team: null }]));
  espn.configure(lg);
  let any = false;
  for (const e of await espn.fetchPlayersWeeks(ids, d.weeks)) {
    for (const week of d.weeks) {
      const l = espn.parsePlayerWeek(e, week);
      const m = got.get(Number(l.playerId));
      if (!m) continue;
      m.byWeek[week] = [num(l.projected), l.gameTeam ?? null];
      m.team = num(e.player && e.player.proTeamId);
      if (num(l.projected) !== null) any = true;
      // Somebody has played in a week that is not over: it has begun.
      if (l.played === true && !d.finished.includes(week)) d.underWay = week;
    }
  }
  if (!any) throw new Error('ESPN sent no weekly projections.');
  return got;
}

/** Read what my positions lack; one at a time. Drawn again as each lands. */
async function load() {
  const d = data;
  const lg = room.league;
  if (d.busy || d.flat || !lg || !mine().length || Date.now() - (d.failed || 0) < RETRY_MS) return;
  if (d.ready && !positions().some((pos) => lacking(pos).length)) return;
  d.busy = true;
  try {
    if (typeof season.cloudSource === 'function' && await season.cloudSource()) { d.flat = true; return; }
    if (!d.ready) { await open(d, lg); d.ready = true; }
    for (let i = 0; i < 6 && d === data; i++) {
      const pos = positions().find((p) => lacking(p).length);
      if (!pos) break;
      for (const [id, m] of await readPos(d, lg, lacking(pos))) d.lines.set(id, m);
      d.done.add(pos);
      if (d !== data) return;
      keep();
      paint();
    }
  } catch {
    d.failed = Date.now();
    if (!d.lines.size) d.flat = true; // ESPN would not say: byes are still known
  } finally {
    d.busy = false;
    if (d === data) paint();
  }
}

/** The players within reach at my positions, in the board's own order. */
function inRange(want) {
  const left = {};
  for (const p of room.available.slice(0, RANGE)) left[p.pos] = (left[p.pos] || 0) + 1;
  const seen = {};
  return room.available.filter((p) => {
    if (!want.has(p.pos)) return false;
    seen[p.pos] = (seen[p.pos] || 0) + 1;
    return seen[p.pos] <= Math.max(left[p.pos] || 0, DEEP);
  });
}

function paint() {
  const d = data;
  const panel = document.getElementById('synPanel');
  if (!panel || !room) return;
  const own = mine();
  panel.hidden = !own.length;
  if (!own.length) return;
  const flat = d.flat || !room.league;
  const want = new Set(positions());
  const ready = flat || d.lines.size > 0;
  const weeks = flat ? FLAT_WEEKS : d.weeks;
  const men = new Map();
  const man = (p) => {
    if (men.has(p.id)) return men.get(p.id);
    const id = flat ? null : idOf(p);
    const line = id === null ? null : d.lines.get(id) || null;
    const m = { playerId: p.id, name: p.name, position: p.pos, line, flat: p.proj > 0 ? p.proj / 17 : null,
      byeWeek: (line && d.byes[line.team]) ?? p.bye ?? null };
    men.set(p.id, m);
    return m;
  };
  const at = (m, w) => (m.line ? m.line.byWeek[w] || null : null);
  const squad = [{ id: 'me', name: 'You', players: own.map(man) }];
  const pool = room.players.filter((p) => want.has(p.pos));
  const near = inRange(want);
  draw({
    draft: true, teams: room.teams, flat, busy: d.busy || !ready, team: 'me',
    linePool: pool.map((p) => ({ p: man(p), wire: true })),
    weeks, isPlayoff: (w) => (flat ? w > 14 : d.po.includes(w)),
    underWay: (w) => !flat && d.underWay === w,
    proj: (m, wire, w) => (flat ? m.flat : m.line ? (at(m, w) ? at(m, w)[0] : null) : undefined),
    past: (m, w) => {
      if (!ready) return 'wait';
      const l = at(m, w);
      return l ? { pre: l[0], gameTeam: l[1] } : null;
    },
    state: {
      token: d.token, currentWeek: flat ? 0 : d.currentWeek, playedWeeks: flat ? [] : d.finished, byes: flat ? {} : d.byes, value: { base: null },
      pool: new Map(near.map((p) => [p.id, man(p)])),
      rosterWeeks: new Map(ready ? weeks.map((w) => [w, squad]) : [[weeks[weeks.length - 1], squad]]),
      weekData: new Map(ready ? weeks.map((w) => [w, true]) : []),
    },
  });
}

/**
 * Called at the end of every room render.
 * @param {{ players, mine:Array, available:Array, teams:number, live:boolean,
 *   league:{leagueId,season}|null, weeksOf:Function, round:any }} r
 */
export function drawRoom(r) {
  room = r;
  const k = r.league ? `${r.league.leagueId}-${r.league.season}-${r.live ? 'live' : 'demo'}` : 'none';
  if (!data || key !== k) {
    key = k;
    data = fresh();
    const kept = readKept(k);
    if (kept) Object.assign(data, kept, { lines: new Map(kept.lines), done: new Set(kept.done) });
  }
  paint();
  // After this render and whatever the pick still has to do.
  setTimeout(load, 0);
}
