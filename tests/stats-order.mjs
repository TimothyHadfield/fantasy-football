// The Stats page's panels are in the order Tim asked for, top to bottom, and a
// later edit cannot quietly reshuffle them.
//
//   node stats-order.mjs
//
// It boots the REAL stats.html with its real modules on demo data — no network —
// and reads every top-level panel's heading in DOCUMENT order. Reading the
// rendered page rather than the file matters: a panel moved by script, or a
// heading rewritten, both show up here.
//
// Tim's ask, 2026-09-17: Season at a glance, then Standings & season totals,
// then Week by week, then everything else in the order it was already in. The
// Data source panel stays at the top with the connection bar.
//
// FALSIFIABLE: swap any two lines of EXPECTED and this fails.

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

import { REPO } from './repo.mjs';

// Headings as textContent renders them: entities decoded, em dashes intact.
const EXPECTED = [
  // (Data source was first until the redesign, 2026-12-01: see "Tim's three".)
  'Season at a glance',
  'Standings & season totals',
  'Week by week',
  'Schedule luck — rest of season',
  // Tim, 2026-10-08: roster strength moved here from Home, "right next to the
  // schedule luck box", with the future proj diff box beside the pair.
  'Roster strength',
  'Future proj diff',
  // The December wave (Tim, 2026-11-30), phase E.
  'Where wins come from',
  // Phase F.
  'ESPN’s projections',
  'Early season',
  'Weekly scores',
  'Weekly luck — actual minus projected',
  // (Cumulative luck was a panel of its own here until 2026-10-08. It is now
  // the "Running total" view of Weekly luck: docs/charts-plan.md A2 / B1.)
  'Score distribution',
  'Projection accuracy',
  // Tim, 2026-10-04: the two scatter graphs, directly under Projection accuracy.
  'Projected vs actual — teams',
  'Projected vs actual — players',
  // Tim, 2026-10-11: preseason average against the season's, directly after them.
  'Preseason vs now — players',
  'Score spread by team',
];

// The three Tim named, and where each has to land. Spelled out separately from
// the list above so the ask itself is checked, not just a list that happens to
// start with it.
const TIMS_TOP = [
  'Season at a glance',
  'Standings & season totals',
  'Week by week',
];

async function boot() {
  const html = readFileSync(path.join(REPO, 'stats.html'), 'utf8');
  const { window, document } = parseHTML(html);

  const SelectProto = window.HTMLSelectElement?.prototype;
  if (SelectProto) {
    Object.defineProperty(SelectProto, 'value', {
      configurable: true,
      get() {
        const s = this.querySelector('option[selected]') || this.querySelector('option');
        return s ? s.getAttribute('value') ?? s.textContent : '';
      },
      set(v) {
        for (const o of this.querySelectorAll('option')) {
          if ((o.getAttribute('value') ?? o.textContent) === String(v)) o.setAttribute('selected', '');
          else o.removeAttribute('selected');
        }
      },
    });
  }
  const TableProto = Object.getPrototypeOf(document.createElement('table'));
  const kids = (el, tag) => (el ? Array.from(el.children).filter((c) => c.tagName === tag) : []);
  Object.defineProperty(TableProto, 'tBodies', { configurable: true, get() { return kids(this, 'TBODY'); } });
  Object.defineProperty(TableProto, 'tHead', { configurable: true, get() { return kids(this, 'THEAD')[0] || null; } });

  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };

  const fetchCalls = [];
  Object.assign(globalThis, {
    window, document, localStorage,
    fetch: async (url) => { fetchCalls.push(String(url)); throw new Error('unexpected network call'); },
    HTMLElement: window.HTMLElement, CustomEvent: window.CustomEvent,
    Event: window.Event, Node: window.Node,
    getComputedStyle: () => ({ getPropertyValue: () => '', position: 'static' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  window.localStorage = localStorage;
  window.ResizeObserver = globalThis.ResizeObserver;
  // The page is opened the way a card elsewhere on the site links to it
  // (js/links.js `statsHref(3)`): see "arriving from another page" at the foot.
  window.location = { origin: 'null', href: 'about:blank?team=3', search: '?team=3' };
  if (!window.postMessage) window.postMessage = () => {};

  const errors = [];
  const orig = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };

  await import(pathToFileURL(path.join(REPO, 'js/stats-page.js')).href);
  await import(pathToFileURL(path.join(REPO, 'js/connection.js')).href);
  await new Promise((r) => setTimeout(r, 300));
  console.error = orig;

  return { document, errors, fetchCalls };
}

/** Every panel that is not inside another one, in document order. */
function panelHeadings(document) {
  const panels = [...document.querySelectorAll('section, .panel')].filter(
    (p, i, all) => !all.some((q) => q !== p && q.contains(p))
  );
  return panels.map((p) => {
    const h = p.querySelector('h2, h3');
    return {
      id: p.getAttribute('id') || '',
      title: h ? h.textContent.replace(/\s+/g, ' ').trim() : '(untitled)',
    };
  });
}

const problems = [];
const ok = (cond, msg) => { if (!cond) problems.push(msg); };
let checks = 0;
const assert = (cond, msg) => { checks++; ok(cond, msg); };

const { document, errors, fetchCalls } = await boot();
if (errors.length) problems.push(`console.error: ${errors[0]}`);
if (fetchCalls.length) problems.push(`hit the network: ${fetchCalls[0]}`);

const found = panelHeadings(document);
const titles = found.map((p) => p.title);

if (process.env.FF_DUMP) {
  process.stderr.write('\npanels in document order:\n');
  found.forEach((p, i) => process.stderr.write(`  ${i + 1}. ${p.title}${p.id ? ` (#${p.id})` : ''}\n`));
}

// --- the whole order, position by position --------------------------------
assert(titles.length === EXPECTED.length,
  `${titles.length} panels, expected ${EXPECTED.length}: ${titles.join(' | ')}`);
for (let i = 0; i < Math.max(titles.length, EXPECTED.length); i++) {
  assert(titles[i] === EXPECTED[i],
    `panel ${i + 1} is "${titles[i] ?? '(missing)'}", expected "${EXPECTED[i] ?? '(none)'}"`);
}

// --- Tim's three, at the top -------------------------------------------------
// Stated on its own so the ask survives even if the tail of the page changes.
// REDESIGN 2026-12-01 (docs/redesign-plan.md "Page shape"): the Data source
// panel became two rows. My team is in the pickers row under the title, and
// Demo / My ESPN league is in the foot row after every panel, same ids.
const dataSourceAt = -1;
assert(titles.indexOf('Data source') === -1, 'the Data source panel is gone from among the panels');
{
  const bar = document.querySelector('.page-bar');
  const foot = document.querySelector('.page-foot');
  const chips = document.querySelector('.sec-chips');
  // Document order by index (linkedom's compareDocumentPosition is unreliable
  // across nesting depths).
  const every = [...document.querySelectorAll('*')];
  const at = (el) => every.indexOf(el);
  assert(bar && bar.contains(document.getElementById('highlightTeam')) &&
    chips && at(bar) < at(chips),
    'My team sits in the pickers row, above the section chips');
  const last = [...document.querySelectorAll('section.panel')].pop();
  assert(foot && foot.contains(document.getElementById('sourceToggle')) &&
    foot.contains(document.getElementById('sourceStatus')) && at(last) < at(foot),
    'Demo / My ESPN league and its status line sit in the foot row, after every panel');
}
TIMS_TOP.forEach((want, i) => {
  assert(titles[dataSourceAt + 1 + i] === want,
    `at the top, panel ${i + 1} should be "${want}" but is "${titles[dataSourceAt + 1 + i]}"`);
});

// --- and the ids the JS and the other suites address are still on them -----
const idFor = Object.fromEntries(found.map((p) => [p.title, p.id]));
for (const [title, id] of [
  ['Week by week', 'panelWeekGrid'],
  ['Schedule luck — rest of season', 'panelOppProj'],
  ['Roster strength', 'panelStrength'],
  ['Future proj diff', 'panelProjDiff'],
  ['Where wins come from', 'panelWins'],
  ['ESPN’s projections', 'panelProjAcc'],
  ['Early season', 'panelEarly'],
  ['Weekly scores', 'panelWeekly'],
  ['Weekly luck — actual minus projected', 'panelLuck'],
  ['Score spread by team', 'panelBox'],
]) {
  assert(idFor[title] === id, `"${title}" carries id "${idFor[title]}", expected "${id}"`);
}

// ------------------------------------ where wins come from (December wave, E)
{
  const rows = [...document.querySelectorAll('#winTable tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()));
  assert(rows.length === 10, `Where wins come from has ${rows.length} rows, expected one a team`);
  for (const [name, ...cells] of rows) {
    const [p, l, s, total] = cells.map(parseFloat);
    assert(Math.abs(p + l + s - total) < 1e-9, `${name}: ${cells.join(' ')} do not add up on screen`);
    assert(!/[▲▼]/.test(cells[3]), `${name}: Total is coloured`);
  }
  assert(document.getElementById('winMsg').hasAttribute('hidden'), 'a whole season shows a left-out line');

  // THE GRAPH VIEW (docs/visuals-plan.md, 2026-12-09): the same four printed
  // figures as bars, every column on one scale = the largest |figure| in the
  // TABLE, read here off the table's own text, not off the page's numbers.
  const num = (t) => parseFloat(String(t).replace('−', '-'));
  const byName = new Map(rows.map(([name, ...cells]) => [name, cells.map(num)]));
  const max = Math.max(...[...byName.values()].flat().map(Math.abs));
  const gRows = [...document.querySelectorAll('#winGraph .mv-dg-row:not(.mv-dg-head)')];
  assert(gRows.length === rows.length, `the graph has ${gRows.length} rows, the table ${rows.length}`);
  const totals = gRows.map((r) => byName.get(r.querySelector('.mv-dg-name').textContent.trim())?.[3]);
  assert(totals.every((t, i) => i === 0 || totals[i - 1] >= t), `graph rows not by Total: ${totals}`);
  let barsChecked = 0;
  for (const r of gRows) {
    const name = r.querySelector('.mv-dg-name').textContent.trim();
    const want = byName.get(name);
    const cols = [...r.querySelectorAll('.mv-dg-col')];
    assert(want && cols.length === 4, `${name}: ${cols.length} graph columns`);
    cols.forEach((c, k) => {
      const v = want[k];
      assert(num(c.querySelector('.mv-dg-num').textContent) === v, `${name} col ${k}: graph prints ${c.querySelector('.mv-dg-num').textContent}, table ${v}`);
      const bar = c.querySelector('.mv-dg-bar');
      const width = parseFloat(bar.getAttribute('style').match(/width:([\d.]+)%/)[1]);
      const left = parseFloat(bar.getAttribute('style').match(/left:([\d.]+)%/)[1]);
      assert(Math.abs(width - (Math.abs(v) / max) * 50) < 0.01, `${name} col ${k}: bar ${width}% for ${v} of ${max}`);
      assert(v < 0 ? Math.abs(left + width - 50) < 0.01 : left === 50, `${name} col ${k}: bar on the wrong side of zero`);
      assert(bar.classList.contains(v > 0 ? 'up' : v < 0 ? 'down' : 'zero'), `${name} col ${k}: colour of ${v}`);
      barsChecked++;
    });
  }
  assert(barsChecked === 40, `${barsChecked} bars checked`);
  // Graph is shown, the table is one tap away and keeps its rows.
  assert(!document.getElementById('winGraph').hidden && document.getElementById('winScroll').hidden,
    'Where wins opens on the graph');
}

// --------------------------- Standings as WEEKS (docs/visuals-plan.md, 12-09)
{
  const recs = new Map([...document.querySelectorAll('#mainTable tbody tr')].map((tr) => {
    const td = [...tr.querySelectorAll('td')];
    return [td[0].textContent.trim(), td[1].textContent.trim()];
  }));
  const strips = [...document.querySelectorAll('#formGraph .mv-strip-row:not(.mv-strip-axis)')];
  assert(strips.length === recs.size, `Weeks view has ${strips.length} rows, standings ${recs.size}`);
  let tallest = null;
  for (const s of strips) {
    const name = s.querySelector('.mv-strip-name').textContent.trim();
    const rec = s.querySelector('.mv-strip-rec').textContent.trim();
    assert(rec === recs.get(name), `${name}: Weeks says ${rec}, the table ${recs.get(name)}`);
    const [w, l] = rec.split(/[–-]/).map(Number);
    const bars = [...s.querySelectorAll('rect.mv-strip-bar')];
    assert(bars.filter((b) => b.classList.contains('W')).length === w, `${name}: ${rec} but W bars differ`);
    assert(bars.filter((b) => b.classList.contains('L')).length === l, `${name}: ${rec} but L bars differ`);
    for (const b of bars) if (!tallest || +b.getAttribute('height') > +tallest.getAttribute('height')) tallest = b;
  }
  assert(tallest && +tallest.getAttribute('y') < 0.01, 'the tallest bar does not reach the top');
  globalThis.__ffTallest = tallest;
  assert(document.getElementById('formGraph').hidden, 'Standings opens on the table, not Weeks');
}

// --------------------------------------- ESPN's projections (December wave, F)
{
  const $id = (id) => document.getElementById(id);
  const cells = (sel) => [...document.querySelectorAll(sel)].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()));
  const pos = cells('#paPos tbody tr');
  assert(pos.map((r) => r[0]).join() === 'QB,RB,WR,TE,K,D/ST', `ESPN's projections rows: ${pos.map((r) => r[0])}`);
  const n = (v) => Number(v.replace(/,/g, ''));
  const all = cells('#paPos tfoot tr')[0];
  assert(n(all[1]) === pos.reduce((a, r) => a + n(r[1]), 0) && n(all[1]) > 1000, `the All row counts ${all[1]}`);
  for (const id of ['paOver', 'paUnder']) {
    const rows = cells(`#${id} tbody tr`);
    assert(rows.length === 10, `#${id} has ${rows.length} rows`);
    assert(rows.every((r) => n(r[2]) >= 5), `#${id} lists a player with under 5 games`);
    assert(rows.every((r) => (id === 'paOver' ? /^(−|0\.0)/ : /^(\+|0\.0)/).test(r[3])), `#${id}: ${rows.map((r) => r[3])}`);
    assert([...document.querySelectorAll(`#${id} a.pref`)].every((a) => a.getAttribute('data-tip')), `#${id}: a name without its preview`);
  }
  // The sample season's gap could be chance, so no figure is claimed; a league's that is not says by how much.
  assert($id('paLede').textContent === 'Rostered players only. ESPN was not clearly closer than their own averages.', `against the own average: "${$id('paLede').textContent}"`);
  {
    const { versusLine } = await import(pathToFileURL(path.join(REPO, 'js/proj-accuracy-page.js')).href);
    const says = (diff, chance, n = 500) => versusLine({ n, diff, chance });
    assert(says(-0.36, false) === 'Rostered players only. ESPN was closer than a player’s own average by 0.4 a game.', says(-0.36, false));
    assert(says(0.42, false) === 'Rostered players only. A player’s own average was closer than ESPN by 0.4 a game.', says(0.42, false));
    assert(says(-0.42, true).includes('not clearly closer'), says(-0.42, true));
    assert(says(null, true, 0) === 'Scored minus projected, rostered players only.', says(null, true, 0));
  }
  const gaps = cells('#paGap tbody tr');
  assert(gaps.map((r) => r[0]).every((g, i) => g === ['0–1', '1–2', '2–4', '4–7', '7+'][i]) && gaps.length === 5, `the gaps: ${gaps.map((r) => r[0])}`);
  assert(gaps.every((r) => n(r[1]) >= 200 && /^\d+%/.test(r[2])), `by gap: ${gaps.map((r) => r.join(' '))}`);
  assert(/leans on ESPN to know who was going to play/.test($id('paNote').textContent), 'how his own average is made is not said');
  const shown = () => ['paPos', 'paOver', 'paUnder', 'paGap'].filter((id) => !$id(id).parentNode.hasAttribute('inert')).join();
  assert(shown() === 'paPos', `opens on ${shown()}`);
  const click = (v) => $id('paView').querySelector(`[data-view="${v}"]`).dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
  click('over');
  assert(shown() === 'paOver', `Over shows ${shown()}`);
  click('under');
  assert(shown() === 'paUnder', `Under shows ${shown()}`);
  assert((JSON.parse(globalThis.localStorage.getItem('ff.prefs') || '{}'))['stats.projAccView'] === 'under', 'the view is not remembered');
  click('gap');
  assert(shown() === 'paGap', `By gap shows ${shown()}`);
  click('positions');
  assert(/rostered players only/i.test($id('paLede').textContent), 'the box does not say rostered players only');
  assert(!/\bm[ae]n\b/i.test($id('panelProjAcc').textContent), 'the box says man or men');
  assert($id('paMsg').hasAttribute('hidden'), 'a whole season shows a left-out line');
}

// ------------------------------------------------ the view switches (2026-10-08)
//
// docs/charts-plan.md B1, B2, B5 (Tim: "at least give the option of switching
// it to a differnt view"). Each is the page's small segmented control, the
// choice is remembered, and the chart it redraws is the SAME SIZE in every
// view — "nothing moves when switching".
{
  const $id = (id) => document.getElementById(id);
  const click = (el) => el.dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
  const labels = (id) => [...($id(id) ? $id(id).querySelectorAll('button') : [])]
    .map((b) => b.textContent.replace(/\s+/g, ' ').trim());
  const box = (id) => { const s = $id(id).querySelector('svg'); return s ? s.getAttribute('viewBox') : null; };
  const aria = (id) => { const s = $id(id).querySelector('svg'); return s ? s.getAttribute('aria-label') || '' : ''; };
  const pick = (id, view) => click($id(id).querySelector(`button[data-view="${view}"]`));
  const pressed = (id) => [...$id(id).querySelectorAll('button')]
    .filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('data-view')).join(',');
  const savedView = (key) => (JSON.parse(globalThis.localStorage.getItem('ff.prefs') || '{}'))[`stats.${key}`];

  assert($id('chartCumLuck') === null, 'the separate Cumulative luck chart is still on the page');
  for (const [id, panel, want] of [
    ['luckView', 'panelLuck', 'Per week|Running total'],
    ['scoresView', 'panelWeekly', 'Per week|Running total|vs league avg|Rank'],
  ]) {
    const el = $id(id);
    assert(!!el && /\bsegmented\b/.test(el.getAttribute('class')) && /\bseg-sm\b/.test(el.getAttribute('class')),
      `#${id} is not the small segmented control`);
    assert(!!el && !!el.closest(`#${panel}`), `#${id} is not inside #${panel}`);
    assert(labels(id).join('|') === want, `#${id} offers "${labels(id).join('|')}", expected "${want}"`);
    assert(!!el && !!(el.getAttribute('aria-label') || '').trim(), `#${id} has no accessible name`);
    assert(!!el && pressed(id) === el.querySelector('button').getAttribute('data-view'),
      `#${id} does not start on its first view (pressed: ${pressed(id)})`);
  }

  // Score spread's four choices are the dot graphs' line of selects (2026-11-30).
  const setSel = (id, v) => {
    for (const o of $id(id).querySelectorAll('option')) { if (o.value === v) o.setAttribute('selected', ''); else o.removeAttribute('selected'); }
    $id(id).value = v;
    $id(id).dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
  };
  for (const [id, want] of [['spreadView', 'Boxes|Dots'], ['spreadScores', 'Own|Opponent'],
    ['spreadBy', 'Team|Result|Luck|vs proj|Week'], ['spreadSort', 'Median|Mean|Steady|Wins']]) {
    const el = $id(id);
    assert(!!el && !!el.closest('#panelBox .dg-ctl'), `#${id} is not on the panel's control line`);
    assert(!!document.querySelector(`label[for="${id}"]`), `#${id} has no label`);
    const got = [...el.querySelectorAll('option')].map((o) => o.textContent).join('|');
    assert(got === want, `#${id} offers "${got}", expected "${want}"`);
    assert(el.value === el.querySelector('option').value, `#${id} does not start on its first choice`);
  }

  // Weekly luck: Running total is the old Cumulative luck chart, in the same box.
  const luck0 = box('chartLuck');
  assert(/Actual − projected/.test(aria('chartLuck')), `Weekly luck starts as "${aria('chartLuck')}"`);
  pick('luckView', 'total');
  assert(/Cumulative luck/.test(aria('chartLuck')), `Running total drew "${aria('chartLuck')}", not the cumulative luck`);
  assert(box('chartLuck') === luck0, `Weekly luck changed size on switching: ${luck0} → ${box('chartLuck')}`);
  assert(pressed('luckView') === 'total', `the luck switch shows "${pressed('luckView')}" pressed`);
  assert(savedView('luckView') === 'total', `the luck view was not remembered: ${savedView('luckView')}`);
  // The sentence under the title follows the view, and only one is ever shown.
  const ledes = [...$id('panelLuck').querySelectorAll('.lede')];
  const shownLede = ledes.filter((p) => p.getAttribute('aria-hidden') !== 'true');
  assert(ledes.length === 2 && shownLede.length === 1 && /season so far/.test(shownLede[0].textContent),
    `Running total shows ${shownLede.length} of ${ledes.length} sentences: "${shownLede.map((p) => p.textContent).join(' / ')}"`);
  pick('luckView', 'week');
  assert(/Actual − projected/.test(aria('chartLuck')) && savedView('luckView') == null,
    'Per week does not put the weekly chart back (or stayed saved)');

  // Weekly scores: four views, one box.
  const scores0 = box('chartWeekly');
  const lineEnds = () => [...$id('chartWeekly').querySelectorAll('path')].map((p) => {
    const pts = p.getAttribute('d').slice(1).split(/[ML]/).map((s) => s.split(',').map(Number));
    return pts[pts.length - 1][1];
  });
  for (const [view, word] of [['total', 'Total points'], ['vsavg', 'league average'], ['rank', 'Rank']]) {
    pick('scoresView', view);
    assert(aria('chartWeekly').includes(word), `Weekly scores "${view}" drew "${aria('chartWeekly')}"`);
    assert(box('chartWeekly') === scores0, `Weekly scores changed size in "${view}": ${scores0} → ${box('chartWeekly')}`);
    // (Not counting the dashed Avg line, `path.ff-ref`, since 2026-12-09.)
    assert($id('chartWeekly').querySelectorAll('path:not(.ff-ref)').length === 10, `Weekly scores "${view}" lost a team's line`);
  }
  // Rank: whole places 1..10, and ten different final places (a rank, not a score).
  const ends = lineEnds();
  assert(new Set(ends.map((y) => y.toFixed(1))).size === 10, `Rank: the ten lines end on ${new Set(ends.map((y) => y.toFixed(1))).size} different places`);
  const rankTicks = [...$id('chartWeekly').querySelectorAll('text')]
    .filter((t) => t.getAttribute('text-anchor') === 'end' && t.getAttribute('x') === '46').map((t) => t.textContent);
  assert(rankTicks[0] === '1' && rankTicks[rankTicks.length - 1] === '10', `Rank axis runs ${rankTicks.join(',')}`);
  const tickYs = [...$id('chartWeekly').querySelectorAll('text')]
    .filter((t) => t.getAttribute('text-anchor') === 'end' && t.getAttribute('x') === '46').map((t) => Number(t.getAttribute('y')));
  assert(tickYs[0] < tickYs[tickYs.length - 1], 'Rank: 1st is not at the top');
  pick('scoresView', 'week');
  assert(/Points by/.test(aria('chartWeekly')), 'Per week does not put the scores back');

  // Score spread: a team's row is its own colour (the line charts'), and the dots view.
  const legend = new Map([...$id('chartWeekly').querySelectorAll('.ff-legend-item')]
    .map((g) => [g.getAttribute('data-name'), g.querySelector('line').getAttribute('stroke')]));
  const boxRows = [...$id('chartBox').querySelectorAll('svg > g')].map((g) => ({
    name: g.querySelector('title').textContent.split(':')[0],
    fill: g.querySelector('rect').getAttribute('fill'),
  }));
  assert(boxRows.length === 10 && boxRows.every((r) => legend.get(r.name) === r.fill),
    `a box is not its team's line colour: ${boxRows.filter((r) => legend.get(r.name) !== r.fill).map((r) => r.name).join(', ')}`);
  const spread0 = box('chartBox');
  setSel('spreadView', 'dots');
  const weekDots = $id('chartBox').querySelectorAll('circle.ff-week-dot').length;
  const played = [...$id('weeklyTable').querySelectorAll('tbody tr')].length *
    ($id('weeklyHead').children.length - 2);
  assert(weekDots === played, `Every week as a dot drew ${weekDots} dots for ${played} team-weeks`);
  assert(box('chartBox') === spread0, `Score spread changed size on switching: ${spread0} → ${box('chartBox')}`);
  assert(savedView('spreadView') === 'dots', 'the spread view was not remembered');
  // WON / LOST AND THE DOTTED LINE (Tim, 2026-11-30), and the opponents' scores.
  const ring = () => [...$id('chartBox').querySelectorAll('circle.ff-week-dot')].filter((d) => d.getAttribute('stroke') === '#ff6b6b');
  const full = () => [...$id('chartBox').querySelectorAll('circle.ff-week-dot')].filter((d) => d.getAttribute('fill') === '#5ad17a');
  const vLabel = () => { const t = $id('chartBox').querySelector('.ff-vline-label'); return t ? t.textContent : ''; };
  assert(vLabel() === '', 'a 50% line is drawn before Result is chosen');
  setSel('spreadBy', 'result');
  assert(ring().length === weekDots / 2 && full().length === weekDots / 2,
    `Result: ${full().length} won (green, filled) and ${ring().length} lost (red rings) of ${weekDots}`);
  assert(/^50% · \d+\.\d$/.test(vLabel()), `no numbered 50% line: "${vLabel()}"`);
  const at = vLabel();
  const ownXs = [...$id('chartBox').querySelectorAll('circle.ff-week-dot')].map((d) => d.getAttribute('cx'));
  assert(box('chartBox') === spread0, 'Result moved the plot');
  const mid = (list) => list.reduce((n, d) => n + Number(d.getAttribute('cx')), 0) / list.length;
  assert(mid(full()) > mid(ring()), 'Own: the wins are not the higher scores');
  setSel('spreadScores', 'opp');
  assert(mid(full()) < mid(ring()), 'Opponent: a win is not against the lower scores (colours must stay the row team’s)');
  assert(vLabel() === at, `the Opponent view's line is another number: ${vLabel()} and ${at}`);
  const oppXs = [...$id('chartBox').querySelectorAll('circle.ff-week-dot')].map((d) => d.getAttribute('cx'));
  assert(oppXs.join() !== ownXs.join() && [...oppXs].sort().join() === [...ownXs].sort().join(),
    'Opponent does not draw the same scores on the other side of each game');
  assert(box('chartBox') === spread0 && savedView('spreadScores') === 'opp', 'Opponent moved the plot or was not remembered');
  const order = () => [...$id('chartBox').querySelectorAll('svg > g title')].map((t) => t.textContent.split(':')[0]).join('|');
  const byMedian = order();
  setSel('spreadSort', 'wins');
  assert(order() !== byMedian && order().split('|').sort().join() === byMedian.split('|').sort().join(), 'Sort does not reorder the rows');
  setSel('spreadSort', 'median');
  setSel('spreadScores', 'own');
  setSel('spreadView', 'boxes');
  assert($id('spreadBy').value === 'team' && vLabel() === '', 'Boxes keeps a dot colouring');
  setSel('spreadBy', 'result');
  assert($id('spreadView').value === 'dots', 'a dot colouring does not turn the dots on');
  setSel('spreadBy', 'team');
  setSel('spreadView', 'boxes');
  assert($id('chartBox').querySelectorAll('circle.ff-week-dot').length === 0, 'Boxes does not put the boxes back');
}

// The panels that matter most must have rendered something, so a heading in the
// right place cannot stand in for a panel that no longer works.
const $ = (id) => document.getElementById(id);
assert($('glance').children.length > 0, 'Season at a glance rendered no tiles');
assert($('mainTable').querySelectorAll('tbody tr').length === 10,
  'Standings rendered the wrong number of rows');
assert($('weeklyTable').querySelectorAll('tbody tr').length === 10,
  'Week by week rendered the wrong number of rows');

// ---------------------------------------------- the shared red/green scale
//
// This suite boots the whole real page on a complete demo season, which makes
// it the cheapest place to hold the standings table's colouring to its own
// rules. It checks three separate things, and they fail for three different
// mistakes:
//
//   1. the two columns added on 2026-09-19 (F−A and Luck/wk) really are
//      coloured, and point the right way;
//   2. the columns that are deliberately refused really are refused — a later
//      pass that "finished the job" by colouring Spread or Skill fails here;
//   3. Opp Avg stays INVERTED. That is pre-existing behaviour and it is the
//      defect that retired this page's old local ramp (it painted the hardest
//      schedule the greenest), so it gets an assertion of its own rather than
//      being left to a comment.

const HEAT_CLS = /\bheat-(up|dn)-([1-4])\b/;
const heatSide = (el) => {
  const m = HEAT_CLS.exec((el && el.getAttribute('class')) || '');
  return m ? m[1] : null;
};
const mainRows = [...$('mainTable').querySelectorAll('tbody tr')].map((tr) => [...tr.children]);

// A preview card, opened the way a mouse opens it and read back as printed:
// `{ text, title, rows: [[cells…]], foot: [[cells…]] }`, or null when nothing opened.
const fireOn = (el, type) => el.dispatchEvent(new document.defaultView.Event(type, { bubbles: true }));
function hoverCard(el) {
  const before = $('statCard');
  if (before) before.setAttribute('hidden', '');
  if (!el) return null;
  fireOn(el, 'mouseover');
  const pop = $('statCard');
  if (!pop || pop.hasAttribute('hidden')) return null;
  const cellsOf = (tr) => [...tr.children].map((c) => c.textContent.trim());
  return {
    text: pop.textContent,
    title: (pop.querySelector('.tc-ident') || pop).textContent.trim(),
    rows: [...pop.querySelectorAll('tbody tr')].map(cellsOf),
    foot: [...pop.querySelectorAll('tfoot tr')].map(cellsOf),
    links: pop.querySelectorAll('a, button').length,
  };
}
const cardNum = (s) => Number(String(s).replace(/[▲▼,\s]/g, '').replace('−', '-').replace('+', ''));
/** No statistician's wording where a reader can see it (Tim, 2026-10-08). */
const JARGON = /\bSD\b|standard deviation|step \d of \d|z-score|\bsigma\b/i;
const column = (i) => mainRows.map((c) => c[i]);

/**
 * Every green cell above its column's mean and every red cell below it, or the
 * other way round for an inverted column. Refuses to pass on a column that drew
 * no colour at all, so a page that stopped colouring cannot pass by being
 * uniformly blank.
 */
function direction(cells, goodHigh) {
  const vals = cells.map((c) => Number(c.getAttribute('data-v')));
  const usable = vals.map((v, i) => [v, cells[i]]).filter(([v]) => Number.isFinite(v));
  if (usable.length < 2) return 'fewer than two readable values';
  const mean = usable.reduce((a, [v]) => a + v, 0) / usable.length;
  let ups = 0;
  let downs = 0;
  for (const [v, cell] of usable) {
    const side = heatSide(cell);
    if (!side) continue;
    if (side === 'up') ups++; else downs++;
    if ((side === 'up') !== (goodHigh ? v > mean : v < mean)) {
      return `${v} (mean ${mean.toFixed(2)}) painted ${side} with goodHigh=${goodHigh}`;
    }
  }
  if (!ups) return 'nothing green';
  if (!downs) return 'nothing red';
  return '';
}

// Column indices, from the second header row in stats.html.
const C = { record: 1, avg: 2, total: 4, oppAvg: 5, fa: 6, spread: 7, luckWk: 9, ptw: 10, luck: 12, skill: 13 };

// Total, Skill and Luck score joined the scale on 2026-10-08 (docs/colour-plan.md).
for (const [label, idx, goodHigh] of [
  ['F−A', C.fa, true],
  ['Luck/wk', C.luckWk, true],
  ['Avg', C.avg, true],
  ['Opp Avg', C.oppAvg, false],   // INVERTED: a low opponent average is an easy run
  ['Total', C.total, true],
  ['Skill', C.skill, true],
  ['Luck score', C.luck, true],
]) {
  const why = direction(column(idx), goodHigh);
  assert(!why, `standings ${label} points the wrong way — ${why}`);
}

for (const [label, idx] of [
  ['Spread', C.spread], ['PTW', C.ptw],
  ['W−L', C.record],
]) {
  assert(!column(idx).some((c) => heatSide(c)),
    `standings ${label} was coloured, and it is on the refused list`);
}

// Every coloured cell on the page must be sortable as a NUMBER. sortable.js
// falls back to the cell's text when there is no data-v and strips only
// ", + $ %" and spaces — so a cell ending in ▲ would sort as a string.
const unsortable = [...document.querySelectorAll('td[class*="heat-"]')]
  .filter((td) => td.getAttribute('data-v') === null);
assert(unsortable.length === 0,
  `${unsortable.length} coloured cell(s) carry no data-v, so their column sorts as text`);

// THE KEY IS SPLIT, AND THE SPLIT IS WHAT IS ASSERTED — not merely that each
// fact exists somewhere. The visible line carries only what changes what a
// number MEANS: which way green points, that Opp Avg and Opp proj are turned
// over, and that the ends are marked with a glyph and heavier type. The
// thresholds in points, and every per-column detail, live behind "What the
// columns mean". Checking only the note would pass while `describeHeat` sat
// under the table as well, which is the prose creep `node
// tests/text-audit.mjs stats.html` exists to measure.
const status = ($('mainTableStatus').textContent || '').replace(/\s+/g, ' ');
assert(/Green is good for that team, red is bad/.test(status),
  `the visible key does not say which way green points: "${status.slice(0, 160)}"`);
assert(/Opp Avg/.test(status) && /Opp proj/.test(status) && /turned over/.test(status),
  `the visible key does not name the two INVERTED columns: "${status.slice(0, 160)}"`);
assert(/▲▼/.test(status),
  `the visible key does not name the glyph at the ends: "${status.slice(0, 160)}"`);
assert(!/standard deviation/.test(status) && !/pts or better/.test(status),
  `the thresholds are back in the VISIBLE key: "${status.slice(0, 200)}"`);
const noteText = ($('mainTableNote').textContent || '').replace(/\s+/g, ' ');
assert(/Colour compares each number/.test(noteText) && /Spread/.test(noteText),
  'the standings note does not print the new thresholds or say what is refused');
// The two columns the sweep added: named in the tucked note, with their own
// thresholds, since the visible line no longer confirms they follow the
// default direction.
assert(/F−A:/.test(noteText) && /Luck\/wk:/.test(noteText),
  'the tucked note does not print the F−A and Luck/wk thresholds');

// ------------------------------------------- week by week: the whole luck
//
// Tim, 2026-10-05: the Luck button "shows luck as just act-proj, when this is
// only a part … Opponent scoring, close game, and act-proj all go into this
// weekly number". So Luck is the week's share of the Luck score, a hover names
// the three parts, and each part has a button of its own. Worked out here from
// the demo league itself, not read back off the page.
{
  const { generateDemoLeague } = await import(pathToFileURL(path.join(REPO, 'js/demo.js')).href);
  const { computeLeagueStats } = await import(pathToFileURL(path.join(REPO, 'js/stats.js')).href);
  const st = computeLeagueStats(generateDemoLeague());
  const all = st.teams.flatMap((t) => t.weekly.map((r) => r.actual));
  const lg = all.reduce((a, b) => a + b, 0) / all.length;
  const num = (s) => Number(String(s).replace(/[▲▼\s]/g, '').replace('−', '-').replace('+', ''));
  const whole = (v) => Number(v.toFixed(0)) + 0;
  const press = (metric) => {
    const btn = document.querySelector(`#weeklyMetric button[data-metric="${metric}"]`);
    if (!btn) return null;
    btn.dispatchEvent(new window.Event('click', { bubbles: true }));
    return new Map([...$('weeklyTable').querySelectorAll('tbody tr')].map((tr) =>
      [tr.children[0].textContent.trim(), [...tr.children].slice(1)]));
  };
  const PART = {
    luck: (r) => (lg - r.oppActual) + (r.actual - r.projected) + (r.gameLuck ?? 0),
    luckProj: (r) => r.actual - r.projected,
    luckOpp: (r) => lg - r.oppActual,
    luckClose: (r) => r.gameLuck,
  };
  const labels = [...document.querySelectorAll('#weeklyMetric button')].map((b) => b.textContent.trim());
  assert(labels.join('|') === 'Actual|Projected|Luck|Act−Proj|Opp scoring|Close game|Margin',
    `week by week offers: ${labels.join('|')}`);
  for (const [metric, f] of Object.entries(PART)) {
    const grid = press(metric);
    assert(grid, `no "${metric}" button on the week-by-week grid`);
    if (!grid) continue;
    let wrong = '';
    // OPP SCORING PRINTS THE OPPONENT'S SCORE and is coloured by the luck part
    // behind it, from zero (Tim, 2026-10-11): ▲ only on a lucky week (an
    // opponent under the league's season average), ▼ only on an unlucky one.
    const opp = metric === 'luckOpp';
    let ups = 0;
    let downs = 0;
    let miscoloured = '';
    for (const t of st.teams) {
      const cells = grid.get(t.name) || [];
      t.weekly.forEach((r, i) => {
        const want = opp ? r.oppActual : f(r);
        if (want === null) return;
        const said = cells[i]?.textContent || '';
        if (num(said) !== whole(want) && !wrong) {
          wrong = `${t.name} wk ${r.week}: "${said}" for ${want.toFixed(2)}`;
        }
        if (opp) {
          if (/[-+−]/.test(said) && !wrong) wrong = `${t.name} wk ${r.week}: "${said}" still carries a sign`;
          const luck = f(r);
          if (said.includes('▲')) { ups += 1; if (!(luck > 0)) miscoloured = `${t.name} wk ${r.week}: ▲ on ${luck.toFixed(1)}`; }
          if (said.includes('▼')) { downs += 1; if (!(luck < 0)) miscoloured = `${t.name} wk ${r.week}: ▼ on ${luck.toFixed(1)}`; }
        }
      });
    }
    if (opp) {
      assert(!miscoloured, `Opp scoring is not coloured from zero — ${miscoloured}`);
      assert(ups > 0 && downs > 0, `Opp scoring shows ${ups} ▲ and ${downs} ▼, so the colour check proves nothing`);
    }
    assert(!wrong, `${metric} grid is not the worked figure — ${wrong}`);
  }
  // The Luck average is the Luck score, and the hover names the three parts.
  const luck = press('luck');
  const t0 = st.teams[0];
  const row0 = luck.get(t0.name);
  assert(num(row0[row0.length - 1].textContent) === whole(t0.exact.luckScore),
    `Luck Avg "${row0[row0.length - 1].textContent}" is not the Luck score ${t0.exact.luckScore.toFixed(2)}`);

  // THE SINGLE-WEEK LIMIT ON THE GRID (Tim, 2026-10-06: "a single unlucky
  // event … shouldn't be able to affect your entire luck ranking", "a limit of
  // +- 50"). A week past ±50 keeps its REAL number in its cell (the sweep
  // above read every cell), is marked, and says what it counts as; the Avg is
  // of what the weeks COUNT, so it is still the Luck score — for every team,
  // and the Luck score is the mean of the weeks held within ±50, worked here
  // from the scores and not read off a field the code under test filled in.
  const LIMIT = 50;
  const held = (v) => Math.min(Math.max(v, -LIMIT), LIMIT);
  let over = 0;
  let moved = 0;
  for (const t of st.teams) {
    const cells = luck.get(t.name);
    const raw = t.weekly.map(PART.luck);
    const want = raw.reduce((a, v) => a + held(v), 0) / raw.length;
    if (Math.abs(want - raw.reduce((a, v) => a + v, 0) / raw.length) > 0.05) moved++;
    assert(Math.abs(t.exact.luckScore - want) < 1e-9,
      `${t.name}: Luck score ${t.exact.luckScore.toFixed(3)}, its weeks held within ±50 average ${want.toFixed(3)}`);
    assert(num(cells[cells.length - 1].textContent) === whole(want),
      `${t.name}: Luck Avg "${cells[cells.length - 1].textContent}" is not the Luck score ${want.toFixed(2)}`);
    raw.forEach((v, i) => {
      const td = cells[i];
      // By the number the cell prints: +50.3 reads "+50" and is left alone.
      const isOver = Math.abs(whole(v)) > LIMIT;
      if (isOver) over++;
      // What it counts as is a line of the cell's card (it was a title).
      const card = hoverCard(td);
      const says = card ? card.foot.find((r) => r[0] === 'Counts as') : null;
      assert(td.classList.contains('capped') === isOver,
        `${t.name} wk ${t.weekly[i].week} (${v.toFixed(1)}): ${isOver ? 'not marked as past the limit' : 'marked, and it is inside the limit'}`);
      assert(isOver ? says && num(says[1]) === (v > 0 ? LIMIT : -LIMIT) : card && !says,
        `${t.name} wk ${t.weekly[i].week} (${v.toFixed(1)}): the card reads "${card ? card.text : '(none)'}"`);
    });
  }
  assert(over > 0 && moved > 0,
    `the demo season has ${over} weeks past ±50 moving ${moved} Luck scores, so the checks above prove nothing`);
  assert(/Underlined: counts as ±50 toward the season\./.test($('weeklyKey').textContent),
    `the key under the Luck grid does not say what the mark means: "${$('weeklyKey').textContent}"`);
  // The mark is Luck's alone: a part's own cell is never held back.
  for (const metric of ['luckProj', 'luckOpp', 'luckClose', 'actual']) {
    press(metric);
    assert(!$('weeklyTable').querySelector('td.capped') && !/Underlined/.test($('weeklyKey').textContent),
      `"${metric}" marks a cell as past the single-week limit`);
  }
  press('luck');
  // The three parts are rows of the cell's card, to a tenth, and add up to it.
  const luckCard = hoverCard(press('luck').get(t0.name)[0]);
  const part = (label) => {
    const r = luckCard && luckCard.rows.find((x) => x[0] === label);
    return r ? num(r[r.length - 1]) : NaN;
  };
  const r0 = t0.weekly[0];
  const near = (a, b) => Math.abs(a - b) < 0.051;
  assert(near(part('Opp scoring'), PART.luckOpp(r0)) && near(part('Act−Proj'), PART.luckProj(r0)) &&
    near(part('Close game'), r0.gameLuck ?? 0),
    `Luck cell card is not the three parts: "${luckCard ? luckCard.text : '(none)'}"`);
  const luckLine = luckCard ? luckCard.foot.find((r) => r[0] === 'Luck') : null;
  assert(luckLine && near(num(luckLine[luckLine.length - 1]), PART.luck(r0)),
    `Luck cell card does not end on the week's luck ${PART.luck(r0).toFixed(1)}: "${luckCard ? luckCard.text : ''}"`);
  press('actual');
}

// ------------------------------------------------ no signed zero in the grid
//
// 2026-10-06: under the four luck buttons a value that rounds to zero printed
// "-0" (red) or "+0" (green) beside a plain "0" — the League row under Close
// game read "-0 | +0 | 0 | 0 | -0". The sign is read off the ROUNDED number now
// (`signed` in js/standings-table.js), so every one of them is a plain 0.
{
  const SIGNED_ZERO = /^[-+−]0(\.0)?$/;
  const clean = (el) => el.textContent.replace(/[▲▼\s]/g, '');
  let zeros = 0;
  for (const metric of ['luck', 'luckProj', 'luckOpp', 'luckClose', 'actualDiff']) {
    document.querySelector(`#weeklyMetric button[data-metric="${metric}"]`)
      .dispatchEvent(new window.Event('click', { bubbles: true }));
    const cells = [...$('weeklyTable').querySelectorAll('td')];
    const bad = cells.filter((td) => SIGNED_ZERO.test(clean(td)));
    assert(bad.length === 0,
      `week by week under "${metric}" prints a signed zero: ${bad.slice(0, 4).map(clean).join(' ')}`);
    zeros += cells.filter((td) => clean(td) === '0').length;
    // A zero is neutral in its type as well as its sign.
    const tinted = cells.filter((td) => clean(td) === '0' && td.querySelector('span.pos, span.neg'));
    assert(tinted.length === 0, `a "0" under "${metric}" is still coloured as a gain or a loss`);
  }
  // Not vacuous: the demo season has cells that round to zero.
  assert(zeros > 0, 'the demo grid has no cell that rounds to zero, so the sweep above proves nothing');
  document.querySelector('#weeklyMetric button[data-metric="actual"]')
    .dispatchEvent(new window.Event('click', { bubbles: true }));
}

// ------------------------------- unrounded averages, and one rule for a tie
//
// Worked on a league of the real shape: ten teams, four weeks, scores to the
// hundredth as ESPN gives them (the demo's whole-point scores cannot show a
// rounding fault), and ONE TIED GAME, which the demo season does not have.
{
  const { generateDemoLeague } = await import(pathToFileURL(path.join(REPO, 'js/demo.js')).href);
  const { computeLeagueStats, weekLuckParts, leagueAvgActualOf } =
    await import(pathToFileURL(path.join(REPO, 'js/stats.js')).href);
  const league = generateDemoLeague();
  const cents = (v, k) => Math.round((v + ((k * 37) % 100) / 100) * 100) / 100;
  league.games = league.games.filter((g) => g.week <= 4).map((g, i) => ({
    ...g,
    homeActual: cents(g.homeActual, 4 * i + 1),
    homeProjected: cents(g.homeProjected, 4 * i + 2),
    awayActual: cents(g.awayActual, 4 * i + 3),
    awayProjected: cents(g.awayProjected, 4 * i + 4),
  }));
  const tieGame = league.games.find((g) => g.week === 3);
  tieGame.awayActual = tieGame.homeActual;
  const st = computeLeagueStats(league);
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const tenth = (v) => Math.round(v * 10) / 10;
  const lg = leagueAvgActualOf(st.teams);
  assert(st.teams.length === 10 && st.teams.every((t) => t.weekly.length === 4),
    'the fixture is not ten teams by four weeks');
  const tiedTeams = st.teams.filter((t) => t.weekly.some((r) => r.tied));
  assert(tiedTeams.length === 2 && tiedTeams.every((t) => t.ties === 1),
    `the fixture has ${tiedTeams.length} tied teams, expected the two of one tied game`);

  // ROUNDING ONLY AT THE END. Luck/wk and PTW are averages of the unrounded
  // weekly figures; storing those to a tenth first put them a tenth out.
  let bites = 0;
  for (const t of st.teams) {
    const lucks = t.weekly.map((r) => r.actual - r.projected);
    const want = tenth(avg(lucks));
    if (tenth(avg(lucks.map(tenth))) !== want) bites++;
    assert(t.avgLuck === want,
      `${t.name}: Luck/wk ${t.avgLuck}, by hand ${want} (${avg(lucks).toFixed(4)})`);
    const ptw = avg(t.weekly.map((r) => r.oppActual)) - avg(lucks);
    assert(Math.abs(t.exact.pointsToWin - ptw) < 1e-9,
      `${t.name}: PTW ${t.exact.pointsToWin}, by hand ${ptw}`);
    const margins = t.weekly.map((r) => r.actual - r.oppActual);
    assert(t.weekly.every((r, i) => r.actualDiff === margins[i]),
      `${t.name}: a weekly margin is stored rounded`);
  }
  assert(bites > 0, 'no team in the fixture is moved by rounding first, so the check above proves nothing');

  // ONE RULE FOR A TIE: its close-game luck is 0 and it is a game. So the
  // weekly Luck cells of EVERY team — the two with the tie included — average
  // to the Luck score the standings print, to the tenth and beyond; Close luck
  // is that same average of its own cells; and the cumulative series ends on it.
  for (const t of st.teams) {
    // Each week as it COUNTS: held within ±50 (the single-week limit, Tim
    // 2026-10-06 — checked on its own further down). Three teams here have a
    // week past it: Robert, Tim and Watkins.
    const totals = t.weekly.map((r) => Math.min(Math.max(weekLuckParts(r, lg).total, -50), 50));
    assert(Math.abs(avg(totals) - t.exact.luckScore) < 1e-9 && tenth(avg(totals)) === t.luckScore,
      `${t.name}${t.ties ? ' (tied once)' : ''}: weekly luck averages ${avg(totals).toFixed(3)}, ` +
      `its Luck score is ${t.exact.luckScore.toFixed(3)}`);
    const close = t.weekly.map((r) => r.gameLuck ?? 0);
    assert(t.scoreDiffLuck === tenth(avg(close)),
      `${t.name}: Close luck ${t.scoreDiffLuck}, its four games average ${avg(close).toFixed(3)}`);
    assert(t.cumulativeLuck[t.cumulativeLuck.length - 1].value === t.luckScore,
      `${t.name}: cumulative luck ends on ${t.cumulativeLuck[t.cumulativeLuck.length - 1].value}, ` +
      `not the Luck score ${t.luckScore}`);
  }
  const tieRow = tiedTeams[0].weekly.find((r) => r.tied);
  assert(tieRow.gameLuck === null && weekLuckParts(tieRow, lg).close === null,
    'a tied game still has no close-game figure of its own (the hover says "tie")');
}

// ------------------------------------------------- the single-week limit
//
// Tim, 2026-10-06: "the luck breakdown shows a user had a luck ranting of -90
// one week, that skews the rest of their rating, when I think that a single
// unlucky event like shouldn't be able to affect your entire luck ranking for
// the season" … "lets just round it out to a limit of +- 50". And of the
// close-game formula: "how it is is good for now".
//
// A league of the real shape (ten teams, four weeks, scores to the hundredth)
// with three weeks planted in it, every expectation worked here from the
// scores: a −90 week (hot opponent, 1.5-point loss, under projection), a +70
// week, and a one-point game worth ±49.5 all told, which is inside the limit.
{
  const { computeLeagueStats, gameLuck } = await import(pathToFileURL(path.join(REPO, 'js/stats.js')).href);
  const LIMIT = 50;
  const held = (v) => Math.min(Math.max(v, -LIMIT), LIMIT);
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const tenth = (v) => Math.round(v * 10) / 10;
  const sd = (a) => { const m = avg(a); return Math.sqrt(a.reduce((x, v) => x + (v - m) ** 2, 0) / (a.length - 1)); };
  const PAIRS = {
    1: [[1, 10], [2, 9], [3, 8], [4, 7], [5, 6]],
    2: [[1, 2], [3, 10], [4, 9], [5, 8], [6, 7]],
    3: [[3, 4], [1, 5], [2, 6], [7, 10], [8, 9]],
    4: [[5, 6], [1, 7], [2, 8], [3, 9], [4, 10]],
  };
  // Ordinary weeks: a comfortable margin either way and a projection a few
  // points off, so nothing but the planted weeks comes near the limit.
  const act = (id, w) => 100 + 6 * id + ((id * w * 7) % 5) * 0.13;
  const proj = (id, w) => act(id, w) - (((id + 2 * w) % 5) - 2) * 3.21;
  const build = (planted) => {
    const games = [];
    for (const [w, pairs] of Object.entries(PAIRS)) {
      for (const [h, a] of pairs) {
        const week = Number(w);
        games.push({
          week, homeId: h, awayId: a,
          homeActual: act(h, week), awayActual: act(a, week),
          homeProjected: proj(h, week), awayProjected: proj(a, week),
        });
      }
    }
    const game = (week, h) => games.find((g) => g.week === week && g.homeId === h);
    if (planted) {
      // Week 2, team 1: scores 148 against 149.5 having been projected 171.
      Object.assign(game(2, 1), { homeActual: 148, awayActual: 149.5, homeProjected: 171, awayProjected: 149.5 });
      // Week 3, team 3: wins 90–88.5 having been projected 114.
      Object.assign(game(3, 3), { homeActual: 90, awayActual: 88.5, homeProjected: 114, awayProjected: 110 });
      // Week 4, teams 5 and 6: a one-point game, and projections set (below,
      // once the league average is known) so the week comes to ±49.5 all told.
      Object.assign(game(4, 5), { homeActual: 111, awayActual: 110 });
      const lg = avg(games.flatMap((g) => [g.homeActual, g.awayActual]));
      const g = game(4, 5);
      g.homeProjected = g.homeActual + (lg - g.awayActual) + 0.5;
      g.awayProjected = g.awayActual + (lg - g.homeActual) - 0.5;
    }
    return {
      season: 2026, name: 'Limit', isDemo: false, weeks: 14,
      teams: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `T${i + 1}` })),
      games,
    };
  };
  // A week's luck by hand, against the league average of the weeks given.
  const leagueOf = (st, through) => avg(st.teams.flatMap((t) =>
    t.weekly.filter((r) => r.week <= through).map((r) => r.actual)));
  const rawOf = (r, lg) => (lg - r.oppActual) + (r.actual - r.projected) + (gameLuck(r.actual - r.oppActual) ?? 0);

  const st = computeLeagueStats(build(true));
  const lg = leagueOf(st, 4);
  const team = (id) => st.teams.find((t) => t.id === id);
  const week = (id, w) => rawOf(team(id).weekly.find((r) => r.week === w), lg);
  assert(week(1, 2) < -85 && week(1, 2) > -95, `the planted −90 week reads ${week(1, 2).toFixed(1)}`);
  assert(week(3, 3) > 65 && week(3, 3) < 75, `the planted +70 week reads ${week(3, 3).toFixed(1)}`);
  assert(Math.abs(week(5, 4) - 49.5) < 1e-6 && Math.abs(week(6, 4) + 49.5) < 1e-6,
    `the planted close game reads ${week(5, 4).toFixed(2)} / ${week(6, 4).toFixed(2)}, not ±49.5`);
  // The close-game formula itself is not what was limited: a one-point game
  // is still a full ±50 of close-game luck.
  assert(gameLuck(1) === 50 && gameLuck(-1) === -50 && gameLuck(1.5) === 50 && Math.abs(gameLuck(3) - 43) < 1e-9,
    'the close-game formula has moved');

  let overWeeks = 0;
  for (const t of st.teams) {
    const raw = t.weekly.map((r) => rawOf(r, lg));
    overWeeks += raw.filter((v) => Math.abs(v) > LIMIT).length;
    const want = avg(raw.map(held));
    // THE RULE: the season Luck score is the mean of its weeks, each held
    // within ±50.
    assert(Math.abs(t.exact.luckScore - want) < 1e-9 && t.luckScore === tenth(want),
      `${t.name}: Luck score ${t.exact.luckScore.toFixed(3)}; its weeks ` +
      `(${raw.map((v) => v.toFixed(1)).join(', ')}) held within ±50 average ${want.toFixed(3)}`);
    assert(Math.abs(t.exact.skillPlusLuck - (t.exact.skill + want)) < 1e-9,
      `${t.name}: S+L ${t.exact.skillPlusLuck.toFixed(3)} is not Skill + that Luck score`);
    // Each week carries both figures, so every reader takes the same ones.
    assert(t.weekly.every((r, i) => Math.abs((r.weekLuck ?? NaN) - raw[i]) < 1e-9 &&
        Math.abs((r.weekLuckCounted ?? NaN) - held(raw[i])) < 1e-9),
      `${t.name}: its weekly rows do not carry the real and the counted luck`);
    // The cumulative line: every point is the Luck score as it stood after
    // that week — weeks 1..w, against the league average of weeks 1..w — and
    // the last one is the Luck score.
    t.cumulativeLuck.forEach((pt, i) => {
      const lgThen = leagueOf(st, pt.week);
      const then = avg(t.weekly.slice(0, i + 1).map((r) => held(rawOf(r, lgThen))));
      assert(pt.value === tenth(then),
        `${t.name}: cumulative luck after week ${pt.week} is ${pt.value}, by hand ${then.toFixed(3)}`);
    });
    assert(t.cumulativeLuck[3].value === t.luckScore,
      `${t.name}: cumulative luck ends on ${t.cumulativeLuck[3].value}, not the Luck score ${t.luckScore}`);
    // What the limit does NOT touch.
    const lucks = t.weekly.map((r) => r.actual - r.projected);
    assert(t.avgLuck === tenth(avg(lucks)) &&
        Math.abs(t.exact.pointsToWin - (avg(t.weekly.map((r) => r.oppActual)) - avg(lucks))) < 1e-9 &&
        t.scoreDiffLuck === tenth(avg(t.weekly.map((r) => gameLuck(r.actual - r.oppActual) ?? 0))),
      `${t.name}: Luck/wk, PTW or Close luck moved with the single-week limit`);
  }
  assert(overWeeks === 2, `the fixture has ${overWeeks} weeks past ±50, expected the two planted`);
  const counted = (id, w) => team(id).weekly.find((r) => r.week === w).weekLuckCounted;
  assert(counted(1, 2) === -50, `a −90 week counts ${counted(1, 2)} toward the season, not −50`);
  assert(counted(3, 3) === 50, `a +70 week counts ${counted(3, 3)} toward the season, not +50`);
  assert(Math.abs(counted(5, 4) - 49.5) < 1e-6 && Math.abs(counted(6, 4) + 49.5) < 1e-6,
    `a close game inside the limit counts ${counted(5, 4)} / ${counted(6, 4)}, not its own ±49.5`);
  // One week in four held back 40 points is 10 points of the season rating.
  const unheld = avg(team(1).weekly.map((r) => rawOf(r, lg)));
  assert(Math.abs((team(1).exact.luckScore - unheld) - (-50 - week(1, 2)) / 4) < 1e-9,
    `T1: the limit moved its Luck score by ${(team(1).exact.luckScore - unheld).toFixed(2)}`);
  // The ranks follow the score that is printed.
  const byLuck = [...st.teams].sort((a, b) => b.exact.luckScore - a.exact.luckScore).map((t) => t.id);
  const bySum = [...st.teams].sort((a, b) => b.exact.skillPlusLuck - a.exact.skillPlusLuck).map((t) => t.id);
  assert(byLuck.every((id, i) => team(id).luckStanding === i + 1) && bySum.every((id, i) => team(id).projectedStanding === i + 1),
    'LS / PS are not the order of the limited Luck score and S+L');
  // The ±: one standard error of the average of what the weeks COUNT.
  const terms = st.teams.flatMap((t) => t.weekly.map((r) => held(rawOf(r, lg))));
  const plus = st.teams.flatMap((t) => t.weekly.map((r) => held(rawOf(r, lg)) + r.projected));
  for (const t of st.teams) {
    assert(t.margins.luckScore === tenth(sd(terms) / 2) && t.margins.skillPlusLuck === tenth(sd(plus) / 2),
      `${t.name}: ± ${t.margins.luckScore} / ${t.margins.skillPlusLuck}, by hand ` +
      `${(sd(terms) / 2).toFixed(3)} / ${(sd(plus) / 2).toFixed(3)}`);
  }
  const unheldTerms = st.teams.flatMap((t) => t.weekly.map((r) => rawOf(r, lg)));
  assert(tenth(sd(unheldTerms) / 2) !== tenth(sd(terms) / 2),
    'the fixture cannot tell a ± of the counted weeks from one of the real weeks');

  // NOTHING OVER THE LIMIT, NOTHING MOVES — to the last bit. The same league
  // without the planted weeks: every luck figure is the sheet's own formula,
  // compared with === and not to a tolerance.
  const calm = computeLeagueStats(build(false));
  const calmLg = leagueOf(calm, 4);
  assert(calm.teams.every((t) => t.weekly.every((r) => Math.abs(rawOf(r, calmLg)) < LIMIT)),
    'the calm fixture has a week past ±50');
  const allTerms = calm.teams.flatMap((t) => t.weekly.map((r) =>
    (gameLuck(r.actual - r.oppActual) ?? 0) - (r.oppActual - (r.actual - r.projected))));
  const allPlus = calm.teams.flatMap((t) => t.weekly.map((r) =>
    (gameLuck(r.actual - r.oppActual) ?? 0) - (r.oppActual - (r.actual - r.projected)) + r.projected));
  const lgAll = avg(calm.teams.flatMap((t) => t.weekly.map((r) => r.actual)));
  for (const t of calm.teams) {
    const lucks = t.weekly.map((r) => r.actual - r.projected);
    const ptw = avg(t.weekly.map((r) => r.oppActual)) - avg(lucks);
    const close = avg(t.weekly.map((r) => gameLuck(r.actual - r.oppActual) ?? 0));
    assert(t.exact.luckScore === lgAll - (ptw - close),
      `${t.name}: with no week past the limit the Luck score is ${t.exact.luckScore}, the sheet's formula gives ${lgAll - (ptw - close)}`);
    assert(t.parts.limit === 0 && t.weekly.every((r) => r.weekLuckCounted === r.weekLuck),
      `${t.name}: the limit moved something in a season with no week past it`);
    assert(t.margins.luckScore === tenth(sd(allTerms) / 2) && t.margins.skillPlusLuck === tenth(sd(allPlus) / 2),
      `${t.name}: the ± moved in a season with no week past the limit`);
    let opp = 0; let luck = 0; let cl = 0;
    t.weekly.forEach((r, i) => {
      opp += r.oppActual; luck += r.actual - r.projected; cl += gameLuck(r.actual - r.oppActual) ?? 0;
      const n = i + 1;
      const was = tenth(leagueOf(calm, r.week) - (opp / n - luck / n) + cl / n);
      assert(t.cumulativeLuck[i].value === was,
        `${t.name}: cumulative luck after week ${r.week} is ${t.cumulativeLuck[i].value}, was ${was}`);
    });
  }
}

// ---- the five season cells that open their parts ---------------------------
//
// Tim, 2026-10-05: "If the user hovers over this number however, you can show
// them a preview of each of the three numbers". PTW, Close luck, Luck score,
// Skill and S+L, on the real page with a mouse: the card's rows are read back
// as printed and must add up to the printed cell to the tenth — the average of
// them for Close luck, whose rows are games — with any miss said in a row of
// its own, never hidden. And one preview a cell: no `title` beside it.
{
  const tenths = (s) => {
    const m = String(s).replace(/−/g, '-').match(/[-+]?\d+(\.\d+)?/);
    return m ? Math.round(parseFloat(m[0]) * 10) : NaN;
  };
  const fire = (el, type) => el.dispatchEvent(new document.defaultView.Event(type, { bubbles: true }));
  const cells = [...document.querySelectorAll('#mainTable td[data-explain]')];
  const keys = ['pointsToWin', 'scoreDiffLuck', 'luckScore', 'skill', 'skillPlusLuck'];
  assert(cells.length === 50 && keys.every((k) => cells.filter((c) => c.dataset.explain === k).length === 10),
    `expected the five explained cells on each of ten rows, found ${cells.length}`);
  assert(cells.every((c) => !c.hasAttribute('title') && !c.querySelector('[title]')),
    'a cell that opens its parts also carries a title: two previews on one number');
  assert(cells.every((c) => c.getAttribute('tabindex') === '0'), 'an explained cell cannot be reached by keyboard');
  let rounded = 0;
  const limitRows = [];
  for (const c of cells) {
    fire(c, 'mouseover');
    const pop = $('statCard');
    const what = `${c.parentElement.children[0].textContent.trim()} ${c.dataset.explain}`;
    if (!pop || pop.hasAttribute('hidden')) { assert(false, `${what}: no card opened`); continue; }
    const rows = [...pop.querySelectorAll('tbody tr')].map((r) => [r.children[0].textContent, r.children[1].textContent]);
    const foot = pop.querySelector('tfoot tr');
    const parts = rows.filter((r) => r[0] !== 'Rounding');
    const fix = rows.filter((r) => r[0] === 'Rounding');
    rounded += fix.length;
    // The single-week limit is a row of the Luck score alone, and only where
    // it prints as something.
    const lim = rows.filter((r) => r[0] === 'Single-week limit');
    if (lim.length) limitRows.push([c.parentElement.children[0].textContent.trim(), c.dataset.explain, tenths(lim[0][1])]);
    assert(lim.length <= 1 && lim.every((r) => tenths(r[1]) !== 0 && /^[-+−]/.test(r[1].trim())),
      `${what}: the Single-week limit row reads ${JSON.stringify(lim)}`);
    const sum = parts.reduce((a, r) => a + tenths(r[1]), 0);
    const mean = c.dataset.explain === 'scoreDiffLuck';
    const total = (mean ? Math.round(sum / parts.length) : sum) + fix.reduce((a, r) => a + tenths(r[1]), 0);
    assert(parts.length >= 2 && total === tenths(c.textContent) && tenths(foot.children[1].textContent) === tenths(c.textContent),
      `${what}: the cell prints ${c.textContent.trim()}, its rows ${JSON.stringify(rows)} come to ${total / 10} ` +
      `and the last line reads ${foot.textContent}`);
    assert(fix.length <= 1 && fix.every((r) => Math.abs(tenths(r[1])) === 1),
      `${what}: a Rounding row is one tenth, once: ${JSON.stringify(fix)}`);
    assert(!/[.!?]\s|NaN|undefined/.test(pop.textContent), `${what}: the card is labels and numbers: ${pop.textContent}`);
    // The card is the site-wide one (js/pop.js): a hover card cannot be clicked,
    // so it carries no button; the sheet a finger gets, with its Close, is
    // pop-check.mjs's to prove.
    assert((pop.getAttribute('class') || '').split(/\s+/).includes('statcard') && !pop.querySelector('button, a'),
      `${what}: the hover card is not the shared stat card, or carries a control nobody can press`);
    assert(!c.hasAttribute('title'), `${what}: opening the card left a title on the cell`);
    fire(c, 'mouseout');
    assert(pop.hasAttribute('hidden'), `${what}: moving off the cell left the card open`);
  }
  // Which Luck scores carry the row, and how much, worked from the demo season:
  // the mean over a team's weeks of (the week held within ±50) − (the week).
  {
    const { generateDemoLeague } = await import(pathToFileURL(path.join(REPO, 'js/demo.js')).href);
    const { computeLeagueStats } = await import(pathToFileURL(path.join(REPO, 'js/stats.js')).href);
    const st = computeLeagueStats(generateDemoLeague());
    const all = st.teams.flatMap((t) => t.weekly.map((r) => r.actual));
    const lg = all.reduce((a, b) => a + b, 0) / all.length;
    const want = st.teams.map((t) => {
      const raw = t.weekly.map((r) => (lg - r.oppActual) + (r.actual - r.projected) + (r.gameLuck ?? 0));
      const off = raw.reduce((a, v) => a + Math.min(Math.max(v, -50), 50) - v, 0) / raw.length;
      return [t.name, 'luckScore', Math.round(off * 10)];
    }).filter((r) => r[2] !== 0);
    const key = (rows) => JSON.stringify([...rows].sort((a, b) => a[0].localeCompare(b[0])));
    assert(want.length > 0, 'no demo Luck score is moved a tenth by the single-week limit: nothing to show');
    assert(key(limitRows) === key(want),
      `the Single-week limit rows are ${key(limitRows)}, worked from the season ${key(want)}`);
  }
  // The same element as the schedule card, so only one can ever be open.
  assert(document.querySelectorAll('.statcard').length === 1 && !$('oppPop'),
    'the two previews are separate elements, or the page still builds its own card');
  // Luck score's rows are figures the page already prints: the glance row's
  // league average, and that team's own Opp Avg, Luck/wk and Close luck cells.
  const first = mainRows[0];
  fire(first[12], 'mouseover');
  const got = [...$('statCard').querySelectorAll('tbody tr')].map((r) => tenths(r.children[1].textContent));
  assert(got[1] === -tenths(first[5].textContent) && got[2] === tenths(first[9].textContent) &&
    got[3] === tenths(first[11].textContent),
    `Luck score rows ${JSON.stringify(got)} are not the row's own Opp Avg, Luck/wk and Close luck cells`);
  fire(first[12], 'mouseout');
}

// ------------------------------------------- a preview on every number
//
// Tim, 2026-10-08: "If the user is curious about a number … they should be able
// to hover over it and show a preview", and of the week-by-week grid's old
// titles: "a bad preview is … SD and info we don't want or need". Each card is
// opened with a mouse on the real page and its figures are worked out here from
// the demo season, not read back off the page.
{
  const { generateDemoLeague } = await import(pathToFileURL(path.join(REPO, 'js/demo.js')).href);
  const { computeLeagueStats } = await import(pathToFileURL(path.join(REPO, 'js/stats.js')).href);
  const st = computeLeagueStats(generateDemoLeague());
  const nameOf = (id) => st.teams.find((t) => t.id === id).name;
  const near = (a, b) => Math.abs(a - b) < 0.051;
  const last = (r) => (r ? r[r.length - 1] : '');
  const row = (card, label) => (card ? [...card.rows, ...card.foot].find((r) => r.some((c) => c === label)) : null);
  const goes = (el) => {
    window.location.href = 'about:blank';
    fireOn(el, 'click');
    return window.location.href;
  };
  const seen = [];
  const see = (what, card) => {
    assert(card, `${what}: no card opened`);
    if (!card) return false;
    seen.push(card.text);
    assert(!JARGON.test(card.text), `${what}: the card talks like a statistician: "${card.text}"`);
    assert(!/NaN|undefined|null/.test(card.text), `${what}: the card prints a non-number: "${card.text}"`);
    assert(card.links === 0, `${what}: a hover card carries a control nobody can press`);
    return true;
  };

  // ONE PREVIEW A NUMBER: nothing in the two tables or the tiles keeps a title.
  for (const sel of ['#weeklyTable td', '#mainTable tbody td', '#glance .stat', '#glance .stat *', '#accuracyTable td']) {
    const left = [...document.querySelectorAll(sel)].filter((el) => el.hasAttribute('title'));
    assert(left.length === 0, `${left.length} of "${sel}" still carry a title: "${left[0] && left[0].getAttribute('title')}"`);
  }

  // ---- week by week: the cell Tim named ----
  const t0 = st.teams[0];
  const r0 = t0.weekly[0];
  const gridRow = [...$('weeklyTable').querySelectorAll('tbody tr')]
    .find((tr) => tr.children[0].textContent.trim() === t0.name);
  const wkCell = gridRow.children[1];
  assert($('weeklyTable').querySelectorAll('tbody td[data-wk][data-team]').length === st.teams.reduce((n, t) => n + t.weekly.length, 0),
    'not every played week on the grid opens a card');
  const wk = hoverCard(wkCell);
  if (see('week cell', wk)) {
    assert(wk.title.includes(t0.name) && wk.title.includes(`Week ${r0.week}`), `week cell card is headed "${wk.title}"`);
    const vs = wk.rows.find((r) => r[0].startsWith('vs '));
    assert(vs && vs[0] === `vs ${nameOf(r0.oppId)}` && last(vs).startsWith(r0.won ? 'Won' : r0.tied ? 'Tied' : 'Lost') &&
      last(vs).includes(r0.actual.toFixed(1)) && last(vs).includes(r0.oppActual.toFixed(1)),
      `week cell card does not name the opponent and the result: ${JSON.stringify(vs)}`);
    assert(near(cardNum(last(row(wk, 'Proj'))), r0.projected) && near(cardNum(last(row(wk, 'Scored'))), r0.actual) &&
      near(cardNum(last(row(wk, 'Difference'))), r0.actual - r0.projected),
      `week cell card's Proj / Scored / Difference are not the week's: "${wk.text}"`);
    const that = st.teams.map((t) => t.weekly.find((x) => x.week === r0.week)).filter(Boolean).map((x) => x.actual);
    const mean = that.reduce((a, b) => a + b, 0) / that.length;
    const rank = that.filter((v) => v > r0.actual).length + 1;
    assert(near(cardNum(last(row(wk, 'League that week'))), mean), `week cell card's league figure is not ${mean.toFixed(1)}: "${wk.text}"`);
    assert(new RegExp(`^${rank}(st|nd|rd|th) of ${that.length}$`).test(last(row(wk, 'Rank that week'))),
      `week cell card's rank is not ${rank} of ${that.length}: ${JSON.stringify(row(wk, 'Rank that week'))}`);
  }
  assert(goes(wkCell) === `analysis.html?team=${t0.id}&week=${r0.week}#rosterDetail`,
    `a click on a week cell went to "${window.location.href}"`);
  fireOn(wkCell, 'mouseout');
  assert($('statCard').hasAttribute('hidden'), 'moving off a week cell left its card open');

  // The trailing Avg: the weeks it is the average of.
  const avgCard = hoverCard(gridRow.children[gridRow.children.length - 1]);
  if (see('grid Avg', avgCard)) {
    assert(avgCard.rows.length === t0.weekly.length && near(cardNum(last(row(avgCard, 'Average'))), t0.avgActual),
      `grid Avg card is not the ${t0.weekly.length} weeks and their average: "${avgCard.text}"`);
  }
  // The League row is the week itself and links. The week heading only sorts: no card
  // (Tim, 2026-10-18: "Remove the previews when hovering over the weekly number").
  const foot = $('weeklyTable').querySelector('tfoot tr');
  const lg = hoverCard(foot.children[1]);
  if (see('League row', lg)) {
    assert(lg.title.includes(`Week ${st.weekNumbers[0]}`) && lg.rows.length === st.teams.length / 2,
      `League row card is not week ${st.weekNumbers[0]}'s ${st.teams.length / 2} games: "${lg.text}"`);
  }
  assert(goes(foot.children[1]) === `schedule.html?week=${st.weekNumbers[0]}`, `a click on the League row went to "${window.location.href}"`);
  const head = $('weeklyHead').children[1];
  assert(!hoverCard(head), 'a week heading opened a card');
  assert(goes(head) === 'about:blank', `a click on a week heading left the page (it sorts): "${window.location.href}"`);
  assert(!head.hasAttribute('title'), 'the week heading has a card and a title');

  // ---- standings: every cell opens one thing ----
  const body = [...$('mainTable').querySelectorAll('tbody tr')];
  assert(body.every((tr) => [...tr.children].every((td) => td.hasAttribute('data-cell') !== td.hasAttribute('data-explain'))),
    'a standings cell opens nothing, or two things');
  const mine = body.find((tr) => tr.children[0].textContent.trim() === t0.name);
  const avg = hoverCard(mine.children[C.avg]);
  if (see('standings Avg', avg)) {
    assert(avg.rows.length === t0.weekly.length && near(cardNum(avg.rows[0][avg.rows[0].length - 1]), r0.actual),
      `standings Avg card is not the weeks behind it: "${avg.text}"`);
    assert(near(cardNum(last(row(avg, 'Avg'))), t0.avgActual) && near(cardNum(last(row(avg, 'League avg'))), st.leagueAvgActual) &&
      /of 10$/.test(last(row(avg, 'Rank'))),
      `standings Avg card does not end on the average, the league's and the rank: ${JSON.stringify(avg.foot)}`);
  }
  const rec = hoverCard(mine.children[C.record]);
  if (see('standings W–L', rec)) {
    const won = rec.rows.filter((r) => last(r).startsWith('Won')).length;
    const lost = rec.rows.filter((r) => last(r).startsWith('Lost')).length;
    assert(won === t0.wins && lost === t0.losses && rec.rows.length === t0.weekly.length,
      `W–L card counts ${won}–${lost} for a ${t0.wins}–${t0.losses} team: "${rec.text}"`);
  }
  for (const [label, idx] of [['Total', C.total], ['Spread', C.spread], ['LS', 15], ['AS', 17], ['Opp proj', 8]]) {
    see(`standings ${label}`, hoverCard(mine.children[idx]));
  }
  const total = hoverCard(mine.children[C.total]);
  assert(total && near(cardNum(last(row(total, 'Total'))), t0.totalActual), `Total card does not add up to ${t0.totalActual.toFixed(1)}`);
  const nameCard = hoverCard(mine.children[0]);
  see('team name', nameCard);
  assert(goes(mine.children[0]) === `analysis.html?team=${t0.id}#rosterDetail`, `a click on a team name went to "${window.location.href}"`);
  see('grid team name', hoverCard(gridRow.children[0]));

  // ---- the tiles: who and when ----
  const tile = (label) => [...document.querySelectorAll('#glance .stat')]
    .find((el) => el.querySelector('.k').textContent.trim() === label);
  const all = st.teams.flatMap((t) => t.weekly.map((r) => ({ t, r })));
  const top = all.reduce((a, b) => (b.r.actual > a.r.actual ? b : a));
  const hi = hoverCard(tile('Highest week'));
  if (see('Highest week', hi)) {
    assert(hi.rows[0].includes(top.t.name) && hi.rows[0].includes(String(top.r.week)) && near(cardNum(last(hi.rows[0])), top.r.actual),
      `Highest week card does not say ${top.t.name}, week ${top.r.week}, ${top.r.actual.toFixed(1)}: ${JSON.stringify(hi.rows[0])}`);
  }
  assert(goes(tile('Highest week')) === `analysis.html?team=${top.t.id}&week=${top.r.week}#rosterDetail`,
    `a click on Highest week went to "${window.location.href}"`);
  for (const label of ['League avg', 'Avg projected', 'Lowest week', 'Best record', 'Projection accuracy']) {
    see(`tile ${label}`, hoverCard(tile(label)));
  }
  const la = hoverCard(tile('League avg'));
  assert(la && la.rows.length === st.weekNumbers.length, 'League avg tile card is not one row a week');
  for (const label of ['Teams', 'Weeks']) {
    assert(!hoverCard(tile(label)), `the ${label} tile is a count of rows on the page and opens a card anyway`);
  }

  // ---- projection accuracy: the games counted ----
  const accRow = $('accuracyTable').querySelector('tbody tr');
  const acc = hoverCard(accRow.children[1]);
  if (see('accuracy row', acc)) {
    const pairs = acc.rows.map((r) => last(r).match(/^(\d+) of (\d+)$/)).filter(Boolean);
    const right = pairs.reduce((a, m) => a + Number(m[1]), 0);
    const games = pairs.reduce((a, m) => a + Number(m[2]), 0);
    assert(pairs.length === acc.rows.length && games === Number(accRow.children[1].textContent) && right === Number(accRow.children[2].textContent),
      `accuracy card's weeks come to ${right} of ${games}; the row prints ${accRow.children[2].textContent} of ${accRow.children[1].textContent}`);
  }

  // ---- the two numbers over each scatter: one plain line ----
  const fitTiles = [...document.querySelectorAll('.fit-stats .stat')];
  assert(fitTiles.length === 4, `expected four fit tiles, found ${fitTiles.length}`);
  for (const el of fitTiles) {
    const c = hoverCard(el);
    if (see(`fit tile ${el.textContent.trim()}`, c)) {
      assert(c.rows.length === 0 && c.text.trim().split(/\s+/).length <= 30, `fit tile card is not one plain line: "${c.text}"`);
    }
  }

  // ---- score distribution: the scores in the bucket ----
  const bar = [...$('chartDist').querySelectorAll('.ff-hit')]
    .map((el) => ({ el, n: st.distribution10.counts[Number(el.getAttribute('data-i'))], bin: st.distribution10.bins[Number(el.getAttribute('data-i'))] }))
    .filter((b) => b.n > 0 && b.n <= 10)[0];
  const dist = hoverCard(bar.el);
  if (see('distribution bar', dist)) {
    const lo = parseInt(bar.bin, 10);
    const vals = dist.rows.map((r) => cardNum(last(r)));
    assert(dist.rows.length === bar.n && vals.every((v) => v >= lo && v < lo + 10),
      `the ${bar.bin} bar counts ${bar.n}; its card lists ${JSON.stringify(dist.rows)}`);
  }
  assert($('chartDist').getAttribute('data-ff-tip') === 'off', 'the distribution chart still draws its own tooltip under the card');

  assert(new Set(seen).size >= 20, `only ${new Set(seen).size} different cards opened`);
  hoverCard(null);
}

// ARRIVING FROM ANOTHER PAGE (2026-10-08): `stats.html?team=3` marks that
// team's row and no other, and does not become the saved "My team".
{
  const linked = [...document.querySelectorAll('#mainTable tbody tr.linked')];
  const teamOf = (tr) => tr.querySelector('[data-team]')?.getAttribute('data-team');
  assert(linked.length === 1 && teamOf(linked[0]) === '3',
    `?team=3 marked ${linked.length} row(s): ${linked.map(teamOf).join(',')}`);
  assert(linked.every((tr) => !(tr.getAttribute('class') || '').split(/\s+/).includes('me')),
    'the linked row was drawn as My team');
  const saved = globalThis.localStorage.getItem('ff.prefs') || '';
  assert(!/highlight"\s*:\s*"?3/.test(saved), `the link was saved as the My team choice: ${saved}`);
}

// The tallest Weeks bar's card says the glance row's "Highest week", and a
// Where-wins bar opens the same card as its table cell.
{
  const high = [...document.querySelectorAll('#glance .stat')].find((el) => /Highest week/.test(el.textContent));
  const want = parseFloat(high.querySelector('.v').textContent);
  // (Bars are drawn to the tenth of a pixel: a 201.6 and a 201.7 week are both full height.)
  const top = [...document.querySelectorAll('#formGraph rect.mv-strip-bar')].filter((b) => +b.getAttribute('y') < 0.05);
  const scored = top.map((b) => hoverCard(b)).map((c) => c && c.rows.find((r) => r[0] === 'Scored')).map((r) => r && cardNum(r[1]));
  assert(globalThis.__ffTallest && scored.includes(want), `the full-height bars' cards say ${scored}, Highest week ${want}`);
  const bar = document.querySelector('#winGraph [data-win="lineup"][data-team]');
  const cell = document.querySelector(`#winTable td[data-win="lineup"][data-team="${bar.getAttribute('data-team')}"]`);
  const a = hoverCard(bar);
  const b = hoverCard(cell);
  assert(a && b && a.text === b.text, `bar card "${a && a.text}" ≠ cell card "${b && b.text}"`);
  hoverCard(null);
}

if (problems.length) {
  console.log('FAIL stats panel order');
  for (const p of problems) console.log(`  - ${p}`);
  console.log(`\n${problems.length} check(s) failed`);
  process.exit(1);
}
console.log('Panel order is Tim’s: ' + titles.join(' → '));
console.log(`\nAll ${checks} assertions passed`);
process.exit(0);
