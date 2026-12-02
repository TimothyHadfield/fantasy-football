// Draft room wiring.
//
// Two things drive the design.
//
// 1. There are 90 seconds per pick. Every interaction that happens while the
//    clock runs is one keystroke or one click, and the recommendation is
//    readable without scrolling.
// 2. The live ESPN draft feed has never been tested against a real draft.
//    So nothing here depends on it: the room is fully usable in manual mode,
//    ESPN sync is an accelerator, and if sync dies mid-draft the room keeps
//    working with whatever it already had.

import {
  configure, fetchPlayers, fetchByeWeeks, fetchDraft, AuthError,
} from './espn.js';
import { demoPlayerPool } from './draft-demo.js';
import {
  LEAGUE, buildBoard, recommend, picksForSlot, pickLabel, roundOf, slotAtPick,
} from './draft-model.js';
import {
  makeRng, opponentPick, simulateDraft, gradeDraft, gradeNotes, bestLineup,
} from './draft-sim.js';
import { enableSort, resort } from './sortable.js';
// The draft, looked back on ("Our draft") — see the section of that name below.
import * as espn from './espn.js';
import * as season from './season.js';
import * as capture from './capture.js';
import * as draftReview from './draft-review.js';
import { generateDemoSchedule, generateDemoWeekRosters } from './demo-rosters.js';
import { heatScale, heatOf, heatMarkHtml } from './heat.js';
import {
  weekRun, registerRun, tipAttr, clearRuns, wireTips, byeWeekOf, setValueSource, hideTip,
} from './player-card.js';
// Player Value (docs/value-plan.md): the arithmetic, and ESPN's preseason
// projection re-scored under the league's rules.
import { valueOf, restAvg, lineOf, valueText, fillOf, seasonValue } from './value.js';
import { loadBaseline, baselineOf, scoringForSeason } from './proj-trend.js';
import { startAvg, startFigure, startText, startWeek } from './start-avg.js';
import { shortName } from './actual-season-table.js';
import { scope } from './prefs.js';
import { savedConfig, onConnection, coarsePointer } from './connection.js';
// The shared stat card and the site's links, off their namespaces: a browser
// holding an older copy of either must not fail this page's import.
import * as popCard from './pop.js';
import * as links from './links.js';
import { drawRoom as drawSynergy } from './synergy-draft.js';
import { drawBoard as drawPosBoard } from './draft-board.js';

const $ =(id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const pct = (n) => `${Math.round(n * 100)}%`;
const fmt = (n) => (n == null ? '—' : (Math.round(n * 10) / 10).toFixed(1));

const SAVE_KEY = 'ff-draft-room-v1';
const HISTORY_KEY = 'ff-draft-history-v1';

const state = {
  mode: 'practice',   // 'practice' | 'live'
  level: 'normal',
  seed: 1,
  rng: null,
  source: 'demo',
  slotNotice: '',
  leagueId: '',
  slot: 1,
  // The slot ESPN's own order gave my team in a followed draft of the connected
  // league (`draftReview.followedSlot`): { leagueId, slot }, else null.
  espnSlot: null,
  teams: LEAGUE.teams,
  rounds: LEAGUE.rounds,
  players: [],
  drafted: [],        // [{ playerId, overall, mine }]
  syncTimer: null,
  syncMode: 'manual',
  poolWarning: '',
  filter: 'ALL',
  query: '',
  board: null,
  rec: null,
};

// ------------------------------------------------------------------ persistence
// A browser refresh in the middle of a draft must not lose the board.

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      mode: state.mode, level: state.level,
      source: state.source, leagueId: state.leagueId, slot: state.slot,
      espnSlot: state.espnSlot,
      teams: state.teams, rounds: state.rounds,
      // Only a real draft is worth resuming; practice always starts fresh.
      drafted: state.mode === 'live' ? state.drafted : [],
    }));
  } catch { /* private browsing, or storage is full — not worth failing over */ }
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

// --------------------------------------------------------------- player pools

/** ESPN's player shape -> the shape draft-model.js expects. */
function toModelPlayer(p, byes) {
  return {
    id: p.id,
    name: p.name,
    pos: p.position,
    team: p.proTeam,
    bye: byes[p.proTeamId] ?? null,
    proj: p.projected ?? 0,
    adp: p.adp,
    owned: p.percentOwned,
    injury: p.injuryStatus || 'ACTIVE',
    // ESPN's player payload does carry per-stat splits, but this project has
    // not yet decoded rushing yards/TDs out of them. Until it does, the
    // rushing-QB rule simply never fires on live data. It still works on the
    // demo pool, and it degrades quietly rather than lying.
    rushYards: p.rushYards ?? 0,
    rushTds: p.rushTds ?? 0,
  };
}

/**
 * ESPN returns a flat placeholder ADP for seasons where it has no real draft
 * data — every player comes back at the same value, commonly 170. That is
 * indistinguishable from real data by shape but useless, and it would silently
 * poison every survival estimate on the board. So: if one ADP value dominates
 * the pool, throw all of them away and say so.
 */
function stripSentinelAdp(players) {
  const counts = new Map();
  for (const p of players) {
    if (p.adp == null) continue;
    counts.set(p.adp, (counts.get(p.adp) || 0) + 1);
  }
  if (!counts.size) return { players, warning: '' };

  const [value, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (n < players.length * 0.25) return { players, warning: '' };

  return {
    players: players.map((p) => ({ ...p, adp: null })),
    warning: `ESPN returned the same draft position (${value}) for ${n} players, ` +
      'which means it has no real ADP for this season. Rankings still work, but ' +
      '"will they last?" is a coin flip until real draft data exists.',
  };
}

async function loadLivePool() {
  configure({ leagueId: state.leagueId, season: new Date().getFullYear() });
  const [players, byes] = await Promise.all([fetchPlayers(400), fetchByeWeeks()]);
  const mapped = players
    .filter((p) => p.position !== 'UNK' && (p.projected ?? 0) > 0)
    .map((p) => toModelPlayer(p, byes));

  const { players: cleaned, warning } = stripSentinelAdp(mapped);
  state.poolWarning = warning;
  return cleaned;
}

// ------------------------------------------------------------------- the room

function currentPick() {
  return state.drafted.length + 1;
}

function myPicks() {
  return picksForSlot(state.slot, state.teams, state.rounds);
}

function isMyTurn() {
  return myPicks().includes(currentPick());
}

function myPlayerIds() {
  return state.drafted.filter((d) => d.mine).map((d) => d.playerId);
}

function playerById(id) {
  return state.players.find((p) => p.id === id);
}

function recompute() {
  state.board = buildBoard({
    players: state.players,
    drafted: state.drafted,
    myPlayerIds: myPlayerIds(),
    currentPick: currentPick(),
    slot: state.slot,
    teams: state.teams,
    rounds: state.rounds,
  });
  state.rec = recommend(state.board, 5);
  state.heat = roomScales(state.board);
}

// ------------------------------------------------------------------ previews
//
// Tim, 2026-10-08: "If the user is curious about a number or it's breakdown …
// they should be able to hover over it and show a preview." The room's cards
// are the shared stat card (js/pop.js), built when one is asked for: an element
// carries `data-dcard="kind:id"` and `roomCard` reads the room as it stands.
// No tab stops on the board's cells — there are a thousand of them.

const dcard = (kind, id = '') => ` data-dcard="${kind}:${esc(id)}"`;
const posWord = (pos) => (pos === 'DST' ? 'D/ST' : pos || '');
const plus = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;
const hideCards = () => { if (typeof popCard.hidePop === 'function') popCard.hidePop(); };

/** The red/green scales: vs repl. across the whole board, Proj inside each position. */
function roomScales(board) {
  const byPos = {};
  for (const p of board.available) (byPos[p.pos] || (byPos[p.pos] = [])).push(p.proj);
  const proj = {};
  for (const [pos, xs] of Object.entries(byPos)) proj[pos] = heatScale(xs);
  return { vorp: heatScale(board.available.map((p) => p.vorp)), proj };
}

/** A man in the room: as the board scores him while he is on it, else as the pool has him. */
function roomPlayer(id) {
  return (state.board && state.board.available.find((p) => p.id === id)) || playerById(id) || null;
}

/** `a − b = total`, each as it is printed; a tenth lost to rounding gets its own row. */
function minusRows(aLabel, a, bLabel, b, total) {
  // Tenths as the card prints them (`toFixed`), which is not always what
  // `Math.round(v * 10)` gives: 1.45 prints 1.4.
  const t10 = (v) => Math.sign(v) * Math.round(Number(Math.abs(v).toFixed(1)) * 10);
  const rows = [
    { label: aLabel, value: a },
    { label: bLabel, html: `−${Math.abs(b).toFixed(1)}` },
  ];
  const miss = t10(total) - (t10(a) - t10(Math.abs(b)));
  if (miss) rows.push({ label: 'Rounding', html: plus(miss / 10) });
  return rows;
}

function playerSpec(p) {
  // The built-in pool's ids are made up, so only a league's own pool links out —
  // and with a mouse only once the draft is over: a stray click on a name must
  // not walk out of a draft with the clock running.
  const canGo = state.source === 'live' && typeof links.playerHref === 'function' &&
    (coarsePointer() || !$('results').classList.contains('hidden'));
  return {
    title: p.name,
    sub: [posWord(p.pos), p.team].filter(Boolean).join(' · '),
    rows: [
      { label: 'Proj', value: p.proj },
      { label: 'ADP', value: p.adp == null ? '—' : p.adp },
      { label: 'Bye', value: p.bye ? String(p.bye) : '—' },
      ...(p.injury && p.injury !== 'ACTIVE' ? [{ label: 'Injury', value: p.injury }] : []),
      // Every note, where the Why column has room for the first.
      ...(p.notes || []).map((n) => ({ label: n, html: '' })),
    ],
    href: canGo ? links.playerHref(p.id) : null,
    hrefLabel: 'Their next 13 weeks',
  };
}

function roomCard(el) {
  const at = String(el.dataset.dcard || '');
  const kind = at.slice(0, at.indexOf(':'));
  const raw = at.slice(at.indexOf(':') + 1);
  const b = state.board;
  const g = state.grade;

  if (kind === 'g') {
    if (!g) return null;
    return {
      title: `Grade ${g.grade}`,
      rows: minusRows('Your lineup', g.myTotal, 'League average', g.leagueMean, g.myTotal - g.leagueMean),
      total: { label: 'Difference', html: plus(g.myTotal - g.leagueMean) },
      foot: `${ordinal(g.rank)} of ${g.teams} · best ${g.leagueBest.toFixed(1)}`,
    };
  }
  if (kind === 'e') {
    const s = g && g.bySlot[Number(raw)];
    if (!s) return null;
    return {
      title: s.player ? s.player.name : 'Empty',
      sub: s.slot,
      rows: minusRows('Proj', s.proj, 'League avg', s.leagueAvg, s.edge),
      total: { label: 'Edge', html: plus(s.edge) },
    };
  }
  if (kind === 't') {
    const i = Number(raw);
    const l = g && g.lineups[i];
    if (!l) return null;
    const h = heatOf(l.total, state.finishScale);
    return {
      title: i === state.slot - 1 ? 'You' : `Manager ${i + 1}`,
      sub: 'Starting lineup',
      rows: l.slots.map((s) => ({ lead: s.slot, label: s.player ? s.player.name : 'empty', value: s.player ? s.player.proj : 0 })),
      total: { label: 'Total', value: l.total },
      foot: h ? h.words : '',
    };
  }
  if (kind === 'c') {
    const best = b && b.available.find((p) => p.pos === raw && !p.blocked);
    if (!best) return null;
    const later = b.expectedLaterByPos[raw] ?? 0;
    if (best.vorp < later) return null;
    return {
      title: posWord(raw),
      sub: 'Cost of waiting',
      rows: minusRows(`${best.name} vs repl.`, best.vorp, 'Expected later', later, best.vorp - later),
      total: { label: 'Cost of waiting', value: best.vorp - later },
    };
  }

  const p = roomPlayer(Number(raw));
  if (!p) return null;
  if (kind === 'p') return playerSpec(p);
  if (kind === 'j') {
    const h = heatOf(p.proj, state.heat && state.heat.proj[p.pos], { what: `${posWord(p.pos)}s on the board` });
    return { title: p.name, sub: 'Proj', rows: [{ label: 'Proj', value: p.proj }], foot: h ? h.words : '' };
  }
  if (!b || p.vorp === undefined) return null;
  if (kind === 'v') {
    const h = heatOf(p.vorp, state.heat && state.heat.vorp, { what: 'the board' });
    return {
      title: p.name,
      sub: 'vs repl.',
      rows: minusRows('Proj', p.proj, `Replacement ${posWord(p.pos)}`, b.replacement[p.pos] ?? 0, p.vorp),
      total: { label: 'vs repl.', html: plus(p.vorp) },
      foot: h ? h.words : '',
    };
  }
  if (kind === 'l') {
    if (!b.myNextPick) return null;
    const gap = Math.max(0, (b.picksUntilNext ?? 1) - 1);
    const share = (b.pressure || {})[p.pos] ?? 0;
    return {
      title: p.name,
      sub: 'Lasts',
      rows: [
        { label: 'ADP', value: p.adp == null ? '—' : p.adp },
        { label: 'Your next pick', value: pickLabel(b.myNextPick, state.teams) },
        { label: 'Picks before it', value: String(gap) },
        ...(gap ? [{ label: `Teams chasing ${posWord(p.pos)}`, value: `${Math.round(share * gap)} of ${gap}` }] : []),
      ],
      total: { label: 'Lasts', value: pct(p.survives) },
    };
  }
  return null;
}

// ------------------------------------------------------------ practice mode

function totalPicks() {
  return state.teams * state.rounds;
}

function draftIsOver() {
  return currentPick() > totalPicks();
}

/** Every player taken by one draft slot, derived from the snake itself. */
function rosterForSlot(slot) {
  return state.drafted
    .filter((d) => slotAtPick(d.overall, state.teams) === slot)
    .map((d) => playerById(d.playerId))
    .filter(Boolean);
}

/** All ten rosters, in slot order. */
function allRosters() {
  return Array.from({ length: state.teams }, (_, i) => rosterForSlot(i + 1));
}

/**
 * Run the fake managers until it is the user's turn again.
 *
 * Practice is worthless if it is tedious, so the nine picks between your turns
 * happen instantly and are summarised, rather than played out one at a time.
 */
function runOpponents() {
  if (state.mode !== 'practice') return 0;
  let made = 0;
  while (!draftIsOver() && !isMyTurn()) {
    const pick = currentPick();
    const slot = slotAtPick(pick, state.teams);
    const taken = new Set(state.drafted.map((d) => d.playerId));
    const available = state.players.filter((p) => !taken.has(p.id));
    if (!available.length) break;

    const chosen = opponentPick(
      available, rosterForSlot(slot), roundOf(pick, state.teams),
      state.rounds, state.rng, state.level
    );
    if (!chosen) break;
    state.drafted.push({ playerId: chosen.id, overall: pick, mine: false });
    made++;
  }
  return made;
}

/**
 * What the assistant itself would have scored from the same slot.
 *
 * The honest way to answer "how did I do" — not against an abstract scale, but
 * against the advice you were being given. Opponents are re-seeded identically,
 * though the draft still diverges once a different player comes off the board.
 */
function assistantBenchmark() {
  const slot = state.slot;
  const pool = state.players;
  try {
    const sim = simulateDraft({
      players: pool, teams: state.teams, rounds: state.rounds,
      seed: state.seed, level: state.level,
      pickFor: ({ slot: s, overall, available, picks }) => {
        if (s !== slot) return null;
        const board = buildBoard({
          players: pool,
          drafted: picks.map((p) => ({ playerId: p.playerId, overall: p.overall })),
          myPlayerIds: picks.filter((p) => p.slot === slot).map((p) => p.playerId),
          currentPick: overall, slot, teams: state.teams, rounds: state.rounds,
        });
        const rec = recommend(board);
        return rec.pick ? available.find((p) => p.id === rec.pick.id) || null : null;
      },
    });
    const g = gradeDraft({ rosters: sim.rosters, myIndex: slot - 1, picks: [] });
    return { total: g.myTotal, rank: g.rank };
  } catch {
    return null; // a benchmark is a nicety; never let it break the results page
  }
}

// ------------------------------------------------------------------- history

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function pushHistory(entry) {
  try {
    const all = [entry, ...loadHistory()].slice(0, 50);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(all));
  } catch { /* storage unavailable — the results still render */ }
}

// ------------------------------------------------------------------- drafting

function draftPlayer(id, mine) {
  if (state.drafted.some((d) => d.playerId === id)) return;
  if (draftIsOver()) return;
  hideCards();
  state.drafted.push({ playerId: id, overall: currentPick(), mine: Boolean(mine) });

  if (state.mode === 'practice') {
    runOpponents();
    if (draftIsOver()) { save(); showResults(); return; }
  }
  save();
  render();
}

/**
 * Undo. In practice mode that means rewinding past the opponents' replies too,
 * back to your own last pick — undoing one fake manager's pick would leave the
 * draft in a state that cannot happen.
 */
function undo() {
  hideCards();
  if (state.mode === 'practice') {
    while (state.drafted.length && !state.drafted[state.drafted.length - 1].mine) {
      state.drafted.pop();
    }
  }
  state.drafted.pop();
  if (state.mode === 'practice') runOpponents();
  save();
  render();
}

// ------------------------------------------------------------------ rendering

/** Players taken since the user's previous pick, oldest first. */
function picksSinceMyLast() {
  const idx = state.drafted.map((d) => d.mine).lastIndexOf(true);
  return state.drafted
    .slice(idx + 1)
    .map((d) => playerById(d.playerId))
    .filter(Boolean);
}

function renderBar() {
  const bar = $('draftBar');
  const pick = currentPick();
  const mine = isMyTurn();
  const done = pick > state.teams * state.rounds;

  $('barPick').textContent = done ? '—' : pickLabel(pick, state.teams);
  $('barRound').textContent = done ? 'Draft complete' : `Round ${roundOf(pick, state.teams)}`;
  bar.classList.toggle('my-turn', mine && !done);

  if (done) {
    $('barTurn').textContent = 'Draft complete';
  } else if (mine) {
    // In practice the opponents have already replied, so name who went in
    // between — that is the information you would have been watching for.
    const since = picksSinceMyLast();
    $('barTurn').textContent = since.length
      ? `YOUR PICK — since your last: ${since.map((p) => p.name).join(', ')}`
      : 'YOUR PICK — press 1 to take the recommendation';
  } else {
    const next = myPicks().find((p) => p > pick);
    $('barTurn').textContent = next
      ? `Your next pick is ${pickLabel(next, state.teams)} — ${next - pick} away`
      : 'No picks left';
  }

  const sync = $('barSync');
  sync.textContent = state.mode === 'practice' ? `Practice · ${state.level}`
    : state.syncMode === 'live' ? 'ESPN live'
    : state.syncMode === 'error' ? 'Sync failed' : 'Manual';
  sync.className = 'db-sync' + (state.mode === 'practice' ? ''
    : state.syncMode === 'live' ? ' live'
    : state.syncMode === 'error' ? ' error' : '');
}

function renderAlerts() {
  const alerts = [...(state.rec.alerts || [])];
  if (state.poolWarning) alerts.unshift({ kind: 'now', text: state.poolWarning });
  // Which slot you drew matters most in the first round, and stops mattering
  // once you have picks on the board.
  if (state.slotNotice && roundOf(currentPick(), state.teams) <= 2) {
    alerts.unshift({ kind: 'tier', text: state.slotNotice });
  }
  $('alerts').innerHTML = alerts
    .map((a) => `<div class="alert ${a.kind}">${esc(a.text)}</div>`)
    .join('');
}

function whyChips(p) {
  return (p.notes || []).slice(0, 4).map((n) => {
    const warn = /injury|crowded|limit|no picks/.test(n);
    return `<span class="why-chip${warn ? ' warn' : ''}">${esc(n)}</span>`;
  }).join('');
}

function renderPick() {
  const p = state.rec.pick;
  const card = $('pickCard');
  if (!p) {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');
  $('pcName').textContent = p.name;
  $('pcName').dataset.dcard = `p:${p.id}`;
  $('pcVorp').dataset.dcard = `v:${p.id}`;
  if (state.board.myNextPick) $('pcLast').dataset.dcard = `l:${p.id}`;
  else delete $('pcLast').dataset.dcard;
  $('pcMeta').textContent =
    `${p.pos} · ${p.team}${p.bye ? ` · bye ${p.bye}` : ''}` +
    `${p.adp != null ? ` · ADP ${fmt(p.adp)}` : ''}` +
    `${p.injury && p.injury !== 'ACTIVE' ? ` · ${p.injury}` : ''}`;
  $('pcWhy').innerHTML = whyChips(p);
  $('pcProj').textContent = fmt(p.proj);
  $('pcVorp').textContent = `+${fmt(p.vorp)}`;
  $('pcLast').textContent = state.board.myNextPick ? pct(p.survives) : '—';
}

function renderAlternatives() {
  $('altGrid').innerHTML = (state.rec.alternatives || []).map((p, i) => `
    <div class="alt" data-pos="${esc(p.pos)}" data-id="${p.id}">
      <span class="alt-key">${i + 2}</span>
      <div class="alt-name">${esc(p.name)}</div>
      <div class="alt-meta">${esc(p.pos)} · ${esc(p.team)} · ${fmt(p.proj)} pts${
        state.board.myNextPick ? ` · ${pct(p.survives)} lasts` : ''}</div>
      <div class="alt-why">${esc((p.notes || [])[0] || '')}</div>
    </div>`).join('');
}

function renderRoster() {
  // Show the starting lineup as slots, so a hole is visibly a hole.
  const mine = myPlayerIds().map(playerById).filter(Boolean);
  const bySlot = [];
  const used = new Set();
  const takeBest = (positions) => {
    const cand = mine
      .filter((p) => positions.includes(p.pos) && !used.has(p.id))
      .sort((a, b) => b.proj - a.proj)[0];
    if (cand) used.add(cand.id);
    return cand;
  };

  const layout = [
    ['QB', ['QB']], ['RB', ['RB']], ['RB', ['RB']],
    ['WR', ['WR']], ['WR', ['WR']], ['TE', ['TE']],
    ['FLEX', LEAGUE.flexEligible], ['D/ST', ['DST']], ['K', ['K']],
  ];
  for (const [label, positions] of layout) {
    bySlot.push({ label, player: takeBest(positions) });
  }

  $('rosterSlots').innerHTML = bySlot.map(({ label, player }) => `
    <div class="slot${player ? '' : ' empty'}">
      <span class="slot-tag">${esc(label)}</span>
      <span class="slot-name"${player ? dcard('p', player.id) : ''}>${player ? esc(player.name) : 'empty'}</span>
    </div>`).join('');

  const bench = mine.filter((p) => !used.has(p.id));
  const r = state.board.roster;
  $('rosterNote').innerHTML =
    `<strong>${mine.length}</strong> of ${state.rounds} drafted · ` +
    `bench: ${bench.length ? bench.map((p) => esc(p.name)).join(', ') : 'empty'}` +
    (r.starterHolesLeft
      ? ` · <strong>${r.starterHolesLeft}</strong> starting slot${r.starterHolesLeft > 1 ? 's' : ''} still empty`
      : ' · starting lineup complete');
}

function renderWait() {
  const b = state.board;
  $('waitPick').textContent = b.myNextPick ? pickLabel(b.myNextPick, state.teams) : '—';
  const gap = Math.max(0, (b.picksUntilNext ?? 1) - 1);
  const rows = Object.keys(LEAGUE.maxAt).map((pos) => {
    const best = b.available.find((p) => p.pos === pos && !p.blocked);
    const later = b.expectedLaterByPos[pos] ?? 0;
    const now = best ? best.vorp : 0;
    const share = (b.pressure || {})[pos] ?? 0;
    return { pos, best, now, later, cost: Math.max(0, now - later), chasing: share * gap };
  }).sort((a, b2) => b2.cost - a.cost);

  const table = $('waitTable');
  table.querySelector('tbody').innerHTML = rows.map((r) => `
    <tr>
      <td><strong>${esc(r.pos)}</strong></td>
      <td data-v="${r.now}"${r.best ? dcard('p', r.best.id) : ''}>${r.best ? esc(r.best.name) : '—'}</td>
      <td data-v="${r.later}">${fmt(r.later)}</td>
      <td data-v="${r.cost}"${r.best && r.now >= r.later ? dcard('c', r.pos) : ''}>${fmt(r.cost)}</td>
      <td data-v="${r.chasing}">${gap ? `${Math.round(r.chasing)} of ${gap}` : '—'}</td>
    </tr>`).join('');
  resort(table);
}

function renderBoard() {
  const q = state.query.trim().toLowerCase();
  const rows = state.board.available
    .filter((p) => state.filter === 'ALL' || p.pos === state.filter)
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .slice(0, 120);

  const table = $('boardTable');
  const sc = state.heat || { vorp: null, proj: {} };
  const heatCls = (h) => (h ? ` class="${h.cls}"` : '');
  table.querySelector('tbody').innerHTML = rows.map((p, i) => {
    // Proj against his own position, vs repl. against the whole board.
    const hp = heatOf(p.proj, sc.proj[p.pos]);
    const hv = heatOf(p.vorp, sc.vorp);
    return `
    <tr class="${p.blocked ? 'gone' : ''}">
      <td data-v="${i + 1}">${i + 1}</td>
      <td class="name"${dcard('p', p.id)}>${esc(p.name)}</td>
      <td>${esc(p.pos)}</td>
      <td>${esc(p.team)}</td>
      <td data-v="${p.bye ?? 99}">${p.bye ?? '—'}</td>
      <td${heatCls(hp)} data-v="${p.proj}"${dcard('j', p.id)}>${fmt(p.proj)}${heatMarkHtml(hp)}</td>
      <td data-v="${p.adp ?? 999}">${p.adp == null ? '—' : fmt(p.adp)}</td>
      <td${heatCls(hv)} data-v="${p.vorp}"${dcard('v', p.id)}>${fmt(p.vorp)}${heatMarkHtml(hv)}</td>
      <td data-v="${p.survives}"${state.board.myNextPick ? dcard('l', p.id) : ''}>${state.board.myNextPick ? pct(p.survives) : '—'}</td>
      <td${(p.notes || []).length ? dcard('p', p.id) : ''}>${esc((p.notes || [])[0] || '')}</td>
      <td>
        <button type="button" class="mark" data-id="${p.id}" data-mine="1">Mine</button>
        <button type="button" class="mark" data-id="${p.id}" data-mine="">Taken</button>
      </td>
    </tr>`;
  }).join('');
  resort(table);
}

function renderLog() {
  $('pickLog').innerHTML = state.drafted.slice().reverse().map((d) => {
    const p = playerById(d.playerId);
    return `<span class="log-pick${d.mine ? ' mine' : ''}"${p ? dcard('p', p.id) : ''}>` +
      `<b>${pickLabel(d.overall, state.teams)}</b>${esc(p ? p.name : '?')}</span>`;
  }).join('');
}

function render() {
  recompute();
  renderBar();
  renderAlerts();
  renderPick();
  renderAlternatives();
  renderRoster();
  renderWait();
  renderBoard();
  renderLog();
  drawPosBoard({ drafted: state.drafted, teams: state.teams, rounds: state.rounds, slot: state.slot,
    current: currentPick(), playerOf: playerById, cardAttr: (id) => dcard('p', id) });
  renderPast();
  askPast();
  drawSynergy({ players: state.players, mine: myPlayerIds(), available: state.board.available, teams: state.teams,
    live: state.source === 'live', league: pastLeague(), weeksOf });
}

// ------------------------------------------------- the weeks already played
//
// Tim, 2026-11-30: "in the draft room, if you draft midway through the season,
// show what you would have scored each week if you played the player with the
// highest proj for all the weeks that have already finished."
//
// One box under "Your roster", only once a week of the season is over: the
// roster drafted so far, each finished week, by `draftReview.playedWeeks` — the
// same weekly lineups as the Perfect draft's goals and the What if.
//
// WHERE THE WEEKS COME FROM. The room's pool carries season totals only, so a
// league is read: the one being followed, else the one connected (none: no
// box). Its finished weeks' squads (`season.fetchWeeksRosters`, what Our draft
// reads) give every man somebody held that week, and the league's lineup; a man
// on nobody's squad that week is asked for by `season.fetchLooseWeeks` (the
// player card's read; never on the phone's synced copy). The practice pool has
// no ESPN ids, so its men are found BY NAME in the preseason file and those
// squads (`draftReview.nameIndex`). A man still without a projection in a week
// sits that week out; one with none at all is named under the box.

/** The room's own lineup, for a league whose lineups cannot be read: QB RB RB WR WR TE FLEX D/ST K. */
const ROOM_SLOTS = [0, 2, 2, 4, 4, 6, 23, 16, 17];

const past = { key: null, league: null, ready: false, loading: null, weeks: [], slots: [], squads: new Map(), names: null, asked: new Set(), asking: 0 };

/** The league whose weeks the room reads, or null. */
function pastLeague() {
  const lg = state.source === 'live' && state.leagueId
    ? { leagueId: String(state.leagueId), season: new Date().getFullYear() }
    : savedConfig();
  return lg && /^\d+$/.test(String(lg.leagueId)) ? { leagueId: String(lg.leagueId), season: lg.season } : null;
}

/** Read the league's finished weeks once a room; the box stays shut on any failure. */
function loadPast() {
  const lg = pastLeague();
  const key = lg ? `${lg.leagueId}-${lg.season}-${state.source}` : null;
  if (key && past.key === key && (past.ready || past.loading)) return past.loading;
  Object.assign(past, { key, league: lg, ready: false, loading: null, failed: false, weeks: [], slots: [], squads: new Map(), names: null, asked: new Set() });
  renderPast();
  if (!lg) return null;
  past.loading = (async () => {
    try {
      configure(lg);
      const data = capture.normalizeSchedule(await season.fetchSchedule(), { isDemo: false });
      const { weeks, finished } = weeksOf(data);
      const done = weeks.filter((w) => finished.has(w));
      if (!done.length) return;
      configure(lg);
      const rosters = await season.fetchWeeksRosters(done);
      if (past.key !== key) return;
      const squads = new Map();
      const seen = [];
      for (const w of done) {
        const men = new Map();
        for (const t of rosters.get(w) || []) {
          for (const p of t.players || []) {
            if (men.has(Number(p.playerId))) continue;
            men.set(Number(p.playerId), p);
            seen.push({ playerId: Number(p.playerId), name: p.name, position: p.position });
          }
        }
        squads.set(w, men);
      }
      // The practice pool's men, by name: the preseason file, then anyone a squad held.
      let names = null;
      if (state.source !== 'live') {
        const base = await loadBaseline();
        const filed = Object.entries((base && base.players) || {})
          .map(([id, b]) => ({ playerId: Number(id), name: b.n, position: BASELINE_POSITIONS[b.p] }));
        names = draftReview.nameIndex([...filed, ...seen]);
        if (past.key !== key) return;
      }
      const lineupWeek = [...done].reverse().find((w) => (rosters.get(w) || []).length);
      const slots = draftReview.slotsFromLineups(rosters.get(lineupWeek) || []);
      Object.assign(past, { weeks: done, squads, names, slots: slots.length ? slots : ROOM_SLOTS, ready: true });
    } catch {
      // No weeks to be had: the tiles stay shut; the player table says so (`renderPast`).
      if (past.key === key) past.failed = true;
    } finally {
      if (past.key === key) past.loading = null;
      renderPast();
      askPast();
    }
  })();
  return past.loading;
}

/** ESPN's position ids as the preseason file writes them. */
const BASELINE_POSITIONS = { 1: 'QB', 2: 'RB', 3: 'WR', 4: 'TE', 5: 'K', 16: 'DST' };

/** A pool man's ESPN id: his own when ESPN's pool is in the room, else by name. Null when he cannot be found. */
function pastId(p) {
  if (!p) return null;
  if (state.source === 'live') return Number(p.id);
  const id = past.names ? past.names.get(draftReview.nameKey(p.name, p.pos)) : undefined;
  return id === undefined ? null : Number(id);
}

/** A drafted man's finished weeks, as `draftReview.playedWeeks` takes them. */
function pastMan(poolId) {
  const p = playerById(poolId);
  if (!p) return null;
  const id = pastId(p);
  const byWeek = {};
  if (id !== null) {
    for (const w of past.weeks) {
      const held = past.squads.get(w) && past.squads.get(w).get(id);
      if (held) { byWeek[w] = squadWeek(held, true); continue; }
      const line = season.looseLine(id, w);
      if (!line) continue;
      const score = finite(line.actual) ?? 0;
      byWeek[w] = { proj: finite(line.projected), act: score, counts: score, done: true };
    }
  }
  return { position: p.pos, byWeek };
}

/** Ask ESPN for the weeks of my men that no squad carries. Each man's week is asked once a room. */
function askPast() {
  if (!past.ready || !past.league) return;
  configure(past.league);
  const ids = new Set();
  const weeks = new Set();
  for (const p of myPlayerIds().map(playerById)) {
    const id = pastId(p);
    if (id === null) continue;
    for (const w of past.weeks) {
      const k = `${w}:${id}`;
      if (past.asked.has(k) || (past.squads.get(w) && past.squads.get(w).has(id))) continue;
      past.asked.add(k);
      if (season.looseLine(id, w) !== undefined) continue;
      ids.add(id);
      weeks.add(w);
    }
  }
  if (!ids.size) return;
  const key = past.key;
  past.asking++;
  const settle = () => { past.asking--; if (past.key === key) renderPast(); };
  season.fetchLooseWeeks([...ids], [...weeks]).then(settle, settle);
}

function renderPast() {
  const box = $('pastBox');
  if (!box) return;
  const on = past.ready && past.weeks.length > 0;
  const have = myPlayerIds().length > 0;
  box.hidden = !on;
  // THE PLAYER TABLE comes under the roster as soon as I have a pick (Tim,
  // 2026-12-02: "I still can't see the real week-by-week results after the
  // draft room"; it used to wait for the draft to be over). Until the weeks
  // are in, one line says why there is no table yet.
  const wait = !have || on ? ''
    : past.loading ? 'Reading finished weeks…'
    : !past.league ? 'Connect a league for real weekly points.'
    : past.failed ? 'Couldn’t read the league’s weeks.' : '';
  if ($('roomPlayedWait')) $('roomPlayedWait').textContent = wait;
  if (!on) {
    $('roomPlayed').innerHTML = '';
    $('roomPlayedBox').hidden = !wait;
    $('resultPlayedBox').hidden = true;
    return;
  }
  configure(past.league);
  const got = draftReview.playedWeeks(myPlayerIds(), pastMan, past.weeks, past.slots);
  const tile = (tag, v) => `<div class="slot"><span class="slot-tag">${esc(tag)}</span>` +
    `<span class="slot-name">${v === null ? '—' : v.toFixed(1)}</span></div>`;
  $('pastWeeks').innerHTML = tile('AVG', got.avg) + got.rows.map((r) => tile(`WK ${r.week}`, r.pts)).join('');
  // Named only once every read is back: a man being read is not a man without numbers.
  const none = past.asking ? [] : got.without.map(playerById).filter(Boolean).map((p) => p.name);
  $('pastNote').textContent = 'Each finished week, the best lineup by projection and what it really scored.' +
    (none.length ? ` No weekly numbers: ${none.join(', ')}.` : '');
  for (const id of ['roomPlayed', 'resultPlayed']) $(id).innerHTML = !have ? '' : weeksTable({
    ids: myPlayerIds(), weeks: past.weeks, slots: past.slots, manOf: pastMan, first: 'You',
    nameCell: (pid) => {
      const p = playerById(pid);
      return p ? { text: shortName({ name: p.name, position: p.pos }), attr: dcard('p', pid) } : { text: `Player ${pid}`, attr: '' };
    },
    byeOf: (pid) => { const p = playerById(pid); return p && p.bye ? Number(p.bye) : null; },
  });
  $('roomPlayedBox').hidden = !have;
  $('resultPlayedBox').hidden = !have || !draftIsOver();
}

// -------------------------------------------------- every player, every week
//
// Tim, 2026-11-30: "show specifically how many points you scored and how many
// points each player you hypothetically drafted scored in each week that has
// already happened in both the our draft (and perfect/hypothetical draft) and
// draft room after you finish."
//
// One table for all of them: the team's total on top, then its men in the order
// given, a column a finished week. The lineups are `draftReview.playedWeeks`
// (the tiles' and the goals' own). A starter's score is bold and underlined, a
// bench score dim; a bye says BYE, a week with no numbers a dash.

/**
 * @param {Object} o `manOf`, `weeks`, `slots` as `playedWeeks`
 * @param {string} o.first the name of the total row
 * @param {Array<{label:string, pts:Map<number,number>}>} [o.extra] more team rows under it
 * @param {function} o.nameCell id -> {text, attr}
 * @param {function} o.byeOf id -> his bye week or null
 * @param {boolean} [o.pending] the roster is still being searched for: no figures
 */
function weeksTable({ ids, weeks, slots, manOf, first, extra = [], nameCell, byeOf, pending = false }) {
  const got = draftReview.playedWeeks(ids, manOf, weeks, slots);
  const said = (v) => (pending ? '…' : v === null || v === undefined ? '—' : v.toFixed(1));
  const sum = (list) => { const n = list.filter((v) => v !== null && v !== undefined); return n.length ? n.reduce((a, b) => a + b, 0) : null; };
  const pts = got.rows.map((r) => r.pts);
  const row = (label, total, cells, cls) => `<tr class="${cls}"><td class="name">${esc(label)}</td><td>${said(total)}</td>${cells}</tr>`;
  const top = row(first, sum(pts), got.rows.map((r) => `<td>${said(r.pts)}</td>`).join(''), 'pw-team');
  const more = extra.map((x) => row(x.label, sum(weeks.map((w) => x.pts.get(w) ?? null)),
    weeks.map((w) => `<td>${said(x.pts.get(w) ?? null)}</td>`).join(''), 'pw-real')).join('');
  const starts = new Map(got.rows.map((r) => [r.week, new Set(r.starters)]));
  const men = ids.map((id) => {
    const m = manOf(id);
    const n = nameCell(id);
    const of = (w) => (m && m.byWeek && m.byWeek[w] ? finite(m.byWeek[w].act) : null);
    const bye = byeOf(id);
    return `<tr data-pid="${esc(id)}"><td class="name"><span${n.attr}>${esc(n.text)}</span>` +
      `${m && m.position && m.position !== 'DST' ? ` <span class="muted">${esc(posSaid(m.position))}</span>` : ''}</td>` +
      `<td class="pw-tot">${said(sum(weeks.filter((w) => w !== bye).map(of)))}</td>` +
      weeks.map((w) => {
        if (!pending && w === bye && !of(w)) return '<td class="pw-off">BYE</td>';
        const on = !pending && starts.get(w).has(id);
        return `<td class="${on ? 'pw-on' : 'pw-off'}">${on ? `<span>${said(of(w))}</span>` : said(of(w))}</td>`;
      }).join('') + '</tr>';
  }).join('');
  return '<table class="pw-table"><thead><tr><th class="name">Player</th><th>Total</th>' +
    weeks.map((w) => `<th>${w}</th>`).join('') + `</tr></thead><tbody>${top}${more}${men}</tbody></table>`;
}

/** Our draft's: the picked team's drafted men, on whichever board is on show (Own now shows its real picks). */
function drawPlayed() {
  const w = shown();
  const weeks = w.weeks.filter((wk) => w.finished.has(wk));
  const on = weeks.length > 0 && w.slots.length > 0;
  $('playedPanel').hidden = !on;
  if (!on) return;
  const ids = w.rv.rows.filter((r) => same(r.teamId, review.teamId))
    .sort((a, b) => (a.overall ?? 0) - (b.overall ?? 0)).map((r) => r.playerId);
  const byId = new Map(w.rv.rows.map((r) => [r.playerId, r]));
  const perf = boxPerfect();
  const kind = wiOn() ? 'What if' : perf ? 'Perfect draft' : 'Drafted';
  $('playedHead').textContent = `Points each week: ${kind.toLowerCase()}`;
  $('playedTable').innerHTML = weeksTable({
    ids, weeks, slots: w.slots, pending: perf && w.pending === true,
    manOf: (id) => w.men.get(id) || w.men.get(Number(id)) || null,
    first: kind,
    extra: [{ label: 'Really scored', pts: w.scored.get(String(review.teamId)) || new Map() }],
    nameCell: (id) => { const r = byId.get(id); return { text: shortName({ name: nameOf(r), position: r.position }), attr: cardAttr(r) }; },
    byeOf: (id) => { const m = w.men.get(id); return m ? byeWeekOf(m, w.byes) : null; },
  });
}

// ------------------------------------------------------------------- results

const GRADE_TIER = {
  'A+': 'great', A: 'great', 'A-': 'great',
  'B+': 'good', B: 'good', 'B-': 'good',
  'C+': 'ok', C: 'ok',
  D: 'poor', F: 'poor',
};

function showResults() {
  stopSync();
  const rosters = allRosters();
  const picks = state.drafted.map((d) => ({
    ...d, player: playerById(d.playerId),
  }));
  const g = gradeDraft({ rosters, myIndex: state.slot - 1, picks });
  // Kept for the cards (`roomCard`): the grade, a slot's edge, a team's lineup.
  state.grade = g;
  state.finishScale = heatScale(g.totals);
  hideCards();

  $('room').classList.add('hidden');
  $('setupPanel').classList.add('hidden');
  $('results').classList.remove('hidden');

  const badge = $('gradeBadge');
  badge.textContent = g.grade;
  badge.dataset.tier = GRADE_TIER[g.grade] || 'ok';
  badge.dataset.dcard = 'g:';
  badge.tabIndex = 0;

  $('resultTitle').textContent =
    g.rank === 1 ? 'You won the draft' : `You finished ${ordinal(g.rank)} of ${g.teams}`;
  $('resultSub').textContent =
    `Projected starting lineup: ${Math.round(g.myTotal)} points · ` +
    `league average ${Math.round(g.leagueMean)} · best ${Math.round(g.leagueBest)}`;
  $('resultNotes').innerHTML = gradeNotes(g)
    .map((n) => `<li>${esc(n)}</li>`).join('');

  // Slot-by-slot against the same slot on every other team.
  const lt = $('lineupTable');
  lt.querySelector('tbody').innerHTML = g.bySlot.map((s, i) => `
    <tr>
      <td><span class="slot-tag">${esc(s.slot)}</span></td>
      <td class="name"${s.player ? dcard('p', s.player.id) : ''}>${s.player ? esc(s.player.name) : '<em>empty</em>'}</td>
      <td data-v="${s.proj}">${fmt(s.proj)}</td>
      <td data-v="${s.leagueAvg}">${fmt(s.leagueAvg)}</td>
      <td data-v="${s.edge}" class="${s.edge >= 0 ? 'pos-edge' : 'neg-edge'}"${dcard('e', i)}>
        ${s.edge >= 0 ? '+' : ''}${fmt(s.edge)}
      </td>
    </tr>`).join('');
  resort(lt);

  $('benchNote').textContent =
    `Bench projects ${Math.round(g.benchTotal)} points across ` +
    `${g.myLineup.bench.length} players.`;

  // Everyone's finish.
  const order = g.totals
    .map((total, i) => ({ i, total }))
    .sort((a, b) => b.total - a.total);
  const lg = $('leagueTable');
  lg.querySelector('tbody').innerHTML = order.map((row, idx) => {
    const isMe = row.i === state.slot - 1;
    const diff = row.total - g.myTotal;
    // Every team's lineup against the room's.
    const h = heatOf(row.total, state.finishScale);
    return `
      <tr class="${isMe ? 'me-row' : ''}">
        <td data-v="${idx + 1}">${idx + 1}</td>
        <td class="name">${isMe ? 'You' : `Manager ${row.i + 1}`} <span class="muted">(slot ${row.i + 1})</span></td>
        <td${h ? ` class="${h.cls}"` : ''} data-v="${row.total}"${dcard('t', row.i)}>${Math.round(row.total)}${heatMarkHtml(h)}</td>
        <td data-v="${diff}">${isMe ? '—' : `${diff >= 0 ? '+' : ''}${Math.round(diff)}`}</td>
      </tr>`;
  }).join('');
  resort(lg);

  const bench = assistantBenchmark();
  $('benchmarkNote').innerHTML = bench
    ? `Following the assistant's top pick every round from slot ${state.slot} scored ` +
      `<strong>${Math.round(bench.total)}</strong> and finished ${ordinal(bench.rank)}. ` +
      (g.myTotal >= bench.total
        ? `You beat it by ${Math.round(g.myTotal - bench.total)}.`
        : `It beat you by ${Math.round(bench.total - g.myTotal)}.`)
    : '';

  pushHistory({
    at: Date.now(),
    slot: state.slot,
    level: state.level,
    rank: g.rank,
    teams: g.teams,
    total: Math.round(g.myTotal),
    grade: g.grade,
  });
  renderHistory();
  // (The room is not drawn again: its last picks' weeks are asked for here.)
  renderPast();
  askPast();
}

function renderHistory() {
  const rows = loadHistory();
  const table = $('historyTable');
  if (table) {
    table.querySelector('tbody').innerHTML = rows.map((r) => `
      <tr>
        <td data-v="${r.at}">${new Date(r.at).toLocaleString()}</td>
        <td data-v="${r.slot}">${r.slot}</td>
        <td>${esc(r.level)}</td>
        <td data-v="${r.rank}">${ordinal(r.rank)} of ${r.teams}</td>
        <td data-v="${r.total}">${r.total}</td>
        <td>${esc(r.grade)}</td>
      </tr>`).join('');
    resort(table);
  }

  // A one-line record on the setup screen, so it is visible before you start.
  const box = $('historyBox');
  if (!box) return;
  if (!rows.length) { box.innerHTML = ''; return; }
  const wins = rows.filter((r) => r.rank === 1).length;
  const avg = rows.reduce((s, r) => s + r.rank, 0) / rows.length;
  box.innerHTML =
    `<div class="history-line"><strong>Practice record:</strong> ${rows.length} draft` +
    `${rows.length > 1 ? 's' : ''}, ${wins} won, average finish ${avg.toFixed(1)}.</div>`;
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// ---------------------------------------------------------------- ESPN sync

/**
 * Pull the live draft and reconcile it with what we have.
 *
 * ESPN is the authority on what has been picked, so its list replaces ours —
 * but only if it is actually ahead. A transient empty response must never wipe
 * a board someone has been maintaining by hand.
 */
async function syncDraft() {
  try {
    const raw = await fetchDraft();
    // MY SLOT, so the turn line speaks of the team the roster does: in a snake
    // of the connected league it is my team's place in ESPN's own order, not
    // the number typed in Setup (`draftReview.followedSlot`). Known before the
    // first pick, so it is settled before the early return below.
    const moved = followSlot(raw);
    const picks = raw?.draftDetail?.picks || [];
    if (!picks.length || picks.length < state.drafted.length) {
      if (moved) { save(); render(); }
      return;
    }

    // WHOSE PICKS ARE MINE: the site's own team for this league, else the team
    // in my slot (`draftReview.followedTeam`). Until 2026-11-30 nothing set
    // this, so a followed draft left "Your roster" empty.
    const mineTeamId = state.myTeamId = draftReview.followedTeam({
      draft: draftReview.parseDraft(raw), leagueId: state.leagueId, slot: state.slot, connection: savedConfig(),
    });
    state.drafted = picks
      .filter((p) => p.playerId)
      .sort((a, b) => (a.overallPickNumber || 0) - (b.overallPickNumber || 0))
      .map((p) => ({
        playerId: p.playerId,
        overall: p.overallPickNumber,
        // The board's columns (js/draft-board.js): ESPN's team, snake or auction.
        teamId: p.teamId ?? null,
        mine: mineTeamId != null && Number(p.teamId) === mineTeamId,
      }));
    state.syncMode = 'live';
    save();
    render();
  } catch (err) {
    state.syncMode = 'error';
    renderBar();
  }
}

/**
 * Take my slot from ESPN's order when the followed draft says it (see
 * `syncDraft`). The typed slot stands in every other case, and in practice.
 * @returns {boolean} whether anything changed
 */
function followSlot(raw) {
  const at = draftReview.followedSlot({ raw, leagueId: state.leagueId, slot: state.slot, connection: savedConfig() });
  const league = String(state.leagueId);
  const known = state.espnSlot && state.espnSlot.leagueId === league ? state.espnSlot.slot : null;
  if (at.own && at.slot >= 1 && at.slot <= state.teams) {
    if (at.slot === state.slot && known === at.slot) return false;
    state.slot = at.slot;
    state.espnSlot = { leagueId: league, slot: at.slot };
  } else {
    if (!state.espnSlot) return false;
    state.espnSlot = null;
  }
  slotControl();
  return true;
}

/**
 * Setup's "Your draft slot" is ESPN's, not typed, once the room has read the
 * connected league's order: shown at that slot and closed, not hidden, for as
 * long as Setup would follow that league with that connection.
 */
function slotControl() {
  const el = $('setupSlot');
  if (!el) return;
  const at = state.espnSlot;
  const cfg = savedConfig();
  const own = Boolean(at) && $('setupMode').value === 'live' && $('setupSource').value === 'live' &&
    $('setupLeague').value.trim() === at.leagueId && Boolean(cfg) && String(cfg.leagueId) === at.leagueId &&
    cfg.teamId !== null && cfg.teamId !== undefined && cfg.teamId !== '';
  if (own && Number(el.value) !== at.slot) {
    el.value = at.slot;
    refreshSlotAdvice();
  }
  el.disabled = own;
}

// Setup's line under the form, redrawn when the slot above is set for it (`init`).
let refreshSlotAdvice = () => {};

function startSync() {
  if (state.source !== 'live') return;
  stopSync();
  syncDraft();
  state.syncTimer = setInterval(syncDraft, 4000);
}

function stopSync() {
  if (state.syncTimer) clearInterval(state.syncTimer);
  state.syncTimer = null;
}

// --------------------------------------------------------------- interactions

function takeRecommendation(index) {
  const list = [state.rec.pick, ...(state.rec.alternatives || [])];
  const p = list[index];
  if (p) draftPlayer(p.id, true);
}

function wireRoom() {
  $('takeBtn').addEventListener('click', () => takeRecommendation(0));
  $('undoBtn').addEventListener('click', undo);
  $('exitBtn').addEventListener('click', () => {
    stopSync();
    $('room').classList.add('hidden');
    $('setupPanel').classList.remove('hidden');
  });

  $('altGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.alt');
    if (card) draftPlayer(Number(card.dataset.id), true);
  });

  $('boardTable').addEventListener('click', (e) => {
    const btn = e.target.closest('button.mark');
    if (btn) draftPlayer(Number(btn.dataset.id), Boolean(btn.dataset.mine));
  });

  $('search').addEventListener('input', (e) => {
    state.query = e.target.value;
    renderBoard();
  });

  $('posFilter').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-pos]');
    if (!btn) return;
    state.filter = btn.dataset.pos;
    for (const b of $('posFilter').children) b.classList.toggle('on', b === btn);
    renderBoard();
  });

  // Number keys take a recommendation; "/" jumps to search. Both are one
  // keystroke because that is all there is time for.
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (e.key >= '1' && e.key <= '5') takeRecommendation(Number(e.key) - 1);
    if (e.key === '/') { e.preventDefault(); $('search').focus(); }
    if (e.key === 'u') undo();
  });

  // The room's previews, one delegated set for the room and its results.
  if (typeof popCard.wirePops === 'function') {
    popCard.wirePops($('roomView'), { selector: '[data-dcard]', card: roomCard });
  }

  for (const id of ['waitTable', 'boardTable', 'lineupTable', 'leagueTable', 'historyTable']) {
    const el = $(id);
    if (el) enableSort(el);
  }
}

// --------------------------------------------------------------------- setup

function slotAdvice(slot, teams) {
  const picks = picksForSlot(slot, teams, 3);
  const turn = slot >= teams - 2 || slot <= 2;
  return `Your first three picks are <strong>${picks.map((p) => pickLabel(p, teams)).join(', ')}</strong>. ` +
    (turn
      ? 'You are on the turn, so treat back-to-back picks as one decision — take the pair that leaves you strongest, not the best two players in isolation.'
      : 'You pick near the middle of each round, so expect fewer runs to break your way but more consistent gaps between picks.');
}

async function enterRoom() {
  const status = $('setupStatus');
  state.mode = $('setupMode').value;
  state.level = $('setupLevel').value;
  state.leagueId = $('setupLeague').value.trim();
  state.teams = Number($('setupTeams').value) || 10;
  state.rounds = Number($('setupRounds').value) || 16;

  // Practice never touches ESPN. It is the one thing on this site that works
  // with nothing set up, and making it depend on a league would defeat that —
  // the built-in pool is real 2026 players already scored under Tim's rules,
  // so there is nothing to gain by requiring a login.
  state.source = state.mode === 'practice' ? 'demo' : $('setupSource').value;

  const wantsRandomSlot =
    state.mode === 'practice' && $('setupRandomSlot').value !== 'fixed';
  state.slot = wantsRandomSlot
    ? 1 + Math.floor(Math.random() * state.teams)
    : Number($('setupSlot').value) || 1;
  if (state.slot > state.teams) state.slot = state.teams;

  status.textContent = 'Loading player pool…';
  try {
    if (state.source === 'live') {
      if (!state.leagueId) throw new Error('Enter your league ID first.');
      state.players = await loadLivePool();
      state.syncMode = 'live';
    } else {
      state.players = demoPlayerPool();
      state.syncMode = 'manual';
      state.poolWarning = '';
    }
  } catch (err) {
    if (err instanceof AuthError) {
      status.textContent = 'ESPN says you are not authorised for that league. ' +
        'Make sure you are logged in to espn.com in this browser, then try again. ' +
        'Falling back to the demo pool.';
    } else {
      status.textContent = `${err.message} Falling back to the demo pool.`;
    }
    state.players = demoPlayerPool();
    state.source = 'demo';
    state.syncMode = 'manual';
    state.poolWarning = 'Using the demo pool — these are not your league\'s live numbers.';
  }

  if (!state.players.length) {
    status.textContent = 'No players loaded — cannot open the draft room.';
    return;
  }

  if (state.mode === 'practice') {
    // A fresh board every time — a practice draft you resume is not practice.
    state.seed = Math.floor(Math.random() * 2 ** 31);
    state.rng = makeRng(state.seed);
    state.drafted = [];
    const first = picksForSlot(state.slot, state.teams, 3)
      .map((p) => pickLabel(p, state.teams)).join(', ');
    state.slotNotice =
      `You drew slot ${state.slot} of ${state.teams}. Your first three picks: ${first}.`;
  } else {
    state.slotNotice = '';
    const saved = loadSaved();
    if (saved && saved.drafted?.length && saved.slot === state.slot) {
      state.drafted = saved.drafted.filter((d) => playerById(d.playerId));
    }
  }

  status.textContent = '';
  $('setupPanel').classList.add('hidden');
  $('results').classList.add('hidden');
  $('room').classList.remove('hidden');

  if (state.mode === 'practice') runOpponents();
  loadPast();
  render();
  if (state.mode === 'live') startSync();
}

function backToSetup() {
  stopSync();
  $('results').classList.add('hidden');
  $('room').classList.add('hidden');
  $('setupPanel').classList.remove('hidden');
  renderHistory();
}

function init() {
  const saved = loadSaved();
  if (saved) {
    $('setupMode').value = saved.mode || 'practice';
    $('setupSource').value = saved.source || 'demo';
    $('setupLeague').value = saved.leagueId || '';
    $('setupSlot').value = saved.slot || 1;
    const es = saved.espnSlot;
    state.espnSlot = es && es.leagueId && Number(es.slot) >= 1 ? { leagueId: String(es.leagueId), slot: Number(es.slot) } : null;
    $('setupTeams').value = saved.teams || 10;
    $('setupRounds').value = saved.rounds || 16;
    if (saved.level) $('setupLevel').value = saved.level;
  }

  const updateAdvice = () => {
    const practice = $('setupMode').value === 'practice';
    const randomSlot = $('setupRandomSlot').value !== 'fixed';
    if (practice && randomSlot) {
      // No slot to advise on yet — it is drawn when the draft starts.
      $('slotAdvice').innerHTML =
        'Your slot will be drawn when you start, and the room will tell you how to ' +
        'play it.';
      return;
    }
    $('slotAdvice').innerHTML = slotAdvice(
      Number($('setupSlot').value) || 1,
      Number($('setupTeams').value) || 10
    );
  };
  const updateMode = () => {
    const practice = $('setupMode').value === 'practice';
    const randomSlot = $('setupRandomSlot').value !== 'fixed';

    $('practiceRow').classList.toggle('hidden', !practice);
    // Nothing about a league is relevant to a practice draft, so those fields
    // are not merely ignored — they are hidden, because leaving a League ID box
    // on screen makes the feature look like it needs one.
    $('fieldSource').classList.toggle('hidden', practice);
    $('fieldLeague').classList.toggle('hidden', practice);
    $('fieldSlot').classList.toggle('hidden', practice && randomSlot);

    $('startBtn').textContent = practice ? 'Start practice draft' : 'Enter draft room';
    $('setupIntro').innerHTML = practice
      ? 'Draft against nine computer managers, with the assistant advising you on ' +
        'every pick. Nothing to connect and nothing to log in to. Your draft slot ' +
        'is randomised, the same way your league does it an hour before.'
      : 'Set this up <strong>before</strong> the draft starts. Your league randomises ' +
        'the order an hour beforehand, so come back and set your slot once you know it.';
    updateAdvice();
    slotControl();
  };
  refreshSlotAdvice = updateAdvice;
  $('setupSource').addEventListener('change', slotControl);
  $('setupLeague').addEventListener('input', slotControl);
  $('setupSlot').addEventListener('input', updateAdvice);
  $('setupTeams').addEventListener('input', updateAdvice);
  $('setupMode').addEventListener('change', updateMode);
  $('setupRandomSlot').addEventListener('change', updateMode);
  updateMode();
  renderHistory();

  $('startBtn').addEventListener('click', enterRoom);

  // The sitewide bar starts a practice draft from a standing start, whatever
  // was left in the setup form.
  const startPractice = (e) => {
    if (e) e.preventDefault();
    $('setupMode').value = 'practice';
    $('setupRandomSlot').value = 'random';
    updateMode();
    // Not remembered: a practice draft started from the bar is one visit.
    showView('room', false);
    $('setupPanel').classList.remove('hidden');
    $('results').classList.add('hidden');
    enterRoom();
  };
  const barBtn = $('barPracticeBtn');
  if (barBtn) barBtn.addEventListener('click', startPractice);

  // draft.html?practice=1 — what the bar links to from every other page.
  const search = (typeof location !== 'undefined' && location.search) || '';
  if (new URLSearchParams(search).has('practice')) startPractice();
  $('againBtn').addEventListener('click', enterRoom);
  $('resultsExitBtn').addEventListener('click', backToSetup);
  $('clearHistoryBtn').addEventListener('click', () => {
    try { localStorage.removeItem(HISTORY_KEY); } catch { /* nothing to do */ }
    renderHistory();
  });
  wireRoom();
}

// ================================================== the draft, looked back on
//
// Tim, 2026-10-08: "I also want to expand the draft section to show what our
// draft looked like and allow the user to select a specific user and see which
// big misses or steals they had based on current season proj and information."
//
// "Our draft" is the page's first view; the draft room above is the other half
// of the switch and is not touched by anything below. The arithmetic — where a
// man was drafted, what he is worth now, the difference — is js/draft-review.js
// (pure, tests/test-draft-review.mjs). This section reads the weeks and draws.
//
// WHAT IT READS, on a league read directly (the laptop, or the bridge):
//   - the schedule and every week's squads, through js/season.js and its store
//     — the reads the Analysis page makes, so usually already in this browser;
//   - the draft, once: `espn.fetchDraft()`. A finished draft never changes, so
//     it is kept in this browser and not asked for again;
//   - the weeks of drafted men who are on nobody's squad that week (dropped
//     since), which no squad read carries: one `espn.fetchPlayersWeek` a week
//     that has any. A finished week is kept for good; a week still to come for
//     six hours, as its projection moves.
// ON THE PHONE'S SYNCED COPY there is no draft (the copy does not carry one),
// so nothing is asked of ESPN at all and the page says so over the sample.

const prefs = scope('draft');
const REVIEW_KEY = 'ff-draft-review-v1';
const GAP_FRESH_MS = 6 * 60 * 60 * 1000;
/** How many of those reads go out together. */
const GAP_TOGETHER = 3;
const same = (a, b) => String(a) === String(b);
const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** A place gained or lost, signed, with a real minus. */
const signed = (d) => (d === null || d === undefined ? '—' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}`);
/** A Value gained or lost, signed, to the tenth as Value is printed. */
const signedValue = (d) => (d === null || d === undefined ? '—' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}`);
const POS_SAID = { DST: 'D/ST' };
const posSaid = (pos) => POS_SAID[pos] || pos || '';

/** The comparison switch's states, as stored ('now' is the default and is not stored). */
const COMPARES = ['now', 'exp', 'val', 'pre'];

const review = {
  source: 'demo',
  world: null,
  teamId: null,
  leagueKey: 'demo',
  // What a pick is set against: what he is worth 'now', or where ESPN ranked
  // him before the season ('pre'). Tim, 2026-10-08: "instead of showing where
  // the players should have been drafted, show where they were drafted relative
  // to where they were ranked at the start of the season."
  // 2026-10-09: "add a expected value and value now tab … Also rename the worth
  // now tab to value difference and the vs preseason rank to rank difference."
  // Four states: 'now' (Value difference), 'exp' (Expected value), 'val' (Value
  // now), 'pre' (Rank difference). The stored words are the old ones.
  compare: COMPARES.includes(prefs.get('compare')) ? prefs.get('compare') : 'now',
  // What the board boxes for the picked team: the column it 'drafted', or the
  // men it has now ('own'). Tim, 2026-10-09: "make a switch that instead boxes
  // all the players that you currently own. Nothing else changes except the
  // white boarders the highlight the players."
  // A third, 'perfect' (Tim, 2026-10-22: "add a hypothetical "perfect draft" …
  // Make the Perfect Draft a button next to drafted and own now"): the board
  // and every total as js/draft-review.js `perfectOrder` re-drafts it. Snake
  // drafts only; on an auction it falls back to 'drafted'.
  box: ['own', 'perfect'].includes(prefs.get('box')) ? prefs.get('box') : 'drafted',
  // WHAT "PERFECT" MAXIMISES (Tim, 2026-11-29: "make a couple different settings
  // on how to measure "perfect""): 'value' (Most value — the default, not
  // stored), 'low' (Best worst week) or 'avg' (Best average week):
  // js/draft-review.js `PERFECT_GOALS`.
  goal: draftReview.PERFECT_GOALS.includes(prefs.get('goal')) ? prefs.get('goal') : 'value',
  /** ESPN reads this page load asked for, by kind — printed nowhere, read by tests and by hand. */
  reads: { draft: 0, players: 0, squads: 0, ranks: 0 },
  // WHAT IF (Tim, 2026-10-26): the swaps made, in order — `{overall, playerId}`
  // each (js/draft-review.js `whatIfOrder`). Not remembered: a what-if is one visit.
  whatIf: { swaps: [] },
};
const isPre = () => review.compare === 'pre';
/** A what-if can be made here: a snake, with picks and a schedule. */
const wiAllowed = () => Boolean(review.world && !review.world.empty && review.world.whatIf);
/** A what-if is on the board. While it is, the board is the what-if's and the box is Drafted. */
const wiOn = () => wiAllowed() && review.whatIf.swaps.length > 0;
const boxOwn = () => !wiOn() && review.box === 'own';
/** The perfect draft is on show (and there is one: a snake with picks). */
const boxPerfect = () => !wiOn() && review.box === 'perfect' && Boolean(review.world && review.world.perfectFor);
/** The box the switch shows lit. */
const boxOn = () => (boxPerfect() ? 'perfect' : boxOwn() ? 'own' : 'drafted');
/**
 * The world as the board and the team's panel draw it: on Perfect draft the
 * picked team's perfect draft — its board, rows (every man's numbers as they
 * are) and team totals; with a what-if on, the what-if's; everything else is
 * the same world's.
 */
/** The goal on show: a draft with no weekly lineups to score has Most value only. */
const goalOn = () => (review.world && review.world.perfectWeekly && review.goal !== 'value' ? review.goal : 'value');
const shown = () => (wiOn() ? { ...review.world, ...wiBoard() }
  : boxPerfect() ? { ...review.world, ...review.world.perfectFor(review.teamId, goalOn()) } : review.world);
// "VS WORTH NOW" ON VALUE (Tim, 2026-10-09: "Instead of basing the "vs worth
// now" on position in the draft, base it off of their current value - their
// expected value based on their rank in the draft."). Only when the league's
// frozen lines are known and the expected-value line could be drawn
// (`world.valued`); otherwise the view is the place-based one it was.
const onValue = () => !isPre() && Boolean(review.world && review.world.valued);
// THE TWO PLAIN VIEWS — "Expected value" and "Season value" (was "Value now"): one figure a pick,
// not a difference. They need Value; without it the page is on Value
// difference whatever is stored (and the two tabs are hidden).
const view = () => (isPre() ? 'pre' : onValue() && (review.compare === 'exp' || review.compare === 'val') ? review.compare : 'now');
const isPlain = () => view() === 'exp' || view() === 'val';
/** The figure on show, how it is printed, and the scale it is coloured on. */
const diffKey = () => (isPre() ? 'preDiff' : view() === 'exp' ? 'expected' : view() === 'val' ? 'valueNow' : onValue() ? 'valueDiff' : 'diff');
const dOf = (r) => r[diffKey()];
/** What the board's row of totals adds up in the view on show (see `assemble`). */
const totalKey = () => (isPre() ? 'valuePre' : view() === 'exp' ? 'expected' : view() === 'val' ? 'valueNow' : 'valueDiff');
const dSaid = (d) => (isPlain() ? valueText(d) : onValue() ? signedValue(d) : signed(d));
const scaleOf = (w) => (isPre() ? w.preScale : view() === 'exp' ? w.expScale : view() === 'val' ? w.nowScale : onValue() ? w.valueScale : w.scale);
/** A team's two ends on the figure on show (js/draft-review.js). */
// Whose men they are follows the board's switch (Tim, 2026-10-22: "base it off
// the players that are selected out of the three different types of player
// selections, not just the ones that were drafted by that user"): Drafted =
// its picks; Own now = every man it holds today, drafted by anybody or by
// nobody (`world.ownRows`, each under his holder); Perfect draft = its picks
// there (`shown()`).
const panelRows = (w) => (boxOwn() && w.ownRows ? w.ownRows : w.rv.rows);
const endsOf = (w, teamId) => draftReview.teamReview(panelRows(w), teamId, diffKey(), { plain: isPlain() });
if (typeof window !== 'undefined') window.ffDraftReads = review.reads;
// The same way, the review itself (`world.rv.curve` is the expected-value line).
if (typeof window !== 'undefined') window.ffDraftReview = review;

function setStatus(msg, isError = false) {
  const el = $('sourceStatus');
  el.innerHTML = msg;
  el.style.color = isError ? 'var(--err)' : 'var(--dim)';
}

/** Is this page's data the phone's synced copy? */
async function fromCloud() {
  if (typeof season.cloudSource !== 'function') return false;
  try { return Boolean(await season.cloudSource()); } catch { return false; }
}

// ---------------------------------------------------------- what is kept here

function readKept(leagueKey) {
  try {
    const all = JSON.parse(localStorage.getItem(REVIEW_KEY) || '{}') || {};
    return all.league === leagueKey && all.kept ? all.kept : {};
  } catch { return {}; }
}

/** One league at a time: a second league's copy replaces the first. */
function writeKept(leagueKey, kept) {
  try { localStorage.setItem(REVIEW_KEY, JSON.stringify({ league: leagueKey, kept })); } catch { /* read again next time */ }
}

// ------------------------------------------------------------------ the world

/** Every week of the season, and which of them are behind us. */
function weeksOf(data) {
  const poWeeks = capture.playoffWeeks(data);
  const open = new Set(capture.openWeeks(data));
  const finished = new Set([
    ...data.weeks.filter((w) => !open.has(w)),
    ...poWeeks.filter((w) => capture.playoffWeekDecided(data, w)),
  ]);
  const weeks = [...data.weeks, ...poWeeks];
  return { weeks, poWeeks, finished, currentWeek: weeks.find((w) => !finished.has(w)) ?? weeks[weeks.length - 1] ?? null };
}

/**
 * One man's week off a squad read (js/season.js), as every weekly figure here
 * takes it. The week in play: a man who has finished carries his score as
 * `projected` and what was projected as `pregame`.
 */
function squadWeek(p, over) {
  const played = over || p.done === true;
  const score = played ? (finite(p.actual) ?? (over ? 0 : finite(p.projected)) ?? 0) : null;
  const proj = p.done === true ? finite(p.pregame) : finite(p.projected);
  return { proj, act: score, counts: played ? score : proj, done: played };
}

/**
 * Put a draft and its weeks together: every drafted man's season week by week,
 * then the review itself.
 *
 * @param {Object} o
 * @param {Map<number, Array>} o.rosters week -> that week's squads
 * @param {function(number, number):Object|null} o.gapOf (week, playerId) -> a
 *   man's week when he was on nobody's squad: `{name, position, proTeamId,
 *   projected, actual}`
 */
function assemble({ draft, data, rosters, gapOf, byes, isDemo, ranks = null, values = null, preOf = null }) {
  const { weeks, poWeeks, finished, currentWeek } = weeksOf(data);
  const drafted = new Set(draft.picks.map((p) => p.playerId));
  // THE MEN ON A SQUAD TODAY WHOM NOBODY DRAFTED ("Own now"): read off the same
  // squads as the drafted men, for the weeks they were on one. No extra reads.
  const undrafted = draftReview.undraftedOwned(rosters.get(currentWeek) || [], draft.picks);
  const tracked = new Set([...drafted, ...undrafted.map((u) => u.playerId)]);
  const men = new Map();
  const man = (id) => {
    if (!men.has(id)) men.set(id, { playerId: id, name: '', position: '', proTeamId: null, injuryStatus: null, glance: null, byWeek: {}, starts: {} });
    return men.get(id);
  };

  for (const w of weeks) {
    const over = finished.has(w);
    const on = new Set();
    for (const t of rosters.get(w) || []) {
      for (const p of t.players || []) {
        if (!tracked.has(p.playerId) || on.has(p.playerId)) continue;
        on.add(p.playerId);
        const m = man(p.playerId);
        m.name = p.name || m.name;
        m.position = p.position || m.position;
        m.proTeamId = p.proTeamId ?? m.proTeamId;
        m.byWeek[w] = squadWeek(p, over);
        m.starts[w] = startWeek(p, over);
        const proj = m.byWeek[w].proj;
        if (w <= currentWeek || m.injuryStatus === null) m.injuryStatus = p.injuryStatus || m.injuryStatus;
        if (w === currentWeek) m.glance = { avg: p.seasonAvg, proj, rank: p.posRank, pos: p.position };
      }
    }
    for (const id of drafted) {
      if (on.has(id)) continue;
      const g = gapOf(w, id);
      if (!g) continue;
      const m = man(id);
      m.name = m.name || g.name || '';
      m.position = m.position || (g.position && g.position !== 'UNK' ? g.position : '');
      m.proTeamId = m.proTeamId ?? g.proTeamId ?? null;
      const proj = finite(espn.byeAdjustedProjection(g.projected, g.proTeamId, w, byes));
      const score = over ? (finite(g.actual) ?? 0) : null;
      m.byWeek[w] = { proj, act: score, counts: over ? score : proj, done: over };
      m.starts[w] = { proj, act: over ? finite(g.actual) : null, played: g.played, done: over };
    }
  }

  // The lineup, off the latest week whose lineups are final (else the first).
  const lineupWeek = [...weeks].reverse().find((w) => finished.has(w) && (rosters.get(w) || []).length) ?? weeks[0];
  const slots = draftReview.slotsFromLineups(rosters.get(lineupWeek) || []);

  const players = new Map();
  for (const [id, m] of men) {
    if (!m.position) continue;
    players.set(id, { name: m.name, position: m.position, ...draftReview.seasonOf(m.byWeek, weeks) });
  }

  // HIS VALUE OVER THE WHOLE SEASON (Tim, 2026-11-29: "don't measure value in
  // the draft as current value (future weeks), measure it as total value (past
  // scoring and future proj)"): js/value.js `seasonValue` off the weeks this
  // page has already read — what he scored in the weeks played, ESPN's
  // projection for the weeks to come, the league's same frozen lines. It is the
  // page's ONE figure for him (`valueNow`, the name it has always had here):
  // the column, the totals, steals and misses, the colours, the perfect draft
  // and the what-if's list. Unknown stays unknown: no entry, a dash, and
  // nothing in a sum.
  // HIS CARD keeps the site's own Value (the weeks left): looked up for a man on
  // a squad, worked out here for a man nobody holds (`cardValue`).
  const base = values && values.base ? values.base : null;
  const valueNow = new Map();
  const cardValue = new Map();
  const held = (id) => Boolean(values && values.byId && (values.byId.has(id) || values.byId.has(Number(id))));
  if (base) {
    for (const [id, m] of men) {
      if (!m.position || !lineOf(base, m.position)) continue;
      const bye = byeWeekOf(m, byes);
      const v = seasonValue(base, m.position, m.byWeek, weeks, bye);
      if (typeof v === 'number' && Number.isFinite(v)) valueNow.set(id, v);
      if (held(id)) continue;
      const proj = {};
      for (const wk of values.weeks || []) proj[wk] = m.byWeek[wk] ? m.byWeek[wk].proj : null;
      const c = valueOf(base, m.position, restAvg(proj, values.weeks || [], bye, fillOf(base, m.position)));
      if (typeof c === 'number' && Number.isFinite(c)) cardValue.set(id, c);
    }
  }
  // START AVG (js/start-avg.js), beside Season: every finished week, and the one
  // in play once his game is over. A week not held is no figure, never a 0.
  let startNow = null;
  if (base) {
    startNow = new Map();
    for (const [id, m] of men) {
      const line = m.position ? fillOf(base, m.position) : null;
      const bye = byeWeekOf(m, byes);
      const rows = weeks.filter((w) => finished.has(w) || (m.starts[w] && m.starts[w].done))
        .map((w) => ({ week: w, ...(m.starts[w] || {}), bye: bye !== null && Number(bye) === Number(w) }));
      startNow.set(id, startAvg({ rows, line }));
    }
  }
  const worth = base && preOf ? { base, now: valueNow, pre: preOf } : null;
  const rv = draftReview.reviewDraft({ draft, players, slots, teams: data.teams.length || null, ranks, worth });
  const valued = Boolean(rv.curve);

  // WHO HOLDS EACH MAN TODAY: the squads of the week in play, which this page
  // has already read. A man on nobody's squad has no entry.
  const ownerNow = new Map();
  for (const t of rosters.get(currentWeek) || []) {
    for (const p of t.players || []) if (tracked.has(p.playerId)) ownerNow.set(p.playerId, t.id);
  }

  // THE MEN NOBODY DRAFTED, as rows of the review: nothing was expected of
  // them (js/draft-review.js `undraftedRow`).
  const readPre = (id) => (typeof preOf === 'function' ? preOf(id) : preOf instanceof Map ? preOf.get(id) : null);
  const extra = undrafted.map(({ teamId, playerId }) => {
    const m = men.get(playerId) || {};
    const p = players.get(playerId) || {};
    return draftReview.undraftedRow({
      teamId, playerId, name: m.name || '', position: m.position || '',
      soFar: p.soFar, rest: p.rest, total: p.total, valued,
      valueNow: valueNow.has(playerId) ? valueNow.get(playerId) : null,
      valuePre: worth && m.position ? valueOf(base, m.position, finite(readPre(playerId))) : null,
    });
  });

  // THE BOARD'S ROW OF TOTALS, one per figure and per box (Tim, 2026-10-22:
  // "if the selection is on drafted, then it calculates the total value of the
  // players the user drafted, but if it's on own now, it calculates the total
  // value of the players that the user currently owns. Also change what number
  // is being added up depending if it's on value difference, expected value,
  // or value now."). 'drafted': every man a team drafted, wherever he is now;
  // 'own': every man on its squad today, drafted by anybody or by nobody.
  // valueDiff (Value difference), expected (Expected value), valueNow (Value
  // now), valuePre (Rank difference: each man's own preseason Value).
  const totals = { drafted: {}, own: {} };
  for (const key of ['valueDiff', 'expected', 'valueNow', 'valuePre']) {
    const d = valued ? draftReview.teamValues(rv.rows, key) : new Map();
    const o = valued ? draftReview.teamValues([...rv.rows, ...extra], key, ownerNow) : new Map();
    totals.drafted[key] = { map: d, scale: heatScale([...d.values()]) };
    totals.own[key] = { map: o, scale: heatScale([...o.values()]) };
  }

  // OWN NOW for the Steals & misses panel: every man on a squad today, as the
  // board's own cells have him, counted for the team holding him.
  const ownRows = [...rv.rows, ...extra].filter((r) => ownerNow.has(r.playerId))
    .map((r) => ({ ...r, teamId: ownerNow.get(r.playerId) }));

  // THE PERFECT DRAFT (Tim, 2026-10-22 and 2026-11-29; js/draft-review.js): the
  // SELECTED team alone drafts again, taking at each of its picks any man still
  // on the board; the men it passes over slide one pick later. What it
  // maximises is the goal: 'value' — the largest total of what its men are
  // worth (Season value when the lines are known, else worth over the bar,
  // `value`), exact (`perfectOrder`); 'low' / 'avg' — the best lowest / average
  // week of the roster held all season (`rosterWeeks`), searched in slices so
  // the page never freezes (`perfectSearchSteps`): until it is found the entry
  // is `pending` on the real board, then `perfectReady` draws it. No man's
  // numbers change, so the scales are the world's own; only the board and the
  // team totals are new. Made for a team and goal when first shown, then kept.
  // A snake only: an auction's picks are the order men were put up, not an
  // order anybody chose from.
  let perfectFor = null;
  let perfectWeekly = false;
  let perfectWeeks = 0;
  // A board in another order — the perfect draft's, or the what-if's (below):
  // its rows (every man's numbers as they are), its board and its team totals.
  const reboard = (order) => {
    const rows = draftReview.perfectRows(rv, order);
    const perKey = {};
    for (const k of ['valueDiff', 'expected', 'valueNow', 'valuePre']) {
      const m = valued ? draftReview.teamValues(rows, k) : new Map();
      perKey[k] = { map: m, scale: heatScale([...m.values()]) };
    }
    // (The box is never Own now here: these are the 'drafted' totals.)
    return { rv: { ...rv, rows }, board: draftReview.boardOf({ ...draft, picks: rows }), totals: { drafted: perKey, own: perKey } };
  };
  if (draft.type !== 'auction' && rv.rows.length) {
    const worthKey = valued ? 'valueNow' : 'value';
    const worthNow = new Map(rv.rows.map((r) => [r.playerId, r[worthKey]]));
    const worthOf = (id) => worthNow.get(id);
    const manOf = (id) => men.get(id) || men.get(Number(id)) || null;
    // (A position's frozen waiver line: what the weekly goals' cover falls back on.)
    const waiverOf = (position) => fillOf(base, position);
    // The weeks a roster is scored on: every week of the season (playoffs too) ESPN has projected.
    const lineupWeeks = draftReview.countedWeeks(weeks, manOf, draft.picks.map((p) => p.playerId));
    perfectWeekly = lineupWeeks.length > 0 && slots.length > 0;
    perfectWeeks = lineupWeeks.length;
    /** WHAT A GOAL MAXIMISES, for a team on a board's rows — the one figure the box prints both ways. */
    const figureOf = (goal, rows, teamId) => {
      if (goal === 'value') {
        const hit = [...draftReview.teamValues(rows, worthKey)].find(([id]) => same(id, teamId));
        return hit ? hit[1] : null;
      }
      const ids = rows.filter((r) => same(r.teamId, teamId)).map((r) => r.playerId);
      const fig = draftReview.rosterFigures(draftReview.rosterWeeks(ids, manOf, lineupWeeks, slots));
      return goal === 'low' ? fig.low : fig.avg;
    };
    const made = new Map();
    const waiting = new Map();
    const entry = (goal, teamId, order, pending) => {
      const b = reboard(order);
      return {
        ...b, goal, pending,
        figures: { real: figureOf(goal, rv.rows, teamId), perfect: pending ? null : figureOf(goal, b.rv.rows, teamId) },
      };
    };
    perfectFor = (teamId, goal = 'value') => {
      const g = perfectWeekly && draftReview.PERFECT_GOALS.includes(goal) ? goal : 'value';
      const key = `${teamId}|${g}`;
      if (made.has(key)) return made.get(key);
      if (g === 'value') {
        made.set(key, entry(g, teamId, draftReview.perfectOrder(draft.picks, worthOf, teamId), false));
        return made.get(key);
      }
      if (!waiting.has(key)) {
        // (The real board, in the perfect draft's shape, until the search ends.)
        waiting.set(key, entry(g, teamId, draftReview.whatIfOrder(draft.picks, []), true));
        runSliced(draftReview.perfectSearchSteps({ picks: draft.picks, teamId, goal: g, manOf, weeks: lineupWeeks, slots, worthOf, waiverOf }), (found) => {
          const order = draftReview.perfectBoard(draft.picks, teamId, found.ids) || draftReview.whatIfOrder(draft.picks, []);
          made.set(key, entry(g, teamId, order, false));
          waiting.delete(key);
          perfectReady(perfectFor, teamId, g);
        });
      }
      return waiting.get(key);
    };
  }

  // WHAT IF (Tim, 2026-10-26; js/draft-review.js "what if"): the season again
  // off the real schedule and every week's real squads, which this page has
  // already read. The regular season's games, each marked decided or not; the
  // league's spread for the playoff chance, as Schedule learns it (each played
  // game's score against what its started lineup was projected).
  const lastRegular = capture.regularSeasonLastWeek(data);
  const wiGames = (data.games || []).filter((g) => g.week <= lastRegular)
    .map((g) => ({ ...g, final: capture.gameState(g) === 'final' }));
  let sigma = null;
  try {
    sigma = capture.leagueSpread(data, () => true, capture.startedProjections(rosters, [...finished])).sigma;
  } catch { sigma = null; }
  const whatIf = draft.type !== 'auction' && rv.rows.length && wiGames.length ? {
    reboard, games: wiGames, rosters, sigma,
    playoff: { teams: capture.playoffTeams(data), weeks: poWeeks },
  } : null;

  // A TEAM'S CARD (the board's headings): its record and average off the games
  // that are final, and what its lineup is projected for in the week in play.
  // `scored`: what each team really scored, by finished week.
  const scored = new Map(data.teams.map((t) => [String(t.id), new Map()]));
  for (const g of data.games || []) {
    if (!finished.has(g.week)) continue;
    for (const side of ['home', 'away']) {
      const pts = finite(g[`${side}Score`]);
      const of = scored.get(String(g[`${side}Id`]));
      if (of && pts !== null) of.set(g.week, pts);
    }
  }
  const standing = new Map(data.teams.map((t) => [String(t.id), { w: 0, l: 0, t: 0, pts: 0, n: 0, proj: null }]));
  for (const g of data.games || []) {
    if (capture.gameState(g) !== 'final') continue;
    const win = capture.winnerOf(g);
    for (const [side, other] of [['home', 'away'], ['away', 'home']]) {
      const s = standing.get(String(g[`${side}Id`]));
      if (!s) continue;
      const pts = finite(g[`${side}Score`]);
      if (pts !== null) { s.pts += pts; s.n += 1; }
      if (g.awayId === null || g.awayId === undefined) continue;
      if (win === side) s.w += 1; else if (win === other) s.l += 1; else if (win === 'tie') s.t += 1;
    }
  }
  if (currentWeek !== null && !finished.has(currentWeek)) {
    for (const t of rosters.get(currentWeek) || []) {
      const s = standing.get(String(t.id));
      const starters = (t.players || []).filter((p) => p.started);
      if (s && starters.length) s.proj = starters.reduce((a, p) => a + (finite(p.projected) ?? 0), 0);
    }
  }

  return {
    isDemo, name: data.leagueName, teams: data.teams, weeks, poWeeks, finished, currentWeek,
    draft, men, byes, slots, rv, standing, scored,
    board: draftReview.boardOf(draft),
    // One scale for the whole draft: a pick's colour is its difference against everybody's.
    scale: heatScale(rv.rows.map((r) => r.diff)),
    preScale: heatScale(rv.rows.map((r) => r.preDiff)),
    // On Value: the differences, and each team's total against the other teams'.
    valued, valueNow, cardValue, held, lookup: values && base ? values.lookup : null,
    valueScale: heatScale(rv.rows.map((r) => r.valueDiff)),
    totals,
    // "Expected value" and "Season value": each figure against every pick's.
    expScale: heatScale(rv.rows.map((r) => r.expected)),
    nowScale: heatScale(rv.rows.map((r) => r.valueNow)),
    startNow, ownerNow, extra, ownRows, perfectFor, perfectWeekly, perfectWeeks, whatIf,
  };
}

/** How long one slice of the perfect draft's search may hold the page (ms). */
const PERFECT_SLICE_MS = 12;

/** Run a search generator a slice at a time, letting the page breathe between slices; `done(result)` at the end. */
function runSliced(it, done) {
  const clock = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const tick = () => {
    const t0 = clock();
    for (;;) {
      const step = it.next();
      if (step.done) { done(step.value); return; }
      if (clock() - t0 >= PERFECT_SLICE_MS) break;
    }
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}

/** A searched perfect draft is found: if it is the one on show, the board slides to it. */
function perfectReady(madeBy, teamId, goal) {
  const w = review.world;
  if (!w || w.perfectFor !== madeBy || !boxPerfect() || !same(review.teamId, teamId) || goalOn() !== goal) return;
  const before = boardRects();
  renderReview();
  slide(before);
}

/** How many games a sample man's season projection is spread over (he has no preseason file). */
const SAMPLE_GAMES = 17;

/** The sample league never drafted, so its draft is made up from its week-1 squads. */
async function demoWorld() {
  const data = capture.normalizeSchedule(generateDemoSchedule(), { isDemo: true });
  const { weeks } = weeksOf(data);
  const rosters = new Map(weeks.map((w) => [w, generateDemoWeekRosters(w).teams]));
  const first = rosters.get(weeks[0]) || [];
  const slots = draftReview.slotsFromLineups(first);
  const draft = draftReview.sampleDraft(first, slots);
  const ranks = draftReview.sampleRanks(first, slots);
  // The sample's Value is made in memory (js/season.js); its "preseason
  // projection" is the season it was drafted on, a game.
  const values = await season.fetchPlayerValues({ demo: true });
  const pre = new Map(first.flatMap((t) => t.players || [])
    .map((p) => [p.playerId, finite(p.seasonProjected) === null ? null : p.seasonProjected / SAMPLE_GAMES]));
  return assemble({ draft, data, rosters, gapOf: () => null, byes: {}, isDemo: true, ranks, values, preOf: pre });
}

/** A league read directly. Throws what the reads throw. */
async function liveWorld(cfg) {
  const say = (msg) => setStatus(`<span class="searching">${esc(msg)}</span>`);
  const schedule = await season.fetchSchedule();
  const data = capture.normalizeSchedule(schedule, { isDemo: false });
  const { weeks, finished } = weeksOf(data);
  const leagueKey = `${cfg.leagueId}-${cfg.season}`;
  const kept = readKept(leagueKey);

  let draft = kept.draft || null;
  if (!draft) {
    say('Reading the draft…');
    review.reads.draft++;
    draft = draftReview.parseDraft(await fetchDraft());
    if (draft.done) kept.draft = draft;
  }
  if (!draft.picks.length) return { empty: true, isDemo: false, name: data.leagueName, teams: data.teams };

  const rosters = await season.fetchWeeksRosters(weeks, {
    onProgress: (done, total, week, from) => {
      if (from === 'espn') review.reads.squads++;
      say(`Reading week ${week} (${done}/${total})`);
    },
  });
  const byes = await season.fetchByeWeeks();

  // THE MEN ON NOBODY'S SQUAD. What is kept for a week stands while the week's
  // state has not changed, and for a week still to come only six hours.
  const now = Date.now();
  if (!kept.weeks) kept.weeks = {};
  const wanted = [];
  for (const w of weeks) {
    const over = finished.has(w);
    let k = kept.weeks[w];
    if (!k || k.over !== over || (!over && now - k.at > GAP_FRESH_MS)) k = kept.weeks[w] = { at: now, over, men: {} };
    const on = new Set((rosters.get(w) || []).flatMap((t) => (t.players || []).map((p) => p.playerId)));
    const ids = draft.picks.map((p) => p.playerId).filter((id) => !on.has(id) && !(id in k.men));
    if (ids.length) wanted.push({ week: w, ids, k });
  }
  let read = 0;
  for (let i = 0; i < wanted.length; i += GAP_TOGETHER) {
    await Promise.all(wanted.slice(i, i + GAP_TOGETHER).map(async ({ week, ids, k }) => {
      review.reads.players += Math.ceil(ids.length / 100);
      const got = new Map((await espn.fetchPlayersWeek(ids, week))
        .map((e) => espn.parsePlayerWeek(e, week)).map((p) => [Number(p.playerId), p]));
      // A man ESPN does not know is kept as nothing, so he is not asked for again.
      for (const id of ids) {
        const p = got.get(Number(id));
        k.men[id] = p ? [p.name, p.position, p.proTeamId, p.projected, p.actual, ...(typeof p.played === 'boolean' ? [p.played] : [])] : 0;
      }
      say(`Reading dropped players (${++read}/${wanted.length})`);
    }));
  }
  // ESPN'S PRESEASON RANKS of the men drafted, once: they are set before the
  // season and a finished draft's men never change. A failed read leaves the
  // preseason view on dashes and is tried again next time.
  let ranks = kept.ranks || null;
  if (!ranks && typeof espn.fetchDraftRanks === 'function') {
    say('Reading preseason ranks…');
    review.reads.ranks++;
    try {
      ranks = await espn.fetchDraftRanks(draft.picks.map((p) => p.playerId));
      if (draft.done && Object.keys(ranks).length) kept.ranks = ranks;
    } catch { ranks = null; }
  }
  writeKept(leagueKey, kept);

  const gapOf = (w, id) => {
    const e = kept.weeks[w] && kept.weeks[w].men[id];
    return e ? { name: e[0], position: e[1], proTeamId: e[2], projected: e[3], actual: e[4], played: e[5] ?? null } : null;
  };

  // VALUE: the league's frozen lines and every rostered man's figure
  // (js/season.js — made once a league-season, then kept), and ESPN's preseason
  // projection per game under this league's own scoring (js/proj-trend.js: the
  // season total ÷ his projected games, which is what a weekly projection with
  // the bye left out is compared with). No lines, or no scoring: the old view.
  const values = await season.fetchPlayerValues();
  let preOf = null;
  // (Only for the season the preseason copy is of — js/proj-trend.js `scoringForSeason`.)
  const scoring = Array.isArray(schedule && schedule.scoringItems) && schedule.scoringItems.length
    ? scoringForSeason(schedule.scoringItems, espn.getConfig().season) : null;
  if (values && values.base && scoring && await loadBaseline()) {
    preOf = (id) => {
      const b = baselineOf(id, scoring);
      return b ? b.total / b.games : null;
    };
  }
  return assemble({ draft, data, rosters, gapOf, byes, isDemo: false, ranks, values, preOf });
}

/**
 * Read one source's draft and put it on the page.
 * @returns {Promise<boolean>} false when it could not be read; the reason is
 *          then in the status line and whatever was on screen is left there
 */
async function loadReview(src) {
  const demo = src === 'demo';
  let world;
  let leagueKey = 'demo';
  let cfg = null;
  if (demo) {
    world = await demoWorld();
    setStatus('');
  } else {
    // Never read localStorage for the league directly — see PROGRESS.md rule 6.
    cfg = savedConfig();
    if (!cfg) {
      setStatus('No league connected yet. Connect one on the bar above first.', true);
      return false;
    }
    configure({ leagueId: cfg.leagueId, season: cfg.season });
    // The phone's copy holds no draft: say so, and ask ESPN for nothing.
    if (await fromCloud()) {
      setStatus('This page needs the league read directly for now.', true);
      return false;
    }
    setStatus('<span class="searching">Loading your league from ESPN…</span>');
    try {
      world = await liveWorld(cfg);
    } catch (err) {
      setStatus(esc(err.message), true);
      return false;
    }
    leagueKey = `${cfg.leagueId}-${cfg.season}`;
    // Loaded: the line under the heading names the league, so this one says nothing.
    setStatus(world.empty ? 'No draft yet.' : '');
  }

  review.world = world;
  // A what-if belongs to the draft it was made on.
  review.whatIf.swaps = [];
  closePicker();
  // A card's Value: a man on a squad is looked up when his card opens.
  setValueSource(world.lookup || null);
  review.leagueKey = leagueKey;
  // Whose picks: the team last picked for THIS league, else the saved "my
  // team", else the first — the Decisions page's rule.
  const teamOf = (id) => (world.teams || []).find((t) => same(t.id, id)) || null;
  const pick = [prefs.get(`team.${leagueKey}`), cfg && cfg.teamId].map(teamOf).find(Boolean) || world.teams[0] || null;
  review.teamId = pick ? pick.id : null;
  renderReview();
  return true;
}

// -------------------------------------------------------------------- drawing

const teamName = (id) => {
  const t = (review.world.teams || []).find((x) => same(x.id, id));
  return t ? t.name || `Team ${id}` : `Team ${id}`;
};
const nameOf = (r) => r.name || `Player ${r.playerId}`;
/** Where he went, as the page prints it: a price in an auction, a pick in a snake. */
const wentFor = (r) => (review.world.draft.type === 'auction' ? `$${r.bid}` : String(r.overall));

/** A man's card: his season week by week (js/player-card.js). */
function cardAttr(r) {
  const w = review.world;
  const m = w.men.get(r.playerId);
  if (!m || !m.position) return '';
  // One card a man, however many places on the page name him.
  // `go`: with a mouse a click on his name goes on to him on Players (a league
  // read directly; the sample's men have nowhere to go).
  if (w.cards.has(r.playerId)) return tipAttr(w.cards.get(r.playerId), { go: true });
  const first = w.weeks[0];
  const last = w.weeks[w.weeks.length - 1];
  const run = weekRun({
    heading: `${w.isDemo ? 'Sample projections' : 'ESPN’s projection'} for weeks ${first}–${last}`,
    weeks: w.weeks,
    projections: w.weeks.map((wk) => (m.byWeek[wk] ? m.byWeek[wk].proj : null)),
    actuals: w.weeks.map((wk) => (m.byWeek[wk] && m.byWeek[wk].done ? m.byWeek[wk].act : null)),
    currentWeek: w.currentWeek,
    demo: w.isDemo,
    byeWeek: byeWeekOf(m, w.byes),
    injuryStatus: m.injuryStatus,
    playoffWeeks: w.poWeeks,
  });
  const key = registerRun({
    ident: `${m.name} · ${posSaid(m.position)}`,
    run,
    href: w.isDemo ? null : `waivers.html?player=${encodeURIComponent(r.playerId)}`,
    id: `dr:${r.playerId}`,
    glance: m.glance,
    // His Value, first on the card: looked up for a man on a squad, handed in
    // for one nobody holds (worked out here from his own weeks).
    ...(w.held && w.held(r.playerId) ? { playerId: r.playerId }
      : w.cardValue && w.cardValue.has(r.playerId) ? { value: w.cardValue.get(r.playerId) } : {}),
    // The figure the Start column prints (the card's own hide rule applies).
    start: w.startNow ? w.startNow.get(r.playerId) || null : null,
  }, 'dr');
  w.cards.set(r.playerId, key);
  return tipAttr(key, { go: true });
}

/** A difference that opens what it is made of. */
function whyHtml(r, inner, cls = '') {
  return `<span class="dr-why${cls ? ` ${cls}` : ''}" data-pid="${esc(r.playerId)}" tabindex="0" role="button" ` +
    `aria-label="${esc(nameOf(r))}: where this number comes from">${inner}</span>`;
}

function renderReview() {
  const w = review.world;
  if (!w) return;
  $('modeBadge').className = 'badge ' + (w.isDemo ? 'demo' : 'live');
  $('modeBadge').textContent = w.isDemo ? 'Demo' : 'Live';
  $('teamSelect').innerHTML = (w.teams || [])
    .map((t) => `<option value="${esc(t.id)}"${same(t.id, review.teamId) ? ' selected' : ''}>${esc(teamName(t.id))}</option>`)
    .join('');
  closePop();

  const any = !w.empty;
  $('compareToggle').hidden = !any;
  for (const b of $('compareToggle').querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.compare === view());
    // The two plain views have nothing to show without Value.
    if (b.dataset.compare === 'exp' || b.dataset.compare === 'val') b.hidden = !w.valued;
  }
  $('boxToggle').hidden = !any;
  for (const b of $('boxToggle').querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.box === boxOn());
    // An auction has no pick order to re-draft.
    if (b.dataset.box === 'perfect') b.hidden = !w.perfectFor;
  }
  // What "perfect" maximises: only while Perfect draft is on show.
  $('perfectBox').hidden = !(any && boxPerfect());
  for (const b of $('goalToggle').querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.goal === goalOn());
    // The two weekly goals need weeks and a lineup to score.
    if (b.dataset.goal !== 'value') b.hidden = !w.perfectWeekly;
  }
  $('drMain').hidden = !any;
  $('drExplain').hidden = !any;
  if (!any) $('playedPanel').hidden = true;
  if (!any) { $('pageSub').textContent = w.name || ''; drawWhatIf(); return; }

  const auction = w.draft.type === 'auction';
  const played = w.weeks.filter((wk) => w.finished.has(wk)).length;
  $('pageSub').textContent = [
    w.name, auction ? 'Auction' : 'Snake', `${w.draft.picks.length} picks`,
    played ? `${played} week${played === 1 ? '' : 's'} played` : '',
  ].filter(Boolean).join(' · ');
  $('thAt').textContent = auction ? 'Rank' : 'Pick';
  // The plain views show the pair of figures, the one picked last.
  // ("Season": his Value over the whole season. Without Value, "Now" is his place by worth now.)
  $('thThen').textContent = isPre() ? 'Pre' : view() === 'val' ? 'Expected' : onValue() ? 'Season' : 'Now';
  $('thDiff').textContent = view() === 'exp' ? 'Expected' : view() === 'val' ? 'Season' : '+/−';
  // ("Expected" is a wider heading than "+/−": css/app.css keeps the table in its panel.)
  $('teamTable').classList.toggle('dr-plain', isPlain());
  $('teamTable').querySelector('th.dr-paid').hidden = !auction;
  $('teamTable').querySelector('th.dr-start').hidden = !w.startNow;
  $('teamTable').classList.toggle('dr-has-start', Boolean(w.startNow));

  // Whose men the row of totals adds up, and who a player counts for: the box's.
  const own = boxOwn();
  const perf = boxPerfect();
  const whose = own ? 'has now' : perf ? 'takes in the perfect draft' : 'drafted';
  const nobody = '<p>Players nobody drafted are listed under the last round' +
    (w.valued && !isPre() ? ', with an expected value of 0' : '') + '.</p>';
  // The perfect draft, in words: who may be taken, then what the goal on show maximises
  // (exact for Most value; the two weekly goals are the best a search found).
  const weekly = `Each week the best lineup by projection plays, for all ${w.perfectWeeks} weeks. A played week counts what it scored, a week to come its projection. `;
  const goalSaid = goalOn() === 'low'
    ? `<p><strong>Best worst week</strong>: ${weekly}This is the draft found with the highest lowest week; the spots left go to the best cover for a starter. It is the best a search found, not proven best.</p>`
    : goalOn() === 'avg'
      ? `<p><strong>Best avg week</strong>: ${weekly}This is the draft found with the highest average week; the spots left go to the best cover for a starter. It is the best a search found, not proven best.</p>`
      : `<p><strong>Most value</strong> is the highest total ${w.valued ? 'Season value' : 'worth now'} those picks can reach. It is exact.</p>`;
  const counts = own ? nobody : perf
    ? '<p><strong>Perfect draft</strong>: only the selected team drafts again. At each of its picks it may take any player still on the board. ' +
      'Every other team takes players in the order they really went, so the players passed over each move one pick later. ' +
      'Every player keeps their numbers.</p>' + goalSaid +
      '<p><strong>Drafted</strong> and <strong>Perfect</strong> are that figure for the real draft and for this one.</p>'
    : wiOn()
      ? '<p><strong>What if</strong>: a player counts for the team whose pick they sit at, and keeps their numbers.</p>'
      : '<p>A player counts for the team that drafted them, wherever they are now.</p>';
  $('drNote').innerHTML = (isPre()
    ? '<p><strong>Pre</strong> is where ESPN ranked a player before the season, counted among the players drafted: ' +
    'the best-ranked player drafted is 1.</p>' +
    (auction
      ? '<p><strong>Rank</strong> is their price’s place in the draft: the most expensive player is 1, and players who cost the same share a place.</p>'
      : '') +
    `<p><strong>+/−</strong> is ${auction ? 'Rank' : 'Pick'} minus Pre. Above zero they went later than they were ranked, below zero earlier. ` +
    'Green and red compare it with every pick in the draft.</p>' +
    (w.valued ? (own ? '<p><strong>Value</strong> on the board adds up the preseason Value of every player a team has now.</p>'
      : '<p><strong>Value</strong> on the board adds up each drafted player’s preseason Value.</p>') : '') +
    (own || perf ? counts : '')
    : isPlain()
      ? '<p><strong>Season</strong> is their Value over the whole season, in points a week: scores for weeks played, projections for weeks to come.' +
      (view() === 'val' ? ' Green and red compare it with every pick in the draft.' : '') + '</p>' +
      '<p><strong>Expected value</strong> starts from the players drafted, in ESPN preseason-rank order. ' +
      'Their preseason Values make one smoothed line. ' +
      `It is read at ${auction ? 'their price rank' : 'their pick'}.` +
      (view() === 'exp' ? ' Green and red compare it with every pick in the draft.' : '') + '</p>' +
      (auction
        ? '<p><strong>Rank</strong> is their price’s place in the draft: the most expensive player is 1, and players who cost the same share a place.</p>'
        : '') +
      `<p><strong>Value</strong> on the board adds up ${view() === 'exp' ? 'expected value' : 'Season'} for every player a team ${whose}.</p>` +
      counts
    : onValue()
      ? '<p><strong>Season</strong> is their Value over the whole season, in points a week: scores for weeks played, projections for weeks to come.</p>' +
      '<p><strong>Expected value</strong> starts from the players drafted, in ESPN preseason-rank order. ' +
      'Their preseason Values make one smoothed line. ' +
      `It is read at ${auction ? 'their price rank' : 'their pick'}.</p>` +
      (auction
        ? '<p><strong>Rank</strong> is their price’s place in the draft: the most expensive player is 1, and players who cost the same share a place.</p>'
        : '') +
      '<p><strong>+/−</strong> is Season minus expected value. Above zero is a steal, below zero a miss. ' +
      'Green and red compare it with every pick in the draft.</p>' +
      `<p><strong>Value</strong> on the board adds up +/− for every player a team ${whose}.</p>` +
      counts
      : '<p><strong>Now</strong> is where a player would go if the same players were drafted again today: ' +
    'points so far plus ESPN’s projection for every week left, measured against a typical bench player at their position.</p>' +
    (auction
      ? '<p><strong>Rank</strong> is their price’s place in the draft: the most expensive player is 1, and players who cost the same share a place.</p>'
      : '') +
    `<p><strong>+/−</strong> is ${auction ? 'Rank' : 'Pick'} minus Now. Above zero is a steal, below zero a miss. ` +
    'Green and red compare it with every pick in the draft.</p>' +
    // (No totals without Value: a player still counts for his drafter in the team's table.)
    (perf || wiOn() ? counts : '<p>A player counts for the team that drafted them, wherever they are now.</p>') + (own ? nobody : '')) +
    (w.startNow
      ? '<p><strong>Start</strong> is their average score in finished weeks projected at or above their position’s Value 0 line. ' +
        'It is by projection and is not a forecast. A 0 they played for counts as 0, where Season uses the line. ' +
        'Perfect draft’s lineups depend on the rest of a roster, so the two won’t match exactly. — is under 3 such weeks, or a week not read.</p>'
      : '') +
    // The board's Avg column, whichever view is on.
    '<p><strong>Avg</strong> is each round’s average across teams.</p>';

  clearRuns('dr');
  w.cards = new Map();
  drawBoard();
  drawPerfect();
  drawTeam();
  drawWhatIf();
}

/**
 * THE PERFECT DRAFT'S OWN FIGURES (Tim, 2026-11-29): what the goal on show
 * maximises — the picks' total value, the lowest week or the average week —
 * for the draft the team really made and for the perfect one, and the
 * difference: its two printed ends subtracted (rounded first, then signed).
 */
function drawPerfect() {
  const el = $('perfectStats');
  if (!el) return;
  if (!review.world || review.world.empty || !boxPerfect()) { el.innerHTML = ''; return; }
  const p = review.world.perfectFor(review.teamId, goalOn());
  const r1v = (v) => (finite(v) === null ? null : Math.round(v * 10) / 10);
  const real = r1v(p.figures.real);
  const perfect = p.pending ? null : r1v(p.figures.perfect);
  const tile = (k, v, key) => `<div class="stat" data-fig="${key}"><div class="k">${k}</div>` +
    `<div class="v${v === '—' || v === '…' ? ' muted' : ''}">${v}</div></div>`;
  const blank = p.pending ? '…' : '—';
  el.innerHTML = tile('Drafted', real === null ? '—' : valueText(real), 'real') +
    tile('Perfect', perfect === null ? blank : valueText(perfect), 'perfect') +
    tile('+/−', real === null || perfect === null ? blank : signedValue(r1v(perfect - real)), 'diff');
}

function drawBoard() {
  // (On Perfect draft: its board, rows, scales and totals.)
  const w = shown();
  const { teamIds, rows } = w.board;
  const byId = new Map(w.rv.rows.map((r) => [r.playerId, r]));
  // (Which cells are boxed is `paintBox`'s, once the board is drawn.)
  // The totals add up the figure on show — Value difference, Expected value or
  // Value now; in "Rank difference" each man's own preseason Value — over the
  // men a team drafted, or on "Own now" the men it holds today. Coloured on
  // the ten totals shown.
  const { map: totals, scale: totalScale } = w.totals[boxOwn() ? 'own' : 'drafted'][totalKey()];
  // A total of differences is printed as a difference, signed, as its cells are.
  const totSaid = (v) => (totalKey() === 'valueDiff' ? signedValue(v) : valueText(v));
  const table = $('draftBoard');
  // How many columns the stylesheet keeps at a readable width (css/app.css, `.dr-board`).
  table.setAttribute('style', `--dr-cols: ${teamIds.length}`);
  // THE AVG COLUMN (Tim, 2026-10-10: "add a column on the far left that is just
  // the avg of that row or that line of drafting"). Beside the round number: a
  // row's mean across teams of the figure its cells show, whichever view is on
  // — worked out unrounded (js/draft-review.js), printed as the cells are
  // (rounded first, then signed), and coloured against the other rounds'
  // averages. In the totals row: the mean of the team totals. It carries no
  // `data-team`, so `paintBox` never boxes it.
  const avgSaid = (a) => (a === null ? '—' : dSaid(isPlain() || onValue() ? Math.round(a * 10) / 10 : Math.round(a)));
  const avgs = draftReview.roundAverages(rows, w.rv.rows, diffKey());
  const avgScale = heatScale(avgs);
  const avgCell = (a) => {
    const h = a === null ? null : heatOf(a, avgScale);
    return `<td class="dr-avg${h ? ` ${h.cls}` : ''}">${avgSaid(a)}${heatMarkHtml(h)}</td>`;
  };
  const totalAvg = draftReview.meanOf(teamIds.map((id) => (totals.has(id) ? totals.get(id) : null)));
  table.querySelector('thead').innerHTML = '<tr><th class="dr-rd">Rd</th><th class="dr-avg">Avg</th>' + teamIds.map((id) =>
    // No `title`: the heading opens the team's card, which carries its whole name.
    `<th class="dr-col" data-team="${esc(id)}"><button type="button" class="dr-pick-team" data-team="${esc(id)}">` +
    `${esc(teamName(id))}</button></th>`).join('') + '</tr>';
  // THE TOTAL ROW (Tim, 2026-10-09: "display the total value of all the player's
  // that that user drafted at the top as a row above the first round picks
  // below their name"). Only when Value is known; both views — Value today in
  // "vs worth now", each man's own preseason Value in "vs preseason rank".
  const totalRow = !w.valued ? '' : '<tr class="dr-total"><td class="dr-rd">Value</td>' +
    `<td class="dr-avg">${totSaid(totalAvg === null ? null : Math.round(totalAvg * 10) / 10)}</td>` + teamIds.map((id) => {
    const total = totals.has(id) ? totals.get(id) : null;
    const h = total === null ? null : heatOf(total, totalScale);
    return `<td class="dr-tot${h ? ` ${h.cls}` : ''}" data-team="${esc(id)}">${totSaid(total)}${heatMarkHtml(h)}</td>`;
  }).join('') + '</tr>';
  // WHAT IF: the men the reader chose, each at the pick he was chosen for.
  const chosen = wiOn() ? new Set(review.whatIf.swaps.map((s) => `${s.overall}:${s.playerId}`)) : null;
  /** One man's cell: where he went (an undrafted man: his position only), the figure on show, his name. */
  const cell = (r, id, cls = '') => {
    const d = dOf(r);
    const h = d === null || d === undefined ? null : heatOf(d, scaleOf(w));
    const went = r.undrafted ? '' : esc(wentFor(r));
    const pos = r.position ? esc(posSaid(r.position)) : '';
    const mark = chosen && chosen.has(`${r.overall}:${r.playerId}`) ? ' wi-in' : '';
    // (`data-ov`: the pick the cell is, for the what-if's tap.)
    return `<td class="dr-cell${cls}${mark}${h ? ` ${h.cls}` : ''}" data-team="${esc(id)}"` +
      `${r.undrafted || r.overall === null || r.overall === undefined ? '' : ` data-ov="${esc(r.overall)}"`}>` +
      whyHtml(r, `<span class="dr-went">${[went, pos].filter(Boolean).join(' ')}</span>` +
        `<span class="dr-d">${dSaid(d ?? null)}${heatMarkHtml(h)}</span>`, 'dr-top') +
      `<span class="dr-name"${cardAttr(r)}>${esc(shortName({ name: nameOf(r), position: r.position }))}</span>` +
      '</td>';
  };
  // NOT DRAFTED (Tim, 2026-10-22: "because the players that user currently owns
  // might've been undrafted, list them at the very bottom under that user's
  // collumn bellow the last round of the draft"). On "Own now" only: under the
  // last round, a labelled row, then each team's men nobody drafted down its
  // own column, the highest Value today first.
  let undraftedRows = '';
  if (boxOwn() && w.extra.length) {
    const cols = teamIds.map((id) => w.extra.filter((r) => same(r.teamId, id))
      .sort((a, b) => (b.valueNow ?? -Infinity) - (a.valueNow ?? -Infinity) || nameOf(a).localeCompare(nameOf(b))));
    const depth = Math.max(0, ...cols.map((c) => c.length));
    if (depth) {
      undraftedRows = `<tr class="dr-und-head"><td class="dr-rd"></td><td class="dr-avg"></td>` +
        `<td class="dr-und-label" colspan="${teamIds.length}">Not drafted</td></tr>` +
        Array.from({ length: depth }, (_, k) => '<tr class="dr-und-row"><td class="dr-rd"></td><td class="dr-avg"></td>' +
          cols.map((c, i) => (c[k] ? cell(c[k], teamIds[i], ' dr-und')
            : `<td class="dr-cell dr-none dr-und" data-team="${esc(teamIds[i])}"></td>`)).join('') + '</tr>').join('');
    }
  }
  table.querySelector('tbody').innerHTML = totalRow + rows.map((row, i) =>
    `<tr><td class="dr-rd">${i + 1}</td>${avgCell(avgs[i])}` + row.map((pk, c) => {
      const id = teamIds[c];
      if (!pk) return `<td class="dr-cell dr-none" data-team="${esc(id)}"></td>`;
      return cell(byId.get(pk.playerId), id);
    }).join('') + '</tr>').join('') + undraftedRows;
  paintBox();
}

/**
 * THE BOX on the board, for the picked team. 'Drafted': its column (heading,
 * total and every round), as it always was. 'Own now': each cell whose man is
 * on its squad today, whoever drafted him — and its heading, so the board still
 * says whose they are. Classes only: nothing is redrawn and no cell changes size.
 */
function paintBox() {
  const w = review.world;
  if (!w || w.empty) return;
  const board = $('draftBoard');
  const own = boxOwn();
  board.classList.toggle('dr-own-on', own);
  for (const el of board.querySelectorAll('[data-team]')) {
    if (el.tagName === 'BUTTON') continue;
    const picked = same(el.dataset.team, review.teamId);
    el.classList.toggle('dr-mine', picked && (!own || el.tagName === 'TH'));
    if (el.tagName !== 'TD') continue;
    const why = own ? el.querySelector('.dr-why') : null;
    const pid = why ? Number(why.dataset.pid) : null;
    el.classList.toggle('dr-own', pid !== null && w.ownerNow.has(pid) && same(w.ownerNow.get(pid), review.teamId));
  }
}

/** What a team's two ends are called: against worth now, or against the preseason rank. */
const endNames = () => (isPre() ? ['Biggest slide', 'Biggest reach'] : isPlain() ? ['Highest', 'Lowest'] : ['Best steal', 'Biggest miss']);

/** His Start avg as the Start column prints it. */
const startOf = (w, r) => startFigure(w.startNow && w.startNow.get(r.playerId));

function drawTeam() {
  const w = shown();
  const auction = w.draft.type === 'auction';
  const t = endsOf(w, review.teamId);
  const who = (r) => `<span class="dr-name"${cardAttr(r)}>${esc(shortName({ name: nameOf(r), position: r.position }))}</span>` +
    // (A defence's name says what it is: "Jaguars D/ST".)
    (r.position && r.position !== 'DST' ? ` <span class="muted">${esc(posSaid(r.position))}</span>` : '');

  // Both tiles keep their room when a team has no steal or no miss, so the
  // table under them does not move from one team to the next.
  const tile = (k, r, key) => `<div class="stat dr-tile" data-tile="${key}"><div class="k">${k}</div>` +
    (r
      ? `<div class="v">${whyHtml(r, `${dSaid(dOf(r))}${heatMarkHtml(heatOf(dOf(r), scaleOf(w)))}`)}</div><div class="dr-who">${who(r)}</div>`
      : '<div class="v muted">—</div><div class="dr-who">&nbsp;</div>') +
    '</div>';
  const [up, down] = endNames();
  $('teamStats').innerHTML = tile(up, t.steal, 'steal') + tile(down, t.miss, 'miss');

  $('teamTable').querySelector('tbody').innerHTML = t.picks.map((r) => {
    const d = dOf(r);
    const then = isPre() ? r.pre : view() === 'val' ? r.expected : onValue() ? r.valueNow : r.now;
    const thenSaid = then === null ? '—' : onValue() ? valueText(then) : then;
    const h = d === null ? null : heatOf(d, scaleOf(w));
    const v = (n) => (n === null || n === undefined ? '' : ` data-v="${esc(n)}"`);
    return `<tr data-pid="${esc(r.playerId)}">` +
      `<td class="name" data-v="${esc(nameOf(r))}">${who(r)}</td>` +
      `<td class="dr-paid"${auction ? '' : ' hidden'}${v(r.bid)}>${auction ? (r.bid === null || r.bid === undefined ? '—' : `$${r.bid}`) : ''}</td>` +
      // (A man nobody drafted, on Own now, has no pick.)
      `<td${v(r.at)}>${r.at ?? '—'}</td>` +
      `<td${v(then)}>${thenSaid}</td>` +
      // No `title`: on a phone js/touch-titles.js would open it over the preview.
      `<td class="dr-diff${h ? ` ${h.cls}` : ''}"${v(d)}>` +
      (d === null ? '—' : whyHtml(r, `${dSaid(d)}${heatMarkHtml(h)}`)) + '</td>' +
      // Start avg: never coloured, and beside no difference.
      (w.startNow ? `<td class="dr-start"${v(startOf(w, r) === '—' ? null : startOf(w, r))}>${startOf(w, r)}</td>` : '<td class="dr-start" hidden></td>') + '</tr>';
  }).join('');
  resort($('teamTable'));
  drawPlayed();

  // The picked team's box on the board.
  paintBox();
}

function pickTeam(id) {
  const w = review.world;
  const t = w && (w.teams || []).find((x) => same(x.id, id));
  if (!t || w.empty) return;
  review.teamId = t.id;
  prefs.set(`team.${review.leagueKey}`, t.id);
  $('teamSelect').value = String(t.id);
  // The team's own panel is about to be redrawn, and a card open on one of its
  // numbers with it. One open on a heading of the board stays: that is not redrawn.
  const on = typeof popCard.popOpenOn === 'function' ? popCard.popOpenOn() : null;
  // On Perfect draft the board is the picked team's own, so it is drawn again
  // (and any card on it closed); otherwise it keeps its cells.
  if (boxPerfect()) { closePop(); drawBoard(); drawPerfect(); } else if (!(on && on.classList && on.classList.contains('dr-pick-team'))) closePop();
  closePicker();
  drawTeam();
  drawWhatIf();
}

// ------------------------------------------- where a difference comes from
//
// The shared stat card (js/pop.js), as everywhere on the site: a mouse hovers or
// focuses a number and gets the card beside it; a finger has no hover, so a tap
// opens the same card as a sheet with a Close. A tap outside or Escape shuts it.

function closePop() {
  hideCards();
}

/** A pick's difference: what he has scored, what is left, where he went and where he would go now. */
function whySpec(pid) {
  const w = review.world && !review.world.empty ? shown() : null;
  const r = w && (w.rv.rows.find((x) => same(x.playerId, pid)) || w.extra.find((x) => same(x.playerId, pid)));
  if (!r) return null;
  const auction = w.draft.type === 'auction';
  // On Perfect draft: his pick there, and where he really went when that differs.
  const perfectAt = r.from !== undefined && r.from !== null && r.from !== r.overall;
  const went = r.undrafted ? [{ label: 'Drafted', value: 'No' }] : [
    ...(auction
      ? [{ label: 'Paid', value: `$${r.bid}` }, { label: 'Price rank', value: String(r.at) }]
      : perfectAt
        ? [{ label: wiOn() ? 'What if' : 'Perfect draft', value: `Pick ${r.overall}` }, { label: 'Drafted', value: `Pick ${r.from}` }]
        : [{ label: 'Drafted', value: `Pick ${r.at}` }]),
    ...(r.keeper ? [{ label: 'Keeper', value: 'Yes' }] : []),
  ];
  // With its count of weeks, which the column leaves out.
  const start = w.startNow ? [{ label: 'Start avg', value: startText(w.startNow.get(r.playerId)) }] : [];
  if (isPre()) {
    const d = r.preDiff;
    const hp = d === null ? null : heatOf(d, w.preScale);
    const word = d === null ? '' : d > 0 ? 'Later than ranked' : d < 0 ? 'Earlier than ranked' : 'As ranked';
    return {
      title: nameOf(r),
      sub: r.position ? posSaid(r.position) : '',
      rows: [
        ...went,
        { label: 'ESPN preseason rank', value: r.espnRank === null ? '—' : String(r.espnRank) },
        { label: 'Among players drafted', value: r.pre === null ? '—' : String(r.pre) },
        // His own preseason Value — what the board's Value row adds up in this view.
        ...(w.valued ? [{ label: 'Preseason value', value: valueText(r.valuePre) }] : []),
        ...start,
      ],
      total: word ? { label: word, value: signed(d) } : null,
      foot: hp ? `${hp.standing} picks` : '',
    };
  }
  if (onValue()) {
    const d = r.valueDiff;
    const hv = d === null ? null : heatOf(d, w.valueScale);
    const word = d === null ? '' : d > 0 ? 'Steal' : d < 0 ? 'Miss' : 'Even';
    return {
      title: nameOf(r),
      sub: r.position ? posSaid(r.position) : '',
      rows: [
        ...went,
        { label: 'Expected value', value: valueText(r.expected) },
        { label: 'Season value', value: valueText(r.valueNow) },
        ...start,
      ],
      total: word ? { label: word, value: signedValue(d) } : null,
      // (A man nobody drafted is not one of the picks it stands among.)
      foot: hv && !r.undrafted ? `${hv.standing} picks` : '',
    };
  }
  const said = r.diff === null ? '' : r.diff > 0 ? 'Steal' : r.diff < 0 ? 'Miss' : 'Even';
  const h = r.diff === null ? null : heatOf(r.diff, w.scale);
  return {
    title: nameOf(r),
    sub: r.position ? posSaid(r.position) : '',
    rows: [
      { label: 'Points so far', value: fmt(r.soFar) },
      { label: 'Projected rest', value: fmt(r.rest) },
      ...went,
      { label: 'Worth now', value: r.now === null ? '—' : `Pick ${r.now}` },
      ...start,
    ],
    total: said ? { label: said, value: signed(r.diff) } : null,
    // Where the difference stands among every pick of the draft.
    foot: h ? `${h.standing} picks` : '',
  };
}

// Set by the board's own click, read by the card: with a mouse the first click
// on a heading picks that team, and a click on the team already picked goes on
// to its roster.
let headGo = false;

/** A team, off the board's heading: its record, its average, this week, and its draft's two ends. */
function teamSpec(id) {
  const w = review.world && !review.world.empty ? shown() : null;
  const t = w && (w.teams || []).find((x) => same(x.id, id));
  if (!t) return null;
  const s = w.standing.get(String(t.id)) || null;
  const avgOf = (x) => (x && x.n ? x.pts / x.n : null);
  const avg = avgOf(s);
  const all = [...w.standing.values()].map(avgOf).filter((v) => v !== null);
  const rank = avg === null || all.length < 2 ? ''
    : `${ordinal(1 + all.filter((v) => v > avg + 1e-9).length)} of ${all.length}`;
  const tr = endsOf(w, t.id);
  const [up, down] = endNames();
  const end = (label, r) => (r ? [{
    label, note: shortName({ name: nameOf(r), position: r.position }), html: esc(dSaid(dOf(r))),
  }] : []);
  const canGo = !w.isDemo && typeof links.teamHref === 'function' && (coarsePointer() || headGo);
  return {
    title: teamName(t.id),
    rows: [
      ...(s && s.w + s.l + s.t ? [{ label: 'Record', value: `${s.w}-${s.l}${s.t ? `-${s.t}` : ''}` }] : []),
      ...(avg === null ? [] : [{ label: 'Avg', note: rank, value: avg }]),
      ...(s && s.proj !== null ? [{ label: `Week ${w.currentWeek} proj`, value: s.proj }] : []),
      ...end(up, tr.steal),
      ...end(down, tr.miss),
    ],
    href: canGo ? links.teamHref(t.id) : null,
    hrefLabel: 'Open roster',
  };
}

function wirePop(root) {
  if (typeof popCard.wirePops !== 'function') return;
  popCard.wirePops(root, { selector: '.dr-why', card: (el) => whySpec(el.dataset.pid) });
  popCard.wirePops(root, { selector: 'button.dr-pick-team', card: (el) => teamSpec(el.dataset.team) });
}

// ------------------------------------------------------------------- what if
//
// Tim, 2026-10-26: "add a "what if" feature in the draft section where you can
// click on a single player while a user is selected, and then you can replace
// that player with any other player that was drafted after that player … Do
// this as [an] animation so all the players visibly shift downwards as you
// hypothetically drafted another player. allow the user to keep switching their
// draft picks with other players as much as they want. When they're done allow
// the player to go back to normal aswell. Add as many details as you can to the
// simulated season in the what if box. add previews in appropriate places aswell."
//
// A click (a tap) on one of the PICKED team's picks on the board opens the men
// drafted after it (#wiSheet); choosing one makes the swap (js/draft-review.js
// `whatIfOrder`, the perfect draft's own shift) and the board's cells slide to
// their new picks (FLIP: each cell starts where it was and is let go). The
// season under the board (#whatIfPanel) is played again with every swap made
// (`whatIfSeason`). Undo drops the last swap; Back to normal drops them all.
// The other teams' picks keep their previews.

/** The season simulation's size and seed for the playoff chance (both ways the same). */
const WI_RUNS = 4000;
const WI_SEED = 1;
/** How long the board's cells take to slide. */
const WI_MS = 550;
const WI_POS = ['QB', 'RB', 'WR', 'TE', 'K', 'DST'];

let wiMemo = { world: null, key: null, order: null, board: null, season: null };

/** The what-if's order for the swaps made, kept until they change. */
function wiState() {
  const w = review.world;
  const key = JSON.stringify(review.whatIf.swaps);
  if (wiMemo.world !== w || wiMemo.key !== key) {
    wiMemo = { world: w, key, order: draftReview.whatIfOrder(w.draft.picks, review.whatIf.swaps), board: null, season: null };
  }
  return wiMemo;
}

/** The what-if's board, rows and totals (`assemble`'s `reboard`). */
function wiBoard() {
  const m = wiState();
  if (!m.board) m.board = review.world.whatIf.reboard(m.order);
  return m.board;
}

/** The season played again with the swaps (js/draft-review.js `whatIfSeason`). */
function wiSeason() {
  const m = wiState();
  if (!m.season) {
    const w = review.world;
    m.season = draftReview.whatIfSeason({
      teamIds: (w.teams || []).map((t) => t.id),
      games: w.whatIf.games,
      rosters: w.whatIf.rosters,
      slots: w.slots,
      changes: draftReview.whatIfChanges(w.draft.picks, m.order),
      manOf: (id) => w.men.get(id) || w.men.get(Number(id)) || null,
      playoff: w.whatIf.playoff,
      sigma: w.whatIf.sigma,
      runs: WI_RUNS,
      seed: WI_SEED,
    });
  }
  return m.season;
}

if (typeof window !== 'undefined') window.ffWhatIf = { season: () => (wiOn() ? wiSeason() : null), swaps: () => review.whatIf.swaps.slice() };

const rowById = (pid) => (review.world.rv.rows || []).find((r) => same(r.playerId, pid)) || null;
const manName = (pid) => {
  const r = rowById(pid);
  return r ? shortName({ name: nameOf(r), position: r.position }) : `Player ${pid}`;
};
/** The figure a man is weighed by in the list: his Season value on Value, else his place by worth now. */
const wiFig = (r) => (review.world.valued ? r.valueNow : r.now);

// ----------------------------------------------------------------- the list

let picker = null;   // { overall, pos } while #wiSheet is open

function closePicker() {
  picker = null;
  const s = $('wiSheet');
  if (s) s.hidden = true;
}

function openPicker(overall) {
  const m = wiState();
  if (!m.order.some((p) => p.overall === overall)) return;
  picker = { overall, pos: picker && picker.overall === overall ? picker.pos : 'ALL' };
  hideCards();
  hideTip();   // (the man's own card, which the tap's hover opened under the list)
  drawPicker();
  const s = $('wiSheet');
  s.hidden = false;
  s.classList.toggle('sheet', coarsePointer());
  const list = $('wiList');
  if (list) list.scrollTop = 0;
}

function drawPicker() {
  if (!picker) return;
  const w = review.world;
  const m = wiState();
  const slot = m.order.find((p) => p.overall === picker.overall);
  const cur = rowById(slot.playerId);
  const all = draftReview.whatIfCandidates(m.order, picker.overall)
    .map((p) => ({ p, r: rowById(p.playerId) })).filter((x) => x.r);
  const there = new Set(all.map((x) => x.r.position));
  const pos = WI_POS.filter((x) => there.has(x));
  if (picker.pos !== 'ALL' && !pos.includes(picker.pos)) picker.pos = 'ALL';
  $('wiSheetTitle').innerHTML = `Pick ${esc(picker.overall)} · ${esc(teamName(slot.teamId))}` +
    `<span class="muted"> · instead of ${esc(cur ? shortName({ name: nameOf(cur), position: cur.position }) : '—')}</span>`;
  $('wiPos').innerHTML = ['ALL', ...pos].map((x) =>
    `<button type="button" data-pos="${x}"${x === picker.pos ? ' class="on"' : ''}>${x === 'ALL' ? 'All' : esc(posSaid(x))}</button>`).join('');
  const valued = w.valued;
  // Best first: the highest Value now, or the best place by worth now; then the earlier pick.
  const key = (x) => {
    const v = wiFig(x.r);
    return v === null || v === undefined ? Infinity : valued ? -v : v;
  };
  const list = all.filter((x) => picker.pos === 'ALL' || x.r.position === picker.pos)
    .sort((a, b) => key(a) - key(b) || a.p.overall - b.p.overall);
  const curFig = cur ? wiFig(cur) : null;
  const vs = (r) => {
    const v = wiFig(r);
    if (v === null || v === undefined || curFig === null || curFig === undefined) return '—';
    // A printed difference is its two printed ends subtracted (rounded first, then signed).
    return valued ? signedValue(Math.round(v * 10) / 10 - Math.round(curFig * 10) / 10) : signed(curFig - v);
  };
  $('wiList').innerHTML = `<div class="wi-cand wi-cand-head" aria-hidden="true"><span class="wi-c-at">Pick</span>` +
    `<span class="wi-c-name">Player</span><span class="wi-c-v">${valued ? 'Value' : 'Now'}</span><span class="wi-c-d">+/−</span></div>` +
    (list.length ? list.map(({ p, r }) => `<button type="button" class="wi-cand" data-pid="${esc(p.playerId)}">` +
      `<span class="wi-c-at">${esc(p.overall)}</span>` +
      `<span class="wi-c-name">${esc(shortName({ name: nameOf(r), position: r.position }))} <span class="muted">${esc(posSaid(r.position))}</span></span>` +
      `<span class="wi-c-v">${wiFig(r) === null || wiFig(r) === undefined ? '—' : valued ? valueText(wiFig(r)) : esc(wiFig(r))}</span>` +
      `<span class="wi-c-d">${esc(vs(r))}</span></button>`).join('')
      : '<p class="panel-note">Nobody was drafted after this pick.</p>');
}

/** A man in the list: where he is now, where he would go, and who slides. */
function candSpec(pid) {
  if (!picker) return null;
  const m = wiState();
  const at = m.order.find((p) => same(p.playerId, pid));
  const slot = m.order.find((p) => p.overall === picker.overall);
  const r = rowById(pid);
  const cur = slot ? rowById(slot.playerId) : null;
  if (!at || !slot || !r) return null;
  const valued = review.world.valued;
  const fig = (x) => (wiFig(x) === null || wiFig(x) === undefined ? '—' : valued ? valueText(wiFig(x)) : `Pick ${wiFig(x)}`);
  const slide = at.overall - slot.overall;
  return {
    title: nameOf(r),
    sub: posSaid(r.position),
    rows: [
      { label: 'Now at', value: `Pick ${at.overall}` },
      { label: 'Moves to', value: `Pick ${slot.overall}` },
      { label: 'Slide one pick later', note: `picks ${slot.overall}–${at.overall - 1}`, value: `${slide} player${slide === 1 ? '' : 's'}` },
      { label: valued ? 'Season value' : 'Worth now', value: fig(r) },
      ...(cur ? [{ label: shortName({ name: nameOf(cur), position: cur.position }), note: 'there now', value: fig(cur) }] : []),
    ],
  };
}

// ---------------------------------------------------------------- the swaps

/** Where each man's cell is on the board now, for the slide. */
function boardRects() {
  const out = new Map();
  const board = $('draftBoard');
  for (const td of board.querySelectorAll('td.dr-cell[data-ov]')) {
    const why = td.querySelector('.dr-why');
    if (why && typeof td.getBoundingClientRect === 'function') out.set(why.dataset.pid, td.getBoundingClientRect());
  }
  return out;
}

const reduceMotion = () => {
  try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/**
 * THE SLIDE (FLIP): each cell drawn at its new pick is put back where it was
 * with a transform, then let go, so it glides to its new place. Nothing is
 * resized; only the cells that moved move. Off for a reader who asked for less motion.
 */
function slide(before) {
  if (!before || !before.size || reduceMotion() || typeof requestAnimationFrame !== 'function') return;
  const moving = [];
  for (const td of $('draftBoard').querySelectorAll('td.dr-cell[data-ov]')) {
    const why = td.querySelector('.dr-why');
    const a = why ? before.get(why.dataset.pid) : null;
    if (!a) continue;
    const b = td.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    td.style.transition = 'none';
    td.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
    td.classList.add('wi-moving');
    moving.push(td);
  }
  if (!moving.length) return;
  void $('draftBoard').offsetWidth;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const td of moving) {
      td.style.transition = `transform ${WI_MS}ms cubic-bezier(.25, .8, .25, 1)`;
      td.style.transform = '';
    }
  }));
  setTimeout(() => {
    for (const td of moving) {
      td.style.transition = '';
      td.style.transform = '';
      td.classList.remove('wi-moving');
    }
  }, WI_MS + 120);
}

/** Make the swaps these are, and slide the board to them. */
function setSwaps(swaps) {
  const w = review.world;
  const before = boardRects();
  review.whatIf.swaps = draftReview.whatIfApplied(w.draft.picks, swaps);
  closePicker();
  closePop();
  hideTip();
  renderReview();
  slide(before);
}

function chooseMan(pid) {
  if (!picker) return;
  const m = wiState();
  const man = m.order.find((p) => same(p.playerId, pid));
  if (!man) return;
  setSwaps([...review.whatIf.swaps, { overall: picker.overall, playerId: man.playerId }]);
}

// ------------------------------------------------------------------ the box

const pct0 = (p) => (p === null || p === undefined ? null : Math.round(p * 100));
const wins = (s) => s.w + s.t / 2;
const recSaid = (s) => `${s.w}-${s.l}${s.t ? `-${s.t}` : ''}`;
const r1 = (v) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);
/** A difference cell, coloured on the league's differences (js/heat.js). */
const diffCell = (d, scale, said, pop = '') => {
  const h = d === null || d === undefined ? null : heatOf(d, scale);
  return `<td class="wi-d${h ? ` ${h.cls}` : ''}"${pop}>${said}${heatMarkHtml(h)}</td>`;
};

function drawWhatIf() {
  const panel = $('whatIfPanel');
  if (!panel) return;
  const can = wiAllowed();
  panel.hidden = !can;
  if (typeof popCard.clearPops === 'function') popCard.clearPops('wi');
  if (!can) return;
  const w = review.world;
  const on = wiOn();
  $('wiUndo').hidden = !on;
  $('wiReset').hidden = !on;
  $('wiWrap').hidden = !on;
  $('wiKey').hidden = !on;
  $('wiExplain').hidden = !on;
  if (!on) {
    $('wiLede').textContent = `${coarsePointer() ? 'Tap' : 'Click'} one of ${teamName(review.teamId)}’s picks on the board to draft someone else there.`;
    $('wiTable').querySelector('tbody').innerHTML = '';
    return;
  }

  // THE SWAPS, the last one in words.
  const sw = review.whatIf.swaps;
  const last = sw[sw.length - 1];
  const beforeLast = draftReview.whatIfOrder(w.draft.picks, sw.slice(0, -1)).find((p) => p.overall === last.overall);
  $('wiLede').textContent = `${teamName(beforeLast.teamId)} takes ${manName(last.playerId)} at pick ${last.overall} instead of ` +
    `${manName(beforeLast.playerId)}${sw.length > 1 ? ` · ${sw.length} swaps` : ''}.`;

  const s = wiSeason();
  const card = (spec) => (typeof popCard.statCard === 'function' ? popCard.statCard(spec, { prefix: 'wi' }) : '');
  const res = (x) => (x.res ? `${x.res} ${x.pts.toFixed(1)}–${x.opp.toFixed(1)}` : '—');
  const rows = s.teams.slice().sort((a, b) => a.whatIf.rank - b.whatIf.rank);
  const winD = new Map(rows.map((t) => [t.teamId, wins(t.whatIf) - wins(t.real)]));
  const avgD = new Map(rows.map((t) => [t.teamId, t.whatIf.avg === null ? null : r1(r1(t.whatIf.avg) - r1(t.real.avg))]));
  const rankD = new Map(rows.map((t) => [t.teamId, t.real.rank - t.whatIf.rank]));
  const poD = new Map(rows.map((t) => [t.teamId, pct0(t.whatIf.pPlayoffs) === null ? null : pct0(t.whatIf.pPlayoffs) - pct0(t.real.pPlayoffs)]));
  const scales = {
    win: heatScale([...winD.values()]), avg: heatScale([...avgD.values()]),
    rank: heatScale([...rankD.values()]), po: heatScale([...poD.values()]),
  };
  const done = s.left === 0;
  const poSaid = (p) => (p === null ? '—' : done ? (p >= 0.5 ? 'In' : 'Out') : `${pct0(p)}%`);
  const nameIn = (list) => list.map((x) => manName(x.playerId)).join(', ');

  $('wiTable').querySelector('tbody').innerHTML = rows.map((t) => {
    const a = t.whatIf;
    const b = t.real;
    const played = t.weeks.filter((x) => x.final);
    const opp = (x) => teamName(x.oppId);
    // Record: every played week, as the what-if has it; a changed result says what it really was.
    const recPop = card({
      title: teamName(t.teamId), sub: 'What-if record',
      rows: played.map((x) => ({
        lead: x.week, label: `vs ${opp(x)}`,
        note: x.whatIf.res !== x.real.res ? `was ${x.real.res}` : '',
        value: res(x.whatIf),
      })),
      total: { label: 'Record', value: recSaid(a) },
    });
    const winPop = card({
      title: teamName(t.teamId), sub: 'Wins',
      rows: [{ label: 'What if', value: recSaid(a) }, { label: 'Real', value: recSaid(b) },
        ...played.filter((x) => x.whatIf.res !== x.real.res).map((x) => ({ lead: x.week, label: `vs ${opp(x)}`, value: `${x.real.res} → ${x.whatIf.res}` }))],
      total: { label: 'Difference', value: signedWins(winD.get(t.teamId)) },
    });
    const avgPop = card({
      title: teamName(t.teamId), sub: 'Points a week',
      rows: played.map((x) => ({
        lead: x.week, label: `vs ${opp(x)}`,
        note: Math.abs(x.delta) > 1e-9 ? `real ${x.real.pts.toFixed(1)}` : '', value: x.whatIf.pts,
      })),
      total: { label: 'Avg', value: a.avg },
    });
    const changedWeeks = played.filter((x) => Math.abs(x.delta) > 1e-9);
    const sumD = played.reduce((acc, x) => acc + x.delta, 0);
    const swapPop = card({
      title: teamName(t.teamId), sub: 'What the swaps changed',
      rows: changedWeeks.length ? changedWeeks.map((x) => ({
        lead: x.week,
        // (A man who only moved between two of the team's own picks is neither in nor out.)
        label: nameIn(x.ins.filter((p) => p.start && !x.outs.some((o) => same(o.playerId, p.playerId)))) || 'Lineup',
        note: x.outs.some((p) => p.start && !x.ins.some((o) => same(o.playerId, p.playerId)))
          ? `for ${nameIn(x.outs.filter((p) => p.start && !x.ins.some((o) => same(o.playerId, p.playerId))))}` : '',
        html: signedValue(r1(x.delta)),
      })) : [{ label: 'No week changed', value: '' }],
      total: { label: `Over ${played.length} weeks`, html: signedValue(r1(sumD)) },
      foot: `Avg ${valueText(r1(b.avg))} → ${valueText(r1(a.avg))}`,
    });
    const paPop = card({
      title: teamName(t.teamId), sub: 'Points against',
      rows: played.map((x) => ({
        lead: x.week, label: opp(x),
        note: Math.abs(x.whatIf.opp - x.real.opp) > 1e-9 ? `real ${x.real.opp.toFixed(1)}` : '', value: x.whatIf.opp,
      })),
      total: { label: 'PA', value: a.pa },
    });
    const pfPop = card({
      title: teamName(t.teamId), sub: 'Points for',
      rows: [{ label: 'What if', value: a.pf }, { label: 'Real', value: b.pf }],
      total: { label: 'Difference', html: signedValue(r1(r1(a.pf) - r1(b.pf))) },
    });
    const poPop = card({
      title: teamName(t.teamId), sub: done ? 'Playoffs' : 'Playoff chance, our model',
      rows: [{ label: 'What if', value: poSaid(a.pPlayoffs) }, { label: 'Real', value: poSaid(b.pPlayoffs) }],
      foot: done ? 'Top of the final standings.' : `${WI_RUNS.toLocaleString('en-US')} simulated seasons each way.`,
    });
    const rankPop = card({
      title: teamName(t.teamId), sub: 'Standing',
      rows: [{ label: 'What if', value: `${ordinal(a.rank)} · ${recSaid(a)}` }, { label: 'Real', value: `${ordinal(b.rank)} · ${recSaid(b)}` }],
    });
    const week = (x) => (x ? `${x.pts.toFixed(1)} <span class="muted">wk ${esc(x.week)}</span>` : '—');
    const mine = same(t.teamId, review.teamId);
    return `<tr class="${mine ? 'wi-me' : ''}${s.changed.has(String(t.teamId)) ? ' wi-changed' : ''}">` +
      `<td class="name">${esc(teamName(t.teamId))}</td>` +
      `<td${recPop}>${recSaid(a)}</td>` +
      diffCell(winD.get(t.teamId), scales.win, signedWins(winD.get(t.teamId)), winPop) +
      `<td${avgPop}>${a.avg === null ? '—' : valueText(r1(a.avg))}</td>` +
      diffCell(avgD.get(t.teamId), scales.avg, avgD.get(t.teamId) === null ? '—' : signedValue(avgD.get(t.teamId)), swapPop) +
      `<td${pfPop}>${valueText(r1(a.pf))}</td>` +
      `<td${paPop}>${valueText(r1(a.pa))}</td>` +
      `<td>${week(a.best)}</td>` +
      `<td>${week(a.worst)}</td>` +
      `<td${rankPop}>${a.rank}</td>` +
      diffCell(rankD.get(t.teamId), scales.rank, signed(rankD.get(t.teamId))) +
      `<td${poPop}>${poSaid(a.pPlayoffs)}</td>` +
      // (A finished season: in or out, so a change says what it was.)
      diffCell(poD.get(t.teamId), scales.po, poD.get(t.teamId) === null ? '—'
        : done ? (poD.get(t.teamId) ? `was ${poSaid(b.pPlayoffs)}` : '0') : signed(poD.get(t.teamId))) +
      '</tr>';
  }).join('');

  $('wiKey').textContent = done
    ? 'Played weeks only. +/− is the what-if minus the real season.'
    : 'Played weeks only; Playoffs is our model’s chance. +/− is the what-if minus the real season.';
  const auctionless = s.simulated ? '' : ' (not enough of a schedule to play it out)';
  $('wiNote').innerHTML =
    '<p><strong>The board</strong>: at the pick you chose, its team takes the player; everyone drafted between the two picks moves one pick later. ' +
    'Swaps stack in the order you make them. Every player keeps their numbers.</p>' +
    '<p><strong>Rosters</strong>: each team’s real roster every week, with the player it drafted at a changed pick swapped for the what-if player — ' +
    'only in weeks it still had them, and only when the new player was on no other roster that week (or was leaving one through a swap).</p>' +
    '<p><strong>A played week</strong>: the real score, plus what the swap does to the lineup. ESPN’s projections pick the best lineup with and without the swap; ' +
    'the difference in what those two lineups actually scored is added. A team with no swap keeps its real scores, so its record only moves when an opponent’s score does. ' +
    'Injured reserve is left out.</p>' +
    '<p><strong>Record, Avg, PF, PA, Best, Worst</strong> count played weeks only. <strong>Rank</strong> is win percentage, then points for.</p>' +
    (done
      ? '<p><strong>Playoffs</strong>: In or Out by the final standings.</p>'
      : `<p><strong>Playoffs</strong> is our model, not ESPN’s: the site’s season simulation (${WI_RUNS.toLocaleString('en-US')} seasons, same seed both ways) ` +
        'plays each week still to come off the best lineup’s projection, with and without the swaps' + auctionless + '.</p>') +
    '<p><strong>+/−</strong> is the what-if minus the real season, each figure as printed. Green and red compare the teams.</p>';
}

/** A change in wins, signed: a tie is half a win. */
function signedWins(d) {
  if (d === null || d === undefined) return '—';
  const a = Math.abs(d);
  return `${d > 0 ? '+' : d < 0 ? '−' : ''}${Number.isInteger(a) ? a : a.toFixed(1)}`;
}

function wireWhatIf() {
  const board = $('draftBoard');
  // THE TAP that opens the list: a pick of the picked team. Caught before the
  // cell's own previews and its link, which the other teams' picks keep.
  const opener = (e) => {
    if (!wiAllowed()) return null;
    const td = e.target.closest && e.target.closest('td.dr-cell[data-ov]');
    return td && same(td.dataset.team, review.teamId) ? td : null;
  };
  const open = (td) => {
    const ov = Number(td.dataset.ov);
    // The what-if is made on the draft as drafted.
    if (!wiOn() && review.box !== 'drafted') {
      review.box = 'drafted';
      prefs.set('box', null);
      renderReview();
    }
    openPicker(ov);
  };
  board.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button > 0) return;
    const td = opener(e);
    if (!td) return;
    e.preventDefault();
    e.stopPropagation();
    open(td);
  }, true);
  board.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const td = opener(e);
    if (!td) return;
    e.preventDefault();
    e.stopPropagation();
    open(td);
  }, true);

  $('wiPos').addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[data-pos]');
    if (!b || !picker) return;
    e.stopPropagation();
    picker.pos = b.dataset.pos;
    hideCards();
    drawPicker();
  });
  $('wiList').addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button.wi-cand[data-pid]');
    if (!b) return;
    // (Before the list's preview: a tap here chooses him.)
    e.stopPropagation();
    hideCards();
    chooseMan(b.dataset.pid);
  });
  $('wiClose').addEventListener('click', (e) => { e.stopPropagation(); closePicker(); });
  $('wiUndo').addEventListener('click', () => setSwaps(review.whatIf.swaps.slice(0, -1)));
  $('wiReset').addEventListener('click', () => setSwaps([]));
  if (typeof popCard.wirePops === 'function') {
    // The list's previews: with a mouse only (a tap chooses).
    popCard.wirePops($('wiSheet'), { selector: 'button.wi-cand[data-pid]', card: (el) => (coarsePointer() ? null : candSpec(el.dataset.pid)) });
    popCard.wirePops($('whatIfPanel'));
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picker) closePicker(); });
  // A tap or click outside the list closes it.
  document.addEventListener('click', (e) => {
    if (!picker) return;
    const s = $('wiSheet');
    if (s && typeof s.contains === 'function' && s.contains(e.target)) return;
    closePicker();
  });
}

// ------------------------------------------------------------------- controls

/** "Our draft" or the draft room. Remembered when picked on the switch, so a refresh mid-draft stays in the room. */
function showView(view, remember = true) {
  const room = view === 'room';
  $('reviewView').classList.toggle('hidden', room);
  $('roomView').classList.toggle('hidden', !room);
  for (const b of $('viewToggle').querySelectorAll('button')) b.classList.toggle('on', b.dataset.view === (room ? 'room' : 'review'));
  if (remember) prefs.set('view', room ? 'room' : null);
  if (room) closePop();
}

function paintSource() {
  for (const b of $('sourceToggle').querySelectorAll('button')) b.classList.toggle('on', b.dataset.src === review.source);
}

// One load at a time: the connection bar can announce a league while the page
// is already reading one.
let reviewLoading = false;
// Whether the reader chose a source by hand this page load (the Decisions rule).
let sourcePicked = false;

async function selectSource(src) {
  if (reviewLoading) return;
  reviewLoading = true;
  try {
    if (await loadReview(src)) {
      review.source = src;
      prefs.set('source', src);
    }
  } finally {
    reviewLoading = false;
  }
  paintSource();
}

/** The remembered source, but never a blank page: a failed read keeps its reason over the sample. */
async function startReview() {
  if (prefs.get('source') === 'live' && savedConfig()) {
    reviewLoading = true;
    try {
      if (await loadReview('live')) { review.source = 'live'; return; }
      const why = $('sourceStatus').innerHTML;
      await loadReview('demo');
      review.source = 'demo';
      setStatus(`${why} Showing demo data instead.`, true);
    } finally {
      reviewLoading = false;
      paintSource();
    }
    return;
  }
  await loadReview('demo');
  review.source = 'demo';
  paintSource();
}

function initReview() {
  $('viewToggle').addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('button[data-view]');
    if (btn) showView(btn.dataset.view);
  });
  $('sourceToggle').addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('button[data-src]');
    if (!btn) return;
    sourcePicked = true;
    selectSource(btn.dataset.src);
  });
  $('teamSelect').addEventListener('change', (e) => pickTeam(e.target.value));
  $('compareToggle').addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('button[data-compare]');
    if (!btn || btn.dataset.compare === review.compare) return;
    review.compare = COMPARES.includes(btn.dataset.compare) ? btn.dataset.compare : 'now';
    prefs.set('compare', review.compare === 'now' ? null : review.compare);
    renderReview();
  });
  $('boxToggle').addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('button[data-box]');
    if (!btn || btn.dataset.box === boxOn()) return;
    // Own now and Perfect draft are the real draft's: they end a what-if.
    if (wiOn()) { review.whatIf.swaps = []; closePicker(); }
    review.box = ['own', 'perfect'].includes(btn.dataset.box) ? btn.dataset.box : 'drafted';
    prefs.set('box', review.box === 'drafted' ? null : review.box);
    // The totals, the men nobody drafted and the words follow the box (Tim,
    // 2026-10-22), so the board is drawn again; the men in it are the same, and
    // those the perfect draft moves slide to their picks (and back).
    const before = boardRects();
    renderReview();
    slide(before);
  });
  // What "perfect" maximises (Tim, 2026-11-29). Remembered; the board slides to the goal's own draft.
  $('goalToggle').addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('button[data-goal]');
    if (!btn || btn.dataset.goal === goalOn()) return;
    review.goal = draftReview.PERFECT_GOALS.includes(btn.dataset.goal) ? btn.dataset.goal : 'value';
    prefs.set('goal', review.goal === 'value' ? null : review.goal);
    const before = boardRects();
    renderReview();
    slide(before);
  });
  wireWhatIf();
  $('draftBoard').addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('button.dr-pick-team');
    if (!btn) return;
    // (This runs before the card's own click, which is on a container above.)
    headGo = same(btn.dataset.team, review.teamId);
    pickTeam(btn.dataset.team);
  });
  enableSort($('teamTable'), { defaultIndex: 4, defaultAsc: false });
  wirePop($('reviewView'));
  wireTips($('reviewView'));

  showView(prefs.get('view') === 'room' ? 'room' : 'review');
  paintSource();
  startReview();

  // The connection bar probes in the background, so a league arriving after the
  // page has booted is the normal case.
  let triedLive = false;
  onConnection((conn) => {
    if (!conn) return;
    if (triedLive || sourcePicked || review.source === 'live') return;
    triedLive = true;
    selectSource('live');
  });
}

initReview();
init();
