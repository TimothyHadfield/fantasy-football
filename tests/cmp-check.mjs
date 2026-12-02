// The "Your …" comparison rows on the Add players page, end to end against the
// real waivers.html + js/waivers-page.js.
//
//   node cmp-check.mjs
//
// The squad is hand-built in cmp-stub-season.mjs so every answer is known by
// construction, and every "which player is worst" assertion recomputes the
// average here from the stub's raw numbers rather than trusting the page.
//
// Run it with `npm test` from tests/, or on its own with `node cmp-check.mjs`.

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { REPO } from './repo.mjs';
import { emit } from './emit.mjs';

const CONN = { leagueId: '99', season: 2026, teamId: 4 };
const NO_TEAM = { leagueId: '99', season: 2026 };
const LIVE = { 'waivers.source': 'live' };

// THE PREVIOUS WEEKS (2026-10-04). The stub's schedule has weeks 1-3 played, so
// both tables now draw three columns before week 4 — ESPN's projection for each
// played week — and the page buys each played week's wire and rosters once,
// after the priced weeks. Every index into the week cells below is offset by
// this, and every list of requests carries [1, 2, 3] as well.
const PAST = 3;
const WEEK0 = 5 + PAST;   // the wire table's first PRICED week cell (week 4)

// A league's frozen Value lines, in the shape js/value.js `buildBase` writes
// (the same ones wv-test.mjs uses): they sit inside the stub wire's projections.
const VALUE_BASE = {
  v: 1,
  setAt: Date.UTC(2026, 8, 29, 12),
  week: 4,
  lines: {
    QB: { waiver: 14, starter: 18, agents: 3, starters: 10 },
    RB: { waiver: 8, starter: 11, agents: 3, starters: 20 },
    WR: { waiver: 8, starter: 11, agents: 3, starters: 20 },
    TE: { waiver: 5.5, starter: 7.5, agents: 3, starters: 10 },
    K: { waiver: 7, starter: 9.5, agents: 3, starters: 10 },
    DST: { waiver: 6, starter: 8, agents: 3, starters: 10 },
  },
};

const SCENARIOS = {
  mine: {
    label: '(a) your worst man at each position, in the same table',
    prefs: LIVE, conn: CONN,
  },
  widen: {
    label: '(b) widening the span re-picks the worst man',
    prefs: LIVE, conn: CONN,
    after: async ({ document, window }) => {
      const season = await import('./cmp-stub-season.mjs');
      const espn = await import('./wv-stub-espn.mjs');
      const before = {
        rosterFetches: season.calls.rosterWeeks.slice(),
        wireFetches: espn.calls.weeks.slice(),
        rows: mineSnapshot(document),
      };
      document.querySelector('#spanFilter button[data-span="6"]')
        .dispatchEvent(new window.Event('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
      globalThis.__cmp = {
        before,
        after: mineSnapshot(document),
        rosterFetches: season.calls.rosterWeeks.slice(),
        wireFetches: espn.calls.weeks.slice(),
        cost: document.getElementById('spanCost').textContent.replace(/\s+/g, ' ').trim(),
      };
    },
  },
  filter: {
    label: '(c) the position filter, the counts, and no refetch',
    prefs: LIVE, conn: CONN,
    after: async ({ document, window }) => {
      const season = await import('./cmp-stub-season.mjs');
      const espn = await import('./wv-stub-espn.mjs');
      const click = (sel) =>
        document.querySelector(sel).dispatchEvent(new window.Event('click', { bubbles: true }));
      const count = (pos) =>
        document.querySelector(`#posFilter button[data-pos="${pos}"] .seg-count`).textContent.trim();
      const snap = () => ({
        rows: [...document.querySelectorAll('#waiverTable tbody tr')].map((tr) => ({
          mine: /\bmine\b/.test(tr.getAttribute('class') || ''),
          name: tr.children[0].textContent.replace(/\s+/g, ' ').trim(),
          pos: tr.children[1].textContent.trim(),
        })),
      });

      const takenCount = (pos) =>
        document.querySelector(`#takenPosFilter button[data-pos="${pos}"] .seg-count`)
          .textContent.trim();
      const takenPos = () =>
        [...document.querySelectorAll('#takenTable tbody tr')]
          .filter((tr) => !/\bempty-row\b/.test(tr.getAttribute('class') || ''))
          .map((tr) => tr.children[1].textContent.trim().replace(/\d+$/, ''));

      const out = {
        counts: {
          ALL: count('ALL'), QB: count('QB'), RB: count('RB'), WR: count('WR'),
          TE: count('TE'), FLEX: count('FLEX'), DST: count('DST'),
        },
        takenFlexCount: takenCount('FLEX'),
        fetchesBefore: {
          roster: season.calls.rosterWeeks.slice(), wire: espn.calls.weeks.slice(),
        },
      };
      click('#posFilter button[data-pos="QB"]');
      out.qb = snap();
      click('#posFilter button[data-pos="DST"]');
      out.dst = snap();
      click('#posFilter button[data-pos="ALL"]');
      out.all = snap();

      // FLEX. The comparison rows follow the wire's filter, so this is where a
      // "Your FLEX3" row would appear if the filter ever leaked into a label.
      click('#posFilter button[data-pos="FLEX"]');
      out.flex = snap();
      out.flexLabel = (document.querySelector('#waiverStats .stat .k') || {}).textContent || '';
      click('#posFilter button[data-pos="ALL"]');

      // The taken table in THIS league holds no defense at all — every squad but
      // yours is a quarterback and a running back — so it is the one place in
      // the suites where a filter can empty a table that has rows in it, which
      // is the only way to read the empty state's prose as rendered.
      click('#takenPosFilter button[data-pos="DST"]');
      const emptyRow = document.querySelector('#takenTable tbody tr.empty-row');
      out.takenDstEmpty = emptyRow ? emptyRow.textContent.replace(/\s+/g, ' ').trim() : '';
      click('#takenPosFilter button[data-pos="FLEX"]');
      out.takenFlexPos = takenPos();
      out.takenFlexEmpty = document.querySelectorAll('#takenTable tbody tr.empty-row').length;
      out.takenAll = (() => {
        click('#takenPosFilter button[data-pos="ALL"]');
        return takenPos();
      })();
      out.fetchesAfter = {
        roster: season.calls.rosterWeeks.slice(), wire: espn.calls.weeks.slice(),
      };
      globalThis.__cmp = out;
    },
  },
  'no-team': {
    label: '(d) nobody set as you: no rows, and the note says how to turn them on',
    prefs: LIVE, conn: NO_TEAM,
  },
  'roster-refused': {
    label: '(e) ESPN refuses every roster week',
    prefs: LIVE, conn: CONN,
    env: { CMP_FAIL_ROSTER_WEEKS: '4,5,6' },
  },
  'roster-partial': {
    label: '(f) ESPN refuses one roster week',
    prefs: LIVE, conn: CONN,
    env: { CMP_FAIL_ROSTER_WEEKS: '5' },
  },
  // Bye weeks KNOWN: the wire's Player 00 (team 1) is on bye in week 5, which
  // is still a Bye; Player 03 (team 4, OUT) is 0.00 in week 4, which is not;
  // and your Wynn Larch (TEN = 10, OUT) is 0.00 in week 5, which is not his
  // bye either. Plus two wire men on waivers.
  value: {
    label: '(h) Proj | Value: the green box is judged on projections in both',
    prefs: LIVE, conn: CONN,
    env: { FF_VALUE: JSON.stringify({ base: VALUE_BASE, weeks: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13], players: {} }) },
    after: async ({ document, window }) => {
      const snap = () => [...document.querySelectorAll('#waiverTable tbody tr:not(.mine)')]
        .flatMap((tr) => [...tr.children].slice(WEEK0).map((td, i) => ({
          key: `${tr.getAttribute('data-player')}|${i}`,
          v: td.getAttribute('data-v'),
          boxed: /\bbeats\b/.test(td.getAttribute('class') || ''),
        })));
      const out = { proj: snap() };
      document.querySelector('#showToggle button[data-show="value"]')
        .dispatchEvent(new window.Event('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
      const on = document.querySelector('#showToggle button.on');
      out.shown = on ? on.getAttribute('data-show') : null;
      out.value = snap();
      out.hot = document.querySelectorAll('td.hot').length;
      globalThis.__cmp = out;
    },
  },
  'byes-waivers': {
    label: '(g) a zero is a bye only in the bye week; the W tag; the phone jump link',
    prefs: LIVE, conn: CONN,
    env: {
      CMP_BYES: '{"1":5,"4":9,"10":11}', CMP_OUT: '1', WV_OUT_ZERO: '1', WV_WAIVERS: '1',
    },
  },
};

/** The "Your …" rows as {label, name, pos, avg, boxed, weekValues}. */
function mineSnapshot(document) {
  return [...document.querySelectorAll('#waiverTable tbody tr.mine')].map((tr) => {
    const cells = [...tr.children];
    return {
      label: (tr.querySelector('.mine-tag') || {}).textContent || '',
      name: cells[0].textContent.replace(/\s+/g, ' ').trim(),
      pos: cells[1].textContent.trim(),
      avg: cells[3].getAttribute('data-v'),
      boxed: cells.slice(WEEK0).filter((td) => /\bbeats\b/.test(td.getAttribute('class') || '')).length,
      week: cells.slice(WEEK0).map((td) => td.getAttribute('data-v')),
    };
  });
}

// ------------------------------------------------------------------- child

async function boot(scenario) {
  const cfg = SCENARIOS[scenario];
  const html = readFileSync(path.join(REPO, 'waivers.html'), 'utf8');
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
      const head = kids(this, 'THEAD')[0];
      const rows = [];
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

  if (!window.location) {
    window.location = {
      href: 'http://localhost/', origin: 'http://localhost', protocol: 'http:',
      pathname: '/waivers.html', search: '', hash: '',
    };
  }
  globalThis.location = window.location;
  if (!window.postMessage) window.postMessage = () => {};

  const store = new Map();
  if (cfg.prefs) store.set('ff.prefs', JSON.stringify(cfg.prefs));
  if (cfg.conn) store.set('ff.connection', JSON.stringify(cfg.conn));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };

  const fetchCalls = [];
  const fetch = async (url) => {
    fetchCalls.push(String(url));
    throw new Error(`unexpected network call: ${url}`);
  };

  Object.assign(globalThis, {
    window, document, localStorage, fetch,
    HTMLElement: window.HTMLElement, CustomEvent: window.CustomEvent,
    Event: window.Event, Node: window.Node,
    getComputedStyle: () => ({ position: '', getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  window.localStorage = localStorage;
  window.ResizeObserver = globalThis.ResizeObserver;
  window.requestAnimationFrame = globalThis.requestAnimationFrame;

  const errors = [];
  const origError = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };
  const rejections = [];
  process.on('unhandledRejection', (r) => rejections.push(String(r)));

  await import(pathToFileURL(path.join(REPO, 'js/waivers-page.js')).href);
  await new Promise((r) => setTimeout(r, cfg.wait ?? 2000));
  if (cfg.after) await cfg.after({ document, window });
  console.error = origError;

  return { document, errors, fetchCalls, rejections, cfg };
}

// ------------------------------------------------------------- assertions

function makeChecker() {
  const out = [];
  return {
    out,
    ok(name, cond, detail = '') {
      out.push({ name, pass: Boolean(cond), detail: cond ? '' : String(detail).slice(0, 400) });
    },
  };
}

const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const near = (a, b) => a !== null && b !== null && Math.abs(Number(a) - Number(b)) < 0.005;

async function check(scenario, boot) {
  const c = makeChecker();
  const d = boot.document;
  const $ = (id) => d.getElementById(id);
  // The short status line (demo notice, refusals, progress) sits visibly above
  // the table; the rest is tucked in the explanation below it. Both are read.
  // Redesign 2026-12-01: with nobody set as you, the reason is the "?" beside
  // "Pick your team" (#pickHelp) rather than a line above the table.
  const pickShown = $('pickQ') && !$('pickQ').hasAttribute('hidden') && !$('teamPick').hasAttribute('hidden');
  const note = txt($('waiverStatus')) + ' ' + (pickShown ? txt($('pickHelp')) + ' ' : '') + txt($('waiverNote'));
  const season = await import('./cmp-stub-season.mjs');
  const espn = await import('./wv-stub-espn.mjs');

  const allRows = [...d.querySelectorAll('#waiverTable tbody tr')];
  const mine = mineSnapshot(d);

  c.ok('no console errors', boot.errors.length === 0, boot.errors.slice(0, 2).join(' | '));
  c.ok('no unhandled rejections', boot.rejections.length === 0, boot.rejections.slice(0, 2).join(' | '));
  c.ok('no unexpected network calls', boot.fetchCalls.length === 0, boot.fetchCalls.slice(0, 2).join(' | '));

  // The worst man at each position, worked out here rather than read off the
  // page, so the page is being checked against arithmetic and not against itself.
  const worstOver = (weeks) => {
    const held = new Map();
    for (const p of season.MINE) {
      if (!held.has(p.position)) held.set(p.position, []);
      held.get(p.position).push({ p, avg: season.expectedAvg(p.playerId, weeks) });
    }
    const out = new Map();
    for (const [pos, group] of held) {
      const rated = group.filter((r) => r.avg !== null);
      if (!rated.length) continue;
      out.set(pos, {
        ...rated.reduce((a, b) => (b.avg < a.avg ? b : a)),
        depth: group.length,
      });
    }
    return out;
  };

  // ---- (a) the rows themselves --------------------------------------------
  if (scenario === 'mine') {
    const want = worstOver([4, 5, 6]);

    c.ok('one comparison row per position held, and no more',
      mine.length === 5, `${mine.length}: ${mine.map((m) => m.label).join(',')}`);
    c.ok('no row for a position he does not roster',
      !mine.some((m) => m.pos === 'DST') && season.MINE.every((p) => p.position !== 'DST'),
      mine.map((m) => m.pos).join(','));
    c.ok('one row per position he DOES roster',
      ['QB', 'RB', 'WR', 'TE', 'K'].every((p) => mine.filter((m) => m.pos === p).length === 1),
      mine.map((m) => `${m.pos}:${m.label}`).join(','));

    // The label's number is his depth there.
    const labels = mine.map((m) => m.label).sort().join(' ');
    c.ok('the label is "Your <pos><depth>"',
      labels === 'Your K2 Your QB3 Your RB4 Your TE2 Your WR5', labels);
    c.ok('the number equals the count he holds at that position',
      mine.every((m) => m.label === `Your ${m.pos}${want.get(m.pos).depth}`),
      mine.map((m) => `${m.label}/${want.get(m.pos).depth}`).join(','));

    // The man named really is his lowest average there.
    const wrongMan = mine.filter((m) => !m.name.includes(want.get(m.pos).p.name));
    c.ok('each row names his lowest-averaging player at that position',
      wrongMan.length === 0,
      wrongMan.map((m) => `${m.label} got ${m.name} want ${want.get(m.pos).p.name}`).join(' | '));

    const wrongAvg = mine.filter((m) => !near(m.avg, want.get(m.pos).avg));
    c.ok('the Avg shown is the mean over the weeks shown that project above zero',
      wrongAvg.length === 0,
      wrongAvg.map((m) => `${m.label} got ${m.avg} want ${want.get(m.pos).avg}`).join(' | '));

    const wr = mine.find((m) => m.pos === 'WR');
    c.ok('a bye on one of your men shows the zero ESPN returned, and leaves his Avg',
      wr && wr.week[1] === '0' && near(wr.avg, 4), JSON.stringify(wr));
    const te = mine.find((m) => m.pos === 'TE');
    c.ok('and the better tight end is not punished for a week ESPN had no number for',
      te && te.name.includes('Tobin Nash'), te && te.name);

    // Never boxed: the box is about a man you could add.
    c.ok('not one comparison-row week cell is boxed',
      mine.every((m) => m.boxed === 0), JSON.stringify(mine.map((m) => [m.label, m.boxed])));

    // ---- THE GREEN NUMBER IS GONE (Tim, 2026-10-09) -------------------------
    c.ok('NO CELL CARRIES THE GREEN-NUMBER CLASS, in either table',
      d.querySelectorAll('td.hot').length === 0, `${d.querySelectorAll('td.hot').length} td.hot`);
    c.ok('nor does the key or the note show it',
      !$('waiverLegend').querySelector('.hot') && !$('waiverNote').querySelector('.hot-key') &&
      !/worth starting/i.test(txt($('waiverLegend')) + ' ' + note),
      txt($('waiverLegend')));

    // ---- THE GREEN BOX: YOU WOULD START HIM THAT WEEK -----------------------
    //
    // Nobody in the stub is in a lineup, so the league's slots are the site's
    // default: QB, 2 RB, 3 WR, TE, FLEX, D/ST, K. Your best lineup, by hand:
    //   QB 24 · RB 15, 12 · WR 16, 13, 11 · TE 6 in week 4 (Mercer has no number),
    //   12 after · FLEX 9 (Falkner; Kelso's 9 is level) · K 9 · D/ST EMPTY.
    // So a free agent starts for you by projecting STRICTLY over:
    const BAR = {
      4: { QB: 24, RB: 9, WR: 9, TE: 6, K: 9, DST: -Infinity },
      5: { QB: 24, RB: 9, WR: 9, TE: 9, K: 9, DST: -Infinity },
      6: { QB: 24, RB: 9, WR: 9, TE: 9, K: 9, DST: -Infinity },
    };
    // ...which is NOT what the box used to mean — over your worst man there
    // (the "Your …" row), these numbers:
    const WORST = {
      4: { QB: 13, RB: 8, WR: 4, TE: 6, K: 7 },
      5: { QB: 13, RB: 8, WR: 0, TE: 6, K: 7 },
      6: { QB: 13, RB: 8, WR: 4, TE: 6, K: 7 },
    };
    const wrongBox = [];
    const seen = { cells: 0, boxed: 0, oldOnly: 0, newOnly: 0, flex: 0, benchOnly: 0 };
    for (const tr of allRows) {
      if (/\bmine\b/.test(tr.getAttribute('class') || '')) continue;
      const pos = tr.children[1].textContent.trim();
      for (const week of [4, 5, 6]) {
        const td = tr.children[WEEK0 + week - 4];
        const raw = td.getAttribute('data-v');
        const boxed = /\bbeats\b/.test(td.getAttribute('class') || '');
        if (raw === null || Number(raw) === 0) {
          if (boxed) wrongBox.push(`${pos} wk${week} ${raw} boxed`);
          continue;
        }
        const v = Number(raw);
        const want = v > BAR[week][pos];
        const old = WORST[week][pos] !== undefined && v > WORST[week][pos];
        seen.cells++;
        if (boxed) seen.boxed++;
        if (old && !want) seen.oldOnly++;
        if (!old && want) seen.newOnly++;
        // Through the FLEX alone: over your flex man, not over your RB2 / WR3.
        if (want && ((pos === 'RB' && v <= 12) || (pos === 'WR' && v <= 11))) seen.flex++;
        // Better than a man on your bench, and still not a starter.
        if (!want && pos === 'RB' && v > 8) seen.benchOnly++;
        if (boxed !== want) wrongBox.push(`${pos} wk${week} ${v} ${boxed ? 'boxed' : 'not boxed'}`);
      }
    }
    c.ok('A WEEK IS BOXED EXACTLY WHEN HE WOULD MAKE YOUR BEST LINEUP THAT WEEK',
      seen.cells > 150 && wrongBox.length === 0,
      `${wrongBox.length} of ${seen.cells} wrong: ${wrongBox.slice(0, 6).join(' | ')}`);
    c.ok('some are boxed and some are not', seen.boxed > 20 && seen.cells - seen.boxed > 20,
      JSON.stringify(seen));
    c.ok('the fixture tells the two meanings apart: weeks that beat your worst man and would not start',
      seen.oldOnly > 20 && seen.benchOnly > 0, JSON.stringify(seen));
    c.ok('and weeks that start with nobody of yours to beat — the empty D/ST slot',
      seen.newOnly > 0, JSON.stringify(seen));
    c.ok('FLEX counts: an RB or WR over your flex man is boxed without beating a starter at his own position',
      seen.flex > 0, JSON.stringify(seen));
    c.ok('no wire QB is boxed: none out-projects your starter, though most beat Your QB3',
      [...allRows].filter((tr) => !/\bmine\b/.test(tr.getAttribute('class') || '') &&
        tr.children[1].textContent.trim() === 'QB')
        .every((tr) => !tr.querySelector('td.beats')), 'a boxed QB');
    c.ok('the key says what the box means, in Tim’s words',
      /you would start them/.test(txt($('waiverLegend'))) && !/beats your worst man/.test(txt($('waiverLegend'))),
      txt($('waiverLegend')));
    c.ok('and the note says it in one sentence',
      /boxed in green is one where they would make your best lineup/.test(note) &&
      !/out-projects your own worst man/.test(note), note.slice(0, 300));

    // In the table with everyone else.
    c.ok('the comparison rows live in the same tbody as the wire',
      allRows.length === 65, `${allRows.length}`);
    c.ok('they are marked as not-a-free-agent',
      allRows.filter((r) => /\bmine\b/.test(r.getAttribute('class') || '')).length === 5,
      'no .mine rows');
    c.ok('and carry the label in the identity column',
      [...d.querySelectorAll('#waiverTable tbody tr.mine .mine-tag')].length === 5, 'no labels');

    // Sorting: the default is Avg, best first, and your rows take part in it.
    const avgs = allRows.map((r) => {
      const v = r.children[3].getAttribute('data-v');
      return v === null ? null : Number(v);
    });
    const monotonic = avgs.every((v, i) => i === 0 || v === null || avgs[i - 1] === null || v <= avgs[i - 1]);
    c.ok('the whole table is still ordered by Avg, comparison rows included', monotonic,
      JSON.stringify(avgs.slice(0, 8)));

    const isMine = allRows.map((r) => /\bmine\b/.test(r.getAttribute('class') || ''));
    const interior = isMine
      .map((m, i) => m && isMine.slice(0, i).some((x) => !x) && isMine.slice(i + 1).some((x) => !x))
      .filter(Boolean).length;
    c.ok('they are interleaved with the wire rather than pinned to one end',
      interior >= 3, `${interior} of ${mine.length} sit inside the wire`);

    // The one that matters: your QB has available players on both sides of him,
    // so the sort is answering "who beats the man I would drop" directly.
    const qbIndex = allRows.findIndex((r) => /\bmine\b/.test(r.getAttribute('class') || '') &&
      r.children[1].textContent.trim() === 'QB');
    c.ok('wire players sit both above and below your own QB',
      qbIndex > 0 && isMine.slice(0, qbIndex).some((m) => !m) &&
      isMine.slice(qbIndex + 1).some((m) => !m),
      `your QB is row ${qbIndex + 1} of ${allRows.length}`);

    // The counts stay about players you can add.
    c.ok('the All count is the pool, not the pool plus your rows',
      txt(d.querySelector('#posFilter button[data-pos="ALL"] .seg-count')) === '60',
      txt(d.querySelector('#posFilter button[data-pos="ALL"] .seg-count')));
    c.ok('and the QB count does not include your own QB',
      txt(d.querySelector('#posFilter button[data-pos="QB"] .seg-count')) === '10',
      txt(d.querySelector('#posFilter button[data-pos="QB"] .seg-count')));

    // The doubled cost, said out loud.
    c.ok('each shown week cost a wire request and a roster request, and each played week one more of each',
      JSON.stringify(espn.calls.weeks.slice().sort()) === JSON.stringify([1, 2, 3, 4, 5, 6]) &&
      JSON.stringify(season.calls.rosterWeeks.slice().sort()) === JSON.stringify([1, 2, 3, 4, 5, 6]),
      `${JSON.stringify(espn.calls.weeks)} / ${JSON.stringify(season.calls.rosterWeeks)}`);
    c.ok('the priced weeks are bought first, the played weeks after them',
      JSON.stringify(espn.calls.weeks.slice(0, 3).sort()) === JSON.stringify([4, 5, 6]) &&
      JSON.stringify(season.calls.rosterWeeks.slice(0, 3).sort()) === JSON.stringify([4, 5, 6]),
      `${JSON.stringify(espn.calls.weeks)} / ${JSON.stringify(season.calls.rosterWeeks)}`);
    c.ok('the cost line names the played weeks too',
      /Played weeks: up to 6 more\./.test(txt($('spanCost'))), txt($('spanCost')));
    c.ok('the cost line says six requests, not three',
      /3 weeks = 6 requests to ESPN/.test(txt($('spanCost'))), txt($('spanCost')));
    // The sentence was shortened for the phone on 2026-09-16.
    c.ok('and says what the second one is for',
      /wire \+ rosters per week/.test(txt($('spanCost'))), txt($('spanCost')));

    c.ok('the colour key shows the shading and the Your row',
      [...$('waiverLegend').querySelectorAll('[data-compare]')].length === 2 &&
      [...$('waiverLegend').querySelectorAll('[data-compare]')].every((k) => !k.hasAttribute('hidden')),
      'a comparison key is hidden');

    // The note.
    c.ok('the note says what a Your … row is',
      /is one of your own players rather than someone you can add/.test(note), note);
    c.ok('the note says worst means lowest Avg over the weeks currently shown',
      /lowest Avg over the weeks currently shown/.test(note) &&
      /widening the span can change which of your men appears/.test(note), note);
    c.ok('the note says the number is his depth there',
      /The number is your depth there/.test(note) &&
      /QB3 because you hold three quarterbacks/.test(note), note);
    c.ok('the note says they are never green and never counted',
      /never coloured green/.test(note) && /never counted on the position buttons/.test(note), note);
  }

  // ---- (b) widening ---------------------------------------------------------
  if (scenario === 'widen') {
    const w = globalThis.__cmp || {};
    const was = worstOver([4, 5, 6]);
    const now = worstOver([4, 5, 6, 7, 8, 9]);

    const beforeQb = (w.before.rows || []).find((m) => m.pos === 'QB');
    const afterQb = (w.after || []).find((m) => m.pos === 'QB');

    c.ok('the arithmetic really does change hands', was.get('QB').p.name !== now.get('QB').p.name,
      `${was.get('QB').p.name} -> ${now.get('QB').p.name}`);
    c.ok('the narrow span names the man who is worst over three weeks',
      beforeQb && beforeQb.name.includes(was.get('QB').p.name), beforeQb && beforeQb.name);
    c.ok('widening re-picks him for the six weeks now shown',
      afterQb && afterQb.name.includes(now.get('QB').p.name), afterQb && afterQb.name);
    c.ok('the label still states his depth, which the span cannot change',
      beforeQb && afterQb && beforeQb.label === 'Your QB3' && afterQb.label === 'Your QB3',
      `${beforeQb && beforeQb.label} -> ${afterQb && afterQb.label}`);
    c.ok('and the Avg is recomputed over the wider span',
      afterQb && near(afterQb.avg, now.get('QB').avg),
      `${afterQb && afterQb.avg} vs ${now.get('QB').avg}`);
    c.ok('every position still has exactly one row',
      (w.after || []).length === 5, `${(w.after || []).length}`);

    c.ok('widening buys only the roster weeks it does not hold',
      JSON.stringify(w.rosterFetches.slice().sort((a, b) => a - b)) ===
        JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9]), JSON.stringify(w.rosterFetches));
    c.ok('and no week is fetched twice',
      new Set(w.rosterFetches).size === w.rosterFetches.length, JSON.stringify(w.rosterFetches));
    c.ok('the wire is bought the same way',
      JSON.stringify(w.wireFetches.slice().sort((a, b) => a - b)) ===
        JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9]), JSON.stringify(w.wireFetches));
    c.ok('the cost line keeps up', /6 weeks = 12 requests to ESPN/.test(w.cost || ''), w.cost);
  }

  // ---- (c) filtering --------------------------------------------------------
  if (scenario === 'filter') {
    const w = globalThis.__cmp || {};
    c.ok('the counts are available players only',
      w.counts.ALL === '60' && w.counts.QB === '10' && w.counts.WR === '17' && w.counts.DST === '8',
      JSON.stringify(w.counts));

    const qbMine = w.qb.rows.filter((r) => r.mine);
    c.ok('filtering to QB keeps exactly one comparison row',
      qbMine.length === 1 && qbMine[0].name.startsWith('Your QB3'), JSON.stringify(qbMine));
    c.ok('and the ten available quarterbacks with it',
      w.qb.rows.length === 11 && w.qb.rows.every((r) => r.pos === 'QB'), `${w.qb.rows.length}`);

    c.ok('a position he does not roster shows the wire alone',
      w.dst.rows.length === 8 && w.dst.rows.every((r) => !r.mine), `${w.dst.rows.length}`);
    c.ok('clearing the filter brings everything back',
      w.all.rows.length === 65 && w.all.rows.filter((r) => r.mine).length === 5,
      `${w.all.rows.length}`);

    // ---- FLEX, and the labels it must not touch -----------------------------
    //
    // A comparison row's label is his real position and your depth there. FLEX
    // spans three of them, so a label that followed the filter would read "Your
    // FLEX11" and quietly claim you hold eleven flex men — which is not a thing.
    const wantWireFlex = w.all.rows.filter((r) => !r.mine && ['RB', 'WR', 'TE'].includes(r.pos));
    const flexMine = w.flex.rows.filter((r) => r.mine);
    c.ok('FLEX keeps every available running back, receiver and tight end',
      w.flex.rows.filter((r) => !r.mine).length === wantWireFlex.length,
      `${w.flex.rows.filter((r) => !r.mine).length} of ${wantWireFlex.length}`);
    c.ok('and nothing else',
      w.flex.rows.every((r) => ['RB', 'WR', 'TE'].includes(r.pos)),
      [...new Set(w.flex.rows.map((r) => r.pos))].join(','));
    c.ok('YOUR OWN ROWS COME WITH THEM, STILL LABELLED BY THEIR REAL POSITION',
      flexMine.length === 3 &&
      JSON.stringify(flexMine.map((r) => r.name.split(' ').slice(0, 1)[0]).sort()) ===
        JSON.stringify(['Your', 'Your', 'Your']) &&
      ['Your RB4', 'Your WR5', 'Your TE2'].every((label) =>
        flexMine.some((r) => r.name.startsWith(label))),
      JSON.stringify(flexMine.map((r) => r.name)));
    c.ok('and not one of them is relabelled for the filter',
      flexMine.every((r) => !/FLEX/i.test(r.name)), JSON.stringify(flexMine.map((r) => r.name)));
    c.ok('the FLEX count is RB + WR + TE, and available players only',
      Number(w.counts.FLEX) ===
        Number(w.counts.RB) + Number(w.counts.WR) + Number(w.counts.TE) &&
      Number(w.counts.FLEX) === wantWireFlex.length,
      `${w.counts.FLEX} vs ${w.counts.RB}+${w.counts.WR}+${w.counts.TE}, ` +
      `${wantWireFlex.length} rows`);
    c.ok('the strip label reads as the three positions, not as the button',
      /^Available RB\/WR\/TE$/.test((w.flexLabel || '').trim()), w.flexLabel);

    // ---- the empty state, in prose ------------------------------------------
    c.ok('an emptied table names the position as English, not as a token',
      /^Nobody in this league is holding a defense right now\./.test(w.takenDstEmpty || ''),
      w.takenDstEmpty);
    c.ok('and says how to get back out of it',
      /Switch the filter back to All/.test(w.takenDstEmpty || ''), w.takenDstEmpty);
    c.ok('while FLEX on the same table is not empty, because it spans three positions',
      w.takenFlexEmpty === 0 && (w.takenFlexPos || []).length > 0,
      `${w.takenFlexEmpty} empty rows, ${(w.takenFlexPos || []).length} rows`);
    c.ok('and holds exactly the flex-eligible men the league is holding',
      (w.takenFlexPos || []).every((p) => ['RB', 'WR', 'TE'].includes(p)) &&
      (w.takenFlexPos || []).length ===
        (w.takenAll || []).filter((p) => ['RB', 'WR', 'TE'].includes(p)).length,
      `${JSON.stringify([...new Set(w.takenFlexPos || [])])} — ${(w.takenFlexPos || []).length} of ` +
      `${(w.takenAll || []).length}`);
    c.ok('which the count on its own button agrees with',
      Number(w.takenFlexCount) === (w.takenFlexPos || []).length,
      `${w.takenFlexCount} vs ${(w.takenFlexPos || []).length}`);

    c.ok('switching the position filter refetches no wire week',
      JSON.stringify(w.fetchesBefore.wire) === JSON.stringify(w.fetchesAfter.wire),
      `${JSON.stringify(w.fetchesBefore.wire)} -> ${JSON.stringify(w.fetchesAfter.wire)}`);
    c.ok('and refetches no roster week either',
      JSON.stringify(w.fetchesBefore.roster) === JSON.stringify(w.fetchesAfter.roster),
      `${JSON.stringify(w.fetchesBefore.roster)} -> ${JSON.stringify(w.fetchesAfter.roster)}`);
  }

  // ---- (d) nobody is you ----------------------------------------------------
  if (scenario === 'no-team') {
    c.ok('there are no comparison rows', mine.length === 0, JSON.stringify(mine));
    c.ok('the wire is still there', allRows.length === 60, `${allRows.length}`);
    // The rosters are bought anyway now, and these two assertions used to say
    // the opposite. Nobody being set as you costs you the comparison rows and
    // nothing else: the Taken players table needs every squad in the league
    // whether or not one of them is yours, so the roster read is unconditional
    // and a week costs two requests for everybody.
    c.ok('the rosters are still bought, for the taken table',
      JSON.stringify(season.calls.rosterWeeks.slice().sort((a, b) => a - b)) ===
        JSON.stringify([1, 2, 3, 4, 5, 6]), JSON.stringify(season.calls.rosterWeeks));
    c.ok('so the cost line still says two requests a week, not one',
      /3 weeks = 6 requests to ESPN \(wire \+ rosters per week/
        .test(txt($('spanCost'))), txt($('spanCost')));
    c.ok('the note says why there are none',
      /Nobody is set as you/.test(note), note);
    c.ok('and names the control that turns them on',
      /“You are” menu in the connection bar/.test(note), note);
    c.ok('and says what turning them on would give you',
      /Your QB3/.test(note) && /worst man there/.test(note), note);
    // Redesign 2026-12-01 (Tim: "wordinsss is removed or hidden"): the reason
    // moved from above the table to a "?" beside the picker, which now reads
    // "Pick your team". Not inside the table's How-to-read toggle.
    c.ok('that reason is one tap away, beside "Pick your team", not in the table\'s toggle',
      pickShown && /Nobody is set as you/.test(txt($('pickHelp'))) &&
        txt($('teamLabel')) === 'Pick your team' && !$('pickHelp').closest('details.explain') &&
        !/Nobody is set as you/.test(txt($('waiverStatus'))),
      `${txt($('teamLabel'))} | ${txt($('waiverStatus'))}`);
    c.ok('and the colour key drops the two cues that cannot appear',
      [...$('waiverLegend').querySelectorAll('[data-compare]')].every((k) => k.hasAttribute('hidden')),
      'a comparison key is still showing');
  }

  // ---- no lineup of yours, no box -------------------------------------------
  if (scenario === 'no-team' || scenario === 'roster-refused') {
    c.ok('NOBODY’S LINEUP TO CRACK: not one cell is boxed, and none is a green number',
      allRows.length === 60 && d.querySelectorAll('td.beats').length === 0 &&
      d.querySelectorAll('td.hot').length === 0,
      `${d.querySelectorAll('td.beats').length} boxed, ${d.querySelectorAll('td.hot').length} green`);
  }
  if (scenario === 'roster-partial') {
    const boxedIn = (week) => allRows.filter((tr) =>
      /\bbeats\b/.test(tr.children[WEEK0 + week - 4].getAttribute('class') || '')).length;
    c.ok('a week whose rosters never arrived has no lineup to judge: no box in it, boxes beside it',
      boxedIn(5) === 0 && boxedIn(4) > 0 && boxedIn(6) > 0, `${boxedIn(4)} / ${boxedIn(5)} / ${boxedIn(6)}`);
  }

  // ---- (h) Proj | Value: the box is a lineup question, so it does not move ---
  if (scenario === 'value') {
    const w = globalThis.__cmp || {};
    c.ok('the switch is there and was pressed', w.shown === 'value', String(w.shown));
    // By man and week, never by place: the table re-sorts on the Values.
    const onValue = new Map((w.value || []).map((x) => [x.key, x]));
    const changed = (w.proj || []).filter((x) => onValue.has(x.key) && x.v !== onValue.get(x.key).v).length;
    c.ok('the numbers really did change to Values',
      w.proj && w.value && w.proj.length === w.value.length && changed > 50, `${changed} cells changed`);
    const moved = (w.proj || []).filter((x) => !onValue.has(x.key) || x.boxed !== onValue.get(x.key).boxed);
    c.ok('NOT ONE BOX MOVES between Proj and Value',
      w.proj && w.proj.some((x) => x.boxed) && w.proj.some((x) => !x.boxed) && moved.length === 0,
      `${moved.length} moved: ${moved.slice(0, 4).map((x) => x.key).join(',')}`);
    c.ok('and no green number in either', w.hot === 0, `${w.hot}`);
  }

  // ---- (e) every roster week refused ---------------------------------------
  if (scenario === 'roster-refused') {
    c.ok('there are no comparison rows to draw', mine.length === 0, JSON.stringify(mine));
    c.ok('the wire is still shown in full', allRows.length === 60, `${allRows.length}`);
    c.ok('the note says the comparison is missing and why',
      /ESPN refused your rosters for every week shown/.test(note), note);
    c.ok('the note names the weeks', /\(4, 5 and 6\)/.test(note), note);
    c.ok('and says what to do about it', /Reload the page to try again/.test(note), note);
    c.ok('the wire is not blamed for it', !/ESPN did not return week/.test(note), note);
  }

  // ---- (f) one roster week refused -----------------------------------------
  if (scenario === 'roster-partial') {
    const want = worstOver([4, 6]);   // week 5 never arrived
    c.ok('the comparison rows survive a missing week', mine.length === 5, `${mine.length}`);
    c.ok('and average only the weeks that did load',
      mine.every((m) => near(m.avg, want.get(m.pos).avg)),
      mine.map((m) => `${m.label} ${m.avg} vs ${want.get(m.pos).avg}`).join(' | '));
    c.ok('the missing week has no sort key on those rows',
      mine.every((m) => m.week[1] === null), JSON.stringify(mine.map((m) => m.week)));
    c.ok('the note names the week your roster is missing for',
      /ESPN refused your rosters for week 5/.test(note), note);
    c.ok('the wire kept its week 5 numbers',
      [...d.querySelectorAll('#waiverTable tbody tr:not(.mine)')]
        .filter((r) => r.children[WEEK0 + 1].getAttribute('data-v') !== null).length > 50,
      'week 5 empty on the wire too');
  }

  // ---- in every scenario that predates the bye rule: nothing new shows ------
  if (scenario === 'mine') {
    const key = (sel) => $('waiverLegend').querySelector(`[data-when="${sel}"]`);
    c.ok('with no waiver status from ESPN there is no W tag, and no W in the key',
      !d.querySelector('#waiverTable span.tag.wv') && key('span.tag.wv').hasAttribute('hidden'),
      'a W tag or its key');
    c.ok('with the byes unknown the key says Bye and nothing about a ruled-out zero',
      !key('td.bye').hasAttribute('hidden') && key('td.zero-out').hasAttribute('hidden'),
      $('waiverLegend').outerHTML.slice(0, 400));
  }

  // ---- (g) byes known, waivers, and the jump link ---------------------------
  if (scenario === 'byes-waivers') {
    const rowOf = (id) => d.querySelector(`#waiverTable tbody tr[data-player="${id}"]:not(.mine)`);
    const at = (tr, week) => {
      const td = tr && tr.children[WEEK0 + week - 4];
      return td && {
        text: td.textContent.replace(/\s+/g, ' ').trim(),
        cls: td.getAttribute('class') || '',
        v: td.getAttribute('data-v'),
        title: td.getAttribute('title') || '',
      };
    };
    const p00 = espn.roster[0].id;
    const p03 = espn.roster[3].id;

    c.ok('THE BYE WEEK IS STILL A BYE on the wire',
      at(rowOf(p00), 5)?.text === 'Bye' && /\bbye\b/.test(at(rowOf(p00), 5).cls),
      JSON.stringify(at(rowOf(p00), 5)));
    const out4 = at(rowOf(p03), 4);
    c.ok('AN OUT MAN’S 0.00 OUTSIDE HIS BYE IS "0.0 OUT", not Bye',
      out4 && out4.text === '0.0 OUT' && /\bzero-out\b/.test(out4.cls) && out4.v === '0' &&
      /not their bye \(week 9\)/.test(out4.title), JSON.stringify(out4));
    c.ok('and it carries neither green',
      out4 && !/\bhot\b|\bbeats\b/.test(out4.cls), out4 && out4.cls);

    const wr = mine.find((m) => m.pos === 'WR');
    c.ok('YOUR RUINED-WEEK MAN IS STILL THE ONE A CLAIM WOULD DROP: Your WR5 is Wynn Larch, by Avg',
      wr && wr.name.includes('Wynn Larch') && near(wr.avg, 4), JSON.stringify(wr));
    const mineTr = d.querySelector('#waiverTable tbody tr.mine[data-player="7025"]');
    const his5 = at(mineTr, 5);
    c.ok('and his week-5 zero reads "0.0 OUT", not Bye',
      his5 && his5.text === '0.0 OUT' && /\bzero-out\b/.test(his5.cls), JSON.stringify(his5));
    const wrWeek5 = [...d.querySelectorAll('#waiverTable tbody tr:not(.mine)')]
      .filter((tr) => tr.children[1].textContent.trim() === 'WR')
      .map((tr) => at(tr, 5))
      .filter((c5) => c5 && c5.v !== null && Number(c5.v) > 0);
    // His zero is not what a claim is measured against any more: a wire WR is
    // boxed in week 5 only over the 9 your flex man projects.
    c.ok('a wire WR in week 5 is boxed for cracking your lineup, not for beating that zero',
      wrWeek5.length > 5 && wrWeek5.some((c5) => Number(c5.v) <= 9) &&
      wrWeek5.every((c5) => /\bbeats\b/.test(c5.cls) === (Number(c5.v) > 9)),
      wrWeek5.filter((c5) => /\bbeats\b/.test(c5.cls) !== (Number(c5.v) > 9))
        .map((c5) => `${c5.v}:${c5.cls}`).join(' | '));

    const keyShown = (sel) => !$('waiverLegend').querySelector(`[data-when="${sel}"]`).hasAttribute('hidden');
    c.ok('the key shows the ruled-out zero and the bye, because both are on screen',
      keyShown('td.zero-out') && keyShown('td.bye'), $('waiverLegend').outerHTML.slice(0, 500));

    // ---- the W tag ----
    const tagOf = (idx) => rowOf(espn.roster[idx].id)?.querySelector('span.tag.wv') || null;
    const w5 = tagOf(5);
    c.ok('A MAN ON WAIVERS CARRIES "W · Fri", on a span with a title',
      w5 && w5.textContent.trim() === 'W · Fri' && /On waivers until Fri 18 Sep/.test(w5.getAttribute('title') || ''),
      w5 ? `${w5.textContent} / ${w5.getAttribute('title')}` : 'no tag');
    c.ok('both waiver men do, and nobody else', !!tagOf(6) &&
      d.querySelectorAll('#waiverTable tbody span.tag.wv').length === 2,
      `${d.querySelectorAll('#waiverTable tbody span.tag.wv').length} tags`);
    c.ok('a free agent carries nothing', !tagOf(7), 'a W on a free agent');
    c.ok('no player link carries a title — the tag is where the words are',
      [...d.querySelectorAll('#waiverTable a.pref, #takenTable a.pref')].every((a) =>
        !a.hasAttribute('title') && (a.getAttribute('aria-label') || '').length > 0),
      'a titled .pref');
    c.ok('the key names the W tag now that one is on screen', keyShown('span.tag.wv'),
      $('waiverLegend').outerHTML.slice(0, 300));
    c.ok('and the note explains it', /still on waivers/.test(note), note);

    // ---- the phone jump ----
    const jump = d.querySelector('a.to-taken');
    c.ok('the wire panel links straight down to Taken players',
      jump && jump.getAttribute('href') === '#takenPanel' && !!$('takenPanel') &&
      $('takenPanel').querySelector('#takenTable') && !jump.hasAttribute('title') &&
      /Taken players/.test(jump.textContent), jump && jump.outerHTML);
    c.ok('and it sits in the wire panel (under its key since the redesign)',
      jump && jump.closest('section') === $('waiverTable').closest('section'), 'elsewhere');
  }

  return c.out;
}

// ------------------------------------------------------------------ runner

const self = fileURLToPath(import.meta.url);

if (process.argv[2]) {
  const scenario = process.argv[2];
  try {
    const booted = await boot(scenario);
    const results = await check(scenario, booted);
    emit({ scenario, results }, results.every((r) => r.pass) ? 0 : 1);
  } catch (err) {
    emit({
      scenario,
      results: [{ name: 'boot', pass: false, detail: String((err && err.stack) || err) }],
    }, 1);
  }
}

let failed = 0;
let total = 0;
for (const [scenario, cfg] of Object.entries(SCENARIOS)) {
  const res = spawnSync(
    process.execPath,
    ['--import', './cmp-register.mjs', self, scenario],
    { encoding: 'utf8', cwd: path.dirname(self), env: { ...process.env, ...(cfg.env || {}) } }
  );
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  if (!line) {
    console.log(`FAIL ${scenario} — no result\n  stdout: ${res.stdout}\n  stderr: ${(res.stderr || '').slice(0, 1800)}`);
    failed++;
    continue;
  }
  const { results } = JSON.parse(line.slice(2));
  const bad = results.filter((r) => !r.pass);
  total += results.length;
  console.log(`${bad.length ? 'FAIL' : 'PASS'} ${scenario}  ${cfg.label}  (${results.length - bad.length}/${results.length})`);
  for (const r of bad) console.log(`   x ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  failed += bad.length;
}

console.log(failed ? `\n${failed} of ${total} assertions failed` : `\nAll ${total} assertions passed`);
process.exit(failed ? 1 : 0);
