// js/mini-viz.js — the small pictures of numbers the site already has
// (Tim, 2026-12-09: "more visuals on representing data"; docs/visuals-plan.md).
//
// The layout maths are checked against figures worked out here by hand, and
// each markup builder against the numbers it was handed: a bar's length is its
// figure over the shared scale, a strip's bar count is the games played, a
// stack's parts add up to the row, a dot sits where its value says.
//
//   node test-mini-viz.mjs

import { parseHTML } from 'linkedom';
import * as mv from '../js/mini-viz.js';

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log(`FAIL ${msg}`); } };
const near = (a, b, msg, tol = 1e-6) => ok(Number.isFinite(a) && Math.abs(a - b) <= tol, `${msg}: got ${a}, want ${b}`);

// ------------------------------------------------------------ diverging bars
near(mv.sharedMax([1, -3.4, 2, null, NaN]), 3.4, 'sharedMax takes the largest |value|');
near(mv.sharedMax([0, 0]), 1, 'sharedMax of zeros falls back to 1');
{
  const a = mv.divergingBar(1.7, 3.4);
  near(a.left, 50, '+1.7 of 3.4 starts at the middle'); near(a.width, 25, '+1.7 of 3.4 is a quarter of the track'); ok(a.sign === 1, '+ sign');
  const b = mv.divergingBar(-3.4, 3.4);
  near(b.left, 0, '−3.4 of 3.4 reaches the left end'); near(b.width, 50, '−3.4 fills a half'); ok(b.sign === -1, '− sign');
  const c = mv.divergingBar(9, 3);
  near(c.width, 50, 'a value past the scale stops at the end');
  ok(mv.divergingBar(null, 3).width === 0, 'no number, no bar');
  ok(mv.divergingBar(0, 3).sign === 0, 'zero is neither');
}
{
  const { document } = parseHTML('<div id="r"></div>');
  const rows = [
    { id: 1, name: 'Ann', values: { a: 2, b: -1 } },
    { id: 2, name: 'Bo <x>', me: true, values: { a: -4, b: null } },
  ];
  document.getElementById('r').innerHTML = mv.divergingGridHtml(rows, [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]);
  const bars = [...document.querySelectorAll('.mv-dg-bar')];
  ok(bars.length === 3, `three numbers, three bars (${bars.length})`);
  const w = (el) => parseFloat(el.getAttribute('style').match(/width:([\d.]+)%/)[1]);
  near(w(bars[0]), 25, 'Ann A: 2 of 4 = half of a half');
  near(w(bars[1]), 12.5, 'Ann B: 1 of 4');
  near(w(bars[2]), 50, 'Bo A: the largest fills a half');
  ok(bars[1].classList.contains('down') && bars[0].classList.contains('up'), 'green up, red down');
  ok(document.querySelector('.mv-dg-row.me .mv-dg-name').textContent === 'Bo <x>', 'names are escaped, my row marked');
  ok(document.querySelector('.mv-dg').hasAttribute('data-viz'), 'the graph is marked as data (text-audit)');
  ok(document.querySelectorAll('[data-col="b"]').length === 1, 'an empty figure has no card');
}

// ------------------------------------------------------------ result strips
{
  const weeks = [1, 2, 3, 4];
  const games = [
    { week: 1, actual: 100, won: true }, { week: 2, actual: 150, won: false },
    { week: 4, actual: 50, tied: true },
  ];
  const bars = mv.stripBars(weeks, games, { lo: 50, hi: 150, width: 40, height: 20, gap: 0, liveWeek: 4 });
  ok(bars.length === 3, 'week 3 not played: no bar');
  near(bars[0].h, 10, '100 on 50..150 is half the height');
  near(bars[1].h, 20, '150 is full');
  near(bars[1].y, 0, 'a full bar starts at the top');
  near(bars[0].x, 0, 'week 1 in the first slot');
  near(bars[2].x, 30, 'week 4 in the fourth slot (10 px each)');
  ok(bars.map((b) => b.result).join('') === 'WLP', `results ${bars.map((b) => b.result).join('')}: a week being played is P`);
  near(bars[2].h, 1, 'a score at the bottom of the scale keeps a 1 px bar');
  near(mv.stripY(100, { lo: 50, hi: 150, height: 20 }), 10, 'the Avg mark on the same scale');
  const { document } = parseHTML('<div id="r"></div>');
  document.getElementById('r').innerHTML = mv.resultStripsHtml(
    [{ id: 7, name: 'T', record: '1–1', games }], weeks,
    { lo: 50, hi: 150, avgByWeek: new Map([[1, 100], [2, 120]]) },
  );
  ok(document.querySelectorAll('rect.mv-strip-bar').length === 3, 'one rect a game');
  ok(document.querySelector('rect[data-week="2"]').getAttribute('data-team') === '7', 'a bar names its team and week');
  ok(/M0\.0,/.test(document.querySelector('path.ff-ref').getAttribute('d')), 'the Avg step starts at week 1');
  ok(document.querySelector('path.ff-ref').getAttribute('d').split('M').length - 1 === 2, 'an Avg step a week that has one');
}

// ------------------------------------------------------------ meters, swings, split
{
  const { document } = parseHTML('<div id="r"></div>');
  const r = document.getElementById('r');
  r.innerHTML = mv.meterHtml(0.37);
  ok(r.querySelector('span span').getAttribute('style') === 'width:37%', 'a 37% meter');
  r.innerHTML = mv.meterHtml(1.4);
  ok(r.querySelector('span span').getAttribute('style') === 'width:100%', 'a meter stops at full');
  ok(mv.meterHtml(null) === '', 'no number, no meter');
  r.innerHTML = mv.swingHtml(-2, 8);
  ok(/left:37\.5%;width:12\.5%/.test(r.querySelector('.down').getAttribute('style')), 'a −2 of 8 swing');
  r.innerHTML = mv.splitBarHtml(60, 40);
  ok(r.querySelector('.a').getAttribute('style') === 'width:60%' && r.querySelector('.b').getAttribute('style') === 'width:40%', '60/40 split');
  r.innerHTML = mv.splitBarHtml(43, 57);
  ok(r.querySelector('.a').getAttribute('style') === 'width:43%', '43/57 split');
  ok(mv.splitBarHtml(null, 5) === '', 'no split without two numbers');
}

// ------------------------------------------------------------ ladders
{
  const items = [{ key: 'a', value: 10 }, { key: 'b', value: 10.1 }, { key: 'c', value: 20, mine: true }, { key: 'x', value: null }];
  const dots = mv.ladderLayout(items, { lo: 0, hi: 20, width: 210, r: 5 });
  ok(dots.length === 3, 'a man with no figure has no dot');
  const by = Object.fromEntries(dots.map((d) => [d.key, d]));
  near(by.a.cx, 105, '10 of 0..20 sits in the middle (5 px inset each side)');
  near(by.c.cx, 205, '20 at the right end');
  ok(by.a.row === 0 && by.b.row === 1, 'two dots that would overlap stack');
  ok(by.c.row === 0, 'a dot with room stays on the line');
  const { document } = parseHTML('<div id="r"></div>');
  document.getElementById('r').innerHTML = mv.laddersHtml([{ pos: 'RB', items }], { lo: 0, hi: 20, width: 210, avgOf: () => 10, ticks: [0, 10, 20] });
  ok(document.querySelectorAll('circle.mv-dot').length === 3 && document.querySelectorAll('circle.mine').length === 1, 'dots and my ring');
  ok(document.querySelector('line.ff-ref').getAttribute('x1') === '105.0', 'the Avg mark at 10');
  ok(document.querySelectorAll('.mv-ladder-tickrow span').length === 3, 'ticks');
}

// ------------------------------------------------------------ stacks
{
  const parts = [{ key: 'QB', value: 20 }, { key: 'RB', value: 30 }, { key: 'K', value: -1 }, { key: 'TE', value: null }, { key: 'WR', value: 50 }];
  const segs = mv.stackSegments(parts, 200);
  near(segs[1].left, 10, 'RB starts after QB (20 of 200)');
  near(segs[4].left, 25, 'a negative and a missing part take no room');
  near(segs.reduce((a, s) => a + s.width, 0), 50, 'the parts add to the row: 100 of 200');
  const { document } = parseHTML('<div id="r"></div>');
  document.getElementById('r').innerHTML = mv.stackRowsHtml(
    [{ id: 1, name: 'A', total: 100, parts }, { id: 2, name: 'B', total: 50, parts: [{ key: 'QB', value: 50 }] }],
    { colorOf: (k) => `var(--c-${k})`, avg: 75 },
  );
  ok(document.querySelectorAll('.mv-stack-row').length === 2, 'a row a team');
  ok(document.querySelectorAll('.mv-stack-row')[0].querySelectorAll('.mv-seg').length === 3, 'three parts drawn for A');
  ok(document.querySelector('.mv-stack-avg').getAttribute('style') === 'left:75%', 'Avg 75 of a 100 scale');
}

// ------------------------------------------------------------ the switch
{
  const { document, window } = parseHTML(`<section id="p">${mv.viewSwitchHtml('box', [['graph', 'Graph'], ['table', 'Table']], 'graph')}
    <div id="g" data-mv-of="box" data-mv-pane="graph"></div><div id="t" data-mv-of="box" data-mv-pane="table"></div>
    <div id="o" data-mv-of="other" data-mv-pane="graph"></div></section>`);
  const saved = new Map();
  const store = { get: (k, d) => (saved.has(k) ? saved.get(k) : d), set: (k, v) => (v === null ? saved.delete(k) : saved.set(k, v)) };
  const sw = document.querySelector('.mv-switch');
  const p = document.getElementById('p');
  ok(mv.wireViewSwitch(p, sw, { store, fallback: 'graph' }) === 'graph', 'opens on the fallback');
  ok(!document.getElementById('g').hidden && document.getElementById('t').hidden, 'graph shown, table hidden');
  ok(!document.getElementById('o').hidden, "another box's pane is untouched");
  document.querySelector('[data-mv-view="table"]').dispatchEvent(new window.Event('click', { bubbles: true }));
  ok(document.getElementById('g').hidden && !document.getElementById('t').hidden, 'a click shows the table');
  ok(saved.get('view.box') === 'table', 'the choice is kept');
  ok(document.querySelector('[data-mv-view="table"]').getAttribute('aria-pressed') === 'true', 'aria-pressed follows');
  ok(mv.wireViewSwitch(p, sw, { store, fallback: 'graph' }) === 'table', 'a redraw keeps the choice');
}

console.log(`\n${fail ? 'FAIL' : 'All'} ${pass} assertions passed${fail ? `, ${fail} failed` : ''}`);
process.exit(fail ? 1 : 0);
