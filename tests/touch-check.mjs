// THE HOVER CARD ON A SCREEN WITH NO HOVER.
//
//   node touch-check.mjs
//
// The analysis grids are the only place on the site where every cell is a bare
// number and the player's NAME exists nowhere on the page — it is in the hover
// card and nowhere else. A phone has no hover, so before this the card could
// not be reached at all there and a tap on a cell simply left the page by its
// link. `js/analysis-page.js` now opens the same card as a SHEET on a coarse
// pointer, and this suite is what keeps the two modes honest with each other.
//
// Why it is its own suite rather than a scenario inside an-test.mjs: every
// assertion here turns on ONE global (`window.matchMedia` answering
// `(hover: none)`), an-test.mjs sets that global to "no" for all eight of its
// scenarios, and a suite whose whole subject is a flag should not be smuggled
// in behind a flag somebody else owns. It boots the same real analysis.html
// with the same real module.
//
// What it asserts, and why each one is here rather than assumed:
//
//   touch   the tap opens a sheet instead of following the link, the sheet is
//           about the man whose cell was tapped, its link is the SAME href the
//           cell's own <a> carries (a second way of naming a player is exactly
//           how the click-through's two halves drift apart), and the tap does
//           NOT also drill into the team — the row underneath is clickable too.
//   mouse   the same click with a mouse is left completely alone, so the
//           desktop click-through link-check.mjs follows is unchanged.
//   no-id   a man ESPN gave no playerId for has no <a> in his cell at all, and
//           his card must still open. The card has never depended on the link
//           and must not start to; here it says so instead of offering one.
//   part    a season that is only half played, on a phone-sized window: the
//           Act row, and the run wrapping rather than scrolling. See below.
//           It also carries THE WEEKS HE STARTS and the line under what has
//           already happened (2026-09-19), driven through a hand-built run
//           rather than through the page — see the long note above
//           `checkStartsCard`. That block belongs to this scenario because both
//           of its claims are about a WRAPPED chart, and with no window to
//           measure the run never wraps.
//
// Each scenario gets its own child process: a module initialises once per
// process and analysis-page.js self-boots on import, so two of these in one
// process would share a DOM and a Map of tips.
//
// ---------------------------------------------------------------------------
// THE CHART IS THREE ROWS NOW, AND IT DOES NOT SCROLL.
//
// Tim asked for both, in these words: "add another row below proj that is act.
// If it's week 5, all columns before week 5 should have a filled in act.
// anything after leave blank", and "For the preview, remove scrolling on the
// box, just show the whole thing, no matter how long it gets."
//
// So there are three claims here that were not here before, and each is the
// kind that looks fine while being wrong:
//
//   1. THE ROWS LINE UP COLUMN FOR COLUMN. This is the entire reason the chart
//      is a table rather than a string — a native `title` renders in the OS UI
//      font and cannot be padded into columns — and a third row makes it
//      easier to get wrong, not harder. Asserted per line of the run and again
//      across the whole run.
//   2. A WEEK WITH NO RESULT IS BLANK, AND A PLAYED ONE IS NOT. The demo season
//      is 100% played, so it cannot show this at all; the `part` scenario
//      doctors it so weeks 6–13 carry no actual. Note that the demo SCHEDULE
//      still says every week was played — which is the point: the rule reads
//      the data, not the calendar, and this fixture is the only thing that can
//      tell the two apart.
//   3. NOTHING INSIDE THE CARD SCROLLS. `.tc-scroll` and its `overflow-x: auto`
//      are gone and the sheet's `max-height` with them; the run wraps onto more
//      lines instead. A scrollbar quietly reintroduced anywhere in the card is
//      the regression this suite is here to catch, so the CSS is read as text
//      and every rule that touches the card is checked for one.

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { register } from 'node:module';
import path from 'node:path';

import { REPO, moduleUrl } from './repo.mjs';
import { emit } from './emit.mjs';

// ------------------------------------------------- a demo league with no ids
//
// Built here as data: URLs and registered from inside the child, the same trick
// an-test.mjs uses for the same reason: js/demo-rosters.js is not this suite's
// file to change, and every player in it has an id. This blanks one man on
// every team — the first starter, so he lands in a lineup column of both grids
// — and leaves everything else exactly as it was.

const DEMO_URL = moduleUrl('js/demo-rosters.js');
const dataUrl = (src) => `data:text/javascript;base64,${Buffer.from(src, 'utf8').toString('base64')}`;

const NO_ID_DEMO = dataUrl(`
  import * as real from ${JSON.stringify(DEMO_URL)};
  export * from ${JSON.stringify(DEMO_URL)};

  export function generateDemoWeekRosters(week) {
    const got = real.generateDemoWeekRosters(week);
    const teams = got.teams.map((t) => {
      const blanked = new Set([t.starters[0] && t.starters[0].playerId]);
      const players = t.players.map((p) =>
        (blanked.has(p.playerId) ? { ...p, playerId: null } : p));
      return {
        ...t,
        players,
        starters: players.filter((p) => p.started),
        bench: players.filter((p) => !p.started),
      };
    });
    return { ...got, teams };
  }
`);

// ------------------------------------------ a season that is only half played
//
// THE DEMO SEASON IS OVER BY DEFINITION — js/demo-rosters.js hardcodes
// `played: true` on every game — so on demo data every column of the Act row
// has a number in it and the half of the rule Tim actually stated ("anything
// after leave blank") is never exercised at all. This blanks the actual for
// weeks 6–13 and leaves everything else, INCLUDING the schedule, exactly as it
// was: the schedule still claims all thirteen weeks were played, so a card that
// filled the Act row from the calendar rather than from the data would fill in
// all thirteen and fail here. That is the only way to tell the two rules apart.
//
// Week 1 also gets ONE man scoring an honest nothing. A zero in a played week
// is a real result and the single worst thing this row could do is draw it as
// one of the four ways of having no number.

const PLAYED_THROUGH = 5;

const PART_DEMO = dataUrl(`
  import * as real from ${JSON.stringify(DEMO_URL)};
  export * from ${JSON.stringify(DEMO_URL)};

  export function generateDemoWeekRosters(week) {
    const got = real.generateDemoWeekRosters(week);
    const teams = got.teams.map((t) => {
      const zeroed = t.starters[0] && t.starters[0].playerId;
      const players = t.players.map((p) => {
        if (week > ${PLAYED_THROUGH}) return { ...p, actual: null };
        if (week === 1 && p.playerId === zeroed) return { ...p, actual: 0 };
        return p;
      });
      return {
        ...t,
        players,
        starters: players.filter((p) => p.started),
        bench: players.filter((p) => !p.started),
      };
    });
    return { ...got, teams };
  }
`);

/** Swap js/demo-rosters.js for a doctored copy, from inside the child. */
const loaderFor = (mod) => dataUrl(`
  export async function resolve(spec, ctx, next) {
    if (spec.startsWith('.') && /\\/demo-rosters\\.js$/.test(spec)) {
      return next(${JSON.stringify(mod)}, ctx);
    }
    return next(spec, ctx);
  }
`);

const SCENARIOS = {
  touch: { label: '(a) a coarse pointer: a tap opens the card as a sheet', coarse: true },
  mouse: { label: '(b) a mouse: the click-through is untouched', coarse: false },
  'no-id': {
    label: '(c) a man ESPN gave no id: a card, and no link to offer',
    coarse: true, demo: NO_ID_DEMO, noId: true,
  },
  // A phone-shaped window as well as a phone-shaped pointer. 390px is an
  // iPhone 14, and it is the width at which a 13-week run laid out on one line
  // is about 130px wider than the screen — which is what the scroller used to
  // be for and what the wrap now has to absorb.
  part: {
    label: '(d) half a season, on a 390px screen: the Act row, and the wrap',
    coarse: true,
    demo: PART_DEMO,
    width: 390,
  },
};

// ------------------------------------------------------------------- booting

async function boot(scenario) {
  const cfg = SCENARIOS[scenario];
  if (cfg.demo) register(loaderFor(cfg.demo));

  const html = readFileSync(path.join(REPO, 'analysis.html'), 'utf8');
  const { window, document } = parseHTML(html);

  // linkedom gives <select> a `value` that returns undefined, and the page sets
  // and reads it. Shim the SELECT prototype specifically: put it on
  // HTMLElement and it is shadowed there and breaks <input> here.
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

  // The table conveniences, taken off a REAL element's prototype rather than
  // off window.HTMLTableElement — under linkedom those are not always the same
  // object, and defining on the wrong one leaves tBodies undefined.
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
      rows.push(...kids(this, 'TR'));
      return rows;
    },
  });
  const RowProto = Object.getPrototypeOf(document.createElement('tr'));
  Object.defineProperty(RowProto, 'cells', {
    configurable: true,
    get() { return Array.from(this.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH'); },
  });

  // js/bridge.js reads window.location.origin on every ping, and linkedom has
  // no location: the throw surfaces as an unhandled rejection out of
  // connection.js and kills the child, which looks exactly like a page failure.
  if (!window.location) {
    window.location = {
      href: 'http://localhost/', origin: 'http://localhost', protocol: 'http:',
      pathname: '/analysis.html', search: '', hash: '',
    };
  }
  globalThis.location = window.location;
  if (!window.postMessage) window.postMessage = () => {};

  const store = new Map([['ff.prefs', JSON.stringify({ 'analysis.source': 'demo' })]]);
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

  // THE ONE GLOBAL THIS SUITE IS ABOUT. `coarsePointer()` asks for
  // '(hover: none)' by name, so the stub answers that query and nothing else —
  // a stub that returned `matches: true` for every query would also claim the
  // page was printing, or in high contrast, and would pass for the wrong
  // reason. It goes on `window`, not only on globalThis, because that is where
  // the page module looks.
  const matchMedia = (q) => ({
    media: String(q),
    matches: cfg.coarse && String(q).includes('hover: none'),
    addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {},
  });

  Object.assign(globalThis, {
    window, document, localStorage, fetch, matchMedia,
    HTMLElement: window.HTMLElement, CustomEvent: window.CustomEvent,
    Event: window.Event, Node: window.Node,
    getComputedStyle: () => ({ position: '', getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  });
  window.localStorage = localStorage;
  window.matchMedia = matchMedia;
  // HOW WIDE THE WINDOW IS, which is a different fact from whether there is a
  // pointer — an iPad in landscape is coarse and wide, a narrowed desktop
  // window is fine-pointered and narrow. The card asks matchMedia for the one
  // and window.innerWidth for the other, and this suite sets them separately
  // for exactly that reason. Left undefined unless a scenario says otherwise,
  // so the default stays "no layout at all", which is the case every other
  // suite boots in.
  if (cfg.width) {
    window.innerWidth = cfg.width;
    window.innerHeight = 844;
  }
  window.ResizeObserver = globalThis.ResizeObserver;
  window.requestAnimationFrame = globalThis.requestAnimationFrame;

  const errors = [];
  const origError = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };
  const rejections = [];
  process.on('unhandledRejection', (r) => rejections.push(String((r && r.stack) || r)));

  await import(pathToFileURL(path.join(REPO, 'js/analysis-page.js')).href);
  // Every page carries this as its own <script> tag. linkedom does not run
  // script tags, so the suite imports it the way a browser would load it —
  // after the page module, which is the order the markup states.
  await import(pathToFileURL(path.join(REPO, 'js/touch-titles.js')).href);
  await new Promise((r) => setTimeout(r, 600));
  console.error = origError;

  return { document, window, errors, fetchCalls, rejections, cfg };
}

// ---------------------------------------------------------------- assertions

function makeChecker() {
  const out = [];
  return {
    out,
    ok(name, pass, detail = '') { out.push({ name, pass: !!pass, detail: pass ? '' : detail }); },
    eq(name, got, want) {
      out.push({ name, pass: got === want, detail: got === want ? '' : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}` });
    },
  };
}

/**
 * Close anything already open before a fresh claim is made about what opens.
 * Both sheets dismiss on an outside tap, and a stale one left over from the
 * assertions above would make the next "it opened" pass for the wrong reason.
 */
function hideTitleish(document, window) {
  const esc = new window.Event('keydown', { bubbles: true });
  esc.key = 'Escape';
  document.dispatchEvent(esc);
}

// ------------------------------------------------------------- reading the run

/**
 * Read the chart out of an open card, one LINE at a time.
 *
 * A line is one `<table class="tc-run">`: the week numbers in its `<thead>`,
 * the projections in its `<tbody>`, the actuals in its `<tfoot>`. The run wraps
 * onto as many of them as the window needs, so anything that wants the whole
 * run has to walk the lines in order rather than assume there is one.
 *
 * The first cell of every row is its label — "Week" / "Proj" / "Act" — and is
 * dropped here, because it is not data and counting it as a column is exactly
 * how a three-row alignment check passes while being wrong.
 */
function readRun(card) {
  return [...card.querySelectorAll('.tc-chart .tc-run')].map((t) => {
    const row = (sel) => [...t.querySelectorAll(sel)];
    const drop = (cells) => cells.filter((el) => !el.classList.contains('tc-lbl'));
    const label = (sel) => {
      const first = t.querySelector(sel);
      return first ? first.textContent.trim() : '';
    };
    return {
      labels: [label('thead th'), label('tbody th'), label('tfoot th')],
      weeks: drop(row('thead th')).map((el) => el.textContent.trim()),
      projs: drop(row('tbody td')).map((el) => el.textContent.trim()),
      acts: drop(row('tfoot td')).map((el) => el.textContent.trim()),
      projKinds: drop(row('tbody td')).map((el) => el.getAttribute('class') || ''),
      actKinds: drop(row('tfoot td')).map((el) => el.getAttribute('class') || ''),
    };
  });
}

/**
 * The whole run, lines flattened back into one sequence of columns.
 *
 * A missing cell comes back as `null` rather than throwing. A row that has lost
 * a column is the exact defect the assertions below are for, and a suite that
 * crashes on it reports "boot failed" and throws away every other result in the
 * scenario — which is a worse answer than the one it was asked for.
 */
function runColumns(lines) {
  const out = [];
  for (const l of lines) {
    for (let i = 0; i < l.weeks.length; i++) {
      out.push({
        // parseInt, not Number: a playoff week's header reads "14PO (playoffs)".
        week: parseInt(l.weeks[i], 10),
        proj: l.projs[i] ?? null, projKind: l.projKinds[i] ?? '',
        act: l.acts[i] ?? null, actKind: l.actKinds[i] ?? '',
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// THE WORDS BENEATH THE CHART, WHICH ARE GONE FROM SIGHT AND NOT FROM THE PAGE
//
// Tim, 2026-09-20: "Also in the preview, I want all the words beneath the chart
// to dissapear-they're not needed." Four blocks went: the blank-Act note, the
// PO note, `run.notes` (what bold means, where the heavy line falls, the colour
// key) and `run.legend` (the glossary of marks). They were 164 of the hover
// card's 314 pixels at 1500px and 253 of the sheet's 562 at 390px.
//
// THEY WERE HIDDEN, NOT DELETED — one `sr-only` wrapper, `.tc-key` — because a
// screen-reader user and a reader who cannot separate red from green were the
// two people the key was actually for, and `title` is not available inside this
// card (the browser would draw a second tooltip over it). So every assertion
// below is about VISIBILITY and not about presence, and the two halves have to
// be asserted separately or each passes for the other's reason:
//
//   `card.textContent` STILL CONTAINS EVERY ONE OF THESE SENTENCES. Any
//   assertion written against textContent — and two in this file were, plus
//   several in an-test.mjs and tr-test.mjs — therefore passes whether the words
//   are drawn or hidden, and proves nothing about what Tim sees. That is why
//   `visibleText()` exists.

/**
 * The card's text with every `sr-only` subtree removed: what a sighted reader
 * actually reads off the card.
 *
 * Walked rather than cloned-and-stripped, because a clone under linkedom is one
 * more thing to be subtly wrong about and this is six lines.
 */
function visibleText(el) {
  let out = '';
  for (const node of el.childNodes || []) {
    if (node.nodeType === 3) { out += node.textContent; continue; }
    if (node.nodeType !== 1) continue;
    if (node.classList && node.classList.contains('sr-only')) continue;
    out += ` ${visibleText(node)}`;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** The other half: what only a screen reader gets. */
function srText(el) {
  return [...el.querySelectorAll('.sr-only')]
    .map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
}

// Every block that used to sit under the chart, named so a failure says WHICH
// one came back rather than "some prose is visible".
const CARD_PROSE = [
  ['the blank-Act note', /Act is what they actually scored/],
  ['the PO note', /PO = the playoffs/],
  ['what bold means', /Bold, underlined week numbers/],
  ['where the heavy line falls', /heavy line before week/],
  ['the colour key', /Colour on the Proj row/],
  ['the glossary of marks', /Bye = the 0\.00 ESPN returns|off = they were not on this roster|= ESPN carried no number for them|that week has not been read from ESPN yet/],
];

/**
 * The card shows the chart and, in a sheet, the actions — and below the chart,
 * nothing else a reader can see.
 *
 * Three claims, because each can break without the others:
 *
 *   1. NOT ONE of the removed blocks is in the visible text. Unconditional: a
 *      card that never had a given block passes it trivially and a card that
 *      grew one back fails it by name.
 *   2. Every `.tc-note` / `.tc-legend` element still in the markup is INSIDE
 *      the `sr-only` wrapper. This is the one that catches the likely mistake —
 *      a fifth block added later, correctly classed and rendered outside the
 *      wrapper, which claim 1 would only catch if somebody also added its words
 *      to the list above.
 *   3. The card's own children, after the chart, are the `sr-only` key and (in
 *      a sheet) the actions, and nothing else. A removed block that left an
 *      empty `<div>` behind would still be a hole in the card with a margin on
 *      it, and neither of the first two claims can see one.
 */
// THE ONE THING THAT MAY FOLLOW THE CHART IN A HOVER CARD'S MARKUP: the "Player
// lab" link (2026-12-01). It is last in the markup so the card still opens with
// the man's name, and it is drawn in the card's TOP corner, out of the flow, so
// it puts nothing under the chart. That is a claim about the stylesheet, so it
// is read off the stylesheet: the link is let through only while css/app.css
// pins `.tc-lab-float` absolutely to the top. Take that rule away (or pin it to
// the bottom) and the link is a block under the chart again, and this fails.
const LAB_FLOAT = 'tc-lab tc-lab-float';
function labFloatIsOutOfFlow() {
  const css = readFileSync(path.join(REPO, 'css/app.css'), 'utf8');
  const m = /\.tipcard \.tc-lab-float\s*\{([^}]*)\}/.exec(css);
  return Boolean(m && /position\s*:\s*absolute/.test(m[1]) &&
    /(^|[;\s])top\s*:/.test(m[1]) && !/bottom\s*:/.test(m[1]));
}
/** A hover card's child that takes no room in the flow: the pinned lab link. */
const isPinnedLab = (el) => (el.getAttribute('class') || '') === LAB_FLOAT && labFloatIsOutOfFlow();

function checkWordsAreGone(c, card, where, { sheet }) {
  const vis = visibleText(card);
  for (const [name, re] of CARD_PROSE) {
    c.ok(`${where}: ${name} is not drawn where a reader can see it`,
      !re.test(vis), `visible text reads "${vis.slice(0, 220)}"`);
  }

  const blocks = [...card.querySelectorAll('.tc-note, .tc-legend')];
  c.ok(`${where}: every explanation left in the markup is inside the sr-only key`,
    blocks.every((el) => !!el.closest('.tc-key.sr-only')),
    blocks.filter((el) => !el.closest('.tc-key.sr-only'))
      .map((el) => el.textContent.slice(0, 60)).join(' | ') || 'none');

  const afterEls = [...card.children]
    .slice([...card.children].findIndex((el) => el.classList.contains('tc-chart')) + 1);
  // In a hover card the pinned Player lab link (see `isPinnedLab`) is not below
  // the chart: one of them, last, is let through. In a sheet it is never drawn.
  const pinned = sheet ? [] : afterEls.filter(isPinnedLab);
  const after = afterEls.filter((el) => !pinned.includes(el))
    .map((el) => el.getAttribute('class') || '(unclassed)');
  const want = sheet ? ['tc-key sr-only', 'tc-actions'] : ['tc-key sr-only'];
  c.ok(`${where}: below the chart there is the sr-only key${sheet ? ' and the actions' : ''}, and nothing else`,
    JSON.stringify(after) === JSON.stringify(want) && pinned.length <= 1 &&
      (!pinned.length || pinned[0] === afterEls[afterEls.length - 1]),
    `below the chart: ${JSON.stringify(afterEls.map((el) => el.getAttribute('class') || '(unclassed)'))}` +
      `; css/app.css pins the lab link to the top: ${labFloatIsOutOfFlow()}`);
}

// The four ways of having NO number, each of which means something specific in
// the Proj row. None of them may ever appear in the Act row: a week with no
// result is blank there, and a zero is a real zero.
const NO_NUMBER_MARKS = ['Bye', '—', 'off'];

/**
 * No element inside the card may scroll, and the only honest way to check that
 * without a layout engine is to read the page's own CSS.
 *
 * Every rule whose selector mentions the card is inspected for an
 * `overflow: auto|scroll` in any axis. This is the assertion that would have
 * caught the scroller being quietly put back — which is a tempting fix for any
 * later "the card is too wide" report, and is precisely what Tim asked to have
 * removed.
 */
function cssScrollers(html) {
  const style = html.slice(html.indexOf('<style'), html.lastIndexOf('</style>'));
  const bad = [];
  for (const block of style.split('}')) {
    const at = block.lastIndexOf('{');
    if (at < 0) continue;
    const selector = block.slice(0, at).split('\n').pop().trim();
    const body = block.slice(at + 1);
    if (!/\.tipcard|\.tc-/.test(selector)) continue;
    if (/overflow(-x|-y)?\s*:\s*(auto|scroll)/.test(body)) bad.push(selector);
  }
  return bad;
}

// ---------------------------------------------------------------------------
// THE WEEKS HE STARTS, AND THE LINE UNDER WHAT HAS ALREADY HAPPENED
//
// Tim, 2026-09-19: "bold all the week #s that that player is currently
// projected to start for you (and stop bolding the current week, however put a
// line after the last week and current week to seperate what's already
// happened)". The Trade page computes who starts; the card draws it.
//
// This is the RENDERED half — test-heat.mjs holds the data half. It is here
// because it needs a real DOM and a real stylesheet, and because the two things
// most likely to go wrong are about layout rather than arithmetic: the divider
// has to survive the WRAP (the run breaks onto balanced lines, so a border on
// the wrong edge of the wrong column is simply invisible), and bold must not
// push a column past the width `perLine` computed from a constant, because the
// card has had no scroller since Tim asked for it gone.
//
// It drives js/player-card.js directly rather than through a page, and that is
// deliberate rather than lazy: NO PAGE IN THIS REPO PASSES `starts` YET — the
// Trade page is the first caller and this suite boots analysis.html — so a
// test that waited for a page to pass it would assert nothing at all today and
// would be the kind of "documented but not existing" coverage tests/README.md
// warns about. The module instance is the same one analysis-page.js already
// imported (same URL, one instance per process), so `wireTips` here is the
// wiring the page uses, not a copy of it.

/**
 * Register a hand-built run, hang it on a cell of its own, and open it.
 *
 * Returns the card element, drawn as a SHEET — which is this suite's whole
 * subject, and also the mode where the wrap actually bites, since a sheet is
 * the width of the phone.
 */
async function openHandRun(document, window, opts) {
  const card = await import(pathToFileURL(path.join(REPO, 'js/player-card.js')).href);
  card.hideTip();
  const host = document.createElement('div');
  document.body.appendChild(host);
  card.wireTips(host);
  const cell = document.createElement('span');
  const key = card.registerRun({
    ident: 'Hand Fixture · WR · TST',
    href: 'waivers.html?player=999',
    run: card.weekRun(opts),
  }, 'hand');
  cell.setAttribute(card.TIP_ATTR, key);
  host.appendChild(cell);
  // A tap, not a hover: the sheet is the mode this suite is about, and it is
  // the one whose width the wrap has to fit.
  const ev = new window.Event('click', { bubbles: true, cancelable: true });
  Object.assign(ev, { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false });
  cell.dispatchEvent(ev);
  return document.getElementById('tipCard');
}

/** Every week column of an open card, in order, across however many lines it took. */
function handColumns(card) {
  const out = [];
  for (const t of card.querySelectorAll('.tc-chart .tc-run')) {
    const ths = [...t.querySelectorAll('thead th')].filter((el) => !el.classList.contains('tc-lbl'));
    const tds = [...t.querySelectorAll('tbody td')];
    const tfs = [...t.querySelectorAll('tfoot td')];
    ths.forEach((th, i) => out.push({
      week: parseInt(th.textContent, 10),
      th, proj: tds[i] || null, act: tfs[i] || null,
      cls: (c) => (c ? (c.getAttribute('class') || '') : ''),
    }));
  }
  return out;
}

async function checkStartsCard(c, document, window) {
  // Weeks 1–16 so the run WRAPS on the 390px screen this scenario sets, with
  // the split inside one line and the playoff line inside another. Weeks 1–5
  // have been played; he starts in 2, 4, 7, 9, 12 and 15 by the caller's
  // reckoning, is benched in the rest, and week 8 is unknown.
  const weeks = Array.from({ length: 16 }, (_, i) => i + 1);
  const starts = weeks.map((w) => ([2, 4, 7, 9, 12, 15].includes(w) ? true : (w === 8 ? null : false)));
  const projections = weeks.map((w) => 8 + ((w * 7) % 13));
  const card = await openHandRun(document, window, {
    heading: 'Sample projections for weeks 1–16',
    weeks,
    projections,
    actuals: weeks.map((w) => (w <= 5 ? 11 + w : null)),
    currentWeek: 5,
    splitAfter: 5,
    starts,
    startsNote: 'weeks he would make your best lineup after this trade',
    playoffWeeks: [14, 15, 16],
  });
  c.ok('the hand-built run opened a card', !!card && !card.hidden, 'no card');
  if (!card || card.hidden) return;

  const cols = handColumns(card);
  c.eq('it draws all sixteen weeks', cols.length, 16);
  c.ok('ON A PHONE IT STILL WRAPS RATHER THAN SCROLLING',
    card.querySelectorAll('.tc-chart .tc-run').length > 1,
    `${card.querySelectorAll('.tc-chart .tc-run').length} line(s)`);
  c.ok('and every line still has a projection and an actual under every week',
    [...card.querySelectorAll('.tc-chart .tc-run')].every((t) =>
      [...t.querySelectorAll('thead th')].length === [...t.querySelectorAll('tbody td')].length + 1 &&
      [...t.querySelectorAll('tbody td')].length === [...t.querySelectorAll('tfoot td')].length),
    'a row lost a column');

  // --- bold, and only where it is allowed --------------------------------
  const bold = cols.filter((k) => /\bwk-start\b/.test(k.cls(k.th))).map((k) => k.week);
  c.ok('BOLD IS ON THE FUTURE WEEKS HE STARTS AND NOWHERE ELSE',
    JSON.stringify(bold) === JSON.stringify([7, 9, 12, 15]),
    `bold on ${JSON.stringify(bold)} — weeks 2 and 4 are starts already played`);
  c.ok('and it is on the WEEK NUMBER, never on the projection under it',
    !cols.some((k) => /\bwk-start\b/.test(k.cls(k.proj)) || /\bwk-start\b/.test(k.cls(k.act))),
    'wk-start leaked onto another row');
  c.ok('a screen reader is told which future weeks they start',
    cols.filter((k) => /they start/.test(k.th.textContent)).map((k) => k.week).join() === '7,9,12,15',
    cols.filter((k) => /they start/.test(k.th.textContent)).map((k) => k.week).join());
  c.ok('AND WHICH ONES HE DOES NOT — a starting week has to be tellable from a benched one',
    cols.filter((k) => /not in your lineup/.test(k.th.textContent)).map((k) => k.week).join() ===
      '6,10,11,13,14,16',
    cols.filter((k) => /not in your lineup/.test(k.th.textContent)).map((k) => k.week).join());
  c.ok('while a week already played is spoken of neither way — its lineup is history, not a forecast',
    cols.filter((k) => k.week <= 5)
      .every((k) => !/they start|not in your lineup/.test(k.th.textContent)),
    cols.filter((k) => k.week <= 5).map((k) => k.th.textContent).join(' | '));
  c.ok('and the week the caller could not answer for is spoken of neither way either',
    !/they start|not in your lineup/.test(cols[7].th.textContent), cols[7].th.textContent);

  // --- the divider, which has to survive the wrap ------------------------
  // Read defensively: a divider that reached one row and not the others is
  // exactly what this asserts, and a suite that THREW on it would report "boot
  // failed" and throw away every other result in the scenario.
  const lined = [...card.querySelectorAll('.tc-run th.split-start, .tc-run td.split-start')];
  const linedHead = lined.find((el) => el.tagName === 'TH');
  c.ok('THE DIVIDER IS ON WEEK 6 — THE FIRST WEEK AFTER THE SPLIT — IN ALL THREE ROWS AND NOWHERE ELSE',
    lined.length === 3 && lined.filter((el) => el.tagName === 'TH').length === 1 &&
    !!linedHead && parseInt(linedHead.textContent, 10) === 6,
    lined.map((el) => `${el.tagName}:${el.textContent.trim()}`).join(' ') || 'no split-start anywhere');
  c.ok('drawn as a LEFT border, which is the only edge that survives a wrapped line',
    /border-left/.test(readFileSync(path.join(REPO, 'css/app.css'), 'utf8')
      .split('\n').find((l) => /\.tc-run td\.split-start/.test(l)) || ''),
    'no left border on .tc-run td.split-start in css/app.css');
  // THE WORDS ARE STILL SAID — to a screen reader. Read off `srText` rather
  // than `textContent` on purpose: textContent cannot tell a drawn sentence
  // from a hidden one, so a version of this assertion written against it would
  // have gone on passing through the whole of Tim's 2026-09-20 change and
  // proved nothing either way.
  c.ok('the card still names the split week in words, so the line is never the only cue',
    /heavy line before week 6/.test(srText(card)), srText(card).slice(0, 400));
  c.ok('and still says what bold means, in the caller’s own sentence',
    /Bold, underlined week numbers are weeks he would make your best lineup after this trade/
      .test(srText(card)),
    srText(card).slice(0, 400));

  // --- AND NONE OF IT IS DRAWN (Tim, 2026-09-20) --------------------------
  //
  // This run is the worst case on purpose: it has all four blocks at once — a
  // blank Act row, playoff weeks, bold with a `startsNote`, a heavy line and a
  // scale — so every sentence that could be under a chart is under this one.
  checkWordsAreGone(c, card, 'the hand-built sheet', { sheet: true });
  c.ok('the sr-only key carries all four kinds of meaning, not merely some of them',
    [/Act is what they actually scored/, /PO = the playoffs/, /Bold, underlined week numbers/,
      /heavy line before week/, /Colour on the Proj row/]
      .every((re) => re.test(srText(card))),
    srText(card).slice(0, 400));
  c.ok('and the thresholds in points are in it, which is what makes a colour checkable at all',
    /pts or better/.test(srText(card)) && /pts or worse/.test(srText(card)),
    srText(card).slice(-300));
  // THE CONTROLS ARE NOT PROSE AND DID NOT GO. On a phone the tap that opened
  // this sheet is the tap that would have followed the link, so a sheet without
  // these is a trap and breaks HANDOFF's "nothing reachable only by hovering".
  c.ok('the sheet still offers the link the tap preempted',
    !!card.querySelector('.tc-actions a.tc-open[href]'),
    card.querySelector('.tc-actions') ? card.querySelector('.tc-actions').innerHTML.slice(0, 160) : 'no .tc-actions');
  c.ok('and still offers a Close button', !!card.querySelector('.tc-actions .tc-close'),
    'no Close in the sheet');

  // --- and it composes with the playoff line ------------------------------
  const po = [...card.querySelectorAll('.tc-run th.po-start')];
  c.eq('the playoff line is still drawn, on its own column', po.length, 1);
  c.eq('which is week 14, not the split', parseInt(po[0].textContent, 10), 14);

  // The two on ONE column: a column can be both, and both rules set one
  // border-left to one value, so it draws once rather than twice.
  const together = await openHandRun(document, window, {
    heading: 'Sample projections for weeks 1–16',
    weeks, projections, actuals: [], currentWeek: 5, splitAfter: 13,
    starts, playoffWeeks: [14, 15, 16],
  });
  const dual = [...together.querySelectorAll('.tc-run th')]
    .filter((el) => el.classList.contains('split-start') && el.classList.contains('po-start'));
  c.eq('A COLUMN CAN BE BOTH THE SPLIT AND THE PLAYOFF START, and carries both marks', dual.length, 1);
  c.eq('and it is week 14', dual[0] ? parseInt(dual[0].textContent, 10) : null, 14);
  c.eq('with still only one split column in the run',
    together.querySelectorAll('.tc-run th.split-start').length, 1);
  c.ok('and the PO tag still on it, which is what tells the two lines apart',
    !!dual[0] && /PO/.test(dual[0].textContent), dual[0] && dual[0].textContent);
  c.eq('CSS gives that column ONE border rather than two, because both rules set the same one',
    (readFileSync(path.join(REPO, 'css/app.css'), 'utf8')
      .match(/\.tc-run (th|td)\.(split-start|po-start)[^{]*\{\s*border-left: 2px solid var\(--dim\);/g) || [])
      .length >= 1,
    true);

  // --- the trade deadline line (Tim, 2026-10-22; Trade page cards only) ---
  // "put the red line between weeks 12 and 13": `deadlineWeek: 13` puts it on
  // week 13's column in all three rows, wherever the wrap falls.
  const dlCard = await openHandRun(document, window, {
    heading: 'Sample projections for weeks 1–16',
    weeks, projections, actuals: [], currentWeek: 5, splitAfter: 5,
    starts, playoffWeeks: [14, 15, 16], deadlineWeek: 13,
  });
  const dlEls = [...dlCard.querySelectorAll('.tc-run .dl-start')];
  const dlHead = dlEls.find((el) => el.tagName === 'TH');
  c.ok('THE DEADLINE LINE IS ON WEEK 13 IN ALL THREE ROWS AND NOWHERE ELSE',
    dlEls.length === 3 && dlEls.filter((el) => el.tagName === 'TH').length === 1 &&
    !!dlHead && parseInt(dlHead.textContent, 10) === 13,
    dlEls.map((el) => `${el.tagName}:${el.textContent.trim()}`).join(' ') || 'no dl-start anywhere');
  c.ok('and a screen reader hears "trade deadline before week 13"',
    !!dlHead && /\(trade deadline before week 13\)/.test(srText(dlHead)) &&
      /red line before week 13 is the trade deadline/.test(srText(dlCard)),
    dlHead ? srText(dlHead) : 'no head');
  c.ok('drawn red, as an inset left edge that leaves the grey lines alone',
    /\.tc-run th\.dl-start, \.tc-run td\.dl-start \{ box-shadow: inset 2px 0 0 var\(--err\); \}/
      .test(readFileSync(path.join(REPO, 'css/app.css'), 'utf8')),
    'no dl-start rule in css/app.css');
  const dlPo = await openHandRun(document, window, {
    heading: 'Sample projections for weeks 1–16',
    weeks, projections, actuals: [], currentWeek: 5, splitAfter: 5,
    starts, playoffWeeks: [14, 15, 16], deadlineWeek: 14,
  });
  const dlPoHead = [...dlPo.querySelectorAll('.tc-run th.dl-start')];
  c.ok('ON THE PLAYOFF COLUMN IT CARRIES BOTH MARKS (grey border + red edge) and the PO tag',
    dlPoHead.length === 1 && dlPoHead[0].classList.contains('po-start') && /PO/.test(dlPoHead[0].textContent),
    dlPoHead.map((el) => el.className).join('|'));
  const noDlCard = await openHandRun(document, window, {
    heading: 'Sample projections for weeks 1–16',
    weeks, projections, actuals: [], currentWeek: 5, splitAfter: 13,
    starts, playoffWeeks: [14, 15, 16],
  });
  const noDl = [...noDlCard.querySelectorAll('.dl-start')];
  c.eq('a run passed no deadlineWeek (every page but Trade) draws no deadline line', noDl.length, 0);

  // --- the scale on the Proj row -----------------------------------------
  const heated = handColumns(together).filter((k) => /\bheat\b/.test(k.cls(k.proj)));
  c.ok('THE PROJ ROW CARRIES THE RED/GREEN SCALE', heated.length > 0,
    'no heat class on any projection');
  c.ok('and the Week row and the Act row do not — one row, one meaning',
    !handColumns(together).some((k) => /\bheat\b/.test(k.cls(k.th)) || /\bheat\b/.test(k.cls(k.act))),
    'the scale leaked off the Proj row');
  c.ok('every coloured cell carries its standing in words, for a reader who cannot see the colour',
    heated.every((k) => /(highest|lowest) of \d+ · avg [\d.]+ for their own weeks/i
      .test(k.proj.getAttribute('aria-label') || '') &&
      !/\bSD\b|standard deviation/.test(k.proj.getAttribute('aria-label') || '')),
    heated[0] && heated[0].proj.getAttribute('aria-label'));
  c.ok('AS AN aria-label AND NOT A title — a title here would draw a second tooltip over the card',
    !handColumns(together).some((k) => k.proj && k.proj.hasAttribute('title')),
    'a title came back onto the run’s cells');
  c.ok('and the cell’s TEXT is still just the projection, with no glyph spliced into it',
    heated.every((k) => /^\d+\.\d$/.test(k.proj.textContent.trim())),
    heated.map((k) => k.proj.textContent.trim()).slice(0, 5).join(' '));
  c.ok('the ▲/▼ is drawn from CSS instead, stacked under the number so the column keeps its width',
    /\.tc-run td\.heat-up-4::after \{ content/.test(readFileSync(path.join(REPO, 'css/app.css'), 'utf8')),
    'no ::after glyph rule for the card');
  // Read as text, and both halves checked: the card's opt-out has to exist AND
  // has to out-rank the ladder it is opting out of. The ladder sits at 0,2,1
  // (`.heat.heat-up-N:not(html)`, raised there so a page's own typography
  // cannot silently strip the weight channel), so an opt-out written at 0,2,1
  // would depend on being further down the file — which is exactly the kind of
  // thing that breaks when somebody moves a block.
  const appCss = readFileSync(path.join(REPO, 'css/app.css'), 'utf8');
  c.ok('THE SCALE GIVES UP ITS WEIGHT LADDER INSIDE THE CARD, because bold already means something there',
    /\.tipcard \.tc-run td\.heat \{ font-weight: inherit; \}/.test(appCss),
    'the run’s heat cells still step the font weight, which collides with the bold week numbers');
  c.ok('and the ladder it overrides is itself written above a page’s own typography',
    /\.heat\.heat-up-4:not\(html\), \.heat\.heat-dn-4:not\(html\) \{ font-weight: 700; \}/.test(appCss),
    'the heat weight ladder is back at single-class specificity, where .rank .vv beats it');
  c.ok('and the key says the colour is against THEIR OWN weeks, not the league',
    /compares each week with THEIR OWN other weeks/.test(srText(together)),
    srText(together).slice(-400));
  c.ok('WHICH A SIGHTED READER NEVER SEES — that key is spoken, not drawn (Tim, 2026-09-20)',
    !/compares each week with HIS OWN other weeks/.test(visibleText(together)),
    visibleText(together).slice(0, 220));
  checkWordsAreGone(c, together, 'the split-and-playoff sheet', { sheet: true });

  // --- nothing any of this added scrolls ---------------------------------
  c.eq('no scroller was reintroduced anywhere in the card',
    cssScrollers(readFileSync(path.join(REPO, 'analysis.html'), 'utf8')).length, 0);
  c.ok('and no element inside it carries an inline overflow',
    ![...together.querySelectorAll('*')].some((el) => /overflow/.test(el.getAttribute('style') || '')),
    'an inline overflow appeared inside the card');

  // --- and with none of it asked for, the card is what it was ------------
  const plain = await openHandRun(document, window, {
    heading: 'Sample projections for weeks 1–16',
    weeks, projections, actuals: [], currentWeek: 5, heat: false,
  });
  const plainCols = handColumns(plain);
  c.ok('WITH NO `starts` AND NO SPLIT, NOT ONE COLUMN IS MARKED — the Analysis page passes neither',
    plainCols.every((k) => !/wk-start|split-start|heat/.test(
      `${k.cls(k.th)} ${k.cls(k.proj)} ${k.cls(k.act)}`)),
    plainCols.map((k) => k.cls(k.th)).join('|'));
  // NOT BUILT AT ALL, which is a different claim from NOT DRAWN, and the only
  // one of the two that `textContent` can still make honestly: these sentences
  // are absent from the sr-only key as well, because the things they explain
  // are not on this card.
  c.ok('and nothing is said about bold, a line or a colour that is not on screen',
    !/Bold, underlined|heavy line|Colour on the Proj row/.test(plain.textContent),
    plain.textContent.slice(-300));
  checkWordsAreGone(c, plain, 'the plain sheet', { sheet: true });
  c.ok('nor does any cell carry the scale’s aria-label',
    !plainCols.some((k) => k.proj && k.proj.hasAttribute('aria-label')),
    'an aria-label survived heat:false');

  const cardMod = await import(pathToFileURL(path.join(REPO, 'js/player-card.js')).href);
  cardMod.clearRuns('hand');
  cardMod.hideTip();
}

/** Dispatch a click the way a browser does, and say whether anything cancelled it. */
function clickOn(window, el, init = {}) {
  const ev = new window.Event('click', { bubbles: true, cancelable: true });
  Object.assign(ev, { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, init);
  el.dispatchEvent(ev);
  return ev;
}

async function check(scenario, { document, window, errors, rejections }) {
  const c = makeChecker();
  const cfg = SCENARIOS[scenario];

  c.eq('the page booted with no console errors', errors.length, 0);
  c.eq('and no unhandled rejections', rejections.length, 0);

  // --- the connection bar's advice -----------------------------------------
  //
  // The other thing that turns on a coarse pointer, and it shares one exported
  // `coarsePointer()` with the card so the two cannot disagree about what kind
  // of device this is. The bridge is an unpacked extension: no phone or tablet
  // browser can load one, so telling a reader there to install it sends them
  // looking for a button that does not exist and leaves them thinking the site
  // is broken. Asserted in both directions, because a message that appeared
  // everywhere would be just as wrong as one that appeared nowhere.
  const bar = document.getElementById('connBar');
  const advice = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
  c.ok('the connection bar rendered', advice.length > 10, `bar read "${advice}"`);

  // THE FIELD EXISTS WITH NO EXTENSION, and this is the half that was a real
  // bug rather than a wording problem. The bar used to render a sentence and
  // nothing else when the bridge was absent, so there was no way to connect at
  // all — which quietly made a PUBLIC league unreachable from any browser
  // without the extension, phone or desktop, even though js/espn.js has always
  // read one over a plain fetch. Asserted in BOTH scenarios: it is not a phone
  // feature, it is the thing that was missing everywhere.
  c.ok('there is a league ID field even with no extension',
    !!document.getElementById('connLeague'), 'no #connLeague in the bar');
  c.ok('and a button to submit it', !!document.getElementById('connSync'), 'no #connSync');

  if (cfg.coarse) {
    c.ok('a phone is not told to install an extension it cannot install',
      !/Install the Fantasy Football/i.test(advice), advice);
    c.ok('it is told where a private league has to be read instead',
      /cannot install/i.test(advice) && /on your computer/i.test(advice), advice);
    c.ok('and that a public league does work here',
      /public league works here/i.test(advice), advice);
  } else {
    c.ok('a desktop still gets the install prompt',
      /Install the Fantasy Football/i.test(advice), advice);
  }

  const grid = document.getElementById('overviewTable');
  const cells = [...grid.querySelectorAll('td[data-tip]')];
  c.ok('the season grid has cells carrying a tip', cells.length > 10, `only ${cells.length}`);

  // Deliberately a cell in a row that is NOT the team already drilled into
  // below, so "the tap did not also load this team" is a claim with something
  // to prove rather than a tautology.
  const picked = document.querySelector('#overviewTable tbody tr.picked');
  const pickedTeam = picked ? picked.getAttribute('data-team') : null;
  const row = [...grid.querySelectorAll('tbody tr[data-team]')]
    .find((tr) => tr.getAttribute('data-team') !== pickedTeam);
  c.ok('there is another team to tap into', !!row, 'every row is the picked one');
  if (!row) return c.out;

  const cell = row.querySelector('td[data-tip]');
  const link = cell.querySelector('a.pref');
  const rosterTitleBefore = document.getElementById('rosterTitle').textContent.trim();

  if (cfg.noId) {
    // The whole point of the scenario: the cell really has no link in it, so
    // whatever the card does next it is not reading one off the page.
    c.ok('the no-id cell carries no link at all', !link, 'it has an <a>');
  } else {
    c.ok('the cell carries the click-through link', !!link, 'no a.pref in the cell');
  }

  // --------------------------------------------------------------- the tap
  const ev = clickOn(window, link || cell);
  const card = document.getElementById('tipCard');

  if (!cfg.coarse) {
    // A MOUSE. Nothing about the click-through may have changed: link-check.mjs
    // follows exactly this click on exactly these cells.
    c.eq('a mouse click is not intercepted', ev.defaultPrevented, false);
    c.ok('and no sheet was opened', !card || card.hidden || !card.classList.contains('sheet'),
      'a sheet appeared under a mouse');

    // The hover still works, and still works the way it always did.
    cell.dispatchEvent(new window.Event('mouseover', { bubbles: true }));
    const hover = document.getElementById('tipCard');
    c.ok('hovering still opens the card', hover && !hover.hidden, 'no card on mouseover');
    c.ok('an Analysis card carries no trade-deadline line (Trade page only, 2026-10-22)',
      !!hover && hover.querySelectorAll('.dl-start').length === 0 && !/trade deadline/.test(srText(hover)),
      'a dl-start reached the Analysis page');
    if (hover) {
      c.eq('as a tooltip, not a sheet', hover.getAttribute('role'), 'tooltip');
      c.eq('with no sheet class', hover.classList.contains('sheet'), false);
      c.eq('and no actions in it', hover.querySelectorAll('.tc-actions').length, 0);
      c.ok('and it names the player', hover.querySelector('.tc-ident').textContent.trim().length > 3);

      // THE WORDS ARE GONE IN HOVER MODE TOO (Tim, 2026-09-20). Asserted in
      // both modes rather than once, because `cardHtml` takes `sheet` as an
      // argument and branches on it: a change that hid the prose in a sheet and
      // left it drawn on a desktop hover would be exactly the half-fix this
      // suite exists to catch, and the hover card is the one Tim reads most.
      // With no actions in a hover card, the chart is the LAST visible thing in
      // it — which is the whole of what he asked for.
      checkWordsAreGone(c, hover, 'the hover card', { sheet: false });
      c.ok('and the hover card still says it all to a screen reader',
        srText(hover).length > 60, `sr-only text was "${srText(hover)}"`);
      c.ok('THE CHART IS THE LAST THING A HOVER CARD DRAWS — nothing follows it with a height',
        [...hover.children].filter((el) => !el.classList.contains('sr-only') && !isPinnedLab(el))
          .pop().classList.contains('tc-chart'),
        [...hover.children].map((el) => el.getAttribute('class')).join(' | '));
    }

    // And the title sheet stays out of the way entirely: with a pointer, a
    // `title` already draws a native tooltip, and a second panel opening on
    // every click would be an answer to a question nobody asked. A mechanism
    // that fired everywhere would be as wrong as one that fired nowhere.
    const titled = [...document.querySelectorAll('#seasonTable td[title], #seasonTable th[title]')]
      .find((el) => !el.closest('a, button'));
    c.ok('the season grid still explains its cells with a title', !!titled);
    if (titled) {
      clickOn(window, titled);
      const ts = document.getElementById('titleSheet');
      c.ok('and a mouse click on one opens no title sheet', !ts || ts.hidden,
        'the title sheet opened under a mouse');
    }

    // --- "Season by week" under a MOUSE ------------------------------------
    // Its rows are lineup slots and every cell is a bare number, so the two
    // things that name the man — the line above the table and the highlight —
    // have to be on the hover here and on the tap in the other mode. A click
    // must still simply follow the link, which link-check.mjs relies on.
    {
      const season = document.getElementById('seasonTable');
      const sc = season.querySelector('tbody td[data-pid]');
      c.ok('the season panel has cells standing for a player', !!sc, 'no data-pid cells');
      if (sc) {
        const pid = sc.getAttribute('data-pid');
        const his = season.querySelectorAll(`td[data-pid="${pid}"]`).length;
        // Escape first. The GRID above legitimately opened its own card a few
        // assertions ago and it is still on screen, so without this the check
        // below would find that one and report the season panel as broken —
        // which is a test measuring the wrong table, not a defect.
        const escC = new window.Event('keydown', { bubbles: true });
        escC.key = 'Escape';
        document.dispatchEvent(escC);
        c.eq('the grid card can be dismissed before this check',
          document.getElementById('tipCard').hidden, true);

        sc.dispatchEvent(new window.Event('mouseover', { bubbles: true }));
        const pick = document.getElementById('seasonPick').textContent.replace(/\s+/g, ' ').trim();
        // Name, season proj and average — no week run, which is the change Tim
        // asked for on 2026-09-18. The card is asserted ABSENT below.
        c.ok('hovering a number names him above the table', /·/.test(pick) && pick.length > 8, pick);
        c.ok('with his season projection and his average',
          /season proj \d|no season projection/.test(pick) && /avg \d|nothing scored yet/.test(pick),
          pick);
        const noCard = document.getElementById('tipCard');
        c.ok('and opens no card on this panel', !noCard || noCard.hidden,
          'a card opened on the season panel under a mouse');
        c.eq('and lights every week he holds a slot',
          season.querySelectorAll('td.lit').length, his);
        const ev4 = clickOn(window, sc.querySelector('a.pref'));
        c.eq('and a mouse click on one is not intercepted', ev4.defaultPrevented, false);
      }
    }
    return c.out;
  }

  // A FINGER.
  c.eq('the tap is intercepted rather than following the link', ev.defaultPrevented, true);
  c.ok('a card is open', card && !card.hidden, 'no card after the tap');
  if (!card) return c.out;

  c.eq('as a sheet', card.classList.contains('sheet'), true);
  c.eq('announced as a dialog rather than a tooltip', card.getAttribute('role'), 'dialog');

  // --- it is about the man whose cell was tapped -------------------------
  //
  // Re-derived from the CELL rather than read back off the card: the aria-label
  // the page put on the link is built from the same identity line the card
  // shows, so the two agreeing is a real cross-check. In the no-id scenario
  // there is no label to compare against, so the claim narrows to "it named
  // somebody", which is still the thing that would break.
  const ident = card.querySelector('.tc-ident').textContent.trim();
  c.ok('the sheet names a player', ident.length > 3, `ident was "${ident}"`);
  if (link) {
    const label = link.getAttribute('aria-label') || '';
    c.ok('and it is the man the tapped cell is about', label.startsWith(ident),
      `card "${ident}" vs cell "${label}"`);
  }

  // --- the chart: three rows, and they line up column for column ---------
  //
  // The alignment IS the feature. The card exists because a native `title`
  // renders in the OS UI font and no amount of padding lines thirteen columns
  // up; a third row under the projections is a third chance to get that wrong.
  // Checked per line and then again across the whole run, because a run that
  // wraps can be internally consistent on each line and still have lost a
  // column between them.
  const lines = readRun(card);
  c.ok('the week run is in the sheet', lines.length >= 1, 'no .tc-run in the card');

  c.ok('every line of the run is labelled Week / Proj / Act',
    lines.every((l) => JSON.stringify(l.labels) === JSON.stringify(['Week', 'Proj', 'Act'])),
    JSON.stringify(lines.map((l) => l.labels)));
  c.ok('EVERY WEEK HAS A PROJECTION AND AN ACTUAL DIRECTLY UNDER IT',
    lines.every((l) => l.weeks.length === l.projs.length && l.weeks.length === l.acts.length),
    JSON.stringify(lines.map((l) => [l.weeks.length, l.projs.length, l.acts.length])));
  c.ok('and no line is empty, which would be a column lost in the wrap',
    lines.every((l) => l.weeks.length > 0), JSON.stringify(lines.map((l) => l.weeks.length)));

  const cols = runColumns(lines);
  // Thirteen regular weeks and the sample league's three playoff weeks (14–16),
  // which every week preview now carries after a heavy line (Tim, 2026-09-17).
  c.eq('the run covers the whole demo season and its playoffs', cols.length, 16);
  c.ok('the weeks read 1 to 16 in order, across however many lines it took',
    JSON.stringify(cols.map((k) => k.week)) ===
      JSON.stringify(Array.from({ length: 16 }, (_, i) => i + 1)),
    JSON.stringify(cols.map((k) => k.week)));

  // --- the playoff line ----------------------------------------------------
  // One column carries it — week 14, the first playoff week — in all three
  // rows, whichever wrapped line it landed on; and the header says so in words.
  {
    const lined = [...card.querySelectorAll('.tc-run th, .tc-run td')]
      .filter((el) => el.classList.contains('po-start'));
    const head = lined.find((el) => el.tagName === 'TH');
    c.ok('THE PLAYOFF LINE IS ON WEEK 14, IN THE WEEK, PROJ AND ACT ROWS, AND NOWHERE ELSE',
      lined.length === 3 && head && parseInt(head.textContent, 10) === 14 &&
      lined.filter((el) => el.tagName === 'TD').length === 2,
      lined.map((el) => `${el.tagName}:${el.textContent.trim()}`).join(' '));
    c.ok('and its header says PO, with "playoffs" for a screen reader',
      head && /PO/.test(head.textContent) && /playoffs/.test(head.textContent),
      head && head.textContent);
    c.ok('the card still explains the line in words, for a screen reader',
      /PO = the playoffs \(weeks 14–16\)/.test(srText(card)), srText(card).slice(0, 300));
  }

  // --- AND THE REAL PAGE'S CARD DRAWS NO PROSE EITHER ----------------------
  //
  // The block above drives js/player-card.js by hand; this is the card the
  // Analysis page actually builds, opened as a sheet by a real tap, which is
  // the thing Tim has in front of him. The two are asserted separately because
  // the page passes a different set of options (no `starts`, no `splitAfter`)
  // and could perfectly well grow a visible block that a hand-built run does
  // not.
  checkWordsAreGone(c, card, 'the Analysis sheet', { sheet: true });
  c.ok('while the words themselves are still said to a screen reader',
    /PO = the playoffs/.test(srText(card)) && srText(card).length > 60,
    srText(card).slice(0, 200));
  c.eq('exactly one column is marked as the week the page is showing',
    cols.filter((k) => k.projKind.includes('now')).length, 1);
  c.ok('and the Act row marks the same one, not a different one',
    cols.findIndex((k) => k.actKind.includes('now')) ===
      cols.findIndex((k) => k.projKind.includes('now')),
    `${cols.findIndex((k) => k.actKind.includes('now'))} vs ` +
    `${cols.findIndex((k) => k.projKind.includes('now'))}`);

  // --- an actual is never dressed up as one of the four no-number marks ---
  // `Bye`, `—`, `off` and `·` each say something specific in the Proj row, and
  // the Act row has nothing to say with them: a week with no result is blank.
  c.ok('the Act row never borrows one of the Proj row’s no-number marks',
    cols.every((k) => !NO_NUMBER_MARKS.includes(k.act)),
    JSON.stringify(cols.filter((k) => NO_NUMBER_MARKS.includes(k.act)).map((k) => k.week)));
  c.ok('every filled Act cell is a number and says so in its class',
    cols.filter((k) => k.act !== '' && k.act !== '·')
      .every((k) => /^\d+\.\d$/.test(k.act) && /\ba-num\b/.test(k.actKind)),
    JSON.stringify(cols.filter((k) => k.act !== '' && k.act !== '·')
      .map((k) => `${k.act}/${k.actKind}`).slice(0, 4)));
  c.ok('and every empty one is marked as blank rather than left unclassed',
    cols.filter((k) => k.act === '').every((k) => /\ba-blank\b/.test(k.actKind)),
    JSON.stringify(cols.filter((k) => k.act === '').map((k) => k.actKind).slice(0, 4)));

  // --- nothing in the card scrolls ---------------------------------------
  c.ok('no element in the card carries an inline overflow',
    ![...card.querySelectorAll('*')].some((el) => /overflow/.test(el.getAttribute('style') || '')),
    'an inline overflow appeared inside the card');
  c.eq('and the old .tc-scroll box is gone rather than merely emptied',
    card.querySelectorAll('.tc-scroll').length, 0);
  const scrollers = cssScrollers(readFileSync(path.join(REPO, 'analysis.html'), 'utf8'));
  c.ok('NO RULE FOR THE CARD DECLARES A SCROLLING OVERFLOW',
    scrollers.length === 0, `these still scroll: ${scrollers.join(' | ')}`);

  // --- the wrap, and the half-played season ------------------------------
  if (cfg.width) {
    // 390px cannot hold thirteen 34px columns plus the row labels, and there is
    // no scroller to hide the rest in any more, so the run MUST have wrapped.
    c.ok('ON A PHONE THE RUN WRAPS ONTO MORE THAN ONE LINE',
      lines.length > 1, `${lines.length} line(s) for 16 weeks at ${cfg.width}px`);
    // The line still reads on a wrapped run: the week-14 column opens a
    // playoff stretch INSIDE a line here (16 weeks at 390px are 8 + 8), and
    // every column of that line is still there under it.
    c.ok('the playoff line survives the wrap — its column is whole in its own line',
      lines.some((l) => l.weeks.some((w) => /^14PO/.test(w)) &&
        l.weeks.length === l.projs.length && l.weeks.length === l.acts.length),
      JSON.stringify(lines.map((l) => l.weeks)));
    // Each line has to actually fit: the label column plus its own columns at
    // the 32px floor the phone stylesheet sets, inside the screen.
    const widest = Math.max(...lines.map((l) => l.weeks.length));
    c.ok('and every line fits the screen it wrapped for',
      56 + widest * 34 + 28 <= cfg.width, `${widest} columns wide at ${cfg.width}px`);
    c.ok('the lines are balanced rather than leaving an orphan at the end',
      lines[lines.length - 1].weeks.length >= 3,
      JSON.stringify(lines.map((l) => l.weeks.length)));

    // THE RULE IS THE DATA, NOT THE CALENDAR. The demo schedule still says all
    // thirteen weeks were played; only the actuals say otherwise. A card that
    // filled the Act row from the week number would fill in all thirteen here.
    c.ok(`weeks after ${PLAYED_THROUGH} have no actual, though the schedule claims they were played`,
      cols.filter((k) => k.week > PLAYED_THROUGH && /\bk-num\b/.test(k.projKind))
        .every((k) => k.act === ''),
      JSON.stringify(cols.filter((k) => k.week > PLAYED_THROUGH).map((k) => `w${k.week}:${k.act}`)));
    c.ok(`and every week up to ${PLAYED_THROUGH} that he played has one`,
      cols.filter((k) => k.week <= PLAYED_THROUGH && /\bk-num\b/.test(k.projKind))
        .every((k) => /^\d+\.\d$/.test(k.act)),
      JSON.stringify(cols.filter((k) => k.week <= PLAYED_THROUGH).map((k) => `w${k.week}:${k.act}`)));
    c.ok('which is a real split, not every column falling the same way',
      cols.some((k) => k.act !== '') && cols.some((k) => k.act === ''),
      JSON.stringify(cols.map((k) => k.act)));

    // A ZERO IN A PLAYED WEEK IS A RESULT. One man was doctored to score
    // nothing in week 1; his card has to read "0.0" there rather than a blank,
    // a dash or a bye — the one mistake this row could make that would quietly
    // turn a bad week into no week at all.
    const everyCard = [...row.querySelectorAll('td[data-tip]')].map((td) => {
      clickOn(window, td.querySelector('a.pref') || td);
      return runColumns(readRun(document.getElementById('tipCard')));
    });
    const zeroes = everyCard.filter((k) => k[0] && k[0].act === '0.0');
    c.ok('a man who played and scored nothing reads 0.0 in week 1',
      zeroes.length === 1, `${zeroes.length} of ${everyCard.length} cards show a week-1 zero`);
    c.ok('every card in the row tells the same story about which weeks are blank',
      everyCard.every((k) =>
        k.filter((x) => x.week > PLAYED_THROUGH && /\bk-num\b/.test(x.projKind))
          .every((x) => x.act === '')),
      'a card filled in a week that has no result');
    hideTitleish(document, window);
    clickOn(window, link || cell);   // leave the sheet open for what follows
  } else {
    // With no window to measure — which is a desktop, and is also every other
    // suite's world — the whole run stays on one line, exactly as it was.
    c.eq('with room for it, the run is still one unbroken line', lines.length, 1);
  }

  // --- the link it gives back --------------------------------------------
  const open = card.querySelector('.tc-open');
  c.ok('the sheet offers the action the tap preempted', !!open, 'no .tc-open in the sheet');
  if (link) {
    c.eq('and it is the SAME href the cell carried, not a second way of naming him',
      open && open.getAttribute('href'), link.getAttribute('href'));
  } else {
    c.eq('with no id there is no link, and the sheet says so rather than offering one',
      open && open.tagName, 'SPAN');
    c.eq('marked as the off state', open && open.classList.contains('tc-open-off'), true);
  }

  // --- and it did not ALSO drill into the team ---------------------------
  // The row under the cell loads that team into the roster detail. Without
  // stopPropagation a single tap would open a card AND change the panel below.
  c.eq('the tap did not also load this team below',
    document.getElementById('rosterTitle').textContent.trim(), rosterTitleBefore);

  // --- dismissal, all three ways -----------------------------------------
  clickOn(window, card.querySelector('.tc-close'));
  c.eq('Close dismisses it', card.hidden, true);

  clickOn(window, link || cell);
  c.eq('tapping the cell again reopens it', card.hidden, false);
  clickOn(window, document.body);
  c.eq('a tap outside dismisses it', card.hidden, true);

  clickOn(window, link || cell);
  c.eq('and once more', card.hidden, false);
  const esc = new window.Event('keydown', { bubbles: true });
  esc.key = 'Escape';
  document.dispatchEvent(esc);
  c.eq('Escape dismisses it', card.hidden, true);

  // --- a modified tap is left to the browser -----------------------------
  // A tablet with a keyboard can still open-in-new-tab, and that must reach
  // the link rather than the card.
  const modded = clickOn(window, link || cell, { metaKey: true });
  c.eq('a cmd-click is left alone', modded.defaultPrevented, false);
  c.eq('and opens no sheet', card.hidden, true);

  // --- the row is still clickable where it is not a number ---------------
  // Only the cells with numbers in them are taken over. Tapping the team name
  // must still drill in, or the touch fix would have cost the drill-down.
  const nameCell = row.querySelector('td.name');
  c.ok('the row has a name cell that carries no tip', nameCell && !nameCell.dataset.tip);
  if (nameCell) {
    clickOn(window, nameCell);
    c.ok('tapping the team still loads it below',
      document.getElementById('rosterTitle').textContent.trim() !== rosterTitleBefore,
      'the roster detail did not change');
  }

  // --- `title` attributes, which draw nothing at all on iOS ---------------
  //
  // The site puts real content in them — three different reasons a cell can
  // read `—`, seventeen column definitions on the stats page — and a phone
  // could read none of it. js/touch-titles.js opens the same words as a sheet.
  // Asserted here on the analysis page's season grid because that is a page
  // this suite already boots; the module is generic and every page loads it.
  hideTitleish(document, window);
  const titled = [...document.querySelectorAll('#seasonTable td[title], #seasonTable th[title]')]
    .find((el) => !el.closest('a, button'));
  c.ok('the season grid still explains its cells with a title', !!titled,
    'no titled cell found — did the explanations move?');
  if (titled) {
    const want = titled.getAttribute('title');
    clickOn(window, titled);
    const ts = document.getElementById('titleSheet');
    c.ok('tapping it opens the title sheet', ts && !ts.hidden, 'no #titleSheet after the tap');
    if (ts) {
      c.ok('and the sheet carries the words the title carried',
        ts.textContent.includes(want), `sheet read "${ts.textContent.trim().slice(0, 120)}"`);
      clickOn(window, ts.querySelector('.ts-close'));
      c.eq('Close dismisses it', ts.hidden, true);
    }
  }

  // A CONTROL MUST STILL WORK. A `title` on a link is the player click-through's
  // own label, and swallowing that tap would break the one contract holding the
  // pages together; a tap on a button has to press the button. Both are why the
  // FLEX filters' and the run count's explanations were moved onto the page.
  // Every player name on this page carries the card since 2026-10-08, so its
  // links are aria-labelled and the page may hold no titled link at all. The
  // rule is the module's, not the page's, so one is made rather than the two
  // assertions quietly not running.
  let titledLink = document.querySelector('a[title]');
  if (!titledLink) {
    titledLink = document.createElement('a');
    titledLink.setAttribute('href', '#titled-link');
    titledLink.setAttribute('title', 'A link’s own label');
    titledLink.textContent = 'link';
    document.body.appendChild(titledLink);
  }
  {
    const ev3 = clickOn(window, titledLink);
    const ts = document.getElementById('titleSheet');
    c.eq('a titled LINK is not swallowed', ev3.defaultPrevented, false);
    c.ok('and opens no title sheet', !ts || ts.hidden, 'a link tap opened the sheet');
  }
  const titledButton = document.querySelector('button[title]');
  if (titledButton) {
    clickOn(window, titledButton);
    const ts = document.getElementById('titleSheet');
    c.ok('nor does a titled BUTTON', !ts || ts.hidden, 'a button tap opened the sheet');
  }

  // --- THE MEASURE SWITCH LEAVES THE GRID WIRED --------------------------
  //
  // The page used to stack TWO all-teams grids, and this block used to tap a
  // cell in the second one, because two calls to wireTips is exactly the kind
  // of pair where one gets missed. They were merged into one panel on
  // 2026-09-17 and the measure became a control inside it, which moves the
  // hazard rather than removing it: pressing it rebuilds every row under the
  // reader, so a card wired to the ROWS would be thrown away with them and
  // would look perfectly fine until a finger arrived. wireTips is registered
  // once, on the table, and this is what says so.
  //
  // CHANGED 2026-09-19: the Proj avg measure is one column per LINEUP SLOT
  // averaged over the season, so it opens NO card — an average over fourteen
  // weeks is usually several men and there is nobody for a card to be about.
  // That makes the round trip the thing worth asserting: away and back, and the
  // cards have to be working again on the other side of it.
  {
    const toggle = document.getElementById('measureToggle');
    c.ok('the all-teams panel carries the measure switch', !!toggle, 'no #measureToggle');
    const avg = toggle && toggle.querySelector('button[data-measure="avg"]');
    c.ok('with a proj-avg setting on it', !!avg, 'no avg button');
    if (avg) {
      clickOn(window, avg);
      c.ok('pressing it lights that button', /\bon\b/.test(avg.getAttribute('class') || ''),
        avg.getAttribute('class') || '');
      c.ok('THE SLOT AVERAGE OPENS NO CARD — a slot is not a man',
        !document.querySelector('#overviewTable td[data-tip]') &&
        !document.querySelector('#overviewTable tbody a.pref'),
        `${document.querySelectorAll('#overviewTable td[data-tip]').length} tips, ` +
        `${document.querySelectorAll('#overviewTable tbody a.pref').length} links`);
      // 2026-10-08: who fills the slot is a stat card now (js/pop.js) — rows a
      // finger opens as a sheet — and a card and a `title` never share a cell.
      c.ok('but it says who fills the slot in a card (or a title), which a finger can open',
        [...document.querySelectorAll('#overviewTable tbody td.slot-avg')]
          .every((td) => td.hasAttribute('title') !== td.hasAttribute('data-pop')) &&
        document.querySelectorAll('#overviewTable tbody td.slot-avg').length > 0,
        'a slot-average cell with nothing to say');

      // Back to the week measure, and the cards have to come back with it —
      // which is the original hazard: the rows were rebuilt twice under the
      // reader, and a card wired to a ROW rather than to the table would be
      // gone by now and would look perfectly fine until a finger arrived.
      const wk = toggle.querySelector('button[data-measure="week"]');
      if (wk) clickOn(window, wk);
      const repainted = document.querySelector('#overviewTable td[data-tip]');
      c.ok('and the grid carries tip cells again after the round trip', !!repainted);
      if (repainted) {
        const ev2 = clickOn(window, repainted.querySelector('a.pref') || repainted);
        c.eq('a tap on the repainted grid still opens a sheet', ev2.defaultPrevented, true);
        c.eq('which is the same card', document.getElementById('tipCard').hidden, false);
      }
    }
  }

  // --- "SEASON BY WEEK" UNDER A FINGER ------------------------------------
  //
  // Its rows are lineup SLOTS: the cells are bare numbers and no row carries a
  // name, so the things that put a person back into the grid — the line above
  // the table and the highlight across his other weeks — are on a hover. A
  // phone has no hover, so a tap has to do them instead of leaving the page by
  // the link, which is exactly the defect this suite exists for.
  //
  // CHANGED 2026-09-18, on Tim's ask: this panel NO LONGER OPENS THE CARD.
  // "Because the player's season-wide proj is highlighted when you hover over
  // that number, we don't need to be providing the 14 week preview when you
  // hover over it as well." The assertions below used to require the sheet and
  // read its link; they now require the opposite — no card at all — and read
  // the link off the pick line, which is where the action the tap preempted
  // went. The two grids at the top of the page still open the card, and the
  // scenarios above still prove it, so "the card works" is not being weakened
  // here, only moved off one table.
  {
    const season = document.getElementById('seasonTable');
    const sc = season.querySelector('tbody td[data-pid]');
    c.ok('the season panel has cells standing for a player', !!sc, 'no data-pid cells');
    if (sc) {
      const pid = sc.getAttribute('data-pid');
      const his = [...season.querySelectorAll(`td[data-pid="${pid}"]`)];
      const seasonLink = sc.querySelector('a.pref');
      const before = document.getElementById('seasonPick').textContent.trim();
      const ev5 = clickOn(window, seasonLink || sc);
      c.eq('A TAP ON A SEASON NUMBER DOES NOT FOLLOW ITS LINK', ev5.defaultPrevented, true);
      const card2 = document.getElementById('tipCard');
      c.ok('AND IT OPENS NO CARD — this panel has none by design',
        !card2 || card2.hidden, 'a card opened on the season panel');
      const line = document.getElementById('seasonPick');
      const pick = line.textContent.replace(/\s+/g, ' ').trim();
      c.ok('THE TAP NAMES HIM ABOVE THE TABLE, WHERE A HOVER WOULD HAVE',
        /·/.test(pick) && pick !== before, pick);
      // The three things Tim asked for, each checked for itself: a line that
      // named him and quietly dropped a number would otherwise pass.
      c.ok('the line carries his season projection',
        /season proj \d/.test(pick) || /no season projection/.test(pick), pick);
      c.ok('and what he is averaging',
        /avg \d/.test(pick) || /nothing scored yet/.test(pick), pick);
      c.ok('and NOT the week run the card used to draw',
        !/Week 1\b.*Week 2\b/.test(pick), pick);
      c.eq('AND LIGHTS EVERY OTHER WEEK HE HOLDS A SLOT',
        season.querySelectorAll('td.lit').length, his.length);
      c.ok('which is more than the one cell that was tapped', his.length > 1, `${his.length}`);
      // THE WAY OUT OF THE PANEL. On a phone the tap no longer navigates, so
      // without this link the click-through would be desktop-only from here —
      // the same capability the sheet's own button used to provide.
      if (seasonLink) {
        const open2 = line.querySelector('a.pick-open');
        c.eq('the line offers the link the tap preempted',
          open2 && open2.getAttribute('href'), seasonLink.getAttribute('href'));
      }
      // Escape clears the highlight, so one gesture puts the panel back to rest.
      const esc2 = new window.Event('keydown', { bubbles: true });
      esc2.key = 'Escape';
      document.dispatchEvent(esc2);
      c.eq('Escape clears the highlight', season.querySelectorAll('td.lit').length, 0);
    }
  }

  // THE WEEKS HE STARTS, on the one scenario with a phone-sized window — the
  // wrap is half of what these assert, and with no window to measure the run
  // stays on one line and the divider surviving a wrap is untestable.
  if (cfg.width) await checkStartsCard(c, document, window);

  return c.out;
}

// -------------------------------------------------------------------- runner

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
  const res = spawnSync(process.execPath, [self, scenario], {
    encoding: 'utf8',
    cwd: path.dirname(self),
  });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  if (!line) {
    console.log(`FAIL ${scenario} — no result\n  stdout: ${res.stdout}\n  stderr: ${(res.stderr || '').slice(0, 2000)}`);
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
