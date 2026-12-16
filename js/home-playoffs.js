// ---------------------------------------------------------------------------
// Home, in the playoff weeks: your game, your chance, who to root for.
//
// Tim, 2026-12-15: "the regular season ended so we could do some stuff with
// that." Once every regular-season game is final and a playoff week is still
// to be decided, Home leads with this box; the rest of the page sits under it.
//
// NOTHING HERE IS A NEW FIGURE. Every number is the Playoffs page's own:
//
//   - the read is js/playoffs-page.js `loadLive`, call for call (the same
//     weeks, the same floor week, the same builder);
//   - the run is `bracket.runBracket` with that page's run count and seed, so
//     a chance here is the Bracket box's chance digit for digit;
//   - "Win" is `bracket.matchChance`, "Final" and "Title" are `bracket.reachOf`
//     (the bracket's "Gets here"), Proj is the projection the Teams table
//     prints for that week;
//   - "Root for" is the Bracket box's own tap, made for you: each team of
//     another game moved on in turn, your Title chance read off each run, and
//     the gap held to the same noise rule as the Playoffs page's Who to root
//     for (`bracket.noise`, `bracket.NOISE_Z`).
//
// The games drawn are ESPN's real ones for the week (`data.playoffGames`, the
// championship bracket). Where ESPN lists none yet, the bracket the simulation
// seeds is drawn instead. Where ESPN's pairs differ from that seeding (a
// tie-break the simulation does not model), only the game and its win chance
// are shown: the rounds after it would be for a different bracket.
//
// `playoffLead` and `leadHtml` are pure (tests/home-playoffs-check.mjs);
// `readPlayoffs` does the reading.
// ---------------------------------------------------------------------------

import * as capture from './capture.js';
import * as bracket from './bracket.js';
import * as mv from './mini-viz.js';

// js/playoffs-page.js SIM_RUNS and SIM_SEED. A suite holds the two files equal.
export const SIM_RUNS = 10000;
export const SIM_SEED = 20260901;

const TITLE_TIER = 'WINNERS_BRACKET';

const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** The regular season is over and a playoff week is still to be decided. */
export function inPlayoffWeeks(data) {
  if (!data || data.isDemo || !data.weeks || !data.weeks.length) return false;
  return !capture.openWeeks(data).length && capture.playoffWeeksLeft(data).length > 0;
}

/** The round's name, as the Bracket box heads its columns. */
export function roundName(round, rounds) {
  if (round === rounds - 1) return 'Final';
  if (round === rounds - 2) return 'Semi-finals';
  return `Round ${round + 1}`;
}

/**
 * Everything the Playoffs page reads before it simulates, read the same way.
 *
 * @param {Object} o
 * @param {Object} o.schedule `season.fetchSchedule()`, as Home already holds it
 * @param {Object} o.season   js/season.js (or a suite's stub)
 * @param {boolean} [o.synced] the phone's synced copy: ask ESPN for nothing more
 * @returns {Promise<{data, inputs, proj}|null>} null outside the playoff weeks
 *          or without a usable projection
 */
export async function readPlayoffs({ schedule, season, synced = false }) {
  const data = capture.normalizeSchedule(schedule, { isDemo: false });
  if (!inPlayoffWeeks(data)) return null;

  const plan = capture.rosterPlan(data);
  const floorWeek = capture.floorWeek(data);
  const floorRead = (typeof season.fetchFloors === 'function' && floorWeek
    ? season.fetchFloors(floorWeek) : Promise.resolve(null))
    .then((f) => (f && f.size ? f : null)).catch(() => null);
  let weekTeams = new Map();
  try {
    weekTeams = (await season.fetchWeeksRosters(plan.asking)) || new Map();
  } catch { weekTeams = new Map(); }
  const floors = await floorRead;

  const toProject = capture.pickWeeks(weekTeams, plan.project);
  const started = capture.startedProjections(weekTeams, plan.decided);
  const built = toProject.size ? capture.buildProjection(data, toProject, floors) : null;
  if (!built) return null;

  let live = null;
  if (!synced && typeof season.fetchProGames === 'function') {
    let proGames = null;
    try { proGames = await season.fetchProGames(); } catch { proGames = null; }
    if (proGames && Object.keys(proGames).length) {
      const week = capture.openWeeks(data)[0];
      live = capture.liveWeek({
        data, weekTeams: toProject, slots: built.slots, floors, proGames,
        asOf: typeof season.weekReadAt === 'function' ? season.weekReadAt(week) : null,
      });
    }
  }

  const isRemaining = (g) => capture.gameState(g) !== 'final';
  const spread = capture.leagueSpread(data, (g) => !isRemaining(g), started);
  const inputs = capture.simulationInputs({
    data, isRemaining, proj: built.proj, sigma: spread.sigma, live,
  });
  if (!inputs || !inputs.playoff) return null;
  return { data, inputs, proj: built.proj };
}

/**
 * The box's model.
 *
 * @param {Object} o
 * @param {Object} o.data   `capture.normalizeSchedule()`
 * @param {Object} o.inputs `capture.simulationInputs()`
 * @param {Map}    o.proj   week -> teamId -> projected points
 * @param {*}      o.teamId the reader's team, or null
 * @returns {Object|null} null when there is no round left to play
 *   { round, rounds, name, week, me, mine, others, byes, title, final,
 *     root, agrees, runs }
 *   `me`: 'none' (no team picked) | 'playing' | 'won' | 'lost' | 'bye' | 'out'
 *   a game: { a, b, final, winnerId, tier } with sides
 *           { id, name, seed, proj, win, score }
 *   `root`: [{ a, b, rootId, otherId, points, matters }] — the other games of
 *           the round, and which result lifts the reader's Title chance
 */
export function playoffLead({ data, inputs, proj = null, teamId = null, runs = SIM_RUNS, seed = SIM_SEED }) {
  if (!data || !inputs || !inputs.playoff) return null;
  const weeks = inputs.playoff.weeks || [];
  const found = bracket.locksFrom(data.playoffGames, weeks);
  const locks = found.results.length ? found : null;
  const sim = bracket.runBracket(inputs, { runs, seed, locks });
  const view = bracket.bracketView(sim, {}, locks);
  if (!sim || !view) return null;

  const rounds = view.rounds.length;
  const round = view.rounds.findIndex((r) => !r.decided);
  if (round < 0) return null;
  const drawn = view.rounds[round];
  const week = drawn.week;

  const names = new Map((data.teams || []).map((t) => [t.id, t.name]));
  const seedOf = new Map(view.seeds.map((s) => [s.teamId, s.seed]));
  const projOf = (id) => {
    const v = proj && proj.get(week) ? proj.get(week).get(id) : null;
    return isNum(v) && v > 0 ? v : null;
  };
  const side = (id, win, score = null) => ({
    id, name: names.get(id) || `Team ${id}`, seed: seedOf.get(id) ?? null,
    proj: projOf(id), win, score,
  });
  const game = (aId, bId, real = null) => {
    const p = bracket.matchChance(sim, round, aId, bId);
    const done = Boolean(real && real.played === true && (real.winner === 'home' || real.winner === 'away'));
    return {
      a: side(aId, p, real ? real.homeScore : null),
      b: side(bId, p === null ? null : 1 - p, real ? real.awayScore : null),
      final: done,
      winnerId: done ? (real.winner === 'home' ? real.homeId : real.awayId) : null,
      tier: real ? real.tier : TITLE_TIER,
    };
  };

  // ESPN's real games this week; the title bracket's first.
  const real = (data.playoffGames || []).filter((g) =>
    g && g.week === week && g.homeId != null && g.awayId != null);
  const realTitle = real.filter((g) => g.tier === TITLE_TIER);
  const drawnGames = drawn.matches.filter((m) => !m.bye && m.a && m.b);
  const samePair = (g, m) =>
    (g.homeId === m.a.teamId && g.awayId === m.b.teamId) ||
    (g.homeId === m.b.teamId && g.awayId === m.a.teamId);
  // Does ESPN's bracket this week match the one the simulation seeds?
  const agrees = !realTitle.length ||
    (realTitle.length === drawnGames.length && realTitle.every((g) => drawnGames.some((m) => samePair(g, m))));

  const games = realTitle.length
    ? realTitle.map((g) => game(g.homeId, g.awayId, g))
    : drawnGames.map((m) => game(m.a.teamId, m.b.teamId));
  const byes = agrees
    ? drawn.matches.filter((m) => m.bye).map((m) => side(m.winner, null))
    : [];

  const has = (g, id) => g.a.id === id || g.b.id === id;
  let mine = teamId == null ? null : games.find((g) => has(g, teamId)) || null;
  let me = 'none';
  if (teamId != null) {
    if (mine) me = !mine.final ? 'playing' : mine.winnerId === teamId ? 'won' : 'lost';
    else if (byes.some((s) => s.id === teamId)) me = 'bye';
    else {
      me = 'out';
      // Out of the title bracket: their own game this week, where ESPN has one.
      const own = real.find((g) => g.tier !== TITLE_TIER && (g.homeId === teamId || g.awayId === teamId));
      if (own) mine = game(own.homeId, own.awayId, own);
    }
  }
  // The reader's own side first.
  if (mine && mine.b.id === teamId) mine = { ...mine, a: mine.b, b: mine.a };
  const others = games.filter((g) => !mine || (g.a.id !== mine.a.id && g.a.id !== mine.b.id));

  // "Gets here" for the rounds ahead: the same run's, so only when ESPN's
  // bracket is the one that run seeds.
  const alive = me === 'playing' || me === 'won' || me === 'bye';
  const reach = agrees && alive ? (bracket.reachOf(sim) || new Map()).get(teamId) || null : null;
  const title = reach ? reach[reach.length - 1] : null;
  const final = reach && round < rounds - 1 ? reach[rounds - 1] : null;

  // Who to root for: the Bracket box's tap, made both ways for each other game.
  const root = [];
  if (reach && title > 0) {
    for (const g of others) {
      if (g.final) continue;
      const titleIf = (winId, loseId) => {
        const run = bracket.runBracket(inputs, {
          runs, seed, locks,
          picks: [{ round, teamId: winId, win: true }, { round, teamId: loseId, win: false }],
        });
        const r = run ? (bracket.reachOf(run) || new Map()).get(teamId) : null;
        return r ? r[r.length - 1] : null;
      };
      const pa = titleIf(g.a.id, g.b.id);
      const pb = titleIf(g.b.id, g.a.id);
      if (!isNum(pa) || !isNum(pb)) continue;
      const { se } = bracket.noise(pa, runs, pb, runs);
      const first = pa >= pb;
      const points = Math.round(Math.max(pa, pb) * 100) - Math.round(Math.min(pa, pb) * 100);
      root.push({
        a: g.a, b: g.b,
        rootId: first ? g.a.id : g.b.id,
        otherId: first ? g.b.id : g.a.id,
        titleIfRoot: Math.max(pa, pb), titleIfOther: Math.min(pa, pb),
        points,
        matters: points !== 0 && Math.abs(pa - pb) > bracket.NOISE_Z * se,
      });
    }
  }

  return {
    round, rounds, name: roundName(round, rounds), week,
    me, mine, others, byes, title, final, root, agrees, runs,
    sigma: sim.sigma,
  };
}

// ---------------------------------------------------------------------- draw

/** A chance in whole per cent, never a flat 0% or 100% short of certain. */
export function pctText(p) {
  if (!isNum(p)) return '—';
  if (p > 0 && p < 0.005) return '&lt;1%';
  if (p < 1 && p > 0.995) return '&gt;99%';
  return `${Math.round(p * 100)}%`;
}

const projText = (v) => (isNum(v) ? v.toFixed(1) : '—');
const scoreText = (v) => (isNum(v) ? v.toFixed(1) : '—');

function sideRow(s, g, teamId) {
  const cls = ['side'];
  if (g.final) cls.push(g.winnerId === s.id ? 'win' : 'lose');
  else if (isNum(s.win) && s.win > 0.5) cls.push('fav');
  const you = teamId != null && s.id === teamId ? ' <span class="muted">(you)</span>' : '';
  const seed = s.seed != null && g.tier === TITLE_TIER ? `<span class="trec">${s.seed}</span>` : '';
  return `<div class="${cls.join(' ')}" data-team="${esc(s.id)}">` +
    `<span class="twho">${seed}<span class="tname">${esc(s.name)}${you}</span></span>` +
    `<span class="tproj">${projText(s.proj)}</span>` +
    `<span class="tscore">${g.final ? scoreText(s.score) : pctText(s.win)}</span></div>`;
}

function gameHtml(g, teamId, { mine = false } = {}) {
  const bar = !g.final && isNum(g.a.win) ? mv.splitBarHtml(g.a.win, g.b.win) : '';
  return `<div class="game${g.final ? '' : ' upcoming'}${mine ? ' mine' : ''}" data-po-game>` +
    sideRow(g.a, g, teamId) + sideRow(g.b, g, teamId) + bar + '</div>';
}

/** The words of the lede: one short line saying where the reader stands. */
export function ledeText(m) {
  const opp = m.mine ? m.mine.b.name : '';
  if (m.me === 'none') return 'Pick your team in the strip above to see your game.';
  if (m.me === 'playing') return `You play ${opp}.`;
  if (m.me === 'won') return `You beat ${opp}.`;
  if (m.me === 'lost') return `You lost to ${opp}.`;
  if (m.me === 'bye') return 'You have a bye this week.';
  return m.mine ? `You are out of the title bracket. You play ${opp}.` : 'You are out of the title bracket.';
}

/**
 * The box's markup: { title, lede, body, note }.
 * `body` is the reader's game, three tiles, who to root for and the round's
 * other games; `note` goes behind "How this works".
 */
export function leadHtml(m, { teamId = null } = {}) {
  const title = `${esc(m.name)} <span class="muted">· week ${esc(m.week)}</span>`;
  const head = (third) =>
    `<div class="po-head"><span>Team</span><span>Proj · ${third}</span></div>`;
  const parts = [];

  if (m.mine) {
    parts.push(`<div class="po-mine">${head(m.mine.final ? 'Pts' : 'Win')}${gameHtml(m.mine, teamId, { mine: true })}</div>`);
  }

  const tiles = [];
  if (m.me === 'playing' && m.mine.tier === TITLE_TIER) tiles.push(['Win this week', pctText(m.mine.a.win)]);
  if (isNum(m.final)) tiles.push(['Reach the final', pctText(m.final)]);
  if (isNum(m.title)) tiles.push(['Win the title', pctText(m.title)]);
  if (tiles.length) {
    parts.push('<div class="tiles" id="playoffTiles">' + tiles.map(([k, v]) =>
      `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('') + '</div>');
  }

  if (m.root.length) {
    parts.push('<div class="po-root" id="playoffRoot">' + m.root.map((r) => {
      const nameOf = (id) => esc((r.a.id === id ? r.a : r.b).name);
      return r.matters
        ? `<div class="gswap" data-root="${esc(r.rootId)}">Root for <strong>${nameOf(r.rootId)}</strong> over ${nameOf(r.otherId)}: ` +
          `<span class="pos">title +${r.points}%</span></div>`
        : `<div class="gswap" data-root="">${nameOf(r.a.id)} v ${nameOf(r.b.id)}: doesn’t matter to your title chance</div>`;
    }).join('') + '</div>');
  }

  if (m.others.length) {
    const anyOpen = m.others.some((g) => !g.final);
    parts.push(`<div class="po-others">${m.mine ? '' : head(anyOpen ? 'Win' : 'Pts')}` +
      `<div class="games">${m.others.map((g) => gameHtml(g, teamId)).join('')}</div></div>`);
  }
  if (m.byes.length) {
    parts.push(`<p class="key-line" id="playoffByes">Bye: ${m.byes.map((s) => `${s.seed != null ? `${s.seed} ` : ''}${esc(s.name)}`).join(' · ')}</p>`);
  }
  parts.push('<p class="key-line"><a href="playoffs.html">Full bracket</a></p>');

  const count = Number(m.runs).toLocaleString('en-US');
  const note = [
    'Every figure is the Playoffs page’s own (our model, not ESPN’s). <strong>Proj</strong> is each team’s projected points ' +
    'that week on ESPN’s projections with the best legal lineup filled; <strong>Win</strong> is the chance of beating the team shown, ' +
    'from the two projections and the league’s scoring spread.',
    `<strong>Reach the final</strong> and <strong>Win the title</strong> are how often your team got there in the same ${count} simulated brackets ` +
    'the Bracket box draws (its “Gets here”).',
    '<strong>Root for</strong> is that box’s own tap, made for you: each team of another game is moved on in turn and your title chance is read off each run. ' +
    'A gap inside the simulation’s noise, or one that prints as 0, reads “doesn’t matter”.',
    m.agrees ? '' : 'ESPN’s bracket this week is not the one the simulation seeds (a tie-break it does not model), so only the game and its win chance are shown.',
  ].filter(Boolean).join(' ');

  return { title, lede: ledeText(m), body: parts.join(''), note };
}
