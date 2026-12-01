// THE PLAYOFF STASH (js/waiver-gain.js `playoffStash`): the Playoffs page's Gain.
//
//   node test-playoff-stash.mjs
//
// Tim, 2026-11-30: "Playoff stash list (players by gain to HIS lineup in weeks
// 15-17, with who to drop)." docs/december-wave-plan.md C and its AFTER REVIEW.
// Every figure in part 1 is worked out by hand in the comments; part 2 is brute
// force on squads of the real size, never through the engine's trade call.

import path from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { parseHTML } from 'linkedom';
import { REPO } from './repo.mjs';

const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
const { playoffStash, openSpots, stashBarred, gainBase, gainOf } = await imp('js/waiver-gain.js');
const { setIrSlots, setCutValue } = await imp('js/trade.js');
const { optimalLineup, DEFAULT_SLOTS } = await imp('js/forecast.js');
const { assessLineup, positionFloors } = await imp('js/floor.js');

let pass = 0, fail = 0;
const ok = (c, name, detail = '') => { if (c) pass++; else { fail++; console.log(`FAIL ${name}${detail ? ` - ${detail}` : ''}`); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const r1 = (n) => { const r = Math.round(n * 10) / 10; return r === 0 ? 0 : r; };

// ===========================================================================
// 1. By hand: QB, RB, WR, FLEX, K. Regular weeks 13-14, playoff weeks 15-16.
// ===========================================================================
//
//              13  14 | 15  16
//   QB  Qb     20  20 | 20  20
//   RB  Rb1    14  14 | 14  14
//   RB  Rb2     9   9 |  9   9
//   WR  Wr1    12  12 | 12  12
//   WR  Wr2    15  15 |  6   6     starts before the playoffs, idle in them
//   TE  Te      4   4 |  7   7     idle throughout
//   K   Kick    8   8 |  8   0     bye in week 16
//
// Weeks 15, 16 today: 20+14+12+9(FLEX)+8 = 63, then 55.
// Weeks 13, 14 today: 20+14+15(Wr2)+12(FLEX)+8 = 69 each, 138.
//
//   A WR 13 13   out goes Rb2 (9) from the FLEX: +4, +4 = +8. Idle in 15-16:
//                Wr2 (12 points) and Te (14): Wr2 goes. Weeks 13-14 without Wr2:
//                20+14+12+9+8 = 63 each, 126 - 138 = -12.
//   B K   0  7   +7 over the bye; with a K floor of 6 the bye is already 6: +1.
//   C WR  6  6   worse than the bench at every slot: 0.
const WK = [13, 14, 15, 16];
const PO = [15, 16];
const REG = [13, 14];
const man = (playerId, name, position, byWeek, more = {}) => ({ playerId, name, position, byWeek, ...more });
const roster = () => [
  man(1, 'Qb', 'QB', [20, 20, 20, 20]), man(2, 'Rb1', 'RB', [14, 14, 14, 14]),
  man(3, 'Rb2', 'RB', [9, 9, 9, 9]), man(4, 'Wr1', 'WR', [12, 12, 12, 12]),
  man(5, 'Wr2', 'WR', [15, 15, 6, 6]), man(6, 'Te', 'TE', [4, 4, 7, 7]),
  man(7, 'Kick', 'K', [8, 8, 8, 0]),
];
const projFor = (p, w) => { const v = p.byWeek[WK.indexOf(w)]; return typeof v === 'number' ? v : null; };
const slots = [0, 2, 4, 23, 17];
const stash = (o = {}) => playoffStash({ players: roster(), slots, weeks: PO, regular: REG, projFor, ...o });
const A = man(101, 'A', 'WR', [13, 13, 13, 13]);
const B = man(102, 'B', 'K', [7, 7, 0, 7]);
const C = man(103, 'C', 'WR', [30, 30, 6, 6]);
{
  const a = stash().of(A);
  eq(a.total, 8, 'A: +4 and +4, summed over the playoff weeks');
  eq(a.weeks.map((w) => [w.week, w.before, w.after, w.delta]), [[15, 63, 67, 4], [16, 55, 59, 4]], 'A: week by week');
  eq(a.drop && a.drop.name, 'Wr2', 'A: Wr2 costs the playoff weeks nothing and goes');
  eq(a.cost, -12, 'A: AND WR2 COSTS 12 POINTS IN WEEKS 13-14, which the figure says');
  eq(stash({ regular: [] }).of(A).cost, null, 'A: no regular week left, no regular cost');

  eq(stash().of(C), { total: 0, weeks: [], drop: null, cost: null }, 'C: worse than the bench in the playoffs gains 0, whatever they do before');

  eq(stash().of(B).total, 7, 'B: the kicker covers the bye');
  const floors = new Map([['K', { value: 6, position: 'K', name: 'Wire K', rank: 3, want: 3 }]]);
  eq(stash({ floors }).of(B).total, 1, 'B: ZERO IS THE FLOOR: 7 against a floor of 6 is +1');
  eq(stash({ floors, open: 1 }).of(B).total, 1, 'B: the floor holds with an open spot too');
  eq(stash({ floors }).of(man(104, 'D', 'K', [0, 0, 0, 5])).total, 0, 'a kicker under the floor gains 0');
  // Dropping a man the regular weeks need, but the wire covers: the cost is floored as well.
  // Without Wr2: WR 12, FLEX max(9, floor 11) = 11, so 65 a week: 130 - 138 = -8.
  eq(stash({ floors: new Map([['WR', { value: 11, position: 'WR', name: 'W', rank: 3, want: 3 }]]) }).of(A).cost, -8,
    'the regular cost is measured with the floor');

  // The Value breaks the tie between idle men (the site's cut rule).
  setCutValue((id) => ({ 5: 4.2, 6: 0.3 }[id] ?? 9));
  const v = stash().of(A);
  eq([v.drop && v.drop.name, v.cost], ['Te', 0], 'setCutValue: of two idle men the lower Value goes, and Te costs weeks 13-14 nothing');

  // NEVER BELOW 0. A TE slot nobody fills: the arriving TE (1 point) is guarded
  // as the only one, so the engine drops Rb2 (5) and loses 4 a week.
  const thin = [man(1, 'Qb', 'QB', [20, 20, 20, 20]), man(2, 'Rb1', 'RB', [10, 10, 10, 10]), man(3, 'Rb2', 'RB', [5, 5, 5, 5])];
  const te = man(105, 'E', 'TE', [1, 1, 1, 1]);
  const thinSlots = [0, 2, 6, 23];
  eq(gainOf(gainBase({ players: thin, slots: thinSlots, weeks: PO, projFor }), te).total, -8, 'the fixture has teeth: the bare engine says -8');
  eq(playoffStash({ players: thin, slots: thinSlots, weeks: PO, regular: REG, projFor }).of(te),
    { total: 0, weeks: [], drop: null, cost: null }, 'NEVER BELOW 0, and nobody is named as the drop');
  setCutValue(null);
}
{
  // AN OPEN SPOT. Everybody starts; a QB a point better in week 16 only. Full
  // squad: the cheapest man to cut is that QB himself, 0. An open spot: +1.
  const full = roster().filter((p) => ![5, 6].includes(p.playerId));
  const qb = man(106, 'Q2', 'QB', [0, 0, 19, 21]);
  const of = (open) => playoffStash({ players: full, slots, weeks: PO, regular: REG, projFor, open }).of(qb);
  eq(of(0).total, 0, 'full squad: nobody is worth dropping for him');
  eq([of(1).total, of(1).drop, of(1).cost], [1, null, null], 'OPEN SPOT: +1, and nobody is dropped');
  eq(stash({ open: 1 }).of(A).drop, null, 'open spot: A joins and Wr2 stays');
  const team = (n, ir = 0) => ({ players: Array.from({ length: n + ir }, (_, i) => ({ playerId: i, lineupSlotId: i < n ? 20 : 21 })) });
  eq(openSpots([team(16), team(15)], team(15)), 1, 'openSpots: one short of the fullest squad');
  eq(openSpots([team(16), team(16)], team(16)), 0, 'openSpots: a full squad has none');
  eq(openSpots([team(16), team(15, 1)], team(15, 1)), 1, 'openSpots: a man in an IR slot holds no spot');
  eq(openSpots([team(16, 2), team(16)], team(16)), 0, 'openSpots: and another squad’s IR men invent none');
  eq(openSpots([], null), 0, 'openSpots: no squad, none');
}
{
  // THE IR SLOT. An OUT arrival takes an open one; a man in one is never the drop.
  const hurt = man(107, 'H', 'WR', [13, 13, 13, 13], { injuryStatus: 'OUT' });
  setIrSlots(1);
  eq([stash().of(hurt).total, stash().of(hurt).drop], [8, null], 'setIrSlots: an OUT arrival goes into the open IR slot, nobody is dropped');
  setIrSlots(0);
  eq(stash().of(hurt).drop && stash().of(hurt).drop.name, 'Wr2', 'no IR slot: somebody is');
  setIrSlots(1);
  const inIr = roster().map((p) => (p.playerId === 5 ? { ...p, lineupSlotId: 21 } : p));
  eq(stash({ players: inIr }).of(A).drop?.name, 'Te', 'a man in an IR slot is never the drop');
  setIrSlots(null);
}
// K and D/ST stay out; a low Value does not bar a man here (Tim's Value rule is about trades).
eq(['K', 'DST', 'WR', 'QB', 'RB', 'TE'].map((position) => stashBarred({ position }, 0)),
  [true, true, false, false, false, false], 'no K and no D/ST is suggested; a Value under 1 is');

// ===========================================================================
// 2. Random squads at the real size, against trying every drop by hand
// ===========================================================================
{
  const rng = (seed) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
  const LEVEL = { QB: 17, RB: 11, WR: 11, TE: 7, DST: 6.5, K: 8 };
  const PLAN = ['QB', 'QB', 'RB', 'RB', 'RB', 'RB', 'RB', 'WR', 'WR', 'WR', 'WR', 'WR', 'TE', 'TE', 'DST', 'K'];
  const WIRE = { QB: 10, RB: 22, WR: 28, TE: 12, DST: 13, K: 15 };
  const weeks = [15, 16, 17], regular = [13, 14], all = [13, 14, 15, 16, 17];
  const at = (p, w) => p.byWeek[all.indexOf(w)];
  const total = (ros, ws, floors) => ws.reduce((t, w) => t +
    assessLineup(optimalLineup(ros.map((p) => ({ ...p, projected: at(p, w) })), DEFAULT_SLOTS).starters, DEFAULT_SLOTS, floors).total, 0);
  let n = 0, pos = 0, neg = 0, wrong = 0, wrongOpen = 0, costWrong = 0, costed = 0, firstBad = '';
  for (let seed = 1; seed <= 4; seed++) {
    const rand = rng(seed * 6151);
    const make = (id, position, q) => man(id, `${position}${id}`, position,
      all.map(() => (rand() < 0.08 ? 0 : Math.round(LEVEL[position] * q * (0.7 + rand() * 0.6) * 2) / 2)));
    const players = PLAN.map((p, i) => make(i + 1, p, 0.7 + rand() * 0.7));
    let id = 1000;
    const wire = Object.entries(WIRE).flatMap(([p, k]) => Array.from({ length: k }, () => make(id++, p, 0.5 + rand() * 0.8)));
    for (const floors of [null, positionFloors(wire.map((p) => ({ ...p, projected: p.byWeek[0] })), { week: 13 })]) {
    const o = { players, slots: DEFAULT_SLOTS.slice(), weeks, regular, projFor: at, floors };
    const s0 = playoffStash(o), s1 = playoffStash({ ...o, open: 1 });
    const now = total(players, weeks, floors), nowReg = total(players, regular, floors);
    for (const fa of wire) {
      n++;
      const g = s0.of(fa), g1 = s1.of(fa);
      const every = players.concat([fa]);
      const brute = Math.max(...every.map((out) => total(every.filter((p) => p !== out), weeks, floors))) - now;
      if (Math.abs(g.total - r1(brute)) > 0.051) { wrong++; firstBad ||= `${seed} ${fa.name}: ${g.total} vs ${brute}`; }
      if (Math.abs(g1.total - r1(total(every, weeks, floors) - now)) > 0.051) wrongOpen++;
      if (g.total > 0) pos++;
      if (g.total < 0 || g1.total < 0) neg++;
      if (g.drop) {
        const want = r1(total(players.filter((p) => p.playerId !== g.drop.playerId), regular, floors) - nowReg);
        if (want !== 0) costed++;
        if (g.cost > 0 || Math.abs(g.cost - want) > 0.051) costWrong++;
      }
    }
    }
  }
  ok(n === 800 && pos > 120, 'random: 4 squads x 100 free agents, floor off and on, plenty gain', `${n}, ${pos}`);
  eq(wrong, 0, `random: the gain is the best any drop could give ${firstBad}`);
  eq(wrongOpen, 0, 'random: with an open spot, the gain is the whole squad plus him');
  eq(neg, 0, 'random: never below 0');
  eq(costWrong, 0, 'random: the regular cost is the dropped man’s, never above 0');
  ok(costed > 5, 'random: some drops really cost the regular weeks', String(costed));
}

// ===========================================================================
// 3. The Playoffs page on a live league: the floors, the IR slots and the Values
//    really reach the engine. Only its season.js, espn.js and connection.js are
//    stubbed; the squad is part 1's, with a man in an IR slot.
// ===========================================================================
{
  const { document, window } = parseHTML('<!doctype html><html><body><section class="panel" id="poPlayers"></section></body></html>');
  window.location = { href: 'http://localhost/playoffs.html', origin: 'http://localhost', protocol: 'http:', pathname: '/playoffs.html', search: '', hash: '' };
  const store = new Map();
  Object.assign(globalThis, {
    window, document, location: window.location,
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() },
    fetch: async (u) => { throw new Error(`unexpected network call: ${u}`); },
    HTMLElement: window.HTMLElement, CustomEvent: window.CustomEvent, Event: window.Event, Node: window.Node,
    getComputedStyle: () => ({ position: '', getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: (id) => clearTimeout(id),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  window.localStorage = globalThis.localStorage;
  if (!window.postMessage) window.postMessage = () => {};

  const SLOT = { Qb: 0, Rb1: 2, Rb2: 23, Wr1: 4, Wr2: 20, Te: 20, Kick: 17, Ir: 21 };
  const mine = roster().concat([man(8, 'Ir', 'WR', [0, 0, 0, 0])]);
  const VALUES = { 5: 4.2, 6: 0.3, 8: 0.1, 101: 5, 107: 5, 108: 0.9 };
  const wire = [A, man(107, 'H', 'WR', [13, 13, 13, 13], { injuryStatus: 'OUT' }), man(108, 'Low', 'WR', [13, 13, 13, 13]), man(109, 'Wk', 'K', [12, 12, 12, 12])];
  // Any later playoff week repeats week 16.
  const on = (p, w, more = {}) => ({ proTeam: 'DAL', injuryStatus: 'ACTIVE', percentOwned: 50, seasonAvg: 9, ...p, projected: p.byWeek[Math.min(w, 16) - 13], ...more });
  const squads = (w) => [
    { id: 1, name: 'Ann One', players: mine.map((p) => on(p, w, { lineupSlotId: SLOT[p.name], started: SLOT[p.name] < 20 || SLOT[p.name] === 23 })) },
    { id: 2, name: 'Bob Two', players: mine.map((p) => on({ ...p, playerId: p.playerId + 500, name: `Z${p.name}` }, w, { lineupSlotId: SLOT[p.name], started: SLOT[p.name] < 20 || SLOT[p.name] === 23 })) },
  ];
  const game = (week) => ({ week, homeId: 1, awayId: 2, homeName: 'Ann One', awayName: 'Bob Two', homeScore: null, awayScore: null, winner: 'UNDECIDED' });
  const schedule = { weeks: REG, teams: squads(13).map(({ id, name }) => ({ id, name })), games: REG.map(game), byWeek: new Map(REG.map((w) => [w, [game(w)]])), irSlots: 2 };
  const asked = [];
  globalThis.__stash = {
    schedule, squads, asked, values: { lookup: (id) => VALUES[id] ?? 9, weeks: [13, 14, 15, 16] },
    wire: (w) => wire.map((p) => on(p, w)),
    floors: new Map([['WR', { value: 11, position: 'WR', name: 'W', rank: 3, want: 3 }]]),
  };
  const stub = 'data:text/javascript,' + encodeURIComponent(`const s = globalThis.__stash;
    export const fetchSchedule = async () => s.schedule, fetchFloors = async (w) => { s.asked.push(w); return s.floors; },
      fetchPlayerValues = async () => s.values, fetchValueBase = async () => null, fetchByeWeeks = async () => ({}),
      fetchWeeksRosters = async (ws) => new Map(ws.map((w) => [w, s.squads(w)])), fetchWireWeek = async (w) => s.wire(w),
      configure = () => {}, getConfig = () => ({ leagueId: '1', season: 2026, teamId: 1 }),
      savedConfig = () => ({ leagueId: '1', season: 2026, teamId: 1 }), onConnection = () => {};`);
  register('data:text/javascript,' + encodeURIComponent(`export const resolve = (spec, ctx, next) =>
    /\\/js\\/playoffs-players\\.js$/.test(ctx.parentURL || '') && ['./season.js', './espn.js', './connection.js'].includes(spec)
      ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : next(spec, ctx);`));
  const { playoffWeeks, floorWeek, normalizeSchedule } = await imp('js/capture.js');
  const n = playoffWeeks(schedule).length;
  const { mountPlayoffPlayers } = await imp('js/playoffs-players.js');
  const host = document.getElementById('poPlayers');
  await mountPlayoffPlayers(host);
  const cell = (id) => host.querySelector(`tr[data-player="${id}"] td.gain`);
  for (let i = 0; i < 200 && (!cell(101) || cell(101).classList.contains('wait')); i++) await new Promise((r) => setTimeout(r, 20));
  const text = (id) => (cell(id) ? cell(id).textContent.replace(/[▲▼]/g, '').trim() : null);
  const card = (id) => {
    cell(id)?.dispatchEvent(new window.Event('mouseover', { bubbles: true }));
    return (document.getElementById('statCard')?.textContent || '').replace(/\s+/g, ' ');
  };
  // With the WR floor of 11 the FLEX is worth 11, not Rb2's 9, before A: 13 is +2 a week.
  eq(text(101), `+${(2 * n).toFixed(1)}`, 'page: A’s gain is over the FLOOR');
  ok(/Drop Te/.test(card(101)), 'page: the lowest Value goes, and never the man in an IR slot', card(101));
  ok(/Weeks 13–14 without Te0$/.test(card(101)), 'page: the regular weeks without him', card(101));
  eq(text(107), `+${(2 * n).toFixed(1)}`, 'page: the OUT arrival gains the same');
  ok(/Open IR slot/.test(card(107)), 'page: and takes the open IR slot', card(107));
  eq(text(108), `+${(2 * n).toFixed(1)}`, 'page: A FREE AGENT WITH A VALUE UNDER 1 IS PRICED');
  eq([text(109), text(1), text(501)], ['—', '—', '—'], 'page: a dash for a K, a man of yours and a taken one');
  eq(asked, [floorWeek(normalizeSchedule(schedule, { isDemo: false }))], 'page: the floors are asked for once, for the week the page itself reads them for');
}
console.log(`\ntest-playoff-stash: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
