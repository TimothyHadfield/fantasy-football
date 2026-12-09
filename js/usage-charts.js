// The Player lab's drawings, displays 1 to 10 (player.html, js/player-lab-page.js).
//
// Each function takes numbers already worked out by js/usage.js and returns
// MARKUP: a table or an inline SVG as a string, no DOM, so a headless suite can
// read it. Every mark a reader can point at carries `hit(spec)`, the attributes
// of a house stat card (js/pop.js): a hover card under a mouse, a bottom sheet
// under a thumb. Nothing here moves or resizes when it is touched.
//
// Colour: the site's one red -> green scale (js/heat.js, +/-1 SD) wherever a
// number is good or bad; plain series colours for things that are neither.

import { heatScale, heatOf, heatMarkHtml, ordinal } from './heat.js';
import { niceScale } from './player-history.js';
import { refLine, refLabel, meanOf } from './charts.js';
import * as U from './usage.js';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f1 = (v) => { const r = Number(v.toFixed(1)); return (Object.is(r, -0) ? 0 : r).toFixed(1); };
const whole = (v) => String(Math.round(v));
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${f1(Math.abs(v))}`;
const px = (v) => v.toFixed(1);
const DOT = '<span class="muted">·</span>';

const svg = (w, h, body, label) =>
  `<svg class="lab-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;

/** AN AVERAGE ACROSS THE PLOT (2026-12-09): the site's one dashed line
 *  (js/charts.js `refLine`) at height `y`, named at its right end. */
const avgRule = (x1, x2, y, text) => refLine(x1, y, x2, y, 'ff-ref lab-avg') + refLabel(x2 - 2, y - 4, text, 'end');

/** The class of a mark on the red/green scale, from a js/heat.js reading. */
const toneOf = (h) => (!h || !h.dir || !h.step ? 'lab-0' : `lab-${h.dir > 0 ? 'up' : 'dn'}-${h.step}`);
/** "3rd of 38": a place as words. */
export const placeText = (p, noun = '') => (p ? `${ordinal(p.rank)}${p.tied ? ' (tied)' : ''} of ${p.n}${noun ? ` ${noun}` : ''}` : '—');

// ============================================================ 1. usage log

const SKILL_ROWS = [
  { label: 'Carries', of: (u) => u.car },
  { label: 'Rush yards', of: (u) => u.ruYd },
  { label: 'Yards per carry', ratio: 'ypc' },
  { label: 'Targets', of: (u) => u.tgt },
  { label: 'Catches', of: (u) => u.rec },
  { label: 'Rec yards', of: (u) => u.reYd },
  { label: 'Yards after catch', of: (u) => u.yac },
  { label: 'First downs', of: (u) => u.fdRu + u.fdRe },
];
const QB_ROWS = [
  { label: 'Attempts', of: (u) => u.patt },
  { label: 'Completions', of: (u) => u.cmp },
  { label: 'Pass yards', of: (u) => u.paYd },
  { label: 'Pass TDs', of: (u) => u.paTd },
  { label: 'Interceptions', of: (u) => u.int },
  { label: 'Sacks', of: (u) => u.sack },
  { label: 'Carries', of: (u) => u.car },
  { label: 'Rush yards', of: (u) => u.ruYd },
];
/** A copy read off the usage file alone (`partial`) has carries, targets, catches and yards only. */
export const logRows = (pos, partial = false) => (partial
  ? SKILL_ROWS.slice(0, pos === 'QB' ? 3 : 6)
  : pos === 'QB' ? QB_ROWS : SKILL_ROWS);

/** Weeks across, eight counts down, each cell its number over a bar of its share of his best week. */
export function usageLog({ P, weeks, tot, hit, partial = false }) {
  const rows = logRows(P.pos, partial);
  const valueOf = (row, u) => (row.ratio ? U.weekRatio(row.ratio, u) : row.of(u));
  const textOf = (row, v) => (v === null ? '—' : row.ratio ? f1(v) : whole(v));
  const cardOf = new Map();
  for (const wk of weeks) {
    const x = P.w[wk];
    if (!x || !x.u) continue;
    cardOf.set(wk, hit({
      title: `${P.name}`, sub: `Week ${wk}`,
      rows: rows.map((row) => ({ label: row.label, value: textOf(row, valueOf(row, x.u)) })),
      foot: `${f1(x.pts)} points that week. Source: ${partial ? 'nflverse usage file' : 'ESPN box score'}.`,
    }));
  }
  const head = `<thead><tr><th class="name">Week</th>${weeks.map((wk) => `<th>${wk}</th>`).join('')}<th class="lab-sum">Season</th></tr></thead>`;
  const body = rows.map((row) => {
    const vals = weeks.map((wk) => (P.w[wk] && P.w[wk].u ? valueOf(row, P.w[wk].u) : undefined));
    const top = Math.max(0, ...vals.filter((v) => typeof v === 'number'));
    const cells = weeks.map((wk, i) => {
      const v = vals[i];
      if (v === undefined) return `<td class="lab-out">${DOT}</td>`;
      const fill = v !== null && top > 0 ? Math.max(0, v) / top : 0;
      return `<td class="lab-cell"${cardOf.get(wk)} style="--f:${fill.toFixed(3)}"><span>${textOf(row, v)}</span></td>`;
    }).join('');
    const season = row.ratio
      ? (tot[U.FIGURES[row.ratio].den] > 0 ? f1(tot[U.FIGURES[row.ratio].num] / tot[U.FIGURES[row.ratio].den]) : '—')
      : whole(row.of(tot));
    return `<tr><td class="name">${esc(row.label)}</td>${cells}<td class="lab-sum">${season}</td></tr>`;
  }).join('');
  return `<div class="table-scroll"><table class="lab-log">${head}<tbody>${body}</tbody></table></div>`;
}

// ====================================================== 2. opportunity grid

/** What the grid can show. A quarterback's "touches" are his attempts plus carries. */
export const GRID_MODES = {
  tgt: { label: 'Targets', of: (u) => u.tgt },
  patt: { label: 'Attempts', of: (u) => u.patt },
  car: { label: 'Carries', of: (u) => u.car },
  touch: { label: 'Touches', of: (u, pos) => U.touchesOf(u, pos) },
  yards: { label: 'Yards', of: (u, pos) => U.yardsOf(u, pos) },
};
export const gridModes = (pos, partial = false) => (pos === 'QB'
  ? (partial ? ['car'] : ['patt', 'car', 'touch', 'yards'])
  : ['tgt', 'car', 'touch', 'yards']);

/**
 * Players down, weeks across. `rows`: `[{ P, rank, me }]`, already in order.
 * Colour is one scale over every cell shown.
 */
export function heatGrid({ rows, weeks, mode, hit, href }) {
  const m = GRID_MODES[mode];
  const cell = (P, wk) => (P.w[wk] && P.w[wk].u ? m.of(P.w[wk].u, P.pos) : null);
  const all = [];
  for (const r of rows) for (const wk of weeks) { const v = cell(r.P, wk); if (v !== null) all.push(v); }
  const scale = heatScale(all, { fmt: (v) => f1(v) });
  const head = `<thead><tr><th class="name">Player</th>${weeks.map((wk) => `<th>${wk}</th>`).join('')}<th class="lab-sum">Avg</th></tr></thead>`;
  const body = rows.map((r) => {
    let sum = 0, n = 0;
    const cells = weeks.map((wk) => {
      const v = cell(r.P, wk);
      if (v === null) return `<td class="lab-out">${DOT}</td>`;
      sum += v; n += 1;
      const h = heatOf(v, scale, { what: 'the players shown' });
      const u = r.P.w[wk].u;
      const spec = {
        title: r.P.name, sub: `Week ${wk}`,
        rows: gridModes(r.P.pos).map((k) => ({ label: GRID_MODES[k].label, value: whole(GRID_MODES[k].of(u, r.P.pos)) })),
        foot: h ? `${m.label}: ${h.words}` : '',
      };
      return `<td class="${h ? h.cls : ''}"${hit(spec)}>${whole(v)}${heatMarkHtml(h)}</td>`;
    }).join('');
    const name = `<a href="${esc(href(r.P.id))}" data-lab-p="${r.P.id}" title="${esc(`${ordinal(r.rank)} at ${r.P.pos} by ${m.label.toLowerCase()} a game`)}">${esc(r.P.name)}</a>`;
    return `<tr${r.me ? ' class="lab-me"' : ''}><td class="name">${name}</td>${cells}<td class="lab-sum">${n ? f1(sum / n) : '—'}</td></tr>`;
  }).join('');
  return { html: `<div class="table-scroll"><table class="lab-heat">${head}<tbody>${body}</tbody></table></div>`, scale };
}

// ======================================================== 3. usage vs points

/**
 * Dots: x a game against points a game, one per player of the position, with
 * the least-squares line through them. `points`: `[{ id, name, team, x, y, g, tone }]`
 * where tone is '' | 'me' | 'c1' | 'c2'.
 */
export function usageScatter({ points, fit, xLabel, yLabel = 'Points a game', width = 340, hit, href }) {
  if (points.length < 3) return '<p class="lab-empty">Not enough players with three games yet.</p>';
  const W = Math.max(260, Math.round(width));
  const H = Math.round(Math.min(300, Math.max(220, W * 0.62)));
  const L = 34, R = 12, T = 10, B = 34;
  const xs = niceScale(Math.max(...points.map((p) => p.x)));
  const ys = niceScale(Math.max(...points.map((p) => p.y)));
  const X = (v) => L + (v / xs.top) * (W - L - R);
  const Y = (v) => T + (1 - v / ys.top) * (H - T - B);
  let g = '';
  for (const t of ys.ticks) g += `<line class="lab-grid" x1="${L}" x2="${W - R}" y1="${px(Y(t))}" y2="${px(Y(t))}"/><text class="lab-axis" x="${L - 5}" y="${px(Y(t) + 3.5)}" text-anchor="end">${t}</text>`;
  for (const t of xs.ticks) g += `<text class="lab-axis" x="${px(X(t))}" y="${H - B + 14}" text-anchor="middle">${t}</text>`;
  g += `<text class="lab-axis lab-axis-name" x="${px(L + (W - L - R) / 2)}" y="${H - 4}" text-anchor="middle">${esc(xLabel)}</text>`;
  if (fit) {
    // The line, cut to the plot: where it leaves through the floor or the roof it stops.
    const at = (x) => fit.intercept + fit.slope * x;
    let x0 = Math.min(...points.map((p) => p.x)), x1 = Math.max(...points.map((p) => p.x));
    const clip = (x) => {
      const y = at(x);
      if (y < 0 && fit.slope) return -fit.intercept / fit.slope;
      if (y > ys.top && fit.slope) return (ys.top - fit.intercept) / fit.slope;
      return x;
    };
    x0 = clip(x0); x1 = clip(x1);
    g += `<line class="lab-fit" x1="${px(X(x0))}" y1="${px(Y(at(x0)))}" x2="${px(X(x1))}" y2="${px(Y(at(x1)))}"/>`;
  }
  // The position's averages, across and up: a dashed cross, so each quarter
  // reads as more or less used, scoring more or less than the position.
  const ax = meanOf(points.map((p) => p.x));
  const ay = meanOf(points.map((p) => p.y));
  g += refLine(X(ax), T, X(ax), H - B, 'ff-ref lab-avg') +
    refLabel(X(ax) + 3, T + 9, 'Avg', 'start') +
    avgRule(L, W - R, Y(ay), 'Avg');
  const order = [...points].sort((a, b) => (a.tone ? 1 : 0) - (b.tone ? 1 : 0));
  for (const p of order) {
    const rows = [
      { label: xLabel, value: f1(p.x) },
      { label: yLabel, value: f1(p.y) },
      { label: 'Position avg', value: `${f1(ax)} · ${f1(ay)}` },
    ];
    if (fit) rows.push({ label: 'Line at that usage', value: f1(fit.intercept + fit.slope * p.x) }, { label: 'Against the line', value: signed(p.y - (fit.intercept + fit.slope * p.x)) });
    const spec = { title: p.name, sub: p.team, rows, foot: `${p.g} games played.`, href: href(p.id), hrefLabel: 'Open in lab' };
    g += `<g${hit(spec, `lab-pt${p.tone ? ` ${p.tone}` : ''}`)} data-lab-p="${p.id}">` +
      `<circle class="lab-pt-hit" cx="${px(X(p.x))}" cy="${px(Y(p.y))}" r="10"/>` +
      `<circle class="lab-pt-dot" cx="${px(X(p.x))}" cy="${px(Y(p.y))}" r="${p.tone ? 5.5 : 3.5}"/></g>`;
  }
  const me = points.find((p) => p.tone === 'me');
  if (me) {
    const right = X(me.x) < W - 110;
    g += `<text class="lab-pt-name" x="${px(X(me.x) + (right ? 9 : -9))}" y="${px(Y(me.y) - 8)}" text-anchor="${right ? 'start' : 'end'}">${esc(me.name)}</text>`;
  }
  return svg(W, H, g, `${xLabel} against ${yLabel.toLowerCase()}, one dot per player`);
}

// ============================================================ 4. efficiency

/**
 * Bars against the position's middle. `items`: `[{ key, value, text, middle,
 * top, place, heat, basis, group }]` (heat is a js/heat.js reading or null).
 */
export function efficiencyBars({ items, hit, noun }) {
  const rows = items.map((it) => {
    const f = U.FIGURES[it.key];
    const has = it.value !== null;
    const span = it.top > 0 ? it.top : 1;
    const fill = has ? Math.max(0, Math.min(1, it.value / span)) : 0;
    const mid = it.middle !== null ? Math.max(0, Math.min(1, it.middle / span)) : null;
    const tone = f.plain ? 'lab-plain' : toneOf(it.heat);
    const spec = {
      title: f.label,
      rows: [
        { label: 'His', value: it.text },
        { label: `Middle ${noun}`, value: it.middle === null ? '—' : U.figureText(it.key, it.middle) },
        { label: 'Rank', value: placeText(it.place) },
      ],
      foot: has ? `${it.basis}. ${it.group}.` : it.need,
    };
    return `<div class="lab-eff-row"${hit(spec)}>` +
      `<span class="lab-eff-l">${esc(f.label)}</span>` +
      `<span class="lab-eff-track"><i class="lab-eff-fill ${tone}" style="width:${(fill * 100).toFixed(1)}%"></i>` +
      `${mid === null ? '' : `<i class="lab-eff-mid" style="left:${(mid * 100).toFixed(1)}%"></i>`}</span>` +
      `<b class="lab-eff-v">${esc(it.text)}</b>` +
      `<small class="lab-eff-m">${it.middle === null ? '' : `mid ${esc(U.figureText(it.key, it.middle))}`}</small></div>`;
  }).join('');
  return `<div class="lab-eff">${rows}</div>`;
}

// ============================================== 5. where the points come from

export const SOURCES = [
  { key: 'yards', label: 'Yardage' },
  { key: 'catches', label: 'Catches' },
  { key: 'tds', label: 'Touchdowns' },
  { key: 'other', label: 'Other' },
];

/** One stacked bar a week: yardage, catches, touchdowns, other. Negative parts hang below zero. */
export function sourcesBars({ P, weeks, width = 340, hit }) {
  const W = Math.max(260, Math.round(width));
  const H = Math.round(Math.min(260, Math.max(200, W * 0.52)));
  const L = 30, R = 8, T = 10, B = 24;
  let hi = 1, lo = 0;
  for (const wk of weeks) {
    const s = P.w[wk] && P.w[wk].split;
    if (!s) continue;
    let up = 0, down = 0;
    for (const { key } of SOURCES) { if (s[key] >= 0) up += s[key]; else down += s[key]; }
    hi = Math.max(hi, up); lo = Math.min(lo, down);
  }
  const ys = niceScale(hi);
  const step = ys.ticks[1] - ys.ticks[0];
  const bottom = lo < 0 ? -Math.ceil(-lo / step) * step : 0;
  const Y = (v) => T + ((ys.top - v) / (ys.top - bottom)) * (H - T - B);
  const band = (W - L - R) / weeks.length;
  const bw = Math.max(6, Math.min(34, band * 0.68));
  let g = '';
  for (let t = bottom; t <= ys.top + 1e-9; t += step) {
    g += `<line class="lab-grid${t === 0 ? ' lab-zero' : ''}" x1="${L}" x2="${W - R}" y1="${px(Y(t))}" y2="${px(Y(t))}"/><text class="lab-axis" x="${L - 5}" y="${px(Y(t) + 3.5)}" text-anchor="end">${t}</text>`;
  }
  const every = band < 17 ? 2 : 1;
  // His average score over the weeks drawn (a dashed line across the bars).
  const avg = meanOf(weeks.map((wk) => (P.w[wk] && P.w[wk].split ? P.w[wk].pts : null)));
  weeks.forEach((wk, i) => {
    const cx = L + band * (i + 0.5);
    const x = P.w[wk];
    const played = Boolean(x && x.split);
    if (i % every === 0) g += `<text class="lab-axis${played ? '' : ' lab-axis-out'}" x="${px(cx)}" y="${H - B + 14}" text-anchor="middle">${wk}</text>`;
    if (!played) return;
    let up = 0, down = 0, bars = '';
    for (const { key } of SOURCES) {
      const v = x.split[key];
      if (!v) continue;
      const from = v > 0 ? up : down;
      const to = from + v;
      if (v > 0) up = to; else down = to;
      const y0 = Y(Math.max(from, to)), y1 = Y(Math.min(from, to));
      bars += `<rect class="lab-src lab-src-${key}" x="${px(cx - bw / 2)}" y="${px(y0)}" width="${px(bw)}" height="${px(Math.max(0.8, y1 - y0))}"/>`;
    }
    const spec = {
      title: P.name, sub: `Week ${wk}`,
      rows: SOURCES.map(({ key, label }) => ({ label, value: f1(x.split[key]) })),
      total: { label: 'Score', value: f1(x.pts) },
      foot: `Counts times this league’s scoring.${avg === null ? '' : ` His avg ${f1(avg)} a game.`}`,
    };
    g += `<g${hit(spec, 'lab-bar')}><rect class="lab-bar-hit" x="${px(cx - band / 2)}" y="${T}" width="${px(band)}" height="${H - T - B}"/>${bars}</g>`;
  });
  if (avg !== null) g += avgRule(L, W - R, Y(avg), `Avg ${f1(avg)}`);
  return svg(W, H, g, 'Points by source, one bar a week');
}

// ================================================================ 6. radar

/**
 * Two or three players on one web. `players`: `[{ name, tone, axes: [{ key,
 * text, place }] }]`, the same axes in the same order for each. An axis is the
 * player's rank within his position: the rim is the best, the centre the worst.
 */
export function radar({ players, noun, width = 340, hit }) {
  const first = players[0];
  if (!first) return '';
  const n = first.axes.length;
  const W = Math.max(260, Math.round(Math.min(width, 460)));
  const H = Math.round(W * 0.86);
  const cx = W / 2, cy = H / 2 + 2;
  const Rr = Math.min(W / 2 - 62, H / 2 - 26);
  const at = (i, f) => {
    const a = -Math.PI / 2 + (i / n) * 2 * Math.PI;
    return [cx + Math.cos(a) * Rr * f, cy + Math.sin(a) * Rr * f];
  };
  let g = '';
  for (const ring of [0.25, 0.5, 0.75, 1]) {
    g += `<polygon class="lab-grid lab-ring" points="${Array.from({ length: n }, (_, i) => at(i, ring).map(px).join(',')).join(' ')}"/>`;
  }
  for (let i = 0; i < n; i += 1) {
    const [x, y] = at(i, 1);
    const [tx, ty] = at(i, 1.13);
    const side = Math.abs(tx - cx) < 8 ? 'middle' : tx > cx ? 'start' : 'end';
    g += `<line class="lab-grid" x1="${px(cx)}" y1="${px(cy)}" x2="${px(x)}" y2="${px(y)}"/>` +
      `<text class="lab-axis lab-axis-name" x="${px(tx)}" y="${px(ty + 4)}" text-anchor="${side}">${esc(U.FIGURES[first.axes[i].key].label)}</text>`;
  }
  // Rank as a share of the way out: 1st of n is the rim, last is the centre.
  const reach = (p) => (p && p.n > 1 ? 1 - (p.rank - 1) / (p.n - 1) : p ? 1 : 0);
  for (const pl of [...players].reverse()) {
    const pts = pl.axes.map((a, i) => at(i, Math.max(0.03, reach(a.place))));
    g += `<polygon class="lab-web ${pl.tone}" points="${pts.map((p) => p.map(px).join(',')).join(' ')}"/>`;
  }
  for (const pl of players) {
    pl.axes.forEach((a, i) => {
      const [x, y] = at(i, Math.max(0.03, reach(a.place)));
      const f = U.FIGURES[a.key];
      const spec = {
        title: pl.name, sub: f.label,
        rows: [{ label: f.per === 'g' ? `${f.label} a game` : f.label, value: a.text }, { label: 'Rank', value: placeText(a.place, noun) }],
        foot: a.place ? '' : 'Not enough volume to rank.',
      };
      g += `<g${hit(spec, `lab-node ${pl.tone}`)}><circle class="lab-pt-hit" cx="${px(x)}" cy="${px(y)}" r="10"/><circle class="lab-node-dot" cx="${px(x)}" cy="${px(y)}" r="3.5"/></g>`;
    });
  }
  const key = `<div class="lab-chips">${players.map((pl) => `<span class="lab-chip ${pl.tone}"><i></i>${esc(pl.name)}</span>`).join('')}</div>`;
  return svg(W, H, g, `Ranks within the position for ${players.map((p) => p.name).join(', ')}`) + key;
}

// ============================================================ 7. boom / bust

/** The step of a miss on the red/green scale: one step every half a standard deviation. */
export function missTone(diff, sd) {
  if (!(sd > 0) || !diff) return 'lab-0';
  const step = Math.min(4, 1 + Math.floor(Math.abs(diff) / (sd / 2)));
  return `lab-${diff > 0 ? 'up' : 'dn'}-${step}`;
}

/**
 * Each week's score as a dot against the projection made before the game (the
 * short tick), over his floor, middle and ceiling.
 */
export function boomStrip({ P, weeks, spread, sd, width = 340, hit }) {
  const W = Math.max(260, Math.round(width));
  const H = Math.round(Math.min(260, Math.max(200, W * 0.52)));
  const L = 30, R = 62, T = 10, B = 24;
  let hi = 1;
  for (const wk of weeks) { const x = P.w[wk]; if (x && x.u) hi = Math.max(hi, x.pts, x.proj ?? 0); }
  const ys = niceScale(hi);
  const lowest = Math.min(0, ...weeks.map((wk) => (P.w[wk] && P.w[wk].u ? P.w[wk].pts : 0)));
  const step = ys.ticks[1] - ys.ticks[0];
  const bottom = lowest < 0 ? -Math.ceil(-lowest / step) * step : 0;
  const Y = (v) => T + ((ys.top - v) / (ys.top - bottom)) * (H - T - B);
  const band = (W - L - R) / weeks.length;
  let g = '';
  for (let t = bottom; t <= ys.top + 1e-9; t += step) {
    g += `<line class="lab-grid" x1="${L}" x2="${W - R}" y1="${px(Y(t))}" y2="${px(Y(t))}"/><text class="lab-axis" x="${L - 5}" y="${px(Y(t) + 3.5)}" text-anchor="end">${t}</text>`;
  }
  if (spread && spread.floor !== null) {
    // Three labelled rules; labels are nudged apart when the lines sit close.
    const marks = [['Ceiling', spread.ceiling], ['Middle', spread.middle], ['Floor', spread.floor]];
    let last = -99;
    for (const [label, v] of marks) {
      const y = Y(v);
      const ty = Math.max(y + 3.5, last + 11);
      last = ty;
      g += `<line class="lab-band lab-band-${label.toLowerCase()}" x1="${L}" x2="${W - R}" y1="${px(y)}" y2="${px(y)}"/>` +
        `<text class="lab-axis lab-band-name" x="${W - R + 4}" y="${px(ty)}">${label} ${f1(v)}</text>`;
    }
  }
  const every = band < 17 ? 2 : 1;
  weeks.forEach((wk, i) => {
    const cx = L + band * (i + 0.5);
    const x = P.w[wk];
    const played = Boolean(x && x.u);
    if (i % every === 0) g += `<text class="lab-axis${played ? '' : ' lab-axis-out'}" x="${px(cx)}" y="${H - B + 14}" text-anchor="middle">${wk}</text>`;
    if (!played) return;
    const has = typeof x.proj === 'number';
    const diff = has ? x.pts - x.proj : 0;
    const tone = has ? missTone(diff, sd) : 'lab-0';
    const spec = {
      title: P.name, sub: `Week ${wk}`,
      rows: [{ label: 'Score', value: f1(x.pts) }, { label: 'Projected', value: has ? f1(x.proj) : '—' }],
      total: has ? { label: 'Against projection', value: signed(diff) } : undefined,
      foot: 'Projection: ESPN, before the game.',
    };
    const half = Math.min(9, band * 0.34);
    g += `<g${hit(spec, `lab-wk ${tone}`)}><rect class="lab-bar-hit" x="${px(cx - band / 2)}" y="${T}" width="${px(band)}" height="${H - T - B}"/>` +
      (has ? `<line class="lab-stem" x1="${px(cx)}" x2="${px(cx)}" y1="${px(Y(x.proj))}" y2="${px(Y(x.pts))}"/>` +
        `<line class="lab-proj" x1="${px(cx - half)}" x2="${px(cx + half)}" y1="${px(Y(x.proj))}" y2="${px(Y(x.proj))}"/>` : '') +
      `<circle class="lab-score" cx="${px(cx)}" cy="${px(Y(x.pts))}" r="4.5"/></g>`;
  });
  return svg(W, H, g, 'Each week’s score against its projection');
}

// ===================================================== 8 to 10: the usage file

const pct = (v) => `${Math.round(v * 100)}%`;

/** A week-across frame: size, x of each week, a y mapper over [bottom, top], grid and week labels. */
function weekFrame({ weeks, width, top, ticks, fmt = (t) => String(t), played = () => true, R = 8 }) {
  const W = Math.max(260, Math.round(width));
  const H = Math.round(Math.min(240, Math.max(190, W * 0.5)));
  const L = 34, T = 10, B = 24;
  const Y = (v) => T + (1 - v / top) * (H - T - B);
  const band = (W - L - R) / Math.max(1, weeks.length);
  const X = (i) => L + band * (i + 0.5);
  let g = '';
  for (const t of ticks) g += `<line class="lab-grid${t === 0 ? ' lab-zero' : ''}" x1="${L}" x2="${W - R}" y1="${px(Y(t))}" y2="${px(Y(t))}"/><text class="lab-axis" x="${L - 5}" y="${px(Y(t) + 3.5)}" text-anchor="end">${fmt(t)}</text>`;
  const every = band < 17 ? 2 : 1;
  weeks.forEach((wk, i) => {
    if (i % every === 0) g += `<text class="lab-axis${played(wk) ? '' : ' lab-axis-out'}" x="${px(X(i))}" y="${H - B + 14}" text-anchor="middle">${wk}</text>`;
  });
  return { W, H, L, T, B, Y, X, band, g };
}

/** A line through the weeks given, broken where a week has no value. */
function brokenPath(weeks, valueOf, X, Y) {
  let d = '', open = false;
  weeks.forEach((wk, i) => {
    const v = valueOf(wk);
    if (v === null || v === undefined) { open = false; return; }
    d += `${open ? 'L' : 'M'}${px(X(i))},${px(Y(v))}`;
    open = true;
  });
  return d;
}

/**
 * 8. Snap share over weeks: his line, his team's others at his position faint
 * behind. `me`/`mates`: `{ id, name, rows: Map<week, row> }` (rows from the usage file).
 */
export function snapLines({ weeks, me, mates = [], width = 340, hit }) {
  const fr = weekFrame({ weeks, width, top: 1, ticks: [0, 0.25, 0.5, 0.75, 1], fmt: pct, played: (wk) => me.rows.has(wk), R: 12 });
  let g = fr.g;
  const spOf = (P) => (wk) => { const r = P.rows.get(wk); return r && typeof r.sp === 'number' ? r.sp : null; };
  for (const m of mates) {
    const d = brokenPath(weeks, spOf(m), fr.X, fr.Y);
    if (!d) continue;
    const vals = [...m.rows.values()].filter((r) => typeof r.sp === 'number');
    const spec = {
      title: m.name, sub: `${m.pos} · same team`,
      rows: [{ label: 'Avg snap share', value: vals.length ? pct(vals.reduce((a, r) => a + r.sp, 0) / vals.length) : '—' }, { label: 'Weeks', value: String(vals.length) }],
      foot: 'Source: nflverse snap counts.',
    };
    g += `<g${hit(spec, 'lab-mate')}><path class="lab-mate-hit" d="${d}"/><path class="lab-mate-line" d="${d}"/></g>`;
  }
  const d = brokenPath(weeks, spOf(me), fr.X, fr.Y);
  if (d) g += `<path class="lab-snap-line" d="${d}"/>`;
  // His average share over the weeks drawn.
  const avg = meanOf(weeks.map(spOf(me)));
  if (avg !== null) g += avgRule(fr.L, fr.W - 12, fr.Y(avg), `Avg ${pct(avg)}`);
  weeks.forEach((wk, i) => {
    const r = me.rows.get(wk);
    if (!r || typeof r.sp !== 'number') return;
    const spec = {
      title: me.name, sub: `Week ${wk}${r.team ? ` · ${r.team}` : ''}`,
      rows: [{ label: 'Snaps', value: r.snp === null || r.snp === undefined ? '—' : String(r.snp) }, { label: 'Snap share', value: pct(r.sp) },
        ...(avg === null ? [] : [{ label: 'His avg', value: pct(avg) }])],
      foot: 'Share of his team’s offensive snaps. Source: nflverse.',
    };
    g += `<g${hit(spec, 'lab-wk')}><rect class="lab-bar-hit" x="${px(fr.X(i) - fr.band / 2)}" y="${fr.T}" width="${px(fr.band)}" height="${fr.H - fr.T - fr.B}"/>` +
      `<circle class="lab-snap-dot" cx="${px(fr.X(i))}" cy="${px(fr.Y(r.sp))}" r="3.5"/></g>`;
  });
  return svg(fr.W, fr.H, g, 'Share of snaps, week by week');
}

/**
 * 9. Target share (bar) and air-yards share (dot) by week. `rows`: Map<week, row>.
 */
export function airBars({ weeks, name, rows, width = 340, hit }) {
  let hi = 0.1;
  for (const r of rows.values()) hi = Math.max(hi, r.ts || 0, r.ays || 0);
  const top = Math.min(1, Math.ceil(hi * 10) / 10);
  const step = top > 0.5 ? 0.2 : 0.1;
  const ticks = [];
  for (let t = 0; t <= top + 1e-9; t += step) ticks.push(Number(t.toFixed(2)));
  const fr = weekFrame({ weeks, width, top, ticks, fmt: pct, played: (wk) => rows.has(wk) });
  let g = fr.g;
  const bw = Math.max(5, Math.min(26, fr.band * 0.56));
  // His average target share (the bars) over the weeks he has a row.
  const avg = meanOf(weeks.map((wk) => (rows.has(wk) ? Math.max(0, rows.get(wk).ts || 0) : null)));
  weeks.forEach((wk, i) => {
    const r = rows.get(wk);
    if (!r) return;
    const cx = fr.X(i);
    const ts = Math.max(0, r.ts || 0), ays = Math.max(0, r.ays || 0);
    const spec = {
      title: name, sub: `Week ${wk}${r.team ? ` · ${r.team}` : ''}`,
      rows: [
        { label: 'Targets', value: String(r.tgt || 0) }, { label: 'Target share', value: pct(ts) },
        { label: 'Air yards', value: String(r.ay || 0) }, { label: 'Air-yards share', value: pct(ays) },
        { label: 'Depth', value: r.tgt ? f1(r.ay / r.tgt) : '—' },
        ...(avg === null ? [] : [{ label: 'Avg target share', value: pct(avg) }]),
      ],
      foot: 'Source: nflverse.',
    };
    g += `<g${hit(spec, 'lab-wk')}><rect class="lab-bar-hit" x="${px(cx - fr.band / 2)}" y="${fr.T}" width="${px(fr.band)}" height="${fr.H - fr.T - fr.B}"/>` +
      `<rect class="lab-ts" x="${px(cx - bw / 2)}" y="${px(fr.Y(ts))}" width="${px(bw)}" height="${px(Math.max(0.8, fr.Y(0) - fr.Y(ts)))}"/>` +
      `<circle class="lab-ays" cx="${px(cx)}" cy="${px(fr.Y(ays))}" r="4"/></g>`;
  });
  if (avg !== null) g += avgRule(fr.L, fr.W - 8, fr.Y(avg), `Avg ${pct(avg)}`);
  return svg(fr.W, fr.H, g, 'Target share and air-yards share, week by week');
}

/** 10a. Red-zone carries and targets by week, stacked. `rows`: Map<week, row>. */
export function redZoneBars({ weeks, name, rows, width = 340, hit }) {
  let hi = 1;
  for (const r of rows.values()) hi = Math.max(hi, (r.rzc || 0) + (r.rzt || 0));
  const ys = niceScale(Math.max(4, hi));
  const fr = weekFrame({ weeks, width, top: ys.top, ticks: ys.ticks, played: (wk) => rows.has(wk) });
  let g = fr.g;
  const bw = Math.max(5, Math.min(26, fr.band * 0.56));
  // His average touches inside the 20 a game, over the weeks he has a row.
  const avg = meanOf(weeks.map((wk) => (rows.has(wk) ? (rows.get(wk).rzc || 0) + (rows.get(wk).rzt || 0) : null)));
  weeks.forEach((wk, i) => {
    const r = rows.get(wk);
    if (!r) return;
    const cx = fr.X(i);
    const c = r.rzc || 0, t = r.rzt || 0;
    const spec = {
      title: name, sub: `Week ${wk}${r.team ? ` · ${r.team}` : ''}`,
      rows: [{ label: 'Red-zone carries', value: String(c) }, { label: 'Red-zone targets', value: String(t) }],
      total: { label: 'Inside the 20', value: String(c + t) },
      foot: `Ball on or inside the opponent’s 20.${avg === null ? '' : ` His avg ${f1(avg)} a game.`} Source: nflverse.`,
    };
    let bars = '';
    if (c) bars += `<rect class="lab-rz-car" x="${px(cx - bw / 2)}" y="${px(fr.Y(c))}" width="${px(bw)}" height="${px(fr.Y(0) - fr.Y(c))}"/>`;
    if (t) bars += `<rect class="lab-rz-tgt" x="${px(cx - bw / 2)}" y="${px(fr.Y(c + t))}" width="${px(bw)}" height="${px(fr.Y(c) - fr.Y(c + t))}"/>`;
    g += `<g${hit(spec, 'lab-wk')}><rect class="lab-bar-hit" x="${px(cx - fr.band / 2)}" y="${fr.T}" width="${px(fr.band)}" height="${fr.H - fr.T - fr.B}"/>${bars}</g>`;
  });
  if (avg !== null) g += avgRule(fr.L, fr.W - 8, fr.Y(avg), `Avg ${f1(avg)}`);
  return svg(fr.W, fr.H, g, 'Red-zone carries and targets, week by week');
}

/**
 * 10b. Who gets the ball on his NFL team: one bar per player, his share of the
 * team's carries + targets (or of its red-zone ones). `list` from usage.teamSplit.
 */
export function teamSplitBars({ list, meId, team, what, hit, href, max = 7 }) {
  if (!list.length) return '<p class="lab-empty">No touches recorded for this team yet.</p>';
  const shown = list.slice(0, max);
  const me = list.find((o) => o.id === meId);
  if (me && !shown.includes(me)) shown.push(me);
  const top = Math.max(...shown.map((o) => o.share)) || 1;
  const noun = what === 'rz' ? 'red-zone ' : '';
  const rows = shown.map((o) => {
    const spec = {
      title: o.name, sub: `${o.pos} · ${team}`,
      rows: [{ label: `${noun}Carries`.replace(/^./, (c) => c.toUpperCase()), value: String(o.car) }, { label: `${noun}Targets`.replace(/^./, (c) => c.toUpperCase()), value: String(o.tgt) }],
      total: { label: 'Share of the team', value: pct(o.share) },
      foot: 'Source: nflverse.',
      href: href(o.id), hrefLabel: 'Open in lab',
    };
    return `<div class="lab-split-row${o.id === meId ? ' lab-me' : ''}"${hit(spec)}>` +
      `<span class="lab-split-l">${esc(o.name)} <small>${esc(o.pos)}</small></span>` +
      `<span class="lab-eff-track"><i class="lab-split-fill lab-split-${what}" style="width:${((o.share / top) * 100).toFixed(1)}%"></i></span>` +
      `<b class="lab-eff-v">${pct(o.share)}</b></div>`;
  }).join('');
  return `<div class="lab-eff">${rows}</div>`;
}
