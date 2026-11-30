// The Summary page's "Before week ___" selector, and its send pop-up.
//
//   node summary-asof-check.mjs
//
// Tim, 2026-11-29: "make the summary graph have selections for when each week
// you're talking about so that if you missed a summary you can still send it.
// (before week ___)" and "Summarize the messages you can send out into
// something small or a pop-up or something so it doesn't take up all of the
// summary section."
//
// THE GROUND TRUTH is the page itself, earlier in the season: the stubbed league
// (cap-stub-season.mjs, a wire floor that MOVES WITH THE WEEK under CAP_WIRE) is
// booted with three weeks decided — "before week 4" as it was then — and its
// simulation inputs, table and text copy are kept. The Schedule page, booted
// the same day, files the week-4 reading the real way (its time machine's
// `autoCapture`). Then the league is booted with SIX weeks decided, that reading
// in storage, and "Before week 4" picked: the page must hand the simulation the
// SAME banked table, games, projections, spread and bracket it did back then,
// and print the same table and the same text, to the byte.
//
// Without a saved reading the page falls back to ESPN's current read (the old
// behaviour) and has to say so; records and LUCK still come from the real
// results through week 3.
//
// A week under way is never played out from its live score in a stepped-back
// summary: results after week N−1 are unknown.

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

import { REPO, moduleUrl } from './repo.mjs';
import { bootDom, waitFor, LEAGUE, SEASON } from './cap-harness.mjs';
import { emit } from './emit.mjs';

const self = fileURLToPath(import.meta.url);
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const CONN = { leagueId: LEAGUE, season: SEASON, teamId: 1 };
const READING_KEY = `ff.snap.${LEAGUE}.${SEASON}.4`;

const fire = (el, type = 'change') => el.dispatchEvent(new globalThis.Event(type, { bubbles: true }));

/** What the page shows right now, and the last thing it asked the simulation. */
function snapshotOf(document) {
  const $ = (id) => document.getElementById(id);
  const sel = $('weekSelect');
  const heads = [...document.querySelectorAll('#summaryTable thead th')].map((th) => text(th));
  const calls = globalThis.__simCalls || [];
  return {
    week: sel.value,
    values: [...sel.querySelectorAll('option')].map((o) => o.getAttribute('value')),
    labels: [...sel.querySelectorAll('option')].map((o) => text(o)),
    picked: text(sel.querySelector('option[selected]')),
    text: $('shareText').textContent,
    rows: [...document.querySelectorAll('#summaryTable tbody tr')].map((tr) =>
      [...tr.children].map((td, i) => `${heads[i]}=${text(td).replace(/[▲▼]/g, '').trim()}`).join('|')),
    sub: text($('pageSub')),
    note: text($('summaryNote')),
    simStatus: text($('simStatus')),
    call: calls.length ? calls[calls.length - 1] : null,
    calls: calls.length,
  };
}

async function settled(document, calls) {
  // A pick starts a new run: wait for the call, then for the table to say so.
  await waitFor(() => (globalThis.__simCalls || []).length > calls, 30000);
  await waitFor(() => /simulated seasons/.test(text(document.getElementById('simStatus'))), 30000);
  await new Promise((r) => setTimeout(r, 80));
}

async function pick(document, through) {
  const before = (globalThis.__simCalls || []).length;
  const sel = document.getElementById('weekSelect');
  sel.value = String(through);
  fire(sel);
  await settled(document, before);
  return snapshotOf(document);
}

const CHILDREN = {
  /** The Schedule page, on the day: its time machine files this week's reading. */
  async reading() {
    const html = readFileSync(path.join(REPO, 'schedule.html'), 'utf8');
    const { document, map } = bootDom({
      html,
      store: { 'ff.prefs': { 'schedule.source': 'live', 'schedule.week': 'all' }, 'ff.connection': CONN },
    });
    await import(moduleUrl('js/schedule-page.js'));
    await waitFor(() => map.has(READING_KEY) &&
      document.querySelectorAll('#simTable tbody tr:not(.empty-row)').length === 10, 30000);
    return { reading: map.get(READING_KEY) || null, keys: [...map.keys()].filter((k) => k.startsWith('ff.snap.')) };
  },

  /** The Summary page. SA_STORE: a JSON file of extra storage. SA_PICKS: through-weeks to pick, in order. */
  async summary() {
    const html = readFileSync(path.join(REPO, 'summary.html'), 'utf8');
    const extra = process.env.SA_STORE ? JSON.parse(readFileSync(process.env.SA_STORE, 'utf8')) : {};
    const { document, fetchCalls } = bootDom({
      html,
      store: { 'ff.prefs': { 'summary.source': 'live' }, 'ff.connection': CONN, ...extra },
    });
    const errors = [];
    const origError = console.error;
    console.error = (...a) => { errors.push(a.join(' ')); };
    const cloud = await import(moduleUrl('js/cloud.js'));
    cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
    await import(moduleUrl('js/summary-page.js'));
    await import(moduleUrl('js/connection.js'));
    await settled(document, 0);
    const stub = await import('./cap-stub-season.mjs');
    const $ = (id) => document.getElementById(id);

    const out = { picks: [], layout: null, modal: null };
    out.at = snapshotOf(document);
    out.bootFetched = fetchCalls.slice();

    // ---- where the controls are (read before anything is pressed)
    const sel = $('weekSelect');
    const panelOf = (el) => { for (let n = el; n; n = n.parentElement) if (n.tagName === 'SECTION') return n; return null; };
    const chart = panelOf($('summaryTable'));
    const open = $('sendOpen');
    const modal = $('sendModal');
    const inside = (id) => !!(modal && $(id) && modal.contains($(id)));
    out.layout = {
      selectPanel: text(panelOf(sel)?.querySelector('h2')),
      selectLabel: text(document.querySelector('label[for="weekSelect"]')),
      oldLabel: /Summary through week/.test(document.body.textContent),
      openExists: !!open,
      openPanel: open ? text(panelOf(open)?.querySelector('h2')) : null,
      sameRow: !!(open && sel && open.parentElement && open.parentElement.contains(sel) &&
        open.parentElement !== chart && chart && chart.contains(open.parentElement)),
      modalExists: !!modal,
      modalHiddenAtBoot: !!(modal && modal.hasAttribute('hidden')),
      modalInPanel: !!(modal && panelOf(modal)),
      held: ['cardWrap', 'shareCanvas', 'shareBtn', 'downloadBtn', 'copyBtn', 'shareText', 'shareHint', 'shareStatus']
        .filter((id) => inside(id)),
      panels: [...document.querySelectorAll('section.panel > h2')].map((h) => text(h)),
    };

    // ---- the pop-up opens and closes three ways, and holds the same text
    if (open && modal) {
      const hidden = () => modal.hasAttribute('hidden');
      const m = { textAtBoot: $('shareText').textContent };
      fire(open, 'click');
      m.openedByButton = !hidden();
      m.textOpen = $('shareText').textContent;
      fire($('sendClose'), 'click');
      m.closedByClose = hidden();
      fire(open, 'click');
      const back = modal.querySelector('.modal-back');
      if (back) fire(back, 'click');
      m.closedByBackdrop = !!back && hidden();
      if (!hidden()) fire($('sendClose'), 'click');
      fire(open, 'click');
      const esc = new globalThis.Event('keydown', { bubbles: true });
      esc.key = 'Escape';
      document.dispatchEvent(esc);
      m.closedByEsc = hidden();
      // The copy button still copies the text, pop-up open or not.
      fire(open, 'click');
      const copied = [];
      // Node's own `navigator` is a getter on globalThis: replaced, not assigned to.
      Object.defineProperty(globalThis, 'navigator', {
        value: { clipboard: { writeText: async (t) => { copied.push(t); } } }, configurable: true, writable: true,
      });
      fire($('copyBtn'), 'click');
      await new Promise((r) => setTimeout(r, 30));
      m.copied = copied[0] ?? null;
      fire($('sendClose'), 'click');
      out.modal = m;
    }

    // ---- the picks
    const fetchedBefore = fetchCalls.length;
    for (const w of (process.env.SA_PICKS || '').split(',').filter(Boolean)) {
      const rostersBefore = stub.calls.rosters.length;
      const floorsBefore = (stub.calls.floors || []).length;
      const fetchBefore = fetchCalls.length;
      const p = await pick(document, w);
      p.rosterReads = stub.calls.rosters.length - rostersBefore;
      p.floorReads = (stub.calls.floors || []).length - floorsBefore;
      p.fetched = fetchCalls.slice(fetchBefore);
      out.picks.push(p);
    }
    out.fetched = fetchCalls.slice(fetchedBefore);
    console.error = origError;
    out.errors = errors;
    return out;
  },

  /** Demo data: the picker alone decides "as of". */
  async demo() {
    const html = readFileSync(path.join(REPO, 'summary.html'), 'utf8');
    const { document } = bootDom({ html, store: {} });
    await import(moduleUrl('js/summary-page.js'));
    await import(moduleUrl('js/connection.js'));
    await settled(document, 0);
    const at = snapshotOf(document);
    const five = await pick(document, 5);
    const back = await pick(document, at.week);
    // The demo's own games, for a count made here and not by the page.
    const { generateDemoLeague } = await import(moduleUrl('js/demo.js'));
    const d = generateDemoLeague();
    const rec = new Map(d.teams.map((t) => [t.name, [0, 0, 0]]));
    const nameOf = new Map(d.teams.map((t) => [t.id, t.name]));
    for (const g of d.games) {
      if (g.week > 5) continue;
      const h = rec.get(nameOf.get(g.homeId));
      const a = rec.get(nameOf.get(g.awayId));
      if (g.homeActual > g.awayActual) { h[0]++; a[1]++; }
      else if (g.homeActual < g.awayActual) { a[0]++; h[1]++; }
      else { h[2]++; a[2]++; }
    }
    return { at, five, back, want: [...rec].map(([n, [w, l, t]]) => [n, t ? `${w}-${l}-${t}` : `${w}-${l}`]), name: d.name };
  },
};

if (process.argv[2]) {
  try {
    emit(await CHILDREN[process.argv[2]](), 0);
  } catch (err) {
    emit({ boot: String((err && err.stack) || err) }, 1);
  }
}

function child(name, env = {}) {
  const full = { ...process.env, CAP_WIRE: '1', ...env };
  for (const [k, v] of Object.entries(env)) if (v == null) delete full[k];
  const res = spawnSync(process.execPath, ['--import', './cap-register.mjs', self, name], {
    encoding: 'utf8', cwd: path.dirname(self), maxBuffer: 64 * 1024 * 1024, timeout: 240000, env: full,
  });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  if (!line) return { boot: `no result\n${res.stdout}\n${(res.stderr || '').slice(0, 2000)}` };
  return JSON.parse(line.slice(2));
}

let pass = 0;
const fails = [];
const ok = (name, cond, detail = '') => {
  if (cond) pass++;
  else fails.push(`${name}${detail ? ` — ${String(detail).slice(0, 600)}` : ''}`);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const col = (rows, head) => rows.map((r) => {
  const cells = Object.fromEntries(r.split('|').map((c) => c.split('=')));
  return `${cells.Member}:${cells[head]}`;
}).sort();

const tmp = mkdtempSync(path.join(os.tmpdir(), 'ff-asof-'));
try {
  // ---- the day itself: three weeks decided, week 4 next ----------------------
  const then = child('summary', { CAP_DECIDED: '3' });
  const filed = child('reading', { CAP_DECIDED: '3' });
  ok('the Summary page boots with three weeks decided', !then.boot && then.at && then.at.call, then.boot);
  ok('the Schedule page files the week-4 reading that day', !filed.boot && !!filed.reading, filed.boot || JSON.stringify(filed.keys));

  if (!then.boot && filed.reading) {
    const T = then.at;
    const storeFile = path.join(tmp, 'store.json');
    writeFileSync(storeFile, JSON.stringify({ [READING_KEY]: filed.reading }));

    // ---- three weeks later, with that reading in storage ---------------------
    const later = child('summary', { CAP_DECIDED: '6', SA_STORE: storeFile, SA_PICKS: '3,6' });
    ok('the Summary page boots with six weeks decided', !later.boot && later.at && later.at.call, later.boot);
    if (!later.boot && later.at) {
      const L = later.layout;
      // -- the selector
      eqText('the selector is in The chart box', L.selectPanel, 'The chart');
      eqText('worded "Before week"', L.selectLabel, 'Before week');
      ok('and the old "Summary through week" picker is gone', L.oldLabel === false);
      ok('its options are weeks 2 … current (one per decided week)',
        same(later.at.labels, ['2', '3', '4', '5', '6', '7']) && same(later.at.values, ['1', '2', '3', '4', '5', '6']),
        `${later.at.labels} / ${later.at.values}`);
      ok('and it opens on the current one: before week 7', later.at.picked === '7' && later.at.week === '6',
        `${later.at.picked} / ${later.at.week}`);
      ok('which is today’s summary, through week 6', /through week 6/.test(later.at.sub) && /— week 6\n/.test(later.at.text),
        `${later.at.sub} · ${later.at.text.slice(0, 60)}`);

      // -- before week 4, from the saved reading
      const P = later.picks[0];
      ok('picking "Before week 4" re-runs the simulation', !!P && !!P.call && P.calls > later.at.calls, JSON.stringify(P && P.calls));
      if (P && P.call) {
        ok('with THE SAME BANKED TABLE the page had before week 4', same(P.call.banked, T.call.banked),
          `${JSON.stringify(P.call.banked)}\nvs ${JSON.stringify(T.call.banked)}`);
        ok('THE SAME GAMES AND PROJECTIONS (the saved copy, on that week’s wire — not today’s)',
          same(P.call.games, T.call.games),
          `${P.call.games.length} vs ${T.call.games.length}; first ${JSON.stringify(P.call.games[0])} vs ${JSON.stringify(T.call.games[0])}`);
        ok('THE SAME SPREAD', P.call.sigma === T.call.sigma, `${P.call.sigma} vs ${T.call.sigma}`);
        ok('THE SAME BRACKET, scored from the same projections', same(P.call.playoff, T.call.playoff));
        ok('the same seed and Tim’s 100,000 runs', P.call.seed === T.call.seed && P.call.runs === 100000 && T.call.runs === 100000,
          `${P.call.seed}/${P.call.runs}`);
        ok('so the table is the one shown before week 4, cell for cell', same(P.rows, T.rows),
          `${P.rows.join('\n')}\nvs\n${T.rows.join('\n')}`);
        ok('and the text copy is the same, to the byte', P.text === T.text, `${P.text}\nvs\n${T.text}`);
        ok('which names the week: "— week 3" and "weeks 1–3"', /— week 3\n/.test(P.text) && /weeks 1–3\./.test(P.text), P.text.slice(0, 80));
        ok('the page line follows the pick', /through week 3/.test(P.sub), P.sub);
        ok('no ESPN roster or wire is read for it: the saved copy is the source', P.rosterReads === 0 && P.floorReads === 0,
          `${P.rosterReads} roster reads, ${P.floorReads} wire reads`);
        ok('and the note says the saved copy was used', /saved before week 4/.test(P.note) && !/No projections were saved/.test(P.note),
          P.note.slice(-400));
      }
      // -- and back to now
      const B = later.picks[1];
      ok('picking the current week again gives today’s summary back, to the byte',
        !!B && B.text === later.at.text && same(B.rows, later.at.rows) && same(B.call, later.at.call),
        B ? `${B.text.slice(0, 200)}\nvs\n${later.at.text.slice(0, 200)}` : 'no second pick');
      ok('with no console errors', (later.errors || []).length === 0, (later.errors || []).join(' | '));

      // -- the send pop-up
      ok('a Send button sits in The chart box', L.openExists && L.openPanel === 'The chart', JSON.stringify(L.openPanel));
      ok('in one control row with the selector', L.sameRow === true);
      ok('the Send it box is gone from the page', !L.panels.includes('Send it') && L.panels.includes('The chart'),
        JSON.stringify(L.panels));
      ok('the image, the three buttons and the text copy are inside the pop-up',
        same(L.held, ['cardWrap', 'shareCanvas', 'shareBtn', 'downloadBtn', 'copyBtn', 'shareText', 'shareHint', 'shareStatus']),
        JSON.stringify(L.held));
      ok('which is closed until asked for, and is not a box on the page', L.modalExists && L.modalHiddenAtBoot && !L.modalInPanel,
        JSON.stringify([L.modalExists, L.modalHiddenAtBoot, L.modalInPanel]));
      const M = later.modal || {};
      ok('the button opens it', M.openedByButton === true);
      ok('Close closes it', M.closedByClose === true);
      ok('so does a tap on the backdrop', M.closedByBackdrop === true);
      ok('and Esc', M.closedByEsc === true);
      ok('it holds the same text copy, to the byte', typeof M.textOpen === 'string' && M.textOpen === later.at.text && M.textOpen.length > 200,
        String(M.textOpen).slice(0, 120));
      ok('and Copy as text copies exactly that', M.copied === later.at.text, String(M.copied).slice(0, 120));
    }

    // ---- no saved reading: the fallback, said ---------------------------------
    const bare = child('summary', { CAP_DECIDED: '6', SA_PICKS: '3,2,6' });
    ok('the page boots with no saved reading', !bare.boot && bare.at, bare.boot);
    if (!bare.boot && bare.picks && bare.picks[0]) {
      const P = bare.picks[0];
      ok('the default week asks for no archive: it costs no new request',
        !(bare.bootFetched || []).some((u) => /data\/snapshots/.test(u)), JSON.stringify(bare.bootFetched));
      ok('a past pick looks for the committed archive, once',
        P.fetched.filter((u) => /data\/snapshots\/99-2026\.json/.test(u)).length === 1, JSON.stringify(P.fetched));
      ok('and not again on the next past pick',
        bare.picks[1].fetched.filter((u) => /data\/snapshots/.test(u)).length === 0, JSON.stringify(bare.picks[1].fetched));
      ok('the banked table is still the real results through week 3', same(P.call.banked, T.call.banked),
        `${JSON.stringify(P.call.banked)}\nvs ${JSON.stringify(T.call.banked)}`);
      ok('so every Record is the one from before week 4', same(col(P.rows, 'Record'), col(T.rows, 'Record')),
        `${col(P.rows, 'Record')} vs ${col(T.rows, 'Record')}`);
      ok('and every LUCK', same(col(P.rows, 'LUCK'), col(T.rows, 'LUCK')), `${col(P.rows, 'LUCK')} vs ${col(T.rows, 'LUCK')}`);
      ok('the same games are played out', same(P.call.games.map((g) => [g.week, g.homeId, g.awayId]), T.call.games.map((g) => [g.week, g.homeId, g.awayId])));
      ok('ESPN is read for them (the old route)', P.rosterReads > 0, String(P.rosterReads));
      ok('and the note says no copy was saved, so today’s read is used',
        /No projections were saved before week 4/.test(P.note), P.note.slice(-500));
      ok('the text copy names week 3', /— week 3\n/.test(P.text), P.text.slice(0, 80));
      const B = bare.picks[2];
      ok('back on the current week the summary is today’s again, to the byte',
        B.text === bare.at.text && same(B.rows, bare.at.rows) && same(B.call, bare.at.call), B.text.slice(0, 160));
      ok('and the fallback note is gone', !/No projections were saved/.test(B.note), B.note.slice(-300));
    }
    // The default week is the same summary with or without a reading in storage.
    if (!bare.boot && !later.boot && bare.at && later.at) {
      ok('a reading in storage changes nothing until a past week is picked',
        bare.at.text === later.at.text && same(bare.at.call, later.at.call));
    }

    // ---- a week under way is not played from its live score in a past summary ---
    const live = child('summary', { CAP_DECIDED: '6', CAP_EARLY: '1', SA_STORE: storeFile, SA_PICKS: '3' });
    ok('the page boots mid-week', !live.boot && live.at && live.at.call, live.boot);
    if (!live.boot && live.picks && live.picks[0]) {
      ok('today’s summary plays the week in progress from its score so far',
        live.at.call.games.some((g) => 'homeLeft' in g), JSON.stringify(live.at.call.games.slice(0, 2)));
      const P = live.picks[0];
      ok('a past summary does not: results after week 3 are unknown', !P.call.games.some((g) => 'homeLeft' in g),
        JSON.stringify(P.call.games.filter((g) => 'homeLeft' in g).slice(0, 2)));
      ok('and is the same before-week-4 summary, mid-week or not', same(P.call, T.call) && P.text === T.text, P.text.slice(0, 120));
    }
  }

  // ---- demo --------------------------------------------------------------------
  const demo = child('demo', { CAP_WIRE: null });
  ok('the demo boots', !demo.boot && demo.at, demo.boot);
  if (!demo.boot && demo.at) {
    // The demo's regular season is 13 weeks, and the whole of it — "before week
    // 14", where its playoffs start — stays on offer: tests/test-summary.mjs
    // reads that state.
    ok('demo offers before week 2 … 14', demo.at.labels[0] === '2' && demo.at.labels[demo.at.labels.length - 1] === '14' &&
      demo.at.values[0] === '1' && demo.at.labels.length === 13, `${demo.at.labels}`);
    ok('and opens before week 9 (through week 8, as before)', demo.at.picked === '9' && demo.at.week === '8', `${demo.at.picked}/${demo.at.week}`);
    ok('before week 6 names week 5 in the text', /— week 5\n/.test(demo.five.text), demo.five.text.slice(0, 90));
    const got = col(demo.five.rows, 'Record');
    const want = demo.want.map(([n, r]) => `${n}:${r}`).sort();
    ok('and every Record is the count of the demo’s own results through week 5', same(got, want), `${got}\nvs ${want}`);
    ok('back on before week 9 it is the opening summary, to the byte',
      demo.back.text === demo.at.text && same(demo.back.rows, demo.at.rows), demo.back.text.slice(0, 120));
  }
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* a temp folder */ }
}

function eqText(name, got, want) {
  ok(name, got === want, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

for (const f of fails) console.log('FAIL ' + f);
console.log(fails.length ? `${pass} passed, ${fails.length} failed` : `All ${pass} assertions passed`);
process.exit(fails.length ? 1 : 0);
