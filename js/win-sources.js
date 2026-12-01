// WHERE WINS COME FROM (docs/december-wave-plan.md, phase E). Pure.
//
// Tim, 2026-11-30: "build all the improvements you genuenily think should be
// built." A team's wins above average, split three ways. Each finished week, for
// the teams that played that week:
//
//   W  its real result: 1, 0.5 for a tie, 0
//   X  its all-play result on the real scores: the share of the other teams it
//      beat, a tie as half
//   Y  the same all-play with EVERY team starting its best lineup by that
//      week's projections, scored on the points those men really scored
//
//   Schedule = W - X                          who it happened to play
//   Lineup   = (X - Y), less the league mean  who it chose to start
//   Players  = Y, less the league mean        the men it had
//   Total    = W, less the league mean
//
// WHY THE THREE ADD UP. Every pair of teams shares exactly one all-play win, so
// the week's mean of X and of Y is one half. Every game shares one win between
// two teams that both played, so the mean of W is one half too. The means match,
// and W - 1/2 = (W - X) + (X - Y) + (Y - 1/2). None of the four is formed as
// what the others leave: each is summed on its own and tests/test-win-sources.mjs
// checks them against each other. It holds ONLY while all three are taken over
// the same teams, which is why a team with no game that week (an odd league) is
// in nobody's all-play, and why a week that cannot be read for one team is left
// out for all of them. "Average" is therefore half of the games a team played.
//
// The best lineup is the Decisions page's "Reasonable" (js/decisions.js
// `bestLineup`): the projections' pick, the IR slot out, and the real lineup
// kept whenever it was projected just as high. Hindsight's best is mostly luck.

import { optimalLineup, slotsFromCounts } from './forecast.js';
import { slotCountsFromLineups } from './projection.js';

const IR_SLOT = 21;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v) => (isNum(v) ? v : 0);
const round1 = (v) => Math.round(v * 10) / 10;
const sum = (xs) => xs.reduce((a, v) => a + v, 0);
// Sums of scores: a difference in the ninth decimal is not a win.
const SAME = 1e-6;

const men = (t) => (t ? t.players || [...(t.starters || []), ...(t.bench || [])] : []);

/** teamId -> score in; teamId -> the share of the others beaten out. */
export function allPlay(scores) {
  const list = [...scores];
  return new Map(list.map(([id, mine]) => {
    const got = sum(list.filter(([other]) => other !== id)
      .map(([, theirs]) => (Math.abs(mine - theirs) < SAME ? 0.5 : mine > theirs ? 1 : 0)));
    return [id, list.length > 1 ? got / (list.length - 1) : 0.5];
  }));
}

/** Points the best lineup by projection really scored, minus the real lineup's. */
export function lineupChange(players, slots) {
  const starters = players.filter((p) => p.started && p.lineupSlotId !== IR_SLOT);
  const bench = players.filter((p) => !p.started && p.lineupSlotId !== IR_SLOT);
  const total = (list, key) => sum(list.map((p) => num(p[key])));
  // Real starters first: the solver's sort is stable, so an equal man stays.
  const best = optimalLineup(
    [...starters, ...bench].map((p) => ({ ref: p, position: p.position, projected: num(p.projected) })), slots,
  ).starters.map((s) => s.ref);
  return total(best, 'projected') > total(starters, 'projected') + 1e-9
    ? total(best, 'actual') - total(starters, 'actual')
    : 0;
}

/** Were this team's lineup, projections and points all read for the week? */
function read(players) {
  const s = players.filter((p) => p.started);
  return s.length > 0 && s.some((p) => num(p.projected) > 0) &&
    // Projected to score and no score at all: read while the week was going on.
    !s.some((p) => num(p.projected) > 0 && !isNum(p.actual));
}

/** Each value less the mean of them all. */
function lessMean(map) {
  const mean = sum([...map.values()]) / map.size;
  return new Map([...map].map(([id, v]) => [id, v - mean]));
}

/**
 * @param {Object} o
 * @param {Array} o.teams `computeLeagueStats(...).teams`: `{id, name, weekly: [{week, actual, won, tied}]}`,
 *   regular-season games only
 * @param {Map<number, Array>} o.weekTeams week -> that week's rosters
 * @param {number[]} o.weeks the finished weeks
 * @returns {{weeks:number[], left:number[], rows:Array}|null} `left`: finished
 *   weeks not counted. A row: `{id, name, games, wins, real, best, average}` (W,
 *   X, Y and half the games) and `{players, lineup, schedule, total}`.
 */
export function winSources({ teams, weekTeams, weeks }) {
  if (!teams || !teams.length) return null;
  const held = weekTeams || new Map();
  const counts = slotCountsFromLineups([...held.values()].flat().map((t) => ({ ...t, players: men(t) })));
  const slots = counts ? slotsFromCounts(counts) : [];
  const rows = new Map(teams.map((t) => [t.id, {
    id: t.id, name: t.name, games: 0, wins: 0, real: 0, best: 0, average: 0,
    players: 0, lineup: 0, schedule: 0, total: 0,
  }]));
  const used = [];
  const left = [];

  for (const week of [...new Set(weeks || [])].sort((a, b) => a - b)) {
    const games = teams.flatMap((t) => t.weekly.filter((r) => r.week === week).map((r) => ({ id: t.id, r })));
    if (!games.length) continue;
    const byId = new Map((held.get(week) || []).map((t) => [t.id, men(t)]));
    // Two games in one week is a schedule all-play cannot stand beside.
    const single = new Set(games.map((g) => g.id)).size === games.length;
    if (!single || !games.every(({ id, r }) => isNum(r.actual) && byId.has(id) && read(byId.get(id)))) {
      left.push(week);
      continue;
    }
    used.push(week);

    const result = new Map(games.map(({ id, r }) => [id, r.tied ? 0.5 : r.won ? 1 : 0]));
    const real = allPlay(new Map(games.map(({ id, r }) => [id, r.actual])));
    const best = allPlay(new Map(games.map(({ id, r }) => [id, r.actual + lineupChange(byId.get(id), slots)])));

    const total = lessMean(result);
    const players = lessMean(best);
    const lineup = lessMean(new Map([...real].map(([id, v]) => [id, v - best.get(id)])));
    for (const { id } of games) {
      const row = rows.get(id);
      row.games += 1;
      row.wins += result.get(id);
      row.real += real.get(id);
      row.best += best.get(id);
      row.average += 0.5;
      row.players += players.get(id);
      row.lineup += lineup.get(id);
      row.schedule += result.get(id) - real.get(id);
      row.total += total.get(id);
    }
  }
  return { weeks: used, left, rows: [...rows.values()] };
}

/**
 * A row as it is PRINTED: the four ends rounded to the tenth first, then
 * subtracted, so each figure is its two printed ends and the three add up to the
 * total to the tenth (wins and half the games are exact there already).
 */
export function printedRow(row) {
  const real = round1(row.real);
  const best = round1(row.best);
  return {
    wins: row.wins,
    average: row.average,
    real,
    best,
    players: round1(best - row.average),
    lineup: round1(real - best),
    schedule: round1(row.wins - real),
    total: round1(row.wins - row.average),
  };
}
