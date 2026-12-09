// The Player lab (Tim, 2026-12-01): boots player.html with its real module on
// the sample league, opened on a link (?p=<id>), and checks every display
// against the same sample data worked out here by plain loops:
//
//   - the link's player is the one shown; name, position, team, games;
//   - the usage log's rows are his decoded counts week by week, a week he sat
//     out is a dot, and Season is the row's own sum;
//   - the opportunity grid is the position's top twelve a game in order, his
//     row marked, the switch redraws it for another count;
//   - the four source shares come from the split and every weekly bar's card
//     adds up to that week's score;
//   - efficiency bars, the dots, the web and the boom/bust strip each carry
//     the figure js/usage.js gives, one mark per thing counted;
//   - a quarterback gets passing rows, a kicker the quiet line;
//   - displays 8 to 10 (snap share, targets and air yards, red zone and the
//     team split) off the sample league's made-up usage file, their counts
//     tied back to his decoded lines; the nflverse credit line in the foot;
//   - no network call and no console error.
//
// Run from tests/: node player-lab-check.mjs

import { parseHTML } from 'linkedom';
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO } from './repo.mjs';

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra !== '' ? ' — ' + extra : ''}`); }
};
const done = () => {
  console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
  process.exit(fail ? 1 : 0);
};

const PAGE = 'player.html';
const file = path.join(REPO, PAGE);
ok(existsSync(file), `${PAGE} exists`);
if (!existsSync(file)) done();

// ----------------------------------------------- the sample data, read here
const U = await import(pathToFileURL(path.join(REPO, 'js/usage.js')).href);
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
globalThis.localStorage = localStorage;
const demo = await import(pathToFileURL(path.join(REPO, 'js/demo-rosters.js')).href);
const WEEKS = [];
const seen = new Map();          // id -> { name, pos, team, wk: { week: { actual, projected } } }
for (let wk = 1; wk <= 18; wk += 1) {
  const all = demo.generateDemoWeekRosters(wk).teams.flatMap((t) => t.players);
  if (!all.some((p) => typeof p.actual === 'number')) continue;
  WEEKS.push(wk);
  for (const p of all) {
    if (!seen.has(p.playerId)) seen.set(p.playerId, { id: p.playerId, name: p.name, pos: p.position, wk: {} });
    seen.get(p.playerId).team = p.proTeam;
    seen.get(p.playerId).wk[wk] = { actual: p.actual, projected: p.projected };
  }
}
const playedOf = (m) => WEEKS.filter((wk) => m.wk[wk] && typeof m.wk[wk].actual === 'number' && !(m.wk[wk].actual === 0 && !m.wk[wk].projected));
const lineOf = (m, wk) => U.decodeLine(U.demoLine(m.pos, m.wk[wk].actual, m.id * 100 + wk));
const perGame = (m, of) => { const w = playedOf(m); return w.length ? w.reduce((a, wk) => a + of(lineOf(m, wk)), 0) / w.length : 0; };
const group = (pos) => [...seen.values()].filter((m) => m.pos === pos && playedOf(m).length >= 3);
// A running back with a week missed and a full season of carries; a receiver; a quarterback; a kicker.
const RB = group('RB').filter((m) => playedOf(m).length < WEEKS.length && playedOf(m).length >= 8)
  .sort((a, b) => perGame(b, (u) => u.car) - perGame(a, (u) => u.car))[0];
const QB = group('QB').sort((a, b) => playedOf(b).length - playedOf(a).length)[0];
const K = [...seen.values()].find((m) => m.pos === 'K');
ok(WEEKS.length === 13, 'the sample league has 13 finished weeks', WEEKS.length);
ok(Boolean(RB && QB && K), 'a running back with a missed week, a quarterback and a kicker to open');

// ------------------------------------------------------------- the harness
const html = readFileSync(file, 'utf8');
const { window, document } = parseHTML(html);
// linkedom's <select> has no settable value: the same stand-in as text-audit.mjs.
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
const RowProto = Object.getPrototypeOf(document.createElement('tr'));
Object.defineProperty(RowProto, 'cells', {
  configurable: true,
  get() { return Array.from(this.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH'); },
});
window.location = { href: `http://localhost/${PAGE}?p=${RB.id}`, origin: 'http://localhost', pathname: `/${PAGE}`, search: `?p=${RB.id}`, hash: '' };
window.history = { replaceState() {}, pushState() {} };
window.postMessage = () => {};
const fetchCalls = [];
Object.assign(globalThis, {
  window, document, location: window.location,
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

const page = await import(pathToFileURL(path.join(REPO, 'js/player-lab-page.js')).href);
const settle = async (test) => {
  for (let i = 0; i < 200; i++) { if (test()) return true; await new Promise((res) => setTimeout(res, 25)); }
  return false;
};
const $ = (id) => document.getElementById(id);
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
await settle(() => text($('labName')) === RB.name);
console.error = origError;

// ---------------------------------------------------------------- the page
ok(fetchCalls.length === 0, 'no network call on the sample league', fetchCalls[0]);
ok(errors.length === 0, 'no console error', errors.slice(0, 2).join(' | '));
// The redesign shell (2026-12-01): the group tab carries `here`, the page in
// the second row carries `active` (tests/nav-check.mjs pins the rest).
ok(document.querySelector('header.site nav a.here')?.getAttribute('href') === 'waivers.html', 'the nav marks Players (the lab sits under it)');
ok(document.querySelector('header.site nav.subnav a.active')?.getAttribute('href') === 'player.html', 'the second row marks Player lab');
ok(Boolean(document.querySelector('link[rel="stylesheet"][href="css/player-lab.css"]')), 'the lab stylesheet is linked');
ok(text($('modeBadge')) === 'Demo', 'badge says Demo');
ok(text($('pageSub')) === 'A generated sample league, weeks 1 to 13.', 'the sub line states the weeks', text($('pageSub')));
for (const id of ['lab-snaps', 'lab-air', 'lab-redzone']) {
  ok($(id) && !$(id).hasAttribute('hidden') && $(id).closest('#labBody') && $(id).querySelector('.lab-uquiet').hasAttribute('hidden'), `usage panel #${id} is shown, inside the grid, no quiet line`);
}
ok(text($('labCredit')) === 'Usage data: nflverse (CC-BY 4.0)', 'the page foot carries the nflverse credit line', text($('labCredit')));
ok([...store.keys()].every((k) => !k.startsWith('ff.lab.')), 'the sample league is never stored', [...store.keys()].join());

// ----------------------------------------------------------------- the hero
const games = playedOf(RB);
ok(text($('labName')) === RB.name, 'the link\'s player (?p=) is the one shown', text($('labName')));
ok(text($('labMeta')) === `RB · ${RB.team} · ${games.length} games`, 'position, team and games under the name', text($('labMeta')));
ok(!$('labBody').hasAttribute('hidden') && $('labQuiet').hasAttribute('hidden'), 'the graphs are shown, the quiet line is not');
const tiles = [...$('labTiles').children];
ok(tiles.length === 5, 'five tiles', tiles.length);
const sumOf = (m, of) => playedOf(m).reduce((a, wk) => a + of(lineOf(m, wk)), 0);
const pts = (m) => playedOf(m).reduce((a, wk) => a + m.wk[wk].actual, 0);
const tileText = (i) => text(tiles[i].querySelector('b')).replace(/[▲▼]/g, '').trim();
ok(tileText(0) === (pts(RB) / games.length).toFixed(1), 'Points a game', tileText(0));
ok(tileText(1) === (sumOf(RB, (u) => u.car + u.rec) / games.length).toFixed(1), 'Touches a game = (carries + catches) / games', tileText(1));
ok(tileText(2) === (sumOf(RB, (u) => u.ruYd + u.reYd) / games.length).toFixed(1), 'Yards a game = (rushing + receiving) / games', tileText(2));
ok(tileText(3) === String(sumOf(RB, (u) => u.ruTd + u.reTd)), 'Touchdowns', tileText(3));
ok(tileText(4) === String(games.length), 'Games', tileText(4));
const ptsRank = 1 + group('RB').filter((m) => Number((pts(m) / playedOf(m).length).toFixed(1)) > Number((pts(RB) / games.length).toFixed(1))).length;
ok(text(tiles[0].querySelector('small')).replace(' (tied)', '').startsWith(`${ptsRank}`), 'the points tile carries his rank at the position', `${text(tiles[0].querySelector('small'))} vs ${ptsRank}`);
ok(page.cardOf(tiles[0])?.rows?.length === 3, 'a tile opens a card: his, the middle, the rank');

// ------------------------------------------------------------ 1. usage log
const log = $('labLog').querySelector('table');
const logRows = [...log.querySelectorAll('tbody tr')];
ok(JSON.stringify(logRows.map((tr) => text(tr.cells[0]))) === JSON.stringify(['Carries', 'Rush yards', 'Yards per carry', 'Targets', 'Catches', 'Rec yards', 'Yards after catch', 'First downs']),
  'usage log: the eight rows asked for', logRows.map((tr) => text(tr.cells[0])).join());
ok(log.querySelectorAll('thead th').length === WEEKS.length + 2, 'usage log: one column a week, plus Season');
const want = [(u) => u.car, (u) => u.ruYd, (u) => (u.car ? (u.ruYd / u.car).toFixed(1) : '—'), (u) => u.tgt, (u) => u.rec, (u) => u.reYd, (u) => u.yac, (u) => u.fdRu + u.fdRe];
let badCell = 0, dots = 0;
logRows.forEach((tr, r) => WEEKS.forEach((wk, i) => {
  const cell = tr.cells[1 + i];
  if (!games.includes(wk)) { dots += 1; if (text(cell) !== '·') badCell += 1; return; }
  if (text(cell) !== String(want[r](lineOf(RB, wk)))) badCell += 1;
}));
ok(badCell === 0, 'usage log: every cell is that week\'s decoded count', badCell);
ok(dots === 8 * (WEEKS.length - games.length) && dots > 0, 'usage log: a week he did not play is a dot in every row', dots);
ok(text(logRows[0].cells[WEEKS.length + 1]) === String(sumOf(RB, (u) => u.car)), 'usage log: Season carries is the sum');
ok(text(logRows[2].cells[WEEKS.length + 1]) === (sumOf(RB, (u) => u.ruYd) / sumOf(RB, (u) => u.car)).toFixed(1), 'usage log: Season yards per carry is yards / carries');
const best = Math.max(...games.map((wk) => lineOf(RB, wk).car));
const fills = games.map((wk) => Number(logRows[0].cells[WEEKS.indexOf(wk) + 1].getAttribute('style').match(/--f:([\d.]+)/)[1]));
ok(Math.max(...fills) === 1 && games.every((wk, i) => Math.abs(fills[i] - lineOf(RB, wk).car / best) < 0.001), 'usage log: the bar is the share of his best week');
const logCard = page.cardOf(logRows[0].cells[WEEKS.indexOf(games[0]) + 1]);
ok(logCard && logCard.rows.length === 8 && logCard.sub === `Week ${games[0]}`, 'usage log: a cell opens that week\'s eight counts');

// ------------------------------------------------------- 2. opportunity grid
const modeButtons = () => [...$('labGridMode').querySelectorAll('button')];
ok(JSON.stringify(modeButtons().map(text)) === JSON.stringify(['Targets', 'Carries', 'Touches', 'Yards']), 'grid: the four switches', modeButtons().map(text).join());
ok(text($('labGridMode').querySelector('button.on')) === 'Touches', 'grid: opens on Touches');
const checkGrid = (label, of) => {
  const rows = [...$('labGrid').querySelectorAll('tbody tr')];
  const ranked = group('RB').map((m) => ({ m, avg: perGame(m, of) })).sort((a, b) => b.avg - a.avg);
  const top = ranked.slice(0, 12);
  const inTop = top.some((r) => r.m.id === RB.id);
  ok(rows.length === (inTop ? 12 : 13), `grid (${label}): twelve rows, plus him when he is not among them`, rows.length);
  const avgs = rows.map((tr) => Number(text(tr.cells[WEEKS.length + 1])));
  ok(top.every((r, i) => avgs[i].toFixed(1) === r.avg.toFixed(1)), `grid (${label}): the position's top twelve a game, in order`, avgs.join());
  const mine = rows.filter((tr) => tr.classList.contains('lab-me'));
  ok(mine.length === 1 && text(mine[0].cells[0]) === RB.name, `grid (${label}): his row is marked`);
  let bad = 0;
  WEEKS.forEach((wk, i) => {
    const got = text(mine[0].cells[1 + i]).replace(/[▲▼]/g, '').trim();
    const exp = games.includes(wk) ? String(of(lineOf(RB, wk))) : '·';
    if (got !== exp) bad += 1;
  });
  ok(bad === 0, `grid (${label}): his cells are his weekly counts`, bad);
  ok($('labGrid').querySelectorAll('td.heat').length > 20, `grid (${label}): cells sit on the red/green scale`, $('labGrid').querySelectorAll('td.heat').length);
  ok($('labGrid').querySelectorAll('td[class*="heat-up"]').length > 0 && $('labGrid').querySelectorAll('td[class*="heat-dn"]').length > 0, `grid (${label}): both ends are coloured`);
};
checkGrid('Touches', (u) => u.car + u.rec);
const click = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
click(modeButtons()[0]);
ok(text($('labGridMode').querySelector('button.on')) === 'Targets', 'grid: the switch moves to Targets');
checkGrid('Targets', (u) => u.tgt);
click(modeButtons()[3]);
checkGrid('Yards', (u) => u.ruYd + u.reYd);
ok(/^Green above the average of the cells shown \(\d+\.\d\), red below\. Dot = did not play\.$/.test(text($('labGridKey'))), 'grid: a one-line key with the average', text($('labGridKey')));

// --------------------------------------------------- 5. points by source
const split = (m, wk) => U.pointsSplit(U.demoLine(m.pos, m.wk[wk].actual, m.id * 100 + wk), U.DEMO_ITEMS, 2, m.wk[wk].actual);
const part = (k) => games.reduce((a, wk) => a + split(RB, wk)[k], 0);
const shares = [...$('labShares').children];
ok(JSON.stringify(shares.map((el) => text(el.querySelector('span')))) === JSON.stringify(['Touchdown share', 'Yardage', 'Catches', 'Other']), 'sources: the touchdown-share tile leads the four');
ok(text(shares[0].querySelector('b')) === `${Math.round((part('tds') / pts(RB)) * 100)}%`, 'sources: touchdown share = touchdown points / all points', text(shares[0].querySelector('b')));
ok(text(shares[1].querySelector('b')) === `${Math.round((part('yards') / pts(RB)) * 100)}%`, 'sources: yardage share');
const bars = [...$('labSources').querySelectorAll('g.lab-bar')];
ok(bars.length === games.length, 'sources: one bar for each week played', bars.length);
let badBar = 0;
bars.forEach((g, i) => {
  const c = page.cardOf(g);
  const sum = c.rows.reduce((a, r) => a + Number(r.value), 0);
  if (Math.abs(sum - RB.wk[games[i]].actual) > 0.051 || c.total.value !== RB.wk[games[i]].actual.toFixed(1)) badBar += 1;
});
ok(badBar === 0, 'sources: every bar\'s four parts add up to that week\'s score', badBar);
ok($('labSources').querySelectorAll('rect.lab-src-yards').length === games.filter((wk) => split(RB, wk).yards > 0).length, 'sources: a yardage segment in each week with yards');
ok($('labSources').querySelectorAll('rect.lab-src-tds').length === games.filter((wk) => split(RB, wk).tds > 0).length, 'sources: a touchdown segment only in weeks he scored');

// ---------------------------------------------------------- 7. boom / bust
const wks = [...$('labBoom').querySelectorAll('g.lab-wk')];
ok(wks.length === games.length, 'boom/bust: one dot for each week played', wks.length);
const scores = games.map((wk) => RB.wk[wk].actual).sort((a, b) => a - b);
const quart = (p) => { const pos = (scores.length - 1) * p; const lo = Math.floor(pos); return scores[lo] + (pos - lo) * (scores[Math.ceil(pos)] - scores[lo]); };
const bands = [...$('labBoom').querySelectorAll('text.lab-band-name')].map(text);
ok(JSON.stringify(bands) === JSON.stringify([`Ceiling ${quart(0.75).toFixed(1)}`, `Middle ${quart(0.5).toFixed(1)}`, `Floor ${quart(0.25).toFixed(1)}`]), 'boom/bust: floor, middle and ceiling are his quartiles', bands.join());
const over = games.filter((wk) => RB.wk[wk].actual >= RB.wk[wk].projected).length;
ok(text($('labBoomKey')) === `Dot = score, tick = projection. Beat it in ${over} of ${games.length} weeks.`, 'boom/bust: the key counts the weeks over', text($('labBoomKey')));
let badTone = 0;
wks.forEach((g, i) => {
  const d = RB.wk[games[i]].actual - RB.wk[games[i]].projected;
  const cls = g.getAttribute('class');
  if (d > 0 && !/lab-up-\d/.test(cls)) badTone += 1;
  if (d < 0 && !/lab-dn-\d/.test(cls)) badTone += 1;
  const c = page.cardOf(g);
  if (c.rows[0].value !== RB.wk[games[i]].actual.toFixed(1) || c.rows[1].value !== RB.wk[games[i]].projected.toFixed(1)) badTone += 1;
});
ok(badTone === 0, 'boom/bust: green over the projection, red under, and the card says both numbers', badTone);

// ------------------------------------------------------------ 4. efficiency
const eff = [...$('labEff').querySelectorAll('.lab-eff-row')];
ok(JSON.stringify(eff.map((el) => text(el.querySelector('.lab-eff-l')))) === JSON.stringify(['Yards per carry', 'Yards per target', 'Catch rate', 'Yards per catch', 'YAC share']), 'efficiency: a running back\'s five bars');
const ypc = sumOf(RB, (u) => u.ruYd) / sumOf(RB, (u) => u.car);
ok(text(eff[0].querySelector('.lab-eff-v')) === ypc.toFixed(1), 'efficiency: yards per carry = season yards / season carries', text(eff[0].querySelector('.lab-eff-v')));
const ypcAll = group('RB').concat([...seen.values()].filter((m) => m.pos === 'RB' && playedOf(m).length > 0 && playedOf(m).length < 3))
  .filter((m) => sumOf(m, (u) => u.car) >= 20).map((m) => sumOf(m, (u) => u.ruYd) / sumOf(m, (u) => u.car)).sort((a, b) => a - b);
const med = ypcAll.length % 2 ? ypcAll[(ypcAll.length - 1) / 2] : (ypcAll[ypcAll.length / 2 - 1] + ypcAll[ypcAll.length / 2]) / 2;
ok(text(eff[0].querySelector('.lab-eff-m')) === `mid ${med.toFixed(1)}`, 'efficiency: the middle is the median of backs with 20+ carries', `${text(eff[0].querySelector('.lab-eff-m'))} vs ${med.toFixed(1)}`);
ok(eff.every((el) => el.querySelector('.lab-eff-mid')), 'efficiency: every bar has the middle tick');
ok(/lab-plain/.test(eff[4].querySelector('.lab-eff-fill').getAttribute('class')), 'efficiency: YAC share carries no red or green');
ok(/lab-(up|dn)-\d|lab-0/.test(eff[0].querySelector('.lab-eff-fill').getAttribute('class')), 'efficiency: yards per carry is on the red/green scale');
ok(page.cardOf(eff[0]).foot.includes(`${ypcAll.length} running backs with 20+ carries`), 'efficiency: the card states who he is compared with', page.cardOf(eff[0]).foot);

// -------------------------------------------------------- 3. usage vs points
const pool = group('RB');
ok($('labScatter').querySelectorAll('g.lab-pt').length === pool.length, 'dots: one for every back with three games', `${$('labScatter').querySelectorAll('g.lab-pt').length} vs ${pool.length}`);
ok($('labScatter').querySelectorAll('g.lab-pt.me').length === 1 && text($('labScatter').querySelector('.lab-pt-name')) === RB.name, 'dots: his is marked and named');
ok($('labScatter').querySelectorAll('line.lab-fit').length === 1, 'dots: one fit line');
{
  // The slope, by the textbook sums.
  const xs = pool.map((m) => perGame(m, (u) => u.car + u.rec));
  const ys = pool.map((m) => pts(m) / playedOf(m).length);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  ok(text($('labScatterKey')) === `Line: ${slope >= 0 ? '+' : '−'}${Math.abs(slope).toFixed(2)} points for each extra one, across ${pool.length} running backs.`, 'dots: the key states the line\'s slope', text($('labScatterKey')));
  const mine = page.cardOf($('labScatter').querySelector('g.lab-pt.me'));
  ok(mine.rows[0].value === perGame(RB, (u) => u.car + u.rec).toFixed(1) && mine.href === `player.html?p=${RB.id}`, 'dots: a dot\'s card has his touches a game and a link');
}

// ------------------------------------------------------------------ 6. radar
const webs = () => [...$('labRadar').querySelectorAll('polygon.lab-web')];
const topBack = pool.filter((m) => m.id !== RB.id).sort((a, b) => pts(b) / playedOf(b).length - pts(a) / playedOf(a).length)[0];
ok(webs().length === 2, 'compare: opens with two players', webs().length);
ok(Number($('labCmp1').querySelector('option[selected]')?.getAttribute('value')) === topBack.id, 'compare: against the position\'s top scorer a game');
ok($('labRadar').querySelectorAll('text.lab-axis-name').length === 6, 'compare: six spokes');
ok($('labRadar').querySelectorAll('g.lab-node').length === 12, 'compare: a point on every spoke for each player');
const node = page.cardOf($('labRadar').querySelector('g.lab-node.me'));
ok(/^\d+(st|nd|rd|th)( \(tied\))? of \d+ running backs$/.test(node.rows[1].value), 'compare: a point\'s card gives the rank within the position', node.rows[1].value);
const change = (id, value) => { const el = $(id); el.value = String(value); el.dispatchEvent(new window.Event('change', { bubbles: true })); };
const third = pool.filter((m) => m.id !== RB.id && m.id !== topBack.id)[0];
change('labCmp2', third.id);
ok(webs().length === 3 && $('labScatter').querySelectorAll('g.lab-pt.c2').length === 1, 'compare: a second pick draws a third web and marks his dot', webs().length);
change('labCmp1', 0);
change('labCmp2', 0);
ok(webs().length === 1, 'compare: None leaves him alone', webs().length);

// --------------------------------------------------- 8 to 10: the usage file
// The sample league's usage numbers are made up off its own lines; the counts
// in them (targets, carries) must be his decoded counts, week by week.
const snapDots = [...$('labSnaps').querySelectorAll('g.lab-wk')];
ok(snapDots.length === games.length, 'snaps: one dot for each week played', snapDots.length);
const spCards = snapDots.map((g) => page.cardOf(g));
ok(spCards.every((c, i) => c.sub.startsWith(`Week ${games[i]}`) && /^\d+%$/.test(c.rows[1].value)), 'snaps: each dot\'s card is that week\'s snaps and share');
const spAvg = spCards.reduce((a, c) => a + Number(c.rows[1].value.replace('%', '')), 0) / spCards.length;
const spTile = text($('labSnapTiles').children[0].querySelector('b')).replace(/[▲▼]/g, '').trim();
ok(Math.abs(Number(spTile.replace('%', '')) - spAvg) <= 1, 'snaps: the season tile is the average of his weeks', `${spTile} vs ${spAvg.toFixed(1)}`);
ok(text($('labSnapTiles').children[1].querySelector('b')) === String(spCards.reduce((a, c) => a + Number(c.rows[0].value), 0)), 'snaps: the Snaps tile is the sum of his weeks');
ok($('labSnaps').querySelectorAll('path.lab-snap-line').length === 1, 'snaps: his line is drawn');

const airWks = [...$('labAir').querySelectorAll('g.lab-wk')];
ok(airWks.length === games.length, 'air: one bar for each week played', airWks.length);
ok(airWks.every((g, i) => page.cardOf(g).rows[0].value === String(lineOf(RB, games[i]).tgt)), 'air: each week\'s targets are his decoded targets');
ok(JSON.stringify([...$('labAirTiles').children].map((el) => text(el.querySelector('span')))) === JSON.stringify(['Target share', 'Air-yards share', 'Depth']), 'air: three tiles');
ok(!/heat-/.test($('labAirTiles').children[2].getAttribute('class')), 'air: depth carries no red or green');

const rzWks = [...$('labRz').querySelectorAll('g.lab-wk')];
ok(rzWks.length === games.length, 'red zone: one bar for each week played', rzWks.length);
ok(rzWks.every((g) => { const c = page.cardOf(g); return Number(c.total.value) === Number(c.rows[0].value) + Number(c.rows[1].value); }), 'red zone: each week\'s total is carries plus targets');
const rzSum = rzWks.reduce((a, g) => a + Number(page.cardOf(g).total.value), 0);
ok(text($('labRzTiles').children[2].querySelector('b')) === String(rzSum), 'red zone: the Inside the 20 tile is the season sum', `${text($('labRzTiles').children[2].querySelector('b'))} vs ${rzSum}`);
const splitShares = () => [...$('labSplit').querySelectorAll('.lab-split-row')];
const shareSum = () => splitShares().reduce((a, el) => a + Number(text(el.querySelector('b')).replace('%', '')), 0);
ok(splitShares().filter((el) => el.classList.contains('lab-me')).length === 1, 'team split: his row is marked');
ok(text($('labSplitHead')) === `Who gets the ball on ${RB.team}`, 'team split: names his team', text($('labSplitHead')));
click($('labSplitMode').querySelector('button[data-split="all"]'));
ok(text($('labSplitMode').querySelector('button.on')) === 'All touches', 'team split: the switch moves to All touches');
const meAll = page.cardOf(splitShares().find((el) => el.classList.contains('lab-me')));
ok(meAll.rows[0].value === String(sumOf(RB, (u) => u.car)) && meAll.rows[1].value === String(sumOf(RB, (u) => u.tgt)), 'team split (all): his carries and targets are his season sums', JSON.stringify(meAll.rows));
ok(splitShares().length <= 8 && (splitShares().length < 7 || shareSum() <= 101), 'team split: seven players at most, plus him');
click($('labSplitMode').querySelector('button[data-split="rz"]'));

// ------------------------------------------------ picking: name, search, kicker
const other = [...$('labGrid').querySelectorAll('tbody tr:not(.lab-me) td.name a')][0];
click(other);
ok(text($('labName')) === text(other) && text($('labName')) !== RB.name, 'a name in the grid opens that player in place', text($('labName')));

const find = $('labFind');
find.value = QB.name.toLowerCase();
find.dispatchEvent(new window.Event('input', { bubbles: true }));
const first = $('labList').querySelector('li[data-i]');
ok(first && text(first.querySelector('.nm')) === QB.name && text(first.querySelector('.ps')) === `QB · ${QB.team}`, 'search finds a player by name, with his position and team', text($('labList')));
first.dispatchEvent(new window.Event('mousedown', { bubbles: true, cancelable: true }));
ok(text($('labName')) === QB.name, 'picking him from the list opens him', text($('labName')));
const qbRows = [...$('labLog').querySelectorAll('tbody tr')].map((tr) => text(tr.cells[0]));
ok(JSON.stringify(qbRows) === JSON.stringify(['Attempts', 'Completions', 'Pass yards', 'Pass TDs', 'Interceptions', 'Sacks', 'Carries', 'Rush yards']), 'a quarterback\'s log is his passing', qbRows.join());
ok(JSON.stringify([...$('labEff').querySelectorAll('.lab-eff-l')].map(text)) === JSON.stringify(['Completion %', 'Yards per attempt', 'TD : INT', 'Sacks a game']), 'a quarterback\'s four efficiency bars');
ok(JSON.stringify(modeButtons().map(text)) === JSON.stringify(['Attempts', 'Carries', 'Touches', 'Yards']), 'a quarterback\'s grid switches to Attempts');
const qbGames = playedOf(QB);
const tdInt = `${sumOf(QB, (u) => u.paTd)} : ${sumOf(QB, (u) => u.int)}`;
ok(text([...$('labEff').querySelectorAll('.lab-eff-v')][2]) === tdInt, 'TD : INT is the two season counts', text([...$('labEff').querySelectorAll('.lab-eff-v')][2]));
ok(text($('labTiles').children[1].querySelector('span')) === 'Attempts a game' &&
  text($('labTiles').children[1].querySelector('b')).replace(/[▲▼]/g, '').trim() === (sumOf(QB, (u) => u.patt) / qbGames.length).toFixed(1), 'a quarterback\'s second tile is attempts a game');
ok(!$('labAirQb').hasAttribute('hidden') && $('labAirBody').hasAttribute('hidden'), 'a quarterback gets a quiet line in Targets and air yards');
ok($('labSnaps').querySelectorAll('g.lab-wk').length === qbGames.length, 'a quarterback\'s snap share is drawn');

find.value = K.name;
find.dispatchEvent(new window.Event('input', { bubbles: true }));
$('labList').querySelector('li[data-i]').dispatchEvent(new window.Event('mousedown', { bubbles: true, cancelable: true }));
ok(text($('labName')) === K.name && text($('labQuiet')) === 'Kickers and defenses are not covered yet.' && !$('labQuiet').hasAttribute('hidden'), 'a kicker gets the quiet line', text($('labQuiet')));
ok($('labBody').hasAttribute('hidden') && $('labTiles').children.length === 0, 'and no graphs or tiles');

ok(fetchCalls.length === 0, 'still no network call after every pick', fetchCalls[0]);

// ---------------------- a player outside the pool (Tim, 2026-12-08: "pat bryant")
// The real usage file: every skill player it holds that the lab has not read is
// searchable, so a free agent past the most-owned slice still comes up.
{
  const { decodeUsage } = await import(pathToFileURL(path.join(REPO, 'js/usage-file.js')).href);
  const usage = decodeUsage(JSON.parse(readFileSync(path.join(REPO, 'data/usage-2026.json'), 'utf8')));
  const BRYANT = 4600981;
  ok(typeof page.outsiders === 'function', 'the page exports outsiders()');
  const outsiders = typeof page.outsiders === 'function' ? page.outsiders : () => [];
  const lab = { isDemo: false, players: new Map([[1, { id: 1 }]]), others: new Map() };
  const rows = outsiders(lab, usage);
  const pat = rows.find((r) => r.playerId === BRYANT);
  ok(pat && pat.name === 'Pat Bryant' && pat.position === 'WR' && pat.outside === true && pat.value === -1, 'Pat Bryant (not in the pool) is a search row', JSON.stringify(pat));
  const { searchPlayers } = await import(pathToFileURL(path.join(REPO, 'js/value-measure.js')).href);
  ok(searchPlayers(rows, 'pat bryant')[0]?.playerId === BRYANT, '"pat bryant" finds him first');
  lab.players.set(BRYANT, { id: BRYANT });
  ok(!outsiders(lab, usage).some((r) => r.playerId === BRYANT), 'a player already in the pool is not listed twice');
  ok(outsiders(lab, usage).every((r) => ['QB', 'RB', 'WR', 'TE'].includes(r.position)), 'only skill positions');
  ok(outsiders({ ...lab, isDemo: true }, usage).length === 0, 'the sample league adds no one');
}
done();
