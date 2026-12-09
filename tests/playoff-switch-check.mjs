// THE PLAYOFFS SWITCH (Tim, 2026-11-29): "make the roster strenght have a
// switch for it to include playoffs or not, and if there's a good way for
// other graphs to do that aswell, make those have it also."
//
//   node playoff-switch-check.mjs
//
// The real pages (one page per child process) on the stub league future-check
// holds Stats and Analysis against each other on — ten squads of fifteen in a
// real lineup shape, 13 regular weeks, eight of them played, so weeks 9–13 are
// left and the bracket is weeks 14–16 — plus the one rule on paper
// (js/count-weeks.js).
//
// Claims:
//   1. `countedWeeks` leaves playoff weeks out when off and keeps them when on;
//   2. Stats' Roster strength has a Playoffs switch inside its box, off by
//      default, and off is the box as it was (regular-season weeks only);
//   3. on, every squad's figure is the mean of the weeks its preview lists —
//      the regular weeks left AND the playoff weeks — and the heading says so;
//   4. the preview adds up to the cell, on and off;
//   5. the two boxes beside it (Schedule luck, Future proj diff) do not move;
//   6. Analysis' All teams on Proj avg has the same switch, on the same saved
//      choice, and its Total is Roster strength's figure, on and off;
//   7. the choice is one preference for the site (`site.countPlayoffs`).

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { REPO } from './repo.mjs';
import { emit } from './emit.mjs';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => (s || '').replace(/[▲▼]/g, '').replace(/−/g, '-').replace(/\s+/g, ' ').trim();
const r1 = (n) => Math.round(n * 10) / 10;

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
  const store = new Map([
    ['ff.connection', JSON.stringify({ leagueId: '112233', season: 2026, teamId: 2 })],
    ['ff.prefs', JSON.stringify({ 'stats.source': 'live', 'analysis.source': 'live', ...prefs })],
  ]);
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
  // js/season.js is the stub league (future-loader.mjs, FF_FUTURE_STUB).
  const { register } = await import('node:module');
  register('./future-loader.mjs', import.meta.url);
  for (const m of [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map((x) => x[1])) {
    await import(pathToFileURL(path.join(REPO, m)).href);
  }
  await pause(1600);
  console.error = origError;
  const saved = () => JSON.parse(store.get('ff.prefs') || '{}');
  /** Flip a switch the way a tap does: the box changes, then says so. */
  const flip = async (el, on) => {
    el.checked = on;
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
    await pause(500);
  };
  const click = async (el) => { el.dispatchEvent(new window.Event('click', { bubbles: true })); await pause(500); };
  return { document, window, errors, fetchCalls, saved, flip, click };
}

/** The switch as it stands: there, where, its word, shown, ticked. */
function switchOf(document, id, panelSel) {
  const box = document.getElementById(id);
  if (!box) return { there: false };
  const label = box.closest('label');
  const hidden = (el) => Boolean(el) && (el.hasAttribute('hidden') || (el.getAttribute('class') || '').split(/\s+/).includes('hidden'));
  return {
    there: true,
    role: box.getAttribute('role'),
    inPanel: Boolean(box.closest(panelSel)),
    labelClass: label ? label.getAttribute('class') || '' : '',
    text: clean(label ? label.textContent : ''),
    hidden: hidden(label),
    checked: box.checked === true,
  };
}

// ------------------------------------------------------------------- Stats

/** One of the three boxes: heading, and each row's figure and preview. */
function readBars(document, window, panelId, chartId) {
  const panel = document.getElementById(panelId);
  const rows = [...document.querySelectorAll(`#${chartId} .oppbars li`)].map((li) => {
    const rec = clean(li.querySelector('.nm .rec')?.textContent);
    const nm = clean(li.querySelector('.nm')?.textContent);
    const vv = li.querySelector('.vv[data-fut]');
    let pop = null;
    if (vv) {
      vv.dispatchEvent(new window.Event('mouseover', { bubbles: true }));
      const card = document.getElementById('statCard');
      if (card && !card.hasAttribute('hidden')) {
        const cells = (sel) => [...card.querySelectorAll(sel)].map((tr) => [...tr.children].map((td) => clean(td.textContent)));
        pop = { sub: clean(card.textContent), body: cells('tbody tr'), foot: cells('tfoot tr') };
      }
      vv.dispatchEvent(new window.Event('mouseout', { bubbles: true }));
    }
    return {
      name: nm.slice(0, nm.length - rec.length).trim(),
      text: clean((vv || li.querySelector('.vv'))?.textContent),
      pop,
    };
  });
  return { heading: clean(panel?.querySelector('h2')?.textContent), rows };
}

const readStats = (document, window) => ({
  sw: switchOf(document, 'strengthPlayoffs', '#panelStrength'),
  strength: readBars(document, window, 'panelStrength', 'strengthChart'),
  luck: readBars(document, window, 'panelOppProj', 'oppProjChart'),
  diff: readBars(document, window, 'panelProjDiff', 'projDiffChart'),
});

async function stats(on) {
  const { document, window, errors, fetchCalls, saved, flip } = await boot('stats.html', on ? { 'site.countPlayoffs': true } : {});
  const first = readStats(document, window);
  const box = document.getElementById('strengthPlayoffs');
  let flipped = null;
  let back = null;
  let prefOn = null;
  let prefBack = null;
  if (box) {
    await flip(box, !on);
    flipped = readStats(document, window);
    prefOn = saved()['site.countPlayoffs'] ?? null;
    await flip(box, on);
    back = readStats(document, window);
    prefBack = saved()['site.countPlayoffs'] ?? null;
  }
  return { first, flipped, back, prefOn, prefBack, errors, fetchCalls };
}

// ---------------------------------------------------------------- Analysis

function readGrid(document) {
  const rows = [...document.querySelectorAll('#overviewTable tbody tr[data-team]')].map((tr) => {
    const total = tr.querySelector('td.grid-total');
    const says = total ? total.getAttribute('aria-label') || total.getAttribute('title') || '' : '';
    return {
      name: clean(tr.querySelector('td.name')?.textContent),
      total: clean(total?.textContent),
      says,
      weeks: Number((/over (\d+) (?:regular-season )?weeks?/.exec(says) || [])[1] ?? NaN),
    };
  });
  return {
    sw: switchOf(document, 'overviewPlayoffs', 'section.panel'),
    inToolbar: Boolean(document.getElementById('overviewPlayoffs')?.closest('.toolbar')?.querySelector('#measureToggle')),
    slotGrid: Boolean(document.querySelector('#overviewTable td.slot-avg')),
    rows,
    note: clean(document.getElementById('overviewNote')?.textContent),
    // The Graph view (docs/visuals-plan.md, 2026-12-09), read off the same grid.
    graph: [...document.querySelectorAll('#overviewGraph .mv-stack-row')].map((r) => ({
      name: clean(r.querySelector('.mv-stack-name')?.textContent), num: clean(r.querySelector('.mv-stack-num')?.textContent),
      segs: r.querySelectorAll('.mv-seg').length,
    })),
    ranks: document.querySelectorAll('#totalsGraph svg').length,
  };
}

async function analysis(on) {
  const { document, errors, fetchCalls, saved, flip, click } = await boot('analysis.html', on ? { 'site.countPlayoffs': true } : {});
  const week = readGrid(document);
  await click(document.querySelector('#measureToggle button[data-measure="avg"]'));
  await pause(800);
  const first = readGrid(document);
  const box = document.getElementById('overviewPlayoffs');
  let flipped = null;
  let prefOn = null;
  if (box) {
    await flip(box, !on);
    flipped = readGrid(document);
    prefOn = saved()['site.countPlayoffs'] ?? null;
  }
  return { week, first, flipped, prefOn, errors, fetchCalls };
}

// ------------------------------------------------------------------ runner

const self = fileURLToPath(import.meta.url);
const [MODE, ARG] = process.argv.slice(2);

if (MODE) {
  try {
    emit(MODE === 'stats' ? await stats(ARG === 'on') : await analysis(ARG === 'on'), 0);
  } catch (err) {
    emit({ boot: String((err && err.stack) || err) }, 1);
  }
}

function run(mode, arg) {
  const res = spawnSync(process.execPath, [self, mode, arg], {
    encoding: 'utf8', cwd: path.dirname(self), maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, FF_FUTURE_STUB: 'future-stub-season.mjs', AN_SCHEDULE_PLAYED: '8' },
  });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  if (!line) return { boot: `no result for ${mode} ${arg} - exit ${res.status}\n${String(res.stderr).slice(-1500)}` };
  return JSON.parse(line.slice(2));
}

if (!MODE) {
  let pass = 0;
  const fails = [];
  const ok = (name, cond, detail = '') => {
    if (cond) pass++;
    else fails.push(`${name}${detail ? ` — ${String(detail).slice(0, 600)}` : ''}`);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---- 1. the rule, on paper
  let rule = null;
  try { rule = await import(pathToFileURL(path.join(REPO, 'js/count-weeks.js')).href); } catch { rule = null; }
  ok('rule: js/count-weeks.js is there', Boolean(rule && rule.countedWeeks));
  if (rule && rule.countedWeeks) {
    const po = [15, 16, 17];
    ok('rule: off leaves the playoff weeks out', same(rule.countedWeeks([12, 13, 14, 15, 16, 17], po, false), [12, 13, 14]));
    ok('rule: on keeps every week, in order', same(rule.countedWeeks([12, 13, 14, 15, 16, 17], po, true), [12, 13, 14, 15, 16, 17]));
    ok('rule: a test works as well as a list', same(rule.countedWeeks([13, 14, 15], (w) => w > 14, false), [13, 14]));
    ok('rule: only playoff weeks left and off is nothing', same(rule.countedWeeks([15, 16], po, false), []));
    ok('rule: no weeks is no weeks', same(rule.countedWeeks([], po, true), []) && same(rule.countedWeeks(null, po, true), []));
    ok('rule: one week asked alone agrees', rule.weekCounts(15, po, false) === false && rule.weekCounts(15, po, true) === true && rule.weekCounts(14, po, false) === true);
  }

  // The stub league's own weeks: 13 regular, then one per round of the bracket
  // (`capture.playoffWeeks`, the site's one definition).
  const capture = await import(pathToFileURL(path.join(REPO, 'js/capture.js')).href);
  const stub = await import('./an-stub-season.mjs');
  const lastRegular = stub.WEEKS;
  const poWeeks = capture.playoffWeeks({
    weeks: Array.from({ length: stub.WEEKS }, (_, i) => i + 1),
    teams: Array.from({ length: stub.NTEAMS }, (_, i) => ({ id: i + 1 })),
  });
  ok('stub league: weeks 14–16 are its playoff weeks', same(poWeeks, [14, 15, 16]) && lastRegular === 13, JSON.stringify(poWeeks));

  // What a box's rows say: each figure against the weeks its preview lists.
  const weeksOf = (r) => (r.pop ? r.pop.body.map((b) => Number(b[0])) : []);
  const meanOf = (r) => (r.pop && r.pop.body.length ? r1(r.pop.body.reduce((a, b) => a + Number(b[1]), 0) / r.pop.body.length) : null);
  const addsUp = (box) => box.rows.length >= 4 && box.rows.every((r) => r.pop && Number(r.text) === meanOf(r) &&
    Number(r.pop.foot[0][r.pop.foot[0].length - 1]) === Number(r.text));
  const figures = (box) => box.rows.map((r) => `${r.name}:${r.text}`).sort();

  // ---- 2–5. Stats
  const S = run('stats', 'off');
  ok('Stats: boots clean', !S.boot && S.errors.length === 0, S.boot || S.errors.slice(0, 2).join(' | '));
  let statsOff = null;
  let statsOn = null;
  if (!S.boot) {
    const A = S.first;
    const B = S.flipped;
    statsOff = A.strength;
    ok('Stats: no network call', S.fetchCalls.length === 0, S.fetchCalls.slice(0, 2).join(' | '));
    ok('Stats: Roster strength has a switch inside its box', A.sw.there && A.sw.inPanel && A.sw.role === 'switch', JSON.stringify(A.sw));
    ok('Stats: it is the site’s switch, worded "Playoffs"', A.sw.there && /\bswitch\b/.test(A.sw.labelClass) && A.sw.text === 'Playoffs', JSON.stringify(A.sw));
    ok('Stats: it is shown, and off by default', A.sw.there && !A.sw.hidden && A.sw.checked === false, JSON.stringify(A.sw));
    const offWeeks = [...new Set(A.strength.rows.flatMap(weeksOf))].sort((a, b) => a - b);
    ok('Stats off: only regular-season weeks are counted (the box as it was)',
      offWeeks.length >= 1 && offWeeks.every((w) => w <= lastRegular), JSON.stringify(offWeeks));
    ok('Stats off: every figure is the mean of its preview’s weeks, and the preview’s Average is the figure', addsUp(A.strength),
      JSON.stringify(A.strength.rows.slice(0, 2)));
    ok('Stats off: the heading names those weeks', A.strength.heading.includes(`${offWeeks[offWeeks.length - 1]})`), A.strength.heading);
    if (B) {
      statsOn = B.strength;
      const onWeeks = [...new Set(B.strength.rows.flatMap(weeksOf))].sort((a, b) => a - b);
      ok('Stats on: the playoff weeks are counted too', same(onWeeks, [...offWeeks, ...poWeeks]), `${JSON.stringify(onWeeks)} vs ${JSON.stringify([...offWeeks, ...poWeeks])}`);
      ok('Stats on: every figure is the mean of its preview’s weeks, and the preview’s Average is the figure', addsUp(B.strength),
        JSON.stringify(B.strength.rows.slice(0, 2)));
      ok('Stats on: the heading runs to the last playoff week', B.strength.heading.includes(`${poWeeks[poWeeks.length - 1]})`), B.strength.heading);
      ok('Stats on: the figures moved', !same(figures(A.strength), figures(B.strength)), figures(B.strength).slice(0, 3).join(' '));
      // The switch only ADDS weeks: a regular week's total is the same number on and off.
      const weekTotals = (box) => Object.fromEntries(box.rows.map((r) => [r.name, Object.fromEntries((r.pop ? r.pop.body : []).map((b) => [b[0], b[1]]))]));
      const offT = weekTotals(A.strength);
      const onT = weekTotals(B.strength);
      ok('Stats on: each regular week’s total is the one it was', Object.keys(offT).length >= 4 &&
        Object.keys(offT).every((n) => Object.keys(offT[n]).every((w) => onT[n] && onT[n][w] === offT[n][w])));
      ok('Stats on: the switch is ticked and the choice saved for the site', B.sw.checked === true && S.prefOn === true, `${JSON.stringify(B.sw)} pref ${S.prefOn}`);
      ok('Stats: Schedule luck does not move', same(A.luck, B.luck), `${A.luck.heading} / ${B.luck.heading}`);
      ok('Stats: Future proj diff does not move', same(A.diff, B.diff), `${A.diff.heading} / ${B.diff.heading}`);
      ok('Stats: flipped back, the box is as it opened and the choice is cleared',
        S.back && same(figures(S.back.strength), figures(A.strength)) && S.back.strength.heading === A.strength.heading &&
        S.back.sw.checked === false && S.prefBack === null, `pref ${S.prefBack}`);
    } else {
      ok('Stats: the switch can be flipped', false, 'no switch to flip');
    }
  }

  const S2 = run('stats', 'on');
  ok('Stats, opened with the choice saved: boots clean', !S2.boot && S2.errors.length === 0, S2.boot || S2.errors.slice(0, 2).join(' | '));
  if (!S2.boot) {
    ok('Stats, opened with the choice saved: ticked', S2.first.sw.there && S2.first.sw.checked === true, JSON.stringify(S2.first.sw));
    ok('Stats, opened with the choice saved: the same figures as flipping it on', Boolean(statsOn) &&
      same(figures(S2.first.strength), figures(statsOn)) && S2.first.strength.heading === statsOn.heading,
      figures(S2.first.strength).slice(0, 3).join(' '));
  }

  // ---- 6–7. Analysis
  const N = run('analysis', 'off');
  ok('Analysis: boots clean', !N.boot && N.errors.length === 0, N.boot || N.errors.slice(0, 2).join(' | '));
  if (!N.boot) {
    const totals = (g) => g.rows.map((r) => Number(r.total)).sort((a, b) => a - b);
    const bars = (box) => (box ? box.rows.map((r) => Number(r.text)).sort((a, b) => a - b) : null);
    ok('Analysis: no network call', N.fetchCalls.length === 0, N.fetchCalls.slice(0, 2).join(' | '));
    ok('Analysis: All teams has the switch in its toolbar, worded "Playoffs"',
      N.first.sw.there && N.first.sw.inPanel && N.first.inToolbar && N.first.sw.text === 'Playoffs' && N.first.sw.role === 'switch', JSON.stringify(N.first.sw));
    // THE GRAPH VIEWS (2026-12-09): a bar a squad whose number is its Total, on
    // both measures and after the switch; the Ranks chart is drawn.
    for (const [label, g] of [['A week', N.week], ['Proj avg', N.first], ['Proj avg + playoffs', N.flipped]]) {
      if (!g) continue;
      const tableTotals = Object.fromEntries(g.rows.map((r) => [r.name, r.total.replace(/\s*[▲▼]$/, '')]));
      ok(`Analysis graph (${label}): a bar a squad`, g.graph.length === g.rows.length && g.graph.length >= 4, `${g.graph.length} vs ${g.rows.length}`);
      ok(`Analysis graph (${label}): each bar's number is that squad's Total`, g.graph.every((b) => tableTotals[b.name] === b.num),
        JSON.stringify(g.graph.map((b) => [b.name, b.num, tableTotals[b.name]])).slice(0, 300));
      ok(`Analysis graph (${label}): every bar has its slots`, g.graph.every((b) => b.segs >= 5), JSON.stringify(g.graph.map((b) => b.segs)));
    }
    ok('Analysis: the Ranks chart is drawn', N.first.ranks === 1, String(N.first.ranks));
    ok('Analysis: hidden on A week (nothing there is an average)', N.week.sw.there && N.week.sw.hidden === true && !N.week.slotGrid, JSON.stringify(N.week.sw));
    ok('Analysis: shown on Proj avg, off by default', N.first.sw.there && !N.first.sw.hidden && N.first.sw.checked === false && N.first.slotGrid, JSON.stringify(N.first.sw));
    ok('Analysis off: the Totals are Roster strength’s figures', N.first.rows.length >= 4 && same(totals(N.first), bars(statsOff)),
      `${JSON.stringify(totals(N.first))} vs ${JSON.stringify(bars(statsOff))}`);
    const offN = N.first.rows[0] ? N.first.rows[0].weeks : NaN;
    ok('Analysis off: a Total says how many regular-season weeks it averages', Number.isFinite(offN) && offN >= 1 &&
      N.first.rows.every((r) => r.weeks === offN && /regular-season week/.test(r.says)), N.first.rows[0] && N.first.rows[0].says);
    if (N.flipped) {
      ok('Analysis on: the Totals are Roster strength’s figures with the playoffs in', same(totals(N.flipped), bars(statsOn)),
        `${JSON.stringify(totals(N.flipped))} vs ${JSON.stringify(bars(statsOn))}`);
      ok('Analysis on: a Total averages the playoff weeks too, and no longer says regular-season',
        N.flipped.rows.every((r) => r.weeks === offN + poWeeks.length && !/regular-season/.test(r.says)), N.flipped.rows[0] && N.flipped.rows[0].says);
      ok('Analysis on: ticked, and it is the same saved choice as on Stats', N.flipped.sw.checked === true && N.prefOn === true, `pref ${N.prefOn}`);
      ok('Analysis on: the note no longer says playoff weeks are never counted', !/Playoff weeks are never counted/.test(N.flipped.note) &&
        /Playoff weeks are never counted/.test(N.first.note), N.flipped.note.slice(-200));
    } else {
      ok('Analysis: the switch can be flipped', false, 'no switch to flip');
    }
  }

  const N2 = run('analysis', 'on');
  ok('Analysis, opened with the choice saved: boots clean', !N2.boot && N2.errors.length === 0, N2.boot || N2.errors.slice(0, 2).join(' | '));
  if (!N2.boot) {
    ok('Analysis, opened with the choice saved: ticked, and the playoff figures', N2.first.sw.there && N2.first.sw.checked === true && Boolean(statsOn) &&
      same(N2.first.rows.map((r) => Number(r.total)).sort((a, b) => a - b), statsOn.rows.map((r) => Number(r.text)).sort((a, b) => a - b)),
      JSON.stringify(N2.first.sw));
  }

  // The Trade page draws the same grid and has no such switch: it never hands
  // the grid the choice, so its figures stay regular-season.
  const trade = readFileSync(path.join(REPO, 'js/trade-page.js'), 'utf8');
  ok('Trade: its copy of the grid is not handed the choice', !/countPlayoffs/.test(trade));

  console.log(`playoff-switch-check: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exit(fails.length ? 1 : 0);
}
