// The Playoffs page's Bracket and Team guide boxes (Tim, 2026-11-29): boots
// playoffs.html with its real module on the sample league, taps it, and checks
// what is on screen against the engine, worked out here from the same data:
//
//   - the bracket draws: one column per round and a champion, seeds once each,
//     byes for the top seeds; "Gets here" in round one is the Teams table's
//     Playoffs % and the champion's figure is forecast.js's Title %;
//   - a pick marks the two teams, changes the figures downstream to exactly
//     the run with that result fixed, and leaves the Teams table alone;
//   - the other team swaps it, the same team again clears it, and "Clear picks"
//     puts back the screen there was, character for character;
//   - the Team guide shows both tables, its figures are bracket.js's for the
//     picked team, they follow the picks, and the picker changes the team;
//   - no network call, no console error.
//
// The maths itself is tests/test-bracket.mjs. Run from tests/:
//   node playoffs-bracket-check.mjs

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO } from './repo.mjs';

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const done = () => {
  console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
  process.exit(fail ? 1 : 0);
};

// ------------------------------------------------------------- the harness
const PAGE = 'playoffs.html';
const { window, document } = parseHTML(readFileSync(path.join(REPO, PAGE), 'utf8'));
const TableProto = Object.getPrototypeOf(document.createElement('table'));
const kids = (el, tag) => (el ? Array.from(el.children).filter((c) => c.tagName === tag) : []);
Object.defineProperty(TableProto, 'tBodies', { configurable: true, get() { return kids(this, 'TBODY'); } });
Object.defineProperty(TableProto, 'tHead', { configurable: true, get() { return kids(this, 'THEAD')[0] || null; } });
Object.defineProperty(TableProto, 'rows', {
  configurable: true,
  get() {
    const r = [];
    const h = kids(this, 'THEAD')[0];
    if (h) r.push(...kids(h, 'TR'));
    for (const b of kids(this, 'TBODY')) r.push(...kids(b, 'TR'));
    return r;
  },
});
const RowProto = Object.getPrototypeOf(document.createElement('tr'));
Object.defineProperty(RowProto, 'cells', {
  configurable: true,
  get() { return Array.from(this.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH'); },
});
window.location = { href: `http://localhost/${PAGE}`, origin: 'http://localhost', pathname: `/${PAGE}`, search: '', hash: '' };
window.postMessage = () => {};
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
const fetchCalls = [];
Object.assign(globalThis, {
  window, document, localStorage, location: window.location,
  fetch: async (url) => { fetchCalls.push(String(url)); throw new Error(`unexpected network call: ${url}`); },
  HTMLElement: window.HTMLElement, CustomEvent: window.CustomEvent, Event: window.Event, Node: window.Node,
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  cancelAnimationFrame: (id) => clearTimeout(id),
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
});
window.localStorage = localStorage;
const errors = [];
const origError = console.error;
console.error = (...a) => { errors.push(a.join(' ')); };

const $ = (id) => document.getElementById(id);
const all = (sel, root = document) => [...root.querySelectorAll(sel)];
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

ok(Boolean($('poBracket')) && Boolean($('poGuide')), 'the page has the Bracket and Team guide boxes');
if (!$('poBracket') || !$('poGuide')) done();

await import(pathToFileURL(path.join(REPO, 'js/playoffs-page.js')).href);

// Settled: the Teams table has its teams, the bracket its rounds.
for (let i = 0; i < 200; i++) {
  const r = all('#poTeams tbody tr');
  if (r.length && r.every((tr) => tr.getAttribute('data-team') !== null) && all('#poBracket .br-round').length) break;
  await new Promise((res) => setTimeout(res, 50));
}
// The short manager names arrive with the player list's file.
for (let i = 0; i < 20; i++) await new Promise((res) => setTimeout(res, 10));

// ----------------------------------------------- the same answer, worked out here
const capture = await import(pathToFileURL(path.join(REPO, 'js/capture.js')).href);
const forecast = await import(pathToFileURL(path.join(REPO, 'js/forecast.js')).href);
const bracket = await import(pathToFileURL(path.join(REPO, 'js/bracket.js')).href);
const demoRosters = await import(pathToFileURL(path.join(REPO, 'js/demo-rosters.js')).href);
const { generateDemoLeague } = await import(pathToFileURL(path.join(REPO, 'js/demo.js')).href);
const { firstNames } = await import(pathToFileURL(path.join(REPO, 'js/playoffs-players.js')).href);
const { FLAT_LIST_MAX, updateBracket } = await import(pathToFileURL(path.join(REPO, 'js/playoffs-bracket.js')).href);

const data = capture.normalizeSchedule(demoRosters.generateDemoSchedule(), { isDemo: true });
const byKey = new Map(generateDemoLeague().games.map((g) => [`${g.week}:${g.homeId}`, g]));
for (const g of data.games) {
  const s = byKey.get(`${g.week}:${g.homeId}`);
  if (s && s.awayId === g.awayId) { g.homeProjected = s.homeProjected; g.awayProjected = s.awayProjected; }
}
const asOf = demoRosters.DEMO_CURRENT_WEEK;
const weeks = capture.playoffWeeks(data);
const weekTeams = new Map(weeks.map((w) => [w, demoRosters.generateDemoWeekRosters(w).teams]));
const proj = capture.buildProjection(data, weekTeams, null).proj;
const spread = capture.leagueSpread(data, (g) => g.week < asOf, null);
const inputs = capture.simulationInputs({ data, isRemaining: (g) => g.week >= asOf, proj, sigma: spread.sigma });
const RUN = { runs: 10000, seed: 20260901 };
// The page's own odds, made the way the Teams table's check makes them.
const plain = forecast.simulateSeason({
  teamIds: inputs.teamIds, banked: inputs.banked, games: inputs.games, sigma: inputs.sigma,
  ...RUN, playoff: inputs.playoff,
});
const plainOf = new Map(plain.teams.map((t) => [t.teamId, t]));
const base = bracket.runBracket(inputs, RUN);
const baseView = bracket.bracketView(base);
const nameOf = new Map(data.teams.map((t) => [t.id, t.name]));
const short = firstNames(data.teams);
const pct = (p) => {
  const v = p * 100;
  if (v > 0 && v < 0.5) return '<1%';
  if (v < 100 && v >= 99.5) return '>99%';
  return `${Math.round(v)}%`;
};
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;
const field = capture.playoffTeams(data);
const byes = plain.playoff.byes;
const rounds = plain.playoff.rounds;

// What the screen says, in a shape that can be compared.
const screen = () => all('#poBracket .br-round').map((col) => ({
  head: text(col.querySelector('.br-head')),
  games: all('.br-match', col).map((m) => all('.br-team', m).map((row) => ({
    id: Number(row.getAttribute('data-team')),
    button: row.tagName === 'BUTTON',
    cls: row.getAttribute('class'),
    cells: [...row.children].map((c) => text(c)),
  }))),
}));
// PROJ (Tim, 2026-11-30: "show what each team is proj each week so you know
// what you're up against"): the Teams table's own cell for that team in that
// round's week — the same text, end-of-scale mark and colour step.
const heatCls = (el) => (el?.getAttribute('class') || '').split(/\s+/).filter((c) => /^heat/.test(c)).sort().join(' ');
const teamsRow = (id) => all('#poTeams tbody tr').find((tr) => Number(tr.getAttribute('data-team')) === id);
const fromTeams = (week, id) => {
  const td = teamsRow(id)?.cells[3 + weeks.indexOf(week)];
  return { text: text(td), cls: heatCls(td) };
};
// The same from the page's one function for the figure (`weekFigures`).
const fromFigures = (fig) => (week, id) => {
  const f = fig(week, id);
  return f ? { text: f.text + (f.heat && f.heat.mark ? ` ${f.heat.mark}` : ''), cls: heatCls({ getAttribute: () => (f.heat ? f.heat.cls : '') }) }
    : { text: '—', cls: '' };
};
// The same shape from a bracket.js view.
const wanted = (view, projOf = fromTeams) => {
  const cols = view.rounds.map((r, round) => ({
    head: `${round === rounds - 1 ? 'Final' : round === rounds - 2 ? 'Semi-finals' : `Round ${round + 1}`} · Wk ${r.week} Proj Gets here Wins`,
    games: r.matches.map((m) => [m.a, m.b].filter(Boolean).map((s) => ({
      id: s.teamId,
      button: !m.bye && !m.locked,
      cells: [String(s.seed), nameOf.get(s.teamId), m.bye ? '' : projOf(r.week, s.teamId).text, pct(s.reach),
        m.bye ? 'bye' : s.state === 'in' ? '✓' : s.state === 'out' ? '✕' : pct(s.win)],
    }))),
  }));
  cols.push({
    head: 'Champion Title',
    games: [[{ id: view.champion.teamId, button: false,
      cells: [String(view.champion.seed), nameOf.get(view.champion.teamId), pct(view.champion.reach)] }]],
  });
  return cols;
};
const same = (got, want, what) => {
  const strip = (cols) => cols.map((c) => ({ head: c.head.replace(/\s+/g, ''), games: c.games.map((g) => g.map(({ id, button, cells }) => ({ id, button, cells }))) }));
  const a = JSON.stringify(strip(got)), b = JSON.stringify(strip(want));
  ok(a === b, what, a === b ? '' : `\n   got  ${a.slice(0, 700)}\n   want ${b.slice(0, 700)}`);
};
// Everything a reader sees in the two boxes, without the preview keys (those
// are handed out afresh on every draw).
const snapshot = () => ['poBracket', 'poSeedTable', 'poRootTable', 'poGuideKey', 'poBracketNote', 'poGuideNote']
  .map((id) => $(id).innerHTML.replace(/ data-pop="[^"]*"/g, '')).join('\n@@\n');
const tap = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true }));
const rowOf = (round, teamId) => $('poBracket').querySelector(`.br-round[data-round="${round}"] .br-team[data-team="${teamId}"]`);
// Every team row of every round: its Proj cell is the Teams table's cell for
// that team in that round's week (figure, mark and colour step); a bye week
// shows nothing.
function checkProj(view, what, projOf = fromTeams) {
  let seen = 0;
  view.rounds.forEach((r, round) => r.matches.forEach((m) => [m.a, m.b].filter(Boolean).forEach((s) => {
    const cell = rowOf(round, s.teamId)?.children[2];
    const at = `${what}: round ${round + 1} (wk ${r.week}) ${nameOf.get(s.teamId)}`;
    if (m.bye) return ok(text(cell) === '' && heatCls(cell) === '', `${at}: sitting out, so no projection`, text(cell));
    const want = projOf(r.week, s.teamId);
    seen++;
    ok(Boolean(cell) && text(cell) === want.text, `${at}: Proj is the Teams table’s figure for that week`, `${text(cell)} vs ${want.text}`);
    ok(heatCls(cell) === want.cls, `${at}: and its colour step`, `${heatCls(cell)} vs ${want.cls}`);
  })));
  return seen;
}

// ------------------------------------------------------------ 1. it draws
ok(fetchCalls.length === 0, 'no network call on the sample league', fetchCalls[0]);
ok(field === 6 && byes === 2 && rounds === 3, 'the sample league: 6 teams make it, 2 byes, 3 rounds', `${field}/${byes}/${rounds}`);
const first = screen();
ok(first.length === rounds + 1, `${rounds} round columns and a champion`, String(first.length));
same(first, wanted(baseView), 'with no picks the bracket on screen is bracket.js’s view of the page’s own run');
const r1 = first[0].games.flat();
ok(JSON.stringify(r1.map((t) => Number(t.cells[0])).sort()) === JSON.stringify([1, 2, 3, 4, 5, 6]), 'round one shows seeds 1 to 6, each once');
ok(new Set(r1.map((t) => t.id)).size === field, 'no team is drawn twice in round one');
ok(first[0].games.filter((g) => g.length === 1).length === byes, `${byes} byes in round one`);
ok(first[0].games.filter((g) => g.length === 1).every((g) => Number(g[0].cells[0]) <= byes && g[0].cells[4] === 'bye' && !g[0].button),
  'the byes are the top seeds, say “bye” and cannot be tapped');
// Proj: what each team is projected that round's week, off the Teams table.
ok(first.slice(0, rounds).every((c) => /Proj/.test(c.head)) && !/Proj/.test(first[rounds].head), 'every round has a Proj column; the champion slot has none');
ok(checkProj(baseView, 'no picks') === baseView.rounds.reduce((n, r) => n + r.matches.reduce((k, m) => k + (m.bye ? 0 : 2), 0), 0),
  'every team in a game has a projection checked');
baseView.rounds.forEach((r) => r.matches.forEach((m) => [m.a, m.b].filter(Boolean).forEach((s) => {
  const v = proj.get(r.week).get(s.teamId);
  ok(fromTeams(r.week, s.teamId).text.split(' ')[0] === v.toFixed(1), `${nameOf.get(s.teamId)} wk ${r.week}: the Teams table’s cell is the best-lineup projection`, `${fromTeams(r.week, s.teamId).text} vs ${v.toFixed(1)}`);
})));
ok(new Set(baseView.rounds.map((r) => r.week)).size === rounds && baseView.rounds.every((r) => weeks.includes(r.week)), 'each round is its own playoff week of the Teams table');
// And they are the two figures "Wins" is made of: the game the simulation plays.
baseView.rounds.forEach((r) => r.matches.filter((m) => !m.bye).forEach((m) => {
  const p = forecast.winProbability(proj.get(r.week).get(m.a.teamId), proj.get(r.week).get(m.b.teamId), inputs.sigma);
  ok(Math.abs(m.a.win - p) < 1e-12 && Math.abs(m.b.win - (1 - p)) < 1e-12,
    `wk ${r.week} ${nameOf.get(m.a.teamId)} v ${nameOf.get(m.b.teamId)}: “Wins” is the chance from the two projections shown`, `${m.a.win} vs ${p}`);
}));
{
  // Not one number repeated: a team reaching two rounds shows each week's own figure.
  const two = baseView.rounds[1].matches.flatMap((m) => [m.a, m.b]).find((s) => baseView.rounds[0].matches.some((m) => !m.bye && [m.a, m.b].some((x) => x.teamId === s.teamId)));
  ok(Boolean(two) && proj.get(weeks[0]).get(two.teamId).toFixed(1) !== proj.get(weeks[1]).get(two.teamId).toFixed(1) &&
    text(rowOf(0, two.teamId).children[2]) !== text(rowOf(1, two.teamId).children[2]),
  'a team drawn in two rounds shows a different projection in each (each week’s own)');
}
ok(first[0].games.filter((g) => g.length === 2).every((g) => g.every((t) => t.button)), 'every team in a real game is a button');
// Against the odds made WITHOUT the record, and against the Teams table itself.
const teamsCell = (id) => text(all('#poTeams tbody tr').find((tr) => Number(tr.getAttribute('data-team')) === id)?.cells[1]);
for (const t of r1) {
  ok(t.cells[3] === pct(plainOf.get(t.id).pPlayoffs), `${nameOf.get(t.id)}: “Gets here” in round one is forecast.js’s Playoffs %`, t.cells[3]);
  ok(teamsCell(t.id).startsWith(t.cells[3]), `${nameOf.get(t.id)}: and what the Teams table prints`, `${teamsCell(t.id)} vs ${t.cells[3]}`);
}
const champ = first[rounds].games[0][0];
ok(champ.cells[2] === pct(plainOf.get(champ.id).pTitle), 'the champion slot’s figure is forecast.js’s Title %', champ.cells[2]);
ok($('poBracketReset').hasAttribute('disabled'), '“Clear picks” is there and off with no picks');
ok(all('#poBracket .br-head .br-col').every((c) => (c.getAttribute('title') || '').length > 10), 'each bracket column says what it is on a press');
ok(all('#poBracket .br-team.me').length === 0, 'the sample league marks no team as the reader’s');
ok(all('#poBracket .br-team.in, #poBracket .br-team.out').length === 0, 'nothing is marked picked yet');
const initial = snapshot();
const teamsBefore = $('poTeams').innerHTML;

// ------------------------------------------------------------- 2. the guide
const pickerIds = all('#poGuideTeam option').map((o) => Number(o.getAttribute('value')));
ok(JSON.stringify(pickerIds) === JSON.stringify(data.teams.map((t) => t.id)), 'the picker lists every team');
const chosen = () => Number(all('#poGuideTeam option').find((o) => o.hasAttribute('selected'))?.getAttribute('value'));
ok(chosen() === data.teams[0].id, 'with no team of the reader’s (sample league) the guide opens on the first team', String(chosen()));
ok(!$('poGuide').hasAttribute('hidden') && $('poGuideEmpty').hasAttribute('hidden'), 'both guide tables are shown');

function checkGuide(sim, teamId, what, gamesLeft = inputs.games.length) {
  const who = `${what}, ${nameOf.get(teamId)}`;
  const seeds = bracket.seedGuide(sim, teamId);
  const rows = all('#poSeedTable tbody tr');
  ok(JSON.stringify(all('#poSeedTable thead th').map(text)) === JSON.stringify(['Seed', 'Chance', 'Title from there', 'Seasons']), `${who}: best-position columns`);
  ok(rows.length === field + 1, `${who}: a row per seed and one for missing`, String(rows.length));
  let sum = 0, total = 0, title = 0;
  rows.forEach((tr, i) => {
    const want = seeds.rows[i];
    const cells = tr.cells.map(text);
    const label = want.seed === null ? 'Miss' : String(want.seed);
    ok(cells[0] === label + (want.seed !== null && want.seed === seeds.best ? ' best' : ''), `${who}: seed row ${label}`, cells[0]);
    ok(cells[1] === (want.seasons ? pct(want.p) : '—'), `${who}: seed ${label} chance`, cells[1]);
    ok(cells[2] === (want.seasons ? pct(want.title) : '—'), `${who}: seed ${label} title chance from there`, cells[2]);
    ok(cells[3] === want.seasons.toLocaleString('en-US'), `${who}: seed ${label} seasons counted`, cells[3]);
    if (want.seed !== null) sum += Number(tr.cells[1].getAttribute('data-v'));
    total += Number(cells[3].replace(/,/g, ''));
    if (want.seasons) title += Number(tr.cells[1].getAttribute('data-v')) * Number(tr.cells[2].getAttribute('data-v'));
  });
  const mine = sim.teams.find((t) => t.teamId === teamId);
  ok(Math.abs(sum - mine.pPlayoffs) < 1e-9, `${who}: the seed chances on screen add up to their Playoffs %`, `${sum} vs ${mine.pPlayoffs}`);
  ok(total === 10000, `${who}: the seasons on screen add up to 10,000`, String(total));
  ok(Math.abs(title - mine.pTitle) < 1e-9, `${who}: title-from-there weighted by chance is their Title %`, `${title} vs ${mine.pTitle}`);
  ok(all('#poSeedTable tr.best').length === (seeds.best === null ? 0 : 1), `${who}: at most one seed marked best`);
  // THE METERS (docs/visuals-plan.md, 2026-12-09): under each chance, a bar as
  // long as the chance the guide itself computed; none where nothing happened.
  const widthOf = (el) => (el ? parseFloat((el.getAttribute('style') || '').match(/width:([\d.]+)%/)?.[1]) : null);
  seeds.rows.forEach((want, i) => {
    const tr = all('#poSeedTable tbody tr')[i];
    const [m1, m2] = [1, 2].map((c) => tr.cells[c].querySelector('.mv-meter > span'));
    if (!want.seasons) { ok(!m1 && !m2, `${who}: no meter for a seed never reached`); return; }
    ok(Math.abs(widthOf(m1) - Math.min(100, want.p * 100)) < 0.01, `${who}: seed ${want.seed ?? 'Miss'} chance meter`, `${widthOf(m1)} vs ${want.p * 100}`);
    ok(Math.abs(widthOf(m2) - Math.min(100, want.title * 100)) < 0.01, `${who}: seed ${want.seed ?? 'Miss'} title meter`, `${widthOf(m2)} vs ${want.title * 100}`);
  });

  const roots = bracket.rootGuide(sim, teamId);
  const rrows = all('#poRootTable tbody tr');
  ok(JSON.stringify(all('#poRootTable thead th').map(text)) === JSON.stringify(['Wk', 'Root for', 'Title', 'Playoffs', 'Bye']), `${who}: root-for columns`);
  ok(roots.rows.length === gamesLeft, `${who}: the guide weighs every regular-season game left (${gamesLeft})`, String(roots.rows.length));
  if (gamesLeft === 0) {
    ok(rrows.length === 1 && /regular season is over/.test(text(rrows[0])), `${who}: with no game left the table says so`, text(rrows[0]));
    return { seeds, roots };
  }
  // Games that change nothing: each listed while they are few, else counted
  // in one last line.
  const flat = roots.rows.filter((r) => r.root === null);
  const fold = flat.length > FLAT_LIST_MAX;
  const listed = fold ? roots.rows.filter((r) => r.root !== null) : roots.rows;
  ok(rrows.length === listed.length + (fold ? 1 : 0), `${who}: a row per game listed${fold ? ', and one for the rest' : ''}`, `${rrows.length} vs ${listed.length}`);
  if (fold) {
    const last = rrows.pop().cells.map(text);
    ok(last[1] === `${flat.length} other games` && last[2] === 'doesn’t matter', `${who}: the ${flat.length} games that change nothing are one line`, JSON.stringify(last));
  }
  // THE SWING BARS: each change that clears the noise, on one scale = the
  // largest such change in the guide; green up from the middle, red down.
  {
    const KEYS = ['title', 'playoffs', 'bye'];
    const big = Math.max(...listed.flatMap((r) => KEYS.map((k) => (r[k] && r[k].matters ? Math.abs(r[k].points) : 0))));
    let seen = 0;
    listed.forEach((want, i) => {
      if (want.root === null) return;
      KEYS.forEach((k, j) => {
        const bar = rrows[i].cells[2 + j].querySelector('.mv-swing > span');
        const f = want[k];
        if (!f.matters) { ok(!bar, `${who}: no swing bar inside the noise`); return; }
        const w = parseFloat(bar.getAttribute('style').match(/width:([\d.]+)%/)[1]);
        ok(Math.abs(w - (Math.abs(f.points) / big) * 50) < 0.01, `${who}: wk ${want.week} ${k} swing bar`, `${w} vs ${f.points} of ${big}`);
        ok(bar.classList.contains(f.points > 0 ? 'up' : f.points < 0 ? 'down' : 'zero'), `${who}: swing colour`);
        seen++;
      });
    });
    ok(seen > 0 || big === 0, `${who}: some swing bar was checked`);
  }
  const sn = (id) => short.get(String(id));
  let ownSeen = 0, afterOwn = false, orderOk = true;
  rrows.forEach((tr, i) => {
    const want = listed[i];
    const cells = tr.cells.map(text);
    const at = `${who}: wk ${want.week} ${sn(want.homeId)} v ${sn(want.awayId)}`;
    ok(cells[0] === String(want.week), `${at}: week`, cells[0]);
    if (want.own) { ownSeen++; if (afterOwn) orderOk = false; } else afterOwn = true;
    if (want.root === null) {
      ok(cells[1] === `${sn(want.homeId)} v ${sn(want.awayId)}` && cells[2] === 'doesn’t matter' && cells.length === 3,
        `${at}: inside the noise, so “doesn’t matter”`, JSON.stringify(cells));
      return;
    }
    const rootId = want.root === 'home' ? want.homeId : want.awayId;
    const otherId = want.root === 'home' ? want.awayId : want.homeId;
    ok(cells[1] === (want.own ? `Win v ${sn(otherId)}` : `${sn(rootId)} over ${sn(otherId)}`), `${at}: who to root for`, cells[1]);
    ['title', 'playoffs', 'bye'].forEach((k, j) => {
      const f = want[k];
      const a = f.side === 'home' ? want.home : want.away;
      const b = f.side === 'home' ? want.away : want.home;
      // The printed difference is its two printed ends subtracted.
      ok(f.points === Math.round(a[k] * 100) - Math.round(b[k] * 100), `${at}: ${k} difference is its rounded ends subtracted`);
      ok(cells[2 + j] === (f.matters ? signed(f.points) : '—'), `${at}: ${k} figure`, cells[2 + j]);
    });
  });
  ok(ownSeen === roots.rows.filter((r) => r.own).length && orderOk, `${who}: their own games come first`);
  return { seeds, roots };
}
const g0 = checkGuide(base, data.teams[0].id, 'no picks');
ok(g0.roots.rows.some((r) => r.own), 'the first team has a game of its own left');
ok(!$('poGuideKey').hasAttribute('hidden') && text($('poGuideKey')).length > 0, 'the guide has its one-line key');
ok(all('#poGuide [data-pop]').length > 0, 'the guide’s figures open a preview with both ends');

// --------------------------------------------------------------- 3. a pick
// The underdog of the first real game in round one: the pick that moves most.
const game = baseView.rounds[0].matches.find((m) => !m.bye);
const dog = game.a.win < game.b.win ? game.a : game.b;
const fav = dog === game.a ? game.b : game.a;
tap(rowOf(0, dog.teamId));
const choice1 = bracket.toggleChoice({}, 0, game.index, dog.teamId);
const picks1 = bracket.bracketView(base, choice1).picks;
ok(picks1.length === 2, 'one pick is two fixed results: one team wins, the other loses');
const sim1 = bracket.runBracket(inputs, { ...RUN, picks: picks1 });
const view1 = bracket.bracketView(sim1, choice1);
const after1 = screen();
same(after1, wanted(view1), 'after a pick the bracket on screen is the run with that result fixed');
ok(/\bin\b/.test(rowOf(0, dog.teamId).getAttribute('class')) && rowOf(0, dog.teamId).getAttribute('aria-pressed') === 'true', 'the team tapped is marked as moving on');
ok(/\bout\b/.test(rowOf(0, fav.teamId).getAttribute('class')), 'the other team is marked out');
ok(!$('poBracketReset').hasAttribute('disabled'), '“Clear picks” comes on');
const next = rowOf(1, dog.teamId);
ok(Boolean(next), 'the picked team is drawn in the next round');
ok(text(next.children[3]) === pct(plainOf.get(dog.teamId).pPlayoffs), 'they reach the next round as often as they make the playoffs', text(next?.children[3]));
// What you are up against: the lower seed moved on shows ITS projection for
// the next round's week, the Teams table's cell.
const lowSeed = dog.seed > fav.seed ? dog : fav;
let lowSeedSeen = false;
const movedOn = (team, view, what) => {
  const cell = rowOf(1, team.teamId)?.children[2];
  ok(text(cell) === fromTeams(view.rounds[1].week, team.teamId).text && text(cell).split(' ')[0] === proj.get(weeks[1]).get(team.teamId).toFixed(1),
    `${what}: seed ${team.seed} moved on shows its own projection for the next round’s week`, text(cell));
  if (team === lowSeed) lowSeedSeen = true;
};
movedOn(dog, view1, 'one pick');
checkProj(view1, 'one pick');
ok(!all('#poBracket .br-round').slice(1).some((col) => col.querySelector(`.br-team[data-team="${fav.teamId}"]`)), 'the team marked out is drawn in no later round');
ok(sim1.teams.find((t) => t.teamId === fav.teamId).pTitle === 0, 'and their title chance is 0');
ok(Math.abs(sim1.teams.reduce((a, t) => a + t.pTitle, 0) - 1) < 1e-9, 'title chances still add up to 100%');
ok(JSON.stringify(after1.slice(1)) !== JSON.stringify(first.slice(1)), 'the pick changed figures downstream');
ok(JSON.stringify(after1[0].games.flat().map((t) => t.cells[3])) === JSON.stringify(first[0].games.flat().map((t) => t.cells[3])),
  'the pick left round one’s playoff chances alone');
ok(JSON.stringify(after1[0].games.flat().map((t) => t.cells[2])) === JSON.stringify(first[0].games.flat().map((t) => t.cells[2])),
  'and round one’s projections');
ok($('poTeams').innerHTML === teamsBefore, 'and the Teams table alone');
checkGuide(sim1, data.teams[0].id, 'one pick');
ok(snapshot() !== initial, 'the screen is no longer the first one');

// The other team instead: the pick swaps.
tap(rowOf(0, fav.teamId));
const choice2 = bracket.toggleChoice(choice1, 0, game.index, fav.teamId);
const sim2 = bracket.runBracket(inputs, { ...RUN, picks: bracket.bracketView(base, choice2).picks });
same(screen(), wanted(bracket.bracketView(sim2, choice2)), 'tapping the other team swaps the pick');
ok(/\bin\b/.test(rowOf(0, fav.teamId).getAttribute('class')) && /\bout\b/.test(rowOf(0, dog.teamId).getAttribute('class')), 'the marks swap with it');
movedOn(fav, bracket.bracketView(sim2, choice2), 'the other team');
checkProj(bracket.bracketView(sim2, choice2), 'the other team');
ok(lowSeedSeen && lowSeed.seed === Math.max(dog.seed, fav.seed), 'the lower seed of the game was moved on and its next-round projection checked', `seed ${lowSeed.seed}`);
ok(proj.get(weeks[1]).get(dog.teamId).toFixed(1) !== proj.get(weeks[1]).get(fav.teamId).toFixed(1),
  'the two teams of that game are projected differently the next week, so the swap changed the figure the next opponent faces');
// The same team again: cleared.
tap(rowOf(0, fav.teamId));
ok(snapshot() === initial, 'tapping the picked team again clears it: the first screen, character for character');
ok($('poBracketReset').hasAttribute('disabled'), '“Clear picks” goes off again');

// Two picks, one in a later round, then undo all.
tap(rowOf(0, dog.teamId));
const semi = bracket.bracketView(sim1, choice1).rounds[1].matches.find((m) => m.a.teamId === dog.teamId || m.b.teamId === dog.teamId);
tap(rowOf(1, dog.teamId));
const choice3 = bracket.toggleChoice(choice1, 1, semi.index, dog.teamId);
const picks3 = bracket.bracketView(base, choice3).picks;
ok(picks3.length === 4, 'two picks are four fixed results');
const sim3 = bracket.runBracket(inputs, { ...RUN, picks: picks3 });
same(screen(), wanted(bracket.bracketView(sim3, choice3)), 'two picks: the bracket is the run with both fixed');
ok(Boolean(rowOf(2, dog.teamId)), 'the team moved on twice is drawn in the final');
ok(text(rowOf(2, dog.teamId).children[2]).split(' ')[0] === proj.get(weeks[2]).get(dog.teamId).toFixed(1), 'with its projection for the final’s week', text(rowOf(2, dog.teamId).children[2]));
checkProj(bracket.bracketView(sim3, choice3), 'two picks');
checkGuide(sim3, data.teams[0].id, 'two picks');
tap($('poBracketReset'));
ok(snapshot() === initial, '“Clear picks” puts the first screen back, character for character');
ok($('poBracketReset').hasAttribute('disabled'), 'and goes off');
ok($('poTeams').innerHTML === teamsBefore, 'the Teams table never moved');

// ------------------------------------------------------------ 4. the picker
const other = data.teams[data.teams.length - 1].id;
const sel = $('poGuideTeam');
all('option', sel).forEach((o) => {
  if (Number(o.getAttribute('value')) === other) o.setAttribute('selected', '');
  else o.removeAttribute('selected');
});
ok(Number(sel.value) === other, 'the harness picked another team', String(sel.value));
sel.dispatchEvent(new window.Event('change', { bubbles: true }));
ok(chosen() === other, 'the picker keeps the team chosen');
checkGuide(base, other, 'picker');
// A pick now moves THIS team's guide, and clearing puts it back.
const guideBefore = $('poSeedTable').innerHTML.replace(/ data-pop="[^"]*"/g, '');
tap(rowOf(0, dog.teamId));
ok(chosen() === other, 'a pick does not change whose guide it is');
checkGuide(sim1, other, 'picker + pick');
tap($('poBracketReset'));
ok($('poSeedTable').innerHTML.replace(/ data-pop="[^"]*"/g, '') === guideBefore, 'clearing the pick puts that team’s guide back');

// ------------------------------------------- 5. the last two weeks, own team
// What the page hands over late in a season, handed over here: the sample
// league with two weeks left, read as a real league whose reader has a team.
const htmlPct = (p) => pct(p).replace('<', '&lt;').replace('>', '&gt;');
const inputsAt = (week) => capture.simulationInputs({
  data, isRemaining: (g) => g.week >= week, proj, sigma: capture.leagueSpread(data, (g) => g.week < week, null).sigma,
});
// The page's one function for a team's week figure, as it hands it over.
const { weekFigures } = await import(pathToFileURL(path.join(REPO, 'js/playoffs-page.js')).href);
ok(typeof weekFigures === 'function', 'the page has one function for a team’s playoff-week figure');
const figures = (p) => (typeof weekFigures === 'function' ? weekFigures(data.teams, p, weeks) : () => null);
const hand = (d, inp, sim, key, myTeamId, message = '', fig = figures(proj)) => updateBracket({
  data: d, inputs: inp ? { ...inp, key } : null, sim, myTeamId, message, runs: RUN.runs, seed: RUN.seed, pct: htmlPct, proj: fig,
});
{
  // That function IS the Teams table: every cell of its week columns.
  const fig = fromFigures(figures(proj));
  let n = 0;
  for (const t of data.teams) for (const w of weeks) {
    const a = fig(w, t.id), b = fromTeams(w, t.id);
    n++;
    ok(a.text === b.text && a.cls === b.cls, `${nameOf.get(t.id)} wk ${w}: the page’s function gives the Teams table’s cell`, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  }
  ok(n === data.teams.length * weeks.length, 'every Teams-table week cell compared');
}
{
  const late = inputsAt(weeks[0] - 2);
  ok(late.games.length === 10, 'two weeks left in the sample league is ten games', String(late.games.length));
  const sim = bracket.runBracket(late, RUN);
  const view = bracket.bracketView(sim);
  const mine = view.seeds[0].teamId;
  hand({ ...data, isDemo: false, leagueName: 'Two weeks left' }, late, sim, 'late', mine);
  same(screen(), wanted(view), 'LATE: the bracket is the run handed over');
  checkProj(view, 'LATE');
  ok(chosen() === mine, 'LATE: the guide opens on the reader’s own team', String(chosen()));
  const meRows = all('#poBracket .br-team.me');
  ok(meRows.length >= 1 && meRows.every((r) => Number(r.getAttribute('data-team')) === mine), 'LATE: their team is marked in the bracket, and only theirs');
  ok($('poBracketReset').hasAttribute('disabled'), 'LATE: a new league starts with no picks');
  const g = checkGuide(sim, mine, 'LATE', 10);
  const flat = g.roots.rows.filter((r) => r.root === null).length;
  ok(flat > 0 && flat <= FLAT_LIST_MAX && all('#poRootTable tr.flat').length === flat && all('#poRootTable tr.fold').length === 0,
    'LATE: the games that change nothing are each listed', `${flat} flat, ${all('#poRootTable tr.flat').length} rows`);
  ok(all('#poRootTable tr.own').length === 2, 'LATE: their own two games lead the table');
}

// ------------------------------------- 6. the playoffs under way: real results
{
  const over = inputsAt(weeks[0]);
  ok(over.games.length === 0, 'the regular season over: no game left');
  const realView = bracket.bracketView(bracket.runBracket(over, RUN));
  const played = realView.rounds[0].matches.filter((m) => !m.bye);
  // Round one final: the first game to its first team, the second to its second.
  const playoffGames = played.map((m, i) => ({
    week: weeks[0], homeId: m.a.teamId, awayId: m.b.teamId, homeScore: 100 + i, awayScore: 100 - i + 2 * i * i,
    played: true, winner: i === 0 ? 'home' : 'away', tier: 'WINNERS_BRACKET',
  }));
  const winners = [played[0].a.teamId, played[1].b.teamId];
  // As the page reads it then: the decided week's projection is gone.
  const inp = { ...over, playoff: { ...over.playoff, proj: new Map([...over.playoff.proj].filter(([w]) => w !== weeks[0])) } };
  const d = { ...data, isDemo: false, leagueName: 'Playoffs under way', playoffGames };
  const locks = bracket.locksFrom(playoffGames, inp.playoff.weeks);
  ok(locks.results.length === 2 && locks.decided.length === 1, 'two real results, one round decided');
  // The page's projections then: none for the decided week, as its Teams table.
  const figReal = figures(inp.playoff.proj);
  const realProj = fromFigures(figReal);
  hand(d, inp, null, 'over', winners[0], 'The regular season is decided: nothing left to play out.', figReal);
  const sim = bracket.runBracket(inp, { ...RUN, locks });
  const view = bracket.bracketView(sim, {}, locks);
  same(screen(), wanted(view, realProj), 'REAL: the bracket is drawn from the real results, with no odds from the page');
  checkProj(view, 'REAL', realProj);
  ok(view.rounds[0].matches.filter((m) => !m.bye).every((m) => [m.a, m.b].every((s) => text(rowOf(0, s.teamId).children[2]) === '—')),
    'REAL: a week already played has no projection, so its rows show “—”');
  ok(view.rounds[1].matches.every((m) => [m.a, m.b].every((s) => /^\d+\.\d$/.test(text(rowOf(1, s.teamId).children[2]).split(' ')[0]))),
    'REAL: the next round shows each team’s projection');
  ok(all('#poBracket .br-round[data-round="0"] button').length === 0, 'REAL: a game already final cannot be tapped');
  ok(winners.every((id) => /\bin\b/.test(rowOf(0, id).getAttribute('class')) && text(rowOf(1, id).children[3]) === '100%'),
    'REAL: each real winner is marked and is in the next round for certain');
  ok($('poBracketReset').hasAttribute('disabled'), 'REAL: a real result is not a pick to clear');
  ok(all('#poBracket .br-round[data-round="1"] button').length === 4, 'REAL: the next round can still be picked');
  checkGuide(sim, winners[0], 'REAL', 0);
  const held = all('#poSeedTable tbody tr').filter((tr) => text(tr.cells[1]) === '100%');
  ok(held.length === 1 && text(held[0].cells[3]) === '10,000', 'REAL: their seed is certain: one row, every season');
  // A pick on top of the real results.
  tap(rowOf(1, winners[0]));
  const semi = view.rounds[1].matches.find((m) => m.a.teamId === winners[0] || m.b.teamId === winners[0]);
  const choice = bracket.toggleChoice({}, 1, semi.index, winners[0]);
  const picks = bracket.bracketView(sim, choice, locks).picks;
  const picked = bracket.runBracket(inp, { ...RUN, picks, locks });
  same(screen(), wanted(bracket.bracketView(picked, choice, locks), realProj), 'REAL: a pick in the next round sits on top of the real results');
  ok(!$('poBracketReset').hasAttribute('disabled'), 'REAL: and can be cleared');
  tap($('poBracketReset'));
  same(screen(), wanted(view, realProj), 'REAL: clearing it leaves the real results in place');
  // A page that hands over no projection function (nothing read yet): no figure, no error.
  updateBracket({ data: d, inputs: { ...inp, key: 'over' }, sim: null, myTeamId: winners[0], message: '', runs: RUN.runs, seed: RUN.seed, pct: htmlPct });
  ok(all('#poBracket .br-round[data-round="1"] .br-team').every((row) => text(row.children[2]) === '—'), 'with no projection handed over every row shows “—”');
  // Nothing known yet for a league: both boxes say what the Teams table says.
  hand({ ...data, isDemo: false, leagueName: 'Still reading' }, null, null, 'none', null, 'Reading ESPN’s projections…');
  ok(all('#poBracket .br-round').length === 0 && /Reading ESPN/.test(text($('poBracket'))), 'WAITING: the bracket box says it is still reading');
  ok($('poGuide').hasAttribute('hidden') && /Reading ESPN/.test(text($('poGuideEmpty'))), 'WAITING: so does the guide, with no table');
}

console.error = origError;
ok(errors.length === 0, 'no console error', errors.slice(0, 2).join(' | '));
ok(fetchCalls.length === 0, 'still no network call');

done();
