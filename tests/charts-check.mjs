// js/charts.js — the hand-written inline-SVG charts, on their own (AUDIT §3.6).
//
// 967 lines, four exports, imported by no test until 2026-09-22: every chart on
// the site was only ever checked as a page effect, so a chart that drew nothing
// (or drew the wrong team in the wrong colour) failed nothing here.
//
// What is asserted is the part a reader depends on and a refactor can silently
// lose: that the marks exist and are placed from the DATA, that identity is
// never carried by hue alone (every mark carries a <title> naming it), that a
// highlight matches on the caller's ID and not on a name two managers can share
// (rule 9), that untrusted names are escaped into the markup, and that each
// chart's refusals draw a stated empty state instead of an empty box.
//
// Run:  node charts-check.mjs

import { parseHTML } from 'linkedom';
import { SERIES_COLORS, lineChart, histogram, boxPlot } from '../js/charts.js';

let pass = 0, fail = 0;
const ok = (c, msg, extra = '') => {
  if (c) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const eq = (a, b, msg) => {
  if (Object.is(a, b)) pass++;
  else { fail++; console.log(`FAIL ${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }
};
const close = (a, b, tol, msg) => {
  if (Number.isFinite(a) && Math.abs(a - b) <= tol) pass++;
  else { fail++; console.log(`FAIL ${msg}: got ${a}, want ${b} ±${tol}`); }
};

// ---------------------------------------------------------------- the harness
const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
globalThis.window = window;
globalThis.document = document;
globalThis.Event = window.Event;
// charts.js only asks for `position`, and only to decide whether it must set
// position:relative itself.
globalThis.getComputedStyle = () => ({ position: 'relative', getPropertyValue: () => '' });

const ros = [];
globalThis.ResizeObserver = class {
  constructor(cb) { this.cb = cb; this.observed = 0; this.disconnected = 0; ros.push(this); }
  observe() { this.observed++; }
  unobserve() {}
  disconnect() { this.disconnected++; }
};

/** A container with a real clientWidth, since that is what sets the viewBox. */
function host(width = 720) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: width, configurable: true });
  document.body.appendChild(el);
  return el;
}

const all = (root, sel) => Array.from(root.querySelectorAll(sel));
const texts = (root, sel) => all(root, sel).map((n) => (n.textContent || '').trim());
/** What a <text> element actually DRAWS: its own text nodes, not a nested <title>. */
const drawn = (el) => Array.from(el.childNodes)
  .filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
const num = (el, attr) => Number(el.getAttribute(attr));

// The harness must be able to draw one chart, or nothing below means anything.
{
  const c = host();
  const svg = lineChart(c, { series: [{ name: 'A', values: [1, 2, 3] }] });
  ok(svg && svg.tagName.toLowerCase() === 'svg', 'harness: lineChart mounts an <svg>');
  eq(all(c, 'svg').length, 1, 'harness: exactly one svg in the container');
}

// ============================================================== the palette
{
  eq(SERIES_COLORS.length, 10, 'ten categorical slots');
  const hexes = SERIES_COLORS.map((s) => (s.match(/#[0-9a-fA-F]{6}/) || [''])[0]);
  ok(hexes.every(Boolean), 'every slot names a 6-digit fallback hex', SERIES_COLORS.join(' '));
  eq(new Set(hexes).size, 10, 'and all ten fallbacks are different colours');
  const vars = SERIES_COLORS.map((s) => (s.match(/--series-\d+/) || [''])[0]);
  ok(vars.every(Boolean), 'every slot reads a --series-N custom property first');
  eq(new Set(vars).size, 10, 'and each reads its own');
  // Slots are assigned in fixed order and never cycled: series 1 -> slot 1,
  // which is the whole reason a team keeps its colour across the page.
  const c = host();
  lineChart(c, {
    series: [{ name: 'One', values: [1, 2] }, { name: 'Two', values: [3, 4] }],
  });
  const paths = all(c, 'path');
  eq(paths[0].getAttribute('stroke'), SERIES_COLORS[0], 'the first series takes slot 1');
  eq(paths[1].getAttribute('stroke'), SERIES_COLORS[1], 'the second takes slot 2');
}

// ============================================================== lineChart
// --- refusals ---------------------------------------------------------------
{
  eq(lineChart(null, { series: [] }), null, 'no container, no chart');
  const c = host();
  const svg = lineChart(c, { series: [] });
  ok(svg && /No data to chart/.test(svg.getAttribute('aria-label') || ''),
    'no series draws a STATED empty state, not an empty box');
  ok(/No data to chart/.test(c.textContent), 'and says so on the face of it');

  // A series of nothing but holes is not data.
  const c2 = host();
  const svg2 = lineChart(c2, { series: [{ name: 'A', values: [null, NaN, undefined] }] });
  ok(/No data to chart/.test(svg2.getAttribute('aria-label') || ''),
    'a series of nothing but holes is dropped, and then there is no chart');
}

// --- the marks come from the data ------------------------------------------
{
  const c = host(720);
  const svg = lineChart(c, {
    series: [
      { name: 'Alpha', values: [10, 20, 30] },
      { name: 'Beta', values: [30, 20, 10] },
    ],
    xLabels: ['W1', 'W2', 'W3'],
    yLabel: 'Points',
    height: 300,
  });
  eq(all(svg, 'path').length, 2, 'one path per series');
  const titles = all(svg, 'path > title').map((t) => t.textContent);
  ok(titles.includes('Alpha') && titles.includes('Beta'),
    'every line names itself in a <title> — identity is never hue alone', titles.join('|'));

  // Both series span 10..30, so the two lines must cross: Alpha's first point
  // is below Beta's first and above its last.
  const d = all(svg, 'path').map((p) => p.getAttribute('d'));
  const pts = (s) => s.slice(1).split(/[ML]/).filter(Boolean).map((p) => p.split(',').map(Number));
  const a = pts(d[0]), b = pts(d[1]);
  eq(a.length, 3, 'three points on the line');
  ok(a[0][1] > b[0][1], 'y is inverted: a smaller value is lower down the screen');
  close(a[0][0], b[0][0], 0.05, 'the two series share the same x for week 1');
  ok(a[2][0] > a[0][0], 'x advances across the weeks');
  close(a[1][1], (a[0][1] + a[2][1]) / 2, 0.6, '20 sits halfway between 10 and 30');

  // The x labels the caller gave, not 1..n.
  const t = texts(svg, 'text');
  ok(t.includes('W1') && t.includes('W3'), 'the caller\'s x labels are drawn', t.join('|'));
  ok(t.includes('Points'), 'and the y axis label');
  // The y axis is labelled in numbers that bracket the data.
  const ticks = t.map(Number).filter((n) => Number.isFinite(n));
  ok(Math.min(...ticks) <= 10 && Math.max(...ticks) >= 30,
    'the y ticks bracket the data', ticks.join(','));

  eq(all(svg, '.ff-legend-item').length, 2, 'two series get a legend');
  eq(all(svg, '.ff-overlay').length, 1, 'and a hover layer');
}
{
  // One series needs no legend; the line is the only thing on the chart.
  const c = host();
  const svg = lineChart(c, { series: [{ name: 'Solo', values: [1, 2] }] });
  eq(all(svg, '.ff-legend-item').length, 0, 'one series gets no legend');
}

// --- holes are gaps, not straight lines through missing data ---------------
{
  const c = host();
  const svg = lineChart(c, { series: [{ name: 'A', values: [1, 2, NaN, 4, 5] }] });
  const d = all(svg, 'path')[0].getAttribute('d');
  eq((d.match(/M/g) || []).length, 2, 'a hole breaks the path into two subpaths');
  ok(!/M[\d.,]+M/.test(d), 'and neither subpath is a lone moveto');
}
{
  // A run of one has no line to draw, so it becomes a dot — otherwise the value
  // would be invisible.
  const c = host();
  const svg = lineChart(c, { series: [{ name: 'A', values: [1, NaN, 5, NaN, 2] }] });
  eq(all(svg, 'path').length, 0, 'three isolated points draw no line at all');
  eq(all(svg, 'circle').length, 3, 'each becomes a dot instead');
  const ct = all(svg, 'circle > title').map((t) => t.textContent);
  ok(ct.every((x) => x === 'A'), 'and each dot names its series', ct.join('|'));
}

// --- the highlight matches on ID, not on a name two managers can share -----
{
  const c = host();
  const svg = lineChart(c, {
    series: [
      { id: 7, name: 'The Team', values: [1, 2, 3] },
      { id: 9, name: 'The Team', values: [3, 2, 1] },
    ],
    highlight: 9,
  });
  const ops = all(svg, 'path').map((p) => Number(p.getAttribute('opacity')));
  eq(ops.filter((o) => o === 1).length, 1, 'exactly one of two same-named series is emphasised');
  eq(ops.filter((o) => o < 0.5).length, 1, 'and exactly one is dimmed (rule 9: id, never label)');
  const front = all(svg, 'path').find((p) => Number(p.getAttribute('opacity')) === 1);
  eq(front ? front.getAttribute('stroke-width') : null, '2.5',
    'the emphasised line is drawn heavier');
  // Painted last, so it sits on top of what it is being compared with.
  const order = all(svg, 'path').map((p) => Number(p.getAttribute('opacity')));
  ok(order[order.length - 1] === 1, 'and painted last, over the dimmed one');
}
{
  const c = host();
  const svg = lineChart(c, {
    series: [{ id: 1, name: 'A', values: [1, 2] }, { id: 2, name: 'B', values: [2, 1] }],
    highlight: 'nobody',
  });
  const ops = all(svg, 'path').map((p) => Number(p.getAttribute('opacity')));
  ok(ops.every((o) => o === 1),
    'an unknown highlight emphasises nothing rather than dimming everything', ops.join(','));
}
{
  // Clicking a legend entry highlights that team; clicking it again clears it.
  const c = host();
  lineChart(c, {
    series: [{ id: 1, name: 'A', values: [1, 2] }, { id: 2, name: 'B', values: [2, 1] }],
  });
  // The legend entry is addressed by the series ID it carries, so a legend that
  // went back to keying on the name is a failure here rather than a crash.
  const legendFor = (key) => all(c, '.ff-legend-item')
    .find((g) => g.getAttribute('data-key') === key);
  ok(legendFor('2'), 'the legend carries each series id, not just its name',
    all(c, '.ff-legend-item').map((g) => g.getAttribute('data-key')).join('|'));
  if (legendFor('2')) legendFor('2').dispatchEvent(new window.Event('click', { bubbles: true }));
  let ops = all(c, 'path').map((p) => Number(p.getAttribute('opacity')));
  eq(ops.filter((o) => o < 0.5).length, 1, 'a legend click dims the other team');
  if (legendFor('2')) legendFor('2').dispatchEvent(new window.Event('click', { bubbles: true }));
  ops = all(c, 'path').map((p) => Number(p.getAttribute('opacity')));
  ok(ops.every((o) => o === 1), 'and clicking it again clears the highlight', ops.join(','));
}

// --- zeroLine and a pinned domain -----------------------------------------
{
  const cNo = host();
  const svgNo = lineChart(cNo, { series: [{ name: 'A', values: [5, 9] }] });
  const cYes = host();
  const svgYes = lineChart(cYes, { series: [{ name: 'A', values: [5, 9] }], zeroLine: true });
  const zero = (svg) => texts(svg, 'text').includes('0');
  ok(!zero(svgNo), 'without zeroLine the axis need not reach 0');
  ok(zero(svgYes), 'zeroLine pulls 0 into the domain so the sign is readable');
  ok(all(svgYes, 'line').length > all(svgNo, 'line').length,
    'and draws one extra reference rule');
}
{
  // Several charts sharing one axis: the domain ends are used EXACTLY as given,
  // because widening each to "nice" bounds would undo the sharing.
  const c = host();
  const svg = lineChart(c, { series: [{ name: 'A', values: [2, 4] }], yDomain: [0, 100] });
  const ticks = texts(svg, 'text').map(Number).filter(Number.isFinite);
  ok(Math.min(...ticks) >= 0 && Math.max(...ticks) <= 100,
    'no tick is drawn outside a caller-pinned domain', ticks.join(','));
  ok(ticks.includes(100), 'the pinned top is labelled');
}
{
  // Every value identical: the scale is padded rather than dividing by zero.
  const c = host();
  const svg = lineChart(c, { series: [{ name: 'A', values: [7, 7, 7] }] });
  const d = all(svg, 'path')[0].getAttribute('d');
  ok(/L/.test(d), 'a flat series still draws a line');
  ok(!/NaN/.test(c.innerHTML), 'and nothing anywhere renders as NaN');
}

// --- untrusted names -------------------------------------------------------
{
  const c = host();
  const nasty = '<script>alert(1)</script>" onload="x';
  const svg = lineChart(c, { series: [{ name: nasty, values: [1, 2] }], yLabel: nasty });
  eq(all(c, 'script').length, 0, 'a series name cannot open an element of its own');
  const attrs = [];
  for (const el of all(c, '*')) for (const a of el.attributes || []) attrs.push(a.name);
  ok(!attrs.some((n) => /^on/i.test(n)),
    'nor close an attribute and add an event handler', attrs.join(','));
  const title = all(svg, 'path > title')[0];
  eq(title ? title.textContent : null, nasty,
    'and it still reads back as the name the caller gave');
}

// --- re-rendering into the same container ---------------------------------
{
  const c = host();
  lineChart(c, { series: [{ name: 'A', values: [1, 2] }] });
  const first = ros[ros.length - 1];
  lineChart(c, { series: [{ name: 'A', values: [1, 2, 3] }] });
  eq(all(c, 'svg').length, 1, 'a second render replaces the first rather than stacking');
  eq(first.disconnected, 1, 'and the old width observer is disconnected, so there is no feedback loop');
  ok(ros[ros.length - 1] !== first && ros[ros.length - 1].observed === 1,
    'the new render observes the container itself');
}

// --- width -----------------------------------------------------------------
{
  const narrow = host(320);
  const wide = host(1200);
  const w = (c) => Number((c.querySelector('svg').getAttribute('viewBox') || '').split(' ')[2]);
  lineChart(narrow, { series: [{ name: 'A', values: [1, 2] }] });
  lineChart(wide, { series: [{ name: 'A', values: [1, 2] }] });
  eq(w(narrow), 320, 'a phone-width container gets a phone-width viewBox (1 unit = 1 CSS px)');
  eq(w(wide), 1200, 'and a laptop-width one gets its own');
  const tiny = host(50);
  lineChart(tiny, { series: [{ name: 'A', values: [1, 2] }] });
  eq(w(tiny), 280, 'below 280 the viewBox floors rather than collapsing');
}

// ============================================================== histogram
{
  const c = host();
  eq(histogram(null, {}), null, 'no container, no histogram');
  const empty = histogram(c, { bins: [], counts: [] });
  ok(/No data to chart/.test(empty.getAttribute('aria-label') || ''), 'no bins: stated empty state');

  const c2 = host();
  const zeros = histogram(c2, { bins: ['a', 'b'], counts: [0, 0] });
  ok(/No observations in range/.test(zeros.getAttribute('aria-label') || ''),
    'bins with nothing in them say SO — a flat axis would look like a drawn chart');
}
{
  const c = host(720);
  const svg = histogram(c, {
    bins: ['60-70', '70-80', '80-90', '90-100'],
    counts: [1, 0, 4, 2],
    yLabel: 'Weeks',
  });
  eq(all(svg, '.ff-bar').length, 3, 'one bar per bin that has observations, and none for the empty bin');
  eq(all(svg, '.ff-hit').length, 4, 'but every bin keeps a full-band hit target, empty included');

  const bars = all(svg, '.ff-bar');
  const height = (bar) => {
    const d = bar.getAttribute('d');
    const ys = [...d.matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
    return Math.max(...ys) - Math.min(...ys);
  };
  const [h1, h4, h2] = bars.map(height);
  close(h1 / h4, 1 / 4, 0.02, 'a bar four times the count is four times the height');
  close(h2 / h4, 2 / 4, 0.02, 'and two times, twice');

  const titles = all(svg, '.ff-bar > title').map((t) => t.textContent);
  ok(titles.includes('80-90: 4'), 'each bar names its bin and its count in words', titles.join('|'));
  const t = texts(svg, 'text');
  ok(t.includes('Weeks'), 'the y label is drawn');
  ok(t.includes('4'), 'and the peak bin carries its value on the cap');
  ok(t.includes('60-70') && t.includes('90-100'), 'the first and last bins are labelled');
}
{
  // Ragged input: the shorter of bins/counts wins, and rubbish counts as zero
  // rather than poisoning the y scale.
  const c = host();
  const svg = histogram(c, { bins: ['a', 'b', 'c'], counts: [3, 5] });
  eq(all(svg, '.ff-hit').length, 2, 'a bin with no count is not drawn');
  const c2 = host();
  const svg2 = histogram(c2, { bins: ['a', 'b'], counts: [4, Infinity] });
  eq(all(svg2, '.ff-bar').length, 1, 'a non-finite count is treated as zero');
  ok(!/NaN|Infinity/.test(c2.innerHTML), 'and never reaches the markup');
  const c3 = host();
  const svg3 = histogram(c3, { bins: ['a', 'b'], counts: [4, -9] });
  eq(all(svg3, '.ff-bar').length, 1, 'and so is a negative one');
}
{
  // BAR WIDTH AND CAP LABELS (docs/charts-plan.md A1, A7). On a laptop the bars
  // were 24px in 60–130px bands: four fifths of the plot was air. A bar is now
  // 70% of its band up to 72px — and never narrower than it was, so a phone's
  // chart (bands under 34px) is drawn exactly as before.
  const barWidth = (bar) => {
    const xs = [...bar.getAttribute('d').matchAll(/[MLQ ]\s*(-?[\d.]+),/g)].map((m) => Number(m[1]));
    return Math.max(...xs) - Math.min(...xs);
  };
  const capLabels = (svg) => all(svg, 'text.ff-cap').map((t) => t.textContent.trim());
  // 720 wide: the plot is 660. Eleven bins -> 60px bands -> 42px bars.
  const wide = histogram(host(720), {
    bins: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
    counts: [0.2, 1.4, 6, 15, 23.5, 24.6, 17, 8, 2, 0.5, 0],
    yLabel: 'Chance (%)',
  });
  close(barWidth(all(wide, '.ff-bar')[3]), 42, 0.6, 'a 60px band draws a 42px bar (70% of the band), not a 24px one');
  eq(capLabels(wide).join('|'), '0.2|1.4|6|15|23.5|24.6|17|8|2|0.5',
    'a band of 34px or more labels every bar with its value — and prints nothing over an empty bin');
  // Four bins -> 165px bands: 70% would be 115px, so the 72px cap decides.
  const few = histogram(host(720), { bins: ['a', 'b', 'c', 'd'], counts: [1, 2, 3, 4] });
  close(barWidth(all(few, '.ff-bar')[0]), 72, 0.6, 'a bar is never wider than 72px');
  // A phone's 337px box: 277px of plot, ten bins, 27.7px bands.
  const phone = histogram(host(337), {
    bins: ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'],
    counts: [2, 3, 1.5, 5, 6, 10, 16, 20, 20.8, 15],
  });
  close(barWidth(all(phone, '.ff-bar')[0]), 24, 0.6, 'a phone’s bar is the 24px it always was');
  eq(capLabels(phone).join('|'), '20.8', 'and under 34px a band still labels only the peak');
  // The plot box is the same whatever is in it: a view switch must not move it.
  const a = histogram(host(720), { bins: ['a', 'b'], counts: [1, 2], height: 240 });
  const b = histogram(host(720), { bins: ['a', 'b'], counts: [100, 60], height: 240 });
  eq(a.getAttribute('viewBox'), b.getAttribute('viewBox'), 'two data sets in the same box draw the same viewBox');
  eq(all(a, '.ff-hit')[0].getAttribute('height'), all(b, '.ff-hit')[0].getAttribute('height'),
    'and the same plot height');
}

// ============================================================== boxPlot
{
  eq(boxPlot(null, {}), null, 'no container, no box plot');
  const c = host();
  ok(/No data to chart/.test((boxPlot(c, { rows: [] }).getAttribute('aria-label') || '')),
    'no rows: stated empty state');

  // A row missing one of its five numbers is skipped, not guessed at.
  const c2 = host();
  const svg = boxPlot(c2, {
    rows: [
      { name: 'Full', min: 1, q1: 2, median: 3, q3: 4, max: 5 },
      { name: 'Partial', min: 1, q1: 2, median: null, q3: 4, max: 5 },
    ],
  });
  const summaries = all(svg, 'g > title').map((t) => t.textContent);
  eq(summaries.length, 1, 'a row with a missing summary stat is dropped');
  ok(/^Full:/.test(summaries[0]), 'and the complete row is the one kept', summaries[0]);
}
{
  const c = host(720);
  const svg = boxPlot(c, {
    rows: [
      { id: 3, name: 'Ants', min: 80, q1: 95, median: 100, q3: 110, max: 130, outliers: [40] },
      { id: 4, name: 'Bees', min: 85, q1: 90, median: 92, q3: 99, max: 120 },
    ],
    xLabel: 'Points',
  });
  const summaries = all(svg, 'g > title').map((t) => t.textContent);
  eq(summaries.length, 2, 'one group per row');
  eq(summaries[0], 'Ants: min 80, Q1 95, median 100, Q3 110, max 130',
    'and its five numbers are readable in words, not only as ink');

  const boxes = all(svg, 'rect').filter((r) => r.getAttribute('fill') !== 'transparent');
  eq(boxes.length, 2, 'two interquartile boxes');
  // The Aardvarks' box is wider (IQR 15 against 9) and starts further right.
  ok(num(boxes[0], 'width') > num(boxes[1], 'width'),
    'a wider IQR draws a wider box', `${num(boxes[0], 'width')} vs ${num(boxes[1], 'width')}`);
  ok(num(boxes[0], 'x') > num(boxes[1], 'x'), 'and a higher Q1 starts further right');
  ok(num(boxes[0], 'y') < num(boxes[1], 'y'), 'rows are drawn top to bottom in the order given');

  // The outlier is a mark of its own, named, and inside the plot.
  const dots = all(svg, 'circle');
  eq(dots.length, 1, 'one outlier, one dot');
  const dotTitle = all(svg, 'circle > title')[0];
  ok(dotTitle && /outlier: 40/.test(dotTitle.textContent),
    'named, with its value', dotTitle ? dotTitle.textContent : '(no title)');
  ok(num(dots[0], 'cx') < num(boxes[0], 'x'), 'drawn left of the box it belongs to');
  // The x domain must reach out to COVER the outlier, or the dot lands outside
  // the plot: the leftmost vertical rule is the axis origin.
  const plotLeft = Math.min(...all(svg, 'line')
    .filter((l) => l.getAttribute('x1') === l.getAttribute('x2'))
    .map((l) => num(l, 'x1')));
  ok(num(dots[0], 'cx') >= plotLeft - 0.5,
    'and inside the plot, because the domain was widened to take it in',
    `cx ${num(dots[0], 'cx')} vs plot left ${plotLeft}`);

  const t = texts(svg, 'text');
  ok(t.includes('Points'), 'the x label is drawn');
  const gutter = all(svg, 'text').map(drawn);
  ok(gutter.includes('Ants') && gutter.includes('Bees'),
    'and every row is named in the gutter', gutter.join('|'));
}
{
  // Out-of-order input is repaired rather than drawn backwards.
  const c = host();
  const svg = boxPlot(c, {
    rows: [{ name: 'Muddle', min: 130, q1: 110, median: 100, q3: 95, max: 80 }],
  });
  eq(all(svg, 'g > title')[0].textContent,
    'Muddle: min 80, Q1 95, median 100, Q3 110, max 130',
    'a five-number summary handed over backwards is sorted, not drawn inside out');
  const box = all(svg, 'rect').filter((r) => r.getAttribute('fill') !== 'transparent')[0];
  ok(num(box, 'width') > 0, 'so the box has a positive width');
}
{
  // A team whose quartiles are identical still shows a sliver, or it vanishes.
  const c = host();
  const svg = boxPlot(c, { rows: [{ name: 'Flat', min: 5, q1: 5, median: 5, q3: 5, max: 5 }] });
  const box = all(svg, 'rect').filter((r) => r.getAttribute('fill') !== 'transparent')[0];
  ok(num(box, 'width') >= 1.5, 'a zero-IQR row is still visible', String(num(box, 'width')));
}
{
  // Highlight, again on the id — and the caller's colour wins, so a team keeps
  // the colour the line charts gave it even though box rows arrive sorted by
  // median.
  const c = host();
  const svg = boxPlot(c, {
    rows: [
      { id: 3, name: 'Same', min: 1, q1: 2, median: 3, q3: 4, max: 5, color: SERIES_COLORS[6] },
      { id: 4, name: 'Same', min: 1, q1: 2, median: 3, q3: 4, max: 5 },
    ],
    highlight: 4,
  });
  const groups = all(svg, 'g').filter((g) => g.querySelector('title'));
  const ops = groups.map((g) => Number(g.getAttribute('opacity')));
  eq(ops.filter((o) => o === 1).length, 1, 'one of two same-named rows is emphasised');
  eq(ops.filter((o) => o < 0.5).length, 1, 'and one dimmed — matched on the id (rule 9)');
  const boxes = all(svg, 'rect').filter((r) => r.getAttribute('fill') !== 'transparent');
  eq(boxes[0].getAttribute('fill'), SERIES_COLORS[6],
    'the caller\'s colour is kept, not overwritten by the row\'s position');
  eq(boxes[1].getAttribute('fill'), SERIES_COLORS[1],
    'and a row with no opinion falls back to its positional slot');

  const svg2 = boxPlot(host(), {
    rows: [{ id: 3, name: 'A', min: 1, q1: 2, median: 3, q3: 4, max: 5 }],
    highlight: 'nobody',
  });
  const g2 = all(svg2, 'g').filter((g) => g.querySelector('title'));
  eq(Number(g2[0].getAttribute('opacity')), 1, 'an unknown highlight dims nothing here either');
}
{
  // A long name is truncated, never clipped, and the full one stays in the title.
  const c = host(300);
  const long = 'A preposterously long team name that cannot possibly fit the gutter';
  const svg = boxPlot(c, { rows: [{ name: long, min: 1, q1: 2, median: 3, q3: 4, max: 5 }] });
  // The full name sits beside the drawn label in a <title>, which is what makes
  // truncating safe rather than lossy.
  const label = all(svg, 'text').find((t) => /…$/.test(drawn(t)));
  ok(label, 'a name too long for the gutter is ellipsized');
  ok(drawn(label).length < long.length, 'and really is shorter',
    label ? `${drawn(label).length} vs ${long.length}` : '');
  const kept = all(svg, 'title').map((t) => t.textContent);
  ok(kept.some((s) => s === long), 'while the full name stays available in a <title>');
}

// ====================================================== the tooltip as a link
//
// 2026-10-08, "build any connectors by clicking on the preview": the shared
// tooltip takes an optional href. A mouse click follows the mark it is
// previewing; a finger's first tap only opens the tooltip and the second goes;
// a chart given no `hrefFor` / `href` behaves exactly as it always did.
{
  const rect = (el) => { el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 720, height: 300 }); return el; };
  const fire = (el, type, props = {}) => {
    const e = new window.Event(type, { bubbles: true });
    Object.assign(e, { pointerType: 'mouse', clientX: 0, clientY: 0 }, props);
    el.dispatchEvent(e);
  };
  const tipText = (c) => (c.querySelector('div[role="status"]')?.textContent || '');

  // LINE: one x position across every series, so the link is the week's.
  {
    const c = rect(host());
    const went = [];
    const asked = [];
    const svg = rect(lineChart(c, {
      series: [{ id: 1, name: 'A', values: [10, 20, 30] }, { id: 2, name: 'B', values: [30, 20, 10] }],
      xLabels: ['Wk 1', 'Wk 2', 'Wk 3'],
      hrefFor: (i, label) => { asked.push([i, label]); return `schedule.html?week=${i + 1}`; },
      navigate: (href) => went.push(href),
    }));
    const overlay = svg.querySelector('.ff-overlay');
    const x0 = Number(overlay.getAttribute('x'));
    const w = Number(overlay.getAttribute('width'));
    fire(overlay, 'click', { clientX: x0 + w });
    eq(went.length, 0, 'line: with no tooltip up, a click goes nowhere');
    fire(overlay, 'pointermove', { clientX: x0 + w, clientY: 50 });
    ok(/Wk 3/.test(tipText(c)), 'line: hovering the last x position previews it', tipText(c));
    eq(JSON.stringify(asked[asked.length - 1]), JSON.stringify([2, 'Wk 3']), 'line: hrefFor is asked with the index and its label');
    eq(c.style.cursor, 'pointer', 'line: the chart shows a pointer while a link is previewed');
    eq(went.length, 0, 'line: a hover alone goes nowhere');
    fire(overlay, 'pointerdown', { clientX: x0 + w, clientY: 50 });
    fire(overlay, 'click', { clientX: x0 + w, clientY: 50 });
    eq(went.join('|'), 'schedule.html?week=3', 'line: a mouse click follows the previewed week');
    fire(overlay, 'pointerleave');
    eq(c.style.cursor, '', 'line: the pointer cursor goes with the tooltip');
    fire(overlay, 'click', { clientX: x0 + w });
    eq(went.length, 1, 'line: once the tooltip has gone a click goes nowhere');

    // A FINGER: the first tap opens, the second on the same mark goes.
    went.length = 0;
    fire(overlay, 'pointerdown', { pointerType: 'touch', clientX: x0, clientY: 50 });
    fire(overlay, 'pointerleave', { pointerType: 'touch' });   // a lifted finger leaves: the tooltip hides before the click
    fire(overlay, 'click', { pointerType: 'touch', clientX: x0, clientY: 50 });
    ok(/Wk 1/.test(tipText(c)) && went.length === 0, 'line: a first tap opens the tooltip and does not navigate', went.join('|'));
    fire(overlay, 'pointerdown', { pointerType: 'touch', clientX: x0 + w, clientY: 50 });
    fire(overlay, 'pointerleave', { pointerType: 'touch' });   // a lifted finger leaves: the tooltip hides before the click
    fire(overlay, 'click', { pointerType: 'touch', clientX: x0 + w, clientY: 50 });
    eq(went.length, 0, 'line: a tap on a DIFFERENT position moves the tooltip, and still does not navigate');
    fire(overlay, 'pointerdown', { pointerType: 'touch', clientX: x0 + w, clientY: 50 });
    fire(overlay, 'pointerleave', { pointerType: 'touch' });   // a lifted finger leaves: the tooltip hides before the click
    fire(overlay, 'click', { pointerType: 'touch', clientX: x0 + w, clientY: 50 });
    eq(went.join('|'), 'schedule.html?week=3', 'line: the second tap on the same position goes');

    // Re-rendering must not stack a second pair of listeners on the container.
    went.length = 0;
    const again = rect(lineChart(c, {
      series: [{ id: 1, name: 'A', values: [10, 20, 30] }],
      xLabels: ['Wk 1', 'Wk 2', 'Wk 3'],
      hrefFor: (i) => `schedule.html?week=${i + 1}`,
      navigate: (href) => went.push(href),
    }));
    const ov2 = again.querySelector('.ff-overlay');
    fire(ov2, 'pointermove', { clientX: x0, clientY: 50 });
    fire(ov2, 'pointerdown', { clientX: x0, clientY: 50 });
    fire(ov2, 'click', { clientX: x0, clientY: 50 });
    eq(went.join('|'), 'schedule.html?week=1', 'line: a re-render leaves ONE click listener, not two');
  }
  // LINE, no hrefFor: nothing changed.
  {
    const c = rect(host());
    const svg = rect(lineChart(c, { series: [{ id: 1, name: 'A', values: [1, 2] }], xLabels: ['a', 'b'] }));
    const overlay = svg.querySelector('.ff-overlay');
    const had = window.location;
    window.location = { href: 'start' };
    fire(overlay, 'pointermove', { clientX: 100, clientY: 50 });
    fire(overlay, 'pointerdown', { clientX: 100, clientY: 50 });
    fire(overlay, 'click', { clientX: 100, clientY: 50 });
    eq(window.location.href, 'start', 'a chart given no hrefFor never navigates');
    ok(c.style.cursor !== 'pointer', 'and shows no pointer cursor');
    window.location = had;
  }
  // HISTOGRAM: a bar.
  {
    const c = rect(host());
    const went = [];
    const svg = rect(histogram(c, {
      bins: ['80–100', '100–120'], counts: [3, 5], yLabel: 'weeks',
      hrefFor: (i, bin) => `stats.html?bin=${i}:${bin}`,
      navigate: (href) => went.push(href),
    }));
    const hit = all(svg, '.ff-hit')[1];
    fire(hit, 'pointermove', { clientX: 300, clientY: 50 });
    fire(hit, 'pointerdown', { clientX: 300, clientY: 50 });
    fire(hit, 'click', { clientX: 300, clientY: 50 });
    eq(went.join('|'), 'stats.html?bin=1:100–120', 'histogram: a click on a bar follows hrefFor(index, bin)');
    ok(/100–120/.test(tipText(c)) && /5\s*weeks/.test(tipText(c)),
      'histogram: with no tipFor the tooltip is the bin and its count, as before', tipText(c));
  }
  // HISTOGRAM: the caller words the tooltip (`tipFor`), so a bar can be read as
  // a sentence — "Finishes 1st / 2.3% of seasons" — instead of "1st / 2.3 Chance (%)".
  {
    const c = rect(host());
    const asked = [];
    const svg = rect(histogram(c, {
      bins: ['1st', '2nd'], counts: [2.3, 9.1], yLabel: 'Chance (%)',
      tipFor: (i, bin, count) => {
        asked.push([i, bin, count].join('/'));
        return { title: `Finishes ${bin}`, value: `${count}%`, name: 'of seasons' };
      },
    }));
    fire(all(svg, '.ff-hit')[0], 'pointermove', { clientX: 100, clientY: 50 });
    eq(asked.join('|'), '0/1st/2.3', 'histogram: tipFor is asked with (index, bin, count)');
    eq(tipText(c), 'Finishes 1st2.3%of seasons', 'histogram: and its words are the tooltip');
    ok(!/Chance/.test(tipText(c)), 'histogram: the axis label is not repeated in a worded tooltip');
  }
  // A PAGE THAT OPENS ITS OWN CARD ON THE MARKS turns the chart's preview off
  // on the container (`data-ff-tip="off"`): it never draws, and never links.
  {
    const c = rect(host());
    c.setAttribute('data-ff-tip', 'off');
    const went = [];
    const svg = rect(histogram(c, {
      bins: ['80–100', '100–120'], counts: [3, 5], yLabel: 'weeks',
      hrefFor: (i) => `x${i}`, navigate: (href) => went.push(href),
    }));
    const hit = all(svg, '.ff-hit')[1];
    fire(hit, 'pointermove', { clientX: 300, clientY: 50 });
    fire(hit, 'pointerdown', { clientX: 300, clientY: 50 });
    fire(hit, 'click', { clientX: 300, clientY: 50 });
    const tip = c.querySelector('[role="status"]');
    ok(tip && tip.textContent === '' && tip.style.opacity !== '1', 'a muted chart draws no preview of its own', tip && tip.textContent);
    eq(went.length, 0, 'and its click goes nowhere');
    c.removeAttribute('data-ff-tip');
    fire(hit, 'pointermove', { clientX: 300, clientY: 50 });
    ok(/5/.test(tip.textContent) && tip.style.opacity === '1', 'the same chart previews again once the mark is lifted', tip.textContent);
  }
  // BOX PLOT: a row carries its own href.
  {
    const c = rect(host());
    const went = [];
    const svg = rect(boxPlot(c, {
      rows: [
        { id: 7, name: 'Kenny', min: 80, q1: 100, median: 115, q3: 130, max: 150, href: 'analysis.html?team=7#rosterDetail' },
        { id: 8, name: 'Kyle', min: 70, q1: 90, median: 105, q3: 120, max: 140 },
      ],
      navigate: (href) => went.push(href),
    }));
    const hits = all(svg, '.ff-box-hit');
    fire(hits[1], 'pointermove', { clientX: 300, clientY: 50 });
    fire(hits[1], 'pointerdown', { clientX: 300, clientY: 50 });
    fire(hits[1], 'click', { clientX: 300, clientY: 50 });
    eq(went.length, 0, 'box plot: a row with no href goes nowhere');
    fire(hits[0], 'pointermove', { clientX: 300, clientY: 20 });
    fire(hits[0], 'pointerdown', { clientX: 300, clientY: 20 });
    fire(hits[0], 'click', { clientX: 300, clientY: 20 });
    eq(went.join('|'), 'analysis.html?team=7#rosterDetail', 'box plot: a click on a row follows that row’s href');
  }
}

// =================================== view switches and phone sizes (2026-10-08)
//
// docs/charts-plan.md: "nothing moves when switching (same plot box)", a Rank
// view (1 at the top), "Every week as a dot", and three phone fixes — the
// legend's five rows, the box plot's gutter and its "Points" on the tick row.
const firstY = (path) => Number(path.getAttribute('d').slice(1).split(/[ML]/)[0].split(',')[1]);
{
  // RANK: the axis is turned over, so 1 is at the top; the ticks are the ones asked for.
  const base = { series: [{ name: 'A', values: [1, 2] }, { name: 'B', values: [2, 1] }], height: 300 };
  const plain = lineChart(host(720), { ...base });
  const [pa, pb] = all(plain, 'path').map(firstY);
  ok(pa > pb, 'harness: on a plain axis the smaller value is lower down', `${pa} vs ${pb}`);
  const turned = lineChart(host(720), { ...base, yDomain: [1, 2], yTicks: [1, 2], yReverse: true });
  const [ra, rb] = all(turned, 'path').map(firstY);
  ok(ra < rb, 'yReverse: the smaller value (rank 1) is drawn ABOVE the larger', `${ra} vs ${rb}`);
  // (x = 46 is the tick column; the end-of-line value labels are also end-anchored.)
  const ticks = all(turned, 'text')
    .filter((t) => t.getAttribute('text-anchor') === 'end' && t.getAttribute('x') === '46').map(drawn);
  eq(ticks.join('|'), '1|2', 'yTicks: exactly the ticks asked for are labelled');
  eq(turned.getAttribute('viewBox'), plain.getAttribute('viewBox'),
    'and the chart is the same size either way — nothing moves when the view switches');
}
{
  // THE LEGEND ON A PHONE: ten teams used to take five rows under each of three charts.
  const names = ['Kansas City Chefs', 'The Mighty Ducks', 'Touchdown Syndrome', 'Hurts So Good', 'Mahomes Alone',
    'Fourth and Long', 'Bye Week Blues', 'Gridiron Gang', 'Sunday Scaries', 'End Zone Dancers'];
  const series = names.map((name, i) => ({ id: i + 1, name, values: [i, i + 1, i + 2] }));
  const phone = lineChart(host(345), { series, height: 300 });
  const vbH = Number(phone.getAttribute('viewBox').split(' ')[3]);
  ok(vbH <= 300 + 3 * 20 + 8, 'ten teams at phone width: the legend is three rows at most', String(vbH));
  const items = all(phone, '.ff-legend-item');
  eq(items.length, 10, 'and every team is still in it');
  ok(items.every((g, i) => g.getAttribute('data-name') === names[i] && g.querySelector('title').textContent === names[i]),
    'each entry keeps its full name in data-name and its <title>');
  const right = Math.max(...items.map((g) => num(g.querySelector('rect'), 'x') + num(g.querySelector('rect'), 'width')));
  ok(right <= 345, 'and no entry runs off the right edge', String(right));
  const wide = lineChart(host(720), { series, height: 300 });
  const drawnWide = all(wide, '.ff-legend-item text').map(drawn);
  eq(drawnWide.join('|'), names.join('|'), 'at laptop width the names are whole, as before');
}
{
  // THE BOX PLOT ON A PHONE: a narrower gutter, smaller labels; and "Points" clear of the ticks.
  const long = 'A preposterously long team name that cannot possibly fit the gutter';
  const rows = [{ name: long, min: 80, q1: 95, median: 100, q3: 110, max: 130 }];
  const plotLeft = (svg) => Math.min(...all(svg, 'line')
    .filter((l) => l.getAttribute('x1') === l.getAttribute('x2') && l.getAttribute('stroke-width') === '1')
    .map((l) => num(l, 'x1')));
  const phone = boxPlot(host(345), { rows, xLabel: 'Points' });
  ok(plotLeft(phone) <= 345 * 0.32 + 0.5, 'under 420px the name gutter is 32% of the width at most', String(plotLeft(phone)));
  const label = all(phone, 'text').find((t) => /…$/.test(drawn(t)));
  eq(label && label.getAttribute('font-size'), '11', 'and the row names are 11px');
  const wide = boxPlot(host(720), { rows, xLabel: 'Points' });
  const wideLabel = all(wide, 'text').find((t) => t.getAttribute('text-anchor') === 'end');
  eq(wideLabel && wideLabel.getAttribute('font-size'), '12', 'at laptop width they stay 12px');
  const xl = all(wide, 'text').find((t) => drawn(t) === 'Points');
  const tickY = Math.max(...all(wide, 'text').filter((t) => /^\d+$/.test(drawn(t))).map((t) => num(t, 'y')));
  ok(num(xl, 'y') - tickY >= 18, 'the axis label sits a clear line below the tick numbers',
    `${num(xl, 'y')} vs ${tickY}`);
}
{
  // EVERY WEEK AS A DOT: the same rows, the same scale, the same box — dots instead of boxes.
  const rect = (el) => { el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 720, height: 300 }); return el; };
  const fire = (el, type, props = {}) => {
    const e = new window.Event(type, { bubbles: true });
    Object.assign(e, { pointerType: 'mouse', clientX: 0, clientY: 0 }, props);
    el.dispatchEvent(e);
  };
  const rows = [
    { id: 3, name: 'Ants', min: 80, q1: 95, median: 100, q3: 110, max: 130, color: SERIES_COLORS[4],
      points: [{ value: 80, label: 'Week 1', href: 'a.html?week=1' }, { value: 100, label: 'Week 2', href: 'a.html?week=2' },
        { value: 130, label: 'Week 3', href: 'a.html?week=3' }] },
    { id: 4, name: 'Bees', min: 85, q1: 90, median: 92, q3: 99, max: 120,
      points: [{ value: 85, label: 'Week 1' }, { value: 120, label: 'Week 2' }] },
  ];
  const boxes = boxPlot(host(720), { rows, xLabel: 'Points' });
  const went = [];
  const c = rect(host(720));
  const svg = rect(boxPlot(c, { rows, xLabel: 'Points', mode: 'dots', navigate: (h) => went.push(h) }));
  eq(svg.getAttribute('viewBox'), boxes.getAttribute('viewBox'), 'dots: the chart is the same size as the boxes');
  const marks = all(svg, 'circle.ff-week-dot');
  eq(marks.length, 5, 'one dot per week per team');
  eq(all(svg, 'rect').filter((r) => r.getAttribute('fill') !== 'transparent').length, 0, 'and no interquartile box');
  eq(marks[0].getAttribute('fill'), SERIES_COLORS[4], 'a dot takes its team’s colour');
  // Same scale: the dot for 100 sits where the boxes view draws Ants' median (100).
  const medianX = num(all(boxes, 'g')[0].querySelectorAll('line')[3], 'x1');
  close(num(marks[1], 'cx'), medianX, 0.11, 'a week of 100 sits exactly where the box’s median of 100 was');
  ok(num(marks[0], 'cx') < num(marks[1], 'cx') && num(marks[1], 'cx') < num(marks[2], 'cx'), 'and the dots run left to right by score');
  const names = all(svg, 'text').map(drawn);
  ok(names.includes('Ants') && names.includes('Bees'), 'the rows are still named');
  // The nearest dot in the row is the one previewed, and a click follows ITS link.
  const hits = all(svg, '.ff-box-hit');
  const at = { clientX: num(marks[2], 'cx') - 3, clientY: num(marks[2], 'cy') };
  fire(hits[0], 'pointermove', at);
  const tip = c.querySelector('[role="status"]');
  ok(/Ants/.test(tip.textContent) && /Week 3/.test(tip.textContent) && /130/.test(tip.textContent),
    'hovering near a dot names the team, the week and the score', tip.textContent);
  fire(hits[0], 'pointerdown', at);
  fire(hits[0], 'click', at);
  eq(went.join('|'), 'a.html?week=3', 'and a click goes to that week, not just the team');
  // A row handed no points falls back to its boxes rather than drawing nothing.
  const bare = boxPlot(host(720), { rows: [{ name: 'Bare', min: 1, q1: 2, median: 3, q3: 4, max: 5 }], mode: 'dots' });
  eq(all(bare, 'rect').filter((r) => r.getAttribute('fill') !== 'transparent').length, 1,
    'a row with no weeks to dot keeps its box');
}
{
  // The caller can word the box tooltip (plain words on the page; the default is unchanged).
  const rect = (el) => { el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 720, height: 300 }); return el; };
  const c = rect(host(720));
  const svg = rect(boxPlot(c, {
    rows: [{ name: 'Ants', min: 80, q1: 95, median: 100, q3: 110, max: 130 }],
    tipRows: (r) => [{ name: 'typical week', value: String(r.median) }],
  }));
  const e = new window.Event('pointermove', { bubbles: true });
  Object.assign(e, { pointerType: 'mouse', clientX: 300, clientY: 20 });
  all(svg, '.ff-box-hit')[0].dispatchEvent(e);
  const tip = c.querySelector('[role="status"]');
  ok(/typical week/.test(tip.textContent) && !/Q1/.test(tip.textContent), 'tipRows replaces the box tooltip’s rows', tip.textContent);
}

// ===================================== reference marks: averages (2026-12-09)
{
  const C = await import('../js/charts.js');
  eq(C.meanOf([1, 2, null, 6, NaN]), 3, 'meanOf: the finite numbers only');
  eq(C.meanOf([]), null, 'meanOf: none is null, never NaN');
  eq(C.medianOf([5, 1, 3]), 3, 'medianOf: odd count');
  eq(C.medianOf([4, 1, 3, 10]), 3.5, 'medianOf: even count is the middle two averaged');
  const across = C.meanAcross([{ values: [10, 20, null] }, { values: [30, null, 5] }], (i) => i === 1);
  eq(JSON.stringify(across), '[20,null,5]', 'meanAcross: per x, a skipped x is a gap, a lone value is its own mean');
  const whole = C.meansByX([{ x: 0, y: 2 }, { x: 1, y: 10 }, { x: 0, y: 4 }, { x: 1, y: 20 }, { x: 3, y: 7 }], { whole: true });
  eq(JSON.stringify(whole.map((m) => [m.x, m.y, m.n])), '[[0,3,2],[1,15,2],[3,7,1]]', 'meansByX whole: one mean per value, in order');
  const ptsB = Array.from({ length: 24 }, (_, i) => ({ x: 23 - i, y: (23 - i) * 2 }));
  const b = C.meansByX(ptsB, { bins: 4, per: 6 });
  eq(JSON.stringify(b.map((m) => [m.x, m.y, m.n, m.lo, m.hi])),
    '[[2.5,5,6,0,5],[8.5,17,6,6,11],[14.5,29,6,12,17],[20.5,41,6,18,23]]', 'meansByX bins: equal groups by x, each at its means');
  eq(C.meansByX(ptsB.slice(0, 11), { bins: 4, per: 6 }).length, 0, 'meansByX bins: too few dots for two groups is none');

  // lineChart: the dashed line, its label, its place in the tooltip.
  const rect = (el) => { el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 720, height: 300 }); return el; };
  const c = rect(host(720));
  const svg = rect(lineChart(c, {
    series: [{ name: 'A', values: [10, 30] }, { name: 'B', values: [20, 10] }],
    ref: { label: 'Avg', values: [15, 20] },
  }));
  eq(all(c, 'path.ff-ref').length, 1, 'lineChart ref: one dashed path');
  ok(/stroke-dasharray="6 4"/.test(c.innerHTML), 'in the shared dashed style');
  eq(texts(c, 'text.ff-ref-label').join(), 'Avg', 'named Avg');
  eq(JSON.stringify(svg.__ffRef), '[15,20]', 'the values are kept on the svg');
  const mv = new window.Event('pointermove', { bubbles: true });
  Object.assign(mv, { clientX: 700, clientY: 50 });
  c.querySelector('.ff-overlay').dispatchEvent(mv);
  const said = c.querySelector('[role="status"]').textContent;
  ok(/30A20Avg10B/.test(said.replace(/\s+/g, '')), 'the tooltip lists Avg in its place among the series', said);
  const none = host(720);
  lineChart(none, { series: [{ name: 'A', values: [1, 2] }] });
  eq(all(none, '.ff-ref').length, 0, 'no ref asked: none drawn');

  // histogram: a line at the bin position, labelled.
  const h = host(720);
  histogram(h, { bins: ['80s', '90s', '100s'], counts: [1, 3, 2], ref: { at: 1.5, label: 'Avg 95' } });
  const hl = h.querySelector('line.ff-ref');
  ok(hl && Math.abs(num(hl, 'x1') - (46 + ((720 - 46 - 14) / 3) * 1.5)) < 0.2, 'histogram ref: at 1.5 bins, the middle of the second', hl && hl.getAttribute('x1'));
  eq(texts(h, 'text.ff-ref-label').join(), 'Avg 95', 'with its label');

  // boxPlot: the side number, its column head, the tick.
  const bp = host(720);
  const bsvg = boxPlot(bp, { rows: [
    { id: 1, name: 'Ants', min: 80, q1: 95, median: 100, q3: 110, max: 130, side: 104.25 },
    { id: 2, name: 'Bees', min: 70, q1: 85, median: 90, q3: 99, max: 120, side: 91.1 },
  ] });
  eq(texts(bp, 'text.ff-side').join('|'), '104|91.1', 'boxPlot side: each row’s number, in the chart’s own format');
  eq(texts(bp, 'text.ff-side-head').join(), 'Avg', 'headed Avg');
  eq(all(bp, 'line.ff-side-tick').length, 2, 'and a dashed tick on each row');
  eq(JSON.stringify(bsvg.__ffSide.map((r) => r.side)), '[104.25,91.1]', 'kept on the svg');
  const plain = host(720);
  boxPlot(plain, { rows: [{ name: 'Ants', min: 80, q1: 95, median: 100, q3: 110, max: 130 }] });
  eq(all(plain, '.ff-side, .ff-side-head').length, 0, 'no side asked: no column');
}

// ============ the other drawings: the same dashed Avg, the right number (2026-12-09)
{
  const labelsOf = (markup) => [...markup.matchAll(/class="ff-ref-label[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]);
  const dashes = (markup) => (markup.match(/stroke-dasharray="6 4"/g) || []).length;
  const hit = () => '';
  const UC = await import('../js/usage-charts.js');
  // Points by source: his average score over the weeks drawn (12, 20, 7 -> 13.0).
  const P = { name: 'Ann', w: {
    1: { pts: 12, split: { yards: 8, catches: 3, tds: 0, other: 1 } },
    2: { pts: 20, split: { yards: 10, catches: 4, tds: 6, other: 0 } },
    4: { pts: 7, split: { yards: 5, catches: 2, tds: 0, other: 0 } },
  } };
  const src = UC.sourcesBars({ P, weeks: [1, 2, 3, 4], width: 340, hit });
  eq(labelsOf(src).join(), 'Avg 13.0', 'Points by source: "Avg 13.0", the mean of 12, 20 and 7 (the bye week left out)');
  eq(dashes(src), 1, 'one dashed line');
  // Snap share: 50%, 70%, 90% -> 70%.
  const snaps = UC.snapLines({ weeks: [1, 2, 3], me: { id: 1, name: 'Ann', rows: new Map([[1, { sp: 0.5 }], [2, { sp: 0.7 }], [3, { sp: 0.9 }]]) }, hit });
  eq(labelsOf(snaps).join(), 'Avg 70%', 'Snap share: "Avg 70%"');
  // Target share bars: 10%, 30% -> 20%.
  const air = UC.airBars({ weeks: [1, 2, 3], name: 'Ann', rows: new Map([[1, { ts: 0.1, ays: 0.2, tgt: 4, ay: 30 }], [3, { ts: 0.3, ays: 0.1, tgt: 8, ay: 40 }]]), hit });
  eq(labelsOf(air).join(), 'Avg 20%', 'Targets and air yards: "Avg 20%", the mean target share of the weeks he played');
  // Red zone: (1+2), (0+0), (3+1) -> 7/3 = 2.3.
  const rz = UC.redZoneBars({ weeks: [1, 2, 3], name: 'Ann', rows: new Map([[1, { rzc: 1, rzt: 2 }], [2, { rzc: 0, rzt: 0 }], [3, { rzc: 3, rzt: 1 }]]), hit });
  eq(labelsOf(rz).join(), 'Avg 2.3', 'Red zone: "Avg 2.3" inside the 20 a game');
  // Usage vs points: a dashed cross at the position's two means.
  const sc = UC.usageScatter({ points: [{ id: 1, name: 'A', x: 2, y: 4, g: 3 }, { id: 2, name: 'B', x: 4, y: 8, g: 3 }, { id: 3, name: 'C', x: 9, y: 9, g: 3 }],
    fit: null, xLabel: 'Touches', width: 340, hit, href: () => '#' });
  eq(dashes(sc), 2, 'Usage vs points: two dashed lines, across and up');
  eq(labelsOf(sc).join(), 'Avg,Avg', 'both named Avg');

  // Team value by week: the league's mean each week, only where half the teams have a point.
  const TV = await import('../js/team-value-history.js');
  const hist = { weeks: [1, 2, 3], teams: [
    { id: 1, name: 'A', slot: 0, points: [{ week: 1, value: 100, players: [] }, { week: 2, value: 110, players: [] }, { week: 3, value: 90, players: [] }] },
    { id: 2, name: 'B', slot: 1, points: [{ week: 1, value: 80, players: [] }, { week: 2, value: 70, players: [] }] },
    { id: 3, name: 'C', slot: 2, points: [{ week: 1, value: 60, players: [] }, { week: 2, value: 90, players: [] }] },
  ] };
  eq(JSON.stringify([...TV.averageByWeek(hist)]), '[[1,80],[2,90]]', 'Team value: week 1 (100+80+60)/3, week 2 (110+70+90)/3, week 3 one team: none');
  const tsvg = TV.chartSvg(hist, { width: 360 });
  ok(/class="ff-ref tv-avg"/.test(tsvg) && labelsOf(tsvg).join() === 'Avg', 'drawn as the dashed Avg line');
  eq(TV.pointCard(hist, 2, 2).foot, 'League avg 90.0', 'a point\'s card names the league average that week');

  // Proj history graph 2: a week's projection averaged over the copies that have it.
  const PH = await import('../js/player-history.js');
  const lines = [
    { asOf: 1, live: false, pts: [{ week: 5, proj: 10 }, { week: 6, proj: 12 }, { week: 7, proj: null }] },
    { asOf: 2, live: false, pts: [{ week: 5, proj: 14 }, { week: 6, proj: 9 }, { week: 7, proj: 8 }] },
  ];
  eq(JSON.stringify([...PH.weekAverages(lines)]), '[[5,12],[6,10.5]]', 'Proj history: (10+14)/2, (12+9)/2; one copy alone is no average');
  ok(/class="ff-ref pa-avg"/.test(PH.linesSvg(lines, { width: 340 })), 'drawn as the dashed Avg line');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
