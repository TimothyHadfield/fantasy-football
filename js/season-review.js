// THE SEASON REVIEW: the finished regular season, one manager at a time.
//
// Tim, 2026-12-15: "One thing is fantasy the regular season ended so we could
// do some stuff with that." The page he said go to: "one page per manager:
// record vs luck, best and worst week, points left on the bench, best pickup,
// draft grade vs the perfect draft, every trade and who won it, plus league
// awards. … It only uses numbers the site already calculates, so no new
// formulas."
//
// PURE: no DOM, no fetching (tests/test-season-review.mjs). The page
// (js/season-review-page.js) gathers the inputs and draws what this returns.
//
// NO NEW FIGURE. Every number below is one the site already prints somewhere,
// read through the function that owns it, or a plain total of them:
//
//   Record, place,   `luckThrough` (js/summary-trend.js), which is
//   points, LUCK     `computeLeagueStats` (js/stats.js) over the weeks counted:
//                    the Stats table's W-L, its standings order (wins, a tie
//                    half, then points for), its Total, and the Summary
//                    table's LUCK. Not ESPN's playoff seed where a league
//                    splits ties head to head.
//   Best and worst   the highest and lowest of the same rows' weekly scores
//   week             (`weekly[].actual`, the Stats page's Week by week).
//   Left on the      the Week recap's Missed points, perfect hindsight
//   bench            (`missedPoints(...).missedPerfect`, js/week-summary.js:
//                    the best legal lineup by what every man really scored,
//                    less what was scored), one figure a week, added up.
//   Best pickup      a man the team added (the season's moves, as
//                    js/season.js `fetchDecisionWorld` reads them): the points
//                    he scored in its starting lineup from that week on, while
//                    he stayed. The Week recap's own counting rule for its
//                    best pickup ("who started", his real score), over his
//                    whole stay instead of one week.
//   Trades           the same moves' trades. Each side: the men it got, each
//                    by the same started-points count as a pickup.
//   Draft            the Draft page's own review (js/draft-world.js, which that
//                    page calls too): Drafted, Perfect and +/− are its Perfect
//                    draft tiles on "Best avg week" (`perfectFigures`); the
//                    best steal and biggest miss are its two ends
//                    (`teamReview`, js/draft-review.js) on its opening view.
//   Awards           the top or the bottom of ONE of the figures above.
//
// A WEEK COUNTS only when it is completely over (the page hands in the weeks
// ESPN has decided every game of). The regular season only: js/season.js sets
// bracket games aside, so a playoff week never reaches here.

import { luckThrough } from './summary-trend.js';
import { missedPoints, slotsOf } from './week-summary.js';
import { perfectFigures, draftedFigure, goalFor, differenceKey } from './draft-world.js';
import { teamReview } from './draft-review.js';
import { valueText } from './value.js';

const IR_SLOT = 21;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round1 = (v) => Math.round(v * 10) / 10;
const same = (a, b) => String(a) === String(b);

/** The moves that put a man on a team off the wire. */
const isAdd = (m) => m && !m.trade && Array.isArray(m.adds) && m.adds.length > 0;

// ------------------------------------------------------------ a man's stay

/**
 * WHAT A MAN SCORED IN A TEAM'S STARTING LINEUP from `fromWeek` on, while he
 * stayed on its roster.
 *
 * His stay starts in `fromWeek` or the week after (a move made after his game
 * shows on the next week's roster) and ends the first week he is gone. A week
 * in the IR slot or on the bench scores nothing for the team. A man who never
 * turns up on the roster has no stay (`weeks` 0).
 *
 * @param {Map<number, Array>} weekTeams week -> that week's rosters
 *   (js/season.js `fetchWeeksRosters` shape: `{id, players:[{playerId, name,
 *   position, started, lineupSlotId, actual}]}`)
 * @param {number[]} weeks the weeks counted, ascending
 * @returns {{points:number, starts:number, weeks:number, first:number|null,
 *   last:number|null, name:string, position:string, byWeek:Array<{week, pts, started}>}}
 */
export function stay(weekTeams, weeks, teamId, playerId, fromWeek) {
  const out = { points: 0, starts: 0, weeks: 0, first: null, last: null, name: '', position: '', byWeek: [] };
  let sum = 0;
  for (const w of weeks) {
    if (w < fromWeek) continue;
    const team = (weekTeams.get(w) || []).find((t) => same(t.id, teamId));
    const p = team ? (team.players || []).find((q) => q && same(q.playerId, playerId)) : null;
    if (!p) {
      if (out.first !== null || w > fromWeek) break;
      continue;
    }
    if (out.first === null) out.first = w;
    out.last = w;
    out.weeks += 1;
    out.name = p.name || out.name;
    out.position = p.position || out.position;
    const started = p.started === true && p.lineupSlotId !== IR_SLOT;
    const pts = isNum(p.actual) ? p.actual : 0;
    if (started) { sum += pts; out.starts += 1; }
    out.byWeek.push({ week: w, pts: round1(pts), started });
  }
  out.points = round1(sum);
  return out;
}

// ------------------------------------------------------------ the pickups

/**
 * Every man a team added, with his stay. One row a stay: adding the same man
 * twice in the same week is one pickup. Best first (points, then the earlier).
 */
export function pickupsOf({ moves, weekTeams, weeks, teamId, nameOf = null }) {
  const rows = [];
  const seen = new Set();
  for (const m of moves || []) {
    if (!isAdd(m) || !same(m.teamId, teamId) || !isNum(Number(m.week))) continue;
    for (const id of m.adds) {
      const s = stay(weekTeams, weeks, teamId, id, Number(m.week));
      if (s.first === null) continue;
      const key = `${id}|${s.first}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const known = typeof nameOf === 'function' ? nameOf(id) : null;
      rows.push({
        playerId: id, week: Number(m.week), name: s.name || (known && known.name) || `Player ${id}`,
        position: s.position || (known && known.position) || '',
        points: s.points, starts: s.starts, weeks: s.weeks, last: s.last, byWeek: s.byWeek,
      });
    }
  }
  return rows.sort((a, b) => b.points - a.points || a.week - b.week);
}

// ------------------------------------------------------------ the trades

/**
 * Every trade a team made, oldest first. `got` are the men who came to it,
 * `gave` the men who left, each with his stay on his NEW team from the trade's
 * week on. A side's total is its men's printed figures added up.
 */
export function tradesOf({ moves, weekTeams, weeks, teamId, nameOf = null, teamName = null }) {
  const rows = [];
  const man = (holder, id, week) => {
    const s = stay(weekTeams, weeks, holder, id, week);
    const known = typeof nameOf === 'function' ? nameOf(id) : null;
    return {
      playerId: id, name: s.name || (known && known.name) || `Player ${id}`,
      position: s.position || (known && known.position) || '',
      points: s.points, starts: s.starts, weeks: s.weeks,
    };
  };
  const total = (men) => round1(men.reduce((a, p) => a + p.points, 0));
  for (const m of moves || []) {
    if (!m || !m.trade) continue;
    const mine = same(m.teamId, teamId);
    const theirs = same(m.trade.withTeamId, teamId);
    if (!mine && !theirs) continue;
    const partner = mine ? m.trade.withTeamId : m.teamId;
    const week = Number(m.week);
    const got = (mine ? m.trade.gets : m.trade.gives) || [];
    const gave = (mine ? m.trade.gives : m.trade.gets) || [];
    const gotMen = got.map((id) => man(teamId, id, week));
    const gaveMen = gave.map((id) => man(partner, id, week));
    rows.push({
      id: m.id, week, partnerId: partner,
      partner: typeof teamName === 'function' ? teamName(partner) : `Team ${partner}`,
      got: gotMen, gave: gaveMen, gotPoints: total(gotMen), gavePoints: total(gaveMen),
    });
  }
  return rows.sort((a, b) => a.week - b.week);
}

// ------------------------------------------------------------ the bench

/**
 * Points left on the bench: the Week recap's Missed points (perfect hindsight)
 * for each counted week whose roster was read, and their total.
 * @returns {{total:number, weeks:Array<{week, missed, scored, perfect}>, left:number[]}|null}
 *   null when no week's roster was read; `left` = counted weeks not read.
 */
export function benchOf({ weekTeams, weeks, teamId }) {
  const rows = [];
  const left = [];
  for (const w of weeks) {
    const teams = weekTeams.get(w) || [];
    const team = teams.find((t) => same(t.id, teamId));
    if (!team || !(team.players || []).some((p) => p && p.started)) { left.push(w); continue; }
    const m = missedPoints(team, slotsOf(teams));
    rows.push({ week: w, missed: m.missedPerfect, scored: m.scored, perfect: m.perfect });
  }
  if (!rows.length) return null;
  return { total: round1(rows.reduce((a, r) => a + r.missed, 0)), weeks: rows, left };
}

// ------------------------------------------------------------ the draft

/** What "perfect" is measured on here: the Draft page's "Best avg week". */
export const DRAFT_GOAL = 'avg';

/** The goal a draft can be read on: one with no weekly lineups to score has Most value only (the Draft page's rule). */
export const draftGoal = (world) => goalFor(world, DRAFT_GOAL);

/**
 * ONE MANAGER'S DRAFT, in the Draft page's own figures (js/draft-world.js):
 * nothing is worked out here.
 *
 * Asking starts the perfect draft's search for that team when it has not been
 * made yet (`world.perfectFor`); until it ends `pending` is true and `perfect`
 * and `diff` are null. The world's `onPerfect` says when to ask again.
 *
 * @param {Object|null} world `assembleDraft(...)`, or null when no draft was read
 * @returns {{state:'none'}|{state:'auction'}|{state:'ok', goal:string, weeks:number,
 *   pending:boolean, real:number|null, perfect:number|null, diff:number|null,
 *   key:string, steal:Object|null, miss:Object|null, picks:Array}}
 *   'auction': the perfect draft is for snake drafts only
 */
export function draftOf(world, teamId) {
  if (!world || world.empty || !world.draft) return { state: 'none' };
  if (world.draft.type === 'auction') return { state: 'auction' };
  if (!world.perfectFor) return { state: 'none' };
  const goal = draftGoal(world);
  const key = differenceKey(world);
  const ends = teamReview(world.rv.rows, teamId, key);
  return {
    state: 'ok', goal, weeks: world.perfectWeeks, ...perfectFigures(world, teamId, goal),
    key, steal: ends.steal, miss: ends.miss, picks: ends.picks,
  };
}

/** The draft's line on the image and in the text copy: "152.3 a week · perfect 168.9". */
export function draftText(d) {
  if (!d || d.state !== 'ok' || d.real === null) return '';
  const unit = d.goal === 'value' ? '' : ' a week';
  return `${valueText(d.real)}${unit}${d.perfect === null ? '' : ` · perfect ${valueText(d.perfect)}`}`;
}

/**
 * THE "BEST DRAFT" AWARD: the top of the Draft box's Drafted figure
 * (`draftedFigure`: no search is run for it). Ties go to the team listed
 * first, as every award's. Null on an auction or with no draft read.
 * @param {Array<{id, name}>} teams `buildReview(...).teams`
 */
export function draftAward(world, teams) {
  if (!world || world.empty || !world.draft || world.draft.type === 'auction' || !world.perfectFor) return null;
  const goal = draftGoal(world);
  let hit = null;
  for (const t of teams || []) {
    const v = draftedFigure(world, t.id, goal);
    if (!isNum(v)) continue;
    if (!hit || v > hit.v) hit = { t, v };
  }
  return hit ? {
    key: 'draft', label: 'Best draft', teamId: hit.t.id, name: hit.t.name, value: hit.v,
    text: valueText(hit.v), detail: goal === 'value' ? '' : 'a week',
  } : null;
}

// ------------------------------------------------------------ the whole season

/**
 * @param {Object} o
 * @param {{season, name, isDemo, teams, played}} o.league the Summary page's
 *   league: `played` = finished games in `computeLeagueStats`' shape
 * @param {number[]} o.weeks the weeks completely over, ascending
 * @param {number} [o.seasonWeeks] how many weeks the regular season has
 * @param {Map<number, Array>} [o.weekTeams] week -> rosters
 * @param {Map<number, Array>} [o.moveTeams] the rosters the moves are followed
 *   on, when they are not `weekTeams` (the sample league: its one trade lives
 *   in js/season.js's sample world, the Decisions page's, not in the Week
 *   recap's rosters)
 * @param {Array} [o.moves] the season's adds, drops and trades
 * @param {function} [o.nameOf] playerId -> {name, position}, for a man no roster names
 * @param {Object} [o.draftWorld] the draft's review (js/draft-world.js), for the
 *   "Best draft" award; a manager's own draft is `draftOf`, asked for by the page
 * @returns {{weeks:number[], through:number|null, seasonWeeks:number, complete:boolean,
 *   stats:Object|null, teams:Array, awards:Array}}
 */
export function buildReview({
  league, weeks = [], seasonWeeks = null, weekTeams = null, moveTeams = null, moves = null, nameOf = null,
  draftWorld = null,
}) {
  const counted = [...new Set((weeks || []).map(Number))].filter(isNum).sort((a, b) => a - b);
  const through = counted.length ? counted[counted.length - 1] : null;
  const total = isNum(seasonWeeks) ? seasonWeeks : counted.length;
  const empty = { weeks: counted, through, seasonWeeks: total, complete: false, stats: null, teams: [], awards: [] };
  if (!league || !counted.length) return empty;

  const want = new Set(counted);
  const L = { ...league, played: (league.played || []).filter((g) => want.has(Number(g.week))) };
  const { stats, luckById } = luckThrough(L, through);
  const held = weekTeams instanceof Map ? weekTeams : new Map();
  const moved = moveTeams instanceof Map ? moveTeams : held;
  const teamName = (id) => (stats.teams.find((t) => same(t.id, id)) || {}).name || `Team ${id}`;

  const teams = stats.teams.map((t) => {
    const games = t.weekly.filter((g) => isNum(g.actual));
    let best = null;
    let worst = null;
    for (const g of games) {
      if (!best || g.actual > best.actual) best = g;
      if (!worst || g.actual < worst.actual) worst = g;
    }
    const week = (g) => (g ? {
      week: g.week, points: round1(g.actual), opp: teamName(g.oppId), oppPoints: round1(g.oppActual),
      result: g.tied ? 'T' : g.won ? 'W' : 'L',
    } : null);
    const pickups = moves ? pickupsOf({ moves, weekTeams: moved, weeks: counted, teamId: t.id, nameOf }) : null;
    return {
      id: t.id,
      name: t.name,
      games: games.length,
      record: { w: t.wins, l: t.losses, t: t.ties },
      place: t.actualStanding ?? null,
      points: t.totalActual,
      avg: t.avgActual,
      luck: luckById.get(t.id) ?? null,
      luckPlace: t.luckStanding ?? null,
      weekly: t.weekly,
      best: week(best),
      worst: week(worst),
      bench: benchOf({ weekTeams: held, weeks: counted, teamId: t.id }),
      pickups,
      // The best pickup is one who started: a man who never did scored nothing for them.
      pickup: pickups ? (pickups.find((p) => p.starts > 0) || null) : null,
      trades: moves ? tradesOf({ moves, weekTeams: moved, weeks: counted, teamId: t.id, nameOf, teamName }) : null,
    };
  });

  return {
    weeks: counted, through, seasonWeeks: total, complete: counted.length >= total,
    stats, teams, awards: awardsOf(teams, [draftAward(draftWorld, teams)]),
  };
}

// ------------------------------------------------------------ the awards

/** `9-5`, with ties as a third number only when there is one (the Summary's record). */
export const recordText = (r) => (r ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}` : '—');

/** A signed tenth with a real minus, as LUCK is printed. */
export const signedText = (v) => (isNum(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}` : '—');

/** A points total: one decimal, thousands separated. */
export const pointsText = (v) => (isNum(v)
  ? v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—');

/**
 * THE LEAGUE AWARDS: each is the top or the bottom of ONE figure, and names
 * the team that holds it. Ties go to the team listed first (the Stats order).
 * An award whose figure nobody has is left out.
 *
 * @param {Array} teams `buildReview(...).teams`
 * @param {Array} [extra] awards a page adds from another figure (the draft),
 *   `{key, label, teamId, name, value, text, detail?}`
 */
export function awardsOf(teams, extra = []) {
  const top = (figure, dir = 1) => {
    let hit = null;
    for (const t of teams || []) {
      const v = figure(t);
      if (!isNum(v)) continue;
      if (!hit || dir * (v - hit.v) > 0) hit = { t, v };
    }
    return hit;
  };
  const out = [];
  const add = (key, label, hit, text, detail = '') => {
    if (hit) out.push({ key, label, teamId: hit.t.id, name: hit.t.name, value: hit.v, text: text(hit), detail });
  };
  const first = top((t) => t.place, -1);
  add('record', 'Best record', first, (h) => recordText(h.t.record));
  add('points', 'Most points', top((t) => t.points), (h) => pointsText(h.v));
  const high = top((t) => (t.best ? t.best.points : null));
  add('high', 'Highest week', high, (h) => h.v.toFixed(1), high ? `Week ${high.t.best.week}` : '');
  const low = top((t) => (t.worst ? t.worst.points : null), -1);
  add('low', 'Lowest week', low, (h) => h.v.toFixed(1), low ? `Week ${low.t.worst.week}` : '');
  add('lucky', 'Luckiest', top((t) => t.luck), (h) => signedText(h.v));
  add('unlucky', 'Unluckiest', top((t) => t.luck, -1), (h) => signedText(h.v));
  add('bench', 'Most left on the bench', top((t) => (t.bench ? t.bench.total : null)), (h) => pointsText(h.v));
  const pick = top((t) => (t.pickup ? t.pickup.points : null));
  add('pickup', 'Best pickup', pick, (h) => pointsText(h.v), pick ? pick.t.pickup.name : '');
  return [...out, ...(extra || []).filter(Boolean)];
}

// ------------------------------------------------------------ the text copy

/**
 * The review as plain text, for the Send pop-up's "Copy as text" (the same
 * figures the image carries).
 * @param {Object} review `buildReview(...)`
 * @param {Object} team one of `review.teams`
 * @param {Object} [o] { leagueName, season, isDemo, draft: {text} }
 */
export function reviewText(review, team, { leagueName = '', season = '', isDemo = false, draft = null } = {}) {
  if (!review || !team) return '';
  const lines = [];
  if (isDemo) lines.push('DEMO DATA: NOT A REAL LEAGUE', '');
  lines.push(`${leagueName} · ${season} season review`.trim());
  lines.push(review.complete
    ? `Regular season, weeks ${review.weeks[0]}-${review.through}`
    : `Through week ${review.through} of ${review.seasonWeeks}`);
  lines.push('', team.name);
  for (const [k, v] of factsOf(review, team, draft)) lines.push(`${k}: ${v}`);
  if (team.trades && team.trades.length) {
    lines.push('', 'Trades');
    for (const tr of team.trades) {
      lines.push(`Week ${tr.week} with ${tr.partner}: got ${tr.got.map((p) => p.name).join(', ') || 'nobody'} ` +
        `(${pointsText(tr.gotPoints)}), gave ${tr.gave.map((p) => p.name).join(', ') || 'nobody'} (${pointsText(tr.gavePoints)})`);
    }
  }
  if (review.awards.length) {
    lines.push('', 'League awards');
    for (const a of review.awards) lines.push(`${a.label}: ${a.name}, ${a.text}${a.detail ? ` (${a.detail})` : ''}`);
  }
  return lines.join('\n');
}

/** A manager's headline facts as [label, value] pairs: the image's rows and the text's lines. */
export function factsOf(review, team, draft = null) {
  const n = review.teams.length;
  const rows = [
    ['Record', `${recordText(team.record)}${team.place ? ` · ${placeText(team.place)} of ${n}` : ''}`],
    ['Luck', `${signedText(team.luck)}${team.luckPlace ? ` · ${placeText(team.luckPlace)} luckiest` : ''}`],
    ['Points', pointsText(team.points)],
  ];
  if (team.best) rows.push(['Best week', `${team.best.points.toFixed(1)} · week ${team.best.week}`]);
  if (team.worst) rows.push(['Worst week', `${team.worst.points.toFixed(1)} · week ${team.worst.week}`]);
  if (team.bench) rows.push(['Left on the bench', pointsText(team.bench.total)]);
  if (team.pickup) rows.push(['Best pickup', `${team.pickup.name} · ${pointsText(team.pickup.points)}`]);
  if (draft && draft.text) rows.push(['Draft', draft.text]);
  return rows;
}

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. */
export function placeText(n) {
  const k = Math.round(n);
  const tens = k % 100;
  const end = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][k % 10] || 'th';
  return `${k}${end}`;
}
