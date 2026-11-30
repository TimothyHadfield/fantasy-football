// The Summary page's "Over time" graphs: the maths and the drawing, with no
// page in it (tests/test-summary-trend.mjs).
//
// Tim, 2026-11-29: "in the summary section, add graphs that show graphs that
// show how user's place or other things have changed over time throughout the
// week." Read as week by week through the season: one line per manager, a
// point after each week.
//
// ONE NUMBER, ONE FUNCTION. Nothing here invents a figure:
//   Place      the site's standings order — `capture.standingsKey`, wins (a tie
//              half a win) then points for — over the finished weeks' real
//              scores. Not ESPN's playoff seed where a league splits ties head
//              to head.
//   LUCK       `luckThrough`, which IS the Summary table's LUCK (the page's
//              `buildView` calls it), over the weeks counted.
//   Title %,   handed in by the page from the same season simulation the table
//   Playoff %  prints, as of each week.
// A week with no figure is a GAP in the line (`v: null`), never a point.
//
// The drawing is the house SVG line graph (js/player-history.js: `.pa-svg`,
// `.pa-grid`, `.pa-tick`, `.pa-axis`), with its own `.st-` marks for ten lines.

import * as capture from './capture.js';
import { computeLeagueStats } from './stats.js';
import { pct } from './summary-table.js';

/** The four graphs, in the switch's order. */
export const METRICS = [
  { key: 'place', label: 'Place' },
  { key: 'title', label: 'Title %' },
  { key: 'playoffs', label: 'Playoff %' },
  { key: 'luck', label: 'Luck' },
];

const labelOf = (metric) => (METRICS.find((m) => m.key === metric) || METRICS[0]).label;

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

// ------------------------------------------------------------------ the maths

/** The weeks up to `through` in which every game is final. */
export function finishedWeeks(data, through) {
  return (data?.weeks || []).filter((w) => {
    if (w > through) return false;
    const games = (data.byWeek.get(w) || []).filter((g) => g.awayId !== null && g.awayId !== undefined);
    return games.length > 0 && games.every((g) => capture.gameState(g) === 'final');
  });
}

/**
 * Where every team stands after `week`: Map(teamId -> place), 1 = first.
 *
 * Final games of weeks 1..week, ordered by `capture.standingsKey` — the order
 * the simulation seeds by and the standings tables print.
 */
export function placesAfter(data, week) {
  const rec = new Map(data.teams.map((t) => [t.id, { w: 0, l: 0, t: 0, pf: 0 }]));
  for (const g of data.games) {
    if (g.week > week || g.homeId == null || g.awayId == null) continue;
    const h = rec.get(g.homeId);
    const a = rec.get(g.awayId);
    const winner = capture.winnerOf(g);
    if (!h || !a || !winner) continue;
    h.pf += Number(g.homeScore) || 0;
    a.pf += Number(g.awayScore) || 0;
    if (winner === 'home') { h.w++; a.l++; }
    else if (winner === 'away') { a.w++; h.l++; }
    else { h.t++; a.t++; }
  }
  const order = [...rec].sort((x, y) =>
    capture.standingsKey(y[1], y[1].pf) - capture.standingsKey(x[1], x[1].pf));
  return new Map(order.map(([id], i) => [id, i + 1]));
}

/**
 * LUCK over the games of weeks 1..through — the Summary table's own number.
 *
 * `luckScore` is the sheet's LUCK column out of js/stats.js. The league-average
 * term inside it is computed from the games handed in, so restricting to weeks
 * 1..N gives LUCK AS OF week N rather than the season's answer with rows
 * removed. A manager with no banked game has no LUCK (null): stats.js averages
 * an empty season to 0, which is not a score.
 *
 * @param {{season, name, isDemo, teams, played}} L the page's league
 * @returns {{banked, weeksPlayed, stats, luckById, luckMarginById}}
 */
export function luckThrough(L, through) {
  const banked = L.played.filter((g) => g.week <= through);
  const weeksPlayed = new Set(banked.map((g) => g.week)).size;
  const stats = computeLeagueStats({
    season: L.season, name: L.name, isDemo: L.isDemo,
    weeks: weeksPlayed, teams: L.teams, games: banked, injuries: [],
  });
  const has = (t) => t.weekly.length > 0;
  return {
    banked,
    weeksPlayed,
    stats,
    luckById: new Map(stats.teams.map((t) => [t.id, has(t) ? t.luckScore : null])),
    luckMarginById: new Map(stats.teams.map((t) => [t.id, has(t) ? t.margins?.luckScore ?? null : null])),
  };
}

/**
 * One line per team. `valueAt(week)` hands back Map(teamId -> number) for a
 * week it has a figure for, and null (or a Map without the team) for one it
 * has not: that week is a gap.
 *
 * @returns {Array<{id, name, pts: Array<{week:number, v:number|null}>}>}
 */
export function seriesOf(teams, weeks, valueAt) {
  const maps = weeks.map((w) => valueAt(w) || null);
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    pts: weeks.map((w, i) => {
      const v = maps[i] ? maps[i].get(t.id) : null;
      return { week: w, v: typeof v === 'number' && Number.isFinite(v) ? v : null };
    }),
  }));
}

// ------------------------------------------------------------------ the words

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. */
export function ordinal(n) {
  const k = Math.round(n);
  const t = k % 100;
  const s = t >= 11 && t <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][k % 10] || 'th';
  return `${k}${s}`;
}

const round1 = (v) => Number(v.toFixed(1)) + 0;
const signed1 = (r) => `${r > 0 ? '+' : ''}${r.toFixed(1)}`;

/** A figure as the Summary table prints it. */
export function figureText(metric, v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (metric === 'place') return ordinal(v);
  if (metric === 'luck') return signed1(round1(v));
  return pct(v) ?? '—';
}

/**
 * How a figure moved between two weeks, or null when either is missing.
 *
 * A printed difference is its two printed ends subtracted: each end is rounded
 * the way it is printed first, then the sign is taken.
 */
export function changeText(metric, prev, now) {
  const real = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!real(prev) || !real(now)) return null;
  if (metric === 'place') {
    const d = Math.round(prev) - Math.round(now);
    return d > 0 ? `up ${d}` : d < 0 ? `down ${-d}` : 'no change';
  }
  if (metric === 'luck') return signed1(round1(round1(now) - round1(prev)));
  const d = Math.round(now * 100) - Math.round(prev * 100);
  return `${d > 0 ? '+' : ''}${d}`;
}

/**
 * The house preview (js/pop.js) for one point: who, which week, the figure,
 * and how it moved since the last week that has one.
 */
export function pointSpec({ metric, name, week, v, prev = null, prevWeek = null, of = null }) {
  const rows = [{
    label: labelOf(metric),
    value: metric === 'place' && of ? `${figureText(metric, v)} of ${of}` : figureText(metric, v),
  }];
  const moved = changeText(metric, prev, v);
  if (moved !== null && prevWeek !== null) rows.push({ label: `Since week ${prevWeek}`, value: moved });
  return { title: name, sub: `After week ${week}`, rows };
}

// ------------------------------------------------------------------ the drawing

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];

/** The y axis for a metric: `y(v)`, and the ticks as `{ at, text, zero? }`. */
function scaleFor(metric, series, T, ih) {
  const vals = series.flatMap((s) => s.pts.map((p) => p.v)).filter((v) => v !== null);
  if (metric === 'place') {
    const n = Math.max(series.length, ...vals);
    const gap = n > 1 ? ih / (n - 1) : ih;
    const every = gap < 12 ? 2 : 1;
    const ticks = [];
    for (let p = 1; p <= n; p++) if ((p - 1) % every === 0 || p === n) ticks.push({ at: p, text: String(p) });
    // 1st at the top.
    return { y: (v) => T + (n > 1 ? ((v - 1) / (n - 1)) * ih : ih / 2), ticks };
  }
  if (metric === 'luck') {
    const lo0 = Math.min(0, ...vals);
    const hi0 = Math.max(0, ...vals);
    const span = Math.max(1, hi0 - lo0);
    const step = STEPS.find((s) => span / s <= 6) || 1000;
    const lo = Math.floor(lo0 / step) * step;
    const hi = Math.max(lo + step, Math.ceil(hi0 / step) * step);
    const ticks = [];
    for (let v = lo; v <= hi + 1e-9; v += step) ticks.push({ at: v, text: `${v > 0 ? '+' : ''}${v}`, zero: v === 0 });
    return { y: (v) => T + ih - ((v - lo) / (hi - lo)) * ih, ticks };
  }
  // A chance, drawn in percent from 0.
  const max = Math.max(1, ...vals.map((v) => v * 100));
  const step = [1, 2, 5, 10, 20, 25].find((s) => max / s <= 5) || 25;
  const top = Math.min(100, Math.ceil(max / step) * step);
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push({ at: v / 100, text: `${v}%` });
  return { y: (v) => T + ih - ((v * 100) / top) * ih, ticks };
}

/**
 * One line per manager across the weeks, in the house graph style.
 *
 * Each point is a focusable `g.st-pt[data-team][data-week]` the page hangs its
 * preview off. `mine` (the reader's own team) and `hi` (a highlighted one) are
 * drawn heavier and last; with either set, every other line is dimmed.
 *
 * @param {Array} series `seriesOf(...)`
 * @param {{metric:string, width?:number, height?:number, mine?:*, hi?:*}} o
 * @returns {string} svg markup, or '' when there is no point to draw
 */
export function trendSvg(series, { metric = 'place', width = 360, height = 240, mine = null, hi = null } = {}) {
  if (!series.length || !series.some((s) => s.pts.some((p) => p.v !== null))) return '';
  const weeks = series[0].pts.map((p) => p.week);
  const L = 36, R = 10, T = 10, B = 30;
  const w = Math.max(240, Math.round(width));
  const iw = w - L - R;
  const ih = height - T - B;
  const lo = weeks[0];
  const last = weeks[weeks.length - 1];
  const x = (wk) => L + (last === lo ? iw / 2 : ((wk - lo) / (last - lo)) * iw);
  const { y, ticks } = scaleFor(metric, series, T, ih);

  let g = '';
  for (const t of ticks) {
    const ty = y(t.at).toFixed(1);
    g += `<line class="pa-grid${t.zero ? ' st-zero' : ''}" x1="${L}" x2="${w - R}" y1="${ty}" y2="${ty}"/>` +
      `<text class="pa-tick" x="${L - 5}" y="${(y(t.at) + 3.5).toFixed(1)}" text-anchor="end">${t.text}</text>`;
  }
  const every = iw / Math.max(1, weeks.length - 1) < 18 ? 2 : 1;
  weeks.forEach((wk, i) => {
    if (i % every && wk !== last) return;
    g += `<text class="pa-tick" x="${x(wk).toFixed(1)}" y="${T + ih + 13}" text-anchor="middle">${wk}</text>`;
  });
  g += `<text class="pa-axis" x="${L + iw / 2}" y="${height - 3}" text-anchor="middle">Week</text>`;

  const focus = mine !== null || hi !== null;
  const same = (a, b) => a !== null && b !== null && String(a) === String(b);
  // Dimmed lines first, the reader's own next, the highlighted one on top.
  const rank = (s) => (same(s.id, hi) ? 2 : same(s.id, mine) ? 1 : 0);
  const order = series.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s));

  let lines = '';
  let dots = '';
  for (const { s, i } of order) {
    const marks = `${same(s.id, mine) ? ' mine' : ''}${same(s.id, hi) ? ' hi' : ''}` +
      `${focus && !same(s.id, mine) && !same(s.id, hi) ? ' dim' : ''}`;
    const color = `var(--series-${(i % 10) + 1})`;
    let d = '';
    let open = false;
    let prev = null;
    let prevWeek = null;
    for (const p of s.pts) {
      if (p.v === null) { open = false; continue; }
      const cx = x(p.week).toFixed(1);
      const cy = y(p.v).toFixed(1);
      d += `${open ? 'L' : 'M'}${cx},${cy}`;
      open = true;
      const label = `${s.name}, week ${p.week}: ${labelOf(metric)} ${figureText(metric, p.v)}`;
      dots += `<g class="st-pt${marks}" data-team="${esc(s.id)}" data-week="${p.week}"` +
        `${prev !== null ? ` data-prev="${prevWeek}"` : ''} tabindex="0" role="img" aria-label="${esc(label)}">` +
        `<circle class="pa-hit" cx="${cx}" cy="${cy}" r="11"/>` +
        `<circle class="st-dot" cx="${cx}" cy="${cy}" r="${marks && !/dim/.test(marks) ? 3.5 : 2.5}" style="fill:${color}"/></g>`;
      prev = p.v;
      prevWeek = p.week;
    }
    if (d) lines += `<path class="st-line${marks}" data-team="${esc(s.id)}" style="stroke:${color}" d="${d}"/>`;
  }

  // `st-picked`: a team was picked out by name, so the rest step further back
  // than they do behind the reader's own line alone.
  return `<svg class="pa-svg st-svg${hi !== null ? ' st-picked' : ''}" viewBox="0 0 ${w} ${height}" width="${w}" height="${height}" role="group" ` +
    `aria-label="${esc(labelOf(metric))} by week">${g}${lines}${dots}</svg>`;
}
