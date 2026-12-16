// TEAM VALUE BY WEEK on the Analysis page (Tim, 2026-11-29): "make a graph in
// the analysis that shows team value over time (week 1, 2, 3) based on what
// each player's value was at that time. Show dotted lines that show where
// trades were made."
//
//   node team-value-check.mjs
//
// The real analysis.html with every module script it names, one child process
// per scenario:
//
//   demo   the real js/season.js on the sample league: a line for every team
//          across every week, the sample league's one trade as a dotted line,
//          the team chips, and the previews;
//   live   a connected league (the analysis stub, tests/an-stub-season.mjs) with
//          projection copies saved for weeks 5 and 6 only — WRITTEN BY THE REAL
//          PRODUCER (js/capture.js `historyFrom`, kept by js/proj-history.js
//          `save`) from the stub's own squads: points for 5, 6 and now (8), a
//          gap at 7, nothing before 5, your own team picked, and one figure
//          worked by hand.
//
// The maths itself is tests/test-team-value-history.mjs; league 1241838 was
// looked at headless (PROGRESS).

import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { REPO, moduleUrl } from './repo.mjs';
import { bootDom, waitFor } from './cap-harness.mjs';
import { emit } from './emit.mjs';

const self = fileURLToPath(import.meta.url);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const t10 = (v) => Math.round(Number(v) * 10);

const LEAGUE = '99';
const SEASON = 2026;
const ME = 4;
// The stub's lines, simple enough to work a man by hand:
//   QB waiver 15 / starter 20. The stub's QB (Player 00) is projected 20 + 0.3 × week,
//   so over weeks 5–13 they average 22.7 -> (20 − 15) × 0.5 + 2.7 = 5.2.
const LINE = (waiver, starter) => ({ waiver, starter, agents: 3, starters: 30 });
const BASE = { v: 1, setAt: 0, week: 1, lines: {
  QB: LINE(15, 20), RB: LINE(10, 14), WR: LINE(10, 14), TE: LINE(8, 10), K: LINE(7, 9), DST: LINE(6, 8),
} };
// Today's Values: man i of every squad is worth (14 − i) × 0.3, so a squad of
// fifteen is 0.3 × (14 + 13 + … + 0) = 31.5.
const nowValue = (i) => Math.round((14 - i) * 3) / 10;
const FF_VALUE = {
  base: BASE,
  weeks: [8, 9, 10, 11, 12, 13],
  players: Object.fromEntries(Array.from({ length: 10 }, (_, t) => t + 1).flatMap((t) =>
    Array.from({ length: 15 }, (_, i) => [t * 100 + i, { position: 'RB', avg: 10, value: nowValue(i) }]))),
};

/** What the box shows now, as plain data. */
function shot(document) {
  const sec = document.getElementById('teamValue');
  const svg = sec ? sec.querySelector('#tvChart svg') : null;
  const panels = [...document.querySelectorAll('section.panel')].map((s) => text(s.querySelector('h2')));
  const lines = svg ? [...svg.querySelectorAll('path.tv-line')].map((p) => ({
    team: p.getAttribute('data-team'), cls: p.getAttribute('class'), d: p.getAttribute('d'), stroke: p.getAttribute('style') || '',
  })) : [];
  return {
    panels,
    title: sec ? text(sec.querySelector('h2')) : null,
    lede: sec ? text(sec.querySelector('.lede')) : null,
    explain: sec ? text(sec.querySelector('details.explain .panel-note')) : null,
    hasSvg: Boolean(svg),
    width: svg ? Number(svg.getAttribute('width')) : null,
    lines,
    points: svg ? [...svg.querySelectorAll('g.tv-pt')].map((g) => ({
      team: g.getAttribute('data-team'), week: Number(g.getAttribute('data-week')), label: g.getAttribute('aria-label'), tab: g.getAttribute('tabindex'),
    })) : [],
    bg: svg ? svg.querySelectorAll('circle.tv-bg').length : 0,
    trades: svg ? [...svg.querySelectorAll('g.tv-tr')].map((g) => ({
      cls: g.getAttribute('class'), label: g.getAttribute('aria-label'),
      dash: (g.querySelector('line.tv-trade') || { getAttribute: () => null }).getAttribute('stroke-dasharray'),
      marks: g.querySelectorAll('circle.tv-mark').length,
    })) : [],
    ticks: svg ? [...svg.querySelectorAll('text.pa-tick')].map(text) : [],
    chips: sec ? [...sec.querySelectorAll('#tvTeams button[data-team]')].map((b) => ({
      team: b.getAttribute('data-team'), name: text(b), on: b.getAttribute('aria-pressed') === 'true',
    })) : [],
    key: sec ? text(sec.querySelector('#tvKey')) : null,
    note: sec && sec.querySelector('#tvNote') && !sec.querySelector('#tvNote').hasAttribute('hidden') ? text(sec.querySelector('#tvNote')) : '',
    empty: sec && sec.querySelector('#tvEmpty') && !/\bhidden\b/.test(sec.querySelector('#tvEmpty').getAttribute('class') || '') ? text(sec.querySelector('#tvEmpty')) : '',
  };
}

/** Hover an element and read the card that opens (js/pop.js). */
async function hover(document, window, el) {
  if (!el) return null;
  el.dispatchEvent(new window.Event('mouseover', { bubbles: true }));
  await pause(30);
  const card = document.getElementById('statCard');
  if (!card || card.hidden) return null;
  const out = {
    ident: text(card.querySelector('.tc-ident')),
    rows: [...card.querySelectorAll('table.sc-rows tbody tr')].map((tr) => ({
      label: text(tr.querySelector('td.name')), value: text(tr.querySelector('td.num:last-child')),
    })),
    total: text(card.querySelector('tr.sc-total td.num')),
    totalLabel: text(card.querySelector('tr.sc-total td.name')),
  };
  el.dispatchEvent(new window.Event('mouseout', { bubbles: true }));
  return out;
}

const modules = (html) => [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map((x) => x[1]);

// =========================================================================
// CHILD: the sample league, the real js/season.js
// =========================================================================
async function demo() {
  const html = readFileSync(path.join(REPO, 'analysis.html'), 'utf8');
  const errors = [];
  const origError = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };
  const dom = bootDom({ html, store: { 'ff.prefs': { 'analysis.source': 'demo' } } });
  const { document, window } = dom;
  for (const m of modules(html)) await import(pathToFileURL(path.join(REPO, m)).href);
  await waitFor(() => document.querySelector('#tvChart svg'), 20000);
  await pause(400);
  console.error = origError;

  const first = shot(document);
  const click = async (el) => { el.dispatchEvent(new window.Event('click', { bubbles: true })); await pause(60); };
  const g = (team, week) => document.querySelector(`#tvChart g.tv-pt[data-team="${team}"][data-week="${week}"]`);

  const card5 = await hover(document, window, g(1, 5));
  const cardNow = await hover(document, window, g(1, 14));
  const tradeCard = await hover(document, window, document.querySelector('#tvChart g.tv-tr'));

  await click(document.querySelector('#tvTeams button[data-team="1"]'));
  const picked = shot(document);
  const prefPicked = JSON.parse(dom.map.get('ff.prefs') || '{}')['analysis.tvTeam.demo'];
  await click(document.querySelector('#tvTeams button[data-team="7"]'));
  const other = shot(document);
  await click(document.querySelector('#tvTeams button[data-team="7"]'));
  const cleared = shot(document);
  const prefCleared = JSON.parse(dom.map.get('ff.prefs') || '{}')['analysis.tvTeam.demo'];

  const fetchCalls = dom.fetchCalls.slice();

  // Seen headless on the public league, 2026-11-30: Sync turned the page to
  // the real league and the sample league's graph stayed in the box for the
  // whole of the read. The page says which league it shows on its badge; the
  // box is looked at in the same turn the badge changes (this observer is made
  // after the box's own, so it is told second, before any read can come back).
  const badge = document.getElementById('modeBadge');
  let switched = null;
  new window.MutationObserver(() => { if (!switched) switched = shot(document); }).observe(badge, { attributes: true });
  badge.className = 'badge live';
  await pause(150);

  return { first, card5, cardNow, tradeCard, picked, prefPicked, other, cleared, prefCleared, switched, errors, fetchCalls, scripts: modules(html) };
}

// =========================================================================
// CHILD: a connected league with two saved weeks (run under an-register.mjs)
// =========================================================================
async function live() {
  const html = readFileSync(path.join(REPO, 'analysis.html'), 'utf8');
  const errors = [];
  const origError = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };
  const store = {
    'ff.prefs': { 'analysis.source': 'live' },
    'ff.connection': { leagueId: LEAGUE, season: SEASON, teamId: ME },
  };
  if (process.env.TV_PICK) store['ff.prefs'][`analysis.tvTeam.live:${LEAGUE}:${SEASON}`] = JSON.parse(process.env.TV_PICK);
  const dom = bootDom({ html, store });
  const { document, window } = dom;

  // The copies, made and kept the way the site makes and keeps them.
  const stub = await import('./an-stub-season.mjs');
  const capture = await import(moduleUrl('js/capture.js'));
  const projHistory = await import(moduleUrl('js/proj-history.js'));
  const tvh = await import(moduleUrl('js/team-value-history.js'));
  const written = [];
  const copies = [];
  for (const asOf of [5, 6]) {
    const weeks = [];
    for (let w = asOf; w <= stub.WEEKS; w++) weeks.push(w);
    const rows = capture.historyFrom(await stub.fetchWeeksRosters(weeks), weeks);
    const rec = { v: projHistory.SCHEMA, leagueId: LEAGUE, season: SEASON, week: asOf, takenAt: '2026-10-06T15:00:00.000Z', ...rows };
    written.push(projHistory.save(rec).written === true);
    copies.push(rec);
  }

  for (const m of modules(html)) await import(pathToFileURL(path.join(REPO, m)).href);
  await waitFor(() => document.querySelector('#tvChart svg'), 20000);
  await pause(400);
  console.error = origError;

  const first = shot(document);
  const g = (team, week) => document.querySelector(`#tvChart g.tv-pt[data-team="${team}"][data-week="${week}"]`);
  const card5 = await hover(document, window, g(ME, 5));
  const cardNow = await hover(document, window, g(ME, 8));
  // What the pure module says for the same copy (hand-checked in its own suite).
  const want5 = tvh.teamValueAt(copies[0], BASE).get(String(ME));
  const want6 = tvh.teamValueAt(copies[1], BASE).get(String(ME));

  // Sync now on the SAME league (`ff:refresh`): it is read again, and the graph
  // on show stays up until the new one replaces it. Seen headless 2026-11-30:
  // the box stood empty for the whole of a re-read.
  const host = document.getElementById('tvChart');
  const refresh = { blanked: 0, redrawn: 0 };
  new window.MutationObserver(() => { if (host.querySelector('svg')) refresh.redrawn++; else refresh.blanked++; }).observe(host, { childList: true });
  // The event as js/connection.js `announceRefresh` sends it.
  document.dispatchEvent(new window.CustomEvent('ff:refresh', { detail: { leagueId: LEAGUE, season: SEASON, waitUntil: () => {} } }));
  await pause(2400);
  const after = shot(document);

  return {
    first, card5, cardNow, written, want5: want5 && want5.value, want6: want6 && want6.value, refresh, after,
    errors, fetchCalls: dom.fetchCalls,
  };
}

if (process.argv[2]) {
  try {
    emit(process.argv[2] === 'demo' ? await demo() : await live(), 0);
  } catch (err) {
    emit({ boot: String((err && err.stack) || err) }, 1);
  }
}

function run(mode, env = {}) {
  const args = mode === 'demo' ? [self, mode] : ['--import', './an-register.mjs', self, mode];
  const res = spawnSync(process.execPath, args, {
    encoding: 'utf8', cwd: path.dirname(self), maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  if (!line) throw new Error(`no result for ${mode} - exit ${res.status}\n${String(res.stderr).slice(-1500)}`);
  return JSON.parse(line.slice(2));
}

if (!process.argv[2]) {
  let pass = 0;
  const fails = [];
  const ok = (name, cond, detail = '') => {
    if (cond) pass++;
    else fails.push(`${name}${detail ? ` — ${String(detail).slice(0, 500)}` : ''}`);
  };
  const adds = (card) => !!card && card.rows.length > 0 &&
    card.rows.reduce((a, r) => a + (r.value === '—' ? 0 : t10(r.value)), 0) === t10(card.total);
  const cls = (shotOf, team) => (shotOf.lines.find((l) => l.team === String(team)) || {}).cls || '';
  const count = (s, re) => (String(s).match(re) || []).length;

  // ------------------------------------------------------------------ demo
  const D = run('demo');
  ok('demo: boots clean', !D.boot && D.errors.length === 0, D.boot || D.errors.slice(0, 2).join(' | '));
  if (!D.boot) {
    const f = D.first;
    ok('demo: nothing asked of the network', D.fetchCalls.length === 0, D.fetchCalls.slice(0, 2).join(' | '));
    ok('the page loads the box’s own module', D.scripts.includes('js/team-value-page.js'), D.scripts.join());
    ok('a Team value by week box', f.title === 'Team value by week', f.title);
    const at = f.panels.indexOf('Team value by week');
    // Redesign (2026-12-01): its half-width partner, Roster shape, may sit
    // between it and Season by week.
    const next = /^Roster shape/.test(f.panels[at + 1] || '') ? f.panels[at + 2] : f.panels[at + 1];
    ok('it sits after Weekly totals and before Season by week', at > 0 && f.panels[at - 1] === 'Weekly totals' && /^Season by week/.test(next || ''), f.panels.join(' / '));
    ok('one lede, and the method behind How this works', f.lede.length > 10 && f.lede.split(' ').length <= 12 && /saved that week/.test(f.explain || ''), `${f.lede} / ${f.explain}`);
    ok('demo: the graph is drawn, no wider than its box', f.hasSvg && f.width >= 240 && f.width <= 720 && !f.empty, `${f.width} ${f.empty}`);
    ok('demo: a line for each of the ten teams, each its own colour', f.lines.length === 10 && new Set(f.lines.map((l) => l.stroke)).size === 10, f.lines.length);
    ok('demo: every line runs unbroken across the fourteen weeks', f.lines.every((l) => count(l.d, /M/g) === 1 && count(l.d, /L/g) === 13), f.lines.map((l) => count(l.d, /L/g)).join());
    ok('demo: nobody picked, so every point is a target (140) with a label', f.points.length === 140 && f.bg === 0 && f.points.every((p) => p.tab === '0' && /week \d+/.test(p.label)), `${f.points.length} / ${f.bg}`);
    ok('demo: weeks 1 to 14 along the bottom', ['1', '2', '3', '14'].every((w) => f.ticks.includes(w)), f.ticks.join());
    ok('demo: the sample league’s trade is one dotted line with both teams’ marks', f.trades.length === 1 && Boolean(f.trades[0].dash) && f.trades[0].marks === 2 &&
      /^Trade, week 5: Autumn and Jonas$/.test(f.trades[0].label), JSON.stringify(f.trades));
    ok('demo: the key names the dotted line', f.key === 'Trade', f.key);
    ok('demo: no gap line (every week has a point)', f.note === '', f.note);
    ok('demo: a chip per team, none pressed', f.chips.length === 10 && f.chips.every((c) => !c.on) && f.chips[0].name === 'Autumn', JSON.stringify(f.chips.slice(0, 2)));

    ok('demo: a point’s preview names the team and the week', !!D.card5 && /^Autumn · Week 5$/.test(D.card5.ident), D.card5 && D.card5.ident);
    ok('demo: it lists the sixteen players, and they add up to the figure', !!D.card5 && D.card5.rows.length === 16 && D.card5.totalLabel === 'Team value' && adds(D.card5),
      D.card5 && `${D.card5.rows.length} rows, total ${D.card5.total}`);
    ok('demo: the figure in the preview is the one the point is labelled with',
      !!D.card5 && (f.points.find((p) => p.team === '1' && p.week === 5) || {}).label === `Autumn, week 5: ${D.card5.total}`, D.card5 && D.card5.total);
    ok('demo: the last point says now', !!D.cardNow && /^Autumn · Week 14 \(now\)$/.test(D.cardNow.ident) && adds(D.cardNow), D.cardNow && D.cardNow.ident);
    ok('demo: the trade’s preview says who went where', !!D.tradeCard && /^Trade · Week 5$/.test(D.tradeCard.ident) && D.tradeCard.rows.length === 2 &&
      D.tradeCard.rows.some((r) => r.value === 'to Autumn') && D.tradeCard.rows.some((r) => r.value === 'to Jonas') &&
      D.tradeCard.rows.every((r) => r.label && !/^Player \d/.test(r.label)), JSON.stringify(D.tradeCard));

    const p = D.picked;
    ok('demo: pressing a chip draws that team strongly and dims the other nine', / on$/.test(cls(p, 1)) && p.lines.filter((l) => / dim$/.test(l.cls)).length === 9 &&
      p.chips.filter((c) => c.on).map((c) => c.team).join() === '1', JSON.stringify(p.lines.map((l) => l.cls)));
    ok('demo: the picked team’s line is drawn last', p.lines[p.lines.length - 1].team === '1', p.lines.map((l) => l.team).join());
    ok('demo: only the picked team’s fourteen points are targets', p.points.length === 14 && p.points.every((x) => x.team === '1') && p.bg === 126, `${p.points.length} / ${p.bg}`);
    ok('demo: its trade is drawn strongly', / on$/.test(p.trades[0].cls), p.trades[0].cls);
    ok('demo: the pick is remembered', String(D.prefPicked) === '1', D.prefPicked);
    ok('demo: a team that did not trade leaves the trade faint', / on$/.test(cls(D.other, 7)) && / dim$/.test(D.other.trades[0].cls), D.other.trades[0].cls);
    ok('demo: pressing the chip again clears it', D.cleared.points.length === 140 && D.cleared.chips.every((c) => !c.on) && D.prefCleared === 'none', `${D.cleared.points.length} / ${D.prefCleared}`);
    ok('the page turns to a real league: the sample league’s graph is gone at once, not left up while the real one is read',
      !!D.switched && !D.switched.hasSvg && D.switched.chips.length === 0 && D.switched.key === '',
      D.switched ? `svg ${D.switched.hasSvg}, ${D.switched.chips.length} chips` : 'the badge change was never seen');
    // Measured on the public league 1241838, 2026-12-15: the read takes 16 to
    // 18 seconds (the same before and after the Analysis redesign), and for all
    // of it the box held a title, a lede and nothing else. It says its own
    // empty line meanwhile, the one it ends on when there is nothing to draw.
    ok('and while the real league is read the box says its one empty line, never nothing at all',
      !!D.switched && D.switched.empty === 'No Values to draw yet.', D.switched ? `"${D.switched.empty}"` : 'the badge change was never seen');
  }

  // ------------------------------------------------------------------ live
  const L = run('live', { FF_VALUE: JSON.stringify(FF_VALUE) });
  ok('live: boots clean', !L.boot && L.errors.length === 0, L.boot || L.errors.slice(0, 2).join(' | '));
  if (!L.boot) {
    const f = L.first;
    ok('live: nothing asked of the network', L.fetchCalls.length === 0, L.fetchCalls.slice(0, 2).join(' | '));
    ok('live: both copies were kept by the real writer', L.written.join() === 'true,true', L.written.join());
    ok('live: the graph is drawn', f.hasSvg && !f.empty && f.lines.length === 10, `${f.hasSvg} ${f.empty}`);
    ok('live: your own team is picked on opening', f.chips.filter((c) => c.on).map((c) => c.team).join() === String(ME) && / on$/.test(cls(f, ME)), JSON.stringify(f.chips.filter((c) => c.on)));
    ok('live: points for the two saved weeks and now, nothing else', f.points.map((p) => p.week).join() === '5,6,8' && f.bg === 27, `${f.points.map((p) => p.week).join()} / ${f.bg}`);
    const mine = f.lines.find((l) => l.team === String(ME));
    ok('live: weeks 5 and 6 are joined, and the missing week 7 breaks the line', !!mine && count(mine.d, /M/g) === 2 && count(mine.d, /L/g) === 1, mine && mine.d);
    ok('live: the axis still runs from week 1 to now', f.ticks.includes('1') && f.ticks.includes('8') && !f.ticks.includes('9'), f.ticks.join());
    ok('live: it says where the saved weeks start', f.note === 'No saved projections before week 5.', f.note);
    ok('live: no trades read, so no trade line and no key', f.trades.length === 0 && f.key === '', `${f.trades.length} / ${f.key}`);

    const qb = L.card5 ? L.card5.rows.find((r) => /^T4 Player 00/.test(r.label)) : null;
    ok('live: week 5’s preview is Team 4’s fifteen players', !!L.card5 && /^Team 4 · Week 5$/.test(L.card5.ident) && L.card5.rows.length === 15, L.card5 && `${L.card5.ident} ${L.card5.rows.length}`);
    ok('live: the QB is worth 5.2 then, by hand', !!qb && qb.value === '5.2', qb && qb.value);
    ok('live: the rows add up, to the figure the maths suite gives for that copy', adds(L.card5) && t10(L.card5.total) === t10(L.want5), L.card5 && `${L.card5.total} vs ${L.want5}`);
    ok('live: week 6 is its own figure', (f.points.find((p) => p.week === 6) || {}).label === `Team 4, week 6: ${Number(L.want6).toFixed(1)}`, (f.points.find((p) => p.week === 6) || {}).label);
    ok('live: now is today’s squad at today’s Values (31.5)', !!L.cardNow && /^Team 4 · Week 8 \(now\)$/.test(L.cardNow.ident) && L.cardNow.total === '31.5' && adds(L.cardNow) &&
      L.cardNow.rows[0].value === '4.2', L.cardNow && `${L.cardNow.ident} ${L.cardNow.total}`);
  }

  if (!L.boot) {
    ok('live: Sync now reads the league again and draws it again', L.refresh.redrawn >= 1 && L.after.hasSvg && L.after.points.map((p) => p.week).join() === '5,6,8',
      `${JSON.stringify(L.refresh)} / ${L.after.points.map((p) => p.week).join()}`);
    ok('live: and the graph on show never goes blank while the same league is re-read', L.refresh.blanked === 0, JSON.stringify(L.refresh));
  }

  // A pick of "nobody" on a real league is kept, never overridden by your own team.
  const N = run('live', { FF_VALUE: JSON.stringify(FF_VALUE), TV_PICK: '"none"' });
  ok('live: a saved pick of nobody opens with every team equal', !N.boot && N.first.chips.length === 10 && N.first.chips.every((c) => !c.on) && N.first.points.length === 30,
    N.boot || `${N.first.points.length}`);

  console.log(`team-value-check: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exit(fails.length ? 1 : 0);
}
