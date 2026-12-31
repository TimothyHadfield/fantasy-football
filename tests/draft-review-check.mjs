// The Draft page's "Our draft" view, booted from the real draft.html with the
// real js/draft-page.js (Tim, 2026-10-08: "show what our draft looked like and
// allow the user to select a specific user and see which big misses or steals
// they had").
//
//   node draft-review-check.mjs
//
// Four boots, each a child process (a page module self-boots once a process):
//
//   demo     nothing connected: the sample draft, and not one request
//   live     the real league the fixtures were captured from (1241838), through
//            draft-stub-season.mjs / draft-stub-espn.mjs — every number on the
//            board against js/draft-review.js run on the same fixtures here,
//            the team picker, the previews, and what was asked of ESPN, first
//            cold and then again warm
//   cloud    the phone's synced copy: nothing asked of ESPN at all
//   snake    the same page on a hand-made snake draft, where Paid is hidden
//   value    the same league with its frozen Value lines known (FF_VALUE, the
//            shape js/season.js hands on): "vs worth now" on Value, and the
//            row of team totals over round one
//
// The arithmetic itself is test-draft-review.mjs's; this checks the page draws
// what that module says and reads no more than it should.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { REPO, HERE, moduleUrl } from './repo.mjs';
import { bootDom, waitFor } from './cap-harness.mjs';
import { emit } from './emit.mjs';

const self = fileURLToPath(import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const CONN = { leagueId: '1241838', season: 2026, teamId: 8 };

// ------------------------------------------------------------------ children

/** season.js and espn.js become the two stubs, for every importer outside tests/. */
function useStubs() {
  const hook = `
    const TESTS = ${JSON.stringify(new URL('./', import.meta.url).href)};
    const SEASON = ${JSON.stringify(new URL('./draft-stub-season.mjs', import.meta.url).href)};
    const ESPN = ${JSON.stringify(new URL('./draft-stub-espn.mjs', import.meta.url).href)};
    export async function resolve(spec, ctx, next) {
      const fromTests = ctx.parentURL && ctx.parentURL.startsWith(TESTS);
      if (spec.startsWith('.') && !fromTests) {
        if (/\\/season\\.js$/.test(spec)) return next(SEASON, ctx);
        if (/\\/espn\\.js$/.test(spec)) return next(ESPN, ctx);
      }
      return next(spec, ctx);
    }`;
  register(`data:text/javascript,${encodeURIComponent(hook)}`);
}

async function boot({ store = {}, stubs = true } = {}) {
  const errors = [];
  console.error = (...a) => { errors.push(a.join(' ')); };
  process.on('unhandledRejection', (r) => errors.push(`unhandled: ${String((r && r.stack) || r)}`));
  if (stubs) useStubs();
  const dom = bootDom({ html: readFileSync(path.join(REPO, 'draft.html'), 'utf8'), store });
  const { document, window } = dom;
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  await import(moduleUrl('js/draft-page.js'));
  await import(moduleUrl('js/connection.js'));

  const $ = (id) => document.getElementById(id);
  const fire = (el, type, init = {}) => {
    const ev = new window.Event(type, { bubbles: true, cancelable: true });
    Object.assign(ev, init);
    el.dispatchEvent(ev);
  };
  const settle = async (badge) => {
    await sleep(20);
    const ok = await waitFor(() => $('modeBadge').className.includes(badge) &&
      !document.querySelector('.searching') && (document.querySelector('#draftBoard tbody tr') || $('drMain').hidden), 20000);
    await sleep(20);
    return Boolean(ok);
  };

  /** Everything on the page a fact below is read from. */
  const read = () => {
    const board = $('draftBoard');
    const cells = [...board.querySelectorAll('tbody td.dr-cell')].filter((td) => td.querySelector('.dr-name'));
    // The shared stat card (js/pop.js); the page's own popover is gone.
    const pop = $('statCard');
    const link = pop && pop.querySelector('.tc-open');
    return {
      badge: text($('modeBadge')),
      sub: text($('pageSub')),
      status: text($('sourceStatus')),
      mainHidden: $('drMain').hidden,
      reviewHidden: $('reviewView').classList.contains('hidden'),
      roomHidden: $('roomView').classList.contains('hidden'),
      source: [...$('sourceToggle').querySelectorAll('button')].filter((b) => b.classList.contains('on')).map((b) => b.dataset.src),
      teams: [...$('teamSelect').querySelectorAll('option')].map((o) => [o.getAttribute('value'), text(o)]),
      team: $('teamSelect').value,
      heads: [...board.querySelectorAll('thead th')].map(text),
      boardRows: board.querySelectorAll('tbody tr').length,
      mineHead: [...board.querySelectorAll('thead th.dr-mine')].map((th) => th.dataset.team),
      mineCells: board.querySelectorAll('tbody td.dr-mine').length,
      mineTeams: [...new Set([...board.querySelectorAll('tbody td.dr-mine')].map((td) => td.dataset.team))],
      // THE BOX SWITCH ("Drafted" / "Own now"), and the cells boxed one by one.
      box: $('boxToggle') ? {
        hidden: $('boxToggle').hidden,
        labels: [...$('boxToggle').querySelectorAll('button')].map((b) => [b.dataset.box, text(b)]),
        on: [...$('boxToggle').querySelectorAll('button.on')].map((b) => b.dataset.box),
      } : null,
      perfectHidden: $('boxToggle') && $('boxToggle').querySelector('button[data-box="perfect"]')
        ? $('boxToggle').querySelector('button[data-box="perfect"]').hidden : null,
      // WHAT "PERFECT" MAXIMISES: the box, its three buttons, the one lit, and the three figures under them.
      goal: $('perfectBox') ? {
        hidden: Boolean($('perfectBox').hidden),
        labels: [...$('goalToggle').querySelectorAll('button')].map((b) => [b.dataset.goal, text(b), Boolean(b.hidden)]),
        on: [...$('goalToggle').querySelectorAll('button.on')].map((b) => b.dataset.goal),
        figs: [...$('perfectStats').querySelectorAll('.stat')].map((s) => [s.dataset.fig, text(s.querySelector('.k')), text(s.querySelector('.v'))]),
      } : null,
      // THE COMPARISON SWITCH: each tab's key, its words and whether it is hidden, and the one lit.
      compare: {
        labels: [...$('compareToggle').querySelectorAll('button')].map((b) => [b.dataset.compare, text(b), b.hasAttribute('hidden')]),
        on: [...$('compareToggle').querySelectorAll('button.on')].map((b) => b.dataset.compare),
      },
      // The box the board sits in, and the panel that box is in (its height is the stylesheet's).
      boardBox: [board.parentNode.className, board.parentNode.parentNode.id],
      ownPids: [...board.querySelectorAll('tbody td.dr-own')].map((td) => (td.querySelector('.dr-why') ? td.querySelector('.dr-why').dataset.pid : null)),
      // NOT DRAFTED ("Own now" only): its label row, and each of its rows' cells, empty ones as null.
      und: (() => {
        const head = board.querySelector('tbody tr.dr-und-head');
        const trs = [...board.querySelectorAll('tbody tr.dr-und-row')];
        const all = [...board.querySelectorAll('tbody tr')];
        return {
          head: head ? { index: all.indexOf(head), label: text(head.querySelector('.dr-und-label')), span: head.querySelector('.dr-und-label').getAttribute('colspan') } : null,
          rows: trs.map((tr) => ({
            index: all.indexOf(tr), rd: text(tr.querySelector('.dr-rd')), avg: text(tr.querySelector('.dr-avg')),
            cells: [...tr.querySelectorAll('td.dr-cell')].map((td) => (td.querySelector('.dr-why') ? {
              team: td.dataset.team, pid: td.querySelector('.dr-why').dataset.pid, went: text(td.querySelector('.dr-went')),
              d: text(td.querySelector('.dr-d')).replace(/[▲▼\s]/g, ''), name: text(td.querySelector('.dr-name')),
              heat: (td.className.match(/heat-(?:up|dn)-\d|heat-0/) || [''])[0],
              card: td.querySelector('.dr-name').hasAttribute('data-tip'), own: td.classList.contains('dr-own'),
            } : { team: td.dataset.team, empty: true })),
          })),
        };
      })(),
      ownOther: board.querySelectorAll('.dr-own:not(td.dr-cell)').length,
      boardOwn: board.classList.contains('dr-own-on'),
      // Every cell of the board as drawn, the box classes left out: flipping the switch must change none of it.
      boardHtml: board.innerHTML.replace(/ dr-(?:mine|own)\b/g, ''),
      // THE AVG COLUMN: where its heading is, and its cell in each round's row and in the totals.
      avg: (() => {
        const cellOf = (tr) => {
          const td = tr && tr.querySelector('.dr-avg');
          return td ? {
            v: text(td).replace(/[▲▼\s]/g, ''), index: [...tr.children].indexOf(td), tag: td.tagName,
            heat: (td.className.match(/heat-(?:up|dn)-\d|heat-0/) || [''])[0],
            boxed: /\bdr-(?:mine|own)\b/.test(td.className), team: td.hasAttribute('data-team'),
          } : null;
        };
        return {
          count: board.querySelectorAll('.dr-avg').length,
          head: cellOf(board.querySelector('thead tr')),
          total: cellOf(board.querySelector('tbody tr.dr-total')),
          rows: [...board.querySelectorAll('tbody tr')].filter((tr) => !tr.classList.contains('dr-total')).map(cellOf),
        };
      })(),
      // The board with the Avg column taken out again: what it was before there was one.
      boardLessAvg: board.innerHTML.replace(/ dr-(?:mine|own)\b/g, '')
        .replace(/<th class="dr-avg[^"]*"[^>]*>[\s\S]*?<\/th>/g, '').replace(/<td class="dr-avg[^"]*"[^>]*>[\s\S]*?<\/td>/g, ''),
      cells: cells.map((td) => ({
        // Which round's row it is in (the totals row not counted).
        row: [...board.querySelectorAll('tbody tr')].filter((tr) => !tr.classList.contains('dr-total')).indexOf(td.parentNode),
        team: td.dataset.team,
        pid: td.querySelector('.dr-why').dataset.pid,
        went: text(td.querySelector('.dr-went')),
        d: text(td.querySelector('.dr-d')).replace(/[▲▼\s]/g, ''),
        name: text(td.querySelector('.dr-name')),
        heat: (td.className.match(/heat-(?:up|dn)-\d|heat-0/) || [''])[0],
        card: td.querySelector('.dr-name').hasAttribute('data-tip'),
      })),
      tableHeads: [...$('teamTable').querySelectorAll('thead th')].filter((th) => !th.hasAttribute('hidden')).map(text),
      sorted: [...$('teamTable').querySelectorAll('thead th.sorted')].map(text),
      table: [...$('teamTable').querySelectorAll('tbody tr')].map((tr) => ({
        pid: tr.dataset.pid,
        cells: [...tr.children].filter((c) => !c.hasAttribute('hidden')).map((c) => text(c).replace(/\s*[▲▼]/g, '')),
        why: Boolean(tr.querySelector('.dr-why')),
        card: Boolean(tr.querySelector('.dr-name[data-tip]')),
      })),
      tiles: [...$('teamStats').querySelectorAll('.dr-tile')].map((t) => ({
        key: t.dataset.tile, k: text(t.querySelector('.k')),
        v: text(t.querySelector('.v')).replace(/\s*[▲▼]/g, ''), who: text(t.querySelector('.dr-who')),
        pid: t.querySelector('.dr-why') ? t.querySelector('.dr-why').dataset.pid : null,
      })),
      note: text($('drNote')),
      // The team totals (Value): which row of the board's body it is, its label, a number a team.
      totalRow: (() => {
        const tr = board.querySelector('tbody tr.dr-total');
        if (!tr) return null;
        return {
          index: [...board.querySelectorAll('tbody tr')].indexOf(tr),
          label: text(tr.querySelector('td.dr-rd')),
          cells: [...tr.querySelectorAll('td.dr-tot')].map((td) => ({
            team: td.dataset.team, v: text(td).replace(/\s*[▲▼]/g, ''), mine: td.classList.contains('dr-mine'),
            heat: (td.className.match(/heat-(?:up|dn)-\d|heat-0/) || [''])[0],
          })),
        };
      })(),
      explainHidden: $('drExplain').hidden,
      pop: pop && !pop.hidden ? {
        cls: pop.className, rows: [...pop.querySelectorAll('tr')].map((tr) => [...tr.children].map(text)), head: text(pop.querySelector('.tc-ident')),
        foot: text(pop.querySelector('.sc-foot')), link: link ? [text(link), link.getAttribute('href')] : null,
        close: Boolean(pop.querySelector('.tc-close')),
      } : null,
      oldPop: Boolean($('drPop')),
      titles: document.querySelectorAll('#reviewView td[title], #reviewView .dr-name[title], #reviewView button[title]').length,
      goNames: document.querySelectorAll('#reviewView .dr-name[data-tip]:not([data-tip-go])').length,
    };
  };
  /** Until `fn()` is back, the pointer is a finger (`(hover: none)` matches). */
  const asTouch = (fn) => {
    const mouse = window.matchMedia;
    const touch = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    window.matchMedia = touch;
    globalThis.matchMedia = touch;
    try { return fn(); } finally { window.matchMedia = mouse; globalThis.matchMedia = mouse; }
  };
  /** A mouse click, and where it went ('' when it went nowhere). */
  const clickTo = (el) => {
    window.location.href = '';
    fire(el, 'click');
    const went = window.location.href || '';
    window.location.href = '';
    return went;
  };
  return { ...dom, $, fire, settle, read, asTouch, clickTo, errors, calls: () => ({ ...(globalThis.__dr || {}) }) };
}

const playedOf = (p, box, table) => (!p.$(box) || p.$(box).hasAttribute('hidden') ? null : {
  heads: [...p.$(table).querySelectorAll('thead th')].map(text),
  rows: [...p.$(table).querySelectorAll('tbody tr')].map((tr) => ({ pid: tr.getAttribute('data-pid'), cells: [...tr.querySelectorAll('td')].map((td) => text(td)), on: [...tr.querySelectorAll('td')].map((td, i) => (td.classList.contains('pw-on') ? i : -1)).filter((i) => i > 0) })),
});
const CHILDREN = {
  // NOTHING CONNECTED. The stubs are not even installed: a request would throw.
  async demo() {
    const p = await boot({ stubs: false });
    const ok = await p.settle('demo');
    const first = p.read();
    // Another team, from the picker and then from the board's own heading.
    p.$('teamSelect').value = first.teams[3][0];
    p.fire(p.$('teamSelect'), 'change');
    const picked = p.read();
    p.fire(p.document.querySelector(`#draftBoard thead button[data-team="${first.teams[6][0]}"]`), 'click');
    const byBoard = p.read();
    // The view switch, and back.
    p.fire(p.$('viewToggle').querySelector('button[data-view="room"]'), 'click');
    const room = p.read();
    p.fire(p.$('viewToggle').querySelector('button[data-view="review"]'), 'click');
    const back = p.read();
    // THE SAMPLE GOES NOWHERE: its men and teams are made up.
    const head = p.document.querySelector(`#draftBoard thead button[data-team="${first.teams[6][0]}"]`);
    p.fire(head, 'mouseover');
    const headCard = p.read().pop;
    const headWent = p.clickTo(head);
    p.fire(head, 'mouseout');
    const nameWent = p.clickTo(p.document.querySelector('#teamTable tbody .dr-name'));
    const headSheet = p.asTouch(() => { p.fire(head, 'click'); return p.read().pop; });
    p.fire(p.document.body, 'keydown', { key: 'Escape' });
    return {
      ok, first, picked, byBoard, room, back, headCard, headWent, nameWent, headSheet,
      fetches: p.fetchCalls, errors: p.errors, prefs: JSON.parse(p.map.get('ff.prefs') || '{}'),
    };
  },

  // THE DRAFT ROOM, on the built-in pool: nothing connected, not one request.
  async room() {
    const p = await boot({ stubs: false });
    await p.settle('demo');
    const { document } = p;
    p.fire(p.$('viewToggle').querySelector('button[data-view="room"]'), 'click');
    p.fire(p.$('startBtn'), 'click');
    const entered = await waitFor(() => !p.$('room').classList.contains('hidden') && document.querySelector('#boardTable tbody tr'), 20000);
    const card = () => {
      const c = p.$('statCard');
      if (!c || c.hidden) return null;
      const link = c.querySelector('.tc-open');
      return {
        head: text(c.querySelector('.tc-ident')), foot: text(c.querySelector('.sc-foot')),
        rows: [...c.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map(text)),
        total: [...c.querySelectorAll('tfoot tr.sc-total td')].map(text),
        link: link ? link.getAttribute('href') : null, sheet: c.classList.contains('sheet'),
      };
    };
    const over = (el) => { if (!el) return null; p.fire(el, 'mouseover'); const c = card(); const went = p.clickTo(el); p.fire(el, 'mouseout'); return c && { ...c, went }; };
    const th = (id) => Object.fromEntries([...p.$(id).querySelectorAll('thead th')].map((h) => [text(h), h.getAttribute('title') || '']));
    const heatOf = (td) => (td.className.match(/heat-(?:up|dn)-\d|heat-0/) || [''])[0];

    const rows = [...document.querySelectorAll('#boardTable tbody tr')];
    const cols = rows.map((tr) => [...tr.children]);
    const first = cols[0];
    const board = {
      rows: rows.length,
      carded: cols.filter((c) => ['p', 'j', 'v', 'l'].every((k, i) => (c[[1, 5, 7, 8][i]].getAttribute('data-dcard') || '').startsWith(`${k}:`))).length,
      tabStops: document.querySelectorAll('#boardTable tbody [tabindex]').length,
      titled: document.querySelectorAll('#roomView [data-dcard][title]').length,
      projHeat: new Set(cols.map((c) => heatOf(c[5]))).size,
      vorpHeat: new Set(cols.map((c) => heatOf(c[7]))).size,
      allHeat: cols.every((c) => heatOf(c[5]) && heatOf(c[7])),
      otherHeat: cols.filter((c) => [0, 1, 2, 3, 4, 6, 8, 9].some((i) => /heat/.test(c[i].className))).length,
      // The best QB by projection on the board is green; the best by vs repl. overall too.
      vorpTop: heatOf(cols.slice().sort((a, b) => Number(b[7].dataset.v) - Number(a[7].dataset.v))[0][7]),
      vorpLow: heatOf(cols.slice().sort((a, b) => Number(a[7].dataset.v) - Number(b[7].dataset.v))[0][7]),
    };
    const cells = { name: text(first[1]), pos: text(first[2]), proj: text(first[5]).replace(/\s*[▲▼]/g, ''), vorp: text(first[7]).replace(/\s*[▲▼]/g, ''), lasts: text(first[8]), why: text(first[9]) };
    const previews = { name: over(first[1]), proj: over(first[5]), vorp: over(first[7]), lasts: over(first[8]), why: over(first[9]) };
    const pick = { name: over(p.$('pcName')), vorp: over(p.$('pcVorp')), pcVorp: text(p.$('pcVorp')) };
    const waitRow = [...document.querySelectorAll('#waitTable tbody tr')].map((tr) => [...tr.children]).find((c) => c[3].hasAttribute('data-dcard'));
    const wait = waitRow ? { cost: text(waitRow[3]), card: over(waitRow[3]), best: over(waitRow[1]), bestName: text(waitRow[1]) } : null;
    // A finger: the same card as a sheet, and on the built-in pool no link out of the draft.
    const sheet = p.asTouch(() => { p.fire(first[1], 'click'); return card(); });
    p.fire(document.body, 'keydown', { key: 'Escape' });
    const heads = { board: th('boardTable'), wait: th('waitTable'), lineup: th('lineupTable') };

    // THE WHOLE DRAFT, taking the recommendation every round.
    let picks = 0;
    while (p.$('results').classList.contains('hidden') && picks < 40) { p.fire(p.$('takeBtn'), 'click'); picks++; }
    const done = !p.$('results').classList.contains('hidden');
    const sub = text(p.$('resultSub'));
    const lineup = [...document.querySelectorAll('#lineupTable tbody tr')].map((tr) => [...tr.children]);
    const league = [...document.querySelectorAll('#leagueTable tbody tr')].map((tr) => [...tr.children]);
    const results = {
      done, picks, sub, title: text(p.$('resultTitle')), badge: text(p.$('gradeBadge')),
      grade: over(p.$('gradeBadge')),
      edge: { cell: text(lineup[0][4]), proj: text(lineup[0][2]), name: text(lineup[0][1]), card: over(lineup[0][4]) },
      man: over(lineup[0][1]),
      heat: league.map((c) => heatOf(c[2])),
      otherHeat: league.filter((c) => [0, 1, 3].some((i) => /heat/.test(c[i].className))).length,
      team: { cell: text(league[0][2]).replace(/\s*[▲▼]/g, ''), name: text(league[0][1]), card: over(league[0][2]) },
    };
    const pastHidden = p.$('pastBox') ? p.$('pastBox').hasAttribute('hidden') : null;
    return { entered: Boolean(entered), board, cells, previews, pick, wait, sheet, heads, results, pastHidden, fetches: p.fetchCalls, errors: p.errors };
  },

  async live() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const cold = p.calls();
    const first = p.read();
    const kept = JSON.parse(p.map.get('ff-draft-review-v1') || '{}');

    // A PREVIEW: the first number in the team's table (a mouse: `matchMedia` says hover).
    const why = p.document.querySelector('#teamTable tbody .dr-why');
    p.fire(why, 'mouseover');
    const pop = p.read().pop;
    const whyWent = p.clickTo(why);
    p.fire(why, 'mouseout');
    const shut = p.read().pop;
    // The same man's number on the board opens the same thing.
    p.fire(p.document.querySelector(`#draftBoard .dr-why[data-pid="${why.dataset.pid}"]`), 'mouseover');
    const boardPop = p.read().pop;
    p.fire(p.document.body, 'keydown', { key: 'Escape' });
    const afterEsc = p.read().pop;
    // A finger: the same card as a sheet with a Close.
    const sheet = p.asTouch(() => { p.fire(why, 'click'); return p.read().pop; });
    p.fire(p.document.body, 'keydown', { key: 'Escape' });

    // THE CONNECTORS. His name goes to him on Players.
    const nameEl = p.document.querySelector('#teamTable tbody .dr-name');
    const namePid = nameEl.closest('tr').dataset.pid;
    const nameWent = p.clickTo(nameEl);
    // A team's heading on the board: its card; a click picks it, the next goes to its roster.
    const head = p.document.querySelector('#draftBoard thead button[data-team="3"]');
    p.fire(head, 'mouseover');
    const headCard = p.read().pop;
    const headFirst = p.clickTo(head);
    const headPicked = p.$('teamSelect').value;
    const headStill = p.read().pop;
    const headSecond = p.clickTo(head);
    p.fire(head, 'mouseout');
    const other = p.document.querySelector('#draftBoard thead button[data-team="5"]');
    const headSheet = p.asTouch(() => { p.fire(other, 'click'); return p.read().pop; });
    const sheetPicked = p.$('teamSelect').value;
    p.fire(p.document.body, 'keydown', { key: 'Escape' });
    const cardsMeta = { oldPop: first.oldPop, titles: first.titles, goNames: first.goNames };

    // ANOTHER TEAM.
    p.$('teamSelect').value = '7';
    p.fire(p.$('teamSelect'), 'change');
    const seven = p.read();

    // AGAIN, WARM: to the sample and back. Nothing kept is asked for twice.
    p.fire(p.$('sourceToggle').querySelector('button[data-src="demo"]'), 'click');
    const okDemo = await p.settle('demo');
    const sample = p.read();
    p.fire(p.$('sourceToggle').querySelector('button[data-src="live"]'), 'click');
    const okWarm = await p.settle('live');
    const warm = p.calls();
    const again = p.read();
    return {
      ok, okDemo, okWarm, cold, warm, first, pop, shut, boardPop, afterEsc, seven, sample, again,
      whyWent, sheet, namePid, nameWent, headCard, headFirst, headPicked, headStill, headSecond, headSheet, sheetPicked, cardsMeta,
      keptLeague: kept.league, keptPicks: kept.kept && kept.kept.draft ? kept.kept.draft.picks.length : 0,
      keptWeeks: kept.kept && kept.kept.weeks ? Object.keys(kept.kept.weeks).length : 0,
      fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors,
      prefs: JSON.parse(p.map.get('ff.prefs') || '{}'),
    };
  },

  // AGAINST THE PRESEASON RANK: the other half of the comparison switch.
  async pre() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const sw = () => ({
      hidden: p.$('compareToggle').hidden,
      on: [...p.$('compareToggle').querySelectorAll('button.on')].map((b) => b.dataset.compare),
    });
    const now = p.read();
    const swNow = sw();
    const cold = p.calls();
    const kept = JSON.parse(p.map.get('ff-draft-review-v1') || '{}');
    p.fire(p.$('compareToggle').querySelector('button[data-compare="pre"]'), 'click');
    const pre = p.read();
    const swPre = sw();
    const afterSwitch = p.calls();
    const why = p.document.querySelector('#teamTable tbody .dr-why');
    p.fire(why, 'mouseover');
    const pop = p.read().pop;
    const popPid = why.dataset.pid;
    p.fire(why, 'mouseout');
    const head = p.document.querySelector('#draftBoard thead button[data-team="3"]');
    p.fire(head, 'mouseover');
    const headCard = p.read().pop;
    p.fire(head, 'mouseout');
    const prefsPre = JSON.parse(p.map.get('ff.prefs') || '{}');
    // To the sample and back: the ranks are kept, and the view stays.
    p.fire(p.$('sourceToggle').querySelector('button[data-src="demo"]'), 'click');
    await p.settle('demo');
    const sample = p.read();
    p.fire(p.$('sourceToggle').querySelector('button[data-src="live"]'), 'click');
    await p.settle('live');
    const warm = p.calls();
    const again = p.read();
    p.fire(p.$('compareToggle').querySelector('button[data-compare="now"]'), 'click');
    const back = p.read();
    return {
      ok, now, pre, swNow, swPre, cold, afterSwitch, warm, pop, popPid, headCard, sample, again, back, prefsPre,
      keptRanks: kept.kept && kept.kept.ranks ? Object.keys(kept.kept.ranks).length : 0,
      prefsBack: JSON.parse(p.map.get('ff.prefs') || '{}'),
      fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors,
    };
  },

  // VALUE KNOWN (FF_VALUE: the league's frozen lines and every rostered man's
  // figure, through draft-stub-season.mjs). "vs worth now" is on Value.
  async value() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const cold = p.calls();
    const first = p.read();
    const why = p.document.querySelector('#teamTable tbody .dr-why');
    p.fire(why, 'mouseover');
    const pop = p.read().pop;
    const popPid = why.dataset.pid;
    p.fire(why, 'mouseout');
    const head = p.document.querySelector('#draftBoard thead button[data-team="3"]');
    p.fire(head, 'mouseover');
    const headCard = p.read().pop;
    p.fire(head, 'mouseout');
    // A PLAYER'S CARD carries his Value: a man on a squad, and one nobody holds.
    const cardOf = (pid) => {
      const el = p.document.querySelector(`#draftBoard .dr-why[data-pid="${pid}"]`).closest('td').querySelector('.dr-name');
      p.fire(el, 'mouseover');
      const c = p.$('tipCard');
      const v = c && !c.hidden && c.querySelector('.tc-value');
      const said = v ? text(v) : null;
      p.fire(el, 'mouseout');
      return said;
    };
    const cards = Object.fromEntries((process.env.DR_CARDS || '').split(',').filter(Boolean).map((pid) => [pid, cardOf(pid)]));
    // Another team: only its own panel is redrawn.
    p.$('teamSelect').value = '7';
    p.fire(p.$('teamSelect'), 'change');
    const seven = p.read();
    p.$('teamSelect').value = '8';
    p.fire(p.$('teamSelect'), 'change');
    // The other view, and back.
    p.fire(p.$('compareToggle').querySelector('button[data-compare="pre"]'), 'click');
    const pre = p.read();
    // In that view a number's preview carries his own preseason Value.
    const whyPre = p.document.querySelector('#teamTable tbody .dr-why');
    p.fire(whyPre, 'mouseover');
    const prePop = p.read().pop;
    const prePopPid = whyPre.dataset.pid;
    p.fire(whyPre, 'mouseout');
    p.fire(p.$('compareToggle').querySelector('button[data-compare="now"]'), 'click');
    const back = p.read();
    return {
      ok, cold, first, pop, popPid, headCard, cards, seven, pre, back, prePop, prePopPid,
      fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors,
    };
  },

  // THE FOUR VIEWS (Tim, 2026-10-09: "add a expected value and value now tab
  // … along with the vs worth now and vs preseason rank tabs? Also rename the
  // worth now tab to value difference and the vs preseason rank to rank
  // difference."). DR_COMPARE is a choice already stored when the page opens:
  // then only what it opened on is read.
  async views() {
    const stored = process.env.DR_COMPARE ? { 'draft.compare': process.env.DR_COMPARE } : {};
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live', ...stored }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const opened = p.read();
    if (process.env.DR_COMPARE) return { ok, opened, errors: p.errors };
    const prefs = () => JSON.parse(p.map.get('ff.prefs') || '{}')['draft.compare'];
    /** A tab clicked (false when the switch has no such tab), then the page and what is remembered. */
    const go = (k) => {
      const b = p.$('compareToggle').querySelector(`button[data-compare="${k}"]`);
      if (b) p.fire(b, 'click');
      return { there: Boolean(b), page: p.read(), pref: prefs() };
    };
    const hover = (el) => {
      p.fire(el, 'mouseover');
      const pop = p.read().pop;
      p.fire(el, 'mouseout');
      return pop;
    };
    const exp = go('exp');
    const why = p.document.querySelector('#teamTable tbody .dr-why');
    const expPop = hover(why);
    const expPopPid = why.dataset.pid;
    const expHead = hover(p.document.querySelector('#draftBoard thead button[data-team="3"]'));
    const val = go('val');
    const valHead = hover(p.document.querySelector('#draftBoard thead button[data-team="3"]'));
    const pre = go('pre');
    const back = go('now');
    return {
      ok, opened, exp, expPop, expPopPid, expHead, val, valHead, pre, back, calls: p.calls(),
      fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors,
    };
  },

  // TWO PICKS NEVER MADE (DR_SHORT=1): the last row of the board has two empty
  // slots, which the Avg column leaves out of that row's average.
  async short() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const now = p.read();
    p.fire(p.$('compareToggle').querySelector('button[data-compare="val"]'), 'click');
    const val = p.read();
    const empty = [...p.document.querySelectorAll('#draftBoard tbody tr')].map((tr) => tr.querySelectorAll('td.dr-none').length);
    return { ok, now, val, empty, errors: p.errors };
  },

  // WHOSE MEN ARE BOXED: the column a team drafted, or the men it owns now
  // (Tim, 2026-10-09: "make a switch that instead boxes all the players that
  // you currently own. Nothing else changes except the white boarders").
  // Team 3 on the real league: 12 of its 17 picks still its own, 3 dropped, 2 on
  // other squads, and one man another team drafted.
  async own() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live', 'draft.team.1241838-2026': 3 }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const cold = p.calls();
    const click = (sel) => p.fire(p.document.querySelector(sel), 'click');
    const prefs = () => JSON.parse(p.map.get('ff.prefs') || '{}');
    const drafted = p.read();
    click('#boxToggle button[data-box="own"]');
    const own = p.read();
    const prefsOwn = prefs();
    const afterSwitch = p.calls();
    // Another team, by the picker and then by the board's heading: the boxes follow.
    p.$('teamSelect').value = '1';
    p.fire(p.$('teamSelect'), 'change');
    const one = p.read();
    click('#draftBoard thead button[data-team="3"]');
    p.fire(p.document.body, 'keydown', { key: 'Escape' });
    const three = p.read();
    // The other comparison redraws the board: the boxes are the same men.
    click('#compareToggle button[data-compare="pre"]');
    const pre = p.read();
    click('#compareToggle button[data-compare="now"]');
    // To the sample and back: still on.
    click('#sourceToggle button[data-src="demo"]');
    await p.settle('demo');
    const sample = p.read();
    click('#sourceToggle button[data-src="live"]');
    await p.settle('live');
    const again = p.read();
    click('#boxToggle button[data-box="drafted"]');
    const back = p.read();
    return {
      ok, cold, afterSwitch, warm: p.calls(), drafted, own, one, three, pre, sample, again, back, prefsOwn, prefsBack: prefs(),
      fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors,
    };
  },

  // THE TOTALS FOLLOW THE BOX AND THE VIEW, and the men nobody drafted sit
  // under the last round on "Own now" (Tim, 2026-10-22). DR_UNDRAFTED=1 puts
  // them on the squads. Team 3 picked; every view in both boxes.
  async totals() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live', 'draft.team.1241838-2026': 3 }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const click = (sel) => p.fire(p.document.querySelector(sel), 'click');
    const pages = {};
    for (const box of ['drafted', 'own']) {
      click(`#boxToggle button[data-box="${box}"]`);
      for (const k of ['now', 'exp', 'val', 'pre']) {
        click(`#compareToggle button[data-compare="${k}"]`);
        pages[`${box}.${k}`] = p.read();
      }
    }
    // On Own now, Value now: an undrafted man's number and his name open their cards.
    click('#compareToggle button[data-compare="now"]');
    const und = p.document.querySelector('#draftBoard td.dr-und .dr-why');
    const undPid = und ? und.dataset.pid : null;
    let undPop = null;
    let undCard = null;
    if (und) {
      p.fire(und, 'mouseover');
      undPop = p.read().pop;
      p.fire(und, 'mouseout');
      const name = und.closest('td').querySelector('.dr-name');
      p.fire(name, 'mouseover');
      const c = p.$('tipCard');
      undCard = c && !c.hidden ? text(c.querySelector('.tc-value')) : null;
      p.fire(name, 'mouseout');
    }
    // Back to Drafted: the block is gone again.
    click('#boxToggle button[data-box="drafted"]');
    const back = p.read();
    return { ok, pages, undPid, undPop, undCard, back, calls: p.calls(), fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors };
  },

  // …AND REMEMBERED: a page opened with the choice stored.
  async ownKept() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live', 'draft.team.1241838-2026': 3, 'draft.box': 'own' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    return { ok, page: p.read(), errors: p.errors };
  },

  // A LEAGUE THAT HAS NOT DRAFTED (DR_EMPTY=1): nothing to box.
  async empty() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live', 'draft.box': 'own' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    return { ok, page: p.read(), compareHidden: p.$('compareToggle').hidden, errors: p.errors };
  },

  // THE PHONE'S SYNCED COPY (DR_CLOUD=1), one sent before the draft was in it
  // (a copy that has it is test-season-vault.mjs's).
  async cloud() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live' }, 'ff.connection': CONN } });
    const ok = await p.settle('demo');
    return { ok, calls: p.calls(), page: p.read(), fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors };
  },

  // THE PERFECT DRAFT (Tim, 2026-10-22), on the snake (DR_SNAKE=1) with Value
  // known: team 3 picked, every view, a moved man's number opened, then back.
  async perfect() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live', 'draft.team.1241838-2026': 3 }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const click = (sel) => p.fire(p.document.querySelector(sel), 'click');
    const prefs = () => JSON.parse(p.map.get('ff.prefs') || '{}');
    const drafted = p.read();
    const played = { drafted: playedOf(p, 'playedPanel', 'playedTable') };
    const before = p.calls();
    click('#boxToggle button[data-box="perfect"]');
    played.perfect = playedOf(p, 'playedPanel', 'playedTable');
    const pages = {};
    for (const k of ['now', 'exp', 'val', 'pre']) {
      click(`#compareToggle button[data-compare="${k}"]`);
      pages[k] = p.read();
    }
    click('#compareToggle button[data-compare="now"]');
    const prefsPerfect = prefs();
    let pop = null;
    const pid = process.env.DR_MOVED || '';
    const why = pid ? p.document.querySelector(`#draftBoard .dr-why[data-pid="${pid}"]`) : null;
    if (why) { p.fire(why, 'mouseover'); pop = p.read().pop; p.fire(why, 'mouseout'); }
    // Another team picked: its perfect draft, and back.
    p.$('teamSelect').value = '1';
    p.fire(p.$('teamSelect'), 'change');
    const one = p.read();
    click('#draftBoard thead button[data-team="3"]');
    p.fire(p.document.body, 'keydown', { key: 'Escape' });
    const three = p.read();
    // WHAT "PERFECT" MAXIMISES (Tim, 2026-11-29): Most value at once; the two
    // weekly goals are searched in slices, the real board standing meanwhile.
    const found = () => waitFor(() => {
      const v = p.document.querySelector('#perfectStats [data-fig="perfect"] .v');
      return v && text(v) !== '…';
    }, 60000);
    const goals = { value: three };
    if (p.$('goalToggle')) {
      click('#goalToggle button[data-goal="low"]');
      goals.lowPending = p.read();
      goals.lowFound = Boolean(await found());
      goals.low = p.read();
      goals.prefsLow = prefs();
      click('#goalToggle button[data-goal="avg"]');
      goals.avgFound = Boolean(await found());
      goals.avg = p.read();
      click('#goalToggle button[data-goal="low"]');
      goals.lowAgain = p.read();
      click('#goalToggle button[data-goal="value"]');
      goals.back = p.read();
      goals.prefsValue = prefs();
    }
    click('#boxToggle button[data-box="own"]');
    const own = p.read();
    click('#boxToggle button[data-box="drafted"]');
    const back = p.read();
    return { ok, played, drafted, pages, pop, one, three, goals, own, back, prefsPerfect, prefsBack: prefs(), before, after: p.calls(), fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors };
  },

  // THE ROOM, MID-SEASON: a practice draft with the league connected (weeks 1-4
  // are played). "Your weeks so far" after each of my picks.
  async roomWeeks() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const { document } = p;
    const past = () => ({
      there: Boolean(p.$('pastBox')),
      hidden: !p.$('pastBox') || p.$('pastBox').hasAttribute('hidden'),
      head: text(p.$('pastBox') && p.$('pastBox').querySelector('h2')),
      tiles: [...document.querySelectorAll('#pastWeeks .slot')].map((s) => [text(s.querySelector('.slot-tag')), text(s.querySelector('.slot-name'))]),
      note: text(p.$('pastNote')),
      roster: text(p.$('rosterNote')),
      after: (() => { const prev = p.$('pastBox') && p.$('pastBox').previousElementSibling; return prev ? text(prev.querySelector('h2')) : ''; })(),
      // Tim, 2026-12-02: the player table under the roster as soon as I have a pick, and the board by position.
      played: playedOf(p, 'roomPlayedBox', 'roomPlayed'),
      sameStack: Boolean(p.$('roomPlayedBox') && p.$('pastBox') && p.$('roomPlayedBox').parentElement === p.$('pastBox').parentElement),
      counts: [...document.querySelectorAll('#posCounts span')].map(text),
      logged: document.querySelectorAll('#pickLog .log-pick').length,
      cells: document.querySelectorAll('#dboardGrid td.dbd-c[data-pos]').length,
      myCells: document.querySelectorAll('#dboardGrid td.dbd-me[data-pos]').length,
      cols: document.querySelectorAll('#dboardGrid thead th').length - 1,
    });
    // My men, off the room's own pick log (a practice draft is not stored), first pick first.
    const mine = () => [...document.querySelectorAll('#pickLog .log-pick.mine')]
      .map((el) => Number(String(el.getAttribute('data-dcard')).split(':')[1])).reverse();
    const before = past();
    p.fire(p.$('viewToggle').querySelector('button[data-view="room"]'), 'click');
    p.fire(p.$('startBtn'), 'click');
    const entered = Boolean(await waitFor(() => !p.$('room').classList.contains('hidden') && document.querySelector('#boardTable tbody tr'), 20000));
    const shown = Boolean(await waitFor(() => p.$('pastBox') && !p.$('pastBox').hasAttribute('hidden'), 20000));
    const start = { ...past(), mine: mine() };
    // Five times the room's own pick, then a man the league never drafted (found on the board by his name).
    const FX = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-players-1241838-2026.json'), 'utf8'));
    const known = new Set(Object.values(FX.players).map((x) => x.name.toLowerCase().split(' ').slice(0, 2).join(' ')));
    const { demoPlayerPool } = await import(moduleUrl('js/draft-demo.js'));
    const stranger = demoPlayerPool().reverse().find((x) => !known.has(x.name.toLowerCase().split(' ').slice(0, 2).join(' ')));
    const steps = [];
    for (let i = 0; i < 6; i++) {
      if (i === 5) { p.$('search').value = stranger.name; p.fire(p.$('search'), 'input'); }
      const btn = i < 5 ? p.$('takeBtn') : document.querySelector(`#boardTable tbody button.mark[data-id="${stranger.id}"][data-mine="1"]`);
      p.fire(btn, 'click');
      await sleep(60);
      steps.push({ ...past(), mine: mine() });
    }
    const calls = p.calls();
    // Again: nothing is asked twice.
    p.fire(p.$('againBtn'), 'click');
    await sleep(60);
    const again = { ...past(), mine: mine(), calls: p.calls() };
    const early = playedOf(p, 'roomPlayedBox', 'roomPlayed');
    for (let i = 0; i < 30 && p.$('results').classList.contains('hidden'); i++) { p.fire(p.$('takeBtn'), 'click'); await sleep(20); }
    await sleep(150);
    const finish = { results: !p.$('results').classList.contains('hidden'), played: playedOf(p, 'resultPlayedBox', 'resultPlayed'), tiles: past().tiles };
    return { ok, early, finish, entered, shown, before, start, steps, calls, again, fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors };
  },

  // THE ROOM FOLLOWING ESPN'S DRAFT, mid-season: the picks come in from ESPN
  // (60 of them, then all 170) and those of MY team are mine. DR_FOLLOW=team:
  // the followed league is the connected one, whose own team is 8. DR_FOLLOW=slot:
  // another league is connected, so it is the team in my slot (4) of the snake,
  // which is team 9. The slot is 4 in both, so neither rule can pass for the other.
  // DR_FOLLOW=own (with DR_SNAKE=1): the connected league drafting as a snake —
  // ESPN's order has team 8 sixth, so the turn line and Setup go by 6, not the 4.
  async roomFollow() {
    const conn = process.env.DR_FOLLOW === 'slot' ? { leagueId: '999', season: 2026, teamId: 8 } : CONN;
    globalThis.__drPicks = 60;
    const p = await boot({ store: { 'ff.connection': conn, 'ff-draft-room-v1': { mode: 'live', source: 'live', leagueId: '1241838', slot: 4, teams: 10, rounds: 17 } } });
    const { document } = p;
    await sleep(50);
    p.fire(p.$('viewToggle').querySelector('button[data-view="room"]'), 'click');
    p.fire(p.$('startBtn'), 'click');
    const logged = () => document.querySelectorAll('#pickLog .log-pick').length;
    const snap = () => ({
      logged: logged(),
      mine: [...document.querySelectorAll('#pickLog .log-pick.mine')].map((el) => Number(String(el.getAttribute('data-dcard')).split(':')[1])).reverse(),
      played: playedOf(p, 'roomPlayedBox', 'roomPlayed'),
      roster: text(p.$('rosterNote')),
      starters: [...document.querySelectorAll('#rosterSlots .slot:not(.empty) .slot-name')].map(text),
      hidden: !p.$('pastBox') || p.$('pastBox').hasAttribute('hidden'),
      tiles: [...document.querySelectorAll('#pastWeeks .slot')].map((s) => [text(s.querySelector('.slot-tag')), text(s.querySelector('.slot-name'))]),
      note: text(p.$('pastNote')),
      bar: text(p.$('draftBar')),
      status: text(p.$('setupStatus')),
      // The turn line, and Setup's "Your draft slot" (its value, and whether it can be typed in).
      pick: text(p.$('barPick')),
      turn: text(p.$('barTurn')),
      myTurn: p.$('draftBar').classList.contains('my-turn'),
      slot: [String(p.$('setupSlot').value), p.$('setupSlot').disabled === true || p.$('setupSlot').hasAttribute('disabled')],
    });
    const entered = Boolean(await waitFor(() => !p.$('room').classList.contains('hidden') && logged() === 60, 20000));
    const shown = Boolean(await waitFor(() => p.$('pastBox') && !p.$('pastBox').hasAttribute('hidden'), 20000));
    await sleep(150);
    const first = snap();
    // Five more picks: pick 66 is on the clock (7.06, the sixth of round 7).
    globalThis.__drPicks = 65;
    const five = Boolean(await waitFor(() => logged() === 65, 15000));
    await sleep(150);
    const clock = snap();
    // The rest of the draft arrives: the room asks ESPN again every four seconds.
    globalThis.__drPicks = 170;
    const all = Boolean(await waitFor(() => logged() === 170, 15000));
    await sleep(150);
    const last = snap();
    // Back in Setup, another league typed in, then this one again.
    const typeLeague = (v) => { p.$('setupLeague').value = v; p.fire(p.$('setupLeague'), 'input'); return snap().slot; };
    const other = typeLeague('999');
    const back = typeLeague('1241838');
    return { entered, shown, five, all, first, clock, last, other, back, fetches: p.fetchCalls.filter((u) => /espn/i.test(u)), errors: p.errors };
  },

  // THE GOAL IS REMEMBERED: the page opened with Perfect draft and Best worst week stored.
  async goalStored() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live', 'draft.team.1241838-2026': 3, 'draft.box': 'perfect', 'draft.goal': 'low' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const opened = p.read();
    const found = Boolean(await waitFor(() => {
      const v = p.document.querySelector('#perfectStats [data-fig="perfect"] .v');
      return v && text(v) !== '…';
    }, 60000));
    return { ok, opened, found, page: p.read(), errors: p.errors };
  },

  // A SNAKE (DR_SNAKE=1 makes the espn stub's draft one: same men, same order).
  async snake() {
    const p = await boot({ store: { 'ff.prefs': { 'draft.source': 'live' }, 'ff.connection': CONN } });
    const ok = await p.settle('live');
    const page = p.read();
    p.fire(p.document.querySelector('#teamTable tbody .dr-why'), 'mouseover');
    return { ok, page, pop: p.read().pop, errors: p.errors };
  },
};

if (process.argv[2]) {
  try {
    emit(await CHILDREN[process.argv[2]](), 0);
  } catch (err) {
    emit({ boot: String((err && err.stack) || err) }, 1);
  }
}

// -------------------------------------------------------------------- parent

function run(child, env = {}) {
  const res = spawnSync(process.execPath, [self, child], {
    encoding: 'utf8', cwd: HERE, env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024,
  });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  if (!line) return { boot: `no result. stdout=${(res.stdout || '').slice(0, 400)} stderr=${(res.stderr || '').slice(0, 1500)}` };
  return JSON.parse(line.slice(2));
}

let pass = 0;
let fail = 0;
const ok = (cond, name, detail = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${name}${detail ? ` — ${String(detail).slice(0, 400)}` : ''}`); }
};
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const signed = (d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}`;
/** A difference in Value, as the page prints it. */
const sv = (d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}`;

// WHAT THE PAGE SHOULD SAY, worked out here from the same fixtures.
const R = await import(moduleUrl('js/draft-review.js'));
const RAW = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-1241838-2026.json'), 'utf8'));
const FX = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-players-1241838-2026.json'), 'utf8'));
// START AVG as the page should say it, off the fixture: finished weeks projected
// at or above the line (the stub's lines never say who played, and it has no
// byes, so a finished week with no score leaves no figure).
const FXU = (await import('./draft-stub-undrafted.mjs')).UNDRAFTED;
function startSaid(VAL, id) {
  const p = FX.players[id] || FXU[id];
  const done = FX.finished.map((w) => p.weeks[w] || [null, null]);
  if (done.some(([a, b]) => typeof a !== 'number' || typeof b !== 'number')) return '—';
  const in_ = done.filter(([a]) => a >= VAL.BASE.lines[p.position].waiver);
  return in_.length < 3 ? '—' : `${(in_.reduce((x, [, b]) => x + b, 0) / in_.length).toFixed(1)} (${in_.length})`;
}
function expected(raw) {
  const draft = R.parseDraft(raw);
  const finished = new Set(FX.finished);
  const players = new Map();
  for (const [id, p] of Object.entries(FX.players)) {
    const byWeek = {};
    for (const w of FX.weeks) {
      const [proj, act] = p.weeks[w] || [null, null];
      byWeek[w] = finished.has(w) ? { counts: act ?? 0, done: true } : { counts: proj, done: false };
    }
    players.set(Number(id), { name: p.name, position: p.position, ...R.seasonOf(byWeek, FX.weeks) });
  }
  const rv = R.reviewDraft({ draft, players, slots: [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], teams: 10 });
  return { draft, rv, byId: new Map(rv.rows.map((r) => [String(r.playerId), r])) };
}
const nameOfTeam = (id) => FX.teams.find((t) => t.id === id).name;
const fmt = (n) => (Math.round(n * 10) / 10).toFixed(1);

// ------------------------------------------------------- the Avg column
// Tim, 2026-10-10: "Also in the draft section add a column on the far left
// that is just the avg of that row or that line of drafting". Worked out HERE
// from each row's own cells — not by the page's helper — and printed as that
// view prints its cells: rounded first, then signed.
const HEAT = await import(moduleUrl('js/heat.js'));
const heatCls = (h) => (h ? (h.cls.match(/heat-(?:up|dn)-\d|heat-0/) || [''])[0] : '');
const r1 = (m) => Math.round(m * 10) / 10;
const AVG_SAID = {
  tenthSigned: (m) => sv(r1(m)),
  tenth: (m) => r1(m).toFixed(1),
  whole: (m) => signed(Math.round(m)),
};
/** What a cell printed, as a number ("−3.2" → -3.2); null for a dash. */
const printed = (c) => (/\d/.test(c.d) ? Number(c.d.replace('−', '-').replace('+', '')) : null);
/**
 * A page's Avg column against the figure its cells show.
 * @param {(cell:object)=>number|null} figure the unrounded figure of a cell of the board
 * @param {'tenthSigned'|'tenth'|'whole'} said how this view prints a number
 * @returns {Array<number|null>} the means worked out here, a round
 */
function checkAvg(page, name, figure, said, rounds) {
  const a = page.avg || { count: 0, head: null, total: null, rows: [] };
  eq([page.heads[0], page.heads[1], a.head && [a.head.index, a.head.tag]], ['Rd', 'Avg', [1, 'TH']], `${name}: a column headed “Avg”, straight after the round number`);
  eq([a.rows.length, a.rows.every((c) => c && c.index === 1 && c.tag === 'TD')], [rounds, true], `${name}: with a cell in every round’s row, second in it`);
  eq(a.rows.filter((c) => !c || c.boxed || c.team).length, 0, `${name}: none of them boxed or anybody’s column`);
  const means = Array.from({ length: rounds }, (_, i) => {
    const xs = page.cells.filter((c) => c.row === i).map(figure).filter((v) => typeof v === 'number' && Number.isFinite(v));
    return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
  });
  eq(a.rows.map((c) => c && c.v), means.map((m) => (m === null ? '—' : AVG_SAID[said](m))), `${name}: each the mean of the figures shown in its row, printed as they are`);
  const scale = HEAT.heatScale(means);
  eq(a.rows.map((c) => c && c.heat), means.map((m) => heatCls(m === null ? null : HEAT.heatOf(m, scale))), `${name}: coloured against the other rounds’ averages`);
  if (page.totalRow) {
    // (On Value difference the totals are differences, signed as its cells are: 2026-10-22.)
    const totals = page.totalRow.cells.map((c) => Number(c.v.replace('−', '-').replace('+', '')));
    const mean = r1(totals.reduce((s, v) => s + v, 0) / totals.length);
    eq(a.total && [a.total.index, a.total.v, a.total.heat, a.total.boxed, a.total.team],
      [1, said === 'tenthSigned' ? sv(mean) : mean.toFixed(1), '', false, false], `${name}: in the totals row it is the mean of the team totals`);
  } else {
    eq(a.total, null, `${name}: no totals row, so nothing of Avg in one`);
  }
  eq(a.count, 1 + rounds + (page.totalRow ? 1 : 0), `${name}: and nothing else on the board is an Avg cell`);
  return means;
}

// --------------------------------------------------- the card's page half
// player-card.js draws the card; each page that shows one carries its rules.
// Without them the card is an unstyled block at the foot of the document —
// measured in WebKit at 393px on 2026-10-08: its top was at y=1458 of a 659px
// window, so a tap on a name appeared to do nothing.
{
  const html = readFileSync(path.join(REPO, 'draft.html'), 'utf8');
  const rule = (sel) => (html.match(new RegExp(`\\n\\s*${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`)) || [])[1] || '';
  ok(/position: fixed/.test(rule('.tipcard')) && /pointer-events: none/.test(rule('.tipcard')), 'the page pins the player card to the window');
  ok(/bottom: 0/.test(rule('.tipcard.sheet')) && /pointer-events: auto/.test(rule('.tipcard.sheet')), 'and, on a touch screen, to its foot as a sheet');
}

// ---------------------------------------------------------------------- demo
{
  const r = run('demo');
  ok(!r.boot, 'demo: boots', r.boot);
  if (!r.boot) {
    const f = r.first;
    ok(r.ok, 'demo: settles on the sample');
    eq(r.fetches, [], 'demo: not one request');
    eq(r.errors, [], 'demo: no errors');
    eq([f.badge, f.source, f.mainHidden, f.explainHidden], ['Demo', ['demo'], false, false], 'demo: the badge, the switch, and the draft on the page');
    eq([f.reviewHidden, f.roomHidden], [false, true], 'demo: "Our draft" is the view the page opens on');
    ok(/^Demo League · Snake · 160 picks · 13 weeks played$/.test(f.sub), 'demo: the line under the heading', f.sub);
    eq(f.status, '', 'demo: nothing in the status line');
    eq([f.teams.length, f.heads.length, f.boardRows, f.cells.length], [10, 12, 17, 160], 'demo: ten teams (after the round and its average), the totals and sixteen rounds, 160 picks on the board');
    eq(f.heads[0], 'Rd', 'demo: the round column');
    eq(f.heads.slice(2), f.teams.map((t) => t[1]), 'demo: a column a team, in the picker’s order');
    eq(f.cells.slice(0, 10).map((c) => c.went.split(' ')[0]), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], 'demo: round one runs 1-10');
    eq(f.cells.slice(10, 20).map((c) => c.went.split(' ')[0]), ['20', '19', '18', '17', '16', '15', '14', '13', '12', '11'], 'demo: round two snakes back');
    // (The sample league's Value is made in memory, so its "vs worth now" is on Value.)
    // 2026-10-22 (brief: Draft "Value now" unknown shows "—", not 0.0, and adds
    // nothing): a sample man with no number in any week left is a dash, no
    // colour. Every other pick has its difference, on the heat scale.
    const known = (c) => c.d !== '—';
    ok(f.cells.every((c) => c.card && c.name && (/^[+−]?\d+\.\d$/.test(c.d) || c.d === '—')) && f.cells.filter(known).length >= f.cells.length * 0.75,
      'demo: every pick has a name with a card and a difference in Value (a dash only when his Value is unknown)', `${f.cells.length} cells, ${f.cells.filter(known).length} with a number`);
    ok(new Set(f.cells.map((c) => c.heat)).size >= 5 && f.cells.filter(known).every((c) => c.heat), 'demo: the board is on the heat scale, in several steps');
    const tot = f.totalRow;
    eq(tot && [tot.index, tot.label, tot.cells.map((c) => c.team)], [0, 'Value', f.teams.map((t) => t[0])], 'demo: the row of team totals is the first under the headings, a number a team');
    ok(tot && tot.cells.every((c) => /^[+−]?\d+\.\d$/.test(c.v)), 'demo: each a Value difference, signed', tot && tot.cells.map((c) => c.v).join(' '));
    ok(tot && new Set(tot.cells.map((c) => c.heat)).size >= 3, 'demo: coloured against the other teams', tot && tot.cells.map((c) => c.heat).join(' '));
    eq([f.team, f.mineHead, f.mineTeams, f.mineCells], [f.teams[0][0], [f.teams[0][0]], [f.teams[0][0]], 17], 'demo: the first team is picked and its column marked, its total with it');
    checkAvg(f, 'demo, Avg', printed, 'tenthSigned', 16);
    ok(/Avg is each round’s average across teams\./.test(f.note), 'demo: how it works says what Avg is', f.note);
    eq([r.picked.avg, r.byBoard.avg], [f.avg, f.avg], 'demo: picking a team leaves the Avg column as it was');
    eq(f.tableHeads, ['Player', 'Pick', 'Season', '+/−', 'Start'], 'demo: a snake has no Paid column');
    eq([f.table.length, f.sorted], [16, ['+/−']], 'demo: the team’s sixteen picks, sorted by the difference');
    const knownRows = f.table.filter((t) => t.cells[3] !== '—');
    const diffs = knownRows.map((t) => Number(t.cells[3].replace('−', '-')));
    ok(diffs.every((d, i) => i === 0 || diffs[i - 1] >= d), 'demo: biggest steal first, biggest miss last', diffs.join(','));
    ok(f.table.every((t) => t.card) && knownRows.every((t) => t.why), 'demo: every row has a card, and every row with a number a preview');
    eq(f.tiles.map((t) => [t.k, t.v]), [['Best steal', sv(diffs[0])], ['Biggest miss', sv(diffs[diffs.length - 1])]], 'demo: the two tiles are the table’s ends');
    ok(f.table.every((t) => /^\d+\.\d$/.test(t.cells[2]) || (t.cells[2] === '—' && t.cells[3] === '—')), 'demo: Season is their Value over the season (a dash when unknown)', f.table.slice(0, 4).map((t) => t.cells[2]).join(' '));
    eq(f.tiles.map((t) => t.pid), [knownRows[0].pid, knownRows[knownRows.length - 1].pid], 'demo: and name those two men');
    ok(f.table.every((t) => f.cells.find((c) => c.pid === t.pid && c.team === f.team && c.d === t.cells[3])), 'demo: the table and the board agree on every pick');
    eq(f.titles, 0, 'demo: no `title` on a cell (a phone would open it over the preview)');
    // "their", not "his", since Tim's 2026-11-10 "Make all language reffering
    // to other users non-binary (their, them, etc.)" (fb819ea). No "his/him/he"
    // may come back into the note.
    ok(/smoothed line/.test(f.note) && /read at their pick/.test(f.note) && !/Rank/.test(f.note) && !/drafted again today/.test(f.note) &&
      !/\b(?:he|his|him)\b/i.test(f.note),
      'demo: how it works is said under the fold — the line, read at their pick — without the auction’s line', f.note);

    const p = r.picked;
    eq([p.team, p.mineHead, p.mineTeams, p.mineCells], [f.teams[3][0], [f.teams[3][0]], [f.teams[3][0]], 17], 'demo: picking a team moves the mark to its column');
    eq(p.totalRow && p.totalRow.cells.filter((c) => c.mine).map((c) => c.team), [f.teams[3][0]], 'demo: and to its total');
    ok(p.table.length === 16 && p.table[0].pid !== f.table[0].pid, 'demo: and lists its picks');
    eq(p.cells, f.cells, 'demo: the board itself does not change');
    eq(r.byBoard.team, f.teams[6][0], 'demo: a team’s heading on the board picks it too');
    eq(r.byBoard.mineHead, [f.teams[6][0]], 'demo: and marks it');
    eq([r.room.reviewHidden, r.room.roomHidden], [true, false], 'demo: the switch shows the draft room');
    eq([r.back.reviewHidden, r.back.roomHidden], [false, true], 'demo: and back');
    eq(r.prefs['draft.team.demo'], Number(f.teams[6][0]), 'demo: the team is remembered');

    // THE PREVIEWS (2026-10-08, docs/previews-plan.md).
    eq([f.oldPop, f.goNames], [false, 0], 'demo: no popover of the page’s own, and every name is marked as one a click follows');
    eq(r.headCard && [r.headCard.cls, r.headCard.head], ['tipcard statcard', f.teams[6][1]], 'demo: a team’s heading on the board opens that team’s card');
    eq(r.headCard && r.headCard.rows.map((x) => x[0].replace(/(Avg|Best steal|Biggest miss).*/, '$1')),
      ['Record', 'Avg', 'Week 14 proj', 'Best steal', 'Biggest miss'], 'demo: its record, its average, this week, and its draft’s two ends');
    ok(r.headCard && /^Avg\d+(st|nd|rd|th) of 10$/.test(r.headCard.rows[1][0]), 'demo: the average says where it stands', r.headCard && r.headCard.rows[1][0]);
    eq([r.headWent, r.nameWent], ['', ''], 'demo: the sample’s teams and men go nowhere on a click');
    eq(r.headSheet && [r.headSheet.cls, r.headSheet.link, r.headSheet.close], ['tipcard statcard sheet', null, true], 'demo: a finger gets the same card as a sheet, with no link');
  }
}

// ----------------------------------------------------------- the draft room
{
  const r = run('room');
  ok(!r.boot, 'room: boots', r.boot);
  if (!r.boot) {
    const n = (s) => Number(String(s).replace('−', '-').replace('+', ''));
    /** Do a card's rows come to its bold line? (The first row, less the rest.) */
    const adds = (c) => Boolean(c && c.total.length) &&
      Math.abs(c.rows.reduce((a, x) => a + n(x[x.length - 1]), 0) - n(c.total[c.total.length - 1])) < 0.01;
    const { board: b, cells: c, previews: v, results: z } = r;
    ok(r.entered, 'room: a practice draft opens');
    eq([r.fetches, r.errors], [[], []], 'room: not one request, no errors');
    eq(r.pastHidden, true, 'room: no league connected, no “Your weeks so far” (the room is as it was)');

    // HEADINGS: a one-line title each, and no others.
    const titled = (o) => Object.entries(o).filter(([, t]) => t).map(([k]) => k);
    eq([titled(r.heads.board), titled(r.heads.wait), titled(r.heads.lineup)],
      [['ADP', 'vs repl.', 'Lasts'], ['Cost of waiting', 'Chasing it'], ['Edge']], 'room: the six headings that needed one have a title');
    ok(Object.values({ ...r.heads.board, ...r.heads.wait, ...r.heads.lineup }).every((t) => t.length < 70 && !/\n/.test(t)), 'room: each one line');

    // THE BOARD.
    eq([b.rows, b.carded, b.tabStops, b.titled], [120, 120, 0, 0], 'room: all 120 rows open a card on the name, Proj, vs repl. and Lasts — no tab stops, no title beside a card');
    ok(b.allHeat && b.projHeat >= 5 && b.vorpHeat >= 5, 'room: Proj and vs repl. are on the red/green scale, in several steps', [b.projHeat, b.vorpHeat]);
    // (The scale is the whole board's; the worst of the 120 rows shown is red, not always the reddest.)
    eq([b.vorpTop, /^heat-dn-[2-4]$/.test(b.vorpLow), b.otherHeat], ['heat-up-4', true, 0], 'room: the best vs repl. is the greenest, the worst shown is red, and no other column is coloured');

    // A NAME: who he is, his three figures, and every note (the Why column has room for one).
    ok(v.name && v.name.head.startsWith(`${c.name} · ${c.pos}`), 'room: a name opens his card', v.name && v.name.head);
    eq(v.name && v.name.rows.slice(0, 3).map((x) => x[0]), ['Proj', 'ADP', 'Bye'], 'room: Proj, ADP, bye');
    eq(v.name && v.name.rows[0][1], c.proj, 'room: the projection the board prints');
    // (A man who is hurt has an Injury row between the two.)
    ok(v.name && v.name.rows.length > 3 && v.name.rows.slice(3).some((x) => x[0] === c.why && x[1] === '') &&
      v.name.rows.slice(3).every((x) => x[1] === '' || x[0] === 'Injury'),
      'room: and all his notes, the Why column’s among them', v.name && v.name.rows);
    eq(v.why, v.name, 'room: the Why cell opens the same card');
    eq([v.name && v.name.link, v.name && v.name.went, r.sheet && r.sheet.sheet, r.sheet && r.sheet.link], [null, '', true, null],
      'room: on the built-in pool it links nowhere, with a mouse or as a finger’s sheet');
    eq(r.sheet && r.sheet.rows, v.name && v.name.rows, 'room: the sheet is the same card');

    // THE NUMBERS.
    ok(adds(v.vorp), 'room: vs repl. is Proj less the replacement at his position', v.vorp);
    eq(v.vorp && [v.vorp.rows[0], v.vorp.rows[1][0], n(v.vorp.total[1])], [['Proj', c.proj], `Replacement ${c.pos}`, n(c.vorp)], 'room: and comes to the cell');
    ok(v.vorp && /of \d+ · avg -?[\d.]+ for the board$/.test(v.vorp.foot), 'room: with where it stands on the board', v.vorp && v.vorp.foot);
    ok(v.proj && new RegExp(`of \\d+ · avg [\\d.]+ for ${c.pos}s on the board$`).test(v.proj.foot) && v.proj.rows[0][1] === c.proj,
      'room: Proj says where he stands at his position', v.proj && v.proj.foot);
    eq(v.lasts && [v.lasts.rows.map((x) => x[0]).slice(0, 3), v.lasts.total], [['ADP', 'Your next pick', 'Picks before it'], ['Lasts', c.lasts]],
      'room: Lasts is his ADP against the picks before your next one');
    eq(r.pick.vorp && r.pick.vorp.total[1], r.pick.pcVorp, 'room: the pick card’s own vs repl. opens its breakdown');
    ok(r.pick.name && r.pick.name.rows.length >= 3, 'room: and its name his card');
    ok(r.wait && adds(r.wait.card) && r.wait.card.total[1] === r.wait.cost, 'room: Cost of waiting is the best now less what is expected later', r.wait);
    ok(r.wait && r.wait.best && r.wait.best.head.startsWith(r.wait.bestName), 'room: Best now opens that man');

    // THE RESULTS.
    ok(z.done && z.picks === 16, 'room: sixteen picks finish the draft', [z.done, z.picks]);
    eq(z.grade && z.grade.head, `Grade ${z.badge}`, 'room: the grade opens what it is made of');
    ok(adds(z.grade) && z.grade.rows[0][0] === 'Your lineup' && z.grade.rows[1][0] === 'League average', 'room: your lineup less the league’s average', z.grade);
    // The line states the total to the whole point and the card to a tenth: two
    // roundings of ONE number, so they sit within 0.55 of each other. (Until
    // 2026-11-30 this rounded the card's tenth again: a total of 2023.46 reads
    // "2023" on the line and "2023.5" on the card, and Math.round(2023.5) is
    // 2024 — a failure about one practice draft in twenty.)
    const stated = z.sub && /lineup: (\d+) points/.exec(z.sub);
    ok(z.grade && stated && Math.abs(Number(stated[1]) - n(z.grade.rows[0][1])) <= 0.55, 'room: the lineup the page states', [z.sub, z.grade && z.grade.rows[0]]);
    ok(z.grade && /^\d+(st|nd|rd|th) of 10 · best [\d.]+$/.test(z.grade.foot), 'room: and the finish', z.grade && z.grade.foot);
    ok(adds(z.edge.card) && n(z.edge.card.total[1]) === n(z.edge.cell) && z.edge.card.rows[0][1] === z.edge.proj && z.edge.card.head.startsWith(z.edge.name),
      'room: Edge is his projection less the league average at the slot', z.edge);
    ok(z.man && z.man.head.startsWith(z.edge.name) && z.man.link === null, 'room: a name in the lineup opens his card');
    ok(z.heat.length === 10 && z.heat.every(Boolean) && /up/.test(z.heat[0]) && /dn/.test(z.heat[9]) && z.otherHeat === 0,
      'room: Starting lineup is on the scale across the ten teams, best green and worst red', z.heat);
    ok(z.team.card && z.team.card.rows.length === 9 && adds(z.team.card) && Math.round(n(z.team.card.total[2])) === n(z.team.cell),
      'room: and opens that team’s nine starters, which come to it', z.team);
    ok(z.team.card && /of 10 · league avg [\d.]+$/.test(z.team.card.foot), 'room: with where it stands', z.team.card && z.team.card.foot);
    ok(!/\bSD\b|z-score|standard dev|step \d of/i.test(JSON.stringify([v, r.pick, r.wait, z])), 'room: no card speaks of the scale’s workings');
  }
}

// ---------------------------------------------------------------------- live
{
  const r = run('live');
  ok(!r.boot, 'live: boots', r.boot);
  if (!r.boot) {
    const want = expected(RAW);
    const f = r.first;
    ok(r.ok, 'live: settles on the league');
    eq(r.errors, [], 'live: no errors');
    eq(r.fetches, [], 'live: nothing went to ESPN around the stubs');
    eq([f.badge, f.source, f.status], ['Live', ['live'], ''], 'live: the badge and the switch');
    eq(f.sub, 'The Keeper League · Auction · 170 picks · 4 weeks played', 'live: the line under the heading');

    // WHAT IT COST. Cold: the draft once, and one read a week for the 19 men nobody holds.
    eq([r.cold.draft, r.cold.players, r.cold.playerIds], [1, 17, 17 * 19], 'live, cold: the draft once, and seventeen reads of 19 dropped men');
    eq([r.keptLeague, r.keptPicks, r.keptWeeks], ['1241838-2026', 170, 17], 'live: the draft and those weeks are kept in this browser');
    eq([r.warm.draft, r.warm.players], [1, 17], 'live, warm: neither is asked for again');
    eq(r.again.cells, f.cells, 'live, warm: and the board is the same board');
    run.plain = f;

    // THE BOARD against js/draft-review.js on the same fixtures: all 170.
    eq([f.heads.length, f.boardRows, f.cells.length], [12, 17, 170], 'live: ten teams (after the round and its average), seventeen rows, 170 picks');
    eq(f.heads.slice(2), want.draft.order.map(nameOfTeam), 'live: the columns are ESPN’s draft order');
    const wrong = f.cells.filter((c) => {
      const w = want.byId.get(c.pid);
      return !w || c.d !== signed(w.diff) || c.went !== `$${w.bid} ${w.position === 'DST' ? 'D/ST' : w.position}` || String(w.teamId) !== c.team;
    });
    eq(wrong.slice(0, 3), [], 'live: every cell’s price, position, team and difference');
    const board = R.boardOf(want.draft);
    eq(f.cells.map((c) => c.pid), board.rows.flat().map((p) => String(p.playerId)), 'live: each team’s column runs dearest first');
    const hub = f.cells.find((c) => c.name === 'C. Hubbard');
    const ach = f.cells.find((c) => c.name === 'D. Achane');
    eq([hub && hub.went, hub && hub.d, hub && hub.heat], ['$1 RB', '+125', 'heat-up-4'], 'live: Hubbard, $1, +125, the top of the scale');
    eq([ach && ach.went, ach && ach.d, ach && ach.heat], ['$44 RB', '−151', 'heat-dn-4'], 'live: Achane, $44, −151, the bottom of it');

    // THE TEAM: the saved "my team" (8) is the one picked.
    const t8 = R.teamReview(want.rv.rows, 8);
    eq([f.team, f.mineHead, f.mineCells], ['8', ['8'], 17], 'live: my team is picked and marked');
    eq(f.tableHeads, ['Player', 'Paid', 'Rank', 'Now', '+/−'], 'live: an auction’s columns');
    eq(f.table.map((t) => t.pid).sort(), t8.picks.map((p) => String(p.playerId)).sort(), 'live: its seventeen picks');
    const rowWrong = f.table.filter((t) => {
      const w = want.byId.get(t.pid);
      return t.cells[1] !== `$${w.bid}` || t.cells[2] !== String(w.at) || t.cells[3] !== String(w.now) || t.cells[4] !== signed(w.diff);
    });
    eq(rowWrong, [], 'live: every row’s price, rank, worth now and difference');
    eq(f.tiles.map((t) => [t.k, t.v, t.pid]), [
      ['Best steal', signed(t8.steal.diff), String(t8.steal.playerId)],
      ['Biggest miss', signed(t8.miss.diff), String(t8.miss.playerId)],
    ], 'live: the two tiles');
    ok(/Rank/.test(f.note) && /price/.test(f.note), 'live: how it works explains the auction’s Rank');
    // NO VALUE LINES for this league (the stub hands none): nothing of Value is drawn.
    eq([f.totalRow, /drafted again today/.test(f.note), /smoothed|Expected value/.test(f.note)], [null, true, false], 'live, no lines: no row of totals, and the place-based words');
    // …AND THE AVG COLUMN averages those place-based numbers, in whole places as they are printed.
    const lm = checkAvg(f, 'live, no lines, Avg', (c) => want.byId.get(c.pid).diff, 'whole', 17);
    ok(lm.every((m) => m !== null) && f.avg.rows.every((c) => c && /^[+−]?\d+$/.test(c.v)) && new Set(f.avg.rows.map((c) => c && c.v)).size >= 5,
      'live, no lines, Avg: seventeen whole numbers, not all alike', f.avg.rows.map((c) => c && c.v).join(' '));
    ok(/Avg is each round’s average across teams\./.test(f.note), 'live, no lines: how it works says what Avg is', f.note);
    eq(r.seven.avg, f.avg, 'live: picking another team leaves the Avg column as it was');

    // THE PREVIEW.
    const top = want.byId.get(f.table[0].pid);
    eq(r.pop && r.pop.cls, 'tipcard statcard', 'live: a number opens its preview as the shared stat card');
    eq(r.cardsMeta, { oldPop: false, titles: 0, goNames: 0 }, 'live: no popover of the page’s own, no `title` beside a card, every name follows a click');
    ok(r.pop && /^(Highest|Lowest|\d+(st|nd|rd|th) (highest|lowest)) of 170 picks$/.test(r.pop.foot), 'live: and says where the difference stands among the 170 picks', r.pop && r.pop.foot);
    eq([r.whyWent, r.pop && r.pop.close], ['', false], 'live: a mouse’s card has no Close and a click on the number goes nowhere');
    eq(r.sheet && [r.sheet.cls, r.sheet.rows, r.sheet.close, r.sheet.link], ['tipcard statcard sheet', r.pop && r.pop.rows, true, null], 'live: a finger gets the same rows as a sheet with a Close');

    // THE CONNECTORS.
    eq(r.nameWent, `waivers.html?player=${r.namePid}`, 'live: a click on a name goes to him on Players');
    const t3 = R.teamReview(want.rv.rows, 3);
    const short = (x) => x.name.replace(/^(\S)\S*\s+/, '$1. ');
    eq(r.headCard && [r.headCard.head, r.headCard.rows.map((x) => x[0].replace(/^(Avg).*/, '$1'))],
      [nameOfTeam(3), ['Record', 'Avg', 'Week 5 proj', `Best steal${short(t3.steal)}`, `Biggest miss${short(t3.miss)}`]],
      'live: a team’s heading opens its card — record, average, this week, its best steal and biggest miss');
    eq(r.headCard && r.headCard.rows.slice(3).map((x) => x[1]), [signed(t3.steal.diff), signed(t3.miss.diff)], 'live: with those two differences');
    eq([r.headFirst, r.headPicked, Boolean(r.headStill)], ['', '3', true], 'live: a click on a heading picks that team, and its card stays');
    eq(r.headSecond, 'analysis.html?team=3#rosterDetail', 'live: a click on the team already picked goes to its roster on Analysis');
    eq([r.sheetPicked, r.headSheet && r.headSheet.link], ['5', ['Open roster →', 'analysis.html?team=5#rosterDetail']], 'live: a tap picks the team and its sheet carries the link');
    eq(r.pop && r.pop.head, `${top.name} · ${top.position === 'DST' ? 'D/ST' : top.position}`, 'live: headed by the man');
    eq(r.pop && r.pop.rows, [
      ['Points so far', fmt(top.soFar)], ['Projected rest', fmt(top.rest)], ['Paid', `$${top.bid}`],
      ['Price rank', String(top.at)], ...(top.keeper ? [['Keeper', 'Yes']] : []), ['Worth now', `Pick ${top.now}`],
      [top.diff > 0 ? 'Steal' : 'Miss', signed(top.diff)],
    ], 'live: points so far, projected rest, paid, price rank, worth now, and the difference');
    eq(r.shut, null, 'live: a click elsewhere shuts it');
    eq(r.boardPop && r.boardPop.rows, r.pop && r.pop.rows, 'live: his number on the board opens the same preview');
    eq(r.afterEsc, null, 'live: Escape shuts it');

    // ANOTHER TEAM, then the sample and back.
    const t7 = R.teamReview(want.rv.rows, 7);
    eq([r.seven.team, r.seven.mineHead, r.seven.table.length], ['7', ['7'], 17], 'live: team 7 picked');
    eq(r.seven.tiles.map((t) => t.pid), [String(t7.steal.playerId), String(t7.miss.playerId)], 'live: its own steal and miss');
    eq(r.prefs['draft.team.1241838-2026'], 7, 'live: remembered for this league');
    ok(r.okDemo && r.sample.badge === 'Demo' && r.sample.cells.length === 160, 'live: the switch goes to the sample');
    ok(r.okWarm && r.again.badge === 'Live' && r.again.team === '7', 'live: and back, to the team that was picked');
  }
}

// ----------------------------------------------- against the preseason rank
// Tim, 2026-10-08: "show where they were drafted relative to where they were
// ranked at the start of the season … if Jahmar gibbs was drafted 5th, then his
// number should show +4, because he was ranked #1".
{
  const r = run('pre');
  ok(!r.boot, 'pre: boots', r.boot);
  if (!r.boot) {
    const RK = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-ranks-1241838-2026.json'), 'utf8')).ranks;
    const draft = R.parseDraft(RAW);
    const base = expected(RAW);
    const players = new Map(base.rv.rows.map((x) => [x.playerId, { name: x.name, position: x.position, soFar: x.soFar, rest: x.rest, total: x.total }]));
    const rv = R.reviewDraft({ draft, players, slots: [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], teams: 10, ranks: RK });
    const byId = new Map(rv.rows.map((x) => [String(x.playerId), x]));
    ok(r.ok, 'pre: settles on the league');
    eq(r.errors, [], 'pre: no errors');
    eq(r.fetches, [], 'pre: nothing went to ESPN around the stubs');
    eq([r.swNow, r.swPre], [{ hidden: false, on: ['now'] }, { hidden: false, on: ['pre'] }], 'pre: the switch opens on worth now and moves');
    eq([r.cold.ranks, r.cold.rankIds, r.keptRanks], [1, 170, 170], 'pre: the ranks are read once, for the 170 drafted, and kept');
    eq([r.afterSwitch.ranks, r.warm.ranks, r.warm.draft], [1, 1, 1], 'pre: the switch asks ESPN for nothing, and neither does coming back');
    eq(r.now.cells.map((c) => c.d), [...r.now.cells].map((c) => signed(base.byId.get(c.pid).diff)), 'pre: before the switch the board is on worth now');

    const wrong = r.pre.cells.filter((c) => c.d !== signed(byId.get(c.pid).preDiff));
    eq(wrong.slice(0, 3), [], 'pre: every cell of the board is drafted-at less the preseason place');
    eq(r.pre.cells.map((c) => [c.pid, c.went]), r.now.cells.map((c) => [c.pid, c.went]), 'pre: the same men in the same places at the same prices');
    ok(r.pre.cells.some((c, i) => c.d !== r.now.cells[i].d), 'pre: and the numbers did change');
    const gibbs = rv.rows.find((x) => x.name === 'Jahmyr Gibbs');
    const cell = r.pre.cells.find((c) => c.pid === String(gibbs.playerId));
    eq([gibbs.pre, cell && cell.d], [1, signed(gibbs.at - 1)], 'pre: Gibbs, ranked 1, shows where he went less one');
    ok(new Set(r.pre.cells.map((c) => c.heat)).size >= 5 && r.pre.cells.every((c) => c.heat), 'pre: on the heat scale, in several steps');
    checkAvg(r.pre, 'pre, Avg', (c) => byId.get(c.pid).preDiff, 'whole', 17);
    ok(r.pre.avg.rows.some((c, i) => c && r.now.avg.rows[i] && c.v !== r.now.avg.rows[i].v), 'pre, Avg: and it changed with the view', r.pre.avg.rows.map((c) => c && c.v).join(' '));
    eq(r.back.avg, r.now.avg, 'pre, Avg: and comes back with it');

    const t8 = R.teamReview(rv.rows, 8, 'preDiff');
    eq(r.pre.tableHeads, ['Player', 'Paid', 'Rank', 'Pre', '+/−'], 'pre: the column is Pre');
    eq(r.now.tableHeads, ['Player', 'Paid', 'Rank', 'Now', '+/−'], 'pre: and was Now');
    const rowWrong = r.pre.table.filter((t) => {
      const w = byId.get(t.pid);
      return t.cells[2] !== String(w.at) || t.cells[3] !== String(w.pre) || t.cells[4] !== signed(w.preDiff);
    });
    eq(rowWrong, [], 'pre: every row’s rank, preseason place and difference');
    eq(r.pre.tiles.map((t) => [t.k, t.v, t.pid]), [
      ['Biggest slide', signed(t8.steal.preDiff), String(t8.steal.playerId)],
      ['Biggest reach', signed(t8.miss.preDiff), String(t8.miss.playerId)],
    ], 'pre: the two tiles are the team’s ends on this difference');
    ok(/ESPN ranked/.test(r.pre.note) && !/drafted again today/.test(r.pre.note), 'pre: how it works explains Pre, not Now', r.pre.note);
    run.plainPreNote = r.pre.note;

    const top = byId.get(r.popPid);
    eq(r.pop && r.pop.rows, [
      ['Paid', `$${top.bid}`], ['Price rank', String(top.at)], ...(top.keeper ? [['Keeper', 'Yes']] : []),
      ['ESPN preseason rank', String(top.espnRank)], ['Among players drafted', String(top.pre)],
      [top.preDiff > 0 ? 'Later than ranked' : top.preDiff < 0 ? 'Earlier than ranked' : 'As ranked', signed(top.preDiff)],
    ], 'pre: a number opens what it is made of — paid, price rank, ESPN’s rank, the place, the difference');
    ok(r.pop && /of 170 picks$/.test(r.pop.foot), 'pre: and where it stands among the 170', r.pop && r.pop.foot);
    const t3 = R.teamReview(rv.rows, 3, 'preDiff');
    eq(r.headCard && r.headCard.rows.slice(3).map((x) => [x[0].replace(/^(Biggest (?:slide|reach)).*/, '$1'), x[1]]),
      [['Biggest slide', signed(t3.steal.preDiff)], ['Biggest reach', signed(t3.miss.preDiff)]], 'pre: a team’s card carries its two ends on this difference');

    eq(r.prefsPre['draft.compare'], 'pre', 'pre: the view is remembered');
    ok(r.sample.cells.length === 160 && r.sample.cells.every((c) => /^[+−]?\d+$/.test(c.d)), 'pre: the sample has preseason ranks of its own');
    eq(r.again.cells.map((c) => c.d), r.pre.cells.map((c) => c.d), 'pre: back on the league, still against the preseason rank');
    eq(r.back.cells.map((c) => c.d), r.now.cells.map((c) => c.d), 'pre: and the switch goes back to worth now');
    eq(r.prefsBack['draft.compare'], undefined, 'pre: which is not stored, being the default');
  }
}

// ------------------------------------------------- vs worth now, on Value
// Tim, 2026-10-09: "Instead of basing the "vs worth now" on position in the
// draft, base it off of their current value - their expected value based on
// their rank in the draft. … Additionally I want you to display the total value
// of all the player's that that user drafted at the top as a row above the
// first round picks below their name."
{
  const VAL = await import('./draft-stub-value.mjs');
  const RK = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-ranks-1241838-2026.json'), 'utf8')).ranks;
  const plain = expected(RAW);
  const draft = R.parseDraft(RAW);
  const players = new Map(plain.rv.rows.map((x) => [x.playerId, { name: x.name, position: x.position, soFar: x.soFar, rest: x.rest, total: x.total }]));
  const rv = R.reviewDraft({ draft, players, slots: [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], teams: 10, ranks: RK, worth: VAL.WORTH });
  const byId = new Map(rv.rows.map((x) => [String(x.playerId), x]));
  // On Value difference the totals add up the differences (Tim, 2026-10-22:
  // "change what number is being added up depending if it's on value
  // difference, expected value, or value now").
  const totals = R.teamValues(rv.rows, 'valueDiff');
  const achane = rv.rows.find((x) => x.name === "De'Von Achane");
  const gibbs = rv.rows.find((x) => x.name === 'Jahmyr Gibbs');
  const r = run('value', { FF_VALUE: JSON.stringify(VAL.VALUES), DR_CARDS: `${gibbs.playerId},${achane.playerId}` });
  ok(!r.boot, 'value: boots', r.boot);
  if (!r.boot) {
    const f = r.first;
    ok(r.ok, 'value: settles on the league');
    eq([r.errors, r.fetches], [[], []], 'value: no errors, and nothing went to ESPN around the stubs');
    eq([r.cold.draft, r.cold.players, r.cold.ranks], [1, 17, 1], 'value: it asks ESPN for no more than the page did before');
    ok(!(String(achane.playerId) in VAL.VALUES.players) && String(gibbs.playerId) in VAL.VALUES.players, 'value: (Achane is on nobody’s squad, so the league’s figures do not have him; Gibbs is)');

    // THE BOARD: every difference is his Value today less the line at his price's rank.
    eq(f.cells.length, 170, 'value: 170 picks on the board');
    eq(f.cells.filter((c) => c.d !== sv(byId.get(c.pid).valueDiff)).slice(0, 3), [], 'value: every cell’s difference, to the tenth');
    eq(f.cells.map((c) => [c.pid, c.went]), run.plain.cells.map((c) => [c.pid, c.went]), 'value: the same men in the same places at the same prices');
    ok(f.cells.some((c, i) => c.d !== run.plain.cells[i].d), 'value: and the numbers are not the place-based ones');
    ok(new Set(f.cells.map((c) => c.heat)).size >= 5 && f.cells.every((c) => c.heat), 'value: on the heat scale, in several steps');
    const ach = f.cells.find((c) => c.pid === String(achane.playerId));
    eq([ach.went, ach.d, ach.heat], ['$44 RB', sv(achane.valueDiff), 'heat-dn-4'], 'value: Achane, $44 and dropped, is the bottom of the scale');
    ok(achane.valueNow < 0.5 && achane.valueDiff < -5, 'value: (worth next to nothing over the season against about seven expected)', [achane.expected, achane.valueNow]);

    // THE ROW OF TOTALS, between the headings and round one.
    const tot = f.totalRow;
    eq(tot && [tot.index, tot.label], [0, 'Value'], 'value: the totals are the first row under the team names');
    eq(f.boardRows, 18, 'value: one row more than the seventeen rounds');
    eq(tot && tot.cells.map((c) => [c.team, c.v]), draft.order.map((id) => [String(id), sv(totals.get(id))]), 'value: each team’s total is the sum of the seventeen differences it drafted, signed as they are');
    eq(f.cells.slice(0, 10).map((c) => c.team), draft.order.map(String), 'value: and round one comes straight after it');
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const heatOfTeam = (id) => tot.cells.find((c) => c.team === String(id)).heat;
    ok(/^heat-up/.test(heatOfTeam(sorted[0][0])) && /^heat-dn/.test(heatOfTeam(sorted[9][0])), 'value: the best total is green and the worst red', tot.cells.map((c) => c.heat).join(' '));
    eq([tot.cells.filter((c) => c.mine).map((c) => c.team), f.mineCells], [['8'], 18], 'value: the picked team’s mark runs through its total');

    // THE TEAM.
    const t8 = R.teamReview(rv.rows, 8, 'valueDiff');
    eq(f.tableHeads, ['Player', 'Paid', 'Rank', 'Season', '+/−', 'Start'], 'value: the same columns, Start last');
    // START AVG worked out here off the fixture's own finished weeks.
    const startWrong = f.table.filter((t) => t.cells[5] !== startSaid(VAL, t.pid).replace(/ .*/, ''));
    eq([startWrong.map((t) => [t.pid, t.cells[5]]), f.table.some((t) => t.cells[5] !== '—')], [[], true], 'value: every row’s Start avg, the figure alone');
    ok(/Start is their average score in finished weeks projected at or above/.test(f.note) && /not a forecast/.test(f.note), 'value: how it works says what Start is', f.note);
    ok(!/Start is/.test(run.plain.note || ''), 'value: and not without the lines');
    eq([f.goal && f.goal.hidden, f.perfectHidden], [true, true], 'value: an auction has no Perfect draft, so no goal switch either');
    const rowWrong = f.table.filter((t) => {
      const w = byId.get(t.pid);
      return t.cells[1] !== `$${w.bid}` || t.cells[2] !== String(w.at) || t.cells[3] !== w.valueNow.toFixed(1) || t.cells[4] !== sv(w.valueDiff);
    });
    eq([f.table.length, rowWrong], [17, []], 'value: every row’s price, rank, Value today and difference');
    eq(f.tiles.map((t) => [t.k, t.v, t.pid]), [
      ['Best steal', sv(t8.steal.valueDiff), String(t8.steal.playerId)],
      ['Biggest miss', sv(t8.miss.valueDiff), String(t8.miss.playerId)],
    ], 'value: the two tiles are the team’s ends on this difference');
    const t7 = R.teamReview(rv.rows, 7, 'valueDiff');
    eq(r.seven.tiles.map((t) => t.pid), [String(t7.steal.playerId), String(t7.miss.playerId)], 'value: another team’s own two');
    eq(r.seven.cells, f.cells, 'value: and the board does not change');

    // THE PREVIEW adds up: expected, today, the difference.
    const top = byId.get(r.popPid);
    eq(r.pop && r.pop.rows, [
      ['Paid', `$${top.bid}`], ['Price rank', String(top.at)], ...(top.keeper ? [['Keeper', 'Yes']] : []),
      ['Expected value', top.expected.toFixed(1)], ['Season value', top.valueNow.toFixed(1)],
      ['Start avg', startSaid(VAL, top.playerId)],
      [top.valueDiff > 0 ? 'Steal' : top.valueDiff < 0 ? 'Miss' : 'Even', sv(top.valueDiff)],
    ], 'value: a number opens paid, price rank, expected value, season value and the difference');
    ok(r.pop && /of 170 picks$/.test(r.pop.foot), 'value: and where it stands among the 170', r.pop && r.pop.foot);
    const t3 = R.teamReview(rv.rows, 3, 'valueDiff');
    eq(r.headCard && r.headCard.rows.slice(3).map((x) => [x[0].replace(/^(Best steal|Biggest miss).*/, '$1'), x[1]]),
      [['Best steal', sv(t3.steal.valueDiff)], ['Biggest miss', sv(t3.miss.valueDiff)]], 'value: a team’s card carries its two ends on Value');
    ok(/smoothed line/.test(f.note) && /read at their price rank/.test(f.note) && /Rank/.test(f.note) && !/drafted again today/.test(f.note) && !/\b(?:he|his|him)\b/i.test(f.note), 'value: how it works explains the line, and the auction’s Rank', f.note);

    // THE CARDS: a man on a squad is looked up; a man nobody holds is handed in.
    // (The card keeps the site's own Value — the weeks left — not the page's season figure.)
    eq(r.cards, { [gibbs.playerId]: `Value ${VAL.cardOf(gibbs.playerId).toFixed(1)}`, [achane.playerId]: 'Value 0.0' }, 'value: a player’s card opens with his Value, held or dropped');
    ok(VAL.cardOf(gibbs.playerId).toFixed(1) !== gibbs.valueNow.toFixed(1), 'value: (which is not his season figure, so the card is seen to keep its own)', [VAL.cardOf(gibbs.playerId), gibbs.valueNow]);

    // THE OTHER VIEW is the one it was, with the totals still over it.
    eq(r.pre.cells.filter((c) => c.d !== signed(byId.get(c.pid).preDiff)).slice(0, 3), [], 'value: "vs preseason rank" is still drafted-at less the preseason place');
    eq([r.pre.tableHeads, r.pre.tiles.map((t) => t.k)], [['Player', 'Paid', 'Rank', 'Pre', '+/−', 'Start'], ['Biggest slide', 'Biggest reach']], 'value: with its own column and tiles');
    ok(/ESPN ranked/.test(r.pre.note) && !/smoothed/.test(r.pre.note), 'value: and its own words');
    // ITS ROW OF TOTALS adds up each man's OWN preseason Value (Tim, 2026-10-09:
    // "for the "vs preseason rank" setting, put the value at the top … as what
    // it was proj to be based on preseason predictions (which is different than
    // the preseason expected value we talked about before)").
    const VV = await import(moduleUrl('js/value.js'));
    const preTotals = R.teamValues(rv.rows, 'valuePre');
    const byHand = (id) => Math.round(rv.rows.filter((x) => x.teamId === id)
      .reduce((a, x) => a + (VAL.BASE.lines[x.position] ? VV.valueOf(VAL.BASE, x.position, VAL.preOf(x.playerId)) ?? 0 : 0), 0) * 10) / 10;
    const pt = r.pre.totalRow;
    eq(pt && [pt.index, pt.label], [0, 'Value'], 'value, pre: the row of totals stays where it was, under the same label');
    eq(pt && pt.cells.map((c) => [c.team, c.v]), draft.order.map((id) => [String(id), byHand(id).toFixed(1)]),
      'value, pre: each team’s total is the sum of its seventeen men’s own preseason Values');
    eq(draft.order.map((id) => preTotals.get(id)), draft.order.map(byHand), 'value, pre: (which is what js/draft-review.js adds up)');
    ok(pt && pt.cells.every((c, i) => c.v !== tot.cells[i].v), 'value, pre: and every one differs from the total today', pt && pt.cells.map((c) => c.v).join(' '));
    const lineSum = (id) => Math.round(rv.rows.filter((x) => x.teamId === id).reduce((a, x) => a + x.expected, 0) * 10) / 10;
    ok(pt && pt.cells.some((c) => c.v !== lineSum(Number(c.team)).toFixed(1)), 'value, pre: nor is it the smoothed line’s expected value added up');
    const preSorted = [...preTotals.entries()].sort((a, b) => b[1] - a[1]);
    const preHeat = (id) => pt.cells.find((c) => c.team === String(id)).heat;
    ok(pt && /^heat-up/.test(preHeat(preSorted[0][0])) && /^heat-dn/.test(preHeat(preSorted[9][0])), 'value, pre: coloured on the totals shown — the best preseason total green, the worst red', pt && pt.cells.map((c) => c.heat).join(' '));
    // (Since 2026-10-22 the fill moved today's totals so the two share their
    // first and last team; the check is that the ORDERS differ somewhere.)
    ok(preSorted.some(([id], i) => id !== sorted[i][0]), 'value, pre: (the two rankings of teams are not the same one)',
      `${preSorted.map((x) => x[0]).join(',')} v ${sorted.map((x) => x[0]).join(',')}`);
    ok(/Value on the board adds up each drafted player’s preseason Value\./.test(r.pre.note), 'value, pre: how it works says what the row adds up', r.pre.note);
    ok(run.plainPreNote && !/preseason Value/.test(run.plainPreNote), 'value, pre: and says nothing of it for a league with no lines');
    const ptop = byId.get(r.prePopPid);
    eq(r.prePop && r.prePop.rows, [
      ['Paid', `$${ptop.bid}`], ['Price rank', String(ptop.at)], ...(ptop.keeper ? [['Keeper', 'Yes']] : []),
      ['ESPN preseason rank', String(ptop.espnRank)], ['Among players drafted', String(ptop.pre)],
      ['Preseason value', ptop.valuePre.toFixed(1)],
      ['Start avg', startSaid(VAL, ptop.playerId)],
      [ptop.preDiff > 0 ? 'Later than ranked' : ptop.preDiff < 0 ? 'Earlier than ranked' : 'As ranked', signed(ptop.preDiff)],
    ], 'value, pre: a number’s preview carries his own preseason Value');
    eq([r.back.cells, r.back.totalRow], [f.cells, tot], 'value: and the switch comes back to Value, its totals with it');
  }
}

// ------------------------------------------- the four views of the switch
// Tim, 2026-10-09: "Could you also add a expected value and value now tab in
// the draft room along with the vs worth now and vs preseason rank tabs? Also
// rename the worth now tab to value difference and the vs preseason rank to
// rank difference."
{
  const VAL = await import('./draft-stub-value.mjs');
  const H = await import(moduleUrl('js/heat.js'));
  const RK = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-ranks-1241838-2026.json'), 'utf8')).ranks;
  const plain = expected(RAW);
  const draft = R.parseDraft(RAW);
  const players = new Map(plain.rv.rows.map((x) => [x.playerId, { name: x.name, position: x.position, soFar: x.soFar, rest: x.rest, total: x.total }]));
  const rv = R.reviewDraft({ draft, players, slots: [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], teams: 10, ranks: RK, worth: VAL.WORTH });
  const byId = new Map(rv.rows.map((x) => [String(x.playerId), x]));
  const gibbs = rv.rows.find((x) => x.name === 'Jahmyr Gibbs');
  const FOUR = [['now', 'Value difference'], ['exp', 'Expected value'], ['val', 'Season value'], ['pre', 'Rank difference']];
  const ENV = { FF_VALUE: JSON.stringify(VAL.VALUES) };
  /** A team's sum of one figure, added up here pick by pick. */
  const sumOf = (id, key) => (Math.round(rv.rows.filter((x) => x.teamId === id).reduce((a, x) => a + x[key], 0) * 10) / 10).toFixed(1);
  const heatWant = (key) => {
    const scale = H.heatScale(rv.rows.map((x) => x[key]));
    return (pid) => (H.heatOf(byId.get(pid)[key], scale).cls.match(/heat-(?:up|dn)-\d|heat-0/) || [''])[0];
  };

  const r = run('views', ENV);
  ok(!r.boot, 'views: boots', r.boot);
  if (!r.boot) {
    ok(r.ok, 'views: settles on the league');
    eq([r.errors, r.fetches], [[], []], 'views: no errors, and nothing went to ESPN around the stubs');
    eq(r.opened.compare.labels, FOUR.map(([k, said]) => [k, said, false]), 'views: four tabs — Value difference, Expected value, Season value, Rank difference');
    eq([r.opened.compare.on, r.opened.cells.filter((c) => c.d !== sv(byId.get(c.pid).valueDiff)).slice(0, 3)], [['now'], []], 'views: it opens on Value difference, as it did');
    eq([r.calls.draft, r.calls.ranks], [1, 1], 'views: and no tab asks ESPN for anything');

    // EACH NEW VIEW: one figure, on the board, in its totals, in the team's table and tiles.
    const VIEW = [
      ['exp', r.exp, 'expected', 'valueNow', ['Player', 'Paid', 'Rank', 'Season', 'Expected', 'Start'], r.expHead],
      ['val', r.val, 'valueNow', 'expected', ['Player', 'Paid', 'Rank', 'Expected', 'Season', 'Start'], r.valHead],
    ];
    for (const [k, v, key, other, heads, headCard] of VIEW) {
      const f = v.page;
      ok(v.there, `${k}: the tab is on the switch`);
      eq([f.compare.on, v.pref], [[k], k], `${k}: it lights, and is remembered`);
      eq([f.cells.length, f.cells.filter((c) => c.d !== byId.get(c.pid)[key].toFixed(1)).slice(0, 3)], [170, []], `${k}: every cell of the board is his ${key}, one decimal, unsigned`);
      const g = f.cells.find((c) => c.pid === String(gibbs.playerId));
      eq(g && g.d, gibbs[key].toFixed(1), `${k}: Gibbs’s cell prints his ${key}`);
      eq(f.cells.map((c) => [c.pid, c.went]), r.opened.cells.map((c) => [c.pid, c.went]), `${k}: the same men in the same places at the same prices`);
      const want = heatWant(key);
      eq(f.cells.filter((c) => c.heat !== want(c.pid)).slice(0, 3), [], `${k}: every cell is coloured on the figure shown, against every pick`);
      ok(f.cells.some((c, i) => c.heat !== r.opened.cells[i].heat), `${k}: which is not the colour its difference had`);
      const tot = f.totalRow;
      eq(tot && [tot.index, tot.label], [0, 'Value'], `${k}: the totals stay the first row, under the same label`);
      eq(tot && tot.cells.map((c) => [c.team, c.v]), draft.order.map((id) => [String(id), sumOf(id, key)]), `${k}: each team’s total is the sum of the ${key} shown under it`);
      const ranked = draft.order.map((id) => [id, Number(sumOf(id, key))]).sort((a, b) => b[1] - a[1]);
      const heatOfTeam = (id) => tot.cells.find((c) => c.team === String(id)).heat;
      ok(tot && /^heat-up/.test(heatOfTeam(ranked[0][0])) && /^heat-dn/.test(heatOfTeam(ranked[9][0])), `${k}: the best total green and the worst red`, tot && tot.cells.map((c) => c.heat).join(' '));

      // THE TEAM: the pair of figures, the one shown last and sorted on, high to low.
      eq([f.tableHeads, f.sorted], [heads, [heads[4]]], `${k}: the table keeps its columns, its last under “${heads[4]}” and sorted on`);
      const rowWrong = f.table.filter((t) => {
        const w = byId.get(t.pid);
        return t.cells[1] !== `$${w.bid}` || t.cells[2] !== String(w.at) || t.cells[3] !== w[other].toFixed(1) || t.cells[4] !== w[key].toFixed(1);
      });
      eq([f.table.length, rowWrong], [17, []], `${k}: every row’s price, rank, ${other} and ${key}`);
      const shown = f.table.map((t) => Number(t.cells[4]));
      ok(shown.every((n, i) => i === 0 || shown[i - 1] >= n), `${k}: highest first`, shown.join(' '));
      const mine = rv.rows.filter((x) => x.teamId === 8);
      const hi = Math.max(...mine.map((x) => x[key]));
      const lo = Math.min(...mine.map((x) => x[key]));
      eq(f.tiles.map((t) => [t.k, t.v]), [['Highest', hi.toFixed(1)], ['Lowest', lo.toFixed(1)]], `${k}: the two tiles are the team’s highest and lowest`);
      ok(f.tiles.every((t, i) => byId.get(t.pid).teamId === 8 && byId.get(t.pid)[key] === [hi, lo][i]), `${k}: each naming a man of its own who has that figure`, f.tiles.map((t) => t.pid));
      const three = rv.rows.filter((x) => x.teamId === 3).map((x) => x[key]);
      eq(headCard && headCard.rows.slice(3).map((x) => [x[0].replace(/^(Highest|Lowest).*/, '$1'), x[1]]),
        [['Highest', Math.max(...three).toFixed(1)], ['Lowest', Math.min(...three).toFixed(1)]], `${k}: a team’s card carries the same two ends`);
      ok(/smoothed line/.test(f.note) && /Value over the whole season/.test(f.note) && /scores for weeks played, projections for weeks to come/.test(f.note) && !/Above zero/.test(f.note), `${k}: how it works explains both figures and no difference`, f.note);
    }
    ok(/Value on the board adds up expected value for every player a team drafted\./.test(r.exp.page.note), 'exp: how it works says what its totals add up', r.exp.page.note);
    ok(/Value on the board adds up Season for every player a team drafted\./.test(r.val.page.note), 'val: and so does Season value', r.val.page.note);
    ok(r.exp.page.cells.some((c, i) => c.d !== r.val.page.cells[i].d) && r.exp.page.totalRow.cells.every((c, i) => c.v !== r.val.page.totalRow.cells[i].v), 'views: (the two new views are not the same numbers)');

    // THE AVG COLUMN, in each of the four views: the mean of what that view's cells show.
    {
      const fig = (key) => (c) => byId.get(c.pid)[key];
      const m = {
        now: checkAvg(r.opened, 'now, Avg', fig('valueDiff'), 'tenthSigned', 17),
        exp: checkAvg(r.exp.page, 'exp, Avg', fig('expected'), 'tenth', 17),
        val: checkAvg(r.val.page, 'val, Avg', fig('valueNow'), 'tenth', 17),
        pre: checkAvg(r.pre.page, 'pre (with Value), Avg', fig('preDiff'), 'whole', 17),
      };
      const shown = [r.opened, r.exp.page, r.val.page, r.pre.page].map((p) => (p.avg ? p.avg.rows.map((c) => c && c.v).join(' ') : ''));
      eq(new Set(shown).size, 4, 'views, Avg: the column changes with every view');
      ok(m.now.some((x) => x !== null && Math.abs(x * 10 - Math.round(x * 10)) > 1e-6), 'views, Avg: (the means are not round tenths themselves — they are rounded only to be printed)');
      // Round one's men are worth far more than the last round's, and were expected to be.
      ok(m.val[0] > 5 && m.val[16] < 1.5 && m.exp[0] > m.exp[16] + 5, 'views, Avg: round one averages well above the last round, today and as expected', [m.val[0], m.val[16], m.exp[0], m.exp[16]]);
      const va = r.val.page.avg;
      ok(va && va.rows.length === 17 && va.rows[0] && /^heat-up/.test(va.rows[0].heat) && /^heat-dn/.test(va.rows[16].heat), 'val, Avg: round one green, the last round red', va && va.rows.map((c) => c && c.heat).join(' '));
      eq([Boolean(r.exp.page.avg.total && va.total && r.exp.page.avg.total.v !== va.total.v), r.back.page.avg], [true, r.opened.avg], 'views, Avg: its totals cell follows the view too, and Value difference comes back as it opened');
      ok(/Avg is each round’s average across teams\./.test(r.opened.note) && [r.exp.page, r.val.page, r.pre.page].every((p) => /Avg is each round’s average across teams\./.test(p.note)),
        'views: how it works says what Avg is, in all four');
      // THE REST OF THE BOARD: take the column out and every row is the round, then a cell a team.
      const less = r.opened.boardLessAvg || '';
      const trs = less.match(/<tr[\s\S]*?<\/tr>/g) || [];
      eq([/dr-avg/.test(less), trs.length, trs.filter((tr) => (tr.match(/<t[dh][ >]/g) || []).length !== 11).length], [false, 19, 0],
        'views, Avg: without it each of the board’s nineteen rows is the round and ten teams, as before');
    }

    // THE PREVIEW still explains the difference: it is what joins the three Value views.
    const top = byId.get(r.expPopPid);
    eq(r.expPop && r.expPop.rows, [
      ['Paid', `$${top.bid}`], ['Price rank', String(top.at)], ...(top.keeper ? [['Keeper', 'Yes']] : []),
      ['Expected value', top.expected.toFixed(1)], ['Season value', top.valueNow.toFixed(1)],
      ['Start avg', startSaid(VAL, top.playerId)],
      [top.valueDiff > 0 ? 'Steal' : top.valueDiff < 0 ? 'Miss' : 'Even', sv(top.valueDiff)],
    ], 'exp: a number opens paid, price rank, expected value, season value and the difference');

    // THE TWO OLD VIEWS, under their new names.
    eq([r.pre.page.compare.on, r.pre.pref], [['pre'], 'pre'], 'views: Rank difference is stored as it always was');
    eq(r.pre.page.cells.filter((c) => c.d !== signed(byId.get(c.pid).preDiff)).slice(0, 3), [], 'views: and is still drafted-at less the preseason place');
    eq([r.pre.page.tableHeads, r.pre.page.tiles.map((t) => t.k)], [['Player', 'Paid', 'Rank', 'Pre', '+/−', 'Start'], ['Biggest slide', 'Biggest reach']], 'views: with its own column and tiles');
    eq([r.back.page.compare.on, r.back.pref], [['now'], undefined], 'views: Value difference is not stored, being the default');
    eq([r.back.page.cells, r.back.page.totalRow, r.back.page.table, r.back.page.tiles, r.back.page.tableHeads, r.back.page.note],
      [r.opened.cells, r.opened.totalRow, r.opened.table, r.opened.tiles, ['Player', 'Paid', 'Rank', 'Season', '+/−', 'Start'], r.opened.note], 'views: and comes back exactly as it opened');
  }

  // REMEMBERED: a page opened with a choice stored — a new one, and the old 'pre'.
  const ke = run('views', { ...ENV, DR_COMPARE: 'exp' });
  ok(!ke.boot, 'views, kept exp: boots', ke.boot);
  if (!ke.boot) {
    eq([ke.ok, ke.errors, ke.opened.compare.on], [true, [], ['exp']], 'views, kept: a page opened with Expected value stored opens on it');
    eq(ke.opened.cells.filter((c) => c.d !== byId.get(c.pid).expected.toFixed(1)).slice(0, 3), [], 'views, kept: every cell his expected value');
  }
  const kp = run('views', { ...ENV, DR_COMPARE: 'pre' });
  ok(!kp.boot, 'views, kept pre: boots', kp.boot);
  if (!kp.boot) {
    eq([kp.ok, kp.errors, kp.opened.compare.on], [true, [], ['pre']], 'views, kept: the old stored “pre” still lands on Rank difference');
    eq(kp.opened.cells.filter((c) => c.d !== signed(byId.get(c.pid).preDiff)).slice(0, 3), [], 'views, kept: with its numbers');
  }

  // NO LINES (no FF_VALUE): the two new tabs have nothing to show.
  for (const stored of ['val', 'exp']) {
    const n = run('views', { DR_COMPARE: stored });
    ok(!n.boot, `views, no lines (${stored}): boots`, n.boot);
    if (n.boot) continue;
    eq([n.ok, n.errors], [true, []], `views, no lines (${stored}): settles without an error`);
    eq(n.opened.compare.labels, [['now', 'Value difference', false], ['exp', 'Expected value', true], ['val', 'Season value', true], ['pre', 'Rank difference', false]],
      `views, no lines (${stored}): the two new tabs are hidden`);
    eq(n.opened.compare.on, ['now'], `views, no lines (${stored}): a stored new view falls back to Value difference`);
    eq([n.opened.cells.length, n.opened.cells.filter((c) => c.d !== signed(plain.byId.get(c.pid).diff)).slice(0, 3), n.opened.totalRow],
      [170, [], null], `views, no lines (${stored}): which is the place-based board it was, with no totals`);
    eq([n.opened.tableHeads, n.opened.tiles.map((t) => t.k)], [['Player', 'Paid', 'Rank', 'Now', '+/−'], ['Best steal', 'Biggest miss']], `views, no lines (${stored}): its table and tiles too`);
  }

  // AN EMPTY SLOT IS LEFT OUT OF ITS ROW'S AVERAGE: the same league, two teams
  // a pick short, so the last row has eight men and two empty slots.
  {
    const { shortPicks } = await import('./draft-stub-espn.mjs');
    const raw = JSON.parse(JSON.stringify(RAW));
    raw.draftDetail.picks = shortPicks(raw.draftDetail.picks);
    const d2 = R.parseDraft(raw);
    const rv2 = R.reviewDraft({ draft: d2, players, slots: [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], teams: 10, ranks: RK, worth: VAL.WORTH });
    const by2 = new Map(rv2.rows.map((x) => [String(x.playerId), x]));
    const s = run('short', { ...ENV, DR_SHORT: '1' });
    ok(!s.boot, 'short: boots', s.boot);
    if (!s.boot) {
      eq([s.ok, s.errors, s.now.cells.length, s.empty.slice(-1), s.empty.slice(0, -1).some(Boolean)], [true, [], 168, [2], false],
        'short: 168 picks on the board, and two empty slots in its last row only');
      const mn = checkAvg(s.now, 'short, Value difference, Avg', (c) => by2.get(c.pid).valueDiff, 'tenthSigned', 17);
      const mv = checkAvg(s.val, 'short, Value now, Avg', (c) => by2.get(c.pid).valueNow, 'tenth', 17);
      const last = s.val.cells.filter((c) => c.row === 16).map((c) => by2.get(c.pid).valueNow);
      eq([last.length, (s.val.avg.rows[16] || {}).v], [8, r1(last.reduce((a, v) => a + v, 0) / 8).toFixed(1)], 'short, Avg: the last row is the mean of its eight men');
      ok(r1(last.reduce((a, v) => a + v, 0) / 10) !== r1(mv[16]) && mn[16] !== null, 'short, Avg: which is not what counting the two empty slots as 0 would print', [mv[16], last.reduce((a, v) => a + v, 0) / 10]);
    }
  }

  // THE BOARD AT ITS FULL HEIGHT (Tim, 2026-10-09: "extend the draft board down
  // so you don't have to scroll in the box itself"). There is no layout here,
  // so this reads the stylesheet: the board's own box must lift the height cap
  // every other `.table-scroll` has, by a rule no phone rule can outrank.
  if (!r.boot) {
    eq(r.opened.boardBox, ['table-scroll', 'panelBoard'], 'board: it sits in the board panel’s own scroll box');
    const css = readFileSync(path.join(REPO, 'css/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
    const lifts = rules.filter(([sel, body]) => sel.split(',').some((s) => /^#panelBoard\s+\.table-scroll$/.test(s.trim())) && /max-height:\s*none/.test(body));
    ok(lifts.length >= 1, 'board: that box has no height cap, so every round is on the page and nothing scrolls up and down inside it', lifts.length);
    const caps = rules.filter(([sel, body]) => /#panelBoard|\.dr-board|#draftBoard/.test(sel) && /max-height:(?!\s*none)/.test(body));
    eq(caps.map(([sel]) => sel), [], 'board: and no other rule of the board’s puts one back');
  }
}

// ------------------------------------------------- drafted, or owned now
// Tim, 2026-10-09: "In the draft room right now there's a white highlighted box
// around the players you drafted which is just one column. Could you make a
// switch that instead boxes all the players that you currently own. Nothing
// else changes except the white boarders the highlight the players."
{
  const VAL = await import('./draft-stub-value.mjs');
  const draft = R.parseDraft(RAW);
  const RKo = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-ranks-1241838-2026.json'), 'utf8')).ranks;
  const plainO = expected(RAW);
  const rvV = R.reviewDraft({ draft, players: new Map(plainO.rv.rows.map((x) => [x.playerId, x])), slots: [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], teams: 10, ranks: RKo, worth: VAL.WORTH });
  const draftedBy = (id) => draft.picks.filter((p) => p.teamId === id).map((p) => String(p.playerId));
  const ownedBy = (id) => draft.picks.filter((p) => FX.players[p.playerId] && FX.players[p.playerId].onTeamId === id).map((p) => String(p.playerId));
  const sortS = (a) => [...a].sort();
  const r = run('own', { FF_VALUE: JSON.stringify(VAL.VALUES) });
  ok(!r.boot, 'own: boots', r.boot);
  if (!r.boot) {
    const d = r.drafted;
    const o = r.own;
    ok(r.ok, 'own: settles on the league');
    eq([r.errors, r.fetches], [[], []], 'own: no errors, and nothing went to ESPN around the stubs');
    // (The fixture is the real league: team 3 drafted 17, holds 12 of them and one man another team drafted.)
    const mine3 = draftedBy(3);
    const own3 = ownedBy(3);
    const got = own3.filter((pid) => !mine3.includes(pid));
    const gone = mine3.filter((pid) => !own3.includes(pid));
    const dropped = gone.filter((pid) => !(FX.players[pid].onTeamId > 0));
    eq([mine3.length, own3.length, got.length, gone.length, dropped.length], [17, 13, 1, 5, 3], 'own: (team 3 — 17 drafted, 13 of the drafted held now, one of them another team’s pick, five of its own gone, three of those dropped)');

    // DEFAULT: the column, exactly as before.
    eq(d.box, { hidden: false, labels: [['drafted', 'Drafted'], ['own', 'Own now'], ['perfect', 'Perfect draft']], on: ['drafted'] }, 'own: the switch is on the page, on Drafted');
    ok(d.perfectHidden === true, 'own: (an auction: no Perfect draft button, there being no pick order to re-draft)');
    eq([d.team, d.mineHead, d.mineTeams, d.mineCells], ['3', ['3'], ['3'], 18], 'own, Drafted: the team’s column is boxed as it was — its total and seventeen rounds');
    eq([d.ownPids, d.ownOther, d.boardOwn], [[], 0, false], 'own, Drafted: and no cell is boxed on its own');

    // OWN NOW: the men on its squad today, wherever they were drafted.
    eq(o.box.on, ['own'], 'own: the switch moves');
    eq(sortS(o.ownPids), sortS(own3), 'own, Own now: exactly the thirteen men on team 3’s squad today are boxed');
    ok(got.every((pid) => o.ownPids.includes(pid)) && o.cells.find((c) => c.pid === got[0]).team !== '3', 'own, Own now: the man another team drafted among them, in that team’s column', got);
    ok(gone.every((pid) => !o.ownPids.includes(pid)), 'own, Own now: and not the three it dropped nor the two now on other squads', gone);
    eq([o.mineCells, o.mineTeams, o.ownOther, o.boardOwn], [0, [], 0, true], 'own, Own now: the column is not boxed, nor its total, nor an empty cell');
    eq([o.mineHead, o.team], [['3'], '3'], 'own, Own now: the team’s heading keeps its mark, and it is still the team picked');
    // THE PICKS DO NOT CHANGE; the row of totals does (Tim, 2026-10-22), and
    // with no man on a squad whom nobody drafted there is no block under them.
    // (Drawn again, each name's card is registered again under a new number.)
    const lessTotals = (h) => h.replace(/<tr class="dr-total">[\s\S]*?<\/tr>/, '').replace(/data-tip="dr:\d+"/g, 'data-tip');
    eq(o.cells, d.cells, 'own: every cell’s text and colour is the same in the two states');
    eq(lessTotals(o.boardHtml) === lessTotals(d.boardHtml), true, 'own: the board is the same board to the letter, the box classes and the totals apart');
    eq([o.und.head, o.und.rows], [null, []], 'own: (no undrafted man on a squad here, so no Not drafted block)');
    eq([o.avg.rows.length, [...o.avg.rows, ...d.avg.rows, o.avg.total, d.avg.total, o.avg.head, d.avg.head].filter((c) => !c || c.boxed).length],
      [17, 0], 'own: the Avg column is there and boxed in neither state');
    // STEALS & MISSES FOLLOW THE SWITCH (Tim, 2026-10-22: "base it off the
    // players that are selected out of the three different types of player
    // selections, not just the ones that were drafted by that user").
    eq(o.sub, d.sub, 'own: the line under the heading is untouched');
    eq([sortS(d.table.map((x) => x.pid)), sortS(o.table.map((x) => x.pid))], [sortS(mine3), sortS(own3)],
      'own: Steals & misses lists the seventeen it drafted on Drafted, the thirteen it holds on Own now');
    {
      const rowsOf = (pids) => rvV.rows.filter((x) => pids.includes(String(x.playerId)));
      const ends = (pids) => {
        const xs = rowsOf(pids);
        const hi = xs.reduce((a, x) => (a === null || x.valueDiff > a.valueDiff ? x : a), null);
        const lo = xs.reduce((a, x) => (a === null || x.valueDiff < a.valueDiff ? x : a), null);
        return [hi && hi.valueDiff > 0 ? [String(hi.playerId), sv(hi.valueDiff)] : null, lo && lo.valueDiff < 0 ? [String(lo.playerId), sv(lo.valueDiff)] : null];
      };
      const tilesOf = (pg) => pg.tiles.map((t) => (t.pid ? [t.pid, t.v] : null));
      eq([tilesOf(d), tilesOf(o)], [ends(mine3), ends(own3)], 'own: its best steal and biggest miss are of the men on show in each state');
      ok(JSON.stringify(tilesOf(d)) !== JSON.stringify(tilesOf(o)) || JSON.stringify(ends(mine3)) === JSON.stringify(ends(own3)), 'own: (and they differ here when the men do)');
    }
    const sumBy = (team, key, ownNow) => sv(Math.round(rvV.rows.filter((x) => (ownNow ? FX.players[x.playerId].onTeamId : x.teamId) === team)
      .reduce((a, x) => a + x[key], 0) * 10) / 10);
    eq(d.totalRow.cells.map((c) => [c.team, c.v]), draft.order.map((id) => [String(id), sumBy(id, 'valueDiff', false)]), 'own, Drafted: each total adds up the differences of the men a team drafted');
    eq(o.totalRow.cells.map((c) => [c.team, c.v]), draft.order.map((id) => [String(id), sumBy(id, 'valueDiff', true)]), 'own, Own now: each total adds up the differences of the men a team holds today');
    ok(o.totalRow.cells.some((c, i) => c.v !== d.totalRow.cells[i].v), 'own: (which are not the drafted totals)');
    ok(/adds up \+\/− for every player a team has now\./.test(o.note) && /adds up \+\/− for every player a team drafted\./.test(d.note), 'own: how it works says whose players the totals add up', o.note);
    eq([r.afterSwitch, r.warm.draft, r.warm.players, r.warm.ranks], [r.cold, r.cold.draft, r.cold.players, r.cold.ranks], 'own: the switch asks nothing of anybody, and nor does the rest');
    eq(r.prefsOwn['draft.box'], 'own', 'own: the choice is remembered');

    // ANOTHER TEAM: the boxes follow it.
    eq([r.one.team, sortS(r.one.ownPids), r.one.mineCells, r.one.mineHead], ['1', sortS(ownedBy(1)), 0, ['1']], 'own: picking team 1 boxes its men instead');
    eq(r.one.cells, d.cells, 'own: and the board does not change');
    eq([r.three.team, sortS(r.three.ownPids)], ['3', sortS(own3)], 'own: a heading on the board picks its team, boxes and all');
    eq([sortS(r.pre.ownPids), r.pre.mineCells, r.pre.box.on], [sortS(own3), 0, ['own']], 'own: the other comparison redraws the board with the same men boxed');
    // (The sample's squads change hands too: by week 14 a team holds some of its sixteen picks, not all.)
    // (The sample's own pickups, if any, are boxed too, under the last round: they are not its picks.)
    const sampleUnd = r.sample.und.rows.flatMap((row) => row.cells.filter((c) => !c.empty).map((c) => c.pid));
    const sampleDrafted = r.sample.ownPids.filter((pid) => !sampleUnd.includes(pid));
    ok(r.sample.box.on[0] === 'own' && sampleDrafted.length > 0 && sampleDrafted.length < 16 && r.sample.mineCells === 0,
      'own: on the sample, the men its picked team still holds', [r.sample.box.on, sampleDrafted.length, r.sample.mineCells]);
    eq([sortS(r.again.ownPids), r.again.box.on, r.again.mineCells], [sortS(own3), ['own'], 0], 'own: and back on the league it is still Own now');
    eq([r.back.box.on, r.back.ownPids, r.back.mineCells, r.back.mineTeams, r.back.boardOwn], [['drafted'], [], 18, ['3'], false], 'own: Drafted puts the column’s box back');
    eq(r.prefsBack['draft.box'], undefined, 'own: which is not stored, being the default');
  }
  const k = run('ownKept', { FF_VALUE: JSON.stringify(VAL.VALUES) });
  ok(!k.boot, 'own, kept: boots', k.boot);
  if (!k.boot) {
    eq([k.ok, k.errors, k.page.box && k.page.box.on, sortS(k.page.ownPids), k.page.mineCells], [true, [], ['own'], sortS(ownedBy(3)), 0],
      'own, kept: a page opened with the choice stored opens on Own now');
  }
  const e = run('empty', { DR_EMPTY: '1' });
  ok(!e.boot, 'empty: boots', e.boot);
  if (!e.boot) {
    eq([e.ok, e.errors, e.page.status, e.page.mainHidden, e.compareHidden], [true, [], 'No draft yet.', true, true], 'empty: a league that has not drafted shows no draft');
    eq(e.page.box && e.page.box.hidden, true, 'empty: and no box switch');
  }
}

// ------------------------------------- the totals, and the men nobody drafted
// Tim, 2026-10-22: "make sure that if the selection is on drafted, then it
// calculates the total value of the players the user drafted, but if it's on
// own now, it calculates the total value of the players that the user
// currently owns. Also change what number is being added up depending if it's
// on value difference, expected value, or value now. also because the players
// that user currently owns might've been undrafted, list them at the very
// bottom under that user's collumn bellow the last round of the draft."
{
  const VAL = await import('./draft-stub-value.mjs');
  const { UNDRAFTED } = await import('./draft-stub-undrafted.mjs');
  const VV = await import(moduleUrl('js/value.js'));
  const RK = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-ranks-1241838-2026.json'), 'utf8')).ranks;
  const draft = R.parseDraft(RAW);
  const plain = expected(RAW);
  const rv = R.reviewDraft({ draft, players: new Map(plain.rv.rows.map((x) => [x.playerId, x])), slots: [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], teams: 10, ranks: RK, worth: VAL.WORTH });
  const r1x = (v) => Math.round(v * 10) / 10;
  // The men nobody drafted, worked out here: nothing was expected of them.
  const und = Object.entries(UNDRAFTED).map(([id, p]) => {
    const now = VAL.VALUES_UNDRAFTED.players[id].value;
    return { playerId: Number(id), teamId: p.onTeamId, name: p.name, position: p.position, valueNow: now, expected: 0, valueDiff: r1x(now), valuePre: VV.valueOf(VAL.BASE, p.position, VAL.preOf(Number(id))) };
  });
  const ownerOf = (x) => (x.playerId in UNDRAFTED ? UNDRAFTED[x.playerId].onTeamId : FX.players[x.playerId].onTeamId);
  /** A team's total of one figure, added up here man by man. */
  const sum = (team, key, own) => r1x((own ? [...rv.rows, ...und].filter((x) => ownerOf(x) === team) : rv.rows.filter((x) => x.teamId === team))
    .reduce((a, x) => a + (x[key] ?? 0), 0));
  const KEY = { now: 'valueDiff', exp: 'expected', val: 'valueNow', pre: 'valuePre' };
  const said = (k, v) => (k === 'now' ? sv(v) : v.toFixed(1));

  ok(und.length === 20 && und.some((x) => x.valueNow > 1) && und.every((x) => typeof x.valuePre === 'number'), 'totals: (20 men nobody drafted, some worth something today, each with a preseason Value)',
    und.map((x) => `${x.name} ${x.valueNow}`).join(', '));
  const r = run('totals', { FF_VALUE: JSON.stringify(VAL.VALUES_UNDRAFTED), DR_UNDRAFTED: '1' });
  ok(!r.boot, 'totals: boots', r.boot);
  if (!r.boot) {
    ok(r.ok, 'totals: settles on the league');
    eq([r.errors, r.fetches], [[], []], 'totals: no errors, and nothing went to ESPN around the stubs');
    eq([r.calls.draft, r.calls.players, r.calls.ranks], [1, 17, 1], 'totals: no more reads than before — the men nobody drafted come off the squads already read');

    // EVERY VIEW IN BOTH BOXES: each team's total is its own men's figure, added up.
    for (const box of ['drafted', 'own']) {
      for (const k of ['now', 'exp', 'val', 'pre']) {
        const f = r.pages[`${box}.${k}`];
        const want = draft.order.map((id) => [String(id), said(k, sum(id, KEY[k], box === 'own'))]);
        eq(f.totalRow && f.totalRow.cells.map((c) => [c.team, c.v]), want, `totals, ${box}, ${k}: each team’s total is the ${KEY[k]} of the men it ${box === 'own' ? 'holds today, drafted or not' : 'drafted'}`);
        const ranked = [...want].sort((a, b) => Number(b[1].replace('−', '-')) - Number(a[1].replace('−', '-')));
        const heat = (id) => f.totalRow.cells.find((c) => c.team === id).heat;
        ok(/^heat-up/.test(heat(ranked[0][0])) && /^heat-dn/.test(heat(ranked[9][0])), `totals, ${box}, ${k}: the best of those totals green, the worst red`, f.totalRow.cells.map((c) => c.heat).join(' '));
      }
    }
    // The four views add up four different figures, and the two boxes differ.
    for (const box of ['drafted', 'own']) {
      const rows = ['now', 'exp', 'val', 'pre'].map((k) => r.pages[`${box}.${k}`].totalRow.cells.map((c) => c.v).join(' '));
      eq(new Set(rows).size, 4, `totals, ${box}: a different row of totals in each view`);
    }
    for (const k of ['now', 'exp', 'val', 'pre']) {
      ok(r.pages[`own.${k}`].totalRow.cells.some((c, i) => c.v !== r.pages[`drafted.${k}`].totalRow.cells[i].v), `totals, ${k}: Own now is not the drafted total`);
    }
    // (Team 7 holds 9 of its drafted men and 8 nobody drafted: the gap shows.)
    ok(sum(7, 'valueNow', true) !== sum(7, 'valueNow', false), 'totals: (team 7’s two totals differ)');

    // NOT DRAFTED: under the last round, on Own now only.
    const o = r.pages['own.val'];
    const d = r.pages['drafted.val'];
    eq([d.und.head, d.und.rows.length, r.back.und.head], [null, 0, null], 'not drafted: no block on Drafted');
    const lastRound = 1 + 17; // the totals row, then seventeen rounds
    eq(o.und.head && [o.und.head.index, o.und.head.label, o.und.head.span], [lastRound, 'Not drafted', '10'], 'not drafted: a labelled row straight under the last round, across the ten teams');
    const perTeam = (id) => und.filter((x) => x.teamId === id).sort((a, b) => b.valueNow - a.valueNow || a.name.localeCompare(b.name));
    const depth = Math.max(...draft.order.map((id) => perTeam(id).length));
    eq([depth, o.und.rows.length, o.und.rows.map((x) => x.index)], [8, 8, Array.from({ length: 8 }, (_, i) => lastRound + 1 + i)], 'not drafted: as many rows as the most any team has (team 7’s eight), then the board ends');
    const shownCols = draft.order.map((id, c) => o.und.rows.map((row) => row.cells[c]).filter((x) => !x.empty));
    eq(shownCols.map((col) => col.map((x) => x.pid)), draft.order.map((id) => perTeam(id).map((x) => String(x.playerId))), 'not drafted: each man under the team that holds him, highest Value today first');
    eq(o.und.rows.flatMap((row) => row.cells.filter((x) => !x.empty && x.team !== String(UNDRAFTED[x.pid].onTeamId))), [], 'not drafted: every cell in its holder’s column');
    const all = shownCols.flat();
    eq(all.filter((x) => x.d !== VAL.seasonOf(x.pid).toFixed(1)).slice(0, 3), [], 'not drafted, Season value: each prints his Value over the season');
    eq(all.filter((x) => x.went !== ({ DST: 'D/ST' }[UNDRAFTED[x.pid].position] || UNDRAFTED[x.pid].position)), [], 'not drafted: no pick or price, his position only');
    ok(all.every((x) => x.card && x.name && x.heat), 'not drafted: every name opens his card, and every number is on the heat scale');
    eq(o.und.rows.map((x) => [x.rd, x.avg]), Array(8).fill(['', '']), 'not drafted: no round number and no average');
    // Boxed for the picked team (3): its four, as well as its drafted men it holds.
    const three = perTeam(3).map((x) => String(x.playerId));
    eq([all.filter((x) => x.own).map((x) => x.pid).sort(), three.every((pid) => o.ownPids.includes(pid))], [[...three].sort(), true], 'not drafted: the picked team’s own are boxed with the rest of its men');
    // STEALS & MISSES ON OWN NOW: the men nobody drafted are among the team's,
    // with no price and no pick (Tim, 2026-10-22: "base it off the players
    // that are selected out of the three different types of player selections").
    const und3 = o.table.filter((x) => three.includes(x.pid));
    eq([und3.length, und3.map((x) => [x.cells[1], x.cells[2]])], [three.length, three.map(() => ['—', '—'])], 'steals & misses, Own now: team 3’s men nobody drafted are in its table, no price, no pick');
    eq(d.table.filter((x) => three.includes(x.pid)), [], 'steals & misses, Drafted: and not on Drafted');
    // Each view's own figure: Value difference is his Value today (nothing was expected), Expected 0.0.
    const col = (k) => r.pages[`own.${k}`].und.rows.flatMap((row) => row.cells.filter((x) => !x.empty));
    eq(col('now').filter((x) => x.d !== sv(r1x(VAL.seasonOf(x.pid)))).slice(0, 3), [], 'not drafted, Value difference: his Value over the season, signed — nothing was expected of him');
    eq(col('exp').filter((x) => x.d !== '0.0'), [], 'not drafted, Expected value: 0.0');
    eq(col('pre').filter((x) => x.d !== '—'), [], 'not drafted, Rank difference: a dash (no pick, no rank among the drafted)');
    ok(/Players nobody drafted are listed under the last round, with an expected value of 0\./.test(r.pages['own.now'].note) && !/nobody drafted/.test(r.pages['drafted.now'].note),
      'not drafted: how it works says where they are, on Own now only', r.pages['own.now'].note);
    // THE CARDS.
    const u = und.find((x) => String(x.playerId) === r.undPid);
    eq(r.undPop && r.undPop.rows, u && [['Drafted', 'No'], ['Expected value', '0.0'], ['Season value', u.valueNow.toFixed(1)],
      ['Start avg', startSaid(VAL, u.playerId)],
      ...(u.valueDiff ? [[u.valueDiff > 0 ? 'Steal' : 'Miss', sv(u.valueDiff)]] : [['Even', sv(0)]])], 'not drafted: his number opens not drafted, expected 0, Season value and the difference');
    eq(r.undCard, u && `Value ${u.valueNow.toFixed(1)}`, 'not drafted: his name opens his card, with his Value');
    eq(r.undPop && r.undPop.foot, '', 'not drafted: and no "of 170 picks" under it, not being one');
    // The picks above are untouched by the block.
    eq(o.cells.filter((c) => !all.some((x) => x.pid === c.pid)), d.cells, 'not drafted: every pick’s cell is as it is on Drafted');
  }
}

// --------------------------------------------------------------------- cloud
{
  const r = run('cloud', { DR_CLOUD: '1' });
  ok(!r.boot, 'cloud: boots', r.boot);
  if (!r.boot) {
    ok(r.ok, 'cloud: settles');
    eq([r.calls.draft || 0, r.calls.players || 0, r.calls.squads || 0], [0, 0, 0], 'cloud: nothing is asked of ESPN — no draft, no players, no squads');
    eq(r.fetches, [], 'cloud: and nothing around the stubs');
    eq(r.errors, [], 'cloud: no errors');
    eq(r.page.status, 'The draft needs a fresh sync from your laptop. Showing demo data instead.', 'cloud: says what is missing and what brings it');
    eq([r.page.badge, r.page.source, r.page.cells.length], ['Demo', ['demo'], 160], 'cloud: over the sample draft');
  }
}

// --------------------------------------------------------------------- snake
{
  const r = run('snake', { DR_SNAKE: '1' });
  ok(!r.boot, 'snake: boots', r.boot);
  if (!r.boot) {
    const raw = JSON.parse(JSON.stringify(RAW));
    raw.settings.draftSettings.type = 'SNAKE';
    for (const p of raw.draftDetail.picks) p.bidAmount = 0;
    const want = expected(raw);
    const f = r.page;
    ok(r.ok, 'snake: settles');
    eq(r.errors, [], 'snake: no errors');
    eq(f.sub, 'The Keeper League · Snake · 170 picks · 4 weeks played', 'snake: says so');
    eq(f.tableHeads, ['Player', 'Pick', 'Now', '+/−'], 'snake: Pick, and no Paid');
    const wrong = f.cells.filter((c) => {
      const w = want.byId.get(c.pid);
      return !w || c.went.split(' ')[0] !== String(w.overall) || c.d !== signed(w.overall - w.now);
    });
    eq([f.cells.length, wrong.slice(0, 3)], [170, []], 'snake: every cell is its overall pick, and the difference is pick − worth now');
    const top = want.byId.get(f.table[0].pid);
    eq(r.pop && r.pop.rows.map((x) => x[0]), ['Points so far', 'Projected rest', 'Drafted', ...(top.keeper ? ['Keeper'] : []), 'Worth now', top.diff > 0 ? 'Steal' : 'Miss'], 'snake: the preview says Drafted, not a price');
    eq(r.pop && r.pop.rows[2], ['Drafted', `Pick ${top.overall}`], 'snake: his pick');
  }
}

// ------------------------------------------------------------- perfect draft
// Tim, 2026-10-22: "add a hypothetical "perfect draft" that automatically
// selects the most currently valuable players that you could've drafted for
// that round, and then shifts all the players down … Make the Perfect Draft a
// button next to drafted and own now." Then: "optimized only for the current
// user selected … if the user that is currently selected drafted the best …
// what would their team look like?" and "you also changed those player's
// expected value numbers entirely". The real league's men as a snake, with its
// Value known; team 3 picked; worked out here with js/draft-review.js.
{
  const VAL = await import('./draft-stub-value.mjs');
  const RK = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-ranks-1241838-2026.json'), 'utf8')).ranks;
  const raw = JSON.parse(JSON.stringify(RAW));
  raw.settings.draftSettings.type = 'SNAKE';
  for (const p of raw.draftDetail.picks) p.bidAmount = 0;
  const plain = expected(raw);
  const draft = R.parseDraft(raw);
  const players = new Map(plain.rv.rows.map((x) => [x.playerId, { name: x.name, position: x.position, soFar: x.soFar, rest: x.rest, total: x.total }]));
  const rv = R.reviewDraft({ draft, players, slots: [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], teams: 10, ranks: RK, worth: VAL.WORTH });
  const byId = new Map(rv.rows.map((x) => [String(x.playerId), x]));
  const nowOf = new Map(rv.rows.map((x) => [x.playerId, x.valueNow]));
  const orderOf = (team) => R.perfectOrder(draft.picks, (id) => nowOf.get(id), team);
  const order = orderOf(3);
  const prow = R.perfectRows(rv, order);
  const moved = order.filter((x) => x.from !== x.overall);
  const star = order.filter((x) => x.teamId === 3 && x.from !== x.overall).sort((a, b) => (b.from - b.overall) - (a.from - a.overall))[0];
  ok(star && star.from - star.overall > 1, 'perfect: (team 3 takes at least one man from further down)', star && `${star.from}→${star.overall}`);

  const r = run('perfect', { DR_SNAKE: '1', FF_VALUE: JSON.stringify(VAL.VALUES), DR_MOVED: star ? String(star.playerId) : '' });
  ok(!r.boot, 'perfect: boots', r.boot);
  if (!r.boot) {
    ok(r.ok, 'perfect: settles');
    eq([r.errors, r.fetches], [[], []], 'perfect: no errors, and nothing went to ESPN around the stubs');
    eq([r.after.draft, r.after.players, r.after.ranks], [r.before.draft, r.before.players, r.before.ranks], 'perfect: the switch asks ESPN for nothing');
    eq(r.drafted.box.labels, [['drafted', 'Drafted'], ['own', 'Own now'], ['perfect', 'Perfect draft']], 'perfect: a third button, next to Drafted and Own now');
    eq(r.pages.now.box.on, ['perfect'], 'perfect: it lights');
    eq(r.prefsPerfect['draft.box'], 'perfect', 'perfect: and is remembered');

    // POINTS EACH WEEK (Tim, 2026-11-30): every man of team 3's, on both boards, off the fixture.
    const weekSaid = (id, w) => { const wk = FX.players[id].weeks[w]; return (wk ? wk[1] ?? 0 : 0).toFixed(1); };
    for (const [k, list] of [['drafted', rv.rows], ['perfect', prow]]) {
      const t = r.played[k];
      const ids = list.filter((x) => x.teamId === 3).map((x) => String(x.playerId));
      ok(t, `played, ${k}: the table is there`);
      if (!t) continue;
      eq(t.heads, ['Player', 'Total', ...FX.finished.map(String)], `played, ${k}: a column a finished week, none to come`);
      const men = t.rows.filter((x) => x.pid);
      eq(men.map((x) => x.pid).sort(), ids.slice().sort(), `played, ${k}: team 3’s men on that board`);
      eq(men.filter((x) => x.cells.slice(2).some((c, i) => c !== weekSaid(x.pid, FX.finished[i]) && !(c === 'BYE' && weekSaid(x.pid, FX.finished[i]) === '0.0') && !(c === '—' && !FX.players[x.pid].weeks[FX.finished[i]]))).map((x) => [x.pid, x.cells]), [], `played, ${k}: each man’s real score each week`);
      FX.finished.forEach((w, i) => {
        const on = men.filter((x) => x.on.includes(i + 2));
        ok(on.length > 0 && on.length <= 10, `played, ${k}, week ${w}: a legal number of starters (${on.length})`);
        ok(Math.abs(on.reduce((a, x) => a + Number(x.cells[i + 2]), 0) - Number(t.rows[0].cells[i + 2])) < 0.6, `played, ${k}, week ${w}: the starters add up to the team’s points`, t.rows[0].cells);
      });
      eq([t.rows[0].cells[0], t.rows[1].cells[0]], [k === 'drafted' ? 'Drafted' : 'Perfect draft', 'Really scored'], `played, ${k}: the two team rows`);
    }
    ok(r.played.drafted && JSON.stringify(r.played.drafted.rows) !== JSON.stringify(r.played.perfect.rows), 'played: the perfect draft’s table is not the drafted one');

    const f = r.pages.now;
    // THE BOARD: the picked team's perfect draft, every slot filled.
    const slotOf = new Map(order.map((s) => [String(s.playerId), s]));
    const wrong = f.cells.filter((c) => {
      const s = slotOf.get(c.pid);
      return !s || c.team !== String(s.teamId) || c.went.split(' ')[0] !== String(s.overall);
    });
    eq([f.cells.length, wrong.slice(0, 3)], [170, []], 'perfect: 170 cells, each man in his slot of team 3’s perfect draft');
    const st = f.cells.find((c) => c.pid === String(star.playerId));
    eq([st && st.team, st && st.went.split(' ')[0]], ['3', String(star.overall)], `perfect: ${byId.get(String(star.playerId)).name}, taken ${star.from}th, is team 3’s at ${star.overall}`);
    // ONLY THE PICKED TEAM PICKS: every other team's men are those sliding into
    // its slots, in the order they were really taken.
    const others = draft.order.filter((id) => id !== 3).map((id) => f.cells.filter((c) => c.team === String(id)).map((c) => byId.get(c.pid).overall));
    eq(others.filter((col) => col.some((v, i) => i && v < col[i - 1])).length, 0, 'perfect: no other team re-picks — each column keeps its men in the order they were taken');
    ok(moved.every((x) => x.teamId === 3 || x.from <= x.overall), 'perfect: (and nobody but team 3’s men moves up)');
    // EVERY MAN KEEPS HIS NUMBERS: each cell, in every view, shows what it shows on Drafted.
    const said = { now: (v) => sv(v), exp: (v) => v.toFixed(1), val: (v) => v.toFixed(1), pre: (v) => signed(v) };
    const CELL = { now: 'valueDiff', exp: 'expected', val: 'valueNow', pre: 'preDiff' };
    const TOT = { now: 'valueDiff', exp: 'expected', val: 'valueNow', pre: 'valuePre' };
    const draftedD = new Map(r.drafted.cells.map((c) => [c.pid, c.d]));
    eq(f.cells.filter((c) => c.d !== draftedD.get(c.pid)).slice(0, 3), [], 'perfect: every man’s number is the one he shows on Drafted');
    for (const k of ['now', 'exp', 'val', 'pre']) {
      const pg = r.pages[k];
      eq(pg.cells.filter((c) => c.d !== said[k](byId.get(c.pid)[CELL[k]])).slice(0, 3), [], `perfect, ${k}: every cell is his own ${CELL[k]}, unchanged`);
      const tot = R.teamValues(prow, TOT[k]);
      const sayTot = (v) => (k === 'now' ? sv(v) : v.toFixed(1));
      eq(pg.totalRow && pg.totalRow.cells.map((c) => [c.team, c.v]), draft.order.map((id) => [String(id), sayTot(tot.get(id))]), `perfect, ${k}: each team’s total adds up the men now in its column`);
      eq([pg.und.head, pg.und.rows.length], [null, 0], `perfect, ${k}: no Not drafted block`);
    }
    ok(r.pages.now.totalRow.cells.some((c, i) => c.v !== r.drafted.totalRow.cells[i].v), 'perfect: the totals are not the drafted ones');
    eq([f.mineTeams, f.mineCells, f.ownPids], [['3'], 18, []], 'perfect: the picked team’s column is boxed, as on Drafted');
    // Steals & misses: its perfect picks.
    eq(f.table.map((x) => x.pid).sort(), prow.filter((x) => x.teamId === 3).map((x) => String(x.playerId)).sort(), 'perfect: Steals & misses lists its perfect-draft picks');
    eq(r.pop && r.pop.rows.slice(0, 2), [['Perfect draft', `Pick ${star.overall}`], ['Drafted', `Pick ${star.from}`]], 'perfect: a moved man’s number opens his perfect pick and his real one');
    ok(/Perfect draft/.test(f.note) && /only the selected team drafts again/.test(f.note) && /any player still on the board/.test(f.note) &&
      /in the order they really went/.test(f.note) && /keeps their numbers/.test(f.note), 'perfect: how it works says what the perfect draft is, and who may be taken', f.note);
    ok(!/\b(he|him|his)\b/i.test(f.note), 'perfect: in they/them', f.note);

    // WHAT "PERFECT" MAXIMISES (Tim, 2026-11-29: "make a couple different
    // settings on how to measure "perfect""): one switch, three goals, and the
    // figure the goal maximises for the real draft and for the perfect one.
    const G = r.goals;
    const FXP = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-players-1241838-2026.json'), 'utf8'));
    const doneW = new Set(FXP.finished);
    const menW = new Map(Object.entries(FXP.players).map(([id, p]) => [Number(id), {
      position: p.position,
      byWeek: Object.fromEntries(FXP.weeks.map((w) => {
        const [proj, act] = p.weeks[w] || [null, null];
        const score = doneW.has(w) ? act ?? 0 : null;
        return [w, { proj, act: score, counts: doneW.has(w) ? score : proj, done: doneW.has(w) }];
      })),
    }]));
    const manOf = (id) => menW.get(Number(id)) || null;
    const SLOTS = [0, 2, 2, 4, 4, 4, 6, 16, 17, 23];
    const WEEKS = R.countedWeeks ? R.countedWeeks(FXP.weeks, manOf, draft.picks.map((x) => x.playerId)) : [];
    const figOf = (ids) => R.rosterFigures(R.rosterWeeks(ids, manOf, WEEKS, SLOTS));
    const teamIds = (pg, team) => pg.cells.filter((c) => c.team === String(team)).map((c) => Number(c.pid));
    const realIds = draft.picks.filter((x) => x.teamId === 3).map((x) => x.playerId);
    const r1 = (v) => Math.round(v * 10) / 10;
    const num = (s) => Number(String(s).replace('−', '-').replace('+', ''));
    const figs = (pg) => (pg && pg.goal ? Object.fromEntries(pg.goal.figs.map(([k, , v]) => [k, v])) : {});
    const heads = (pg) => (pg && pg.goal ? pg.goal.figs.map(([k, said]) => [k, said]) : null);
    const where = (pg) => (pg ? pg.cells.map((c) => [c.pid, c.team, c.went.split(' ')[0]]) : null);

    eq([r.drafted.goal && r.drafted.goal.hidden, r.back.goal && r.back.goal.hidden, r.own.goal && r.own.goal.hidden], [true, true, true], 'goal: the switch is not there on Drafted or Own now');
    eq(G.value.goal && [G.value.goal.hidden, G.value.goal.labels, G.value.goal.on],
      [false, [['value', 'Most value', false], ['low', 'Best worst week', false], ['avg', 'Best avg week', false]], ['value']],
      'goal: on Perfect draft, one switch of three — Most value lit first');
    eq(heads(G.value), [['real', 'Drafted'], ['perfect', 'Perfect'], ['diff', '+/−']], 'goal: three figures under it — Drafted, Perfect and the difference');
    // MOST VALUE: the picks' total season value, both ways — the board's own total for the team.
    const realTot = R.teamValues(rv.rows, 'valueNow').get(3);
    const perfTot = R.teamValues(prow, 'valueNow').get(3);
    eq([figs(G.value).real, figs(G.value).perfect], [r1(realTot).toFixed(1), r1(perfTot).toFixed(1)], 'goal, Most value: the team’s total season value as drafted, and in the perfect draft');
    eq(figs(G.value).perfect, r.pages.val.totalRow.cells.find((c) => c.team === '3').v, 'goal, Most value: Perfect is the total the board prints over its column');
    ok(/Most value/.test(G.value.note) && /It is exact\./.test(G.value.note) && !/search/.test(G.value.note), 'goal, Most value: said to be exact', G.value.note);

    // THE TWO WEEKLY GOALS: searched in slices; the real board stands meanwhile.
    eq([figs(G.lowPending).real !== '…', figs(G.lowPending).perfect, figs(G.lowPending).diff], [true, '…', '…'], 'goal, Best worst week: while it is searched the real figure shows and the other two wait');
    eq(where(G.lowPending), where(r.drafted), 'goal: (and the board is the real one meanwhile)');
    eq([G.lowFound, G.avgFound], [true, true], 'goal: both searches end');
    for (const [key, said, pg] of [['low', 'Best worst week', G.low], ['avg', 'Best avg week', G.avg]]) {
      if (!pg || !pg.goal) { ok(false, `goal, ${said}: on the page`); continue; }
      const ids = teamIds(pg, 3);
      eq(pg.goal.on, [key], `goal, ${said}: it lights`);
      eq([ids.length, R.perfectLegal(draft.picks, 3, ids)], [realIds.length, true], `goal, ${said}: the roster is one the team could really have drafted`);
      const board = R.perfectBoard(draft.picks, 3, ids);
      const slot = new Map((board || []).map((s) => [String(s.playerId), s]));
      eq([pg.cells.length, pg.cells.filter((c) => !slot.get(c.pid) || c.team !== String(slot.get(c.pid).teamId) || c.went.split(' ')[0] !== String(slot.get(c.pid).overall)).slice(0, 3)],
        [170, []], `goal, ${said}: 170 cells, every other team taking the men in the order they really went`);
      eq(pg.cells.filter((c) => c.d !== draftedD.get(c.pid)).slice(0, 3), [], `goal, ${said}: every man’s number is the one on Drafted`);
      // THE FIGURE: the roster's weeks through the What if's own lineup, worked out here.
      const real = figOf(realIds)[key];
      const perfect = figOf(ids)[key];
      eq([figs(pg).real, figs(pg).perfect], [r1(real).toFixed(1), r1(perfect).toFixed(1)], `goal, ${said}: Drafted and Perfect are the two rosters’ figure`);
      eq(figs(pg).diff, sv(r1(num(figs(pg).perfect) - num(figs(pg).real))), `goal, ${said}: the difference is its two printed ends subtracted`);
      ok(perfect > real, `goal, ${said}: the perfect draft beats the real one`, [real, perfect]);
      const best = R.perfectSearch({ picks: draft.picks, teamId: 3, goal: key, manOf, weeks: WEEKS, slots: SLOTS, worthOf: (id) => nowOf.get(id), waiverOf: (pos) => (VAL.BASE.lines[pos] ? VAL.BASE.lines[pos].waiver : null) });
      eq([r1(best[key]), [...best.ids].sort((a, b) => a - b)], [r1(perfect), [...ids].sort((a, b) => a - b)], `goal, ${said}: the page’s roster is the search’s own`);
      ok(/the spots left go to the best cover for a starter\./.test(pg.note), `goal, ${said}: says what the spots left go to`, pg.note);
      ok(new RegExp(said).test(pg.note) && /best a search found, not proven best/.test(pg.note) && !/It is exact/.test(pg.note) && new RegExp(`best lineup by projection plays, for all ${WEEKS.length} weeks\.`).test(pg.note),
        `goal, ${said}: said to be the best found, not proven`, pg.note);
      const tot = R.teamValues(R.perfectRows(rv, board || []), 'valueDiff');
      eq(pg.totalRow && pg.totalRow.cells.map((c) => [c.team, c.v]), draft.order.map((id) => [String(id), sv(tot.get(id))]), `goal, ${said}: each team’s total adds up the men now in its column`);
      eq(pg.table.map((x) => x.pid).sort(), ids.map(String).sort(), `goal, ${said}: Steals & misses lists that roster`);
    }
    if (G.low && G.avg && G.low.goal && G.avg.goal) {
      const lowIds = teamIds(G.low, 3);
      const avgIds = teamIds(G.avg, 3);
      ok(figOf(lowIds).low >= figOf(avgIds).low && figOf(avgIds).avg >= figOf(lowIds).avg, 'goal: each goal’s roster is at least as good at its own figure as the other’s',
        [figOf(lowIds).low, figOf(avgIds).low, figOf(avgIds).avg, figOf(lowIds).avg]);
      ok(figOf(lowIds).low >= figOf(teamIds(G.value, 3)).low && figOf(avgIds).avg >= figOf(teamIds(G.value, 3)).avg, 'goal: and at least as good as the Most value roster’s');
      eq(G.prefsLow['draft.goal'], 'low', 'goal: the goal is remembered');
      eq([where(G.lowAgain), G.lowAgain.goal.figs], [where(G.low), G.low.goal.figs], 'goal: a goal already found comes back at once');
      eq([where(G.back), G.back.goal.on, G.back.goal.figs, G.prefsValue['draft.goal']], [where(G.value), ['value'], G.value.goal.figs, undefined], 'goal: back on Most value, as it was — and not stored, being the default');
    }

    // OPENED WITH THE GOAL STORED: Perfect draft and Best worst week from the first paint.
    const s = run('goalStored', { DR_SNAKE: '1', FF_VALUE: JSON.stringify(VAL.VALUES) });
    ok(!s.boot, 'goal, stored: boots', s.boot);
    if (!s.boot) {
      eq([s.ok, s.found, s.errors], [true, true, []], 'goal, stored: settles, the search ends, no errors');
      eq(s.opened.goal && [s.opened.goal.hidden, s.opened.goal.on, s.opened.box.on], [false, ['low'], ['perfect']], 'goal, stored: the page opens on Perfect draft, Best worst week');
      eq([where(s.page), s.page.goal && s.page.goal.figs], [where(G.low), G.low && G.low.goal && G.low.goal.figs], 'goal, stored: and finds the same draft and figures');
    }
    // ANOTHER TEAM PICKED: its own perfect draft.
    const o1 = orderOf(1);
    const slot1 = new Map(o1.map((s) => [String(s.playerId), s]));
    eq(r.one.cells.filter((c) => c.team !== String(slot1.get(c.pid).teamId) || c.went.split(' ')[0] !== String(slot1.get(c.pid).overall)).slice(0, 3), [],
      'perfect: picking team 1 redraws the board as team 1’s perfect draft');
    ok(JSON.stringify(o1.map((s) => s.playerId)) !== JSON.stringify(order.map((s) => s.playerId)), 'perfect: (which is not team 3’s)');
    eq([r.one.mineTeams, r.one.table.map((x) => x.pid).sort()], [['1'], R.perfectRows(rv, o1).filter((x) => x.teamId === 1).map((x) => String(x.playerId)).sort()], 'perfect: and its column and table are team 1’s');
    eq(r.three.cells, f.cells, 'perfect: back on team 3 (from the board’s heading), its perfect draft again');
    // Back: Own now and Drafted are as they were.
    eq(r.own.box.on, ['own'], 'perfect: Own now still works after it');
    eq(r.back.cells, r.drafted.cells, 'perfect: and Drafted puts every cell back');
    eq(r.prefsBack['draft.box'], undefined, 'perfect: Drafted is not stored, being the default');
  }
}

// ------------------------------------------- the draft room, mid-season
// Tim, 2026-11-30: "in the draft room, if you draft midway through the season,
// show what you would have scored each week if you played the player with the
// highest proj for all the weeks that have already finished."
{
  const r = run('roomWeeks');
  ok(!r.boot, 'weeks: boots', r.boot);
  if (!r.boot) {
    const FX = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-players-1241838-2026.json'), 'utf8'));
    const { demoPlayerPool } = await import(moduleUrl('js/draft-demo.js'));
    const pool = new Map(demoPlayerPool().map((x) => [x.id, x]));
    // WHAT THE BOX SHOULD SAY, worked out here plainly from the fixture. A pool
    // man is ESPN's man of the same name and position (no Jr / III).
    const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/( (jr|sr|ii|iii|iv|v))+$/, '').replace(/ /g, '');
    const byName = new Map(Object.entries(FX.players).map(([id, x]) => [`${plain(x.name)}|${x.position}`, id]));
    const lineOf = (poolId, w) => {
      const m = pool.get(poolId);
      const id = byName.get(`${plain(m.name)}|${m.pos}`);
      const wk = id === undefined ? null : FX.players[id].weeks[w];
      return wk && wk[0] !== null ? { pos: m.pos, proj: wk[0], act: wk[1] ?? 0 } : null;
    };
    // The league's lineup, filled by projection: QB, 2 RB, 3 WR, TE, D/ST, K, then one more RB/WR/TE. What they scored counts.
    const weekOf = (ids, w, line = lineOf) => {
      const men = ids.map((id) => line(id, w)).filter(Boolean).sort((a, b) => b.proj - a.proj);
      const used = new Set();
      const take = (poss, n) => { for (const x of men) if (n > 0 && poss.includes(x.pos) && !used.has(x)) { used.add(x); n--; } };
      take(['QB'], 1); take(['RB'], 2); take(['WR'], 3); take(['TE'], 1); take(['DST'], 1); take(['K'], 1); take(['RB', 'WR', 'TE'], 1);
      return [...used].reduce((a, x) => a + x.act, 0);
    };
    const want = (ids, line = lineOf) => {
      const wk = FX.finished.map((w) => weekOf(ids, w, line));
      return [['AVG', (wk.reduce((a, b) => a + b, 0) / wk.length).toFixed(1)], ...FX.finished.map((w, i) => [`WK ${w}`, wk[i].toFixed(1)])];
    };
    const none = (ids) => ids.filter((id) => !FX.finished.some((w) => lineOf(id, w))).map((id) => pool.get(id).name);
    const SAYS = 'Each finished week, the best lineup by projection and what it really scored.';
    const noteOf = (ids) => SAYS + (none(ids).length ? ` No weekly numbers: ${none(ids).join(', ')}.` : '');

    eq([r.ok, r.entered, r.shown, r.errors, r.fetches], [true, true, true, [], []], 'weeks: a practice draft opens, the box comes, no errors, nothing to ESPN around the stubs');
    eq([r.before.there, r.before.hidden], [true, true], 'weeks: nothing before the room is entered');
    eq([r.start.head, r.start.after], ['Your weeks so far', 'Your roster'], 'weeks: “Your weeks so far”, right under “Your roster”');
    eq(r.start.tiles.map((t) => t[0]), ['AVG', ...FX.finished.map((w) => `WK ${w}`)], 'weeks: the average, then one tile a FINISHED week (1-4 of 17)');
    eq([r.start.mine, r.start.tiles.map((t) => t[1])], [[], ['0.0', '0.0', '0.0', '0.0', '0.0']], 'weeks: before my first pick, every week 0.0');
    eq(r.start.note, SAYS, 'weeks: one line says what it is');
    eq(r.steps.map((s) => s.mine.length), [1, 2, 3, 4, 5, 6], 'weeks: six picks of mine');
    r.steps.forEach((s, i) => {
      eq(s.tiles, want(s.mine), `weeks: after pick ${i + 1} (${s.mine.map((id) => pool.get(id).name).join(', ')}), each week is that roster’s best lineup by projection, scored`);
      eq(s.note, noteOf(s.mine), `weeks: after pick ${i + 1}, the note`);
    });
    const last = r.steps[r.steps.length - 1];
    const avgOf = (s) => Number(s && s.tiles[0] ? s.tiles[0][1] : NaN);
    ok(avgOf(r.steps[0]) > 0 && avgOf(last) > avgOf(r.steps[0]), 'weeks: the average climbs as the team fills', `${r.steps.map(avgOf)}`);
    eq(none(last.mine).length, 1, 'weeks: (the last man taken is one the league never drafted: he has no weekly numbers, and is named)');
    // A man on a squad costs nothing; a man on none is asked for once a finished week.
    const loose = last.mine.filter((id) => {
      const m = pool.get(id);
      const fx = FX.players[byName.get(`${plain(m.name)}|${m.pos}`)];
      return !fx || !FX.teams.some((t) => t.id === fx.onTeamId);
    });
    eq(r.calls.loose || 0, loose.length * FX.finished.length, `weeks: only the ${loose.length} of them on nobody’s squad were asked for, once a finished week`);
    // Another practice draft: the league's weeks are not read again.
    eq([r.again.calls.schedule, r.again.calls.squads, r.again.calls.loose || 0], [r.calls.schedule, r.calls.squads, r.calls.loose || 0], 'weeks: a second practice draft reads nothing again');
    eq([r.again.hidden, r.again.tiles.map((t) => t[1])], [false, ['0.0', '0.0', '0.0', '0.0', '0.0']], 'weeks: and starts from 0.0');

    // POINTS EACH WEEK: as soon as I have a pick (Tim, 2026-12-02: "I still can't
    // see the real week-by-week results after the draft room"; until then it
    // showed only once the draft was over), right under the roster, the same
    // totals as the tiles, each man's real score.
    eq(r.early, null, 'weeks: no player table before my first pick');
    r.steps.forEach((s, i) => {
      ok(s.played, `weeks: mid-draft, after pick ${i + 1}, the player table shows`);
      eq(s.sameStack, true, `weeks: after pick ${i + 1}, it sits under the roster, beside the tiles`);
      if (!s.played) return;
      eq(s.played.rows[0].cells.slice(2), s.tiles.slice(1).map((t) => t[1]), `weeks: after pick ${i + 1}, its team row is the tiles’ weeks`);
      eq(s.played.rows.filter((x) => x.pid).map((x) => Number(x.pid)), s.mine, `weeks: after pick ${i + 1}, one row a man of mine, in pick order`);
    });
    {
      const s = last;
      const men = s.played ? s.played.rows.filter((x) => x.pid) : [];
      eq(men.filter((x) => FX.finished.some((w, i) => { const l = lineOf(Number(x.pid), w); return l && x.cells[i + 2] !== l.act.toFixed(1) && x.cells[i + 2] !== 'BYE'; })).length, 0, 'weeks: mid-draft, each man’s real score each week');
    }

    // THE BOARD BY POSITION (Tim, 2026-12-02: "show a draft board or something so
    // I can easily see how many players from each position I've already drafted").
    const NEED = [['QB', 'QB', 1], ['RB', 'RB', 2], ['WR', 'WR', 2], ['TE', 'TE', 1], ['FLEX', null, 1], ['K', 'K', 1], ['D/ST', 'DST', 1]];
    const countsOf = (ids) => {
      const n = {};
      for (const id of ids) n[pool.get(id).pos] = (n[pool.get(id).pos] || 0) + 1;
      const flex = ['RB', 'WR', 'TE'].reduce((a, q) => a + Math.max(0, (n[q] || 0) - ({ RB: 2, WR: 2, TE: 1 })[q]), 0);
      return NEED.map(([label, pos, need]) => `${label} ${pos ? n[pos] || 0 : flex}/${need}`);
    };
    eq(r.start.counts, countsOf([]), 'board: before my first pick, every position 0 of its slots');
    r.steps.forEach((s, i) => {
      eq(s.counts, countsOf(s.mine), `board: after pick ${i + 1}, my men by position against the slots`);
      eq([s.cols, s.cells, s.myCells], [10, s.logged, s.mine.length], `board: after pick ${i + 1}, ten teams across, one cell a pick made, mine in my column`);
    });
    ok(r.finish.results && r.finish.played, 'weeks: the finished practice draft shows it');
    if (r.finish.played) {
      eq(r.finish.played.rows[0].cells.slice(2), r.finish.tiles.slice(1).map((t) => t[1]), 'weeks: its team row is the tiles’ weeks');
      const men = r.finish.played.rows.filter((x) => x.pid);
      eq(men.filter((x) => FX.finished.some((w, i) => { const l = lineOf(pool.has(x.pid) ? x.pid : Number(x.pid), w); return l && x.cells[i + 2] !== l.act.toFixed(1) && x.cells[i + 2] !== 'BYE'; })).length, 0, 'weeks: each man’s real score each week');
      ok(men.length >= 14, 'weeks: every man of mine is listed', men.length);
    }

    // FOLLOWING A REAL DRAFT (ESPN stubbed): the picks of MY team are mine, as
    // they arrive. Until 2026-11-30 nothing said which team was mine, so "Your
    // roster" stayed empty and every tile 0.0.
    const ESPN = await import('./draft-stub-espn.mjs');
    const sent = (await ESPN.fetchDraft()).draftDetail.picks.slice().sort((a, b) => a.overallPickNumber - b.overallPickNumber);
    const seasonOf = (id) => Object.values(FX.players[id].weeks).reduce((a, [proj]) => a + (proj || 0), 0);
    const lineOfId = (id, w) => {
      const x = FX.players[id];
      const wk = x && x.weeks[w];
      return wk && wk[0] !== null ? { pos: x.position, proj: wk[0], act: wk[1] ?? 0 } : null;
    };
    // My men among ESPN's first n picks (the room's pool holds a man with a projection).
    const teamMen = (teamId, n) => sent.slice(0, n).filter((x) => x.teamId === teamId && seasonOf(x.playerId) > 0).map((x) => x.playerId);
    // The room's slot is 4 in both runs, and the 4th pick is another team's than
    // the connection's: so each run can only pass by its own rule.
    ok(sent[3].teamId !== CONN.teamId, 'follow: (the team in slot 4 is not the connection’s team)', [sent[3].teamId, CONN.teamId]);
    // THE TURN LINE speaks of the same team (the manager, 2026-11-30): in a
    // snake of the connected league my slot is my team's place in ESPN's own
    // order, not the 4 typed in Setup. ESPN's order puts team 8 sixth.
    const ORDER = RAW.settings.draftSettings.pickOrder;
    const own = ORDER.indexOf(CONN.teamId) + 1;
    ok(own > 0 && own !== 4 && ORDER.length === 10, 'follow: (ESPN’s order has the connection’s team in another slot than the typed 4)', [ORDER, own]);
    // A ten-team snake, plainly: the overall number of a slot's pick in a round, and how the bar writes it.
    const overallOf = (slot, round) => (round - 1) * 10 + (round % 2 ? slot : 11 - slot);
    const turnAt = (slot, made) => {
      const now = made + 1;
      for (let round = 1; round <= 17; round++) {
        const o = overallOf(slot, round);
        if (o === now) return 'YOUR PICK';
        if (o > now) return `Your next pick is ${round}.${String(o - (round - 1) * 10).padStart(2, '0')} — ${o - now} away`;
      }
      return 'No picks left';
    };
    eq([turnAt(4, 60), turnAt(6, 60), turnAt(6, 65), turnAt(4, 65)], ['Your next pick is 7.04 — 3 away', 'Your next pick is 7.06 — 5 away', 'YOUR PICK', 'Your next pick is 8.07 — 11 away'], 'follow: (the plain snake arithmetic the turn line is held to)');
    for (const [how, env, teamId, why, slot] of [
      ['team', {}, CONN.teamId, `the team the site has as mine for the connected league (${CONN.teamId}), not the slot’s`, 4],
      ['slot', { DR_SNAKE: '1' }, sent[3].teamId, `the team in my slot, 4th of the snake (${sent[3].teamId}): another league is the connected one`, 4],
      ['own', { DR_SNAKE: '1' }, CONN.teamId, `the team the site has as mine (${CONN.teamId}), the connected league drafting as a snake`, own],
    ]) {
      const f = run('roomFollow', { DR_FOLLOW: how, ...env });
      ok(!f.boot, `follow, ${how}: boots`, f.boot);
      if (f.boot) continue;
      eq([f.entered, f.shown, f.all, f.errors, f.fetches], [true, true, true, [], []], `follow, ${how}: the room follows ESPN’s draft (60 picks, then all 170), no errors, nothing around the stubs`);
      ok(/ESPN live/.test(f.first.bar) && f.first.status === '', `follow, ${how}: on ESPN’s own pool, not the built-in one`, [f.first.bar, f.first.status]);
      for (const [when, s, n] of [['60 picks in', f.first, 60], ['the draft done', f.last, 170]]) {
        const mine = teamMen(teamId, n);
        const noneId = mine.filter((id) => !FX.finished.some((w) => lineOfId(id, w))).map((id) => FX.players[id].name);
        eq(s.mine, mine, `follow, ${how}, ${when}: my picks are those of ${why}`);
        ok(mine.length > 0 && s.roster.startsWith(`${mine.length} of 17 drafted`), `follow, ${how}, ${when}: “Your roster” counts them (${mine.length})`, s.roster);
        ok(s.starters.length > 0 && s.starters.every((nm) => mine.some((id) => FX.players[id].name === nm)), `follow, ${how}, ${when}: and its slots hold them`, s.starters);
        eq(s.tiles, want(mine, lineOfId), `follow, ${how}, ${when}: “Your weeks so far” is that roster, week by week`);
        eq(s.note, SAYS + (noneId.length ? ` No weekly numbers: ${noneId.join(', ')}.` : ''), `follow, ${how}, ${when}: the note`);
      }
      // Tim, 2026-12-02: the player table while the draft is still on, not only once it is over.
      eq(f.first.played && [f.first.played.rows.filter((x) => x.pid).map((x) => Number(x.pid)), f.first.played.rows[0].cells.slice(2)], [teamMen(teamId, 60), f.first.tiles.slice(1).map((t) => t[1])], `follow, ${how}: 60 picks in, the player table already shows my men and the tiles’ weeks`);
      eq(f.last.played && [f.last.played.rows.filter((x) => x.pid).map((x) => Number(x.pid)), f.last.played.rows[0].cells.slice(2)], [teamMen(teamId, 170), f.last.tiles.slice(1).map((t) => t[1])], `follow, ${how}: the draft over, every man of mine and the tiles’ weeks`);
      ok(teamMen(teamId, 170).length > teamMen(teamId, 60).length, `follow, ${how}: (more of them at the end than after 60 picks)`);
      // The turn line: my team's slot in ESPN's order when it is the connected
      // league's snake (`own`), the typed slot otherwise, exactly as before.
      const said = slot === 4 ? 'the typed slot, 4, as before' : `my team’s own slot, ${slot}, not the typed 4`;
      eq([f.first.pick, f.first.turn, f.first.myTurn], ['7.01', turnAt(slot, 60), false], `follow, ${how}, 60 picks in: the turn line goes by ${said}`);
      ok(f.five && f.clock.pick === '7.06' && f.clock.turn.startsWith(turnAt(slot, 65)) && f.clock.myTurn === (slot === own), `follow, ${how}, 65 picks in: and says whose turn pick 7.06 is by it`, [f.five, f.clock.pick, f.clock.turn, f.clock.myTurn]);
      eq(f.last.turn, 'Draft complete', `follow, ${how}: the draft done`);
      // Setup's "Your draft slot": ESPN's, shown and not typed, only while it is that league's.
      eq([f.last.slot, f.other, f.back], slot === 4 ? [['4', false], ['4', false], ['4', false]] : [[String(slot), true], [String(slot), false], [String(slot), true]],
        `follow, ${how}: Setup’s slot ${slot === 4 ? 'stays the typed 4, open' : `shows ${slot}, closed while this league is the one typed`}`);
    }
  }
}

console.log(fail ? `\n${fail} failed, ${pass} passed` : `\nAll ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
