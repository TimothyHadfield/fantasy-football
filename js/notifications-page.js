// NOTIFICATIONS — the page (notifications.html).
//
// Tim, 2026-10-11: "a notifications section which basically helps the user with
// basic instrucitons or important issues or upcoming decisions … for the easy
// ones like the weekly lineup, make it so you just have to click a button to
// automatically change it for your team, or bring you to the specific player on
// the waivers, or the trade notification on the cite."
//
// ONE LIST, most urgent first, under three short headings; each line is a few
// words and ONE button, with the SUGGESTED ACTION on its own line underneath
// (Tim, 2026-10-11: "could you also show a suggested action underneath it. For
// example, "drop ____, add ___ for 1 week" or whatever") — `note.suggest`,
// absent when the engine has nothing to name.
// What the lines are is js/notify.js (pure) and where
// their numbers come from is js/notify-load.js; this file only draws them and
// works the lineup button.
//
// THE LINEUP BUTTON. With the bridge extension allowed to set a lineup
// (`bridge.canSetLineup()`, off by default in the extension's popup) the button
// changes it on ESPN in one click, then THE ROSTER IS READ AGAIN and the line
// goes only when ESPN shows the change. Everywhere else — a phone, the switch
// off, any failure — the button is a plain link to ESPN's own lineup screen.
//
// AUTO-SET BEST LINEUP (Tim, 2026-10-31: "fix all future ESPN lineups"). A
// switch in the panel (`ff.prefs` → `notify.autoLineup`, per league), off by
// default, working only where `bridge.canSetLineup()` says yes; elsewhere it is
// drawn disabled with a few words why. The setting itself happens on every page
// load (js/connection.js → js/auto-lineup.js); this page draws the switch and,
// at the top of "This week", what the auto-set last did this week.
//
// AUTOPILOT (Tim, 2026-11-30: "a setting that automatically makes obvious
// decisions"). One switch over four decisions, each with its own: the lineup
// (the switch above), a free-agent pickup, a drop of a player out for the
// season, an IR move. All off by default (`notify.autopilot`, `.autoLineup`,
// `.autoPickup`, `.autoDrop`, `.autoIr`; js/autopilot.js `asked`). The
// extension's worker does all of it, and each decision also needs its switch in
// the extension's popup — one that is off there is drawn greyed out here. What
// it did heads "This week", under the lineup's line.
// Since extension 0.7.0 a decision switched on here that the popup does not
// allow is PRACTISED (written down, nothing sent), so its switch works; and
// the History under the switches lists every move, practice rows marked.
//
// A line disappears when its cause does: no read mark. An offer of yours that
// ended (2026-10-22) has two buttons instead of one: Follow up (saved as a
// trade, opened in the Trade page's builder) and Dismiss; either is remembered.

import * as bridge from './bridge.js';
import { onConnection, savedConfig, autoLineupNow } from './connection.js';
import { load, forgetEnded } from './notify-load.js';
import { LEVELS } from './notify.js';
import { scope } from './prefs.js';
import { memoryKey, noteFor } from './auto-lineup.js';
import * as ap from './autopilot.js';
import { whenText } from './pending-view.js';
import { espnLineupHref } from './links.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The headings, in the list's order. */
const HEADINGS = { now: 'This week', pending: 'Pending', soon: 'Coming weeks', idea: 'Ideas' };

/** The one sentence of a state with no list. (The sample league says so in its badge.) */
const SENTENCES = {
  past: 'An earlier season: it is finished, so there is nothing to do.',
  over: 'This season is over, so there is nothing to do.',
  noteam: 'Choose your team under “You are” in the bar above.',
};

const view = {
  /** What js/notify-load.js last handed over. */
  state: null,
  /** May the extension set a lineup? Asked once; false until it says yes. */
  canWrite: false,
  /** The line whose lineup is being changed right now (its id), or null. */
  working: null,
  /** Lines whose change did not go through: they fall back to the link. */
  failed: new Set(),
  /** `leagueId|season|teamId` of the run on screen, so the bar's hello does not start a second one. */
  key: null,
  /** Lines dismissed or followed up on this visit (their ids). */
  gone: new Set(),
};

const outside = (href) => /^https?:/i.test(String(href || ''));

function buttonHtml(note) {
  const a = note.action || {};
  // An offer of yours that ended (2026-10-22): Follow up and Dismiss, one above the other.
  if (note.dismiss) {
    return `<span class="nt-acts">` +
      `<a class="nt-go" href="${esc(a.href || 'trade.html')}" data-follow="${esc(note.id)}">${esc(a.label || 'Follow up')}</a>` +
      `<button type="button" class="nt-go nt-dismiss" data-dismiss="${esc(note.id)}">Dismiss</button></span>`;
  }
  const lineup = a.lineup && view.canWrite && !view.failed.has(note.id) ? a.lineup : null;
  if (lineup) {
    const busy = view.working === note.id;
    return `<button type="button" class="nt-go primary" data-lineup="${esc(note.id)}"` +
      `${view.working ? ' disabled' : ''}>${busy ? 'Changing…' : esc(lineup.label || 'Change it')}</button>`;
  }
  if (!a.href) return '';
  const out = outside(a.href) ? ' target="_blank" rel="noopener"' : '';
  return `<a class="nt-go" href="${esc(a.href)}"${out}>${esc(a.label)}</a>`;
}

function rowHtml(note) {
  const failed = view.failed.has(note.id);
  return `<div class="nt-row nt-${esc(note.level)}" data-note="${esc(note.id)}" data-kind="${esc(note.kind)}">
    <span class="nt-title">${esc(note.title)}</span>
    <span class="nt-detail${failed ? ' nt-bad' : ''}">${esc(failed ? 'Could not change it' : note.detail)}</span>
    ${note.suggest ? `<span class="nt-suggest">${esc(note.suggest)}</span>` : ''}
    ${buttonHtml(note)}
  </div>`;
}

function draw() {
  const s = view.state;
  const badge = $('modeBadge');
  const say = $('ntSay');
  const list = $('ntList');
  if (!s) return;

  const live = !s.isDemo;
  badge.className = 'badge ' + (live ? 'live' : 'demo');
  badge.textContent = live ? 'Live' : 'Demo';

  const sentence = s.status === 'error'
    ? `${s.error || 'The league could not be read.'}`
    : SENTENCES[s.status] || '';
  say.textContent = sentence;
  say.hidden = !sentence;
  say.classList.toggle('nt-bad', s.status === 'error');

  const notes = s.notes || [];
  let html = '';
  // A list of your team's (live or the sample league) always shows Pending,
  // even empty, so it can be seen that it was checked (Tim, 2026-10-22: "also
  // in the notifications setting show pending trades aswell").
  const listed = s.status === 'live' || s.status === 'demo';
  // What autopilot did this week heads "This week": the lineup, then the rest.
  const auto = [autoNote(s), ...apNotes(s)].filter(Boolean);
  for (const level of LEVELS) {
    const mine = notes.filter((n) => n.level === level);
    if (level === 'now') mine.unshift(...auto);
    if (!mine.length && level === 'pending' && listed) {
      html += `<div class="nt-group" data-level="pending">${HEADINGS.pending}</div>` +
        '<div class="nt-row nt-wait nt-none" data-empty="pending">No pending trades or claims right now.</div>';
      continue;
    }
    if (!mine.length) continue;
    html += `<div class="nt-group" data-level="${level}">${HEADINGS[level]}</div>` + mine.map(rowHtml).join('');
  }
  // The coming weeks and the wire arrive after the first lines.
  if (s.pending) html += '<div class="nt-row nt-wait">Still checking…</div>';
  list.innerHTML = html;
  list.hidden = !html;
  list.setAttribute('data-state', s.pending ? 'pending' : 'done');
  drawHistory();
}

const keyOf = (c) => (c ? `${c.leagueId}|${c.season}|${c.teamId ?? ''}` : 'demo');

// ------------------------------------------------------- auto-set best lineup

const notifyPrefs = scope('notify');
/** What the switches ask for (js/autopilot.js `asked`): Autopilot, and each decision's own. */
const want = () => ap.asked((key, fallback) => notifyPrefs.get(key, fallback));
const autoOn = () => want().ask.lineups;

/** The switch of each decision. */
const SWITCH = { lineups: 'ntAutoLineup', pickups: 'ntAutoPickup', drops: 'ntAutoDrop', ir: 'ntAutoIr' };

/**
 * What is known of the extension. `can`: may it set a lineup (null until it
 * answers). `present`: is there one at all. `allow`: its popup's switch for
 * each decision — 0.6.0 and later; null from an older one. `practice`: is it
 * 0.7.0 or later. `view`: what it last answered about this league and team.
 */
const ext = { can: null, present: true, allow: null, practice: false, view: null, told: null };

/** What the extension's worker last told this browser about this league and team, or null. */
function keptView(c) {
  if (!c || c.teamId === null || c.teamId === undefined) return null;
  try {
    const v = JSON.parse(localStorage.getItem(ap.viewKey(c.leagueId, c.season, c.teamId)) || 'null');
    return v && v.v === 1 ? v : null;
  } catch { return null; }
}

/** Autopilot's other lines for the week on screen: pickups, drops, IR moves (your league only, while it is on). */
function apNotes(s) {
  if (!s || s.status !== 'live' || !s.league || s.week === null || s.week === undefined) return [];
  const ask = want().ask;
  if (!Object.values(ask).some(Boolean)) return [];
  const kept = keptView({ ...s.league, teamId: s.teamId });
  if (!kept) return [];
  // Who is waiting, stuck or looks out is today's news only: this week's, of a decision still on.
  const fresh = (list, on) => (on && kept.week === s.week ? list : []);
  const shown = {
    ...kept,
    waiting: fresh(kept.waiting, ask.pickups),
    looksOut: fresh(kept.looksOut, ask.drops),
    stuck: fresh(kept.stuck, ask.ir),
  };
  const href = espnLineupHref({ ...s.league, teamId: s.teamId, week: s.week });
  return ap.actionNotes(shown, { week: s.week, href, when: (ms) => whenText(ms) });
}

/** The auto-set's line for the week on screen (your league only, switch on), or null. */
function autoNote(s) {
  if (!s || s.status !== 'live' || !s.league || s.week === null || s.week === undefined) return null;
  if (!autoOn() || s.teamId === null || s.teamId === undefined) return null;
  let memory = null;
  try {
    memory = JSON.parse(localStorage.getItem(memoryKey(s.league.leagueId, s.league.season, s.teamId)) || 'null');
  } catch { memory = null; }
  const href = espnLineupHref({ ...s.league, teamId: s.teamId, week: s.week });
  return noteFor(memory, { week: s.week, href });
}

/**
 * The switch: what is saved, and whether it can work here. The few words say
 * why not — a phone (no extension), the extension's own lineup switch off, or
 * no league connected.
 */
function drawSwitch(can = ext.can, present = ext.present) {
  ext.can = can;
  ext.present = present;
  const master = $('ntAutopilot');
  const why = $('ntAutoWhy');
  const more = $('ntApWhy');
  if (!master || !why || !more) return;
  const w = want();
  const here = can !== null && present;
  const connected = Boolean(savedConfig());
  const allow = here ? ext.allow : null;

  // Which decisions can work here. An extension before 0.6.0 knows the lineup only.
  const able = {};
  for (const d of ap.DECISIONS) {
    able[d] = here && connected && (allow ? allow[d] === true || ext.practice : d === 'lineups' && can === true);
    const input = $(SWITCH[d]);
    if (!input) continue;
    input.checked = w.each[d];
    input.disabled = !able[d];
    // The decisions are shown only where an extension is: a phone keeps one row.
    if (input.closest) input.closest('label').hidden = !here;
  }
  master.checked = w.on;
  master.disabled = !Object.values(able).some(Boolean);

  let reason = '';
  let rest = '';
  if (can === null) reason = '';
  else if (!present) reason = 'Laptop with the extension only';
  else if (allow) {
    if (!connected) reason = 'Connect your league first';
    else if (ext.practice) rest = ap.DECISIONS.some((d) => allow[d] !== true) ? 'Practice until turned on in the extension' : '';
    else if (ap.DECISIONS.some((d) => !able[d])) rest = 'Greyed out: turn it on in the extension';
  } else {
    reason = can === true ? (!connected ? 'Connect your league first' : '') : 'Turn on the lineup switch in the extension';
    if (!reason) rest = 'Reload the extension in Chrome for the rest';
  }
  why.textContent = reason;
  why.hidden = !reason;
  more.textContent = rest;
  more.hidden = !rest;
  drawHistory();
}

/**
 * The History: shown only while an extension that keeps one answers, and once
 * there is something in it or something is asked for.
 */
function drawHistory() {
  const box = $('ntHistory');
  const list = $('ntHistoryList');
  if (!box || !list) return;
  const conn = savedConfig();
  const here = ext.can !== null && ext.present && ext.allow && ext.practice && conn;
  const kept = here ? ext.view : null;
  // This week's pickups, drops and IR moves are lines of "This week" while it draws them.
  const s = view.state;
  const printed = s && s.status === 'live' && Object.values(want().ask).some(Boolean) ? s.week : null;
  const rows = kept ? ap.historyRows(kept, { printedWeek: printed }) : [];
  box.hidden = !here || (!rows.length && !Object.values(want().ask).some(Boolean));
  list.innerHTML = rows.length
    ? rows.map((r) => {
      const got = r.points === null ? ''
        : r.points < 0 ? `<span class="nt-cost">Cost ${esc(Math.abs(r.points).toFixed(1))}</span>`
          : `<span class="nt-gain">Gained ${esc(r.points.toFixed(1))}</span>`;
      return `<div class="nt-hist-row"${r.practice ? ' data-practice' : ''}>` +
        `<span class="nt-hist-what" title="${esc(r.what)}">${esc(r.what)}</span>` +
        `<span class="nt-hist-got">${got}</span>` +
        `<span class="nt-hist-when">${r.practice ? 'Practice · ' : ''}Wk ${esc(r.week)} · ${esc(whenText(r.at))}</span></div>`;
    }).join('')
    : '<div class="nt-hist-row"><span class="nt-hist-what">Nothing yet</span></div>';
}

/** A switch moved: remember it, draw, and tell the extension now (not on the next page load). */
function switched() {
  drawSwitch();
  draw();
  autoLineupNow().catch(() => {});
}

for (const d of ap.DECISIONS) {
  $(SWITCH[d])?.addEventListener('change', (e) => {
    const on = e.target.checked === true;
    notifyPrefs.set(ap.PREF[d], on);
    // A decision turned on turns Autopilot back on with it.
    if (on && notifyPrefs.get('autopilot', null) === false) notifyPrefs.set('autopilot', true);
    switched();
  });
}

$('ntAutopilot')?.addEventListener('change', (e) => {
  notifyPrefs.set('autopilot', e.target.checked === true);
  switched();
});

// Autopilot ran (this page load, or a switch just moved): draw its lines, and
// the extension's switches as it just reported them.
document.addEventListener('ff:autolineup', () => {
  const kept = ext.allow ? keptView(savedConfig()) : null;
  if (kept) ext.view = kept;
  if (kept && kept.allow && ap.DECISIONS.every((d) => typeof kept.allow[d] === 'boolean')) ext.allow = kept.allow;
  drawSwitch();
  draw();
});

function show(state) {
  // A line dismissed or followed up while a run was still in the air stays gone.
  view.state = state && view.gone.size
    ? { ...state, notes: (state.notes || []).filter((n) => !view.gone.has(n.id)) }
    : state;
  draw();
}

function run({ fresh = false } = {}) {
  return load({ onUpdate: show, fresh }).then((state) => {
    show(state);
    return state;
  });
}

/** One click: change it on ESPN, read the roster again, and believe only that. */
async function changeLineup(id) {
  const s = view.state;
  const note = s && (s.notes || []).find((n) => n.id === id);
  const lineup = note && note.action && note.action.lineup;
  if (!lineup || !s.league || view.working) return;
  view.working = id;
  draw();
  let ok = false;
  try {
    const res = await bridge.setLineup({
      leagueId: s.league.leagueId, season: s.league.season,
      week: lineup.week, teamId: lineup.teamId, moves: lineup.moves,
    });
    ok = Boolean(res && res.ok);
  } catch {
    ok = false;
  }
  let after = null;
  if (ok) {
    try { after = await run({ fresh: true }); } catch { after = null; }
  }
  view.working = null;
  // Still listed after the re-read (or never sent): ESPN does not show the
  // change, so the line stays and its button becomes the link.
  const gone = after && after.status === 'live' && !(after.notes || []).some((n) => n.id === id);
  if (!gone) view.failed.add(id);
  draw();
}

/**
 * FOLLOW UP an offer of yours that ended: keep the deal as a saved trade on the
 * Trade page (`ff.prefs` → `trade.custom`, the entry its Save button writes),
 * then open it there in the builder (the link's with/get/send), and the line
 * goes for good. The same deal already saved is not saved twice.
 */
export function saveFollowUp(f) {
  if (!f || !Number.isFinite(f.a) || !Number.isFinite(f.b) || f.a === f.b) return false;
  const sendA = (f.sendA || []).map(String);
  const sendB = (f.sendB || []).map(String);
  if (!sendA.length && !sendB.length) return false;
  const p = scope('trade');
  const list = Array.isArray(p.get('custom', [])) ? p.get('custom', []).slice() : [];
  const key = (e) => `${e.a}|${e.b}|${[...(e.sendA || [])].map(String).sort()}|${[...(e.sendB || [])].map(String).sort()}`;
  const entry = { a: f.a, b: f.b, sendA, sendB };
  if (!list.some((e) => e && key(e) === key(entry))) {
    list.push(entry);
    p.set('custom', list);
  }
  return true;
}

function noteById(id) {
  const s = view.state;
  return s ? (s.notes || []).find((n) => n.id === id) || null : null;
}

/** Off the list on screen at once (it is remembered by `forgetEnded`). */
function dropNote(id) {
  view.gone.add(id);
  if (!view.state) return;
  view.state = { ...view.state, notes: (view.state.notes || []).filter((n) => n.id !== id) };
  draw();
}

$('ntList').addEventListener('click', (e) => {
  const at = (sel) => (e.target && e.target.closest ? e.target.closest(sel) : null);
  const btn = at('[data-lineup]');
  if (btn) { changeLineup(btn.getAttribute('data-lineup')); return; }
  const dismiss = at('[data-dismiss]');
  if (dismiss) {
    const note = noteById(dismiss.getAttribute('data-dismiss'));
    if (!note) return;
    dropNote(note.id);
    forgetEnded(note.dismiss).catch(() => {});
    return;
  }
  const follow = at('[data-follow]');
  if (follow) {
    const note = noteById(follow.getAttribute('data-follow'));
    if (!note) return;
    e.preventDefault();
    const href = follow.getAttribute('href') || 'trade.html';
    try { saveFollowUp(note.action && note.action.followUp); } catch { /* the link still opens it */ }
    dropNote(note.id);
    forgetEnded(note.dismiss).catch(() => false).then(() => { window.location.assign(href); });
  }
});

// The bar's league, your team, or the season changed: work it out again. What
// is saved is what the bar is about to announce, so its first hello repeats
// what the page already read, and starts nothing.
view.key = keyOf(savedConfig());
onConnection((conn) => {
  const key = keyOf(conn);
  if (key === view.key) return;
  view.key = key;
  view.failed.clear();
  ext.view = keptView(savedConfig()) ?? toldView();
  run();
});

// Sync now, or a roster move js/season.js noticed.
document.addEventListener('ff:refresh', (e) => {
  const job = run({ fresh: false });
  if (e.detail && typeof e.detail.waitUntil === 'function') e.detail.waitUntil(job);
});

/** What the extension said when this page opened, if it is about the league and team now connected. */
function toldView() {
  const c = savedConfig();
  return c && ext.told ? ap.keepView(ext.told, { ...c, teamId: c.teamId ?? null }) : null;
}

/**
 * Extension 0.6.0 and later: ask it, once, which decisions its popup allows,
 * then draw the switches. Its version rides its hello, which can land after
 * its first answer — so this is tried again when the hello does.
 */
let allowAsked = false;
async function learnAllow() {
  if (allowAsked || typeof bridge.autopilotState !== 'function') return;
  if (!ap.versionAtLeast(bridge.extensionVersion(), ap.MIN_VERSION)) return;
  allowAsked = true;
  try {
    const st = await bridge.autopilotState();
    if (st && st.ok && st.data && st.data.allow && typeof st.data.allow === 'object') {
      ext.allow = st.data.allow;
      ext.practice = ap.versionAtLeast(bridge.extensionVersion(), ap.PRACTICE_VERSION);
      ext.told = st.data;
      ext.view = toldView();
    }
  } catch { /* not known: drawn as an older extension */ }
  drawSwitch();
}
if (typeof bridge.onAvailability === 'function') bridge.onAvailability(() => { learnAllow().catch(() => {}); });

// May the extension set a lineup? Until it answers yes, every lineup button is
// the link to ESPN — which is also what a phone always shows.
drawSwitch(null);
if (typeof bridge.canSetLineup === 'function' && typeof bridge.setLineup === 'function') {
  Promise.resolve()
    .then(() => bridge.canSetLineup())
    .then(async (yes) => {
      // Why not: no extension at all (a phone), or its lineup switch is off.
      let present = yes === true;
      if (!present) {
        try { present = (await bridge.settled()) === true || bridge.isAvailable() === true; } catch { present = false; }
      }
      if (present) await learnAllow();
      drawSwitch(yes === true, present);
      if (yes !== true) return;
      view.canWrite = true;
      draw();
    })
    .catch(() => { drawSwitch(false, false); /* no: the links stay */ });
} else {
  drawSwitch(false, false);
}

run();
