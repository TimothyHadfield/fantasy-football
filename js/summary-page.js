// The weekly summary: one chart a manager can send to the group chat.
//
// Tim's ask, in his words: "I want to be able to send weekly summaries as text
// messages to your league friends. In this message, I want to share a chart
// that has the league members, Overall LUCK (across the season), title %, and
// loser % (using 100,000 simulations)."
//
// He chose the PHONE SHARE SHEET over automated SMS, and that decision is what
// this page is shaped around: the site draws the chart as an image and hands it
// to iOS, he picks Messages and the group, and he reads the message before it
// sends. No backend, no per-message cost, no phone numbers stored anywhere.
// Nothing here ever sends anything — see the note at the foot of summary.html.
//
// THE IMAGE IS THE PRODUCT, not the table. The table is here so he can check it
// before it goes; the PNG is the thing that leaves the site and gets read by
// nine people with none of this page's context. That is why every definition
// and the run count are drawn ON the image rather than only written beside it:
// a percentage with no run count behind it is a number nobody can check, and
// "loser" means something specific in this league that has to survive being
// screenshotted.
//
// WHAT THIS PAGE DOES NOT DO: it does not compute LUCK, and it does not model a
// playoff. LUCK is `luckScore` out of js/stats.js — the column recovered
// verbatim from Tim's own spreadsheet — and the percentages are counted by
// js/forecast.js's `simulateSeason`. Both are read through the same entry
// points the stats page and the schedule page use, because a second way of
// working out either number is exactly how two pages start disagreeing about
// the same league.

import { generateDemoLeague } from './demo.js';
// LUCK itself (`computeLeagueStats`) is read through js/summary-trend.js's
// `luckThrough`, so the table and the Luck graph share the one calculation.
import { WEEK_LUCK_LIMIT } from './stats.js';
import { fetchSeasonData, fetchSchedule, fetchWeeksRosters } from './season.js';
// THE POSITIONAL FLOOR. This page MUST apply it exactly as the Schedule page
// does: `tests/cross-sim-check.mjs` records what each hands the simulation and
// requires the two to be identical, because they answer the same question
// about the same league and used to answer it differently. Same one wire read,
// same first week, same no-op when it fails. See js/floor.js.
import * as season from './season.js';
import * as espn from './espn.js';
import * as forecast from './forecast.js';
import * as capture from './capture.js';
import * as snapshots from './snapshots.js';
// The floor's one sentence, in the words Analysis and Trade use (rule 7).
import { describeFloors } from './floor.js';
import { enableSort, resort } from './sortable.js';
// THE ONE RED/GREEN SCALE (HANDOFF rule 14). It goes on the TABLE and is
// deliberately kept OFF THE IMAGE — the long argument for that split is above
// renderCard(), and it is the most consequential decision in this file, because
// the image is the thing that leaves the site.
import { describeHeat, heatScale, heatOf } from './heat.js';
// THE PREVIEWS (Tim, 2026-10-08: "If the user is curious about a number or
// it's breakdown … they should be able to hover over it and show a preview. …
// build any connectors by clicking on the preview"). Every cell of the chart
// opens the site's one stat card and a click goes where `chartCards` says. The
// LUCK card is the Stats page's own breakdown (`standingsExplain`), read-only.
import { statCard, clearPops, wirePops } from './pop.js';
import { teamHref, statsHref, weekHref } from './links.js';
import { standingsExplain } from './standings-table.js';
// THE CHART'S ROWS, and the formatters they are made of, live in their own
// module since 2026-10-05 so a second page (the Decisions review) draws the
// identical chart. The formatters are imported back rather than kept twice.
import {
  summaryRowsHtml, summaryScales, pct, esc, recordText, signed, relevantChance, PICK_KINDS,
} from './summary-table.js';
import { scope } from './prefs.js';
import { savedConfig, onConnection } from './connection.js';
// THE "OVER TIME" GRAPHS (Tim, 2026-11-29): the maths and the drawing. This
// page hands them its own numbers week by week and draws nothing itself.
import {
  finishedWeeks, placesAfter, luckThrough, seriesOf, pointSpec, trendSvg,
} from './summary-trend.js';

const $ = (id) => document.getElementById(id);
const prefs = scope('summary');

// --------------------------------------------------------------- the contract
//
// THE ADAPTER. `simulateSeason` is being extended for the playoff bracket while
// this page is being written, so exactly ONE function here knows what its result
// rows are called. If the field names land differently, this is the only thing
// that changes — nothing below reads a simulation row directly.
//
// As of 2026-09-16 js/forecast.js returns `pTitle` and `pLast` as probabilities
// in 0..1. The brief this page was built to named them `titlePct` and `lastPct`,
// so both spellings are accepted. A name ending in "Pct" is taken to mean PER
// CENT and divided by a hundred; a name beginning with "p" is taken to be a
// probability and used as it stands. Getting that backwards would put a 4,100%
// title chance on the image, which is the kind of wrong that is at least loud.
//
// The two are deliberately different questions and must never be collapsed:
//   title — wins the CHAMPIONSHIP ROUND of the playoff bracket.
//   loser — finishes LAST IN THE REGULAR-SEASON STANDINGS. Tim's league rule,
//           in his words: "we mark the loser as the person in last place by the
//           end of the regular season, not the playoffs." It is emphatically
//           not the bottom of the consolation ladder, which is not modelled at
//           all. `pLast` is a regular-season placing and owes nothing to the
//           bracket, which is why a season whose table is already decided can
//           still report a loser while the title column is blank.

/**
 * One simulation result row, in this page's own vocabulary.
 *
 * @param {Object} row a `simulateSeason().teams[i]`
 * @returns {{teamId:*, title:number|null, last:number|null}|null}
 *          `title` and `last` are probabilities in 0..1, or null when the
 *          simulation could not produce one (no bracket, typically).
 */
export function adaptSimTeam(row) {
  if (!row || typeof row !== 'object') return null;

  const asProbability = (value, name) => {
    if (!Number.isFinite(value)) return null;
    return /Pct$/.test(name) ? value / 100 : value;
  };
  const pick = (...names) => {
    for (const name of names) {
      const v = asProbability(row[name], name);
      if (v !== null) return v;
    }
    return null;
  };

  return {
    teamId: row.teamId !== undefined ? row.teamId : row.id,
    title: pick('pTitle', 'titlePct'),
    last: pick('pLast', 'lastPct'),
    // Makes the playoffs: the Playoffs page's and Schedule's Playoffs %, read
    // off this same run (same model, inputs and seed). With Bye % and Loser %
    // it feeds the Chance column (`relevantChance`, Tim 2026-11-10).
    playoffs: pick('pPlayoffs'),
    bye: pick('pBye'),
  };
}

// ------------------------------------------------------------------ constants

/**
 * Tim asked for 100,000 by name, so it is not a setting.
 *
 * The Schedule page runs the SAME inputs through the same model at 10,000 by
 * default (see js/capture.js's `simulationInputs`, which both pages call), so
 * the two agree to within its counting noise of about a point; this page's
 * run count is ten times larger and good to about ±0.3. The note says so.
 *
 * Measured against this page's own demo season (10 teams, 30 regular-season
 * games left after week 8, plus the three-round bracket on top of each run) —
 * see the report in the session notes. It is well over a second of straight-line
 * arithmetic, which is why runSimulation() hands off through rAF + setTimeout
 * and paints a working state instead of freezing the tab. A phone is slower;
 * the panel says how long its own run took, measured rather than promised.
 */
const SIM_RUNS = 100000;

/**
 * The same seed the schedule page's simulation uses.
 *
 * Shared deliberately: the two pages simulate the same league off the same
 * model, so given the same inputs they must produce the SAME numbers. A summary
 * that quoted a title chance a point away from the schedule page's would make
 * both look like noise.
 */
const SIM_SEED = 20260901;

// HOW MANY TEAMS MAKE THE PLAYOFFS is read from the league, exactly as the
// Schedule page reads it — `capture.simulationInputs` asks
// `capture.playoffTeams` for it. This page used to use forecast.js's fallback
// of six, always, so a league declaring a four-team bracket got two rounds
// there and three here, and two title chances for one season. Six is still the
// answer for demo and for a league whose settings did not come through, and
// the note says which.

/**
 * Below this many played weeks there is nothing to show.
 *
 * It was three, matching the Stats page's old hold-back. Tim asked (2026-09-16)
 * for LUCK from week 1 on the Stats page, with a ± that narrows, and then
 * (2026-09-17) for this page to follow — the chart is for the group chat from
 * the first week. So the page shows its numbers once one week is decided; the
 * on-screen table carries the same ± as the Stats page, and the note says
 * early numbers swing. Only a season with nothing decided yet is refused.
 */
const MIN_WEEKS = 1;

/**
 * Below this many decided weeks the LUCK column is shown but NOT shaded.
 *
 * It is the page's own existing threshold, used rather than merely printed:
 * renderNote already switches to "Early season … LUCK weights close games
 * heavily on purpose, so one result swings it" below three weeks. A red/green
 * scale is a ranking, and ranking ten managers by a figure the same panel says
 * one game can swing is the failure HANDOFF rule 5 exists to prevent. The
 * number stays on screen with its ± beside it, which is the honest channel for
 * "this is a guess with a range", and the key line says why nothing is shaded.
 *
 * THE TWO PERCENTAGE COLUMNS DO NOT WAIT, and the difference is real rather
 * than a compromise: Title % and Loser % are not measured from the weeks
 * played at all. They are counted from a hundred thousand playings-out of the
 * whole REMAINING season, so in week 1 they rest on more football than they
 * ever will again. What is thin in week 1 is the banked half, and only LUCK
 * comes from it.
 */
const MIN_WEEKS_TO_SHADE_LUCK = 3;

/**
 * The flat-column guard for a column of probabilities — see the identical
 * constant and the identical argument in js/schedule-page.js.
 *
 * js/heat.js's default is 0.05, which is half of one printed tenth of a POINT.
 * These columns are probabilities in 0..1 printed as a whole per cent by
 * `pct()`, so one printed digit is 0.01 and half of one is 0.005. Keeping the
 * points default would refuse to shade any league whose whole title race spans
 * under five percentage points, which is most leagues in September and is
 * exactly the season this chart is sent out every week of.
 */
const PCT_MIN_SPREAD = 0.005;

/**
 * Which week the demo opens on.
 *
 * The demo season is thirteen weeks and every one of them is played (see
 * js/demo-rosters.js — `played: true` is hardcoded), so without a cut-off there
 * would be nothing left to simulate and the title column would be permanently
 * blank. Eight is mid-season: LUCK has had time to settle, and five regular
 * weeks plus the bracket are still to play, so every column on the page has
 * something to say. Tim can move the picker to see any other week, including
 * the early ones the refusal above is about.
 */
const DEMO_THROUGH = 8;

// The share card, in logical pixels. Drawn at CARD_SCALE for retina by setting
// the canvas's width/height ATTRIBUTES — never its CSS size, which would just
// stretch a 1x bitmap and undo the point.
const CARD_W = 760;
const CARD_SCALE = 2;

// The site's own palette, repeated here because a canvas cannot read a CSS
// custom property. Keep these in step with :root in css/app.css by eye; they
// are the only copy and there is nothing that can check them.
const INK = {
  bg: '#171a21',
  band: '#0f1115',
  line: '#272c36',
  text: '#e6e8ec',
  dim: '#8b93a1',
  accent: '#3ba55d',
  err: '#e0525f',
  warn: '#d9a441',
  demoBg: '#3a2f10',
  rowAlt: '#1a1d25',
};

const state = {
  source: prefs.get('source', 'demo'),
  league: null,        // normalised; see normalise()
  throughWeek: 0,      // weeks 1..throughWeek are decided, the rest are played out
  proj: null,          // Map(week -> Map(teamId -> projected)) for weeks still ahead
  projNote: '',        // where those projections came from, in words
  liveWeek: null,      // capture.liveWeek(): where the week in progress stands, or null
  projToken: 0,        // a roster read that lands after the week moved is dropped
  projPending: false,  // a roster read is in flight, so the sim would be doomed
  // "Before week N" for a week already played, when the Schedule page's saved
  // reading for week N is what `proj` holds: { week, spread } — its own spread.
  asOf: null,
  archive: null,       // { key, promise }: the committed readings, asked for once
  sim: null,           // { key, result, ms }
  simPending: null,    // key of a run currently in flight
  simToken: 0,         // a run that lands after the data moved is thrown away
  // The "Over time" box. `simCache` holds the PAST weeks' runs it asked for
  // (key -> { key, result, ms }); the table reads it too, so "Before week N"
  // prints the very run the graph drew for week N - 1.
  simCache: new Map(),
  trend: {
    metric: 'place',   // which graph: place | title | playoffs | luck
    hi: null,          // a team id picked out by name, as a string
    running: false,    // the past weeks are being simulated, one a task
    ran: 0, ms: 0,     // how many of them, and how long they took here
    last: null,        // { league, view, rows, sim } the box was last drawn from
    series: null,      // the lines on screen, for a point's preview
    drawn: 'place',    // the graph those lines are
    luck: null,        // { league, byWeek } LUCK through each past week
    inputs: null,      // { league, ready, byWeek } a past week's simulation inputs
  },
  // The three red/green scales the table was last drawn with, so the tucked
  // note can print their thresholds without recomputing them — and therefore
  // without any chance of the key describing a scale the table did not use.
  heat: null,
  cardText: '',        // the plain-text version of the same chart
  cardDrawn: false,    // whether the canvas holds a real picture
  canShare: false,     // navigator.canShare({files}) said yes, with a real probe
};

// ------------------------------------------------------------------ formatting

// `esc` and `pct` come from js/summary-table.js.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const commas = (n) => Number(n).toLocaleString('en-US');

// ------------------------------------------------------------------ the league
//
// Two sources, one shape. Every panel below reads `state.league` and nothing
// else, so demo and live cannot drift apart.
//
//   teams    [{id, name, teamName}]   `name` is the PERSON — see espn.js
//   played   [{week, homeId, awayId, homeActual, awayActual,
//              homeProjected, awayProjected}]   completed games only
//   weeks    sorted week numbers the fixture list covers
//   data     the schedule in the SHAPE THE SCHEDULE PAGE USES (see
//            capture.normalizeSchedule) — what the simulation is built from,
//            through the same function the Schedule page calls
//   started  week -> teamId -> the started lineup's projection, for the
//            weeks already played: what the scoring spread is measured from
//   lastDecided  the last week with a final result in it

function normalise({ season, name, isDemo, teams, played, data, started }) {
  return {
    season, name, isDemo, teams, played, data, started,
    weeks: data.weeks.slice(),
    // THE SCHEDULE IS THE SOURCE OF TRUTH for where the regular season ends.
    // js/season.js hands over regular-season games only (bracket games are
    // set aside as `playoffGames`), so the last week on it IS the last
    // regular-season week — in any league, without reading a setting. Same
    // rule as the Schedule page.
    lastRegularWeek: capture.regularSeasonLastWeek(data),
    lastDecided: capture.decidedWeeks(data).slice(-1)[0] || 0,
  };
}

/**
 * Is this game still to be played out, as of the week the picker is on?
 *
 * After the cut-off, or not yet decided. At the default cut-off — the last
 * week with a result — that is exactly the Schedule page's live rule ("not
 * final"), which is what lets the two pages hand the simulation the same
 * season. Moving the picker earlier puts decided weeks back into play.
 */
function isRemaining(g) {
  return g.week > state.throughWeek || capture.gameState(g) !== 'final';
}

/** The same rule for any cut-off week — what the graphs' past weeks use. */
const remainingAfter = (through) => (g) =>
  g.week > through || capture.gameState(g) !== 'final';

/**
 * The Schedule page's saved reading for `week` — the projections and the
 * spread as they stood BEFORE that week was played — or null.
 *
 * Read from this browser's time machine (js/snapshots.js), which also holds
 * whatever the committed archive handed over. A reading that does not cover
 * the week it is filed under is no use and is refused.
 */
function savedBefore(week) {
  const cfg = espn.getConfig();
  if (!cfg || !cfg.leagueId) return null;
  const snap = snapshots.get(String(cfg.leagueId), Number(cfg.season), week);
  const got = snap ? snapshots.hydrate(snap) : null;
  const proj = got && got.projection ? got.projection.proj : null;
  if (!proj || !proj.has(week)) return null;
  return {
    proj,
    takenAt: snap.takenAt,
    // The spread in force then, as the Schedule page's replay reads it.
    spread: typeof snap.sigma === 'number'
      ? { sigma: snap.sigma, calibrated: Boolean(snap.sigmaCalibrated), sample: snap.sigmaSample || 0 }
      : null,
  };
}

/** The committed readings for this league, asked for at most once a league. */
function archiveOnce() {
  const cfg = espn.getConfig();
  if (!cfg || !cfg.leagueId) return Promise.resolve();
  const key = `${cfg.leagueId}.${cfg.season}`;
  if (!state.archive || state.archive.key !== key) {
    const entry = { key, ready: false, promise: null };
    entry.promise = snapshots.fetchRemote(String(cfg.leagueId), Number(cfg.season))
      .catch(() => null)
      .then((got) => { entry.ready = true; return got; });
    state.archive = entry;
  }
  return state.archive.promise;
}

async function loadDemo() {
  // A live league's forward projections may still be in the air. They are not
  // this league's: drop them, and let the sample season simulate now rather
  // than wait on a read it will never use (sweep 2026-10-16 #3).
  state.projToken++;
  state.projPending = false;
  state.asOf = null;
  setStatus('Generated sample data — not your real league.');
  const d = generateDemoLeague();
  // The demo carries a projection on every game, played or not, so it needs no
  // roster endpoint: a "remaining" demo game is scored off the number already
  // sitting on it, and a played one is calibrated against it. That is what the
  // Schedule page does with demo data too, through the same functions.
  const nameById = new Map(d.teams.map((t) => [t.id, t.name]));
  const data = capture.normalizeSchedule({
    leagueName: d.name,
    teams: d.teams.map((t) => ({ id: t.id, name: t.name })),
    games: d.games.map((g) => ({
      week: g.week,
      homeId: g.homeId, homeName: nameById.get(g.homeId), homeScore: g.homeActual,
      homeProjected: g.homeProjected,
      awayId: g.awayId, awayName: nameById.get(g.awayId), awayScore: g.awayActual,
      awayProjected: g.awayProjected,
      played: true,   // the demo season is complete; the picker decides "as of"
    })),
  }, { isDemo: true });
  state.league = normalise({
    season: d.season, name: d.name, isDemo: true,
    teams: d.teams.map((t) => ({ id: t.id, name: t.name, teamName: t.teamName || null })),
    played: d.games,
    data,
    started: null,
  });
  state.proj = null;
  state.liveWeek = null;
  state.projNote =
    'The demo season carries its own per-game projections, so no roster read is needed.';
  setThroughWeek(clampWeek(DEMO_THROUGH));
  return true;
}

async function loadLive() {
  // Never read localStorage for the league directly — see PROGRESS.md rule 6.
  const cfg = savedConfig();
  if (!cfg) {
    setStatus('No league connected yet. Connect one on the bar above first.', true);
    return false;
  }

  espn.configure({ leagueId: cfg.leagueId, season: cfg.season });
  setStatus('Loading your league from ESPN…');

  try {
    // TWO different readings of the same schedule, and they are not
    // interchangeable.
    //
    // fetchSeasonData rebuilds each PLAYED week's projected total from the
    // lineup that was actually STARTED that week — which is what ESPN's own
    // site showed at the time, and what Tim's spreadsheet measured LUCK
    // against. fetchSchedule gives the whole fixture list including the games
    // still to come, which the played-games view deliberately omits.
    //
    // The projections for those future weeks are a third thing again: the BEST
    // LEGAL lineup, because that is what a manager will actually field. Using
    // the started lineup for a week nobody has set yet would understate every
    // team by whoever is currently sat on their bench.
    const data = await fetchSeasonData({
      onProgress: (done, total, label) => setStatus(`${esc(label)} (${done}/${total})`),
    });
    const schedule = await fetchSchedule();

    // The started lineups' projections for the played weeks, which
    // fetchSeasonData has just read for LUCK. The Schedule page reads the same
    // numbers off the same weeks' rosters; both measure the scoring spread from
    // them, so both simulate with the same noise.
    const started = new Map();
    for (const g of data.games) {
      if (!started.has(g.week)) started.set(g.week, new Map());
      const row = started.get(g.week);
      if (g.homeProjected > 0) row.set(g.homeId, g.homeProjected);
      if (g.awayProjected > 0) row.set(g.awayId, g.awayProjected);
    }

    state.league = normalise({
      season: data.season, name: data.name, isDemo: false,
      teams: data.teams,
      played: data.games,
      data: capture.normalizeSchedule(schedule, { isDemo: false }),
      started,
    });

    // The last week with a DECIDED result on the schedule — the Schedule page's
    // idea of "played" — rather than the last week anybody has scored in, which
    // mid-week is a game still being played.
    const lastPlayed = state.league.lastDecided;
    setThroughWeek(clampWeek(lastPlayed));
    // LUCK counts only what is decided.
    state.league.played = data.games.filter((g) => g.week <= lastPlayed);

    if (!data.projectionsAvailable && data.games.length) {
      setStatus(
        `Loaded ${data.gamesFound} games from ${esc(data.name)}, but ESPN only returned ` +
        `weekly projections for ${data.gamesWithProjections} of them, so LUCK leaves ` +
        `the missing weeks out.`, true
      );
    } else if (!data.games.length) {
      setStatus(
        `Connected to ${esc(data.name)}, but ESPN has no completed matchups for ` +
        `${data.season} yet. There is nothing to summarise until some weeks are played.`
      );
    } else {
      setStatus(`Loaded ${data.gamesFound} games from ${esc(data.name)}.`);
    }

    // The forward projections are fetched AFTER the page is on screen, because
    // they cost one request per week and the LUCK column does not wait on them.
    refreshProjections();
    return true;
  } catch (err) {
    setStatus(esc(err.message), true);
    return false;
  }
}

/**
 * ESPN's own per-week projection for every week still to play, plus the
 * playoff weeks (as many as the league's bracket has rounds).
 *
 * The bracket weeks are NOT on the regular-season schedule this page reads —
 * js/season.js sets bracket games aside, and ESPN only creates them once the
 * bracket is seeded — so they are derived from where the regular season ends
 * and asked for by number.
 * ESPN really does publish a per-player projection for them (probed 2026-09-16
 * on public leagues 1241838 and 899513), which is what lets a playoff round be
 * scored off the same numbers as week 4 rather than off a season average.
 */
async function refreshProjections() {
  const L = state.league;
  if (!L || L.isDemo) return;

  // The same token guard the schedule page uses: moving the week picker twice
  // in quick succession puts two reads in the air, and the slower one must not
  // land on top of the newer answer.
  const token = ++state.projToken;
  const stale = () => token !== state.projToken;

  // BEFORE A WEEK ALREADY PLAYED (Tim, 2026-11-29: "if you missed a summary you
  // can still send it"). The season is played out from the projections saved
  // before that week — the Schedule page's time machine, from this browser or
  // the committed archive — with the spread saved beside them. No reading: the
  // read below, of ESPN as it stands today, and the note says so.
  state.asOf = null;
  const before = state.throughWeek + 1;
  const past = state.throughWeek < L.lastDecided;
  let missing = false;
  if (past) {
    let saved = savedBefore(before);
    if (!saved) {
      state.projPending = true;
      render();
      await archiveOnce();
      if (stale()) return;
      saved = savedBefore(before);
    }
    if (saved) {
      const when = new Date(saved.takenAt);
      const stamp = Number.isNaN(when.getTime())
        ? ''
        : ` on ${when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
      state.proj = saved.proj;
      state.asOf = { week: before, spread: saved.spread };
      state.liveWeek = null;
      state.projPending = false;
      state.projNote =
        `Weeks ${before} on are scored from the projections saved before week ${before}${stamp}, ` +
        `not today’s.`;
      setStatus(`Loaded ${esc(L.name)} — projections saved before week ${before}.`);
      render();
      return;
    }
    missing = true;
  }

  // Every week with a game still to play out, then the bracket weeks — at the
  // default cut-off, exactly the weeks the Schedule page projects.
  const ahead = L.weeks.filter((w) => (L.data.byWeek.get(w) || []).some(isRemaining));
  const asking = ahead.concat(ahead.length ? playoffWeeks() : []);
  if (!asking.length) return;

  // Until these land, EVERY remaining game has a null projection, so running the
  // simulation now would produce a season with nothing in it — and the panel
  // would then say "the regular season is complete", which is a different and
  // completely wrong statement. So the sim waits, and the table says what it is
  // waiting for.
  state.projPending = true;
  render();

  let weekTeams = new Map();
  try {
    weekTeams = await fetchWeeksRosters(asking, {
      onProgress: (done, total) => {
        if (stale() || done >= total) return;
        setStatus(`Reading ESPN’s projections… week ${done} of ${total}.`);
      },
    });
  } catch {
    weekTeams = new Map();   // ESPN said no; the page says so rather than guessing
  }
  if (stale()) return;
  state.projPending = false;

  // Through the Schedule page's own builder, in the order asked for: the same
  // best-lineup totals, and the same refusal of a projection with a hole in it.
  // One wire read, for the current week — `capture.floorWeek`, the very
  // function the Schedule page calls, so both pages floor identically wherever
  // this page's week picker sits (at its default cut-off that is also the
  // first week ahead, `asking[0]`).
  const floorWeek = capture.floorWeek(L.data);
  let floors = null;
  try {
    if (typeof season.fetchFloors === 'function' && floorWeek) {
      const got = await season.fetchFloors(floorWeek);
      floors = got && got.size ? got : null;
    }
  } catch { floors = null; }
  if (stale()) return;

  const built = capture.buildProjection(L.data, capture.pickWeeks(weekTeams, asking), floors);
  // THE WEEK IN PROGRESS, exactly as the Schedule page reads it (Tim,
  // 2026-10-04): played out from the score so far, not from kickoff. Null when
  // nobody has kicked off, the read fails or a stub has no such read.
  // Never for a week already played: the game being played now is no part of
  // the season as it stood then.
  let live = null;
  if (built && !past && typeof season.fetchProGames === 'function') {
    let proGames = null;
    try { proGames = await season.fetchProGames(); } catch { proGames = null; }
    if (stale()) return;
    if (proGames && Object.keys(proGames).length) {
      live = capture.liveWeek({
        data: L.data, weekTeams, slots: built.slots, floors, proGames,
        asOf: typeof season.weekReadAt === 'function'
          ? season.weekReadAt(capture.openWeeks(L.data)[0]) : null,
      });
    }
  }
  state.liveWeek = live;
  state.proj = built ? built.proj : null;
  state.projNote = built
    ? `Weeks still to play are scored from ESPN’s own per-player projection for ` +
      `that week, with the best legal lineup filled.`
    : `ESPN returned no usable projection for the weeks still to play, so the ` +
      `simulation has nothing to play them out with.`;
  if (missing && built) {
    state.projNote =
      `No projections were saved before week ${before}, so ESPN’s current ones are used. ` +
      state.projNote;
  }

  // THE FLOOR, SAID (rule 7, AUDIT §1.5): it moves every projected week the
  // simulation plays, so the numbers it used are printed with the rest.
  const floorSaid = built ? describeFloors(floors, { week: floorWeek }) : '';
  if (floorSaid) state.projNote += ` ${floorSaid}`;
  if (live) {
    state.projNote +=
      ` Week ${live.week} is under way, so it is played out from where it stands: the points ` +
      `each lineup has scored so far plus the projection of the players still to play, with ` +
      `the spread cut down to the share of the week that is left.`;
  }

  if (built && !built.countsKnown) {
    state.projNote +=
      ' The starting slots could not be read off the lineups, so a standard ten-slot ' +
      'lineup was assumed.';
  }
  setStatus(built
    ? `Loaded ${esc(L.name)} — ESPN’s own projections read for ` +
      `${plural(built.weeksCovered.length, 'week')} ahead, including the bracket weeks.`
    : `Loaded ${esc(L.name)}, but ESPN returned no projection for any week still to ` +
      `play, so the simulation has nothing to play them out with.`, !built);
  render();
}

// ---------------------------------------------------------------- week picker

/** Keep a week inside the fixture list, and never below week 1. */
function clampWeek(w) {
  const L = state.league;
  if (!L || !L.weeks.length) return 0;
  return Math.max(L.weeks[0], Math.min(L.lastRegularWeek, Number(w) || 0));
}

function setThroughWeek(w) {
  state.throughWeek = w;
}

/** The scoring weeks the bracket falls in, one per round — the shared rule. */
function playoffWeeks() {
  return state.league ? capture.playoffWeeks(state.league.data) : [];
}

// --------------------------------------------------------------------- the view
//
// Everything the table and the image both need, worked out once. Two panels
// reading two slightly different splits of the season is how a page ends up
// contradicting itself in public.

function buildView() {
  const L = state.league;
  if (!L) return null;

  const through = state.throughWeek;

  // LUCK comes from js/stats.js, computed over the banked half of the season and
  // nowhere else. `luckScore` is the sheet's own LUCK column, recovered verbatim
  // as `leagueAvgActual - (PTW - SD)`; the stats page reads the same field off
  // the same function. Note the league-average term inside it is computed from
  // the games handed in, so restricting to weeks 1..N genuinely gives LUCK AS OF
  // week N rather than the whole season's answer with some rows removed.
  // A manager with no banked game has no LUCK — stats.js averages his empty
  // season to 0, which is not a score. It happens in week 1 once one matchup
  // is final and his own is still being played.
  // `luckThrough` (js/summary-trend.js) is that calculation, moved out whole so
  // the Luck graph's earlier weeks are this column and not a second one.
  const { banked, weeksPlayed, stats, luckById, luckMarginById } = luckThrough(L, through);

  return {
    through,
    banked,
    weeksPlayed,
    enough: weeksPlayed >= MIN_WEEKS,
    stats,               // the LUCK card's parts are read off it (`chartCards`)
    luckById,
    luckMarginById,
    recordById: recordsOf(L.data),
    chanceById: liveChances(),
    teams: L.teams,
  };
}

/**
 * Each manager's chance of winning the game he is playing right now, to a
 * tenth — `capture.liveWinChances`, the one place it is worked out (Schedule
 * and Stats print the same record from it). Tim, 2026-10-05: "for an
 * uncompleted matchup put the decimal place record there instead of whole
 * number record like we have in the simulation section".
 *
 * Empty — every Record a whole number — on demo, with no matchup under way,
 * and when the week picker has been stepped back: the record is then "as of
 * week N", and the game being played now is no part of that.
 */
function liveChances() {
  const L = state.league;
  if (!L || L.isDemo || !state.liveWeek || state.throughWeek < L.lastDecided) return new Map();
  const { sigma } = capture.leagueSpread(L.data, (g) => !isRemaining(g), L.started);
  return capture.liveWinChances({ data: L.data, live: state.liveWeek, sigma });
}

/**
 * Each manager's win–loss record over the games this page treats as decided —
 * Tim, 2026-09-27: "shows each players win/loss ratio aswell (4W/2L)".
 *
 * THE SAME GAMES THE SIMULATION BANKS, by the same rule as
 * `capture.simulationInputs`: not still to play out (`isRemaining`, so it
 * follows the week picker), a real result (`winnerOf`, so a game in progress
 * counts for nobody), byes skipped. So wins + ties/2 here is exactly the
 * banked win total the title odds start from.
 *
 * @returns {Map<*, {w:number, l:number, t:number}>}
 */
function recordsOf(data) {
  const rec = new Map(data.teams.map((t) => [t.id, { w: 0, l: 0, t: 0 }]));
  for (const g of data.games) {
    if (g.homeId == null || g.awayId == null) continue;
    const h = rec.get(g.homeId);
    const a = rec.get(g.awayId);
    if (!h || !a || isRemaining(g)) continue;
    const winner = capture.winnerOf(g);
    if (winner === 'home') { h.w++; a.l++; }
    else if (winner === 'away') { a.w++; h.l++; }
    else if (winner === 'tie') { h.t++; a.t++; }
  }
  return rec;
}

// `recordText(row)` — "4-2", "4-2-1" with a tie, "3.2-2.8" while his game is
// being played (Tim, 2026-09-27, on 4W/2L: "a little messy" — picked 7-1,
// ESPN's own form) — comes from js/summary-table.js; `row.rec` is
// `capture.recordNow`, built in `buildRows`.

/**
 * Everything simulateSeason needs, plus a key that changes exactly when the
 * answer would.
 *
 * In the key: the run count, the cut-off week, the spread, the teams, each
 * team's banked wins and points, every remaining game's two projections, the
 * field size, the bracket weeks and their projections. Not in it: anything
 * about who is reading, because that changes nothing about the season being
 * played out.
 */
function simInputs(view) {
  return inputsAt(view.through);
}

/**
 * The simulation's inputs for the season as it stood after week `through` —
 * ONE function for the table ("Before week N") and for every point of the
 * Title % and Playoff % graphs, so a point and the table can only agree.
 *
 * The week the picker is on is built from what the page holds (`state.proj`,
 * the saved spread, the week in progress). Any OTHER week is a past one: the
 * demo carries its own projections; a real league is built from the reading
 * saved before the next week, and with no reading there is no honest figure —
 * null, which the graph draws as a gap.
 */
function inputsAt(through) {
  const L = state.league;
  if (!L || !L.teams.length) return null;
  const picked = through === state.throughWeek;
  if (!picked) {
    const memo = trendMemo('inputs');
    if (!memo.byWeek.has(through)) memo.byWeek.set(through, buildInputs(through, false));
    return memo.byWeek.get(through);
  }
  return buildInputs(through, true);
}

function buildInputs(through, picked) {
  const L = state.league;
  const rem = remainingAfter(through);
  let proj = state.proj;
  let saved = picked ? state.asOf && state.asOf.spread : null;
  if (!picked && !L.isDemo) {
    const reading = savedBefore(through + 1);
    if (!reading) return null;
    proj = reading.proj;
    saved = reading.spread;
  }

  // Only banked games feed the spread: a forecast may not learn from the games
  // it is being asked to forecast. Each banked score is set against its started
  // lineup's projection — the Schedule page's residuals exactly — and below
  // twelve of them calibrateSigma says it assumed rather than pretending.
  // Before a week already played, with a saved reading: the spread saved with
  // it, as the Schedule page's replay uses — not one measured since.
  const spread = saved || capture.leagueSpread(L.data, (g) => !rem(g), L.started);

  // THE SCHEDULE PAGE'S OWN BUILDER. Title % here and there is one question
  // about one league, so it is asked with one banked table, one set of
  // remaining games and projections, and one bracket — read from the league.
  // The week in progress is played from where it stands only at the default
  // cut-off; stepped back, it is a week like any other still to play.
  const built = capture.simulationInputs({
    data: L.data,
    isRemaining: rem,
    proj,
    sigma: spread.sigma,
    live: !picked || L.isDemo || through < L.lastDecided ? null : state.liveWeek || null,
  });
  if (!built) return null;

  const key = JSON.stringify([SIM_RUNS, through, ...built.keyParts]);
  return { ...built, spread, key };
}

/** One season simulation, timed: the table's run and each past week's. */
function simulate(inputs) {
  const t0 = Date.now();
  const result = forecast.simulateSeason({
    teamIds: inputs.teamIds,
    banked: inputs.banked,
    games: inputs.games,
    sigma: inputs.spread.sigma,
    runs: SIM_RUNS,
    seed: SIM_SEED,
    playoff: inputs.playoff,
  });
  return { key: inputs.key, result, ms: Date.now() - t0 };
}

/** rAF then a task: the work lands after the browser has painted. */
function afterPaint(fn) {
  const later = () => setTimeout(fn, 0);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(later);
  else later();
}

/**
 * Run the simulation off the critical path.
 *
 * 100,000 runs is well over a second of straight-line arithmetic. Done inline it
 * would freeze the tab with the "Simulating…" state never painted — the one
 * frame that exists to say the wait is deliberate. rAF fires BEFORE the next
 * paint, so it alone would not help; the setTimeout inside it is what lands the
 * work in a fresh task after the browser has actually drawn.
 *
 * The elapsed time is kept and shown. On Tim's phone this will be slower than on
 * a laptop, and a measured number is worth more than a promise about one.
 */
function runSimulation(inputs) {
  const token = ++state.simToken;
  state.simPending = inputs.key;

  afterPaint(() => {
    if (token !== state.simToken || !state.league) return;
    const run = simulate(inputs);
    if (token !== state.simToken || !state.league) return;
    // Cached even when null, so a league the model cannot handle is reported
    // once rather than retried on every repaint.
    state.sim = run;
    state.simPending = null;
    render();
  });
}

// ------------------------------------------------------------------- rendering

function render() {
  const L = state.league;
  if (!L) return;

  $('modeBadge').className = 'badge ' + (L.isDemo ? 'demo' : 'live');
  $('modeBadge').textContent = L.isDemo ? 'Demo' : 'Live';

  const view = buildView();
  const inputs = simInputs(view);

  // A week the "Over time" box has already simulated is that very run: same
  // inputs, same seed, same answer — so it is used, not run again.
  if (inputs && (!state.sim || state.sim.key !== inputs.key) && state.simCache.has(inputs.key)) {
    state.sim = state.simCache.get(inputs.key);
  }

  // Kick a run only when the answer on screen is not already the right one —
  // and never while the projections it would need are still being read, because
  // a season with no playable games in it does not report as "waiting", it
  // reports as a decided season, which is a completely different claim.
  if (view.enough && inputs && !state.projPending
      && (!state.sim || state.sim.key !== inputs.key)
      && state.simPending !== inputs.key) {
    runSimulation(inputs);
  }

  const sim = state.sim && inputs && state.sim.key === inputs.key ? state.sim : null;
  const rows = buildRows(view, sim);

  $('pageSub').textContent = L.isDemo
    ? `Demo League · week ${view.through} of ${L.lastRegularWeek} · generated data, so you can see the layout`
    : `${L.name} · ${L.season} · summary through week ${view.through}`;

  renderWeekPicker();
  renderTable(view, rows, sim, inputs);
  renderNote(view, sim, inputs);
  renderCard(view, rows, sim, inputs);
  state.trend.last = { league: L, view, rows, sim };
  paintTrend();
}

// ------------------------------------------------------------------ over time
//
// Tim, 2026-11-29: "add graphs that show … how user's place or other things
// have changed over time throughout the week." Read as week by week: one line
// a manager, one graph at a time (Place | Title % | Playoff % | Luck).
//
// EVERY POINT IS A NUMBER THIS PAGE ALREADY HAS A FUNCTION FOR. The last point
// of each line is the table's own figure (`rows`, `view.luckById`); an earlier
// week is that same function asked about that week — `inputsAt(w)` + the one
// simulation for the two chances, `luckThrough` for LUCK, the finished weeks'
// results for Place. A week with no figure is a gap.
//
// THE PAST WEEKS' SIMULATIONS COST NOTHING UNTIL ASKED FOR: the box opens on
// Place, and Title % / Playoff % run them one a task, newest week first, with
// the box saying how far along it is. They are kept (`state.simCache`), so the
// other chance, and "Before week N", reuse them.

const SIM_METRICS = new Set(['title', 'playoffs']);

/** A per-league memo on `state.trend` — dropped when the league (or, for the
 *  inputs, what the committed readings hold) changes. */
function trendMemo(name) {
  const L = state.league;
  const ready = readingsReady();
  const have = state.trend[name];
  if (have && have.league === L && have.ready === ready) return have;
  return (state.trend[name] = { league: L, ready, byWeek: new Map() });
}

/** LUCK through a past week: `luckThrough`, the table's own. */
function luckAt(week) {
  const memo = trendMemo('luck');
  if (!memo.byWeek.has(week)) memo.byWeek.set(week, luckThrough(state.league, week).luckById);
  return memo.byWeek.get(week);
}

/** Has this league's committed archive of readings been asked for and answered? */
function readingsReady() {
  const L = state.league;
  if (!L || L.isDemo) return true;
  const cfg = espn.getConfig();
  if (!cfg || !cfg.leagueId) return true;   // nothing to ask for
  return !!(state.archive && state.archive.ready
    && state.archive.key === `${cfg.leagueId}.${cfg.season}`);
}

/** The past weeks whose simulation the graph on screen still needs. */
function trendPending() {
  const L = state.league;
  if (!L || !SIM_METRICS.has(state.trend.metric) || state.projPending) return [];
  return L.weeks.filter((w) => w < state.throughWeek).filter((w) => {
    const inputs = inputsAt(w);
    return inputs && !state.simCache.has(inputs.key);
  });
}

/** The lines for the graph the switch is on, and what is still missing. */
function trendModel(view, rows) {
  const L = state.league;
  const metric = state.trend.metric;
  const weeks = view.enough ? L.weeks.filter((w) => w <= view.through) : [];
  const pending = [];
  const blank = [];
  let valueAt;
  if (metric === 'place') {
    // A week still being played has no standings yet.
    const done = new Set(finishedWeeks(L.data, view.through));
    valueAt = (w) => (done.has(w) ? placesAfter(L.data, w) : (blank.push(w), null));
  } else if (metric === 'luck') {
    valueAt = (w) => (w === view.through ? view.luckById : luckAt(w));
  } else {
    const now = new Map(rows.map((r) => [r.id, r[metric]]));
    valueAt = (w) => {
      if (w === view.through) return now;
      const inputs = inputsAt(w);
      if (!inputs) { blank.push(w); return null; }
      const run = state.simCache.get(inputs.key);
      if (!run) { pending.push(w); return null; }
      const at = new Map();
      for (const raw of (run.result && run.result.teams) || []) {
        const row = adaptSimTeam(raw);
        if (row) at.set(row.teamId, row[metric]);
      }
      return at;
    };
  }
  return { metric, weeks, pending, blank, series: seriesOf(L.teams, weeks, valueAt) };
}

/** Draw the box from what the page last rendered. Cheap; called freely. */
function paintTrend() {
  const L = state.league;
  const T = state.trend;
  const chart = $('trendChart');
  if (!L || !chart || !T.last || T.last.league !== L) return;
  const { view, rows, sim } = T.last;

  $('trendToggle').querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.metric === T.metric));

  const model = trendModel(view, rows);
  const cfg = L.isDemo ? null : savedConfig();
  const mine = cfg && cfg.teamId != null ? cfg.teamId : null;
  T.series = model.series;
  T.drawn = model.metric;
  chart.innerHTML = trendSvg(model.series, {
    metric: model.metric,
    width: Math.min(720, Math.max(240, chart.clientWidth || 340)),
    mine,
    hi: T.hi,
  });

  // The names: one a line, in the lines' own colours. Built once a league and
  // then only re-marked, so a tap never moves or replaces what was tapped.
  const legend = $('trendLegend');
  const sig = L.teams.map((t) => `${t.id}:${t.name}`).join('|');
  if (legend.getAttribute('data-sig') !== sig) {
    legend.setAttribute('data-sig', sig);
    legend.innerHTML = L.teams.map((t, i) =>
      `<button type="button" class="st-chip" data-team="${esc(t.id)}">` +
      `<i style="background:var(--series-${(i % 10) + 1})"></i><span>${esc(t.name)}</span></button>`).join('');
  }
  legend.querySelectorAll('[data-team]').forEach((chip) => {
    const id = chip.getAttribute('data-team');
    chip.classList.toggle('mine', mine !== null && String(mine) === id);
    chip.classList.toggle('on', T.hi === id);
    chip.setAttribute('aria-pressed', T.hi === id ? 'true' : 'false');
  });

  // ONE short line: what the box is doing, or what is missing, or the hint.
  const sims = SIM_METRICS.has(model.metric);
  let status = '';
  if (!view.enough) {
    status = '';
  } else if (sims && !readingsReady()) {
    status = 'Reading saved projections…';
  } else if (sims && model.pending.length) {
    const total = model.weeks.length - model.blank.length;
    status = `Simulating… ${total - model.pending.length} of ${total} weeks.`;
  } else if (sims && !sim) {
    status = 'Simulating…';
  } else if (sims && model.blank.length) {
    status = `No saved projections for ${model.blank.length} of ${model.weeks.length} weeks.`;
  } else if (model.metric === 'place' && model.blank.length) {
    status = `Week ${model.blank[0]} is still being played.`;
  } else {
    status = 'Tap a name to highlight its line.';
  }
  $('trendStatus').textContent = status;

  const notes = [
    '<strong>Place</strong> is the standings after each finished week: wins (a tie is half a ' +
    'win), then points scored. ESPN may split ties another way.',
    '<strong>Title %</strong> and <strong>Playoff %</strong> are the chart’s own simulation as ' +
    'the season stood after each week — the figures “Before week” shows for it.' +
    (L.isDemo ? '' : ' A past week is drawn only where projections were saved before the next ' +
      'one, by the Schedule page’s time machine; the rest is left blank, not guessed.'),
    '<strong>Luck</strong> is the chart’s LUCK counted through each week.',
  ];
  if (T.ran) {
    notes.push(`${plural(T.ran, 'past week')} simulated in ${(T.ms / 1000).toFixed(1)}s on this device.`);
  }
  $('trendNote').innerHTML = notes.map((t) => `<p>${t}</p>`).join('');

  // Not while the picked week's projections are being read: `trendPending`
  // waits for them, and their landing draws this box again.
  if (view.enough && sims && !T.running && !state.projPending
      && (model.pending.length || !readingsReady())) runTrend();
}

/**
 * Simulate the past weeks the graph needs, ONE A TASK, so the page paints and
 * answers between them. It keeps no list: each step asks what is still missing
 * for whatever is on screen now, so a week pick, a league change or a switch
 * to another graph mid-way needs no cancelling.
 */
function runTrend() {
  const T = state.trend;
  if (T.running) return;
  T.running = true;
  const step = async () => {
    try {
      const L = state.league;
      // A real league's past weeks come from saved readings: this browser's,
      // plus the committed archive, asked for once.
      if (L && !L.isDemo && SIM_METRICS.has(T.metric)) await archiveOnce();
      const todo = trendPending();
      if (!todo.length) {
        T.running = false;
        paintTrend();
        return;
      }
      // Newest first: the line grows back from now.
      const run = simulate(inputsAt(todo[todo.length - 1]));
      state.simCache.set(run.key, run);
      T.ran += 1;
      T.ms += run.ms;
      paintTrend();
      afterPaint(step);
    } catch {
      T.running = false;
    }
  };
  afterPaint(step);
}

/**
 * One row per league member, in the order the image and the table both use.
 *
 * Sorted by title chance minus loser chance where there is one, then by LUCK —
 * so the person the chart is about is at the top rather than whoever ESPN
 * happens to list first. Tim, 2026-10-22: "If one user has a 12% chance to win
 * and a 1% chance to lose they should go above a user with a 13% chance to win
 * and a 4% chance to lose."
 * The table's own headers can re-sort it; the IMAGE is always this order,
 * because a picture cannot be re-sorted by the person reading it.
 */
function buildRows(view, sim) {
  const byId = new Map();
  const noByes = !!(sim && sim.result && sim.result.playoff && !(sim.result.playoff.byes > 0));
  if (sim && sim.result) {
    for (const raw of sim.result.teams || []) {
      const row = adaptSimTeam(raw);
      if (row) byId.set(row.teamId, row);
    }
  }

  const rows = view.teams.map((t) => {
    const s = byId.get(t.id) || null;
    const record = view.recordById.get(t.id) || null;
    return {
      id: t.id,
      name: t.name,
      teamName: t.teamName || null,
      record,
      // What is printed: the banked record, plus the game being played as its
      // win chance. The table, the copied text and the image all read this.
      rec: record
        ? capture.recordNow(record, view.chanceById.get(t.id) ?? null, { sep: '-' })
        : null,
      // Every number is null-or-real. `enough` is the early-season refusal:
      // below it there is no number to show, which is a different thing from a
      // number that happens to be zero.
      luck: view.enough ? view.luckById.get(t.id) ?? null : null,
      luckMargin: view.enough ? view.luckMarginById.get(t.id) ?? null : null,
      title: view.enough && s ? s.title : null,
      last: view.enough && s ? s.last : null,
      // Feeds the Chance column only, and NEVER the sort below (Tim, 2026-10-26:
      // "Add playoff % to the summary message now. Don't let it affect the
      // ordering of the players.").
      playoffs: view.enough && s ? s.playoffs : null,
      // A bracket with no byes (four teams) has no Bye % to show: missing, so
      // the Chance column skips it rather than reading 0% for everyone.
      bye: view.enough && s && noByes !== true ? s.bye : null,
    };
  });

  const standing = (r) => (r.title == null && r.last == null ? -Infinity : (r.title ?? 0) - (r.last ?? 0));
  rows.sort((a, b) =>
    (standing(b) - standing(a) || 0) ||
    (b.luck ?? -Infinity) - (a.luck ?? -Infinity) ||
    String(a.name).localeCompare(String(b.name))
  );
  return rows;
}

function renderWeekPicker() {
  const L = state.league;
  const sel = $('weekSelect');
  // Live data can only be summarised up to the last week that has a result;
  // the demo's whole season is played, so its picker offers all of it.
  const lastOffered = L.isDemo ? L.lastRegularWeek : L.lastDecided;

  const weeks = L.weeks.filter((w) => w <= Math.max(lastOffered, L.weeks[0] ?? 0));
  sel.innerHTML = weeks
    // "Before week ___" (Tim, 2026-11-29): the summary through week w is the
    // one sent before week w + 1. The value stays the last week counted.
    .map((w) => `<option value="${w}"${w === state.throughWeek ? ' selected' : ''}>${w + 1}</option>`)
    .join('');
  sel.value = String(state.throughWeek);
}

function renderTable(view, rows, sim, inputs) {
  const table = $('summaryTable');
  const tbody = table.querySelector('tbody');

  // THE ROWS ARE BUILT IN js/summary-table.js (one implementation, shared with
  // the Decisions review). An empty percentage is one of three different facts
  // and the rows say which: `waiting` prints "…" for a run still going.
  const waiting = view.enough && !sim;

  // THREE SCALES, ONE PER COLUMN, AND ONE OF THEM IS INVERTED (`summaryScales`).
  //
  //   LUCK    — high is good: the page's own definition is "above zero means
  //             the season has broken your way". Held back until week
  //             MIN_WEEKS_TO_SHADE_LUCK; see that constant.
  //   Title % — high is good. Nothing to argue about.
  //   Loser % — INVERTED. This is the one column on the site where getting the
  //             direction wrong would be visible to nine other people: the
  //             wooden-spoon favourite would be painted the brightest green in
  //             the chart Tim sends to the group chat. Low is good.
  //
  // The comparison group is the same column down the ten managers, which is
  // what this table is made of and nothing else. `PCT_MIN_SPREAD` on the two
  // probability columns, the points default on LUCK, which is printed to a
  // tenth like every other point figure on the site.
  const shadeLuck = view.enough && view.weeksPlayed >= MIN_WEEKS_TO_SHADE_LUCK;
  const scales = summaryScales(rows, { shadeLuck, minSpread: PCT_MIN_SPREAD });
  const { luck: heatLuck, title: heatTitle, last: heatLast } = scales;

  // YOUR ROW, marked as the Stats standings mark it (`tr.me`): the "You are"
  // team of the connection bar. The league's own rows only — a demo manager who
  // happens to share the id is nobody's team. The image and the copied text
  // are drawn from `rows` and never see this.
  const cfg = state.league.isDemo ? null : savedConfig();
  const me = cfg && cfg.teamId != null ? cfg.teamId : null;

  // A card on every cell (`cards` is this page's opt-in; the Decisions review's
  // copy of the chart passes none). The cells the old cards hung off are about
  // to go, so the cards go first.
  clearPops(POP);
  const cards = chartCards(view, rows, sim);

  tbody.innerHTML = summaryRowsHtml(rows, { enough: view.enough, waiting, scales, me, cards, pick: true });

  resort(table);
  // The scales are kept for renderNote, which prints their thresholds under
  // "What the numbers mean". render() calls renderTable before renderNote, so
  // this is always the scale the rows on screen were actually drawn with —
  // which is the property that stops the key and the table drifting apart.
  state.heat = { luck: heatLuck, title: heatTitle, last: heatLast, shadeLuck };
  renderHeatKey(view, { heatLuck, heatTitle, heatLast, shadeLuck });

  const status = $('simStatus');
  if (!view.enough) {
    // The early-season refusal stays on screen; the reasoning is in the note.
    status.textContent = 'No week of this season has been decided yet, so there is nothing to show.';
  } else if (state.projPending) {
    status.textContent =
      'Reading ESPN’s projections for the weeks still to play — one request per week, ' +
      'and the simulation starts when they land.';
  } else if (!sim) {
    status.textContent =
      `Simulating ${commas(SIM_RUNS)} seasons… the page stays responsive while it runs.`;
  } else if (!sim.result) {
    status.textContent =
      'The simulation could not run on this season — see the note below.';
  } else if (!sim.result.games && sim.result.skipped) {
    // GAMES LEFT, BUT NOTHING TO PLAY THEM WITH. Not the same fact as a decided
    // season, and reporting it as one would be a confident lie about the state
    // of the league.
    status.textContent =
      `${plural(sim.result.skipped, 'game')} are still to play, but none of them carries a ` +
      'projection for both sides, so there was nothing to simulate.';
  } else if (!sim.result.games) {
    status.textContent =
      'The regular season is complete: there is nothing left to play out, so the ' +
      'loser column is the final table rather than a frequency.';
  } else {
    const took = sim.ms >= 1000 ? `${(sim.ms / 1000).toFixed(1)}s` : `${sim.ms}ms`;
    status.textContent =
      `${commas(sim.result.runs)} simulated seasons, ${plural(sim.result.games, 'game')} ` +
      `played out in each, in ${took} on this device.` +
      (inputs && inputs.playable < sim.result.games
        ? ` ${plural(sim.result.games - inputs.playable, 'game')} had no projection to play with.`
        : '');
  }
}

// ------------------------------------------------------- what a cell is made of
//
// Tim, 2026-10-08: every number and name gets a preview, and a click on it is a
// connector (docs/previews-plan.md, "Summary"). One card a cell, built from
// what this page already holds — no read is made for any of them:
//
//   Member   the team card: record, average score, the next week's projection
//            -> that team's roster on Analysis
//   Record   W-L by week, each with its opponent and score
//            -> Week matchups on Schedule, on the last week counted
//   LUCK     the Stats page's own breakdown (`standingsExplain`): League avg,
//            Opp Avg, Luck/wk, Close luck, adding up to the cell; where it ranks
//            -> that team on Stats
//   Title %  how many of the simulated seasons, the league's average, the rank
//   Loser %  -> the simulation on Schedule
//
// The image and its text copy are drawn from `rows` and never see any of this.

/** The prefix this page's cards are registered under (`clearPops`). */
const POP = 'sum';

/** The Schedule page's simulation panel — where the two chances are worked out
 *  ten thousand seasons at a time. `tests/test-summary.mjs` checks the panel
 *  still carries this id. */
const SIM_HREF = 'schedule.html#simPanel';

/**
 * The `cards` option of `summaryRowsHtml`: for each column, a function from a
 * row to the attribute of that cell's card ('' for a cell with nothing behind
 * it — a dash).
 */
function chartCards(view, rows, sim) {
  const L = state.league;
  const same = (a, b) => String(a) === String(b);
  const nameOf = (id) => (L.teams.find((t) => same(t.id, id)) || {}).name || '—';
  const teamOf = (id) => view.stats.teams.find((t) => same(t.id, id)) || null;
  const attr = (spec) => (spec ? statCard(spec, { prefix: POP }) : '');
  const sideOf = (g, id) => (same(g.homeId, id) ? 'home' : same(g.awayId, id) ? 'away' : null);
  const one = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '—');

  // WHERE A NUMBER RANKS, in the scale's own plain words ("2nd highest of 10").
  // Its own three scales rather than the table's: LUCK is ranked from week 1,
  // though it is not SHADED until week three.
  const column = (key, opts) => heatScale(rows.map((r) => r[key]), opts);
  const ranks = {
    luck: column('luck'),
    title: column('title', { minSpread: PCT_MIN_SPREAD }),
    last: column('last', { minSpread: PCT_MIN_SPREAD }),
    playoffs: column('playoffs', { minSpread: PCT_MIN_SPREAD }),
    bye: column('bye', { minSpread: PCT_MIN_SPREAD }),
  };
  const standing = (key, v) => { const h = heatOf(v, ranks[key]); return h ? h.standing : ''; };
  const mean = (key) => {
    const xs = rows.map((r) => r[key]).filter(Number.isFinite);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };

  // The next week with a game still to play out — "this week", as of the picker.
  const nextWeek = L.weeks.find((w) => (L.data.byWeek.get(w) || []).some(isRemaining)) ?? null;
  const gameIn = (week, id) => (L.data.byWeek.get(week) || []).find((g) => sideOf(g, id)) || null;

  const chance = (key, label, counted) => (r) => {
    const p = r[key];
    const res = sim && sim.result;
    if (!res || !Number.isFinite(p)) return '';
    const avg = mean(key);
    const rank = standing(key, p);
    return attr({
      title: r.name,
      sub: label,
      rows: [
        // With no game left the column is the final table, not a count.
        ...(res.games > 0
          ? [{ label: counted, value: `${commas(Math.round(p * res.runs))} of ${commas(res.runs)}` }] : []),
        ...(avg === null ? [] : [{ label: 'League average', value: pct(avg) }]),
        ...(rank ? [{ label: 'Rank', value: rank }] : []),
      ],
      total: { label, value: pct(p) },
      href: SIM_HREF,
      hrefLabel: 'Open simulation',
    });
  };

  return {
    name(r) {
      const t = teamOf(r.id);
      const g = nextWeek === null ? null : gameIn(nextWeek, r.id);
      const proj = g ? capture.projectedPoints(g, sideOf(g, r.id), state.proj) : null;
      return attr({
        title: r.name,
        sub: r.teamName || '',
        rows: [
          ...(r.rec ? [{ label: 'Record', value: r.rec.text }] : []),
          ...(t && t.weekly.length ? [{ label: 'Avg', value: t.avgActual }] : []),
          ...(proj === null ? [] : [{ label: `Week ${nextWeek} proj`, value: proj }]),
        ],
        href: teamHref(r.id, nextWeek),
        hrefLabel: 'Open roster',
      });
    },

    record(r) {
      if (!r.rec) return '';
      // The games `recordsOf` counted, by its own rule.
      const games = L.data.games
        .filter((g) => g.homeId != null && g.awayId != null && sideOf(g, r.id) &&
          !isRemaining(g) && capture.winnerOf(g))
        .sort((a, b) => a.week - b.week);
      const list = games.map((g) => {
        const home = sideOf(g, r.id) === 'home';
        const winner = capture.winnerOf(g);
        const res = winner === 'tie' ? 'T' : (winner === 'home') === home ? 'W' : 'L';
        const [mine, theirs] = home ? [g.homeScore, g.awayScore] : [g.awayScore, g.homeScore];
        const score = typeof mine === 'number' && typeof theirs === 'number'
          ? ` ${one(mine)}–${one(theirs)}` : '';
        return {
          lead: g.week,
          label: nameOf(home ? g.awayId : g.homeId),
          html: `<span class="${res === 'W' ? 'pos' : res === 'L' ? 'neg' : 'muted'}">${res}</span>${score}`,
        };
      });
      // The game being played, counted as its chance (the decimal in the cell).
      const live = r.rec.live && state.liveWeek ? gameIn(state.liveWeek.week, r.id) : null;
      if (live) {
        const p = Math.min(1, Math.max(0, view.chanceById.get(r.id) ?? 0));
        list.push({
          lead: live.week,
          label: nameOf(sideOf(live, r.id) === 'home' ? live.awayId : live.homeId),
          value: `${Math.round(p * 100)}% to win`,
        });
      }
      if (!list.length) return '';
      return attr({
        title: r.name,
        sub: 'Record',
        head: ['Wk', 'Opponent', 'Score'],
        rows: list,
        total: { label: 'Record', value: r.rec.text },
        foot: r.rec.live ? r.rec.title : '',
        href: weekHref(view.through),
        hrefLabel: 'Open Schedule',
      });
    },

    luck(r) {
      const t = teamOf(r.id);
      const ex = t && view.enough && r.luck !== null ? standingsExplain(view.stats, t, 'luckScore') : null;
      if (!ex) return '';
      const num = (x) => (x.signed ? signed(x.value) : one(x.value));
      return attr({
        title: r.name,
        sub: 'LUCK',
        rows: ex.rows.map((x) => ({ label: x.label, html: num(x) })),
        total: { label: 'LUCK', html: num(ex.foot) },
        foot: standing('luck', r.luck),
        href: statsHref(r.id),
        hrefLabel: 'Open Stats',
      });
    },

    title: chance('title', 'Title %', 'Seasons won'),
    last: chance('last', 'Loser %', 'Seasons last'),
    // The Chance column: the card of whichever figure the cell shows.
    pick(r) {
      const c = relevantChance(r);
      return c ? chance(c.kind, PICK_KINDS[c.kind].label, PICK_KINDS[c.kind].counted)(r) : '';
    },
  };
}

/**
 * The VISIBLE half of the key — channel 4 of "never colour alone".
 *
 * It is split the way the Stats page splits the same thing, and the split is
 * the house rule rather than a preference: what is on screen is only what
 * changes what a number MEANS — which end is good, and the fact that Loser % is
 * turned over — while `describeHeat`'s full sentence, the thresholds a reader
 * checks a cell against, goes into the tucked note with the rest of the method
 * (see renderNote). Putting all of it here added about ninety words to the
 * panel, which is the prose creep `tests/text-audit.mjs` exists to measure.
 *
 * It sits on the PAGE and never on the image, which is the decision argued at
 * length above renderCard().
 *
 * Three states, and they are three different facts that must not share a
 * sentence — the same discipline the three empty-percentage states in
 * `renderTable` already follow:
 *   - nothing shaded at all, because the season has not started;
 *   - the percentages shaded and LUCK deliberately not, because it is too early
 *     for it to mean anything (and a reader would otherwise read the absence as
 *     a bug);
 *   - everything shaded.
 */
function renderHeatKey(view, { heatLuck, heatTitle, heatLast, shadeLuck }) {
  const el = $('heatKey');
  if (!el) return;

  const parts = [];
  if (heatTitle || heatLast || heatLuck) {
    // ONE LINE. What must stay on screen is the direction of the scale and the
    // one column that reverses it; the pointer at "What the numbers mean" is
    // dropped because the toggle carrying it is the next thing under this line
    // and is labelled. 47 words here took the panel from 29 to 76 — `node
    // tests/text-audit.mjs summary.html` is the meter, and HANDOFF's panel
    // shape is a SMALL visible key with the method behind the toggle.
    parts.push(
      '<strong>Green good, red bad</strong>, down each column — but <strong>LOSER</strong> ' +
      'is turned over: green is <em>low</em>. Ends carry ▲▼ and bold.'
    );
  }
  if (!heatLuck && view.enough && !shadeLuck) {
    parts.push(
      `<strong>LUCK is not shaded yet.</strong> ${plural(view.weeksPlayed, 'week')} in, one ` +
      'close game still swings it further than a whole season does — the ± beside each figure ' +
      `is how far it could move. It takes its colours from week ${MIN_WEEKS_TO_SHADE_LUCK}. ` +
      'The two forecast columns are shaded from the start, because they are not measured from ' +
      'the weeks played at all.'
    );
  }
  if (!parts.length) {
    parts.push(
      view.enough
        ? 'Nothing is shaded: the ten managers are close enough to identical in every column ' +
          'that there is nothing to tell apart.'
        : 'Nothing is shaded, because nothing has been decided yet.'
    );
  }
  el.innerHTML = parts.map((p) => `<p>${p}</p>`).join('');
}

/** The house rule: state the basis of every derived number, in words, in a note. */
function renderNote(view, sim, inputs) {
  const L = state.league;
  const parts = [];

  if (!view.enough) {
    parts.push(
      `<strong>Nothing decided yet.</strong> The chart fills in once the first week of the ` +
      `season has a final result.`
    );
  } else {
    if (view.weeksPlayed < 3) {
      parts.push(
        `<strong>Early season.</strong> Only ${plural(view.weeksPlayed, 'week')} played: LUCK ` +
        `weights close games heavily on purpose, so one result swings it — the ± beside it ` +
        `is one standard error, the same margin the Stats page shows, and it narrows every ` +
        `week. The percentages are close together this early because most of the season is ` +
        `still to play.`
      );
    }
    parts.push(
      `<strong>Record</strong> is wins and losses in weeks ${L.weeks[0]}–${view.through} ` +
      `(a third number counts ties).` +
      (view.chanceById.size ? ` ${capture.liveRecordText('-')}` : '')
    );
    parts.push(
      `<strong>LUCK</strong> is your spreadsheet’s own column — league average score ` +
      `minus (points to win minus close-game luck) — computed over weeks ` +
      `${L.weeks[0]}–${view.through}, except that one week counts ±${WEEK_LUCK_LIMIT} at most. ` +
      `Above zero means the season has broken your way.`
    );
    parts.push(
      `<strong>Title %</strong> is winning the <em>championship round</em>. ` +
      `<strong>Loser %</strong> is finishing <em>last in the regular-season standings</em> — ` +
      `your league’s own rule for the wooden spoon, and nothing to do with the ` +
      `consolation ladder, which is not modelled at all.`
    );
    parts.push(
      `<strong>Chance</strong> shows Bye % (a first-round bye) for a manager with a playoff ` +
      `chance of 90% or more, Loser % for one at 10% or less, and Playoff % otherwise, ` +
      `tagged with which it is; once all three are settled it shows the outcome: bye, ` +
      `playoffs or last.`
    );

    if (sim && sim.result) {
      const po = sim.result.playoff;
      // Only claim a run count when something was actually run. With no games
      // left the table is a fact, not a frequency — see the same split in
      // cardLines().
      if (sim.result.games > 0) {
        parts.push(
          `Both percentages are counted from ${commas(sim.result.runs)} simulated seasons, not ` +
          `solved for: where you finish turns on everyone else’s results as much as your own, ` +
          `and there is no closed form for that. Each game is its projection plus normal noise ` +
          `of ${sim.result.sigma.toFixed(1)} points` +
          (inputs && inputs.spread.calibrated
            ? `, measured from ${plural(inputs.spread.sample, 'completed team-week')} in this league.`
            : ` — assumed, because there ${inputs && inputs.spread.sample === 1 ? 'is' : 'are'} ` +
              `only ${plural(inputs?.spread.sample ?? 0, 'completed team-week')} carrying a ` +
              `projection to measure it from.`) +
          ` The Schedule page plays out the same season from the same inputs, 10,000 times by ` +
          `default, so the two agree to within about a point; ${commas(sim.result.runs)} runs ` +
          `here are good to about ±${(100 / Math.sqrt(sim.result.runs)).toFixed(1)}.`
        );
      }
      if (po) {
        parts.push(
          `<strong>${po.teams} of ${L.teams.length} teams make the playoffs</strong>` +
          (capture.playoffTeamsKnown(L.data)
            ? ` (read from your league’s ESPN settings), so `
            : ` (assumed — this season carries no league settings to read it from), so `) +
          (po.byes > 0 ? `seeds 1–${po.byes} get a bye; ` : `nobody gets a bye; `) +
          `${plural(po.rounds, 'round')} of one week each, in weeks ` +
          `${po.weeks.join(', ')}. Seeding is wins (a tie is half a win) then total points, the bracket is fixed once ` +
          `seeded, and a tied playoff game goes to the higher seed. ` +
          (po.basis === 'projected'
            ? `Each round is scored from ESPN’s own projection for that week.`
            : po.basis === 'modelled'
              ? `ESPN published no per-week projection for those weeks here, so each round is ` +
                `scored from the team’s average projection over its remaining games — a weaker ` +
                `number, and not ESPN’s.`
              : `Some rounds use ESPN’s own projection for the week and some fall back to the ` +
                `team’s average over its remaining games.`)
        );
      } else if (!sim.result.games && !sim.result.skipped) {
        parts.push(
          `There are no games left to play out, so there is no bracket and the title column ` +
          `is blank. The loser column is not: last in the regular-season table is already ` +
          `decided, so that column is the final table rather than a frequency.`
        );
      } else {
        parts.push(
          `No playoff bracket could be built for this season — nothing left to play carries a ` +
          `projection to play it with — so the title column is blank. The loser column still ` +
          `works, because it only needs the regular-season table.`
        );
      }
    }

    // WHERE THE COLOURS TURN, in the units of each column. Tucked, because the
    // thing that changes what a number means — that green is good and that
    // Loser % is inverted — is already on screen in the key above the fold;
    // this is the method, which is what a reader opens a toggle for.
    const h = state.heat || {};
    if (h.luck) {
      parts.push(`<strong>The LUCK colours.</strong> ${describeHeat(h.luck, {
        what: 'the rest of the league’s luck',
        high: 'a season breaking your way', low: 'one breaking against you',
      })}`);
    }
    if (h.title) {
      parts.push(`<strong>The Title % colours</strong>, and Loser % is the same scale turned ` +
        `over so its green end is the LOW one. ${describeHeat(h.title, {
          what: 'the rest of the league’s title chance', unit: false,
          high: 'a better shot at it', low: 'a worse one',
        })}`);
    }

    parts.push(state.projNote);
  }

  parts.push(
    `Every percentage here is <strong>our model, not ESPN’s</strong>. ESPN publishes ` +
    `projections; it has never published odds.`
  );

  // Short paragraphs, behind "What the numbers mean".
  $('summaryNote').innerHTML = parts.filter(Boolean).map((t) => `<p>${t}</p>`).join('');
}

// -------------------------------------------------------------------- the card
//
// What actually leaves the site. Everything a reader needs to judge the numbers
// has to be ON it: the league, the week, both definitions, the run count, and —
// when it is demo data — the fact that none of it is real. A demo chart reaching
// his league looking real is the one failure here that cannot be taken back.

function cardLines(view, sim, inputs) {
  const L = state.league;
  const lines = [];

  if (!view.enough) {
    lines.push(`No week of this season has been decided yet.`);
    return lines;
  }

  // One fact per line. These are word-wrapped onto the card rather than
  // truncated — a definition that runs off the right-hand edge is worse than no
  // definition at all, because the reader cannot tell it was cut.
  lines.push(`Title % = wins the championship round.`);
  // Short on purpose: the page's word ceiling counts this text (text-audit).
  lines.push(`Chance: BYE ≥90% playoff, LOSER ≤10%.`);
  lines.push(
    `Loser % = LAST IN THE REGULAR SEASON — not the playoffs, ` +
    `not the consolation ladder.`
  );
  lines.push(
    // One week counts ±50 at most (`WEEK_LUCK_LIMIT`), so the sheet's formula
    // alone is no longer the whole of it; the formula is in the note on the
    // page. Two words SHORTER than the line it replaced: the page's word
    // ceiling (tests/text-ceilings.json) is full and this text is counted.
    `LUCK = average weekly luck, one week ±${WEEK_LUCK_LIMIT} at most, weeks ` +
    `${L.weeks[0]}–${view.through}.`
  );
  // THREE DIFFERENT REASONS THE PERCENTAGES CAN BE MISSING, and they must not
  // share a sentence. The card is redrawn as soon as the simulation lands, so
  // the "still running" wording is on screen for about a second — but it is the
  // wording that would be on a screenshot taken during that second, and a card
  // claiming the season was over when it was merely still counting is exactly
  // the kind of confident wrongness this page is trying not to produce.
  if (sim && sim.result) {
    const po = sim.result.playoff;
    if (sim.result.games > 0) {
      lines.push(
        `From ${commas(sim.result.runs)} simulations of the ${plural(sim.result.games, 'game')} ` +
        `still to play` + (po ? `, plus a ${po.teams}-team bracket.` : `.`)
      );
    } else if (sim.result.skipped) {
      lines.push(
        `${plural(sim.result.skipped, 'game')} are still to play, but none of them has a ` +
        `projection for both sides, so nothing could be simulated.`
      );
    } else {
      // Quoting a run count here would be worse than useless: a hundred thousand
      // replays of a season with no games left produce the identical table every
      // time, so the loser is a FACT about the finished standings and not a
      // frequency. Saying "from 100,000 simulations" would dress a certainty up
      // as an estimate.
      lines.push(
        `The regular season is complete, so nothing was simulated — the loser is ` +
        `whoever the final table says, and there is no title left to play for.`
      );
    }
    if (po === null && sim.result.games > 0) {
      lines.push(`No playoff bracket could be built for this season, so Title % is blank.`);
    }
  } else if (sim) {
    lines.push(`The simulation could not be run on this season, so both percentages are blank.`);
  } else {
    lines.push(`Still simulating ${commas(SIM_RUNS)} seasons — the percentages are not in yet.`);
  }
  lines.push(`Our model, not ESPN’s — ESPN publishes projections, never odds.`);
  return lines;
}

/** The Chance column as text: "BYE 62%", or a dash when there is none. */
function chanceText(r) {
  const c = relevantChance(r);
  return c ? `${PICK_KINDS[c.kind].tag} ${pct(c.p)}` : '—';
}

/** The same chart as plain text, for a laptop where pasting beats an image. */
function buildCardText(view, rows, sim, inputs) {
  const L = state.league;
  const head = L.isDemo
    ? `*** DEMO DATA — NOT A REAL LEAGUE ***\n`
    : '';

  const w = Math.max(6, ...rows.map((r) => String(r.name).length));
  const rw = Math.max(6, ...rows.map((r) => recordText(r).length));
  const cell = (r) => [
    String(r.name).padEnd(w),
    recordText(r).padStart(rw),
    (r.luck === null ? '—' : `${r.luck > 0 ? '+' : ''}${r.luck.toFixed(1)}`).padStart(6),
    (pct(r.title) ?? '—').padStart(8),
    chanceText(r).padStart(12),
  ].join('  ');

  const header = ['Member'.padEnd(w), 'Record'.padStart(rw), 'LUCK'.padStart(6), 'Title %'.padStart(8), 'Chance'.padStart(12)].join('  ');

  return [
    head + `${L.name} — week ${view.through}`,
    '',
    header,
    '-'.repeat(header.length),
    ...rows.map(cell),
    '',
    ...cardLines(view, sim, inputs),
  ].join('\n');
}

/**
 * THE IMAGE DOES NOT TAKE THE RED/GREEN SCALE, and this is the one refusal on
 * this whole pass that was worth thinking hardest about (2026-09-19).
 *
 * The table above and this canvas hold the same three columns, so it looks
 * inconsistent to shade one and not the other. It is not. They are different
 * objects with different readers, and the rule that decides it is the site's
 * oldest one: NEVER COLOUR ALONE.
 *
 * On the page a shaded cell has four channels. On a PNG in a Messages thread it
 * would have at most two:
 *   - the `title` is gone. There is no hover and no tap target on a bitmap, so
 *     js/touch-titles.js has nothing to open and the cell cannot say where it
 *     stands.
 *   - the KEY LINE is gone, and it cannot be brought back. Tim took the
 *     explanation lines OFF this image on 2026-09-17 — his call, in his words
 *     the words below the table were clutter in the group chat — so putting a
 *     `describeHeat` sentence back under the rows to justify a colour would
 *     undo a decision he made about this exact picture. A shaded chart with no
 *     key, forwarded to nine people who have never seen this site, is precisely
 *     the thing HANDOFF rule 7 forbids.
 * That leaves weight and a glyph, which are the two channels that are supposed
 * to be the BACKUP for the colour, not the whole of it.
 *
 * There is a second, independent reason, and it would be enough on its own: the
 * LUCK column on this canvas ALREADY spends green and red, on the SIGN of the
 * number (INK.accent / INK.err, a few lines down). A background tint in the
 * same two hues, meaning "compared with the other nine", would put two
 * different green claims on one number in one picture — and "unless it
 * conflicts with something else we already have built" is Tim's own exception,
 * in his own words.
 *
 * And a third: the image is the one artefact here that is read WITHOUT the
 * page. Everything on it has to survive being screenshotted, forwarded and
 * looked at in December. A relative scale does not — it is measured against
 * this week's ten values, so the same 12% is green in one week's card and red
 * in the next, with nothing on either picture to say so.
 *
 * What the image keeps instead is what it has always had: the rows in title
 * order, so the person the chart is about is at the top, and the sign colour on
 * LUCK. `tests/test-summary.mjs` asserts the canvas paints the same strings the
 * table does — which is what would catch a ▲ leaking onto it.
 *
 * ---
 *
 * Sizes are in LOGICAL pixels and the context is scaled by CARD_SCALE, so the
 * bitmap is 2x and every number below reads as CSS pixels. The canvas's
 * width/height ATTRIBUTES carry the real pixel count; its CSS box is set to the
 * logical size. Setting the size in CSS alone would stretch a 1x bitmap and give
 * back exactly the soft, unreadable image this is meant to avoid.
 */
function renderCard(view, rows, sim, inputs) {
  const L = state.league;
  const canvas = $('shareCanvas');
  state.cardText = buildCardText(view, rows, sim, inputs);
  $('shareText').textContent = state.cardText;

  if (!canvas) return;

  const pad = 28;
  const font = (size, weight = '400') =>
    `${weight} ${size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;

  // THE CONTEXT IS TAKEN BEFORE THE CANVAS IS SIZED, on purpose. The footnotes
  // are wrapped to the card's width, so how tall the card has to be is not known
  // until they have been measured — and measuring needs a context. getContext is
  // idempotent, so this is the same object that draws below; setting width or
  // height afterwards resets its state, which is why the transform is applied
  // after the sizing rather than here.
  const ctx = safeContext(canvas);

  // NO EXPLANATION LINES ON THE IMAGE — Tim's call, 2026-09-17: the picture is
  // for the group chat and the words below the table were clutter there. The
  // definitions stay on this page (the note) and in the plain-text copy. The
  // demo band is not an explanation and stays: a demo chart must never be
  // mistaken for his real league.

  const demoBand = L.isDemo ? 46 : 0;
  const rowH = 38;
  const top = demoBand + 96;                       // title block
  const headH = 34;
  const bodyH = rows.length * rowH;
  const H = top + headH + bodyH + 20;

  canvas.width = CARD_W * CARD_SCALE;
  canvas.height = H * CARD_SCALE;
  // ONLY THE WIDTH IS SET IN CSS. The height follows from the bitmap's own
  // aspect ratio. Setting both pinned the height while `max-width: 100%`
  // shrank the width on a phone — which drew the card squashed sideways and
  // stretched tall on Tim's iPhone.
  canvas.style.width = `${CARD_W}px`;
  canvas.style.height = 'auto';
  canvas.style.aspectRatio = `${CARD_W} / ${H}`;

  if (!ctx) {
    // No 2d canvas in this browser. Say so and point at the text version, which
    // is a complete substitute rather than a consolation prize.
    state.cardDrawn = false;
    $('cardWrap').hidden = true;
    renderSendControls(view, true);
    return;
  }
  $('cardWrap').hidden = false;

  ctx.setTransform(CARD_SCALE, 0, 0, CARD_SCALE, 0, 0);
  ctx.textBaseline = 'alphabetic';

  // Ground.
  ctx.fillStyle = INK.bg;
  ctx.fillRect(0, 0, CARD_W, H);

  // The demo band, first and loudest. An image that says nothing about being
  // fake is one forward away from nine people believing it.
  if (L.isDemo) {
    ctx.fillStyle = INK.demoBg;
    ctx.fillRect(0, 0, CARD_W, demoBand);
    ctx.fillStyle = INK.warn;
    ctx.font = font(20, '700');
    ctx.textAlign = 'center';
    ctx.fillText('DEMO DATA — NOT A REAL LEAGUE', CARD_W / 2, demoBand / 2 + 7);
    ctx.textAlign = 'left';
  }

  // Title block: whose league, and which week. Both, because the image will be
  // read weeks later in a scrolled-back thread.
  ctx.fillStyle = INK.text;
  ctx.font = font(30, '700');
  ctx.fillText(clip(ctx, L.name, CARD_W - pad * 2), pad, demoBand + 46);
  ctx.fillStyle = INK.dim;
  ctx.font = font(17);
  ctx.fillText(
    `Week ${view.through} summary · ${L.season} season · ${plural(view.weeksPlayed, 'week')} played`,
    pad, demoBand + 74
  );

  // Columns. Names left, every number right-aligned on its own edge.
  // RECORD, LUCK, TITLE %, CHANCE (Tim, 2026-11-10): the last column is the
  // Bye / Playoff / Loser % by the 90/10 playoff rule, a small tag naming which before
  // the figure. 170 for it fits "PLAYOFF 100%" (tag 14px bold + 22px figure);
  // 110 before TITLE % keeps its 17px heading clear of LUCK's.
  const colPick = CARD_W - pad;
  const colTitle = colPick - 170;
  const colLuck = colTitle - 110;
  // The record sits right after the name, right-aligned on its own edge like
  // every other figure. 100px clears LUCK's widest value ("−26.0") with room;
  // the name is clipped 90px short of the edge, which the widest record
  // ("13-0-1" at 22px) needs.
  const colRecord = colLuck - 100;
  const nameW = colRecord - pad - 90;

  let y = top;
  ctx.font = font(17, '700');
  ctx.fillStyle = INK.dim;
  ctx.textAlign = 'left';
  ctx.fillText('MEMBER', pad, y);
  ctx.textAlign = 'right';
  ctx.fillText('RECORD', colRecord, y);
  ctx.fillText('LUCK', colLuck, y);
  ctx.fillText('TITLE %', colTitle, y);
  ctx.fillText('CHANCE', colPick, y);
  ctx.textAlign = 'left';

  y += 10;
  ctx.strokeStyle = INK.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, y + 0.5);
  ctx.lineTo(CARD_W - pad, y + 0.5);
  ctx.stroke();

  // Rows. 22px type — large on purpose, because this is read as a thumbnail in a
  // Messages thread before anybody taps it open.
  rows.forEach((r, i) => {
    const rowTop = y + i * rowH;
    if (i % 2 === 1) {
      ctx.fillStyle = INK.rowAlt;
      ctx.fillRect(pad - 8, rowTop + 4, CARD_W - pad * 2 + 16, rowH);
    }
    const baseline = rowTop + rowH - 10;

    ctx.fillStyle = INK.text;
    ctx.font = font(22, '600');
    ctx.textAlign = 'left';
    ctx.fillText(clip(ctx, r.name, nameW), pad, baseline);

    ctx.textAlign = 'right';
    ctx.font = font(22);
    ctx.fillStyle = r.record ? INK.text : INK.dim;
    ctx.fillText(recordText(r), colRecord, baseline);
    if (r.luck === null) { ctx.fillStyle = INK.dim; ctx.fillText('—', colLuck, baseline); }
    else {
      ctx.fillStyle = r.luck > 0 ? INK.accent : r.luck < 0 ? INK.err : INK.dim;
      ctx.fillText(`${r.luck > 0 ? '+' : ''}${r.luck.toFixed(1)}`, colLuck, baseline);
    }

    ctx.fillStyle = r.title === null ? INK.dim : INK.text;
    ctx.fillText(pct(r.title) ?? '—', colTitle, baseline);
    const c = relevantChance(r);
    if (!c) { ctx.fillStyle = INK.dim; ctx.fillText('—', colPick, baseline); }
    else {
      const fig = pct(c.p);
      ctx.fillStyle = INK.text;
      ctx.fillText(fig, colPick, baseline);
      const figW = typeof ctx.measureText === 'function' ? ctx.measureText(fig).width : 48;
      ctx.font = font(14, '700');
      ctx.fillStyle = INK.dim;
      ctx.fillText(PICK_KINDS[c.kind].tag, colPick - figW - 7, baseline);
      ctx.font = font(22);
    }
    ctx.textAlign = 'left';
  });


  state.cardDrawn = true;
  renderSendControls(view, false);
}

/** Truncate to fit, with a real ellipsis, measured rather than guessed at. */
function clip(ctx, text, maxWidth) {
  const s = String(text);
  if (typeof ctx.measureText !== 'function') return s;
  if (ctx.measureText(s).width <= maxWidth) return s;
  let cut = s;
  while (cut.length > 1 && ctx.measureText(cut + '…').width > maxWidth) cut = cut.slice(0, -1);
  return cut + '…';
}

/** A 2d context, or null in anything that has no canvas at all. */
function safeContext(canvas) {
  if (typeof canvas.getContext !== 'function') return null;
  let ctx = null;
  try { ctx = canvas.getContext('2d'); } catch { return null; }
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.setTransform !== 'function') {
    return null;
  }
  return ctx;
}

// ---------------------------------------------------------------- sending it
//
// THE FEATURE DETECT IS ABOUT FILES, NOT ABOUT SHARING. `navigator.share`
// exists in desktop Chrome and shares a URL perfectly well while refusing a
// file, so testing for `share` alone would offer Tim a button that throws on
// his laptop. `canShare({files})` with a REAL File is the only question worth
// asking, and it is asked with a one-byte probe rather than by waiting for the
// card to be drawn — the button has to be right on the first paint.

function canShareFiles() {
  try {
    if (typeof navigator === 'undefined' || !navigator) return false;
    if (typeof navigator.share !== 'function') return false;
    if (typeof navigator.canShare !== 'function') return false;
    if (typeof File !== 'function') return false;
    const probe = new File([new Uint8Array([0])], 'probe.png', { type: 'image/png' });
    return Boolean(navigator.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

function fileName(view) {
  const slug = String(state.league?.name || 'league')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'league';
  return `${slug}-week-${view?.through ?? 0}.png`;
}

function renderSendControls(view, noCanvas) {
  const share = $('shareBtn');
  const hint = $('shareHint');

  // WHETHER THE BUTTON EXISTS IS A FACT ABOUT THE BROWSER, not about this
  // particular draw. "Can this browser hand a file to a share sheet" is stable
  // for the life of the page, so it is what decides whether the control is
  // there at all. Whether THIS chart happened to draw is a different and far
  // rarer question, and it is answered by the status line when the button is
  // pressed — a control that appears and disappears as the week picker moves
  // would be worse than one that occasionally reports a failure.
  share.hidden = !state.canShare;

  // Download is deliberately NOT disabled when there is nothing to save. A
  // disabled button swallows the click and explains nothing, which is exactly
  // the silent-failure trap this page was warned about; pressed, it says why.
  const parts = [];
  // Kept short: the longer why is under "How sending works".
  parts.push(state.canShare
    ? 'Share opens your phone’s share sheet: pick the group, and you see the message ' +
      'before it sends.'
    : 'This browser will not let a page share a file, so use Download or Copy as text — ' +
      'or open this page on your iPhone for the share sheet.');
  if (noCanvas) {
    parts.push(
      'This browser cannot draw to a canvas, so there is no image — the text below is ' +
      'the same chart and pastes into any chat.'
    );
  }
  hint.textContent = parts.join(' ');
}

function sendStatus(msg, isError = false) {
  const el = $('shareStatus');
  el.textContent = msg;
  el.style.color = isError ? 'var(--err)' : 'var(--dim)';
}

/** The drawn card as a PNG blob, or null when there is nothing to make one from. */
function cardBlob() {
  return new Promise((resolve) => {
    const canvas = $('shareCanvas');
    if (!canvas || !state.cardDrawn) return resolve(null);

    if (typeof canvas.toBlob === 'function') {
      try {
        canvas.toBlob((b) => resolve(b || null), 'image/png');
        return;
      } catch { /* fall through to the data-URL route */ }
    }
    if (typeof canvas.toDataURL === 'function') {
      try {
        const url = canvas.toDataURL('image/png');
        const bin = atob(url.split(',')[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return resolve(new Blob([bytes], { type: 'image/png' }));
      } catch { /* nothing else to try */ }
    }
    resolve(null);
  });
}

async function onShare() {
  const view = buildView();
  const blob = await cardBlob();
  if (!blob) {
    sendStatus('There is no image to share — the chart could not be drawn here.', true);
    return;
  }
  const file = new File([blob], fileName(view), { type: 'image/png' });

  // Asked again with the REAL file, not just the probe: a browser can accept a
  // one-byte png and refuse a 400KB one.
  if (!navigator.canShare?.({ files: [file] })) {
    sendStatus(
      'This browser refused to share the image. Use Download or Copy as text instead.',
      true
    );
    renderSendControls(view, false);
    return;
  }

  try {
    await navigator.share({ files: [file], title: `Week ${view.through} — ${state.league.name}` });
    sendStatus('Handed to your share sheet. Nothing has been sent by this page.');
  } catch (err) {
    // A cancelled share is not a failure and must not be reported as one — he
    // will back out of that sheet more often than he uses it.
    sendStatus(
      err && err.name === 'AbortError'
        ? 'Share cancelled — nothing was sent.'
        : `Could not share: ${err && err.message ? err.message : err}. Try Download instead.`,
      !(err && err.name === 'AbortError')
    );
  }
}

async function onDownload() {
  const view = buildView();
  const name = fileName(view);
  const blob = await cardBlob();
  if (!blob) {
    sendStatus(
      'The image could not be drawn in this browser, so there is nothing to save. ' +
      'The text version below is the same chart — select it and copy it.', true
    );
    return;
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoked on a timer rather than immediately: some browsers have not started
    // reading the blob by the time click() returns.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    sendStatus(`Saved ${name} to your downloads.`);
  } catch (err) {
    sendStatus(`Could not save the image: ${err && err.message ? err.message : err}`, true);
  }
}

async function onCopy() {
  const text = state.cardText;
  if (!text) {
    sendStatus('There is nothing to copy yet.', true);
    return;
  }
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      throw new Error('this browser gives the page no clipboard');
    }
    await navigator.clipboard.writeText(text);
    sendStatus('Copied the chart as text. Paste it straight into the group chat.');
  } catch (err) {
    // The failure has to SAY something. A copy button that quietly does nothing
    // is the exact trap this page was warned about.
    sendStatus(
      `Could not write to the clipboard (${err && err.message ? err.message : err}). ` +
      'The same text is in the box below — select it and copy it by hand.', true
    );
    try { $('shareText').focus(); } catch { /* focus is a nicety, not the fix */ }
  }
}

// ------------------------------------------------------------------- controls

function setStatus(msg, isError = false) {
  const el = $('sourceStatus');
  if (!el) return;
  el.innerHTML = msg;
  el.style.color = isError ? 'var(--err)' : 'var(--dim)';
}

function paintSource() {
  $('sourceToggle')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.src === state.source));
}

// One load at a time: the connection bar can announce a league while the page is
// already fetching one, and two runs would race.
let loading = false;

async function selectSource(src) {
  if (loading) return;
  loading = true;
  try {
    const ok = src === 'demo' ? await loadDemo() : await loadLive();
    if (ok) {
      state.source = src;
      prefs.set('source', src);
      // A new league invalidates whatever was simulated for the old one. Team
      // ids collide across leagues, so a stale run would print the demo
      // season's odds beside a real manager's name.
      state.sim = null;
      state.simPending = null;
      state.simToken++;
      // The same goes for the graphs' past weeks, and for a highlighted team.
      state.simCache.clear();
      state.trend.hi = null;
      state.trend.ran = 0;
      state.trend.ms = 0;
      render();
    }
  } finally {
    loading = false;
  }
  paintSource();
}

// Whether the reader chose a source by hand this page load. A league that
// connects a second later must not yank them off a choice they just made.
let sourcePicked = false;

$('sourceToggle').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-src]');
  if (!btn) return;
  sourcePicked = true;
  selectSource(btn.dataset.src);
});

$('weekSelect').addEventListener('change', (e) => {
  const w = clampWeek(e.target.value);
  if (w === state.throughWeek) return;
  state.throughWeek = w;
  // Live projections were fetched for "the weeks after the old cut-off". Moving
  // the cut-off earlier asks for weeks nobody has read yet, so ask again.
  if (state.league && !state.league.isDemo) refreshProjections();
  render();
});

$('shareBtn').addEventListener('click', onShare);
$('downloadBtn').addEventListener('click', onDownload);
$('copyBtn').addEventListener('click', onCopy);

// THE SEND POP-UP (Tim, 2026-11-29: "something small or a pop-up or something
// so it doesn't take up all of the summary section"). The image, the text and
// the buttons are drawn where they always were — only the frame opens and
// closes — so what is sent is what was sent before.
let sendOpener = null;

function openSend() {
  sendOpener = document.activeElement;
  sendStatus('');
  $('sendModal').hidden = false;
  try { $('sendClose').focus(); } catch { /* focus is a nicety */ }
}

function closeSend() {
  if ($('sendModal').hidden) return;
  $('sendModal').hidden = true;
  try { if (sendOpener && typeof sendOpener.focus === 'function') sendOpener.focus(); } catch { /* same */ }
  sendOpener = null;
}

$('sendOpen').addEventListener('click', openSend);
$('sendClose').addEventListener('click', closeSend);
$('sendBack').addEventListener('click', closeSend);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSend();
});

enableSort($('summaryTable'));
// One delegated set of listeners for the chart's cards; the rows are redrawn
// freely underneath it.
wirePops($('summaryTable'));

// THE "OVER TIME" BOX: its switch, its names, and a preview on every point.
$('trendToggle').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-metric]');
  if (!btn || btn.dataset.metric === state.trend.metric) return;
  state.trend.metric = btn.dataset.metric;
  paintTrend();
});
$('trendLegend').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-team]');
  if (!chip) return;
  const id = chip.getAttribute('data-team');
  state.trend.hi = state.trend.hi === id ? null : id;
  paintTrend();
});
// Built when asked for, from the lines on screen: who, which week, the figure,
// and how it moved since the last week that has one (`pointSpec`).
wirePops($('trendChart'), {
  selector: 'g.st-pt',
  card: (el) => {
    const T = state.trend;
    const line = (T.series || []).find((s) => String(s.id) === el.getAttribute('data-team'));
    if (!line) return null;
    const at = (week) => (line.pts.find((p) => p.week === week) || { v: null }).v;
    const week = Number(el.getAttribute('data-week'));
    const prevWeek = el.hasAttribute('data-prev') ? Number(el.getAttribute('data-prev')) : null;
    return pointSpec({
      metric: T.drawn,
      name: line.name,
      week,
      v: at(week),
      prev: prevWeek === null ? null : at(prevWeek),
      prevWeek,
      of: T.series.length,
    });
  },
});
// The graph is drawn to the box's width; a turned phone or a resized window
// draws it again (the Players page's rule: 150 ms after the last change).
let trendResize = null;
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('resize', () => {
    clearTimeout(trendResize);
    trendResize = setTimeout(paintTrend, 150);
  });
}

// ------------------------------------------------------------------- boot

state.canShare = canShareFiles();
paintSource();
sendStatus('');

/**
 * The remembered source, but never a blank page.
 *
 * LIVE IS TRIED FIRST rather than after a demo boot, and that is not tidiness:
 * booting demo runs a full 100,000-season simulation this reader was never
 * going to look at, so the connected owner would wait a second for an answer
 * about a league that does not exist before his own started loading.
 *
 * It also has to read the preference before anything else, because loading a
 * source WRITES the preference. An earlier draft booted demo and then asked
 * which source was wanted — by which time the answer was always "demo", so a
 * reader who had chosen their real league was quietly put back on sample data
 * every visit, with the page looking entirely correct.
 */
async function start() {
  if (prefs.get('source') === 'live' && savedConfig()) {
    loading = true;
    try {
      if (await loadLive()) {
        state.source = 'live';
        render();
        return;
      }
      // Keep the reason on screen. A page that silently shows demo numbers
      // after failing to reach ESPN is the worst of the three outcomes.
      const why = $('sourceStatus').innerHTML;
      await loadDemo();
      state.source = 'demo';
      render();
      setStatus(`${why} Showing demo data instead.`, true);
    } finally {
      loading = false;
      paintSource();
    }
    return;
  }

  await loadDemo();
  state.source = 'demo';
  render();
  paintSource();
}

start();

// The connection bar probes in the background, so a league arriving after the
// page has booted is the normal case rather than the exception.
let triedLive = false;
onConnection((conn) => {
  if (!conn) return;
  // "You are" may just have changed: the marked row follows it.
  if (state.league) render();
  if (triedLive || sourcePicked || state.source === 'live') return;
  triedLive = true;
  selectSource('live');
});

// Sync now, or a roster move js/season.js noticed (`ff:refresh`, sent by
// js/connection.js): the league is read again, as on a first load.
document.addEventListener('ff:refresh', (e) => {
  if (state.source === 'live') e.detail.waitUntil(selectSource('live'));
});
