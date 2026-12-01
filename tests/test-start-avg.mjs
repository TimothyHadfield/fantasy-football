// START AVG (Tim, 2026-11-30; docs/start-avg-plan.md): the average score over
// finished weeks projected, before the game, at or above the Value 0 line.
//
//   1. the arithmetic, on a six-week player worked by hand
//   2. which weeks count as finished, off a card's run
//   3. `played` off ESPN's own lines (fixtures/start-avg-1241838-2026.json:
//      public league 1241838, read 2026-11-30, `{}` lines included), through
//      every parser that keeps it
//   4. the card: off its own run, filled weeks included, and the hide rules
//
// Run:  node test-start-avg.mjs

import { parseHTML } from 'linkedom';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO } from './repo.mjs';

let pass = 0, fail = 0;
const ok = (c, msg, extra = '') => {
  if (c) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + String(extra).slice(0, 400) : ''}`); }
};
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const { window, document } = parseHTML('<!doctype html><html><body><p id="at">x</p></body></html>');
const matchMedia = (q) => ({ media: String(q), matches: false, addEventListener() {}, removeEventListener() {} });
window.matchMedia = matchMedia;
window.location = { origin: 'http://localhost', href: 'http://localhost/', search: '', assign() {} };
const mem = new Map();
const storage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
};
let network = null;
Object.assign(globalThis, {
  window, document, matchMedia, location: window.location, localStorage: storage,
  HTMLElement: window.HTMLElement, Event: window.Event, Node: window.Node, CustomEvent: window.CustomEvent,
  fetch: async (u, o) => { if (network) return network(u, o); throw new Error(`unexpected network call: ${u}`); },
});
window.localStorage = storage;
if (!window.postMessage) window.postMessage = () => {};

const mod = (f) => import(pathToFileURL(path.join(REPO, f)).href);
const S = await mod('js/start-avg.js');
const espn = await mod('js/espn.js');
const season = await mod('js/season.js');
const value = await mod('js/value.js');
const card = await mod('js/player-card.js');
const wait = () => new Promise((r) => setTimeout(r, 10));
const FX = JSON.parse(readFileSync(path.join(REPO, 'tests/fixtures/start-avg-1241838-2026.json'), 'utf8'));

// ---------------------------------------------------------- 1. the arithmetic
// Six weeks, line 8:  wk 1 proj 12 scored 18 · wk 2 proj 8 (exactly on) scored 0,
// played · wk 3 proj 7.9 scored 20 · wk 4 bye · wk 5 proj 10 scored −1 ·
// wk 6 proj 11, did not play. Counted: 18, 0, −1 = 17 / 3 = 5.667; proj 30 / 3.
const SIX = [
  { week: 1, proj: 12, act: 18, played: true },
  { week: 2, proj: 8, act: 0, played: true },
  { week: 3, proj: 7.9, act: 20, played: true },
  { week: 4, proj: 9, act: 5, played: true, bye: true },
  { week: 5, proj: 10, act: -1, played: true },
  { week: 6, proj: 11, act: 0, played: false },
];
{
  const s = S.startAvg({ rows: SIX, line: 8 });
  eq([s.n, s.nUnder, s.proj, s.under, s.projUnder, s.all], [3, 1, 10, 20, 7.9, false], 'six weeks: three count, one below');
  ok(Math.abs(s.start - 17 / 3) < 1e-9, 'six weeks: 17 / 3', s.start);
  eq([S.startFigure(s), S.startText(s), S.startOnCard(s)], ['5.7', '5.7 (3)', true], 'and what each place prints');
  const at = (change) => S.startAvg({ rows: SIX.map((r) => ({ ...r, ...change(r) })), line: 8 });
  eq(at((r) => (r.week === 2 ? { proj: 7.999 } : {})).n, 2, 'a hair under the line does not count');
  eq(at((r) => (r.week === 4 ? { bye: false } : {})).n, 4, '(the bye is what left week 4 out)');
  eq(at((r) => (r.week === 6 ? { played: null } : {})).n, 4, 'a 0 not known to be unplayed counts (an older copy)');
  eq(at((r) => (r.week === 6 ? { act: 3 } : {})).n, 4, 'and only a 0 is ever left out');
  eq(at((r) => (r.week === 6 ? { proj: null } : {})).n, 3, 'an unplayed week needs no projection');
  eq(at((r) => (r.week === 1 ? { act: null } : {})), null, 'a week with no score known: no figure, never a 0');
  eq(at((r) => (r.week === 1 ? { proj: null } : {})), null, 'nor with no projection known');
  eq(S.startAvg({ rows: SIX, line: null }), null, 'no line: no figure');
  const two = S.startAvg({ rows: SIX.slice(0, 2), line: 8 });
  eq([S.startFigure(two), S.startText(two), S.startOnCard(two)], ['—', '—', false], 'two weeks: a dash, nothing on a card');
  const every = S.startAvg({ rows: SIX.filter((r) => r.week !== 3), line: 8 });
  eq([every.all, S.startFigure(every), S.startOnCard(every)], [true, '5.7', false], 'every week counts: printed in a table, hidden on a card');
  eq([S.startFigure(null), S.startText(null), S.startOnCard(null)], ['—', '—', false], 'nothing known');
}

// ------------------------------------------------------ 2. the finished weeks
{
  const run = { weeks: [1, 2, 3, 4, 5], projections: [9, 8, 0, 7, 6], actuals: [4, 5, null, null, null], played: [true, false, null, null, null], byeWeek: 3 };
  eq(S.finishedRows({ ...run, weeksLeft: [4, 5] }).map((r) => [r.week, r.proj, r.act, r.played, r.bye]),
    [[1, 9, 4, true, false], [2, 8, 5, false, false], [3, 0, null, null, true]], 'every week before the first one left');
  eq(S.finishedRows({ ...run, actuals: [4, 5, null, 11, null], weeksLeft: [4, 5] }).map((r) => r.week), [1, 2, 3, 4], 'and this week once his game is over');
  eq(S.finishedRows({ ...run, actuals: [4, 5, null, 11, 2], weeksLeft: [4, 5] }).length, 4, 'never a later one');
  eq(S.finishedRows({ ...run, weeks: [2, 3, 4, 5], projections: [8, 0, 7, 6], actuals: [5, null, null, null], weeksLeft: [4, 5] })[0].act, null, 'a finished week the run does not hold is there, unknown');
  eq(S.finishedRows({ ...run, projections: ['wait', 'off', 0, 7, 6], weeksLeft: [4, 5] }).slice(0, 2).map((r) => r.proj), [null, null], 'a token is not a number');
  eq(S.finishedRows({ ...run, weeksLeft: [] }), null, 'no weeks left known: none');
  // The Draft page's weeks, off squads.
  const wk = (o, over) => { const r = S.startWeek(o, over); return [r.proj, r.act, r.played, r.done]; };
  eq(wk({ projected: 9, actual: 4, played: true }, true), [9, 4, true, true], 'a squad week that is over');
  eq(wk({ projected: 9, actual: null }, true), [9, null, undefined, true], 'with no score: unknown, never a 0');
  eq(wk({ projected: 21, pregame: 10, actual: 21, done: true, played: true }, false), [10, 21, true, true], 'over but undecided: the projection from before the game');
  eq(wk({ projected: 9, actual: 3 }, false), [9, null, undefined, false], 'not over: no score yet');
}

// ----------------------------------------------------------------- 3. `played`
const lineOf = (w, id, src) => FX.weeks[w].find((e) => e.id === id).player.stats.find((s) => s.statSourceId === src);
{
  eq(espn.playedOf(lineOf(8, 4032473, 0)), false, 'ESPN’s empty map: did not play');
  eq([lineOf(12, 4635008, 0).appliedTotal, espn.playedOf(lineOf(12, 4635008, 0))], [0, true], 'a real 0: played');
  const { stats, ...none } = lineOf(12, 4635008, 0);
  eq([espn.playedOf(none), espn.playedOf(null), espn.playedOf(lineOf(1, 4635008, 1))], [null, null, null], 'no map, no line, a projection: not known');
  const p = (w, id) => espn.parsePlayerWeek(FX.weeks[w].find((e) => e.id === id), w);
  eq([p(8, 4032473).played, p(12, 4635008).played, 'played' in p(7, 4635008)], [false, true, false], 'parsePlayerWeek: false, true, and absent in a bye');
  const fa = (w, id) => espn.parseFreeAgent(FX.weeks[w].find((e) => e.id === id), w);
  eq([fa(8, 4032473).played, fa(12, 4635008).played, 'played' in fa(7, 4635008)], [false, true, false], 'parseFreeAgent: the same');

  // The roster read and the read of men on no roster, off ESPN's payloads.
  espn.configure({ leagueId: '1241838', season: 2026 });
  const answer = (body) => ({ ok: true, status: 200, async json() { return body; }, async text() { return JSON.stringify(body); } });
  const asked = [];
  network = async (url, opts = {}) => {
    const u = new URL(String(url));
    asked.push(u.host);
    const views = u.searchParams.getAll('view');
    const w = Number(u.searchParams.get('scoringPeriodId'));
    if (views.includes('kona_player_info')) return answer({ players: FX.weeks[w] || [] });
    if (views.includes('mMatchupScore')) {
      const g = (k) => ({ matchupPeriodId: k, playoffTierType: 'NONE', winner: k < 13 ? 'HOME' : 'UNDECIDED',
        home: { teamId: 1, totalPoints: 100 }, away: { teamId: 2, totalPoints: 90 } });
      return answer({ schedule: Array.from({ length: 14 }, (_, i) => g(i + 1)), teams: [{ id: 1 }, { id: 2 }], settings: { name: 'T' } });
    }
    if (views.includes('mRoster')) return answer({ teams: [{ id: 1, roster: { entries: FX.roster12 } }, { id: 2, roster: { entries: [] } }] });
    return { ok: false, status: 404, async json() { return {}; }, async text() { return ''; } };
  };
  try { await season.fetchSchedule({ settle: false }); } catch (e) { ok(false, 'the schedule', e.message); }
  const { teams } = await season.fetchWeekRosters(12, { byes: {} });
  const men = teams.flatMap((t) => t.players);
  eq([men.find((m) => m.playerId === 4635008).played, men.filter((m) => m.played === false).length],
    [true, FX.roster12.filter((e) => !Object.keys(e.playerPoolEntry.player.stats.find((s) => s.statSourceId === 0).stats).length).length],
    'the roster read keeps it: one real 0, the rest did not play');
  await season.fetchLooseWeeks([4032473, 4635008], [8, 12]);
  eq([season.looseLine(4032473, 8).played, season.looseLine(4635008, 12).played], [false, true], 'and so does the read of men on no roster');
  const kept = JSON.parse(mem.get([...mem.keys()].find((k) => k.startsWith('ff.loose.'))));
  eq(kept['8']['4032473'].played, false, 'kept in this browser with the line');
  ok(asked.every((h) => h === 'lm-api-reads.fantasy.espn.com'), 'reads only', [...new Set(asked)].join());
  network = null;

  eq(card.returnArgs([{ played: true }, { played: false }, {}, null]).played, [true, false, null, null], 'a page’s entries hand it to the card');
}

// ----------------------------------------------------------------- 4. the card
{
  const fn = value.withFreeAgents({ base: null, weeks: [7, 8], lookup: () => null }, () => null);
  eq(fn.weeks, [7, 8], 'the value lookup says which weeks are left, free agents’ too');

  // The six weeks on rosters: the week in play carries his SCORE as `projected`
  // (`done`), so `pregame` is what it was. Week 3 he was on no roster.
  const man = (o) => ({ playerId: 5, name: 'Six Weeks', position: 'WR', proTeam: 'BUF', proTeamId: 2, seasonAvg: 7.4, posRank: 30, ...o });
  const squad = (o) => [{ id: 1, players: o ? [man(o)] : [] }];
  const WEEKS = new Map([
    [1, squad({ projected: 12, actual: 18, played: true })],
    [2, squad({ projected: 8, actual: 0, played: true })],
    [3, squad(null)],
    [4, squad({ projected: 9, actual: 5 })],                              // his bye
    [5, squad({ projected: 11, actual: 0, played: false })],
    [6, squad({ projected: -1, pregame: 10, actual: -1, done: true, played: true })],
    [7, squad({ projected: 14, actual: null })],
  ]);
  const build = (weeks = WEEKS) => card.playerCardFromWeeks(weeks, man(), { weeks: [1, 2, 3, 4, 5, 6, 7], currentWeek: 6, byes: { 2: 4 } });
  const src = () => null;
  src.weeks = [6, 7];
  src.fill = () => 8;
  const glance = (c) => {
    card.hideTip();
    card.showCard(card.registerRun(c, 't'), document.getElementById('at'));
    return document.querySelector('#tipCard .tc-glance').textContent.replace(/\s+/g, ' ');
  };
  let line = { projected: 7.9, actual: 20, played: true };
  card.setLooseSource({ lookup: () => line, request: async () => {} });
  card.setValueSource(src);
  // 18, 0 and −1 over the line; 20 below it; the bye and the missed game out.
  eq(glance(build()), 'Avg 7.4 · Proj 10.0 · Start 5.7 (3) · WR #30', 'the card: Start on the line, after Proj');
  src.weeks = [7];
  eq(glance(build()), 'Avg 7.4 · Proj 10.0 · Start 5.7 (3) · WR #30', 'the same once the week is past');
  line = { projected: 11, actual: 0, played: false };
  ok(!/Start/.test(glance(build())), 'that week unplayed: every week counts, so it equals Avg and is hidden', glance(build()));
  // Projected under the line: counted, it would be a week below and he'd be shown.
  line = { projected: 7, actual: 0, played: false };
  ok(!/Start/.test(glance(build())), 'a filled week he did not play is left out, whichever side of the line', glance(build()));
  line = { projected: 11, actual: 0 };
  ok(!/Start/.test(glance(build())), '(still every week)', glance(build()));
  line = null;
  ok(!/Start/.test(glance(build())), 'a week on no roster ESPN has nothing for: no figure', glance(build()));
  line = { projected: 7.9, actual: 20, played: true };
  ok(!/Start/.test(glance(build(new Map([...WEEKS].filter(([w]) => w !== 1))))), 'a week not read: no figure');
  src.fill = () => 10;
  ok(!/Start/.test(glance(build())), 'under three counted weeks: nothing');
  src.fill = () => null;
  ok(!/Start/.test(glance(build())), 'no line: nothing');
  src.fill = () => 8;
  eq(glance({ ...build(), start: null }), 'Avg 7.4 · Proj 10.0 · WR #30', 'a page that says there is none wins');
  const own = S.startAvg({ rows: SIX, line: 8 });
  ok(/Start 5\.7 \(3\)/.test(glance({ ...build(), playerId: null, start: own })), 'and one that hands its own in is printed');
  card.setValueSource(null);
}

console.log(fail ? `\n${pass} passed, ${fail} failed` : `\nAll ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
