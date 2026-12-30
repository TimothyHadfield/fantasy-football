// The playoff bracket, picks, and one team's guide (docs/playoff-bracket-plan.md).
//
// Tim, 2026-11-29: "in the playoffs section, show the expected playoff bracket
// based on current predictions and allow the user to select specific teams on
// if they move on or not. Also allow the user to select a specific team and
// have it tell that user what position in the bracket gives them the best
// overall chance, and which matchups they should be rooting for in the final 2
// weeks of the regular season, so that their position in the bracket is
// easiest."
//
// Pure functions only: no DOM, no fetching. js/playoffs-bracket.js draws them.
//
// NOTHING HERE SIMULATES. Every figure is read off ONE run of js/forecast.js's
// `simulateSeason` — the run the Playoffs page already makes for Playoffs % and
// Bye %, asked to keep what each simulated season came to (`record: true`):
// every team's table place, the champion, and who won each regular-season
// game. So a seed chance here adds up to Playoffs %, and a title chance here is
// Title %, by counting the same seasons rather than by a second model.
//
//   runBracket   that run, with any picks (and real playoff results) fixed
//   bracketView  the bracket as drawn: seeds, games, who is shown going on
//   seedGuide    one team: how often each seed, and its title chance from there
//   rootGuide    one team: each game left, and which result is better for them

import { simulateSeason, winProbability, seatReal } from './forecast.js';

/**
 * The fewest simulated seasons a figure may be counted from and still be
 * leaned on. A side of a game seen in fewer says nothing about that game.
 * Below this many simulated seasons a seed is shown but never marked best: a
 * title chance counted from fewer is off by ten points or more too often. (At
 * 100 the sample league marked a seed worth 11% best while the two bye seeds
 * read 29% and 24% from 34 and 95 seasons.)
 */
export const MIN_SEASONS = 30;

/**
 * How many sampling errors a difference must clear to count. At 2.5 about one
 * figure in eighty clears it by luck alone, so a table of thirty figures (ten
 * games, three chances) shows a false edge less than half the time.
 */
export const NOISE_Z = 2.5;

// ------------------------------------------------------------------- the run

/** `round` -> stand-in projections for a round that is already decided. */
function withDecided(playoff, teamIds, decided) {
  if (!decided || !decided.length) return playoff.proj || null;
  const proj = new Map(playoff.proj || []);
  for (const round of decided) {
    const week = (playoff.weeks || [])[round];
    if (week == null) continue;
    const have = proj.get(week);
    const full = have && teamIds.every((id) => Number.isFinite(have.get(id)) && have.get(id) > 0);
    // Every game of a decided round is fixed by its real result, so what the
    // round is "played with" is never used; it only has to be there, because
    // the simulation builds no bracket around a round it cannot play.
    if (!full) proj.set(week, new Map(teamIds.map((id) => [id, 1])));
  }
  return proj;
}

/**
 * The season simulation, keeping its record, with playoff results fixed.
 *
 * With no picks and no locks this IS the page's own run: the same function,
 * inputs, run count and seed, so every figure is the same digit for digit.
 *
 * @param {Object} inputs `capture.simulationInputs()`
 * @param {Object} [o]
 * @param {number} [o.runs]
 * @param {number} [o.seed]
 * @param {Array}  [o.picks] `[{round, teamId, win}]` — `bracketView().picks`
 * @param {Object} [o.locks] `locksFrom()`: real results already final
 */
export function runBracket(inputs, { runs = 10000, seed = 1, picks = null, locks = null } = {}) {
  if (!inputs || !inputs.playoff) return null;
  const fixed = [...lockPicks(locks), ...(picks || [])];
  const playoff = {
    ...inputs.playoff,
    proj: withDecided(inputs.playoff, inputs.teamIds, locks ? locks.decided : null),
  };
  if (fixed.length) playoff.picks = fixed;
  return simulateSeason({
    teamIds: inputs.teamIds,
    banked: inputs.banked,
    games: inputs.games,
    sigma: inputs.sigma,
    runs,
    seed,
    playoff,
    record: true,
  });
}

// ------------------------------------------------------- real playoff results

/**
 * The bracket games ESPN has already decided, as results to hold fixed.
 *
 * @param {Array} playoffGames `schedule.playoffGames` (js/season.js): games
 *        after the regular season, each with ESPN's `tier`
 * @param {number[]} weeks the playoff weeks, one per round
 * @returns {{results: Array<{round, winnerId, loserId}>, decided: number[]}}
 *          `decided` = rounds with at least one real game and every one final
 */
export function locksFrom(playoffGames, weeks) {
  const results = [];
  const decided = [];
  (weeks || []).forEach((week, round) => {
    const games = (playoffGames || []).filter((g) =>
      g && g.week === week && g.tier === 'WINNERS_BRACKET' && g.homeId != null && g.awayId != null);
    let all = games.length > 0;
    for (const g of games) {
      const done = g.played === true && (g.winner === 'home' || g.winner === 'away');
      if (!done) { all = false; continue; }
      results.push({
        round,
        winnerId: g.winner === 'home' ? g.homeId : g.awayId,
        loserId: g.winner === 'home' ? g.awayId : g.homeId,
      });
    }
    if (all) decided.push(round);
  });
  return { results, decided };
}

function lockPicks(locks) {
  const out = [];
  for (const r of (locks && locks.results) || []) {
    out.push({ round: r.round, teamId: r.winnerId, win: true });
    out.push({ round: r.round, teamId: r.loserId, win: false });
  }
  return out;
}

// ------------------------------------------------------------- reach chances

/**
 * Every team's chance of reaching each round: index 0 = in the field (Playoffs
 * %), 1 = the second round, …, last = champion (Title %).
 *
 * Read off the simulation's final placing, not counted again: the teams alive
 * at the start of round r are exactly the top `size / 2^r` of that placing
 * (champion, beaten finalist, then each earlier round's losers).
 *
 * @returns {Map<*, number[]>|null}
 */
export function reachOf(sim) {
  const rec = sim && sim.record;
  if (!rec || !rec.rounds) return null;
  const size = rec.order.length;
  const out = new Map();
  for (const t of sim.teams) {
    const reach = [t.pPlayoffs];
    for (let r = 1; r <= rec.rounds; r++) {
      const top = size >> r;
      let p = 0;
      for (let i = 0; i < top; i++) p += t.places[i];
      reach.push(p);
    }
    out.set(t.teamId, reach);
  }
  return out;
}

/** The chance team `aId` beats `bId` in `round`: the game the simulation plays. */
export function matchChance(sim, round, aId, bId) {
  const rec = sim && sim.record;
  if (!rec) return null;
  const mean = rec.roundMean[round];
  const a = rec.teamIds.indexOf(aId);
  const b = rec.teamIds.indexOf(bId);
  if (!mean || a < 0 || b < 0) return null;
  return winProbability(mean[a], mean[b], sim.sigma);
}

// ------------------------------------------------------------------ the view

/**
 * The seeds as drawn: the `field` teams likeliest to make the playoffs (so the
 * bracket never shows a team the Teams table rates below one it leaves out),
 * in order of their average simulated place in the final regular-season table.
 * The teams left out follow in the same order. Level teams: the better average
 * place, the likelier playoff team, then league order.
 */
export function expectedSeeds(sim) {
  const rec = sim && sim.record;
  if (!rec || !rec.rounds) return null;
  const teams = sim.teams.map((t, i) => ({
    teamId: t.teamId,
    i,
    mean: t.tablePlaces.reduce((a, p, place) => a + p * (place + 1), 0),
    pPlayoffs: t.pPlayoffs,
  }));
  const byMean = (a, b) => (a.mean - b.mean) || (b.pPlayoffs - a.pPlayoffs) || (a.i - b.i);
  const likeliest = teams.slice().sort((a, b) => (b.pPlayoffs - a.pPlayoffs) || byMean(a, b));
  const inField = new Set(likeliest.slice(0, rec.field).map((t) => t.i));
  return teams
    .sort((a, b) => (inField.has(b.i) - inField.has(a.i)) || byMean(a, b))
    .map((t, k) => ({ teamId: t.teamId, seed: k + 1, meanPlace: t.mean, pPlayoffs: t.pPlayoffs }));
}

const keyOf = (round, index) => `${round}:${index}`;

/** One tap: that team goes on from that game; the same team again clears it. */
export function toggleChoice(choices, round, index, teamId) {
  const next = { ...(choices || {}) };
  const key = keyOf(round, index);
  if (next[key] === teamId) delete next[key];
  else next[key] = teamId;
  return next;
}

/**
 * The bracket as it is drawn.
 *
 * Seeds come from `expectedSeeds`. Each game shows the two teams drawn into it
 * with their head-to-head chance that week; the team drawn in the next round is
 * the real winner (a locked game), else the reader's pick, else the favourite.
 * "Gets here" figures are `reachOf(sim)`, so they are the simulation's — pass
 * the run made WITH the picks to see what the picks do.
 *
 * The teams drawn do not depend on the picks' run (seeds and head-to-head
 * chances are the same in both), so a caller reads `picks` off the first view,
 * runs `runBracket` with them, and draws the view of that run.
 *
 * @param {Object} sim     a `runBracket()` result
 * @param {Object} [choices] `{ 'round:index': teamId }`, from `toggleChoice`
 * @param {Object} [locks] `locksFrom()`
 * @returns {Object|null} { seeds, rounds:[{week, basis, decided, matches}],
 *          champion, choices (stale ones dropped), picks }
 */
export function bracketView(sim, choices = {}, locks = null) {
  const rec = sim && sim.record;
  const seeds = expectedSeeds(sim);
  if (!rec || !seeds) return null;
  const reach = reachOf(sim);
  const meta = sim.playoff || {};
  const seedOf = new Map(seeds.map((s) => [s.teamId, s.seed]));
  const slot = (teamId, round) => (teamId == null ? null : {
    teamId, seed: seedOf.get(teamId), reach: reach.get(teamId)[round], win: null, state: null,
  });
  const lockOf = (round, aId, bId) => ((locks && locks.results) || []).find((r) =>
    r.round === round && ((r.winnerId === aId && r.loserId === bId) || (r.winnerId === bId && r.loserId === aId))) || null;

  const kept = {};
  const picks = [];
  const rounds = [];
  // Who sits in each bracket position going into the round being built.
  let alive = rec.order.map((seedNo) => (seedNo <= rec.field ? seeds[seedNo - 1].teamId : null));

  for (let round = 0; round < rec.rounds; round++) {
    const matches = [];
    const next = [];
    // The games ESPN lists for this round, as the simulation sat them.
    if (rec.real) seatReal(alive, rec.real[round]);
    for (let i = 0; i < alive.length; i += 2) {
      const index = i >> 1;
      const aId = alive[i];
      const bId = alive[i + 1];
      const m = { index, a: slot(aId, round), b: slot(bId, round), bye: false, pick: null, locked: false, winner: null };
      if (aId == null || bId == null) {
        // One real team against padding: a bye. (Two paddings never meet.)
        m.bye = true;
        m.winner = aId ?? bId;
      } else {
        const p = matchChance(sim, round, aId, bId);
        m.a.win = p;
        m.b.win = p === null ? null : 1 - p;
        const lock = lockOf(round, aId, bId);
        const want = (choices || {})[keyOf(round, index)];
        if (lock) {
          m.locked = true;
          m.pick = lock.winnerId;
        } else if (want === aId || want === bId) {
          m.pick = want;
          kept[keyOf(round, index)] = want;
          picks.push({ round, teamId: want, win: true });
          picks.push({ round, teamId: want === aId ? bId : aId, win: false });
        }
        if (m.pick !== null) {
          m.a.state = m.pick === aId ? 'in' : 'out';
          m.b.state = m.pick === bId ? 'in' : 'out';
          m.winner = m.pick;
        } else {
          // The favourite; level, the better seed.
          m.winner = p === null || p === 0.5
            ? (seedOf.get(aId) < seedOf.get(bId) ? aId : bId)
            : (p > 0.5 ? aId : bId);
        }
      }
      matches.push(m);
      next.push(m.winner);
    }
    rounds.push({
      week: (meta.weeks || [])[round] ?? null,
      basis: (meta.roundBasis || [])[round] ?? null,
      decided: Boolean(locks && locks.decided && locks.decided.includes(round)),
      matches,
    });
    alive = next;
  }

  return {
    seeds,
    rounds,
    champion: slot(alive[0], rec.rounds),
    choices: kept,
    picks,
  };
}

// ------------------------------------------------------------- best position

/**
 * One team: for each seed, and for missing the playoffs, how many simulated
 * seasons it ended there and its title chance in just those seasons.
 *
 * `best` is the seed with the highest title chance among seeds it held in at
 * least `MIN_SEASONS` seasons (a tie goes to the better seed), or null.
 *
 * @returns {{rows: Array<{seed:number|null, seasons:number, p:number,
 *            title:number|null}>, best:number|null, overall:Object}|null}
 */
export function seedGuide(sim, teamId) {
  const rec = sim && sim.record;
  if (!rec || !rec.rounds) return null;
  const n = rec.teamIds.length;
  const t = rec.teamIds.indexOf(teamId);
  if (t < 0) return null;
  const K = rec.field;
  const seasons = new Float64Array(K + 1);
  const titles = new Float64Array(K + 1);
  for (let r = 0; r < rec.runs; r++) {
    const place = rec.place[r * n + t];
    const k = place < K ? place : K;
    seasons[k] += 1;
    if (rec.champ[r] === t) titles[k] += 1;
  }
  const rows = [];
  for (let k = 0; k <= K; k++) {
    rows.push({
      seed: k < K ? k + 1 : null,
      seasons: seasons[k],
      p: seasons[k] / rec.runs,
      title: seasons[k] ? titles[k] / seasons[k] : null,
    });
  }
  let best = null;
  for (const row of rows) {
    if (row.seed === null || row.seasons < MIN_SEASONS) continue;
    if (best === null || row.title > rows[best - 1].title) best = row.seed;
  }
  const mine = sim.teams[t];
  return {
    rows,
    best,
    overall: { title: mine.pTitle, playoffs: mine.pPlayoffs, bye: mine.pBye },
    runs: rec.runs,
  };
}

// --------------------------------------------------------- who to root for

/**
 * The sampling error of the difference between two shares counted from
 * separate sets of seasons, as a fraction: how far apart the two would land by
 * luck alone IF the result made no difference (so both are measured against
 * the share of all the seasons together — the usual two-share test).
 *
 * Not each side's own spread: a side seen in a handful of seasons often shows
 * 0% or 100%, which has no spread at all, and a game all but decided (one side
 * winning 9,990 seasons of 10,000) then read as worth the team's whole chance.
 * Seen on league 1241838, 2026-11-30: "+36%" on a game in progress.
 *
 * Fewer than `MIN_SEASONS` on either side: Infinity — nothing can be claimed.
 */
export function noise(pa, na, pb, nb) {
  if (!(na >= MIN_SEASONS) || !(nb >= MIN_SEASONS)) return { se: Infinity };
  const p = (pa * na + pb * nb) / (na + nb);
  return { se: Math.sqrt(p * (1 - p) * (1 / na + 1 / nb)) };
}

const pct = (p) => Math.round(p * 100);

/**
 * One team: every regular-season game still to play, and what each result does
 * to the team's Title / Playoffs / Bye chance.
 *
 * The simulated seasons are split by who won the game; each side's chances are
 * counted in its own seasons. So the two sides, weighted by how often each
 * won, add back up to the team's overall chance exactly.
 *
 * For each of the three chances: `side` is the better result for the team
 * (in their own game, their own side), `points` its printed ends subtracted
 * (whole per cent each, rounded first), `diff` the unrounded gap, `se` its
 * sampling error, and `matters` whether it clears `NOISE_Z` of those and
 * prints as something other than 0.
 *
 * `root` is the side to root for: the first of title, playoffs, bye that
 * matters decides it; null when none does. Order: the team's own games by
 * week, then the games that matter (title first, biggest first), then the rest
 * by week.
 */
export function rootGuide(sim, teamId) {
  const rec = sim && sim.record;
  if (!rec || !rec.rounds) return null;
  const n = rec.teamIds.length;
  const t = rec.teamIds.indexOf(teamId);
  if (t < 0) return null;
  const G = rec.games.length;
  const KEYS = ['title', 'playoffs', 'bye'];

  // Per season, once: did the team win the title / make the field / get a bye.
  const flag = new Uint8Array(rec.runs);
  for (let r = 0; r < rec.runs; r++) {
    const place = rec.place[r * n + t];
    flag[r] = (rec.champ[r] === t ? 1 : 0) | (place < rec.field ? 2 : 0) | (place < rec.byes ? 4 : 0);
  }

  const rows = [];
  for (let g = 0; g < G; g++) {
    const game = rec.games[g];
    const count = { home: [0, 0, 0, 0], away: [0, 0, 0, 0] };   // seasons, title, playoffs, bye
    for (let r = 0; r < rec.runs; r++) {
      const w = rec.homeWon[r * G + g];
      if (w > 1) continue;                                       // a tie: on neither side
      const c = w === 1 ? count.home : count.away;
      const f = flag[r];
      c[0] += 1;
      c[1] += f & 1;
      c[2] += (f >> 1) & 1;
      c[3] += (f >> 2) & 1;
    }
    const sideOf = (c) => ({
      seasons: c[0],
      title: c[0] ? c[1] / c[0] : 0,
      playoffs: c[0] ? c[2] / c[0] : 0,
      bye: c[0] ? c[3] / c[0] : 0,
    });
    const home = sideOf(count.home);
    const away = sideOf(count.away);
    const mine = game.homeId === teamId ? 'home' : game.awayId === teamId ? 'away' : null;
    const row = {
      week: game.week, homeId: game.homeId, awayId: game.awayId,
      homeProj: game.homeProj, awayProj: game.awayProj,
      own: mine !== null, mine, home, away, root: null,
    };
    for (const k of KEYS) {
      const { se } = noise(home[k], home.seasons, away[k], away.seasons);
      const side = mine || (home[k] >= away[k] ? 'home' : 'away');
      const a = side === 'home' ? home : away;
      const b = side === 'home' ? away : home;
      const points = pct(a[k]) - pct(b[k]);
      const diff = a[k] - b[k];
      row[k] = { side, points, diff, se, matters: points !== 0 && Math.abs(diff) > NOISE_Z * se };
    }
    if (mine) row.root = mine;
    else {
      const first = KEYS.find((k) => row[k].matters);
      row.root = first ? row[first].side : null;
    }
    // Every figure in the row reads the same way round: the side rooted for
    // minus the other. (Only when a later chance points the other way.)
    if (row.root) {
      for (const k of KEYS) {
        if (row[k].side === row.root) continue;
        row[k] = { ...row[k], side: row.root, points: -row[k].points, diff: -row[k].diff };
      }
    }
    rows.push(row);
  }

  const rank = (row) => (row.own ? 0 : row.root ? 1 : 2);
  const size = (row) => {
    const k = KEYS.find((key) => row[key].matters);
    return k ? [KEYS.indexOf(k), -Math.abs(row[k].diff)] : [9, 0];
  };
  rows.sort((x, y) => {
    if (rank(x) !== rank(y)) return rank(x) - rank(y);
    if (rank(x) === 1) {
      const a = size(x), b = size(y);
      if (a[0] !== b[0]) return a[0] - b[0];
      if (a[1] !== b[1]) return a[1] - b[1];
    }
    return (x.week ?? 0) - (y.week ?? 0);
  });

  const me = sim.teams[t];
  return {
    rows,
    overall: { title: me.pTitle, playoffs: me.pPlayoffs, bye: me.pBye },
    runs: rec.runs,
  };
}
