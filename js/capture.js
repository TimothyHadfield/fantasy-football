// The time machine's reading, taken the same way from anywhere — and the parts
// of the season model the Schedule and Summary pages must never disagree about.
//
// ---------------------------------------------------------------------------
// WHY THIS FILE EXISTS
//
// ESPN keeps no history of its own projections, so a week whose reading is not
// taken while it is live is gone for good (HANDOFF, rule 8). Until 2026-09-16 a
// reading was taken in exactly one place: the Schedule page, when it loaded on
// live data. Tim reads the site on his phone, which can never take one, and a
// desktop visit to some OTHER page took none either. Week 1 was lost that way.
//
// So everything a reading needs was moved here, out of js/schedule-page.js, and
// the connection bar — which runs on every page — calls `captureIfDue()`. The
// Schedule page uses the very same functions, so there is ONE way of building a
// reading and the two routes cannot drift into writing different ones. The
// suite `tests/test-capture.mjs` holds them to byte-for-byte equality — on a
// fixture with a NON-EMPTY waiver wire, because until AUDIT §2.2 the bar's
// route built its projection unfloored and only floorless fixtures agreed.
//
// ---------------------------------------------------------------------------
// WHAT ELSE LIVES HERE, AND WHY
//
// The Summary page's title % and the Schedule page's title % are the same
// question about the same league. They used to be answered from different
// inputs: the Summary page assumed a six-team bracket and calibrated the
// scoring spread from last week's lineups, while the Schedule page read the
// league's field size and had no spread to calibrate from at all. So the season
// model the simulation is fed from — what is banked, what is still to play,
// what each side is projected to score, and how wide the noise is — is built
// here, once, and both pages call it. `tests/cross-sim-check.mjs` records the
// arguments each page hands the simulation and requires them to be identical.
//
// Pure apart from `snapshots.js` storage: no DOM, no fetching of its own. The
// fetchers are passed in, which is what lets the connection bar call this
// without importing js/season.js at link time (the test stubs of that module
// do not have every export), and what lets the suites drive it directly.

import * as forecast from './forecast.js';
import * as snapshots from './snapshots.js';
import * as projHistory from './proj-history.js';
import { projectionsFromWeekTeams } from './projection.js';
import { assessLineup } from './floor.js';

export const round1 = (n) => Math.round(n * 10) / 10;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ------------------------------------------------------------------ game state

/**
 * final | live | upcoming, decided here rather than trusted from the source.
 *
 * The source marks a game played when EITHER side has points. Mid-week that is
 * wrong in the worst possible way: one team's players have finished and the
 * other's have not, so the game flips to played, with a winner and an 80-point
 * margin, and a card confidently reports a final score for a game half of
 * which has not kicked off. Exactly one side on the board means in progress.
 */
export function gameState(g) {
  const scored = (v) => typeof v === 'number' && v > 0;

  // A bye has no away side to compare against; trust the source there.
  if (g.awayId === null || g.awayId === undefined) return g.played ? 'final' : 'upcoming';

  // SETTLED EARLY by js/season.js: every starter on both sides has finished, so
  // it is final whatever the scores are — a side that finished on zero included.
  if (g.early === true && g.played) return 'final';

  if (scored(g.homeScore) !== scored(g.awayScore)) return 'live';
  if (!scored(g.homeScore) && !scored(g.awayScore)) return 'upcoming';
  return g.played ? 'final' : 'live';
}

/** Recomputed from the scores, so a mis-set `winner` upstream can't leak in. */
export function winnerOf(g) {
  if (gameState(g) !== 'final') return null;
  if (typeof g.homeScore === 'number' && typeof g.awayScore === 'number') {
    return g.homeScore > g.awayScore ? 'home' : g.awayScore > g.homeScore ? 'away' : 'tie';
  }
  return g.winner;
}

// ------------------------------------------------------------ the schedule

/**
 * Fill in anything a source left out and guarantee byWeek is a real Map, so
 * the renderers never have to guess.
 */
export function normalizeSchedule(raw, { isDemo }) {
  const games = raw.games || [...(raw.byWeek?.values?.() || [])].flat();

  const byWeek = new Map();
  for (const g of games) {
    if (!byWeek.has(g.week)) byWeek.set(g.week, []);
    byWeek.get(g.week).push(g);
  }

  const weeks = [...byWeek.keys()].sort((a, b) => a - b);

  // Prefer the source's team list; otherwise recover it from the games.
  let teams = raw.teams;
  if (!teams || !teams.length) {
    const seen = new Map();
    for (const g of games) {
      if (g.homeId != null && !seen.has(g.homeId)) seen.set(g.homeId, g.homeName);
      if (g.awayId != null && !seen.has(g.awayId)) seen.set(g.awayId, g.awayName);
    }
    teams = [...seen].map(([id, name]) => ({ id, name }));
  }

  return {
    leagueName: raw.leagueName || (isDemo ? 'Demo League' : 'Your league'),
    teams: teams.map((t) => ({ id: t.id, name: t.name })),
    // Carried through, not rebuilt: a field dropped here is a field the
    // bracket can never see — which is exactly what once happened to the
    // league's own playoff settings. Null means "ESPN did not say", never a
    // number; `playoffTeams()` falls back for it.
    playoffs: raw.playoffs || null,
    weeks,
    byWeek,
    games,
    // THE BRACKET'S GAMES, carried through for one reason: they are the only
    // way to know that a playoff week has been DECIDED, and so which week a
    // December reading is filed under (`liveAsOf`, AUDIT §2.1). js/season.js
    // sets them apart from the regular season; nothing here draws them. Empty
    // for demo, a stub, and any source that did not send them.
    playoffGames: (raw.playoffGames || []).map((g) => ({ ...g })),
    // ESPN's own order of the league (`espn.parseLeague` teams' `seed`), best
    // first, or null when it did not number every team. See `realBracket`.
    playoffSeeds: isDemo ? null : seedOrder(teams),
    isDemo,
  };
}

/** Team ids in ESPN's seed order; null unless every team has its own seed. */
function seedOrder(teams) {
  const seeds = teams.map((t) => t.seed);
  if (!teams.length || !seeds.every((s) => Number.isFinite(s))) return null;
  if (new Set(seeds).size !== teams.length) return null;
  return teams.slice().sort((a, b) => a.seed - b.seed).map((t) => t.id);
}

/**
 * THE BRACKET ESPN IS REALLY PLAYING, for a regular season that is over.
 *
 * The simulation seeds a season by wins, then points for. A league may break a
 * tie another way (head to head) or seed its division winners first, and then
 * the site's bracket had two teams the wrong way round: league 1241838,
 * 2026-12, two 9-5 teams swapped, so its semi-finals were pairs that never
 * met, no result matched them, and a team already knocked out was drawn in the
 * final. Once ESPN has set the seeds and the games, there is nothing to model.
 *
 * @returns {{seeds?: Array, seedsFrom?: string, real?: Array}} `seeds`: every
 *   team id, seed 1 first. `seedsFrom`: 'espn' when they are ESPN's numbers;
 *   'games' when a reading carries none (an older synced copy) and they are
 *   read off the first round (byes first, then our own table's order).
 *   `real`: per round, the [home, away] pairs ESPN lists. A key is left out
 *   when there is nothing to say.
 */
function realBracket(data, banked, weeks, field) {
  const out = {};
  if (data.isDemo) return out;
  const ids = data.teams.map((t) => t.id);
  const listed = weeks.map((w) => (data.playoffGames || []).filter((g) =>
    g && g.week === w && g.tier === 'WINNERS_BRACKET'));
  const real = listed.map((games) => games
    .filter((g) => banked.has(g.homeId) && banked.has(g.awayId))
    .map((g) => [g.homeId, g.awayId]));
  if (real.some((pairs) => pairs.length)) out.real = real;

  // A game this site settled before ESPN did is not in ESPN's seeds yet.
  const settled = !data.games.some((g) => g.early === true);
  if (settled && data.playoffSeeds && data.playoffSeeds.length === ids.length) {
    out.seeds = data.playoffSeeds.slice();
    out.seedsFrom = 'espn';
    return out;
  }
  const inRound = new Map();                        // team -> 0 with a bye, 1 playing
  for (const g of listed[0] || []) {
    const both = banked.has(g.homeId) && banked.has(g.awayId);
    for (const id of [g.homeId, g.awayId]) if (banked.has(id)) inRound.set(id, both ? 1 : 0);
  }
  if (inRound.size === field) {
    const rank = (id) => inRound.get(id) ?? 2;
    const b = (id) => banked.get(id);
    out.seeds = ids.slice().sort((x, y) => (rank(x) - rank(y)) ||
      (b(y).wins - b(x).wins) || (b(y).pointsFor - b(x).pointsFor));
    out.seedsFrom = 'games';
  }
  return out;
}

/**
 * How many teams make the playoffs, for this season.
 *
 * ESPN's own `scheduleSettings` when the league said; forecast.js's fallback
 * (six, from Tim's pasted settings) when it did not — demo, an old reading, a
 * stub. Clamped to the league size, because a six-team bracket in a four-team
 * league would seat teams that do not exist.
 */
export function playoffTeams(data) {
  const n = data?.teams?.length || 0;
  const said = data?.playoffs?.playoffTeams;
  const want = Number.isFinite(said) && said > 0 ? said : forecast.DEFAULT_PLAYOFF_TEAMS;
  return n ? Math.min(want, n) : want;
}

/** Did ESPN tell us the field size, or are we assuming it? */
export function playoffTeamsKnown(data) {
  return Number.isFinite(data?.playoffs?.playoffTeams);
}

/**
 * How many DIVISIONS the league has — and it matters, because the seeding
 * this site computes ignores them.
 *
 * ESPN seeds division winners ahead of every wildcard, so in a league with
 * more than one division a 9-4 team can be seeded below an 8-5 one that won
 * its division, and every title % downstream of the seeds would be wrong.
 * `js/forecast.js` seeds purely on the table (wins, a tie as half a win, then
 * points), which is right for a single-division league and only for that.
 *
 * This was an open question put to Tim twice. It should never have been a
 * question: ESPN publishes `settings.scheduleSettings.divisions` and
 * `espn.parsePlayoffs` has decoded the count all along — nothing read it. So
 * the league answers it on the next live load, and until then `null` means
 * "ESPN did not say" rather than "one", the same rule as every other field
 * here. Demo, a stub and any reading archived before this all yield null.
 */
export function divisionCount(data) {
  const n = data?.playoffs?.divisions;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** True only when the league REALLY said it has more than one division. */
export function hasDivisions(data) {
  const n = divisionCount(data);
  return n !== null && n > 1;
}

/**
 * The last week of the regular season, read off the schedule.
 *
 * js/season.js's `fetchSchedule` hands over the REGULAR SEASON only — ESPN's
 * feed also carries the bracket and consolation games once they exist, and
 * season.js moves those to `playoffGames` — so the last week on the schedule
 * IS the last regular-season week, in every league, without a setting.
 */
export function regularSeasonLastWeek(data) {
  const w = data?.weeks || [];
  return w.length ? w[w.length - 1] : 0;
}

/** The scoring weeks the bracket falls in, one per round, earliest first. */
export function playoffWeeks(data) {
  const last = regularSeasonLastWeek(data);
  if (!last) return [];
  const rounds = forecast.playoffRoundCount(playoffTeams(data));
  return Array.from({ length: rounds }, (_, i) => last + 1 + i);
}

/**
 * Has this PLAYOFF week been decided?
 *
 * Read off the bracket's own games (`data.playoffGames`): decided once it has
 * at least one real game and every real game in it is final. A bye entry in
 * the bracket is never "played" by ESPN, so byes are left out rather than
 * holding the week open forever. A week with no bracket games at all — not
 * seeded yet, or a source that sent none — is NOT decided: the safe direction,
 * because a week wrongly thought decided would never get its reading.
 */
export function playoffWeekDecided(data, week) {
  const games = (data?.playoffGames || []).filter(
    (g) => g.week === week && g.homeId != null && g.awayId != null
  );
  return games.length > 0 && games.every((g) => gameState(g) === 'final');
}

/** The playoff weeks still to be decided, earliest first. */
export function playoffWeeksLeft(data) {
  return playoffWeeks(data).filter((w) => !playoffWeekDecided(data, w));
}

/** Every regular-season game and every playoff week decided: nothing left to forecast. */
export function seasonOver(data) {
  return Boolean(data && data.weeks && data.weeks.length) &&
    !openWeeks(data).length && !playoffWeeksLeft(data).length;
}

/** Weeks with at least one game not yet final. */
export function openWeeks(data) {
  return data.weeks.filter((w) => (data.byWeek.get(w) || []).some((g) => gameState(g) !== 'final'));
}

/** Weeks with at least one final game — the ones a spread can be learned from. */
export function decidedWeeks(data) {
  return data.weeks.filter((w) => (data.byWeek.get(w) || []).some((g) => gameState(g) === 'final'));
}

/**
 * The week the league is actually on: the last one with something on the
 * board, or the first week of the season if nothing has been played at all.
 */
export function currentWeek(data) {
  const started = data.weeks.filter((w) =>
    (data.byWeek.get(w) || []).some((g) => gameState(g) !== 'upcoming')
  );
  return started.length ? started[started.length - 1] : data.weeks[0] ?? 'all';
}

/**
 * THE WEEK A LIVE READING IS FILED UNDER: the first week still open.
 *
 * The Schedule page's `forecastAsOf()` on live data, and the week the
 * connection bar records. One definition, so the two routes file a reading
 * under the same number and "first write wins" means the same thing to both.
 *
 * ONCE THE REGULAR SEASON IS DECIDED it walks on through the bracket: the
 * first playoff week not yet decided (AUDIT §2.1). It used to stop at the week
 * after the regular season — 15 — for the rest of the season, so the reading
 * filed as week 15 held week 14's numbers and weeks 16 and 17, the
 * championship weeks, could never be recorded at all. After the last playoff
 * week it is the week after that, which no reading describes.
 */
export function liveAsOf(data) {
  if (!data || !data.weeks.length) return 0;
  const open = openWeeks(data);
  if (open.length) return open[0];
  const left = playoffWeeksLeft(data);
  if (left.length) return left[0];
  const bracket = playoffWeeks(data);
  return (bracket.length ? bracket[bracket.length - 1] : data.weeks[data.weeks.length - 1]) + 1;
}

// ---------------------------------------------------------------- projection

/**
 * Which roster weeks a live reading needs, and what each is for.
 *
 *   project — the weeks still to play, plus the playoff weeks, which are not
 *             regular-season weeks and are asked for by number (their games do
 *             not exist until the bracket is seeded). These become
 *             the projection. Once the regular season is decided it is the
 *             playoff weeks NOT YET DECIDED, and nothing else — so it always
 *             starts at `liveAsOf()`, and a December reading describes the
 *             week it is filed under (AUDIT §2.1: it used to be week 14 alone,
 *             filed as week 15). Only when the bracket too is over does it fall
 *             back to the current week, for the pages; no reading is taken then.
 *   decided — weeks with a result in them. Their STARTED lineups' projection,
 *             set against the score, is what the scoring spread is measured
 *             from — the same number the Summary page's LUCK column uses, so
 *             the two pages calibrate on the same residuals.
 *   asking  — both, once each, in that order.
 */
export function rosterPlan(data) {
  const open = openWeeks(data);
  const left = open.length ? [] : playoffWeeksLeft(data);
  const weeks = open.length ? open : left.length ? left : [currentWeek(data)];
  const project = open.length ? open.concat(playoffWeeks(data)) : weeks.slice();
  const decided = decidedWeeks(data);
  const asking = [...new Set(decided.concat(project))];
  return { weeks, project, decided, asking };
}

/** The entries of `weekTeams` for `weeks`, in THAT order — never arrival order. */
export function pickWeeks(weekTeams, weeks) {
  const out = new Map();
  for (const w of weeks) {
    const teams = weekTeams?.get(w);
    if (teams && teams.length) out.set(w, teams);
  }
  return out;
}

/**
 * THE WEEKS A RECORD IS BUILT FROM, READ FRESH WHERE THEY CAN STILL CHANGE.
 *
 * A reading and its projection history are kept for good, first write wins. So
 * the weeks still projected are asked for with `fresh: true` — past the weeks
 * this browser has stored (js/store.js, up to six hours each), which could
 * otherwise freeze the teams from before a trade as the week's record. On the
 * phone's synced copy `fresh` asks ESPN for nothing: js/season.js serves the
 * copy. A week the fresh read could not get is asked for again the plain way,
 * since a held week is better than no record. `decided` weeks cannot change and
 * come from wherever they are held.
 */
async function readForRecord(fetchWeeksRosters, project, decided = []) {
  const out = new Map();
  const add = (m) => { if (m && typeof m.forEach === 'function') m.forEach((teams, w) => { if (teams && teams.length) out.set(w, teams); }); };
  const rest = decided.filter((w) => !project.includes(w));
  // One after the other, decided first: those are held already and cost nothing.
  if (rest.length) {
    try { add(await fetchWeeksRosters(rest)); } catch { /* gaps, as before */ }
  }
  try { add(await fetchWeeksRosters(project, { fresh: true })); } catch { /* asked for again below */ }
  const missing = project.filter((w) => !out.has(w));
  if (missing.length) {
    try { add(await fetchWeeksRosters(missing)); } catch { /* a gap, as before */ }
  }
  return out;
}

/**
 * week -> teamId -> what that squad's STARTERS were projected to score.
 *
 * `projectedTotal` is js/season.js's own figure for the lineup actually set
 * that week — the number ESPN's site showed at the time, and the one
 * `fetchSeasonData` puts on a played game for LUCK. Missing or zero is left
 * out, never counted as zero.
 */
export function startedProjections(weekTeams, weeks) {
  const out = new Map();
  for (const w of weeks) {
    const row = new Map();
    for (const t of weekTeams?.get(w) || []) {
      if (typeof t.projectedTotal === 'number' && t.projectedTotal > 0) row.set(t.id, t.projectedTotal);
    }
    if (row.size) out.set(w, row);
  }
  return out;
}

/**
 * Turn per-week rosters into everything a page needs from a projection.
 *
 * projection.js works out the points; this adds a comparable strength per
 * team, a refusal to hand back a projection with a hole in it, and a note
 * saying where the numbers came from — including whether the starting slots
 * were read off the lineups or assumed, because guessing a two-receiver league
 * when it has three understates every team by a whole starter.
 *
 * THE POSITIONAL FLOOR passes straight through (Tim, 2026-09-18): no slot is
 * assessed below what the wire would give you there. It has to arrive here
 * rather than being read here, because this module is used by the weekly
 * READING as well as by the live page, and a reading must record what was on
 * screen at the time rather than fetching a wire of its own months later.
 *
 * @param {Object} data a normalised schedule
 * @param {Map<number, Array>} weekTeams week -> teams, for the weeks to project
 * @param {Map} [floors] from `floor.positionFloors`, or null for none
 * @returns {Object|null} null when the projection cannot cover the league
 */
export function buildProjection(data, weekTeams, floors = null) {
  const built = projectionsFromWeekTeams(weekTeams, floors);
  if (!built) return null;
  const { proj, slots, countsKnown } = built;

  // A projection that only covers some of the league would rank a run-in
  // against a hole. Better to hand back nothing and let the fallbacks speak.
  const covered = proj.get([...proj.keys()][0]);
  if (!covered || covered.size < data.teams.length) return null;

  // The comparable number per team: how many points they average over the
  // weeks still to play. Per WEEK, so it is safe to print on a card as a score.
  const ahead = [...proj.keys()].filter((w) =>
    (data.byWeek.get(w) || []).some((g) => gameState(g) !== 'final')
  );
  const over = ahead.length ? ahead : [...proj.keys()];
  const strength = new Map();
  for (const t of data.teams) {
    let total = 0;
    let n = 0;
    for (const w of over) {
      const v = proj.get(w)?.get(t.id);
      if (typeof v === 'number') { total += v; n++; }
    }
    if (n) strength.set(t.id, total / n);
  }
  if (strength.size < data.teams.length) return null;

  const starters = slots.length;
  const slotSource = countsKnown
    ? `${plural(starters, 'starter')} read from the current lineups`
    : `${plural(starters, 'starter')} assumed — this league’s own lineup settings could not be read`;

  const got = built.weeks;

  // WHAT HAPPENS TO A BYE, said truthfully either way (AUDIT §1.5). Without a
  // floor a man on bye projects zero and the best lineup starts someone else;
  // with one, a slot left below the wire's figure is lifted to it — so "they
  // sit down on their own" would be false on exactly the numbers it sits under.
  const floored = Boolean(floors && floors.size);
  const byeNote = floored
    ? `A player on bye projects zero, so the best lineup starts someone else where ` +
      `it can; a slot still worth less than the waiver wire would give you at that ` +
      `position is counted at the wire’s figure instead (the positional floor).`
    : `Players on bye come back at zero from ESPN, so they sit down on their own.`;

  // The playoff weeks ride along in the same map — which is how a reading gets
  // them for free — but they are NOT part of the strength figure and must not
  // be described as though they were. `reach` is the regular season only.
  const lastRegular = regularSeasonLastWeek(data);
  const regular = got.filter((w) => w <= lastRegular);
  const bracketWeeks = got.filter((w) => w > lastRegular);
  const span = regular.length ? regular : got;
  const reach =
    span.length > 1 ? `weeks ${span[0]} to ${span[span.length - 1]}` : `week ${span[0]}`;
  const bracketNote = bracketWeeks.length
    ? ` The playoff weeks (${bracketWeeks.join(', ')}) are read the same way and ` +
      `used only by the simulation below — the regular season ends at week ` +
      `${lastRegular} and the bracket has no games until it is seeded, so those ` +
      `weeks are asked for by number.`
    : '';

  return {
    proj,
    slots,
    countsKnown,
    strength,
    weeksCovered: got,
    playoffWeeksCovered: bracketWeeks,
    note:
      `Strength is ESPN’s own projection for each week (${reach}), with the best ` +
      `legal lineup filled rather than the one currently set (${slotSource}) — ` +
      `the same total the ESPN site shows under a lineup paged forward to that ` +
      `week, except that a bench player projected above a starter is counted as ` +
      `starting. ${byeNote}${bracketNote}`,
  };
}

/**
 * Projected points for one side of one game.
 *
 * A projection carried on the game itself wins (the demo season has real
 * ones); otherwise it is the best lineup that team could field that week.
 */
export function projectedPoints(g, side, proj) {
  const own = side === 'home' ? g.homeProjected : g.awayProjected;
  if (typeof own === 'number' && own > 0) return own;
  const id = side === 'home' ? g.homeId : g.awayId;
  const v = proj?.get(g.week)?.get(id);
  return typeof v === 'number' && v > 0 ? v : null;
}

// ------------------------------------------------------------ scoring spread

/**
 * How far this league's scores land from their projections.
 *
 * Only BANKED, FINAL games feed it: a forecast may not learn from the results
 * it is being asked to forecast. The projection a score is set against is the
 * one carried on the game when there is one (demo), and otherwise the started
 * lineup's projection for that week (`startedProjections`). Both pages pass the
 * same two things, so they measure the same spread.
 *
 * @param {Object} data a normalised schedule
 * @param {(g) => boolean} banked is this game behind the as-of point?
 * @param {Map|null} started week -> teamId -> started-lineup projection
 */
export function leagueSpread(data, banked, started) {
  const pick = (g, side) => {
    const own = side === 'home' ? g.homeProjected : g.awayProjected;
    if (typeof own === 'number' && own > 0) return own;
    const id = side === 'home' ? g.homeId : g.awayId;
    return started?.get(g.week)?.get(id) ?? null;
  };
  const games = (data?.games || [])
    .filter((g) => gameState(g) === 'final' && banked(g))
    .map((g) => ({
      homeActual: g.homeScore,
      homeProjected: pick(g, 'home'),
      awayActual: g.awayScore,
      awayProjected: pick(g, 'away'),
    }));
  return forecast.calibrateSigma(games);
}

// ------------------------------------------------------------ matchup odds

/**
 * THE WEEK THE FLOOR'S ONE WIRE READ IS FOR: the first week still being
 * projected — the current week (`rosterPlan().project[0]`).
 *
 * One definition for every page that floors a projection (Schedule, Home,
 * Stats; Summary's first week ahead is the same week at its default cut-off),
 * because a floor read for a different week is a different floor. It used to
 * be the first DECIDED week on Schedule and the first fixture week on Stats —
 * week 1's waiver wire, forever (AUDIT §1.4).
 *
 * @returns {number|null} null when the schedule has no weeks
 */
export function floorWeek(data) {
  if (!data || !data.weeks || !data.weeks.length) return null;
  const p = rosterPlan(data).project;
  return p.length ? p[0] : null;
}

/**
 * The roster weeks a page needs to quote the win chance for `week`'s games
 * the way the Schedule page does, and no more.
 *
 *   - every DECIDED week, because the spread is measured from them;
 *   - the first week still to project, because the starting slots are counted
 *     off the first week the Schedule page projects (`rosterPlan().project[0]`),
 *     and a different week could count them differently;
 *   - `week` itself, if it is a week the Schedule page projects at all. A week
 *     already decided has no win chance to quote.
 *
 * Decided weeks first, the same order `rosterPlan().asking` uses.
 */
export function oddsWeeks(data, week) {
  const plan = rosterPlan(data);
  const want = plan.decided.slice();
  if (plan.project.length) want.push(plan.project[0]);
  if (plan.project.includes(week)) want.push(week);
  return [...new Set(want)];
}

/**
 * THE WIN CHANCE FOR ANY GAME, WORKED OUT EXACTLY AS THE SCHEDULE PAGE DOES.
 *
 * Home and Schedule once quoted different chances for the same game — Home
 * compared the lineups as currently SET against an assumed 27-point spread,
 * Schedule the BEST legal lineups against the spread measured from this
 * league's played weeks. This is the Schedule page's route bundled into one
 * call, built from the same pieces it calls one by one (`pickWeeks`,
 * `buildProjection`, `startedProjections`, `leagueSpread`, `projectedPoints`),
 * so a page that uses it cannot drift from Schedule without Schedule moving
 * too. `tests/home-winpct-check.mjs` holds the two to the same figure.
 *
 * @param {Object} data       a normalised schedule
 * @param {Map} weekTeams     week -> teams; `oddsWeeks()` says which it needs
 * @param {Object} [o]
 * @param {(g) => boolean} [o.banked]  may this game's result feed the spread?
 *        On live data that is every final game, which is the default.
 * @param {Map|null} [o.floors]  the positional floor, read for `floorWeek(data)`
 *        exactly as Schedule reads it. Without it Home quoted the unfloored
 *        chance while Schedule quoted the floored one — 34.7% against 49.5% for
 *        a squad with its K and D/ST at 0.00 (AUDIT §1.3).
 * @returns {{probability:Function, forGame:Function, points:Function,
 *            projection:Object|null, floors:Map|null, sigma:number, calibrated:boolean, sample:number}}
 */
export function matchupOdds(data, weekTeams, { banked = () => true, floors = null } = {}) {
  const plan = rosterPlan(data);
  const toProject = pickWeeks(weekTeams, plan.project);
  const projection = toProject.size ? buildProjection(data, toProject, floors) : null;
  const started = startedProjections(weekTeams, plan.decided);
  const { sigma, calibrated, sample } = leagueSpread(data, banked, started);
  const proj = projection ? projection.proj : null;

  /** One side's projected points: the best lineup, as on Schedule's cards. */
  const points = (g, side) => projectedPoints(g, side, proj);

  /** The HOME side's chance, or null without both projections. */
  const forGame = (g) => {
    if (!g || g.homeId == null || g.awayId == null) return null;
    const h = points(g, 'home');
    const a = points(g, 'away');
    if (h === null || a === null) return null;
    return forecast.winProbability(h, a, sigma);
  };

  /** `teamA`'s chance against `teamB` in `week`, whichever side is home. */
  const probability = (teamA, teamB, week) => {
    const games = data?.byWeek?.get(week) || [];
    const g = games.find((x) =>
      (x.homeId === teamA && x.awayId === teamB) || (x.homeId === teamB && x.awayId === teamA));
    if (g) {
      const p = forGame(g);
      if (p === null) return null;
      return g.homeId === teamA ? p : 1 - p;
    }
    // No such fixture: the same arithmetic on the two best lineups.
    const a = proj?.get(week)?.get(teamA);
    const b = proj?.get(week)?.get(teamB);
    if (!(a > 0) || !(b > 0)) return null;
    return forecast.winProbability(a, b, sigma);
  };

  return {
    probability, forGame, points, projection,
    floors: floors && floors.size ? floors : null,
    sigma, calibrated, sample,
  };
}

// ------------------------------------------------------- the week in progress
//
// Tim, 2026-10-04: "if it's halfway through week 4, the simulation would
// simulate the rest of week 4 (based on the current odds (80-20, etc)), and
// then continue with the rest of the season. Right now I think it simulates
// week 4 as if nothing has happened". He was right: a week not yet final was
// played out from its whole projection at the whole spread, kickoff or no.
//
// ESPN publishes no odds (rule 1), so the "current odds" are ours, built from
// three things it does publish (all measured on league 1241838, 2026-10-04,
// with the late games in play): every player's points SO FAR, his pre-game
// projection (it does not move once he kicks off), and each NFL game's kickoff
// and `statsOfficial`.
//
//   a man whose game is over     his points; nothing to come, no spread
//   a man whose game is on       his points, plus his projection for the share
//                                of the game still to play
//   a man yet to kick off        his projection, exactly as before
//
// ESPN sends no game clock, so "the share still to play" is read off the wall
// clock: `LIVE_GAME_MS` from kickoff, the length of a televised NFL game.
//
// THE LINEUP. A starter who has kicked off is locked into his slot — that is
// the lineup the week is being scored on. The slots still open are filled with
// the best legal lineup of the men who have NOT kicked off, floored as every
// other week is: the same rule as a future week, applied to what is left of it.
// A bench man whose game has started can no longer be played and is left out.
//
// THE SPREAD shrinks with what is left. A squad's weekly variance is taken as
// proportional to the projected points behind it, so the share of `sigma` still
// in play is sqrt(projection still to come / the whole lineup's projection).

/** Kickoff to final whistle, on the wall clock — the length of an NFL broadcast. */
export const LIVE_GAME_MS = 190 * 60 * 1000;

/** A roster read older than this is not trusted to know a game is over. */
const LIVE_READ_FRESH_MS = 15 * 60 * 1000;

/**
 * The share of one NFL game already played when the rosters were read, 0..1.
 *
 * `statsOfficial` settles it only for a read taken just now: an older copy of
 * the rosters holds the points as they stood THEN, so it is aged by the clock
 * alone and a game that has since finished is not credited as finished.
 */
function gamePlayed(game, asOf, now) {
  if (!game || !Number.isFinite(game.at)) return 0;
  const t = (asOf - game.at) / LIVE_GAME_MS;
  if (t <= 0) return 0;
  if (game.done && now - asOf <= LIVE_READ_FRESH_MS) return 1;
  return Math.min(1, t);
}

/**
 * A roster read taken this long after a kickoff holds that game's final points,
 * however old the read itself is: 190 minutes of broadcast, plus overtime, a
 * weather delay and ESPN's own lag in posting the last play.
 */
export const DONE_SETTLED_MS = 270 * 60 * 1000;

/**
 * IS THIS MAN FINISHED FOR THE WEEK — is the score beside him his final score?
 *
 * Tim, 2026-10-04: "for singular player's that have finished their game, their
 * numbers are individually updated ... nothing is waiting on something else
 * that it doesn't depend on." The one rule for it, used by js/season.js to mark
 * every roster and wire player of a week ESPN has not closed (`done`).
 *
 *   no game that week        true — a bye, or no NFL team: nothing to wait for.
 *                            (The CALLER must know the NFL schedule was read at
 *                            all; an empty reading has no games for anybody.)
 *   ESPN says the game is over (`statsOfficial`) AND the reading it is set
 *   against can be trusted to hold the final number — it was taken in the last
 *   15 minutes (`LIVE_READ_FRESH_MS`, the rule `gamePlayed` uses), or it was
 *   taken at least 270 minutes after kickoff — true.
 *   anything else            false. NEVER from the clock alone: six hours since
 *                            kickoff is not "over" until ESPN says so, and a
 *                            game that is over now says nothing about points
 *                            read at half-time.
 *
 * @param {{at:number, done:boolean}|null|undefined} game `proGames[proTeamId]?.[week]`
 * @param {number|null} asOf when the roster / wire reading was taken (epoch ms)
 * @param {number} [now]
 * @returns {boolean}
 */
export function playerDone(game, asOf, now = Date.now()) {
  if (!game) return true;
  if (game.done !== true || !Number.isFinite(asOf)) return false;
  if (now - asOf <= LIVE_READ_FRESH_MS) return true;
  return Number.isFinite(game.at) && asOf - game.at >= DONE_SETTLED_MS;
}

/**
 * WHERE THE WEEK IN PROGRESS STANDS, squad by squad.
 *
 * Null whenever there is nothing in progress to describe — demo, no kickoffs
 * read, no rosters for the week, or nobody in the league has kicked off yet —
 * and every caller then does exactly what it did before this existed.
 *
 * @param {Object} o
 * @param {Object} o.data          a normalised schedule
 * @param {Map<number, Array>} o.weekTeams week -> teams (js/season.js shape)
 * @param {number[]} o.slots       the league's starting slots (`buildProjection().slots`)
 * @param {Map|null} [o.floors]    the positional floor the projection was built with
 * @param {Object} o.proGames      `season.fetchProGames()`
 * @param {number|null} [o.asOf]   when those rosters were read (`season.weekReadAt`)
 * @param {number} [o.now]
 * @returns {{week:number, asOf:number, teams:Map<*, {mean:number, left:number, banked:number}>}|null}
 */
export function liveWeek({ data, weekTeams, slots, floors = null, proGames, asOf = null, now = Date.now() }) {
  if (!data || data.isDemo || !proGames || !Array.isArray(slots) || !slots.length) return null;
  const week = openWeeks(data)[0];
  const teams = week === undefined ? null : weekTeams?.get(week);
  if (!teams || !teams.length) return null;
  const at = Number.isFinite(asOf) ? asOf : now;

  let kicked = 0;
  const out = new Map();
  for (const t of teams) {
    const open = slots.slice();
    const pool = [];
    let banked = 0;      // points already on the board
    let toCome = 0;      // projected points still to be scored
    let whole = 0;       // the lineup's whole projection, played or not
    const players = t.players || [];
    let mine = 0;        // this squad's starters who have kicked off
    for (const p of players) {
      if (p.started && gamePlayed(proGames[p.proTeamId]?.[week], at, now) > 0) mine++;
    }
    kicked += mine;

    // EVERY STARTER FINISHED (js/season.js marks them `done`, a man on bye
    // included): the squad is its score. Nothing is to come and nobody is
    // played in from the bench — the same call that settles its matchup early.
    const starters = players.filter((p) => p.started);
    if (starters.length && starters.every((p) => p.done === true)) {
      for (const p of starters) banked += typeof p.actual === 'number' ? p.actual : 0;
      out.set(t.id, { mean: banked, left: 0, banked, kicked: true });
      continue;
    }

    for (const p of players) {
      const played = gamePlayed(proGames[p.proTeamId]?.[week], at, now);
      // A finished man's `projected` has been overwritten with his score; what
      // he WAS projected is `pregame`, and that is the number this arithmetic
      // is in — so an annotated week gives the answer the raw week gave.
      const pre = p.done === true ? p.pregame : p.projected;
      const proj = typeof pre === 'number' ? pre : 0;
      if (played <= 0) {
        if (typeof pre === 'number') pool.push({ position: p.position, projected: pre });
        continue;
      }
      if (!p.started) continue;                 // kicked off on the bench: out of this week
      const i = open.indexOf(p.lineupSlotId);
      if (i >= 0) open.splice(i, 1);
      banked += typeof p.actual === 'number' ? p.actual : 0;
      toCome += (1 - played) * proj;
      whole += proj;
    }
    const rest = assessLineup(forecast.optimalLineup(pool, open).starters, open, floors).total;
    toCome += rest;
    whole += rest;
    out.set(t.id, {
      mean: banked + toCome,
      left: whole > 0 ? Math.sqrt(Math.min(1, Math.max(0, toCome / whole))) : 0,
      banked,
      // Has a starter of THIS squad kicked off? (`liveWinChances`: a matchup
      // neither side of which has started is not being played yet.)
      kicked: mine > 0,
    });
  }
  return kicked ? { week, asOf: at, teams: out } : null;
}

/** One side of a game in the week in progress, `{mean, left, banked}`, or null. */
export function liveSide(g, side, live) {
  if (!live || !g || g.week !== live.week) return null;
  return live.teams.get(side === 'home' ? g.homeId : g.awayId) || null;
}

// ------------------------------------------------ the record, while in play
//
// Tim, 2026-10-04, on the simulation table: "If it's in the middle of the week,
// put the record as a decimal place to show that their chances of winning or
// losing that week. For example, if someone's record is 3-2 and they have a 20%
// chance of winning the current week, their record should be displayed as
// 3.2-2.8". And 2026-10-05: "for an uncompleted matchup put the decimal place
// record there instead of whole number record like we have in the simulation
// section (for example in the standings and season totals box in stats
// section". So the arithmetic lives here, once, and Schedule, Summary and Stats
// all print a team's record through it — the same team reads the same on each.

/** Has this side of a live game had a starter kick off? */
function sideKicked(s) {
  if (!s) return false;
  // A reading built before `kicked` existed: points on the board, or part of
  // the spread already played, can only come from a man who has kicked off.
  return typeof s.kicked === 'boolean' ? s.kicked : s.left < 1 || s.banked !== 0;
}

/**
 * EACH TEAM'S CHANCE OF WINNING THE GAME IT IS PLAYING RIGHT NOW.
 *
 * One entry per side of every matchup of the week in progress that is UNDER
 * WAY: at least one starter on either side has kicked off, and it is not final.
 * No entry — and so a whole-number record — for a matchup already final (ESPN's
 * or early), one neither side of which has kicked off, a bye, demo, or when
 * there is no reading (`live` null).
 *
 * The chance is `forecast.winProbabilityLive` on the two squads' expected
 * finals and the share of the spread each has left — the very numbers
 * `simulationInputs` plays the game out from. It is handed back ALREADY
 * ROUNDED TO A TENTH, the away side as the complement of the home side, so the
 * two halves of one game always add up to one game (rounding each side on its
 * own made 0.25 and 0.75 into 0.3 and 0.8).
 *
 * @param {Object} o
 * @param {Object} o.data        a normalised schedule
 * @param {Object|null} o.live   `liveWeek()`
 * @param {number} o.sigma       the league's scoring spread (`leagueSpread`)
 * @returns {Map<*, number>} teamId -> chance, 0..1 in tenths
 */
export function liveWinChances({ data, live, sigma }) {
  const out = new Map();
  if (!data || data.isDemo || !live || !live.teams) return out;
  const games = data.byWeek?.get(live.week) || (data.games || []).filter((g) => g.week === live.week);
  for (const g of games) {
    if (g.homeId == null || g.awayId == null) continue;        // bye
    if (gameState(g) === 'final') continue;                    // banked already
    const h = liveSide(g, 'home', live);
    const a = liveSide(g, 'away', live);
    if (!h || !a) continue;                                    // both sides or neither
    if (!sideKicked(h) && !sideKicked(a)) continue;            // not being played yet
    const p = forecast.winProbabilityLive(h.mean, a.mean, sigma, h.left, a.left);
    if (p === null) continue;
    const tenths = Math.round(Math.min(1, Math.max(0, p)) * 10);
    out.set(g.homeId, tenths / 10);
    out.set(g.awayId, (10 - tenths) / 10);
  }
  return out;
}

/**
 * The same, for a page that holds the season's rosters but builds neither a
 * projection nor a simulation of its own (Stats). Every step is the one the
 * Schedule page takes — `rosterPlan`, `pickWeeks`, `buildProjection` for the
 * starting slots, `liveWeek`, `startedProjections` and `leagueSpread` over the
 * final games — so it cannot quote a different chance for the same game.
 *
 * @param {Object} o
 * @param {Object} o.data          a normalised schedule
 * @param {Map<number, Array>} o.weekTeams week -> teams, the decided weeks and the open ones
 * @param {Map|null} [o.floors]    the positional floor, read for `floorWeek(data)`
 * @param {Object} o.proGames      `season.fetchProGames()`
 * @param {number|null} [o.asOf]   when the live week's rosters were read
 * @param {number} [o.now]
 * @returns {Map<*, number>} as `liveWinChances`; empty when nothing is in play
 */
export function liveWinChancesFrom({ data, weekTeams, floors = null, proGames, asOf = null, now = Date.now() }) {
  if (!data || data.isDemo || !weekTeams || !proGames || !Object.keys(proGames).length) return new Map();
  const plan = rosterPlan(data);
  const toProject = pickWeeks(weekTeams, plan.project);
  const built = toProject.size ? buildProjection(data, toProject, floors) : null;
  if (!built) return new Map();
  const live = liveWeek({ data, weekTeams: toProject, slots: built.slots, floors, proGames, asOf, now });
  if (!live) return new Map();
  const { sigma } = leagueSpread(
    data, (g) => gameState(g) === 'final', startedProjections(weekTeams, plan.decided));
  return liveWinChances({ data, live, sigma });
}

/**
 * A TEAM'S RECORD AS IT STANDS NOW, in words a page can print.
 *
 * `chance` null (or absent) is the banked record in whole numbers. A number is
 * that team's `liveWinChances` entry: the game being played is added as that
 * share of a win and the rest of a loss (`forecast.recordInPlay`), and `title`
 * states the basis (rule 7) — every page that prints the decimal hangs it on
 * the cell.
 *
 * @param {{w:number, l:number, t?:number}} banked
 * @param {number|null} [chance]
 * @param {Object} [o]
 * @param {string} [o.sep] between the numbers: "–" (Schedule, Stats) or "-" (Summary)
 * @returns {{text:string, wins:number, games:number, live:boolean, title:string}}
 *          `wins` counts a tie as half and the live game as its chance; `games`
 *          counts the live game too — together, a sort key.
 */
export function recordNow(banked, chance = null, { sep = '–' } = {}) {
  const b = { w: banked.w || 0, l: banked.l || 0, t: banked.t || 0 };
  const join = (r) => `${r.w}${sep}${r.l}${r.t ? `${sep}${r.t}` : ''}`;
  const live = typeof chance === 'number' && !Number.isNaN(chance);
  const r = forecast.recordInPlay(b, live ? chance : null);
  return {
    text: join(r),
    wins: r.wins,
    games: b.w + b.l + b.t + (live ? 1 : 0),
    live,
    title: live
      ? `${join(b)} so far; ${Math.round(Math.min(1, Math.max(0, chance)) * 100)}% to win the ` +
        `game being played (our model, not ESPN’s)`
      : '',
  };
}

/** The basis of a decimal record, for a panel's "How this works" (rule 7). */
export const liveRecordText = (sep = '–') =>
  'A team whose game is being played counts it as its chance of winning (our model, ' +
  `not ESPN’s): 3${sep}2 with a 20% chance reads 3.2${sep}2.8.`;
/** The same sentence in the Schedule and Stats pages' own form (an en dash). */
export const LIVE_RECORD_TEXT = liveRecordText();

// ------------------------------------------------------------ the simulation

/**
 * Everything `simulateSeason` needs apart from the run count and the seed.
 *
 * BOTH pages call this, and that is the whole point: title % on the Summary
 * page and on the Schedule page are the same question, and they can only give
 * the same answer if they are asked it with the same banked table, the same
 * remaining games, the same projections, the same spread and the same bracket.
 *
 * @param {Object} o
 * @param {Object} o.data        a normalised schedule
 * @param {(g) => boolean} o.isRemaining  is this game still to be played out?
 * @param {Map|null} o.proj      week -> teamId -> projected points
 * @param {number} o.sigma
 * @param {Object|null} [o.live] `liveWeek()`: the week in progress, whose games
 *        are then played out from the score so far and what is left of the
 *        spread. Null or absent is the season exactly as it was built before.
 */
export function simulationInputs({ data, isRemaining, proj, sigma, live = null }) {
  if (!data || !data.teams.length) return null;

  const teamIds = data.teams.map((t) => t.id);
  const banked = new Map(teamIds.map((id) => [id, { wins: 0, pointsFor: 0 }]));
  const games = [];
  let playable = 0;
  let liveGames = 0;
  let undecided = 0;

  for (const g of data.games) {
    if (g.homeId == null || g.awayId == null) continue;        // bye: nothing to play out
    if (!banked.has(g.homeId) || !banked.has(g.awayId)) continue;

    if (isRemaining(g)) {
      // THE WEEK IN PROGRESS: the score so far plus what is still to come, and
      // only the share of the spread still to play (see `liveWeek`). Both sides
      // or neither — half a live game would set one squad's Sunday so far
      // against the other's whole projection.
      const lh = liveSide(g, 'home', live);
      const la = liveSide(g, 'away', live);
      if (lh && la) {
        playable++;
        liveGames++;
        games.push({
          week: g.week, homeId: g.homeId, awayId: g.awayId,
          homeProj: lh.mean, awayProj: la.mean, homeLeft: lh.left, awayLeft: la.left,
        });
        continue;
      }
      const homeProj = projectedPoints(g, 'home', proj);
      const awayProj = projectedPoints(g, 'away', proj);
      if (homeProj !== null && awayProj !== null) playable++;
      // `week` rides along for js/trade-odds.js, which shifts one squad's
      // projection in the weeks a trade changes. simulateSeason ignores it.
      games.push({ week: g.week, homeId: g.homeId, awayId: g.awayId, homeProj, awayProj });
      continue;
    }

    // A game in progress is neither banked nor played out: half a scoreline is
    // not a result, and winnerOf() returns null for it.
    const winner = winnerOf(g);
    if (winner === null) { undecided++; continue; }

    const h = banked.get(g.homeId);
    const a = banked.get(g.awayId);
    if (typeof g.homeScore === 'number') h.pointsFor += g.homeScore;
    if (typeof g.awayScore === 'number') a.pointsFor += g.awayScore;
    // The league's matchup tie breaker is "None": a tie stands, half a win each.
    if (winner === 'tie') { h.wins += 0.5; a.wins += 0.5; }
    else if (winner === 'home') h.wins += 1;
    else a.wins += 1;
  }

  const weeks = playoffWeeks(data);
  const field = playoffTeams(data);
  const playoff = { teams: field, weeks, proj: proj || null };
  const playoffProjKey = weeks.map((w) => {
    const forWeek = proj?.get(w);
    return forWeek ? teamIds.map((id) => forWeek.get(id) ?? null) : null;
  });

  // Everything that changes the answer, for a caller's cache key. The run
  // count is the caller's to add.
  const keyParts = [
    Math.round(sigma * 1000),
    teamIds,
    [...banked].map(([id, b]) => [id, b.wins, Math.round(b.pointsFor * 10)]),
    games.map((g) => [g.homeId, g.awayId, g.homeProj, g.awayProj]),
    field,
    weeks,
    playoffProjKey,
  ];
  // Only when a week is in progress, so every other key is the key it was.
  if (liveGames) keyParts.push(games.map((g) => [g.homeLeft ?? null, g.awayLeft ?? null]));
  // THE REGULAR SEASON IS OVER: ESPN's seeds and games, not our own.
  if (!games.length && !undecided && data.games.length) {
    const said = realBracket(data, banked, weeks, field);
    Object.assign(playoff, said);
    if (said.seeds || said.real) keyParts.push([said.seeds || null, said.real || null]);
  }

  const out = { teamIds, banked, games, playable, sigma, playoff, keyParts };
  // Which week was played out from its score so far, for the page's note.
  if (liveGames) out.liveWeek = live.week;
  return out;
}

/**
 * Standings order: win percentage with a tie as half a win, then points for.
 *
 * ESPN's own order. The old sort on raw wins ignored ties entirely, so a 2-0-1
 * team sat level with a 2-1 one and was split on points.
 *
 * @returns {number} a sort value, higher first
 */
export function standingsKey({ w, l, t }, pf) {
  const gp = w + l + t;
  const pct = gp ? (w + t / 2) / gp : 0;
  // Two different win percentages over a season of up to ~17 games differ by
  // at least 1/1,156; points for at 1e-8 per point cannot reach that below
  // 80,000 points, so it only ever splits teams level on percentage.
  return pct + (Number(pf) || 0) * 1e-8;
}

// --------------------------------------------------------------- the reading

const round2 = (n) => (typeof n === 'number' ? Math.round(n * 100) / 100 : null);

/**
 * THE PLAYERS BEHIND A READING (AUDIT §2.3), from rosters already in memory.
 *
 * Both routes read every roster week to build the projection and used to throw
 * the player rows away, so the archive could say how wrong a week-12 TEAM
 * number was and nothing at all about a player. The affordable version, about
 * a tenth of everything:
 *
 *   mine     — every man on YOUR roster, with ESPN's projection for him in
 *              each projected week (null where he was not on the roster that
 *              week, or ESPN gave no number; 0.00 in his bye, rule 2). Slot and
 *              injury status are as of the first projected week.
 *   starters — every OTHER squad's starters in the first projected week, the
 *              lineup they were actually fielding, with that week's number.
 *
 * Without a team of your own (`myTeamId` null) `mine` is null and `starters`
 * covers every squad. ESPN's figures to the hundredth, as its site shows them.
 *
 * EACH MAN IS A ROW, NAMED BY `cols` — [id, name, pos, team, slot, inj, proj]
 * — rather than an object repeating seven keys. Measured on a 17-week,
 * 10-team season (test-capture.mjs): objects made the season's archive 441KB,
 * rows keep it under 400KB, and a row with its header beside it still reads
 * by hand. In `mine`, `proj` is an array lined up with `weeks`.
 *
 * @param {Map<number, Array>} weekTeams week -> teams (js/season.js shape)
 * @param {number[]} weeks the projected weeks, earliest first
 * @param {number|null} myTeamId
 * @returns {Object|null} null when there are no rosters for the first week
 */
export function playersFrom(weekTeams, weeks, myTeamId = null) {
  const list = (weeks || []).filter((w) => (weekTeams?.get(w) || []).length);
  if (!list.length) return null;
  const first = weekTeams.get(list[0]);
  const me = myTeamId == null ? null : Number(myTeamId);

  // [id, name, pos, team, slot, inj] — `proj` is appended by the caller.
  const row = (p, slot = p.lineupSlotId ?? null) => [
    p.playerId ?? null,
    p.name || '',
    p.position || '',
    p.proTeam || '',
    slot,
    p.injuryStatus || 'ACTIVE',
  ];

  let mine = null;
  if (me !== null && first.some((t) => t.id === me)) {
    const byId = new Map();
    for (const [i, w] of list.entries()) {
      const team = (weekTeams.get(w) || []).find((t) => t.id === me);
      for (const p of team?.players || []) {
        const key = p.playerId ?? `${p.name}|${p.position}`;
        if (!byId.has(key)) {
          // Slot and status from the first week he appears in; a man who only
          // arrives later carries no slot, because he had none in the as-of week.
          byId.set(key, [...row(p, i === 0 ? p.lineupSlotId ?? null : null), list.map(() => null)]);
        }
        byId.get(key)[PROJ][i] = round2(p.projected);
      }
    }
    mine = [...byId.values()];
  }

  const starters = {};
  for (const t of first) {
    if (me !== null && t.id === me) continue;
    starters[t.id] = (t.players || [])
      .filter((p) => p.started)
      .map((p) => [...row(p), round2(p.projected)]);
  }

  return { teamId: mine ? me : null, weeks: list, cols: PLAYER_COLS.slice(), mine, starters };
}

/** What each position in a player row holds (`playersFrom`). */
export const PLAYER_COLS = ['id', 'name', 'pos', 'team', 'slot', 'inj', 'proj'];
const PROJ = PLAYER_COLS.indexOf('proj');

/**
 * Freeze a reading. The one call both routes make, so the fields cannot drift.
 *
 * `floors` / `floorWeek` are the positional floor the projection was built
 * with, recorded so every reading SAYS whether it was floored and on which
 * week's wire (AUDIT §2.2); `weekTeams` + `myTeamId` give the player rows.
 */
export function readingFrom({
  leagueId, season, week, data, projection, strengthNote, spread,
  floors = null, floorWeek = null, weekTeams = null, myTeamId = null,
}) {
  const snap = snapshots.snapshotFrom({
    leagueId,
    season,
    week,
    data,
    projection,
    strengthNote,
    sigma: spread ? spread.sigma : null,
    calibrated: spread ? spread.calibrated : false,
    sample: spread ? spread.sample : 0,
    floors,
    floorWeek,
    players: projection && weekTeams
      ? playersFrom(weekTeams, projection.weeksCovered, myTeamId)
      : null,
  });
  // Every squad's rosters are in memory at this moment and nowhere afterwards,
  // so the projection history is kept here, on the one call both routes make.
  // The floor's wire read rides along on the floors (js/season.js
  // `fetchFloors`, a non-enumerable `wire`), so the free agents cost nothing.
  if (snap && projection && weekTeams) {
    keepHistory({
      leagueId, season, week, data, weeks: projection.weeksCovered, weekTeams, takenAt: snap.takenAt,
      wire: floors && Array.isArray(floors.wire) ? floors.wire : null,
      wireWeek: floors && Array.isArray(floors.wire) ? floorWeek : null,
    });
  }
  return snap;
}

/**
 * EVERY SQUAD'S ROSTER WITH ITS PROJECTION IN EVERY PROJECTED WEEK — the rows
 * js/proj-history.js keeps, from rosters already in memory.
 *
 * `playersFrom`'s `mine`, for all ten squads: the same row, the same `cols`,
 * slot and status as of the first week, a null slot for a man who only arrives
 * later. One difference: a man whose game is over has had `projected`
 * overwritten with his score (js/season.js), and this is a record of what was
 * PROJECTED, so his `pregame` figure is the one kept.
 *
 * @param {Map<number, Array>} weekTeams week -> teams (js/season.js shape)
 * @param {number[]} weeks the projected weeks, earliest first
 * @returns {{weeks:number[], cols:string[], teams:Object}|null}
 */
export function historyFrom(weekTeams, weeks) {
  const list = (weeks || []).filter((w) => (weekTeams?.get(w) || []).length);
  if (!list.length) return null;

  const teams = {};
  for (const first of weekTeams.get(list[0])) {
    const byId = new Map();
    for (const [i, w] of list.entries()) {
      const team = weekTeams.get(w).find((t) => t.id === first.id);
      for (const p of team?.players || []) {
        const key = p.playerId ?? `${p.name}|${p.position}`;
        if (!byId.has(key)) {
          byId.set(key, [
            p.playerId ?? null, p.name || '', p.position || '', p.proTeam || '',
            i === 0 ? p.lineupSlotId ?? null : null, p.injuryStatus || 'ACTIVE',
            list.map(() => null),
          ]);
        }
        byId.get(key)[PROJ][i] = round2(p.done === true ? p.pregame : p.projected);
      }
    }
    teams[first.id] = [...byId.values()];
  }
  return { weeks: list, cols: PLAYER_COLS.slice(), teams };
}

// ---------------------------------------------------------------------------
// THE FREE AGENTS WORTH TRACKING (2026-10-28)
//
// Tim: "I want to make a graph for each player that shows their data movement
// over week progress. The biggest thing I want to see is change in future proj
// over time." A copy held only rostered men, so a free agent he looked up had
// no history at all. So each copy also keeps `wire`: the best free agents of
// the wire the floor already read for the copy's first week (`fetchFloors`,
// one read, used flat — no request of its own; rule 3 forbids the bulk form,
// so the other weeks would cost a request each, and are left null).
//
// Each is a row in `wireCols`: the team rows' seven, then `ros` — ESPN's
// rest-of-season projection off the same read (`seasonProjected`, the line the
// floor ranks by), which is the "future" figure a one-week read can give.
// `slot` is null: a free agent has no lineup slot.
//
// WHO: the top `WIRE_CAP[pos]` per position by `ros` (this week's number where
// ESPN sent no rest-of-season line), the playerId breaking ties. A man the
// rosters have on a squad is never listed here (the reads are a moment apart).

/** How many free agents a copy keeps per position. */
export const WIRE_CAP = Object.freeze({ QB: 25, RB: 25, WR: 25, TE: 25, K: 10, DST: 10 });

/** What each position in a `wire` row holds. */
export const WIRE_COLS = [...PLAYER_COLS, 'ros'];

/**
 * @param {Array} wire     js/season.js `fetchWireWeek` results (one week)
 * @param {number[]} weeks the copy's weeks
 * @param {number} wireWeek the week that wire was read for
 * @param {Object} [teams] the copy's `teams`, whose men are left out
 * @returns {Array|null} rows in `WIRE_COLS`, or null when there is nothing to keep
 */
export function wireFrom(wire, weeks, wireWeek, teams = null) {
  if (!Array.isArray(wire) || !wire.length || !Array.isArray(weeks)) return null;
  const at = weeks.indexOf(Number(wireWeek));
  if (at < 0) return null;
  const owned = new Set();
  for (const rows of Object.values(teams || {})) for (const r of rows || []) if (r && r[0] != null) owned.add(String(r[0]));

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const byPos = new Map();
  const seen = new Set();
  for (const p of wire) {
    if (!p || p.playerId === null || p.playerId === undefined) continue;
    const id = String(p.playerId);
    if (owned.has(id) || seen.has(id) || !(p.position in WIRE_CAP)) continue;
    seen.add(id);
    const week = num(p.done === true ? p.pregame : p.projected);
    const ros = num(p.seasonProjected);
    const rank = ros ?? week;
    if (rank === null) continue;
    if (!byPos.has(p.position)) byPos.set(p.position, []);
    byPos.get(p.position).push({ p, week, ros, rank });
  }

  const out = [];
  for (const pos of Object.keys(WIRE_CAP)) {
    const pool = (byPos.get(pos) || [])
      .sort((a, b) => b.rank - a.rank || (Number(a.p.playerId) || 0) - (Number(b.p.playerId) || 0))
      .slice(0, WIRE_CAP[pos]);
    for (const { p, week, ros } of pool) {
      const proj = weeks.map(() => null);
      proj[at] = round2(week);
      out.push([
        p.playerId, p.name || '', p.position || '', p.proTeam || '', null, p.injuryStatus || 'ACTIVE',
        proj, round2(ros),
      ]);
    }
  }
  return out.length ? out : null;
}

/**
 * Keep this week's projection history, if it has none yet. FIRST COPY WINS.
 *
 * Filed by the rule a reading is (`readingGap`): the first projected week must
 * BE `week`. Never for demo, and never a copy with a squad missing — under
 * first-copy-wins a partial one would block the whole one for good.
 *
 * It may not cost the reading anything: a full or refusing browser, or a shape
 * it cannot read, is `false` and silence. Nothing is deleted to make room.
 *
 * @param {Object} o
 * @param {number[]} o.weeks      the projected weeks the rosters cover
 * @param {Map} o.weekTeams       week -> teams, for those weeks
 * @param {string} [o.takenAt]    ISO time the rosters were read; now if absent
 * @param {Array} [o.wire]        one week's wire (`fetchWireWeek`), for `wire`
 * @param {number} [o.wireWeek]   the week it was read for
 * @returns {boolean} whether a copy was written
 */
export function keepHistory({
  leagueId, season, week, data = null, weeks, weekTeams, takenAt = null, wire = null, wireWeek = null,
}) {
  try {
    const id = String(leagueId ?? '');
    if (!/^\d+$/.test(id) || (data && data.isDemo) || !weekTeams) return false;
    if (projHistory.has(id, season, week)) return false;
    if (readingGap(week, { weeksCovered: weeks || [] }, data)) return false;
    const rows = historyFrom(weekTeams, weeks);
    if (!rows || rows.weeks[0] !== week) return false;
    if (data && data.teams && Object.keys(rows.teams).length < data.teams.length) return false;
    // The free agents are an extra: a wire that will not build is no wire, never no copy.
    let free = null;
    try { free = wire ? wireFrom(wire, rows.weeks, wireWeek, rows.teams) : null; } catch { free = null; }
    return projHistory.save({
      v: projHistory.SCHEMA,
      leagueId: id,
      season: Number(season),
      week: Number(week),
      takenAt: takenAt || new Date().toISOString(),
      ...rows,
      ...(free ? { wireCols: WIRE_COLS.slice(), wire: free } : {}),
    }).written;
  } catch {
    return false;
  }
}

/**
 * THE WEEK'S READING IS HELD BUT ITS PROJECTION HISTORY IS NOT: take the copy
 * now, late, stamped with the time it really was taken.
 *
 * This is how the week in progress gets a copy the first time the site is
 * opened after this shipped — its reading was taken days before. Only the
 * weeks still projected are asked for (no decided weeks, no wire, no second
 * schedule read), read fresh (`readForRecord`). A failure is noted so the next page waits
 * `RETRY_MS`, and is nobody else's problem: not the reading's, not the chip's.
 */
async function lateHistory({ id, season, week, data, fetchWeeksRosters, now }) {
  try {
    if (projHistory.has(id, season, week)) return;
    const miss = projHistory.lastMiss(id, season);
    if (miss && miss.week === week && now() - miss.at < RETRY_MS) return;

    let kept = false;
    try {
      const plan = rosterPlan(data);
      const toProject = pickWeeks(await readForRecord(fetchWeeksRosters, plan.project), plan.project);
      kept = keepHistory({
        leagueId: id, season, week, data, weeks: [...toProject.keys()], weekTeams: toProject,
        takenAt: new Date(now()).toISOString(),
      });
    } catch {
      kept = false;
    }
    if (!kept && !projHistory.has(id, season, week)) projHistory.noteMiss(id, season, { at: now(), week });
  } catch { /* silent, as everywhere */ }
}

/**
 * Why a projection cannot be filed under `week`, or null when it can.
 *
 * A reading is only ever filed under the week it describes: its first
 * projected week must BE that week (AUDIT §2.1 — week 14's numbers were filed
 * as week 15 and reported as a success). Both routes ask this before saving.
 * With `data`, a week past the last playoff week is named for what it is.
 */
export function readingGap(week, projection, data = null) {
  if (data && data.weeks && data.weeks.length && seasonOver(data)) {
    return { code: 'season-over', text: SEASON_OVER_TEXT };
  }
  const first = projection?.weeksCovered?.[0];
  if (!projection || first === undefined) {
    return { code: 'no-projection', text: 'there was no projection to record.' };
  }
  if (first === week) return null;
  return {
    code: 'wrong-week',
    text: `ESPN’s rosters for week ${week} could not be read, so there was no projection of it to record.`,
  };
}

/** Why a reading could not be built from what ESPN sent, in words. */
function projectionGap(asked, got) {
  const missing = asked - got;
  return missing > 0
    ? `ESPN refused ${missing} of ${asked} roster weeks, so there was no projection to record.`
    : 'ESPN’s rosters did not cover every team, so there was no projection to record.';
}

/**
 * Fetch and build a live reading. Throws nothing; reports what happened.
 *
 * FLOORED, EXACTLY AS THE SCHEDULE PAGE FLOORS (AUDIT §2.2). This used to
 * build the projection with no floor while the Schedule page built it with
 * one, so which record the archive kept for a week depended on which page
 * happened to be opened first — 10–16 points a squad apart, and nothing in the
 * record to tell them apart. Now the wire is read for `floorWeek(data)`, the
 * week the Schedule page reads it for, through the same `fetchFloors`; a
 * failed or absent read is no floor, which is what the Schedule page does too.
 *
 * @param {Object} o
 * @param {Function} o.fetchWeeksRosters js/season.js's
 * @param {Function} [o.fetchFloors]     js/season.js's; absent = no floor
 * @param {number|null} [o.myTeamId]     whose roster is kept player by player
 * @returns {Promise<{snap:Object|null, code:string, text:string, week:number}>}
 */
export async function takeReading({
  leagueId, season, data, fetchWeeksRosters, fetchFloors = null, myTeamId = null,
}) {
  const week = liveAsOf(data);
  if (seasonOver(data)) return { snap: null, week, code: 'season-over', text: SEASON_OVER_TEXT };
  const plan = rosterPlan(data);

  const fw = floorWeek(data);
  const floorRead = (typeof fetchFloors === 'function' && fw
    ? Promise.resolve().then(() => fetchFloors(fw))
    : Promise.resolve(null)
  ).then((f) => (f && f.size ? f : null)).catch(() => null);

  let weekTeams = new Map();
  try {
    weekTeams = await readForRecord(fetchWeeksRosters, plan.project, plan.decided);
  } catch {
    weekTeams = new Map();
  }
  const floors = await floorRead;

  const toProject = pickWeeks(weekTeams, plan.project);
  const projection = toProject.size ? buildProjection(data, toProject, floors) : null;
  if (!projection) {
    return { snap: null, week, code: 'no-projection', text: projectionGap(plan.project.length, toProject.size) };
  }
  const gap = readingGap(week, projection, data);
  if (gap) return { snap: null, week, ...gap };

  const started = startedProjections(weekTeams, plan.decided);
  // On live data "banked" is exactly "final" — the as-of week is the first open one.
  const spread = leagueSpread(data, () => true, started);
  const snap = readingFrom({
    leagueId, season, week, data, projection, strengthNote: projection.note, spread,
    floors, floorWeek: fw, weekTeams: toProject, myTeamId,
  });
  return { snap, week, code: 'ok', text: '' };
}

// ----------------------------------------------------- the connection bar's route

/** How long a failed attempt blocks another from the bar, for the same week. */
export const RETRY_MS = 10 * 60 * 1000;

let inFlight = null;

/**
 * Take this week's reading, if it is due, from whatever page is open.
 *
 * Called by js/connection.js after it has connected. It only ever runs where a
 * reading can honestly be taken:
 *
 *   - the bridge extension is present (so the data is live ESPN, never the
 *     synced cloud copy and never demo);
 *   - the league is a real one;
 *   - this week has no reading yet — FIRST WRITE WINS, exactly as on the
 *     Schedule page, and the committed archive is consulted before deciding,
 *     so a new browser does not overwrite the week the repo already holds
 *     with a later reading.
 *
 * Every failure is silent to the page and recorded with
 * `snapshots.saveAttempt`, which is what the Schedule page's status line and
 * the bar's chip read.
 *
 * @returns {Promise<{code:string, week?:number, recorded?:boolean, text?:string}>}
 */
export function captureIfDue(opts) {
  if (inFlight) return inFlight;
  inFlight = runCapture(opts).finally(() => { inFlight = null; });
  return inFlight;
}

async function runCapture({
  leagueId, season, bridgePresent, teamId = null,
  fetchSchedule, fetchWeeksRosters, fetchFloors = null, cloudSource = null,
  fetchRemote = snapshots.fetchRemote, now = () => Date.now(),
}) {
  const id = String(leagueId ?? '');
  if (!bridgePresent) return { code: 'no-bridge' };
  if (!/^\d+$/.test(id)) return { code: 'no-league' };
  if (typeof fetchSchedule !== 'function' || typeof fetchWeeksRosters !== 'function') {
    return { code: 'no-fetchers' };
  }

  const record = (rec) => {
    const full = { at: now(), source: 'bar', ...rec };
    snapshots.saveAttempt(id, season, full);
    return full;
  };

  try {
    // Belt and braces: with the bridge present js/season.js never serves the
    // cloud, but a reading from a synced copy is the one thing this must never
    // take, so it asks rather than assumes.
    if (typeof cloudSource === 'function') {
      let down = null;
      try { down = await cloudSource(); } catch { down = null; }
      if (down) {
        return record({ ok: false, week: null, code: 'cloud', text: CLOUD_TEXT });
      }
    }

    let raw;
    try {
      raw = await fetchSchedule();
    } catch (err) {
      return record({
        ok: false, week: null, code: 'schedule-failed',
        text: `ESPN refused the schedule (${(err && err.message) || 'no reason given'}).`,
      });
    }
    const data = normalizeSchedule(raw, { isDemo: false });
    if (!data.games.length) {
      return record({ ok: false, week: null, code: 'no-schedule', text: 'ESPN returned no matchups for this season.' });
    }

    const week = liveAsOf(data);
    // Every week decided, bracket included: no week is due, so nothing is
    // attempted and nothing is noted — this is not a failure to record one.
    if (seasonOver(data)) return { code: 'season-over', week: null };
    if (snapshots.get(id, season, week)) {
      // Held already — but perhaps from before the projection history existed.
      await lateHistory({ id, season, week, data, fetchWeeksRosters, now });
      return { code: 'recorded', week, recorded: true };
    }

    const last = snapshots.lastAttempt(id, season);
    if (last && !last.ok && last.week === week && now() - last.at < RETRY_MS) {
      return { code: last.code, week, text: last.text, throttled: true };
    }

    // The committed archive first: a week the repo already holds is recorded,
    // and taking a later reading here would replace it the next time this
    // browser's archive is exported.
    try { await fetchRemote(id, season); } catch { /* silent, as everywhere */ }
    if (snapshots.get(id, season, week)) return { code: 'recorded', week, recorded: true };

    const reading = await takeReading({
      leagueId: id, season, data, fetchWeeksRosters, fetchFloors, myTeamId: teamId,
    });
    if (!reading.snap) return record({ ok: false, week, code: reading.code, text: reading.text });

    // Re-checked after the awaits: the Schedule page may have written it
    // meanwhile, and the first write is the one kept.
    if (snapshots.get(id, season, week)) return { code: 'recorded', week, recorded: true };

    const res = snapshots.save(reading.snap);
    if (!res.ok) return record({ ok: false, week, code: 'save-failed', text: res.reason });
    record({ ok: true, week, code: 'ok', text: '' });
    return { code: 'recorded', week, recorded: true, fresh: true };
  } catch (err) {
    return record({
      ok: false, week: null, code: 'error',
      text: `Something went wrong taking the reading (${(err && err.message) || err}).`,
    });
  }
}

// --------------------------------------------------------------- saying so

export const CLOUD_TEXT =
  'this is the synced copy from your computer, and readings are only taken on your computer.';

export const SEASON_OVER_TEXT =
  'The season is over: every week has been decided, so there is no week left to record.';

/** The words for a page's own reason a reading was not taken. */
export const CONTEXT_TEXT = {
  'no-league': 'no league is connected.',
  demo: 'demo data is on. Readings are taken from your live league, on your computer.',
  cloud: CLOUD_TEXT,
  replay: 'you are replaying an archived week. Choose “Right now” to take this week’s reading.',
  'no-live': 'there is no live connection to ESPN on this page.',
  pending: 'still reading ESPN’s projections…',
};

/**
 * The one status line: was this week recorded, and if not, why not.
 *
 * @param {Object} o
 * @param {number|null} o.week     the week in question, when known
 * @param {Object|null} o.snap     the reading held for it, if any
 * @param {Object|null} o.attempt  `snapshots.lastAttempt()`
 * @param {Object|null} o.context  the page's own reason, `{code, text?}`
 * @returns {{recorded:boolean, tone:'pos'|'neg'|'dim', text:string}}
 */
export function statusLine({ week = null, snap = null, attempt = null, context = null } = {}) {
  const label = Number.isFinite(week) && week > 0 ? `Week ${week}` : 'This week';
  if (snap) {
    const when = new Date(snap.takenAt);
    const stamp = Number.isNaN(when.getTime())
      ? 'at an unknown time'
      : when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    return { recorded: true, tone: 'pos', text: `${label}: recorded ${stamp}` };
  }

  if (context && context.code === 'season-over') {
    return { recorded: false, tone: 'dim', text: SEASON_OVER_TEXT };
  }

  if (context && context.code === 'pending') {
    return { recorded: false, tone: 'dim', text: `${label}: not recorded yet — ${CONTEXT_TEXT.pending}` };
  }

  // A failure from THIS week outranks a generic page state: it is the real
  // reason, and it may have come from another page's attempt.
  const sameWeek = attempt && !attempt.ok && (week == null || attempt.week == null || attempt.week === week);
  let why = '';
  if (context && context.code && context.code !== 'ok') {
    why = context.text || CONTEXT_TEXT[context.code] || context.code;
    if (sameWeek && attempt.text && context.code !== 'cloud' && context.code !== 'demo') why = attempt.text;
  } else if (sameWeek) {
    why = attempt.text || attempt.code;
  } else {
    why = 'no reading has been attempted on this computer yet. Open this page on live data with the extension.';
  }
  return { recorded: false, tone: 'neg', text: `${label}: NOT recorded — ${why}` };
}
