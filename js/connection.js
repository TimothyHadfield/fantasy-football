// The connection strip that appears on every page.
//
// Its whole job is to answer, at a glance, "is this showing my real league?" —
// because the failure mode that wasted the most time on this project was not
// knowing whether something was live data, demo data, or quietly broken.
//
// It mounts itself into <div id="connBar"></div> if the page has one, so a
// page opts in simply by including that div and this script.

import * as bridge from './bridge.js';
import * as cloud from './cloud.js';
import * as capture from './capture.js';
import * as snapshots from './snapshots.js';
import * as projHistory from './proj-history.js';
import * as leagues from './leagues.js';
import * as assumedTrade from './assumed-trade.js';
import { configure, fetchLeague, AuthError } from './espn.js';
import { parseLeagueId, NOT_A_LEAGUE } from './league-id.js';

const KEY = 'ff.connection';
// index.html and the data pages predate this bar and speak this key.
const LEGACY_KEY = 'ff.config';

// What this browser knows about the cloud: when it last published, and whether
// that worked. One small blob, unlike the archive's key-per-reading — there is
// one record per league here, not one per week, and losing it costs a wasted
// sync rather than a season of history.
const CLOUD_KEY = 'ff.cloud';

/**
 * How often the desktop republishes, unasked.
 *
 * NOT on every page load. A sync is fourteen ESPN requests and twenty-eight
 * Firestore writes, and Tim opens five or six pages in a sitting — doing it
 * each time would spend two hundred requests to publish the same numbers.
 * NOT never, either: the whole feature is that he does not have to remember.
 *
 * Six hours is chosen against the thing that actually decays. `cloud.js` calls
 * the waiver wire stale after a DAY, because its question is "who can I add"
 * and a day-old answer lists men claimed on Tuesday. So the interval has to be
 * comfortably under that, or a synced wire would be at the edge of stale the
 * moment it arrived. Six hours means a morning sitting and an evening sitting
 * each publish once, and flicking between six pages in between publishes none.
 *
 * The button ignores it. A person pressing Sync has a reason, and the reason is
 * usually that he is about to pick up his phone.
 */
const SYNC_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Reading the cloud needs exactly one document: the league index.
 *
 * `readDown` fetches a shape only when it is named, so a list that names none
 * of the three data shapes reads the index and stops — one read, the same
 * price as `cloudStatus`, and this one also hands back the team list the
 * picker below needs. The pages get the rest through `js/season.js`.
 */
const INDEX_ONLY = ['index'];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/**
 * Is the thing pointing at this page a finger?
 *
 * Exported because two very different things need it and neither may grow its
 * own copy: the analysis grids decide whether their hover card opens as a
 * tap-opened sheet, and this bar decides whether "install the extension" is
 * advice a reader can actually act on.
 *
 * `hover: none` is deliberately not a width test. A narrow desktop window has a
 * mouse and can install an extension; an iPad in landscape is wide and can do
 * neither. It is also the closest honest signal available — there is no feature
 * query for "this browser can run extensions", and neither iOS Safari nor
 * Chrome on Android can load an unpacked one — so every sentence built on it is
 * worded as the likelihood it is rather than as a certainty.
 *
 * Guarded because the test harness has no `matchMedia`, and the honest answer
 * without one is "assume a pointer".
 */
export function coarsePointer() {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(hover: none)').matches;
  } catch {
    return false;
  }
}

const state = {
  extension: false,
  leagueId: '',
  season: bridge.currentSeason(),
  league: null,      // { name, teams, ... } once probed
  teamId: null,
  checkedAt: null,
  error: '',
  busy: false,

  // --- the cloud ----------------------------------------------------------
  // Where `state.league` came from. 'espn' is live, through the bridge or a
  // direct fetch; 'cloud' is the copy the desktop published, which is what a
  // phone gets. The bar has to say which, every time, in words — a reader who
  // takes a week-old wire for today's has been actively misled, and that is
  // the same rule the time machine's banner exists for.
  source: 'espn',
  cloudUser: null,     // {uid, email, name} | null
  cloudKnown: false,   // has the auth listener answered at all yet?
  cloudAges: null,     // per-shape {syncedAt, ageMs, described, stale}
  cloudFinal: false,   // the copy is the season's last (js/cloud.js, "the season vault")
  syncing: false,
  syncLabel: '',
  lastSync: null,      // {at, ok, wrote, reason} for THIS league and season

  // --- the time machine ---------------------------------------------------
  // How this page load's attempt to take the week's reading went; null until
  // it has finished. See `maybeCapture()`.
  capture: null,
};

/**
 * Is the league in the bar an EARLIER season (opened from the main menu)?
 *
 * A finished season is read, never written about: nothing is sent to the
 * cloud (its copies are first-copy-wins and must never be minted from an old
 * season), no reading is taken, no "Week N not saved yet" is said, and the
 * account's saved league is left alone.
 *
 * Exported for the pages that have to say so themselves (Notifications): a
 * page asks about the saved league's season, which it can do before the bar
 * has finished its own round trip.
 */
export const pastSeason = (season = state.season) => Number(season) !== bridge.currentSeason();

/**
 * Keep the main menu's list (js/leagues.js) current with what the bar knows:
 * the league's name and size, this season, and the "You are" team for it.
 * Never demo. Never the page's problem.
 */
function noteLeague() {
  if (!state.league || !/^\d+$/.test(String(state.leagueId))) return;
  try {
    const teams = state.league.teams || [];
    const mine = state.teamId == null ? null : teams.find((t) => String(t.id) === String(state.teamId));
    leagues.add({
      leagueId: state.leagueId,
      name: state.league.name,
      teamCount: state.league.teamCount ?? teams.length,
      seasons: [state.season],
      season: state.season,
      team: mine ? { id: mine.id, name: mine.name } : undefined,
      source: state.source,
    });
  } catch { /* the list is the menu's; the bar carries on */ }
}

/**
 * Has the extension been given its chance to answer yet?
 *
 * The bridge announces itself asynchronously and `bridge.ping()` allows it
 * 400ms, so "no extension" is not a fact until that has come back. Anything
 * that chooses a data source before then would be choosing on a coin toss.
 */
let bridgeChecked = false;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (saved.leagueId) state.leagueId = String(saved.leagueId);
    if (saved.season) state.season = Number(saved.season);
    if (saved.teamId != null) state.teamId = saved.teamId;
    if (saved.league) state.league = saved.league;
    if (saved.checkedAt) state.checkedAt = saved.checkedAt;
    // Remembered because the first paint happens before anything is probed,
    // and a phone whose last connection was the synced copy must not be shown
    // a green "Connected" for the second it takes to find that out again.
    if (saved.source === 'cloud' || saved.source === 'espn') state.source = saved.source;
  } catch { /* storage unavailable; defaults are fine */ }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      leagueId: state.leagueId, season: state.season,
      teamId: state.teamId, league: state.league, checkedAt: state.checkedAt,
      source: state.source,
    }));
    // The pages read this second, older key, and index.html writes it. Keeping
    // both in step is what makes "Connected" in this bar actually mean the
    // Stats/Analysis/Schedule pages can go live — they silently could not
    // before, because the bar wrote one key and every page read the other.
    localStorage.setItem(LEGACY_KEY, JSON.stringify({
      leagueId: state.leagueId, season: state.season,
    }));
  } catch { /* nothing to do */ }
}

// ------------------------------------------------------- the sync record
//
// Kept per league and season, in ONE small key. It is not the truth about what
// is in the cloud — the cloud is — it is this browser's note of what IT last
// published, which is the only thing the throttle below needs and the only
// thing a desktop can show without spending a read to find out.

function syncRecords() {
  try {
    const all = JSON.parse(localStorage.getItem(CLOUD_KEY) || '{}');
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}

/**
 * WHOSE note it is. The owner's account — and a browser nobody is signed in
 * on — keeps the keys these notes have always had, so nothing already noted is
 * lost. Any other account gets keys of its own, with its uid in front: two
 * accounts on one browser each have a copy in the cloud, and one must not be
 * told its weeks were sent because the other's were.
 */
function syncKey(leagueId, season) {
  let account = '';
  try {
    if (typeof cloud.accountScope === 'function') account = cloud.accountScope(state.cloudUser) || '';
  } catch { /* the plain key */ }
  return `${account ? `${account}/` : ''}${leagueId}::${season}`;
}

function loadSyncRecord() {
  state.lastSync = syncRecords()[syncKey(state.leagueId, state.season)] || null;
}

function saveSyncRecord(rec) {
  state.lastSync = rec;
  try {
    const all = syncRecords();
    all[syncKey(state.leagueId, state.season)] = rec;
    localStorage.setItem(CLOUD_KEY, JSON.stringify(all));
  } catch { /* storage refused; the sync still happened */ }
}

// The Decisions review's weeks this browser has already sent, as cloud.js's
// own marks — a decided week never changes, so it is sent once. A key of its
// own: the sync record above keeps the shape it has always had.
const DECISIONS_SENT_KEY = 'ff.cloud.decisions';

function decisionsSent() {
  try {
    const all = JSON.parse(localStorage.getItem(DECISIONS_SENT_KEY) || '{}');
    const mine = all && all[syncKey(state.leagueId, state.season)];
    return mine && typeof mine === 'object' ? mine : null;
  } catch {
    return null;
  }
}

function saveDecisionsSent(marks) {
  try {
    const all = JSON.parse(localStorage.getItem(DECISIONS_SENT_KEY) || '{}') || {};
    all[syncKey(state.leagueId, state.season)] = marks;
    localStorage.setItem(DECISIONS_SENT_KEY, JSON.stringify(all));
  } catch { /* storage refused; the weeks are simply sent again next time */ }
}

/** What other modules need: the connected league, or null. */
export function currentConnection() {
  if (!state.league) return null;
  return {
    leagueId: state.leagueId,
    season: state.season,
    teamId: state.teamId,
    name: state.league.name,
    teams: state.league.teams || [],
  };
}

/**
 * The saved league, whether or not it has been probed yet this page load.
 *
 * A page asking "can I go live?" wants this rather than `currentConnection()`,
 * which only answers once the bar has finished its own round trip.
 */
export function savedConfig() {
  for (const key of [KEY, LEGACY_KEY]) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      if (saved.leagueId) {
        return {
          leagueId: String(saved.leagueId),
          season: Number(saved.season) || bridge.currentSeason(),
          teamId: saved.teamId ?? null,
        };
      }
    } catch { /* try the next key */ }
  }
  return null;
}

/**
 * Run `cb` with the live connection now (if there already is one) and again
 * whenever it changes, so a page can switch itself to real data without the
 * user clicking a second toggle.
 */
export function onConnection(cb) {
  document.addEventListener('ff:connection', (e) => cb(e.detail));
  const now = currentConnection();
  if (now) cb(now);
}

function ago(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/**
 * Identify the league WITHOUT the extension, by asking ESPN directly.
 *
 * This is the whole of what a public league needs, and until now nothing called
 * it: `connect()` went through `bridge.probe()` and only that, so with no
 * extension there was no way to connect at all — while `js/espn.js` has always
 * fallen back to a direct fetch for every actual data read. The transport layer
 * was ready and the bar in front of it was not, which meant a public league was
 * unreachable from any browser without the extension, phone or desktop.
 *
 * Returns the same `{ ok, data }` shape `bridge.probe()` does, deliberately, so
 * `connect()` below has one answer to handle rather than two.
 */
async function directProbe() {
  try {
    const raw = await fetchLeague(['mTeam', 'mSettings']);
    const teams = (raw.teams || []).map((t) => ({
      id: t.id,
      name: [t.location, t.nickname].filter(Boolean).join(' ').trim() || t.name || `Team ${t.id}`,
      abbrev: t.abbrev,
    }));
    return {
      ok: true,
      data: {
        leagueId: String(state.leagueId),
        season: Number(state.season),
        name: raw.settings?.name || `League ${state.leagueId}`,
        teamCount: raw.settings?.size ?? teams.length,
        currentWeek: raw.status?.currentMatchupPeriod ?? null,
        teams,
      },
    };
  } catch (err) {
    // espn.js's AuthError already carries the one useful sentence — the ESPN
    // setting that makes a league readable without any login — so it is passed
    // through rather than replaced with something shorter and less actionable.
    return { ok: false, error: err instanceof AuthError ? err.message : String(err.message || err) };
  }
}

/**
 * Identify the league from the copy the desktop published.
 *
 * This is what makes the phone work at all. It is not a fallback for a flaky
 * network: a private league CANNOT be read from a phone, ever — ESPN's cookies
 * are third-party from github.io and no extension can be installed there — so
 * on that device this is the only probe that can succeed.
 *
 * Returns the same `{ ok, data }` shape `bridge.probe()` and `directProbe()`
 * do, for the same reason they match each other: `connect()` has one answer to
 * handle rather than three.
 *
 * Every failure is quiet and returns `{ ok: false }` — not configured (the
 * normal case until `docs/firebase-setup.md` has been worked through), not
 * signed in, offline, nothing synced yet.
 */
async function cloudProbe() {
  if (!cloud.isConfigured()) return { ok: false, error: '' };
  try {
    const down = await cloud.readDown(state.leagueId, state.season, { shapes: INDEX_ONLY });
    if (!down || !down.ok || !down.found) {
      state.cloudAges = down ? down.ages : null;
      return { ok: false, error: '' };
    }
    state.cloudAges = down.ages;
    state.cloudFinal = Boolean(down.final);
    return {
      ok: true,
      data: {
        leagueId: String(state.leagueId),
        season: Number(state.season),
        name: down.leagueName || `League ${state.leagueId}`,
        teamCount: (down.teams || []).length,
        currentWeek: null,
        teams: (down.teams || []).map((t) => ({ id: t.id, name: t.name, abbrev: t.abbrev || '' })),
      },
    };
  } catch {
    // `readDown` is documented never to throw. Guarded anyway, because the one
    // thing this bar may never do is take the page down with it.
    return { ok: false, error: '' };
  }
}

// =========================================================================
// SYNC NOW REALLY READS AGAIN
// =========================================================================
//
// Tim, 2026-10-08: "I recently made a trade and the players officially
// switched, however, there are some parts of the cite that are clearly not
// caught up, even though the top bar says it's synced."
//
// The button used to check that the league still answered and nothing more:
// every week the pages had stored stayed as it was, for up to six hours each,
// and a page already showing the league ignored the press. Now, pressed while
// connected, it throws away everything that can still change (`season.js`
// `forgetOpen` — the open weeks; never a played week, a reading, the saved
// projections or anything in the cloud), asks every page on screen to load
// again (`ff:refresh`), and goes on saying "Syncing…" until those reads have
// landed.
//
// The same reload is asked for, quietly, when js/season.js notices a roster
// move by itself (`ff:rosters`) and when a page left open comes back into view
// with something out of date (`lookAgain`).

/** How long the bar waits for the pages' own reads before it stops saying "Syncing…". */
const REFRESH_WAIT_MS = 60 * 1000;

/** A page come back to is looked at again at most this often. */
const LOOK_EVERY_MS = 5 * 60 * 1000;
let lookedAt = Date.now();

let refreshing = null;

/**
 * Ask every page on screen to load its league again, and resolve when they
 * have. A page answers by handing its load to `detail.waitUntil(promise)`; one
 * that hands nothing back is not waited for. One at a time: a second ask while
 * the first is running joins it.
 */
function announceRefresh() {
  if (refreshing) return refreshing;
  const waits = [];
  const detail = {
    ...(currentConnection() || {}),
    waitUntil: (p) => { if (p && typeof p.then === 'function') waits.push(Promise.resolve(p).catch(() => {})); },
  };
  document.dispatchEvent(new CustomEvent('ff:refresh', { detail }));
  refreshing = (async () => {
    let timer = null;
    const cap = new Promise((resolve) => { timer = setTimeout(resolve, REFRESH_WAIT_MS); });
    try {
      await Promise.race([Promise.all(waits), cap]);
      // And the weeks those loads asked for after they returned.
      if (waits.length) {
        const season = await import('./season.js');
        if (typeof season.readsSettled === 'function') await Promise.race([season.readsSettled(REFRESH_WAIT_MS), cap]);
      }
    } catch { /* a page that will not reload is not the bar's problem */ }
    clearTimeout(timer);
    refreshing = null;
  })();
  return refreshing;
}

/** The Sync now button, pressed while a league is connected. */
async function resync() {
  if (state.busy) return;
  await connect({ again: true });
}

/** What the synced copy's dates are, as one string to compare. */
const syncStamp = (a) => (a ? [a.rosters, a.schedule, a.wire].map((x) => (x && x.syncedAt) || '').join('|') : '');

/**
 * A PAGE THAT WAS LEFT OPEN HAS COME BACK INTO VIEW — a tab returned to, or the
 * home-screen app on the phone, which never reloads. Is what it shows still
 * current? At most once in five minutes.
 *
 * On the synced copy: ONE read of the cloud's index, and a reload only if the
 * computer has synced since — no ESPN request, ever. On a live league:
 * js/season.js's own clocks (`recheck`), which cost one request at most.
 */
async function lookAgain() {
  if (!state.league || state.busy || state.syncing || refreshing) return;
  if (Date.now() - lookedAt < LOOK_EVERY_MS) return;
  lookedAt = Date.now();
  try {
    const season = await import('./season.js');
    if (state.source === 'cloud') {
      const ages = state.cloudAges;
      const res = await cloudProbe();
      if (!res.ok) { state.cloudAges = ages; return; }
      render();
      if (syncStamp(state.cloudAges) === syncStamp(ages)) return;
      if (typeof season.forgetCloud === 'function') season.forgetCloud();
      announceRefresh();
      return;
    }
    if (typeof season.recheck === 'function' && await season.recheck()) announceRefresh();
  } catch { /* the page stays as it was */ }
}

/**
 * @param {Object} [opts]
 * @param {boolean} [opts.again] the Sync now press on a connected league
 *   (`resync`): the pages are asked to load again, and the bar stays busy until
 *   they have.
 */
async function connect({ again = false } = {}) {
  if (!state.leagueId) {
    state.error = 'Enter your league ID.';
    render();
    return;
  }
  // A pasted ESPN address is read for its league. Anything else that is not an
  // ID is said to be that, rather than asked of ESPN: the refusal read as "this
  // league is private" for a league anyone can see (a new-user test).
  const leagueId = parseLeagueId(state.leagueId);
  if (!leagueId) {
    state.error = NOT_A_LEAGUE;
    render();
    return;
  }
  state.leagueId = leagueId;
  state.busy = true;
  state.error = '';
  render();

  configure({ leagueId: state.leagueId, season: state.season });
  loadSyncRecord();

  // THE ORDER HERE MUST MATCH `js/season.js`'s, and that is not a nicety: the
  // bar says where the numbers came from and the pages fetch them, so if the
  // two disagreed the bar would be labelling the wrong thing. Both prefer the
  // bridge whenever it is there, and both prefer the synced copy over a direct
  // ESPN read when it is not.
  //
  //   bridge  — live, and the only one of the three that reads a PRIVATE
  //             league. Always first when present.
  //   cloud   — the copy the desktop published. On a phone this is the only
  //             one that can work, so it is tried before ESPN is asked for
  //             something it will refuse.
  //   direct  — a public league over a plain fetch, exactly as before. What is
  //             left when there is no extension and nothing has been synced.
  let source = 'espn';
  let res;
  if (bridge.isAvailable()) {
    res = await bridge.probe({ leagueId: state.leagueId, season: state.season });
  } else {
    res = await cloudProbe();
    if (res.ok) source = 'cloud';
    else res = await directProbe();
  }

  // A Sync now is not finished until the pages have read again (below).
  if (!(again && res.ok)) state.busy = false;
  if (res.ok) {
    state.source = source;
    state.league = res.data;
    if (!again) state.checkedAt = Date.now();
    // If we only have one plausible team, do not make the user choose.
    if (state.teamId == null && res.data.teams?.length === 1) {
      state.teamId = res.data.teams[0].id;
    }
    save();
    noteLeague();
    rememberProfile();
  } else {
    state.source = 'espn';
    state.league = null;
    state.error = res.error || 'Could not read the league.';
  }
  render();
  document.dispatchEvent(new CustomEvent('ff:connection', { detail: currentConnection() }));

  if (again && res.ok) {
    // Only once the league has answered: a press with no connection must not
    // cost the weeks this browser is holding.
    try {
      // Imported here for the reason given in `syncNow()`: a harness may swap
      // js/season.js for a stub without this export.
      const season = await import('./season.js');
      if (typeof season.forgetOpen === 'function') season.forgetOpen();
    } catch { /* nothing held to forget */ }
    await announceRefresh();
    state.busy = false;
    state.checkedAt = Date.now();
    lookedAt = Date.now();
    save();
    render();
  }

  // Publishing is the desktop's job and it happens after the connection is
  // known good, never before: there is nothing to publish until we know the
  // league reads. So is taking the week's reading.
  if (res.ok && source === 'espn') {
    maybeAutoSync();
    maybeCapture();
    maybeAutoLineup();
  }
}

// =========================================================================
// AUTO-SET BEST LINEUP, FROM ANY PAGE (Tim, 2026-10-31)
// =========================================================================
//
// "fix all future ESPN lineups … automatically sets all my lineups on espn so
// that the players with the highest proj that week are in and playing". ESPN
// takes the CURRENT week only, so every page load on the laptop with the
// extension sets this week's — when the switch on Notifications is on. What
// is decided, and why, is js/auto-lineup.js; this only hands it the reads.

/** The week being played next: the first with a game not yet final (Home's and Notifications' rule). */
function weekBeingPlayed(schedule) {
  return (schedule.weeks || []).find((w) => (schedule.byWeek.get(w) || []).some((g) => !g.played)) ?? null;
}

/**
 * One run of the auto-set. Silent; never the page's problem. `force` skips
 * the two-minute spacing (the switch was just turned on).
 * @returns {Promise<Object|null>} js/auto-lineup.js `runAutoLineup`'s answer
 */
async function maybeAutoLineup({ force = false } = {}) {
  if (!bridge.isAvailable() || state.source !== 'espn') return null;
  if (pastSeason()) return null;
  if (!/^\d+$/.test(String(state.leagueId))) return null;
  let result = null;
  try {
    const [auto, prefs, forecast, projection, startSit, ap] = await Promise.all([
      import('./auto-lineup.js'), import('./prefs.js'), import('./forecast.js'),
      import('./projection.js'), import('./start-sit.js'), import('./autopilot.js'),
    ]);
    // What the Notifications switches ask for: Autopilot, and each decision's own.
    const want = ap.asked((key, fallback) => prefs.scope('notify').get(key, fallback));
    const viaWorker = await autopilotInWorker({ auto, ap, want, force });
    if (viaWorker !== undefined) {
      document.dispatchEvent(new CustomEvent('ff:autolineup', { detail: viaWorker }));
      return viaWorker;
    }
    // An extension before 0.6.0: the lineup alone, set from this page as before.
    let week = null;
    result = await auto.runAutoLineup({
      cfg: { leagueId: state.leagueId, season: state.season, teamId: state.teamId ?? null },
      on: want.ask.lineups,
      force,
      canWrite: () => bridge.canSetLineup(),
      setLineup: (req) => bridge.setLineup(req),
      store: {
        get: (k) => JSON.parse(localStorage.getItem(k) || 'null'),
        set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
      },
      readWeek: async () => {
        // Imported here for the reason given in `maybeCapture()`.
        const season = await import('./season.js');
        week = weekBeingPlayed(await season.fetchSchedule());
        if (week === null) return null;
        // ESPN's lineup as it is NOW (never the store's), with the real squads
        // (never a trade only assumed on the Trade page).
        const rosters = await season.fetchWeekRosters(week, { fresh: true, assumed: false });
        const teams = (rosters && rosters.teams) || [];
        const team = teams.find((t) => String(t.id) === String(state.teamId));
        const counts = projection.slotCountsFromLineups(teams);
        if (!team || !counts) return null;
        let byes = null;
        let kickoffs = null;
        try {
          if (typeof season.fetchByeWeeks === 'function') byes = await season.fetchByeWeeks();
          if (typeof season.fetchProKickoffs === 'function') kickoffs = await season.fetchProKickoffs();
        } catch { /* unknown: the roster's own evidence still locks who has played */ }
        const now = Date.now();
        const isLocked = (p) => {
          if (startSit.hasPlayed(p)) return true;
          const at = kickoffs && kickoffs[p.proTeamId] && kickoffs[p.proTeamId][week];
          return Number.isFinite(at) && at <= now;
        };
        return { week, players: team.players || [], slots: forecast.slotsFromCounts(counts), byes, isLocked };
      },
    });
    if (result && result.act === 'set') {
      // The store's copy of this week is now out of date: read it again, then
      // let every page on screen draw the new lineup.
      try {
        const season = await import('./season.js');
        if (week !== null) await season.fetchWeekRosters(week, { fresh: true, assumed: false });
      } catch { /* the pages read it themselves */ }
      announceRefresh();
    }
  } catch {
    result = null;
  }
  document.dispatchEvent(new CustomEvent('ff:autolineup', { detail: result }));
  return result;
}

/**
 * AUTOPILOT IN THE EXTENSION (0.6.0 and later; Tim, 2026-11-30). The worker
 * decides and writes — and runs from its own alarms with no tab open — so the
 * page only tells it what the switches ask for, asks for one run, and keeps
 * the answer for Notifications to draw (js/autopilot.js `keepView`; the
 * lineup's memory under the key it always had). The page names no player.
 *
 * @returns {Promise<Object|null|undefined>} the lineup's answer, as
 *   `runAutoLineup` gives it; null when nothing ran; undefined when this
 *   extension is too old to know (the caller then does what it always did)
 */
async function autopilotInWorker({ auto, ap, want, force }) {
  if (!ap.versionAtLeast(bridge.extensionVersion(), ap.MIN_VERSION)) return undefined;
  const teamId = Number(state.teamId);
  if (state.teamId === null || state.teamId === undefined || !Number.isInteger(teamId)) return null;
  const cfg = { leagueId: String(state.leagueId), season: Number(state.season), teamId };
  const memKey = auto.memoryKey(cfg.leagueId, cfg.season, teamId);
  const kept = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };

  const set = await bridge.autopilotSet({ ...cfg, ...want.ask, memory: kept(memKey) });
  if (!set.ok) return set.reason === 'old-extension' ? undefined : null;
  let view = set.data;
  let result = null;
  if (Object.values(want.ask).some(Boolean)) {
    const run = await bridge.autopilotRun({ force });
    if (run.ok) {
      view = run.data;
      result = run.data.result || null;
    }
  }

  const mine = ap.keepView(view, cfg);
  if (mine) {
    try {
      localStorage.setItem(ap.viewKey(cfg.leagueId, cfg.season, teamId), JSON.stringify(mine));
      if (view.memory && typeof view.memory === 'object') localStorage.setItem(memKey, JSON.stringify(view.memory));
    } catch { /* storage full or off: the next load asks again */ }
  }
  if (mine && ap.wrote(result)) {
    // The roster on ESPN changed: read this week again, then let every page draw it.
    try {
      const season = await import('./season.js');
      if (mine.week !== null) await season.fetchWeekRosters(mine.week, { fresh: true, assumed: false });
    } catch { /* the pages read it themselves */ }
    announceRefresh();
  }
  return (mine && result && result.lineup) || null;
}

/** A Notifications switch was just turned on or off: tell the extension and run now, not on the next page load. */
export function autoLineupNow() {
  return maybeAutoLineup({ force: true });
}

// =========================================================================
// THE WEEK'S READING, FROM ANY PAGE
// =========================================================================
//
// ESPN keeps no history of its own projections, so a week whose reading is not
// taken while it is live is lost for good — and until this existed, only the
// Schedule page took one. Tim mostly reads the site on his phone, which never
// can, and a desktop visit to any other page took nothing. Week 1 of 2026 was
// lost that way.
//
// So every page, on the computer with the extension, takes the reading if this
// week does not have one yet. `js/capture.js` builds it with the very functions
// the Schedule page uses, so it is the same record either way.

/**
 * Take this week's reading if it is due. Silent; the outcome is kept.
 *
 * Only with the bridge (live ESPN — never the synced copy, never demo) and
 * only for a real league. js/season.js is imported here rather than at the
 * top, for the same reason as in `syncNow()`: the test harnesses swap it for
 * stubs that lack some exports, and a static import of a missing one fails at
 * link time and takes the page with it. It shares in-flight requests, so a page
 * already reading the same weeks costs nothing extra.
 */
async function maybeCapture() {
  if (!bridge.isAvailable() || state.source !== 'espn') return;
  if (pastSeason()) return;   // an earlier season has no week to read
  if (!/^\d+$/.test(String(state.leagueId))) return;
  try {
    const season = await import('./season.js');
    state.capture = await capture.captureIfDue({
      leagueId: state.leagueId,
      season: state.season,
      bridgePresent: bridge.isAvailable(),
      teamId: state.teamId ?? null,
      fetchSchedule: season.fetchSchedule,
      // The REAL squads: a reading is kept, and never with a trade only assumed
      // on the Trade page in it (js/assumed-trade.js).
      fetchWeeksRosters: (weeks, opts) => season.fetchWeeksRosters(weeks, { ...(opts || {}), assumed: false }),
      // The Schedule page's floor read, so the bar's reading is floored the
      // same way (AUDIT §2.2). Absent in a stub: no floor, as on that page.
      fetchFloors: typeof season.fetchFloors === 'function' ? season.fetchFloors : null,
      cloudSource: typeof season.cloudSource === 'function' ? season.cloudSource : null,
    });
  } catch {
    state.capture = null;   // never the page's problem
  }
  render();
  // The Schedule page's status line listens, so a reading taken here shows
  // there without a reload.
  document.dispatchEvent(new CustomEvent('ff:capture', { detail: state.capture }));
}

/**
 * The loud chip: this week's reading has FAILED on this computer.
 *
 * Only where a reading could have been taken (bridge, live league), and only
 * for a real failure — a week that is simply not due yet, or already held,
 * says nothing. Until this page load's own attempt finishes it shows the last
 * recorded failure, provided that week is still missing.
 */
function captureChip() {
  const miss = captureMiss();
  if (!miss) return '';
  return `<a class="conn-chip is-stale" id="connCapture" href="schedule.html#timePanel">` +
    `${miss.week ? `Week ${miss.week}` : 'This week'} NOT recorded</a>`;
}

/** The failed reading the loud chip speaks of ({week}), or null. The strip's one line says it too. */
function captureMiss() {
  if (!bridge.isAvailable() || !state.league || state.source !== 'espn') return null;
  if (pastSeason()) return null;
  let week = null;
  const c = state.capture;
  if (c) {
    if (c.recorded || !c.code || ['no-bridge', 'no-league', 'no-fetchers', 'season-over'].includes(c.code)) return null;
    week = c.week ?? null;
  } else {
    const a = snapshots.lastAttempt(state.leagueId, state.season);
    if (!a || a.ok) return null;
    if (a.week && snapshots.get(state.leagueId, state.season, a.week)) return null;
    week = a.week ?? null;
  }
  return { week };
}

/**
 * The quiet chip: "Week 5 saved", or "Week 5 not saved yet".
 *
 * Tim, 2026-10-06: "can we make sure that we save it so that we don't lose it
 * after every week and it changes?" The chip above only ever spoke on a
 * failure, so a week that WAS kept looked the same as one nobody had tried.
 * `projHistory.savedStatus` owns the rule and the words; this only decides
 * which week to ask about, from what the bar already knows — it reads storage
 * and asks ESPN nothing.
 *
 * The week is the one this page load's capture filed under, when it has
 * finished. Before that (and on a browser without the extension, where the
 * Schedule page takes the reading) it is the later of the last attempt's week
 * and the week ESPN's probe named. No week, no chip. While the capture is
 * still running nothing is said about a week it may be about to save, and a
 * failed one is the loud chip's to report, not this one's.
 *
 * @returns {{text:string, title:string}|null}
 */
function savedView() {
  if (!state.league || typeof projHistory.savedStatus !== 'function') return null;
  if (pastSeason()) return null;   // nothing is saved for an earlier season, so nothing is said
  const id = { leagueId: state.leagueId, season: state.season };
  if (state.source === 'cloud') return projHistory.savedStatus({ ...id, synced: true });
  if (captureChip()) return null;

  const c = state.capture;
  if (c && c.code === 'season-over') return null;
  let week = c && Number.isFinite(c.week) ? c.week : null;
  if (week == null) {
    const a = snapshots.lastAttempt(state.leagueId, state.season);
    const known = [a && a.week, state.league.currentWeek].filter((w) => Number.isFinite(w) && w > 0);
    week = known.length ? Math.max(...known) : null;
  }
  return projHistory.savedStatus({ ...id, week, pending: bridge.isAvailable() && !c });
}

/**
 * In the bar whenever a live league is connected (the synced bar carries it in
 * its chip row, see `ages()`), hidden when it has nothing to say — so `refreshSaved()` can fill it in later without rebuilding the strip
 * (and the team picker somebody may have open) around it. A LINK to the
 * Schedule page's time panel, where the reading it speaks of is taken and kept
 * (docs/previews-plan.md, "Top bar"); its `title` is still the mouse's tooltip.
 */
function savedChip(v = savedView()) {
  return `<a class="conn-chip conn-saved" id="connSaved" href="schedule.html#timePanel"` +
    (v ? ` title="${esc(v.title)}">${esc(v.text)}` : ' hidden>') + '</a>';
}

/**
 * The league's name in the bar opens a small card: the season, the week ESPN
 * says it is, and when this was last read (or, on the phone's copy, sent).
 * Built when asked for, from what the bar already holds — it reads nothing.
 */
function leagueCard() {
  const lg = state.league;
  if (!lg) return null;
  const clock = (ts) => {
    const d = ts ? new Date(ts) : null;
    return d && Number.isFinite(d.getTime())
      ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
  };
  const week = Number.isFinite(lg.currentWeek) && lg.currentWeek > 0 ? lg.currentWeek : null;
  const sent = state.cloudAges && state.cloudAges.rosters && state.cloudAges.rosters.syncedAt;
  return {
    title: lg.name,
    rows: [
      { label: 'Season', value: String(lg.season || state.season) },
      ...(week ? [{ label: 'Current week', value: `Week ${week}` }] : []),
      state.source === 'cloud'
        ? { label: 'Copy sent', value: clock(sent) }
        : { label: 'Last read', note: ago(state.checkedAt), value: clock(state.checkedAt) },
    ],
  };
}
/** The name itself, as the element the card hangs off. No `title`: it has the card. */
const leagueNameHtml = (tag) =>
  `<${tag} class="conn-name" id="connName" tabindex="0">${esc(state.league.name)}</${tag}>`;

/**
 * js/pop.js imports this module (for `coarsePointer`), so it cannot be imported
 * at the top of this one; it is asked for once the bar is on the page. One
 * delegated listener on the bar, which outlives every redraw of what is in it.
 */
function wireLeagueCard() {
  import('./pop.js').then((pop) => {
    if (typeof pop.wirePops === 'function') pop.wirePops($('connBar'), { selector: '#connName', card: leagueCard });
  }).catch(() => { /* the bar works without its card */ });
}

/** A reading or a copy has just landed somewhere on this page: say so now. */
function refreshSaved() {
  const el = $('connSaved');
  const v = savedView();
  // The synced bar has no chip row to hold it until there is something in one.
  if (!el) {
    if (v && state.source === 'cloud') render();
    return;
  }
  el.textContent = v ? v.text : '';
  if (v) {
    el.removeAttribute('hidden');
    el.setAttribute('title', v.title);
  } else {
    el.setAttribute('hidden', '');
    el.removeAttribute('title');
  }
}

// =========================================================================
// PUBLISHING TO THE CLOUD
// =========================================================================
//
// Only ever from the machine with the bridge. That is not a policy, it is the
// only machine that can see a private league — so it is the only one with
// anything worth publishing.

/** The first season this site kept a copy of. An older one is only ever read. */
const FIRST_KEPT_SEASON = 2026;

/** An earlier season whose copy the button may still send again. */
const resendable = () => Number(state.season) >= FIRST_KEPT_SEASON && Number(state.season) < bridge.currentSeason();

/** Is this browser in a position to publish anything at all? `asked`: by the button. */
function canSync(asked = false) {
  return Boolean(
    cloud.isConfigured() &&
    state.cloudUser &&
    state.league &&
    state.source === 'espn' &&
    (!pastSeason() || (asked && resendable())) &&   // never an earlier season by itself
    /^\d+$/.test(String(state.leagueId))   // never demo; cloud.js refuses too
  );
}

/**
 * Publish, unless this browser already did recently.
 *
 * Silent in every direction: it is not asked for, so it must not interrupt,
 * and a failure leaves the page exactly as it was. What it leaves behind is a
 * record, which the bar shows, so a sync that has been failing all week is
 * visible rather than merely absent.
 */
function maybeAutoSync() {
  if (!canSync() || !bridge.isAvailable()) return;
  const last = state.lastSync;
  if (last && last.ok && (last.final || Date.now() - last.at < SYNC_EVERY_MS)) return;
  syncNow();
}

/**
 * Move the progress line WITHOUT rebuilding the bar.
 *
 * A sync reports about thirty times, and `render()` replaces the whole strip
 * each call — which would tear down and rebuild the team picker thirty times
 * while somebody may well have it open. Writing the one word that changed is
 * both cheaper and the only version that does not fight the reader.
 */
function setSyncLabel(text) {
  state.syncLabel = text;
  const note = $('connSyncNote');
  if (note) note.textContent = text;
  else render();
}

/**
 * @param {Object} [opts]
 * @param {boolean} [opts.force] the Sync button: send every Decisions week
 *   again, not only the ones this browser has not sent — pressing it is how a
 *   copy somebody emptied gets them back.
 */
async function syncNow({ force = false } = {}) {
  if (state.syncing || !canSync(force)) return;
  state.syncing = true;
  state.syncLabel = 'Reading the season…';
  render();

  try {
    // From January 7 the copy may be final, sent from here or from another
    // browser: then nothing is read from ESPN for a send that would not go.
    if (!force && typeof cloud.finalFrom === 'function' && Date.now() >= cloud.finalFrom(state.season)) {
      const up = await cloud.cloudStatus(state.leagueId, state.season);
      if (up && up.final) {
        saveSyncRecord({ at: Date.parse(up.final.at) || Date.now(), ok: true, wrote: 0, reason: '', final: true });
        state.syncing = false;
        state.syncLabel = '';
        render();
        return;
      }
    }

    // Imported here rather than at the top, and the guard below is why: the
    // test harnesses swap `js/season.js` for a stub that knows nothing about
    // the cloud, and a static named import of an export a stub does not have
    // fails at link time and takes the whole page with it. A dynamic import
    // fails to a missing function, which is something this can survive.
    const season = await import('./season.js');
    if (typeof season.buildCloudPayload !== 'function') {
      state.syncing = false;
      render();
      return;
    }

    const payload = await season.buildCloudPayload({
      onProgress: (done, total, label) => setSyncLabel(`${label} (${done} of ${total})…`),
    });

    setSyncLabel('Sending…');

    const res = await cloud.syncUp(state.leagueId, state.season, payload, {
      onProgress: (done, total) => setSyncLabel(done < total - 1 ? `Sending ${done} of ${total}…` : 'Checking…'),
      force,
      decisionsSent: force ? null : decisionsSent(),
      projhistSent: force ? null : projHistory.cloudNote(state.leagueId, state.season).sent,
    });
    if (res && res.ok && res.decisions && res.decisions.marks) saveDecisionsSent(res.decisions.marks);
    // The saved projections: note which weeks are up, and keep any week the
    // cloud had that this browser did not (js/proj-history.js). Never the
    // sync's problem.
    if (res && res.ok && res.projhist) {
      try {
        if (res.projhist.marks) projHistory.noteCloud(state.leagueId, state.season, { sent: res.projhist.marks });
        projHistory.keepCloud(state.leagueId, state.season, res.projhist.down);
      } catch { /* the weeks are simply looked at again next time */ }
    }

    saveSyncRecord({
      at: Date.now(),
      ok: Boolean(res && res.ok),
      wrote: (res && res.wrote) || 0,
      reason: (res && res.reason) || '',
      ...(res && res.final ? { final: true } : {}),
      ...(res && res.lacking ? { lacking: res.lacking } : {}),
    });
  } catch (err) {
    // Reading the season can throw — a week ESPN refuses, a dropped
    // connection. It is recorded and shown; it never reaches the page.
    saveSyncRecord({
      at: Date.now(),
      ok: false,
      wrote: 0,
      reason: (err && err.message) || 'Could not read the league to send it.',
    });
  }

  state.syncing = false;
  state.syncLabel = '';
  render();
}

/**
 * Sign in with Google.
 *
 * WIRED TO A CLICK AND NOTHING ELSE. `cloud.signIn` opens a POPUP, and a popup
 * a person did not ask for is blocked by every browser — iOS Safari most
 * strictly of all. The redirect flow that would not need a gesture is worse
 * still: it bounces through `<project>.firebaseapp.com` and then has to read a
 * cookie back on github.io, which is third-party, which is the very wall that
 * stops this site reading ESPN. So it cannot be automatic, and no amount of
 * wanting it to be changes that.
 */
async function signIn() {
  if (state.busy || state.syncing) return;
  state.error = '';
  const res = await cloud.signIn();
  if (res && res.ok) {
    state.cloudUser = res.user;
    state.cloudKnown = true;
    loadSyncRecord();   // this account's own note of what it has sent
    render();
    // Signing in is usually the last thing standing between a phone and its
    // league, so fill in the league from the account and connect straight away
    // rather than making him press a second button.
    onSignedIn();
  } else {
    state.error = (res && res.reason) || 'Sign-in did not complete.';
    render();
  }
}

async function signOutOfCloud() {
  await cloud.signOut();
  state.cloudUser = null;
  loadSyncRecord();
  render();
}

// ------------------------------------------------------------ what the bar says
//
// STALENESS IS NOT ONE NUMBER, and flattening it to one timestamp is the
// mistake this section exists to avoid. `cloud.js` calls the wire stale after a
// DAY and rosters after a WEEK, because they decay at wildly different rates:
// a four-day-old squad list answers the season-shaped questions the analysis
// and trade pages ask perfectly well, while a four-day-old wire lists men who
// were claimed on Tuesday, and its entire question is "who can I add".

/** One shape's age, as a chip. Loud when stale, quiet when it is not. */
function ageChip(label, info) {
  if (!info) return '';
  if (!info.syncedAt) return `<span class="conn-chip is-missing">${esc(label)} not synced</span>`;
  return `<span class="conn-chip${info.stale ? ' is-stale' : ''}">` +
    `${esc(label)} ${esc(info.described)}${info.stale ? ' &mdash; out of date' : ''}</span>`;
}

/**
 * The ages of what the PHONE is looking at.
 *
 * Squads and the schedule, because those are the two shapes `js/season.js`
 * actually substitutes — every page on the phone is drawing them.
 *
 * The wire appears here only when it is STALE, and that asymmetry is
 * deliberate. The Players page still reads ESPN's raw free-agent payload
 * directly rather than through `season.js`, so there is nothing yet on the
 * phone drawing a synced wire — a chip saying "wire 2 hours ago" would be
 * reassuring about a number nothing on screen is showing. A chip that only
 * ever appears to say something is OLD cannot mislead anyone into trusting it,
 * which is the failure the rule is about.
 */
function ages() {
  const a = state.cloudAges;
  const chips = a ? [
    ageChip('Squads', a.rosters),
    ageChip('Schedule', a.schedule),
    a.wire && a.wire.syncedAt && a.wire.stale ? ageChip('Waiver wire', a.wire) : '',
  ].filter(Boolean) : [];
  // The saved chip rides this row rather than taking a line of its own: on a
  // phone every other place in the synced bar is already a full line.
  const saved = savedView();
  if (!chips.length && !saved) return '';
  return `<span class="conn-chips">${chips.join('')}${savedChip(saved)}</span>`;
}

/**
 * The cloud's own controls, appended to whichever state the bar is in.
 *
 * Nothing at all when no Firebase project is configured, which is the normal
 * case and stays the normal case until Tim has worked through
 * `docs/firebase-setup.md`. The site must look exactly as it does today until
 * then — same rule as the committed archive's fetch.
 */
function cloudControls() {
  if (!cloud.isConfigured()) return '';

  if (!state.cloudUser) {
    // Nothing is said until the auth listener has answered once: a bar that
    // flashed "sign in" and then replaced it with his own address on every
    // load would be worse than a beat of silence.
    if (!state.cloudKnown) return '';
    const why = coarsePointer()
      ? 'to see the copy your computer sent'
      : 'to send this league to your phone';
    return `<button type="button" id="connSignIn" class="conn-btn conn-btn-ghost">Sign in with Google</button>` +
      `<span class="conn-note">Sign in ${why}.</span>`;
  }

  const who = esc(state.cloudUser.email || state.cloudUser.name || 'signed in');

  // No bridge means no private league to read, so there is nothing this
  // browser could publish that it did not get from the cloud in the first
  // place. It says who is signed in and stops.
  // Nor is an earlier season sent (see `pastSeason`), but for one this site
  // kept a copy of, by the button only.
  if (!bridge.isAvailable() || !state.league || (pastSeason() && !resendable())) {
    return `<span class="conn-note">Signed in as ${who}.</span>` +
      `<button type="button" id="connSignOut" class="conn-btn conn-btn-ghost">Sign out</button>`;
  }

  if (state.syncing) {
    return `<span class="conn-note" id="connSyncNote">${esc(state.syncLabel || 'Sending…')}</span>`;
  }

  const last = state.lastSync;
  let note;
  if (!last) note = pastSeason() ? '' : 'Not sent to your phone yet.';
  else if (last.ok && last.final) note = `Final ${Number(state.season)} copy sent to your phone ${ago(last.at)}.`;
  else if (last.ok) note = `Sent to your phone ${ago(last.at)} &middot; ${last.wrote} files.`;
  // A sync that has been failing all week has to be visible. Absence would
  // look identical to never having tried, and the phone would quietly go on
  // showing last month.
  else note = `<span class="conn-bad">Last send failed ${ago(last.at)}: ${esc(last.reason || 'unknown reason')}</span>`;

  // What did not load, by name: a copy with a hole in it says which.
  if (last && last.ok && Array.isArray(last.lacking) && last.lacking.length) {
    note += ` <span class="conn-bad">Did not load: ${esc(last.lacking.slice(0, 4).join(', '))}` +
      `${last.lacking.length > 4 ? ` and ${last.lacking.length - 4} more` : ''}. Send again to fill them in.</span>`;
  }

  return `<span class="conn-note">${note}</span>` +
    `<button type="button" id="connCloudSync" class="conn-btn conn-btn-ghost">Send to phone</button>`;
}

// ------------------------------------------------------ the league, per account
//
// Typed once, on any device. When a signed-in browser is connected, the league
// and team go to the account (`cloud.saveProfile`); a signed-in browser that
// has no league yet — his iPhone, or the home-screen app, which keeps storage
// of its own — takes them from the account and connects by itself.

const PROFILE_KEY = 'ff.profileSaved';

/** What this browser last wrote for this account, so a page load is not a write. */
function profileNote(uid) {
  try { return (JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}') || {})[uid] || ''; } catch { return ''; }
}
function setProfileNote(uid, value) {
  try {
    const all = JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}') || {};
    all[uid] = value;
    localStorage.setItem(PROFILE_KEY, JSON.stringify(all));
  } catch { /* storage refused; at worst the next load writes again */ }
}

/** Save the connected league and team to the signed-in account, if changed. */
async function rememberProfile() {
  if (!cloud.isConfigured() || !state.cloudUser || !state.league) return;
  if (!/^\d+$/.test(String(state.leagueId))) return;   // never demo
  if (pastSeason()) return;   // the account lands in a league's current season
  const uid = state.cloudUser.uid;
  const value = JSON.stringify({ leagueId: String(state.leagueId), season: state.season, teamId: state.teamId ?? null });
  if (profileNote(uid) === value) return;
  setProfileNote(uid, value);
  try {
    const res = await cloud.saveProfile({ leagueId: state.leagueId, season: state.season, teamId: state.teamId });
    if (!res || !res.ok) setProfileNote(uid, '');   // try again next time
  } catch {
    setProfileNote(uid, '');
  }
}

/**
 * Fill in the league (and team) from the signed-in account.
 *
 * Only ever FILLS GAPS: a league typed on this device is never replaced, and a
 * saved team is taken only when it belongs to the same league and none is
 * chosen here. Returns true when the league was filled in.
 */
async function adoptProfile() {
  if (!cloud.isConfigured() || !state.cloudUser) return false;
  if (state.leagueId && state.teamId != null) return false;
  let res;
  try { res = await cloud.loadProfile(); } catch { return false; }
  if (!res || !res.found || !res.profile) return false;
  const p = res.profile;
  let filled = false;
  // A league taken off the main menu is not walked back into by the account.
  if (!state.leagueId && !leagues.isRemoved(p.leagueId)) {
    state.leagueId = p.leagueId;
    if (p.season) state.season = p.season;
    filled = true;
  }
  // The team is the account's for ITS season: a league-season chosen on the
  // main menu keeps the team it was opened with.
  if (String(state.leagueId) === String(p.leagueId) && Number(p.season ?? state.season) === Number(state.season) &&
      state.teamId == null && p.teamId != null) {
    state.teamId = p.teamId;
  }
  // Note what the ACCOUNT holds, so `rememberProfile` writes only if this
  // device's choice differs from it.
  setProfileNote(state.cloudUser.uid, JSON.stringify({ leagueId: p.leagueId, season: p.season ?? state.season, teamId: p.teamId ?? null }));
  save();
  render();
  return filled;
}

/** A signed-in account has just become known: fill gaps, then connect or save. */
async function onSignedIn() {
  await adoptProfile();
  if (state.leagueId && (!state.league || state.source === 'cloud')) connect();
  else {
    rememberProfile();
    maybeAutoSync();
  }
}

// ---------------------------------------------------------------- the one line
//
// THE STRIP IS ONE LINE (2026-12-01, docs/redesign-plan.md; Tim: "Make sure
// everything is very clean ... wordinsss is removed or hidden"). A dot, the
// league's name and a word for the state it is in: on a phone that is 44px
// where the bar used to be 267px before a page had drawn anything. Everything
// the bar held is still here, under the line, with the ids and the behaviour
// it always had (the sentence, the league ID field, "You are", Sync now, the
// chips, sign-in); a tap on the line opens it and a second tap shuts it.
//
// Whether it is open is kept here, not in what `render()` builds: the bar is
// rebuilt on every change of state and must come back as the reader left it.
// It opens itself for one thing only, an error, which has to be read.
let stripOpen = false;

/**
 * A page that is reading a league the bar never connected to.
 *
 * The pages go live from the saved league id on their own (`savedConfig()`),
 * and the bar connects only when the bridge or a signed-in account is there —
 * so a public league, read directly, used to sit under a bar that said "Not
 * connected". The page's own badge is the witness: it turns to `live` when
 * the read has worked. Asks ESPN nothing.
 *
 * @returns {{leagueId:string, name:string}|null}
 */
function directLive() {
  if (state.league) return null;
  const badge = $('modeBadge');
  if (!badge || !/(^|\s)live(\s|$)/.test(badge.getAttribute('class') || '')) return null;
  const saved = savedConfig();
  if (!saved) return null;
  let name = '';
  try {
    name = (leagues.list().find((l) => String(l.leagueId) === saved.leagueId) || {}).name || '';
  } catch { /* the id will do */ }
  return { leagueId: saved.leagueId, name: name || `League ${saved.leagueId}` };
}

/** The line's two parts: the league (or that there is none) and its state. */
function lineView({ connected, synced, stale, direct }) {
  if (connected) {
    const name = state.league.name || `League ${state.leagueId}`;
    if (stale) return { name, state: 'Out of date', loud: true };
    if (synced) return { name, state: state.cloudFinal ? `Final ${Number(state.season)} copy` : 'Synced copy' };
    const miss = captureMiss();
    if (miss) return { name, state: `${miss.week ? `Week ${miss.week}` : 'This week'} not recorded`, loud: true };
    const bits = [state.busy ? 'Syncing…' : 'Live'];
    if (pastSeason()) bits.push(String(Number(state.season)));
    else if (state.teamId == null && (state.league.teams || []).length > 1) bits.push('pick your team');
    return { name, state: bits.join(' · ') };
  }
  if (state.busy) return { name: direct ? direct.name : 'Not connected', state: 'Connecting…' };
  if (direct) return { name: direct.name, state: 'Live' };
  if (state.extension) return { name: 'Not connected', state: 'Enter your league ID' };
  const badge = $('modeBadge');
  const demo = Boolean(badge && /(^|\s)demo(\s|$)/.test(badge.getAttribute('class') || ''));
  return { name: 'Not connected', state: demo ? 'Demo data' : '' };
}

/** Open or shut what is under the line, without rebuilding it. */
function showStrip(open) {
  stripOpen = Boolean(open);
  const el = $('connBar');
  const more = $('connMore');
  const toggle = $('connToggle');
  if (!el || !more || !toggle) return;
  if (stripOpen) more.removeAttribute('hidden'); else more.setAttribute('hidden', '');
  toggle.setAttribute('aria-expanded', String(stripOpen));
  el.classList.toggle('is-open', stripOpen);
}

/**
 * The page's badge turned to Live or back: the line follows (`directLive`).
 * Not while somebody is typing in the bar: a rebuild would take the field
 * from under them, and the next change of state repaints it anyway.
 */
function watchPageBadge() {
  const badge = $('modeBadge');
  const Observer = typeof window !== 'undefined' ? window.MutationObserver : null;
  if (!badge || typeof Observer !== 'function') return;
  let was = Boolean(directLive());
  try {
    new Observer(() => {
      const now = Boolean(directLive());
      if (now === was) return;
      was = now;
      const bar = $('connBar');
      const at = document.activeElement;
      if (bar && at && at !== document.body && bar.contains(at) && /^(INPUT|SELECT)$/.test(at.tagName)) return;
      render();
    }).observe(badge, { attributes: true, attributeFilter: ['class'] });
  } catch { /* no observer: the line is right at the next change of state */ }
}

function render() {
  const el = $('connBar');
  if (!el) return;

  const connected = Boolean(state.league);
  const synced = connected && state.source === 'cloud';
  const direct = connected ? null : directLive();
  // Stale synced squads turn the WHOLE bar, not a corner of it. Everything
  // below the bar is being drawn from those numbers, and a reader who skims
  // past a quiet note and takes nine-day-old projections for today's has been
  // actively misled — the same reason the time machine's archive banner is
  // loud on purpose.
  const stale = synced && Boolean(state.cloudAges && state.cloudAges.rosters && state.cloudAges.rosters.stale);
  const cls = stale
    ? 'conn stale'
    : connected || direct ? 'conn ok' : state.extension ? 'conn warn' : 'conn off';

  let body;
  if (synced) {
    const options = (state.league.teams || [])
      .map((t) => `<option value="${t.id}"${t.id === state.teamId ? ' selected' : ''}>${esc(t.name)}</option>`)
      .join('');
    // Said in words, every time, and said FIRST. "Connected" would be a lie of
    // exactly the kind this bar was built to stop: these numbers are a copy,
    // they are as old as the last time he opened the site on his computer, and
    // nothing on any page will say so if this does not.
    // On a computer the copy is only shown because the bridge did not answer
    // (turned off, or the browser switched it off with Developer mode), so the
    // sentence says that instead of talking about a phone (Tim, 2026-10-21:
    // "I'm on my computer so idk why it's talking about the iphone").
    const fixBridge = 'Turn on the Fantasy Football Bridge in this browser’s Extensions page ' +
      '(Developer mode on), then reload.';
    const lead = stale
      ? `<strong>Out of date.</strong> These numbers were sent from your computer ` +
        `${esc((state.cloudAges.rosters || {}).described || 'a long time ago')} and nothing on this page is current. ` +
        (coarsePointer() ? `Open the site on your computer to refresh them.` : `The bridge extension is not answering on your computer. ${fixBridge}`)
      : state.cloudFinal ? `<strong>Final ${Number(state.season)} copy</strong> of ${leagueNameHtml('span')}, sent from your computer. The season is over.`
      : `<strong>Synced copy</strong> of ${leagueNameHtml('span')}, sent from your computer. ` +
        (coarsePointer() ? `Not live &mdash; a phone cannot read a private league.` : `Not live &mdash; the bridge extension is not answering in this browser. ${fixBridge}`);
    body = `
      <span class="conn-main">${lead}</span>
      ${ages()}
      <label class="conn-team">You are
        <select id="connTeam">
          <option value="">choose your team…</option>
          ${options}
        </select>
      </label>
      ${cloudControls()}`;
  } else if (connected) {
    const options = (state.league.teams || [])
      .map((t) => `<option value="${t.id}"${t.id === state.teamId ? ' selected' : ''}>${esc(t.name)}</option>`)
      .join('');
    body = `
      <span class="conn-main">
        Connected to ${leagueNameHtml('strong')}${pastSeason() ? ` &middot; <strong class="conn-season">${Number(state.season)}</strong>` : ''}
        &middot; ${state.league.teams?.length || 0} teams
        &middot; checked ${ago(state.checkedAt)}
      </span>
      <label class="conn-team">You are
        <select id="connTeam">
          <option value="">choose your team…</option>
          ${options}
        </select>
      </label>
      <button type="button" id="connSync" class="conn-btn">${state.busy ? 'Syncing…' : 'Sync now'}</button>
      ${captureChip()}
      ${savedChip()}
      ${cloudControls()}`;
  } else if (direct) {
    // The page under the bar is reading this league already (`directLive`), so
    // the bar says so. Connect is still here: it is how "You are" gets a team.
    body = `
      <span class="conn-main"><strong>Live.</strong> This page is reading ${esc(direct.name)}. Connect to choose your team:</span>
      <input id="connLeague" class="conn-input" inputmode="numeric" placeholder="League ID"
             value="${esc(state.leagueId || direct.leagueId)}">
      <button type="button" id="connSync" class="conn-btn">${state.busy ? 'Connecting…' : 'Connect'}</button>
      ${cloudControls()}`;
  } else if (state.extension) {
    body = `
      <span class="conn-main">
        Bridge extension detected. Enter your league ID to connect.
      </span>
      <input id="connLeague" class="conn-input" inputmode="numeric" placeholder="League ID"
             value="${esc(state.leagueId)}">
      <button type="button" id="connSync" class="conn-btn">${state.busy ? 'Connecting…' : 'Connect'}</button>`;
  } else {
    // NO EXTENSION. This used to be a dead end: a sentence and no input, so
    // there was no way to connect at all — which quietly meant a PUBLIC league
    // was unreachable from any browser without the extension, even though
    // js/espn.js has always read one over a plain fetch. The field is here now,
    // and `connect()` probes ESPN directly when the bridge is absent.
    //
    // Two different sentences, because the advice really is different. On a
    // phone, "install the extension" is advice nobody can take: the bridge is
    // an unpacked Manifest V3 extension and neither iOS Safari nor Chrome on
    // Android can load one. Sending a reader to look for a button that does not
    // exist is how they conclude the site is broken, when in fact every page
    // works there — it is only a PRIVATE league that cannot be read, because
    // ESPN's cookies are third-party from github.io and a page cannot set the
    // Cookie header. That is a browser wall, not a layout problem.
    const phone = coarsePointer();
    // And the third thing that can be true, which is new: his computer may
    // already have published this league. That is the one route to a private
    // league on a phone, so it is worth a sentence — but only once we know he
    // is not signed in, and only where there is a project to sign in to.
    const cloudLine = cloud.isConfigured() && state.cloudKnown && !state.cloudUser
      ? ' If you have already opened the site on your computer, sign in below to read the copy it sent.'
      : '';
    // It goes BEFORE the sentence that ends in a colon: that one leads into the
    // field, and nothing may come between them.
    const advice = phone
      ? 'A phone cannot install the bridge extension, so a <strong>private</strong> league ' +
        `has to be read on your computer.${cloudLine} A public league works here &mdash; try your ID:`
      : `Showing demo data.${cloudLine} Install the Fantasy Football Bridge extension to read a ` +
        'private league, or enter the ID of a public one:';
    body = `
      <span class="conn-main"><strong>Not connected.</strong> ${advice}</span>
      <input id="connLeague" class="conn-input" inputmode="numeric" placeholder="League ID"
             value="${esc(state.leagueId)}">
      <button type="button" id="connSync" class="conn-btn">${state.busy ? 'Connecting…' : 'Connect'}</button>
      ${cloudControls()}`;
  }

  // The line, and everything the bar held under it (see "the one line" above).
  const line = lineView({ connected, synced, stale, direct });
  if (state.error) stripOpen = true;
  el.className = cls + (stripOpen ? ' is-open' : '');
  // A STALE COPY LEADS WITH THE WARNING: "Out of date", then the league. Every
  // other state names the league first. The sentence that says how old the
  // numbers are is one tap down, so the line itself must not open on a name
  // and mention the age in passing (test-cloud-wiring `page-stale`).
  const leagueHtml = `<span class="conn-league">${esc(line.name)}</span>`;
  const stateHtml = line.state ? `<span class="conn-state${line.loud ? ' is-loud' : ''}">${esc(line.state)}</span>` : '';
  el.innerHTML =
    `<button type="button" class="conn-line" id="connToggle" aria-expanded="${stripOpen}" aria-controls="connMore">` +
      `<span class="conn-dot"></span>` +
      // (the space is for a screen reader: the line's name read as two words runs)
      (stale ? `${stateHtml} ${leagueHtml}` : `${leagueHtml} ${stateHtml}`) +
      `<span class="conn-caret" aria-hidden="true"></span>` +
    `</button>` +
    `<div class="conn-more" id="connMore"${stripOpen ? '' : ' hidden'}>` +
      body + (state.error ? `<span class="conn-err">${esc(state.error)}</span>` : '') +
    `</div>`;

  $('connToggle').addEventListener('click', () => showStrip(!stripOpen));

  // The field's own value is the league when the bar has none of its own yet
  // (a page reading the saved league directly, `directLive`).
  const typed = () => {
    const field = $('connLeague');
    if (field && !state.leagueId && field.value.trim()) state.leagueId = field.value.trim();
  };

  // Connected already: the press means "read it again" (`resync`). Otherwise
  // it is the Connect button.
  const sync = $('connSync');
  if (sync) sync.addEventListener('click', () => { typed(); return state.league && !$('connLeague') ? resync() : connect(); });

  // A real click, and only a real click — see `signIn()` for why that is a
  // hard requirement rather than a preference.
  const signin = $('connSignIn');
  if (signin) signin.addEventListener('click', signIn);

  const signout = $('connSignOut');
  if (signout) signout.addEventListener('click', signOutOfCloud);

  // The button ignores the six-hour throttle: a person pressing it has a
  // reason, and the reason is usually that he is about to pick up his phone.
  const push = $('connCloudSync');
  if (push) push.addEventListener('click', () => syncNow({ force: true }));

  const input = $('connLeague');
  if (input) {
    input.addEventListener('input', (e) => { state.leagueId = e.target.value.trim(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { typed(); connect(); } });
  }

  const team = $('connTeam');
  if (team) {
    team.addEventListener('change', (e) => {
      state.teamId = e.target.value ? Number(e.target.value) : null;
      save();
      noteLeague();
      rememberProfile();
      // The line said "pick your team" until now. Its words only: a rebuild
      // would take the list from under the finger that is on it.
      const said = el.querySelector('.conn-state');
      const now = lineView({ connected, synced, stale, direct });
      if (said && now.state) {
        said.textContent = now.state;
        said.className = `conn-state${now.loud ? ' is-loud' : ''}`;
      }
      document.dispatchEvent(new CustomEvent('ff:connection', { detail: currentConnection() }));
    });
  }
}

/**
 * Start watching the signed-in Google account.
 *
 * Only when a project is configured, which today it is not — so until Tim has
 * worked through `docs/firebase-setup.md` this does nothing at all and the
 * Firebase SDK is never fetched. That matters: `firebase-firestore.js` alone is
 * 685 KB, and nobody on a phone should download it to look at a page that will
 * never sync.
 *
 * `onAuth` returns immediately and answers later, so the bar renders now and
 * gains its sign-in control a beat afterwards rather than waiting on a CDN.
 */
function watchCloudAuth() {
  if (!cloud.isConfigured()) return;
  cloud.onAuth((user) => {
    const was = state.cloudUser && state.cloudUser.uid;
    state.cloudUser = user || null;
    state.cloudKnown = true;
    // The note of what was sent is kept per account (`syncKey`).
    if ((user && user.uid) !== was) loadSyncRecord();
    render();
    if (!user || user.uid === was) return;
    // NEVER connect before the bridge question has been settled. A session
    // restored from a previous visit arrives within a few milliseconds, well
    // before the extension has had its 400ms to say hello — so acting on it
    // immediately would have a desktop WITH the extension probe ESPN directly,
    // or read the cloud, and then label itself as whichever answered first.
    // `init()` does the connecting once the ping is back; this callback only
    // has work to do when it arrives afterwards.
    if (!bridgeChecked) return;
    // A session restored from a previous visit arrives here, not through the
    // button. On a phone that is the moment the league becomes readable.
    onSignedIn();
  });
}

// ------------------------------------------------------------------ the bell
//
// Tim, 2026-10-11: "I want to make a notifications section …" and, asked where
// it lives, "Bell in the top bar": a bell with a count on every page; clicking
// it opens notifications.html (docs/notifications-plan.md).
//
// It is mounted HERE, into the page's own `header.site`, because this module is
// the one thing every section page already loads: one file, and the bell is in
// the same place on all of them. The main menu (leagues.html) does not load
// this module and has no bell.
//
// The bell itself is always there once the bar is. The COUNT is the lines that
// need doing (`now` + `soon`), and it is only ever asked for when there is a
// team to ask about: a connected league, a "You are" team, this season. It
// comes from `js/notify-load.js`, the one writer of the saved count, which is
// imported lazily and late — a page's own numbers come first — and whose
// absence or failure leaves a plain bell and nothing said.

const BELL_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
const BELL_NAME = 'Notifications';
const BELL_WAIT_MS = 1500;   // where the browser cannot say it is idle (Safari)

let bellLoader = null;   // the one import of the loader, kept
let bellTimer = null;
let bellTurn = 0;

function mountBell() {
  if ($('siteBell')) return;
  const wrap = document.querySelector('header.site .wrap');
  const brand = wrap && wrap.querySelector('.brand');
  if (!brand) return;
  const a = document.createElement('a');
  a.id = 'siteBell';
  a.className = 'site-bell';
  a.setAttribute('href', 'notifications.html');
  a.setAttribute('aria-label', BELL_NAME);
  try {
    if (/\/notifications\.html$/.test(window.location.pathname || '')) a.setAttribute('aria-current', 'page');
  } catch { /* no location: it is simply not marked */ }
  a.innerHTML = `${BELL_ICON}<span class="site-bell-count" id="siteBellCount" hidden></span>`;
  // After the brand and before the nav: on a phone that is the brand's own line.
  wrap.insertBefore(a, brand.nextSibling);
}

/** A whole number above zero is shown; zero and "not known" are both a plain bell. */
function showBellCount(n) {
  const a = $('siteBell');
  const out = $('siteBellCount');
  if (!a || !out) return;
  const has = Number.isFinite(n) && n > 0;
  out.textContent = has ? (n > 99 ? '99+' : String(n)) : '';
  if (has) out.removeAttribute('hidden'); else out.setAttribute('hidden', '');
  a.setAttribute('aria-label', has ? `${BELL_NAME}, ${n}` : BELL_NAME);
}

async function updateBell() {
  const turn = ++bellTurn;
  if (!$('siteBell')) return;
  // No league, no "You are" team, or an earlier season: nothing to count.
  if (!state.league || state.teamId == null || pastSeason()) { showBellCount(null); return; }
  try {
    if (!bellLoader) bellLoader = import('./notify-load.js').catch(() => null);
    const mod = await bellLoader;
    if (!mod || turn !== bellTurn) return;
    let c = mod.savedCount();
    if (!c || !c.fresh) {
      await mod.refresh();
      if (turn !== bellTurn) return;
      c = mod.savedCount();
    }
    // Pending moves (claims, your offers, a trade in review) count too (2026-10-22).
    showBellCount(c && c.fresh
      ? (Number(c.now) || 0) + (Number(c.pending) || 0) + (Number(c.soon) || 0) : null);
  } catch {
    if (turn === bellTurn) showBellCount(null);
  }
}

/** Ask for the count once the page has gone quiet; a second ask replaces the first. */
function scheduleBell() {
  if (!$('siteBell')) return;
  const run = () => { bellTimer = null; updateBell(); };
  const idle = typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function';
  if (bellTimer) (bellTimer.idle ? window.cancelIdleCallback : clearTimeout)(bellTimer.id);
  const id = idle ? window.requestIdleCallback(run, { timeout: 2 * BELL_WAIT_MS }) : setTimeout(run, BELL_WAIT_MS);
  // A test process must not be held open by a bell.
  if (!idle && id && typeof id.unref === 'function') id.unref();
  bellTimer = { idle, id };
}

// (The page links no longer scroll sideways - five tabs and a second row,
// css/app.css "THE SHELL" - so nothing here has to bring one into view.)

async function init() {
  if (!$('connBar')) return;
  load();
  loadSyncRecord();
  render();
  wireLeagueCard();
  watchCloudAuth();
  watchPageBadge();

  // The bell beside the page links, and its count whenever the league or the
  // "You are" team changes.
  mountBell();
  document.addEventListener('ff:connection', scheduleBell);
  scheduleBell();

  // A trade assumed on the Trade page changes this page's squads: one line
  // under the bar says so, with Stop (js/assumed-trade.js). Only while the
  // league is connected: a page still on demo data shows no traded squads.
  const assumeNotice = () => {
    if (currentConnection()) assumedTrade.mountNotice(document);
    else document.getElementById('assumeSite')?.remove();
  };
  document.addEventListener('ff:connection', assumeNotice);
  assumeNotice();

  bridge.onAvailability(({ available }) => {
    state.extension = available;
    render();
  });

  // Whichever page took the reading or kept the copy (js/snapshots.js
  // `announce`), the chip follows without a reload.
  document.addEventListener('ff:saved', refreshSaved);

  // js/season.js saw a roster move while a page was already showing the old
  // teams: the pages load again, as for a Sync now.
  document.addEventListener('ff:rosters', () => { if (state.league) announceRefresh(); });

  // A page left open is looked at again when it comes back into view.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') lookAgain();
  });
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pageshow', (e) => { if (e && e.persisted) lookAgain(); });
  }

  const { available } = await bridge.ping();
  state.extension = available;
  bridgeChecked = true;

  // Pick up a league ID entered in the extension's popup, so it only has to be
  // typed once.
  if (available && !state.leagueId) {
    const cfg = await bridge.getConfig();
    // (Not one taken off the main menu: Remove has to stick.)
    if (cfg.ok && cfg.data?.leagueId && !leagues.isRemoved(cfg.data.leagueId)) state.leagueId = String(cfg.data.leagueId);
  }
  render();

  // A signed-in account already knows the league, even on a device that has
  // never been told it.
  if (cloud.isConfigured() && state.cloudUser) await adoptProfile();

  // Reconnect automatically when we already know which league to ask for.
  //
  // The second half is the phone: with no extension there is nothing to wait
  // for, and a saved league plus a signed-in account is everything the cloud
  // probe needs. Without this he would have to press Connect on every page
  // load on the one device where connecting cannot fail for any other reason.
  //
  // And a league-season the main menu has just opened: its slot holds no name
  // and no teams, so the bar asks before it says anything about it.
  if (state.leagueId && (available || (cloud.isConfigured() && state.cloudUser) ||
      leagues.awaitingProbe(state.leagueId, state.season))) connect();
}

// The bar is decoration around the page's own data, so a failure probing the
// bridge must never escape as an unhandled rejection and take the page with
// it. Show the disconnected state and let the page carry on with demo data.
init().catch((err) => {
  state.extension = false;
  state.error = err && err.message ? err.message : 'Could not reach the bridge.';
  render();
});
