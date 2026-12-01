// THE PLAYOFFS PAGE'S PLAYER LIST (Tim, 2026-10-16).
//
// "There will also be a list of players (taken or available) with their
// current avg, their future proj, and their playoff proj avg in collumns as
// well as their proj each week they play in the playoffs. Also show which user
// they currently belong to (just the user's first name). Also show some
// derived columns: (playoff proj avg) - (current avg). Include weeks that the
// player is proj 0 (either BYE or injured) in the avg calculations. And of
// course show the user's position aswell. This whole player display should look
// extreamly similar to the charts in the regular player's section without the
// regular season weeks and a few added columns."
//
// So this is the Players page's Taken table (js/waivers-page.js, waivers.html)
// with the regular-season week columns taken out and three averages put in:
//
//   Player · Pos · Tm · Owner · Gain · Avg · Future · Playoff · PO − Avg · PO − Fut · one column
//   per playoff week.
//
// THE DATA is the Players page's own reads, and no more of them: every week
// from the current one through the last playoff week, each week's rosters
// (`season.fetchWeeksRosters`) and each week's wire (`season.fetchWireWeek`,
// the same 100 most-owned free agents). That is exactly what the Players page
// buys on "Rest of season", through the same season.js calls — so the store,
// the phone's synced copy (rule 20: no ESPN request there) and the bye rule
// (`espn.byeAdjustedProjection`, applied inside season.js) all come with them.
// With no league connected it is the sample league (js/demo-rosters.js),
// which costs nothing.
//
// One export: `mountPlayoffPlayers(host)`. It never throws; a failure is the
// site's usual short red line inside `host`.
//
// PROJ | VALUE (Tim, 2026-10-16: "make a proj / value switch in the playoffs
// section just like the other sectoins"). The Players page's switch, the same
// control in the same "Show" box, shown only once the league's frozen Value
// lines are known (`season.fetchValueBase`), remembered per page like every
// other page's (`playoffs.show`). On Value every projection x is drawn as
// `valueOf(lines, his position, x)` (js/value.js), exactly as the Players page
// draws it: each week's cell, and Future / Playoff as the mean of those
// Values over the same weeks by the same zero rules. Avg is ESPN's season
// average, not a mean of weeks this page holds, so it is turned into a Value
// as one number. PO − Avg / PO − Fut are the printed Values subtracted. A Bye,
// a 0.0 and a blank stay as drawn (a 0 is worth 0). Colour and sorting follow
// the numbers on screen; the Teams table and the player card do not change.

import * as season from './season.js';
import * as value from './value.js';
import * as espn from './espn.js';
import { savedConfig, onConnection } from './connection.js';
// The ONE definition of the playoff weeks (the league's last regular week plus
// one per round), shared with the Players and Schedule pages.
import { playoffWeeks as leaguePlayoffWeeks, normalizeSchedule, floorWeek } from './capture.js';
// GAIN (Tim, 2026-11-30: "Playoff stash list (players by gain to HIS lineup in
// weeks 15–17, with who to drop)"): the Players page's engine, over the playoff
// weeks. Always points, on Proj and on Value alike.
import { playoffStash, openSpots, stashBarred } from './waiver-gain.js';
import { slotsForLeague, setIrSlots, setCutValue } from './trade.js';
import { slotCountsFromLineups } from './projection.js';
import { heatScale, heatOf, heatMarkHtml } from './heat.js';
import { enableSort, resort } from './sortable.js';
// The site's one zero rule — a 0.00 is a bye, a man ruled out, or a real zero.
import {
  zeroKind, byeWeekOf, outMark, playerCardFromWeeks, registerRun, tipAttr, wireTips, clearRuns, setValueSource,
  estText, EST_WORDS,
} from './player-card.js';
import { wirePops, hidePop } from './pop.js';
import { playerHref, tradeManHref } from './links.js';
import { diffOf, diffClass } from './view-switch.js';
import { scope } from './prefs.js';

/** The Players page's wire depth: the same 100 most-owned free agents. */
const POOL_LIMIT = 100;

const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'DST'];
const POS_ORDER = new Map(POSITIONS.map((p, i) => [p, i + 1]));
const FLEX = 'FLEX';
const FLEX_POSITIONS = ['RB', 'WR', 'TE'];
const FILTERS = ['ALL', 'QB', 'RB', 'WR', 'TE', FLEX, 'K', 'DST'];
const FILTER_CHOICE = (v) => (FILTERS.includes(String(v)) ? String(v) : 'ALL');
// A saved 'change' (the third button this switch had from 2026-11-10 to 11-29,
// now on the Trade page only) opens on Value.
const SHOW_CHOICE = (v) => (v === 'value' || v === 'change' ? 'value' : 'proj');

// The Players page's own injury tags, word for word (js/waivers-page.js INJURY).
const INJURY = {
  OUT: { tag: 'OUT', cls: 'bad', dim: true, why: 'ESPN lists this player as out.' },
  INJURY_RESERVE: { tag: 'IR', cls: 'bad', dim: true, why: 'ESPN has this player on injured reserve.' },
  SUSPENSION: { tag: 'SUSP', cls: 'bad', dim: true, why: 'ESPN lists this player as suspended.' },
  DOUBTFUL: { tag: 'D', cls: 'warn', dim: false, why: 'ESPN lists this player as doubtful.' },
  QUESTIONABLE: { tag: 'Q', cls: 'warn', dim: false, why: 'ESPN lists this player as questionable.' },
  DAY_TO_DAY: { tag: 'DTD', cls: 'warn', dim: false, why: 'ESPN lists this player as day to day.' },
};

/** How long one slice of the Gain work may hold the page, in milliseconds (the Players page's). */
const GAIN_SLICE_MS = 8;

/** The word in the Owner column for a man nobody holds (the Players page's "Available players"). */
const AVAILABLE = 'Available';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, digits = 1) =>
  n === null || n === undefined || Number.isNaN(n) ? '—' : Number(n).toFixed(digits);
const round1 = (n) => Math.round(n * 10) / 10;
const dash = '<span class="muted">—</span>';
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const weekRange = (weeks) => {
  if (!weeks.length) return 'no weeks';
  if (weeks.length === 1) return `week ${weeks[0]}`;
  return `weeks ${weeks[0]}–${weeks[weeks.length - 1]}`;
};

// ------------------------------------------------------------------ the maths

/**
 * THE MEAN OF A SPAN OF WEEKS, ZEROS INCLUDED.
 *
 * Tim, 2026-10-16: "Include weeks that the player is proj 0 (either BYE or
 * injured) in the avg calculations." So Future and Playoff divide by EVERY
 * week of their span: a bye's 0 and a ruled-out man's 0 count as 0. (This is
 * NOT the Players page's Avg, which leaves zeros out — rule D7 — and it is on
 * purpose: a man who sits out the championship week is worth less to you in
 * the playoffs, and an average that skipped the week would hide it.)
 *
 * The only weeks that leave the divisor are the ones with NO number at all — a
 * week not read, or one ESPN carried nothing for — because there is no
 * projection there to count, zero or otherwise. A blank in his known bye week
 * IS a bye (js/player-card.js `zeroKind`), so it counts as 0 like any bye.
 *
 * @param {Array<number|null|undefined>} values one per week of the span
 * @param {Array<boolean>} [byeBlank] per week: a blank that is a known bye
 * @param {{skipZeros?: boolean}} [opts] FUTURE ONLY (Tim, 2026-10-16: "only
 *   count 0 projections for playoff zeros, not regular season zeros. This
 *   means if a player has a bye week 9, don't count it against his future proj
 *   avg."): every 0 week — bye or ruled out — leaves the divisor.
 * @param {number|null} [opts.fill] TIM, 2026-10-22 — BOTH SPANS: "I do want to
 *   count the 0 everywhere, but not as a pure 0. Make the number the base of
 *   that position … this is also the case for BYE weeks." With his position's
 *   waiver line known, a 0 week and his bye (a blank in it too) count as that,
 *   in Future and Playoff alike, and `skipZeros` / `map` are not used: a Value
 *   is then `valueOf` of this mean (one Value, not a mean of weekly Values).
 * @returns {{mean:number|null, n:number}} mean unrounded; null when no week has a number
 */
export function spanMean(values, byeBlank = [], { skipZeros = false, map = null, fill = null } = {}) {
  let sum = 0;
  let n = 0;
  let unsaid = false;
  if (typeof fill === 'number' && Number.isFinite(fill)) {
    values.forEach((v, i) => {
      const x = value.filledWeek(v, Boolean(byeBlank[i]), fill);
      if (x === null) return;
      sum += x; n++;
    });
    return { mean: n ? sum / n : null, n };
  }
  values.forEach((v, i) => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (skipZeros && v === 0) return;  // Future: a 0 week is left out
      // On Value (`map`), which weeks count is still judged on the projection;
      // only the number added is its Value.
      const x = map ? map(v) : v;
      if (typeof x !== 'number' || !Number.isFinite(x)) { unsaid = true; return; }
      sum += x; n++;
    } else if (byeBlank[i] && !skipZeros) n++;   // a bye with no number: a 0 week
  });
  return { mean: n && !unsaid ? sum / n : null, n };
}

/**
 * Each squad's label as its owner's FIRST NAME (Tim: "just the user's first
 * name"). Two owners who share one get their last initial ("Andrew L",
 * "Andrew W"), the Schedule page's rule for its column heads, so two managers
 * are never one name. A one-word label is kept whole.
 *
 * @param {Array<{id, name}>} teams
 * @returns {Map<string, string>} String(team id) -> the short name
 */
export function firstNames(teams) {
  const full = teams.map((t) => String(t.name || `Team ${t.id}`).trim());
  const first = full.map((n) => n.split(/\s+/)[0] || n);
  const clash = (list, s) => list.filter((x) => x === s).length > 1;
  const out = new Map();
  teams.forEach((t, i) => {
    let s = first[i];
    if (clash(first, s)) {
      const words = full[i].split(/\s+/);
      if (words.length > 1) s = `${s} ${words[words.length - 1][0].toUpperCase()}`;
    }
    out.set(String(t.id), s);
  });
  return out;
}

// ------------------------------------------------------------------ the weeks

/** Weeks fully over: every regular game decided, every real bracket game decided. */
function playedWeeksOf(schedule) {
  const out = new Set();
  for (const w of schedule.weeks || []) {
    const games = (schedule.byWeek && schedule.byWeek.get(w)) || [];
    if (games.length && games.every((g) => g.played)) out.add(w);
  }
  const bracket = new Map();
  for (const g of schedule.playoffGames || []) {
    if (g.homeId == null || g.awayId == null) continue;
    bracket.set(g.week, (bracket.get(g.week) ?? true) && Boolean(g.played));
  }
  for (const [w, done] of bracket) if (done) out.add(w);
  return [...out].sort((x, y) => x - y);
}

/** The first week not fully over — the Players page's "current week", by its rule. */
function currentWeekOf(schedule) {
  const over = new Set(playedWeeksOf(schedule));
  const open = (schedule.weeks || []).find((w) => !over.has(w));
  if (open !== undefined) return open;
  const next = leaguePlayoffWeeks(schedule).find((w) => !over.has(w));
  if (next !== undefined) return next;
  return schedule.weeks[schedule.weeks.length - 1] ?? 1;
}

// ------------------------------------------------------------------ the mount

/**
 * Draw the player list into `host` (an empty `<section class="panel">`).
 * Returns a promise that settles once the first full read has been drawn; it
 * never rejects.
 */
export function mountPlayoffPlayers(host, opts = {}) {
  try {
    return mount(host, opts || {}).catch((err) => { failed(host, err); });
  } catch (err) {
    failed(host, err);
    return Promise.resolve();
  }
}

function failed(host, err) {
  try {
    const msg = err && err.message ? err.message : String(err || 'unknown error');
    const line = `<div class="status po-status"><p class="neg">Could not draw the player list. ${esc(msg)}</p></div>`;
    if (host && host.querySelector && host.querySelector('.po-status')) {
      host.querySelector('.po-status').outerHTML = line;
    } else if (host) {
      host.innerHTML = line;
    }
  } catch { /* nothing left to draw into */ }
}

const prefs = scope('playoffs');
// "Show my players" is the Players page's own setting (one setting, every
// switch: Tim, 2026-10-16, "synced to the available players switch").
const playersPrefs = scope('waivers');

/**
 * @param {Element} host
 * @param {{fetchValueBase?: Function}} [opts] tests only: where the Value lines
 *   come from (default `season.fetchValueBase`)
 */
async function mount(host, opts = {}) {
  if (!host) throw new Error('no host');
  const linesFrom = typeof opts.fetchValueBase === 'function' ? opts.fetchValueBase
    : typeof season.fetchValueBase === 'function' ? season.fetchValueBase : null;

  const state = {
    token: 0,
    isDemo: true,
    loading: true,
    leagueId: null,
    currentWeek: null,
    futureWeeks: [],          // the regular-season weeks left, the current one first
    poWeeks: [],              // the playoff weeks
    byes: {},
    teams: [],                // [{id, name}] off the anchor week
    owners: new Map(),        // String(team id) -> first name
    men: new Map(),           // playerId -> { p, ownerId|null, seasonAvg }
    proj: new Map(),          // week -> Map(playerId -> number|null)
    held: new Map(),          // week -> the squads and the wire as read, for the player card
    status: new Map(),        // week -> Map(playerId -> his injury status THAT week)
    ret: new Map(),           // week -> Map(playerId -> { back, est }): due back from IR (js/season.js)
    failed: new Set(),        // weeks with neither read
    read: { done: 0, of: 0 },
    error: '',
    position: FILTER_CHOICE(prefs.get('position', 'ALL')),
    showMine: playersPrefs.get('showMine', true) !== false,
    // Proj | Value: this page's own remembered choice (every page keeps its
    // own, as Analysis, Players and Trade do), and the league's frozen lines.
    show: SHOW_CHOICE(prefs.get('show', 'proj')),
    base: null,
    anchorTeams: [],          // this week's squads, whole: yours is priced off them
    floors: undefined,        // the positional floor; undefined while it is being read
    values: undefined,        // playerId -> Value; undefined while being read, null for none
    gain: { key: '', why: 'wait', weeks: [], regular: [], open: 0, by: new Map(), queue: [], timer: null, scale: null },
  };

  /** Proj | Value is on Value, and there are lines to measure from. */
  const valueOn = () => state.show === 'value' && state.base !== null;
  /** A projection as its Value at his position; null when it cannot be said. */
  const asValue = (p, x) => value.valueOf(state.base, p.position, x);

  /** The league's frozen lines, once per league read. None: no switch, no Value. */
  function loadLines(demo) {
    if (!linesFrom) return;
    const token = state.token;
    Promise.resolve()
      .then(() => linesFrom({ demo: Boolean(demo) }))
      .then((base) => {
        if (token !== state.token || !value.isBase(base)) return;
        state.base = base;
        render();
      })
      .catch(() => { /* no lines: the page stays as it was */ });
  }

  host.innerHTML = shellHtml();
  const $ = (sel) => host.querySelector(sel);
  const table = $('#poPlayersTable');

  // ------------------------------------------------------------- reading

  function reset() {
    state.token++;
    state.men = new Map();
    state.proj = new Map();
    state.held = new Map();
    state.status = new Map();
    state.ret = new Map();
    state.failed = new Set();
    state.teams = [];
    state.owners = new Map();
    state.byes = {};
    state.error = '';
    state.read = { done: 0, of: 0 };
    state.base = null;
    state.anchorTeams = [];
    state.floors = undefined;
    state.values = undefined;
    if (state.gain.timer !== null) clearTimeout(state.gain.timer);
    state.gain = { key: '', why: 'wait', weeks: [], regular: [], open: 0, by: new Map(), queue: [], timer: null, scale: null };
    setIrSlots(null);
    setCutValue(null);
  }

  /** Every week a column or an average needs: the regular weeks left, then the playoffs. */
  const neededWeeks = () => [...new Set([...state.futureWeeks, ...state.poWeeks])].sort((a, b) => a - b);

  /**
   * Fold one week's squads and one week's wire into the cache. A man in a
   * squad that week is read off the squad; a free agent off the wire. In a
   * week under way a man whose game is over carries his SCORE as `projected`
   * (js/season.js "done") — a projection average wants what was projected,
   * so `pregame` is used for him.
   */
  function absorb(week, teams, wire) {
    const byId = state.proj.get(week) || new Map();
    const status = state.status.get(week) || new Map();
    const ret = state.ret.get(week) || new Map();
    const take = (p) => {
      if (p.playerId === null || p.playerId === undefined) return;
      const v = p.done === true && num(p.pregame) !== null ? p.pregame : p.projected;
      if (!byId.has(p.playerId) || byId.get(p.playerId) === null) {
        byId.set(p.playerId, num(v));
        status.set(p.playerId, p.injuryStatus || null);
        if (Number.isFinite(p.backWeek)) {
          ret.set(p.playerId, { back: p.backWeek, est: p.projEst === true && p.done !== true });
        }
      }
    };
    for (const t of teams || []) for (const p of t.players || []) take(p);
    for (const p of wire || []) take(p);
    // The card looks for him on every squad of a week; the wire rides along as
    // one more, so a free agent's card has his weeks too.
    state.held.set(week, [...(teams || []), { players: wire || [] }]);
    state.proj.set(week, byId);
    state.status.set(week, status);
    state.ret.set(week, ret);
  }

  /** His IR return in that week, if js/season.js gave him one: `{ back, est }` or null. */
  function retFor(p, week) {
    const m = state.ret.get(week);
    return (m && m.get(p.playerId)) || null;
  }

  /** Who is listed, and whose: the anchor week's squads, then the wire's men nobody holds. */
  function settleMen(anchorTeams, wireWeeks, avgOf) {
    state.anchorTeams = anchorTeams || [];
    state.teams = (anchorTeams || []).map((t) => ({ id: t.id, name: t.name }));
    state.owners = firstNames(state.teams);
    for (const t of anchorTeams || []) {
      for (const p of t.players || []) {
        if (p.playerId === null || p.playerId === undefined || state.men.has(p.playerId)) continue;
        state.men.set(p.playerId, { p, ownerId: t.id, seasonAvg: avgOf(p) });
      }
    }
    for (const list of wireWeeks) {
      for (const p of list || []) {
        if (p.playerId === null || p.playerId === undefined || state.men.has(p.playerId)) continue;
        state.men.set(p.playerId, { p, ownerId: null, seasonAvg: avgOf(p) });
      }
    }
  }

  /** His Value at the top of the card, looked up when it opens (as on Home). */
  let valueFor = null;
  function wireValue(demo) {
    // Gain waits for the Values (who may be suggested, who is cut) and goes on without them.
    const token = state.token;
    const settled = (lookup) => {
      if (token !== state.token) return;
      state.values = lookup;
      setCutValue(lookup);
      if (!state.loading) render();
    };
    if (typeof season.fetchPlayerValues !== 'function') { settled(null); return; }
    const cfg = demo ? {} : espn.getConfig();
    const key = demo ? 'demo' : `${cfg.leagueId}::${cfg.season}`;
    if (key !== valueFor) setValueSource(null);
    valueFor = key;
    let asked;
    try { asked = season.fetchPlayerValues({ demo: Boolean(demo) }); } catch { settled(null); return; }
    Promise.resolve(asked).then((v) => {
      // A FREE AGENT'S CARD TOO (2026-10-22): the Players page's rule, off the
      // weeks this page already holds for him — no request.
      if (valueFor === key && v && typeof v.lookup === 'function') setValueSource(value.withFreeAgents(v, freeMan(v.weeks)));
      settled(v && typeof v.lookup === 'function' ? value.withFreeAgents(v, freeMan(v.weeks)) : null);
    }).catch(() => { settled(null); });
  }

  /** A free agent's weeks as js/value.js `withFreeAgents` takes them; null until every week is read. */
  function freeMan(weeks) {
    return (id) => {
      const man = state.men.get(id) ?? state.men.get(Number(id));
      if (!man || man.ownerId !== null || !Array.isArray(weeks) || !weeks.length) return null;
      const byWeek = {};
      for (const w of weeks) {
        const v = projOf(man.p.playerId, w);
        if (v === undefined) return null;
        byWeek[w] = v;
      }
      const bye = byeWeekOf(man.p, state.byes);
      return { position: man.p.position, byWeek, bye: bye ?? null };
    };
  }

  async function loadDemo() {
    reset();
    const token = state.token;
    state.isDemo = true;
    wireValue(true);
    loadLines(true);
    state.loading = true;
    state.leagueId = null;
    state.floors = null;      // the sample league has none, as on the Players page
    render();
    const mod = await import('./demo-rosters.js');
    if (token !== state.token) return;
    const sched = mod.generateDemoSchedule();
    const weeks = sched.weeks.slice();
    state.currentWeek = mod.DEMO_CURRENT_WEEK;
    state.futureWeeks = weeks.filter((w) => w >= state.currentWeek);
    // The sample season's own bracket weeks, by the same rule as live.
    state.poWeeks = leaguePlayoffWeeks({ weeks });
    const glance = mod.demoGlance();
    const avgOf = (p) => {
      if (num(p.seasonAvg) !== null) return p.seasonAvg;
      const g = glance.byId.get(p.playerId);
      return g && num(g.avg) !== null ? g.avg : null;
    };
    const need = neededWeeks();
    const teamsBy = new Map();
    const wireBy = new Map();
    // The sample wire: the 100 most-owned men nobody holds in the current
    // week, the Players page's depth. Their later weeks come off that week's
    // wire, or off a squad if somebody picks one up.
    const pool = new Set(mod.generateDemoFreeAgents(state.currentWeek)
      .slice().sort((a, b) => (b.percentOwned ?? 0) - (a.percentOwned ?? 0) || a.playerId - b.playerId)
      .slice(0, POOL_LIMIT).map((p) => p.playerId));
    for (const w of need) {
      try {
        const built = mod.generateDemoWeekRosters(w);
        if (!built || Number(built.week) !== Number(w)) throw new Error(`no demo week ${w}`);
        teamsBy.set(w, built.teams);
        wireBy.set(w, mod.generateDemoFreeAgents(w).filter((p) => pool.has(p.playerId)));
        absorb(w, built.teams, wireBy.get(w));
      } catch {
        state.failed.add(w);
      }
    }
    const anchor = need.find((w) => teamsBy.has(w));
    settleMen(teamsBy.get(anchor), anchor === undefined ? [] : [wireBy.get(anchor)], avgOf);
    state.loading = false;
    render();
  }

  async function loadLive(saved) {
    reset();
    const token = state.token;
    state.isDemo = false;
    state.loading = true;
    state.leagueId = String(saved.leagueId);
    espn.configure({ leagueId: saved.leagueId, season: saved.season });
    // Both after configure, so the Values and the lines asked for are this
    // league's (sweep 2026-10-16 #12: Values were asked under the last one).
    wireValue(false);
    loadLines(false);
    render();

    let schedule;
    try {
      schedule = await season.fetchSchedule();
    } catch (err) {
      if (token !== state.token) return;
      state.loading = false;
      state.error = `Could not read this league’s schedule. ${err && err.message ? err.message : ''}`.trim();
      render();
      return;
    }
    if (token !== state.token) return;
    const weeks = (schedule.weeks || []).slice();
    if (!weeks.length) {
      state.loading = false;
      state.error = 'ESPN returned no weeks for this season.';
      render();
      return;
    }
    state.currentWeek = currentWeekOf(schedule);
    state.futureWeeks = weeks.filter((w) => w >= state.currentWeek);
    state.poWeeks = leaguePlayoffWeeks(schedule);
    setIrSlots(Number.isInteger(schedule.irSlots) ? schedule.irSlots : null);
    loadFloors(schedule);
    const need = neededWeeks();
    state.read = { done: 0, of: need.length * 2 };
    render();

    // The bye weeks only decide how a 0.00 (or a blank) is drawn and counted;
    // unknown is an empty map, never an error.
    const byes = typeof season.fetchByeWeeks === 'function'
      ? Promise.resolve().then(() => season.fetchByeWeeks()).catch(() => ({}))
      : Promise.resolve({});

    // The squads: one call, store- and cloud-aware; a week ESPN refuses is
    // simply absent from the answer.
    let rosters = new Map();
    try {
      rosters = await season.fetchWeeksRosters(need, {
        onProgress: () => { if (token === state.token) { state.read.done++; renderStatus(); } },
      });
    } catch { rosters = new Map(); }
    if (token !== state.token) return;
    state.read.done = Math.max(state.read.done, need.length);

    // The wire, two weeks at a time, as the Players page reads it.
    const wire = new Map();
    for (let i = 0; i < need.length; i += 2) {
      await Promise.all(need.slice(i, i + 2).map(async (w) => {
        try { wire.set(w, await season.fetchWireWeek(w, POOL_LIMIT)); } catch { /* a gap */ }
        if (token === state.token) { state.read.done++; renderStatus(); }
      }));
      if (token !== state.token) return;
    }

    for (const w of need) {
      if (!rosters.has(w) && !wire.has(w)) { state.failed.add(w); continue; }
      absorb(w, rosters.get(w), wire.get(w));
    }
    // Owners as of the current week (the first week read): who holds him now.
    const anchor = need.find((w) => rosters.has(w));
    settleMen(anchor === undefined ? [] : rosters.get(anchor),
      need.filter((w) => wire.has(w)).map((w) => wire.get(w)),
      (p) => num(p.seasonAvg));
    // ESPN's season average: the anchor read's, else the latest read carrying it.
    for (const [id, man] of state.men) {
      if (man.seasonAvg !== null) continue;
      for (const w of need.slice().reverse()) {
        const hit = findIn(rosters.get(w), wire.get(w), id);
        if (hit && num(hit.seasonAvg) !== null) { man.seasonAvg = hit.seasonAvg; break; }
      }
    }
    try { state.byes = (await byes) || {}; } catch { state.byes = {}; }
    if (token !== state.token) return;
    state.loading = false;
    render();
  }

  // --------------------------------------------------------------- the Gain column

  /**
   * The positional floor, for the week the page itself already read it for
   * (js/playoffs-page.js): season.js keeps one read a week, so this is none.
   */
  function loadFloors(schedule) {
    const token = state.token;
    Promise.resolve()
      .then(() => {
        const w = floorWeek(normalizeSchedule(schedule, { isDemo: false }));
        return w && typeof season.fetchFloors === 'function' ? season.fetchFloors(w) : null;
      })
      .then((got) => (got && got.size ? got : null), () => null)
      .then((floors) => {
        if (token !== state.token) return;
        state.floors = floors;
        if (!state.loading) render();
      });
  }

  /** A man as the engine needs him, with what its IR rule reads. */
  const gainMan = (p) => ({
    playerId: p.playerId, name: p.name, position: p.position,
    lineupSlotId: p.lineupSlotId, injuryStatus: p.injuryStatus,
  });
  /** A week with a finished game in it is locked (the Players page's rule). */
  const underWay = (w) => (state.held.get(w) || []).some((t) => (t.players || []).some((p) => p.done === true));
  const gainable = (man) => man.ownerId === null && !stashBarred(man.p, state.values ? state.values(man.p.playerId) : null);

  /** Decide what Gain is about now; when that has changed, queue the free agents again. */
  function prepareGain() {
    const me = myTeamId();
    const team = me === null ? null : state.anchorTeams.find((t) => String(t.id) === me) || null;
    const toPrice = (w) => w >= state.currentWeek && !state.failed.has(w) && state.proj.has(w) && !underWay(w);
    const weeks = state.loading ? [] : state.poWeeks.filter(toPrice);
    const regular = state.loading ? [] : state.futureWeeks.filter(toPrice);
    const g = state.gain;
    g.why = state.loading ? 'wait'
      : !team || !(team.players || []).length ? 'team'
        : !weeks.length ? 'weeks'
          : state.floors === undefined || state.values === undefined ? 'wait' : '';
    const key = g.why ? '' : `${state.token}|${me}|${weeks.join(',')}`;
    if (key === g.key) return;
    if (g.timer !== null) clearTimeout(g.timer);
    Object.assign(g, { key, weeks, regular, open: 0, by: new Map(), queue: [], timer: null, scale: null, stash: null });
    if (!key) return;
    const seen = new Map();   // the engine asks for one man's week many times over
    const projFor = (p, w) => {
      const at = `${p.playerId}|${w}`;
      if (!seen.has(at)) seen.set(at, num(projOf(p.playerId, w)));
      return seen.get(at);
    };
    g.open = openSpots(state.anchorTeams, team);
    g.stash = playoffStash({
      players: team.players.filter((p) => p.playerId !== null && p.playerId !== undefined).map(gainMan),
      slots: slotsForLeague(slotCountsFromLineups(state.anchorTeams)),
      weeks, regular, projFor, floors: state.floors, open: g.open,
    });
    g.queue = [...state.men.values()].filter(gainable);
    g.timer = setTimeout(runGain, 0);   // after this paint, never inside it
  }

  /** One slice; the column is drawn, coloured and sorted once it is whole. */
  function runGain() {
    const g = state.gain;
    g.timer = null;
    const started = Date.now();
    while (g.queue.length && Date.now() - started < GAIN_SLICE_MS) {
      const man = g.queue.shift();
      g.by.set(man.p.playerId, g.stash.of(gainMan(man.p)));
    }
    if (g.queue.length) { g.timer = setTimeout(runGain, 0); return; }
    // Anchored at zero, so a plus is never red (the Players page's `gainScale`).
    const gains = [...g.by.values()].map((r) => r.total).filter((v) => v > 0);
    g.scale = gains.length > 1 ? heatScale([...gains, ...gains.map((v) => -v)]) : null;
    table.querySelectorAll('tbody td.gain').forEach((td) => {
      const r = view.rows.get(String(td.parentNode.getAttribute('data-player')));
      if (r) td.outerHTML = gainCell(r);
    });
    resort(table);
  }

  const signed = (n) => (Math.abs(n) < 1e-9 ? '0' : (n > 0 ? '+' : '−') + Math.abs(n).toFixed(1));

  function gainCell(r) {
    const g = state.gain;
    // Taken, yours, or a man the site does not suggest: nothing to add.
    if (r.man.ownerId !== null) return `<td class="grouped gain">${dash}</td>`;
    if (g.why === 'wait') return '<td class="grouped gain wait">·</td>';
    if (!g.key) return `<td class="grouped gain">${dash}</td>`;
    if (!gainable(r.man)) return `<td class="grouped gain" title="K, D/ST and players with a Value under 1 are not suggested.">${dash}</td>`;
    const got = g.by.get(r.id);
    if (!got || g.queue.length) return '<td class="grouped gain wait">·</td>';
    if (!(got.total > 0)) {
      return `<td class="grouped gain muted" data-v="0" title="Adding ${esc(r.p.name)} would not raise your lineup in ${weekRange(g.weeks)}.">0</td>`;
    }
    const heat = heatOf(got.total, g.scale);
    return `<td class="grouped gain${heat ? ` ${heat.cls}` : ''}" data-v="${got.total}" data-c="gain">${signed(got.total)}${heatMarkHtml(heat)}</td>`;
  }

  function gainTitle() {
    const g = state.gain;
    if (g.why === 'team') return 'Pick your team on the Players page to see what adding each player would gain your lineup.';
    return `Points your best lineup gains${g.key ? ` over ${weekRange(g.weeks)}` : ' over the playoff weeks'} if you add them` +
      `${g.key && g.open > 0 ? ' to your open roster spot.' : ' and drop the man it costs least.'}`;
  }

  /** Who goes, then week by week, then what losing him costs before the playoffs. */
  function gainCard(r) {
    const g = state.gain;
    const got = g.by.get(r.id);
    if (!got || !(got.total > 0)) return null;
    const sum = (pick) => round1(got.weeks.reduce((a, w) => a + pick(w), 0));
    const href = got.drop ? playerHref(got.drop.playerId) : null;
    const who = !got.drop ? (g.open > 0 ? 'Open roster spot' : 'Open IR slot')
      : `Drop ${href ? `<a class="pref" href="${esc(href)}">${esc(got.drop.name)}</a>` : esc(got.drop.name)}`;
    return {
      title: r.p.name,
      sub: `Gain, ${weekRange(g.weeks)}`,
      tableHtml: `<div class="op-drop">${who}</div>` +
        '<table class="sc-rows"><thead><tr><th class="num">Wk</th><th class="num">Now</th>' +
        '<th class="num">With them</th><th class="num">+</th></tr></thead><tbody>' +
        got.weeks.map((w) => `<tr><td class="num">${w.week}</td><td class="num">${fmt(w.before)}</td>` +
          `<td class="num">${fmt(w.after)}</td><td class="num">${signed(w.delta)}</td></tr>`).join('') +
        `</tbody><tfoot><tr class="sc-total"><td class="lbl">Total</td><td class="num">${fmt(sum((w) => w.before))}</td>` +
        `<td class="num">${fmt(sum((w) => w.after))}</td><td class="num">${signed(got.total)}</td></tr>` +
        (got.cost === null ? '' : `<tr><td class="lbl" colspan="3">${weekRange(g.regular).replace('week', 'Week')} without ${esc(got.drop.name)}</td>` +
          `<td class="num">${signed(got.cost)}</td></tr>`) +
        '</tfoot></table>',
      href,
      hrefLabel: got.drop ? `Open ${got.drop.name}` : null,
    };
  }

  // --------------------------------------------------------------- rows

  /** His projection in a week: a number, null (none carried) or undefined (not read). */
  function projOf(id, week) {
    const m = state.proj.get(week);
    if (!m) return undefined;
    return m.has(id) ? m.get(id) : null;
  }

  /** His injury status in that week's read (a zero is judged by who he was THAT week). */
  function statusFor(p, week) {
    const m = state.status.get(week);
    return (m && m.get(p.playerId)) || p.injuryStatus || null;
  }

  /** Is a week with no number his known bye (then it is a 0 week)? */
  const byeBlank = (p, week, v) => v === null &&
    zeroKind(v, { week, byeWeek: byeWeekOf(p, state.byes), demo: state.isDemo }) === 'bye';
  /** Is this week his bye, whatever ESPN carried for it? (Not read: not judged.) */
  const byeWeekIs = (p, week, v) => v !== undefined &&
    zeroKind(v === null ? null : 0, { week, byeWeek: byeWeekOf(p, state.byes), demo: state.isDemo }) === 'bye';

  function myTeamId() {
    const picked = playersPrefs.get('team', null);
    if (picked !== null && state.teams.some((t) => String(t.id) === String(picked))) return String(picked);
    if (state.isDemo) return state.teams.length ? String(state.teams[0].id) : null;
    const saved = savedConfig();
    return saved && saved.teamId !== null && saved.teamId !== undefined ? String(saved.teamId) : null;
  }

  function buildRows() {
    const rows = [];
    const on = valueOn();
    for (const [id, man] of state.men) {
      const p = man.p;
      const future = state.futureWeeks.map((w) => projOf(id, w));
      const po = state.poWeeks.map((w) => projOf(id, w));
      // On Value each week counts as its projection's Value; which weeks count
      // is unchanged (Future leaves its 0 weeks out, Playoff counts them as 0).
      // Since 2026-10-22, with his position's waiver line known (`fill`), a 0
      // and his bye count as that line in both spans, and on Value each mean is
      // then ONE Value (`valueOf` of the mean in points).
      const fill = value.fillOf(state.base, p.position);
      const map = on ? (v) => asValue(p, v) : null;
      const byesF = state.futureWeeks.map((w, i) => byeWeekIs(p, w, future[i]));
      const byesP = state.poWeeks.map((w, i) => byeWeekIs(p, w, po[i]));
      const fPts = fill !== null ? spanMean(future, byesF, { fill }) : null;
      const pPts = fill !== null ? spanMean(po, byesP, { fill }) : null;
      const asOne = (m) => (m.mean === null || !on ? m : { ...m, mean: asValue(p, m.mean) });
      const f = fPts ? asOne(fPts)
        : spanMean(future, state.futureWeeks.map((w, i) => byeBlank(p, w, future[i])), { skipZeros: true, map });
      const pl = pPts ? asOne(pPts)
        : spanMean(po, state.poWeeks.map((w, i) => byeBlank(p, w, po[i])), { map });
      const espnAvg = num(man.seasonAvg);
      const avg = on && espnAvg !== null ? asValue(p, espnAvg) : espnAvg;
      // Week i as drawn: on Value a number projected above 0 is its Value (null
      // when none can be said); a Bye, a 0.0, a blank stay as they are (undefined).
      const poShownWeeks = on ? po.map((v) => (num(v) !== null && v > 0 ? asValue(p, v) : undefined)) : null;
      // Printed to the tenth, and the difference is of the two printed figures
      // (the site's rule: a printed difference is its two printed ends subtracted).
      const avgShown = avg === null ? null : round1(avg);
      const poShown = pl.mean === null ? null : round1(pl.mean);
      const futShown = f.mean === null ? null : round1(f.mean);
      rows.push({
        id, p, man,
        owner: man.ownerId === null ? null : (state.owners.get(String(man.ownerId)) || `Team ${man.ownerId}`),
        avg: avgShown, future: futShown, futureN: f.n, playoff: poShown, playoffN: pl.n,
        diff: diffOf(poShown, avgShown),
        // Tim, 2026-10-16: "make another derived column for these playoff
        // players that is playoff avg - future proj avg."
        diffFut: diffOf(poShown, futShown),
        futureValues: future, poValues: po, poShown: poShownWeeks, espnAvg, fill,
        // The means in points, for the cards on Value (the rows are points).
        futurePts: fPts && fPts.mean !== null ? round1(fPts.mean) : null,
        playoffPts: pPts && pPts.mean !== null ? round1(pPts.mean) : null,
      });
    }
    return rows;
  }

  const matches = (r) => {
    if (state.position === 'ALL') return true;
    if (state.position === FLEX) return FLEX_POSITIONS.includes(r.p.position);
    return r.p.position === state.position;
  };

  /** position -> a scale over one number per row (all rows, never the filtered ones). */
  function scalesByPosition(rows, pick) {
    const by = new Map();
    for (const r of rows) {
      if (!by.has(r.p.position)) by.set(r.p.position, []);
      const v = pick(r);
      if (num(v) !== null) by.get(r.p.position).push(v);
    }
    return new Map([...by].map(([pos, vals]) => [pos, heatScale(vals)]));
  }

  // --------------------------------------------------------------- render

  function render() {
    try {
      clearRuns('po');
      prepareGain();
      renderControls();
      renderTable();
      renderStatus();
      renderNote();
    } catch (err) {
      failed(host, err);
    }
  }

  function renderControls() {
    host.querySelectorAll('#poPosFilter button[data-pos]').forEach((b) => {
      b.classList.toggle('on', b.dataset.pos === state.position);
    });
    // Proj | Value: on no page until the league's lines are known, so a page
    // without them is the page it always was (the Players page's rule).
    const showCtl = $('#poShowCtl');
    if (showCtl) showCtl.hidden = state.base === null;
    host.querySelectorAll('#poShowToggle button[data-show]').forEach((b) => {
      b.classList.toggle('on', b.dataset.show === state.show);
    });
    const sw = $('#poShowMine');
    if (sw) sw.checked = state.showMine;
  }

  let view = { rows: new Map() };

  function renderTable() {
    const weeks = state.poWeeks;
    const all = buildRows();
    const me = myTeamId();
    const mineOk = (r) => state.showMine || me === null || r.man.ownerId === null || String(r.man.ownerId) !== me;
    const shown = all.filter((r) => matches(r) && mineOk(r));

    // Counts on the position buttons: this table's own rows (after the switch).
    const counts = { ALL: 0, [FLEX]: 0 };
    for (const pos of POSITIONS) counts[pos] = 0;
    for (const r of all.filter(mineOk)) {
      counts.ALL++;
      if (FLEX_POSITIONS.includes(r.p.position)) counts[FLEX]++;
      if (POS_ORDER.has(r.p.position)) counts[r.p.position]++;
    }
    host.querySelectorAll('#poPosFilter button[data-pos]').forEach((b) => {
      const slot = b.querySelector('.seg-count');
      if (slot) slot.textContent = counts.ALL ? String(counts[b.dataset.pos] ?? 0) : '';
    });

    const avgScales = scalesByPosition(all, (r) => r.avg);
    const futScales = scalesByPosition(all, (r) => r.future);
    const poScales = scalesByPosition(all, (r) => r.playoff);
    const weekScales = new Map();
    for (const pos of new Set(all.map((r) => r.p.position))) {
      const men = all.filter((r) => r.p.position === pos);
      // The scale reads the number on screen: the projection, or on Value its Value.
      weekScales.set(pos, weeks.map((_, i) => heatScale(men
        .filter((r) => num(r.poValues[i]) !== null && r.poValues[i] > 0)
        .map((r) => (r.poShown ? r.poShown[i] : r.poValues[i]))
        .filter((v) => num(v) !== null))));
    }
    view = { rows: new Map(all.map((r) => [String(r.id), r])) };

    table.querySelector('thead').innerHTML = headHtml(weeks);
    // Ten fixed columns (Player … PO − Fut, `headHtml`), then one per week.
    const cols = 10 + weeks.length;
    const tbody = table.querySelector('tbody');
    if (!shown.length) {
      const why = state.loading ? 'Reading the league’s players…'
        : state.error ? state.error
          : all.length ? 'Nobody at this position. Switch the filter back to All.'
            : 'No players to list.';
      tbody.innerHTML = `<tr class="empty-row"><td colspan="${cols}">${esc(why)}</td></tr>`;
    } else {
      tbody.innerHTML = shown.map((r) => rowHtml(r, weeks, {
        avg: heatOf(r.avg, avgScales.get(r.p.position)),
        future: heatOf(r.future, futScales.get(r.p.position)),
        playoff: heatOf(r.playoff, poScales.get(r.p.position)),
        weeks: weekScales.get(r.p.position) || [],
      })).join('');
    }
    resort(table);

    // A key names a mark only while the table draws it (the Players page's `syncKeys`).
    host.querySelectorAll('#poLegend [data-when]').forEach((el) => {
      if (tbody.querySelector(el.getAttribute('data-when'))) el.removeAttribute('hidden');
      else el.setAttribute('hidden', '');
    });
    const heatKey = $('#poHeatKey');
    if (heatKey) {
      heatKey.innerHTML = shown.length && tbody.querySelector('td.heat')
        ? '<strong>Colour compares men at the same position</strong>; ends carry an arrow and heavier type.'
        : '';
    }
  }

  function headHtml(weeks) {
    const on = valueOn();
    const asV = on ? ', as Values: points over the waiver line at their position' : '';
    // 2026-10-22: with the lines known, a 0 and a bye count as the waiver line.
    const zeroWords = state.base ? ' A bye or a 0 week counts as the waiver line at their position.' : null;
    const futTitle = state.futureWeeks.length
      ? `Their average projection over ${weekRange(state.futureWeeks)}, the regular season left${asV}.${zeroWords ?? ' A 0 week — bye or ruled out — is left out.'}`
      : 'The regular season is over: no weeks left to average.';
    const poTitle = `Their average projection over the playoff weeks (${weekRange(weeks)})${asV}.${zeroWords ?? ' Every week counts — a bye or a ruled-out 0 included.'}`;
    const avgTitle = on
      ? 'Their season average so far — ESPN’s figure — as a Value: points over the waiver line at their position.'
      : 'Their season average so far — ESPN’s figure.';
    const wk = weeks.map((w, i) => {
      const start = i === 0;
      const failedWeek = state.failed.has(w);
      const title = failedWeek
        ? `Week ${w} did not load — ESPN refused it. Reload the page to try again.`
        : on
          ? `ESPN’s projected points for week ${w}, a playoff week, as a Value: points over the waiver line at their position.`
          : `ESPN’s projected points for week ${w}, a playoff week.`;
      const cls = [start ? 'po-start' : '', failedWeek ? 'muted' : ''].filter(Boolean).join(' ');
      return `<th data-sort${cls ? ` class="${cls}"` : ''} title="${title}">${w}` +
        `${start ? '<span class="po-tag" aria-hidden="true">PO</span>' : ''}` +
        '<span class="sr-only"> (playoffs)</span></th>';
    }).join('');
    return `<tr>
       <th class="name" data-sort title="Every player on a roster, and the free agents the Players page lists. Click a rostered man’s name for a custom trade with them; a free agent’s for their row there.">Player</th>
       <th class="left" data-sort title="Their position.">Pos</th>
       <th class="left" data-sort title="Their NFL team.">Tm</th>
       <th class="left" data-sort title="Whose roster they are on this week, by first name.">Owner</th>
       <th class="grouped" data-sort title="${esc(gainTitle())}">Gain</th>
       <th data-sort title="${avgTitle}">Avg</th>
       <th data-sort title="${futTitle}">Future</th>
       <th data-sort title="${poTitle}">Playoff</th>
       <th data-sort title="Playoff minus Avg, as printed: green = projected above their average in the playoffs.">PO − Avg</th>
       <th data-sort title="Playoff minus Future, as printed: green = projected higher in the playoffs than in the rest of the regular season.">PO − Fut</th>
       ${wk}
     </tr>`;
  }

  function nameCell(r) {
    const { p } = r;
    const status = INJURY[p.injuryStatus] || null;
    const tag = status
      ? ` <span class="tag ${status.cls}" title="${esc(status.why)}">${status.tag}</span>`
      : '';
    // A ROSTERED MAN'S NAME GOES TO THE CUSTOM TRADE (Tim, 2026-10-16: "if you
    // click a players name in the player section or the playoffs section it
    // automatically brings you to the cusome trade section with the
    // appropriate user and that specific player selected"): his manager and
    // him, or him on your side when he is yours (js/links.js `tradeManHref`).
    // A free agent keeps his link to his row on the Players page.
    const trade = tradeManHref(p.playerId, r.man.ownerId, myTeamId());
    const href = trade || playerHref(p.playerId);
    // THE SITE'S PLAYER CARD on his name (Tim, 2026-10-16: "show the regular
    // week by week preview that is shown everywhere else in the cite when you
    // hover over a player in the playoffs section"): js/player-card.js's
    // `playerCardFromWeeks`, the one Home, Stats and Schedule use, from the
    // weeks this list read (this week through the last playoff week, the
    // playoff ones marked PO). Nothing is read for a card.
    const weeks = [...state.held.keys()].sort((a, b) => a - b);
    const tip = tipAttr(registerRun(playerCardFromWeeks(state.held, p, {
      weeks, currentWeek: state.currentWeek, byes: state.byes, demo: state.isDemo,
      playoffWeeks: state.poWeeks, id: `po:${p.playerId}`,
    // On a trade link the card is hover-only, so a tap on a phone follows the link.
    }), 'po'), { hoverOnly: Boolean(trade) });
    // `aria-label`, never `title`, on the link (js/touch-titles.js leaves links alone).
    const said = trade ? 'open a custom trade with them ticked' : 'open their row on the Players page';
    const link = href
      ? `<a class="pref" href="${esc(href)}"${tip} aria-label="${esc(p.name)} — ${said}">${esc(p.name)}</a>`
      : `<span class="pref"${tip} tabindex="0">${esc(p.name)}</span>`;
    return `<td class="name" data-v="${esc(String(p.name || '').toLowerCase())}">${link}${tag}</td>`;
  }

  /** A mean cell, coloured on its position's scale; it opens the weeks it is the mean of. */
  function meanCell(value, heat, kind, cls = '') {
    const classes = [cls, heat ? heat.cls : ''].filter(Boolean).join(' ');
    if (value === null) return `<td${cls ? ` class="${cls}"` : ''}>${dash}</td>`;
    return `<td${classes ? ` class="${classes}"` : ''} data-v="${value}" data-c="${kind}">` +
      `${fmt(value)}${heatMarkHtml(heat)}</td>`;
  }

  /** One playoff week's cell: the Players page's own Bye / 0.0 OUT / — / number. */
  function weekCell(r, week, v, scale, shown) {
    const { p } = r;
    if (v === undefined) {
      return state.failed.has(week)
        ? `<td class="muted" title="Week ${week} did not load — ESPN refused it. Reload the page to try again.">${dash}</td>`
        : `<td class="wait" title="Week ${week} has not been read yet.">·</td>`;
    }
    const back = retFor(p, week);
    const zero = zeroKind(v, {
      week, byeWeek: byeWeekOf(p, state.byes), injuryStatus: statusFor(p, week), demo: state.isDemo,
      backWeek: back ? back.back : null,
    });
    if (zero === 'bye') {
      return `<td class="bye" data-v="0" title="${esc(p.name)} is on bye in week ${week}. It counts as 0 in Playoff.">Bye</td>`;
    }
    if (v === null) {
      return `<td title="ESPN carried no projection for ${esc(p.name)} in week ${week}.">${dash}</td>`;
    }
    if (v === 0) {
      const why = `${esc(p.name)} is projected at 0.0 in week ${week}. It counts as 0 in Playoff.`;
      if (zero === 'out') {
        return `<td class="zero-out" data-v="0" title="${why}">0.0 <span class="zmark">${esc(outMark(statusFor(p, week), week, back ? back.back : null))}</span></td>`;
      }
      return `<td class="zero" data-v="0" title="${why}">0.0</td>`;
    }
    // On Value (`shown`) the cell prints that projection's Value, coloured and
    // sorted by it — the Players page's own rule.
    const n = shown === undefined ? v : shown;
    if (n === null) {
      return `<td title="No Value can be said at ${esc(p.position)}.">${dash}</td>`;
    }
    const heat = heatOf(n, scale);
    const est = !!back && back.est;
    return `<td${heat ? ` class="${heat.cls}"` : ''} data-v="${n}"` +
      `${est ? ` data-est="1" title="${esc(p.name)}, week ${week}: ${EST_WORDS}."` : ''}>` +
      `${est ? estText(n) : fmt(n)}${heatMarkHtml(heat)}</td>`;
  }

  function rowHtml(r, weeks, heat) {
    const { p } = r;
    const status = INJURY[p.injuryStatus] || null;
    const ownerCell = r.owner === null
      ? `<td class="left owner fa" data-v="~">${esc(AVAILABLE)}</td>`
      : `<td class="left owner" data-v="${esc(r.owner.toLowerCase())}">${esc(r.owner)}</td>`;
    const diffTd = (d, c) => (d === null
      ? `<td>${dash}</td>`
      : `<td class="${diffClass(d)}" data-v="${d}" data-c="${c}">${Math.abs(d) < 1e-9 ? '0' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1)}</td>`);
    const diffCell = diffTd(r.diff, 'diff') + diffTd(r.diffFut, 'diffFut');
    return `<tr data-player="${esc(r.id)}"${status && status.dim ? ' class="unavailable"' : ''}>
      ${nameCell(r)}
      <td class="left" data-v="${POS_ORDER.get(p.position) ?? 9}">${esc(p.position)}</td>
      <td class="left">${esc(p.proTeam || '')}</td>
      ${ownerCell}
      ${gainCell(r)}
      ${meanCell(r.avg, heat.avg, 'avg')}
      ${meanCell(r.future, heat.future, 'fut')}
      ${meanCell(r.playoff, heat.playoff, 'po', 'avg')}
      ${diffCell}
      ${weeks.map((w, i) => {
        const c = weekCell(r, w, r.poValues[i], heat.weeks[i] || null, r.poShown ? r.poShown[i] : undefined);
        return i === 0 ? c.replace(/^<td(?: class="([^"]*)")?/, (m, cls) => `<td class="${cls ? `${cls} ` : ''}po-start"`) : c;
      }).join('')}
    </tr>`;
  }

  // --------------------------------------------------------------- the previews

  /** Where a mean comes from: each week of its span, and the mean of them. */
  function spanCard(r, weeks, values, mean, n, what) {
    // 2026-10-22: with his waiver line known, a 0 and his bye count as it, and
    // the rows are points; on Value the total is the Value of their mean.
    if (r.fill !== null && r.fill !== undefined) {
      const f = r.fill;
      const rows = weeks.map((w, i) => {
        const v = values[i];
        if (v === undefined) return { label: `Week ${w}`, note: 'not read, left out', value: null };
        const zero = zeroKind(v, { week: w, byeWeek: byeWeekOf(r.p, state.byes), injuryStatus: statusFor(r.p, w), demo: state.isDemo });
        if (zero === 'bye' || byeWeekIs(r.p, w, v)) return { label: `Week ${w}`, note: `bye, counts ${fmt(f)}`, value: f };
        if (v === null) return { label: `Week ${w}`, note: 'no projection, left out', value: null };
        if (!(v > 0)) return { label: `Week ${w}`, note: `${zero === 'out' ? 'ruled out' : '0'}, counts ${fmt(f)}`, value: f };
        return { label: `Week ${w}`, value: v };
      });
      const pts = what === 'Future' ? r.futurePts : r.playoffPts;
      return {
        title: r.p.name,
        sub: `${what}, ${weekRange(weeks)}`,
        rows,
        total: valueOn()
          ? { label: `Value of the ${fmt(pts)} mean`, value: mean }
          : { label: `Mean of ${plural(n, 'week')}`, value: mean },
      };
    }
    const skip = what === 'Future';   // its 0 weeks are left out (spanMean)
    const rows = weeks.map((w, i) => {
      const v = values[i];
      if (v === undefined) return { label: `Week ${w}`, note: 'not read, left out', value: null };
      const zero = zeroKind(v, { week: w, byeWeek: byeWeekOf(r.p, state.byes), injuryStatus: statusFor(r.p, w), demo: state.isDemo });
      if (zero === 'bye') return { label: `Week ${w}`, note: skip ? 'bye, left out' : 'bye, counts 0', value: skip ? null : 0 };
      if (v === null) return { label: `Week ${w}`, note: 'no projection, left out', value: null };
      if (v === 0 && skip) return { label: `Week ${w}`, note: zero === 'out' ? 'ruled out, left out' : '0, left out', value: null };
      if (v === 0) return { label: `Week ${w}`, note: zero === 'out' ? 'ruled out, counts 0' : 'counts 0', value: 0 };
      // On Value the row is the Value the mean was taken of, beside its projection.
      if (valueOn()) return { label: `Week ${w}`, note: `Value of ${fmt(v)}`, value: asValue(r.p, v) };
      return { label: `Week ${w}`, value: v };
    });
    return {
      title: r.p.name,
      sub: `${what}, ${weekRange(weeks)}`,
      rows,
      total: { label: `Mean of ${plural(n, 'week')}`, value: mean },
    };
  }

  function cardFor(el) {
    const tr = el.closest && el.closest('tr');
    const r = tr ? view.rows.get(String(tr.getAttribute('data-player'))) : null;
    if (!r) return null;
    switch (el.getAttribute('data-c')) {
      case 'gain':
        return gainCard(r);
      case 'avg':
        if (valueOn()) {
          return {
            title: r.p.name,
            sub: 'Avg, as a Value',
            rows: [{ label: 'Season average so far', note: 'ESPN', value: r.espnAvg === null ? null : round1(r.espnAvg) }],
            total: { label: `Value at ${r.p.position}`, value: r.avg },
          };
        }
        return {
          title: r.p.name,
          sub: 'Avg',
          rows: [{ label: 'Season average so far', note: 'ESPN', value: r.avg }],
        };
      case 'fut':
        return spanCard(r, state.futureWeeks, r.futureValues, r.future, r.futureN, 'Future');
      case 'po':
        return spanCard(r, state.poWeeks, r.poValues, r.playoff, r.playoffN, 'Playoff');
      case 'diff':
        return {
          title: r.p.name,
          sub: 'PO − Avg',
          rows: [{ label: 'Playoff', value: r.playoff }, { label: 'Avg', value: r.avg }],
          total: { label: 'Difference', html: esc((r.diff > 0 ? '+' : r.diff < 0 ? '−' : '') + (r.diff === 0 ? '0' : Math.abs(r.diff).toFixed(1))), value: r.diff },
        };
      case 'diffFut':
        return {
          title: r.p.name,
          sub: 'PO − Fut',
          rows: [{ label: 'Playoff', value: r.playoff }, { label: 'Future', value: r.future }],
          total: { label: 'Difference', html: esc((r.diffFut > 0 ? '+' : r.diffFut < 0 ? '−' : '') + (r.diffFut === 0 ? '0' : Math.abs(r.diffFut).toFixed(1))), value: r.diffFut },
        };
      default:
        return null;
    }
  }

  // --------------------------------------------------------------- status and note

  function renderStatus() {
    const el = $('#poStatus');
    if (!el) return;
    const bits = [];
    if (state.error) bits.push(`<p class="neg">${esc(state.error)}</p>`);
    else if (state.isDemo && !state.loading) bits.push('<p>Demo data: invented squads, not your real league.</p>');
    if (state.loading && !state.isDemo && state.read.of) {
      bits.push(`<p class="muted">Reading ESPN’s weekly projections… ${Math.min(state.read.done, state.read.of)} of ${state.read.of}.</p>`);
    }
    const failedWeeks = [...state.failed].sort((a, b) => a - b);
    if (failedWeeks.length && !state.loading) {
      bits.push(`<p class="neg">ESPN did not return week${failedWeeks.length === 1 ? '' : 's'} ${failedWeeks.join(', ')}. Reload the page to try again.</p>`);
    }
    el.innerHTML = bits.join('');
  }

  function renderNote() {
    const el = $('#poNote');
    if (!el) return;
    const lead = (s) => `<span class="lead">${s}.</span> `;
    const parts = [
      lead('Who is listed') + 'Everyone on a roster this week, under their owner’s first name, and the ' +
        `${POOL_LIMIT} most-owned free agents — the Players page’s list — as “${AVAILABLE}”.`,
      lead('Gain') + 'Available players only: points your best lineup gains over the playoff weeks if you add them and drop the man ' +
        'whose loss costs those weeks least (an open roster or IR spot is used first; the fullest squad in the league is taken as the ' +
        'roster size). Never below 0, and always points. No slot counts below the third-best free agent at its position. ' +
        'The preview names the drop and what your lineup loses without them in the regular weeks left. ' +
        'K, D/ST and players with a Value under 1 are not suggested.',
      lead('Avg') + 'Their season average so far: ESPN’s own figure, the one on their player card.',
      lead('Future and Playoff') + 'Their average projection over the regular-season weeks left ' +
        `(${weekRange(state.futureWeeks)}) and over the playoff weeks (${weekRange(state.poWeeks)}). ` +
        'In Playoff every week counts: a bye or a man ruled out is a 0, not left out. ' +
        'In Future a 0 week (bye or ruled out) is left out. ' +
        'Only a week with no projection at all is left out. Tap a figure for its weeks.',
      lead('PO − Avg') + 'Playoff minus Avg, as printed: green means projected above their average in the playoffs.',
      lead('PO − Fut') + 'Playoff minus Future, as printed: green means projected higher in the playoffs than in the regular weeks left.',
      lead('Colour') + 'Avg, Future, Playoff and each week compare men at the same position, ' +
        'the whole list at once — a filter never moves a colour.',
      // What Value is (rule 7) — only while there are lines, the Players page's words.
      ...(state.base ? [lead('Value') +
        'Points a week over the waiver line at their position; points below the starter line count ' +
        'half, and both lines are fixed for the season. On Value, each projection is shown that way, ' +
        'Future and Playoff are the means of them, and Avg is ESPN’s season average turned into a Value the same way.'] : []),
      state.isDemo
        ? lead('Cost') + 'Demo data costs nothing.'
        : lead('Cost') + `Each week from ${state.currentWeek ?? 'now'} through the last playoff week is read twice ` +
          '(rosters + wire) — the Players page’s Rest of season — and kept in this browser.',
    ];
    el.innerHTML = parts.map((s) => `<p>${s}</p>`).join('');
  }

  // --------------------------------------------------------------- wiring

  // Proj | Value is a repaint and nothing more: the lines are already held.
  host.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('#poShowToggle button[data-show]');
    if (!btn || btn.dataset.show === state.show) return;
    state.show = SHOW_CHOICE(btn.dataset.show);
    prefs.set('show', state.show);
    hidePop();
    render();
  });
  host.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('#poPosFilter button[data-pos]');
    if (!btn || btn.dataset.pos === state.position) return;
    state.position = FILTER_CHOICE(btn.dataset.pos);
    prefs.set('position', state.position);
    hidePop();
    render();
  });
  const sw = $('#poShowMine');
  if (sw) {
    sw.addEventListener('change', (e) => {
      state.showMine = Boolean(e.target.checked);
      playersPrefs.set('showMine', state.showMine);
      render();
    });
  }
  // Best playoff average first (the Playoff column).
  enableSort(table, { defaultIndex: 7 });
  wirePops(table, { selector: 'td[data-c]', card: cardFor });
  wireTips(table);

  // A league connected later turns the list live; a Sync re-reads it.
  // Started BEFORE the listener goes on: onConnection answers at once when a
  // league is already connected, and by then this read has claimed it.
  const saved = savedConfig();
  const first = saved ? loadLive(saved) : loadDemo();
  try {
    onConnection((conn) => {
      if (!conn) return;
      const saved = savedConfig();
      // The same league is already on screen or loading. A DIFFERENT league
      // loads even while one is loading (sweep 2026-10-16 #13); the token
      // stops the older read drawing.
      if (!saved || (!state.isDemo && state.leagueId === String(saved.leagueId))) return;
      loadLive(saved).catch((err) => failed(host, err));
    });
    document.addEventListener('ff:refresh', (e) => {
      if (state.isDemo) return;
      const saved = savedConfig();
      if (!saved) return;
      const go = loadLive(saved).catch((err) => failed(host, err));
      if (e && e.detail && typeof e.detail.waitUntil === 'function') e.detail.waitUntil(go);
    });
  } catch { /* no connection bar: the first read below still happens */ }

  await first;
}

/** A man in one week's reads (squads, then wire), or null. */
function findIn(teams, wire, id) {
  for (const t of teams || []) for (const p of t.players || []) if (p.playerId === id) return p;
  for (const p of wire || []) if (p.playerId === id) return p;
  return null;
}

/** The panel's fixed markup: the Taken panel's shape (waivers.html #takenPanel). */
function shellHtml() {
  const btn = (pos, label = pos, title = '') =>
    `<button type="button" data-pos="${pos}"${title ? ` title="${title}"` : ''}>${label}<span class="seg-count"></span></button>`;
  return `
    <div class="panel-head">
      <h2>Players</h2>
      <label class="switch" for="poShowMine">
        <input type="checkbox" role="switch" id="poShowMine" checked>
        <span class="switch-track" aria-hidden="true"></span>
        <span class="switch-text">Show my players</span>
      </label>
    </div>
    <p class="lede">Taken and available players, projected through the playoffs.</p>
    <div class="toolbar">
      <div class="ctl">
        <span class="ctl-label" id="poPosLabel">Position</span>
        <div class="segmented seg-sm" id="poPosFilter" role="group" aria-labelledby="poPosLabel">
          ${btn('ALL', 'All')}${btn('QB')}${btn('RB')}${btn('WR')}${btn('TE')}
          ${btn('FLEX', 'FLEX', 'Every running back, receiver and tight end at once. A filter only: each keeps their own position.')}
          ${btn('K')}${btn('DST')}
        </div>
      </div>
      <div class="ctl" id="poShowCtl" hidden>
        <span class="ctl-label" id="poShowLabel">Show</span>
        <div class="segmented seg-sm" id="poShowToggle" role="group" aria-labelledby="poShowLabel">
          <button type="button" data-show="proj" class="on">Proj</button>
          <button type="button" data-show="value">Value</button>
        </div>
      </div>
    </div>
    <div class="status po-status" id="poStatus"></div>
    <div class="legend" id="poLegend">
      <span class="key" data-when="td.bye" hidden><span class="sw bye">Bye</span> no game, counts 0</span>
      <span class="key" data-when="td.zero-out" hidden><span class="sw zero-out">0.0 <span class="zmark">OUT</span></span> ruled out, counts 0</span>
      <span class="key" data-when="td.zero" hidden><span class="sw">0.0</span> projected at zero</span>
      <span class="key"><span class="sw">&mdash;</span> no projection</span>
      <span class="key" data-when="td.heat-up-4" hidden><span class="sw heat heat-up-4">18.7 <span class="heatmark">&#9650;</span></span> best at their position</span>
      <span class="key" data-when="td.heat-dn-4" hidden><span class="sw heat heat-dn-4">9.8 <span class="heatmark">&#9660;</span></span> worst of them</span>
    </div>
    <div class="table-scroll"><table id="poPlayersTable">
      <thead></thead>
      <tbody></tbody>
    </table></div>
    <p class="panel-note" id="poHeatKey"></p>
    <details class="explain">
      <summary>How to read this table</summary>
      <div class="panel-note" id="poNote"></div>
    </details>`;
}
