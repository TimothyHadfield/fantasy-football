/**
 * charts.js - hand-written inline-SVG charts for the fantasy football stats site.
 *
 * No dependencies, no build step. Every chart renders a fresh <svg> into the
 * container it is given (plus one absolutely-positioned tooltip <div> where the
 * chart has a hover layer).
 *
 * Theme colors are read from the page's CSS custom properties via var(...):
 *   --bg --panel --line --text --dim --accent --err
 * Only the categorical series palette below is owned by this file.
 *
 * Public API:
 *   SERIES_COLORS            10-slot categorical palette
 *   lineChart(container, opts)
 *   histogram(container, opts)
 *   boxPlot(container, opts)
 *   scatterChart(container, opts)   projected against actual, with y = x and
 *                                   the least-squares line; dots open a link
 *   leastSquares(points)            the line's maths, pure
 *   offPerfect(points, fit)         mean gap between that line and y = x, pure
 *   REF, refLine, refPath, refLabel the one look of an average/median mark
 *   meanOf, medianOf, meanAcross, meansByX   their maths, pure
 */

/* ------------------------------------------------------------------ *
 * Palette
 * ------------------------------------------------------------------ *
 * Ten categorical slots, stepped for a dark surface (validated against
 * --panel #171a21 and --bg #0f1115). Slots are assigned in fixed order and
 * never cycled: team 1 always gets slot 1, so a team keeps its color across
 * every chart on the page and across filters.
 *
 * Measured on this surface (OKLab dE x100, Machado-Oliveira-Fernandes CVD
 * at severity 1.0):
 *   - OKLCH lightness all inside the dark band 0.48-0.67
 *   - OKLCH chroma all >= 0.10 (nothing reads as gray)
 *   - worst *adjacent* pair: 9.4 under deuteranopia, 26.5 unsimulated
 *     (targets: >= 8 CVD, >= 15 unsimulated) -- passes
 *   - every slot >= 3:1 contrast against both --panel and --bg
 *   - the first three slots are also safe pairwise in any order
 *
 * Ten simultaneous hues cannot be pairwise-distinct under CVD -- no ten-color
 * palette can. That is why every chart here ships secondary encoding: a
 * legend, click-to-highlight (which dims all other series), hover tooltips
 * that name each series in text, and <title> elements on the marks for
 * screen readers. Identity is never carried by hue alone.
 *
 * The values now live in css/app.css as --series-1..10 so the same team colour
 * can be used outside a chart (swatches, table accents). Each slot below is a
 * var() with the original hex as its fallback, so the palette still renders
 * unchanged if the stylesheet is missing. Change a colour in BOTH places, and
 * only after re-checking the measurements above - they hold for the set, not
 * for any one slot.
 */
export const SERIES_COLORS = [
  'var(--series-1, #3987e5)',  // 1  blue
  'var(--series-2, #d95926)',  // 2  orange
  'var(--series-3, #199e70)',  // 3  aqua
  'var(--series-4, #a540bb)',  // 4  purple
  'var(--series-5, #c98500)',  // 5  yellow
  'var(--series-6, #9085e9)',  // 6  violet
  'var(--series-7, #008300)',  // 7  green
  'var(--series-8, #d55181)',  // 8  magenta
  'var(--series-9, #105fd9)',  // 9  deep blue
  'var(--series-10, #e66767)', // 10 red
];

/* ------------------------------------------------------------------ *
 * Theme tokens (roles, not raw hex)
 * ------------------------------------------------------------------ */
const C = {
  surface: 'var(--panel, #171a21)', // used for gaps/rings so marks separate
  grid: 'var(--line, #272c36)',
  axis: 'var(--line, #272c36)',
  text: 'var(--text, #e6e8ec)',
  dim: 'var(--dim, #8b93a1)',
  accent: 'var(--accent, #3ba55d)',
};

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const TICK_SIZE = 11; // px floor for legibility
const LABEL_SIZE = 12;

/* ------------------------------------------------------------------ *
 * Reference marks: averages and medians (Tim, 2026-12-09: "I want graphs to
 * have a little more advanced details, such as averages or medians shown for
 * specific things depending on the settings").
 *
 * ONE LOOK FOR EVERY GRAPH ON THE SITE: a dashed line in the text ink, a
 * little see-through, never a new colour, and a plain label ("Avg",
 * "Median"). The other drawing modules (js/usage-charts.js,
 * js/player-history.js, js/team-value-history.js, js/schedule-page.js) import
 * these too, so a reference reads the same wherever it is.
 * ------------------------------------------------------------------ */
export const REF = { stroke: C.text, width: 1.5, dash: '6 4', opacity: 0.75 };

const refAttrs = (cls, fade = 1) =>
  `class="${cls}" fill="none" stroke="${REF.stroke}" stroke-width="${REF.width}" ` +
  `stroke-dasharray="${REF.dash}" opacity="${+(REF.opacity * fade).toFixed(2)}" pointer-events="none"`;

/** A dashed reference line from (x1, y1) to (x2, y2); `fade` scales its opacity (a dimmed row). */
export function refLine(x1, y1, x2, y2, cls = 'ff-ref', fade = 1) {
  return `<line ${refAttrs(cls, fade)} x1="${(+x1).toFixed(1)}" y1="${(+y1).toFixed(1)}" ` +
    `x2="${(+x2).toFixed(1)}" y2="${(+y2).toFixed(1)}"/>`;
}

/** A dashed reference path (`d` already built; gaps are new M commands). */
export function refPath(d, cls = 'ff-ref') {
  return d ? `<path ${refAttrs(cls)} d="${d}"/>` : '';
}

/** The reference's label: small, in the text ink, with a surface halo so it
 *  reads over grid lines and dots. */
export function refLabel(x, y, text, anchor = 'start', cls = 'ff-ref-label') {
  return `<text class="${cls}" x="${(+x).toFixed(1)}" y="${(+y).toFixed(1)}" text-anchor="${anchor}" ` +
    `fill="${C.text}" font-size="${TICK_SIZE}" stroke="${C.surface}" stroke-width="3" ` +
    `paint-order="stroke" stroke-linejoin="round" pointer-events="none" ` +
    // (fill and size also in the style: a page's `svg text` rule must not dim it)
    `style="fill:${C.text};font-size:${TICK_SIZE}px;font-variant-numeric:tabular-nums">${esc(text)}</text>`;
}

/** Mean of the finite numbers in a list; null when there are none. */
export function meanOf(values) {
  let s = 0, n = 0;
  for (const v of values || []) if (isNum(v)) { s += v; n++; }
  return n ? s / n : null;
}

/** Median of the finite numbers in a list; null when there are none. */
export function medianOf(values) {
  const v = (values || []).filter(isNum).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * The mean across several series at each x position: [{ values }] -> number[]
 * (null where no series has a number). `skip(i)` leaves a position out (a
 * week still being played).
 */
export function meanAcross(series, skip = null) {
  const list = (series || []).filter((s) => s && Array.isArray(s.values));
  const n = Math.max(0, ...list.map((s) => s.values.length));
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(skip && skip(i) ? null : meanOf(list.map((s) => s.values[i])));
  }
  return out;
}

/**
 * Average up the chart for each place along it (Tim's "the avg act per num of
 * TDs"). Points [{ x, y }].
 *   whole = true  one group per distinct x (a count: TDs, weeks)
 *   whole = false the points sorted by x and cut into up to `bins` groups of
 *                 equal size (at least `per` points each), each drawn at its
 *                 own mean x
 * @returns {Array<{x:number, y:number, n:number, lo:number, hi:number}>} by x
 */
export function meansByX(points, { whole = false, bins = 8, per = 6 } = {}) {
  const pts = (points || []).filter((p) => p && isNum(p.x) && isNum(p.y));
  if (!pts.length) return [];
  if (whole) {
    const by = new Map();
    for (const p of pts) {
      const a = by.get(p.x) || { sx: 0, sy: 0, n: 0 };
      a.sy += p.y; a.n++;
      by.set(p.x, a);
    }
    return [...by].sort((a, b) => a[0] - b[0])
      .map(([x, a]) => ({ x, y: a.sy / a.n, n: a.n, lo: x, hi: x }));
  }
  const k = Math.min(bins, Math.floor(pts.length / per));
  if (k < 2) return [];
  const sorted = pts.slice().sort((a, b) => a.x - b.x);
  const out = [];
  for (let b = 0; b < k; b++) {
    const part = sorted.slice(Math.round((b * sorted.length) / k), Math.round(((b + 1) * sorted.length) / k));
    if (!part.length) continue;
    out.push({
      x: meanOf(part.map((p) => p.x)),
      y: meanOf(part.map((p) => p.y)),
      n: part.length,
      lo: part[0].x,
      hi: part[part.length - 1].x,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

/** Escape a value for safe interpolation into SVG markup (text or attribute). */
function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Compact, thousands-separated number for ticks and tooltips. */
function fmt(n) {
  if (!isNum(n)) return '--';
  const rounded = Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10;
  return rounded.toLocaleString('en-US');
}

/**
 * "Nice" axis domain + ticks.
 *
 * Math: take the raw span / target-tick-count, drop it to its power of ten,
 * then snap the leading digit up to 1, 2, 5 or 10 so the step is a round
 * number. The domain is then widened outward to whole multiples of that step,
 * which is what makes the first and last gridline land on clean values.
 * A degenerate span (all values equal, or a single point) is padded so the
 * scale never divides by zero.
 */
function niceScale(lo, hi, target = 5) {
  if (!isNum(lo) || !isNum(hi)) return { lo: 0, hi: 1, ticks: [0, 1] };
  if (lo > hi) [lo, hi] = [hi, lo];
  if (hi - lo < 1e-9) {
    const pad = Math.abs(lo) > 1 ? Math.abs(lo) * 0.1 : 1;
    lo -= pad;
    hi += pad;
  }
  const raw = (hi - lo) / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks = [];
  // guard the loop count in case of pathological inputs
  for (let v = start, i = 0; v <= end + step * 1e-6 && i < 200; v += step, i++) {
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toFixed(10));
  }
  return { lo: start, hi: end, ticks };
}

/**
 * A caller-pinned domain, in the same shape niceScale returns.
 *
 * The domain ends are used exactly as given - the whole point is that several
 * charts can share one axis, and widening it to "nice" bounds per chart would
 * undo that. Only the tick *positions* are borrowed from niceScale, then
 * clipped to the domain so no label is drawn off the plot.
 *
 * Returns null for anything unusable, so the caller can fall back.
 */
function fixedScale(domain) {
  if (!Array.isArray(domain) || domain.length !== 2) return null;
  let [lo, hi] = domain;
  if (!isNum(lo) || !isNum(hi)) return null;
  if (lo > hi) [lo, hi] = [hi, lo];
  if (hi - lo < 1e-9) return null; // degenerate: let niceScale pad it instead
  const eps = (hi - lo) * 1e-9;
  const ticks = niceScale(lo, hi, 5).ticks.filter((t) => t >= lo - eps && t <= hi + eps);
  return { lo, hi, ticks: ticks.length ? ticks : [lo, hi] };
}

/** Rendered width to use for the viewBox, so 1 user unit == 1 CSS px and
 *  font sizes stay at their stated pixel size on a phone. */
function measureWidth(container, fallback = 720) {
  const w = container && typeof container.clientWidth === 'number' ? container.clientWidth : 0;
  // Upper clamp tracks .wrap.wide (1600px) in css/app.css; if that grows and
  // this does not, every chart silently stops widening at the old number.
  return Math.max(280, Math.min(1600, w || fallback));
}

/** Approximate text width; good enough for legend wrapping and label fitting. */
const textWidth = (s, size) => String(s).length * size * 0.56;

/**
 * Shorten a label so its rendered width fits `maxPx`, with an ellipsis.
 * Used for row labels and legend entries on narrow screens - the full string
 * always stays available in the mark's <title> and in the tooltip, so
 * truncating never hides a value.
 */
function truncateToWidth(text, size, maxPx) {
  const s = String(text);
  if (maxPx <= 0) return '';
  if (textWidth(s, size) <= maxPx) return s;
  const perChar = size * 0.56;
  const keep = Math.max(1, Math.floor(maxPx / perChar) - 1);
  return s.slice(0, keep).replace(/\s+$/, '') + '…';
}

/** A vertical bar: square at the baseline, 4px rounded at the data end. */
function barPathUp(x, y, w, h, r = 4) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}L${x},${y + rr}Q${x},${y} ${x + rr},${y}` +
    `L${x + w - rr},${y}Q${x + w},${y} ${x + w},${y + rr}L${x + w},${y + h}Z`;
}

/** Replace the container's contents and reset any observer from a prior render. */
function resetContainer(container) {
  if (container.__ffChartRO && typeof container.__ffChartRO.disconnect === 'function') {
    container.__ffChartRO.disconnect();
    container.__ffChartRO = null;
  }
  container.innerHTML = '';
}

/** Render an SVG markup string into the container; returns the <svg> or null. */
function mount(container, markup) {
  container.innerHTML = markup;
  return typeof container.querySelector === 'function' ? container.querySelector('svg') : null;
}

/**
 * Re-render when the container's width changes materially. The guard on
 * `last` means re-rendering (which does not change the container width)
 * cannot retrigger the observer, so there is no feedback loop.
 */
function observeWidth(container, rerender) {
  if (typeof ResizeObserver !== 'function') return;
  let last = measureWidth(container);
  const ro = new ResizeObserver((entries) => {
    const w = Math.round(entries[0] && entries[0].contentRect ? entries[0].contentRect.width : 0);
    if (!w || Math.abs(w - last) < 12) return;
    last = w;
    // Next frame, not inside the report: the redraw changes the container's
    // height, and resizing what is watched inside its own callback is the
    // browser's "ResizeObserver loop" error (seen when a section chip,
    // js/sections.js, shows graphs that were drawn while hidden).
    // A chart redrawn in between has its own observer; this one is then stale.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => { if (container.__ffChartRO === ro) rerender(); });
    } else rerender();
  });
  ro.observe(container);
  container.__ffChartRO = ro;
}

/** Empty / degenerate state: a bordered panel with a short message. */
function emptyState(container, message, height) {
  resetContainer(container);
  const w = measureWidth(container);
  const h = Math.max(80, height || 160);
  const markup =
    `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" ` +
    `aria-label="${esc(message)}" style="width:100%;height:auto;display:block;font-family:${FONT}">` +
    `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="6" fill="none" ` +
    `stroke="${C.grid}" stroke-width="1"/>` +
    `<text x="${w / 2}" y="${h / 2}" text-anchor="middle" dominant-baseline="middle" ` +
    `fill="${C.dim}" font-size="${LABEL_SIZE}">${esc(message)}</text>` +
    `</svg>`;
  return mount(container, markup);
}

/* ------------------------------------------------------------------ *
 * Tooltip (one positioned <div> per chart, built with DOM nodes only -
 * series names are untrusted text, so they go in via textContent)
 *
 * THE TOOLTIP CAN BE A CONNECTOR (2026-10-08, "build any connectors by
 * clicking on the preview"). `show(…, href)` takes an optional fifth argument:
 * where the mark being previewed goes. While such a tooltip is up the chart
 * shows a pointer cursor and a click on it follows the link:
 *   a mouse   the hover already previewed the mark, so the click goes;
 *   a finger  the first tap only opens the tooltip (there was no hover to read
 *             it by) and a second tap on the same mark goes.
 * Ctrl/cmd/shift open a new tab. A tooltip shown with no href behaves exactly
 * as before, and a chart whose caller passes no `hrefFor` never has one.
 * `navigate(href, event)` replaces the page navigation (tests, or a page that
 * wants to scroll instead). The line chart, the histogram and the box plot
 * each say where their marks go through their own `hrefFor` / `href` option.
 * ------------------------------------------------------------------ */
function createTooltip(container, { navigate = null } = {}) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  // Whatever the last render in this container left listening.
  if (typeof container.__ffTipOff === 'function') container.__ffTipOff();
  container.__ffTipOff = null;
  // The tooltip is absolutely positioned inside the container.
  try {
    const pos = container.style && container.style.position;
    const computed = typeof getComputedStyle === 'function' ? getComputedStyle(container).position : pos;
    if (!computed || computed === 'static') container.style.position = 'relative';
  } catch (_) { /* non-DOM environment: skip */ }

  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.style.cssText =
    'position:absolute;pointer-events:none;opacity:0;transition:opacity .08s;' +
    'z-index:5;background:var(--bg,#0f1115);border:1px solid var(--line,#272c36);' +
    'border-radius:6px;padding:7px 9px;font:' + TICK_SIZE + 'px/1.5 ' + FONT + ';' +
    'color:var(--text,#e6e8ec);white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.45);' +
    'max-width:230px;left:0;top:0';
  container.appendChild(el);

  /**
   * @param {string} title    heading (e.g. "Week 7")
   * @param {Array}  rows     [{ color, name, value }] - value leads, name follows
   * @param {number} x,y      pointer position in container-local px
   * @param {string} [href]   where a click on the previewed mark goes
   */
  let curHref = null;      // the link of the mark the tooltip is showing
  let pressTouch = false;  // was the last press a finger?
  let pressHref = null;    // the link the last press was on
  let tapSeen = null;      // the link the finger's PREVIOUS tap was on
  let armed = false;       // should the click this press ends in follow it?
  function show(title, rows, x, y, href = null) {
    // A page that opens its own card on these marks says so on the container
    // (`data-ff-tip="off"`), and this one stays shut: one preview a mark.
    if (container.dataset && container.dataset.ffTip === 'off') return;
    curHref = href ? String(href) : null;
    try { container.style.cursor = curHref ? 'pointer' : ''; } catch (_) { /* no style here */ }
    el.textContent = '';
    if (title) {
      const h = document.createElement('div');
      h.style.cssText = 'color:var(--dim,#8b93a1);margin-bottom:3px';
      h.textContent = title;
      el.appendChild(h);
    }
    for (const r of rows) {
      const line = document.createElement('div');
      line.style.cssText = 'display:flex;align-items:center;gap:6px';
      if (r.color || r.ref) {
        const key = document.createElement('span');
        // a short stroke, not a filled box - a swatch is too much ink at this density
        // (a reference row's stroke is dashed, as its line is)
        key.style.cssText = 'display:inline-block;width:10px;height:2px;border-radius:1px;' +
          'flex:0 0 auto;background:' + (r.ref
          ? 'repeating-linear-gradient(90deg,var(--text,#e6e8ec) 0 3px,transparent 3px 5px)'
          : r.color);
        line.appendChild(key);
      }
      const val = document.createElement('strong');
      val.style.cssText = 'font-weight:600';
      val.textContent = r.value;
      line.appendChild(val);
      const nm = document.createElement('span');
      nm.style.cssText = 'color:var(--dim,#8b93a1);overflow:hidden;text-overflow:ellipsis';
      nm.textContent = r.name;
      line.appendChild(nm);
      el.appendChild(line);
    }
    el.style.opacity = '1';
    // Flip to the left of the pointer when close to the right edge.
    const cw = container.clientWidth || 0;
    const tw = el.offsetWidth || 140;
    const th = el.offsetHeight || 40;
    const left = x + 14 + tw > cw ? Math.max(2, x - 14 - tw) : x + 14;
    el.style.left = left + 'px';
    el.style.top = Math.max(2, y - th - 10) + 'px';
  }

  function hide() {
    el.style.opacity = '0';
    curHref = null;
    try { container.style.cursor = ''; } catch (_) { /* no style here */ }
  }

  // One pair of listeners on the container, replaced on every re-render.
  //
  // They are on the CONTAINER and the chart's own are on marks inside it, so by
  // the time a press bubbles here the chart has already called `show` for it:
  // `curHref` is the mark under this press. That is what lets a finger be told
  // apart from a mouse without a hover: its tap is what opens the tooltip, so
  // the click that ends that same tap must not also follow it. A tap goes only
  // when the tap BEFORE it was on the same mark. (A lifted finger also fires
  // pointerleave, which hides the tooltip before the click arrives — so the
  // finger's link is remembered from the press, not read off the tooltip.)
  const go = typeof navigate === 'function'
    ? navigate
    : (href, evt) => {
      if (typeof window === 'undefined' || !window) return;
      const aside = evt && (evt.ctrlKey || evt.metaKey || evt.shiftKey);
      if (aside && typeof window.open === 'function') window.open(href, '_blank', 'noopener');
      else if (window.location) window.location.href = href;
    };
  const onDown = (evt) => {
    pressTouch = evt.pointerType === 'touch';
    pressHref = curHref;
    if (pressTouch) {
      armed = pressHref !== null && pressHref === tapSeen;
      tapSeen = pressHref;
    } else {
      armed = pressHref !== null;
    }
  };
  const onClick = (evt) => {
    const was = armed;
    armed = false;
    // A mouse must still be on the mark; a finger left it when it lifted.
    const href = pressTouch ? pressHref : curHref;
    if (!was || !href) return;
    if (pressTouch) tapSeen = null;   // gone: the next visit starts over
    go(href, evt);
  };
  if (typeof container.addEventListener === 'function') {
    container.addEventListener('pointerdown', onDown);
    container.addEventListener('click', onClick);
    container.__ffTipOff = () => {
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('click', onClick);
    };
  }

  return { el, show, hide, href: () => curHref };
}

/** Pointer position in SVG user units + container-local px. */
function pointerPos(svg, container, evt) {
  const r = svg.getBoundingClientRect();
  const cr = container.getBoundingClientRect();
  const vb = svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal : null;
  const scale = vb && r.width ? vb.width / r.width : 1;
  return {
    ux: (evt.clientX - r.left) * scale,
    uy: (evt.clientY - r.top) * scale,
    px: evt.clientX - cr.left,
    py: evt.clientY - cr.top,
  };
}

/* ================================================================== *
 * 1. Line chart
 * ================================================================== */

/**
 * Multi-series line chart (weekly scores, cumulative luck, ...).
 *
 * @param {Element} container
 * @param {Object}  opts
 * @param {Array}   opts.series     [{ name, values:number[], color?, id? }]
 *                                  `id` is what `highlight` and the legend
 *                                  match on (rule 9: a squad is its team id,
 *                                  never its label); without one, the name.
 * @param {Array}   opts.xLabels    category labels, one per x position
 * @param {string}  opts.yLabel
 * @param {number}  [opts.height=300]   height of the plot block; the legend
 *                                      adds its own rows below it
 * @param {boolean} [opts.zeroLine]  draw a reference rule at y = 0
 * @param {string|number} [opts.highlight] series id (or name, for a series
 *                                   with no id) to emphasize; others dim
 * @param {number[]} [opts.yDomain]  explicit [lo, hi], replacing the computed
 *                                   scale. For giving several small charts one
 *                                   shared axis so their heights are comparable
 *                                   - which the per-chart "nice" scale, fitted
 *                                   to each chart's own data, cannot be.
 *                                   Ignored if not two finite, unequal numbers.
 * @param {Function} [opts.hrefFor]  (index, xLabel) -> href|null: where a
 *                                   click goes while the tooltip for that x
 *                                   position is up (see createTooltip). A
 *                                   line chart's tooltip is one x position
 *                                   across every series, so the link is the
 *                                   WEEK's, not one team's.
 * @param {Function} [opts.navigate] (href, event) - replaces the navigation
 * @param {boolean} [opts.yReverse]  turn the axis over, smallest at the top
 *                                   (a rank: 1st is up). With `yDomain`.
 * @param {number[]} [opts.yTicks]   the ticks to draw, replacing the computed
 *                                   ones (those inside the domain)
 * @param {Function} [opts.tipTitle] (index, xLabel) -> the tooltip's heading
 * @param {Function} [opts.tipExtra] (index, xLabel) -> [{ name, value, color? }]
 *                                   rows added under the series in the tooltip
 * @param {{values:number[], label?:string}} [opts.ref]  a reference line, one
 *                                   value per x (null = a gap): the dashed
 *                                   REF line, named at its end ("Avg") and in
 *                                   the tooltip in its place among the series.
 *                                   On the svg as `__ffRef`.
 * @returns {SVGElement|null}
 */
export function lineChart(container, opts) {
  if (!container || typeof container !== 'object') return null;
  const o = opts || {};
  const height = isNum(o.height) && o.height > 80 ? o.height : 300;

  // --- normalize input; drop unusable series, keep NaN holes as gaps -------
  const rawSeries = Array.isArray(o.series) ? o.series : [];
  const series = rawSeries
    .filter((s) => s && Array.isArray(s.values))
    .map((s, i) => {
      const name = String(s.name == null ? 'Series ' + (i + 1) : s.name);
      return {
        name,
        // WHAT A HIGHLIGHT MATCHES ON (AUDIT §1.9, rule 9): the caller's id
        // when it gives one, so two managers who render the same name are
        // still two series and only the chosen one is emphasised.
        key: s.id != null ? String(s.id) : name,
        values: s.values.map((v) => (isNum(v) ? v : NaN)),
        color: s.color || SERIES_COLORS[i % SERIES_COLORS.length],
      };
    })
    .filter((s) => s.values.some(isNum));

  if (!series.length) return emptyState(container, 'No data to chart', height);

  const nPoints = Math.max(...series.map((s) => s.values.length));
  if (nPoints < 1) return emptyState(container, 'No data to chart', height);

  const xLabels = Array.isArray(o.xLabels) ? o.xLabels : [];
  const want = o.highlight == null || o.highlight === '' ? null : String(o.highlight);
  const highlight = want !== null && series.some((s) => s.key === want) ? want : null;

  resetContainer(container);
  const W = measureWidth(container);

  // --- geometry -----------------------------------------------------------
  const M = { top: 14, right: 16, bottom: 30, left: 54 };
  const plotW = Math.max(10, W - M.left - M.right);
  const plotH = Math.max(40, height - M.top - M.bottom);

  // The reference line's values (inside the series' range by nature: a mean of them).
  const ref = o.ref && Array.isArray(o.ref.values) && o.ref.values.some(isNum)
    ? { label: String(o.ref.label || 'Avg'), values: o.ref.values.map((v) => (isNum(v) ? v : NaN)) }
    : null;

  // --- y scale ------------------------------------------------------------
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const v of s.values) if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (o.zeroLine) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const yS = fixedScale(o.yDomain) || niceScale(lo, hi, 5);
  // The caller's own ticks (a rank axis wants 1, 2, 3 … not 2, 4, 6), kept to
  // the domain so none is drawn off the plot.
  if (Array.isArray(o.yTicks)) {
    const own = o.yTicks.filter((t) => isNum(t) && t >= yS.lo - 1e-9 && t <= yS.hi + 1e-9);
    if (own.length) yS.ticks = own;
  }
  const ySpan = yS.hi - yS.lo || 1;
  // `yReverse` turns the axis over: the SMALLEST value is at the top (a rank).
  const yReverse = o.yReverse === true;
  const y = (v) => (yReverse
    ? M.top + ((v - yS.lo) / ySpan) * plotH
    : M.top + plotH - ((v - yS.lo) / ySpan) * plotH);

  // --- x scale: evenly spaced categories. With a single point there is no
  //     interval to divide by, so it is centered instead. ------------------
  const single = nPoints === 1;
  const x = (i) => (single ? M.left + plotW / 2 : M.left + (i / (nPoints - 1)) * plotW);

  const parts = [];

  // gridlines + y ticks
  for (const t of yS.ticks) {
    const ty = y(t);
    parts.push(
      `<line x1="${M.left}" y1="${ty.toFixed(1)}" x2="${M.left + plotW}" y2="${ty.toFixed(1)}" ` +
      `stroke="${C.grid}" stroke-width="1"/>`,
      `<text x="${M.left - 8}" y="${(ty + 4).toFixed(1)}" text-anchor="end" fill="${C.dim}" ` +
      `font-size="${TICK_SIZE}" style="font-variant-numeric:tabular-nums">${esc(fmt(t))}</text>`
    );
  }

  // zero reference rule, one step stronger than the grid
  if (o.zeroLine && yS.lo <= 0 && yS.hi >= 0) {
    parts.push(
      `<line x1="${M.left}" y1="${y(0).toFixed(1)}" x2="${M.left + plotW}" y2="${y(0).toFixed(1)}" ` +
      `stroke="${C.dim}" stroke-width="1"/>`
    );
  }

  // x ticks - thinned so labels never collide (keep at most ~14)
  const everyN = Math.max(1, Math.ceil(nPoints / Math.max(2, Math.floor(plotW / 46))));
  for (let i = 0; i < nPoints; i++) {
    if (i % everyN !== 0 && i !== nPoints - 1) continue;
    const label = xLabels[i] == null ? String(i + 1) : xLabels[i];
    parts.push(
      `<text x="${x(i).toFixed(1)}" y="${M.top + plotH + 18}" text-anchor="middle" ` +
      `fill="${C.dim}" font-size="${TICK_SIZE}">${esc(label)}</text>`
    );
  }

  // y axis label (rotated)
  if (o.yLabel) {
    parts.push(
      `<text transform="translate(13,${M.top + plotH / 2}) rotate(-90)" text-anchor="middle" ` +
      `fill="${C.dim}" font-size="${TICK_SIZE}">${esc(o.yLabel)}</text>`
    );
  }

  // --- series paths -------------------------------------------------------
  // Non-finite values break the path into subpaths so a hole is a gap, not a
  // straight line through missing data. A run of length 1 gets a dot instead.
  const dimmed = (key) => highlight && key !== highlight;
  const backParts = [];  // dimmed series - painted first
  const frontParts = []; // emphasized (or all, when nothing is highlighted)
  const dotParts = [];
  const labelParts = [];

  series.forEach((s) => {
    const isDim = dimmed(s.key);
    const opacity = isDim ? 0.16 : 1;
    const width = highlight && !isDim ? 2.5 : 2;
    let d = '';
    let runLen = 0;
    let lastIdx = -1;
    for (let i = 0; i < nPoints; i++) {
      const v = s.values[i];
      if (!isNum(v)) { if (runLen === 1) singleDot(s, lastIdx, opacity); runLen = 0; continue; }
      d += (runLen === 0 ? 'M' : 'L') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
      runLen++;
      lastIdx = i;
    }
    const endedIsolated = runLen === 1; // last point has no neighbour -> already a dot
    if (endedIsolated) singleDot(s, lastIdx, opacity);
    // A path made only of movetos draws nothing; skip it rather than emit dead ink.
    if (d.indexOf('L') !== -1) {
      (isDim ? backParts : frontParts).push(
        `<path d="${d}" fill="none" stroke="${esc(s.color)}" stroke-width="${width}" ` +
        `stroke-linejoin="round" stroke-linecap="round" opacity="${opacity}">` +
        `<title>${esc(s.name)}</title></path>`
      );
    }
    // Direct end-labels only when they cannot pile up: <= 4 series, or the
    // single highlighted one. Past that the legend and tooltip carry identity.
    const showLabel = (series.length <= 4 && !highlight) || (highlight && !isDim);
    if (showLabel && lastIdx >= 0 && isNum(s.values[lastIdx])) {
      const lx = x(lastIdx), ly = y(s.values[lastIdx]);
      if (!endedIsolated) { // don't stack a second dot on an isolated end point
        dotParts.push(
          `<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="4" fill="${esc(s.color)}" ` +
          `stroke="${C.surface}" stroke-width="2"/>`
        );
      }
      const txt = fmt(s.values[lastIdx]);
      const fits = lx + 8 + textWidth(txt, TICK_SIZE) <= M.left + plotW;
      labelParts.push(
        `<text x="${(fits ? lx + 8 : lx - 8).toFixed(1)}" y="${(ly + 4).toFixed(1)}" ` +
        `text-anchor="${fits ? 'start' : 'end'}" fill="${C.text}" font-size="${TICK_SIZE}" ` +
        `style="font-variant-numeric:tabular-nums">${esc(txt)}</text>`
      );
    }

    function singleDot(ser, i, op) {
      dotParts.push(
        `<circle cx="${x(i).toFixed(1)}" cy="${y(ser.values[i]).toFixed(1)}" r="4" ` +
        `fill="${esc(ser.color)}" stroke="${C.surface}" stroke-width="2" opacity="${op}">` +
        `<title>${esc(ser.name)}</title></circle>`
      );
    }
  });

  // dimmed series first, so the emphasized one paints on top of them
  parts.push(...backParts, ...frontParts);

  // The reference line over the series (it is thin and dashed, so it hides
  // nothing), named just above its last point, inside the plot.
  if (ref) {
    let d = '', open = false, last = -1;
    for (let i = 0; i < nPoints; i++) {
      const v = ref.values[i];
      if (!isNum(v)) { open = false; continue; }
      d += (open ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
      open = true;
      last = i;
    }
    // A lone point has no line to dash: a short level dash marks it instead.
    if (d.indexOf('L') === -1 && last >= 0) {
      d = `M${(x(last) - 8).toFixed(1)},${y(ref.values[last]).toFixed(1)}L${(x(last) + 8).toFixed(1)},${y(ref.values[last]).toFixed(1)}`;
    }
    parts.push(refPath(d, 'ff-ref'));
    if (last >= 0) {
      const lx = x(last), ly = y(ref.values[last]);
      const wide = lx - M.left > textWidth(ref.label, TICK_SIZE) + 8;
      parts.push(refLabel(wide ? lx - 4 : lx + 4, ly - 6, ref.label, wide ? 'end' : 'start'));
    }
  }
  parts.push(...dotParts, ...labelParts);

  // --- crosshair + hover markers (hidden until the pointer enters) ---------
  parts.push(
    `<line class="ff-cross" x1="0" y1="${M.top}" x2="0" y2="${M.top + plotH}" ` +
    `stroke="${C.dim}" stroke-width="1" opacity="0"/>`
  );
  parts.push(`<g class="ff-focus" opacity="0"></g>`);
  parts.push(
    `<rect class="ff-overlay" x="${M.left}" y="${M.top}" width="${plotW}" height="${plotH}" ` +
    `fill="transparent" style="cursor:crosshair"/>`
  );

  // plot frame baseline
  parts.push(
    `<line x1="${M.left}" y1="${M.top + plotH}" x2="${M.left + plotW}" y2="${M.top + plotH}" ` +
    `stroke="${C.axis}" stroke-width="1"/>`
  );

  // --- legend (always present for >= 2 series; click to highlight) ---------
  let legendH = 0;
  if (series.length >= 2) {
    const rowH = 20;
    const legendLeft = 4;
    const legendRight = W - 4;
    // Longest label a single legend entry may use before it is ellipsized.
    //
    // ON A PHONE (under 420px) ten team names wrapped to five rows under every
    // chart - 100px of legend, three charts running. There the legend is a
    // GRID: three rows at most, every entry one cell wide, its name shortened
    // to the cell (and never past ~90px). The full name stays in the entry's
    // <title>, its aria-label and the tooltip.
    const narrow = W < 420;
    const perRow = narrow ? Math.max(1, Math.ceil(series.length / 3)) : 0;
    const cellW = narrow ? (legendRight - legendLeft) / perRow : 0;
    const maxLabel = narrow
      ? Math.max(24, Math.min(90, cellW - 22 - 6))
      : Math.max(40, legendRight - legendLeft - 22 - 16);
    let cx = legendLeft, cy = height + 6, rows = 1;
    series.forEach((s, si) => {
      const label = truncateToWidth(s.name, LABEL_SIZE, maxLabel);
      const iw = narrow ? cellW : 22 + textWidth(label, LABEL_SIZE) + 16;
      if (narrow) {
        if (si > 0 && si % perRow === 0) { cx = legendLeft; cy += rowH; rows++; }
      } else if (cx + iw > legendRight && cx > legendLeft) { cx = legendLeft; cy += rowH; rows++; }
      const isDim = dimmed(s.key);
      parts.push(
        `<g class="ff-legend-item" data-name="${esc(s.name)}" data-key="${esc(s.key)}" style="cursor:pointer" ` +
        `opacity="${isDim ? 0.4 : 1}" tabindex="0" role="button" aria-label="${esc(s.name)}">` +
        `<title>${esc(s.name)}</title>` +
        `<rect x="${cx.toFixed(1)}" y="${cy - 12}" width="${(iw - (narrow ? 4 : 10)).toFixed(1)}" height="${rowH}" fill="transparent"/>` +
        `<line x1="${cx.toFixed(1)}" y1="${cy}" x2="${(cx + 16).toFixed(1)}" y2="${cy}" stroke="${esc(s.color)}" ` +
        `stroke-width="${highlight === s.key ? 3 : 2}" stroke-linecap="round"/>` +
        `<text x="${(cx + 22).toFixed(1)}" y="${cy + 4}" fill="${C.text}" font-size="${LABEL_SIZE}">${esc(label)}</text>` +
        `</g>`
      );
      cx += iw;
    });
    legendH = rows * rowH + 8;
  }

  const totalH = height + legendH;
  const title = o.yLabel ? String(o.yLabel) + ' by ' + (series.length) + ' teams' : 'Line chart';
  const markup =
    `<svg viewBox="0 0 ${W} ${totalH}" width="100%" role="img" aria-label="${esc(title)}" ` +
    `style="width:100%;height:auto;display:block;font-family:${FONT}">${parts.join('')}</svg>`;

  const svg = mount(container, markup);
  if (!svg) return null;
  svg.__ffRef = ref ? ref.values.map((v) => (isNum(v) ? v : null)) : null;

  // --- interactivity ------------------------------------------------------
  const tip = createTooltip(container, { navigate: o.navigate });
  const hrefFor = typeof o.hrefFor === 'function' ? o.hrefFor : null;
  const cross = svg.querySelector('.ff-cross');
  const focus = svg.querySelector('.ff-focus');
  const overlay = svg.querySelector('.ff-overlay');

  if (overlay && cross && focus && tip) {
    const nearestIndex = (ux) => {
      if (single) return 0;
      const t = (ux - M.left) / plotW;
      return Math.max(0, Math.min(nPoints - 1, Math.round(t * (nPoints - 1))));
    };
    const onMove = (evt) => {
      const p = pointerPos(svg, container, evt);
      const i = nearestIndex(p.ux);
      const px = x(i);
      cross.setAttribute('x1', px.toFixed(1));
      cross.setAttribute('x2', px.toFixed(1));
      cross.setAttribute('opacity', '1');

      // markers on every series at this x, and one tooltip listing them all
      const rows = [];
      let markers = '';
      for (const s of series) {
        const v = s.values[i];
        if (!isNum(v)) continue;
        if (!dimmed(s.key)) {
          markers += `<circle cx="${px.toFixed(1)}" cy="${y(v).toFixed(1)}" r="4" ` +
            `fill="${esc(s.color)}" stroke="${C.surface}" stroke-width="2"/>`;
        }
        rows.push({ color: s.color, name: s.name, value: fmt(v) });
      }
      // The reference takes its place among the teams, so the card shows who
      // was over it and who under.
      if (ref && isNum(ref.values[i])) rows.push({ ref: true, name: ref.label, value: fmt(ref.values[i]) });
      focus.innerHTML = markers;
      focus.setAttribute('opacity', '1');
      // Top of the chart first: the biggest value, or rank 1 on a turned axis.
      const asNum = (r) => parseFloat(String(r.value).replace(/,/g, ''));
      rows.sort((a, b) => (yReverse ? asNum(a) - asNum(b) : asNum(b) - asNum(a)));
      const heading = xLabels[i] == null ? String(i + 1) : String(xLabels[i]);
      // `tipTitle(index, label)` words the heading ("Week 3" for a bare "3");
      // `tipExtra(index)` adds rows under the series (the caller's own facts
      // about that x position). Both optional; neither changes a mark.
      const said = typeof o.tipTitle === 'function' ? o.tipTitle(i, heading) : null;
      const extra = typeof o.tipExtra === 'function' ? o.tipExtra(i, heading) : null;
      if (Array.isArray(extra)) for (const r of extra) if (r) rows.push(r);
      tip.show(said == null ? heading : String(said), rows, p.px, p.py, hrefFor ? hrefFor(i, heading) : null);
    };
    const onLeave = () => {
      cross.setAttribute('opacity', '0');
      focus.setAttribute('opacity', '0');
      tip.hide();
    };
    overlay.addEventListener('pointermove', onMove);
    overlay.addEventListener('pointerdown', onMove);
    overlay.addEventListener('pointerleave', onLeave);
  }

  // legend: click (or Enter/Space) a team to highlight it; again to clear
  const rerenderWith = (key) => lineChart(container, Object.assign({}, o, { highlight: key }));
  const items = typeof svg.querySelectorAll === 'function' ? svg.querySelectorAll('.ff-legend-item') : [];
  for (const item of items) {
    const toggle = () => {
      const key = item.getAttribute('data-key');
      rerenderWith(highlight === key ? null : key);
    };
    item.addEventListener('click', toggle);
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });
  }

  observeWidth(container, () => lineChart(container, o));
  return svg;
}

/* ================================================================== *
 * 2. Histogram
 * ================================================================== */

/**
 * Vertical bar histogram (score distribution).
 *
 * The bins are one nominal series, so every bar takes slot 1 - coloring bars
 * by their own height would re-encode what bar length already shows.
 *
 * @param {Element} container
 * @param {Object}  opts
 * @param {string[]} opts.bins
 * @param {number[]} opts.counts
 * @param {string}  opts.yLabel
 * @param {number}  [opts.height=240]
 * @param {Function} [opts.hrefFor]  (index, binLabel) -> href|null: where a
 *                                   click on that bar goes while its tooltip
 *                                   is up (see createTooltip)
 * @param {Function} [opts.tipFor]   (index, binLabel, count) ->
 *                                   { title, value, name }: the tooltip's
 *                                   words for that bar, when the bin and the
 *                                   axis label do not make a sentence
 *                                   ("Finishes 1st" / "2.3%" "of seasons").
 *                                   Without it: the bin, the count, yLabel.
 * @param {Function} [opts.navigate] (href, event) - replaces the navigation
 * @param {{at:number, label:string, value?:string, name?:string}} [opts.ref]
 *                                   a dashed REF line across the bars at `at`,
 *                                   in bins from the left edge (2.5 = the
 *                                   middle of the third bin); `label` above it
 *                                   ("Avg 112.3") and, with `value`, a row
 *                                   "value name" (name default "Avg") in every
 *                                   bar's tooltip
 * @returns {SVGElement|null}
 */
export function histogram(container, opts) {
  if (!container || typeof container !== 'object') return null;
  const o = opts || {};
  const height = isNum(o.height) && o.height > 80 ? o.height : 240;

  const bins = Array.isArray(o.bins) ? o.bins.map((b) => String(b == null ? '' : b)) : [];
  const rawCounts = Array.isArray(o.counts) ? o.counts : [];
  const n = Math.min(bins.length, rawCounts.length);
  // Non-finite counts are treated as zero rather than poisoning the scale.
  const counts = [];
  for (let i = 0; i < n; i++) counts.push(isNum(rawCounts[i]) ? Math.max(0, rawCounts[i]) : 0);

  if (!n) return emptyState(container, 'No data to chart', height);
  const maxCount = Math.max(...counts);
  if (!(maxCount > 0)) return emptyState(container, 'No observations in range', height);

  resetContainer(container);
  const W = measureWidth(container);
  const M = { top: 16, right: 14, bottom: 34, left: 46 };
  const plotW = Math.max(10, W - M.left - M.right);
  const plotH = Math.max(40, height - M.top - M.bottom);

  const yS = niceScale(0, maxCount, 4);
  const ySpan = yS.hi - yS.lo || 1;
  const y = (v) => M.top + plotH - ((v - yS.lo) / ySpan) * plotH;

  // Band per bin. The bar is 70% of its band up to 72px (docs/charts-plan.md
  // A1: a fixed 24px left four fifths of a laptop's plot as air), never
  // narrower than the 24px it used to be — so a phone's narrow bands draw as
  // they always did — and never wider than band - 2 (the surface gap between
  // neighbours).
  const band = plotW / n;
  const barW = Math.max(2, Math.min(band - 2, Math.max(24, Math.min(band * 0.7, 72))));
  // A band with room for a number carries one on every bar; a narrower one
  // only on the peak, where the neighbours' numbers would run together.
  const capEvery = band >= 34;

  const parts = [];
  for (const t of yS.ticks) {
    const ty = y(t);
    parts.push(
      `<line x1="${M.left}" y1="${ty.toFixed(1)}" x2="${M.left + plotW}" y2="${ty.toFixed(1)}" ` +
      `stroke="${C.grid}" stroke-width="1"/>`,
      `<text x="${M.left - 8}" y="${(ty + 4).toFixed(1)}" text-anchor="end" fill="${C.dim}" ` +
      `font-size="${TICK_SIZE}" style="font-variant-numeric:tabular-nums">${esc(fmt(t))}</text>`
    );
  }
  if (o.yLabel) {
    parts.push(
      `<text transform="translate(12,${M.top + plotH / 2}) rotate(-90)" text-anchor="middle" ` +
      `fill="${C.dim}" font-size="${TICK_SIZE}">${esc(o.yLabel)}</text>`
    );
  }

  const color = SERIES_COLORS[0];
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 42))));
  const peak = counts.indexOf(maxCount);

  for (let i = 0; i < n; i++) {
    const cx = M.left + band * (i + 0.5);
    const bx = cx - barW / 2;
    const by = y(counts[i]);
    const bh = Math.max(0, M.top + plotH - by);
    if (bh > 0) {
      parts.push(
        `<path class="ff-bar" data-i="${i}" d="${barPathUp(bx, by, barW, bh, 4)}" fill="${color}">` +
        `<title>${esc(bins[i])}: ${esc(fmt(counts[i]))}</title></path>`
      );
    }
    if (i % labelEvery === 0 || i === n - 1) {
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${M.top + plotH + 18}" text-anchor="middle" ` +
        `fill="${C.dim}" font-size="${TICK_SIZE}">${esc(bins[i])}</text>`
      );
    }
    // The value on the cap: every bar that has one when the band has the
    // room, else the peak alone. An empty bin, or one that prints as 0, gets
    // nothing — a row of zeros along the axis is noise.
    if (i === peak || (capEvery && bh > 0 && fmt(counts[i]) !== '0')) {
      parts.push(
        `<text class="ff-cap" x="${cx.toFixed(1)}" y="${(by - 6).toFixed(1)}" text-anchor="middle" fill="${C.text}" ` +
        `font-size="${TICK_SIZE}" style="font-variant-numeric:tabular-nums">${esc(fmt(counts[i]))}</text>`
      );
    }
    // Hit target is the whole band, not just the painted bar.
    parts.push(
      `<rect class="ff-hit" data-i="${i}" x="${(M.left + band * i).toFixed(1)}" y="${M.top}" ` +
      `width="${band.toFixed(1)}" height="${plotH}" fill="transparent"/>`
    );
  }

  parts.push(
    `<line x1="${M.left}" y1="${M.top + plotH}" x2="${M.left + plotW}" y2="${M.top + plotH}" ` +
    `stroke="${C.axis}" stroke-width="1"/>`
  );

  // The reference, over the bars, its words at the top of the plot.
  const ref = o.ref && isNum(o.ref.at) && o.ref.at >= 0 && o.ref.at <= n ? o.ref : null;
  if (ref) {
    const rx = M.left + band * ref.at;
    const label = String(ref.label || 'Avg');
    const right = rx + 4 + textWidth(label, TICK_SIZE) <= M.left + plotW;
    parts.push(
      refLine(rx, M.top, rx, M.top + plotH, 'ff-ref'),
      refLabel(right ? rx + 4 : rx - 4, M.top + 9, label, right ? 'start' : 'end')
    );
  }

  const markup =
    `<svg viewBox="0 0 ${W} ${height}" width="100%" role="img" ` +
    `aria-label="${esc((o.yLabel || 'Count') + ' by bin')}" ` +
    `style="width:100%;height:auto;display:block;font-family:${FONT}">${parts.join('')}</svg>`;

  const svg = mount(container, markup);
  if (!svg) return null;

  const tip = createTooltip(container, { navigate: o.navigate });
  const hrefFor = typeof o.hrefFor === 'function' ? o.hrefFor : null;
  const tipFor = typeof o.tipFor === 'function' ? o.tipFor : null;
  const hits = typeof svg.querySelectorAll === 'function' ? svg.querySelectorAll('.ff-hit') : [];
  const bars = typeof svg.querySelectorAll === 'function' ? svg.querySelectorAll('.ff-bar') : [];
  const barByIndex = {};
  for (const b of bars) barByIndex[b.getAttribute('data-i')] = b;

  if (tip) {
    for (const hit of hits) {
      const i = hit.getAttribute('data-i');
      const bar = barByIndex[i];
      const enter = (evt) => {
        const p = pointerPos(svg, container, evt);
        if (bar) bar.setAttribute('opacity', '0.8');
        const said = tipFor ? tipFor(+i, bins[+i], counts[+i]) : null;
        const rows = [said
          ? { color, name: said.name || '', value: said.value == null ? fmt(counts[+i]) : String(said.value) }
          : { color, name: (o.yLabel || 'count'), value: fmt(counts[+i]) }];
        if (ref && ref.value != null) rows.push({ ref: true, name: ref.name || 'Avg', value: String(ref.value) });
        tip.show(said ? said.title : bins[+i], rows, p.px, p.py, hrefFor ? hrefFor(+i, bins[+i]) : null);
      };
      hit.addEventListener('pointermove', enter);
      // A finger produces no `pointermove` before it lands, so on a phone a tap
      // on a bar did nothing at all and the counts behind this chart were
      // unreadable. `pointerdown` is what a tap actually is. The line chart
      // above already listens for both, for the same reason.
      hit.addEventListener('pointerdown', enter);
      hit.addEventListener('pointerleave', () => {
        if (bar) bar.removeAttribute('opacity');
        tip.hide();
      });
    }
  }

  observeWidth(container, () => histogram(container, o));
  return svg;
}

/* ================================================================== *
 * 3. Box plot
 * ================================================================== */

/**
 * Horizontal box-and-whisker, one row per team.
 *
 * Whisker convention: this function draws exactly the five numbers it is
 * given. `min`/`max` are treated as the whisker ends (whatever rule the
 * caller used to compute them - full range, or the 1.5 x IQR fence), and
 * anything in `outliers` is drawn as a separate dot beyond them. Values are
 * repaired if they arrive unsorted, and the whiskers are clamped so they can
 * never point back inside the box.
 *
 * @param {Element} container
 * @param {Object}  opts
 * @param {Array}   opts.rows  [{ name, min, q1, median, q3, max, outliers?, color?, href? }]
 *                             `color` pins a row to its team's palette slot -
 *                             see the note on positional fallback below.
 *                             `href`: where a click on that row goes while
 *                             its tooltip is up (see createTooltip).
 * @param {Function} [opts.navigate] (href, event) - replaces the navigation
 * @param {string}  [opts.mode]  'dots' draws each row's `points`
 *                             ([{ value, label, href? }], one per week) in
 *                             place of its box, on the same scale in the same
 *                             space. A row with no points keeps its box.
 * @param {Function} [opts.tipRows] (row, point|null) -> [{ name, value, color? }]
 *                             the tooltip's rows, in the page's own words
 * @param {{at:number,label:string}} [opts.vline]  a dotted vertical line, named
 * @param {Array}   [opts.groups]  [{ key, label, color, hollow? }]: in 'dots' a
 *                             point takes its `group`'s colour (a ring when
 *                             `hollow`), with the scatter's chips under the plot
 * @param {string}  [opts.focus]  the group picked out; `onFocus(key|null)`
 * @param {boolean} [opts.reserveLegend]  keep the chips' strip with no groups too
 * @param {string}  opts.xLabel
 * @param {number}  [opts.height]     overrides the row-derived height
 * @param {string|number} [opts.highlight] row id (or name, for a row with
 *                                    no id) to emphasize; the others dim,
 *                                    matching lineChart's legend behaviour
 * @param {string}  [opts.sideLabel='Avg']  a row's `side` (a number) is printed
 *                                    in a column right of the plot, headed by
 *                                    this word on the axis line, with a small
 *                                    dashed REF tick at that value on the row
 * @returns {SVGElement|null}
 */
export function boxPlot(container, opts) {
  if (!container || typeof container !== 'object') return null;
  const o = opts || {};
  const rawRows = Array.isArray(o.rows) ? o.rows : [];

  const rows = [];
  rawRows.forEach((r, i) => {
    if (!r) return;
    const five = [r.min, r.q1, r.median, r.q3, r.max];
    if (!five.every(isNum)) return; // skip rows with missing/NaN summary stats
    const sorted = five.slice().sort((a, b) => a - b); // repair out-of-order input
    const outliers = (Array.isArray(r.outliers) ? r.outliers : []).filter(isNum);
    const name = String(r.name == null ? 'Row ' + (i + 1) : r.name);
    rows.push({
      name,
      // Matched by `highlight`: the caller's id when given (rule 9), else the name.
      key: r.id != null ? String(r.id) : name,
      min: sorted[0], q1: sorted[1], median: sorted[2], q3: sorted[3], max: sorted[4],
      outliers,
      side: isNum(r.side) ? r.side : null,
      // Prefer the caller's colour. Box-plot rows normally arrive sorted by
      // median, so colouring by position here handed a team a different colour
      // than the line charts gave it (which index the team list) - breaking the
      // "a team keeps its colour everywhere" rule the palette is built on. The
      // positional fallback only applies when the caller has no opinion.
      color: r.color || SERIES_COLORS[i % SERIES_COLORS.length],
      href: r.href ? String(r.href) : null,
      // `mode: 'dots'` draws these instead of the box: one per week.
      points: (Array.isArray(r.points) ? r.points : [])
        .filter((p) => p && isNum(p.value))
        .map((p) => ({
          value: p.value,
          label: p.label == null ? '' : String(p.label),
          href: p.href ? String(p.href) : null,
          group: p.group == null ? null : String(p.group),
          row: p.row || null,
        })),
    });
  });

  const rowH = 30;
  if (!rows.length) return emptyState(container, 'No data to chart', o.height || 200);
  const dotMode = o.mode === 'dots';
  const seenGroups = new Set(rows.flatMap((r) => r.points.map((p) => p.group)));
  const groups = dotMode ? (o.groups || []).filter((g) => seenGroups.has(String(g.key))) : [];
  const groupOf = new Map(groups.map((g) => [String(g.key), g]));
  const focusGroup = o.focus != null && groupOf.has(String(o.focus)) ? String(o.focus) : null;
  const dimmed = (p) => focusGroup !== null && p.group !== focusGroup;

  resetContainer(container);
  const W = measureWidth(container);

  // Label gutter: enough for the longest name, but never more than 38% of the
  // width - 32% under 420px, where the names are also a size smaller (11px),
  // so a phone's plot is not a third names.
  const narrow = W < 420;
  const nameSize = narrow ? TICK_SIZE : LABEL_SIZE;
  const longest = rows.reduce((m, r) => Math.max(m, textWidth(r.name, nameSize)), 0);
  const gutter = Math.min(Math.max(64, longest + 12), W * (narrow ? 0.32 : 0.38));
  // The side column (a row's average): room for "999.9" right of the plot.
  const sided = rows.some((r) => r.side !== null);
  const sideW = sided ? Math.max(34, Math.ceil(textWidth('999.9', TICK_SIZE)) + 10) : 0;
  // 42 under the plot, not 34: the axis label used to touch the tick numbers.
  const M = { top: 12, right: 18 + sideW, bottom: 42, left: gutter };
  const plotW = Math.max(10, W - M.left - M.right);
  const plotH = rows.length * rowH;
  const height = isNum(o.height) && o.height > 60 ? o.height : M.top + plotH + M.bottom;
  const scaleH = Math.max(20, height - M.top - M.bottom);
  const actualRowH = scaleH / rows.length;

  // x domain covers whiskers AND outliers so no mark falls off the plot.
  let lo = Infinity, hi = -Infinity;
  // The weeks are NOT added to it: they are the numbers the box was made from,
  // so they are inside it already, and the scale must not move when the view
  // switches between boxes and dots.
  for (const r of rows) {
    lo = Math.min(lo, r.min, ...r.outliers);
    hi = Math.max(hi, r.max, ...r.outliers);
  }
  const xS = niceScale(lo, hi, 5);
  const xSpan = xS.hi - xS.lo || 1;
  const x = (v) => M.left + ((v - xS.lo) / xSpan) * plotW;

  const parts = [];
  for (const t of xS.ticks) {
    const tx = x(t);
    parts.push(
      `<line x1="${tx.toFixed(1)}" y1="${M.top}" x2="${tx.toFixed(1)}" y2="${M.top + scaleH}" ` +
      `stroke="${C.grid}" stroke-width="1"/>`,
      `<text x="${tx.toFixed(1)}" y="${M.top + scaleH + 18}" text-anchor="middle" fill="${C.dim}" ` +
      `font-size="${TICK_SIZE}" style="font-variant-numeric:tabular-nums">${esc(fmt(t))}</text>`
    );
  }
  if (o.xLabel) {
    parts.push(
      `<text x="${(M.left + plotW / 2).toFixed(1)}" y="${height - 4}" text-anchor="middle" ` +
      `fill="${C.dim}" font-size="${TICK_SIZE}">${esc(o.xLabel)}</text>`
    );
  }

  const boxH = Math.max(8, Math.min(16, actualRowH * 0.52));
  // Same contract as lineChart: an unknown name highlights nothing rather than
  // dimming everything.
  const want = o.highlight == null || o.highlight === '' ? null : String(o.highlight);
  const highlight = want !== null && rows.some((r) => r.key === want) ? want : null;

  // THE DOTTED LINE (Tim, 2026-11-30), under the dots, its number above the plot.
  const vline = o.vline && isNum(o.vline.at) && o.vline.at >= xS.lo && o.vline.at <= xS.hi ? o.vline : null;
  if (vline) {
    const vx = x(vline.at);
    const half = textWidth(String(vline.label), TICK_SIZE) / 2;
    parts.push(
      `<line class="ff-vline" x1="${vx.toFixed(1)}" y1="${M.top}" x2="${vx.toFixed(1)}" y2="${M.top + scaleH}" ` +
      `stroke="${C.text}" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round" pointer-events="none"/>`,
      `<text class="ff-vline-label" x="${Math.min(W - half - 2, Math.max(half, vx)).toFixed(1)}" y="${M.top - 2}" ` +
      `text-anchor="middle" fill="${C.text}" font-size="${TICK_SIZE}">${esc(vline.label)}</text>`
    );
  }

  rows.forEach((r, i) => {
    const cy = M.top + actualRowH * (i + 0.5);
    const isDim = Boolean(highlight) && r.key !== highlight;
    const rowOp = isDim ? 0.22 : 1;
    // clamp: a whisker end that sits inside the box would draw backwards
    const wLo = Math.min(r.min, r.q1);
    const wHi = Math.max(r.max, r.q3);
    const x1 = x(wLo), x2 = x(wHi);
    const bx1 = x(r.q1), bx2 = x(r.q3);
    const boxW = Math.max(1.5, bx2 - bx1); // a zero-IQR team still shows a sliver

    const summary = `${r.name}: min ${fmt(r.min)}, Q1 ${fmt(r.q1)}, median ${fmt(r.median)}, ` +
      `Q3 ${fmt(r.q3)}, max ${fmt(r.max)}`;

    // EVERY WEEK AS A DOT (docs/charts-plan.md B5): the same row on the same
    // scale, with the weeks themselves where the box summarised them. A faint
    // rule joins the lowest to the highest so a row reads as one team, and a
    // ring (hidden until a dot is previewed) marks the week being read. A row
    // handed no weeks keeps its box.
    const asDots = dotMode && r.points.length > 0;
    if (asDots) {
      const xs = r.points.map((p) => x(p.value));
      parts.push(
        `<g opacity="${rowOp}"><title>${esc(summary)}</title>` +
        `<line x1="${Math.min(...xs).toFixed(1)}" y1="${cy.toFixed(1)}" x2="${Math.max(...xs).toFixed(1)}" ` +
        `y2="${cy.toFixed(1)}" stroke="${esc(r.color)}" stroke-width="1.5" opacity="0.35"/>` +
        r.points.map((p, k) => {
          const g = groupOf.get(p.group);
          const color = esc(g ? g.color : r.color);
          const ink = g && g.hollow
            ? `r="4" fill="${C.surface}" stroke="${color}" stroke-width="2"`
            : `r="4.5" fill="${color}" stroke="${C.surface}" stroke-width="1.5"`;
          return `<circle class="ff-week-dot" data-row="${i}" data-k="${k}" cx="${xs[k].toFixed(1)}" ` +
            `cy="${cy.toFixed(1)}" ${ink}${dimmed(p) ? ' opacity="0.15"' : ''}/>`;
        }).join('') +
        `</g>`
      );
    } else parts.push(
      `<g opacity="${rowOp}"><title>${esc(summary)}</title>` +
      // whisker rule + end caps
      `<line x1="${x1.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${cy.toFixed(1)}" ` +
      `stroke="${esc(r.color)}" stroke-width="1.5" opacity="0.75"/>` +
      `<line x1="${x1.toFixed(1)}" y1="${(cy - boxH * 0.32).toFixed(1)}" x2="${x1.toFixed(1)}" ` +
      `y2="${(cy + boxH * 0.32).toFixed(1)}" stroke="${esc(r.color)}" stroke-width="1.5" opacity="0.75"/>` +
      `<line x1="${x2.toFixed(1)}" y1="${(cy - boxH * 0.32).toFixed(1)}" x2="${x2.toFixed(1)}" ` +
      `y2="${(cy + boxH * 0.32).toFixed(1)}" stroke="${esc(r.color)}" stroke-width="1.5" opacity="0.75"/>` +
      // interquartile box
      `<rect x="${bx1.toFixed(1)}" y="${(cy - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" ` +
      `height="${boxH.toFixed(1)}" rx="3" fill="${esc(r.color)}"/>` +
      // median: a 2px gap in the surface color, not an extra stroke of ink
      `<line x1="${x(r.median).toFixed(1)}" y1="${(cy - boxH / 2).toFixed(1)}" ` +
      `x2="${x(r.median).toFixed(1)}" y2="${(cy + boxH / 2).toFixed(1)}" ` +
      `stroke="${C.surface}" stroke-width="2"/>` +
      `</g>`
    );

    // (As dots, an outlier week is already one of the dots.)
    for (const ov of asDots ? [] : r.outliers) {
      parts.push(
        `<circle cx="${x(ov).toFixed(1)}" cy="${cy.toFixed(1)}" r="3" fill="${esc(r.color)}" ` +
        `stroke="${C.surface}" stroke-width="1.5" opacity="${(0.9 * rowOp).toFixed(2)}">` +
        `<title>${esc(r.name)} outlier: ${esc(fmt(ov))}</title></circle>`
      );
    }

    // The row's side number (its average) right of the plot, and a short dashed
    // tick at that value on the row, so it can be read against the box.
    if (r.side !== null) {
      const sx = x(r.side);
      if (sx >= M.left - 0.5 && sx <= M.left + plotW + 0.5) {
        parts.push(refLine(sx, cy - boxH / 2 - 3, sx, cy + boxH / 2 + 3, 'ff-ref ff-side-tick', rowOp));
      }
      parts.push(
        `<text class="ff-side" x="${(W - 6).toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="end" ` +
        `fill="${isDim ? C.dim : C.text}" font-size="${TICK_SIZE}" style="font-variant-numeric:tabular-nums">` +
        `${esc(fmt(r.side))}</text>`
      );
    }

    // Row label in the gutter, in text ink - the colored box beside it carries
    // identity. Truncated (never clipped) if the gutter is too narrow; the full
    // name stays in the row's <title>.
    const labelMax = M.left - 14;
    parts.push(
      `<text x="${(M.left - 10).toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="end" ` +
      `fill="${isDim ? C.dim : C.text}" font-size="${nameSize}" ` +
      `font-weight="${highlight && !isDim ? 600 : 400}">` +
      `<title>${esc(r.name)}</title>${esc(truncateToWidth(r.name, nameSize, labelMax))}</text>`
    );

    // A FULL-WIDTH INVISIBLE BAND PER ROW, so the five numbers can be read on a
    // phone. Everything above puts them in an SVG <title>, which iOS Safari
    // draws nothing for — so a box plot there was ten coloured smears against a
    // "Points" axis and no way to get a number out of it. The band is the whole
    // row rather than the box, because a whisker is 1.5px of ink and a median a
    // 2px gap: aiming a thumb at either is not a thing that happens.
    //
    // Drawn LAST so it sits above the marks and takes the pointer, and it
    // includes the label gutter so tapping a team's name works too, which is
    // the obvious thing to try.
    parts.push(
      `<rect class="ff-box-hit" data-i="${i}" x="0" y="${(cy - actualRowH / 2).toFixed(1)}" ` +
      `width="${W}" height="${actualRowH.toFixed(1)}" fill="transparent"/>`
    );
  });

  // The side column's heading, on the tick line under it.
  if (sided) {
    parts.push(
      `<text class="ff-side-head" x="${(W - 6).toFixed(1)}" y="${M.top + scaleH + 18}" text-anchor="end" ` +
      `fill="${C.dim}" font-size="${TICK_SIZE}">${esc(o.sideLabel || 'Avg')}</text>`
    );
  }

  // The ring for the week being read (dots only), above the marks and under no hit band's way.
  if (dotMode) {
    parts.push(
      `<circle class="ff-week-focus" cx="0" cy="0" r="8" fill="none" stroke="${C.text}" ` +
      `stroke-width="2" opacity="0" pointer-events="none"/>`
    );
  }

  const markup =
    `<svg viewBox="0 0 ${W} ${height}" width="100%" role="img" ` +
    `aria-label="${esc('Distribution by team' + (o.xLabel ? ' (' + o.xLabel + ')' : ''))}" ` +
    `style="width:100%;height:auto;display:block;font-family:${FONT}">${parts.join('')}</svg>`;

  const svg = mount(container, markup);
  if (!svg) return null;
  svg.__ffSide = rows.map((r) => ({ key: r.key, side: r.side }));

  // The same shared tooltip the line chart and the histogram use, so a box
  // plot's numbers arrive looking like every other number on the site. Five
  // rows, because a five-number summary is five facts and running them into one
  // sentence is what the <title> was already doing badly.
  const tip = createTooltip(container, { navigate: o.navigate });
  const hits = typeof svg.querySelectorAll === 'function' ? svg.querySelectorAll('.ff-box-hit') : [];
  if (tip) {
    for (const hit of hits) {
      const r = rows[+hit.getAttribute('data-i')];
      if (!r) continue;
      // `pointerdown` as well as `pointermove`: a finger produces no move before
      // it lands, so without it a tap does nothing at all. Same pair, and the
      // same reason, as the histogram's bars.
      const ring = svg.querySelector('.ff-week-focus');
      const rowIndex = +hit.getAttribute('data-i');
      const enter = (evt) => {
        const p = pointerPos(svg, container, evt);
        // AS DOTS: the week nearest the pointer along the row is the one read,
        // and the click goes to THAT week (its own href, else the row's).
        if (dotMode && r.points.length) {
          let best = 0, bestD = Infinity;
          r.points.forEach((pt, k) => {
            const d = Math.abs(x(pt.value) - p.ux);
            if (d < bestD) { bestD = d; best = k; }
          });
          const pt = r.points[best];
          if (ring) {
            ring.setAttribute('cx', x(pt.value).toFixed(1));
            ring.setAttribute('cy', (M.top + actualRowH * (rowIndex + 0.5)).toFixed(1));
            ring.setAttribute('opacity', '1');
          }
          const own = typeof o.tipRows === 'function' ? o.tipRows(r, pt) : null;
          tip.show(r.name, Array.isArray(own) ? own
            : [{ color: r.color, name: pt.label, value: fmt(pt.value) }], p.px, p.py, pt.href || r.href || null);
          return;
        }
        // `tipRows(row)` lets the page word the three rows; the default is the
        // statistician's.
        const own = typeof o.tipRows === 'function' ? o.tipRows(r, null) : null;
        tip.show(r.name, Array.isArray(own) ? own : [
          { color: r.color, name: 'median', value: fmt(r.median) },
          { name: 'Q1 – Q3', value: `${fmt(r.q1)} – ${fmt(r.q3)}` },
          { name: 'min – max', value: `${fmt(r.min)} – ${fmt(r.max)}` },
          ...(r.side !== null ? [{ ref: true, name: (o.sideLabel || 'Avg').toLowerCase(), value: fmt(r.side) }] : []),
        ], p.px, p.py, r.href || null);
      };
      hit.addEventListener('pointermove', enter);
      hit.addEventListener('pointerdown', enter);
      hit.addEventListener('pointerleave', () => {
        if (ring) ring.setAttribute('opacity', '0');
        tip.hide();
      });
    }
  }

  if (o.reserveLegend || groups.length) {
    groupLegend(container, groups, focusGroup, o.groupLabel, o.reserveLegend, (key, pressed) => {
      o.focus = key;
      boxPlot(container, o);
      refocusChip(container, pressed);
      if (typeof o.onFocus === 'function') o.onFocus(key);
    });
  }

  observeWidth(container, () => boxPlot(container, o));
  return svg;
}

/* ================================================================== *
 * 4. Scatter: projected against actual
 * ================================================================== */

/** The chips under a dot graph; `pick(key|null, pressed)` on a press. `reserve`
 *  keeps a strip of one fixed height whatever is in it, so nothing below moves. */
function groupLegend(container, groups, focusKey, label, reserve, pick) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' ||
      typeof container.appendChild !== 'function') return;
  const legend = document.createElement('div');
  legend.setAttribute('class', 'ff-scatter-legend' +
    (reserve ? ' ff-legend-fixed' + (groups.length > 5 ? ' ff-legend-two' : '') : ''));
  if (groups.length) {
    legend.setAttribute('role', 'group');
    legend.setAttribute('aria-label', label || 'Groups');
  }
  for (const g of groups) {
    const color = String(g.color || SERIES_COLORS[0]);
    const b = document.createElement('button');
    b.setAttribute('type', 'button');
    b.setAttribute('class', 'ff-chip');
    b.setAttribute('data-group', String(g.key));
    b.setAttribute('aria-pressed', focusKey === String(g.key) ? 'true' : 'false');
    const sw = document.createElement('span');
    sw.setAttribute('class', 'ff-chip-sw');
    sw.setAttribute('style', g.hollow ? 'border:2px solid ' + color : 'background:' + color);
    b.appendChild(sw);
    const lb = document.createElement('span');
    lb.setAttribute('class', 'ff-chip-label');
    lb.textContent = g.label == null ? String(g.key) : String(g.label);
    b.appendChild(lb);
    legend.appendChild(b);
  }
  legend.addEventListener('click', (evt) => {
    const t = evt.target;
    const b = t && typeof t.closest === 'function' ? t.closest('button[data-group]') : null;
    if (!b) return;
    const k = b.getAttribute('data-group');
    const g = groups.find((it) => String(it.key) === k);
    const scrolled = legend.scrollLeft;
    pick(!g || String(focusKey) === k ? null : g.key, k);
    const now = typeof container.querySelector === 'function' ? container.querySelector('.ff-legend-fixed') : null;
    if (now) now.scrollLeft = scrolled;
  });
  container.appendChild(legend);
}

/** The chip pressed was replaced by the redraw: hand the keyboard back. */
function refocusChip(container, key) {
  if (typeof container.querySelectorAll !== 'function') return;
  for (const nb of container.querySelectorAll('button[data-group]')) {
    if (nb.getAttribute('data-group') === String(key) && typeof nb.focus === 'function') {
      try { nb.focus({ preventScroll: true }); } catch (_) { /* not focusable here */ }
    }
  }
}

/**
 * The least-squares regression line (LSRL) through a set of points.
 *
 *   slope     = Sxy / Sxx
 *   intercept = mean(y) - slope * mean(x)
 *   r         = Sxy / sqrt(Sxx * Syy)
 *
 * where Sxx, Syy and Sxy are the sums of squared (and cross) deviations from
 * the two means. A pair with either half missing or non-finite is not a point
 * and is skipped, never counted as zero.
 *
 * @param {Array} points  [{ x, y }]
 * @returns {{slope:number, intercept:number, r:number|null, r2:number|null, n:number}|null}
 *   null with fewer than two points, or when every x is the same (a vertical
 *   cloud has no slope). `r` is null when every y is the same: the line is
 *   flat and real, but there is no y-variance to correlate with. `r2` is r
 *   squared - the share of the differences in y the line accounts for, 1 when
 *   every point is on it - and null whenever r is.
 */
export function leastSquares(points) {
  if (!Array.isArray(points)) return null;
  let n = 0, sx = 0, sy = 0;
  const kept = [];
  for (const p of points) {
    if (!p || !isNum(p.x) || !isNum(p.y)) continue;
    kept.push(p);
    n++; sx += p.x; sy += p.y;
  }
  if (n < 2) return null;
  const mx = sx / n, my = sy / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of kept) {
    const dx = p.x - mx, dy = p.y - my;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  if (!(sxx > 1e-12)) return null;
  const slope = sxy / sxx;
  const r = syy > 1e-12 ? sxy / Math.sqrt(sxx * syy) : null;
  return {
    slope,
    intercept: my - slope * mx,
    r,
    r2: r === null ? null : r * r,
    n,
  };
}

/**
 * How far the fitted line's SLOPE is from the perfect line's, 1: |slope - 1|.
 * Tim, 2026-11-10: "the "off perfect" should be a measure of slope, not any y
 * axis change or whatnot. Basically what is the slope of the graph, and how far
 * away is that from 1". A shift up or down (the intercept) does not count.
 * 0 means the solid line runs parallel to y = x. (Until 11-10 this was the mean
 * up-and-down gap to y = x, in points.)
 *
 * @param {Array} points  [{ x, y }] - the same points the line was fitted to
 * @param {Object|null} [fit]  a leastSquares() result; fitted here if omitted
 * @returns {number|null}  null when there is no line (see leastSquares)
 */
export function offPerfect(points, fit) {
  if (!Array.isArray(points)) return null;
  const f = fit === undefined ? leastSquares(points) : fit;
  if (!f || !isNum(f.slope)) return null;
  return Math.abs(f.slope - 1);
}

/** The part of y = slope*x + intercept that lies inside the square [lo, hi]². */
function clipToSquare(slope, intercept, lo, hi) {
  let x1 = lo, x2 = hi;
  if (Math.abs(slope) < 1e-12) {
    if (intercept < lo || intercept > hi) return null;
  } else {
    const xa = (lo - intercept) / slope, xb = (hi - intercept) / slope;
    x1 = Math.max(lo, Math.min(xa, xb));
    x2 = Math.min(hi, Math.max(xa, xb));
    if (!(x2 > x1)) return null;
  }
  return { x1, y1: slope * x1 + intercept, x2, y2: slope * x2 + intercept };
}

/** The same for a window whose two axes differ: x in [xlo, xhi], y in [ylo, yhi]. */
function clipToRect(slope, intercept, xlo, xhi, ylo, yhi) {
  let x1 = xlo, x2 = xhi;
  if (Math.abs(slope) < 1e-12) {
    if (intercept < ylo || intercept > yhi) return null;
  } else {
    const xa = (ylo - intercept) / slope, xb = (yhi - intercept) / slope;
    x1 = Math.max(xlo, Math.min(xa, xb));
    x2 = Math.min(xhi, Math.max(xa, xb));
    if (!(x2 > x1)) return null;
  }
  return { x1, y1: slope * x1 + intercept, x2, y2: slope * x2 + intercept };
}

/** Points to a tenth, always with the decimal: 110.0, not 110. */
const tenth = (v) => (Math.round(v * 10) / 10).toFixed(1);

/**
 * Scatter of actual (up) against projected (across), with two lines on it:
 * the DOTTED y = x a perfect projection would sit on, and the SOLID
 * least-squares line the dots actually make.
 *
 * ONE SCALE SERVES BOTH AXES. The domain is fitted to every x and every y
 * together, so y = x runs corner to corner of the plot and a dot above the
 * dotted line really did beat its projection. Two separately "nice" axes would
 * tilt that line and make the picture a lie.
 *
 * THE PREVIEW IS A LINK. Hovering a dot (or tapping it - a finger has no
 * hover) opens a small overlay naming it; the overlay is an <a href> to that
 * performance and stays open while the pointer travels from the dot onto it.
 * It is absolutely positioned inside the container, so nothing on the page
 * moves or resizes. There is ONE set of listeners on the svg, not one per dot:
 * a season of players is ~2,700 dots, found by a nearest-dot scan.
 *
 * ANY CLICK ON THE CHART FOLLOWS THE PREVIEWED DOT (Tim, 2026-10-04: "if you
 * click at all while a specific point is selected (or being previewed)
 * whatsoever, bring it to the specific reference, not just if you click on the
 * preview box"). A mouse: hover previews, a click anywhere on the chart goes.
 * A finger: the first tap on a dot selects it, the next tap anywhere on the
 * chart goes - except a tap on a DIFFERENT dot, which moves the selection so
 * dots can be browsed. The preview stays a real link (keyboard, new tab).
 *
 * GROUPS (optional). With `groups`, each dot takes its group's colour and a
 * row of chips under the chart names the groups that have a dot. Pressing a
 * chip FOCUSES that group: the rest turn into a dim grey background that the
 * pointer cannot find, and the solid line is refitted to the focused dots
 * alone (the dotted perfect line and the axes never change). Pressing it again
 * clears the focus. The chips are HTML under the svg, so they are not "the
 * chart" for the click rule above.
 *
 * @param {Element} container
 * @param {Object}  opts
 * @param {Array}   opts.points   [{ x, y, name, detail?, week?, href?, key?, color? }]
 *                                x = projected, y = actual. `name` and `detail`
 *                                are untrusted text. `key` is what `highlight`
 *                                matches (rule 9: a team id, never a label).
 * @param {string}  [opts.xLabel]
 * @param {string}  [opts.yLabel]
 * @param {number}  [opts.height=320]  height of the plot block; the key adds a
 *                                     row below it
 * @param {string|number} [opts.highlight] key to emphasise
 * @param {string}  [opts.empty]   what to say when there is nothing to plot
 * @param {boolean} [opts.zoom]    fit each axis to its own values instead of
 *                                 one scale for both (see "ZOOM TO FIT" below)
 * @param {boolean} [opts.perfect=true]  draw the y = x line
 * @param {boolean} [opts.fitted=true]   draw the fitted line (none = no `__ffFit`)
 * @param {boolean} [opts.reserveLegend] keep the chips' strip with no groups too
 *                                 (a point may also carry `dx`/`dy`, a nudge in
 *                                 axis units for the drawing only, and `tip`,
 *                                 the preview's own lines)
 * @param {string}  [opts.perfectLabel='Perfect projection']
 * @param {string}  [opts.fitLabel='Best-fit line']
 * @param {Array}   [opts.groups]  [{ key, label, color }] in legend order; a
 *                                 point joins one through its `group`. Labels
 *                                 are untrusted text.
 * @param {string|number} [opts.focus]  group key to focus (see above)
 * @param {Function} [opts.onFocus]  (key|null, svg) after a chip changed the
 *                                 focus and the chart redrew itself
 * @param {string}  [opts.groupLabel]  accessible name of the chip row
 * @param {Function} [opts.navigate]  (href, event) - replaces the page
 *                                 navigation a click on the chart performs
 * @param {Object}  [opts.card]    A DOT CAN CARRY A PLAYER CARD (2026-10-08).
 *                                 `{ show(key, dotEl, point), hide() }` - pass
 *                                 js/player-card.js `{ show: showCard, hide:
 *                                 hideTip }`. A point with a `card` (the key
 *                                 `registerRun` returned) then opens that card
 *                                 beside its dot INSTEAD of the small text
 *                                 preview; a point without one previews as
 *                                 before. Selecting, the ring and the
 *                                 click-through to `href` do not change. This
 *                                 file imports nothing: the page hands the
 *                                 card in.
 * @param {string}  [opts.means]   'whole': the average up the chart at each
 *                                 value across (a count, like TDs); 'bins':
 *                                 the dots cut by their across value into up
 *                                 to 8 equal groups, each group's average.
 *                                 Drawn as the dashed REF line through hollow
 *                                 markers, each with its number when there is
 *                                 room, over the same dots the solid line is
 *                                 fitted to (a focused group alone). A dot's
 *                                 preview adds its group's average.
 * @returns {SVGElement|null}  on the svg: `__ffFit` (the line, or null),
 *   `__ffFitPoints` (the points it was fitted to: all of them, or the focused
 *   group), `__ffGap` (offPerfect of those) and `__ffMeans` (meansByX of them)
 */
export function scatterChart(container, opts) {
  if (!container || typeof container !== 'object') return null;
  const o = opts || {};
  const height = isNum(o.height) && o.height > 120 ? o.height : 320;

  // Whatever the last render in this container left running.
  if (typeof container.__ffScatterOff === 'function') container.__ffScatterOff();
  container.__ffScatterOff = null;

  const pts = (Array.isArray(o.points) ? o.points : [])
    .filter((p) => p && isNum(p.x) && isNum(p.y));
  if (!pts.length) {
    const none = emptyState(container, o.empty || 'No data to chart', height);
    if (o.reserveLegend) groupLegend(container, [], null, '', true, () => {});
    return none;
  }

  resetContainer(container);
  const W = measureWidth(container);
  const M = { top: 14, right: 16, bottom: 46, left: 54 };
  const plotW = Math.max(10, W - M.left - M.right);
  const plotH = Math.max(40, height - M.top - M.bottom);

  // --- one domain for both axes ------------------------------------------
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) {
    if (p.x < lo) lo = p.x; if (p.y < lo) lo = p.y;
    if (p.x > hi) hi = p.x; if (p.y > hi) hi = p.y;
  }
  const S = niceScale(lo, hi, 5);
  // ZOOM TO FIT (`zoom`, docs/charts-plan.md A4). Team projections bunch
  // within twenty points of each other while scores range over a hundred, so
  // on the shared scale the dots were a stripe a quarter of the plot wide.
  // With `zoom` each axis is fitted to its own values. The dotted line is
  // then still y = x - drawn where it truly runs, clipped to the plot - but it
  // is no longer the corner-to-corner diagonal, which the caller's note has to
  // say. Without `zoom` nothing here changes.
  const zoom = o.zoom === true;
  let SX = S, SY = S;
  if (zoom) {
    let xl = Infinity, xh = -Infinity, yl = Infinity, yh = -Infinity;
    for (const p of pts) {
      if (p.x < xl) xl = p.x; if (p.x > xh) xh = p.x;
      if (p.y < yl) yl = p.y; if (p.y > yh) yh = p.y;
    }
    SX = niceScale(xl, xh, 5);
    SY = niceScale(yl, yh, 5);
    // Room for the nudged dots of a whole-number axis, so 0 does not spill over the labels.
    const room = (A, v, d) => (pts.some((p) => p[d])
      ? { ...A, lo: Math.min(A.lo, v[0] - 0.4), hi: Math.max(A.hi, v[1] + 0.4) } : A);
    SX = room(SX, [xl, xh], 'dx');
    SY = room(SY, [yl, yh], 'dy');
  }
  const spanX = SX.hi - SX.lo || 1;
  const spanY = SY.hi - SY.lo || 1;
  const x = (v) => M.left + ((v - SX.lo) / spanX) * plotW;
  const y = (v) => M.top + plotH - ((v - SY.lo) / spanY) * plotH;

  const parts = [];
  for (const t of SY.ticks) {
    const ty = y(t);
    parts.push(
      `<line x1="${M.left}" y1="${ty.toFixed(1)}" x2="${M.left + plotW}" y2="${ty.toFixed(1)}" ` +
      `stroke="${C.grid}" stroke-width="1"/>`,
      `<text x="${M.left - 8}" y="${(ty + 4).toFixed(1)}" text-anchor="end" fill="${C.dim}" ` +
      `font-size="${TICK_SIZE}" style="font-variant-numeric:tabular-nums">${esc(fmt(t))}</text>`
    );
  }
  const xEvery = Math.max(1, Math.ceil(SX.ticks.length / Math.max(2, Math.floor(plotW / 40))));
  SX.ticks.forEach((t, i) => {
    if (i % xEvery === 0 || i === SX.ticks.length - 1) {
      parts.push(
        `<text x="${x(t).toFixed(1)}" y="${M.top + plotH + 18}" text-anchor="middle" fill="${C.dim}" ` +
        `font-size="${TICK_SIZE}" style="font-variant-numeric:tabular-nums">${esc(fmt(t))}</text>`
      );
    }
  });
  if (o.yLabel) {
    parts.push(
      `<text transform="translate(13,${M.top + plotH / 2}) rotate(-90)" text-anchor="middle" ` +
      `fill="${C.dim}" font-size="${TICK_SIZE}">${esc(o.yLabel)}</text>`
    );
  }
  if (o.xLabel) {
    parts.push(
      `<text x="${(M.left + plotW / 2).toFixed(1)}" y="${M.top + plotH + 38}" text-anchor="middle" ` +
      `fill="${C.dim}" font-size="${TICK_SIZE}">${esc(o.xLabel)}</text>`
    );
  }
  parts.push(
    `<line x1="${M.left}" y1="${M.top + plotH}" x2="${M.left + plotW}" y2="${M.top + plotH}" ` +
    `stroke="${C.axis}" stroke-width="1"/>`
  );

  // --- dots ---------------------------------------------------------------
  // Smaller and more see-through as they multiply, so a pile-up reads as
  // density instead of a solid blot. No <title> per dot: the preview carries
  // identity, and thousands of titles are markup nobody reads.
  const n = pts.length;
  const r = n > 600 ? 2.5 : n > 150 ? 3 : 4;
  let alpha = n > 600 ? 0.25 : n > 150 ? 0.5 : 0.7;
  const base = SERIES_COLORS[0];
  const want = o.highlight == null || o.highlight === '' ? null : String(o.highlight);
  const isHi = (p) => want !== null && p.key != null && String(p.key) === want;

  // Groups: only the ones that own a dot are offered, in the caller's order.
  const gkey = (p) => (p.group == null ? null : String(p.group));
  const seen = new Set();
  for (const p of pts) { const k = gkey(p); if (k !== null) seen.add(k); }
  const groups = (Array.isArray(o.groups) ? o.groups : [])
    .filter((g) => g && g.key != null && seen.has(String(g.key)));
  const colorOf = new Map(groups.map((g) => [String(g.key), g.color]));
  const ringOf = new Set(groups.filter((g) => g.hollow).map((g) => String(g.key)));
  const grouped = groups.length > 0;
  const focusKey = grouped && o.focus != null && colorOf.has(String(o.focus)) ? String(o.focus) : null;
  // The dots a pointer can find and the line is fitted to.
  const live = [];
  pts.forEach((p, i) => { if (focusKey === null || gkey(p) === focusKey) live.push(i); });
  const isLive = focusKey === null ? null : new Set(live);
  if (grouped) {
    // Colour has to be told apart, which a quarter-opaque dot cannot do.
    const m = live.length;
    alpha = m > 600 ? 0.5 : m > 150 ? 0.7 : 0.85;
  }

  const px = new Array(n), py = new Array(n);
  const dim = [], back = [], front = [];
  pts.forEach((p, i) => {
    px[i] = x(p.x + (p.dx || 0)); py[i] = y(p.y + (p.dy || 0));
    const at = `data-i="${i}" cx="${px[i].toFixed(1)}" cy="${py[i].toFixed(1)}"`;
    if (isLive && !isLive.has(i)) {
      dim.push(`<circle class="ff-dot ff-dot-dim" ${at} r="${r}" fill="${C.dim}" ` +
        `fill-opacity="${n > 600 ? 0.07 : 0.18}"/>`);
      return;
    }
    const own = p.color || (grouped ? colorOf.get(gkey(p)) : null);
    const fill = own ? ` fill="${esc(own)}"` : '';
    if (isHi(p)) {
      front.push(
        `<circle class="ff-dot ff-dot-hi" ${at} r="${r + 1.5}"${fill} fill-opacity="1" ` +
        `stroke="${C.text}" stroke-width="1.5"/>`
      );
    } else {
      back.push(own && ringOf.has(gkey(p))
        ? `<circle class="ff-dot" ${at} r="${Math.max(1.5, r - 0.5)}" fill="none" stroke="${esc(own)}" stroke-width="1.5" stroke-opacity="${alpha}"/>`
        : `<circle class="ff-dot" ${at} r="${r}"${fill}/>`);
    }
  });
  parts.push(`<g class="ff-dots" fill="${base}" fill-opacity="${alpha}">${dim.join('')}${back.join('')}${front.join('')}</g>`);

  // --- the two lines, over the dots so neither is buried ------------------
  // Zoomed, y = x is clipped to the window like any other line - and left out
  // when it does not cross it at all.
  const perfect = o.perfect === false ? null : zoom
    ? clipToRect(1, 0, SX.lo, SX.hi, SY.lo, SY.hi)
    : { x1: S.lo, y1: S.lo, x2: S.hi, y2: S.hi };
  if (perfect) {
    parts.push(
      `<line class="ff-perfect" x1="${x(perfect.x1).toFixed(1)}" y1="${y(perfect.y1).toFixed(1)}" ` +
      `x2="${x(perfect.x2).toFixed(1)}" y2="${y(perfect.y2).toFixed(1)}" stroke="${C.dim}" stroke-width="2" ` +
      `stroke-dasharray="1 6" stroke-linecap="round" pointer-events="none"/>`
    );
  }
  // Fitted to what is highlighted: every dot, or the focused group alone.
  const fitPts = isLive ? live.map((i) => pts[i]) : pts;
  const fit = o.fitted === false ? null : leastSquares(fitPts);
  const seg = !fit ? null : zoom
    ? clipToRect(fit.slope, fit.intercept, SX.lo, SX.hi, SY.lo, SY.hi)
    : clipToSquare(fit.slope, fit.intercept, S.lo, S.hi);
  if (seg) {
    parts.push(
      `<line class="ff-fit" x1="${x(seg.x1).toFixed(1)}" y1="${y(seg.y1).toFixed(1)}" ` +
      `x2="${x(seg.x2).toFixed(1)}" y2="${y(seg.y2).toFixed(1)}" stroke="${C.text}" stroke-width="2" ` +
      `stroke-linecap="round" pointer-events="none"/>`
    );
  }

  // --- the averages along the chart (Tim, 2026-12-09: "if I have X axis TDs
  //     and Y axis actual, I'd like somewhere to show the avg act per num of
  //     TDs"). Over the same dots as the solid line, raw values (no nudge).
  const meansKind = o.means === 'whole' || o.means === 'bins' ? o.means : null;
  const means = meansKind ? meansByX(fitPts, { whole: meansKind === 'whole' }) : [];
  // Drawn only where it is inside the window (a zoomed axis can cut one off).
  const inWin = (m) => m.x >= SX.lo && m.x <= SX.hi && m.y >= SY.lo && m.y <= SY.hi;
  const shownMeans = means.filter(inWin);
  if (shownMeans.length) {
    const d = shownMeans.map((m, k) => `${k ? 'L' : 'M'}${x(m.x).toFixed(1)},${y(m.y).toFixed(1)}`).join('');
    if (shownMeans.length > 1) parts.push(refPath(d, 'ff-ref ff-means'));
    // A marker's number is drawn when it clears the last one drawn (groups of
    // equal size bunch up where the dots are thick); every number is in the
    // dots' previews either way.
    let lastLabel = -Infinity;
    for (const m of shownMeans) {
      const mx = x(m.x), my = y(m.y);
      parts.push(
        `<circle class="ff-mean" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="3.5" fill="${C.surface}" ` +
        `stroke="${C.text}" stroke-width="1.5" pointer-events="none"/>`
      );
      if (mx - lastLabel >= textWidth(tenth(m.y), TICK_SIZE) + 6) {
        lastLabel = mx;
        const above = my - 8 > M.top + 8;
        parts.push(refLabel(mx, above ? my - 8 : my + 16, tenth(m.y), 'middle', 'ff-ref-label ff-mean-label'));
      }
    }
  }

  // the ring that marks the dot a preview belongs to
  parts.push(
    `<circle class="ff-scatter-focus" cx="0" cy="0" r="${r + 3.5}" fill="none" stroke="${C.text}" ` +
    `stroke-width="2" opacity="0" pointer-events="none"/>`
  );

  // --- key: which line is which (a second row when a phone runs out) ------
  let ky = height + 8;
  let kx = 4;
  let keyRows = 1;
  const keyItem = (label, style) => {
    const w = 26 + textWidth(label, LABEL_SIZE) + 18;
    if (kx > 4 && kx + w - 18 > W - 4) { kx = 4; ky += 20; keyRows++; }
    const stroke = style === 'dotted'
      ? `stroke="${C.dim}" stroke-width="2" stroke-linecap="round" stroke-dasharray="1 6"`
      : style === 'ref'
        ? `stroke="${REF.stroke}" stroke-width="${REF.width}" stroke-dasharray="${REF.dash}" opacity="${REF.opacity}"`
        : `stroke="${C.text}" stroke-width="2" stroke-linecap="round"`;
    const out =
      `<line x1="${kx}" y1="${ky}" x2="${kx + 20}" y2="${ky}" ${stroke}/>` +
      `<text x="${kx + 26}" y="${ky + 4}" fill="${C.text}" font-size="${LABEL_SIZE}">${esc(label)}</text>`;
    kx += w;
    return out;
  };
  if (o.perfect !== false) parts.push(keyItem(o.perfectLabel || 'Perfect projection', 'dotted'));
  if (seg) parts.push(keyItem(o.fitLabel || 'Best-fit line', 'solid'));
  if (shownMeans.length) {
    parts.push(keyItem(meansKind === 'whole'
      ? `Avg by ${o.xLabel || 'value'}`
      : `Avg by ${o.xLabel || 'value'} (${shownMeans.length} groups)`, 'ref'));
  }

  const totalH = height + 22 + (keyRows - 1) * 20;
  const label = `${o.yLabel || 'Actual'} against ${o.xLabel || 'projected'}, ${n} dots`;
  const markup =
    `<svg viewBox="0 0 ${W} ${totalH}" width="100%" role="img" aria-label="${esc(label)}" ` +
    `style="width:100%;height:auto;display:block;font-family:${FONT}">${parts.join('')}</svg>`;

  const svg = mount(container, markup);
  if (!svg) return null;
  svg.__ffFit = fit;
  svg.__ffFitPoints = fitPts;
  svg.__ffGap = offPerfect(fitPts, fit);
  svg.__ffMeans = means;

  // --- the preview --------------------------------------------------------
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return svg;
  try {
    const computed = typeof getComputedStyle === 'function' ? getComputedStyle(container).position : '';
    if (!computed || computed === 'static') container.style.position = 'relative';
  } catch (_) { /* non-DOM environment: skip */ }

  const tip = document.createElement('a');
  tip.setAttribute('class', 'ff-scatter-tip');
  tip.setAttribute('hidden', '');
  tip.style.cssText =
    'position:absolute;left:0;top:0;z-index:5;display:none;text-decoration:none;' +
    'background:var(--bg,#0f1115);border:1px solid var(--line,#272c36);border-radius:6px;' +
    'padding:7px 10px;font:' + LABEL_SIZE + 'px/1.5 ' + FONT + ';color:var(--text,#e6e8ec);' +
    'white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.45);max-width:240px;' +
    'overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums';
  container.appendChild(tip);
  const focus = svg.querySelector('.ff-scatter-focus');

  // --- the group chips ------------------------------------------------------
  // HTML under the svg (css/app.css `.ff-scatter-legend`), built from text
  // nodes. One listener on the row. A press redraws this chart with the new
  // focus and then tells the caller, whose numbers follow the solid line.
  if (grouped || o.reserveLegend) {
    groupLegend(container, groups, focusKey, o.groupLabel, o.reserveLegend, (key, pressed) => {
      o.focus = key;
      const next = scatterChart(container, o);
      refocusChip(container, pressed);
      if (typeof o.onFocus === 'function') o.onFocus(o.focus, next);
    });
  }

  const cardHook = o.card && typeof o.card.show === 'function' ? o.card : null;
  let cardOpen = false;   // is the caller's card (not the text preview) what is showing?
  let active = -1;        // index of the dot the preview is showing
  let pending = -1;       // a different dot the pointer has moved onto
  let hideTimer = null, switchTimer = null;
  let overTip = false;

  const geometry = () => {
    const has = typeof svg.getBoundingClientRect === 'function' &&
      typeof container.getBoundingClientRect === 'function';
    const sr = has ? svg.getBoundingClientRect() : { left: 0, top: 0, width: W };
    const cr = has ? container.getBoundingClientRect() : { left: 0, top: 0 };
    return { sr, cr, scale: sr.width ? W / sr.width : 1 };
  };

  /** Nearest dot to a client position, within `reach` CSS px; -1 for none. */
  const nearest = (evt, reach) => {
    const g = geometry();
    const ux = (evt.clientX - g.sr.left) * g.scale;
    const uy = (evt.clientY - g.sr.top) * g.scale;
    const lim = reach * g.scale;
    let best = -1, bestD = lim * lim;
    // Only the previewable dots: a dimmed one is background, not a target.
    for (let k = 0; k < live.length; k++) {
      const i = live[k];
      const dx = px[i] - ux, dy = py[i] - uy;
      const d = dx * dx + dy * dy;
      if (d <= bestD) { bestD = d; best = i; }
    }
    return best;
  };

  const line = (text, dim) => {
    const el = document.createElement('div');
    if (dim) el.style.cssText = 'color:var(--dim,#8b93a1)';
    el.textContent = text;
    return el;
  };

  function show(i) {
    clearTimeout(hideTimer); hideTimer = null;
    clearTimeout(switchTimer); switchTimer = null;
    pending = -1;
    active = i;
    const p = pts[i];

    // Built from text nodes only: names are untrusted.
    tip.textContent = '';
    const head = document.createElement('div');
    const nm = document.createElement('strong');
    nm.style.cssText = 'font-weight:600';
    nm.textContent = p.name == null ? '' : String(p.name);
    head.appendChild(nm);
    if (p.detail) {
      const d = document.createElement('span');
      d.style.cssText = 'color:var(--dim,#8b93a1);margin-left:6px';
      d.textContent = String(p.detail);
      head.appendChild(d);
    }
    tip.appendChild(head);
    if (p.week != null) tip.appendChild(line(`Week ${p.week}`, true));
    for (const t of Array.isArray(p.tip) ? p.tip : [p.tip || `Proj ${tenth(p.x)} · Actual ${tenth(p.y)}`]) tip.appendChild(line(t, false));
    // Its group's average (`means`): the dots at its value across, or in its group.
    const mine = means.find((m) => p.x >= m.lo && p.x <= m.hi);
    if (mine) {
      const where = meansKind === 'whole'
        ? `${o.xLabel || 'x'} ${fmt(mine.x)}`
        : `${o.xLabel || 'x'} ${tenth(mine.lo)}–${tenth(mine.hi)}`;
      tip.appendChild(line(`Avg at ${where}: ${tenth(mine.y)} (${mine.n} dots)`, true));
    }
    if (p.href) tip.setAttribute('href', String(p.href));
    else tip.removeAttribute('href');
    // A dot that carries a card opens the card, and the text preview stays shut.
    const carded = cardHook && p.card != null && p.card !== '';
    if (cardOpen && !carded) { cardOpen = false; if (typeof cardHook.hide === 'function') cardHook.hide(); }
    if (carded) {
      tip.setAttribute('hidden', '');
      tip.style.display = 'none';
      const dot = typeof svg.querySelector === 'function' ? svg.querySelector(`circle[data-i="${i}"]`) : null;
      cardOpen = true;
      cardHook.show(p.card, dot || focus || svg, p);
    } else {
      tip.removeAttribute('hidden');
      tip.style.display = 'block';
    }

    if (focus) {
      focus.setAttribute('cx', px[i].toFixed(1));
      focus.setAttribute('cy', py[i].toFixed(1));
      focus.setAttribute('opacity', '1');
    }
    // While a preview is up the whole chart is its link.
    if (svg.style) svg.style.cursor = p.href ? 'pointer' : '';

    // Beside the DOT, not the pointer, so it holds still and can be reached:
    // above-right by default, flipped where it would leave the container.
    const g = geometry();
    const dotX = g.sr.left - g.cr.left + px[i] / g.scale;
    const dotY = g.sr.top - g.cr.top + py[i] / g.scale;
    const cw = container.clientWidth || W;
    const tw = tip.offsetWidth || 170;
    const th = tip.offsetHeight || 64;
    let left = dotX + 10;
    if (left + tw > cw - 2) left = dotX - 10 - tw;
    left = Math.max(2, Math.min(left, cw - tw - 2));
    let top = dotY - th - 8;
    if (top < 2) top = dotY + 10;
    tip.style.left = left.toFixed(0) + 'px';
    tip.style.top = top.toFixed(0) + 'px';
  }

  function hide() {
    clearTimeout(hideTimer); hideTimer = null;
    clearTimeout(switchTimer); switchTimer = null;
    pending = -1;
    active = -1;
    // Both: the inline `display` is what actually hides it (an inline display
    // outranks the browser's own [hidden] rule); the attribute says so.
    tip.setAttribute('hidden', '');
    tip.style.display = 'none';
    if (cardOpen) { cardOpen = false; if (typeof cardHook.hide === 'function') cardHook.hide(); }
    if (focus) focus.setAttribute('opacity', '0');
    if (svg.style) svg.style.cursor = '';
  }

  const hideSoon = (ms) => {
    if (hideTimer) return;
    hideTimer = setTimeout(() => { hideTimer = null; if (!overTip) hide(); }, ms);
  };

  // A MOUSE. The first dot opens at once. Once a preview is open, a different
  // dot under the pointer waits a moment before taking over: on the way from a
  // dot to its preview the pointer crosses other dots, and a preview that
  // jumped to each of them could never be clicked.
  const onMove = (evt) => {
    if (evt.pointerType === 'touch') return;
    const i = nearest(evt, 12);
    if (svg.style) svg.style.cursor = i >= 0 || active >= 0 ? 'pointer' : '';
    if (i < 0) {
      clearTimeout(switchTimer); switchTimer = null; pending = -1;
      if (active >= 0) hideSoon(350);
      return;
    }
    if (i === active) {
      clearTimeout(hideTimer); hideTimer = null;
      clearTimeout(switchTimer); switchTimer = null; pending = -1;
      return;
    }
    if (active < 0) { show(i); return; }
    clearTimeout(hideTimer); hideTimer = null;
    pending = i;
    if (!switchTimer) {
      switchTimer = setTimeout(() => {
        switchTimer = null;
        if (pending >= 0 && !overTip) show(pending);
      }, 140);
    }
  };

  // A PRESS. `armed` says whether the click this press ends in should follow
  // the previewed dot's link.
  //   finger  no hover exists, so the first tap on a dot only SELECTS it. With
  //           a dot selected, a tap on a different dot moves the selection
  //           (browsing), and a tap anywhere else on the chart goes.
  //   mouse   the dot is already previewed by the hover, so any press goes to
  //           it - including one that lands on another dot on the way.
  let armed = false;
  const onDown = (evt) => {
    const touch = evt.pointerType === 'touch';
    const i = nearest(evt, touch ? 24 : 12);
    if (touch) {
      if (i >= 0 && i !== active) { armed = false; show(i); return; }
      armed = active >= 0;
    } else {
      if (active < 0 && i >= 0) show(i);
      armed = active >= 0;
    }
    // The press has claimed the preview: it must still be there at the click.
    if (armed) { clearTimeout(hideTimer); hideTimer = null; }
  };

  const go = typeof o.navigate === 'function'
    ? o.navigate
    : (href, evt) => {
      if (typeof window === 'undefined' || !window) return;
      const aside = evt && (evt.ctrlKey || evt.metaKey || evt.shiftKey);
      if (aside && typeof window.open === 'function') window.open(href, '_blank', 'noopener');
      else if (window.location) window.location.href = href;
    };
  const onClick = (evt) => {
    const was = armed;
    armed = false;
    if (!was || active < 0) return;
    const href = pts[active].href;
    if (!href) return;
    go(String(href), evt);
  };

  // A lifted finger also "leaves" - which must not take away the preview the
  // tap just opened, or there would be nothing left to tap.
  const onLeave = (evt) => {
    if (evt.pointerType === 'touch') return;
    clearTimeout(switchTimer); switchTimer = null; pending = -1;
    if (active >= 0) hideSoon(350);
  };

  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointerleave', onLeave);
  svg.addEventListener('click', onClick);
  tip.addEventListener('pointerenter', () => {
    overTip = true;
    clearTimeout(hideTimer); hideTimer = null;
    clearTimeout(switchTimer); switchTimer = null; pending = -1;
  });
  tip.addEventListener('pointerleave', (evt) => {
    overTip = false;
    if (evt.pointerType === 'touch') return;
    hideSoon(250);
  });

  // A press anywhere else on the page dismisses it (the phone's "tap away").
  const onDoc = (evt) => {
    if (active < 0) return;
    // The chart is the svg and its preview; the chips under it are not.
    const t = evt.target;
    const inside = (el) => !!t && !!el && typeof el.contains === 'function' && el.contains(t);
    if (inside(svg) || inside(tip)) return;
    hide();
  };
  const canDoc = typeof document.addEventListener === 'function';
  if (canDoc) document.addEventListener('pointerdown', onDoc);
  container.__ffScatterOff = () => {
    clearTimeout(hideTimer); clearTimeout(switchTimer);
    if (cardOpen) { cardOpen = false; if (typeof cardHook.hide === 'function') cardHook.hide(); }
    if (canDoc) document.removeEventListener('pointerdown', onDoc);
  };

  observeWidth(container, () => scatterChart(container, o));
  return svg;
}
