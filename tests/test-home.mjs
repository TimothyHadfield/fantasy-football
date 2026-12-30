// Boots index.html and debug.html for real in linkedom, then drives
// home-page.js's model/render pair with a synthetic PRE-KICKOFF week — the case
// that cannot be reached from the demo data, because the demo season is over.
//
//   node test-home.mjs            (parent: one child process per page)
//   node test-home.mjs index.html (child)
//   node --import <the season stand-in> test-home.mjs toggle <order> (child;
//                                 see "the source buttons" below)

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { REPO } from './repo.mjs';
import { bootDom, waitFor } from './cap-harness.mjs';
import { emit } from './emit.mjs';
const PAGES = ['index.html', 'debug.html'];

function moduleSrcs(html) {
  const out = [];
  const re = /<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

async function boot(page) {
  const html = readFileSync(path.join(REPO, page), 'utf8');
  const { window, document } = parseHTML(html);

  const SelectProto = window.HTMLSelectElement?.prototype;
  if (SelectProto) {
    Object.defineProperty(SelectProto, 'value', {
      configurable: true,
      get() {
        const sel = this.querySelector('option[selected]') || this.querySelector('option');
        return sel ? sel.getAttribute('value') ?? sel.textContent : '';
      },
      set(v) {
        for (const o of this.querySelectorAll('option')) {
          if ((o.getAttribute('value') ?? o.textContent) === String(v)) o.setAttribute('selected', '');
          else o.removeAttribute('selected');
        }
      },
    });
  }

  const kids = (el, tag) => (el ? Array.from(el.children).filter((c) => c.tagName === tag) : []);
  const TableProto = Object.getPrototypeOf(document.createElement('table'));
  Object.defineProperty(TableProto, 'tBodies', { configurable: true, get() { return kids(this, 'TBODY'); } });
  Object.defineProperty(TableProto, 'tHead', { configurable: true, get() { return kids(this, 'THEAD')[0] || null; } });
  const RowProto = Object.getPrototypeOf(document.createElement('tr'));
  Object.defineProperty(RowProto, 'cells', {
    configurable: true,
    get() { return Array.from(this.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH'); },
  });

  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };

  const fetchCalls = [];
  const fetch = async (url) => { fetchCalls.push(String(url)); throw new Error(`unexpected network call: ${url}`); };

  Object.assign(globalThis, {
    window, document, localStorage, fetch,
    HTMLElement: window.HTMLElement,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    Node: window.Node,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  window.localStorage = localStorage;

  const errors = [];
  const orig = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); orig(...a); };

  const srcs = moduleSrcs(html);
  if (!srcs.length) throw new Error(`${page}: declares no module scripts`);

  const mods = {};
  for (const src of srcs) {
    mods[src] = await import(pathToFileURL(path.join(REPO, src)).href);
  }

  await new Promise((r) => setTimeout(r, 300));
  console.error = orig;

  return { document, mods, errors, fetchCalls, srcs };
}

// ------------------------------------------------------- pre-kickoff fixture

/** Week 1, nothing played, ESPN totals null exactly as season.js now returns. */
function preKickoff() {
  const names = ['Aardvarks', 'Badgers', 'Cobras', 'Dingoes', 'Egrets',
                 'Falcons', 'Gophers', 'Herons', 'Ibexes', 'Jackals'];
  const teams = names.map((n, i) => ({ id: i + 1, name: n }));

  const games = [];
  for (let i = 0; i < 10; i += 2) {
    games.push({
      week: 1,
      homeId: i + 1, homeName: names[i], homeScore: null,
      awayId: i + 2, awayName: names[i + 1], awayScore: null,
      played: false, margin: null, winner: null,
    });
  }

  const byWeek = new Map([[1, games]]);
  for (let w = 2; w <= 13; w++) byWeek.set(w, []);

  const player = (id, name, position, lineupSlotId, slot, projected, injuryStatus) => ({
    playerId: id, name, position, proTeam: 'KC', lineupSlotId, slot,
    started: lineupSlotId !== 20,
    projected, actual: null, seasonProjected: projected * 13,
    injuryStatus, percentOwned: 50,
  });

  const rosterTeams = teams.map((t, i) => {
    const starters = [
      player(t.id * 100 + 1, `QB ${t.name}`, 'QB', 0, 'QB', 18 + i * 0.3, 'ACTIVE'),
      player(t.id * 100 + 2, `RB ${t.name}`, 'RB', 2, 'RB', 12 + i * 0.2, i % 3 === 0 ? 'QUESTIONABLE' : 'ACTIVE'),
      player(t.id * 100 + 3, `WR ${t.name}`, 'WR', 4, 'WR', 11 + i * 0.1, i === 4 ? 'OUT' : 'ACTIVE'),
    ];
    const bench = [player(t.id * 100 + 9, `Bench ${t.name}`, 'RB', 20, 'BE', 6, 'ACTIVE')];
    const projectedTotal = Math.round(starters.reduce((a, p) => a + p.projected, 0) * 10) / 10;
    return {
      id: t.id, name: t.name, abbrev: t.name.slice(0, 3).toUpperCase(),
      players: [...starters, ...bench], starters, bench,
      projectedTotal,
      actualTotal: null,          // nobody has played
      benchActualTotal: null,
      seasonProjectedTotal: Math.round(projectedTotal * 13 * 10) / 10,
    };
  });

  return {
    schedule: {
      leagueName: 'Pre-Kickoff League',
      teams,
      weeks: [...byWeek.keys()],
      byWeek,
      games: [...byWeek.values()].flat(),
    },
    rosters: { week: 1, teams: rosterTeams },
    week: 1,
    teamId: 3,
    isDemo: false,
  };
}

/**
 * The same league with week 1 final.
 *
 * The bench panel is where two of the dashboard's player references live, and
 * it only draws once a week is over, so the pre-kickoff fixture cannot reach it.
 * Every squad here benched an RB who outscored the RB his owner started, which
 * is the one comparison SLOT_ELIGIBILITY allows between these three starters —
 * so every row has a miss, and the two men in it are known by name and by id.
 *
 * `blankIds` strips the ESPN id off named players, which is how the "no id, no
 * link" rule is exercised without inventing a second fixture.
 */
function finishedWeek({ blankIds = [] } = {}) {
  const fx = preKickoff();
  const blank = new Set(blankIds);
  const r1 = (n) => Math.round(n * 10) / 10;

  const teams = fx.rosters.teams.map((t, i) => {
    const withId = (p, actual) => ({
      ...p,
      playerId: blank.has(p.playerId) ? null : p.playerId,
      actual,
    });
    const starters = t.starters.map((p) => withId(p, r1(p.projected - 2)));
    // The benched RB beats the started RB by exactly 4 + i, so the "Cost"
    // column has a value this file can predict rather than read back.
    const bench = t.bench.map((p) => withId(p, r1(starters[1].actual + 4 + i)));
    const sum = (arr) => r1(arr.reduce((a, p) => a + p.actual, 0));

    return {
      ...t,
      players: [...starters, ...bench],
      starters,
      bench,
      actualTotal: sum(starters),
      benchActualTotal: sum(bench),
    };
  });

  const scoreOf = new Map(teams.map((t) => [t.id, t.actualTotal]));
  const games = fx.schedule.byWeek.get(1).map((g) => {
    const homeScore = scoreOf.get(g.homeId);
    const awayScore = scoreOf.get(g.awayId);
    return {
      ...g,
      played: true,
      homeScore,
      awayScore,
      margin: r1(homeScore - awayScore),
      winner: homeScore === awayScore ? 'tie' : homeScore > awayScore ? 'home' : 'away',
    };
  });

  const byWeek = new Map(fx.schedule.byWeek);
  byWeek.set(1, games);

  return {
    ...fx,
    schedule: { ...fx.schedule, byWeek, games: [...byWeek.values()].flat() },
    rosters: { week: 1, teams },
  };
}

// The one shape a player reference is allowed to take. Nothing on the page may
// emit a name, an index, an empty id, or the string "undefined".
const PREF_HREF = /^waivers\.html\?player=\d+$/;

// ------------------------------------------------- the shared red/green scale
//
// js/heat.js paints a cell by class and marks the end of the scale with a glyph
// INSIDE the cell, so every reader of a number on this page has to strip the
// glyph first. `Number("112.3 ▲")` is NaN, which would have made the roster
// strength assertions below fail for a reason that has nothing to do with them.

const HEAT_CLS = /\bheat-(up|dn)-([1-4])\b/;
const stripMark = (s) => String(s || '').replace(/[▲▼]/g, '').trim();
const clsOf = (el) => (el && el.getAttribute('class')) || '';
const heatSide = (el) => {
  const m = HEAT_CLS.exec(clsOf(el));
  return m ? m[1] : null;          // 'up' | 'dn' | null
};

/**
 * Does a coloured column point the RIGHT WAY?
 *
 * This is the assertion the brief asks for and it is built so that flipping a
 * single `invert` fails it: every cell the page painted green must be on the
 * good side of its own column's mean, and every red cell on the bad side. It
 * takes the direction as an argument rather than inferring it, because
 * inferring it from the page is how a test agrees with whatever the page did.
 *
 * It refuses to pass vacuously: a column with no green cell or no red cell
 * reports as a failure rather than as "every cell was fine".
 */
/**
 * ON SCREEN, not merely present — AUDIT §3.4.
 *
 * Both colour keys on this page were asserted by their TEXT alone, and text is
 * still text when the key is moved inside its own closed <details>: a colour
 * with its key behind a toggle, which rule 7 forbids. It was demonstrated on
 * 2026-09-20 by moving `strengthKey` and `benchScaleKey` into their closed
 * toggles — this suite and fc-test both stayed green. So the keys now go
 * through this, which walks the ancestors for `hidden` and for a closed toggle.
 */
function onScreen(el) {
  if (!el) return false;
  for (let n = el; n; n = n.parentElement) {
    if (n.hasAttribute && n.hasAttribute('hidden')) return false;
    if (n.tagName === 'DETAILS' && n !== el && !n.hasAttribute('open')) return false;
  }
  return true;
}

/** Where an element sits, so a failure says WHY it is not on screen. */
function placeOf(el) {
  if (!el) return 'no such element';
  const trail = [];
  for (let n = el; n && n.tagName !== 'BODY'; n = n.parentElement) {
    trail.push(n.tagName.toLowerCase() +
      (n.id ? '#' + n.id : '') +
      (n.hasAttribute('hidden') ? '[hidden]' : '') +
      (n.tagName === 'DETAILS' ? (n.hasAttribute('open') ? '[open]' : '[CLOSED]') : ''));
  }
  return trail.join(' < ');
}

function directionOk(values, cells, goodHigh) {
  const usable = values.map((v, i) => [v, cells[i]]).filter(([v]) => Number.isFinite(v));
  if (usable.length < 2) return 'fewer than two values';
  const mean = usable.reduce((a, [v]) => a + v, 0) / usable.length;
  let ups = 0;
  let downs = 0;
  for (const [v, cell] of usable) {
    const side = heatSide(cell);
    if (!side) continue;
    if (side === 'up') ups++; else downs++;
    const good = goodHigh ? v > mean : v < mean;
    if ((side === 'up') !== good) {
      return `${v} (mean ${mean.toFixed(2)}) painted ${side} with goodHigh=${goodHigh}`;
    }
  }
  if (!ups) return 'nothing is green — the scale drew nothing, so this proves nothing';
  if (!downs) return 'nothing is red — the scale drew nothing, so this proves nothing';
  return '';
}

/** Every panel whose subject is a fantasy team, not an NFL player. */
const TEAM_PANELS = ['#matchups'];

// --------------------------------------------------------- the source buttons
//
// "Demo data | My ESPN league" must say what is ON SCREEN. It did not: with a
// saved league every reload ended on the live league under a lit "Demo data"
// (the connection bar answers at once from its saved copy, so the live load
// started BEFORE the boot's own demo paint, which then lit Demo for good).
//
// The page boots itself on import, so each order of events is a child of its
// own. js/season.js is stood in for by tests/cap-stub-season.mjs — ten squads,
// three weeks decided — behind a wrapper that can hold the schedule back or
// refuse it, registered from a data: URL so this suite needs no file beside it.

const STUB_SEASON = pathToFileURL(path.join(REPO, 'tests', 'cap-stub-season.mjs')).href;
const dataUrl = (src) => `data:text/javascript,${encodeURIComponent(src)}`;
const SEASON_SRC = `
export * from ${JSON.stringify(STUB_SEASON)};
import { fetchSchedule as real } from ${JSON.stringify(STUB_SEASON)};
export async function fetchSchedule() {
  const ms = Number(process.env.HOME_SCHED_DELAY || 0);
  if (ms) await new Promise((r) => setTimeout(r, ms));
  if (process.env.HOME_SCHED_FAIL) throw new Error('ESPN would not return the schedule.');
  return real();
}`;
const LOADER_SRC = `
const SEASON = ${JSON.stringify(dataUrl(SEASON_SRC))};
export async function resolve(spec, ctx, next) {
  const fromTests = /\\/tests\\/[^/]*$/.test(ctx.parentURL || '');
  if (spec.startsWith('.') && /\\/season\\.js$/.test(spec) && !fromTests) {
    return { url: SEASON, shortCircuit: true };
  }
  return next(spec, ctx);
}`;
const REGISTER = dataUrl(
  `import { register } from 'node:module'; register(${JSON.stringify(dataUrl(LOADER_SRC))});`);

// What the connection bar keeps once a league has been read: the next page
// load answers `onConnection` from it before anything has been asked of ESPN.
const SAVED = {
  leagueId: '99', season: 2026, teamId: 1, checkedAt: 1, source: 'espn',
  league: {
    leagueId: '99', season: 2026, name: 'Capture Stub League', teamCount: 10,
    teams: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `Manager ${i + 1}` })),
  },
};
const { league: _bar, ...UNREAD } = SAVED;

// VALUE AT THE TOP OF A PLAYER'S CARD (Tim, 2026-10-09: "I want it to be
// displayed at the top of the player's preview"). What js/season.js
// `fetchPlayerValues` hands a page, in its shape, for the stub's squads (a man
// is teamId * 100 + i): every man with an even id has a Value, the odd ones
// none — `value: null`, as for a man whose position has no line.
const valueOfId = (id) => (id % 2 === 0 ? Math.round(((id * 7) % 173) + 1) / 10 : null);
const VALUES = {
  base: {
    v: 1, setAt: 0, week: 4,
    lines: { RB: { waiver: 7.4, starter: 10.2, agents: 3, starters: 20 } },
  },
  weeks: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  players: Object.fromEntries(Array.from({ length: 10 }, (_, t) => t + 1).flatMap((t) =>
    Array.from({ length: 30 }, (_, i) => t * 100 + i).map((id) =>
      [id, { position: 'RB', avg: 11.3, value: valueOfId(id) }]))),
};

/** order -> what is in the browser, the stand-in's switches, and what must be on screen. */
const TOGGLE_RUNS = {
  // A reload with a saved league: the bar answers first. THE BUG.
  // (Its player cards are read too: the cards of a league with no Value.)
  reload: { store: { 'ff.connection': SAVED }, want: 'Live', cards: true },
  // The same reload once the league has its lines: Value leads every card of a
  // man who has one, and nothing else on any card has moved.
  value: { store: { 'ff.connection': SAVED }, env: { FF_VALUE: JSON.stringify(VALUES) }, want: 'Live', cards: true },
  // The same from the synced copy, as a phone reads it.
  cloud: { store: { 'ff.connection': { ...SAVED, source: 'cloud' } }, env: { CAP_CLOUD: '1' }, want: 'Live' },
  // A league id saved but never read: the boot's own load goes first.
  unread: { store: { 'ff.connection': UNREAD }, want: 'Live' },
  // Nobody connected.
  none: { store: {}, want: 'Demo' },
  // ESPN refuses: the page stays on the sample league.
  fail: { store: { 'ff.connection': SAVED }, env: { HOME_SCHED_FAIL: '1' }, want: 'Demo' },
  // "Demo data" was clicked on an earlier visit.
  chosen: { store: { 'ff.connection': SAVED, 'ff.prefs': { 'home.source': 'demo' } }, want: 'Demo' },
  // "Demo data" clicked while the league is still being read, then back.
  midload: { store: { 'ff.connection': SAVED }, env: { HOME_SCHED_DELAY: '250' }, want: 'Demo', click: true },
};

if (process.argv[2] === 'toggle') {
  const run = TOGGLE_RUNS[process.argv[3]];
  const errors = [];
  process.on('unhandledRejection', (r) => errors.push(`unhandled: ${String((r && r.stack) || r)}`));
  const { document, window } = bootDom({
    html: readFileSync(path.join(REPO, 'index.html'), 'utf8'), store: run.store,
  });
  const homePage = await import(pathToFileURL(path.join(REPO, 'js/home-page.js')).href);
  await import(pathToFileURL(path.join(REPO, 'js/connection.js')).href);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const badge = () => document.getElementById('modeBadge').textContent.trim();
  const lit = () => [...document.querySelectorAll('#sourceToggle button')]
    .filter((b) => b.classList.contains('on')).map((b) => b.getAttribute('data-src'));
  const click = (src) => document.querySelector(`#sourceToggle button[data-src="${src}"]`)
    .dispatchEvent(new window.Event('click', { bubbles: true }));
  // Past the bar's own round trip (the extension is allowed 400ms to answer),
  // so a connection event that lands late is inside the reading.
  const settled = async (want) => {
    await waitFor(() => badge() === want, 4000);
    await sleep(900);
    return { badge: badge(), lit: lit() };
  };

  const out = {};
  if (run.click) {
    await sleep(60);                 // the schedule is still on its way
    click('demo');
    out.first = await settled('Demo');
    click('live');
    out.then = await settled('Live');
  } else {
    out.first = await settled(run.want);
  }
  if (run.cards) {
    // The stand-in league has nobody hurt and no bench panel, so no player is
    // named on its Home. The league is left connected and this file's own
    // finished week is painted by the page's own `render`: injured starters
    // and a benched man on every squad (ids teamId * 100 + 1, 2, 3 and 9).
    homePage.render(homePage.buildModel(finishedWeek()));
    // Each man's card, opened the way a mouse opens it: the line under his name.
    const clean =(s) => String(s || '').replace(/\s+/g, ' ').trim();
    out.cards = {};
    for (const a of document.querySelectorAll('a.pref[data-tip]')) {
      const id = (a.getAttribute('href').match(/player=(\d+)/) || [])[1];
      if (!id || out.cards[id]) continue;
      document.getElementById('tipCard')?.setAttribute('hidden', '');
      a.dispatchEvent(new window.Event('mouseover', { bubbles: true, cancelable: true }));
      const box = document.getElementById('tipCard');
      const line = box && !box.hasAttribute('hidden') ? box.querySelector('.tc-glance') : null;
      const first = line ? line.firstElementChild : null;
      out.cards[id] = {
        ident: clean(box && box.querySelector('.tc-ident')?.textContent),
        glance: line ? clean(line.textContent) : null,
        lead: first ? first.className : null,
        values: line ? line.querySelectorAll('.tc-value').length : 0,
        card: clean(box && box.textContent),
      };
    }
  }
  out.errors = errors;
  emit(out);
}

// ------------------------------------------------------------------ child mode

if (process.argv[2]) {
  const page = process.argv[2];
  const problems = [];
  try {
    const { document, mods, errors, fetchCalls } = await boot(page);
    const $ = (id) => document.getElementById(id);
    const text = (id) => ($(id)?.textContent || '').replace(/\s+/g, ' ').trim();

    if (errors.length) problems.push(`console.error: ${errors.slice(0, 3).join(' | ')}`);
    if (fetchCalls.length) problems.push(`network call: ${fetchCalls[0]}`);

    const facts = {};

    if (page === 'index.html') {
      // --- demo boot -----------------------------------------------------
      facts.demoBadge = text('modeBadge');
      facts.demoGames = document.querySelectorAll('#matchups .game').length;
      facts.demoBenchRows = document.querySelectorAll('#bench tbody tr').length;
      facts.demoWeekOptions = document.querySelectorAll('#weekSelect option').length;

      if (facts.demoBadge !== 'Demo') problems.push(`badge is "${facts.demoBadge}", expected Demo`);
      if (facts.demoGames !== 5) problems.push(`demo: ${facts.demoGames} matchup cards, expected 5`);
      if (!facts.demoBenchRows) problems.push('demo: bench panel is empty on a completed week');
      if (facts.demoWeekOptions !== 13) problems.push(`demo: ${facts.demoWeekOptions} week options, expected 13`);
      if (process.env.DUMP_DEMO) console.error($(process.env.DUMP_DEMO)?.innerHTML || '(none)');

      // The sample league has no lineup to fix and no dates to count down to:
      // neither new line may appear on it.
      facts.demoSwaps = document.querySelectorAll('#matchups .gswap').length;
      if (facts.demoSwaps) problems.push(`demo: ${facts.demoSwaps} start/sit line(s) on the sample league`);
      if (!$('deadlines')) problems.push('demo: the deadlines line has no element');
      else if (onScreen($('deadlines')) || text('deadlines')) {
        problems.push(`demo: the deadlines line shows "${text('deadlines')}" on the sample league`);
      }

      // The sample league has no ESPN page: no box score link on its cards.
      facts.demoBoxLinks = document.querySelectorAll('#matchups a.gbox').length;
      if (facts.demoBoxLinks) problems.push(`demo: ${facts.demoBoxLinks} ESPN box score link(s) on the sample league`);

      // The injury report as it boots (Tim, 2026-10-19: "instead of showing the
      // user last name, slot, proj, status, and act, show the est return week,
      // and on the right side any players that have their proj increase while
      // they're gone"): three columns, every row with a return cell.
      {
        const heads = Array.from(document.querySelectorAll('#injuryTable thead th')).map((h) => h.textContent.trim());
        facts.demoInjuryHeads = heads.join('|');
        // Since 2026-12-15 (redesign, Home) a column that would be a dash in
        // every row is left out: the headings are Player, then whichever of
        // the two has something to say, in that order, and no drawn column is
        // all dashes.
        const all3 = ['Player', 'Est. return', 'Up while out'];
        if (heads[0] !== 'Player' || heads.join('|') !== all3.filter((h) => heads.includes(h)).join('|')) {
          problems.push(`demo: the injury table's headings are ${JSON.stringify(heads)}, expected Player, then Est. return and Up while out where a row has one`);
        }
        const rows = Array.from(document.querySelectorAll('#injuries tbody tr'));
        if (!rows.length) problems.push('demo: no injured starters, so the injury columns are not exercised');
        const cell = (r, i) => (r.children[i]?.textContent || '').trim();
        for (const r of rows) {
          const at = heads.indexOf('Est. return');
          const ret = at < 0 ? null : cell(r, at);
          if (r.children.length !== heads.length || (ret !== null && !/^(Season|Wk \d+|~\w{3} \d+|—)$/.test(ret))) {
            problems.push(`demo: injury row "${cell(r, 0)}" has ${r.children.length} cells under ${heads.length} headings, return "${ret}"`);
          }
        }
        for (let i = 1; i < heads.length; i += 1) {
          if (rows.length && rows.every((r) => cell(r, i) === '—')) problems.push(`demo: the injury table draws "${heads[i]}" with a dash in every row`);
        }
      }

      // Every team on a card has its record beside its name (Tim: "where the
      // user's names are listed, put their record by it"). The sample season
      // is over, so all ten are whole numbers and each side's adds up to 13.
      const demoRecs = Array.from(document.querySelectorAll('#matchups .side'))
        .map((s) => (s.querySelector('.trec')?.textContent || '').trim());
      facts.demoRecords = demoRecs.slice(0, 2);
      const adds13 = (r) => /^\d+–\d+(–\d+)?$/.test(r) && r.split('–').reduce((a, n) => a + Number(n), 0) === 13;
      if (demoRecs.length !== 10 || !demoRecs.every(adds13)) {
        problems.push(`record: the demo cards read ${JSON.stringify(demoRecs)}, expected ten W–L records over 13 games`);
      }

      // ROSTER STRENGTH IS NOT ON THIS PAGE (Tim, 2026-10-08: "move it to the
      // stats section right next to the schedule luck box"). Not the panel, not
      // its heading, not its list, not its key or note — and no gap left where
      // it was: the panel after the matchups is the next one that was there.
      const gone = ['strength', 'strengthKey', 'strengthNote'].filter((id) => $(id));
      facts.homeStrengthIds = gone.length;
      if (gone.length) problems.push(`home: roster strength is still on the page — #${gone.join(', #')}`);
      if (document.querySelector('.rank')) problems.push('home: a .rank list is still on the page');
      const homeHeads = Array.from(document.querySelectorAll('h2')).map((h) => h.textContent.replace(/\s+/g, ' ').trim());
      facts.homeHeads = homeHeads.length;
      if (homeHeads.some((h) => /roster strength/i.test(h))) problems.push(`home: a "Roster strength" heading is still on the page — ${JSON.stringify(homeHeads)}`);
      if (document.querySelector('section.panel:empty')) problems.push('home: an empty panel is left where roster strength was');

      // --- player references, against the real demo data -------------------
      //
      // The ids are checked against the roster payload the demo generator
      // produces for this week, so a link can only pass by carrying an id that
      // genuinely exists — a name, an index or a fabricated number all fail.
      const demoLinks = Array.from(document.querySelectorAll('a.pref'));
      facts.demoPrefs = demoLinks.length;
      if (!demoLinks.length) problems.push('demo: no player references anywhere on the dashboard');

      const demoBadHref = demoLinks
        .map((a) => a.getAttribute('href'))
        .filter((h) => !PREF_HREF.test(h || ''));
      if (demoBadHref.length) {
        problems.push(`demo: malformed player href ${JSON.stringify(demoBadHref.slice(0, 3))}`);
      }

      const demoWeek = Number((text('matchupsTitle').match(/Week (\d+)/) || [])[1]);
      const demoMod = await import(pathToFileURL(path.join(REPO, 'js/demo-rosters.js')).href);
      const realIds = new Set();
      for (const t of demoMod.generateDemoWeekRosters(demoWeek).teams) {
        for (const p of t.players) realIds.add(String(p.playerId));
      }
      // THE WEEK RECAP (moved to Home 2026-10-19) is about OTHER weeks: the
      // finished week it shows, and for "Up while out" the weeks an injured man
      // is out, whose teammates may sit on that week's wire (demo week 13: Donovan
      // Larkin 1082 and Marquel Ocampo 1176 are free agents, rostered in weeks
      // 3–9). Its links are checked against every id the demo generator gives in
      // ANY week, rosters or wire — still real ids only; a name, an index or a
      // made-up number fails as before. Every other link keeps this week's rosters.
      const anyWeekIds = new Set();
      for (let w = 1; w <= 18; w++) {
        for (const t of demoMod.generateDemoWeekRosters(w).teams) {
          for (const p of t.players) anyWeekIds.add(String(p.playerId));
        }
        for (const p of demoMod.generateDemoFreeAgents(w) || []) anyWeekIds.add(String(p.playerId));
      }
      const strangers = demoLinks
        .map((a) => ({ id: (a.getAttribute('href') || '').replace('waivers.html?player=', ''), recap: !!a.closest('#recapBody') }))
        .filter(({ id, recap }) => !(recap ? anyWeekIds : realIds).has(id))
        .map(({ id }) => id);
      if (strangers.length) {
        problems.push(`demo: ${strangers.length} link(s) point at ids no roster carries: ${JSON.stringify(strangers.slice(0, 3))}`);
      }

      for (const sel of TEAM_PANELS) {
        const n = document.querySelectorAll(`${sel} a`).length;
        if (n) problems.push(`demo: ${n} link(s) inside ${sel} — team names are not players`);
      }

      // --- THE SHARED RED/GREEN SCALE, on the demo season ------------------
      //
      // The demo boots on a complete thirteen-week season, so the one
      // threshold this page still holds back on — a bench week that is final
      // for everybody — is cleared here.
      //
      // The standings panel used to carry the other half of this block (PF up,
      // PA INVERTED, Diff up, W–L plain, and no colour at all before week 4).
      // It was deleted on 2026-09-23 as an ESPN screen. Those rules are not
      // unguarded: the Stats page draws the same record-and-points table with
      // the same scale, and `tests/stats-order.mjs` holds it to them — Opp Avg
      // and Opp proj inverted, Total/Spread/PTW/Skill/W–L refused, the key
      // split between what a colour MEANS and the thresholds behind the
      // toggle. That is the panel Tim kept, because luck, skill and S+L are
      // not on ESPN.

      // (3) Bench: Started is scaled, Bench and Cost are deliberately not.
      const bRows = Array.from(document.querySelectorAll('#bench tbody tr'))
        .map((tr) => Array.from(tr.children));
      if (bRows.length) {
        const started = bRows.map((c) => c[1]);
        const bad = directionOk(started.map((c) => Number(c.getAttribute('data-v'))), started, true);
        if (bad) problems.push(`heat: bench Started points the wrong way — ${bad}`);
        if (bRows.some((c) => heatSide(c[2]))) {
          problems.push('heat: the Bench column was coloured — neither direction is good there');
        }
        if (bRows.some((c) => heatSide(c[4]))) {
          problems.push('heat: the Cost column was coloured — its best value is a dash, not a number');
        }
        facts.benchScaleKey = text('benchScaleKey');
        // ON SCREEN, not merely present (§3.4) — same trap as the strength key.
        if (!onScreen($('benchScaleKey'))) {
          problems.push(`heat: the bench key is not on screen — ${placeOf($('benchScaleKey'))}`);
        }
        // WHICH column carries the scale stays visible — three of the five are
        // plain, and a reader comparing two numbers has to know which of them
        // was measured. WHY the other two are plain is method, and the assertion
        // below checks it landed in the note rather than vanishing.
        if (!/Only Started is shaded/.test(facts.benchScaleKey)) {
          problems.push(`heat: the bench panel has no visible key line — "${facts.benchScaleKey.slice(0, 80)}"`);
        }
        if (!/▲▼/.test(facts.benchScaleKey)) {
          problems.push('heat: the bench key does not say the ends carry a glyph');
        }
        if (/pts or better|standard deviation/.test(facts.benchScaleKey)) {
          problems.push(`heat: the thresholds are back in the VISIBLE bench key — "${facts.benchScaleKey.slice(0, 120)}"`);
        }
        const benchMethod = text('benchNote');
        if (!/Colour compares each number/.test(benchMethod)) {
          problems.push('heat: the bench method note does not describe the scale');
        }
        // The two refusals are stated where a reader can find them, not only in
        // a source comment — an uncoloured column with no explanation reads as
        // the feature having missed it.
        if (!/Bench<\/strong> is not shaded|Bench is not shaded/.test(benchMethod) ||
            !/Cost<\/strong> is not shaded|Cost is not shaded/.test(benchMethod)) {
          problems.push('heat: the bench note does not say why Bench and Cost are left plain');
        }
      }

      // (4) EVERY COLOURED CELL CARRIES A data-v. sortable.js falls back to the
      //     cell's text when it does not, and it strips only ", + $ %" and
      //     spaces — so a cell ending in ▲ would sort as a string and scatter
      //     the column the first time a heading is clicked.
      const noSortKey = Array.from(document.querySelectorAll('td[class*="heat-"]'))
        .filter((td) => td.getAttribute('data-v') === null);
      if (noSortKey.length) {
        problems.push(`heat: ${noSortKey.length} coloured cell(s) carry no data-v, so the column sorts as text`);
      }

      // --- pre-kickoff ---------------------------------------------------
      const home = mods['js/home-page.js'];
      // Open a preview the way a mouse does and read it back: the card's text,
      // or null when nothing opened. `statCard` is js/pop.js's, `tipCard` is
      // the player card's (js/player-card.js).
      const cardBox = (el, id) => {
        for (const other of ['statCard', 'tipCard']) document.getElementById(other)?.setAttribute('hidden', '');
        el.dispatchEvent(new globalThis.Event('mouseover', { bubbles: true, cancelable: true }));
        const box = document.getElementById(id);
        return box && !box.hasAttribute('hidden') ? box : null;
      };
      const cardText = (el, id) => {
        const box = cardBox(el, id);
        return box ? (box.textContent || '').replace(/\s+/g, ' ').trim() : null;
      };
      if (!home?.buildModel || !home?.render) {
        problems.push('home-page.js does not export buildModel/render');
      } else {
        const fx = preKickoff();
        const model = home.buildModel(fx);
        home.render(model);

        facts.preGames = document.querySelectorAll('#matchups .game').length;
        facts.preUpcoming = document.querySelectorAll('#matchups .game.upcoming').length;
        facts.preMine = document.querySelectorAll('#matchups .game.mine').length;
        facts.preNote = text('matchupsNote');
        facts.preBench = text('bench');
        facts.preInjuryRows = document.querySelectorAll('#injuries tbody tr').length;
        facts.preBadge = text('modeBadge');
        facts.preSub = text('pageSub');

        const cards = $('matchups').innerHTML;
        const scores = Array.from(document.querySelectorAll('#matchups .tscore'))
          .map((el) => el.textContent.trim());

        if (facts.preGames !== 5) problems.push(`pre: ${facts.preGames} cards, expected 5`);
        if (facts.preUpcoming !== 5) problems.push('pre: some cards are not marked upcoming');
        if (facts.preMine !== 1) problems.push(`pre: ${facts.preMine} cards flagged as mine, expected 1`);
        if (!scores.every((s) => s === '—')) problems.push(`pre: fabricated scores ${JSON.stringify(scores)}`);
        if (!/Projected:/.test(cards)) problems.push('pre: no projected favourite shown');
        if (!/Nothing has kicked off/.test(facts.preNote)) problems.push(`pre: matchup note reads "${facts.preNote}"`);
        if (!/has not finished/.test(facts.preBench)) problems.push(`pre: bench not empty-stated: "${facts.preBench.slice(0, 90)}"`);
        if (/0\.0/.test(facts.preBench)) problems.push('pre: a fabricated 0.0 reached the page');

        if (facts.preInjuryRows !== 5) problems.push(`pre: ${facts.preInjuryRows} injured starters, expected 5`);
        if (facts.preBadge !== 'Live') problems.push(`pre: badge "${facts.preBadge}", expected Live`);

        // Rosters missing entirely: three panels degrade, page survives.
        const noRosters = home.buildModel({ ...fx, rosters: null });
        home.render(noRosters);
        facts.noRosterInjuries = text('injuries');
        if (!/unavailable/.test(facts.noRosterInjuries)) problems.push('no-rosters: injury panel does not say why it is empty');

        // ROSTER STRENGTH LEFT THIS PAGE (Tim, 2026-10-08: "move it to the
        // stats section right next to the schedule luck box"). The model no
        // longer builds it, so nothing here can draw it back by accident; the
        // number itself is held to account in future-check.mjs and
        // test-lineup-avg.mjs.
        if ('strength' in model) problems.push('home: buildModel still builds a roster-strength list');
        if (document.querySelector('#strength, .rank')) problems.push('home: rendering a live week drew a roster-strength list');

        // ------------------------------------------------- player references
        //
        // Every place the dashboard names a specific NFL player — or shows a
        // number that is his rather than his team's — is an <a class="pref">
        // pointed at waivers.html?player=<ESPN playerId>. Every id expected
        // below is re-derived from the fixture, never read back off the page,
        // so the page cannot pass by agreeing with itself.
        home.render(model);

        const cellText = (td) => (td.textContent || '').replace(/\s+/g, ' ').trim();
        const rowsOf = (sel) => Array.from(document.querySelectorAll(`${sel} tbody tr`));
        const hrefOf = (p) => `waivers.html?player=${p.playerId}`;
        // "Bench Aardvarks" -> "B. Aardvarks", worked out here and not by
        // calling the page's own helper.
        const short = (name) => name.replace(/^(\S)\S*\s+/, '$1. ');

        // (1) The injury table: his name is the one link (the Proj column it
        // shared with went, Tim 2026-10-19).
        const injured = [];
        for (const t of fx.rosters.teams) {
          for (const p of t.starters) if (p.injuryStatus !== 'ACTIVE') injured.push(p);
        }

        const injuryLinks = Array.from(document.querySelectorAll('#injuries a.pref'));
        facts.injuryLinks = injuryLinks.length;
        if (injuryLinks.length !== injured.length) {
          problems.push(`pref: ${injuryLinks.length} links in the injury table, expected ${injured.length} (the name on ${injured.length} rows)`);
        }
        for (const a of injuryLinks) {
          const href = a.getAttribute('href');
          if (!PREF_HREF.test(href || '')) problems.push(`pref: malformed injury href "${href}"`);
        }

        for (const row of rowsOf('#injuries')) {
          const c = Array.from(row.children);
          const p = injured.find((x) => cellText(c[0]).startsWith(x.name));
          if (!p) { problems.push(`pref: unrecognised injury row "${cellText(c[0])}"`); continue; }

          // text must be exactly what it was before any of this existed
          if (cellText(c[0]) !== `${p.name} ${p.position}`) {
            problems.push(`pref: linking changed the name cell to "${cellText(c[0])}", expected "${p.name} ${p.position}"`);
          }
          // One cell a heading; a column all dashes is not drawn (2026-12-15).
          const headCount = document.querySelectorAll('#injuryTable thead th').length;
          if (c.length !== headCount || headCount < 1 || headCount > 3) problems.push(`pref: ${p.name}'s row has ${c.length} cells under ${headCount} headings`);

          const nameA = c[0].querySelector('a.pref');
          if (!nameA) { problems.push(`pref: ${p.name} is not a link`); continue; }
          if (nameA.getAttribute('href') !== hrefOf(p)) {
            problems.push(`pref: ${p.name} links to "${nameA.getAttribute('href')}", expected "${hrefOf(p)}"`);
          }

          // The name opens the classic player card (Tim, 2026-10-08: "a bad
          // preview is any player reference in the home section"), so it
          // carries NO title — a title beside a card is two tooltips.
          if (nameA.hasAttribute('title')) problems.push(`card: ${p.name}'s link still carries a raw title "${nameA.getAttribute('title')}"`);
          if (!nameA.hasAttribute('data-tip')) problems.push(`card: ${p.name}'s name opens no player card`);
          // Where it goes is still said, as the link's label.
          const says = nameA.getAttribute('aria-label') || '';
          if (!says.includes(p.name) || !/Players page/.test(says)) problems.push(`pref: ${p.name}'s link does not say where it goes: "${says}"`);

          // The two name columns are the ones that give way on a phone.
          // (Up while out is there only when a row has a gainer to list.)
          const gainsCell = c.find((x) => /\bgains\b/.test(clsOf(x)));
          if (!/\bwrap\b/.test(clsOf(c[0])) || (gainsCell && !/\bwrap\b/.test(clsOf(gainsCell)))) {
            problems.push(`fit: ${p.name}'s player and Up while out cells are not the wrapping ones ("${clsOf(c[0])}", "${gainsCell ? clsOf(gainsCell) : ''}")`);
          }
        }

        // ------------------------------------------- the previews (2026-10-08)
        //
        // Tim: "a bad preview is any player reference in the home section". So
        // every player name opens the classic player card, built from the
        // weeks Home already holds, and every number and team name opens a
        // card that breaks it down and connects to the page that owns it.
        // Each card is opened the way a mouse opens it and read back off the
        // page; each figure expected is worked out from the fixture.
        {
          const q = (sel, root = document) => root.querySelector(sel);
          const all = (sel, root = document) => Array.from(root.querySelectorAll(sel));
          const seen = [];                       // every card's words, for the SD sweep
          const card = (el, id = 'statCard') => {
            const t = el ? cardText(el, id) : null;
            if (t) seen.push(t);
            return t || '';
          };
          // Where a mouse click on a figure sends the page (js/pop.js `go`).
          const goes = (el) => {
            const keep = globalThis.window.location;
            const went = [];
            globalThis.window.location = { assign: (h) => went.push(h), search: '', href: '' };
            try {
              el.dispatchEvent(new globalThis.Event('click', { bubbles: true, cancelable: true }));
            } finally { globalThis.window.location = keep; }
            return went[0] || null;
          };
          const r1 = (n) => Math.round(n * 10) / 10;
          const sideOf = (name) => all('#matchups .side')
            .find((s) => (q('.tname', s)?.textContent || '').trim().startsWith(name));

          // (1) THE PLAYER CARD on every injured starter's name: him on top,
          // his projection in week 1's column, and the twelve weeks this page
          // has not read drawn as waiting — never as a zero or a blank.
          for (const row of rowsOf('#injuries')) {
            const a = q('a.pref', row.children[0]);
            const p = injured.find((x) => cellText(row.children[0]).startsWith(x.name));
            const box = a ? cardBox(a, 'tipCard') : null;
            if (!box || !p) { problems.push(`card: no player card opened on "${cellText(row.children[0])}"`); continue; }
            const t = cellText(box);
            seen.push(t);
            if (!t.startsWith(`${p.name} · ${p.position} · KC`)) problems.push(`card: ${p.name}'s card opens with "${t.slice(0, 40)}"`);
            const weeks = all('thead th[scope="col"]', box).map(cellText).join(',');
            if (weeks !== '1,2,3,4,5,6,7,8,9,10,11,12,13') problems.push(`card: ${p.name}'s card draws weeks ${weeks}`);
            const projRow = all('tbody td', box).map(cellText);
            if (projRow[0] !== p.projected.toFixed(1)) problems.push(`card: ${p.name}'s week 1 projection reads "${projRow[0]}"`);
            if (projRow.slice(1).some((c) => c !== '·') || all('tbody td.k-wait', box).length !== 12) {
              problems.push(`card: ${p.name}'s unread weeks are not all waiting: ${JSON.stringify(projRow)}`);
            }
          }
          facts.cardsOnInjuries = rowsOf('#injuries').length;

          // (2) BUILT FROM THE WEEKS HOME HOLDS, and nothing else: hand the
          // model one more week and the card draws exactly that week more.
          {
            const fin2 = finishedWeek();
            const wk3 = fin2.rosters.teams.map((t) => ({
              ...t, players: t.players.map((p) => ({ ...p, projected: 9.9, actual: null })),
            }));
            home.render(home.buildModel({ ...fin2, weekTeams: new Map([[3, wk3]]) }));
            const a = q('#bench tbody a.pref');
            const box = a ? cardBox(a, 'tipCard') : null;
            const projRow = box ? all('tbody td', box).map(cellText) : [];
            const actRow = box ? all('tfoot td', box).map(cellText) : [];
            const benched = fin2.rosters.teams.map((t) => t.bench[0])
              .find((p) => a && a.getAttribute('href') === hrefOf(p));
            facts.cardHeldWeeks = projRow.join(' ');
            if (!benched) problems.push('card: the first bench link is nobody in the fixture');
            else if (!box) problems.push(`card: no player card opened on ${benched.name} in the bench table`);
            else {
              if (projRow[0] !== benched.projected.toFixed(1) || actRow[0] !== benched.actual.toFixed(1)) {
                problems.push(`card: ${benched.name}'s week 1 reads proj "${projRow[0]}" act "${actRow[0]}"`);
              }
              if (projRow[2] !== '9.9' || projRow[1] !== '·' || projRow.filter((c) => c === '·').length !== 11) {
                problems.push(`card: a third week held by the page drew as ${JSON.stringify(projRow)}`);
              }
              const t = cellText(box);
              seen.push(t);
              // ESPN's word for healthy is not a designation.
              if (/ACTIVE/.test(t)) problems.push(`card: a healthy man's card says ACTIVE: "${t.slice(0, 60)}"`);
            }
          }

          // (3) A man ESPN gave no id still gets his card — on a span, since
          // there is no page to link him to.
          {
            const f0 = finishedWeek().rosters.teams[0];
            home.render(home.buildModel(finishedWeek({ blankIds: [f0.bench[0].playerId, f0.starters[1].playerId] })));
            const spans = all('#bench span.pref[data-tip]');
            facts.noIdCards = spans.length;
            if (spans.length !== 2) problems.push(`card: ${spans.length} id-less men carry a card in the bench table, expected 2`);
            else if (!card(spans[0], 'tipCard').startsWith(f0.bench[0].name)) {
              problems.push('card: an id-less man\'s card does not open on him');
            }
          }

          // (4) The injury report's shaded Proj column went with Tim's new
          // columns (2026-10-19): nothing on it is shaded now.
          {
            const fx4 = preKickoff();
            fx4.rosters.teams[0].starters[0].injuryStatus = 'QUESTIONABLE';
            home.render(home.buildModel(fx4));
            const shaded = rowsOf('#injuries').filter((r) => Array.from(r.children).some((td) => heatSide(td)));
            if (shaded.length) problems.push(`heat: ${shaded.length} injury rows still carry a shaded cell`);
            home.render(model);
          }

          // (5) THE MATCHUP CARDS, before kick-off. A name and its projection
          // open the lineup the projection is the sum of; the line beneath
          // opens both totals and the gap; the heading opens the week.
          {
            const me = fx.rosters.teams[2];
            const them = fx.rosters.teams[3];
            const side = sideOf('Cobras');
            const want = `Cobras · Week 1${me.starters.map((p) => `${p.slot}${short(p.name)}${p.projected.toFixed(1)}`).join('')}Projected${me.projectedTotal.toFixed(1)}`;
            for (const part of ['.tname', '.tproj']) {
              const el = q(part, side);
              const t = card(el);
              if (t !== want) problems.push(`card: the Cobras' ${part} card reads "${t}", expected "${want}"`);
              if (goes(el) !== 'analysis.html?team=3&week=1#rosterDetail') problems.push(`card: the Cobras' ${part} card goes to "${goes(el)}"`);
            }
            const meta = q('.gmeta [data-pop]', side.closest('.game'));
            const gap = r1(Math.abs(me.projectedTotal - them.projectedTotal)).toFixed(1);
            const mt = card(meta);
            facts.metaCard = mt;
            if (!mt.includes(`Cobras`) || !mt.includes(me.projectedTotal.toFixed(1)) ||
                !mt.includes(them.projectedTotal.toFixed(1)) || !mt.endsWith(`Gap${gap}`)) {
              problems.push(`card: the line under a game reads "${mt}"`);
            }
            if (!meta || goes(meta) !== 'schedule.html?week=1') problems.push(`card: the line under a game goes to "${meta && goes(meta)}"`);
            const head = q('#matchupsTitle [data-pop]');
            if (!head || !/^Week 1Games final0 of 5$/.test(card(head)) || goes(head) !== 'schedule.html?week=1') {
              problems.push(`card: the week heading's card reads "${head && card(head)}" and goes to "${head && goes(head)}"`);
            }
          }

          // (6) THE SAME CARDS ONCE THE WEEK IS FINAL, and the bench table's.
          {
            const fin6 = finishedWeek();
            home.render(home.buildModel(fin6));
            const me = fin6.rosters.teams[2];
            const them = fin6.rosters.teams[3];
            const side = sideOf('Cobras');
            const wantScore = `Cobras · Week 1${me.starters.map((p) => `${p.slot}${short(p.name)}proj ${p.projected.toFixed(1)}${p.actual.toFixed(1)}`).join('')}Total${me.actualTotal.toFixed(1)}`;
            const st = card(q('.tscore', side));
            if (st !== wantScore) problems.push(`card: a final score's card reads "${st}", expected "${wantScore}"`);

            // The record, game by game, and on to the standings.
            const rec = q('.trec', side);
            const wantRec = `Cobras · RecordWkOpponentScore1DingoesL ${me.actualTotal.toFixed(1)}–${them.actualTotal.toFixed(1)}Record0–1`;
            const rt = card(rec);
            if (rt !== wantRec) problems.push(`card: a record's card reads "${rt}", expected "${wantRec}"`);
            if (goes(rec) !== 'stats.html?team=3') problems.push(`card: a record's card goes to "${goes(rec)}"`);

            const mt = card(q('.gmeta [data-pop]', side.closest('.game')));
            const margin = r1(Math.abs(me.actualTotal - them.actualTotal)).toFixed(1);
            if (!mt.includes(`${me.actualTotal.toFixed(1)}`) || !mt.includes(`${them.actualTotal.toFixed(1)}`) || !mt.endsWith(`Margin${margin}`)) {
              problems.push(`card: a final game's line reads "${mt}"`);
            }

            const totals = fin6.rosters.teams.map((t) => t.actualTotal);
            const leagueAvg = (totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(1);
            const ord = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
            let checked = 0;
            for (const row of rowsOf('#bench')) {
              const c = Array.from(row.children);
              const t = fin6.rosters.teams.find((x) => x.name === cellText(c[0]));
              if (!t) continue;
              checked += 1;
              const benched = t.bench[0];
              const started = t.starters[1];
              const rank = 1 + totals.filter((v) => v > t.actualTotal).length;

              // Team name -> the team card -> its roster on Analysis.
              const tt = card(c[0]);
              if (!tt.startsWith(`${t.name}Record`) || !tt.endsWith(`Week 1 proj${t.projectedTotal.toFixed(1)}`)) {
                problems.push(`card: ${t.name}'s team card reads "${tt}"`);
              }
              if (goes(c[0]) !== `analysis.html?team=${t.id}&week=1#rosterDetail`) problems.push(`card: ${t.name}'s team card goes to "${goes(c[0])}"`);

              // Started -> its starters, then the plain standing Tim asked for
              // ("104.8 · league avg 121.7 · 9th of 10").
              const s = card(c[1]);
              if (!s.includes(`Total${t.actualTotal.toFixed(1)}`) || !s.endsWith(`${ord(rank)} of 10 · league avg ${leagueAvg}`)) {
                problems.push(`card: ${t.name}'s Started card reads "${s}", expected to end "${ord(rank)} of 10 · league avg ${leagueAvg}"`);
              }
              // Bench -> the men on it.
              const b = card(c[2]);
              if (b !== `${t.name} · Week 1 bench${benched.position}${short(benched.name)}proj ${benched.projected.toFixed(1)}${benched.actual.toFixed(1)}Bench${t.benchActualTotal.toFixed(1)}`) {
                problems.push(`card: ${t.name}'s Bench card reads "${b}"`);
              }
              // Cost -> benched − started, and the total as the cell prints it.
              const cost = card(c[4]);
              const wantCost = `${t.name} · Week 1 biggest miss${short(benched.name)}benched${benched.actual.toFixed(1)}` +
                `${short(started.name)}started${started.actual.toFixed(1)}Cost${cellText(c[4])}`;
              if (cost !== wantCost) problems.push(`card: ${t.name}'s Cost card reads "${cost}", expected "${wantCost}"`);
              if (r1(benched.actual - started.actual).toFixed(1) !== cellText(c[4]).replace('−', '')) {
                problems.push(`card: ${t.name}'s Cost cell "${cellText(c[4])}" is not benched − started`);
              }
            }
            // THE LINE FOR A SQUAD THAT MISSED NOTHING says how many the league
            // starts, never "nine" (a new-user test, 2026-12-30): with no bench
            // man left behind, one starter a squad here, then eight.
            const final6 = home.buildModel(fin6);
            for (const [want, extra] of [['one', 0], ['eight', 7]]) {
              const clean = final6.bench.map((r) => ({ ...r, miss: null,
                squad: { ...r.squad, starters: [...r.squad.starters.slice(0, 1), ...Array(extra).fill(r.squad.starters[0])] } }));
              home.render({ ...final6, bench: clean, teamCount: want === 'eight' ? 8 : 10 });
              const line = cellText(rowsOf('#bench')[0].children[3]);
              if (line !== `started the right ${want}`) problems.push(`bench: a squad starting ${want} reads "${line}"`);
              if (want === 'eight' && !/the other seven squads/.test(text('benchNote'))) problems.push('bench: an eight-team league is told of "nine" other squads');
            }
            home.render(final6);
            facts.benchCardRows = checked;
            if (checked !== 10) problems.push(`card: ${checked} bench rows had their cards checked, expected 10`);
          }

          // (7) ONE PREVIEW A FIGURE. Nothing that opens a card carries a
          // `title` too; every column heading keeps a one-line definition; and
          // no card, title or label speaks of standard deviations.
          {
            const both = all('[data-pop][title], [data-tip][title]').length;
            if (both) problems.push(`card: ${both} element(s) carry a title beside their card`);
            const heads = all('#injuryTable thead th, #benchTable thead th');
            const bad = heads.filter((th) => {
              const t = th.getAttribute('title') || '';
              return !t || /\n/.test(t) || t.length > 90;
            }).map(cellText);
            facts.headTitles = heads.length - bad.length;
            // The bench table's five, and the injury table's one to three
            // (a column all dashes is not drawn since 2026-12-15).
            const injHeads = all('#injuryTable thead th').length;
            if (heads.length !== 5 + injHeads || injHeads < 1 || injHeads > 3 || bad.length) problems.push(`card: headings without a one-line title: ${JSON.stringify(bad)} of ${heads.length}`);
            const words = [
              ...seen,
              ...all('[title]').map((el) => el.getAttribute('title')),
              ...all('[aria-label]').map((el) => el.getAttribute('aria-label')),
            ];
            const sd = words.filter((w) => /\bSDs?\b|standard deviation|z-?score|step \d of \d/i.test(w || ''));
            facts.cardsRead = seen.length;
            if (sd.length) problems.push(`card: SD wording a reader can reach: ${JSON.stringify(sd.slice(0, 2))}`);
            if (seen.length < 40) problems.push(`card: only ${seen.length} cards were opened by this check`);
          }
          home.render(model);
        }

        facts.injuryNote = text('injuryNote');
        if (!/Players page/.test(facts.injuryNote)) {
          problems.push(`pref: the injury note does not state what its links do: "${facts.injuryNote}"`);
        }

        for (const sel of TEAM_PANELS) {
          const n = document.querySelectorAll(`${sel} a`).length;
          if (n) problems.push(`pref: ${n} link(s) inside ${sel} — team and manager names are not players`);
        }

        // (2) The bench table, on a week that is actually over.
        const fin = finishedWeek();
        home.render(home.buildModel(fin));

        // RULE 5's "too thin to rank" half used to be asserted here, on the
        // standings panel, which held its colours back until week 4. That
        // panel was deleted on 2026-09-23 (an ESPN screen), and the threshold
        // went with it — nothing on Home now withholds a scale by week count.
        //
        // The bench panel is not held back that way and must not be: one
        // week's ten scores ARE a comparison group, and that week is final.
        const benchHeat = document.querySelectorAll('#bench td[class*="heat-"]').length;
        facts.earlyBenchHeat = benchHeat;
        if (!benchHeat) {
          problems.push('heat: bench Started drew no colour on a week that is final for everybody');
        }

        const byTeamName = new Map(fin.rosters.teams.map((t) => [t.name, t]));
        facts.finBenchRows = rowsOf('#bench').length;
        facts.benchLinks = document.querySelectorAll('#bench a.pref').length;
        if (facts.finBenchRows !== 10) problems.push(`fin: ${facts.finBenchRows} bench rows, expected 10`);
        if (facts.benchLinks !== 20) {
          problems.push(`pref: ${facts.benchLinks} links in the bench table, expected 20 (both men in 10 misses)`);
        }

        for (const row of rowsOf('#bench')) {
          const c = Array.from(row.children);
          const t = byTeamName.get(cellText(c[0]));
          if (!t) { problems.push(`pref: unrecognised bench row "${cellText(c[0])}"`); continue; }

          // Team name, and the two team-level totals, belong to nobody.
          if (c[0].querySelector('a')) problems.push('pref: the bench table linked a team name');
          if (c[1].querySelector('a') || c[2].querySelector('a')) {
            problems.push(`pref: a team total in ${t.name}'s row was linked`);
          }
          // Cost is the gap between two players, so it is neither man's number.
          if (c[4].querySelector('a')) problems.push(`pref: ${t.name}'s Cost cell was linked`);

          // The two men by the site's short form ("B. Aardvarks"), so the table
          // fits its half-width panel; the full name is the link's title,
          // checked below. The cell is the one that may wrap.
          const benched = t.bench[0];
          const started = t.starters[1];
          // Each man's score, then HIS PROJECTION FOR THAT WEEK beside it (Tim,
          // 2026-10-08): the fixture's scores are the projection minus 2 for a
          // starter and well above it for the bench man, so neither number
          // can stand in for the other.
          const want =
            `${short(benched.name)} (${benched.actual.toFixed(1)} · proj ${benched.projected.toFixed(1)}) over ` +
            `${short(started.name)} (${started.actual.toFixed(1)} · proj ${started.projected.toFixed(1)})`;
          if (cellText(c[3]) !== want) {
            problems.push(`pref: ${t.name}'s miss cell reads "${cellText(c[3])}", expected "${want}"`);
          }
          if (benched.projected === benched.actual || started.projected === started.actual) {
            problems.push(`proj: ${t.name}'s fixture no longer tells a projection from a score`);
          }
          // The projection is the secondary number: an element of its own
          // inside the muted score, one per man.
          const projBits = Array.from(c[3].querySelectorAll('.muted .bproj')).map(cellText);
          const wantBits = [benched, started].map((p) => `· proj ${p.projected.toFixed(1)}`);
          if (JSON.stringify(projBits) !== JSON.stringify(wantBits)) {
            problems.push(`proj: ${t.name}'s miss marks ${JSON.stringify(projBits)} as projections, expected ${JSON.stringify(wantBits)}`);
          }
          if (!/\bwrap\b/.test(clsOf(c[3])) || !/\bwrap\b/.test(clsOf(c[0]))) {
            problems.push(`fit: ${t.name}'s team and miss cells are not the wrapping ones ("${clsOf(c[0])}", "${clsOf(c[3])}")`);
          }

          const links = c[3].querySelectorAll('a.pref');
          if (links.length !== 2) {
            problems.push(`pref: ${links.length} links in ${t.name}'s miss, expected 2`);
            continue;
          }
          [benched, started].forEach((p, i) => {
            const href = links[i].getAttribute('href');
            if (href !== hrefOf(p)) {
              problems.push(`pref: ${t.name}'s miss links ${p.name} to "${href}", expected "${hrefOf(p)}"`);
            }
            if (links[i].hasAttribute('title')) {
              problems.push(`card: ${p.name}'s link in a miss still carries a raw title`);
            }
            if (!(links[i].getAttribute('aria-label') || '').includes(p.name)) {
              problems.push(`pref: ${p.name}'s link in a miss does not name him in its label`);
            }
            if (!links[i].hasAttribute('data-tip')) {
              problems.push(`card: ${p.name}'s link in a miss opens no player card`);
            }
          });
        }

        facts.benchNote = text('benchNote');
        if (!/Players page/.test(facts.benchNote)) {
          problems.push(`pref: the bench note does not state what its links do: "${facts.benchNote}"`);
        }

        // (3) A player ESPN gave no id: plain text, not "?player=undefined".
        // Blanking the Aardvarks' benched RB and started RB covers both
        // panels at once — that started RB is also their questionable starter.
        const t0 = fin.rosters.teams[0];
        const noId = finishedWeek({ blankIds: [t0.bench[0].playerId, t0.starters[1].playerId] });
        home.render(home.buildModel(noId));

        const anyBad = Array.from(document.querySelectorAll('a.pref'))
          .map((a) => a.getAttribute('href'))
          .filter((h) => !PREF_HREF.test(h || ''));
        if (anyBad.length) problems.push(`pref: id-less players produced ${JSON.stringify(anyBad.slice(0, 3))}`);

        const n0 = noId.rosters.teams[0];
        const missRow = rowsOf('#bench').find((r) => cellText(r.children[0]) === n0.name);
        facts.noIdMissLinks = missRow ? missRow.children[3].querySelectorAll('a.pref').length : -1;
        if (facts.noIdMissLinks !== 0) {
          problems.push(`pref: ${facts.noIdMissLinks} link(s) emitted for players carrying no id`);
        }
        const wantMiss =
          `${short(n0.bench[0].name)} (${n0.bench[0].actual.toFixed(1)} · proj ${n0.bench[0].projected.toFixed(1)}) over ` +
          `${short(n0.starters[1].name)} (${n0.starters[1].actual.toFixed(1)} · proj ${n0.starters[1].projected.toFixed(1)})`;
        if (missRow && cellText(missRow.children[3]) !== wantMiss) {
          problems.push(`pref: an unlinked miss cell reads "${cellText(missRow.children[3])}", expected "${wantMiss}"`);
        }

        facts.noIdInjuryLinks = document.querySelectorAll('#injuries a.pref').length;
        if (facts.noIdInjuryLinks !== injured.length - 1) {
          problems.push(`pref: ${facts.noIdInjuryLinks} injury links with one id missing, expected ${injured.length - 1}`);
        }
        const lame = n0.starters[1];
        const lameRow = rowsOf('#injuries').find((r) => cellText(r.children[0]).startsWith(lame.name));
        if (!lameRow) problems.push('pref: the id-less injured starter vanished from the table');
        else {
          if (lameRow.children[0].querySelector('a')) problems.push('pref: linked a player carrying no id');
          if (cellText(lameRow.children[0]) !== `${lame.name} ${lame.position}`) {
            problems.push(`pref: an unlinked name cell reads "${cellText(lameRow.children[0])}", expected "${lame.name} ${lame.position}"`);
          }
        }

        // --- a player's numbers where he is named (Tim, 2026-10-08) ----------
        //
        // (a) A man with no projection for the week keeps the line he had:
        // his score alone, no "proj —".
        {
          const bare = finishedWeek();
          const b0 = bare.rosters.teams[0];
          b0.bench[0].projected = null;
          home.render(home.buildModel(bare));
          const row = rowsOf('#bench').find((r) => cellText(r.children[0]) === b0.name);
          const wantBare =
            `${short(b0.bench[0].name)} (${b0.bench[0].actual.toFixed(1)}) over ` +
            `${short(b0.starters[1].name)} (${b0.starters[1].actual.toFixed(1)} · proj ${b0.starters[1].projected.toFixed(1)})`;
          if (!row || cellText(row.children[3]) !== wantBare) {
            problems.push(`proj: a miss with one projection missing reads "${row && cellText(row.children[3])}", expected "${wantBare}"`);
          }

          // A man whose game is over in a week still open carries his SCORE
          // in `projected` and his projection in `pregame`: the line prints
          // the projection.
          const live = finishedWeek();
          const l0 = live.rosters.teams[0];
          Object.assign(l0.bench[0], { done: true, pregame: 6.5, projected: l0.bench[0].actual });
          for (const p of l0.starters) p.done = true, p.pregame = p.projected, p.projected = p.actual;
          home.render(home.buildModel(live));
          const lrow = rowsOf('#bench').find((r) => cellText(r.children[0]) === l0.name);
          const got = lrow ? Array.from(lrow.children[3].querySelectorAll('.bproj')).map(cellText) : [];
          const wantLive = ['· proj 6.5', `· proj ${l0.starters[1].pregame.toFixed(1)}`];
          if (JSON.stringify(got) !== JSON.stringify(wantLive)) {
            problems.push(`proj: finished men in an open week read ${JSON.stringify(got)}, expected ${JSON.stringify(wantLive)}`);
          }
        }

        // (b) The injury report's "Last": his score in the last finished week.
        // Week 2 is on screen and week 1 is final. Three cases among the
        // injured starters: an ordinary one, one who was on ANOTHER squad's
        // bench in week 1 (found by id, not by team), and one ESPN gave no
        // score for (a dash that sorts as missing, not as 0).
        {
          const fin1 = finishedWeek();
          const wk2Games = fin1.schedule.byWeek.get(1).map((g) => ({
            ...g, week: 2, played: false, homeScore: null, awayScore: null, margin: null, winner: null,
          }));
          const byWeek = new Map(fin1.schedule.byWeek);
          byWeek.set(2, wk2Games);
          const schedule = { ...fin1.schedule, byWeek, games: [...byWeek.values()].flat() };
          const now = preKickoff().rosters;        // week 2's lineups: projections, no scores

          const lastTeams = fin1.rosters.teams.map((t) => ({
            ...t, starters: t.starters.slice(), bench: t.bench.slice(),
          }));
          // Dingoes (team 4) start a questionable RB; in week 1 he sat on the
          // Jackals' bench and scored 31.4 there.
          const movedId = 4 * 100 + 2;
          const from = lastTeams[3];
          const to = lastTeams[9];
          const moved = { ...from.starters[1], actual: 31.4, lineupSlotId: 20, slot: 'BE' };
          from.starters.splice(1, 1);
          to.bench.push(moved);
          // Gophers (team 7): ESPN has no score for theirs.
          const blankId = 7 * 100 + 2;
          lastTeams[6].starters[1] = { ...lastTeams[6].starters[1], actual: null };
          for (const t of lastTeams) t.players = [...t.starters, ...t.bench];

          const wk2 = {
            schedule, rosters: { week: 2, teams: now.teams }, week: 2, teamId: 3, isDemo: false,
            benchWeek: 1, benchRosters: { week: 1, teams: lastTeams },
            last: { week: 1, teams: lastTeams },
          };
          const m2 = home.buildModel(wk2);
          home.render(m2);

          if (home.lastFinalWeek?.(schedule, 2) !== 1 || home.lastFinalWeek?.(schedule, 1) !== null) {
            problems.push(`last: lastFinalWeek gives ${home.lastFinalWeek?.(schedule, 2)} for week 2 and ${home.lastFinalWeek?.(schedule, 1)} for week 1, expected 1 and null`);
          }
          const heads = Array.from(document.querySelectorAll('#injuryTable thead th')).map(cellText);
          facts.injuryHeads = heads.join('|');
          // NOTHING READ FOR THE TWO COLUMNS: every row would be a dash in
          // both, so neither column is drawn (redesign, Home, 2026-12-15:
          // "hide a column that is empty for every row"). Until then this
          // table was three columns wide with two of them all dashes.
          if (heads.join('|') !== 'Player') {
            problems.push(`return: with nothing read the injury table's headings are ${JSON.stringify(heads)}, expected Player alone`);
          }
          if (!rowsOf('#injuries').length) problems.push('return: no injured starter in the fixture, so the empty columns are not exercised');
          for (const row of rowsOf('#injuries')) {
            const c = Array.from(row.children);
            if (c.length !== 1 || !cellText(c[0])) {
              problems.push(`return: with nothing read, "${cellText(c[0])}" reads ${JSON.stringify(c.map(cellText))}`);
            }
          }

          // (b) EST. RETURN AND UP WHILE OUT (Tim, 2026-10-19). Week 2 on
          // screen; the Aardvarks' RB is OUT, ESPN says back Oct 25, and his
          // NFL team (99) plays weeks 2, 3 and then 4 on Oct 25: so week 4,
          // out weeks 2 and 3. His backup was projected 4.0 in week 1 (the
          // last week he played) and 10.0 and 12.0 in weeks 2 and 3: +7.0/wk.
          // Another back on team 99 projected 0 in week 1 is not listed.
          {
            const nowB = preKickoff().rosters;
            const lastB = finishedWeek().rosters.teams.map((t) => ({ ...t, starters: t.starters.slice(), bench: t.bench.slice() }));
            const hurt = nowB.teams[0].starters[1];
            Object.assign(hurt, { injuryStatus: 'OUT', projected: 0, proTeamId: 99,
              injuryDetails: { outForSeason: false, returnDate: '2026-10-25', type: 'Ankle' } });
            lastB[0].starters[1] = { ...lastB[0].starters[1], proTeamId: 99, injuryStatus: 'ACTIVE' };
            for (const t of lastB) t.players = [...t.starters, ...t.bench];
            const at = (m, d) => new Date(2026, m - 1, d, 13).getTime();
            const bob = (projected) => ({ playerId: 9001, name: 'Backup Bob', position: 'RB', proTeamId: 99, projected });
            const idle = (projected) => ({ playerId: 9002, name: 'Idle Ike', position: 'RB', proTeamId: 99, projected });
            const injury = {
              teams: new Map(), byes: null,
              kickoffs: { 99: { 1: at(10, 4), 2: at(10, 11), 3: at(10, 18), 4: at(10, 25) } },
              wires: new Map([[1, [bob(4), idle(0)]], [2, [bob(10), idle(9)]], [3, [bob(12), idle(9)]]]),
            };
            home.render(home.buildModel({ ...wk2, rosters: { week: 2, teams: nowB.teams },
              benchRosters: { week: 1, teams: lastB }, last: { week: 1, teams: lastB }, injury }));
            const row = rowsOf('#injuries').find((r) => cellText(r.children[0]).startsWith(hurt.name));
            const got = row ? Array.from(row.children).map(cellText) : null;
            facts.injuryReturn = got;
            if (!got || got[1] !== 'Wk 4' || got[2] !== 'Backup Bob +7.0/wk') {
              problems.push(`return: the OUT back reads ${JSON.stringify(got)}, expected Wk 4 and "Backup Bob +7.0/wk"`);
            }
            for (const r of rowsOf('#injuries')) {
              if (r !== row && cellText(r.children[2]) !== '—') problems.push(`return: "${cellText(r.children[0])}" lists ${cellText(r.children[2])}`);
            }
            // One row with something to say brings both columns back for all.
            const headsB = Array.from(document.querySelectorAll('#injuryTable thead th')).map(cellText).join('|');
            if (headsB !== 'Player|Est. return|Up while out' || rowsOf('#injuries').some((r) => r.children.length !== 3)) {
              problems.push(`return: with a return week and a gainer read, the headings are "${headsB}"`);
            }
            if (!/Est\. return is ESPN/.test(text('injuryNote')) || !/Up while out/.test(text('injuryNote'))) {
              problems.push(`return: the injury note does not say what the two columns are: "${text('injuryNote').slice(-200)}"`);
            }
            // Out for the season reads "Season", whatever the kickoffs.
            hurt.injuryDetails = { outForSeason: true, returnDate: null };
            home.render(home.buildModel({ ...wk2, rosters: { week: 2, teams: nowB.teams },
              benchRosters: { week: 1, teams: lastB }, last: { week: 1, teams: lastB }, injury }));
            const row2 = rowsOf('#injuries').find((r) => cellText(r.children[0]).startsWith(hurt.name));
            if (!row2 || cellText(row2.children[1]) !== 'Season') problems.push(`return: out for the season reads "${row2 && cellText(row2.children[1])}"`);
          }

          // (b2) THE PLAYOFF BOX'S PLACE IS HELD WHILE IT IS READ, and in the
          // playoff weeks the moves waiting sit under the games (redesign,
          // Home, 2026-12-15). Measured on league 1241838 before this: the
          // box arrived seconds late, above everything, and pushed the page
          // down; the pending lines sat between the box and the games.
          {
            const el = (id) => document.getElementById(id);
            const kids = () => Array.from(el('matchups').parentNode.children);
            const pendAfter = () => kids().indexOf(el('pendingMoves')) === kids().indexOf(el('matchups')) + 1;
            const pendBefore = () => kids().indexOf(el('pendingMoves')) === kids().indexOf(el('matchups')) - 1;
            if (typeof home.paintPlayoffBox !== 'function') {
              problems.push('playoff box: home-page.js has no paintPlayoffBox, so its place cannot be held');
            } else {
              if (!pendBefore()) problems.push('playoff box: outside the playoff weeks the moves waiting are not straight above the games');
              home.paintPlayoffBox({ p: null, waiting: true, teamId: 3 });
              const box = el('playoffPanel');
              const hold = box.querySelector('#playoffBody .po-wait');
              facts.playoffHold = Boolean(hold);
              if (box.hasAttribute('hidden') || !hold || !/\bis-waiting\b/.test(box.getAttribute('class') || '')) {
                problems.push('playoff box: while it is read the box is not on the page holding its place');
              }
              if (cellText(el('playoffTitle')) !== 'Playoffs' || cellText(el('playoffLede')) !== '' || (hold && cellText(hold) !== '')) {
                problems.push(`playoff box: its held place says "${cellText(el('playoffTitle'))}" / "${cellText(el('playoffLede'))}", expected the bare title and no words`);
              }
              if (!pendAfter()) problems.push('playoff box: in the playoff weeks the moves waiting are not straight under the games');
              if (!el('pendingMoves') || !el('deadlines')) problems.push('playoff box: a line was removed, not moved');
              home.paintPlayoffBox({ p: null, waiting: false });
              if (!box.hasAttribute('hidden') || /\bis-waiting\b/.test(box.getAttribute('class') || '')) {
                problems.push('playoff box: with nothing to say and nothing being read it is still on the page');
              }
              if (!pendBefore()) problems.push('playoff box: back in the regular season the moves waiting did not go back above the games');
            }
          }

          // (c) ESPN's box score, one link a game. The league's id, the
          // game's week twice (matchup and scoring period) and the HOME
          // team's id; opened as the Trade page opens ESPN.
          home.render(home.buildModel({ ...wk2, league: { leagueId: '1241838', season: 2026 } }));
          const cards = Array.from(document.querySelectorAll('#matchups .game'));
          const boxes = cards.map((c) => c.querySelector('a.gbox'));
          facts.boxLinks = boxes.filter(Boolean).length;
          if (facts.boxLinks !== 5) problems.push(`box: ${facts.boxLinks} ESPN links on 5 cards`);
          const wantUrls = m2.games.map((g) =>
            'https://fantasy.espn.com/football/boxscore?leagueId=1241838' +
            `&matchupPeriodId=2&scoringPeriodId=2&seasonId=2026&teamId=${g.homeId}`);
          const gotUrls = boxes.map((a) => a && a.getAttribute('href'));
          if (JSON.stringify(gotUrls) !== JSON.stringify(wantUrls)) {
            problems.push(`box: the links are ${JSON.stringify(gotUrls)}, expected ${JSON.stringify(wantUrls)}`);
          }
          if (new Set(m2.games.map((g) => g.homeId)).size !== 5) problems.push('box: the fixture has no five distinct home teams');
          for (const a of boxes.filter(Boolean)) {
            if (a.getAttribute('target') !== '_blank' || a.getAttribute('rel') !== 'noopener') {
              problems.push(`box: a link opens with target "${a.getAttribute('target')}" rel "${a.getAttribute('rel')}"`);
            }
            if (cellText(a) !== 'ESPN box score') problems.push(`box: a link reads "${cellText(a)}"`);
          }
          // The first label is still the bare state other suites read.
          const firstLabels = cards.map((c) => cellText(c.querySelector('.ghead span')));
          if (!firstLabels.every((s) => s === 'Upcoming')) {
            problems.push(`box: the cards' first label reads ${JSON.stringify(firstLabels)}`);
          }

          // A played week links to ITS week.
          home.render(home.buildModel({ ...finishedWeek(), league: { leagueId: '1241838', season: 2026 } }));
          const played = Array.from(document.querySelectorAll('#matchups a.gbox')).map((a) => a.getAttribute('href'));
          if (played.length !== 5 || !played.every((h) => /[?&]matchupPeriodId=1&scoringPeriodId=1&/.test(h))) {
            problems.push(`box: a final week's links are ${JSON.stringify(played.slice(0, 2))}`);
          }

          // No league id, the sample league, or a bye: no link.
          const count = () => document.querySelectorAll('#matchups a.gbox').length;
          home.render(home.buildModel(wk2));
          if (count()) problems.push(`box: ${count()} link(s) with no league connected`);
          home.render(home.buildModel({ ...wk2, league: { leagueId: '', season: 2026 } }));
          if (count()) problems.push(`box: ${count()} link(s) for an empty league id`);
          home.render(home.buildModel({ ...wk2, isDemo: true, league: { leagueId: '1241838', season: 2026 } }));
          if (count()) problems.push(`box: ${count()} link(s) on the sample league`);
          const byeFx = { ...wk2, league: { leagueId: '1241838', season: 2026 } };
          const byeGames = wk2Games.map((g, i) => (i === 0 ? { ...g, awayId: null, awayName: 'BYE' } : g));
          const byeWeeks = new Map(byWeek);
          byeWeeks.set(2, byeGames);
          byeFx.schedule = { ...schedule, byWeek: byeWeeks, games: [...byeWeeks.values()].flat() };
          home.render(home.buildModel(byeFx));
          if (count() !== 4) problems.push(`box: ${count()} links in a week with one bye, expected 4`);
        }

        // --- start A over B, on your own card --------------------------------
        //
        // The pre-kickoff league again, with the Cobras (team 3, "you") holding
        // an RB on the bench projected 20.0 above the 12.4 they start: one swap,
        // +7.6. `withBench` rebuilds a squad's bench so `players`, `starters`
        // and `bench` stay the same objects, as js/season.js hands them over.
        const withBench = (fx0, teamId, change) => ({
          ...fx0,
          rosters: {
            ...fx0.rosters,
            teams: fx0.rosters.teams.map((t) => {
              if (t.id !== teamId) return t;
              const bench = t.bench.map((p) => ({ ...p, ...change }));
              return { ...t, bench, players: [...t.starters, ...bench] };
            }),
          },
        });
        const swapText = () => Array.from(document.querySelectorAll('#matchups .gswap'))
          .map((el) => el.textContent.replace(/\s+/g, ' ').trim());
        const mineCard = () => document.querySelector('#matchups .game.mine');

        // (1) The lineup as set is the best one: three words, on your card only.
        home.render(home.buildModel(preKickoff()));
        facts.swapBest = swapText();
        if (JSON.stringify(facts.swapBest) !== JSON.stringify(['Best lineup set'])) {
          problems.push(`swap: a right lineup reads ${JSON.stringify(facts.swapBest)}, expected ["Best lineup set"]`);
        }
        if (!mineCard()?.querySelector('.gswap')) problems.push('swap: the line is not inside your own card');

        // (2) One swap, no odds yet: the points, and no win figure.
        const swapFx = withBench(preKickoff(), 3, { projected: 20 });
        home.render(home.buildModel(swapFx));
        facts.swapOne = swapText();
        const wantOne = 'Start B. Cobras over R. Cobras: +7.6 pts';
        if (JSON.stringify(facts.swapOne) !== JSON.stringify([wantOne])) {
          problems.push(`swap: one swap reads ${JSON.stringify(facts.swapOne)}, expected ["${wantOne}"]`);
        }
        const swapLinks = Array.from(document.querySelectorAll('#matchups .gswap a.pref'))
          .map((a) => a.getAttribute('href'));
        const c3 = swapFx.rosters.teams.find((t) => t.id === 3);
        const wantLinks = [c3.bench[0], c3.starters[1]].map((p) => `waivers.html?player=${p.playerId}`);
        if (JSON.stringify(swapLinks) !== JSON.stringify(wantLinks)) {
          problems.push(`swap: the two names link to ${JSON.stringify(swapLinks)}, expected ${JSON.stringify(wantLinks)}`);
        }
        if (!onScreen($('matchupsExplain')?.closest('details')) || !/Start . over ./.test(text('matchupsExplain'))) {
          problems.push(`swap: "How this works" does not say what the line is: "${text('matchupsExplain').slice(0, 90)}"`);
        }

        // (3) With the page's odds: the win figure is the same model's. The
        // Cobras' set lineup is QB 18.6 + RB 12.4 + WR 11.2 = 42.2 and their
        // best is 49.8; the opponent total is put at 49.8 and the margin's sd
        // at 10, so the swap is worth Φ(0) − Φ(−0.76) = 0.5 − 0.22363 = 27.6%.
        const fakeOdds = {
          sigma: 10 / Math.SQRT2, calibrated: true, sample: 12, floors: null,
          projection: { slots: [0, 2, 4] },
          points: () => 49.8,
          forGame: () => 0.5,
        };
        home.render(home.buildModel({ ...swapFx, odds: fakeOdds }));
        facts.swapWin = swapText();
        const wantWin = 'Start B. Cobras over R. Cobras: +7.6 pts, +28% win';
        if (JSON.stringify(facts.swapWin) !== JSON.stringify([wantWin])) {
          problems.push(`swap: with odds it reads ${JSON.stringify(facts.swapWin)}, expected ["${wantWin}"]`);
        }

        // (4) Nobody chosen as "you": nothing, on any card.
        home.render(home.buildModel({ ...swapFx, teamId: null }));
        if (swapText().length) problems.push(`swap: no team chosen, yet ${JSON.stringify(swapText())}`);

        // (5) The better man has already played (his score is in): not offered.
        home.render(home.buildModel(withBench(preKickoff(), 3, { projected: 20, actual: 3.2 })));
        if (JSON.stringify(swapText()) !== JSON.stringify(['Best lineup set'])) {
          problems.push(`swap: a bench man who has played is offered: ${JSON.stringify(swapText())}`);
        }

        // (6) ...and so is one whose game kicked off a minute ago, by the clock.
        const kickedAt = Date.now() - 60000;
        home.render(home.buildModel({
          ...withBench(preKickoff(), 3, { projected: 20, proTeamId: 12 }),
          kickoffs: { 12: { 1: kickedAt } }, now: Date.now(),
        }));
        if (JSON.stringify(swapText()) !== JSON.stringify(['Best lineup set'])) {
          problems.push(`swap: a bench man whose game has kicked off is offered: ${JSON.stringify(swapText())}`);
        }
        // A kickoff still ahead locks nobody.
        home.render(home.buildModel({
          ...withBench(preKickoff(), 3, { projected: 20, proTeamId: 12 }),
          kickoffs: { 12: { 1: Date.now() + 3600000 } }, now: Date.now(),
        }));
        if (JSON.stringify(swapText()) !== JSON.stringify([wantOne])) {
          problems.push(`swap: a kickoff an hour away hid the swap: ${JSON.stringify(swapText())}`);
        }

        // (7) A finished week has no lineup left to fix.
        home.render(home.buildModel(finishedWeek()));
        if (swapText().length) problems.push(`swap: a final week still says ${JSON.stringify(swapText())}`);

        // (8) Only the two biggest are printed, biggest first. The Cobras get a
        // second bench man: a QB projected 30.0 over the 18.6 they start (+11.4).
        const two = withBench(preKickoff(), 3, { projected: 20 });
        const t3 = two.rosters.teams.find((t) => t.id === 3);
        const extra = [
          { ...t3.bench[0], playerId: 391, name: 'Spare Passer', position: 'QB', projected: 30 },
          { ...t3.bench[0], playerId: 392, name: 'Spare Catcher', position: 'WR', projected: 12 },
        ];
        t3.bench.push(...extra);
        t3.players.push(...extra);
        home.render(home.buildModel(two));
        facts.swapTwo = swapText();
        const wantTwo = [
          'Start S. Passer over Q. Cobras: +11.4 pts',
          'Start B. Cobras over R. Cobras: +7.6 pts',
        ];
        if (JSON.stringify(facts.swapTwo) !== JSON.stringify(wantTwo)) {
          problems.push(`swap: three swaps on offer read ${JSON.stringify(facts.swapTwo)}, expected ${JSON.stringify(wantTwo)}`);
        }

        // --- the deadlines line ----------------------------------------------
        //
        // 2026-10-06 12:00 UTC is "now"; the deadline is eleven and a half days
        // on (counted up to 12, as the Trade page counts), and waivers clear on
        // the 7th at 12:00 UTC — a Wednesday from UTC−11 to UTC+11.
        const NOW = Date.UTC(2026, 9, 6, 12);
        const DAY = 86400000;
        const dated = (trades, waiverClears) => {
          const fx0 = preKickoff();
          return { ...fx0, schedule: { ...fx0.schedule, trades }, waiverClears, now: NOW };
        };
        const WED = Date.UTC(2026, 9, 7, 12);
        const lineFor = (trades, waiverClears) => {
          home.render(home.buildModel(dated(trades, waiverClears)));
          return onScreen($('deadlines')) ? text('deadlines') : null;
        };

        facts.deadBoth = lineFor({ deadline: NOW + 11.5 * DAY, reviewHours: 24 }, WED);
        if (facts.deadBoth !== 'Trade deadline in 12 days · waivers clear Wed') {
          problems.push(`deadlines: both parts read ${JSON.stringify(facts.deadBoth)}`);
        }
        const panel = $('deadlines')?.closest('section');
        if (!panel || panel !== $('matchups')?.closest('section')) {
          problems.push('deadlines: the line is not in the This week panel');
        } else if (!(panel.innerHTML.indexOf('id="deadlines"') < panel.innerHTML.indexOf('id="matchups"'))) {
          problems.push('deadlines: the line is not above the cards');
        }
        facts.deadTrade = lineFor({ deadline: NOW + 1, reviewHours: null }, null);
        if (facts.deadTrade !== 'Trade deadline in 1 day') problems.push(`deadlines: one day reads ${JSON.stringify(facts.deadTrade)}`);
        facts.deadWaivers = lineFor(null, WED);
        if (facts.deadWaivers !== 'Waivers clear Wed') problems.push(`deadlines: waivers alone read ${JSON.stringify(facts.deadWaivers)}`);
        facts.deadPassed = lineFor({ deadline: NOW - DAY, reviewHours: 24 }, NOW - 1);
        if (facts.deadPassed !== 'Trade deadline passed') problems.push(`deadlines: a passed deadline and a passed waiver run read ${JSON.stringify(facts.deadPassed)}`);
        facts.deadNone = lineFor({ deadline: null, reviewHours: null }, null);
        if (facts.deadNone !== null) problems.push(`deadlines: a league with neither date shows ${JSON.stringify(facts.deadNone)}`);
        home.render(home.buildModel({ ...dated({ deadline: NOW + 5 * DAY }, WED), isDemo: true }));
        if (onScreen($('deadlines'))) problems.push(`deadlines: shown on demo data: "${text('deadlines')}"`);

        // --- the record beside each name on a card ---------------------------
        //
        // Tim: "where the user's names are listed, put their record by it", and
        // for a matchup being played the decimal record the rest of the site
        // prints (3–2 at a 20% chance reads 3.2–2.8), whole numbers otherwise.
        // Every record expected here is worked out from the fixture's scores.
        const sides = () => Array.from(document.querySelectorAll('#matchups .side')).map((s) => ({
          name: (s.querySelector('.tname')?.textContent || '').replace(/\s+/g, ' ').trim(),
          rec: (s.querySelector('.trec')?.textContent || '').trim(),
          title: s.querySelector('.trec')?.getAttribute('title') || '',
          // The record is its own element after the name, in the name's column:
          // a card row stays three columns wide, and the name is what shortens.
          apart: !s.querySelector('.tname .trec') && s.children.length === 3 &&
            s.querySelector('.tname')?.nextElementSibling === s.querySelector('.trec'),
        }));
        const recOf = (name) => sides().find((s) => s.name.startsWith(name));

        // (1) Nothing played: 0–0 for all ten, and the name cell reads as before.
        home.render(home.buildModel(preKickoff()));
        facts.recPre = sides().map((s) => s.rec).join(' ');
        if (!sides().every((s) => s.rec === '0–0' && !s.title)) {
          problems.push(`record: before week 1 the cards read "${facts.recPre}", expected ten of 0–0`);
        }
        if (!sides().every((s) => s.apart)) problems.push('record: the record is not its own element beside the name');
        if (recOf('Cobras')?.name !== 'Cobras (you)') {
          problems.push(`record: your own name cell reads "${recOf('Cobras')?.name}", expected "Cobras (you)"`);
        }

        // (2) Week 1 final: in each pair the later squad out-scored the earlier
        // (every fixture squad scores 0.6 more than the one before it).
        const won = new Set(['Badgers', 'Dingoes', 'Falcons', 'Herons', 'Jackals']);
        home.render(home.buildModel(finishedWeek()));
        facts.recFinal = sides().map((s) => `${s.name.split(' ')[0]} ${s.rec}`).join(', ');
        const wrongFinal = sides().filter((s) => s.rec !== (won.has(s.name.split(' ')[0]) ? '1–0' : '0–1') || s.title);
        if (sides().length !== 10 || wrongFinal.length) {
          problems.push(`record: after week 1 the cards read "${facts.recFinal}"`);
        }

        // (3) Week 2 being played, the Cobras at a 20% chance against the
        // Dingoes: 0–1 reads 0.2–1.8 and 1–0 reads 1.8–0.2, with the basis on
        // the record; the eight squads not in play stay whole.
        const live = finishedWeek();
        const wk2 = preKickoff().schedule.byWeek.get(1).map((g) => ({ ...g, week: 2 }));
        live.schedule.byWeek.set(2, wk2);
        live.schedule.games = [...live.schedule.byWeek.values()].flat();
        home.render(home.buildModel({
          ...live, week: 2, rosters: { week: 2, teams: preKickoff().rosters.teams },
          chances: new Map([[3, 0.2], [4, 0.8]]),
        }));
        facts.recLive = sides().map((s) => `${s.name.split(' ')[0]} ${s.rec}`).join(', ');
        if (recOf('Cobras')?.rec !== '0.2–1.8' || recOf('Dingoes')?.rec !== '1.8–0.2') {
          problems.push(`record: in play the pair reads ${recOf('Cobras')?.rec} and ${recOf('Dingoes')?.rec}, expected 0.2–1.8 and 1.8–0.2`);
        }
        // The basis of the decimal is on the record's card now, not a title.
        {
          const el = Array.from(document.querySelectorAll('#matchups .side'))
            .find((x) => /^Cobras/.test(x.querySelector('.tname')?.textContent || ''))?.querySelector('.trec');
          const basis = el ? cardText(el, 'statCard') : '';
          if (!/0–1 so far; 20% to win/.test(basis || '')) {
            problems.push(`record: the decimal does not state its basis: "${basis}"`);
          }
        }
        const others = sides().filter((s) => !/^(Cobras|Dingoes)/.test(s.name));
        if (others.length !== 8 || others.some((s) => !/^[01]–[01]$/.test(s.rec) || s.title)) {
          problems.push(`record: squads not in play are not whole numbers: "${facts.recLive}"`);
        }
      }
    }

    if (page === 'debug.html') {
      facts.probeButtons = document.querySelectorAll('.probe-btn').length;
      facts.allDisabled = Array.from(document.querySelectorAll('.probe-btn')).every((b) => b.disabled);
      facts.season = $('season')?.value;
      if (facts.probeButtons !== 5) problems.push(`debug: ${facts.probeButtons} probe buttons, expected 5`);
      if (!facts.allDisabled) problems.push('debug: probes enabled before any league check');
      if (!/^20\d\d$/.test(String(facts.season))) problems.push(`debug: season prefilled as "${facts.season}"`);
    }

    if (process.env.DUMP) console.error($(process.env.DUMP)?.innerHTML || '(no such element)');

    console.log(JSON.stringify({ page, ok: problems.length === 0, problems, facts }));
    process.exit(problems.length ? 1 : 0);
  } catch (err) {
    console.log(JSON.stringify({ page, ok: false, problems: [String(err?.stack || err)] }));
    process.exit(1);
  }
}

// ----------------------------------------------------------------- parent mode

const self = fileURLToPath(import.meta.url);
let failed = 0;
for (const page of PAGES) {
  const res = spawnSync(process.execPath, [self, page], { encoding: 'utf8' });
  const line = (res.stdout || '').trim().split('\n').filter(Boolean).pop();
  let parsed = null;
  try { parsed = JSON.parse(line); } catch { /* fall through */ }

  if (!parsed) {
    console.log(`FAIL ${page}\n  stdout=${res.stdout}\n  stderr=${(res.stderr || '').slice(0, 1500)}`);
    failed++;
    continue;
  }
  console.log(`${parsed.ok ? 'PASS' : 'FAIL'} ${page}`);
  console.log(`  ${JSON.stringify(parsed.facts)}`);
  for (const p of parsed.problems || []) { console.log(`  - ${p.slice(0, 900)}`); }
  if (!parsed.ok) failed++;
}

// The source buttons, one child per order of events: whatever the badge says is
// on screen, exactly that button is lit.
const cardsOf = {};      // run -> playerId -> his card, for the runs that open them
let valueSeen = '';
for (const [name, run] of Object.entries(TOGGLE_RUNS)) {
  const env = { ...process.env };
  for (const k of ['CAP_EARLY', 'CAP_DECIDED', 'CAP_CLOUD', 'HOME_SCHED_DELAY', 'HOME_SCHED_FAIL', 'FF_VALUE']) delete env[k];
  const res = spawnSync(process.execPath, ['--import', REGISTER, self, 'toggle', name], {
    encoding: 'utf8', timeout: 60000, env: { ...env, ...(run.env || {}) },
  });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  const problems = [];
  let got = null;
  if (!line) problems.push(`no result: ${(res.stderr || res.stdout || '').slice(0, 900)}`);
  else {
    got = JSON.parse(line.slice(2));
    const check = (at, want) => {
      const lit = want === 'Live' ? 'live' : 'demo';
      if (!at || at.badge !== want) problems.push(`the page shows "${at && at.badge}", expected ${want}`);
      else if (JSON.stringify(at.lit) !== JSON.stringify([lit])) {
        problems.push(`the page shows ${want} with ${JSON.stringify(at.lit)} lit, expected ["${lit}"]`);
      }
    };
    check(got.first, run.want);
    if (run.click) check(got.then, 'Live');
    if (got.errors.length) problems.push(`error: ${got.errors[0]}`);
    if (run.cards) {
      cardsOf[name] = got.cards || {};
      const ids = Object.keys(cardsOf[name]);
      if (ids.length < 4) problems.push(`cards: only ${ids.length} player card(s) opened on Home`);
      if (name === 'reload') {
        // No lines, nobody with a Value: the card as it always was.
        const led = ids.filter((id) => cardsOf[name][id].values || /Value/.test(cardsOf[name][id].card));
        if (led.length) problems.push(`cards: with no Value known, ${led.length} card(s) say Value — ${JSON.stringify(cardsOf[name][led[0]])}`);
      }
      if (name === 'value') {
        const plain = cardsOf.reload || {};
        const withOne = ids.filter((id) => valueOfId(Number(id)) !== null);
        const without = ids.filter((id) => valueOfId(Number(id)) === null);
        if (!withOne.length || !without.length) problems.push(`cards: need a man with a Value and one without on screen (${withOne.length} / ${without.length})`);
        if (JSON.stringify(ids) !== JSON.stringify(Object.keys(plain))) problems.push('cards: the two runs opened different men');
        for (const id of withOne) {
          const c = cardsOf[name][id];
          const was = plain[id] || {};
          const lead = `Value ${valueOfId(Number(id)).toFixed(1)}`;
          const want = was.glance ? `${lead} · ${was.glance}` : lead;
          if (c.lead !== 'tc-value' || c.values !== 1) problems.push(`cards: ${c.ident} — Value is not first on the line (first is "${c.lead}", ${c.values} of them)`);
          if (c.glance !== want) problems.push(`cards: ${c.ident} — the line reads "${c.glance}", expected "${want}"`);
          if (c.card.replace(`${lead} · `, '').replace(lead, '') !== was.card) problems.push(`cards: ${c.ident} — more than the Value changed on his card`);
        }
        for (const id of without) {
          if (JSON.stringify(cardsOf[name][id]) !== JSON.stringify(plain[id])) {
            problems.push(`cards: ${cardsOf[name][id].ident} has no Value, yet his card changed — ${JSON.stringify(cardsOf[name][id])}`);
          }
        }
        if (got.cards) valueSeen = `${withOne.length} men with a Value, ${without.length} with none`;
      }
    }
  }
  console.log(`${problems.length ? 'FAIL' : 'PASS'} source buttons: ${name}`);
  if (got) console.log(`  ${JSON.stringify({ first: got.first, then: got.then })}`);
  if (name === 'value' && valueSeen) console.log(`  player cards: ${valueSeen}`);
  for (const p of problems) console.log(`  - ${p.slice(0, 900)}`);
  if (problems.length) failed++;
}
console.log(failed
  ? `\n${failed} page(s) failed`
  : `\nAll ${PAGES.length} pages OK, the source buttons in ${Object.keys(TOGGLE_RUNS).length} orders`);
process.exit(failed ? 1 : 0);
