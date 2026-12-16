// PLAYER LAB (player.html; Tim, 2026-12-01: "a brand new player-analysis page
// with usage graphs"). One player, seven drawings of how he is used and what
// he makes of it. The arithmetic is js/usage.js, the drawings js/usage-charts.js.
//
// WHAT IT READS, AND HOW OFTEN (measured on public league 1241838, 2026-12-01):
//   first visit   the schedule (1), this week's rosters (1, unless this browser
//                 already holds them), this week's free agents (1), then every
//                 finished week of the pool's stat lines in ONE request per 100
//                 players (`espn.fetchPlayersWeeks`). The pool is every rostered
//                 QB/RB/WR/TE plus the most-owned free agents, 200 at most: 2.
//   a later visit the schedule only (1). The decoded lines are kept in this
//                 browser (`ff.lab.1.<league>-<season>`) until a new week
//                 finishes; then only that week is asked for.
//   a synced copy nothing at all from ESPN (rule 20): the kept copy if there
//                 is one, else the synced rosters' scores with the counts from
//                 the usage file (carries, targets, catches, yards; no
//                 touchdowns or passing, so those boxes step aside).
// Displays 8 to 10 read the nightly usage file (data/usage-<season>.json,
// js/usage-file.js): one static file from this site, never ESPN. nflverse,
// CC-BY 4.0, credited in the page foot.
// The sample league makes no request and is never stored; its usage numbers
// are made up off its own lines (`U.demoUsageDoc`).

import * as season from './season.js';
import { loadUsage } from './usage-file.js';
import * as espn from './espn.js';
import * as capture from './capture.js';
import * as U from './usage.js';
import * as C from './usage-charts.js';
import { leastSquares } from './charts.js';
import { stdev } from './stats.js';
import { heatScale, heatOf, heatMarkHtml } from './heat.js';
import { wirePops } from './pop.js';
import { searchPlayers } from './value-measure.js';
import { savedConfig, onConnection } from './connection.js';
import { scope } from './prefs.js';

const $ = (id) => document.getElementById(id);
const prefs = scope('lab');
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Players read per league: rostered skill players first, then the most-owned free agents. */
export const POOL_MAX = 200;
/** Rows in the opportunity grid (the picked player is added when he is not among them). */
export const GRID_ROWS = 12;
const KEEP = 'ff.lab.1.';
const KEEP_V = 2;
const NOUN = { QB: 'quarterbacks', RB: 'running backs', WR: 'wide receivers', TE: 'tight ends' };
const hrefOf = (id) => `player.html?p=${id}`;

const state = {
  source: prefs.get('source', 'demo'),
  loadToken: 0,
  lab: null,            // { isDemo, leagueName, weeks, players: Map, others: Map, mine: Set, basis }
  id: null,
  cmp: [null, null],
  mode: null,           // the opportunity grid's measure
  split: 'rz',          // the team split: red-zone looks ('rz') or every carry and target ('all')
  direct: null,         // ESPN read directly: { key, items, teamOf } to fetch one more player; null otherwise
};

/**
 * Search rows for every player in the usage file whom the lab has not read
 * (Tim, 2026-12-08: "when I search pat bryant in the player lab nobody comes
 * up": the pool is only rostered players and the most-owned free agents).
 * Picking one reads his lines then (`addOutsider`). Value -1 so a pool player
 * of the same name lists first.
 */
export function outsiders(lab, usage) {
  if (!lab || lab.isDemo || !usage || typeof usage.ids !== 'function') return [];
  const out = [];
  for (const id of usage.ids()) {
    if (lab.players.has(id) || lab.others.has(id)) continue;
    const p = usage.player(id);
    if (!p || !p.name || !U.isSkill(p.pos)) continue;
    const last = p.weeks.length ? p.weeks[p.weeks.length - 1] : null;
    out.push({ playerId: id, name: p.name, position: p.pos, team: (last && last.team) || '', value: -1, outside: true });
  }
  return out;
}

// ------------------------------------------------------------------ the cards

let cards = new Map();
let seq = 0;
/** The attributes of a mark a reader can point at: its stat card's key (js/pop.js). */
const hit = (spec, cls = null) => {
  seq += 1;
  cards.set(String(seq), spec);
  return `${cls !== null ? ` class="${cls}"` : ''} data-lab-k="${seq}" tabindex="0"`;
};

function setStatus(msg, isError = false) {
  const el = $('sourceStatus');
  el.innerHTML = msg;
  el.style.color = isError ? 'var(--err)' : 'var(--dim)';
}

// -------------------------------------------------------------------- the lab

/** Everything worked out once per load: season sums, and each position's group. */
function finish(lab) {
  lab.tot = new Map();
  lab.byPos = new Map(U.SKILL_POSITIONS.map((p) => [p, []]));
  for (const P of lab.players.values()) {
    if (!U.isSkill(P.pos)) continue;
    const tot = U.totalsOf(P, lab.weeks);
    lab.tot.set(P.id, tot);
    if (tot.g) lab.byPos.get(P.pos).push({ id: P.id, P, tot, pos: P.pos });
  }
  lab.memo = new Map();
  return lab;
}

/** A figure across the player's position, worked out once. */
function acrossOf(key, pos) {
  const k = `${pos}:${key}`;
  if (!state.lab.memo.has(k)) state.lab.memo.set(k, U.across(key, state.lab.byPos.get(pos) || []));
  return state.lab.memo.get(k);
}

const through = (lab) => (lab.weeks.length ? `week${lab.weeks.length > 1 ? 's' : ''} ${lab.weeks[0]}${lab.weeks.length > 1 ? ` to ${lab.weeks[lab.weeks.length - 1]}` : ''}` : 'no finished week');

// ------------------------------------------------------------- sample league

async function loadDemo() {
  const token = ++state.loadToken;
  setStatus('Generated sample data, not your real league.');
  const mod = await import('./demo-rosters.js');
  if (token !== state.loadToken) return;
  const weeks = [];
  const players = new Map();
  const others = new Map();
  for (let wk = 1; wk <= 18; wk += 1) {
    const got = mod.generateDemoWeekRosters(wk);
    const all = (got && got.teams ? got.teams : []).flatMap((t) => t.players || []);
    if (!all.some((p) => typeof p.actual === 'number')) continue;
    weeks.push(wk);
    for (const p of all) {
      const posId = Number(Object.keys(U.POSITION_OF).find((k) => U.POSITION_OF[k] === p.position));
      if (!U.isSkill(p.position)) { others.set(p.playerId, { id: p.playerId, name: p.name, pos: p.position, team: p.proTeam }); continue; }
      if (!players.has(p.playerId)) players.set(p.playerId, { id: p.playerId, name: p.name, posId, pos: p.position, teamId: 0, team: p.proTeam, w: {} });
      const P = players.get(p.playerId);
      P.team = p.proTeam;
      const sat = typeof p.actual !== 'number' || (p.actual === 0 && !p.projected);
      if (sat) { P.w[wk] = { pts: null, proj: p.projected ?? null, u: null, split: null }; continue; }
      const line = U.demoLine(p.position, p.actual, p.playerId * 100 + wk);
      P.w[wk] = { pts: p.actual, proj: p.projected ?? null, u: U.decodeLine(line), split: U.pointsSplit(line, U.DEMO_ITEMS, posId, p.actual) };
    }
  }
  adopt(finish({
    isDemo: true, leagueName: 'Sample league', weeks, players, others, mine: new Set(),
    basis: `${players.size} sample players on rosters`,
    usage: U.demoUsageDoc(players.values(), weeks),
  }));
}

// ---------------------------------------------------------------- real league

function keptCopy(key) {
  try {
    const got = JSON.parse(localStorage.getItem(key) || 'null');
    // v 1 copies were made with no scoring items in hand (every point filed as
    // "Other"), so they are read again once and written over as v 2.
    return got && got.v === KEEP_V && Array.isArray(got.players) ? got : null;
  } catch { return null; }
}

function keep(key, lab, free) {
  const body = {
    v: KEEP_V, at: Date.now(), weeks: lab.weeks, free,
    mine: [...lab.mine], leagueName: lab.leagueName,
    players: [...lab.players.values()].map(U.pack),
    others: [...lab.others.values()].map((o) => [o.id, o.name, o.pos, o.team]),
  };
  // No room is not an error: the next visit reads ESPN again.
  try { localStorage.setItem(key, JSON.stringify(body)); } catch { /* full */ }
}

function fromKept(got) {
  return {
    isDemo: false, leagueName: got.leagueName || '', weeks: got.weeks,
    players: new Map(got.players.map((a) => { const P = U.unpack(a); return [P.id, P]; })),
    others: new Map((got.others || []).map(([id, name, pos, team]) => [id, { id, name, pos, team }])),
    mine: new Set(got.mine || []), free: got.free || 0,
  };
}

const basisOf = (lab) => {
  const n = [...lab.players.values()].filter((P) => U.isSkill(P.pos)).length;
  if (lab.partial) return `${n} rostered players`;
  return `${n} players: every rostered one and the ${lab.free} most-owned free agents`;
};

/**
 * The synced copy with no kept lines: the synced rosters' scores and
 * projections (one cloud read, no ESPN) with each week's counts from the usage
 * file. A week counts when both have it.
 */
async function fromSynced(weeks, usage, teamId) {
  const byWeek = await season.fetchWeeksRosters(weeks);
  const players = new Map();
  const others = new Map();
  const mine = new Set();
  for (const wk of weeks) {
    for (const t of byWeek.get(wk) || []) {
      for (const p of t.players || []) {
        if (!U.isSkill(p.position)) { others.set(p.playerId, { id: p.playerId, name: p.name, pos: p.position, team: p.proTeam }); continue; }
        if (teamId !== null && teamId !== undefined && Number(t.id) === Number(teamId)) mine.add(p.playerId);
        const posId = Number(Object.keys(U.POSITION_OF).find((k) => U.POSITION_OF[k] === p.position));
        if (!players.has(p.playerId)) players.set(p.playerId, { id: p.playerId, name: p.name, posId, pos: p.position, teamId: 0, team: p.proTeam, w: {} });
        const P = players.get(p.playerId);
        P.team = p.proTeam;
        const r = usage.week(p.playerId, wk);
        const pts = typeof p.actual === 'number' ? p.actual : null;
        const proj = typeof p.projected === 'number' ? p.projected : null;
        P.w[wk] = r && pts !== null ? { pts, proj, u: U.lineFromUsage(r), split: null } : { pts: null, proj, u: null, split: null };
      }
    }
  }
  return { isDemo: false, partial: true, weeks, players, others, mine, free: 0 };
}

/** @param {boolean} [again] Sync was pressed: read the rosters again (only new players' lines are asked for). */
async function loadLive(again = false) {
  const saved = savedConfig();
  if (!saved) {
    setStatus('No league connected yet. Connect one in the bar above.', true);
    return false;
  }
  const token = ++state.loadToken;
  const stale = () => token !== state.loadToken;
  espn.configure({ leagueId: saved.leagueId, season: saved.season });
  setStatus('Loading your league from ESPN…');
  const usageP = loadUsage();   // this site's own file, read once alongside

  let data;
  let items = [];
  try {
    const schedule = await season.fetchSchedule();
    data = capture.normalizeSchedule(schedule, { isDemo: false });
    // The league's scoring items come off the schedule as read: the
    // normalized copy drops them, and with none every point is "Other".
    items = U.scoringItemsOf(schedule);
  } catch (err) {
    if (!stale()) setStatus(esc(err.message), true);
    return false;
  }
  if (stale()) return true;
  const asOf = capture.liveAsOf(data);
  const weeks = [];
  for (let wk = 1; wk < Math.min(asOf, 19); wk += 1) weeks.push(wk);
  const key = `${KEEP}${saved.leagueId}-${saved.season}`;
  const got = keptCopy(key);
  const teamOf = (id) => espn.PRO_TEAMS[id] || '';

  // The phone's synced copy asks ESPN for nothing: the kept lines, or a quiet line.
  let synced = null;
  try { synced = await season.cloudSource(); } catch { synced = null; }
  if (stale()) return true;
  state.direct = synced ? null : { key, items, teamOf };
  if (synced) {
    const usage = await usageP;
    if (stale()) return true;
    if (got) {
      adopt(finish({ ...fromKept(got), leagueName: data.leagueName, usage }), basisOf);
      setStatus(`Loaded ${esc(data.leagueName)} from the lines kept on this device.`);
      return true;
    }
    let lab = null;
    if (usage && weeks.length) {
      try { lab = await fromSynced(weeks, usage, saved.teamId); } catch { lab = null; }
      if (stale()) return true;
    }
    if (lab && lab.players.size) {
      adopt(finish({ ...lab, leagueName: data.leagueName, usage }), basisOf);
      setStatus(`Loaded ${esc(data.leagueName)} from the synced copy. Counts from the usage file; touchdowns and passing need the computer that syncs.`);
    } else {
      adopt(null, null, 'The lab reads ESPN directly, and this device shows a synced copy. Open it on the computer that syncs.');
      setStatus(`Loaded ${esc(data.leagueName)}.`);
    }
    return true;
  }

  const fresh = got && got.weeks.length === weeks.length && got.weeks.every((w, i) => w === weeks[i]);
  const wanted = Number(new URLSearchParams(window.location.search).get('p'));
  let lab;
  if (fresh && !again) {
    lab = { ...fromKept(got), leagueName: data.leagueName };
    // A link to a player outside the kept pool: his lines alone, one read, then kept too.
    if (Number.isFinite(wanted) && wanted > 0 && !lab.players.has(wanted) && !lab.others.has(wanted)) {
      try {
        for (const e of await espn.fetchPlayersWeeks([wanted], weeks)) {
          const P = U.readEntry(e, { weeks, items, teamOf });
          if (!P) continue;
          if (U.isSkill(P.pos)) lab.players.set(P.id, P);
          else lab.others.set(P.id, { id: P.id, name: P.name, pos: P.pos, team: P.team });
        }
        keep(key, lab, lab.free);
      } catch { /* the page opens on its default player */ }
      if (stale()) return true;
    }
  } else {
    if (!weeks.length) {
      adopt(null, null, 'No week has finished yet, so there is no usage to draw.');
      setStatus(`Loaded ${esc(data.leagueName)}.`);
      return true;
    }
    const week = Math.min(asOf, data.weeks[data.weeks.length - 1] ?? asOf);
    setStatus('Reading rosters and free agents…');
    let rosters, wire;
    try {
      [rosters, wire] = await Promise.all([
        season.fetchWeekRosters(week),
        season.fetchWireWeek(week).catch(() => []),
      ]);
    } catch (err) {
      if (!stale()) setStatus(esc(err.message), true);
      return false;
    }
    if (stale()) return true;
    const mine = new Set();
    const others = new Map();
    const ids = [];
    for (const t of rosters.teams || []) {
      for (const p of t.players || []) {
        if (!U.isSkill(p.position)) { others.set(p.playerId, { id: p.playerId, name: p.name, pos: p.position, team: p.proTeam }); continue; }
        ids.push(p.playerId);
        if (saved.teamId !== null && saved.teamId !== undefined && Number(t.id) === Number(saved.teamId)) mine.add(p.playerId);
      }
    }
    const rostered = ids.length;
    const freeAgents = (wire || []).filter((p) => U.isSkill(p.position))
      .sort((a, b) => (b.percentOwned ?? 0) - (a.percentOwned ?? 0));
    for (const p of freeAgents) { if (ids.length >= POOL_MAX) break; if (!ids.includes(p.playerId)) ids.push(p.playerId); }
    if (Number.isFinite(wanted) && wanted > 0 && !ids.includes(wanted) && !others.has(wanted)) ids.push(wanted);

    // A new week on top of a kept copy: only the weeks not held, and every week of a new player.
    const players = new Map();
    const held = got ? fromKept(got).players : new Map();
    const gotWeeks = new Set(got ? got.weeks : []);
    const newWeeks = weeks.filter((w) => !gotWeeks.has(w));
    const known = ids.filter((id) => held.has(id));
    const unknown = ids.filter((id) => !held.has(id));
    setStatus(`Reading ${ids.length} players’ box scores…`);
    try {
      const [a, b] = await Promise.all([
        known.length && newWeeks.length ? espn.fetchPlayersWeeks(known, newWeeks) : [],
        unknown.length ? espn.fetchPlayersWeeks(unknown, weeks) : [],
      ]);
      for (const id of known) players.set(id, held.get(id));
      for (const e of a) {
        const P = U.readEntry(e, { weeks: newWeeks, items, teamOf });
        const old = P && players.get(P.id);
        if (old) { Object.assign(old.w, P.w); old.team = P.team; old.teamId = P.teamId; }
      }
      for (const e of b) {
        const P = U.readEntry(e, { weeks, items, teamOf });
        if (!P) continue;
        if (U.isSkill(P.pos)) players.set(P.id, P);
        else others.set(P.id, { id: P.id, name: P.name, pos: P.pos, team: P.team });
      }
    } catch (err) {
      if (!stale()) setStatus(esc(err.message), true);
      return false;
    }
    if (stale()) return true;
    lab = { isDemo: false, leagueName: data.leagueName, weeks, players, others, mine, free: Math.max(0, ids.length - rostered) };
    keep(key, lab, lab.free);
  }
  lab.usage = await usageP;
  if (stale()) return true;
  adopt(finish(lab), basisOf);
  setStatus(`Loaded ${esc(data.leagueName)}. Box scores for ${through(lab)}, kept on this device.`);
  return true;
}

// ------------------------------------------------------------------- choosing

function adopt(lab, basis = null, quiet = '') {
  state.lab = lab;
  state.quiet = quiet;
  if (lab && basis) lab.basis = basis(lab);
  if (lab) {
    const asked = Number(new URLSearchParams(window.location.search).get('p'));
    const last = Number(prefs.get('p'));
    const has = (id) => lab.players.has(id) || lab.others.has(id);
    const best = (list) => list.filter((g) => g.tot.g >= U.MIN_GAMES).sort((a, b) => b.tot.pts / b.tot.g - a.tot.pts / a.tot.g)[0];
    const all = [...lab.byPos.values()].flat();
    const mine = all.filter((g) => lab.mine.has(g.id));
    const first = best(mine) || best(lab.byPos.get('RB') || []) || best(all) || all[0];
    state.id = has(asked) ? asked : !lab.isDemo && has(last) ? last : first ? first.id : null;
    state.cmp = [null, null];
    state.mode = null;
  }
  render();
}

function pick(id, { url = true } = {}) {
  const lab = state.lab;
  if (!lab || !(lab.players.has(id) || lab.others.has(id))) return;
  state.id = id;
  state.cmp = [null, null];
  if (!lab.isDemo) prefs.set('p', id);
  if (url) { try { window.history.replaceState(null, '', hrefOf(id)); } catch { /* file:// */ } }
  render();
}

/** The default comparison: the position's best scorer a game (the next one down for the best himself). */
function compareIds(P) {
  const group = (state.lab.byPos.get(P.pos) || []).filter((g) => g.id !== P.id && g.tot.g >= U.MIN_GAMES)
    .sort((a, b) => b.tot.pts / b.tot.g - a.tot.pts / a.tot.g);
  if (state.cmp[0] === null && state.cmp[1] === null) state.cmp = [group[0] ? group[0].id : 0, 0];
  return { group, ids: state.cmp.filter((id) => id && id !== P.id && state.lab.players.has(id)) };
}

// --------------------------------------------------------------------- drawing

const widthOf = (id) => { const el = $(id); return (el && el.clientWidth) || 340; };
const show = (id, on) => { const el = $(id); if (el) el.hidden = !on; };

function render() {
  const lab = state.lab;
  cards = new Map();
  const live = state.source === 'live';
  $('modeBadge').className = `badge ${live ? 'live' : 'demo'}`;
  $('modeBadge').textContent = live ? 'Live' : 'Demo';
  $('sourceToggle').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.src === state.source));
  if (!lab) {
    $('pageSub').textContent = '';
    $('labName').textContent = 'Player lab';
    $('labMeta').textContent = '';
    $('labTiles').innerHTML = '';
    $('labQuiet').textContent = state.quiet || '';
    show('labQuiet', Boolean(state.quiet));
    show('labBody', false);
    return;
  }
  $('pageSub').textContent = lab.isDemo
    ? `A generated sample league, ${through(lab)}.`
    : `${lab.leagueName} · ${through(lab)}`;
  const P = lab.players.get(state.id);
  const other = lab.others.get(state.id);
  const tot = P ? lab.tot.get(P.id) : null;
  if (!P || !tot || !tot.g) {
    const who = P || other;
    $('labName').textContent = who ? who.name : 'Pick a player';
    $('labMeta').textContent = who ? `${who.pos} · ${who.team}` : '';
    $('labTiles').innerHTML = '';
    $('labQuiet').textContent = !who ? 'Search for a quarterback, running back, receiver or tight end.'
      : other ? 'Kickers and defenses are not covered yet.' : 'He has not played a finished week yet.';
    show('labQuiet', true);
    show('labBody', false);
    return;
  }
  show('labQuiet', false);
  show('labBody', true);
  $('labName').textContent = P.name;
  $('labMeta').textContent = `${P.pos} · ${P.team} · ${tot.g} game${tot.g === 1 ? '' : 's'}${lab.mine.has(P.id) ? ' · your team' : ''}`;
  // A copy off the usage file alone has no touchdowns or passing: those boxes step aside.
  const part = Boolean(lab.partial);
  const qbPart = part && P.pos === 'QB';
  show('labSourcesPanel', !part);
  show('labScatterPanel', !qbPart);
  show('labRadarPanel', !qbPart);
  drawTiles(P, tot);
  drawLog(P, tot);
  drawGrid(P);
  if (!part) drawSources(P, tot);
  drawBoom(P);
  drawEfficiency(P, tot);
  if (!qbPart) drawScatter(P);
  if (!qbPart) drawRadar(P, tot);
  drawUsage(P);
  for (const el of document.querySelectorAll('[data-lab-basis]')) el.textContent = `Compared with ${lab.basis}, through ${through(lab)}.`;
}

/** Keys a copy off the usage file alone can print (no touchdowns, no passing). */
const PARTIAL_OK = new Set(['ypc', 'ypt', 'catchRate', 'ypr', 'carG', 'tgtG', 'ruYdG', 'touchG', 'ydG', 'ptsG']);

function drawTiles(P, tot) {
  const noun = NOUN[P.pos];
  const keys = state.lab.partial
    ? (P.pos === 'QB' ? ['ptsG', 'carG', 'ruYdG'] : ['ptsG', 'touchG', 'ydG', 'tgtG'])
    : P.pos === 'QB' ? ['ptsG', 'attG', 'ydG', 'td'] : ['ptsG', 'touchG', 'ydG', 'td'];
  const tiles = keys.map((key) => {
    const f = U.FIGURES[key];
    const ac = acrossOf(key, P.pos);
    const v = ac.values.get(P.id) ?? null;
    const text = U.figureText(key, v);
    const scale = heatScale([...ac.values.values()], { fmt: (x) => U.figureText(key, x) });
    const h = v === null ? null : heatOf(v, scale, { what: noun });
    const place = ac.place(P.id);
    const label = `${f.label}${f.per === 'g' ? ' a game' : ''}`;
    const spec = {
      title: label, sub: P.name,
      rows: [{ label: 'His', value: text }, { label: `Middle ${noun}`, value: U.figureText(key, ac.middle) }, { label: 'Rank', value: C.placeText(place) }],
      foot: v === null ? `Needs ${U.MIN_GAMES} games.` : `${U.figureBasis(key, tot, P.pos)}.`,
    };
    return `<div class="stat lab-tile ${h ? h.cls : ''}"${hit(spec)}><span class="k">${esc(label)}</span><b class="v">${text}${heatMarkHtml(h)}</b>` +
      `<small>${place ? esc(C.placeText(place)) : '&nbsp;'}</small></div>`;
  });
  tiles.push(`<div class="stat lab-tile"><span class="k">Games</span><b class="v">${tot.g}</b><small>of ${state.lab.weeks.length} weeks</small></div>`);
  $('labTiles').innerHTML = tiles.join('');
}

function drawLog(P, tot) {
  $('labLog').innerHTML = C.usageLog({ P, weeks: state.lab.weeks, tot, hit, partial: Boolean(state.lab.partial) });
}

function drawGrid(P) {
  const lab = state.lab;
  const modes = C.gridModes(P.pos, Boolean(lab.partial));
  if (!modes.includes(state.mode)) state.mode = modes.includes('touch') ? 'touch' : modes[0];
  $('labGridMode').innerHTML = modes.map((k) =>
    `<button type="button" data-mode="${k}"${k === state.mode ? ' class="on"' : ''}>${C.GRID_MODES[k].label}</button>`).join('');
  const m = C.GRID_MODES[state.mode];
  const avg = (g) => {
    let sum = 0;
    for (const x of U.playedWeeks(g.P, lab.weeks)) sum += m.of(x.u, g.pos);
    return sum / g.tot.g;
  };
  const ranked = (lab.byPos.get(P.pos) || []).filter((g) => g.tot.g >= U.MIN_GAMES || g.id === P.id)
    .map((g) => ({ P: g.P, avg: avg(g) })).sort((a, b) => b.avg - a.avg)
    .map((r, i) => ({ ...r, rank: i + 1, me: r.P.id === P.id }));
  const rows = ranked.slice(0, GRID_ROWS);
  const me = ranked.find((r) => r.me);
  if (me && !rows.includes(me)) rows.push(me);
  const out = C.heatGrid({ rows, weeks: lab.weeks, mode: state.mode, hit, href: hrefOf });
  $('labGrid').innerHTML = out.html;
  $('labGridKey').textContent = out.scale
    ? `Green above the average of the cells shown (${out.scale.mean.toFixed(1)}), red below. Dot = did not play.`
    : 'Dot = did not play.';
}

function drawSources(P, tot) {
  const share = (v) => (tot.pts > 0 ? `${Math.round((v / tot.pts) * 100)}%` : '—');
  $('labShares').innerHTML = [['tds', 'Touchdown share'], ['yards', 'Yardage'], ['catches', 'Catches'], ['other', 'Other']].map(([key, label]) => {
    const spec = {
      title: label, sub: P.name,
      rows: [{ label: `${C.SOURCES.find((s) => s.key === key).label} points`, value: tot[key].toFixed(1) }, { label: 'All points', value: tot.pts.toFixed(1) }],
      total: { label: 'Share', value: share(tot[key]) },
    };
    return `<div class="stat lab-tile lab-share lab-share-${key}"${hit(spec)}><span class="k">${label}</span><b class="v">${share(tot[key])}</b></div>`;
  }).join('');
  $('labSources').innerHTML = C.sourcesBars({ P, weeks: state.lab.weeks, width: widthOf('labSources'), hit });
}

function drawBoom(P) {
  const lab = state.lab;
  const played = U.playedWeeks(P, lab.weeks);
  const spread = U.spreadOf(played);
  const misses = [];
  for (const g of lab.byPos.get(P.pos) || []) {
    for (const x of U.playedWeeks(g.P, lab.weeks)) if (typeof x.proj === 'number') misses.push(x.pts - x.proj);
  }
  const sd = misses.length > 1 ? stdev(misses) : null;
  $('labBoom').innerHTML = C.boomStrip({ P, weeks: lab.weeks, spread, sd, width: widthOf('labBoom'), hit });
  $('labBoomKey').textContent = `Dot = score, tick = projection. Beat it in ${spread.over} of ${spread.judged} weeks.` +
    (spread.floor === null ? ` Floor and ceiling need ${U.SPREAD_MIN} games.` : '');
}

function drawEfficiency(P, tot) {
  const noun = NOUN[P.pos];
  const keys = state.lab.partial
    ? (P.pos === 'QB' ? ['ypc'] : U.EFFICIENCY[P.pos].filter((k) => PARTIAL_OK.has(k)))
    : U.EFFICIENCY[P.pos];
  const items = keys.map((key) => {
    const f = U.FIGURES[key];
    const ac = acrossOf(key, P.pos);
    const value = ac.values.get(P.id) ?? null;
    const list = [...ac.values.values()];
    const scale = f.plain ? null : heatScale(list, { invert: Boolean(f.lower), fmt: (x) => U.figureText(key, x) });
    const have = f.den ? tot[f.den] : tot.g;
    return {
      key, value, text: U.figureText(key, value, tot), middle: ac.middle,
      top: Math.max(0, ...list), place: ac.place(P.id),
      heat: value === null ? null : heatOf(value, scale, { what: noun }),
      basis: U.figureBasis(key, tot, P.pos),
      group: f.den ? `${ac.n} ${noun} with ${f.min}+ ${f.of}` : `${ac.n} ${noun} with ${U.MIN_GAMES}+ games`,
      need: f.den ? `Needs ${f.min} ${f.of}. He has ${have}.` : `Needs ${U.MIN_GAMES} games. He has ${have}.`,
    };
  });
  $('labEff').innerHTML = C.efficiencyBars({ items, hit, noun });
}

function drawScatter(P) {
  const lab = state.lab;
  const { ids } = compareIds(P);
  const xKey = 'touchG';
  const xLabel = P.pos === 'QB' ? 'Attempts and carries a game' : 'Touches a game';
  const points = (lab.byPos.get(P.pos) || []).filter((g) => g.tot.g >= U.MIN_GAMES).map((g) => ({
    id: g.id, name: g.P.name, team: `${g.pos} · ${g.P.team}`, g: g.tot.g,
    x: U.figure(xKey, g.tot, g.pos), y: U.figure('ptsG', g.tot, g.pos),
    tone: g.id === P.id ? 'me' : ids[0] === g.id ? 'c1' : ids[1] === g.id ? 'c2' : '',
  }));
  const fit = points.length >= 3 ? leastSquares(points.map(({ x, y }) => ({ x, y }))) : null;
  $('labScatter').innerHTML = C.usageScatter({ points, fit, xLabel, width: widthOf('labScatter'), hit, href: hrefOf });
  $('labScatterKey').textContent = fit
    ? `Line: ${fit.slope >= 0 ? '+' : '−'}${Math.abs(fit.slope).toFixed(2)} points for each extra one, across ${points.length} ${NOUN[P.pos]}.`
    : '';
}

function drawRadar(P, tot) {
  const lab = state.lab;
  const { group, ids } = compareIds(P);
  const options = (chosen) => `<option value="0">None</option>` + group.map((g) =>
    `<option value="${g.id}"${g.id === chosen ? ' selected' : ''}>${esc(g.P.name)}</option>`).join('');
  $('labCmp1').innerHTML = options(state.cmp[0]);
  $('labCmp2').innerHTML = options(state.cmp[1]);
  const axesOf = (X, t) => U.RADAR[X.pos].filter((k) => !lab.partial || PARTIAL_OK.has(k)).map((key) => {
    const ac = acrossOf(key, X.pos);
    return { key, text: U.figureText(key, ac.values.get(X.id) ?? null, t), place: ac.place(X.id) };
  });
  const players = [{ name: P.name, tone: 'me', axes: axesOf(P, tot) }];
  ids.forEach((id, i) => {
    const X = lab.players.get(id);
    players.push({ name: X.name, tone: state.cmp[0] === id ? 'c1' : 'c2', axes: axesOf(X, lab.tot.get(id)), i });
  });
  $('labRadar').innerHTML = C.radar({ players, noun: NOUN[P.pos], width: widthOf('labRadar'), hit });
}

// ------------------------------------------------- 8 to 10: the usage file

/** A usage figure across the file's players at a position, worked out once. */
function usageAcrossOf(key, pos) {
  const k = `u:${pos}:${key}`;
  if (!state.lab.memo.has(k)) state.lab.memo.set(k, U.usageAcross(state.lab.usage, key, pos, state.lab.weeks));
  return state.lab.memo.get(k);
}

/** Small tiles for usage figures: value, rank at the position, red/green where good or bad. */
function usageTiles(P, s, keys) {
  const noun = NOUN[P.pos];
  return keys.map((key) => {
    const f = U.USAGE_FIGURES[key];
    const ac = usageAcrossOf(key, P.pos);
    const v = s[key];
    const text = U.usageText(key, v);
    const scale = f.plain ? null : heatScale([...ac.values.values()], { fmt: (x) => U.usageText(key, x) });
    const h = v === null || !scale ? null : heatOf(v, scale, { what: noun });
    const place = ac.place(P.id);
    const need = key === 'ts' || key === 'ays' || key === 'adot' ? `Needs ${U.AIR_MIN} targets.` : `Needs ${U.MIN_GAMES} games.`;
    const spec = {
      title: f.label, sub: P.name,
      rows: [{ label: 'His', value: text }, { label: `Middle ${noun}`, value: U.usageText(key, ac.middle) }, { label: 'Rank', value: C.placeText(place) }],
      foot: v === null ? need : `Among ${ac.n} ${noun} in the usage file. Source: nflverse.`,
    };
    return `<div class="stat lab-tile lab-share ${h ? h.cls : ''}"${hit(spec)}><span class="k">${esc(f.label)}</span><b class="v">${text}${heatMarkHtml(h)}</b>` +
      `<small>${place ? esc(C.placeText(place)) : '&nbsp;'}</small></div>`;
  }).join('');
}

const USAGE_PANELS = ['lab-snaps', 'lab-air', 'lab-redzone'];

function drawUsage(P) {
  const lab = state.lab;
  const usage = lab.usage;
  const s = usage ? U.usageSeason(usage, P.id, lab.weeks) : null;
  const quiet = !usage ? 'The usage file could not be read.' : !s || !s.g ? 'No usage numbers for him yet.' : '';
  for (const id of USAGE_PANELS) {
    const q = $(id).querySelector('.lab-uquiet');
    q.textContent = quiet;
    q.hidden = !quiet;
    $(id).querySelector('.lab-ubody').hidden = Boolean(quiet);
  }
  $('labCreditAsOf').textContent = !lab.isDemo && usage && usage.asOf ? `, as of ${usage.asOf}` : '';
  if (quiet) return;
  const rows = new Map(s.rows.map((r) => [r.w, r]));
  const team = s.team;

  // 8. Snap share: him, and his team's others at his position (most snaps first, three at most).
  const snaps = new Map();
  for (const w of lab.weeks) {
    for (const r of usage.team(team, w)) {
      if (r.id === P.id || !U.inGroup(P.pos, r.pos)) continue;
      if (!snaps.has(r.id)) snaps.set(r.id, { id: r.id, name: r.name, pos: r.pos, rows: new Map(), n: 0 });
      const m = snaps.get(r.id);
      m.rows.set(w, r);
      m.n += r.snp || 0;
    }
  }
  const mates = [...snaps.values()].sort((a, b) => b.n - a.n).slice(0, 3);
  $('labSnapTiles').innerHTML = usageTiles(P, s, ['sp']) +
    `<div class="stat lab-tile lab-share"><span class="k">Snaps</span><b class="v">${s.snp}</b><small>${s.g} game${s.g === 1 ? '' : 's'}</small></div>`;
  $('labSnaps').innerHTML = C.snapLines({ weeks: lab.weeks, me: { id: P.id, name: P.name, rows }, mates, width: widthOf('labSnaps'), hit });
  $('labSnapKey').textContent = mates.length
    ? `Blue = him. Grey = ${team} ${mates.length === 1 ? mates[0].name : `${NOUN[P.pos]} (${mates.map((m) => m.name.split(' ').slice(-1)[0]).join(', ')})`}.`
    : 'Blue = him. Dot = a week he played.';

  // 9. Targets and air yards: for anyone who is thrown to.
  const thrownTo = P.pos !== 'QB';
  $('labAirQb').hidden = thrownTo;
  $('labAirBody').hidden = !thrownTo;
  if (thrownTo) {
    $('labAirTiles').innerHTML = usageTiles(P, s, ['ts', 'ays', 'adot']);
    $('labAir').innerHTML = C.airBars({ weeks: lab.weeks, name: P.name, rows, width: widthOf('labAir'), hit });
  }

  // 10. Red zone, and who gets the ball on his team.
  const rzSpec = {
    title: 'Inside the 20', sub: P.name,
    rows: [{ label: 'Red-zone carries', value: String(s.rzc) }, { label: 'Red-zone targets', value: String(s.rzt) }],
    total: { label: 'Looks', value: String(s.rz) }, foot: 'Source: nflverse.',
  };
  $('labRzTiles').innerHTML = usageTiles(P, s, ['rzG', 'rzShare']) +
    `<div class="stat lab-tile lab-share"${hit(rzSpec)}><span class="k">Inside the 20</span><b class="v">${s.rz}</b><small>${s.rzc} + ${s.rzt}</small></div>`;
  $('labRz').innerHTML = C.redZoneBars({ weeks: lab.weeks, name: P.name, rows, width: widthOf('labRz'), hit });
  drawSplit(P, team);
}

function drawSplit(P, team) {
  const what = state.split === 'all' ? 'all' : 'rz';
  $('labSplitMode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.split === what));
  $('labSplitHead').textContent = `Who gets the ball${team ? ` on ${team}` : ''}`;
  const list = team ? U.teamSplit(state.lab.usage, team, state.lab.weeks, what) : [];
  $('labSplit').innerHTML = C.teamSplitBars({ list, meId: P.id, team, what, hit, href: hrefOf });
}

// ---------------------------------------------------------------------- wiring

/** The stat card behind a mark (what a hover or a tap opens), or null. */
export const cardOf = (el) => cards.get(el.getAttribute('data-lab-k')) || null;
wirePops($('labHero'), { selector: '[data-lab-k]', card: cardOf });
wirePops($('labBody'), { selector: '[data-lab-k]', card: cardOf });

// A player's name in the grid, or the sheet's "Open in lab": the same page, no reload.
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href^="player.html?p="]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const id = Number(new URLSearchParams(a.getAttribute('href').split('?')[1]).get('p'));
  if (!state.lab || !(state.lab.players.has(id) || state.lab.others.has(id))) return;
  e.preventDefault();
  pick(id);
  $('labHero').scrollIntoView?.({ block: 'start' });
});

$('labGridMode').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mode]');
  const P = state.lab && state.lab.players.get(state.id);
  if (!btn || !P) return;
  state.mode = btn.dataset.mode;
  drawGrid(P);
});

$('labSplitMode').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-split]');
  const P = state.lab && state.lab.players.get(state.id);
  if (!btn || !P || !state.lab.usage) return;
  state.split = btn.dataset.split;
  const s = U.usageSeason(state.lab.usage, P.id, state.lab.weeks);
  if (s && s.team) drawSplit(P, s.team);
});

for (const [i, id] of [[0, 'labCmp1'], [1, 'labCmp2']]) {
  $(id).addEventListener('change', (e) => {
    const P = state.lab && state.lab.players.get(state.id);
    if (!P) return;
    state.cmp[i] = Number(e.target.value) || 0;
    if (state.cmp[0] && state.cmp[0] === state.cmp[1]) state.cmp[1 - i] = 0;
    drawScatter(P);
    drawRadar(P, state.lab.tot.get(P.id));
  });
}

// The search box: the Players page's own (css/app.css `.pa-find`, js/value-measure.js).
let found = [];
let at = -1;
function people() {
  const lab = state.lab;
  if (!lab) return [];
  const skill = [...lab.players.values()].filter((P) => U.isSkill(P.pos)).map((P) => {
    const t = lab.tot.get(P.id);
    return { playerId: P.id, name: P.name, position: P.pos, team: P.team, value: t && t.g ? t.pts / t.g : 0 };
  });
  const rest = [...lab.others.values()].map((o) => ({ playerId: o.id, name: o.name, position: o.pos, team: o.team, value: 0 }));
  return [...skill, ...rest];
}
function listFor(q) {
  const all = people();
  if (q.trim()) return searchPlayers([...all, ...outsiders(state.lab, state.lab && state.lab.usage)], q, { limit: 8 });
  // Nothing typed: your own players, else the top scorers a game.
  const mine = all.filter((p) => state.lab && state.lab.mine.has(p.playerId));
  return (mine.length ? mine : all).sort((a, b) => b.value - a.value).slice(0, 8);
}
function drawList(open) {
  const ul = $('labList');
  if (!open || !state.lab) { ul.hidden = true; ul.innerHTML = ''; found = []; at = -1; return; }
  found = listFor($('labFind').value);
  at = found.length ? 0 : -1;
  ul.innerHTML = found.length
    ? found.map((p, i) => `<li role="option" data-i="${i}"${i === at ? ' class="on"' : ''}><span class="nm">${esc(p.name)}</span><span class="ps">${esc(p.position)} · ${esc(p.team)}</span></li>`).join('')
    : '<li class="none">No player by that name</li>';
  ul.hidden = false;
}
function choose(i) {
  const p = found[i];
  if (!p) return;
  $('labFind').value = '';
  drawList(false);
  $('labFind').blur();
  if (p.outside) addOutsider(p);
  else pick(p.playerId);
}

/** A searched player outside the pool: his lines read from ESPN once, then kept with the rest. */
async function addOutsider(p) {
  const lab = state.lab;
  const d = state.direct;
  if (!lab || lab.isDemo) return;
  if (!d) {
    setStatus(`${esc(p.name)} isn't in this league's synced copy. Open the lab on the computer that syncs to load him.`);
    return;
  }
  const token = state.loadToken;
  setStatus(`Reading ${esc(p.name)}’s box scores…`);
  try {
    for (const e of await espn.fetchPlayersWeeks([p.playerId], lab.weeks)) {
      const P = U.readEntry(e, { weeks: lab.weeks, items: d.items, teamOf: d.teamOf });
      if (!P) continue;
      if (U.isSkill(P.pos)) lab.players.set(P.id, P);
      else lab.others.set(P.id, { id: P.id, name: P.name, pos: P.pos, team: P.team });
    }
  } catch (err) {
    if (token === state.loadToken) setStatus(esc(err.message), true);
    return;
  }
  if (token !== state.loadToken || state.lab !== lab) return;
  if (!lab.players.has(p.playerId) && !lab.others.has(p.playerId)) {
    setStatus(`ESPN sent no lines for ${esc(p.name)}.`, true);
    return;
  }
  keep(d.key, lab, lab.free);
  finish(lab);
  setStatus(`Loaded ${esc(p.name)} from ESPN, kept on this device.`);
  pick(p.playerId);
}
$('labFind').addEventListener('input', () => drawList(true));
$('labFind').addEventListener('focus', () => drawList(true));
$('labFind').addEventListener('blur', () => setTimeout(() => drawList(false), 150));
$('labFind').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { drawList(false); return; }
  if (e.key === 'Enter') { e.preventDefault(); choose(at); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  if (!found.length) return;
  at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length;
  [...$('labList').children].forEach((li, i) => li.classList.toggle('on', i === at));
});
$('labList').addEventListener('mousedown', (e) => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  e.preventDefault();
  choose(Number(li.dataset.i));
});

// The drawings are sized to their boxes: redraw when the boxes change width.
let lastWidth = widthOf('labSources');
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const w = widthOf('labSources');
    if (w === lastWidth) return;
    lastWidth = w;
    render();
  }, 150);
});

let sourcePicked = false;
$('sourceToggle').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-src]');
  if (!btn) return;
  sourcePicked = true;
  state.source = btn.dataset.src;
  prefs.set('source', state.source);
  if (state.source === 'demo') loadDemo();
  else loadLive();
});

// A league the connection bar finds after boot: go live, unless parked on demo.
let triedLive = false;
onConnection((conn) => {
  if (!conn || state.source === 'live') return;
  if (triedLive || sourcePicked || prefs.get('source') === 'demo') return;
  triedLive = true;
  state.source = 'live';
  loadLive();
});

// Sync now, or a roster move js/season.js noticed: read the league again.
document.addEventListener('ff:refresh', (e) => {
  if (state.source === 'live') e.detail.waitUntil(loadLive(true));
});

if (state.source === 'live' && savedConfig()) {
  loadLive().then((ok) => {
    if (ok) return;
    const why = $('sourceStatus').innerHTML;
    state.source = 'demo';
    loadDemo().then(() => setStatus(`${why} Showing demo data instead.`, true));
  });
} else {
  state.source = 'demo';
  loadDemo();
}
