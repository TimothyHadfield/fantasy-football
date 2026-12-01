// The playoff race: pick who wins the regular-season games left, and what one
// team's game this week is worth (docs/december-wave-plan.md, B).
//
// Tim: "What you need this week ('Win = 91% playoffs, lose = 64%', the other
// matchup that matters most; pick winners of remaining games and watch odds and
// bracket change)."
//
// Pure functions only: no DOM, no fetching. js/schedule-page.js draws them.
//
// NO SECOND CALCULATION. The run is js/bracket.js's `runBracket` (the Schedule
// simulation, keeping its record), a picked game is js/forecast.js's `forced`,
// and everything about this week is read off `rootGuide`. One run on one seed,
// so the figures are the Simulate season panel's own at 10,000 seasons, and the
// gap between a run with picks and the run without is the picks.

import { runBracket, rootGuide, expectedSeeds, MIN_SEASONS } from './bracket.js';
import { winProbabilityLive } from './forecast.js';
import { canForce } from './must-win.js';

/** Seasons a run, whatever the Simulate season panel is set to. */
export const RACE_RUNS = 10000;

/** Playoff chances at or past these, win or lose, say nothing: Title % instead. */
export const SAFE = 0.98;
export const DEAD = 0.02;

/** What names one game: a pair can meet twice, in different weeks. */
export const gameKey = (g) => `${g.week}:${g.homeId}:${g.awayId}`;

/**
 * The games still to play, as two-way picks, by week.
 *
 * `locked`: a game under way, or one with a projection missing. It takes no
 * pick, and a pick made before it started no longer counts.
 *
 * @param {Object} inputs `capture.simulationInputs()`
 * @param {Object} [picks] `gameKey -> 'home' | 'away'`
 * @param {Set}    [live] keys of games under way that the inputs cannot tell
 */
export function raceGames(inputs, picks = {}, live = new Set()) {
  return ((inputs && inputs.games) || [])
    .map((g) => {
      const key = gameKey(g);
      const underWay = g.homeLeft !== undefined || g.awayLeft !== undefined || live.has(key);
      const known = Number.isFinite(g.homeProj) && Number.isFinite(g.awayProj);
      const locked = underWay || !canForce(g, g.homeId);
      return {
        key, week: g.week, homeId: g.homeId, awayId: g.awayId, underWay, locked,
        pHome: known ? winProbabilityLive(g.homeProj, g.awayProj, inputs.sigma, g.homeLeft, g.awayLeft) : null,
        pick: locked ? null : (picks[key] === 'home' || picks[key] === 'away') ? picks[key] : null,
      };
    })
    .sort((a, b) => a.week - b.week);
}

/** The picks that still stand: those of games that can still be picked. */
export function livePicks(games) {
  return Object.fromEntries(games.filter((g) => g.pick).map((g) => [g.key, g.pick]));
}

/** One tap: that side wins; the same side again clears it. A locked game ignores it. */
export function togglePick(games, key, side) {
  const next = livePicks(games);
  const game = games.find((g) => g.key === key);
  if (!game || game.locked) return next;
  if (next[key] === side) delete next[key];
  else next[key] = side;
  return next;
}

/** The season simulation with the picked games forced. No picks = untouched inputs. */
export function raceRun(inputs, games, { runs = RACE_RUNS, seed = 1 } = {}) {
  if (!inputs) return null;
  const picks = livePicks(games || []);
  if (!Object.keys(picks).length) return runBracket(inputs, { runs, seed });
  return runBracket({
    ...inputs,
    games: inputs.games.map((g) => {
      const side = picks[gameKey(g)];
      return side ? { ...g, forced: side } : g;
    }),
  }, { runs, seed });
}

const pct = (p) => Math.round(p * 100);

/**
 * Every team's chances with the picks, and the change from none.
 * `points` is the two printed ends subtracted: whole per cents, rounded first.
 * Rows are in the NO-PICK run's seed order, so a pick never moves a row.
 */
export function raceOdds(base, picked = base) {
  const before = expectedSeeds(base);
  const after = expectedSeeds(picked);
  if (!before || !after) return null;
  const rowIn = (sim, id) => sim.teams.find((t) => t.teamId === id);
  const figure = (was, now) => ({ was, now, points: pct(now) - pct(was) });
  return before.map((s) => {
    const b = rowIn(base, s.teamId);
    const p = rowIn(picked, s.teamId);
    return {
      teamId: s.teamId,
      seed: { was: s.seed, now: after.find((x) => x.teamId === s.teamId).seed },
      playoffs: figure(b.pPlayoffs, p.pPlayoffs),
      bye: figure(b.pBye, p.pBye),
      title: figure(b.pTitle, p.pTitle),
    };
  });
}

/**
 * One team's week: its chance if it wins and if it loses, and the one other
 * game that week that moves it most. All of it is `rootGuide`'s.
 *
 * Playoff chance; Title chance when the playoff one is past 98% or under 2%
 * whichever way the game goes. A side seen in fewer than MIN_SEASONS seasons
 * has no figure (null). The other game is null unless it clears the noise.
 *
 * @param {Object} sim the run with NO picks
 * @param {number} week the week being played or next to play
 */
export function weekOf(sim, teamId, week) {
  const guide = rootGuide(sim, teamId);
  if (!guide) return null;
  const rows = guide.rows.filter((r) => r.week === week);
  const own = rows.find((r) => r.own) || null;
  const end = (side) => (side.seasons >= MIN_SEASONS ? side : null);
  const won = own ? end(own[own.mine]) : null;
  const lost = own ? end(own[own.mine === 'home' ? 'away' : 'home']) : null;
  const ends = [won, lost].filter(Boolean).map((s) => s.playoffs);
  if (!ends.length) ends.push(guide.overall.playoffs);
  const metric = ends.every((p) => p >= SAFE) || ends.every((p) => p <= DEAD) ? 'title' : 'playoffs';

  const other = rows
    .filter((r) => !r.own && r[metric].matters)
    .sort((a, b) => Math.abs(b[metric].diff) - Math.abs(a[metric].diff))[0] || null;
  let root = null;
  if (other) {
    // The better side for the chance shown here. (`row.root` goes by title
    // first, so on the odd game it can be the other one.)
    const side = other.home[metric] >= other.away[metric] ? 'home' : 'away';
    const rest = side === 'home' ? 'away' : 'home';
    root = {
      forId: other[`${side}Id`],
      overId: other[`${rest}Id`],
      up: other[side],
      down: other[rest],
      points: Math.abs(other[metric].points),
    };
  }
  return {
    week,
    metric,
    overall: guide.overall[metric],
    oppId: own ? (own.mine === 'home' ? own.awayId : own.homeId) : null,
    win: won,
    lose: lost,
    root,
    runs: guide.runs,
  };
}
