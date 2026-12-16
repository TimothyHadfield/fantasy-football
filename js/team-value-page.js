// TEAM VALUE BY WEEK, on the Analysis page (Tim, 2026-11-29): "make a graph in
// the analysis that shows team value over time (week 1, 2, 3) based on what
// each player's value was at that time. Show dotted lines that show where
// trades were made."
//
// This file only fetches and wires; the number, the trades' places and the
// drawing are js/team-value-history.js (read its header for what the number
// is). Its own script tag on analysis.html, and nothing in js/analysis-page.js
// knows about it: it learns which league is on show from the page's badge.
//
// WHAT IT READS, all of it already read or held by the site:
//   * the frozen lines, the weeks left, today's Values and the saved projection
//     copies: js/season.js `fetchPlayerValues` (one answer per page load, shared
//     with the page's own Proj | Value switch);
//   * today's squads: `fetchWeeksRosters` for the week under way, the week that
//     answer was made from;
//   * the byes: `fetchByeWeeks` (held for the page);
//   * the trades: `fetchDecisionWorld`, the read the Trade page makes for its
//     past trades — asked for AFTER the graph is drawn, and the graph stands
//     without it. Frozen in this browser once read; on a phone's synced copy it
//     asks ESPN for nothing.
// On the sample league nothing is asked of anybody: its copies are made in
// memory (`demoCopies`).
//
// It must never take the page down: a season module without one of these (a
// test stub), a refusal or an empty answer leaves the box saying there is
// nothing to draw. tests/team-value-check.mjs.

import * as season from './season.js';
import * as espn from './espn.js';
import * as capture from './capture.js';
import * as projHistory from './proj-history.js';
import { savedConfig } from './connection.js';
import { scope } from './prefs.js';
import { wirePops, hidePop } from './pop.js';
import * as tvh from './team-value-history.js';

const prefs = scope('analysis');
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
const has = (name) => typeof season[name] === 'function';

const NONE = 'No Values to draw yet.';

const state = {
  key: null,        // which league the box shows: 'demo' or 'live:<league>:<season>'
  token: 0,         // bumped by every load, so a slow one cannot paint over a newer
  loading: false,   // a league is being read: an empty box says `NONE` meanwhile
  stale: false,     // Sync now was pressed: the league on show is to be read again
  hist: null,
  trades: [],       // `tradesFrom`'s
  placed: [],       // `placeTrades`' for the graph on show
  players: null,    // playerId -> name, for a trade's preview
  highlight: null,  // the team drawn strongly, or null
  width: 0,
};

/** The league on show, read off the page's own badge (js/analysis-page.js `render`). */
function modeKey() {
  const badge = $('modeBadge');
  const live = !!badge && /\blive\b/.test(badge.getAttribute('class') || '');
  if (!live) return 'demo';
  let cfg = {};
  try { cfg = espn.getConfig() || {}; } catch { cfg = {}; }
  return `live:${cfg.leagueId}:${cfg.season}`;
}

const widthOf = (el) => Math.min(720, Math.max(240, (el && el.clientWidth) || 340));
const sameId = (a, b) => String(a) === String(b);

// ------------------------------------------------------------------ the pick

const prefName = (key) => `tvTeam.${key}`;

/** The team to open on: the one picked here before, else your own, else none. */
function openingPick(key, hist) {
  const drawn = hist.teams.filter((t) => t.points.length);
  const known = (id) => drawn.find((t) => sameId(t.id, id));
  const saved = prefs.get(prefName(key), null);
  if (saved === 'none') return null;
  if (saved !== null && known(saved)) return known(saved).id;
  if (key === 'demo') return null;
  let mine = null;
  try { mine = (savedConfig() || {}).teamId ?? null; } catch { mine = null; }
  return mine !== null && known(mine) ? known(mine).id : null;
}

// ------------------------------------------------------------------ drawing

function draw() {
  const host = $('tvChart');
  if (!host) return;
  hidePop();
  const hist = state.hist;
  const drawn = hist ? hist.teams.filter((t) => t.points.length) : [];
  const empty = $('tvEmpty');
  const chips = $('tvTeams');
  const key = $('tvKey');
  const note = $('tvNote');
  if (!drawn.length) {
    host.innerHTML = '';
    if (chips) chips.innerHTML = '';
    if (key) key.innerHTML = '';
    if (note) { note.textContent = ''; note.hidden = true; }
    // Nothing is said before the page's first render. While a league is being
    // read the box says its one empty line: a real league's read was measured
    // at 16 to 18 seconds (1241838, 2026-12-15), and a box holding only a title
    // and a lede for that long read as broken.
    const quiet = state.key === null;
    if (empty) { empty.textContent = quiet ? '' : NONE; empty.classList.toggle('hidden', quiet); }
    return;
  }
  if (empty) { empty.textContent = ''; empty.classList.add('hidden'); }

  state.placed = tvh.placeTrades(state.trades, hist);
  state.width = widthOf(host);
  host.innerHTML = tvh.chartSvg(hist, { width: state.width, highlight: state.highlight, trades: state.placed });

  if (chips) {
    chips.innerHTML = drawn.map((t) =>
      `<button type="button" class="ff-chip" data-team="${esc(t.id)}" aria-pressed="${sameId(t.id, state.highlight) && state.highlight !== null ? 'true' : 'false'}">` +
      `<span class="ff-chip-sw" style="background:${tvh.colorOf(t.slot)}"></span>` +
      `<span class="ff-chip-label">${esc(t.name)}</span></button>`).join('');
  }
  if (key) {
    key.innerHTML = state.placed.length
      ? '<span class="lg"><svg class="tv-key" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true">' +
        '<line class="tv-trade on" x1="4" x2="4" y1="0" y2="14" stroke-dasharray="2 3"/></svg>Trade</span>'
      : '';
  }
  if (note) {
    // The Players page's own words for the same gap (Player analysis).
    const gap = hist.first !== null && hist.first > hist.weeks[0];
    note.textContent = gap ? `No saved projections before week ${hist.first}.` : '';
    note.hidden = !gap;
  }
}

/** A point's or a trade's preview (js/pop.js). */
function cardFor(el) {
  const hist = state.hist;
  if (!hist || !el || typeof el.getAttribute !== 'function') return null;
  if (el.hasAttribute('data-trade')) {
    const trade = state.placed[Number(el.getAttribute('data-trade'))];
    if (!trade) return null;
    const names = new Map();
    for (const t of hist.teams) for (const p of t.points) for (const m of p.players) if (m.name) names.set(String(m.id), m.name);
    return tvh.tradeCard(trade, {
      teamName: (id) => (hist.teams.find((t) => sameId(t.id, id)) || {}).name,
      playerName: (id) => {
        const w = state.players instanceof Map ? (state.players.get(id) || state.players.get(Number(id)) || state.players.get(String(id))) : null;
        return (w && w.name) || names.get(String(id)) || '';
      },
    });
  }
  return tvh.pointCard(hist, el.getAttribute('data-team'), el.getAttribute('data-week'));
}

// ------------------------------------------------------------------ loading

/** Every saved copy this browser holds, as js/season.js `savedCopies` lists them. */
function storedCopies() {
  try {
    const cfg = espn.getConfig() || {};
    const got = projHistory.stored(cfg.leagueId, cfg.season) || { whole: [], part: [] };
    const whole = new Set(got.whole.map((r) => Number(r.week)));
    return [...got.whole, ...got.part.filter((r) => !whole.has(Number(r.week)))];
  } catch {
    return [];
  }
}

async function loadDemo(got) {
  if (!has('fetchDecisionWorld')) return null;
  const world = await season.fetchDecisionWorld({ demo: true });
  const demo = await import('./demo-rosters.js');
  const nowWeek = got.weeks[0];
  const later = new Map(got.weeks.map((w) => [w, {
    teams: demo.generateDemoWeekRosters(w).teams, agents: demo.generateDemoFreeAgents(w),
  }]));
  const copies = tvh.demoCopies({ world, later, historyFrom: capture.historyFrom, nowWeek });
  const now = tvh.demoNow({ copies, base: got.base, lookup: got.lookup, nowWeek });
  return {
    hist: tvh.teamValueHistory({ base: got.base, copies, now, teams: world.teams, nowWeek }),
    trades: tvh.tradesFrom(world.moves),
    players: world.players instanceof Map ? world.players : null,
  };
}

async function loadLive(got) {
  if (!has('fetchWeeksRosters')) return null;
  const nowWeek = got.weeks[0];
  // Today's squads: the week the Values themselves were made from.
  const read = await season.fetchWeeksRosters([nowWeek], { assumed: false });
  const squads = read && typeof read.get === 'function' ? read.get(nowWeek) : null;
  if (!Array.isArray(squads) || !squads.length) return null;

  let byes = {};
  try { byes = has('fetchByeWeeks') ? (await season.fetchByeWeeks()) || {} : {}; } catch { byes = {}; }
  const proId = new Map(Object.entries(espn.PRO_TEAMS || {}).map(([id, abbr]) => [abbr, id]));
  const byeOf = (row) => {
    const b = Number(byes[proId.get(row.team)]);
    return Number.isFinite(b) ? b : null;
  };
  const now = {
    week: nowWeek,
    teams: squads.map((t) => ({
      id: t.id,
      players: (t.players || []).map((p) => ({ id: p.playerId, name: p.name, pos: p.position, value: got.lookup(p.playerId) })),
    })),
  };
  const copies = Array.isArray(got.copies) ? got.copies : storedCopies();
  return {
    hist: tvh.teamValueHistory({ base: got.base, copies, now, byeOf, teams: squads.map((t) => ({ id: t.id, name: t.name })), nowWeek }),
    trades: null,   // read afterwards, by `loadTrades`
    players: null,
  };
}

/** The season's trades, after the graph: the read the Trade page makes for its past trades. */
async function loadTrades(key, token) {
  if (key === 'demo' || !has('fetchDecisionWorld')) return;
  try {
    const world = await season.fetchDecisionWorld();
    if (token !== state.token || !world) return;
    const had = state.trades.length;
    state.trades = tvh.tradesFrom(world.moves);
    state.players = world.players instanceof Map ? world.players : null;
    if (state.trades.length || had) draw();
  } catch { /* no trades read: the graph stands without its lines */ }
}

async function load(key) {
  const token = ++state.token;
  const again = key === state.key;   // the same league, read again (Sync now)
  state.key = key;
  state.stale = false;
  state.loading = true;
  // ANOTHER league comes off the box at once: a real league's read can take
  // seconds, and the sample league must not sit under a Live badge. The same
  // league read again stays up until its new graph replaces it.
  if (!again) {
    state.hist = null;
    state.trades = [];
    state.players = null;
    draw();
  }
  let out = null;
  try {
    const demo = key === 'demo';
    const got = has('fetchPlayerValues') ? await season.fetchPlayerValues({ demo }) : null;
    if (token !== state.token) return;
    if (got && got.base && Array.isArray(got.weeks) && got.weeks.length && typeof got.lookup === 'function') {
      out = demo ? await loadDemo(got) : await loadLive(got);
    }
  } catch {
    out = null;
  }
  if (token !== state.token) return;
  state.loading = false;
  // A re-read that failed leaves the graph already on show alone.
  if (again && !out && state.hist) return;
  state.hist = out ? out.hist : null;
  // A real league's trades are read after the graph (`loadTrades`): on a
  // re-read the ones on show stay until that answers.
  if (!again || !out || out.trades) {
    state.trades = (out && out.trades) || [];
    state.players = out ? out.players : null;
  }
  state.highlight = state.hist ? openingPick(key, state.hist) : null;
  draw();
  if (state.hist && state.hist.teams.some((t) => t.points.length)) loadTrades(key, token);
}

/** Follow the page: load when the league on show is not the one drawn. */
function check() {
  const key = modeKey();
  if (key !== state.key || state.stale) load(key);
}

// ------------------------------------------------------------------ wiring

function wire() {
  const host = $('tvChart');
  const chips = $('tvTeams');
  const badge = $('modeBadge');
  if (!host || !badge) return;

  wirePops(host, { selector: '.tv-pt, .tv-tr', card: cardFor });

  if (chips) {
    chips.addEventListener('click', (e) => {
      const b = e.target && typeof e.target.closest === 'function' ? e.target.closest('button[data-team]') : null;
      if (!b || !state.hist) return;
      const id = b.getAttribute('data-team');
      const team = state.hist.teams.find((t) => sameId(t.id, id));
      state.highlight = !team || sameId(state.highlight, id) ? null : team.id;
      if (state.key) prefs.set(prefName(state.key), state.highlight === null ? 'none' : state.highlight);
      draw();
      // The chip pressed was replaced by the redraw: hand the keyboard back.
      for (const nb of chips.querySelectorAll('button[data-team]')) {
        if (nb.getAttribute('data-team') === id && typeof nb.focus === 'function') {
          try { nb.focus({ preventScroll: true }); } catch { /* not focusable here */ }
        }
      }
    });
  }

  // The page says which league it shows by setting its badge, on every render.
  // NOTHING IS DRAWN BEFORE ITS FIRST RENDER: the badge in the markup says Demo
  // until then, and the sample league must never flash up on a real one.
  const sub = $('pageSub');
  const subAtBoot = sub ? sub.textContent : '';
  let rendered = false;
  // It may have rendered before this module ran (the sample league needs no
  // request): then its tables already have rows.
  const drawnAlready = () => !!document.querySelector('#overviewTable tbody tr, #totalsTable tbody tr');
  const follow = () => {
    if (!rendered && ((sub && sub.textContent !== subAtBoot) || drawnAlready())) rendered = true;
    if (rendered) check();
  };
  const Observer = (typeof window !== 'undefined' && window.MutationObserver) || globalThis.MutationObserver;
  if (typeof Observer === 'function') {
    try {
      new Observer(() => { rendered = true; check(); })
        .observe(badge, { attributes: true, childList: true, characterData: true, subtree: true });
    } catch { /* the timers below still follow it */ }
  }
  // Sync now, or a roster move js/season.js noticed: the league is read again.
  document.addEventListener('ff:refresh', () => { state.stale = true; setTimeout(follow, 1500); });
  // Now, and a few times more for a browser without the observer.
  follow();
  for (const ms of [600, 2000, 5000]) setTimeout(follow, ms);

  // Redrawn to the box's new width (a phone turned, a window resized).
  let timer = null;
  const refit = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (state.hist && widthOf(host) !== state.width) draw(); }, 120);
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('resize', refit);
}

try { wire(); } catch { /* the box stays empty; the page is untouched */ }
