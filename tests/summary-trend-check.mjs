// The Summary page's "Over time" box: one line per manager, week by week.
//
//   node summary-trend-check.mjs
//
// Tim, 2026-11-29: "in the summary section, add graphs that show graphs that
// show how user's place or other things have changed over time throughout the
// week."
//
// The maths and the drawing are tests/test-summary-trend.mjs. This is the page:
//   * the box, its switch (Place | Title % | Playoff % | Luck) and its legend;
//   * Place after every week = standings counted HERE from the demo's results;
//   * the LAST point of every line = the figure in the summary table;
//   * Title % / Playoff % over time come from the SAME simulation the "Before
//     week" picker runs — picking a past week prints the graph's own point —
//     and cost nothing until the reader asks for them;
//   * on a live league a past week is drawn only where a reading was saved
//     before it (the Schedule page's time machine); the rest is a gap;
//   * the reader's own team stands out, a name highlights a team, and a point
//     opens the house preview.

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fire = (el, type = 'change') => el.dispatchEvent(new globalThis.Event(type, { bubbles: true }));
const simCalls = () => (globalThis.__simCalls || []).length;

/** The graph as drawn: which graph, every point (team, week, the figure in its label), the lines. */
function graphOf(document) {
  const $ = (id) => document.getElementById(id);
  const pts = [...document.querySelectorAll('#trendChart g.st-pt')].map((g) => ({
    team: g.getAttribute('data-team'),
    week: Number(g.getAttribute('data-week')),
    label: g.getAttribute('aria-label') || '',
    fig: (g.getAttribute('aria-label') || '').split(' ').pop(),
    cls: g.getAttribute('class'),
  }));
  return {
    on: [...document.querySelectorAll('#trendToggle button')].filter((b) => /\bon\b/.test(b.className)).map((b) => text(b)),
    buttons: [...document.querySelectorAll('#trendToggle button')].map((b) => text(b)),
    svg: !!document.querySelector('#trendChart svg.st-svg'),
    lines: [...document.querySelectorAll('#trendChart path.st-line')].map((p) => ({ team: p.getAttribute('data-team'), cls: p.getAttribute('class') })),
    pts,
    weeks: [...new Set(pts.map((p) => p.week))].sort((a, b) => a - b),
    chips: [...document.querySelectorAll('#trendLegend [data-team]')].map((c) => ({ team: c.getAttribute('data-team'), name: text(c), cls: c.getAttribute('class') })),
    status: text($('trendStatus')),
    note: text($('trendNote')),
    calls: simCalls(),
  };
}

/** The summary table as {name -> {col -> text}}, marks stripped. */
function tableOf(document) {
  const heads = [...document.querySelectorAll('#summaryTable thead th')].map((th) => text(th));
  const out = {};
  for (const tr of document.querySelectorAll('#summaryTable tbody tr')) {
    const cells = [...tr.children].map((td) => text(td).replace(/[▲▼]/g, '').trim());
    out[cells[0]] = Object.fromEntries(heads.map((h, i) => [h, cells[i]]));
  }
  return out;
}

async function settled(document, calls) {
  await waitFor(() => simCalls() > calls, 30000);
  await waitFor(() => /simulated seasons/.test(text(document.getElementById('simStatus'))), 30000);
  await sleep(80);
}

/** Pick "Before week through + 1" and wait for the table to be that week's. */
async function pickWeek(document, through) {
  const sel = document.getElementById('weekSelect');
  sel.value = String(through);
  fire(sel);
  await waitFor(() => new RegExp(`week ${through}\\b`).test(text(document.getElementById('pageSub'))) &&
    /simulated seasons/.test(text(document.getElementById('simStatus'))), 30000);
  await sleep(80);
}

async function show(document, label) {
  const btn = [...document.querySelectorAll('#trendToggle button')].find((b) => text(b) === label);
  if (!btn) return false;
  fire(btn, 'click');
  await sleep(30);
  return true;
}

/** Wait for the past weeks' simulations to finish (the box says while it works). */
async function trendDone(document) {
  await sleep(60);
  await waitFor(() => !/Simulating|Reading/.test(text(document.getElementById('trendStatus'))), 120000);
  await sleep(60);
}

const CHILDREN = {
  /** The Schedule page, three weeks in: its time machine files the week-4 reading. */
  async reading() {
    const html = readFileSync(path.join(REPO, 'schedule.html'), 'utf8');
    const { document, map } = bootDom({
      html,
      store: { 'ff.prefs': { 'schedule.source': 'live', 'schedule.week': 'all' }, 'ff.connection': CONN },
    });
    await import(moduleUrl('js/schedule-page.js'));
    await waitFor(() => map.has(READING_KEY) &&
      document.querySelectorAll('#simTable tbody tr:not(.empty-row)').length === 10, 30000);
    return { reading: map.get(READING_KEY) || null };
  },

  async demo() {
    const html = readFileSync(path.join(REPO, 'summary.html'), 'utf8');
    const { document, window } = bootDom({ html, store: {} });
    const errors = [];
    const origError = console.error;
    console.error = (...a) => { errors.push(a.join(' ')); };
    await import(moduleUrl('js/summary-page.js'));
    await import(moduleUrl('js/connection.js'));
    await settled(document, 0);
    const $ = (id) => document.getElementById(id);
    const out = {};

    const panel = $('trendPanel');
    out.layout = {
      exists: !!panel,
      isPanel: !!panel && panel.tagName === 'SECTION' && /\bpanel\b/.test(panel.className),
      title: panel ? text(panel.querySelector('h2')) : null,
      panels: [...document.querySelectorAll('section.panel > h2')].map((h) => text(h)),
      lede: panel ? text(panel.querySelector('.lede')) : null,
      explain: !!(panel && panel.querySelector('details.explain')),
      order: panel ? [...panel.children].map((c) => c.id || c.tagName.toLowerCase()) : [],
    };
    out.boot = graphOf(document);
    out.table = tableOf(document);

    // The demo's own results, for standings counted here and not by the page.
    const { generateDemoLeague } = await import(moduleUrl('js/demo.js'));
    const d = generateDemoLeague();
    out.want = {};
    for (let w = 1; w <= 8; w++) {
      const row = new Map(d.teams.map((t) => [t.id, { id: String(t.id), w: 0, l: 0, t: 0, pf: 0 }]));
      for (const g of d.games) {
        if (g.week > w) continue;
        const h = row.get(g.homeId);
        const a = row.get(g.awayId);
        h.pf += g.homeActual; a.pf += g.awayActual;
        if (g.homeActual > g.awayActual) { h.w++; a.l++; } else if (g.awayActual > g.homeActual) { a.w++; h.l++; } else { h.t++; a.t++; }
      }
      out.want[w] = [...row.values()].sort((x, y) =>
        ((y.w + y.t / 2) / (y.w + y.l + y.t)) - ((x.w + x.t / 2) / (x.w + x.l + x.t)) || y.pf - x.pf).map((r) => r.id);
    }
    out.names = Object.fromEntries(d.teams.map((t) => [String(t.id), t.name]));

    if (panel) {
      // ---- Luck
      out.luckShown = await show(document, 'Luck');
      out.luck = graphOf(document);

      // ---- Title %: the past weeks are simulated only now
      const t0 = Date.now();
      out.titleShown = await show(document, 'Title %');
      out.titleEarly = graphOf(document);
      await trendDone(document);
      out.titleMs = Date.now() - t0;
      out.title = graphOf(document);

      // ---- Playoff %: the same runs, nothing new
      out.playoffShown = await show(document, 'Playoff %');
      await trendDone(document);
      out.playoff = graphOf(document);

      // ---- the preview on a point
      await show(document, 'Place');
      const pt = document.querySelector('#trendChart g.st-pt[data-week="5"]');
      if (pt) {
        pt.dispatchEvent(new window.Event('focusin', { bubbles: true }));
        await sleep(50);
        out.pop = { team: pt.getAttribute('data-team'), text: [...document.querySelectorAll('[role="tooltip"]')].map(text).join(' | ') };
        pt.dispatchEvent(new window.Event('focusout', { bubbles: true }));
      }

      // ---- a name highlights a team; again takes it off
      const chip = document.querySelectorAll('#trendLegend [data-team]')[3];
      if (chip) {
        const id = chip.getAttribute('data-team');
        fire(chip, 'click');
        await sleep(30);
        const on = graphOf(document);
        fire(document.querySelector(`#trendLegend [data-team="${id}"]`), 'click');
        await sleep(30);
        const off = graphOf(document);
        out.hi = { id, on, off };
      }

      // ---- "Before week 6": the graph stops there, and its last points are the table's
      await show(document, 'Title %');
      await trendDone(document);
      const before = simCalls();
      await pickWeek(document, 5);
      await trendDone(document);
      out.five = { graph: graphOf(document), table: tableOf(document), newCalls: simCalls() - before };
    }
    console.error = origError;
    out.errors = errors;
    return out;
  },

  /** The stub league, six weeks decided; TC_STORE may carry the week-4 reading. */
  async live() {
    const html = readFileSync(path.join(REPO, 'summary.html'), 'utf8');
    const extra = process.env.TC_STORE ? JSON.parse(readFileSync(process.env.TC_STORE, 'utf8')) : {};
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
    const out = { exists: !!document.getElementById('trendPanel') };
    out.boot = graphOf(document);
    out.table = tableOf(document);
    if (out.exists) {
      const rosters = stub.calls.rosters.length;
      const fetched = fetchCalls.length;
      await show(document, 'Title %');
      await trendDone(document);
      out.title = graphOf(document);
      out.rosterReads = stub.calls.rosters.length - rosters;
      out.fetched = fetchCalls.slice(fetched);

      // "Before week 4": the table's Title % is the graph's week-3 point.
      const before = simCalls();
      await pickWeek(document, 3);
      await trendDone(document);
      out.three = { graph: graphOf(document), table: tableOf(document), newCalls: simCalls() - before };
    }
    console.error = origError;
    out.errors = errors;
    return out;
  },
};

if (process.argv[2]) {
  try {
    emit(await CHILDREN[process.argv[2]](), 0);
  } catch (err) {
    emit({ crash: String((err && err.stack) || err) }, 1);
  }
}

function child(name, env = {}) {
  const full = { ...process.env, CAP_WIRE: '1', ...env };
  for (const [k, v] of Object.entries(env)) if (v == null) delete full[k];
  const res = spawnSync(process.execPath, ['--import', './cap-register.mjs', self, name], {
    encoding: 'utf8', cwd: path.dirname(self), maxBuffer: 64 * 1024 * 1024, timeout: 300000, env: full,
  });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  if (!line) return { crash: `no result\n${res.stdout}\n${(res.stderr || '').slice(0, 2000)}` };
  return JSON.parse(line.slice(2));
}

let pass = 0;
const fails = [];
const ok = (name, cond, detail = '') => {
  if (cond) pass++;
  else fails.push(`${name}${detail ? ` — ${String(detail).slice(0, 600)}` : ''}`);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ORD = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** {team -> figure} at one week of a drawn graph. */
const at = (graph, week) => Object.fromEntries(graph.pts.filter((p) => p.week === week).map((p) => [p.team, p.fig]));

const tmp = mkdtempSync(path.join(os.tmpdir(), 'ff-trend-'));
try {
  // ---- demo -----------------------------------------------------------------------
  const demo = child('demo', { CAP_WIRE: null });
  ok('the demo boots', !demo.crash && demo.layout, demo.crash);
  if (!demo.crash && demo.layout) {
    const Lay = demo.layout;
    ok('an "Over time" box, a panel of its own', Lay.exists && Lay.isPanel && Lay.title === 'Over time', JSON.stringify(Lay));
    ok('right under the chart', same(Lay.panels, ['Data source', 'The chart', 'Over time']), JSON.stringify(Lay.panels));
    ok('in the house shape: title, one lede, switch, graph, names, a line, how it works',
      !!Lay.lede && Lay.lede.split(' ').length <= 12 && Lay.explain &&
      same(Lay.order, ['h2', 'p', 'trendToggle', 'trendChart', 'trendLegend', 'trendStatus', 'details']), JSON.stringify(Lay));
  }
  if (!demo.crash && demo.layout && demo.layout.exists) {
    const B = demo.boot;
    const ids = Object.keys(demo.names);
    ok('the switch reads Place | Title % | Playoff % | Luck', same(B.buttons, ['Place', 'Title %', 'Playoff %', 'Luck']), `${B.buttons}`);
    ok('and opens on Place', same(B.on, ['Place']), `${B.on}`);
    ok('a line for each of the ten managers, weeks 1 to 8', B.svg && B.lines.length === 10 && same(B.weeks, [1, 2, 3, 4, 5, 6, 7, 8]) && B.pts.length === 80,
      `${B.lines.length} lines, weeks ${B.weeks}, ${B.pts.length} points`);
    ok('a name for each line under the graph', B.chips.length === 10 && same(B.chips.map((c) => c.name).sort(), Object.values(demo.names).sort()), JSON.stringify(B.chips));
    ok('opening the page runs the one simulation it always did', B.calls === 1, `${B.calls} calls`);

    const wrong = [];
    for (let w = 1; w <= 8; w++) {
      const got = at(B, w);
      demo.want[w].forEach((id, i) => { if (got[id] !== ORD(i + 1)) wrong.push(`wk ${w} ${demo.names[id]}: ${got[id]} vs ${ORD(i + 1)}`); });
    }
    ok('Place after each week = the standings counted from the demo’s results (80 places)', !wrong.length, wrong.join('; '));

    // LUCK: the last point is the table's LUCK.
    const K = demo.luck;
    ok('Luck is shown on its button', demo.luckShown && same(K.on, ['Luck']) && K.pts.length === 80, `${K.on} ${K.pts.length}`);
    const luckWrong = ids.filter((id) => at(K, 8)[id] !== String(demo.table[demo.names[id]].LUCK).split(' ')[0]);
    ok('and each line ends on the table’s LUCK', K.pts.length > 0 && !luckWrong.length,
      luckWrong.map((id) => `${demo.names[id]}: ${at(K, 8)[id]} vs ${demo.table[demo.names[id]].LUCK}`).join('; '));
    ok('Luck costs no simulation', K.calls === 1, `${K.calls}`);

    // Title %: seven past weeks simulated when asked, the last point the table's.
    const T = demo.title;
    ok('Title % draws now’s figure at once', demo.titleShown && demo.titleEarly.pts.filter((p) => p.week === 8).length === 10, `${demo.titleEarly.pts.length} points`);
    ok('then fills in every earlier week', same(T.weeks, [1, 2, 3, 4, 5, 6, 7, 8]) && T.pts.length === 80, `weeks ${T.weeks}, ${T.pts.length} points — ${T.status}`);
    ok('with one simulation per past week, seven in all', T.calls === 8, `${T.calls} calls`);
    const titleWrong = ids.filter((id) => at(T, 8)[id] !== demo.table[demo.names[id]]['Title %']);
    ok('and each line ends on the table’s Title %', T.pts.length > 0 && !titleWrong.length,
      titleWrong.map((id) => `${demo.names[id]}: ${at(T, 8)[id]} vs ${demo.table[demo.names[id]]['Title %']}`).join('; '));

    // Playoff %: off the same runs.
    const P = demo.playoff;
    ok('Playoff % needs no further simulation', demo.playoffShown && same(P.on, ['Playoff %']) && P.calls === 8 && P.pts.length === 80, `${P.calls} calls, ${P.pts.length} points`);
    const tagged = ids.filter((id) => /^PLAYOFF /.test(demo.table[demo.names[id]].Chance));
    const poWrong = tagged.filter((id) => `PLAYOFF ${at(P, 8)[id]}` !== demo.table[demo.names[id]].Chance);
    ok('and ends on the table’s Playoff % wherever the table shows one', tagged.length >= 2 && !poWrong.length,
      `${tagged.length} tagged; ` + poWrong.map((id) => `${demo.names[id]}: ${at(P, 8)[id]} vs ${demo.table[demo.names[id]].Chance}`).join('; '));

    // The preview.
    ok('a point opens the house preview: who, which week, the figure',
      demo.pop && demo.pop.text.includes(demo.names[demo.pop.team]) && /After week 5/.test(demo.pop.text) && /Place/.test(demo.pop.text) && / of 10/.test(demo.pop.text),
      JSON.stringify(demo.pop));
    ok('and how it moved since the week before', demo.pop && /Since week 4/.test(demo.pop.text), JSON.stringify(demo.pop));

    // Highlight.
    const H = demo.hi;
    ok('a name highlights its line and dims the rest',
      H && H.on.lines.filter((l) => /\bhi\b/.test(l.cls)).map((l) => l.team).join() === H.id &&
      H.on.lines.filter((l) => /\bdim\b/.test(l.cls)).length === 9 &&
      /\bon\b/.test(H.on.chips.find((c) => c.team === H.id).cls), JSON.stringify(H && H.on.lines));
    ok('and the same name again takes it off', H && !H.off.lines.some((l) => /\bhi\b|\bdim\b/.test(l.cls)), JSON.stringify(H && H.off.lines));
    ok('on demo data nobody is "you"', !B.lines.some((l) => /\bmine\b/.test(l.cls)), JSON.stringify(B.lines));

    // Before week 6.
    const F = demo.five;
    ok('"Before week 6": the graph stops at week 5', F && same(F.graph.weeks, [1, 2, 3, 4, 5]) && F.graph.pts.length === 50, F && `${F.graph.weeks}`);
    const fiveWrong = F ? ids.filter((id) => at(F.graph, 5)[id] !== F.table[demo.names[id]]['Title %']) : ids;
    ok('and each line ends on that week’s table', F && !fiveWrong.length,
      fiveWrong.map((id) => `${demo.names[id]}: ${F && at(F.graph, 5)[id]} vs ${F && F.table[demo.names[id]]['Title %']}`).join('; '));
    ok('which is the figure the graph already drew for week 5',
      F && ids.every((id) => at(F.graph, 5)[id] === at(T, 5)[id]) && ids.every((id) => at(F.graph, 3)[id] === at(T, 3)[id]));
    ok('and the pick runs nothing new: the table is the run the graph made', F && F.newCalls === 0, F && `${F.newCalls}`);
    ok('no console error on demo', !demo.errors.length, demo.errors.join(' | '));
    console.log(`  demo Title %: 7 past weeks simulated in ${demo.titleMs}ms (node, 100,000 runs each)`);
  }

  // ---- the stub league, a reading saved before week 4 only ---------------------------
  const filed = child('reading', { CAP_DECIDED: '3' });
  ok('the Schedule page files the week-4 reading', !filed.crash && !!filed.reading, filed.crash);
  if (filed.reading) {
    const storeFile = path.join(tmp, 'store.json');
    writeFileSync(storeFile, JSON.stringify({ [READING_KEY]: filed.reading }));
    const live = child('live', { CAP_DECIDED: '6', TC_STORE: storeFile });
    ok('the live league boots with the box', !live.crash && live.exists, live.crash);
    if (!live.crash && live.exists) {
      const B = live.boot;
      ok('Place: ten lines over the six decided weeks', B.lines.length === 10 && same(B.weeks, [1, 2, 3, 4, 5, 6]) && B.pts.length === 60, `${B.lines.length} lines, ${B.weeks}`);
      ok('the reader’s own team (You are: team 1) stands out, the rest dimmed',
        B.lines.filter((l) => /\bmine\b/.test(l.cls)).map((l) => l.team).join() === '1' && B.lines.filter((l) => /\bdim\b/.test(l.cls)).length === 9 &&
        /\bmine\b/.test((B.chips.find((c) => c.team === '1') || {}).cls || ''), JSON.stringify(B.lines));

      const T = live.title;
      ok('Title %: a point where a reading was saved (after week 3) and now (after week 6), gaps between',
        same(T.weeks, [3, 6]) && T.pts.length === 20, `weeks ${T.weeks}, ${T.pts.length} points`);
      ok('the gaps are said, in a few words', /No saved projections for 4 of 6 weeks/.test(T.status), T.status);
      ok('one simulation for the one saved week', T.calls === B.calls + 1, `${B.calls} -> ${T.calls}`);
      ok('nothing read from ESPN for the graph', live.rosterReads === 0, `${live.rosterReads} roster reads`);
      ok('the committed readings are asked for once', live.fetched.filter((u) => /data\/snapshots\//.test(u)).length <= 1 &&
        live.fetched.every((u) => /data\/snapshots\//.test(u)), JSON.stringify(live.fetched));
      const names = Object.fromEntries(B.chips.map((c) => [c.team, c.name]));
      const nowWrong = Object.keys(names).filter((id) => at(T, 6)[id] !== live.table[names[id]]['Title %']);
      ok('each line ends on the table’s Title %', !nowWrong.length, nowWrong.map((id) => `${names[id]}: ${at(T, 6)[id]} vs ${live.table[names[id]]['Title %']}`).join('; '));

      const Th = live.three;
      const thenWrong = Object.keys(names).filter((id) => at(T, 3)[id] !== Th.table[names[id]]['Title %']);
      ok('"Before week 4" prints the graph’s week-3 point: one function, both places', !thenWrong.length,
        thenWrong.map((id) => `${names[id]}: ${at(T, 3)[id]} vs ${Th.table[names[id]]['Title %']}`).join('; '));
      ok('from the very run the graph made, not a second one', Th.newCalls === 0, `${Th.newCalls}`);
      ok('and the graph then stops at week 3', same(Th.graph.weeks, [3]) && Th.graph.pts.length === 10, `${Th.graph.weeks}`);
      ok('no console error on the live league', !live.errors.length, live.errors.join(' | '));
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (fails.length) {
  for (const f of fails) console.log(`FAIL ${f}`);
  console.log(`${pass} passed, ${fails.length} failed`);
  process.exit(1);
}
console.log(`All ${pass} assertions passed`);
