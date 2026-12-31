// WAS OUR START/SIT ADVICE ANY GOOD (the season vault, slice 3). Pure.
//
// Tim, 2026-12-31, on "was our advice any good?": "I like ... the other ideas
// you have." A team-week: what the lineup our rule sets would have scored, less
// what the lineup really set scored. TODAY'S RULE on that week's numbers: nobody
// wrote the advice down at the time.
//
// THE RULE is the site's own (js/decisions.js `bestLineup`): the highest-projected
// legal lineup out of the squad really held, IR left out, the real lineup kept
// whenever it projects as well.
//
// THE GROUPS, fixed before any result was seen (do not tune them):
//   empty    empty chair: a starter projected 0 or nothing, or an open slot
//   choice   a real choice: the rest where the two lineups differ
// "Differ" is more than CUT projected points. A closer one is in no group, and
// its points still count in every total.
//
// THE RANGE is by week (js/proj-accuracy.js `weekInterval`). It is worked out for
// the league only: one manager's season is always too few weeks to tell.
//
// Everything read comes through js/as-of.js.

import * as known from './as-of.js';
import { optimalLineup } from './forecast.js';
import { weekSwaps } from './decisions.js';
import { weekInterval } from './proj-accuracy.js';

export const CUT = 0.05;
const IR = 21;
const SAME = 1e-9;
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const proj = (m) => m.proj || 0;

/** Our lineup for one squad as it stood: `[{man, slotId}]`, the real one when that projects as well. */
export function ourLineup(men, slots) {
  const set = men.filter((m) => m.started);
  const real = set.map((man) => ({ man, slotId: man.slotId }));
  // Real starters first: the solver's sort is stable, so a tie shows no swap.
  const pool = [...set, ...men.filter((m) => !m.started && m.slotId !== IR)]
    .map((man) => ({ man, position: man.position, projected: proj(man) }));
  const best = optimalLineup(pool, slots).starters.map((s) => ({ man: s.man, slotId: s.slotId }));
  return sum(best, (s) => proj(s.man)) > sum(real, (s) => proj(s.man)) + SAME ? best : real;
}

/** The changes, each with what it promised and what it got (hundredths, so the rows add up to the totals). */
function changes(real, ours, scores) {
  const cell = (value) => {
    const line = (l) => l.map(({ man, slotId }) => ({ playerId: man.playerId, name: man.name, position: man.position, slot: '', slotId, value: value(man) }));
    return weekSwaps({
      realStarters: line(real), starters: line(ours),
      realTotal: sum(real, (s) => value(s.man)), total: sum(ours, (s) => value(s.man)),
    });
  };
  const said = cell(proj);
  const did = cell((m) => scores.get(m.playerId).points);
  const at = new Map(real.map((s) => [s.man.playerId, s.man]));
  return {
    swaps: said.rows.map((r, i) => ({
      out: r.out && r.out.name, in: r.in && r.in.name, slotId: r.slotId,
      empty: !r.out || !(proj(at.get(r.out.playerId)) > 0),
      promised: r.diff, got: did.rows[i].diff,
    })),
    promisedSaid: said.sum, gotSaid: did.sum,
  };
}

/**
 * @param {Object} o
 * @param {Map<number, Array>} o.weekTeams week -> that week's squads (js/season.js)
 * @param {number[]} o.weeks the finished weeks
 * @param {number[]} o.slots the league's starting slots
 * @param {Object} [o.read] `{asOf, scoresOf}`, for the tests
 * @returns {{rows:Array, left:number[], teamLeft:Array<{week, teamId}>}}
 *   A row: `{week, teamId, set, ours, promised, got, group:'empty'|'choice'|null, changed, swaps, promisedSaid, gotSaid}`.
 *   `left` = weeks not held; `teamLeft` = one squad's week with a projection or a score missing.
 */
export function checkAdvice({ weekTeams, weeks, slots, read = known }) {
  const rows = [];
  const left = [];
  const teamLeft = [];
  for (const week of [...new Set(weeks || [])].sort((a, b) => a - b)) {
    const teams = read.asOf(weekTeams, week);
    const scores = read.scoresOf(weekTeams, week);
    if (!teams || !scores || !slots || !slots.length) { left.push(week); continue; }
    for (const t of teams) {
      const real = t.men.filter((m) => m.started).map((man) => ({ man, slotId: man.slotId }));
      const ours = ourLineup(t.men, slots);
      const unread = !real.length || t.men.some((m) => m.lost)
        || [...real, ...ours].some((s) => !scores.get(s.man.playerId).known);
      if (unread) { teamLeft.push({ week, teamId: t.id }); continue; }
      const points = (l) => sum(l, (s) => scores.get(s.man.playerId).points);
      const promised = sum(ours, (s) => proj(s.man)) - sum(real, (s) => proj(s.man));
      const chair = real.length < slots.length || real.some((s) => !(proj(s.man) > 0));
      const set = points(real);
      const total = points(ours);
      rows.push({
        week, teamId: t.id, set, ours: total, promised, got: total - set,
        changed: promised > SAME, group: promised > CUT ? (chair ? 'empty' : 'choice') : null,
        ...changes(real, ours, scores),
      });
    }
  }
  return { rows, left, teamLeft };
}

/** Points a week over some rows, with the 95% range by week. `luck` = the range holds 0, or there is none. */
export function averageOf(rows) {
  const n = rows.length;
  if (!n) return { n: 0, got: null, give: null, luck: true };
  const range = weekInterval(rows.map((r) => ({ week: r.week, miss: r.got })));
  return {
    n, got: sum(rows, (r) => r.got) / n, give: range ? (range.hi - range.lo) / 2 : null,
    luck: !range || (range.lo <= 0 && range.hi >= 0),
  };
}

/** The league's line, and its two groups apart. */
export const leagueOf = (rows) => ({
  all: averageOf(rows),
  empty: averageOf(rows.filter((r) => r.group === 'empty')),
  choice: averageOf(rows.filter((r) => r.group === 'choice')),
});

/**
 * The weeks the autopilot set this team's lineup: `Map(week -> {recorded, at})`.
 * `recorded`: its log holds the change. Without the log, its older memory still
 * names the last week it set. Practice runs and failed ones are not in here.
 * @param {Object|null} view what js/autopilot.js `keepView` kept
 * @param {Object|null} memory js/auto-lineup.js's memory
 */
export function followedWeeks(view, memory) {
  const out = new Map();
  if (memory && memory.last && memory.last.kind === 'set' && Number.isFinite(Number(memory.week))) {
    out.set(Number(memory.week), { recorded: false, at: null });
  }
  for (const r of (view && Array.isArray(view.log) && view.log) || []) {
    if (!r || r.decision !== 'lineup' || r.mode !== 'real' || !r.ok || !Number.isFinite(Number(r.week))) continue;
    const had = out.get(Number(r.week));
    if (!had || !had.recorded || String(r.at) > String(had.at)) out.set(Number(r.week), { recorded: true, at: r.at || null });
  }
  return out;
}
