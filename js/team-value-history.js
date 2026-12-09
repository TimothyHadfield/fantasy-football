// TEAM VALUE BY WEEK (Tim, 2026-11-29): "make a graph in the analysis that
// shows team value over time (week 1, 2, 3) based on what each player's value
// was at that time. Show dotted lines that show where trades were made."
//
// THE NUMBER. A team's value in week N is the Value of every man on its roster
// in week N, added up. Nothing here is a new formula:
//
//   * WHO was on the team, and what each man was projected for, come from the
//     projection copy saved as of week N (js/proj-history.js): every squad's
//     roster with ESPN's projection for each week from N to the end.
//   * EACH MAN'S VALUE is the site's one Value function, js/value.js
//     `playerValue`, on the same frozen lines, over that copy's weeks from N
//     on — exactly the "then" of Change in value (js/value-change.js).
//   * THE WEEK UNDER WAY is today's squads at today's Values, the figures every
//     other page prints (the page hands them in as `now`).
//   * THE WHOLE ROSTER counts, bench included; a kicker and a D/ST count as
//     Value counts them. A man with no Value adds nothing and shows a dash.
//   * A WEEK WITH NO SAVED COPY HAS NO POINT. ESPN keeps no history of its
//     projections, so there is nothing to work one out from; the line is broken
//     there, never joined across and never estimated.
//   * The team figure is its men's printed tenths added up, so a preview's rows
//     always add to its total.
//
// THE TRADES are the season's, as js/season.js `fetchDecisionWorld` reads them
// for the Trade page's past trades (js/trade-history.js). Each is a dotted line
// BETWEEN two weeks: before week W's point when that week's saved squads
// already show it, after it when they were saved before the trade.
//
// Pure: no DOM, no storage, no request. tests/test-team-value-history.mjs.

import { playerValue } from './value.js';
import { SERIES_COLORS, refPath, refLabel } from './charts.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const t10 = (v) => Math.round(v * 10);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
const COLS = ['id', 'name', 'pos', 'team', 'slot', 'inj', 'proj'];
const sameId = (a, b) => String(a) === String(b);

// ------------------------------------------------------------------ one week

/**
 * One squad of a copy: the men on it IN THE COPY'S OWN WEEK. A man who only
 * turns up on a later week's roster (a null slot and no number for the first
 * week) was not on the team yet and is left out.
 *
 * @returns {Array<{id, name:string, pos:string, team:string, byWeek:Map<number, number|null>}>}
 */
export function squadAt(rec, teamId) {
  const out = [];
  if (!rec || !Array.isArray(rec.weeks) || !rec.teams) return out;
  const rows = rec.teams[teamId];
  if (!Array.isArray(rows)) return out;
  const cols = Array.isArray(rec.cols) ? rec.cols : COLS;
  const at = (name) => cols.indexOf(name);
  const iProj = at('proj');
  const iSlot = at('slot');
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const proj = Array.isArray(row[iProj]) ? row[iProj] : [];
    const slot = iSlot >= 0 ? row[iSlot] : null;
    if ((slot === null || slot === undefined) && num(proj[0]) === null) continue;
    out.push({
      id: row[at('id')],
      name: String(row[at('name')] ?? ''),
      pos: String(row[at('pos')] ?? ''),
      team: String(row[at('team')] ?? ''),
      byWeek: new Map(rec.weeks.map((w, i) => [Number(w), num(proj[i])])),
    });
  }
  return out;
}

/** Men, best first; a man with no Value last; then by name. */
function ranked(players) {
  return players.slice().sort((a, b) =>
    (b.value ?? -Infinity) - (a.value ?? -Infinity) || String(a.name).localeCompare(String(b.name)));
}

/** A squad's figure: its men's printed tenths added up; null when none has one. */
function totalOf(players) {
  let sum = 0;
  let any = false;
  for (const p of players) {
    if (p.value === null) continue;
    sum += t10(p.value);
    any = true;
  }
  return any ? sum / 10 : null;
}

/**
 * EVERY SQUAD'S VALUE AS OF ONE SAVED COPY.
 *
 * @param {Object} rec   a saved copy (js/proj-history.js shape)
 * @param {Object} base  the frozen lines (js/value.js `buildBase`)
 * @param {Object} [o]
 * @param {(row:{id, pos, team}) => number|null} [o.byeOf] his NFL team's bye week
 * @returns {Map<string, {value:number|null, players:Array<{id, name, pos, value:number|null}>}>}
 *   by team id (as text). Never throws: a copy it cannot read is an empty map.
 */
export function teamValueAt(rec, base, { byeOf = null } = {}) {
  const out = new Map();
  try {
    if (!rec || !Array.isArray(rec.weeks) || !rec.teams || typeof rec.teams !== 'object') return out;
    const asOf = Number(rec.week);
    const weeks = rec.weeks.map(Number).filter((w) => Number.isFinite(w) && (!Number.isFinite(asOf) || w >= asOf));
    for (const teamId of Object.keys(rec.teams)) {
      const men = squadAt(rec, teamId);
      if (!men.length) continue;
      const players = ranked(men.map((m) => {
        let bye = null;
        try { bye = byeOf ? num(byeOf(m)) : null; } catch { bye = null; }
        return { id: m.id, name: m.name, pos: m.pos, value: weeks.length ? num(playerValue(base, m.pos, m.byWeek, weeks, bye)) : null };
      }));
      out.set(String(teamId), { value: totalOf(players), players });
    }
  } catch { /* what was read so far stands */ }
  return out;
}

// ------------------------------------------------------------------ the weeks

/**
 * EVERY TEAM'S VALUE, WEEK BY WEEK.
 *
 * @param {Object} o
 * @param {Object} o.base        the frozen lines
 * @param {Array}  o.copies      saved copies, any order; a whole copy wins over a
 *                               one-team copy (`partial`) of the same week
 * @param {{week:number, teams:Array<{id, players:Array<{id, name, pos, value}>}>}} [o.now]
 *        today's squads at today's Values; replaces a copy of that week
 * @param {Function} [o.byeOf]   see `teamValueAt`
 * @param {Array<{id, name}>} o.teams the league's teams, in league order
 * @param {number} [o.nowWeek]   the week under way: the last week drawn
 * @param {number} [o.fromWeek]  the first week drawn (default 1)
 * @returns {{weeks:number[], nowWeek:number|null, held:number[], first:number|null,
 *   teams:Array<{id, name:string, slot:number,
 *     points:Array<{week:number, value:number, live:boolean, players:Array}>}>}}
 *   `held` are the weeks with a point; `first` the earliest. A week missing
 *   from a team's `points` is a gap.
 */
export function teamValueHistory({ base = null, copies = [], now = null, byeOf = null, teams = [], nowWeek = null, fromWeek = 1 } = {}) {
  const list = (Array.isArray(teams) ? teams : []).filter((t) => t && t.id !== null && t.id !== undefined);
  const byTeam = new Map(list.map((t) => [String(t.id), new Map()]));   // team -> week -> point
  const weekNo = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const end = weekNo(nowWeek) ?? (now ? weekNo(now.week) : null);

  // Whole copies first, then the one-team ones for what is still missing.
  const usable = (Array.isArray(copies) ? copies : [])
    .filter((r) => r && Number.isFinite(Number(r.week)) && Array.isArray(r.weeks) && r.teams && typeof r.teams === 'object')
    .sort((a, b) => (a.partial === true ? 1 : 0) - (b.partial === true ? 1 : 0) || Number(a.week) - Number(b.week));
  for (const rec of usable) {
    const week = Number(rec.week);
    if (end !== null && week > end) continue;
    for (const [teamId, got] of teamValueAt(rec, base, { byeOf })) {
      const mine = byTeam.get(teamId);
      if (!mine || mine.has(week) || got.value === null) continue;
      mine.set(week, { week, value: got.value, live: end !== null && week === end, players: got.players });
    }
  }

  if (now && Number.isFinite(Number(now.week)) && Array.isArray(now.teams)) {
    const week = Number(now.week);
    for (const t of now.teams) {
      const mine = t ? byTeam.get(String(t.id)) : null;
      if (!mine) continue;
      const players = ranked((t.players || []).filter(Boolean).map((p) => {
        const v = num(p.value);
        return { id: p.id, name: String(p.name ?? ''), pos: String(p.pos ?? ''), value: v === null ? null : t10(v) / 10 };
      }));
      const value = totalOf(players);
      if (value === null) continue;
      mine.set(week, { week, value, live: true, players });
    }
  }

  const held = new Set();
  const out = list.map((t, slot) => {
    const points = [...byTeam.get(String(t.id)).values()].sort((a, b) => a.week - b.week);
    for (const p of points) held.add(p.week);
    return { id: t.id, name: String(t.name ?? ''), slot, points };
  });
  const heldWeeks = [...held].sort((a, b) => a - b);
  const lo = Math.min(Number.isFinite(Number(fromWeek)) ? Number(fromWeek) : 1, heldWeeks.length ? heldWeeks[0] : Infinity);
  const hi = Math.max(end ?? -Infinity, heldWeeks.length ? heldWeeks[heldWeeks.length - 1] : -Infinity);
  const weeks = [];
  if (Number.isFinite(lo) && Number.isFinite(hi)) for (let w = lo; w <= hi; w++) weeks.push(w);
  return { weeks, nowWeek: end, held: heldWeeks, first: heldWeeks.length ? heldWeeks[0] : null, teams: out };
}

// ------------------------------------------------------------------ the trades

/**
 * The season's trades, once each, from `fetchDecisionWorld().moves`.
 * `toA` are the men team `a` received, `toB` the men team `b` received.
 */
export function tradesFrom(moves) {
  const out = [];
  const seen = new Set();
  for (const m of Array.isArray(moves) ? moves : []) {
    if (!m || m.kind !== 'trade' || !m.trade) continue;
    const week = Number(m.week);
    const t = m.teamId;
    const w = m.trade.withTeamId;
    if (!Number.isFinite(week) || t === null || t === undefined || w === null || w === undefined) continue;
    const gives = Array.isArray(m.trade.gives) ? m.trade.gives : [];
    const gets = Array.isArray(m.trade.gets) ? m.trade.gets : [];
    if (!gives.length && !gets.length) continue;
    // One way round, so a trade listed from both sides is one trade.
    const swap = Number.isFinite(Number(t)) && Number.isFinite(Number(w)) ? Number(t) > Number(w) : String(t) > String(w);
    const a = swap ? w : t;
    const b = swap ? t : w;
    const toA = swap ? gives : gets;
    const toB = swap ? gets : gives;
    const key = [week, a, b, toA.map(String).sort().join('+'), toB.map(String).sort().join('+')].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, week, a, b, toA: toA.slice(), toB: toB.slice(), inferred: m.inferred === true });
  }
  return out.sort((p, q) => p.week - q.week);
}

/**
 * WHERE EACH TRADE'S LINE GOES: `x` in weeks, always between two weeks.
 *
 * Before week W's point (W − ½) when that week's point already has a traded man
 * on his new team, or when there is no point that week; after it (W + ½) when
 * the week's squads were saved before the trade. Trades sharing a gap are
 * spread across it.
 */
export function placeTrades(trades, hist) {
  const list = Array.isArray(trades) ? trades.filter((t) => t && Number.isFinite(Number(t.week))) : [];
  const teams = (hist && hist.teams) || [];
  const squad = (teamId, week) => {
    const t = teams.find((x) => sameId(x.id, teamId));
    const p = t ? t.points.find((x) => x.week === week) : null;
    return p ? p.players : null;
  };
  const shows = (teamId, ids, week) => {
    const men = squad(teamId, week);
    if (!men || !ids || !ids.length) return null;
    return ids.some((id) => men.some((m) => sameId(m.id, id)));
  };
  const gaps = new Map();
  const out = list.map((t) => {
    const week = Number(t.week);
    const seen = [shows(t.a, t.toA, week), shows(t.b, t.toB, week)].filter((v) => v !== null);
    const after = seen.length > 0 && seen.every((v) => v === false);
    const gap = after ? week : week - 1;       // the gap between `gap` and `gap + 1`
    if (!gaps.has(gap)) gaps.set(gap, []);
    const placed = { ...t, week, gap, x: gap + 0.5 };
    gaps.get(gap).push(placed);
    return placed;
  });
  for (const [gap, inGap] of gaps) {
    if (inGap.length < 2) continue;
    inGap.forEach((t, i) => { t.x = Math.round((gap + (i + 1) / (inGap.length + 1)) * 1000) / 1000; });
  }
  return out;
}

// ------------------------------------------------------------------ the average

/**
 * THE LEAGUE'S AVERAGE TEAM VALUE each week (Tim, 2026-12-09: averages on the
 * graphs): the mean of the teams that have a point that week. A week where
 * fewer than half the teams have one (a one-team copy) has no average: it
 * would be that team's own number.
 * @returns {Map<number, number>} week -> average
 */
export function averageByWeek(hist) {
  const out = new Map();
  const teams = ((hist && hist.teams) || []).filter((t) => t && Array.isArray(t.points));
  if (!teams.length) return out;
  for (const wk of (hist && hist.weeks) || []) {
    const vals = teams.map((t) => t.points.find((p) => p.week === wk)).filter(Boolean).map((p) => p.value).filter((v) => num(v) !== null);
    if (vals.length >= Math.max(2, Math.ceil(teams.length / 2))) out.set(wk, vals.reduce((a, b) => a + b, 0) / vals.length);
  }
  return out;
}

// ------------------------------------------------------------------ previews

/** A point's preview: the team, the week, its men and their Values. */
export function pointCard(hist, teamId, week) {
  const t = ((hist && hist.teams) || []).find((x) => sameId(x.id, teamId));
  const p = t ? t.points.find((x) => x.week === Number(week)) : null;
  if (!p) return null;
  const avg = averageByWeek(hist).get(p.week);
  return {
    title: t.name,
    sub: `Week ${p.week}${p.live ? ' (now)' : ''}`,
    rows: p.players.map((m) => ({ label: m.name, note: m.pos ? ` ${m.pos === 'DST' ? 'D/ST' : m.pos}` : '', value: m.value })),
    total: { label: 'Team value', value: p.value },
    ...(avg === undefined ? {} : { foot: `League avg ${f1(avg)}` }),
  };
}

/** A trade's preview: every man and the team they went to. */
export function tradeCard(trade, { teamName = (id) => `Team ${id}`, playerName = () => '' } = {}) {
  if (!trade) return null;
  const name = (id) => {
    let n = '';
    try { n = playerName(id) || ''; } catch { n = ''; }
    return n || `Player ${id}`;
  };
  const team = (id) => {
    let n = '';
    try { n = teamName(id) || ''; } catch { n = ''; }
    return n || `Team ${id}`;
  };
  return {
    title: 'Trade',
    sub: `Week ${trade.week}`,
    rows: [
      ...(trade.toA || []).map((id) => ({ label: name(id), value: `to ${team(trade.a)}` })),
      ...(trade.toB || []).map((id) => ({ label: name(id), value: `to ${team(trade.b)}` })),
    ],
  };
}

// ------------------------------------------------------------------ drawing
//
// The Players page's graphs' frame (js/player-history.js, css `.pa-svg`): grey
// grid, dim ticks, the weeks along the bottom. One line per team in its fixed
// colour slot (js/charts.js: team i is always slot i). A picked team is drawn
// last and heavier, the rest dimmed, as the Stats charts do.

/** 0 up to a round top, and the ticks between (js/player-history.js `niceScale`). */
function scaleTo(max) {
  const top0 = Math.max(1, num(max) ?? 1);
  const step = [1, 2, 5, 10, 20, 50, 100, 200].find((s) => top0 / s <= 5) || 500;
  const top = Math.ceil(top0 / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  return { top, ticks };
}

/** A team's colour: its slot in the site's one palette, as on the Stats charts. */
export const colorOf = (slot) => SERIES_COLORS[Math.abs(Math.trunc(Number(slot) || 0)) % SERIES_COLORS.length];

/**
 * @param {Object} hist `teamValueHistory`'s answer
 * @param {Object} [o]
 * @param {number} [o.width]      the box's width in px; the svg is exactly this wide
 * @param {number} [o.height]
 * @param {*}      [o.highlight]  a team id drawn strongly (the rest dimmed), or null
 * @param {Array}  [o.trades]     `placeTrades`' answer
 * @returns {string} an svg, or '' when there is nothing to draw. Each point is a
 *   focusable `g.tv-pt[data-team][data-week]`, each trade a `g.tv-tr[data-trade]`
 *   (its index in `trades`) for the page to hang a preview off.
 */
export function chartSvg(hist, { width = 360, height = 240, highlight = null, trades = [] } = {}) {
  if (!hist || !Array.isArray(hist.weeks) || !hist.weeks.length || !Array.isArray(hist.teams)) return '';
  const drawn = hist.teams.filter((t) => t.points.length);
  if (!drawn.length) return '';
  const lit = highlight !== null && highlight !== undefined && drawn.some((t) => sameId(t.id, highlight)) ? highlight : null;
  const isLit = (id) => lit !== null && sameId(id, lit);

  const L = 30, R = 8, T = 16, B = 30;
  const w = Math.max(200, Math.round(num(Number(width)) ?? 360));
  const iw = w - L - R;
  const ih = height - T - B;
  const lo = hist.weeks[0];
  const hi = hist.weeks[hist.weeks.length - 1];
  // Half a week of room at each end, so a trade before the first week fits.
  const step = iw / (hi - lo + 1);
  const x = (wk) => L + (wk - lo + 0.5) * step;
  const { top, ticks } = scaleTo(Math.max(...drawn.flatMap((t) => t.points.map((p) => p.value))) * 1.08);
  const y = (v) => T + ih - (v / top) * ih;

  let g = '';
  for (const t of ticks) {
    g += `<line class="pa-grid" x1="${L}" x2="${w - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/>` +
      `<text class="pa-tick" x="${L - 5}" y="${(y(t) + 3.5).toFixed(1)}" text-anchor="end">${t}</text>`;
  }
  // Every week labelled while they fit, else every other one (the last always).
  const every = step < 18 ? 2 : 1;
  hist.weeks.forEach((wk, i) => {
    if (i % every && wk !== hi) return;
    if (every > 1 && wk !== hi && hi - wk < every) return;
    g += `<text class="pa-tick" x="${x(wk).toFixed(1)}" y="${T + ih + 13}" text-anchor="middle">${wk}</text>`;
  });
  g += `<text class="pa-axis" x="${(L + iw / 2).toFixed(1)}" y="${height - 3}" text-anchor="middle">Week</text>`;

  // The trades: under the lines, so a point is never hidden by one.
  let tr = '';
  (Array.isArray(trades) ? trades : []).forEach((t, i) => {
    if (!t || !Number.isFinite(t.x) || t.x < lo - 0.5 || t.x > hi + 0.5) return;
    const mine = lit !== null && (sameId(t.a, lit) || sameId(t.b, lit));
    const cls = lit === null ? '' : mine ? ' on' : ' dim';
    const cx = x(t.x).toFixed(1);
    const slots = [t.a, t.b].map((id) => hist.teams.find((q) => sameId(q.id, id))).filter(Boolean);
    const marks = slots.map((q, k) =>
      `<circle class="tv-mark" cx="${cx}" cy="${(T - 9 + k * 7).toFixed(1)}" r="2.6" style="fill:${colorOf(q.slot)}"/>`).join('');
    const label = `Trade, week ${t.week}: ${slots.map((q) => q.name).join(' and ')}`;
    tr += `<g class="pa-wk tv-tr${cls}" data-trade="${i}" tabindex="0" role="img" aria-label="${esc(label)}">` +
      `<rect class="pa-hit" x="${(x(t.x) - 7).toFixed(1)}" y="0" width="14" height="${T + ih}"/>` +
      `<line class="tv-trade${cls}" x1="${cx}" x2="${cx}" y1="${T}" y2="${T + ih}" stroke-dasharray="2 4"/>${marks}</g>`;
  });

  // A point's target: as big as a finger wants, but never as far as the trade
  // line half a week away, or the next week's point.
  const hitR = Math.max(6, Math.min(lit === null ? 8 : 12, step / 2 - 1)).toFixed(1);

  // The lines: the dimmed ones first, the picked team last, on top.
  const order = drawn.slice().sort((a, b) => (isLit(a.id) ? 1 : 0) - (isLit(b.id) ? 1 : 0));
  let lines = '';
  let dots = '';
  for (const t of order) {
    const cls = lit === null ? '' : isLit(t.id) ? ' on' : ' dim';
    const color = colorOf(t.slot);
    let d = '';
    let prev = null;
    for (const p of t.points) {
      d += `${prev !== null && p.week - prev === 1 ? 'L' : 'M'}${x(p.week).toFixed(1)},${y(p.value).toFixed(1)}`;
      prev = p.week;
    }
    lines += `<path class="tv-line${cls}" data-team="${esc(t.id)}" style="stroke:${color}" d="${d}"/>`;
    // A dimmed team is background: its dots are drawn, small, and are no target.
    for (const p of t.points) {
      const cx = x(p.week).toFixed(1);
      const cy = y(p.value).toFixed(1);
      if (cls === ' dim') {
        dots += `<circle class="tv-bg" cx="${cx}" cy="${cy}" r="2" style="fill:${color}"/>`;
        continue;
      }
      const label = `${t.name}, week ${p.week}${p.live ? ' (now)' : ''}: ${f1(p.value)}`;
      dots += `<g class="pa-pt tv-pt${cls}${p.live ? ' now' : ''}" data-team="${esc(t.id)}" data-week="${p.week}" tabindex="0" role="img" aria-label="${esc(label)}">` +
        `<circle class="pa-hit" cx="${cx}" cy="${cy}" r="${hitR}"/>` +
        `<circle class="pa-dot" cx="${cx}" cy="${cy}" r="${lit === null ? 3 : 4}" style="fill:${color}"/></g>`;
    }
  }
  // The league's average each week: the shared dashed line, over the lines and
  // under the dots, named at its last point.
  const avg = averageByWeek(hist);
  let ref = '';
  if (avg.size) {
    let d = '', prev = null, last = null;
    for (const [wk, v] of [...avg].sort((a, b) => a[0] - b[0])) {
      d += `${prev !== null && wk - prev === 1 ? 'L' : 'M'}${x(wk).toFixed(1)},${y(v).toFixed(1)}`;
      prev = wk; last = [wk, v];
    }
    if (avg.size === 1) d = `M${(x(last[0]) - 8).toFixed(1)},${y(last[1]).toFixed(1)}L${(x(last[0]) + 8).toFixed(1)},${y(last[1]).toFixed(1)}`;
    ref = refPath(d, 'ff-ref tv-avg') + refLabel(x(last[0]) - 4, y(last[1]) - 6, 'Avg', 'end');
  }
  return`<svg class="pa-svg tv-svg" viewBox="0 0 ${w} ${height}" width="${w}" height="${height}" role="group" aria-label="Team value by week">` +
    `${g}${tr}${lines}${ref}${dots}</svg>`;
}

// ------------------------------------------------------------------ the sample league
//
// The sample league has no saved copies (js/capture.js never keeps one for
// demo), so its copies are made here, in memory, from the sample league's own
// history: for each week N, that week's squads as the Decisions page has them
// (js/season.js `demoDecisionWorld`: the add/drops and the one trade), each man
// with the sample league's projection for every week from N to the end — then
// written by the real producer, js/capture.js `historyFrom`. The week under way
// uses the last decided week's squads (`demoNow`), each man at the Value the
// site prints for him today. Nothing is kept.

/**
 * The sample league's week under way, as `teamValueHistory`'s `now`: the squads
 * of the copy made for `nowWeek`, each man at today's Value (`lookup`, js/season.js
 * `fetchPlayerValues().lookup`) — or, for a man no squad holds today (the
 * sample league's pages and its Decisions history are two generated worlds), at
 * his Value off that copy.
 */
export function demoNow({ copies, base, lookup, nowWeek }) {
  const rec = (Array.isArray(copies) ? copies : []).find((r) => r && Number(r.week) === Number(nowWeek));
  if (!rec) return null;
  const teams = [];
  for (const [id, t] of teamValueAt(rec, base)) {
    teams.push({
      id,
      players: t.players.map((p) => {
        let v = null;
        try { v = typeof lookup === 'function' ? num(lookup(p.id)) : null; } catch { v = null; }
        return { ...p, value: v ?? p.value };
      }),
    });
  }
  return teams.length ? { week: Number(nowWeek), teams } : null;
}

/**
 * @param {Object} o
 * @param {Object} o.world        `season.fetchDecisionWorld({ demo: true })`
 * @param {Map<number, {teams:Array, agents:Array}>} o.later the weeks still to
 *        play: js/demo-rosters.js's squads and free agents for each
 * @param {Function} o.historyFrom js/capture.js `historyFrom`
 * @param {number} o.nowWeek      the week under way
 * @returns {Array} copies in the saved shape, weeks 1 to `nowWeek`
 */
export function demoCopies({ world, later, historyFrom, nowWeek }) {
  const out = [];
  try {
    if (!world || !(world.rosters instanceof Map) || !(later instanceof Map) || typeof historyFrom !== 'function') return out;
    const past = [...world.rosters.keys()].map(Number).sort((a, b) => a - b);
    const ahead = [...later.keys()].map(Number).sort((a, b) => a - b);
    if (!past.length) return out;
    const lastPast = past[past.length - 1];
    const end = Number.isFinite(Number(nowWeek)) ? Number(nowWeek) : lastPast;
    const all = [...new Set([...past, ...ahead])].sort((a, b) => a - b);

    // Each man's projection in each week still to play, squad or wire.
    const aheadProj = new Map(); // week -> playerId -> projected
    for (const w of ahead) {
      const m = new Map();
      const got = later.get(w) || {};
      for (const p of got.agents || []) if (p) m.set(p.playerId, num(p.projected));
      for (const t of got.teams || []) for (const p of (t && t.players) || []) if (p) m.set(p.playerId, num(p.projected));
      aheadProj.set(w, m);
    }
    const projOf = (id, w) => {
      if (aheadProj.has(w)) return aheadProj.get(w).get(id) ?? null;
      const man = world.players instanceof Map ? world.players.get(id) : null;
      const cell = man && man.byWeek ? man.byWeek[w] : null;
      return cell ? num(cell.projected) : null;
    };

    for (const week of all) {
      if (week > end) break;
      const squads = world.rosters.get(Math.min(week, lastPast)) || world.rosters.get(String(Math.min(week, lastPast)));
      if (!Array.isArray(squads) || !squads.length) continue;
      const weeks = all.filter((w) => w >= week);
      const weekTeams = new Map(weeks.map((w) => [w, squads.map((t) => ({
        id: t.id,
        players: (t.players || []).map((p) => ({
          playerId: p.playerId, name: p.name, position: p.position, proTeam: p.proTeam,
          lineupSlotId: p.lineupSlotId ?? null, injuryStatus: p.injuryStatus, projected: projOf(p.playerId, w), done: false,
        })),
      }))]));
      const rows = historyFrom(weekTeams, weeks);
      if (!rows || rows.weeks[0] !== week) continue;
      out.push({ v: 1, leagueId: 'demo', season: null, week, takenAt: null, ...rows });
    }
  } catch { /* the copies made so far stand */ }
  return out;
}
