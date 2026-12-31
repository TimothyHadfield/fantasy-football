// THE DRAFT, LOOKED BACK ON: the one place its review is put together.
//
// Moved out of js/draft-page.js, word for word, on 2026-12-15 so that a second
// page can show the same figures without a second copy of the arithmetic (the
// Season review's Draft box: Tim's go for "draft grade vs the perfect draft").
// The Draft page ("Our draft") and js/season-review-page.js both call this.
//
//   assembleDraft    PURE. A draft and its weeks in, the review's `world` out:
//                    every drafted man's season week by week, his Season value,
//                    the review itself (js/draft-review.js `reviewDraft`), the
//                    board's totals, the perfect draft for a team and goal
//                    (`world.perfectFor`), the what-if's inputs, each team's
//                    real scores by week (`world.scored`).
//   perfectFigures   PURE. The perfect draft's three printed figures for a team:
//                    Drafted, Perfect, +/−.
//   demoDraftWorld   the sample league's world (no request at all)
//   liveDraftWorld   a league read directly: the reads the Draft page has always
//                    made, kept where it has always kept them (`REVIEW_KEY`)
//
// NO DOM HERE. The page hands in what it wants told (`say`), counted (`reads`)
// and done when a searched perfect draft is found (`onPerfect`).

import * as espn from './espn.js';
import * as season from './season.js';
import * as cloud from './cloud.js';
import * as capture from './capture.js';
import * as draftReview from './draft-review.js';
import { generateDemoSchedule, generateDemoWeekRosters } from './demo-rosters.js';
import { heatScale } from './heat.js';
import { byeWeekOf } from './bye-week.js';
import { valueOf, restAvg, lineOf, fillOf, seasonValue } from './value.js';
import { loadBaseline, baselineOf, scoringForSeason } from './proj-trend.js';
import { startAvg, startWeek } from './start-avg.js';

const same = (a, b) => String(a) === String(b);
const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const REVIEW_KEY = 'ff-draft-review-v1';
const GAP_FRESH_MS = 6 * 60 * 60 * 1000;
/** How many of those reads go out together. */
const GAP_TOGETHER = 3;

/** Is this page's data the phone's synced copy? */
export async function fromCloud() {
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
export function weeksOf(data) {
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
export function squadWeek(p, over) {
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
 * @param {function(function, number, string):void} [o.onPerfect] called with
 *   `(world.perfectFor, teamId, goal)` when a searched perfect draft is found
 */
export function assembleDraft({ draft, data, rosters, gapOf, byes, isDemo, ranks = null, values = null, preOf = null, onPerfect = null }) {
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
  // is `pending` on the real board, then the page's `onPerfect` draws it. No man's
  // numbers change, so the scales are the world's own; only the board and the
  // team totals are new. Made for a team and goal when first shown, then kept.
  // A snake only: an auction's picks are the order men were put up, not an
  // order anybody chose from.
  let perfectFor = null;
  let realFigure = null;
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
          if (typeof onPerfect === 'function') onPerfect(perfectFor, teamId, g);
        });
      }
      return waiting.get(key);
    };
    // (The same figure for the draft a team really made, with no perfect draft
    // looked for: what `figures.real` is. For a page that ranks every team on it.)
    realFigure = (teamId, goal = 'value') =>
      figureOf(perfectWeekly && draftReview.PERFECT_GOALS.includes(goal) ? goal : 'value', rv.rows, teamId);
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
    realFigure,
  };
}

// ------------------------------------------------------- what the pages print
//
// The few readings of a world that more than one page prints. Each was the
// Draft page's own line; it calls these now.

const round1 = (v) => (finite(v) === null ? null : Math.round(v * 10) / 10);

/** The goal on show: a draft with no weekly lineups to score has Most value only. */
export const goalFor = (world, goal) => (world && world.perfectWeekly && goal !== 'value' ? goal : 'value');

/** What a pick is set against on the opening view: Season value less expected value, or places without Value. */
export const differenceKey = (world) => (world && world.valued ? 'valueDiff' : 'diff');

/**
 * THE PERFECT DRAFT'S OWN FIGURES (Tim, 2026-11-29), as printed: what the goal
 * maximises — the picks' total value, the lowest week or the average week —
 * for the draft the team really made and for the perfect one, and the
 * difference: its two printed ends subtracted (rounded first).
 *
 * Asking for a weekly goal starts its search (`world.perfectFor`); until it
 * ends `pending` is true and `perfect` and `diff` are null.
 *
 * @returns {{goal:string, pending:boolean, real:number|null, perfect:number|null, diff:number|null}}
 */
export function perfectFigures(world, teamId, goal = 'value') {
  const p = world.perfectFor(teamId, goal);
  const real = round1(p.figures.real);
  const perfect = p.pending ? null : round1(p.figures.perfect);
  return {
    goal: p.goal, pending: p.pending === true, real, perfect,
    diff: real === null || perfect === null ? null : round1(perfect - real),
  };
}

/** The "Drafted" figure of `perfectFigures` alone, as printed, with no perfect draft looked for. */
export function draftedFigure(world, teamId, goal = 'value') {
  return world && typeof world.realFigure === 'function' ? round1(world.realFigure(teamId, goal)) : null;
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

/** How many games a sample man's season projection is spread over (he has no preseason file). */
const SAMPLE_GAMES = 17;

/** The sample league never drafted, so its draft is made up from its week-1 squads. */
export async function demoDraftWorld({ onPerfect = null } = {}) {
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
  return assembleDraft({ draft, data, rosters, gapOf: () => null, byes: {}, isDemo: true, ranks, values, preOf: pre, onPerfect });
}

/**
 * A league read directly. Throws what the reads throw.
 *
 * @param {{leagueId, season}} cfg the connected league (`savedConfig()`)
 * @param {Object} [o]
 * @param {function(string):void} [o.say] told each step as it starts, in plain words
 * @param {{draft:number, players:number, squads:number, ranks:number}} [o.reads]
 *   counts the ESPN reads made, by kind
 * @param {function} [o.onPerfect] as `assembleDraft`
 * @param {boolean} [o.snakeOnly] a page with nothing to show of an auction: once
 *   the draft is read and is one, stop there (`{auction: true, draft, name,
 *   teams}`) with no more asked of ESPN
 */
export async function liveDraftWorld(cfg, { say = () => {}, reads = { draft: 0, players: 0, squads: 0, ranks: 0 }, onPerfect = null, snakeOnly = false } = {}) {
  const schedule = await season.fetchSchedule();
  const data = capture.normalizeSchedule(schedule, { isDemo: false });
  const { weeks, finished } = weeksOf(data);
  const leagueKey = `${cfg.leagueId}-${cfg.season}`;
  // THE PHONE: the record the laptop sent (`draftForSync`), and nothing asked
  // of ESPN. A copy from before it was sent says so.
  const copy = await fromCloud();
  const kept = copy ? await cloud.readDraft(cfg.leagueId, cfg.season) : readKept(leagueKey);
  if (!kept) throw new Error('The draft needs a fresh sync from your laptop.');

  let draft = kept.draft || null;
  if (!draft) {
    say('Reading the draft…');
    reads.draft++;
    draft = draftReview.parseDraft(await espn.fetchDraft());
    if (draft.done) kept.draft = draft;
  }
  if (!draft.picks.length) return { empty: true, isDemo: false, name: data.leagueName, teams: data.teams };
  if (snakeOnly && draft.type === 'auction') {
    // (The finished draft is kept, as below, so the next visit asks for nothing.)
    if (!copy) writeKept(leagueKey, kept);
    return { auction: true, isDemo: false, name: data.leagueName, teams: data.teams, draft };
  }

  const rosters = await season.fetchWeeksRosters(weeks, {
    onProgress: (done, total, week, from) => {
      if (from === 'espn') reads.squads++;
      say(`Reading week ${week} (${done}/${total})`);
    },
  });
  const byes = await season.fetchByeWeeks();
  const ranks = copy ? kept.ranks || null : await readGaps({ kept, draft, weeks, finished, rosters, say, reads });
  if (!copy) writeKept(leagueKey, kept);

  const gapOf = (w, id) => {
    const e = kept.weeks && kept.weeks[w] && kept.weeks[w].men[id];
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
  return assembleDraft({ draft, data, rosters, gapOf, byes, isDemo: false, ranks, values, preOf, onPerfect });
}

/**
 * THE DRAFT, FOR THE SYNCED COPY (js/season.js `buildCloudPayload`): the record
 * this browser keeps, brought up to date off squads the sync has just read, so
 * the phone's Draft page and Season review need nothing of ESPN's. Null when
 * the league has not drafted. Throws what the reads throw: nothing half-read
 * is sent.
 */
export async function draftForSync(cfg, { schedule, rosters }) {
  const { weeks, finished } = weeksOf(capture.normalizeSchedule(schedule, { isDemo: false }));
  const leagueKey = `${cfg.leagueId}-${cfg.season}`;
  const kept = readKept(leagueKey);
  const draft = kept.draft || draftReview.parseDraft(await espn.fetchDraft());
  if (!draft.done || !draft.picks.length) return null;
  kept.draft = draft;
  // (A week whose squads were refused would read every drafted man as on nobody's.)
  const have = weeks.filter((w) => (rosters.get(w) || []).length);
  await readGaps({ kept, draft, weeks: have, finished, rosters });
  writeKept(leagueKey, kept);
  return kept;
}

/**
 * The reads only the draft's review needs, put on `kept`: what a drafted man
 * did in the weeks he was on nobody's squad, and ESPN's preseason ranks, which
 * are returned (null when they could not be read).
 */
async function readGaps({ kept, draft, weeks, finished, rosters, say = () => {}, reads = {} }) {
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
      reads.players += Math.ceil(ids.length / 100);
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
    reads.ranks++;
    try {
      ranks = await espn.fetchDraftRanks(draft.picks.map((p) => p.playerId));
      if (draft.done && Object.keys(ranks).length) kept.ranks = ranks;
    } catch { ranks = null; }
  }
  return ranks;
}
