// The Stats page's two "Projected vs actual" graphs, on the real page.
//
// Tim, 2026-10-04: "The players graph should be all players proj every single
// week of this season, and their actual score. The Team graph should be all
// user's starting lineup proj ever week of the season ... If the user then
// clicks on that preview bring them straight to the section and box that
// correlates with that performance."
//
//   node stats-fit.mjs
//
// Two layers:
//   1. the pure point builders in js/stats.js, on hand-made fixtures — which
//      weeks and which men become a dot, and which do not;
//   2. the REAL stats.html booted on the demo season (10 teams, 13 weeks, 16-man
//      rosters, no network): the dot counts against an independent count, the
//      fitted line's numbers against an independent fit, and the links a tapped
//      dot's preview carries — the two URLs the Analysis and Players pages
//      answer to.

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO } from './repo.mjs';

const mod = (p) => import(pathToFileURL(path.join(REPO, p)).href);

let pass = 0, fail = 0;
const ok = (c, msg, extra = '') => {
  if (c) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const eq = (a, b, msg) => {
  if (Object.is(a, b)) pass++;
  else { fail++; console.log(`FAIL ${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }
};

// ================================================================ the builders
const { teamFitPoints, playerFitPoints, computeLeagueStats } = await mod('js/stats.js');
{
  const stats = {
    teams: [
      { id: 4, name: 'Tim', weekly: [
        { week: 1, projected: 110.2, actual: 131.5 },
        { week: 2, projected: 0, actual: 99.1 },        // ESPN returned no projection
        { week: 3, projected: 104.4, actual: 88 },
      ] },
      { id: 9, name: 'Other', weekly: [
        { week: 1, projected: 98.6, actual: 101.3 },
        { week: 3, projected: null, actual: 90 },
      ] },
    ],
  };
  const pts = teamFitPoints(stats);
  eq(pts.length, 3, 'a team-week with a projection and a score is one dot; one without is none');
  eq(JSON.stringify(pts[0]), JSON.stringify({ teamId: 4, name: 'Tim', week: 1, x: 110.2, y: 131.5 }),
    'x is the projection, y the score, and it knows its team and week');
  ok(!pts.some((p) => p.week === 2), 'a week stored with projection 0 is not plotted on the axis');
  eq(teamFitPoints(null).length, 0, 'no stats, no dots');
}
{
  const man = (playerId, projected, actual, started = true) => ({
    playerId, name: `P${playerId}`, position: 'RB', proTeam: 'KC', started, projected, actual,
  });
  const weekTeams = new Map([
    [1, [
      { id: 4, players: [man(1, 12.3, 15.1), man(2, 8, 0), man(3, 0, 0), man(4, null, 6), man(5, 7, null),
        man(6, 4.4, 9.9, false)] },
      { id: 9, players: [man(7, 0, 3.2), man(8, 20.5, -1)] },
    ]],
    [2, [{ id: 4, players: [man(1, 13, 2)] }]],
    [3, [{ id: 4, players: [man(1, 14, 22)] }]],   // not a finished week below
  ]);
  const pts = playerFitPoints(weekTeams, [1, 2]);
  const ids = pts.map((p) => `${p.week}:${p.playerId}`).join(' ');
  eq(ids, '1:1 1:2 1:6 1:7 1:8 2:1', 'who becomes a dot');
  ok(pts.some((p) => p.playerId === 6), 'a BENCH player is a dot too (every rostered man, not just starters)');
  ok(pts.some((p) => p.playerId === 2 && p.y === 0), 'projected 8, scored 0 is a real miss and stays');
  ok(pts.some((p) => p.playerId === 7 && p.x === 0), 'projected 0 but scored is a real miss and stays');
  ok(pts.some((p) => p.playerId === 8 && p.y === -1), 'a negative score is a score');
  ok(!pts.some((p) => p.playerId === 3), 'projected 0 and scored 0 (bye, out) is left off');
  ok(!pts.some((p) => p.playerId === 4), 'no projection (null) is no dot');
  ok(!pts.some((p) => p.playerId === 5), 'no score (null) is no dot');
  ok(!pts.some((p) => p.week === 3), 'a week not in the finished list is not plotted');
  const one = pts[0];
  eq(JSON.stringify(one), JSON.stringify({
    playerId: 1, name: 'P1', position: 'RB', proTeam: 'KC', teamId: 4, week: 1, x: 12.3, y: 15.1,
  }), 'and a dot carries what the preview and the link need');
  // The cloud copy rebuilds `players`; an older shape has only the two views.
  const split = new Map([[1, [{ id: 4, starters: [man(1, 5, 6)], bench: [man(2, 3, 4, false)] }]]]);
  eq(playerFitPoints(split, [1]).length, 2, 'a team with only starters + bench is read the same');
  eq(playerFitPoints(null, [1]).length, 0, 'no rosters, no dots');
}

// ================================================================ the page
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
if (!window.location) window.location = { origin: 'null', href: 'about:blank' };
if (!window.postMessage) window.postMessage = () => {};

const errors = [];
const origError = console.error;
console.error = (...a) => { errors.push(a.join(' ')); };
await mod('js/stats-page.js');
await mod('js/connection.js');
await new Promise((r) => setTimeout(r, 300));
console.error = origError;

eq(errors.length, 0, `the page boots without a console error${errors[0] ? ` (${errors[0]})` : ''}`);
eq(fetchCalls.length, 0, 'and the demo makes no request for either graph');

const $ = (id) => document.getElementById(id);
const all = (root, sel) => (root ? Array.from(root.querySelectorAll(sel)) : []);
const dots = (id) => all($(id), 'circle.ff-dot');
const num = (el, attr) => Number(el.getAttribute(attr));
const tap = (svg, dot) => {
  const e = new window.Event('pointerdown', { bubbles: true });
  Object.assign(e, { pointerType: 'touch', clientX: num(dot, 'cx'), clientY: num(dot, 'cy') });
  svg.dispatchEvent(e);
};

// --- an independent count of what should be there ---------------------------
const { generateDemoLeague } = await mod('js/demo.js');
const { generateDemoSchedule, generateDemoWeekRosters } = await mod('js/demo-rosters.js');
const { leastSquares, offPerfect, SERIES_COLORS } = await mod('js/charts.js');
const league = generateDemoLeague();
const stats = computeLeagueStats(league);
const weeks = stats.weekNumbers;
eq(weeks.length, 13, 'the demo season is 13 finished weeks');
eq(stats.teams.length, 10, 'of 10 teams');

const teamPairs = [];
for (const g of league.games) {
  teamPairs.push({ id: g.homeId, week: g.week, x: g.homeProjected, y: g.homeActual });
  teamPairs.push({ id: g.awayId, week: g.week, x: g.awayProjected, y: g.awayActual });
}
const playerPairs = [];
let benchPairs = 0;
for (const w of weeks) {
  for (const t of generateDemoWeekRosters(w).teams) {
    for (const p of t.players) {
      if (typeof p.projected !== 'number' || typeof p.actual !== 'number') continue;
      if (p.projected === 0 && p.actual === 0) continue;
      playerPairs.push({ id: p.playerId, week: w, x: p.projected, y: p.actual, name: p.name });
      if (!p.started) benchPairs++;
    }
  }
}

// --- teams ------------------------------------------------------------------
{
  const host = $('chartFitTeams');
  ok(host, 'the teams graph has its container');
  const svg = host && host.querySelector('svg');
  eq(teamPairs.length, 130, 'ten teams by thirteen weeks is 130 team-weeks');
  eq(dots('chartFitTeams').length, 130, 'and the teams graph draws one dot for each');
  eq(all(host, 'line.ff-perfect').length, 1, 'with the dotted perfect line');
  eq(all(host, 'line.ff-fit').length, 1, 'and the fitted one');

  const fit = leastSquares(teamPairs);
  const note = ($('fitTeamsNote') || {}).textContent || '';
  ok(note.includes('130 dots'), 'the note states how many dots the line is fitted to (rule 7)', note.slice(0, 200));
  ok(note.includes(fit.slope.toFixed(2)), `and the slope an independent fit gives (${fit.slope.toFixed(2)})`, note);
  ok(note.includes(`r = ${fit.r.toFixed(2)}`), `and r (${fit.r.toFixed(2)})`, note);
  ok($('fitTeamsNote').closest('details') && !$('fitTeamsNote').closest('details').hasAttribute('open'),
    'all of it behind the toggle, closed');

  // Tap a dot: the preview is a link to that team's roster in that week.
  if (svg && dots('chartFitTeams').length) {
    const d = dots('chartFitTeams')[37];
    tap(svg, d);
    const tip = host.querySelector('.ff-scatter-tip');
    ok(tip && !tip.hasAttribute('hidden'), 'a tapped team dot opens its preview');
    const href = (tip && tip.getAttribute('href')) || '';
    const m = /^analysis\.html\?team=(\d+)&week=(\d+)#rosterDetail$/.exec(href);
    ok(m, 'which links to analysis.html?team=<id>&week=<n>#rosterDetail', href);
    if (m) {
      const row = teamPairs.find((p) => p.id === Number(m[1]) && p.week === Number(m[2]));
      const team = stats.teams.find((t) => t.id === Number(m[1]));
      ok(row, 'for a team-week that exists');
      const text = tip.textContent.replace(/\s+/g, ' ');
      ok(text.includes(team.name), 'the preview names that team', text);
      ok(text.includes(`Week ${m[2]}`), 'and that week', text);
      ok(row && text.includes(`Proj ${row.x.toFixed(1)} · Actual ${row.y.toFixed(1)}`),
        'and that week\'s own projection and score', text);
    }
  }
}

// --- players ----------------------------------------------------------------
{
  const host = $('chartFitPlayers');
  ok(host, 'the players graph has its container');
  const svg = host && host.querySelector('svg');
  ok(playerPairs.length > 1500, 'the demo season holds a real season\'s worth of player-weeks',
    String(playerPairs.length));
  ok(benchPairs > 300, 'bench players among them', String(benchPairs));
  eq(dots('chartFitPlayers').length, playerPairs.length,
    'and the players graph draws one dot for each — starters and bench, finished weeks only');
  eq(all(host, 'line.ff-perfect').length, 1, 'with the dotted perfect line');
  eq(all(host, 'line.ff-fit').length, 1, 'and the fitted one');

  const fit = leastSquares(playerPairs);
  const note = ($('fitPlayersNote') || {}).textContent || '';
  ok(note.includes(`${playerPairs.length.toLocaleString('en-US')} dots`),
    'the note states how many dots', note.slice(0, 200));
  ok(note.includes(fit.slope.toFixed(2)), `and the slope an independent fit gives (${fit.slope.toFixed(2)})`, note);
  ok(note.includes(`r = ${fit.r.toFixed(2)}`), `and r (${fit.r.toFixed(2)})`, note);
  ok(/bench/i.test(note), 'and says bench players are counted');

  if (svg && dots('chartFitPlayers').length) {
    const d = dots('chartFitPlayers')[411];
    tap(svg, d);
    const tip = host.querySelector('.ff-scatter-tip');
    // Since 2026-10-08 a player's dot opens the PLAYER CARD; the small preview stays shut and still holds the link.
    ok(tip && tip.hasAttribute('hidden') && $('tipCard') && !$('tipCard').hasAttribute('hidden'), 'a tapped player dot opens its preview');
    const href = (tip && tip.getAttribute('href')) || '';
    const m = /^waivers\.html\?player=(\d+)&week=(\d+)$/.exec(href);
    ok(m, 'which links to waivers.html?player=<id>&week=<n>', href);
    if (m) {
      const row = playerPairs.find((p) => p.id === Number(m[1]) && p.week === Number(m[2]));
      ok(row, 'for a player-week that exists');
      const text = tip.textContent.replace(/\s+/g, ' ');
      ok(row && text.includes(row.name), 'the preview names that player', text);
      ok(text.includes(`Week ${m[2]}`), 'and that week', text);
      ok(row && text.includes(`Proj ${row.x.toFixed(1)} · Actual ${row.y.toFixed(1)}`),
        'and his own projection and score that week', text);
    }
  }
}

// --- "Colour by", the chips, and the two numbers on the graph ---------------
// Tim, 2026-10-04: "sorted by a variety of metricts. For example Position, User
// (team), week ... highlight these specific moments ... or just colorized" and
// "show on each of those graphs how closely the true line is to the dotted
// line, as well as how closely the true line is to the dots (R^2 ...)".
const press = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true }));
const chips = (id) => all($(id), '.ff-scatter-legend button[data-group]');
const setSel = (id, v) => {
  const el = $(id);
  for (const o of el.querySelectorAll('option')) { if (o.value === v) o.setAttribute('selected', ''); else o.removeAttribute('selected'); }
  el.value = v;
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
};
const optText = (id) => all($(id), 'option').map((o) => o.textContent.trim()).join('|');
const onScreen = (el) => {
  for (let n = el; n; n = n.parentElement) {
    if (n.hasAttribute('hidden')) return false;
    if (n.tagName === 'DETAILS') return false;
  }
  return true;
};
const prefsNow = () => JSON.parse(localStorage.getItem('ff.prefs') || '{}');
const stat = (id) => (($(id) || {}).textContent || '').trim();
const r2Of = (pairs) => leastSquares(pairs).r2.toFixed(2);
// Off perfect = |slope − 1| (Tim, 2026-11-10), to two places.
const gapOf = (pairs) => Math.abs(leastSquares(pairs).slope - 1).toFixed(2);
const positionOf = new Map();
const ownerOf = new Map();
for (const w of weeks) {
  for (const t of generateDemoWeekRosters(w).teams) {
    for (const p of t.players) { positionOf.set(p.playerId, p.position); ownerOf.set(`${w}:${p.playerId}`, t.id); }
  }
}

{
  // The numbers, before anything is grouped: every dot's.
  for (const id of ['fitTeamsR2', 'fitTeamsGap', 'fitPlayersR2', 'fitPlayersGap']) {
    ok($(id) && onScreen($(id)), `${id} is on the face of the panel, not behind the toggle`);
  }
  eq(stat('fitTeamsR2'), r2Of(teamPairs), 'teams: R² is the square of an independent fit\'s r');
  eq(stat('fitTeamsGap'), gapOf(teamPairs), 'teams: Off perfect is the independent mean gap to y = x');
  eq(stat('fitPlayersR2'), r2Of(playerPairs), 'players: R², independently');
  eq(stat('fitPlayersGap'), gapOf(playerPairs), 'players: Off perfect, independently');
  ok(!/NaN|undefined|null/.test(['fitTeamsR2', 'fitTeamsGap', 'fitPlayersR2', 'fitPlayersGap'].map(stat).join(' ')),
    'and none of them reads NaN');
  for (const id of ['fitTeamsNote', 'fitPlayersNote']) {
    const note = $(id).textContent;
    ok(/R²/.test(note) && /Off perfect/.test(note), `${id} says what the two numbers are (rule 7)`);
    ok(/0 = the lines are parallel/.test(note), `${id} says what 0 off perfect means`);
    ok(/slope is from 1/.test(note) && !/in points/.test(note), `${id} says Off perfect is the slope's distance from 1`);
  }

  // The control: None by default, and None is the graph as it was.
  eq(optText('fitPlayersBy'), 'None|Position|Team|Week|TDs|TD share|vs proj|Lineup|Result',
    'players can be coloured by position, team, week, touchdowns ...');
  eq(optText('fitTeamsBy'), 'None|Team|Week|Result|Luck|vs proj|Close',
    'teams by team or week');
  eq($('fitPlayersBy').value, 'none', 'None is the default');
  eq(chips('chartFitPlayers').length, 0, 'and None shows no legend');
  ok(dots('chartFitPlayers').every((d) => !d.hasAttribute('fill')), 'and colours no dot');
  eq(chips('chartFitTeams').length, 0, 'the same on the teams graph');
}
{
  // ---- players by position ----
  setSel('fitPlayersBy', 'position');
  eq($('fitPlayersBy').value, 'position', 'the chosen option is marked');
  ok(!!document.querySelector('label[for="fitPlayersBy"]'), 'and the select has a label for a screen reader');
  eq(prefsNow()['stats.fitPlayersBy'], 'position', 'the grouping is remembered');
  const ch = chips('chartFitPlayers');
  eq(ch.map((b) => b.textContent.trim()).join('|'), 'QB|RB|WR|TE|K|D/ST', 'a chip per position, in lineup order');
  const colour = Object.fromEntries(ch.map((b) => [b.getAttribute('data-group'),
    /background:\s*([^;]+)/.exec(b.querySelector('.ff-chip-sw').getAttribute('style'))[1].trim()]));
  eq(colour.QB, SERIES_COLORS[6], 'QB is green (Tim\'s example)');
  eq(colour.RB, SERIES_COLORS[9], 'RB is red (Tim\'s example)');
  eq(new Set(Object.values(colour)).size, 6, 'six positions, six colours');
  // Every dot carries its own position's colour.
  const svg = $('chartFitPlayers').querySelector('svg');
  const host = $('chartFitPlayers');
  let wrong = 0, checked = 0;
  for (const d of dots('chartFitPlayers').filter((_, i) => i % 37 === 0)) {
    tap(svg, d);
    const m = /player=(\d+)/.exec(host.querySelector('.ff-scatter-tip').getAttribute('href') || '');
    if (!m) continue;
    checked++;
    if (d.getAttribute('fill') !== colour[positionOf.get(Number(m[1]))]) wrong++;
  }
  ok(checked > 30, 'sampled dots open previews', String(checked));
  eq(wrong, 0, 'and each is coloured by the position of the player it opens');
  eq(dots('chartFitPlayers').length, playerPairs.length, 'colouring adds or drops no dot');
  eq(stat('fitPlayersR2'), r2Of(playerPairs), 'and changes neither number: R²');
  eq(stat('fitPlayersGap'), gapOf(playerPairs), 'nor Off perfect');

  // ---- highlight RB ----
  const rb = playerPairs.filter((p) => positionOf.get(p.id) === 'RB');
  ok(rb.length > 200 && rb.length < playerPairs.length, 'the season has a real number of RB weeks', String(rb.length));
  const r2All = stat('fitPlayersR2'), gapAll = stat('fitPlayersGap');
  press(chips('chartFitPlayers').find((b) => b.getAttribute('data-group') === 'RB'));
  eq(chips('chartFitPlayers').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent.trim()).join(),
    'RB', 'pressing RB focuses it');
  const lit = dots('chartFitPlayers').filter((d) => !/\bff-dot-dim\b/.test(d.getAttribute('class')));
  eq(lit.length, rb.length, 'exactly the RB dots stay lit');
  eq(dots('chartFitPlayers').length, playerPairs.length, 'the rest are still drawn, dimmed');
  eq(stat('fitPlayersR2'), r2Of(rb), 'R² is now the RB dots\' own');
  eq(stat('fitPlayersGap'), gapOf(rb), 'and so is Off perfect');
  ok(stat('fitPlayersR2') !== r2All || stat('fitPlayersGap') !== gapAll, 'so the numbers on the graph changed',
    `${r2All} ${gapAll} -> ${stat('fitPlayersR2')} ${stat('fitPlayersGap')}`);
  const note = $('fitPlayersNote').textContent;
  ok(note.includes(`${rb.length.toLocaleString('en-US')} highlighted dots (RB)`), 'the note says which dots the line is fitted to', note.slice(0, 900));
  ok(note.includes(leastSquares(rb).slope.toFixed(2)), 'and gives their slope');
  eq(prefsNow()['stats.fitPlayersBy'], 'position', 'the grouping is still remembered');
  ok(!JSON.stringify(prefsNow()).includes('RB'), 'the highlight is not');
  // Only RB can be opened now.
  const svg2 = host.querySelector('svg');
  let notRb = 0, opened = 0;
  for (const d of dots('chartFitPlayers').filter((_, i) => i % 23 === 0)) {
    tap(svg2, d);
    const tip = host.querySelector('.ff-scatter-tip');
    if (!$('tipCard') || $('tipCard').hasAttribute('hidden')) continue;
    opened++;
    const m = /player=(\d+)/.exec(tip.getAttribute('href') || '');
    if (!m || positionOf.get(Number(m[1])) !== 'RB') notRb++;
  }
  ok(opened > 0, 'taps still open previews', String(opened));
  eq(notRb, 0, 'and only ever an RB\'s');

  // ---- any click on the graph goes there ----
  window.location = { href: 'about:blank' };
  press(document.body);                      // not on the graph
  eq(window.location.href, 'about:blank', 'a click elsewhere on the page goes nowhere');
  const sel = host.querySelector('.ff-scatter-tip').getAttribute('href');
  ok(/^waivers\.html\?player=\d+&week=\d+$/.test(sel || ''), 'a dot is selected', String(sel));
  const far = new window.Event('pointerdown', { bubbles: true });
  Object.assign(far, { pointerType: 'touch', clientX: 700, clientY: 20 });   // top-right corner: no dot
  svg2.dispatchEvent(far);
  eq(host.querySelector('.ff-scatter-tip').getAttribute('href'), sel, 'a tap on empty graph keeps the selection');
  const click = new window.Event('click', { bubbles: true });
  Object.assign(click, { clientX: 700, clientY: 20 });
  svg2.dispatchEvent(click);
  eq(window.location.href, sel, 'and sends the page to the selected dot\'s link');
  window.location = { href: 'about:blank' };

  // ---- clear, then another grouping ----
  press(chips('chartFitPlayers').find((b) => b.getAttribute('data-group') === 'RB'));
  eq(all($('chartFitPlayers'), 'circle.ff-dot-dim').length, 0, 'pressing RB again clears the highlight');
  eq(stat('fitPlayersR2'), r2All, 'and the numbers are every dot\'s again');
  press(chips('chartFitPlayers').find((b) => b.getAttribute('data-group') === 'QB'));
  setSel('fitPlayersBy', 'team');
  eq(all($('chartFitPlayers'), 'circle.ff-dot-dim').length, 0, 'choosing another grouping clears a highlight too');
  eq(chips('chartFitPlayers').map((b) => b.textContent.trim()).join('|'), stats.teams.map((t) => t.name).join('|'),
    'by team: a chip per fantasy team, named as everywhere else on the page');
  const teamColour = Object.fromEntries(chips('chartFitPlayers').map((b) => [b.getAttribute('data-group'),
    /background:\s*([^;]+)/.exec(b.querySelector('.ff-chip-sw').getAttribute('style'))[1].trim()]));
  stats.teams.forEach((t, i) => {
    eq(teamColour[String(t.id)], SERIES_COLORS[i % SERIES_COLORS.length], `${t.name} keeps the colour the line charts give it`);
  });
  const t0 = stats.teams[2];
  const owned = playerPairs.filter((p) => ownerOf.get(`${p.week}:${p.id}`) === t0.id);
  press(chips('chartFitPlayers').find((b) => b.getAttribute('data-group') === String(t0.id)));
  eq(dots('chartFitPlayers').length - all($('chartFitPlayers'), 'circle.ff-dot-dim').length, owned.length,
    'highlighting a team lights the players on ITS roster each week');
  eq(stat('fitPlayersR2'), r2Of(owned), 'with their own R²');

  setSel('fitPlayersBy', 'week');
  eq(chips('chartFitPlayers').map((b) => b.textContent.trim()).join('|'), weeks.map((w) => `Wk ${w}`).join('|'),
    'by week: a chip per finished week, in week order');
  eq(new Set(chips('chartFitPlayers').map((b) => b.querySelector('.ff-chip-sw').getAttribute('style'))).size, weeks.length,
    'each week its own colour');
  const wk = weeks[4];
  const inWeek = playerPairs.filter((p) => p.week === wk);
  press(chips('chartFitPlayers').find((b) => b.getAttribute('data-group') === String(wk)));
  eq(dots('chartFitPlayers').length - all($('chartFitPlayers'), 'circle.ff-dot-dim').length, inWeek.length,
    'highlighting a week lights that week\'s players');
  eq(stat('fitPlayersGap'), gapOf(inWeek), 'with their own Off perfect');

  setSel('fitPlayersBy', 'none');
  eq(chips('chartFitPlayers').length, 0, 'None takes the legend away');
  ok(dots('chartFitPlayers').every((d) => !d.hasAttribute('fill') && !/ff-dot-dim/.test(d.getAttribute('class'))),
    'and the graph is as it was');
  eq(prefsNow()['stats.fitPlayersBy'], undefined, 'and nothing is left remembered');
}
{
  // ---- teams by week, one week highlighted ----
  setSel('fitTeamsBy', 'week');
  eq(chips('chartFitTeams').length, 13, 'thirteen week chips on the teams graph');
  eq(chips('chartFitPlayers').length, 0, 'the players graph keeps its own choice');
  const wk = weeks[6];
  const inWeek = teamPairs.filter((p) => p.week === wk);
  const before = stat('fitTeamsR2') + ' ' + stat('fitTeamsGap');
  press(chips('chartFitTeams').find((b) => b.getAttribute('data-group') === String(wk)));
  eq(dots('chartFitTeams').length - all($('chartFitTeams'), 'circle.ff-dot-dim').length, 10, 'ten teams in the highlighted week');
  eq(stat('fitTeamsR2'), r2Of(inWeek), 'R² of that week\'s ten dots');
  eq(stat('fitTeamsGap'), gapOf(inWeek), 'and their Off perfect');
  ok(before !== stat('fitTeamsR2') + ' ' + stat('fitTeamsGap'), 'both moved off the all-dots figures');
  ok($('fitTeamsNote').textContent.includes(`10 highlighted dots (Wk ${wk})`), 'and the note names the week');
  setSel('fitTeamsBy', 'team');
  eq(chips('chartFitTeams').length, 10, 'by team: ten chips');
  setSel('fitTeamsBy', 'none');
  eq(stat('fitTeamsR2'), r2Of(teamPairs), 'back on None the numbers are every dot\'s');
}

{
  // ---- MORE WAYS OF ANALYZING (Tim, 2026-11-30) ----
  const vb = () => $('chartFitPlayers').querySelector('svg').getAttribute('viewBox');
  const size0 = vb();
  ok(!!$('chartFitPlayers').querySelector('.ff-legend-fixed'), 'the strip for the chips is kept with no colouring');
  setSel('fitPlayersBy', 'td');
  eq(chips('chartFitPlayers').map((b) => b.textContent.trim()).slice(0, 4).join('|'), '0 TD|1 TD|2 TD|3+ TD', 'coloured by touchdowns');
  eq(dots('chartFitPlayers').length, playerPairs.length, 'every dot is still there');
  setSel('fitPlayersX', 'td');
  eq(dots('chartFitPlayers').length, playerPairs.length, 'touchdowns across: every man on the sample league has a count');
  const drawn = $('chartFitPlayers').querySelector('svg').__ffFitPoints;
  ok(drawn.every((p) => Number.isInteger(p.x) && p.x >= 0 && p.x <= 5) && new Set(drawn.map((p) => p.x)).size >= 4,
    'and across really is a whole number of touchdowns, the nudge left out of the line');
  eq(prefsNow()['stats.fitPlayersX'], 'td', 'the axis is remembered');
  eq(stat('fitPlayersGap'), '—', 'Off perfect is a dash: touchdowns are not points');
  ok(/^0\.\d\d$/.test(stat('fitPlayersR2')), 'R² is of the touchdown line');
  ok(!$('chartFitPlayers').querySelector('line.ff-perfect'), 'and no equal line');
  eq(vb(), size0, 'the plot is the same size');
  setSel('fitPlayersX', 'actual');
  eq($('fitPlayersY').value, 'td', 'up and across were the same number: they swapped');
  setSel('fitPlayersY', 'actual');
  setSel('fitPlayersX', 'proj');
  setSel('fitPlayersBy', 'none');
  eq(JSON.stringify(Object.keys(prefsNow()).filter((k) => /fitPlayers/.test(k))), '[]', 'the defaults leave nothing remembered');
  setSel('fitTeamsX', 'opp');
  ok(!!$('chartFitTeams').querySelector('line.ff-perfect'), 'score against opponent has the equal line');
  setSel('fitTeamsBy', 'result');
  eq(dots('chartFitTeams').filter((d) => d.getAttribute('fill') === 'none' && d.getAttribute('stroke') === '#ff6b6b').length,
    dots('chartFitTeams').length / 2, 'half the team-weeks are red rings: lost');
  setSel('fitTeamsX', 'bench');
  ok(dots('chartFitTeams').length === teamPairs.length, 'points left on the bench, every team-week');
  setSel('fitTeamsX', 'proj');
  setSel('fitTeamsBy', 'none');
}

// --- AVERAGES ON THE GRAPHS (Tim, 2026-12-09) --------------------------------
// "for the weekly scores chart, there should be a avg line that shows the avg
// score for each user in that week. In score spread by team, there should be an
// avg number on the side for whatever setting their tayloring to. In proj vs
// act, if I have X axis TDs and Y axis actual, I'd like somewhere to show the
// avg act per num of TDs." Every number below is worked out here from the demo
// league's games and rosters, not read back from the page's own maths.
{
  const near = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-9;
  const svgOf = (id) => $(id) && $(id).querySelector('svg');
  const byWeek = new Map(weeks.map((w) => [w, []]));
  const oppOf = new Map();   // "teamId" -> opponents' scores
  const ownOf = new Map();
  for (const g of league.games) {
    if (!byWeek.has(g.week)) continue;
    byWeek.get(g.week).push(g.homeActual, g.awayActual);
    for (const [me, mine, theirs] of [[g.homeId, g.homeActual, g.awayActual], [g.awayId, g.awayActual, g.homeActual]]) {
      (ownOf.get(me) || ownOf.set(me, []).get(me)).push(mine);
      (oppOf.get(me) || oppOf.set(me, []).get(me)).push(theirs);
    }
  }
  const avg = (v) => v.reduce((a, b) => a + b, 0) / v.length;

  // 1. Weekly scores: one Avg point a week, the league's mean score that week.
  const press1 = (group, v) => press($(group).querySelector(`button[data-view="${v}"]`));
  const ref = svgOf('chartWeekly') && svgOf('chartWeekly').__ffRef;
  ok(Array.isArray(ref) && ref.length === weeks.length, 'weekly scores: an Avg value for every week');
  ok(ref && weeks.every((w, i) => near(ref[i], avg(byWeek.get(w)))),
    'and each is the mean of the ten scores that week', JSON.stringify(ref && ref.slice(0, 3)));
  eq(all($('chartWeekly'), 'path.ff-ref').length, 1, 'drawn as one dashed line');
  ok(all($('chartWeekly'), 'text.ff-ref-label').some((t) => t.textContent === 'Avg'), 'named "Avg"');
  // Running total: the average total after each week.
  press1('scoresView', 'total');
  const totRef = svgOf('chartWeekly').__ffRef || [];
  let run = 0;
  ok(weeks.every((w, i) => { run += avg(byWeek.get(w)); return Math.abs(totRef[i] - run) < 1e-6; }),
    'Running total: the Avg line is the average running total');
  press1('scoresView', 'vsavg');
  const vsRef = svgOf('chartWeekly').__ffRef || [];
  ok(vsRef.length === weeks.length && vsRef.every((v) => Math.abs(v) < 1e-9), 'vs league avg: the Avg line is the zero line');
  press1('scoresView', 'rank');
  eq(svgOf('chartWeekly').__ffRef, null, 'Rank: no Avg line (the average place is always the middle)');
  press1('scoresView', 'week');
  // Weekly luck: the league's mean of actual − projected that week.
  const luckRef = svgOf('chartLuck') && svgOf('chartLuck').__ffRef;
  const luckWeek = (w) => avg(league.games.filter((g) => g.week === w)
    .flatMap((g) => [g.homeActual - g.homeProjected, g.awayActual - g.awayProjected]));
  ok(luckRef && weeks.every((w, i) => Math.abs(luckRef[i] - luckWeek(w)) < 1e-6),
    'weekly luck: the Avg line is the mean of actual − projected that week');

  // 2. Score spread: the mean of the row's scores beside each row, own or the opponents'.
  const sides = () => svgOf('chartBox').__ffSide || [];
  ok(sides().length === stats.teams.length && sides().every((r) => near(r.side, avg(ownOf.get(Number(r.key))))),
    'score spread: each team\'s Avg is the mean of its own scores');
  eq(all($('chartBox'), 'text.ff-side').length, stats.teams.length, 'printed beside every row');
  eq(all($('chartBox'), 'text.ff-side-head').map((t) => t.textContent).join(), 'Avg', 'under a column headed Avg');
  // The chart's number format: whole from 100 up, else to the tenth.
  const shown = (n) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString('en-US');
  eq((all($('chartBox'), 'text.ff-side')[0] || {}).textContent, sides()[0] ? shown(avg(ownOf.get(Number(sides()[0].key)))) : 'a number',
    'the first row reads its own average');
  setSel('spreadScores', 'opp');
  const oppSides = () => sides().length === stats.teams.length && sides().every((r) => near(r.side, avg(oppOf.get(Number(r.key)))));
  ok(oppSides(), 'Scores: Opponent — the Avg follows: the mean of what the opponents scored');
  setSel('spreadView', 'dots');
  ok(oppSides(), 'and stays as dots');
  setSel('spreadView', 'boxes');
  setSel('spreadScores', 'own');

  // 3. Proj vs act, TDs across: the average actual at each number of TDs.
  setSel('fitPlayersX', 'td');
  const drawnTd = svgOf('chartFitPlayers').__ffFitPoints;
  const want = new Map();
  for (const p of drawnTd) (want.get(p.x) || want.set(p.x, []).get(p.x)).push(p.y);
  const means = svgOf('chartFitPlayers').__ffMeans || [];
  eq(means.map((m) => m.x).join(), [...want.keys()].sort((a, b) => a - b).join(), 'TDs across: one average per number of TDs');
  ok(means.every((m) => near(m.y, avg(want.get(m.x))) && m.n === want.get(m.x).length),
    'each the mean actual of the dots at that count', JSON.stringify(means.map((m) => [m.x, m.y.toFixed(2), m.n])));
  eq(all($('chartFitPlayers'), 'circle.ff-mean').length, means.length, 'a marker for each');
  eq(all($('chartFitPlayers'), 'text.ff-mean-label').length, means.length, 'with its number on it');
  ok(all($('chartFitPlayers'), 'text').some((t) => t.textContent === 'Avg by TDs'), 'the key names it "Avg by TDs"');
  // Focused on one group: the averages are of that group alone.
  setSel('fitPlayersBy', 'position');
  press(chips('chartFitPlayers').find((b) => b.getAttribute('data-group') === 'RB'));
  const rbPts = svgOf('chartFitPlayers').__ffFitPoints;
  const rbWant = new Map();
  for (const p of rbPts) (rbWant.get(p.x) || rbWant.set(p.x, []).get(p.x)).push(p.y);
  const rbMeans = svgOf('chartFitPlayers').__ffMeans || [];
  ok(rbPts.length < drawnTd.length && rbMeans.length === rbWant.size && rbMeans.every((m) => near(m.y, avg(rbWant.get(m.x)))),
    'a highlighted group: the averages are that group\'s');
  setSel('fitPlayersBy', 'none');
  setSel('fitPlayersX', 'proj');
  // Projected across (not a count): up to eight equal groups by projection.
  const pm = svgOf('chartFitPlayers').__ffMeans || [];
  eq(pm.length, 8, 'Projected across: eight groups of dots');
  eq(pm.reduce((n, m) => n + m.n, 0), playerPairs.length, 'that hold every dot once');
  const sorted = playerPairs.slice().sort((a, b) => a.x - b.x);
  const g0 = sorted.slice(0, Math.round(sorted.length / 8));
  ok(pm[0] && near(pm[0].y, avg(g0.map((p) => p.y))) && Math.abs(pm[0].x - avg(g0.map((p) => p.x))) < 1e-9,
    'the lowest eighth: the mean projection and the mean actual of the lowest-projected dots');
  // A team dot's preview (players open the player card) carries its group's average.
  const tm = svgOf('chartFitTeams').__ffMeans || [];
  eq(tm.length, 8, 'the teams graph: eight groups of team-weeks too');
  tap(svgOf('chartFitTeams'), dots('chartFitTeams')[5]);
  const tipT = $('chartFitTeams').querySelector('.ff-scatter-tip');
  const said = tipT ? tipT.textContent : '';
  const m = /Avg at Projected ([\d.]+)–([\d.]+): ([\d.]+) \((\d+) dots\)/.exec(said);
  const grp = m && tm.find((g) => g.lo.toFixed(1) === m[1] && g.hi.toFixed(1) === m[2]);
  ok(tipT && !tipT.hasAttribute('hidden') && grp && grp.y.toFixed(1) === m[3] && String(grp.n) === m[4],
    'a team dot\'s preview says its group\'s average', said);
  const away = new window.Event('pointerdown', { bubbles: true });
  Object.assign(away, { pointerType: 'mouse', clientX: 5, clientY: 5 });
  document.body.dispatchEvent(away);
}

// --- nothing new to read on the face of the page ---------------------------
for (const id of ['panelFitTeams', 'panelFitPlayers']) {
  const panel = $(id);
  ok(panel && !panel.hasAttribute('hidden'), `${id} is shown on a played season`);
  eq(all(panel, 'p.lede').length, 0, `${id} adds no lede: the page is at its prose ceiling`);
}
eq(generateDemoSchedule().weeks.length >= 13, true, 'sanity: the demo schedule covers the season');

// --- Week by week on a phone ------------------------------------------------
// linkedom lays nothing out, so this cannot measure a width. What it can hold
// is that the rules which make the table fit are in the page's phone block and
// nowhere wider: measured in Safari's engine at 393px on 2026-10-06, four to
// six week columns plus Avg sit inside the 337px box with them (385px in a
// 363px box without), and the seven measure buttons fill their two rows.
{
  const css = (html.match(/<style>([\s\S]*?)<\/style>/) || ['', ''])[1];
  const at = css.indexOf('@media (max-width: 760px)');
  const phone = at < 0 ? '' : css.slice(at, css.indexOf('\n}', at));
  const wide = at < 0 ? css : css.slice(0, at) + css.slice(css.indexOf('\n}', at));
  const rule = (sel) => (phone.match(new RegExp(`${sel.replace(/[.#,]/g, '\\$&')}\\s*\\{([^}]*)\\}`)) || ['', ''])[1];
  const px = (decl, prop) => Number((decl.match(new RegExp(`${prop}:\\s*(\\d+)px`)) || [])[1]);
  const cellRule = rule('#weeklyTable th, #weeklyTable td');
  ok(px(cellRule, 'padding-left') <= 3 && px(cellRule, 'padding-right') <= 3,
    'phone: the weekly table\'s cells sit closer than the site\'s 7px', cellRule);
  const name = rule('#weeklyTable .name');
  ok(/width:\s*100%/.test(name) && px(name, 'max-width') >= 56 && px(name, 'max-width') <= 72,
    'phone: its name column takes what is left, down to a floor that six weeks leave room for', name);
  // REDESIGN 2026-12-01 (docs/redesign-plan.md, Stats: "seven buttons in two
  // rows -> one select on the phone"). The buttons are hidden on the phone and
  // one select with the same seven measures shows instead; on a laptop the
  // select is hidden and the buttons are as they were.
  ok(/display:\s*none/.test(rule('#weeklyMetric')) && /display:\s*flex/.test(rule('#weeklyMeasureWrap')) &&
    /display:\s*none/.test((wide.match(/#weeklyMeasureWrap\s*\{([^}]*)\}/) || ['', ''])[1]),
    'phone: one measure select in place of the seven buttons; laptop: the buttons', rule('#weeklyMetric'));
  ok(!/#weeklyTable|#weeklyMetric/.test(wide), 'and none of it applies at laptop width');
  eq(all($('weeklyMetric'), 'button').length, 7, 'seven measures to lay out');
  eq(all($('weeklyMeasure'), 'option').map((o) => o.getAttribute('value')).join(','),
    all($('weeklyMetric'), 'button').map((b) => b.getAttribute('data-metric')).join(','),
    'the select offers the same seven measures, in the same order');
  // And it is the same choice: picking Margin in the select presses Margin,
  // and pressing a button moves the select.
  const onBtn = () => (all($('weeklyMetric'), 'button').find((b) => b.classList.contains('on')) || {}).dataset?.metric;
  setSel('weeklyMeasure', 'actualDiff');
  eq(onBtn(), 'actualDiff', 'the select presses the matching button');
  press($('weeklyMetric').querySelector('button[data-metric="actual"]'));
  eq(onBtn(), 'actual', 'a button press is the choice');
  eq($('weeklyMeasure').value, 'actual', 'and the select follows it');
  ok($('weeklyTable').closest('.table-scroll'), 'past six weeks the table scrolls inside its own box');
}

// A PLAYER'S DOT OPENS THE PLAYER CARD, WITH THAT WEEK MARKED (2026-10-08): the
// same card every other page opens on his name, in place of the small text
// preview — and the teams graph, whose dots are not men, keeps its preview.
{
  const svg = $('chartFitPlayers').querySelector('svg');
  const dot = dots('chartFitPlayers')[40];
  const move = new window.Event('pointermove', { bubbles: true });
  Object.assign(move, { pointerType: 'mouse', clientX: num(dot, 'cx'), clientY: num(dot, 'cy') });
  svg.dispatchEvent(move);
  const card = $('tipCard');
  ok(card && !card.hasAttribute('hidden'), 'a player dot opens the player card');
  const text = card ? card.textContent : '';
  const small = [...$('chartFitPlayers').querySelectorAll('a, div')].find((el) => /^Proj /m.test(el.lastChild?.textContent || ''));
  // (Shut = it or the preview it sits in is hidden: since 2026-12-09 the
  // preview's last line is its group's average, so the "Proj" line is a child.)
  ok(!small || small.closest('[hidden]'), 'and the small text preview stays shut', small && small.textContent);
  ok(/\b(QB|RB|WR|TE|K|D\/ST|DST)\b/.test(text) && !/\bSD\b|standard deviation|NaN|undefined/.test(text),
    'the card names the man and his position, in plain figures', text.slice(0, 160));
  ok(card && card.querySelector('.now, [class*="now"], [class*="cur"]'), 'the dot’s week is the marked column', card && card.innerHTML.slice(0, 400));
  const leave = new window.Event('pointerdown', { bubbles: true });
  Object.assign(leave, { pointerType: 'mouse', clientX: 5, clientY: 5 });
  document.body.dispatchEvent(leave);
  ok(card && card.hasAttribute('hidden'), 'a press elsewhere closes it');

  const tsvg = $('chartFitTeams').querySelector('svg');
  const tdot = dots('chartFitTeams')[3];
  const tmove = new window.Event('pointermove', { bubbles: true });
  Object.assign(tmove, { pointerType: 'mouse', clientX: num(tdot, 'cx'), clientY: num(tdot, 'cy') });
  tsvg.dispatchEvent(tmove);
  ok(!$('tipCard') || $('tipCard').hasAttribute('hidden'), 'a team dot opens no player card');
}

// VALUE LEADS THE CARD (Tim, 2026-10-09: "I want it to be displayed at the top
// of the player's preview"). The sample league's own lines and squads (weeks
// 14–16 are still to come in it), worked out by js/season.js; a man who was on
// a squad in a played week but is on none of the weeks left has no Value, and
// his card is the card it always was.
{
  const season = await mod('js/season.js');
  const vals = await season.fetchPlayerValues({ demo: true });
  ok(vals.base && vals.byId.size > 100, 'the sample league has its lines and its men\'s values', String(vals.byId.size));
  await new Promise((r) => setTimeout(r, 50));
  const svg = $('chartFitPlayers').querySelector('svg');
  const host = $('chartFitPlayers');
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const wrong = [];
  let led = 0, plain = 0;
  for (const dot of dots('chartFitPlayers').filter((_, i) => i % 23 === 0)) {
    $('tipCard')?.setAttribute('hidden', '');
    tap(svg, dot);      // a finger: each tap on another dot opens that dot's card at once
    const card = $('tipCard');
    if (!card || card.hasAttribute('hidden')) continue;
    const m = /player=(\d+)/.exec(host.querySelector('.ff-scatter-tip')?.getAttribute('href') || '');
    if (!m) continue;
    const row = vals.byId.get(Number(m[1]));
    const line = card.querySelector('.tc-glance');
    const text = clean(line && line.textContent);
    const who = clean(card.querySelector('.tc-ident')?.textContent);
    if (row && typeof row.value === 'number') {
      led++;
      const want = `Value ${row.value.toFixed(1)}`;
      if (!line || line.firstElementChild?.className !== 'tc-value' || !(text === want || text.startsWith(`${want} · Avg `))) {
        wrong.push(`${who}: "${text}", expected to lead with "${want}"`);
      }
      if (line && line.querySelectorAll('.tc-value').length !== 1) wrong.push(`${who}: Value is on his card more than once`);
    } else {
      plain++;
      if (card.querySelector('.tc-value') || /Value/.test(card.textContent)) wrong.push(`${who}: no Value, yet his card says "${text}"`);
      if (text && !text.startsWith('Avg ')) wrong.push(`${who}: his line no longer starts with Avg — "${text}"`);
    }
  }
  ok(led > 20, 'cards of men with a Value were opened', String(led));
  ok(plain > 5, 'and of men with none', String(plain));
  eq(wrong.length, 0, `Value is first on the line under the name, to the tenth, on every card of a man who has one — and on no other${wrong[0] ? ` (${wrong[0]})` : ''}`);
  eq(fetchCalls.length, 0, 'and the sample league\'s values ask ESPN for nothing');
}

console.log(fail ? `\n${pass} passed, ${fail} failed` : `\nAll ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
