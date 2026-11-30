// CHANGE IN VALUE on the pages (Tim, 2026-11-10): "Right now throughout the
// cite you can select "proj or value", but I want to add "change in value" to
// that list".
//
// TRADE ONLY since 2026-11-29 (Tim: "I don't think change in value is really
// doing anything anywhere else than the trade section."). Players, Analysis and
// Playoffs are back to Proj | Value; Trade's custom lists keep the third button.
//
//   node value-change-check.mjs
//
// The real pages with the real js/season.js on the sample league, as
// value-match-check.mjs boots them (one page per child process). The sample
// league has no saved projections, so every change there is a dash with its
// reason; the numbers themselves are js/value-change.js's (test-value-change.mjs).
//
// Claims:
//   1. Players, Analysis and Playoffs: every switch is Proj | Value, two buttons;
//   2. opened with 'change' still saved from before, each of them shows VALUE
//      lit, in every box, and draws Values (no Change column, no signed cells);
//   3. nothing on those pages says "Change in value" any more;
//   4. Trade keeps Proj | Value | Change in value: opened on it, it is lit and
//      the custom lists print signed tenths or dashes.

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { REPO } from './repo.mjs';
import { emit } from './emit.mjs';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
/** The figure a cell prints, without its heat mark. */
const printed = (el) => (text(el).match(/^(?:[+−-]?\d+(?:\.\d+)?|—)/) || [''])[0];
const SIGNED = /^(?:[+−]\d+\.\d|0\.0|—)$/;

async function boot(page, prefs) {
  const html = readFileSync(path.join(REPO, page), 'utf8');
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
  Object.defineProperty(TableProto, 'rows', {
    configurable: true,
    get() {
      const rows = [];
      const head = kids(this, 'THEAD')[0];
      if (head) rows.push(...kids(head, 'TR'));
      for (const b of kids(this, 'TBODY')) rows.push(...kids(b, 'TR'));
      return rows;
    },
  });
  const RowProto = Object.getPrototypeOf(document.createElement('tr'));
  Object.defineProperty(RowProto, 'cells', {
    configurable: true,
    get() { return Array.from(this.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH'); },
  });
  window.location = {
    href: `http://localhost/${page}`, origin: 'http://localhost',
    protocol: 'http:', pathname: `/${page}`, search: '', hash: '',
  };
  globalThis.location = window.location;
  if (!window.postMessage) window.postMessage = () => {};
  const store = new Map([['ff.prefs', JSON.stringify(prefs)]]);
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  const fetchCalls = [];
  Object.assign(globalThis, {
    window, document, localStorage,
    fetch: async (u) => { fetchCalls.push(String(u)); throw new Error(`unexpected network call: ${u}`); },
    HTMLElement: window.HTMLElement, CustomEvent: window.CustomEvent,
    Event: window.Event, Node: window.Node,
    getComputedStyle: () => ({ position: '', getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    matchMedia: (q) => ({
      matches: /min-width/.test(String(q)), media: String(q),
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }),
  });
  window.localStorage = localStorage;
  window.matchMedia = globalThis.matchMedia;
  window.requestAnimationFrame = globalThis.requestAnimationFrame;
  window.ResizeObserver = globalThis.ResizeObserver;
  const errors = [];
  const origError = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };
  for (const m of [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map((x) => x[1])) {
    await import(pathToFileURL(path.join(REPO, m)).href);
  }
  await pause(700);
  if (page === 'trade.html') {
    for (let i = 0; i < 1800 && !document.querySelector('#tradeTable[data-ranked]'); i++) await pause(100);
  }
  await pause(900);
  console.error = origError;
  const click = async (el) => { el.dispatchEvent(new window.Event('click', { bubbles: true })); await pause(400); };
  return { document, window, errors, fetchCalls, click };
}

/** Each switch box on the page: its buttons' keys and which is lit. */
function boxes(document, sel, attr) {
  return [...document.querySelectorAll(sel)].map((box) => {
    const btns = [...box.querySelectorAll(`button[${attr}]`)];
    return {
      keys: btns.map((b) => b.getAttribute(attr)),
      labels: btns.map(text),
      on: btns.filter((b) => b.classList.contains('on')).map((b) => b.getAttribute(attr)),
    };
  });
}

/** Does the page say "Change in value" anywhere a reader could meet it? */
const saysChange = (document) => /Change in value/i.test(document.body.textContent) ||
  Boolean(document.querySelector('[data-show="change"]'));

// A saved choice of 'change' is left over from 2026-11-10..29, when these pages
// offered it. Every page below is opened with it still saved.
async function players() {
  const { document, errors, fetchCalls, click } = await boot('waivers.html', { 'waivers.show': 'change' });
  const SEL = '#showToggle, #takenShowToggle';
  const first = boxes(document, SEL, 'data-show');
  const table = document.getElementById('takenTable');
  const heads = [...table.querySelectorAll('thead th')].map(text);
  const col = heads.indexOf('Value');
  const cells = col < 0 ? [] : [...table.querySelectorAll('tbody tr[data-player]')].map((tr) => printed(tr.children[col]));
  const says = saysChange(document);
  await click(document.querySelector('#showToggle button[data-show="proj"]'));
  const afterProj = boxes(document, SEL, 'data-show');
  const headsProj = [...table.querySelectorAll('thead th')].map(text);
  await click(document.querySelector('#takenShowToggle button[data-show="value"]'));
  const afterValue = boxes(document, SEL, 'data-show');
  return { first, heads, col, cells, says, afterProj, headsProj, afterValue, errors, fetchCalls };
}

async function analysis() {
  const { document, errors, fetchCalls, click } = await boot('analysis.html', { 'analysis.show': 'change' });
  const SEL = '#overviewShow, #seasonShow, #startersShow, #rosterShow';
  for (let i = 0; i < 100 && document.querySelector('#overviewShow.hidden'); i++) await pause(100);
  const first = boxes(document, SEL, 'data-show');
  const hidden = [...document.querySelectorAll(SEL)].map((b) => b.classList.contains('hidden'));
  const rosterHeads = [...document.querySelectorAll('#rosterTable thead th')].map(text);
  const rosterCells = [...document.querySelectorAll('#rosterStarters tr, #rosterBench tr')]
    .map((tr) => (tr.children[7] ? printed(tr.children[7]) : '')).filter(Boolean);
  const says = saysChange(document);
  await click(document.querySelector('#rosterShow button[data-show="proj"]'));
  const afterProj = boxes(document, SEL, 'data-show');
  return { first, hidden, rosterHeads, rosterCells, says, afterProj, errors, fetchCalls };
}

async function playoffs() {
  const { document, errors, fetchCalls } = await boot('playoffs.html', { 'playoffs.show': 'change' });
  for (let i = 0; i < 100 && !document.querySelector('#poShowToggle button.on'); i++) await pause(100);
  for (let i = 0; i < 100 && document.querySelector('#poShowCtl[hidden]'); i++) await pause(100);
  await pause(300);
  const first = boxes(document, '#poShowToggle', 'data-show');
  const table = document.querySelector('#poShowToggle') ? document.querySelector('#poPlayersTable, table.po-players, #poTable') : null;
  const heads = [...document.querySelectorAll('thead th')].map(text);
  return { first, heads, table: Boolean(table), says: saysChange(document), errors, fetchCalls };
}

async function trade() {
  const { document, errors, fetchCalls, click } = await boot('trade.html', { 'trade.valueView': 'change', 'trade.source': 'demo' });
  const first = boxes(document, '#cuValueView', 'data-value-view');
  const cells = [...document.querySelectorAll('#cuListA .cu-man .pv, #cuListB .cu-man .pv')].map(printed);
  await click(document.querySelector('#cuValueView button[data-value-view="value"]'));
  const afterValue = boxes(document, '#cuValueView', 'data-value-view');
  return { first, cells, afterValue, errors, fetchCalls };
}

const self = fileURLToPath(import.meta.url);

if (process.argv[2]) {
  try {
    const mode = { players, analysis, playoffs, trade }[process.argv[2]];
    emit(await mode(), 0);
  } catch (err) {
    emit({ boot: String((err && err.stack) || err) }, 1);
  }
}

function run(mode) {
  const res = spawnSync(process.execPath, [self, mode], { encoding: 'utf8', cwd: path.dirname(self), maxBuffer: 64 * 1024 * 1024 });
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
  const three = (bs, key) => bs.length >= 1 && bs.every((b) => b.keys.join() === `proj,value,${key}` &&
    b.labels[2] === 'Change in value');
  const lit = (bs, k) => bs.length >= 1 && bs.every((b) => b.on.length === 1 && b.on[0] === k);

  /** Proj | Value and nothing else. */
  const two = (bs) => bs.length >= 1 && bs.every((b) => b.keys.join() === 'proj,value' && b.labels.join('|') === 'Proj|Value');
  /** A Value as these pages print one: an unsigned tenth, or a dash. */
  const PLAIN = /^(?:\d+\.\d|—)$/;

  const P = run('players');
  ok('Players: boots clean', !P.boot && P.errors.length === 0, P.boot || P.errors.slice(0, 2).join(' | '));
  if (!P.boot) {
    ok('Players: no network call', P.fetchCalls.length === 0, P.fetchCalls.slice(0, 2).join(' | '));
    ok('Players: both switches are Proj | Value, two buttons', P.first.length === 2 && two(P.first), JSON.stringify(P.first));
    ok('Players: a saved "change" opens on Value, lit in both boxes', lit(P.first, 'value'), JSON.stringify(P.first));
    ok('Players: the column says Value, and there is no Change column', P.col >= 0 && !P.heads.includes('Change'), P.heads.join('/'));
    ok('Players: every cell in it is a Value (an unsigned tenth or a dash), and they are not all dashes',
      P.cells.length >= 60 && P.cells.every((c) => PLAIN.test(c)) && P.cells.some((c) => c !== '—'),
      `${P.cells.length} cells: ${P.cells.slice(0, 8).join(',')}`);
    ok('Players: nothing on the page says Change in value', P.says === false);
    ok('Players: Proj pressed in one box lights Proj in both, and the column is Avg again',
      lit(P.afterProj, 'proj') && P.headsProj.includes('Avg') && !P.headsProj.includes('Value'), JSON.stringify(P.afterProj));
    ok('Players: Value pressed in the other box lights Value in both', lit(P.afterValue, 'value'), JSON.stringify(P.afterValue));
  }

  const A = run('analysis');
  ok('Analysis: boots clean', !A.boot && A.errors.length === 0, A.boot || A.errors.slice(0, 2).join(' | '));
  if (!A.boot) {
    ok('Analysis: no network call', A.fetchCalls.length === 0, A.fetchCalls.slice(0, 2).join(' | '));
    ok('Analysis: all four switches are shown and are Proj | Value, two buttons',
      A.first.length === 4 && two(A.first) && A.hidden.every((h) => h === false), JSON.stringify([A.first, A.hidden]));
    ok('Analysis: a saved "change" opens on Value, lit in all four', lit(A.first, 'value'), JSON.stringify(A.first));
    ok('Analysis: the roster detail column is not Change', A.rosterHeads.length > 7 && !A.rosterHeads.includes('Change'), A.rosterHeads.join('/'));
    ok('Analysis: its figures are Values (unsigned tenths), not signed changes',
      A.rosterCells.length >= 10 && A.rosterCells.every((c) => PLAIN.test(c)) && A.rosterCells.some((c) => c !== '—'),
      `${A.rosterCells.length}: ${A.rosterCells.slice(0, 8).join(',')}`);
    ok('Analysis: nothing on the page says Change in value', A.says === false);
    ok('Analysis: Proj pressed in one box lights Proj in all four', lit(A.afterProj, 'proj'), JSON.stringify(A.afterProj));
  }

  const O = run('playoffs');
  ok('Playoffs: boots clean', !O.boot && O.errors.length === 0, O.boot || O.errors.slice(0, 2).join(' | '));
  if (!O.boot) {
    ok('Playoffs: the players switch is Proj | Value, two buttons', O.first.length === 1 && two(O.first), JSON.stringify(O.first));
    ok('Playoffs: a saved "change" opens on Value', lit(O.first, 'value'), JSON.stringify(O.first));
    ok('Playoffs: there is no Change column', O.heads.length > 5 && !O.heads.includes('Change'), O.heads.join('/'));
    ok('Playoffs: nothing on the page says Change in value', O.says === false);
  }

  const T = run('trade');
  ok('Trade: boots clean', !T.boot && T.errors.length === 0, T.boot || T.errors.slice(0, 2).join(' | '));
  if (!T.boot) {
    ok('Trade: no network call', T.fetchCalls.length === 0, T.fetchCalls.slice(0, 2).join(' | '));
    ok('Trade: the switch has Proj, Value, Change in value', three(T.first, 'change'), JSON.stringify(T.first));
    ok('Trade: opened on Change', lit(T.first, 'change'), JSON.stringify(T.first));
    ok('Trade: every figure in the custom lists is a signed tenth or a dash', T.cells.length >= 20 && T.cells.every((c) => SIGNED.test(c)),
      `${T.cells.length}: ${T.cells.slice(0, 8).join(',')}`);
    ok('Trade: Value pressed lights Value', lit(T.afterValue, 'value'), JSON.stringify(T.afterValue));
  }

  // The markup itself: the third button is in trade.html and nowhere else.
  const src = (f) => readFileSync(path.join(REPO, f), 'utf8');
  for (const f of ['waivers.html', 'analysis.html', 'playoffs.html', 'js/playoffs-players.js', 'js/waivers-page.js', 'js/analysis-page.js']) {
    ok(`${f}: no Change in value button, and no wiring for one`,
      !/data-show="change"/.test(src(f)) && !/changeOn\(/.test(src(f)) && !/value-change\.js/.test(src(f)));
  }
  ok('trade.html: the custom lists keep the third button',
    (src('trade.html').match(/data-value-view="change"[^>]*>Change in value</g) || []).length === 1);
  ok('js/value-change.js: the arithmetic is still there for Trade', /export function valueChange\b/.test(src('js/value-change.js')) &&
    /value-change\.js/.test(src('js/trade-page.js')));

  console.log(`value-change-check: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exit(fails.length ? 1 : 0);
}
