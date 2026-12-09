// MINI VISUALS — small pictures of numbers the site already has.
//
// Tim, 2026-12-09: "I'd also just like more visuals on representing data and
// more creative ways to show them. (not necessarily just charts). Virtually
// anything should have the possibility to be represented by a graph of some
// sort." Plan and inventory: docs/visuals-plan.md.
//
// THE RULES THIS FILE KEEPS
//   - It computes NOTHING new. Every mark is a number a page already prints;
//     the page hands it over and this file only places it.
//   - The site's own colours: green (--accent) good, red (--err) bad, the
//     dashed text-ink "Avg" mark of js/charts.js for an average, a team's
//     series colour only where a team is the identity.
//   - A picture sits beside the table it draws, or behind a switch in the same
//     box ("Table | Graph"); it never replaces the table.
//   - Hover/tap cards come from the page (js/pop.js `wirePops`), off `data-*`
//     attributes these builders put on each mark.
//
// The layout maths are exported and pure (tests/test-mini-viz.mjs); the
// markup builders return strings; `wireViewSwitch` is the one DOM helper.

import { REF, refLine, refLabel } from './charts.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v) => `${+(Math.max(0, Math.min(100, v))).toFixed(2)}%`;
const attrs = (o) => Object.entries(o || {})
  .filter(([, v]) => v !== undefined && v !== null && v !== false)
  .map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');

/* ------------------------------------------------------------------ *
 * The switch: "Table | Graph" inside a box, remembered per box.
 * ------------------------------------------------------------------ */

/** The switch's markup. `views` = [[value, label], …]; `on` the shown one. */
export function viewSwitchHtml(box, views, on) {
  return `<div class="segmented seg-sm mv-switch" role="group" data-mv-box="${esc(box)}" aria-label="Show as">` +
    views.map(([v, label]) => `<button type="button" data-mv-view="${esc(v)}"` +
      `${v === on ? ' class="on"' : ''} aria-pressed="${v === on}">${esc(label)}</button>`).join('') +
    '</div>';
}

/**
 * Wire a switch already in the page: its panes are the elements inside `root`
 * carrying `data-mv-of="<box>" data-mv-pane="<view>"`. The choice is kept with `store`
 * ({get, set}: a prefs scope) under the box's name. Returns the view shown.
 * Calling it again on the same switch only re-applies the saved view.
 */
export function wireViewSwitch(root, sw, { store = null, fallback = 'table', onChange = null } = {}) {
  if (!root || !sw) return fallback;
  const box = sw.getAttribute('data-mv-box') || '';
  const views = [...sw.querySelectorAll('button[data-mv-view]')].map((b) => b.getAttribute('data-mv-view'));
  const saved = store && typeof store.get === 'function' ? store.get(`view.${box}`, null) : null;
  const apply = (view) => {
    const v = views.includes(view) ? view : fallback;
    for (const b of sw.querySelectorAll('button[data-mv-view]')) {
      const on = b.getAttribute('data-mv-view') === v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    for (const p of root.querySelectorAll(`[data-mv-of="${box}"]`)) {
      p.hidden = p.getAttribute('data-mv-pane') !== v;
    }
    sw.__mvView = v;
    return v;
  };
  if (!sw.__mvWired) {
    sw.__mvWired = true;
    sw.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('button[data-mv-view]') : null;
      if (!b) return;
      const v = apply(b.getAttribute('data-mv-view'));
      if (store && typeof store.set === 'function') store.set(`view.${box}`, v === fallback ? null : v);
      if (typeof onChange === 'function') onChange(v);
    });
  }
  return apply(sw.__mvView || saved || fallback);
}

/* ------------------------------------------------------------------ *
 * 1. Diverging bars, several columns on one shared scale
 *    (Where wins come from: Players | Lineup | Schedule | Total)
 * ------------------------------------------------------------------ */

/** The largest |value| among the finite ones; `floor` when there are none or all are 0. */
export function sharedMax(values, floor = 1) {
  let m = 0;
  for (const v of values || []) if (isNum(v)) m = Math.max(m, Math.abs(v));
  return m > 0 ? m : floor;
}

/**
 * Where a diverging bar sits in a track whose middle is zero, in percent of
 * the track: `{ left, width, sign }`. `max` is the |value| that fills one half.
 */
export function divergingBar(value, max) {
  if (!isNum(value) || !(max > 0)) return { left: 50, width: 0, sign: 0 };
  const half = Math.min(50, (Math.abs(value) / max) * 50);
  return value >= 0
    ? { left: 50, width: half, sign: value > 0 ? 1 : 0 }
    : { left: 50 - half, width: half, sign: -1 };
}

/**
 * Rows of diverging bars, one column per figure, every column on ONE scale
 * (`max`, or the largest |value| shown) so the columns can be compared: which
 * source moved a team most.
 *
 * @param {Array<{id, name, me?:boolean, values:Object<string,number|null>, data?:Object}>} rows
 * @param {Array<{key, label}>} cols
 * @param {Object} [o] { max, text(v) -> string, cls }
 */
export function divergingGridHtml(rows, cols, { max = null, text = (v) => String(v), cls = '' } = {}) {
  const m = max || sharedMax(rows.flatMap((r) => cols.map((c) => r.values[c.key])));
  const head = `<div class="mv-dg-row mv-dg-head"><span class="mv-dg-name"></span>` +
    cols.map((c) => `<span class="mv-dg-col">${esc(c.label)}</span>`).join('') + '</div>';
  const body = rows.map((r) => `<div class="mv-dg-row${r.me ? ' me' : ''}"><span class="mv-dg-name">${esc(r.name)}</span>` +
    cols.map((c) => {
      const v = r.values[c.key];
      if (!isNum(v)) return '<span class="mv-dg-col"><span class="mv-dg-track"></span></span>';
      const b = divergingBar(v, m);
      const tone = b.sign > 0 ? 'up' : b.sign < 0 ? 'down' : 'zero';
      return `<span class="mv-dg-col" tabindex="0"${attrs({ ...(r.data || {}), col: c.key, v })}>` +
        `<span class="mv-dg-track"><span class="mv-dg-bar ${tone}" style="left:${pct(b.left)};width:${pct(b.width)}"></span></span>` +
        `<span class="mv-dg-num ${tone}">${esc(text(v))}</span></span>`;
    }).join('') + '</div>').join('');
  return `<div class="mv-dg ${esc(cls)}" data-viz style="--mv-cols:${cols.length}">${head}${body}</div>`;
}

/* ------------------------------------------------------------------ *
 * 2. A team's season as bars: one a week, height = points, green won,
 *    red lost, grey tied, the league's weekly average dashed across.
 * ------------------------------------------------------------------ */

/**
 * Bar placement for one strip: `weeks` = the week numbers on the axis (every
 * strip shares them, so a column is the same week in every row); `games` =
 * [{week, actual, won, tied}]; `lo`/`hi` the shared scale. Returns
 * [{week, x, w, y, h, result}] in a 0..width × 0..height box, y down.
 */
export function stripBars(weeks, games, { lo = 0, hi = 1, width = 100, height = 24, gap = 1, liveWeek = null } = {}) {
  const n = Math.max(1, weeks.length);
  const slot = width / n;
  const span = hi - lo || 1;
  const byWeek = new Map((games || []).map((g) => [g.week, g]));
  const out = [];
  weeks.forEach((wk, i) => {
    const g = byWeek.get(wk);
    if (!g || !isNum(g.actual)) return;
    const h = Math.max(1, Math.min(height, ((g.actual - lo) / span) * height));
    out.push({
      week: wk, x: i * slot + gap / 2, w: Math.max(1, slot - gap), y: height - h, h,
      // A week still being played has no result yet: drawn as "P", not won or lost.
      result: wk === liveWeek ? 'P' : g.tied ? 'T' : g.won ? 'W' : 'L',
    });
  });
  return out;
}

/** The y of a value on the same scale (for the Avg mark). */
export const stripY = (v, { lo = 0, hi = 1, height = 24 } = {}) =>
  height - Math.max(0, Math.min(height, ((v - lo) / ((hi - lo) || 1)) * height));

/**
 * The strips, one row a team: name, record, the bars. `avgByWeek` (week ->
 * league average that week) draws the dashed Avg step across every strip.
 */
export function resultStripsHtml(rows, weeks, { lo, hi, avgByWeek = null, width = 300, height = 26, liveWeek = null } = {}) {
  const avgPath = (() => {
    if (!avgByWeek) return '';
    const slot = width / Math.max(1, weeks.length);
    let d = '';
    weeks.forEach((wk, i) => {
      const v = avgByWeek.get(wk);
      if (!isNum(v)) return;
      const y = stripY(v, { lo, hi, height }).toFixed(1);
      d += `M${(i * slot).toFixed(1)},${y}H${((i + 1) * slot).toFixed(1)}`;
    });
    return d ? `<path class="ff-ref" fill="none" stroke="${REF.stroke}" stroke-width="1.25" stroke-dasharray="3 2" opacity="${REF.opacity}" pointer-events="none" d="${d}"/>` : '';
  })();
  return `<div class="mv-strips" data-viz>` + rows.map((r) => {
    const bars = stripBars(weeks, r.games, { lo, hi, width, height, liveWeek });
    return `<div class="mv-strip-row${r.me ? ' me' : ''}"><span class="mv-strip-name">${esc(r.name)}</span>` +
      `<span class="mv-strip-rec">${esc(r.record || '')}</span>` +
      `<svg class="mv-strip" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${esc(r.name)}: points each week">` +
      bars.map((b) => `<rect class="mv-strip-bar ${b.result}" x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" ` +
        `width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" tabindex="0"${attrs({ team: r.id, week: b.week })}/>`).join('') +
      avgPath + '</svg></div>';
  }).join('') +
    `<div class="mv-strip-row mv-strip-axis"><span class="mv-strip-name"></span><span class="mv-strip-rec"></span>` +
    `<span class="mv-strip-weeks">${weeks.map((w) => `<span>${w}</span>`).join('')}</span></div></div>`;
}

/* ------------------------------------------------------------------ *
 * 3. A meter under a figure in a table cell (a chance, a share)
 * ------------------------------------------------------------------ */

/** ` <span class="mv-meter" …>` for a share 0..1 (clamped); '' for no number. */
export function meterHtml(share, tone = '') {
  if (!isNum(share)) return '';
  return `<span class="mv-meter${tone ? ` ${tone}` : ''}" aria-hidden="true"><span style="width:${pct(share * 100)}"></span></span>`;
}

/** A diverging meter for a signed change (−max..+max), green up, red down. */
export function swingHtml(value, max) {
  if (!isNum(value)) return '';
  const b = divergingBar(value, max);
  const tone = b.sign > 0 ? 'up' : b.sign < 0 ? 'down' : 'zero';
  return `<span class="mv-swing" aria-hidden="true"><span class="${tone}" style="left:${pct(b.left)};width:${pct(b.width)}"></span></span>`;
}

/**
 * Two teams' win chances as one split bar (they add up to 100): the first
 * team's share from the left in its colour, the second's from the right.
 */
export function splitBarHtml(first, second) {
  if (!isNum(first) || !isNum(second) || first + second <= 0) return '';
  const a = (first / (first + second)) * 100;
  return `<span class="mv-split" aria-hidden="true"><span class="a" style="width:${pct(a)}"></span>` +
    `<span class="b" style="width:${pct(100 - a)}"></span></span>`;
}

/* ------------------------------------------------------------------ *
 * 4. A ladder: every candidate at a position as a dot on one line,
 *    the reader's own men as rings (Players: the wire against my roster)
 * ------------------------------------------------------------------ */

/**
 * Lay the dots of one position out on a 0..width line by `value`, stacking
 * dots that would overlap into rows above (beeswarm-lite). `lo`/`hi` shared.
 * Returns [{…item, cx, row}].
 */
export function ladderLayout(items, { lo, hi, width = 300, r = 5 } = {}) {
  const span = hi - lo || 1;
  const placed = [];
  const sorted = (items || []).filter((it) => isNum(it.value)).slice().sort((a, b) => a.value - b.value);
  for (const it of sorted) {
    const cx = r + ((it.value - lo) / span) * (width - 2 * r);
    let row = 0;
    while (placed.some((p) => p.row === row && Math.abs(p.cx - cx) < 2 * r)) row++;
    placed.push({ ...it, cx, row });
  }
  return placed;
}

/**
 * One ladder per position. groups = [{ pos, items:[{key, name, value, mine?}] }].
 * The best free agent and the reader's worst starter-level man are what the
 * eye compares, so the free agents are filled dots and the reader's are rings.
 */
export function laddersHtml(groups, { lo, hi, width = 600, r = 5, avgOf = null, ticks = [] } = {}) {
  const rowH = r * 2 + 2;
  const parts = groups.map((g) => {
    const dots = ladderLayout(g.items, { lo, hi, width, r });
    const rows = Math.max(1, ...dots.map((d) => d.row + 1));
    const h = rows * rowH + 4;
    const base = h - r - 2;
    const avg = avgOf ? avgOf(g) : null;
    const span = hi - lo || 1;
    const ax = (v) => r + ((v - lo) / span) * (width - 2 * r);
    return `<div class="mv-ladder-row"><span class="mv-ladder-pos">${esc(g.pos)}</span>` +
      `<svg class="mv-ladder" viewBox="0 0 ${width} ${h}" width="100%" height="${h}" preserveAspectRatio="none" role="img" aria-label="${esc(g.pos)}">` +
      `<line x1="0" x2="${width}" y1="${base + r + 1}" y2="${base + r + 1}" class="mv-ladder-axis"/>` +
      (isNum(avg) ? refLine(ax(avg), 0, ax(avg), h, 'ff-ref') : '') +
      dots.map((d) => `<circle class="mv-dot${d.mine ? ' mine' : ''}" cx="${d.cx.toFixed(1)}" cy="${(base - d.row * rowH).toFixed(1)}" r="${r}" tabindex="0"${attrs({ key: d.key })}/>`).join('') +
      '</svg></div>';
  });
  const span = hi - lo || 1;
  const axis = ticks.length
    ? `<div class="mv-ladder-row mv-ladder-ticks"><span class="mv-ladder-pos"></span><span class="mv-ladder-tickrow">` +
      ticks.map((t) => `<span style="left:${pct(((t - lo) / span) * 100)}">${esc(t)}</span>`).join('') + '</span></div>'
    : '';
  return `<div class="mv-ladders" data-viz>${parts.join('')}${axis}</div>`;
}

/* ------------------------------------------------------------------ *
 * 5. Stacked rows: a total built from its parts (a lineup from its slots)
 * ------------------------------------------------------------------ */

/**
 * Segments of one stacked bar, in percent of `max`: parts = [{key, value}]
 * (null and negatives draw nothing). Returns [{key, value, left, width}].
 */
export function stackSegments(parts, max) {
  let at = 0;
  const out = [];
  for (const p of parts || []) {
    const v = isNum(p.value) && p.value > 0 ? p.value : 0;
    const w = max > 0 ? (v / max) * 100 : 0;
    out.push({ ...p, left: at, width: w });
    at += w;
  }
  return out;
}

/**
 * Rows of stacked bars. rows = [{id, name, me?, total, parts:[{key, value, label}]}];
 * `colorOf(key, i)` names each part's colour (the same part, the same colour
 * in every row). The parts' totals are printed at the end.
 */
export function stackRowsHtml(rows, { colorOf, max = null, text = (v) => String(v), avg = null } = {}) {
  const m = max || Math.max(1, ...rows.map((r) => (r.parts || []).reduce((a, p) => a + (isNum(p.value) && p.value > 0 ? p.value : 0), 0)));
  const avgMark = isNum(avg)
    ? `<span class="mv-stack-avg" style="left:${pct((avg / m) * 100)}" aria-hidden="true"></span>` : '';
  return `<div class="mv-stacks" data-viz>` + rows.map((r) => {
    const segs = stackSegments(r.parts, m);
    return `<div class="mv-stack-row${r.me ? ' me' : ''}"><span class="mv-stack-name">${esc(r.name)}</span>` +
      `<span class="mv-stack-track">${segs.map((s, i) => s.width > 0
        ? `<span class="mv-seg" tabindex="0" style="left:${pct(s.left)};width:${pct(s.width)};background:${colorOf(s.key, i)}"${attrs({ team: r.id, part: s.key })}></span>`
        : '').join('')}${avgMark}</span>` +
      `<span class="mv-stack-num">${esc(text(r.total))}</span></div>`;
  }).join('') + '</div>';
}

export { refLabel };
