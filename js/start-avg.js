// START AVG (Tim, 2026-11-30: "a new stat which would count only their scoring
// when they are proj over a certain amount … telling you how much they score
// when you actually start them"). docs/start-avg-plan.md.
//
// The average actual score over finished weeks in which the projection made
// BEFORE the game was at or above his position's Value 0 line (the league's
// frozen waiver line, js/value.js `lineOf(...).waiver`). A record of what
// happened: it goes into no Value, trade, win chance or perfect draft.
//
// Pure. The one copy of the arithmetic, whichever page prints it.

/** Fewer counted weeks than this: no figure on a card, "—" in a table. */
export const START_MIN = 3;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * @param {Object} o
 * @param {Array<{week:number, proj:number|null, act:number|null,
 *   played?:boolean|null, bye?:boolean}>} o.rows every FINISHED week: what was
 *   projected before the game and what he scored. `played` false = ESPN's stat
 *   line for the week was empty; null/absent = not known (an older copy).
 * @param {number|null} o.line the line, in points
 * @returns {{ start:number|null, under:number|null, n:number, nUnder:number,
 *   proj:number|null, projUnder:number|null, all:boolean }|null}
 *   null when it can't be said: no line, or a week that isn't known (a week not
 *   read is not a 0). `all`: every played week counted, so it equals his average.
 */
export function startAvg({ rows, line } = {}) {
  const at = num(line);
  if (at === null || !Array.isArray(rows)) return null;
  const over = { n: 0, proj: 0, act: 0 };
  const below = { n: 0, proj: 0, act: 0 };
  for (const r of rows) {
    if (r.bye) continue;
    const act = num(r.act);
    const proj = num(r.proj);
    // He didn't play. Only a 0 ESPN's own line says was empty: a real 0 counts.
    if (act === 0 && r.played === false) continue;
    if (act === null || proj === null) return null;
    const side = proj >= at ? over : below;
    side.n += 1;
    side.proj += proj;
    side.act += act;
  }
  const mean = (side, key) => (side.n ? side[key] / side.n : null);
  return {
    start: mean(over, 'act'), under: mean(below, 'act'),
    n: over.n, nUnder: below.n,
    proj: mean(over, 'proj'), projUnder: mean(below, 'proj'),
    all: below.n === 0,
  };
}

/**
 * The finished weeks of a card's run: every week before the first of the weeks
 * left (one the run does not hold is there with no numbers, so no figure comes
 * of it), and that week too once his game is over.
 */
export function finishedRows({ weeks, projections, actuals, played = null, byeWeek = null, weeksLeft } = {}) {
  const left = (weeksLeft || []).map(Number).filter(Number.isFinite);
  if (!left.length || !Array.isArray(weeks)) return null;
  const now = Math.min(...left);
  const rows = [];
  for (let w = 1; w <= now; w += 1) {
    const i = weeks.findIndex((x) => Number(x) === w);
    const act = i < 0 ? null : num(actuals[i]);
    if (w === now && act === null) continue;
    rows.push({
      week: w,
      proj: i < 0 ? null : num(projections[i]),
      act,
      played: i >= 0 && Array.isArray(played) ? played[i] ?? null : null,
      bye: byeWeek !== null && byeWeek !== undefined && Number(byeWeek) === w,
    });
  }
  return rows;
}

/** What was projected before kickoff: a week over but not yet decided carries the score as `projected`. */
export const pregameOf = (p) => (p.done === true ? p.pregame ?? null : p.projected ?? null);

/**
 * One week of a squad's man (js/season.js) as this counts it: his score only when
 * there was one (a missing one is not a 0), the projection from before the game.
 */
export function startWeek(p, over) {
  const done = p.done === true;
  const act = over || done ? (num(p.actual) ?? (done ? num(p.projected) : null)) : null;
  return { proj: num(pregameOf(p)), act, played: p.played, done: over || done };
}

/** The figure, "14.2", or "—" under three counted weeks. */
export const startFigure = (s) => (s && s.n >= START_MIN ? s.start.toFixed(1) : '—');

/** With its count, "14.2 (8)". */
export const startText = (s) => (s && s.n >= START_MIN ? `${s.start.toFixed(1)} (${s.n})` : '—');

/** Whether a preview's glance line says it: not under three weeks, and not when it is just his average. */
export const startOnCard = (s) => Boolean(s && s.n >= START_MIN && !s.all);
