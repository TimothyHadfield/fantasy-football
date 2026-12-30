// Wires the schedule page together: pick a data source, pick a week, and read
// the league four ways — your own season, the simulation, this week's matchups,
// every result, and a grid of who plays who.
//
// THERE IS NO STANDINGS PANEL, and that is deliberate (Tim, 2026-09-17): this
// site ADDS to ESPN and must not rebuild what ESPN's app already shows well, and
// a plain league table is ESPN's job. What the table carried that ESPN does not
// show — where you sit by this league's own rule, and how hard your run-in is —
// is two figures inside "My season" (`tablePlaces`, `remainingSos`). Every
// standings COMPUTATION anything else depends on is untouched: the bracket's
// seeding is forecast.js's, off `capture.standingsKey`, and the weekly reading
// in js/capture.js never read this page's table in the first place.
//
// The page is read from week 1 onwards, so most of what it shows is a game that
// has NOT been played. Every view here therefore has to say something useful
// about an unplayed matchup: a layout that only comes alive once the season is
// over is the mistake this file used to make, and it went unnoticed because the
// demo season it always booted into was complete by definition.

// A namespace import, not named ones: `cloudSource` is asked for only if the
// module has it, and the test harnesses swap this file for stubs that do not.
import * as season from './season.js';
import { generateDemoLeague } from './demo.js';
import * as espn from './espn.js';
import * as forecast from './forecast.js';
import * as capture from './capture.js';
// What one game is worth to the title and to last place: "My season"'s last
// two columns. See js/must-win.js.
import * as mustWin from './must-win.js';
// The games left as picks, and what this week is worth: the "Rest of season" box.
import * as race from './playoff-race.js';
import { histogram } from './charts.js';
import * as mv from './mini-viz.js';

/**
 * Where a number falls along a row of bars whose labels are the numbers `at`
 * (in order), in bars from the left edge: a bar's middle is i + 0.5, and a
 * number between two bars is that far between their middles. For the dashed
 * Avg line on a histogram. null when it is off the row.
 */
function barsAt(at, v) {
  if (!Number.isFinite(v) || !at.length) return null;
  if (at.length === 1) return at[0] === v ? 0.5 : null;
  for (let i = 0; i < at.length - 1; i++) {
    if (v >= at[i] && v <= at[i + 1]) return i + 0.5 + (v - at[i]) / (at[i + 1] - at[i]);
  }
  return null;
}
// The positional floor's one sentence, so this page states it in the words
// Analysis and Trade use (rule 7). See js/floor.js.
import { describeFloors } from './floor.js';
// THE ONE RED/GREEN SCALE (HANDOFF rule 14). Two panels on this page take it —
// the simulation's per-team table and the forecast's Win % column — and four
// more were looked at and refused. Every one of those decisions is argued where
// the table is built, because on this page "which direction is good" and "are
// these ten numbers even the same kind of thing" are genuinely hard questions
// and the answers are not guessable from the column headings.
import { heatScale, heatOf, heatMarkHtml, describeHeat } from './heat.js';
import { countWord } from './count-words.js';
import { enableSort, resort } from './sortable.js';
import { savedConfig, onConnection } from './connection.js';
import { scope } from './prefs.js';
import { readIntParam, teamHref, weekHref } from './links.js';
import { reveal } from './sections.js';
// THE STAT CARD (js/pop.js): what a number on this page is made of, and where a
// click on it goes. Every preview here is one of these — the page's own popover
// for Title ± / Last ± was folded into it on 2026-10-08.
import { statCard, clearPops, wirePops, hidePop } from './pop.js';
import * as snapshots from './snapshots.js';
import * as backup from './backup.js';
// A trade assumed on the Trade page reaches this page's squads through
// js/season.js; a reading of them is never kept (see `autoCapture`).
import { movesFor as assumedMovesFor } from './assumed-trade.js';

const $ = (id) => document.getElementById(id);
const prefs = scope('schedule');

/**
 * Run counts the simulation panel offers, and the seed it always uses.
 *
 * Measured on a 10-team, ~60-game season WITH the three-round playoff bracket
 * and the final placing on top (re-measured 2026-09-16 after the placing
 * landed, node 24, median of five warmed runs): 1,000 ≈ 6ms, 10,000 ≈ 53ms,
 * 50,000 ≈ 290ms, 100,000 ≈ 590ms. A COLD first run — which is what the first
 * click after a page load actually gets — is more like 700-900ms at 100,000,
 * and a phone is slower again. The bracket and the placing together cost about
 * a sixth on top of the same run count without them (100,000 is ~500ms with no
 * bracket at all): five knockout games and one sort of at most four teams,
 * against sixty league games. The default is still 10,000 — fast enough not to
 * be worth a spinner, and precise enough that the counting noise (see simNote)
 * is under a percentage point.
 *
 * 100,000 is offered because Tim asked for it for a summary elsewhere, and it
 * is well over a second of straight-line arithmetic — which is exactly why
 * runSimulation() hands off through rAF + setTimeout instead of running inline.
 *
 * The seed is fixed rather than random. Flicking to another team and back, or
 * reloading, must not quietly hand you different odds for the same season:
 * numbers that move on their own read as noise even when they are not.
 */
const SIM_RUNS = [1000, 10000, 50000, 100000];
const SIM_SEED = 20260901;
const SIM_RUN_CHOICE = (v) => (SIM_RUNS.includes(Number(v)) ? Number(v) : 10000);

/**
 * THE FLAT-COLUMN GUARD FOR A COLUMN OF PROBABILITIES, and it is not the
 * default.
 *
 * js/heat.js's `HEAT_MIN_SPREAD` is 0.05 and it is calibrated to one specific
 * thing: half of one printed tenth of a POINT. Every number it was written for
 * is printed as `12.3`, so a league whose whole spread is under 0.05 is a
 * column the reader cannot see a difference in, and colouring it would be
 * telling him that identical numbers differ.
 *
 * The percentages on this page are not points and are not printed to a tenth.
 * `pctText` prints a WHOLE per cent, and the values it is handed are
 * probabilities in 0..1 — so one printed digit is 0.01 here, and half of one is
 * **0.005**. That is the same rule as 0.05, restated in the units the column
 * actually uses, and it is a hundred times smaller because the numbers are a
 * hundred times smaller. Leaving 0.05 in place would have been the real
 * mistake: it would refuse to colour any column whose whole league span is
 * under five percentage points, which is most of a Bye % column in September
 * and all of a Title % column in a tight league — exactly the columns worth
 * reading.
 *
 * Passing 0 instead would turn the guard off and let a simulation's counting
 * noise (±0.5 points at 10,000 runs; see the note under the table) come out in
 * full colour, which is the same defect HEAT_MIN_SPREAD exists to stop.
 */
const PCT_MIN_SPREAD = 0.005;

/**
 * How many teams make the playoffs, for the season on screen.
 *
 * ESPN's own `scheduleSettings` on live data (probed 2026-09-16: league 1241838
 * says 6, 899513 says 4); forecast.js's fallback of six — Tim's pasted settings
 * — for demo and for a reading that carries no settings, and the panel says
 * which. The rule lives in js/capture.js because the Summary page asks the same
 * question and must get the same answer: it used to hardcode six.
 */
const playoffTeams = () => capture.playoffTeams(state.data);

/** Did ESPN tell us the field size, or are we assuming it? Drives the note. */
const playoffTeamsKnown = () => capture.playoffTeamsKnown(state.data);

const state = {
  source: prefs.get('source', 'demo'),
  data: null,               // normalised schedule (see normalizeSchedule)
  sourceSummary: '',        // what the load said, restored after the week read (restoreStatus)
  // THE POSITIONAL FLOOR: position -> the wire's best man there, one read,
  // used for every week. Null in demo and until the read lands, which forecasts
  // exactly as this page always did. Kept on state rather than passed around
  // because `buildProjection` is called from several places and every one of
  // them has to use the same floors as the Summary page. See js/floor.js.
  floors: null,
  floorWeek: null,
  week: 'all',              // 'all' or a week number — drives the three week panels
  weekPickedLive: false,    // picked on live data THIS visit; see restoreWeek()
  h2hView: prefs.get('h2h', null),              // null = decide from what's played
  myTeamId: null,           // highlights one row, when we know who you are
  // Whose season the forecast panel is about. null means "follow whoever I am",
  // so the panel tracks you until you deliberately look at someone else.
  forecastTeamId: prefs.get('forecastTeam', null),
  // How each of the two bar charts adds its bars up (docs/charts-plan.md B3,
  // B4). The same numbers either way: one bar per outcome, or the running
  // total — "at least 7 wins", "3rd or better" — which is the question a
  // reader usually has and otherwise answers by adding bars in their head.
  forecastView: prefs.get('forecastView', 'exact') === 'atleast' ? 'atleast' : 'exact',
  simView: prefs.get('simView', 'each') === 'better' ? 'better' : 'each',
  strength: null,          // Map teamId -> comparable strength, any scale
  strengthNote: '',         // how that strength was derived; shown, never implied
  strengthToken: 0,         // guards against a slow fetch landing after a reload
  projection: null,         // per-week optimal-lineup points; see buildProjection
  // How many times to play the season out. See SIM_RUNS for why the choice is
  // offered at all rather than fixed.
  runs: SIM_RUN_CHOICE(prefs.get('runs', 10000)),
  sim: null,                // {key, result} — see simInputs() for what invalidates it
  simToken: 0,              // guards against a slow run landing after the data changed
  // Title ± / Last ± for the forecast team: {key, cells: Map(week -> swing)}.
  // See swingKey() for what throws it away.
  swing: null,
  swingToken: 0,            // stops a superseded fill; see runSwings()
  // "Rest of season": the picks (never saved), the week its games are shown
  // for, and the two runs it reads. See renderRace().
  race: { league: null, picks: {}, week: null, base: null, picked: null, token: 0 },

  // The time machine. `replay` is null when the page is showing now, and the
  // snapshot being replayed otherwise. It is deliberately the whole snapshot
  // rather than just a week number: forecastAsOf() reads the week off it, and
  // the banner needs to say when the reading was taken.
  replay: null,
  // The live season, put aside while an archived one is on screen, so coming
  // back costs no request. See leaveReplay().
  live: null,
  // Which weeks the committed archive already holds. Anything in the browser
  // and NOT in here has never been backed up anywhere.
  committedWeeks: new Set(),
  snapMsg: '',              // the last thing the archive controls did, in words
  snapErr: false,

  // week -> teamId -> what each squad's STARTED lineup was projected to score,
  // for the weeks already decided. What the scoring spread is measured from;
  // see capture.leagueSpread.
  started: null,
  // week -> teams, for the weeks the projection was built from: what the
  // reading's player rows are taken from (`capture.playersFrom`, AUDIT §2.3).
  rosterWeeks: null,
  // True when the live data on screen is the synced cloud copy rather than
  // ESPN. A reading is never taken from it.
  synced: false,
  // Why the live load failed, when it did — for the time machine's status line.
  loadError: '',
  // How many of the roster weeks ESPN refused, in words, when that is why
  // there is no projection.
  rosterGap: '',
};

// ------------------------------------------------------------------ formatting

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

const fmt = (n, digits = 1) =>
  n === null || n === undefined || Number.isNaN(n) ? '—' : Number(n).toFixed(digits);

const round1 = (n) => Math.round(n * 10) / 10;

const dash = '<span class="muted">—</span>';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The stats page writes records with an en dash; this page used a hyphen. One
// league, one way of writing 8–5.
const EN = '–';
const recordText = (r) => (r.t ? `${r.w}${EN}${r.l}${EN}${r.t}` : `${r.w}${EN}${r.l}`);

/** Margin with its sign kept: which way it went is the whole point. */
// Rounded first, then signed — the rule js/standings-table.js `signed` follows:
// a value that rounds to zero is zero, so no "-0.0" and no "+0.0".
export const signed = (n) => {  // exported for tests/fc-test.mjs
  if (n === null || n === undefined || Number.isNaN(n)) return fmt(n);
  const r = Number(Number(n).toFixed(1)) + 0;   // + 0: a rounded −0 is 0
  return r > 0 ? `+${fmt(r)}` : fmt(r);
};

/**
 * A probability as a whole percent.
 *
 * One decimal place on a forecast this soft is false precision — a 50% game is
 * a coin flip, not 50.3% — but rounding alone would print a live game as a
 * certainty, so the two ends are named rather than rounded away.
 */
function pctText(p) {
  if (!Number.isFinite(p)) return '—';
  const v = Math.min(100, Math.max(0, p * 100));
  if (v > 0 && v < 0.5) return '&lt;1%';
  if (v < 100 && v >= 99.5) return '&gt;99%';
  return `${Math.round(v)}%`;
}

/** First word of a team name, trimmed, for the head-to-head column headers. */
function shortName(name) {
  const full = String(name).trim();
  const first = full.split(/\s+/)[0];
  const s = first.length >= 3 ? first : full;
  return s.length > 11 ? s.slice(0, 10) + '…' : s;
}

/**
 * The column headers for a list of team names. Two teams whose short names
 * come out the same ("Andrew L" and "Andrew Worachek" were both "Andrew") get
 * their last initial: "Andrew L", "Andrew W". Every other name is untouched,
 * and a pair an initial still cannot tell apart is written out in full.
 * Exported for tests/fc-test.mjs.
 */
export function shortNames(names) {
  const short = names.map(shortName);
  const clash = (list, s) => list.filter((x) => x === s).length > 1;
  const initialled = names.map((name, i) => {
    if (!clash(short, short[i])) return short[i];
    const words = String(name).trim().split(/\s+/);
    return words.length > 1 ? `${short[i]} ${words[words.length - 1][0].toUpperCase()}` : short[i];
  });
  return initialled.map((s, i) => (clash(initialled, s) ? String(names[i]).trim() : s));
}

// ----------------------------------------------------------------- game state

// final | live | upcoming, and who won — decided from the scores rather than
// trusted from the source. Shared with the connection bar's reading and the
// Summary page (js/capture.js), so a game cannot be final on one and live on
// another.
const { gameState, winnerOf } = capture;

/** Home points minus away points. Positive means the home team won. */
function marginOf(g) {
  if (typeof g.homeScore === 'number' && typeof g.awayScore === 'number') {
    return round1(g.homeScore - g.awayScore);
  }
  return null;
}

const finalGames = (games = state.data.games) => games.filter((g) => gameState(g) === 'final');

/** The games the week picker is currently pointing at. */
function weekGames() {
  const d = state.data;
  return state.week === 'all' ? d.games : d.byWeek.get(Number(state.week)) || [];
}

// -------------------------------------------------------------------- loading

/**
 * demo-rosters.js is being written alongside this page, so it may not exist.
 * Import it dynamically: if it's there we use its generateDemoSchedule(), and
 * if it isn't we derive the same shape from the demo league in demo.js. Either
 * way the page loads.
 */
async function demoSchedule() {
  try {
    const mod = await import('./demo-rosters.js');
    if (typeof mod.generateDemoSchedule === 'function') return mod.generateDemoSchedule();
  } catch {
    // Module missing or failed to parse — fall through to the local builder.
  }
  return scheduleFromDemoLeague(generateDemoLeague());
}

/** Turn demo.js's league (games with homeActual/awayActual) into schedule shape. */
function scheduleFromDemoLeague(league) {
  const nameById = new Map(league.teams.map((t) => [t.id, t.name]));

  const games = league.games.map((g) => {
    const home = g.homeActual;
    const away = g.awayActual;
    const played = typeof home === 'number' && typeof away === 'number';
    return {
      week: g.week,
      homeId: g.homeId,
      homeName: nameById.get(g.homeId) || `Team ${g.homeId}`,
      homeScore: played ? round1(home) : null,
      homeProjected: g.homeProjected ?? null,
      awayId: g.awayId,
      awayName: nameById.get(g.awayId) || `Team ${g.awayId}`,
      awayScore: played ? round1(away) : null,
      awayProjected: g.awayProjected ?? null,
      played,
      margin: played ? round1(home - away) : null,
      winner: played ? (home > away ? 'home' : away > home ? 'away' : 'tie') : null,
    };
  });

  return {
    leagueName: league.name,
    teams: league.teams.map((t) => ({ id: t.id, name: t.name })),
    games,
    isDemo: true,
  };
}

/**
 * demo.js scores every game with a projection as well as an actual, and both
 * schedule builders copy only the actuals across. The projection is the only
 * thing an unplayed demo game can show, so put it back by joining on week plus
 * home team — same seed, same fixtures, so the join is exact. A miss just
 * leaves the game without a projection rather than inventing one.
 */
function withDemoProjections(data) {
  const source = new Map();
  for (const g of generateDemoLeague().games) source.set(`${g.week}:${g.homeId}`, g);

  for (const g of data.games) {
    if (typeof g.homeProjected === 'number') continue;
    const src = source.get(`${g.week}:${g.homeId}`);
    if (!src || src.awayId !== g.awayId) continue;
    g.homeProjected = src.homeProjected;
    g.awayProjected = src.awayProjected;
  }
  return data;
}

/**
 * Fill in anything a source left out and guarantee byWeek is a real Map. It
 * lives in js/capture.js because the connection bar's reading must normalise a
 * schedule exactly as this page does — including carrying the league's own
 * playoff settings through, which this page once dropped.
 */
const normalizeSchedule = capture.normalizeSchedule;

/**
 * Is the live data the synced cloud copy? Asked of js/season.js, which is the
 * one place that knows; a stub without `cloudSource` is taken as "no".
 */
async function syncedCopy() {
  if (typeof season.cloudSource !== 'function') return false;
  try {
    return Boolean(await season.cloudSource());
  } catch {
    return false;
  }
}

// ONE LOAD AT A TIME: each load takes a ticket, and a load whose ticket is no
// longer the latest draws nothing. Demo pressed while the live schedule is in
// the air used to be drawn over by the late live reply, under a toggle saying
// Demo (sweep 2026-10-16 #2).
let loadTicket = 0;

async function loadDemo() {
  const ticket = ++loadTicket;
  setStatus('Generated sample data — not your real league.');
  state.myTeamId = null;
  state.synced = false;
  state.loadError = '';
  const raw = await demoSchedule();
  if (ticket !== loadTicket) return;
  adopt(withDemoProjections(normalizeSchedule(raw, { isDemo: true })));
}

async function loadLive() {
  const ticket = ++loadTicket;
  const stale = () => ticket !== loadTicket || state.source !== 'live';
  // savedConfig() reads whichever key the connection bar or the Connection page
  // wrote; this page used to read one of them directly and silently never
  // found a league saved by the other.
  const saved = savedConfig();
  if (!saved) {
    state.loadError = 'no league is connected.';
    setStatus('No league connected yet. Connect one in the bar above, or on the Connection page.', true);
    renderArchive();
    return;
  }
  state.loadError = '';

  espn.configure({ leagueId: saved.leagueId, season: saved.season });
  state.myTeamId = saved.teamId ?? null;
  setStatus('Loading your schedule from ESPN…');

  // Pull the committed archive down before anything else. This is what makes a
  // cleared browser recoverable rather than merely regrettable: the history
  // lives in the repo, and opening the page in a browser that has never seen
  // this league restores it. Awaited, so the picker is complete the first time
  // it is drawn rather than gaining rows a moment later. It is one request,
  // every failure is silent, and demo never asks — there is nothing committed
  // for a league that does not exist.
  try {
    const pulled = await snapshots.fetchRemote(saved.leagueId, saved.season);
    if (stale()) return;
    // Which weeks are safely in the repo, so the panel can say which are still
    // only in this browser. An empty set is the honest answer when the fetch
    // found nothing — including when it failed — and the panel then treats
    // every reading as un-backed-up, which is exactly what it is.
    state.committedWeeks = new Set(pulled.weeks || []);
    if (pulled.added) {
      state.snapMsg = `Restored ${plural(pulled.added, 'week')} from the archive committed to the site.`;
      state.snapErr = false;
    }
  } catch {
    /* the archive is a bonus, never a reason the page fails to load */
    state.committedWeeks = new Set();
  }

  try {
    const raw = await season.fetchSchedule();
    if (stale()) return;
    const data = normalizeSchedule(raw, { isDemo: false });
    // Where it came from, settled once per load. The cloud read is cached by
    // js/season.js, so asking again costs nothing.
    const synced = await syncedCopy();
    if (stale()) return;
    state.synced = synced;

    if (!data.games.length) {
      state.loadError = 'ESPN returned no matchups for this season.';
      setStatus(
        `Connected to ${esc(data.leagueName)}, but ESPN returned no matchups. ` +
        `If the season hasn't started, try an earlier season on the Connection page.`,
        true
      );
      renderArchive();
      return;
    }

    const done = finalGames(data.games).length;
    state.sourceSummary =
      `Loaded ${plural(data.games.length, 'matchup')} from ${esc(data.leagueName)} — ` +
      `${done} played, ${data.games.length - done} still to come.`;
    setStatus(state.sourceSummary);
    adopt(data);
  } catch (err) {
    if (stale()) return;
    state.loadError = `ESPN refused the schedule (${err.message}).`;
    setStatus(err.message, true);
    renderArchive();
  }
}

// ------------------------------------------------------------ the time machine
//
// Everything on this page that looks forward is a reading taken at a moment,
// and ESPN keeps no history of its own projections — ask it in week 9 what it
// thought week 13 would be back in week 2 and the number is simply gone. So a
// forecast that is not captured while it is on screen cannot be recovered.
//
// `js/snapshots.js` owns the format and the storage; this owns WHEN a reading
// is taken and what happens when one is put back. Replaying is a substitution:
// state.data and state.projection are swapped for the stored ones and the page
// re-renders through its ordinary path, so an archived week cannot drift into
// looking different from a live one.

/** Which archive this league's snapshots belong to. Demo never mixes with real. */
function archiveId() {
  if (!state.data) return null;
  if (state.data.isDemo) return { leagueId: 'demo', season: 0 };
  const cfg = espn.getConfig();
  if (!cfg.leagueId) return null;
  return { leagueId: String(cfg.leagueId), season: Number(cfg.season) };
}

/**
 * Take a reading of what is on screen now.
 *
 * Through `capture.readingFrom`, the same call the connection bar's route
 * makes, with the same inputs: the projection FLOORED on `capture.floorWeek`'s
 * wire (the bar's `takeReading` reads the same wire for the same week — until
 * AUDIT §2.2 it read none, and the two routes wrote different records), the
 * floor itself, and the roster weeks the player rows come from. So a reading
 * taken here and one taken from any other page are the same record for the
 * same data — tests/test-capture.mjs holds them to it on a non-empty wire.
 */
function captureNow() {
  const id = archiveId();
  if (!id || !state.data) return null;
  const live = !state.replay;
  return capture.readingFrom({
    leagueId: id.leagueId,
    season: id.season,
    week: forecastAsOf(),
    data: state.data,
    projection: state.projection,
    strengthNote: state.strengthNote,
    spread: live ? scoringSpread() : null,
    floors: live ? state.floors : null,
    floorWeek: live ? state.floorWeek : null,
    weekTeams: live ? state.rosterWeeks : null,
    myTeamId: state.myTeamId ?? null,
  });
}

/** Note how an automatic attempt went, where the status line can read it. */
function noteAttempt(id, rec) {
  snapshots.saveAttempt(id.leagueId, id.season, { at: Date.now(), source: 'page', ...rec });
}

/**
 * Save this week automatically, once, the first time it can be saved properly.
 *
 * FIRST WRITE WINS. Tim's ask is for what the app knew "before every week", so
 * the earliest complete reading of a week is the one worth keeping — a later
 * load the same week has already watched some of the games it was forecasting.
 * A deliberate "Save this week" overwrites; nothing else does.
 *
 * It waits for a real projection. A reading taken before ESPN's per-week
 * numbers arrive would be a schedule with no forecast in it, and because first
 * write wins it would then BLOCK the good one for the rest of the week. Better
 * to save nothing and say so.
 *
 * Demo is never captured automatically: it is generated, it would fill the
 * archive with weeks that never happened, and every reload would race to write
 * them. The button still works there, which is how the feature can be tried
 * before there is a real season to try it on.
 *
 * NOR IS THE SYNCED COPY. On a phone the "live" data is what the desktop sent
 * to the cloud, as old as the last desktop visit; filing it as this week's
 * reading would record a stale forecast as a fresh one. HANDOFF: a reading is
 * taken on the computer. A direct read of a public league is live ESPN data
 * and is still captured.
 *
 * Every outcome that is not a success is noted with `snapshots.saveAttempt`,
 * which the status line at the top of the panel reads — as it does the
 * connection bar's attempts from other pages.
 */
function autoCapture() {
  if (state.replay) return;                 // never record a recording
  if (!state.data || state.data.isDemo) return;
  const id = archiveId();
  if (!id) return;

  const week = forecastAsOf();
  if (!Number.isFinite(week) || week <= 0) return;
  // Every week decided, bracket included: nothing is due, and that is not a
  // failure — the status line says the season is over.
  if (capture.seasonOver(state.data)) {
    renderArchive();
    return;
  }
  if (snapshots.get(id.leagueId, id.season, week)) {   // already have it
    renderArchive();
    return;
  }

  // AN ASSUMED TRADE IS ON (2026-10-15): the squads on screen are not ESPN's,
  // and a reading is what ESPN projected. The bar takes this week's reading off
  // the real squads (js/connection.js), so nothing is lost by waiting here.
  if (assumedMovesFor(id.leagueId, id.season)) {
    renderArchive();
    return;
  }

  if (state.synced) {
    noteAttempt(id, { ok: false, week, code: 'cloud', text: capture.CLOUD_TEXT });
    renderArchive();
    return;
  }

  // No forecast in it — ESPN would not give the rosters. Saving the schedule
  // alone would, under first-write-wins, block the good reading all week.
  if (!state.projection) {
    noteAttempt(id, {
      ok: false, week, code: 'no-projection',
      text: state.rosterGap || 'ESPN’s rosters could not be read, so there was no projection to record.',
    });
    renderArchive();
    return;
  }

  // Never filed under a week it does not describe (AUDIT §2.1): the first
  // projected week must BE this week. The bar's route asks the same question.
  const gap = capture.readingGap(week, state.projection, state.data);
  if (gap) {
    noteAttempt(id, { ok: false, week, code: gap.code, text: gap.text });
    renderArchive();
    return;
  }

  const snap = captureNow();
  if (!snap) return;
  const res = snapshots.save(snap);
  noteAttempt(id, res.ok
    ? { ok: true, week, code: 'ok', text: '' }
    : { ok: false, week, code: 'save-failed', text: res.reason });
  state.snapMsg = res.ok
    ? `Saved a reading of week ${week} automatically — this is what the app knew today.`
    : `Could not save week ${week}: ${res.reason}`;
  state.snapErr = !res.ok;
  renderArchive();
}

/** Put a stored week back on screen. */
function replaySnapshot(week) {
  const id = archiveId();
  if (!id) return;
  const snap = snapshots.get(id.leagueId, id.season, week);
  if (!snap) {
    state.snapMsg = `No reading was ever saved for week ${week}.`;
    state.snapErr = true;
    renderArchive();
    return;
  }
  const built = snapshots.hydrate(snap);
  if (!built) {
    state.snapMsg = `The saved week ${week} could not be read back.`;
    state.snapErr = true;
    renderArchive();
    return;
  }

  // Put the live season aside on the way in, so coming back is a repaint.
  //
  // Reloading instead would be correct and expensive: returning to now costs a
  // schedule request plus one per remaining week, which on a thirteen-week
  // run-in is a dozen calls every time somebody flicks back from an archived
  // week. This page's whole cost model is one request per week with no bulk
  // form; spending that on a control that only undoes a local substitution
  // would be the worst-value request on the site. The stash is only as fresh as
  // the last load, which is exactly as fresh as the page was anyway — nothing
  // here polls — and the data-source toggle forces a real reload.
  if (!state.replay) {
    state.live = {
      data: state.data,
      projection: state.projection,
      strength: state.strength,
      strengthNote: state.strengthNote,
      started: state.started,
      week: state.week,
    };
  }

  state.replay = snap;
  state.data = built.data;
  state.projection = built.projection;
  // Today's lineups have no business calibrating an old week. A reading
  // carries its own spread; one that does not falls back to the games' own.
  state.started = null;
  state.strength = built.projection ? built.projection.strength : null;
  state.strengthNote = built.strengthNote;
  // A run in flight is about the live season; retire it rather than letting it
  // land on top of an archived one.
  state.sim = null;
  state.simToken++;
  state.strengthToken++;   // and stop any live projection fetch from landing
  if (!state.data.weeks.includes(state.week)) state.week = currentWeek(state.data);
  state.snapMsg = '';
  state.snapErr = false;
  render();
}

/** Back to now: the season put aside on the way in, restored without a request. */
function leaveReplay() {
  if (!state.replay) return;
  state.replay = null;
  state.snapMsg = '';
  state.snapErr = false;

  const live = state.live;
  state.live = null;
  if (!live || !live.data) {
    // Nothing was put aside — a reload while replaying, say. Fetch it properly
    // rather than leaving the page on data it has just disowned.
    state.source === 'demo' ? loadDemo() : loadLive();
    return;
  }

  state.data = live.data;
  state.projection = live.projection;
  state.strength = live.strength;
  state.strengthNote = live.strengthNote;
  state.started = live.started || null;
  state.week = live.data.weeks.includes(live.week) ? live.week : currentWeek(live.data);
  state.sim = null;        // the cached run belongs to the archived season
  state.simToken++;
  render();
}

/**
 * Was THIS week recorded — and if not, the real reason.
 *
 * The one line Tim needs from this panel, answered for his real league even
 * when the page is on demo or replaying: the reading may have been taken by
 * the connection bar on another page, and a week never recorded is gone.
 */
function captureStatus() {
  const onLive = state.data && !state.data.isDemo;
  let id = onLive ? archiveId() : null;
  if (!id) {
    const cfg = savedConfig();
    if (cfg) id = { leagueId: String(cfg.leagueId), season: Number(cfg.season) };
  }
  if (!id) return capture.statusLine({ context: { code: 'no-league' } });

  // The live season this week is measured against: the one on screen, or the
  // one put aside while an archived week is replayed.
  const live = state.replay ? state.live?.data || null : onLive ? state.data : null;
  const attempt = snapshots.lastAttempt(id.leagueId, id.season);
  const week = live ? capture.liveAsOf(live) : attempt?.week ?? null;
  const snap = week ? snapshots.get(id.leagueId, id.season, week) : null;

  let context = null;
  if (state.source === 'demo') context = { code: 'demo' };
  else if (state.loadError) context = { code: 'no-live', text: state.loadError };
  else if (!state.data || state.data.isDemo) context = { code: 'pending' };
  else if (state.replay) context = { code: 'replay' };
  else if (state.synced) context = { code: 'cloud' };
  else if (live && capture.seasonOver(live)) context = { code: 'season-over' };
  else if (!state.strengthNote) context = { code: 'pending' };

  return capture.statusLine({ week, snap, attempt, context });
}

function renderCaptureStatus() {
  const el = $('snapLine');
  if (!el) return;
  const s = captureStatus();
  // On demo data a "NOT recorded" is expected, not an alarm: the same words,
  // in the neutral tone (redesign 2026-12-01). A live league keeps its red.
  const tone = s.tone === 'neg' && state.source === 'demo' ? 'dim' : s.tone;
  el.className = `snap-line ${tone}`;
  el.textContent = s.text;
}

function renderArchive() {
  renderCaptureStatus();
  const id = archiveId();
  const sel = $('asOfSelect');
  const banner = $('replayBanner');
  const status = $('snapStatus');

  if (!id) {
    sel.innerHTML = '<option value="live">Right now</option>';
    banner.classList.add('hidden');
    $('snapDelete').classList.add('hidden');
    $('snapState').innerHTML =
      'Connect a league to start keeping a weekly record of the forecast.';
    status.innerHTML = '';
    return;
  }

  const saved = snapshots.list(id.leagueId, id.season);
  const current = state.replay ? String(state.replay.week) : 'live';

  sel.innerHTML =
    `<option value="live"${current === 'live' ? ' selected' : ''}>Right now</option>` +
    saved
      .slice()
      .reverse()
      .map((s) => {
        const when = new Date(s.takenAt);
        const stamp = Number.isNaN(when.getTime())
          ? ''
          : ` · saved ${when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
        return (
          `<option value="${s.week}"${current === String(s.week) ? ' selected' : ''}>` +
          `Week ${s.week}${esc(stamp)}</option>`
        );
      })
      .join('');
  if (sel.value !== current) sel.value = current;

  $('snapDelete').classList.toggle('hidden', !state.replay);
  $('snapSave').textContent = state.replay ? 'Re-save this week' : 'Save this week';
  $('snapSave').disabled = Boolean(state.replay);

  // The banner. Loud, because every number below it is historical and a reader
  // who skims past it and reads the forecast as current has been misled.
  if (state.replay) {
    // Never folded away while an archive is on screen: the banner lives in the
    // fold, and it is the one thing on the page that must not be missed.
    $('timeFold')?.setAttribute('open', '');
    const when = new Date(state.replay.takenAt);
    const stamp = Number.isNaN(when.getTime()) ? 'an earlier date' : when.toLocaleString();
    banner.classList.remove('hidden');
    banner.innerHTML =
      `<strong>You are looking at the season as of week ${state.replay.week}</strong>, recorded on ` +
      `${esc(stamp)}. Every number on this page — the matchups, the results, the win ` +
      `percentages, the forecast and the simulation — is what the app knew then, not what it ` +
      `knows now. Choose <em>Right now</em> above to come back.`;
  } else {
    banner.classList.add('hidden');
    banner.innerHTML = '';
  }

  renderArchiveNote(id, saved);
}

function renderArchiveNote(id, saved) {
  const el = $('snapStatus');
  const weeks = saved.map((s) => s.week);
  const kb = Math.round(snapshots.sizeOf(id.leagueId, id.season) / 1024);

  const held = weeks.length
    ? `<strong>${plural(weeks.length, 'week')} kept</strong> (${weeks.join(', ')}) · about ${kb}KB.`
    : '<strong>Nothing kept yet.</strong>';

  const why =
    'ESPN publishes a projection for every future week, but keeps no record of what it ' +
    '<em>used</em> to project — ask it in week 9 what it thought of week 13 back in week 2 and ' +
    'the number is gone. So a reading of the forecast that is not saved while it is on screen ' +
    'cannot be recovered afterwards.';

  const when = state.data && state.data.isDemo
    ? 'Sample data is never recorded automatically — it is generated, not observed — but ' +
      '<strong>Save this week</strong> works here so the feature can be tried before there is a ' +
      'real season to try it on.'
    : 'A reading is taken <strong>automatically, once per week</strong>: by this page the first ' +
      'time it loads with ESPN&rsquo;s projections in it, and by the connection bar on <em>any</em> ' +
      'page of the site opened on your computer with the extension. Both build it the same way. ' +
      'The earliest complete reading of a week is the one kept, because that is the one taken ' +
      'before any of the games it forecasts were played. A reading is never taken from demo data ' +
      'or from the copy synced to your phone &mdash; a phone cannot read the league live, so what it ' +
      'holds is only as fresh as your last visit on the computer.';

  // Which readings exist only in this browser. THE ONE THING TO ACT ON, so it
  // is worked out rather than left to the reader to keep track of: an export is
  // cumulative, so "do it every week" was never true and saying so would have
  // made a monthly job feel like a weekly one.
  const loose = weeks.filter((w) => !state.committedWeeks.has(w));

  const durability = state.data && state.data.isDemo
    ? '<strong>Sample readings live in this browser only</strong> and are not worth keeping — they ' +
      'describe a season that never happened.'
    : 'Readings are <strong>taken</strong> in this browser and <strong>kept</strong> in the site&rsquo;s ' +
      'own repository. Once a file is committed this page pulls it back by itself — on this machine, on ' +
      'your phone, and in a browser that has never seen the league before.';

  // Backup state: the part to act on, so it is shown, not tucked away.
  const backup = (state.data && state.data.isDemo) || !weeks.length
    ? ''
    : loose.length
      ? `<span class="neg"><strong>${plural(loose.length, 'week')} ` +
        `(${loose.join(', ')}) ${loose.length === 1 ? 'exists' : 'exist'} only in this browser.</strong></span> ` +
        'Press <strong>Export archive</strong> and hand the file over; clearing site data before you ' +
        'do would delete ' + (loose.length === 1 ? 'it' : 'them') + '. ' +
        'One export covers every week at once, so this is not a weekly job.'
      : '<span class="pos"><strong>Every reading is backed up.</strong></span> Nothing to export ' +
        'until a new week is recorded.';

  const limit =
    'What is kept is the schedule, the results as they stood, one projected total per team per ' +
    'week, and the spread the win percentages were read against — the <em>inputs</em>. ' +
    '<strong>The forecast and the simulation are worked out again from those when you look back</strong>, ' +
    'so there is nothing you have to run for a week to save properly, and nothing to do per team: one ' +
    'simulation covers all ten at once, and the picker only chooses whose chart is drawn. ' +
    'Each reading also keeps <strong>your own roster’s projection for every week</strong> and every ' +
    'other squad’s starters for that week, player by player, for looking back on later. ' +
    '<strong>The rest of the rosters are not kept</strong>, so an archived week can be ' +
    're-read but not re-derived — the other pages always show today.';

  // Shown: what is kept, whether it is backed up, and the last action's result.
  $('snapState').innerHTML = [
    held,
    backup,
    state.snapMsg
      ? `<span class="${state.snapErr ? 'neg' : 'pos'}">${esc(state.snapMsg)}</span>`
      : '',
  ]
    .filter(Boolean)
    .map((s) => `<p>${s}</p>`)
    .join('');

  // Tucked away: why the archive exists and how it works.
  el.innerHTML = [why, when, durability, limit].map((s) => `<p>${s}</p>`).join('');
}

/** Take on a freshly loaded schedule and reset what belongs to the old one. */
function adopt(data) {
  // Adopting a freshly loaded league is by definition leaving an archived one,
  // and the season put aside belongs to the league being replaced.
  state.replay = null;
  state.live = null;
  state.data = data;
  state.week = restoreWeek(data);
  state.strength = null;
  state.strengthNote = '';
  state.projection = null;
  state.liveWeek = null;
  state.started = null;
  state.rosterWeeks = null;
  state.rosterGap = '';
  // A run still in flight is about the league we just replaced; retire it here
  // rather than letting it land and be discarded on a key mismatch later.
  state.sim = null;
  state.simToken++;
  render();
  landOnLinkedWeek(data);
  refreshStrength();
}

// ARRIVING FROM ANOTHER PAGE: `schedule.html?week=3` (js/links.js `weekHref`)
// is a card somewhere else on the site saying "that week's matchups". The week
// is shown and Week matchups brought into view. It is for this visit only — it
// is not saved as the picked week — and the first week picked by hand ends it.
let linkedWeek = readIntParam('week');
const linkedLanded = new Set();

function landOnLinkedWeek(data) {
  if (linkedWeek === null || !data.weeks.includes(linkedWeek)) return;
  // Once for the sample and once for the league that replaces it; a later
  // re-sync must not drag the page back up the screen.
  const kind = data.isDemo ? 'demo' : 'live';
  if (linkedLanded.has(kind)) return;
  linkedLanded.add(kind);
  const head = $('matchupsTitle');
  // The section chips may be showing another group: switch to Matchups first.
  if (head) reveal(head);
  if (head && typeof head.scrollIntoView === 'function') head.scrollIntoView({ block: 'start' });
}

/**
 * Which week a freshly loaded schedule opens on.
 *
 * The picker means two different things, and so a saved week expires
 * differently in each:
 *
 *   - ON DEMO it is the "as of" point: the sample season is entirely played,
 *     and the forecast and simulation are replayed from whichever week is
 *     picked. A saved week there is a replay point, and never expires.
 *   - ON LIVE DATA the forecast follows the results, whatever the picker says;
 *     the picker only chooses which week's matchups and summary are shown. A
 *     saved week the league has since moved PAST — the page would otherwise
 *     open on a later week — is stale, and used to pin the page to week 2 for
 *     the rest of the season. So it is dropped, and the page follows the
 *     league. A saved week still ahead, or the current one, is kept; so is
 *     "All weeks", which is not a week and cannot go stale.
 *
 * A week picked on live data during THIS visit always stands, past or not —
 * the same rule as the Analysis and Trade pages.
 */
function restoreWeek(data) {
  const current = currentWeek(data);
  const usable = (w) => w === 'all' || (typeof w === 'number' && data.weeks.includes(w));
  if (linkedWeek !== null && usable(linkedWeek)) return linkedWeek;   // see landOnLinkedWeek
  if (!data.isDemo && state.weekPickedLive && usable(state.week)) return state.week;
  const saved = prefs.get('week', null);
  if (!usable(saved)) return current;
  if (saved === 'all' || data.isDemo) return saved;
  return typeof current === 'number' && saved < current ? current : saved;
}

/**
 * The week the league is actually on: the last one with something on the board,
 * or the first week of the season if nothing has been played at all.
 */
function currentWeek(data = state.data) {
  return capture.currentWeek(data);
}

function setStatus(msg, isError = false) {
  const el = $('sourceStatus');
  el.innerHTML = msg;
  el.style.color = isError ? 'var(--err)' : 'var(--dim)';
}

/**
 * THE LINE GOES BACK TO WHAT THE LOAD SAID once the week-by-week read behind it
 * is finished.
 *
 * `refreshStrength` writes its progress over the load's own summary, and its
 * `onProgress` returns early on the last week (`done >= total`), so on a live
 * league the bar was left reading "Reading ESPN's projections… week 15 of 16."
 * for the rest of the session — a page that has finished, saying it has not.
 * Found by tests/settle.mjs, which polls that line to know when the page is
 * done. Demo sets its own line and has no read behind it, so it never had this.
 */
function restoreStatus() {
  if (state.sourceSummary) setStatus(state.sourceSummary);
}

// ------------------------------------------------------------------ projection
//
// A projected score for every team in every week, built from ONE roster fetch
// per week.
//
// The arithmetic itself now lives in js/projection.js — best legal lineup
// rather than the one currently set, starting slots counted off the lineups,
// byes already carried at 0.00 — because the stats page needs the same answer
// and a second copy is how the two pages would start quietly disagreeing about
// how good a team is. What is decided HERE is what this page does with it:
// which weeks to ask for, whether the answer covers enough of the league to be
// worth printing, and the sentence that explains it to the reader.
//
// Each week's projection is ESPN's OWN per-week number for that week, fetched
// per week. ESPN publishes one for every player in every future week — a
// week-13 figure is there in week 1 — so there is nothing to extrapolate.
//
// This is deliberately the same number the ESPN site shows when you page a
// lineup forward to a week and read the "proj" total under the starters, which
// is what makes it checkable by hand. Injury status is left alone for the same
// reason — ESPN's own projection carries availability, and second guessing it
// would move our totals away from the ones being checked against.
//
// The cost is one request per week of the season — the remaining ones for the
// projection, the decided ones for the scoring spread — plus the playoff weeks.
// There is no bulk form; that was checked rather than assumed.

/**
 * Turn per-week rosters into everything this page needs from a projection —
 * points, a comparable strength, a refusal to hand back one with a hole in it,
 * and the note saying where the numbers came from. It lives in js/capture.js
 * so the connection bar builds a reading from exactly the same projection.
 */
// THE POSITIONAL FLOOR rides through it (Tim, 2026-09-18): no slot assessed
// below what the wire would give you there. It reaches Home's win chance and
// the season simulation by the same route this projection already takes, which
// is the point of there being one builder.
//
// THE SUMMARY PAGE MUST PASS THE SAME THING. `tests/cross-sim-check.mjs`
// records what each page hands the simulation and requires the two to be
// identical, so flooring one and not the other is a failing test rather than
// two pages quietly disagreeing about the title odds.
const buildProjection = (weekTeams) =>
  capture.buildProjection(state.data, weekTeams, state.floors);

// ------------------------------------------------------------ playoff weeks
//
// THE SCHEDULE IS THE SOURCE OF TRUTH for where the regular season ends:
// js/season.js hands this page the regular season only (ESPN's feed carries
// the bracket and consolation games too once they exist; season.js sets them
// aside as `playoffGames`), so its last week is the last regular-season week.
// The number of ROUNDS follows from the field size; see playoffRoundCount() in
// forecast.js. Both rules are in js/capture.js, shared with the Summary page.

const regularSeasonLastWeek = () => capture.regularSeasonLastWeek(state.data);
const playoffWeeks = () => capture.playoffWeeks(state.data);

// -------------------------------------------------------------------- strength
//
// One number per team, used only to rank how hard the rest of the schedule
// looks. The scale never matters — a rank is scale-free — but where it came
// from does, so every basis carries the sentence that explains it.

function strengthFromGameProjections() {
  const acc = new Map();
  for (const g of state.data.games) {
    const add = (id, v) => {
      if (id == null || typeof v !== 'number' || v <= 0) return;
      const cur = acc.get(id) || { total: 0, n: 0 };
      cur.total += v;
      cur.n++;
      acc.set(id, cur);
    };
    add(g.homeId, g.homeProjected);
    add(g.awayId, g.awayProjected);
  }
  if (acc.size < state.data.teams.length) return null;
  return new Map([...acc].map(([id, a]) => [id, a.total / a.n]));
}

/** Points per game so far. Honest, but nearly meaningless in September. */
function strengthFromScoring() {
  const acc = new Map();
  for (const g of finalGames()) {
    const add = (id, v) => {
      if (id == null || typeof v !== 'number') return;
      const cur = acc.get(id) || { total: 0, n: 0 };
      cur.total += v;
      cur.n++;
      acc.set(id, cur);
    };
    add(g.homeId, g.homeScore);
    add(g.awayId, g.awayScore);
  }
  if (acc.size < state.data.teams.length) return null;
  return new Map([...acc].map(([id, a]) => [id, a.total / a.n]));
}

/** How many weeks have a completed game in them — the thinness of the sample. */
function weeksPlayed() {
  return new Set(finalGames().map((g) => g.week)).size;
}

/**
 * Fill in state.strength, then repaint just the two panels that use it. Nothing
 * else waits for this, so the page appears immediately and the run-in column
 * fills in a moment later rather than everything blocking on ESPN.
 */
async function refreshStrength() {
  const token = ++state.strengthToken;
  const stale = () => token !== state.strengthToken;

  // Four bases, best first. There is exactly one state.strengthNote, and every
  // branch sets it, because a second unexplained notion of "how good is this
  // team" is how two panels end up disagreeing with each other in silence.
  //
  // 1. ESPN's own projection for each week, with the best legal lineup filled.
  //    Forward-looking, per WEEK, and checkable against the ESPN site by hand,
  //    which is the property that matters most here. It costs a request per
  //    week — see the plan below for which. The demo has no endpoint for it
  //    and does not need one: its games carry projections.
  if (!state.data.isDemo) {
    // WHICH WEEKS, decided in js/capture.js so the connection bar asks for the
    // same ones (`rosterPlan`):
    //
    //   - every week still to play, and the PLAYOFF weeks, which are not on
    //     the regular-season schedule this page reads (js/season.js keeps
    //     bracket games apart, and they do not exist until it is seeded) — so
    //     they are asked for by number, counting on from the last regular week.
    //     ESPN publishes per-player projections for them exactly as for week 4,
    //     so the bracket is simulated off the same numbers as everything else.
    //     Only while there is a regular season left to play: once it is decided
    //     the simulation has nothing to run.
    //   - every week already DECIDED, once each. Their started lineups'
    //     projections, set against the scores, are what the scoring spread is
    //     measured from — the same residuals the Summary page's LUCK column and
    //     its simulation use. Without them this page had nothing to calibrate
    //     from on live data (ESPN's matchup feed carries no projections) and
    //     printed an assumed spread while the Summary page measured one, so the
    //     two quoted different title chances for the same league.
    const plan = capture.rosterPlan(state.data);

    // THE FLOOR READ, alongside the rosters rather than before them: one wire
    // request for the first week being projected (the current week), used for
    // all of them — `capture.floorWeek`, the same week Home, Stats and Summary
    // read. It was `plan.asking[0]`, the first DECIDED week, which is week 1 for
    // the whole season (AUDIT §1.4). It is awaited below with the rosters, and
    // a failure is simply no floors — this panel must never fail to render
    // because the wire was busy.
    state.floorWeek = capture.floorWeek(state.data);
    const floorRead = (typeof season.fetchFloors === 'function' && state.floorWeek
      ? season.fetchFloors(state.floorWeek)
      : Promise.resolve(null)
    ).then((f) => (f && f.size ? f : null)).catch(() => null);

    let weekTeams = new Map();
    try {
      weekTeams = await season.fetchWeeksRosters(plan.asking, {
        onProgress: (done, total) => {
          if (stale() || done >= total) return;
          setStatus(`Reading ESPN’s projections… week ${done} of ${total}.`);
        },
      });
    } catch {
      weekTeams = new Map();   // ESPN said no; the bases below need no network
    }
    // The floors, before anything is projected with them. Started here and
    // awaited now so the wire request overlaps the roster requests rather than
    // adding a round trip to the page load.
    state.floors = await floorRead;
    if (stale()) return;
    // The read is over: put the load's own summary back (see `restoreStatus`).
    restoreStatus();

    // In the order asked for, never the order the answers arrived in: the
    // starting slots are counted off the first week, and two routes to the same
    // reading must count them off the same one.
    const toProject = capture.pickWeeks(weekTeams, plan.project);
    state.started = capture.startedProjections(weekTeams, plan.decided);
    const missing = plan.project.length - toProject.size;
    state.rosterGap = missing > 0
      ? `ESPN refused ${missing} of ${plan.project.length} roster weeks, so there was no projection to record.`
      : '';

    const teams = toProject.get(plan.weeks[0]) || [...toProject.values()][0] || null;

    if (toProject.size) {
      const built = buildProjection(toProject);
      // The week in progress, off the same rosters (no request on the desktop:
      // the bye read already holds the NFL's games).
      const live = built ? await readLiveWeek(toProject, built.slots) : null;
      if (stale()) return;
      if (built) {
        state.liveWeek = live;
        state.projection = built;
        state.rosterWeeks = toProject;
        apply(built.strength, built.note);
        return;
      }
      if (!state.rosterGap) {
        state.rosterGap = 'ESPN’s rosters did not cover every team, so there was no projection to record.';
      }
    }

    if (teams && teams.length) {

      // 1b. ESPN's season projection for the current starters, from the payload
      //    we already have — so this costs no extra request. A season TOTAL
      //    rather than a per-week number, so it
      //    can rank a run-in but must never be shown as a score — see the note
      //    in cardContext().
      const m = new Map(
        teams
          .filter((t) => typeof t.seasonProjectedTotal === 'number' && t.seasonProjectedTotal > 0)
          .map((t) => [t.id, t.seasonProjectedTotal])
      );
      if (m.size >= state.data.teams.length) {
        apply(m, 'Strength is ESPN’s season projection for each team’s current starters.');
        return;
      }
    }
  }

  // 2. Projections already attached to the games themselves. Also per week.
  const fromProjections = strengthFromGameProjections();
  if (fromProjections) {
    apply(fromProjections, 'Strength is each team’s average projected points.');
    return;
  }

  if (stale()) return;

  // 4. What actually happened.
  const fromScoring = strengthFromScoring();
  if (!fromScoring) {
    apply(null, 'No projections available and not every team has played, so the run-in is not ranked yet.');
    return;
  }

  const w = weeksPlayed();
  const thin = w < 4 ? ` Thin this early — it is ${plural(w, 'week')} of scoring.` : '';
  apply(fromScoring, `No projections available, so strength is points per game so far.${thin}`);

  function apply(map, note) {
    if (stale() || !state.data) return;
    state.strength = map;
    state.strengthNote = note;
    renderMatchups();   // an unplayed card falls back to the strength ranking
    renderForecast();   // and so does the whole season forecast
    renderSimulation(); // which the simulation is built on top of, so it waits too
    // The head-to-head records count a game being played as its win chance,
    // and that reading has only just landed. Nothing else in the grid moves.
    if (liveNow()) renderH2H();
    // Last, and only now: this is the first moment the page holds a complete
    // reading, and a reading is the thing worth keeping. See autoCapture().
    autoCapture();
  }
}

/**
 * Remaining strength of schedule: the mean strength of the opponents a team has
 * still to play, shown as a rank because the raw mean means nothing on its own
 * and changes units with the basis. Rank 1 is the hardest run-in.
 *
 * It outlived the standings table it used to be a column of, and deliberately:
 * ESPN publishes no run-in difficulty, so this is exactly the kind of number
 * the site exists to add. "My season" shows the one rank that is about you.
 *
 * IT IS NOT GIVEN THE RED/GREEN SCALE (2026-09-19), for two reasons. It is
 * shown as a RANK — "3rd hardest of 10" — and a rank is already an ordering,
 * which js/heat.js refuses by rule. And it reaches the page as a single stat
 * tile rather than a column: there is one number on screen, and one number is
 * not a distribution. The raw mean behind it is not a candidate either, because
 * its units change with the basis (see refreshStrength: it can be a per-week
 * projection, a season total, or points per game), so a threshold printed in a
 * key would mean a different thing on different days.
 */
function remainingSos() {
  if (!state.strength) return null;

  const acc = new Map(state.data.teams.map((t) => [t.id, { total: 0, n: 0 }]));
  for (const g of state.data.games) {
    if (gameState(g) === 'final') continue;          // only what is left to play
    if (g.homeId == null || g.awayId == null) continue;
    const add = (id, oppId) => {
      const s = state.strength.get(oppId);
      const cur = acc.get(id);
      if (!cur || typeof s !== 'number') return;
      cur.total += s;
      cur.n++;
    };
    add(g.homeId, g.awayId);
    add(g.awayId, g.homeId);
  }

  const means = [...acc]
    .filter(([, a]) => a.n > 0)
    .map(([id, a]) => ({ id, mean: a.total / a.n }));
  if (!means.length) return null;

  means.sort((a, b) => b.mean - a.mean);            // hardest first
  return new Map(means.map((m, i) => [m.id, { rank: i + 1, mean: m.mean, of: means.length }]));
}

// --------------------------------------------------------------------- render

function render() {
  const d = state.data;
  if (!d) return;

  syncSource();

  // The badge says WHEN as well as what, because "Live" over a week-3 archive
  // is the one label on this page that could actively mislead.
  if (state.replay) {
    $('modeBadge').className = 'badge archive';
    $('modeBadge').textContent = `Week ${state.replay.week} archive`;
  } else {
    $('modeBadge').className = 'badge ' + (d.isDemo ? 'demo' : 'live');
    $('modeBadge').textContent = d.isDemo ? 'Demo' : 'Live';
  }
  $('pageSub').textContent = state.replay
    ? `${d.leagueName} · as the app saw it in week ${state.replay.week}`
    : d.isDemo
      ? 'A generated sample season.'
      : `${d.leagueName} · ${d.weeks.length} week${d.weeks.length === 1 ? '' : 's'} · ${d.teams.length} teams`;

  renderArchive();
  renderWeekPicker();
  renderSummary();
  renderMatchups();
  renderH2H();
  renderForecast();
  renderSimulation();
}

function syncSource() {
  $('sourceToggle')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.src === state.source));
}

/**
 * The visible key under a coloured table — channel 4 of "never colour alone",
 * and the one that makes a colour checkable instead of decorative.
 *
 * It is deliberately NOT written into the `<details>` note beside it: a key
 * folded away behind "How this works" is a key nobody reading the table has,
 * which is the thing HANDOFF rule 7 exists to prevent. An empty string hides
 * the line entirely, so a panel whose scale refused to draw does not leave a
 * blank paragraph's worth of space behind.
 */
function setKey(id, html) {
  const el = $(id);
  if (!el) return;
  el.innerHTML = html || '';
  if (html) el.removeAttribute('hidden');
  else el.setAttribute('hidden', '');
}

/** Mark the one button in a segmented control that matches `value`. */
function syncSegmented(id, value) {
  $(id)
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.view === value));
}

/**
 * Show or hide a chart's view switch, with the right button marked. It is
 * hidden whenever its chart is — a switch over an empty box is a control that
 * does nothing.
 */
function syncChartView(id, value, shown) {
  syncSegmented(id, value);
  if (shown) $(id).removeAttribute('hidden');
  else $(id).setAttribute('hidden', '');
}

/**
 * Running totals of percentages `xs`: from the start, or (fromEnd) from the far
 * end back. Held at 100: the parts add to 100.00000001 as floats, and the
 * chart's axis would step up to 150 to make room for that hair.
 */
function runningTotal(xs, fromEnd) {
  const out = new Array(xs.length);
  let acc = 0;
  for (let k = 0; k < xs.length; k++) {
    const i = fromEnd ? xs.length - 1 - k : k;
    acc += xs[i];
    out[i] = Math.min(100, acc);
  }
  return out;
}

/** A chance already in percent, as a bar's tooltip prints it: "24.6%", "<0.1%". */
function barPct(v) {
  if (!(v > 0)) return '0%';
  if (v < 0.05) return '<0.1%';
  // A running total can land a hair over through rounding; it is never >100.
  return `${Math.min(100, v).toFixed(1)}%`;
}

function renderWeekPicker() {
  const sel = $('weekSelect');
  const weeks = state.data.weeks;

  // Only rebuild when the league itself changed: rewriting the options under a
  // select the user is in the middle of using is needlessly jumpy.
  const signature = weeks.join(',');
  if (sel.dataset.weeks !== signature) {
    sel.innerHTML =
      '<option value="all">All weeks</option>' +
      weeks.map((w) => `<option value="${w}">Week ${w}</option>`).join('');
    sel.dataset.weeks = signature;
  }
  sel.value = String(state.week);

  const i = weeks.indexOf(Number(state.week));
  $('weekPrev').disabled = state.week !== 'all' && i <= 0;
  $('weekNext').disabled = state.week !== 'all' && i >= weeks.length - 1;

  const where =
    state.week === 'all' ? 'All weeks' : `Week ${state.week} of ${weeks[weeks.length - 1]}`;

  // The forecast panel is season-wide on live data but week-driven in the demo,
  // whose season is already complete — so the contract has to be stated for the
  // data actually on screen rather than asserted once and hoped for.
  const reach = state.data.isDemo
    ? 'sets this panel, and the week the forecast is made from. ' +
      'The head-to-head grid stays season-to-date.'
    : 'sets this panel. ' +
      'The head-to-head grid and the season forecast stay season-to-date.';
  $('weekNote').textContent = `${where} · ${reach}`;
}

// ----------------------------------------------------------------- the table
//
// THE TABLE IS NOT DRAWN. Tim's direction of 2026-09-17: the site adds to ESPN
// rather than rebuilding it, and a league table is the thing ESPN's own app
// does best. What survives is the one line of it that is about HIM — where he
// sits right now — as a figure inside "My season", beside the run-in rank,
// which ESPN does not publish at all.

/**
 * Where every team sits in the table as of the forecast's own as-of point.
 *
 * Measured at the same point in time the rest of the panel forecasts from
 * (`isRemaining`), not season-to-date: in the demo, whose season is complete,
 * the week picker chooses when the forecast is made from, and a place read off
 * the finished season would contradict the games listed beside it.
 *
 * The order is this league's — win percentage with a tie as half a win, then
 * points for — through `capture.standingsKey`, the same rule the bracket seeds
 * on, so "3rd now" and the simulated seeding cannot disagree.
 *
 * @returns {Map} teamId -> {place, of, rec, pf}
 */
function tablePlaces(asOf) {
  const acc = new Map(state.data.teams.map((t) => [t.id, { w: 0, l: 0, t: 0, pf: 0 }]));

  for (const g of state.data.games) {
    if (g.homeId == null || g.awayId == null) continue;        // bye
    if (isRemaining(g, asOf)) continue;
    const winner = winnerOf(g);
    if (winner === null) continue;                             // in progress
    const h = acc.get(g.homeId);
    const a = acc.get(g.awayId);
    if (!h || !a) continue;
    if (typeof g.homeScore === 'number') h.pf += g.homeScore;
    if (typeof g.awayScore === 'number') a.pf += g.awayScore;
    if (winner === 'tie') { h.t++; a.t++; }
    else if (winner === 'home') { h.w++; a.l++; }
    else { a.w++; h.l++; }
  }

  const order = [...acc].sort(
    (x, y) => capture.standingsKey(y[1], y[1].pf) - capture.standingsKey(x[1], x[1].pf)
  );
  return new Map(
    order.map(([id, r], i) => [id, { place: i + 1, of: order.length, rec: r, pf: round1(r.pf) }])
  );
}

// ------------------------------------------------------------------- previews
//
// One card per number (js/pop.js). Each panel registers its cards under its own
// prefix and forgets them (`clearPops`) before it draws again.

const POP = {
  summary: 'sch-sum', matchups: 'sch-mu',
  forecast: 'sch-fc', simulation: 'sch-sim', race: 'sch-race',
};

/** A whole-per-cent chance as a card value. `pctText` is already markup ("&lt;1%"). */
const pctValue = (p) => ({ html: pctText(p) });

/** "12 of 10,000": how many of the simulated seasons a chance was counted in. */
const seasonsOf = (p, runs) => `${commas(Math.round(p * runs))} of ${commas(runs)}`;

/**
 * What a side was projected for its game. A game still to play reads the same
 * number the cards and the forecast do; a decided one reads the projection the
 * lineup it STARTED carried (`state.started`), or the one on the game (demo).
 */
function sideProjection(g, side) {
  if (gameState(g) !== 'final') return projectedPoints(g, side);
  const own = side === 'home' ? g.homeProjected : g.awayProjected;
  if (typeof own === 'number' && own > 0) return own;
  const id = side === 'home' ? g.homeId : g.awayId;
  return state.started?.get(g.week)?.get(id) ?? null;
}

/** The game a team plays in a week, and which side of it, or null (a bye, no week). */
function gameOf(teamId, week) {
  for (const g of state.data.byWeek.get(Number(week)) || []) {
    if (g.homeId === teamId) return { g, side: 'home' };
    if (g.awayId === teamId) return { g, side: 'away' };
  }
  return null;
}

/**
 * What the team card needs for every team, worked out once per render: the
 * record as it stands (a game being played counted as its chance, as everywhere
 * else on the site) and points per game.
 */
function teamFacts() {
  const ctx = cardContext();
  return { records: ctx.records, chances: ctx.chances, ppg: ctx.ppg };
}

/**
 * THE TEAM CARD: record, average, that week's projection; a click opens the
 * team's roster for that week on Analysis (docs/previews-plan.md).
 */
function teamCardSpec(teamId, week, facts) {
  const team = state.data.teams.find((t) => t.id === teamId);
  if (!team) return null;
  const r = facts.records.get(teamId);
  const rec = r ? capture.recordNow(r, facts.chances.get(teamId) ?? null, { sep: EN }) : null;
  const avg = facts.ppg?.get(teamId);
  const played = week == null ? null : gameOf(teamId, week);
  const proj = played ? sideProjection(played.g, played.side) : null;
  const rows = [
    { label: 'Record', value: rec ? rec.text : '—' },
    { label: 'Average score', value: typeof avg === 'number' ? fmt(avg) : '—' },
  ];
  if (week != null) rows.push({ label: `Week ${week} projection`, value: proj === null ? '—' : fmt(proj) });
  return {
    title: team.name,
    rows,
    href: teamHref(teamId, week),
    hrefLabel: 'Open roster',
  };
}

/** `data-pop` for a team's card, or '' when there is no such team. */
function teamCard(teamId, week, facts, prefix) {
  const spec = teamId == null ? null : teamCardSpec(teamId, week, facts);
  return spec ? statCard(spec, { prefix }) : '';
}

/**
 * One side of one game: projected, scored, the difference, and the chance or
 * the result. The difference is taken from the two figures as printed, so the
 * three lines always add up on screen.
 */
function sideCardSpec(g, side, ctx) {
  const home = side === 'home';
  const id = home ? g.homeId : g.awayId;
  if (id == null) return null;
  const name = home ? g.homeName : g.awayName;
  const oppId = home ? g.awayId : g.homeId;
  const opp = home ? g.awayName : g.homeName;
  const st = gameState(g);
  const score = home ? g.homeScore : g.awayScore;
  const scored = st === 'final' || (st === 'live' && typeof score === 'number' && score > 0) ? score : null;
  const e = st === 'final' ? null : expectedFor(g, side, ctx);
  const proj = st === 'final' ? sideProjection(g, side) : e && e.basis === 'Projected' ? e.v : null;

  const rows = [{ label: 'Projected', value: proj === null ? '—' : fmt(proj) }];
  if (e && e.basis !== 'Projected') rows.push({ label: 'Points per game so far', value: fmt(e.v) });
  rows.push({ label: st === 'live' ? 'Scored so far' : 'Scored', value: scored === null ? '—' : fmt(scored) });
  if (st === 'final' && proj !== null && scored !== null) {
    rows.push({ label: 'Difference', value: signed(Number(fmt(scored)) - Number(fmt(proj))) });
  }

  let total = null;
  if (oppId != null && st === 'final') {
    const winner = winnerOf(g);
    const margin = fmt(Math.abs(marginOf(g)));
    total = {
      label: 'Result',
      value: winner === 'tie' ? 'Tied' : `${winner === side ? 'Won' : 'Lost'} by ${margin}`,
    };
  } else if (oppId != null) {
    const p = homeWinChance(g, ctx.sigma);
    if (p !== null) total = { label: 'Win chance', ...pctValue(home ? p : 1 - p) };
  }

  return {
    title: name,
    sub: oppId == null ? `Week ${g.week} · bye` : `Week ${g.week} · vs ${opp}`,
    rows,
    total,
    href: teamHref(id, g.week),
    hrefLabel: 'Open roster',
  };
}

/** The line under an unplayed game — "Kenny by 6.2 · 62%" — taken apart. */
function gapCardSpec(g, ctx) {
  const h = expectedFor(g, 'home', ctx);
  const a = expectedFor(g, 'away', ctx);
  if (!h || !a) return null;
  const p = homeWinChance(g, ctx.sigma);
  const hv = Number(fmt(h.v));
  const av = Number(fmt(a.v));
  const note = h.basis === 'Projected' ? '' : 'per game so far';
  const spec = {
    title: `${g.homeName} v ${g.awayName}`,
    sub: `Week ${g.week}`,
    rows: [
      { label: g.homeName, note, value: fmt(h.v) },
      { label: g.awayName, note, value: fmt(a.v) },
    ],
    totals: [{ label: 'Gap', value: fmt(Math.abs(hv - av)) }],
  };
  if (p !== null) {
    const fav = p >= 0.5 ? g.homeName : g.awayName;
    spec.total = { label: `${fav} to win`, ...pctValue(Math.max(p, 1 - p)) };
    spec.foot = 'Worked out here from the gap. ESPN publishes projections, not odds.';
  }
  return spec;
}

/**
 * Every meeting of two teams, from the row team's side: the score of a played
 * one, the chance of one still to come. A click opens the next one's week.
 */
function meetingsSpec(row, col, games, ctx, foot = '') {
  if (!games.length) return null;
  const rows = games.map((g) => {
    const side = g.homeId === row.id ? 'home' : 'away';
    const other = side === 'home' ? 'away' : 'home';
    const st = gameState(g);
    if (st === 'final') {
      const winner = winnerOf(g);
      const mine = side === 'home' ? g.homeScore : g.awayScore;
      const theirs = side === 'home' ? g.awayScore : g.homeScore;
      return {
        lead: g.week,
        label: winner === 'tie' ? 'Tied' : winner === side ? 'Won' : 'Lost',
        value: `${fmt(mine)}${EN}${fmt(theirs)}`,
      };
    }
    const mine = projectedPoints(g, side);
    const theirs = projectedPoints(g, other);
    const ph = homeWinChance(g, ctx.sigma);
    if (ph === null) return { lead: g.week, label: st === 'live' ? 'Being played' : 'To play', value: '—' };
    return {
      lead: g.week,
      label: st === 'live' ? 'Being played' : 'Win chance',
      note: `proj ${fmt(mine)}${EN}${fmt(theirs)}`,
      ...pctValue(side === 'home' ? ph : 1 - ph),
    };
  });
  const next = games.find((g) => gameState(g) !== 'final') || games[games.length - 1];
  return {
    title: `${row.name} v ${col.name}`,
    head: ['Wk', '', ''],
    rows,
    foot,
    href: weekHref(next.week),
    hrefLabel: `Open week ${next.week}`,
  };
}

// -------------------------------------------------------------------- summary

function renderSummary() {
  clearPops(POP.summary);
  const scoped = weekGames();
  const played = finalGames(scoped);
  const live = scoped.filter((g) => gameState(g) === 'live').length;
  const scopeLabel = state.week === 'all' ? 'the season to date' : `week ${state.week}`;

  // The heading is the matchups panel's own — these numbers live inside it now,
  // so a second heading over the stat row would name the same week twice.

  if (!played.length) {
    $('summary').innerHTML =
      `<div class="stat"><div class="k">Games played</div><div class="v">0</div></div>` +
      `<div class="stat"><div class="k">Scheduled</div><div class="v">${scoped.length}</div></div>`;
    $('summaryNote').textContent = live
      ? `${plural(live, 'game')} in progress; nothing is final yet, so there is nothing to compare.`
      : `Nothing has been played in ${scopeLabel}, so there is nothing to compare.`;
    return;
  }

  const combined = (g) => g.homeScore + g.awayScore;
  const gap = (g) => Math.abs(marginOf(g));

  const highest = played.reduce((a, b) => (combined(b) > combined(a) ? b : a));
  const blowout = played.reduce((a, b) => (gap(b) > gap(a) ? b : a));
  const closest = played.reduce((a, b) => (gap(b) < gap(a) ? b : a));

  // Each tile opens the game it is about: the two scores, and the figure they
  // make. A click goes to that game's week.
  const gameSpec = (title, g, label, value) => ({
    title,
    sub: `Week ${g.week}`,
    rows: [
      { label: g.homeName, value: fmt(g.homeScore) },
      { label: g.awayName, value: fmt(g.awayScore) },
    ],
    total: { label, value },
    href: weekHref(g.week),
    hrefLabel: `Open week ${g.week}`,
  });
  const upcoming = scoped.length - played.length - live;

  const items = [
    ['Highest-scoring game', fmt(combined(highest)),
      gameSpec('Highest-scoring game', highest, 'Combined', fmt(combined(highest)))],
    ['Biggest blowout', fmt(gap(blowout)),
      gameSpec('Biggest blowout', blowout, 'Margin', fmt(gap(blowout)))],
    ['Closest game', fmt(gap(closest)),
      gameSpec('Closest game', closest, 'Margin', fmt(gap(closest)))],
    ['Games played', `${played.length}<span class="muted"> / ${scoped.length}</span>`, {
      title: 'Games played',
      sub: state.week === 'all' ? 'All weeks' : `Week ${state.week}`,
      rows: [
        { label: 'Played', value: String(played.length) },
        { label: 'Being played', value: String(live) },
        { label: 'Still to play', value: String(upcoming) },
      ],
      total: { label: 'Scheduled', value: String(scoped.length) },
    }],
  ];

  $('summary').innerHTML = items
    .map(([k, v, spec]) =>
      `<div class="stat"${statCard(spec, { prefix: POP.summary })}>` +
      `<div class="k">${k}</div><div class="v">${v}</div></div>`)
    .join('');

  // The headline numbers are meaningless without the games behind them — and,
  // three weeks into a season, without the size of the pool they came from.
  const line = (label, g) =>
    `<strong>${label}:</strong> ${esc(g.homeName)} ${fmt(g.homeScore)} – ` +
    `${fmt(g.awayScore)} ${esc(g.awayName)} (week ${g.week})`;

  $('summaryNote').innerHTML = [
    `Best and worst of ${plural(played.length, 'game')} in ${scopeLabel}` +
      (live ? `, with ${plural(live, 'game')} still in progress` : '') + '.',
    line('Highest scoring', highest),
    line('Biggest blowout', blowout),
    line('Closest', closest),
  ].join('<br>');
}

// ------------------------------------------------------------------- matchups

/**
 * Everything a card needs that isn't in the game itself: each team's record so
 * far, and a per-week points number to put against an unplayed matchup.
 * Computed once per render rather than once per card.
 */
function cardContext() {
  const record = headToHead();
  const records = new Map();
  for (const t of state.data.teams) {
    const rec = { w: 0, l: 0, t: 0 };
    for (const opp of state.data.teams) {
      if (opp.id === t.id) continue;
      const r = record.get(t.id).get(opp.id);
      rec.w += r.w;
      rec.l += r.l;
      rec.t += r.t;
    }
    records.set(t.id, rec);
  }
  // Season strength can be a season-long total (basis 1b in refreshStrength),
  // which would be nonsense printed as a score, so the fallback for a card is
  // always points per game.
  const ppg = strengthFromScoring();

  // Before anyone has scored there is no per-week number to show at all. The
  // strength ranking survives that, and a rank is safe to show whatever the
  // underlying measure is.
  let ranks = null;
  if (state.strength) {
    const order = [...state.strength].sort((a, b) => b[1] - a[1]);
    ranks = new Map(order.map(([id], i) => [id, i + 1]));
  }

  const sigma = scoringSpread().sigma;
  return { records, ppg, ranks, sigma, chances: liveChances(sigma) };
}

/** 1st, 2nd, 3rd… */
function ordinal(n) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
}

/**
 * Projected points for one side of one game — the single number the cards and
 * the season forecast both read, so they cannot disagree.
 *
 * A projection carried on the game itself wins (the demo season has real ones);
 * otherwise it is the optimal lineup that team could field that week.
 */
function projectedPoints(g, side) {
  // THE WEEK IN PROGRESS (Tim, 2026-10-04): the score so far plus what is still
  // to come, not the whole week's projection as if nobody had kicked off.
  const live = liveSideOf(g, side);
  if (live) return live.mean;
  return capture.projectedPoints(g, side, state.projection?.proj);
}

/**
 * Where the week in progress stands (`capture.liveWeek`), or null. Never while
 * replaying an archived week or on demo: neither has a game being played.
 */
function liveNow() {
  return state.replay || !state.data || state.data.isDemo ? null : state.liveWeek || null;
}

/** One side of a game being played this week, `{mean, left, banked}`, or null. */
function liveSideOf(g, side) {
  const live = liveNow();
  if (!live || gameState(g) === 'final') return null;
  // Both sides or neither, as the simulation takes them.
  if (!capture.liveSide(g, 'home', live) || !capture.liveSide(g, 'away', live)) return null;
  return capture.liveSide(g, side, live);
}

/**
 * Each team's chance of winning the game it is playing right now, to a tenth
 * (`capture.liveWinChances` — the one place it is worked out, shared with the
 * Summary and Stats pages). Empty when no matchup is under way, on demo and
 * while replaying, so every record printed from it is then a whole number.
 */
function liveChances(sigma = scoringSpread().sigma) {
  const live = liveNow();
  return live ? capture.liveWinChances({ data: state.data, live, sigma }) : new Map();
}

/** The basis of a decimal record, as a `title` attribute (rule 7); '' for a whole one. */
const recTitle = (rec) => (rec.live ? ` title="${esc(rec.title)}"` : '');

/** The share of the scoring spread one side still has to play: 1 unless its week is under way. */
function spreadLeft(g, side) {
  const live = liveSideOf(g, side);
  return live ? live.left : 1;
}

/**
 * Read the NFL's games and work out where the week in progress stands.
 * Null — and nothing on the page changes — when the read fails, on a stub
 * without it, or when nobody has kicked off.
 */
async function readLiveWeek(weekTeams, slots) {
  if (typeof season.fetchProGames !== 'function') return null;
  let proGames = null;
  try { proGames = await season.fetchProGames(); } catch { proGames = null; }
  if (!proGames || !Object.keys(proGames).length) return null;
  const week = capture.openWeeks(state.data)[0];
  return capture.liveWeek({
    data: state.data, weekTeams, slots, floors: state.floors, proGames,
    asOf: typeof season.weekReadAt === 'function' ? season.weekReadAt(week) : null,
  });
}

/** A per-week points number for one side, and where it came from. */
function expectedFor(g, side, ctx) {
  const proj = projectedPoints(g, side);
  if (proj !== null) return { v: proj, basis: 'Projected' };

  const id = side === 'home' ? g.homeId : g.awayId;
  const p = ctx.ppg?.get(id);
  return typeof p === 'number' ? { v: p, basis: 'Points so far' } : null;
}

/**
 * The chance the home team wins, or null when the two projections needed to
 * say anything do not exist.
 *
 * This is DERIVED. ESPN publishes projections, never a win probability, so the
 * number below is ours: the gap between two projected totals read against how
 * far this league's scores have historically landed from their projections.
 * Every panel that shows one carries a sentence saying exactly that.
 */
function homeWinChance(g, sigma) {
  const h = projectedPoints(g, 'home');
  const a = projectedPoints(g, 'away');
  if (h === null || a === null) return null;
  return forecast.winProbabilityLive(h, a, sigma, spreadLeft(g, 'home'), spreadLeft(g, 'away'));
}

/**
 * THE MATCHUP CARDS TAKE NO RED/GREEN SCALE, and the reason is in
 * `expectedFor` rather than in any judgement about cards.
 *
 * The number a card prints against an unplayed game is whatever basis was
 * available for THAT SIDE: the optimal-lineup projection when there is one,
 * this team's points per game when there is not, and nothing at all before
 * anybody has scored. So one card can hold a projection beside a season
 * average — two different kinds of number in the same column — and gathering
 * them into one array to scale is precisely the mixing js/heat.js is shaped to
 * make difficult. The basis is stated in the panel note for exactly this
 * reason, and a colour cannot state it.
 *
 * On top of that the panel is usually showing "All weeks", so the array would
 * pool the whole season; and the gmeta percentage is one number per FIXTURE,
 * not per team — there is no good end to a win chance, since 20% for one side
 * is 80% for the other, so js/heat.js's rule is that the number gets nothing
 * rather than a misleading verdict.
 *
 * Home's cards are uncoloured too, for a related reason written out there.
 */
function renderMatchups() {
  const d = state.data;
  const weeks = state.week === 'all' ? d.weeks : [Number(state.week)];
  const ctx = cardContext();
  clearPops(POP.matchups);

  $('matchupsTitle').textContent =
    state.week === 'all' ? 'Matchups — all weeks' : `Week ${state.week} matchups`;
  // The week picker lives in this panel, so the panel's heading is what names
  // the week — the summary strip below it no longer carries a heading of its own.

  const blocks = weeks
    .map((w) => {
      const games = d.byWeek.get(w) || [];
      if (!games.length) return '';
      const cards = games.map((g) => gameCard(g, ctx)).join('');
      // Only label the week when several are on screen at once.
      const head = state.week === 'all' ? `<p class="week-head">Week ${w}</p>` : '';
      return `<div class="week-block">${head}<div class="matchups">${cards}</div></div>`;
    })
    .filter(Boolean)
    .join('');

  $('matchups').innerHTML = blocks || '<div class="empty">No matchups to show.</div>';

  // An unplayed card carries a number, and a number whose basis isn't stated is
  // a number nobody can trust.
  const scoped = weeks.flatMap((w) => d.byWeek.get(w) || []);
  const upcoming = scoped.filter((g) => gameState(g) === 'upcoming');
  let basis = '';
  if (upcoming.length) {
    if (upcoming.some((g) => typeof g.homeProjected === 'number')) {
      basis = 'The number against an unplayed game is that team’s projection.';
    } else if (state.projection) {
      basis =
        'The number against an unplayed game is the most points that team’s current ' +
        'roster could be projected to score in that week.';
    } else if (ctx.ppg) {
      basis = 'With no projections available, an unplayed game shows each team’s points per game so far.';
    } else if (ctx.ranks) {
      basis = 'Nobody has scored yet, so unplayed games are compared by strength ranking.';
    }
  }
  const chance = upcoming.some((g) => homeWinChance(g, ctx.sigma) !== null)
    ? ` ${derivedCaveat()}`
    : '';
  // WHERE THE STRENGTH NUMBER CAME FROM. It used to be stated under the
  // standings table, which is gone; it belongs with the cards, which are what
  // print a projection or a strength ranking against an unplayed game. Rule 7:
  // every derived number states its basis in a panel note.
  const strength = state.strengthNote ? ` ${state.strengthNote}` : '';
  // THE FLOOR, SAID (rule 7, AUDIT §1.5): it moves every projected number on
  // these cards, so the numbers it used go with them.
  const floorSaid = state.projection ? floorSentence() : '';
  $('matchupsNote').textContent =
    (`Records are season-to-date. ${ctx.chances.size ? `${capture.LIVE_RECORD_TEXT} ` : ''}` +
    `${basis}${chance}${strength}${floorSaid ? ` ${floorSaid}` : ''}`).trim();
}

/**
 * ESPN'S BOX SCORE FOR ONE GAME (Tim, 2026-10-08, asked how a matchup should
 * give each player's numbers: "Link to ESPN"). Who scored what is ESPN's
 * screen, so a card links to it rather than rebuilding it.
 *
 * '' when there is nothing to open: demo has no league, and a bye has no game.
 *
 * THE WEEK SERVES AS BOTH PERIODS. `g.week` is ESPN's `matchupPeriodId`
 * (js/season.js), and this panel draws the regular season only — the bracket's
 * games travel apart as `playoffGames` and nothing here draws them. In the
 * regular season a matchup is one NFL week, so the scoring period is the same
 * number (measured 2026-10-08 on league 1241838: `matchupPeriods` is
 * {1:[1], 2:[2], …}). A playoff round of two weeks would break that, and is
 * the thing to solve if this panel ever draws the bracket.
 *
 * `teamId` is the home side.
 *
 * Kept on this page. Home links its own cards the same way from its own file.
 */
function boxScoreUrl(g) {
  if (!state.data || state.data.isDemo) return '';
  if (g.homeId == null || g.awayId == null) return '';
  const cfg = espn.getConfig();
  if (!cfg.leagueId || !cfg.season) return '';
  return (
    'https://fantasy.espn.com/football/boxscore' +
    `?leagueId=${encodeURIComponent(cfg.leagueId)}` +
    `&matchupPeriodId=${encodeURIComponent(g.week)}` +
    `&scoringPeriodId=${encodeURIComponent(g.week)}` +
    `&seasonId=${encodeURIComponent(cfg.season)}` +
    `&teamId=${encodeURIComponent(g.homeId)}`
  );
}

function gameCard(g, ctx) {
  const st = gameState(g);
  const bye = g.awayId === null || g.awayId === undefined;
  // NO `title` ON THE LINK, as on Trade's: js/touch-titles.js leaves controls
  // alone, so a title here would be words a phone can never show. A real
  // league keeps the link's column on every card, a bye included, so the
  // scores stay in line down the panel.
  const href = boxScoreUrl(g);
  const boxOn = !state.data.isDemo;
  const box = !boxOn
    ? ''
    : href
      ? `<a class="gbox" href="${esc(href)}" target="_blank" rel="noopener"` +
        ` aria-label="Box score on ESPN">ESPN</a>`
      : '<span class="gbox"></span>';
  const winner = winnerOf(g);

  // Winner emphasised, loser dimmed. An unplayed or in-progress game gets
  // neither, so it never reads as a settled result.
  const sideClass = (side) =>
    st !== 'final' || winner === 'tie' ? '' : ` ${winner === side ? 'win' : 'lose'}`;

  // The record as it stands now: a team whose own game is being played counts
  // it as its chance of winning (on every card it appears on, not only this
  // week's — it is the team's record, not the card's).
  const recordOf = (id) => {
    const r = ctx.records.get(id);
    if (!r) return '';
    const rec = capture.recordNow(r, ctx.chances.get(id) ?? null, { sep: EN });
    return `<span class="trec"${recTitle(rec)}>${rec.text}</span>`;
  };

  // THE PREVIEW (docs/previews-plan.md): a side's name and its number both open
  // that side's projected / scored / difference and its chance, and a click
  // goes to that team and week on Analysis. On the name and the number rather
  // than the whole side, so the record beside the name keeps its own `title`
  // (one preview per element) and the ESPN link is nobody's click but its own.
  const sideSpec = { home: sideCardSpec(g, 'home', ctx), away: sideCardSpec(g, 'away', ctx) };
  const pop = (which) => (sideSpec[which] ? statCard(sideSpec[which], { prefix: POP.matchups }) : '');

  const side = (which, name, id) =>
    `<div class="side ${which}${sideClass(which)}">
       <span class="tname"${pop(which)}>${esc(name)}</span>
       ${id == null ? '' : recordOf(id)}
     </div>`;

  const scoreCell = (which, score) => {
    if (st === 'final' || (st === 'live' && typeof score === 'number' && score > 0)) {
      const win = st === 'final' && winner === which ? ' win' : '';
      return `<div class="tscore ${which}${win}"${pop(which)}>${fmt(score)}</div>`;
    }
    const e = st === 'upcoming' ? expectedFor(g, which, ctx) : null;
    return `<div class="tscore ${which} proj"${pop(which)}>${e ? fmt(e.v) : '—'}</div>`;
  };

  let meta = '';
  let metaClass = 'gmeta';
  // The line under an unplayed game opens the two numbers it compares. It was a
  // `title` sentence; the card says the same thing in figures.
  let metaSpec = null;
  if (bye) {
    meta = 'Bye week';
  } else if (st === 'live') {
    // Half a scoreline is not a result. Say so instead of crowning anyone.
    metaClass += ' live';
    meta = 'In progress — one side still to play';
  } else if (st === 'final') {
    meta =
      winner === 'tie'
        ? 'Tied'
        : `${esc(winner === 'home' ? g.homeName : g.awayName)} by ${fmt(Math.abs(marginOf(g)))}`;
  } else {
    const h = expectedFor(g, 'home', ctx);
    const a = expectedFor(g, 'away', ctx);
    const hr = ctx.ranks?.get(g.homeId);
    const ar = ctx.ranks?.get(g.awayId);
    if (h && a) {
      const diff = h.v - a.v;
      const level = Math.abs(diff) < 0.5;
      // The margin and the percentage are the same statement twice — the
      // percentage IS that margin read against the scoring spread — so they can
      // never point opposite ways. The basis moves into the card to keep the
      // cell short; the panel note carries it for everyone else.
      const p = homeWinChance(g, ctx.sigma);
      if (p === null) {
        meta = level
          ? `${h.basis} · level`
          : `${h.basis} · ${esc(diff > 0 ? g.homeName : g.awayName)} by ${fmt(Math.abs(diff))}`;
      } else {
        meta = level
          ? `Level · ${pctText(0.5)}`
          : `${esc(diff > 0 ? g.homeName : g.awayName)} by ${fmt(Math.abs(diff))} · ` +
            `${pctText(Math.max(p, 1 - p))}`;
      }
      metaSpec = gapCardSpec(g, ctx);
    } else if (hr && ar) {
      // Week 1, nobody has scored: a ranking is the only honest comparison left.
      meta = `Strength ${ordinal(hr)} v ${ordinal(ar)}`;
    } else {
      meta = 'Upcoming';
    }
  }

  return `<div class="game ${st}${boxOn ? ' has-box' : ''}">
      ${side('home', g.homeName, g.homeId)}
      ${scoreCell('home', g.homeScore)}
      <div class="vs">–</div>
      ${bye ? '<div class="tscore away">—</div>' : scoreCell('away', g.awayScore)}
      ${bye ? '<div class="side away"><span class="tname muted">Bye</span></div>'
            : side('away', g.awayName, g.awayId)}
      <div class="${metaClass}"${metaSpec ? statCard(metaSpec, { prefix: POP.matchups }) : ''}>${meta}</div>
      ${box}
    </div>`;
}

// ---------------------------------------------------------------- head to head

/**
 * record.get(a).get(b) is team a's {w, l, t} against team b.
 * Every completed game writes both directions at once, so the matrix is always
 * symmetric: a's win is b's loss.
 */
function headToHead() {
  const ids = state.data.teams.map((t) => t.id);
  const record = new Map(
    ids.map((a) => [a, new Map(ids.map((b) => [b, { w: 0, l: 0, t: 0 }]))])
  );

  for (const g of state.data.games) {
    if (gameState(g) !== 'final') continue;
    if (g.homeId == null || g.awayId == null) continue;      // bye
    if (!record.has(g.homeId) || !record.has(g.awayId)) continue;

    const home = record.get(g.homeId).get(g.awayId);
    const away = record.get(g.awayId).get(g.homeId);
    const winner = winnerOf(g);

    if (winner === 'tie') { home.t++; away.t++; }
    else if (winner === 'home') { home.w++; away.l++; }
    else { away.w++; home.l++; }
  }

  return record;
}

/** "a:b" -> the weeks those two teams meet, in order. */
function pairWeeks() {
  const map = new Map();
  const push = (a, b, g) => {
    const key = `${a}:${b}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(g);
  };
  for (const g of state.data.games) {
    if (g.homeId == null || g.awayId == null) continue;
    push(g.homeId, g.awayId, g);
    push(g.awayId, g.homeId, g);
  }
  for (const list of map.values()) list.sort((a, b) => a.week - b.week);
  return map;
}

/**
 * Records or fixtures?
 *
 * A records matrix needs a season behind it. At week 2 seventy of its ninety
 * comparative cells are empty, and even a finished season only has 25 of the 45
 * pairings meeting more than once. Early on, the same ten-by-ten grid answers a
 * question that actually has an answer: who does everyone still have to play?
 */
function h2hMode() {
  if (state.h2hView) return state.h2hView;
  const total = state.data.games.length;
  return total && finalGames().length / total >= 0.4 ? 'records' : 'schedule';
}

/**
 * THE HEAD-TO-HEAD GRID TAKES NO RED/GREEN SCALE EITHER, in either of its two
 * modes, and the two refusals have different reasons.
 *
 * In FIXTURES mode every cell is a week number. A week number has no good end
 * at all — week 11 is not better than week 3 — so there is nothing for a scale
 * to be about.
 *
 * In RECORDS mode a cell is one team's record against one opponent, and the
 * panel's own note already says the thing that rules it out: even a finished
 * season has only 25 of its 45 pairings meeting more than once, so most cells
 * rest on a single game. A full-colour ▲ on one result is exactly the failure
 * HANDOFF rule 5 exists to prevent, and the `.pos`/`.neg` already on those
 * cells says the one thing a single game can honestly support — who won.
 *
 * The "Overall" column IS ten teams of the same kind of number, so it would
 * qualify. It is left alone because it is the standings: Home's own standings
 * table is the place that comparison is made, it is coloured there, and this
 * site does not draw the same league table twice.
 */
function renderH2H() {
  const teams = state.data.teams;
  const mode = h2hMode();
  syncSegmented('h2hView', mode);
  hidePop();

  if (!teams.length) {
    $('h2hGrid').innerHTML = '<div class="empty">No teams to compare.</div>';
    $('h2hNote').textContent = '';
    return;
  }

  const heads = shortNames(teams.map((t) => t.name));
  const cols = teams
    .map((t, i) => `<th data-sort title="${esc(t.name)}">${esc(heads[i])}</th>`)
    .join('');

  const grid = mode === 'records' ? recordsGrid(teams, cols) : scheduleGrid(teams, cols);

  $('h2hTitle').textContent = mode === 'records' ? 'Head to head' : 'Who plays who';
  $('h2hNote').innerHTML = grid.note;

  // The header cells are team names, so they change with the data. Rebuilding
  // the whole table is fine here: this only runs on a full re-render, and
  // sortable.js is re-enabled on the fresh node below.
  $('h2hGrid').innerHTML =
    `<table class="h2h"><thead><tr>${grid.head}</tr></thead><tbody>${grid.body}</tbody></table>`;
  enableSort($('h2hGrid').querySelector('table'), grid.sort);
}

// THE GRID'S CARDS ARE BUILT WHEN THEY ARE ASKED FOR, not when it is drawn. The
// grid is drawn once, as soon as the schedule is read — before the rosters that
// every projection and win chance comes from — and it is not drawn again when
// they land (that would throw away the reader's sort). A card registered at
// draw time would say "To play —" for every game still to come, for good.
// So a cell only says WHICH pairing or team it is, and js/pop.js asks
// `h2hPairSpec` / `h2hTeamSpec` for the card at the moment it is opened.
const pairAttr = (row, col) => ` data-pair="${row.id}:${col.id}" tabindex="0"`;
const teamAttr = (row) => ` data-team="${row.id}" tabindex="0"`;

function h2hPairSpec(el) {
  const [a, b] = String(el.dataset.pair || '').split(':').map(Number);
  const teams = state.data ? state.data.teams : [];
  const row = teams.find((t) => t.id === a);
  const col = teams.find((t) => t.id === b);
  if (!row || !col) return null;
  return meetingsSpec(row, col, pairWeeks().get(`${a}:${b}`) || [],
    { sigma: scoringSpread().sigma }, el.dataset.foot || '');
}

function h2hTeamSpec(el) {
  if (!state.data) return null;
  return teamCardSpec(Number(el.dataset.team), forecastAsOf(), teamFacts());
}

function recordsGrid(teams, cols) {
  const record = headToHead();

  // THE GAME BEING PLAYED counts as the row team's chance of winning it, in its
  // Overall record and in the cell against the opponent it is playing — so the
  // row still adds up to its Overall, and Overall reads as it does everywhere
  // else on the site (`capture.recordNow`). Empty off a live week.
  const chances = liveChances();
  const playing = new Map();          // teamId -> the opponent it is playing now
  if (chances.size) {
    for (const g of state.data.byWeek.get(liveNow().week) || []) {
      if (!chances.has(g.homeId) || !chances.has(g.awayId) || gameState(g) === 'final') continue;
      playing.set(g.homeId, g.awayId);
      playing.set(g.awayId, g.homeId);
    }
  }
  // Colour and sort by how far ahead the row team is, the live share included.
  // `spec` (a pairing's cell) is its card: the meetings the record is made of.
  // The basis of a decimal record then goes in the card's foot rather than a
  // `title` — one preview per number. The Overall cell has no card and keeps
  // its title, the same one every other page prints beside that record.
  const cell = (r, p, pair = '') => {
    const rec = capture.recordNow(r, p, { sep: EN });
    const ahead = 2 * rec.wins - rec.games;          // wins − losses, a tie as half each
    const cls = ahead > 0 ? 'pos' : ahead < 0 ? 'neg' : 'muted';
    const tip = pair
      ? `${pair}${rec.live ? ` data-foot="${esc(rec.title)}"` : ''}`
      : recTitle(rec);
    return `<td data-v="${ahead}" class="${cls}"${tip}>${rec.text}</td>`;
  };
  const pairs = pairWeeks();

  const body = teams
    .map((row) => {
      let w = 0, l = 0, t = 0;
      const p = chances.get(row.id) ?? null;
      const cells = teams
        .map((col) => {
          if (col.id === row.id) return '<td class="self">·</td>';
          const r = record.get(row.id).get(col.id);
          w += r.w; l += r.l; t += r.t;
          const now = p !== null && playing.get(row.id) === col.id ? p : null;
          const pair = (pairs.get(`${row.id}:${col.id}`) || []).length ? pairAttr(row, col) : '';
          if (!r.w && !r.l && !r.t && now === null) return `<td${pair}>${dash}</td>`;
          // Sort a column by how far ahead the row team is against that opponent.
          return cell(r, now, pair);
        })
        .join('');

      // The overall record is the most important number in the row, so it gets
      // at least the colour the individual cells already had.
      return `<tr>
          <td class="name"${teamAttr(row)}>${esc(row.name)}</td>
          ${cell({ w, l, t }, p)}
          ${cells}
        </tr>`;
    })
    .join('');

  return {
    head: '<th class="name" data-sort>Team</th><th data-sort>Overall</th>' + cols,
    body,
    sort: { defaultIndex: 1 },
    note:
      'Each row is a team, each column an opponent: the cell is that row team&rsquo;s ' +
      'record <em>against</em> that opponent. Green means a winning record, red a ' +
      'losing one. Blank means they haven&rsquo;t met yet. Click a header to sort ' +
      'by win differential in that column.' +
      (chances.size ? ` ${esc(capture.LIVE_RECORD_TEXT)}` : ''),
  };
}

function scheduleGrid(teams, cols) {
  const pairs = pairWeeks();
  const week = state.week === 'all' ? null : Number(state.week);

  const body = teams
    .map((row) => {
      const cells = teams
        .map((col) => {
          if (col.id === row.id) return '<td class="self">·</td>';
          const games = pairs.get(`${row.id}:${col.id}`) || [];
          if (!games.length) return `<td>${dash}</td>`;

          const weeks = games.map((g) => g.week);
          const next = games.find((g) => gameState(g) !== 'final');

          // Two teams can meet twice, and one of those meetings is often
          // already played, so the state belongs on the week number rather
          // than on the cell.
          // The selected week wins over "already played": finding this week's
          // fixture in the grid is the reason to look at it.
          const label = games
            .map((g) => {
              const cls = g.week === week ? 'now' : gameState(g) === 'final' ? 'done' : '';
              return cls ? `<span class="${cls}">${g.week}</span>` : String(g.week);
            })
            .join(', ');

          // Sorting a column puts the teams who play that opponent soonest
          // first, which is the only ordering a fixture list can usefully have.
          const sortKey = next ? next.week : weeks[weeks.length - 1];
          // The card: each meeting's score, or its chance if it is still to
          // come; a click opens that week. (It was a `title` that repeated the
          // two names and the week numbers the cell already shows.)
          return `<td data-v="${sortKey}" class="${next ? '' : 'done'}"${pairAttr(row, col)}>${label}</td>`;
        })
        .join('');

      return `<tr><td class="name"${teamAttr(row)}>${esc(row.name)}</td>${cells}</tr>`;
    })
    .join('');

  return {
    head: '<th class="name" data-sort>Team</th>' + cols,
    body,
    sort: { defaultIndex: 0, defaultAsc: true },
    note:
      'Each cell is the week that row team plays that opponent — the whole season ' +
      'of fixtures at once. Dimmed weeks are already played; the week you have ' +
      'selected above is highlighted. Records take over from fixtures here once ' +
      'about 40% of the season has been played, or switch now with the buttons above.',
  };
}

// -------------------------------------------------------------------- forecast
//
// Four questions in one panel: what is my next matchup, what are the ones after
// it, what are my chances in each, and how many games am I likely to win.
//
// THE WIN CHANCE IS NOT ESPN'S. ESPN publishes projections; it publishes no win
// probability through any endpoint a page like this can read. Every percentage
// on this page is derived by forecast.js from two projected totals and the
// spread this league's scores have shown around their projections, and every
// panel that prints one carries derivedCaveat() saying exactly that.

/**
 * The week the forecast is made from: the first one still open.
 *
 * The demo season is 100% played, so on live data this is simply the next
 * unplayed week, and in the demo it is whichever week the picker is on. That
 * makes the demo a backtest — the identical code path, run against real
 * projections, with the real results sitting underneath it.
 */
function forecastAsOf() {
  const d = state.data;
  if (!d || !d.weeks.length) return 0;
  // Replaying: the week is a recorded fact, not something to re-derive. Reading
  // it back off the stored games would agree on live data and quietly disagree
  // on demo, where "as of" follows the week picker rather than the results.
  if (state.replay) return state.replay.week;
  if (d.isDemo) return state.week === 'all' ? d.weeks[0] : Number(state.week);
  // Live: the first week still open. The connection bar files its reading
  // under the same number, which is why the rule is shared.
  return capture.liveAsOf(d);
}

/** Is this game still ahead of the point the forecast is made from? */
function isRemaining(g, asOf) {
  return state.data.isDemo ? g.week >= asOf : gameState(g) !== 'final';
}

/**
 * The per-team scoring spread, and whether it was measured or assumed.
 *
 * Only banked games feed it: a forecast may not learn from the results it is
 * being asked to forecast. ESPN's matchup payload carries no projections, so on
 * live data each score is set against its STARTED lineup's projection for that
 * week (`state.started`, read with the rosters). Below twelve team-weeks this
 * falls back to forecast.js's default, and says which it did.
 *
 * `capture.leagueSpread` is the same call the Summary page and the connection
 * bar's reading make, with the same inputs — the reason the two pages' title
 * chances now agree.
 */
function scoringSpread() {
  // Sigma is LEARNED FROM RESULTS, so it moves as the season goes on. Replaying
  // week 3 with the spread measured in week 12 would re-forecast the past with
  // knowledge it did not have — a subtler version of the same mistake as
  // showing today's projections against an old schedule. Every snapshot carries
  // the figure that was in force when it was taken.
  if (state.replay && typeof state.replay.sigma === 'number') {
    return {
      sigma: state.replay.sigma,
      calibrated: Boolean(state.replay.sigmaCalibrated),
      sample: state.replay.sigmaSample || 0,
    };
  }
  const asOf = forecastAsOf();
  return capture.leagueSpread(state.data, (g) => !isRemaining(g, asOf), state.started);
}

/** The sentence that stops a derived number being read as ESPN's own. */
function derivedCaveat() {
  const { sigma, calibrated, sample } = scoringSpread();
  const basis = calibrated
    ? `, measured from ${plural(sample, 'completed team-week')} in this league.`
    : ` — assumed, because ${
        sample
          ? `only ${plural(sample, 'completed team-week')} carries`
          : 'no completed game here carries'
      } a projection to measure it from.`;
  return (
    'Win chances are worked out here, not published by ESPN: ESPN gives projections, ' +
    `never odds. Each one is the projected gap read against a ${fmt(sigma)}-point ` +
    `per-team scoring spread${basis}`
  );
}

/** Where the projected team totals came from, and what they cannot know. */
function projectionCaveat(lastWeek) {
  if (!state.projection) {
    return state.data.isDemo
      ? 'Team totals are the projections ESPN carried for those games at the time.'
      : '';
  }
  // A bye "sits down on its own" only without a floor; with one, a slot left
  // below the wire's figure is lifted to it (AUDIT §1.5).
  const floorSaid = floorSentence();
  return (
    'Team totals are ESPN’s own projection for that week — the same number the ESPN ' +
    'site shows under a lineup paged forward to it — with the best legal lineup filled ' +
    'rather than the one currently set, so a bench player projected above a starter is ' +
    'counted as starting. ' +
    (floorSaid
      ? `Players on bye are projected zero by ESPN, so the best lineup starts someone else ` +
        `where it can. ${floorSaid} `
      : 'Players on bye are projected zero by ESPN, so they sit down on their own. ') +
    'It is still a snapshot of the rosters as they stand today: the week ' +
    `${lastWeek} line is the squad owned now, not the one that will be owned then.`
  );
}

/** The positional floor behind the projection, in `floor.describeFloors`' words, or ''. */
function floorSentence() {
  // Only on the live projection it was applied to: a replayed reading and the
  // demo carry no floor, and must not be described as though they did.
  if (state.replay || !state.data || state.data.isDemo) return '';
  return describeFloors(state.floors, { week: state.floorWeek });
}

/**
 * The team the forecast is about.
 *
 * An explicit pick wins. Otherwise it follows whoever you are, so the panel
 * opens on your own season without being asked and moves with you if you set
 * yourself later — but stays put once you have deliberately looked at someone
 * else. Falling back to the first team rather than nothing matters: every
 * team's projection is already computed, so there is no reason to show an
 * empty panel just because nobody has said who they are.
 */
function forecastTeam() {
  const d = state.data;
  if (!d || !d.teams.length) return null;
  const picked = d.teams.find((t) => t.id === state.forecastTeamId);
  if (picked) return picked;
  const mine = d.teams.find((t) => t.id === state.myTeamId);
  return mine || d.teams[0];
}

/** Fill the "Forecast for" menu, marking which one is you. */
function renderForecastPicker() {
  const sel = $('forecastTeam');
  const current = forecastTeam();
  sel.innerHTML = (state.data?.teams || [])
    .map(
      (t) =>
        `<option value="${t.id}"${t.id === current?.id ? ' selected' : ''}>` +
        `${esc(t.name)}${t.id === state.myTeamId ? ' (you)' : ''}</option>`
    )
    .join('');
  if (current) sel.value = String(current.id);
}

/** One team's games, split into what is banked and what is still ahead. */
function forecastGames(teamId, asOf) {
  const remaining = [];
  const banked = { w: 0, l: 0, t: 0 };

  for (const g of state.data.games) {
    if (g.homeId == null || g.awayId == null) continue;      // bye: no opponent
    const mineHome = g.homeId === teamId;
    if (!mineHome && g.awayId !== teamId) continue;

    if (isRemaining(g, asOf)) {
      remaining.push({
        g,
        mineHome,
        oppName: mineHome ? g.awayName : g.homeName,
        mine: projectedPoints(g, mineHome ? 'home' : 'away'),
        theirs: projectedPoints(g, mineHome ? 'away' : 'home'),
      });
      continue;
    }

    const winner = winnerOf(g);
    if (winner === null) continue;                            // in progress
    if (winner === 'tie') banked.t++;
    else if ((winner === 'home') === mineHome) banked.w++;
    else banked.l++;
  }

  remaining.sort((a, b) => a.g.week - b.g.week);
  // WINS BANKED WITH A TIE AS HALF A WIN — the simulation's rule
  // (`h.wins += 0.5`) and standingsKey's. Expected wins, the 80% range and the
  // histogram used `banked.w` alone, so a 2-0-1 team read half a win short of
  // "Proj. wins" in the panel below (AUDIT §1.6). His league's matchup tie
  // breaker is None, so ties stand.
  const bankedWins = banked.w + banked.t / 2;
  return { remaining, banked, bankedWins };
}

function renderForecast() {
  const d = state.data;
  if (!d) return;

  const table = $('forecastTable');
  const tbody = table.querySelector('tbody');
  const stats = $('forecastStats');
  const chart = $('forecastChart');
  const team = forecastTeam();
  const isMine = Boolean(team) && team.id === state.myTeamId;

  renderForecastPicker();
  clearPops(POP.forecast);
  hidePop();
  // The picker names the team too, but a heading that reads "Season forecast"
  // alone loses the one word you scan for when flicking between teams.
  $('forecastTitle').textContent = team
    ? `${isMine ? 'My season' : 'Season forecast'} — ${team.name}`
    : 'Season forecast';

  // The two point columns are "You"/"Them" only when it really is you.
  $('thForecastMine').textContent = isMine ? 'You' : 'Them';
  $('thForecastTheirs').textContent = isMine ? 'Them' : 'Opp';

  const blank = (reason, note) => {
    stats.innerHTML = '';
    tbody.innerHTML = `<tr class="empty-row"><td colspan="8">${reason}</td></tr>`;
    chart.innerHTML = '';
    syncChartView('forecastView', state.forecastView, false);
    setKey('forecastKey', '');
    $('forecastNote').innerHTML = note;
    resort(table);
  };

  if (!team) {
    blank(
      'No teams in this league yet, so there is no season to forecast.',
      'This panel lists every matchup a team has left, a win chance for each, and the ' +
      'spread of season win totals they add up to.'
    );
    return;
  }

  const asOf = forecastAsOf();
  const { remaining, banked, bankedWins } = forecastGames(team.id, asOf);

  if (!remaining.length) {
    blank(
      d.isDemo
        ? `Week ${asOf} is the last week of the demo season, and it is already played, ` +
          'so there is nothing left to forecast. Step the week picker back to forecast ' +
          'from an earlier point in the season.'
        : 'Every game on this schedule has been decided, so there is nothing left to forecast.',
      `Final record ${recordText(banked)}.`
    );
    return;
  }

  const sigma = scoringSpread().sigma;

  const rows = remaining.map((r) => ({
    ...r,
    p:
      r.mine !== null && r.theirs !== null
        ? forecast.winProbabilityLive(
            r.mine, r.theirs, sigma,
            spreadLeft(r.g, r.mineHome ? 'home' : 'away'),
            spreadLeft(r.g, r.mineHome ? 'away' : 'home'))
        : null,
  }));

  const probs = rows.map((r) => r.p).filter((p) => Number.isFinite(p));
  const missing = rows.length - probs.length;
  const nextWeek = rows[0].g.week;
  const lastWeek = rows[rows.length - 1].g.week;

  // Banked wins alone are not a forecast. Printing them as "expected wins" with
  // an 80% range of exactly themselves would report certainty about a season
  // with games left in it.
  if (!probs.length) {
    // state.strengthNote is empty only while the roster read is still in
    // flight, so this can tell "not yet" from "not going to happen" instead of
    // reporting a failure that has not occurred.
    const pending = !d.isDemo && !state.strengthNote;
    blank(
      pending
        ? 'Working out what every roster is projected to score…'
        : `${plural(rows.length, 'game')} left to play, but no projection to put against ` +
          'any of them, so there is nothing to forecast from.' +
          (d.isDemo ? '' : ' Reload the page to try again.'),
      pending
        ? 'Reading this week’s rosters from ESPN.'
        : `${recordText(banked)} so far. ` +
          (d.isDemo
            ? 'These games carry no projections, so there is nothing to forecast from.'
            : 'ESPN’s matchup feed carries no projected scores, and this league’s rosters ' +
              'could not be read, which is where the projections would otherwise come from. ' +
              'Reload the page to try the roster read again.')
    );
    return;
  }

  // THE RED/GREEN SCALE, ON ALL THREE NUMERIC COLUMNS, WITH TWO DIFFERENT
  // COMPARISON GROUPS — because this table is about ONE team, and "compared
  // with what?" has a different honest answer for a chance and for a total.
  //
  //   Win % — against THIS TEAM'S OWN REMAINING GAMES. It is the only column
  //     here that is comparable across weeks, and the reason is worth stating:
  //     a win chance is a ratio of two projections FROM THE SAME WEEK, so
  //     everything that makes a week low-scoring for everybody has already
  //     cancelled out of it. Green is one of this team's better chances, red
  //     one of its worse.
  //
  //   You / Opp (the two projected totals) — against THE TEN TEAMS THAT WEEK
  //     (docs/colour-plan.md, 2026-10-08), one scale per row. Down this table
  //     they would be a trap: both move with the week as much as with the
  //     opponent, so a squad with three starters on bye in week 9 would read
  //     red, reporting the NFL calendar as a weakness in the roster. Across the
  //     league inside one week the calendar is the same for everybody and
  //     cancels out — the comparison the Stats page's Opp proj column makes.
  //     Opp is INVERTED: a low projection across the table is the good news.
  //
  // data-v is omitted, never blanked, so a missing projection sinks to the
  // bottom whichever way the column is sorted.
  const weekScales = new Map();
  const weekScale = (w, invert) => {
    const key = `${w}:${invert ? 1 : 0}`;
    if (!weekScales.has(key)) {
      const all = (d.byWeek.get(w) || [])
        .filter((g) => g.homeId != null && g.awayId != null)
        .flatMap((g) => [projectedPoints(g, 'home'), projectedPoints(g, 'away')])
        .filter((v) => v !== null);
      weekScales.set(key, heatScale(all, { invert }));
    }
    return weekScales.get(key);
  };
  const pts = (v, w, name, invert) => {
    if (v === null) return `<td>${dash}</td>`;
    const scale = weekScale(w, invert);
    const h = heatOf(v, scale);
    // The card: the number, what the league averages that week, where it
    // stands. No `title` — one preview per number.
    const card = statCard({
      title: name,
      sub: `Week ${w} projection`,
      rows: [
        { label: 'Projected', value: fmt(v) },
        ...(h ? [
          { label: 'League average that week', value: h.avgText },
          { label: 'Among the ten teams', value: h.standing },
        ] : []),
      ],
    }, { prefix: POP.forecast });
    return `<td data-v="${v}"${h ? ` class="${h.cls}"` : ''}${card}>${fmt(v)}${heatMarkHtml(h)}</td>`;
  };
  //
  // `PCT_MIN_SPREAD`, not the points default: these are probabilities printed
  // as whole per cent. A run-in where every game sits between 49% and 51% is a
  // run-in with nothing to say, and should draw nothing.
  const heatWin = heatScale(rows.map((r) => r.p), {
    minSpread: PCT_MIN_SPREAD,
    fmt: (v) => `${Math.round(v * 100)}%`,     // the average, as the column prints it
  });
  const W_WIN = 'this team’s remaining games';
  const facts = teamFacts();
  const popFc = { prefix: POP.forecast };
  const mineLabel = isMine ? 'You' : team.name;

  // TITLE ± AND LAST ±. Filled from what is already worked out for this team
  // and this season; anything else is "…" until runSwings() gets to it, which
  // starts only once the simulation panel has its own answer.
  const swingInputs = simInputs();
  const swingId = swingInputs ? swingKey(swingInputs, team.id) : null;
  if (!state.swing || state.swing.key !== swingId) {
    state.swingToken++;
    state.swing = null;
  }
  // A phone shows one of the two: the one the Trade page's goal is set to.
  table.classList.toggle('goal-last', tradePrefs.get('goal', 'title') === 'last');
  const simFailed = Boolean(swingInputs) && state.sim?.key === swingInputs.key && !state.sim.result;

  tbody.innerHTML = rows
    .map((r) => {
      const w = r.g.week;
      const gap = r.mine !== null && r.theirs !== null ? round1(r.mine - r.theirs) : null;
      // THE WIN % CARD (docs/previews-plan.md): the two projections, the gap
      // between them and the chance it comes to — the figures, where a `title`
      // used to describe the method. Its last line is where this chance stands
      // among the team's games left, in plain words (never standard deviations).
      const h = heatOf(r.p, heatWin, { what: W_WIN });
      const oppId = r.mineHome ? r.g.awayId : r.g.homeId;
      const chance =
        r.p === null
          ? `<td>${dash}</td>`
          : `<td data-v="${r.p}"${h ? ` class="${h.cls}"` : ''}${statCard({
            title: 'Win chance',
            sub: `Week ${w} · vs ${r.oppName}`,
            rows: [
              { label: mineLabel, note: 'projected', value: fmt(r.mine) },
              { label: r.oppName, note: 'projected', value: fmt(r.theirs) },
            ],
            totals: [{ label: 'Gap', value: signed(gap) }],
            total: { label: 'Win chance', ...pctValue(r.p) },
            foot: h ? h.words : '',
            href: teamHref(team.id, w),
            hrefLabel: 'Open roster',
          }, popFc)}>${pctText(r.p)}${heatMarkHtml(h)}</td>`;

      return `<tr${w === nextWeek ? ' class="now"' : ''}>
          <td data-v="${w}">${w}</td>
          <td class="name"${teamCard(oppId, w, facts, POP.forecast)}>${esc(r.oppName)}</td>
          <td class="left muted" data-v="${r.mineHome ? 1 : 0}">${r.mineHome ? 'Home' : 'Away'}</td>
          ${pts(r.mine, w, team.name, false)}
          ${pts(r.theirs, w, r.oppName, true)}
          ${chance}
          ${swingCells(w, swingState(swingInputs, team.id, w, simFailed))}
        </tr>`;
    })
    .join('');
  resort(table);

  // VISIBLE: only what changes what a number means — that the comparison here
  // is this team against itself rather than against the league, which nobody
  // would assume. The thresholds go in the tucked note with the method, which
  // is the split the Stats page already uses and what keeps the panel from
  // gaining ninety words of prose.
  // The comparison group is the whole point here and stays: Win % is measured
  // against THIS team's own remaining games, not the league, and nobody would
  // assume that. The points are the other way about — the league, one week at
  // a time — and the opponent's column is turned over, which is the second
  // thing nobody would assume. The rest went into `heatPara` with the method.
  const ptsShaded = [...weekScales.values()].some(Boolean);
  const ptsKey = ptsShaded
    ? ' Points: against the league that week; a weaker opponent is green.'
    : '';
  setKey('forecastKey', heatWin
    ? '<strong>Win %</strong>: against its <em>own</em> remaining games, green a better chance.' +
      `${ptsKey} Ends ▲▼.`
    : ptsShaded
      ? `<strong>Win %</strong> is not shaded: games left are near even.${ptsKey}`
      : '<strong>Nothing is shaded</strong>: every game left is about the same chance.');

  const dist = forecast.winTotalDistribution(probs, bankedWins);
  const range = forecast.credibleRange(dist, 0.8);
  const expected = forecast.expectedWins(probs, bankedWins);

  // THE TWO SURVIVORS OF THE STANDINGS TABLE, and the only two worth keeping:
  // where this team sits right now, which is the one row of the table that is
  // about you, and how hard its run-in is, which ESPN does not publish at all.
  // Both are about the SELECTED team, so neither rebuilds a league table.
  const place = tablePlaces(asOf).get(team.id) || null;
  const sos = remainingSos()?.get(team.id) || null;

  // EVERY TILE OPENS WHAT IT IS MADE OF (docs/previews-plan.md). Six small
  // cards, each a list a reader can add up against the figure on the tile.
  const rangeText = range ? (range.lo === range.hi ? `${range.lo}` : `${range.lo}${EN}${range.hi}`) : '—';
  const decided = d.games
    .filter((g) => g.homeId != null && g.awayId != null &&
      (g.homeId === team.id || g.awayId === team.id) && !isRemaining(g, asOf) && winnerOf(g) !== null)
    .sort((a, b) => a.week - b.week);
  const oppOf = (g) => (g.homeId === team.id
    ? { id: g.awayId, name: g.awayName } : { id: g.homeId, name: g.homeName });
  const tiles = [
    ['Place now', place ? `${ordinal(place.place)}<span class="muted"> of ${place.of}</span>` : '—',
      place && {
        title: 'Place now',
        sub: team.name,
        rows: [
          { label: 'Record', value: recordText(place.rec) },
          { label: 'Points for', value: fmt(place.pf) },
        ],
        total: { label: 'Place', value: `${ordinal(place.place)} of ${place.of}` },
        foot: 'Ordered by wins, a tie as half a win, then points for.',
      }],
    ['Banked', recordText(banked), decided.length && {
      title: 'Banked',
      sub: team.name,
      head: ['Wk', '', ''],
      rows: decided.map((g) => {
        const home = g.homeId === team.id;
        const winner = winnerOf(g);
        return {
          lead: g.week,
          label: winner === 'tie' ? 'Tied' : (winner === 'home') === home ? 'Won' : 'Lost',
          note: `v ${oppOf(g).name}`,
          value: `${fmt(home ? g.homeScore : g.awayScore)}${EN}${fmt(home ? g.awayScore : g.homeScore)}`,
        };
      }),
      total: { label: 'Record', value: recordText(banked) },
    }],
    ['Games left', String(rows.length), {
      title: 'Games left',
      sub: team.name,
      head: ['Wk', '', ''],
      rows: rows.map((r) => ({ lead: r.g.week, label: r.oppName, value: r.mineHome ? 'Home' : 'Away' })),
      total: { label: 'Games left', value: String(rows.length) },
    }],
    ['Run-in', sos ? `${ordinal(sos.rank)}<span class="muted"> hardest of ${sos.of}</span>` : '—',
      sos && {
        title: 'Run-in',
        sub: 'opponents still to play',
        head: ['Wk', '', 'Strength'],
        rows: d.games
          .filter((g) => gameState(g) !== 'final' && g.homeId != null && g.awayId != null &&
            (g.homeId === team.id || g.awayId === team.id))
          .sort((a, b) => a.week - b.week)
          .map((g) => ({ lead: g.week, label: oppOf(g).name, value: fmt(state.strength.get(oppOf(g).id)) })),
        totals: [{ label: 'Average', value: fmt(sos.mean) }],
        total: { label: 'Rank', value: `${ordinal(sos.rank)} hardest of ${sos.of}` },
      }],
    ['Expected wins', fmt(expected), {
      title: 'Expected wins',
      sub: 'banked wins plus each chance',
      head: ['Wk', '', ''],
      rows: [
        { lead: '', label: 'Banked', value: fmt(bankedWins) },
        ...rows.filter((r) => Number.isFinite(r.p)).map((r) => ({
          lead: r.g.week, label: r.oppName, note: pctText(r.p).replace(/&lt;/g, '<').replace(/&gt;/g, '>'),
          value: `+${r.p.toFixed(2)}`,
        })),
      ],
      total: { label: 'Expected wins', value: fmt(expected) },
    }],
    ['80% range', rangeText, range && {
      title: '80% range',
      sub: 'final win totals',
      rows: dist
        .filter((x) => x.wins >= range.lo && x.wins <= range.hi)
        .map((x) => ({ label: plural(x.wins, 'win'), ...pctValue(x.p) })),
      total: { label: `${rangeText} wins`, ...pctValue(range.p) },
    }],
  ];
  stats.innerHTML = tiles
    .map(([k, v, spec]) =>
      `<div class="stat"${spec ? statCard(spec, popFc) : ''}>` +
      `<div class="k">${k}</div><div class="v">${v}</div></div>`)
    .join('');

  // Percentages, not 0..1 probabilities: the y-axis tick formatter prints one
  // decimal place, so a 0..1 axis renders as 0, 0.1, 0.2 and reads as broken.
  //
  // TWO VIEWS OF THE SAME BARS. "At least N" is every bar from N upwards added
  // together, so it starts at 100% and steps down. Same bins, same height, same
  // margins: the drawing does not move when the view changes, only the bars.
  const atLeast = state.forecastView === 'atleast';
  const each = dist.map((x) => x.p * 100);
  syncChartView('forecastView', state.forecastView, true);
  histogram(chart, {
    bins: dist.map((x) => String(x.wins)),
    counts: atLeast ? runningTotal(each, true) : each,
    yLabel: 'Chance (%)',
    height: 240,
    tipFor: (i, bin, v) => ({
      title: `${atLeast ? 'At least' : 'Exactly'} ${bin} ${Number(bin) === 1 ? 'win' : 'wins'}`,
      value: barPct(v),
      name: 'chance',
    }),
    // The expected win total (the Expected wins tile) as the dashed Avg line.
    ref: (() => {
      const at = barsAt(dist.map((x) => x.wins), expected);
      return at === null ? undefined : { at, label: `Avg ${fmt(expected)}`, value: fmt(expected), name: 'avg wins' };
    })(),
  });

  const played = banked.w + banked.l + banked.t;
  const timing = d.isDemo
    ? `The demo season is already complete, so this is the forecast as it stood before ` +
      `week ${asOf} was played — the same model, run where the results can be checked against it.`
    : 'Weeks already decided are banked; everything still open is forecast.';

  const shape = range
    ? `Each bar is a final win total and its height is the chance of finishing on ` +
      `${atLeast ? 'at least' : 'exactly'} that many. ${range.lo === range.hi ? `${range.lo} wins alone holds` : `The ${range.lo}${EN}${range.hi} band holds`} ` +
      `${pctText(range.p)} of it, which is how wide the honest answer is.`
    : '';

  const gaps = missing
    ? `${plural(missing, 'game')} ${missing === 1 ? 'has' : 'have'} no projection on one ` +
      'side, so they are listed but left out of the chart and the expected total.'
    : '';

  // The basis of the two figures that used to be columns of a standings table.
  const standing = [
    place
      ? `<strong>Place now</strong> is where ${esc(team.name)} sits after the ` +
        `${plural(played, 'game')} banked above, in this league’s own order — wins, with a tie ` +
        `as half a win, then points for. It is the same rule the simulation seeds the bracket ` +
        `on. The full league table is deliberately not repeated on this site: ESPN’s own app ` +
        `already shows it.`
      : '',
    sos
      ? `<strong>Run-in</strong> ranks the average strength of the opponents this team has ` +
        `still to play — 1 is the hardest of ${sos.of}, and this one averages ` +
        `${fmt(sos.mean)} on that measure. ${state.strengthNote}`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  // The scale's thresholds, in per cent, tucked with the rest of the method so
  // a shaded cell can be checked by hand. `unit: false` because these are
  // probabilities, not points — " pts" after a percentage would be nonsense.
  const heatPara = heatWin
    ? `<strong>The colours.</strong> ${describeHeat(heatWin, {
      what: 'this team’s other remaining games', unit: false,
      high: 'one of its better chances', low: 'one of its worse',
    })} A win chance can be compared from week to week because it is a ratio of two ` +
      'projections from the same week, so everything that makes a week low-scoring for ' +
      'everybody has already cancelled out of it.'
    : '';
  // The two points columns: a different group, said separately so it is still
  // said when Win % has nothing to shade.
  const ptsPara = ptsShaded
    ? '<strong>The two points columns</strong> are shaded against every team’s projection in ' +
      'that same week, not against this team’s other weeks: down the table they rise and fall ' +
      'with the week as much as with the opponent, and a bye week would read as a weak roster. ' +
      'Green is a projection well above the league’s that week for this team, and well below ' +
      'it for the opponent — an easier game. A figure opens the week’s average and where it stands.'
    : '';

  const swingPara =
    '<strong>Title ± and Last ±</strong> are how far this team’s title chance and its chance ' +
    'of finishing last move if it wins that game rather than loses it. The rest of the season ' +
    `is played out ${commas(mustWin.SWING_RUNS)} times each way, with every other game falling ` +
    'the same in both, so the gap is the game and not the luck; it still wobbles by about ' +
    'half a point. Regular-season games only, and a game being played is left blank. A phone ' +
    'shows the one your Trade page goal is set to; the figure opens both.';

  $('forecastNote').innerHTML = [
    `${esc(team.name)} — ${plural(played, 'game')} banked at ${recordText(banked)}` +
      // Rule 7: the tie is in Expected wins now, so say how it counts.
      `${banked.t ? ' (a tie counts as half a win)' : ''}, ` +
      `${plural(rows.length, 'game')} from week ${nextWeek} to week ${lastWeek} still to play. ${timing}` +
      // Only explain whose season this is when nobody has said who YOU are.
      // Once you have, picking another team is a deliberate act and needs no
      // apology for itself.
      (isMine || state.myTeamId != null
        ? ''
        : ' Nobody is set as you, so this opens on the first team — set yourself in the ' +
          '“You are” menu in the connection bar, or pick any team above.'),
    standing,
    shape,
    heatPara,
    ptsPara,
    swingPara,
    derivedCaveat(),
    projectionCaveat(lastWeek),
    gaps,
  ]
    .filter(Boolean)
    .map((s) => `<p>${s}</p>`)
    .join('');
}

// ------------------------------------------------- which games swing the season
//
// Title ± and Last ±, the forecast table's last two columns: this team's title
// chance and last-place chance if it wins that game, less the same two if it
// loses it. js/must-win.js plays the season out both ways on the simulation's
// own inputs and seed; this is the scheduling and the cells.
//
// TWENTY RUNS FOR A TEN-GAME RUN-IN, so it is kept off the critical path: it
// starts only after the simulation panel has painted, and takes one run per
// task so the page stays live while the cells fill in.

const tradePrefs = scope('trade');

/**
 * What a worked-out swing depends on: the team, and everything the simulation
 * depends on except its run count (these runs have their own, SWING_RUNS).
 */
function swingKey(inputs, teamId) {
  return JSON.stringify([teamId, inputs.asOf, ...inputs.keyParts]);
}

/**
 * One game's cells: a swing, 'wait' while it is being worked out, or null for
 * a game with none — in progress, no projection, or no season to play out.
 */
function swingState(inputs, teamId, week, simFailed) {
  if (!inputs || !inputs.playable || simFailed) return null;
  const game = inputs.games[mustWin.gameIndex(inputs.games, teamId, week)];
  if (!mustWin.canForce(game, teamId)) return null;
  const cells = state.swing ? state.swing.cells : null;
  return cells && cells.has(week) ? cells.get(week) : 'wait';
}

/** A change in a chance, in percentage points to a tenth: "+9.2%", "−5.0%". */
function swingText(v) {
  const n = Math.round(v * 1000) / 10;
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;
}

/** The inside of one swing cell, and the value it sorts on (null = bottom). */
function swingCell(week, sw, which) {
  if (sw === 'wait') return { v: null, html: '<span class="muted">…</span>' };
  const v = sw ? sw[which] : null;
  if (v === null) return { v: null, html: '' };
  // A button in all but tag: the figure opens where it comes from.
  return {
    v,
    html: `<span class="sw-v" tabindex="0" role="button" data-swing="${week}">${swingText(v)}</span>`,
  };
}

function swingCells(week, sw) {
  return ['title', 'last']
    .map((which) => {
      const c = swingCell(week, sw, which);
      return `<td class="sw-${which}" data-swing-week="${week}"${c.v === null ? '' : ` data-v="${c.v}"`}>${c.html}</td>`;
    })
    .join('');
}

/** Put one finished game into the table as it stands, without a re-render. */
function paintSwing(week, sw) {
  for (const which of ['title', 'last']) {
    const td = $('forecastTable').querySelector(`td.sw-${which}[data-swing-week="${week}"]`);
    if (!td) continue;
    const c = swingCell(week, sw, which);
    td.innerHTML = c.html;
    if (c.v === null) td.removeAttribute('data-v');
    else td.setAttribute('data-v', String(c.v));
  }
}

/**
 * Work out every game's swing for the forecast team, a slice per task.
 *
 * Called when the simulation panel paints, so the base run is never behind
 * this. A fill for another team or another season is dropped by the token,
 * which renderForecast() also bumps the moment the key stops matching.
 *
 * Each forced run is taken SWING_SLICE seasons at a time and pooled, so no one
 * task holds the page; slice k of the win and slice k of the loss share a
 * seed, which is what keeps the gap between them the game and not the luck.
 */
function runSwings(inputs) {
  const team = forecastTeam();
  if (!team) return;
  const key = swingKey(inputs, team.id);
  if (state.swing && state.swing.key === key) return;

  const token = ++state.swingToken;
  const job = { key, cells: new Map() };
  state.swing = job;

  const todo = inputs.games
    .map((g, index) => ({ g, index }))
    .filter(({ g }) => mustWin.canForce(g, team.id))
    .sort((a, b) => a.g.week - b.g.week);
  const slices = Math.ceil(mustWin.SWING_RUNS / mustWin.SWING_SLICE);

  let i = 0;          // which game
  let k = 0;          // which slice of it: win and loss alternate
  let wins = [];
  let losses = [];
  const step = () => {
    if (token !== state.swingToken || !state.data) return;
    if (i >= todo.length) {
      // Only now, so a table sorted on one of these does not reshuffle under
      // the reader a row at a time.
      resort($('forecastTable'));
      return;
    }
    const { g, index } = todo[i];
    const opts = { runs: mustWin.SWING_SLICE, seed: SIM_SEED + (k >> 1) };
    (k % 2 ? losses : wins).push(mustWin.chancesIf(inputs, team.id, index, k % 2 === 0, opts));
    if (++k === slices * 2) {
      const sw = mustWin.swingOf(mustWin.pooled(wins), mustWin.pooled(losses), slices * mustWin.SWING_SLICE);
      job.cells.set(g.week, sw);
      paintSwing(g.week, sw);
      i++;
      k = 0;
      wins = [];
      losses = [];
    }
    setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

// --------------------------------------------------------------- rest of season
//
// The games left as two-way picks, every team's chances with them, and what
// this week is worth to the forecast team (docs/december-wave-plan.md, B). The
// figures are js/playoff-race.js's; this is the scheduling and the drawing.
//
// TWO RUNS AT MOST, one a task: the season with no picks, kept until something
// that changes it does, and the season with the picks. Always 10,000 seasons,
// whatever Simulate season is set to, so the two are the same luck.

/** A whole per cent as plain text, for a card's own escaping. */
const pctPlain = (p) => pctText(p).replace('&lt;', '<').replace('&gt;', '>');

function renderRace() {
  const d = state.data;
  if (!d) return;
  const r = state.race;
  const inputs = simInputs();
  // Nothing left to pick: the box is not there at all.
  const over = !inputs || !inputs.games.length || !inputs.playoff ||
    (state.sim?.key === inputs.key && !state.sim.result);
  $('racePanel').hidden = over;
  if (over) { r.token++; r.base = r.picked = null; return; }

  // Another league's picks are about other people.
  const league = JSON.stringify([d.isDemo, d.leagueName]);
  if (r.league !== league) { r.league = league; r.picks = {}; r.week = null; }

  const key = JSON.stringify([inputs.asOf, ...inputs.keyParts]);
  // In a week under way whose score so far could not be read, only the
  // schedule knows which games have started.
  const live = d.isDemo ? new Set()
    : new Set(d.games.filter((g) => gameState(g) === 'live').map(race.gameKey));
  const games = race.raceGames(inputs, r.picks, live);
  const picks = race.livePicks(games);

  const wait = (msg) => {
    $('raceMsg').textContent = msg;
    $('raceMsg').hidden = false;
    $('raceBody').hidden = true;
    $('raceClear').disabled = true;
  };
  if (!inputs.playable) {
    r.token++;
    r.base = null;
    return wait(!d.isDemo && !state.strengthNote ? 'Reading projections…' : 'No projections to play the season from.');
  }
  if (!r.base || r.base.key !== key) {
    wait('Simulating…');
    // After the simulation panel's own answer is on screen, never before it.
    if (state.sim?.key === inputs.key) {
      const token = ++r.token;
      setTimeout(() => {
        if (token !== r.token) return;
        r.base = { key, sim: race.raceRun(inputs, [], { seed: SIM_SEED }) };
        r.picked = null;
        renderRace();
      }, 0);
    }
    return undefined;
  }
  if (!r.base.sim || !r.base.sim.record || !r.base.sim.record.rounds) {
    $('racePanel').hidden = true;      // no bracket: there is no race to show
    return undefined;
  }

  // The run with the picks. Until it is in, the last figures stay up.
  const pickKey = JSON.stringify([key, picks]);
  if (!Object.keys(picks).length) { r.token++; r.picked = null; }
  else if (!r.picked || r.picked.key !== pickKey) {
    const token = ++r.token;
    setTimeout(() => {
      if (token !== r.token) return;
      r.picked = { key: pickKey, sim: race.raceRun(inputs, games, { seed: SIM_SEED }) };
      renderRace();
    }, 0);
  }
  paintRace(games, picks);
  return undefined;
}

function paintRace(games, picks) {
  const d = state.data;
  const r = state.race;
  const base = r.base.sim;
  const team = forecastTeam();
  clearPops(POP.race);
  const pop = { prefix: POP.race };
  const nameOf = (id) => d.teams.find((t) => t.id === id)?.name || `Team ${id}`;
  const signedPts = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;
  const toneOf = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted');

  $('raceMsg').hidden = true;
  $('raceBody').hidden = false;
  const n = Object.keys(picks).length;
  $('raceClear').disabled = !n;

  // ---- this week ---------------------------------------------------------
  const now = games[0].week;
  const w = race.weekOf(base, team.id, now);
  const label = w.metric === 'title' ? 'Title' : 'Playoffs';
  const tile = (k, v, who, spec) =>
    `<div class="stat"${spec ? statCard(spec, pop) : ''}><div class="k">${k}</div>` +
    `<div class="v">${v}</div><div class="who">${who}</div></div>`;
  const ends = (up, down, upName, downName) => [[up, upName], [down, downName]]
    .filter(([side]) => side)
    .map(([side, name]) => ({ label: `If ${name} wins`, note: `${commas(side.seasons)} seasons`, value: pctPlain(side[w.metric]) }));
  const ownSpec = w.oppId === null ? null : {
    title: `${label} chance`,
    sub: `Week ${now} · ${team.name} v ${nameOf(w.oppId)}`,
    rows: ends(w.win, w.lose, team.name, nameOf(w.oppId)),
    totals: [{ label: 'As it stands', value: pctPlain(w.overall) }],
    foot: w.win && w.lose ? '' : 'The other result came up in too few seasons to count.',
  };
  $('raceWeek').innerHTML = (w.oppId === null
    ? tile(`Week ${now}`, pctText(w.overall), label)
    : tile(`Win wk ${now}`, w.win ? pctText(w.win[w.metric]) : '—', label, ownSpec) +
      tile('Lose', w.lose ? pctText(w.lose[w.metric]) : '—', label, ownSpec)) +
    (w.root
      ? tile('Root for', esc(nameOf(w.root.forId)),
        `over ${esc(nameOf(w.root.overId))} <span class="pos">${signedPts(w.root.points)}</span>`, {
          title: `${label} chance`,
          sub: `Week ${now} · ${nameOf(w.root.forId)} v ${nameOf(w.root.overId)}`,
          rows: ends(w.root.up, w.root.down, nameOf(w.root.forId), nameOf(w.root.overId)),
          total: { label: 'Difference', value: signedPts(w.root.points) },
        })
      : tile('Root for', '—', 'no other game matters'));

  // ---- the games, a week at a time ---------------------------------------
  const weeks = [...new Set(games.map((g) => g.week))];
  if (!weeks.includes(r.week)) r.week = weeks[0];
  const has = new Set(games.filter((g) => g.pick).map((g) => g.week));
  $('raceWeeks').innerHTML = weeks.map((x) =>
    `<button type="button" data-week="${x}"${x === r.week ? ' class="on"' : ''} aria-pressed="${x === r.week}">` +
    `Wk ${x}${has.has(x) ? '<span class="rc-dot" title="Has picks">•</span>' : ''}</button>`).join('');
  const side = (g, s) => {
    const won = g.pick === s;
    const lost = g.pick !== null && !won;
    const p = g.pHome === null ? null : s === 'home' ? g.pHome : 1 - g.pHome;
    return `<button type="button" class="rc-side${won ? ' in' : lost ? ' out' : ''}" data-key="${g.key}" data-side="${s}" ` +
      `aria-pressed="${won}"${g.locked ? ' disabled' : ''}><span class="rc-name">${esc(nameOf(g[`${s}Id`]))}</span>` +
      `<span class="rc-num">${won ? '✓' : lost ? '✕' : p === null ? '—' : pctText(p)}</span></button>`;
  };
  // Redrawn in place: the side just pressed keeps the keyboard.
  const held = document.activeElement?.dataset?.side ? { ...document.activeElement.dataset } : null;
  $('raceGames').innerHTML = games.filter((g) => g.week === r.week).map((g) =>
    `<div class="rc-game${g.locked ? ' locked' : ''}"${g.locked ? ` title="${g.underWay ? 'Under way' : 'No projection'}"` : ''}>` +
    `${side(g, 'home')}${side(g, 'away')}${raceSplit(g)}</div>`).join('');
  if (held) {
    [...$('raceGames').querySelectorAll('button')]
      .find((b) => b.dataset.key === held.key && b.dataset.side === held.side)?.focus?.({ preventScroll: true });
  }

  // ---- every team's chances ----------------------------------------------
  const picked = n && r.picked ? r.picked.sim : base;
  const cell = (t, f, what) => {
    const spec = {
      title: nameOf(t.teamId),
      sub: what,
      rows: f.was === f.now
        ? [{ label: 'Seasons', value: seasonsOf(f.now, base.runs) }]
        : [{ label: 'No picks', value: pctPlain(f.was) }, { label: 'With picks', value: pctPlain(f.now) }],
      ...(f.was === f.now ? {} : { total: { label: 'Change', value: signedPts(f.points) } }),
    };
    return `<td data-v="${f.now}"${statCard(spec, pop)}>${pctText(f.now)}${mv.meterHtml(f.now)}` +
      `<span class="rc-ch ${toneOf(f.points)}">${f.points ? signedPts(f.points) : '&nbsp;'}</span></td>`;
  };
  $('raceTable').querySelector('tbody').innerHTML = race.raceOdds(base, picked).map((t) => {
    const up = t.seed.was - t.seed.now;
    return `<tr${t.teamId === state.myTeamId ? ' class="me"' : ''} data-team="${t.teamId}">` +
      `<td class="name">${esc(nameOf(t.teamId))}</td>` +
      `<td data-v="${t.seed.now}">${t.seed.now}<span class="rc-ch ${toneOf(up)}">${up ? `was ${t.seed.was}` : '&nbsp;'}</span></td>` +
      `${cell(t, t.playoffs, 'Playoffs %')}${cell(t, t.bye, 'Bye %')}${cell(t, t.title, 'Title %')}</tr>`;
  }).join('');

  $('raceNote').innerHTML = [
    `Every figure is counted from ${commas(base.runs)} simulated seasons, the Simulate season panel’s own model and seed. ` +
      'A picked game goes that way in every one of them; its scores stay random, so a tie on wins is still split by points. ' +
      'The change is the figure with your picks minus the figure without. Picks are not saved.',
    `<strong>Win and Lose</strong> are ${esc(team.name)}’s chance in the seasons where that week’s game went each way, with no picks. ` +
      'They show the title chance instead when the playoff one is at least 98% or at most 2% either way.',
    '<strong>Root for</strong> is the other game that week that moves that chance most: one result minus the other, ' +
      'only when the gap is bigger than the simulation’s noise.',
    '<strong>Seed</strong> is the order the Playoffs bracket draws: the likeliest playoff teams by average final table place. ' +
      'Divisions are not modelled. A game under way cannot be picked.',
  ].map((s) => `<p>${s}</p>`).join('');
}

/**
 * A game's two chances as one split bar under its two names (docs/visuals-plan.md):
 * the top team's share from the left. A pick is the whole bar; no projection, none.
 */
function raceSplit(g) {
  if (g.pick) return mv.splitBarHtml(g.pick === 'home' ? 1 : 0, g.pick === 'home' ? 0 : 1);
  return g.pHome === null ? '' : mv.splitBarHtml(g.pHome, 1 - g.pHome);
}

// The figure opens where it comes from: the team's two chances with the game
// won, the same two with it lost, and how many seasons each was counted over.
//
// IT IS THE SITE'S STAT CARD (js/pop.js), built when it is asked for: the cells
// fill in one at a time long after the table is drawn, so there is nothing to
// register at render time. This page had its own popover for it (`#swingPop`)
// until 2026-10-08; the shared card behaves the same — hover or focus for a
// mouse, a sheet with Close for a finger, Escape or a tap outside to shut it.

function swingSpec(week) {
  const sw = state.swing ? state.swing.cells.get(Number(week)) : null;
  const team = forecastTeam();
  if (!sw || !team) return null;
  const g = state.data.games.find((x) =>
    x.week === Number(week) && (x.homeId === team.id || x.awayId === team.id));
  const opp = g ? (g.homeId === team.id ? g.awayName : g.homeName) : '';
  const who = team.id === state.myTeamId ? 'you' : 'they';
  const pct = (p) => (p === null ? '—' : `${(p * 100).toFixed(1)}%`);
  const gap = (v) => (v === null ? '—' : swingText(v));
  const row = (label, c) =>
    `<tr><td class="name">${label}</td><td class="num">${pct(c.title)}</td>` +
    `<td class="num">${pct(c.last)}</td></tr>`;
  return {
    title: `Week ${week}`,
    sub: opp,
    // Two figures a row (title, last), so the table is given whole.
    tableHtml:
      '<table class="sc-rows"><thead><tr><th class="name"></th><th class="num">Title</th>' +
      '<th class="num">Last</th></tr></thead>' +
      `<tbody>${row(`If ${who} win`, sw.win)}${row(`If ${who} lose`, sw.loss)}</tbody>` +
      `<tfoot><tr class="sc-total"><td class="name">Swing</td><td class="num">${gap(sw.title)}</td>` +
      `<td class="num">${gap(sw.last)}</td></tr></tfoot></table>`,
    foot: `${commas(sw.runs)} simulated seasons each way`,
  };
}

// ------------------------------------------------------------ season simulation
//
// The forecast panel answers "how many games will this team win", which has an
// exact answer: the remaining games are independent coin flips, so the win
// total is a Poisson-binomial and forecast.js convolves it.
//
// WHERE YOU FINISH has no such answer. A placing depends on the joint outcome
// of every game in the league at once — a rival losing moves you up without you
// playing — and then on the tiebreak, which is total points scored. So this
// panel plays the rest of the season out many times and counts. Everything in
// it is a count, and the note says so; none of it is solved for.
//
// It is the same model as the win percentages above, drawing each score as its
// projection plus normal noise of the same sigma, so the two panels agree by
// construction rather than by luck. The consistency that matters: a team's
// simulated Proj. wins must land on the forecast panel's Expected wins.

/** 10000 -> "10,000". A run count is a quantity, so it gets separators. */
const commas = (n) => Number(n).toLocaleString('en-US');

/**
 * Everything simulateSeason needs, plus a key that changes exactly when the
 * answer would.
 *
 * WHAT INVALIDATES THE CACHED RUN: the run count, the as-of week, the scoring
 * spread, the set of teams, each team's banked wins and points, and every
 * remaining game's two projections. All of those are in the key. Nothing else
 * is — in particular NOT which team the picker is on, because that changes
 * nothing about the season being simulated, only which row's distribution gets
 * drawn. Re-running for that would burn half a second to redraw one chart.
 *
 * Banked results are split from remaining ones with isRemaining(), the same
 * rule the forecast panel and tablePlaces() use, rather than a season-to-date
 * split. On live data the two are identical (isRemaining is exactly
 * "not final"). In the demo, whose season is complete, they are not: the week
 * picker chooses the point in time both panels forecast from, and a simulation
 * that banked results the forecast above had not seen yet would contradict it.
 */
function simInputs() {
  const d = state.data;
  if (!d || !d.teams.length) return null;

  const asOf = forecastAsOf();
  // THE SAME BUILDER THE SUMMARY PAGE CALLS. Remaining games are scored with
  // the same projectedPoints() the cards and the forecast table read, so a
  // game cannot be worth one thing here and another four panels up — and the
  // banked table, the spread and the bracket (field size,
  // round weeks, their projections) are built exactly as the Summary page
  // builds them, so the two pages' title chances cannot drift apart.
  //
  // The key holds everything that changes the answer, the bracket's inputs
  // included; NOT the selected team, because the season being simulated is the
  // same whoever is looking at it.
  const built = capture.simulationInputs({
    data: d,
    isRemaining: (g) => isRemaining(g, asOf),
    proj: state.projection?.proj || null,
    sigma: scoringSpread().sigma,
    live: liveNow(),
  });
  if (!built) return null;

  const key = JSON.stringify([state.runs, asOf, ...built.keyParts]);
  return { ...built, asOf, key };
}

/** Mark the run-count button that matches the current setting. */
function syncRuns() {
  $('simRuns')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', Number(b.dataset.runs) === state.runs));
}

/**
 * Run the simulation off the critical path.
 *
 * 50,000 runs is well over half a second of straight-line arithmetic, and doing
 * it inline would freeze the page with the "Simulating…" state never painted —
 * the one frame that exists to say the wait is deliberate. rAF fires BEFORE the
 * next paint, so it alone would not help; the setTimeout inside it is what
 * lands the work in a fresh task after the browser has drawn.
 *
 * The token is the same guard refreshStrength() uses: a run that finishes after
 * the data underneath it changed is thrown away rather than published.
 */
function runSimulation(inputs) {
  const token = ++state.simToken;
  const later = (fn) => setTimeout(fn, 0);
  const kick = typeof requestAnimationFrame === 'function'
    ? (fn) => requestAnimationFrame(() => later(fn))
    : later;

  kick(() => {
    if (token !== state.simToken || !state.data) return;
    const result = forecast.simulateSeason({
      teamIds: inputs.teamIds,
      banked: inputs.banked,
      games: inputs.games,
      sigma: inputs.sigma,
      runs: state.runs,
      seed: SIM_SEED,
      playoff: inputs.playoff,
    });
    if (token !== state.simToken || !state.data) return;
    // Cached even when null, so a league the model cannot handle is reported
    // once instead of being retried on every repaint.
    state.sim = { key: inputs.key, result };
    renderSimulation();
  });
}

function renderSimulation() {
  paintSimPanel();
  renderRace();
}

function paintSimPanel() {
  const d = state.data;
  if (!d) return;

  const table = $('simTable');
  const tbody = table.querySelector('tbody');

  syncRuns();

  const blank = (reason, note) => {
    $('simStats').innerHTML = '';
    $('simCap').textContent = '';
    setKey('simKey', '');
    // Nothing was simulated, so there are no seed-derived numbers for the
    // divisions warning to be about.
    $('simWarn').hidden = true;
    $('simChart').innerHTML = '';
    syncChartView('simView', state.simView, false);
    // Ten columns: the bracket has its own four, and the record sits by the name. A colspan that has drifted
    // short leaves the message boxed into the left of the table rather than
    // spanning it, which reads as a broken row rather than a sentence.
    tbody.innerHTML = `<tr class="empty-row"><td colspan="10">${reason}</td></tr>`;
    $('simNote').innerHTML = note;
    resort(table);
  };

  const inputs = simInputs();
  if (!inputs) {
    blank(
      'No teams in this league yet, so there is no season to simulate.',
      'This panel plays the rest of the season out thousands of times and counts where ' +
      'everyone finishes.'
    );
    return;
  }

  if (!inputs.games.length) {
    blank(
      d.isDemo
        ? `Week ${inputs.asOf} is the last week of the demo season and it is already ` +
          'played, so there is no season left to simulate. Step the week picker back to ' +
          'simulate from an earlier point.'
        : 'Every game on this schedule has been decided, so the table above is the final ' +
          'one — there is nothing left to simulate.',
      'A finished season has a result, not a distribution.'
    );
    return;
  }

  // Three distinct states, because "not yet" and "not going to happen" deserve
  // different sentences. state.strengthNote is empty only while the roster read
  // is still in flight.
  if (!inputs.playable) {
    const pending = !d.isDemo && !state.strengthNote;
    blank(
      pending
        ? 'Working out what every roster is projected to score…'
        : `${plural(inputs.games.length, 'game')} left to play, but no projection to put ` +
          'against any of them, so there is no season to play out.' +
          (d.isDemo ? '' : ' Reload the page to try again.'),
      pending
        ? 'Reading this league’s rosters from ESPN. The simulation needs a projected score ' +
          'for both sides of every remaining game.'
        : d.isDemo
          ? 'These games carry no projections, so there is nothing to simulate from.'
          : 'ESPN’s matchup feed carries no projected scores, and this league’s rosters ' +
            'could not be read, which is where the projections would otherwise come from. ' +
            'Reload the page to try the roster read again.'
    );
    return;
  }

  // The cache. A miss shows the waiting state and hands off; the run repaints
  // through here on the way back, and hits.
  if (!state.sim || state.sim.key !== inputs.key) {
    blank(
      `Simulating ${commas(state.runs)} seasons…`,
      `Playing the ${plural(inputs.playable, 'remaining game')} out ` +
      `${commas(state.runs)} times and counting where everyone finishes.`
    );
    runSimulation(inputs);
    return;
  }

  const sim = state.sim.result;
  if (!sim) {
    blank(
      'This season could not be simulated.',
      'The model needs at least one team and a positive scoring spread, and this league ' +
      'gave neither.'
    );
    return;
  }

  paintSimulation(sim, inputs);
  // Only now: the simulation's own answer is on screen before these start.
  runSwings(inputs);
}

/**
 * A team's record for the simulation table. While its week is being played the
 * game counts as its chance of winning it: 3-2 with a 20% chance reads 3.2-2.8
 * (Tim, 2026-10-04).
 */
function simRecord(teamId, inputs) {
  const { banked } = forecastGames(teamId, inputs.asOf);
  return capture.recordNow(banked, liveChances(inputs.sigma).get(teamId) ?? null, { sep: EN });
}

function paintSimulation(sim, inputs) {
  const d = state.data;
  const table = $('simTable');
  const tbody = table.querySelector('tbody');
  const nameById = new Map(d.teams.map((t) => [t.id, t.name]));
  const team = forecastTeam();
  const mine = team ? sim.teams.find((t) => t.teamId === team.id) : null;

  // ---- headline: who lifts it, who tops the table, who props it up ---------
  //
  // TWO DIFFERENT FACTS, named so they cannot be read as one. Tim's words: "the
  // title is the person who wins the league" — so "Wins the title" is the
  // championship round, and topping the regular-season table is its own,
  // separate line that is never called a title anywhere on this page.
  clearPops(POP.simulation);
  hidePop();
  const popSim = { prefix: POP.simulation };
  const nameOf = (id) => nameById.get(id) || `Team ${id}`;
  const who = (id) => `<div class="who">${esc(nameOf(id))}</div>`;
  const stat = (k, v, id, spec) =>
    `<div class="stat"${spec ? statCard(spec, popSim) : ''}><div class="k">${k}</div>` +
    `<div class="v">${v}</div>${id == null ? '' : who(id)}</div>`;
  const po = sim.playoff;
  const seasons = `${commas(sim.runs)} simulated seasons`;
  // Where one team's chance ranks in the league, 1st = the most likely.
  const rankOf = (pick, t) =>
    `${ordinal(1 + sim.teams.filter((x) => pick(x) > pick(t)).length)} of ${sim.teams.length}`;
  // A "most" tile: the three teams it happens to most often. Click → the leader.
  const mostSpec = (title, pick) => {
    const top = sim.teams.slice().sort((a, b) => pick(b) - pick(a)).slice(0, 3);
    return {
      title,
      rows: top.map((t) => ({ label: nameOf(t.teamId), ...pctValue(pick(t)) })),
      foot: seasons,
      href: teamHref(top[0].teamId, inputs.asOf),
      hrefLabel: 'Open roster',
    };
  };
  // The picked team's own chance: the count it is, and where it ranks.
  const ownSpec = (title, pick) => ({
    title,
    sub: nameOf(mine.teamId),
    rows: [
      { label: 'Seasons', value: seasonsOf(pick(mine), sim.runs) },
      { label: 'Rank in the league', value: rankOf(pick, mine) },
    ],
    total: { label: title, ...pctValue(pick(mine)) },
  });

  $('simStats').innerHTML = [
    po && sim.titleFavourite
      ? stat('Wins the title most', pctText(sim.titleFavourite.pTitle), sim.titleFavourite.teamId,
        mostSpec('Wins the title most', (t) => t.pTitle))
      : '',
    stat('Tops the table most', pctText(sim.tableWinner.pFirst), sim.tableWinner.teamId,
      mostSpec('Tops the table most', (t) => t.pFirst)),
    stat('Finishes last most', pctText(sim.wooden.pLast), sim.wooden.teamId,
      mostSpec('Finishes last most', (t) => t.pLast)),
    mine && po ? stat('Title chance', pctText(mine.pTitle), mine.teamId, ownSpec('Title chance', (t) => t.pTitle)) : '',
    mine && po
      ? stat('Makes the playoffs', pctText(mine.pPlayoffs), mine.teamId, ownSpec('Makes the playoffs', (t) => t.pPlayoffs))
      : '',
    mine ? stat('Last-place chance', pctText(mine.pLast), mine.teamId, ownSpec('Last-place chance', (t) => t.pLast)) : '',
  ]
    .filter(Boolean)
    .join('');

  // ---- the selected team's own place distribution -------------------------
  //
  // THE FINAL PLACING, not the league table. The caption says which, because
  // this chart is the one thing on the panel a reader interprets without
  // reading a header, and the two answers differ by a place and a half for a
  // team that tops the table and then loses a semi-final.
  const chart = $('simChart');
  if (mine) {
    $('simCap').innerHTML =
      `Where <strong>${esc(team.name)}</strong> finished across ${commas(sim.runs)} simulated ` +
      `seasons. Most likely ${ordinal(mine.modePlace)}, averaging ${fmt(mine.meanPlace)}. ` +
      (po
        ? `Places 1–${po.teams} are the playoff bracket; ${po.teams + 1}–${d.teams.length} are the ` +
          `regular-season table.`
        : `No bracket could be built, so these are regular-season places.`);
    // Percentages, not 0..1 probabilities: the y-axis tick formatter prints one
    // decimal place, so a 0..1 axis renders as 0, 0.1, 0.2 and reads as broken.
    //
    // "This place or better" is every bar from 1st down to that place, added:
    // it climbs to 100% at last place. Same box either way (see the forecast).
    const orBetter = state.simView === 'better';
    const eachPlace = mine.places.map((p) => p * 100);
    syncChartView('simView', state.simView, true);
    histogram(chart, {
      bins: mine.places.map((_, i) => ordinal(i + 1)),
      counts: orBetter ? runningTotal(eachPlace, false) : eachPlace,
      yLabel: 'Chance (%)',
      height: 240,
      // 1st has nothing better than it, so "or better" would be noise there.
      tipFor: (i, bin, v) => ({
        title: `Finishes ${bin}${orBetter && i > 0 ? ' or better' : ''}`,
        value: barPct(v),
        name: 'of seasons',
      }),
      // The average place (the caption's "averaging") as the dashed Avg line.
      ref: Number.isFinite(mine.meanPlace)
        ? { at: mine.meanPlace - 0.5, label: `Avg ${fmt(mine.meanPlace)}`, value: fmt(mine.meanPlace), name: 'avg place' }
        : undefined,
    });
  } else {
    $('simCap').textContent = '';
    chart.innerHTML = '';
    syncChartView('simView', state.simView, false);
  }

  // ---- the projected final table ------------------------------------------
  // Emitted in average-place order so the default view is already the answer
  // to "what is the most likely finishing order", before anyone clicks a header.
  //
  // THE RED/GREEN SCALE, SIX COLUMNS, TWO OF THEM INVERTED (2026-09-19). This
  // is the table on the page that the shared scale was made for: ten teams, one
  // row each, every column the same kind of number computed the same way.
  //
  // It REPLACES what was here — a hand-written `tone()` that went green above a
  // fixed 25%, grey below 2%, with three different thresholds for four columns
  // (Playoffs used 60%, Last used its own). Those constants were a guess at
  // what "a lot" means and they answered the wrong question: in a tight league
  // nobody clears 25% of a title and the whole column went grey, while in a
  // league with a runaway leader half the table cleared it. A measured
  // distribution follows the league; a constant does not. That is the same
  // argument that retired the Stats page's local green ramp, and keeping two
  // systems would have put two unrelated greens on one page.
  //
  // WHICH WAY IS GOOD, DECIDED PER COLUMN AND NEVER GUESSED:
  //   Proj. wins   high is good.
  //   Avg place    INVERTED — 1st is the good end. This is the exact column the
  //                brief warns about: a scale that took "bigger is greener"
  //                would paint the team most likely to finish last the
  //                greenest number in the table.
  //   Playoffs %   high is good.        Bye %   high is good.
  //   1st in table high is good.        Title % high is good.
  //   Last %       INVERTED — a high chance of the wooden spoon is bad news.
  //
  // AND ONE COLUMN IS DELIBERATELY LEFT PLAIN. "Most likely" is a modal PLACE —
  // an ordering, not a quantity — and js/heat.js's own rule is that a column
  // which is already an ordering gets no scale. It is also a column of
  // integers where nine teams can share the value 4 and one sits at 1, which a
  // standard deviation describes badly.
  const pctScale = (pick, invert = false) =>
    heatScale(sim.byMean.map(pick), { invert, minSpread: PCT_MIN_SPREAD });
  const heatCols = {
    wins: heatScale(sim.byMean.map((t) => t.meanWins)),
    // Places are printed to a tenth, like points, so the POINTS guard is the
    // right one here — 0.05 of a place really is half of one printed digit.
    place: heatScale(sim.byMean.map((t) => t.meanPlace), { invert: true }),
    playoffs: pctScale((t) => t.pPlayoffs),
    bye: pctScale((t) => t.pBye),
    first: pctScale((t) => t.pFirst),
    title: pctScale((t) => t.pTitle),
    last: pctScale((t) => t.pLast, true),
  };
  const facts = teamFacts();
  const gamesLeft = new Map(d.teams.map((x) => [x.id, 0]));
  for (const g of inputs.games) {
    for (const id of [g.homeId, g.awayId]) if (gamesLeft.has(id)) gamesLeft.set(id, gamesLeft.get(id) + 1);
  }

  tbody.innerHTML = sim.byMean
    .map((t) => {
      const isMe = t.teamId === state.myTeamId;
      const isPicked = Boolean(team) && t.teamId === team.id;
      const rec = simRecord(t.teamId, inputs);
      const cls = [isMe ? 'me' : '', isPicked ? 'picked' : ''].filter(Boolean).join(' ');
      const name = nameOf(t.teamId);

      // A team with no bracket (the run could not be bracketed at all) gets a
      // dash rather than a 0%: "cannot be worked out" and "never happens" are
      // different facts, and 0% is a strong claim to make by accident. The
      // scale agrees by construction — `heatOf` refuses a non-number.
      //
      // `tr.me` and `tr.picked` both still win over this, and that is not luck:
      // css/app.css paints them with background-COLOR while the scale is a
      // background-IMAGE, so a row can be yours, picked and deep green at once
      // and all three claims survive.
      //
      // EVERY FIGURE OPENS A CARD (docs/previews-plan.md): what it was counted
      // from — "2,310 of 10,000 seasons" — and where it stands in its column,
      // in the scale's plain words ("2nd highest of 10"). The card replaces the
      // `title` those words used to sit in.
      const cell = (v, text, scale, col, rows) => {
        if (v === null || v === undefined || Number.isNaN(v)) return `<td>${dash}</td>`;
        const h = heatOf(v, scale);
        const all = h ? [...rows, { label: 'In this column', value: h.standing }] : rows;
        return `<td data-v="${v}"${h ? ` class="${h.cls}"` : ''}` +
          `${statCard({ title: name, sub: col, rows: all }, popSim)}>` +
          `${text}${heatMarkHtml(h)}</td>`;
      };
      const chance = (p, col, scale) =>
        cell(p, pctText(p), scale, col, [{ label: 'Seasons', value: seasonsOf(p, sim.runs) }]);
      const b = inputs.banked?.get ? inputs.banked.get(t.teamId) : null;
      const bankedWins = b && typeof b.wins === 'number' ? b.wins : rec.wins;
      const left = gamesLeft.get(t.teamId) || 0;

      return `<tr${cls ? ` class="${cls}"` : ''}>
          <td class="name"${teamCard(t.teamId, inputs.asOf, facts, POP.simulation)}>${esc(name)}</td>
          <td class="num" data-v="${rec.wins}"${recTitle(rec)}>${rec.text}</td>
          ${cell(t.meanWins, fmt(t.meanWins), heatCols.wins, 'Proj. wins', [
            { label: 'Wins banked', value: fmt(bankedWins) },
            { label: `Average from ${plural(left, 'game')} left`, value: `+${fmt(t.meanWins - bankedWins)}` },
            { label: 'Projected wins', value: fmt(t.meanWins) },
          ])}
          ${cell(t.meanPlace, fmt(t.meanPlace), heatCols.place, 'Avg place', [
            { label: 'Most likely', value: `${ordinal(t.modePlace)}, ${seasonsOf(t.places[t.modePlace - 1], sim.runs)}` },
            { label: 'Average place', value: fmt(t.meanPlace) },
          ])}
          <td data-v="${t.modePlace}"${statCard({
            title: name,
            sub: 'Most likely',
            rows: t.places
              .map((p, i) => ({ p, i }))
              .sort((x, y) => y.p - x.p)
              .slice(0, 3)
              .map(({ p, i }) => ({ label: `Finishes ${ordinal(i + 1)}`, value: seasonsOf(p, sim.runs) })),
            foot: seasons,
          }, popSim)}>${ordinal(t.modePlace)}</td>
          ${chance(t.pPlayoffs, 'Playoffs %', heatCols.playoffs)}
          ${chance(t.pBye, 'Bye %', heatCols.bye)}
          ${chance(t.pFirst, '1st in table %', heatCols.first)}
          ${chance(t.pTitle, 'Title %', heatCols.title)}
          ${chance(t.pLast, 'Last %', heatCols.last)}
        </tr>`;
    })
    .join('');
  resort(table);

  // The visible key. It has to name the two inverted columns out loud, because
  // green on Avg place and green on Last % mean the OPPOSITE arithmetic to
  // green on the four beside them, and a reader who assumes one rule for the
  // whole table reads the wooden-spoon favourite as the team to beat.
  // ONE COLUMN'S THRESHOLDS ARE SPELLED OUT, NOT ALL SEVEN — seven copies of
  // the same sentence would be longer than the table. Avg place is the one
  // chosen because it is the inverted column a reader is most likely to
  // misread. `describeHeatPerColumn` is not used, because this table's columns
  // are not all the same UNIT (wins, places and four percentages), so one
  // sentence about "each column" could not print a threshold at all.
  //
  // And it is TUCKED, with the rest of the method. Visible is the short line
  // below: which way green points, and which two columns are turned over —
  // that changes what a number means, which is the house rule for what stays
  // on screen.
  const simExample = heatCols.place
    ? describeHeat(heatCols.place, {
      what: `where the other ${countWord(state.data.teams.length - 1)} teams finish`, unit: false,
      high: 'finishing higher', low: 'finishing lower',
    })
    : heatCols.wins
      ? describeHeat(heatCols.wins, {
        what: `the wins the other ${countWord(state.data.teams.length - 1)} teams are projected`, unit: false,
        high: 'more wins', low: 'fewer',
      })
      : '';
  // TWO INVERTED COLUMNS, NAMED, AND THAT IS WHAT KEEPS THIS LINE ON SCREEN.
  // Everything else the long version said — the four steps, one SD, "Most
  // likely is a place not a quantity" — is method and is in the note below.
  // Which columns are turned over is not: green on Avg place is the opposite
  // arithmetic to green on Title %, and a reader who assumes one rule for the
  // table reads the wooden-spoon favourite as the team to beat. 50 words here
  // took this panel from 46 to 96 (node tests/text-audit.mjs schedule.html).
  setKey('simKey', simExample
    ? '<strong>Green good, red bad</strong>; <strong>Avg place</strong> and ' +
      '<strong>Last %</strong> are turned over (green is <em>low</em>). Ends ▲▼.'
    : '<strong>Nothing is shaded</strong>: every team’s season comes out close enough to ' +
      'identical that there is nothing to tell apart.');

  // ---- what this is, and what it is not -----------------------------------
  const lastWeek = d.weeks[d.weeks.length - 1];

  // Two standard errors at the worst case (p = 0.5): 100/sqrt(runs) points.
  // Quoting it stops two teams a point apart being read as ranked.
  const noise = 100 / Math.sqrt(sim.runs);

  const timing = d.isDemo
    ? `The demo season is already complete, so this simulates it forward from week ` +
      `${inputs.asOf} — the same as-of point the forecast panel above uses, so the two ` +
      `always agree. Step the week picker to move it.`
    : 'Weeks already decided are banked exactly as they stand; everything still open is ' +
      'simulated. Same as-of point as the forecast panel above.' +
      (inputs.liveWeek
        ? ` <strong>Week ${inputs.liveWeek} is under way, so it is played out from where it ` +
          `stands</strong>: the points each lineup has scored so far, plus ESPN’s projection for ` +
          `the players still to play, with the scoring spread cut down to the share of the ` +
          `week that is left. ESPN gives no game clock, so a game in progress is aged by ` +
          `the time since its kickoff. Each Record counts that game as the chance of winning ` +
          `it (our model, not ESPN’s): 3–2 with a 20% chance reads 3.2–2.8.`
        : '') +
      // A matchup js/season.js closed before ESPN did (`early`): it is banked
      // like any other result, and its two Records are whole numbers again.
      (d.games.some((g) => g.early && gameState(g) === 'final')
        ? ' A matchup is banked as soon as every starter on both sides has finished, ' +
          'before ESPN closes the week.'
        : '');

  const gaps = sim.skipped
    ? `${plural(sim.skipped, 'remaining game')} ${sim.skipped === 1 ? 'has' : 'have'} no ` +
      'projection on one side, so ' + (sim.skipped === 1 ? 'it was' : 'they were') +
      ' left out of every simulated season. Those wins are missing from every number here.'
    : '';

  // ---- what the bracket is, said out loud ---------------------------------
  //
  // THE FIELD SIZE IS ON SCREEN ON PURPOSE. Tim's pasted ESPN settings say six
  // teams and his prose alongside them said four; the settings win, but a wrong
  // value has to be visible rather than buried in the arithmetic, so the panel
  // states how many qualify, how many get a bye, and which weeks the rounds
  // fall in. One function drives all of it — see playoffTeams().
  const teamCount = d.teams.length;

  // ---- DIVISIONS, which this panel's seeding does not model ----------------
  //
  // ESPN seeds division winners ahead of every wildcard, so in a two-division
  // league a 9-4 team can be seeded below an 8-5 division winner. The seeding
  // here is the table and nothing else, so every seed-derived percentage in
  // this panel — Playoffs %, Bye %, Title %, Avg place — would be wrong.
  //
  // It was twice put to Tim as a question when it never needed to be one:
  // ESPN publishes the division count and `espn.parsePlayoffs` has decoded it
  // all along. The league answers it here instead. Silence is not agreement —
  // `hasDivisions` is true only when ESPN really said more than one, so demo,
  // a stub and an old archived reading say nothing rather than claiming one
  // division.
  const divisions = capture.divisionCount(d);
  const divWarn = $('simWarn');
  divWarn.hidden = !capture.hasDivisions(d);
  if (!divWarn.hidden) {
    // One line on screen, the why folded under it (redesign 2026-12-01).
    divWarn.innerHTML =
      `<strong>Your league has ${divisions} divisions, and the seeding below ignores them.</strong>` +
      `<details class="explain"><summary>Why it matters</summary><p class="panel-note">` +
      `ESPN seeds division winners ahead of every other qualifier, so a team can be seeded ` +
      `lower here than it really would be — which moves Playoffs&nbsp;%, Bye&nbsp;%, ` +
      `Title&nbsp;% and Avg place. Read them as the shape of the season rather than exact ` +
      `numbers until divisions are modelled.</p></details>`;
  }

  // ---- what a PLACE is, which is the thing this panel used to get wrong ----
  //
  // It reported the regular-season standings as the finish, so a team that
  // topped the table and lost its semi-final came out as 1st. Tim's rule, in
  // his words: "Positions 1-6 should be based on the playoffs, and 7-10 should
  // be based on the regular season. this is how the graph should be
  // interpreted." Said here in full because "Avg place" is a number a reader
  // will act on without ever asking what it counts.
  //
  // THE 3rd-vs-4th ASSUMPTION IS ON SCREEN ON PURPOSE. Nothing simulated
  // separates the two teams knocked out in the same round — the real league's
  // consolation ladder does, and Tim said not to simulate it — so the seed
  // breaks it. A reader who is not told that will assume those games were
  // played out, and this is the one number here that is an assumption rather
  // than a count.
  const placing = po
    ? `<strong>Where a team finishes is the bracket for places 1–${po.teams}` +
      (po.teams < teamCount ? ` and the regular-season table for ${po.teams + 1}–${teamCount}` : '') +
      `.</strong> The champion is 1st and the beaten finalist 2nd; the teams knocked out in the ` +
      `round before that take the places under them, and so on down to the round-one losers. ` +
      (po.teams < teamCount
        ? `Everyone who missed the bracket keeps the place the table gave them, which is why ` +
          `${ordinal(teamCount)} is the worst regular-season team — the same team, and the same ` +
          `number, as “Last %”. `
        : '')
    : '';

  const tieSplit = po
    ? (po.teams > 2
        ? `<strong>Two teams knocked out in the same round are split by seed, and that is an ` +
          `assumption rather than a result.</strong> No game played here separates 3rd from 4th` +
          (po.teams > 4 ? ` or ${ordinal(po.teams - 1)} from ${ordinal(po.teams)}` : '') +
          `: the league’s consolation ladder ` +
          `decides those in real life, it cannot change who is in the top ${po.teams}, and it is ` +
          `deliberately not simulated. Since this league does not reseed, the seed is its own ` +
          `ordering of the two.`
        : '')
    : '';

  const bracket = po
    ? `<strong>${po.teams} of ${teamCount} teams make the playoffs</strong>` +
      // READ, OR ASSUMED — and the difference is worth a clause. ESPN publishes
      // the field size in its own league settings, so on live data this is the
      // league's answer and nobody has to take our word for it. Demo has no
      // settings at all and an archived reading taken before we decoded them
      // carries none either, so those two say plainly that a number was
      // assumed. Tim's prose said four and his pasted settings said six, which
      // is exactly why "where did this number come from" is on the screen.
      (playoffTeamsKnown()
        ? `, read from your league’s own ESPN settings. `
        : ` — assumed, because this season carries no league settings to read it from. `) +
      `The bracket is ${plural(po.rounds, 'round')} of one week each, in ` +
      `${po.weeks.length ? `week${po.weeks.length > 1 ? 's' : ''} ${po.weeks.join(', ')}` : 'the weeks after the regular season'} — ` +
      (po.byes
        ? `the top ${plural(po.byes, 'seed')} skip round one, and seeds ${po.byes + 1}–${po.teams} play it. `
        : 'every qualifier plays every round. ') +
      `Seeding is the regular-season table, so it uses the same rule as the standings — ` +
      `wins, with a tie as half a win, then points — worked out fresh in every simulated season. ` +
      (capture.hasDivisions(d)
        ? `<strong>Your league has ${divisions} divisions and that is NOT modelled here:</strong> ` +
          `ESPN seeds division winners above every other qualifier and this seeds purely on the ` +
          `table, so a seed here can be lower than the real one. `
        : divisions === 1
          ? `Your league is a single division, which is what makes the table the whole seeding rule. `
          : `Whether the league has divisions is not known for this season — ESPN publishes it and ` +
            `this data carries no settings — and a divisional league seeds its division winners ` +
            `first, which this does not. `) +
      `The bracket ` +
      `is fixed once seeded — this league has reseeding off — and a tied playoff game ` +
      `is won by the higher seed, which is ESPN’s own rule. The consolation ladder is ` +
      `deliberately not modelled: nothing in it can produce a champion, and last place ` +
      `here is measured on the regular season.`
    : `No playoff bracket could be built for this season, so the title column is blank. ` +
      `Everything else in the panel is the regular-season table.`;

  const bracketBasis = po
    ? po.basis === 'projected'
      ? `Each playoff round is scored from ESPN’s own projection for that week, exactly ` +
        `as the regular-season weeks are. The regular season ends at week ${lastWeek} and ` +
        `the bracket has no games until it is seeded, but the per-player projections for ` +
        `those weeks are published, so they are fetched by number and the best legal lineup filled.`
      : po.basis === 'modelled'
        ? `ESPN published no per-week projection for ${po.weeks.length > 1 ? 'these playoff weeks' : 'this playoff week'}, ` +
          `so each side is drawn from its own average projection over the games it has ` +
          `left, with the same scoring spread. That is a weaker number than the ` +
          `regular-season weeks use, and it is said here rather than passed off as ESPN’s.`
        : `Some playoff rounds use ESPN’s own projection for that week and some — ` +
          `${po.roundBasis.map((b, i) => (b === 'modelled' ? `round ${i + 1}` : null)).filter(Boolean).join(', ')} — ` +
          `have none published, so those are drawn from each side’s average projection ` +
          `over its remaining games instead. Which is which is stated rather than blurred.`
    : '';

  $('simNote').innerHTML = [
    `Every number in this panel is counted from a simulation, not solved for: the ` +
      `${plural(sim.games, 'game')} still to play ${sim.games === 1 ? 'was' : 'were'} played ` +
      `out ${commas(sim.runs)} times, and the bracket played on top of each one. There is ` +
      `no closed form for a final placing — where you finish turns on everyone else’s ` +
      `results as much as your own.`,
    `<strong>“Title %” is winning the championship round</strong>, ` +
      `which is the same thing as finishing 1st. “1st in table” is a different question: ` +
      `finishing first in the regular-season standings after week ${lastWeek}, which decides the ` +
      `seeds and nothing else — top the table and lose a playoff game and you did not finish 1st. ` +
      `<strong>“Last %” is last in the regular-season table</strong>, not last in the ` +
      `playoffs and not the consolation ladder.`,
    placing,
    tieSplit,
    // WHERE THE COLOURS TURN, in the units of the column quoted. Avg place is
    // quoted because it is the inverted column most easily misread; the other
    // six are measured the same way in their own units.
    simExample
      ? `<strong>The colours.</strong> Each column is measured on its own, down the ten teams, ` +
        `never across the table — a chance of the title and a number of wins are not the same ` +
        `kind of number. Taking <strong>Avg place</strong> as the worked example: ${simExample} ` +
        `<strong>Most likely</strong> is left plain: it is a place, not a quantity — the ` +
        `commonest finish rather than a measurement of one.`
      : '',
    bracket,
    bracketBasis,
    timing,
    `Each simulated season is ranked on wins first and total points scored second — this ` +
      `league’s own tiebreak — which is why points are simulated as well as results. The run ` +
      `is seeded, so the same inputs always give the same numbers.`,
    `Counting noise: at ${commas(sim.runs)} runs a percentage here is good to roughly ` +
      `±${fmt(noise)} points, so gaps narrower than that are not real. Raise the run count ` +
      `to shrink it.`,
    derivedCaveat(),
    projectionCaveat(lastWeek),
    gaps,
  ]
    .filter(Boolean)
    .map((s) => `<p>${s}</p>`)
    .join('');
}

// ----------------------------------------------------------------- interaction

$('sourceToggle').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-src]');
  if (!btn) return;
  state.source = btn.dataset.src;
  prefs.set('source', state.source);   // so the page comes back the way you left it
  // Team ids mean different things in the two leagues -- demo counts from 1,
  // ESPN uses its own -- so a remembered pick would silently land on a
  // stranger. Forget it and fall back to following whoever you are.
  state.forecastTeamId = null;
  prefs.set('forecastTeam', null);
  syncSource();
  state.source === 'demo' ? loadDemo() : loadLive();
});

// ---------------------------------------------------------- archive controls

$('asOfSelect').addEventListener('change', (e) => {
  const v = e.target.value;
  if (v === 'live') leaveReplay();
  else replaySnapshot(Number(v));
});

$('snapSave').addEventListener('click', () => {
  const id = archiveId();
  if (!id) {
    state.snapMsg = 'Connect a league first.';
    state.snapErr = true;
    renderArchive();
    return;
  }
  if (assumedMovesFor(id.leagueId, id.season)) {
    state.snapMsg = 'Stop assuming your trade to save this week.';
    state.snapErr = true;
    renderArchive();
    return;
  }
  const snap = captureNow();
  if (!snap) {
    state.snapMsg = 'There is nothing on screen to record yet.';
    state.snapErr = true;
    renderArchive();
    return;
  }
  const had = snapshots.get(id.leagueId, id.season, snap.week);
  const res = snapshots.save(snap);
  state.snapErr = !res.ok;
  state.snapMsg = res.ok
    ? `${had ? 'Replaced' : 'Saved'} the reading for week ${snap.week}` +
      (state.projection ? '.' : ' — but ESPN’s per-week projections are not in it yet, so it has no forecast.')
    : res.reason;
  renderArchive();
});

$('snapDelete').addEventListener('click', () => {
  const id = archiveId();
  if (!id || !state.replay) return;
  const week = state.replay.week;
  snapshots.remove(id.leagueId, id.season, week);
  leaveReplay();
  state.snapMsg = `Deleted the reading for week ${week}.`;
  state.snapErr = false;
  renderArchive();
});

$('snapExport').addEventListener('click', () => {
  const id = archiveId();
  if (!id) return;
  // Everything kept for this league, not the readings alone (js/backup.js).
  const file = backup.exportBackup(id.leagueId, id.season);
  if (!file.count) {
    state.snapMsg = 'There is nothing in the archive to export yet.';
    state.snapErr = true;
    renderArchive();
    return;
  }
  try {
    const blob = new Blob([file.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoked on a timer rather than immediately: some browsers have not
    // started reading the blob by the time click() returns.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    state.snapMsg = `Exported ${plural(file.count, 'week')} to ${file.name}. Keep it somewhere that is not this browser.`;
    state.snapErr = false;
  } catch (err) {
    state.snapMsg = `Could not export: ${err.message}`;
    state.snapErr = true;
  }
  renderArchive();
});

$('snapImport').addEventListener('click', () => $('snapFile').click());

$('snapFile').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';   // so choosing the same file twice fires again
  if (!file) return;
  let text;
  try {
    text = await file.text();
  } catch (err) {
    state.snapMsg = `Could not read that file: ${err.message}`;
    state.snapErr = true;
    renderArchive();
    return;
  }

  // Adds what is missing here and overwrites nothing; an older file, which
  // holds readings only, goes in as it always did (js/backup.js).
  const found = backup.parseBackup(text);
  if (found.error) {
    state.snapMsg = found.error;
    state.snapErr = true;
    renderArchive();
    return;
  }
  const res = backup.importBackup(found);
  state.snapErr = res.failed.length > 0;
  state.snapMsg =
    `Imported ${plural(res.added, 'week')}` +
    (res.kept ? `, kept ${res.kept} already here` : '') +
    (res.failed.length ? ` — ${res.failed.join('; ')}` : '.') +
    (res.prefs.mode === 'restored' ? ' Settings restored.' : '') +
    (res.prefs.trades ? ` Added ${plural(res.prefs.trades, 'saved trade')}.` : '');
  renderArchive();
});

/** The week picker drives the whole page, so changing it re-renders the page. */
function setWeek(value) {
  linkedWeek = null;       // a week picked by hand outranks the link that opened the page
  state.week = value === 'all' ? 'all' : Number(value);
  prefs.set('week', state.week);
  // Only a pick on live data pins a live reload; a demo pick is a replay point
  // in a sample season, and an archived week is a replay too.
  state.weekPickedLive = Boolean(state.data && !state.data.isDemo && !state.replay);
  render();
}

$('weekSelect').addEventListener('change', (e) => setWeek(e.target.value));

// Every team's projection is already built, so switching whose season this is
// costs nothing and repaints only this panel.
$('forecastTeam').addEventListener('change', (e) => {
  const id = Number(e.target.value);
  state.forecastTeamId = Number.isFinite(id) ? id : null;
  prefs.set('forecastTeam', state.forecastTeamId);
  renderForecast();
  // The simulation panel follows the same pick. Nothing about the season being
  // simulated changed, so this hits the cache and only redraws the chart, the
  // two "your chances" stats and the row highlight.
  renderSimulation();
});

$('simRuns').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-runs]');
  if (!btn) return;
  const runs = SIM_RUN_CHOICE(btn.dataset.runs);
  if (runs === state.runs) return;
  state.runs = runs;
  prefs.set('runs', runs);
  renderSimulation();   // the run count IS in the cache key, so this re-runs
});

// The two charts' view switches. Neither changes what was computed — the
// forecast is arithmetic and the simulation comes back from its cache — so a
// press only redraws.
$('forecastView').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-view]');
  if (!btn) return;
  const view = btn.dataset.view === 'atleast' ? 'atleast' : 'exact';
  if (view === state.forecastView) return;
  state.forecastView = view;
  prefs.set('forecastView', view);
  renderForecast();
});

$('simView').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-view]');
  if (!btn) return;
  const view = btn.dataset.view === 'better' ? 'better' : 'each';
  if (view === state.simView) return;
  state.simView = view;
  prefs.set('simView', view);
  renderSimulation();
});

// Rest of season. A pick redraws this box alone; nothing else on the page
// reads it.
$('raceGames').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-side]');
  if (!btn || btn.hasAttribute('disabled')) return;
  const inputs = simInputs();
  if (!inputs) return;
  state.race.picks = race.togglePick(race.raceGames(inputs, state.race.picks), btn.dataset.key, btn.dataset.side);
  renderRace();
});
$('raceWeeks').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-week]');
  if (!btn) return;
  state.race.week = Number(btn.dataset.week);
  renderRace();
});
$('raceClear').addEventListener('click', () => {
  state.race.picks = {};
  renderRace();
});

// Walking the season one week at a time used to mean thirteen trips through a
// dropdown.
function stepWeek(delta) {
  const weeks = state.data?.weeks || [];
  if (!weeks.length) return;
  if (state.week === 'all') {
    setWeek(delta > 0 ? weeks[0] : weeks[weeks.length - 1]);
    return;
  }
  const i = weeks.indexOf(Number(state.week));
  const next = weeks[i + delta];
  if (next !== undefined) setWeek(next);
}

$('weekPrev').addEventListener('click', () => stepWeek(-1));
$('weekNext').addEventListener('click', () => stepWeek(1));

$('h2hView').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-view]');
  if (!btn) return;
  state.h2hView = btn.dataset.view;
  prefs.set('h2h', state.h2hView);
  renderH2H();
});

// The forecast reads forwards in time, so it opens in week order.
enableSort($('forecastTable'), { defaultIndex: 0, defaultAsc: true });

// THE PREVIEWS. One set of listeners per panel, each outliving every repaint of
// what is inside it. Title ± / Last ± are served by selector, because their
// cells fill in after the table is drawn (see swingSpec).
for (const id of ['summary', 'matchups', 'forecastStats', 'forecastTable', 'simStats', 'simTable', 'raceWeek', 'raceTable']) {
  wirePops($(id));
}
wirePops($('h2hGrid'), { selector: 'td[data-pair]', card: h2hPairSpec });
wirePops($('h2hGrid'), { selector: 'td[data-team]', card: h2hTeamSpec });
wirePops($('forecastTable'), {
  selector: '.sw-v[data-swing]',
  card: (el) => swingSpec(el.dataset.swing),
});
// The projected table opens on the most likely finishing order: average place,
// lowest first. That IS the ranking the panel exists to give.
enableSort($('simTable'), { defaultIndex: 3, defaultAsc: true });

/**
 * Go live on our own when the connection bar finds a league, so the page shows
 * real data without a second click — unless the user has parked it on demo.
 */
onConnection((conn) => {
  if (!conn) return;
  if (state.source === 'live') {
    // Already live: this is a team change. The highlight moves — and so does
    // the whole forecast, which is the one panel that is entirely about whose
    // season it is.
    state.myTeamId = conn.teamId ?? null;
    if (state.data) {
      renderForecast();
      renderSimulation();   // moves the "you" highlight and the selected team with it
    }
    return;
  }
  if (prefs.get('source') === 'demo') return;
  state.source = 'live';
  syncSource();
  loadLive();
});

// Sync now, or a roster move js/season.js noticed (`ff:refresh`, sent by
// js/connection.js): the league is read again, as on a first load.
document.addEventListener('ff:refresh', (e) => {
  // Not while an archived reading is on screen: that is history, by choice.
  if (state.source === 'live' && !state.replay) e.detail.waitUntil(loadLive());
});

/**
 * On a narrow screen the time machine starts folded to its status line.
 *
 * A LAYOUT decision, so it is keyed off the width — not a capability, which
 * HANDOFF says must never be. The fold is open in the HTML, so a wide screen,
 * or a browser with no matchMedia, shows the panel exactly as it always was.
 */
function foldTimeMachineOnPhone() {
  try {
    if (typeof globalThis.matchMedia === 'function' &&
        globalThis.matchMedia('(max-width: 760px)').matches) {
      $('timeFold')?.removeAttribute('open');
    }
  } catch { /* leave it open */ }
}

// The connection bar takes the week's reading on every page, this one
// included. When it lands, the status line and the picker should say so now,
// not on the next reload.
document.addEventListener('ff:capture', () => {
  if (state.data) renderArchive();
  else renderCaptureStatus();
});

foldTimeMachineOnPhone();
syncSource();
if (state.source === 'live' && savedConfig()) loadLive();
else { state.source = 'demo'; loadDemo(); }
