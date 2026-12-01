// Autopilot's rules: when the worker runs, how it reads ESPN, and which free
// agent is "massive".
//
//   node test-autopilot.mjs
//
// Tim, 2026-11-30: "could you make it so that you can turn on a setting that
// automatically makes obvious decisions on the cite for you? If a massive
// player on the waivers pops up and you have a free spot open, automatically
// pick him up. Automatically make you lineups so that they're optimal for
// highest proj (and check right before each game starts)."
//
// extension/autopilot.js is pure and is run here as shipped. NOTHING here
// talks to ESPN. Two fixtures:
//   - tests/fixtures/autopilot-1241838-2026-wk12.json: the PUBLIC test league's
//     own answers, read 2026-11-30 (one team's roster with mTeam and mSettings,
//     twenty free agents, one player on waivers, the NFL schedule);
//   - the sample league (js/demo-rosters.js), with the SITE's own Values
//     (js/season.js `fetchWireValues`).
//
// PARTS
//   1. one lineup solver and one Value function, in the worker and on the site
//   2. the worker's reading of ESPN = the site's own parsers, on the real reads
//   3. the alarm times ("check right before each game starts")
//   4. the massive rule, on the sample league and case by case
//   5. each part of the rule matters (the rule's source broken one line at a time)
//   6. what the site may ask, the memory, the panel's lines

import fs from 'node:fs';
import vm from 'node:vm';
import { repoFile, moduleUrl } from './repo.mjs';

let pass = 0;
let fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg,
  `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

// The site's modules read localStorage on import.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };

const src = (rel) => fs.readFileSync(repoFile(rel), 'utf8');
const AUTOPILOT_SRC = src('extension/autopilot.js');

/** The extension's pure files in a fresh context, the way the worker loads them. */
function load(autopilotSource = AUTOPILOT_SRC) {
  const context = { console, URL };
  vm.createContext(context);
  for (const f of ['lineup-guard.js', 'lineup-core.js', 'value-core.js', 'pickup-guard.js']) {
    vm.runInContext(src(`extension/${f}`), context, { filename: f });
  }
  vm.runInContext(autopilotSource, context, { filename: 'autopilot.js' });
  return context;
}
const W = load();                 // the worker's copies
const A = W.Autopilot;

const espn = await import(moduleUrl('js/espn.js'));
const forecast = await import(moduleUrl('js/forecast.js'));
const auto = await import(moduleUrl('js/auto-lineup.js'));
const value = await import(moduleUrl('js/value.js'));
const season = await import(moduleUrl('js/season.js'));
const demo = await import(moduleUrl('js/demo-rosters.js'));

const FX = JSON.parse(src('tests/fixtures/autopilot-1241838-2026-wk12.json'));
const swidOf = (n) => `{${String(n).padStart(8, '0')}-AAAA-4BBB-8CCC-${String(n).padStart(12, '0')}}`;
const clone = (v) => JSON.parse(JSON.stringify(v));

// ===========================================================================
// PART 1 — one solver, one Value
// ===========================================================================
{
  const core = globalThis.FFLineupCore;       // what the site's modules loaded
  ok(core && typeof core.optimalLineup === 'function', 'the site loads extension/lineup-core.js');
  ok(auto.runAutoLineup === core.runAutoLineup, 'js/auto-lineup.js hands out the shared runAutoLineup itself');
  ok(auto.bestLineup === core.bestLineup && auto.decide === core.decide, 'and the shared bestLineup and decide');
  ok(value.playerValue === globalThis.FFValueCore.playerValue, 'js/value.js hands out the shared playerValue itself');
  ok(espn.SLOT_ELIGIBILITY === core.SLOT_ELIGIBILITY, 'js/espn.js hands out the shared slot table itself');

  const code = (rel) => src(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  ok(/return globalThis\.FFLineupCore\.optimalLineup\(players, slots\);/.test(code('js/forecast.js')),
    'js/forecast.js optimalLineup is the shared solver, called straight through');
  ok(!/function (decide|bestLineup|runAutoLineup)\b/.test(code('js/auto-lineup.js')), 'js/auto-lineup.js keeps no copy of the rule');
  ok(!/function (valueOf|playerValue|restAvg)\b/.test(code('js/value.js')), 'js/value.js keeps no copy of Value');
  const worker = code('extension/background.js');
  ok(/importScripts\('lineup-guard\.js', 'lineup-core\.js', 'value-core\.js', 'injury-core\.js', 'pickup-guard\.js', 'drop-guard\.js', 'ir-guard\.js', 'autopilot\.js', 'practice\.js'\)/.test(worker),
    'the worker loads the same files');
  // The return-week rule too: one copy, handed out by the site's own modules.
  const gains = await import(moduleUrl('js/injury-gains.js'));
  ok(gains.returnWeek === globalThis.FFInjuryCore.returnWeek, 'js/injury-gains.js hands out the shared returnWeek itself');
  ok(espn.parseInjuryDetails === globalThis.FFInjuryCore.parseInjuryDetails, 'js/espn.js hands out the shared parseInjuryDetails itself');
  ok(!/function (returnWeek|parseInjuryDetails)\b/.test(code('js/injury-gains.js') + code('js/espn.js') + worker + code('extension/autopilot.js') + code('extension/drop-guard.js')),
    'and nobody keeps a second copy of either');
  ok(!/function (optimalLineup|decide|bestLineup|valueOf|playerValue)\b/.test(worker), 'and writes no solver or Value of its own');
  ok(/FFLineupCore\.runAutoLineup\(/.test(worker), 'the worker’s lineup run is the shared runAutoLineup');
  ok(!/function (optimalLineup|playerValue)\b/.test(code('extension/autopilot.js')), 'autopilot.js has no solver or Value either');

  // The same answer from both doors, on a real squad.
  const rows = A.rosterOf(FX.league, 4, 12).filter((p) => p.lineupSlotId !== 21)
    .map((p) => ({ position: p.position, projected: p.projected ?? 0, id: p.playerId }));
  const slots = A.slotsOf(FX.league);
  const a = forecast.optimalLineup(rows, slots);
  const b = W.FFLineupCore.optimalLineup(rows, slots);
  same(b.starters.map((s) => [s.id, s.slotId]), a.starters.map((s) => [s.id, s.slotId]),
    'worker and site pick the same starters for the public league’s team 4');
  same(a.starters.length, 10, 'ten starters');
}

// ===========================================================================
// PART 2 — the worker reads ESPN the way the site does
// ===========================================================================
{
  const entries = FX.league.teams.find((t) => t.id === 4).roster.entries;
  const rows = A.rosterOf(FX.league, 4, 12);
  same(rows.length, 19, 'team 4: 19 players in the read');
  let diff = 0;
  entries.forEach((e, i) => {
    const site = espn.parsePlayerWeek(e.playerPoolEntry, 12);
    const mine = rows[i];
    for (const k of ['playerId', 'name', 'position', 'proTeamId', 'projected']) if (mine[k] !== site[k]) diff++;
    if (mine.lineupSlotId !== e.lineupSlotId) diff++;
    if (mine.locked !== (e.playerPoolEntry.lineupLocked !== false)) diff++;
  });
  same(diff, 0, 'every row = js/espn.js parsePlayerWeek (id, name, position, NFL team, projection), slot and lock as sent');
  ok(rows.filter((p) => typeof p.projected === 'number').length >= 15, 'the week’s projections are found', JSON.stringify(rows.map((p) => p.projected)));
  same(A.rosterOf(FX.league, 99, 12), [], 'a team that is not in the read: no rows');
  same(A.rosterOf(FX.league, 3, 12), [], 'another team (rosterForTeamId leaves it without a roster): no rows');

  same(A.slotsOf(FX.league), [0, 2, 2, 4, 4, 4, 6, 16, 17, 23], 'the starting slots: QB, 2 RB, 3 WR, TE, D/ST, K, FLEX');
  same(A.slotsOf(FX.league).slice().sort(), forecast.slotsFromCounts(Object.fromEntries(
    Object.entries(FX.league.settings.rosterSettings.lineupSlotCounts).filter(([id, n]) => n > 0 && id !== '20' && id !== '21')
  )).slice().sort(), 'the same slots js/forecast.js slotsFromCounts makes');
  same(A.slotsOf(null), [], 'no settings: no slots');
  same(A.slotsOf(FX.league).length + 7, W.PickupGuard.rosterSize(FX.league), 'starters + 7 bench = the guard’s roster size (17)');

  // The wire (week 13).
  const wire = A.wireOf(FX.wire, FX.wireWeek);
  same(wire.length, 20, 'twenty free agents in the read');
  let wdiff = 0;
  FX.wire.players.forEach((e, i) => {
    const site = espn.parseFreeAgent(e, FX.wireWeek);
    for (const k of ['playerId', 'name', 'position', 'proTeamId', 'projected', 'status', 'waiverClears']) if (wire[i][k] !== site[k]) wdiff++;
  });
  same(wdiff, 0, 'every row = js/espn.js parseFreeAgent (id, name, position, NFL team, projection, status, waiver time)');
  FX.one.players.forEach((e, i) => {
    const site = espn.parseFreeAgent(e, 12);
    const mine = A.wireOf(FX.one, 12)[i];
    for (const k of ['playerId', 'position', 'projected', 'status', 'waiverClears']) if (mine[k] !== site[k]) wdiff++;
  });
  same(wdiff, 0, 'and the same for the player on waivers and the rostered one');
  ok(wire.every((m) => m.status === 'FREEAGENT' && m.onTeamId === 0 && m.locked === false), 'all twenty are free agents, unlocked, on no team');

  // One player by id, current week: on waivers, with the time they clear.
  const [dicker, hampton] = A.wireOf(FX.one, 12);
  same([dicker.name, dicker.status, dicker.waiverClears, dicker.locked], ['Cameron Dicker', 'WAIVERS', 1796198400000, true],
    'a player on waivers: status, when they clear, and locked');
  same([hampton.status, hampton.onTeamId, hampton.waiverClears], [null, 1, null], 'a rostered player: no wire status, the team named');

  // The NFL schedule.
  const pro = A.parsePro(FX.pro);
  same(pro.kick, espn.parseProKickoffs(FX.pro), 'kickoffs = js/espn.js parseProKickoffs');
  same(Object.keys(pro.kick).length, 32, '32 NFL teams have a game in weeks 12-13');
  ok(FX.pro.settings.proTeams.every((t) => !(t.byeWeek > 0) || pro.byes[t.id] === t.byeWeek), 'every bye week as ESPN sent it');
  same(Object.keys(pro.byes).length, 32, '32 bye weeks');
  same(A.parsePro(null), { kick: {}, byes: {} }, 'nothing read: nothing known');

  same(A.weeksLeft(FX.league), [12, 13, 14, 15, 16, 17], 'the weeks left: ESPN’s week through its last');
  same(A.weeksLeft({ scoringPeriodId: 18, status: { finalScoringPeriod: 17 } }), [], 'past the last week: none');
  same(A.weeksLeft({ scoringPeriodId: 12 }), [], 'no last week sent: none');
  same(A.weeksLeft(null), [], 'no read: none');

  // The pickup guard on the real read: this team is full, so it refuses.
  const G = W.PickupGuard;
  const me = swidOf(4);
  const team = FX.league.teams.find((t) => t.id === 4);
  same(G.freeSpots(FX.league, team), 0, 'team 4 holds 17 off IR and 2 on IR: no open spot');
  same(G.limitReached(FX.league, team), false, 'no acquisition limit in this league');
  const fa = FX.wire.players[2];   // Rachaad White, a free agent in the read
  const request = { leagueId: '1241838', season: 2026, week: 12, teamId: 4, playerId: fa.player.id };
  same(G.check({ request, league: FX.league, player: fa, swid: me, allowed: true }), { ok: false, reason: 'no-spot' },
    'the real read: a full roster is refused');
  const open = clone(FX.league);
  const cut = open.teams.find((t) => t.id === 4).roster.entries;
  cut.splice(cut.findIndex((e) => e.lineupSlotId === 20), 1);
  const res = G.check({ request, league: open, player: fa, swid: me, allowed: true });
  same(res.ok && res.body.items, [{ playerId: fa.player.id, type: 'ADD', toTeamId: 4 }], 'the same read with one bench player fewer: the add is built');
  same(G.check({ request: { ...request, playerId: FX.one.players[0].player.id }, league: open, player: FX.one.players[0], swid: me, allowed: true }),
    { ok: false, reason: 'not-free-agent' }, 'the player on waivers is refused even with a spot open');
  same(G.check({ request, league: open, player: fa, swid: swidOf(5), allowed: true }), { ok: false, reason: 'not-your-team' },
    'another manager’s id against team 4 is refused');
}

// ===========================================================================
// PART 3 — the alarm times
// ===========================================================================
const MIN = 60 * 1000;
{
  const { kick } = A.parsePro(FX.pro);
  const players = A.rosterOf(FX.league, 4, 12);
  const times = A.kickoffTimes({ players, kick, week: 12 });
  ok(times.length >= 3 && times.length <= 17, 'team 4’s players kick off at several times in week 12', String(times.length));
  ok(times.every((t, i) => i === 0 || t > times[i - 1]), 'ascending, no repeats');
  const active = players.filter((p) => p.lineupSlotId !== 21);
  ok(active.every((p) => !kick[p.proTeamId] || !kick[p.proTeamId][12] || times.includes(kick[p.proTeamId][12])),
    'every player off IR who plays has their kickoff in the list');
  ok(times.every((t) => active.some((p) => kick[p.proTeamId] && kick[p.proTeamId][12] === t)), 'and nothing else is in it');

  // A player on IR is not waited for.
  const K = { 1: { 12: 1000 * MIN }, 2: { 12: 2000 * MIN }, 3: { 12: 2000 * MIN }, 4: { 13: 5000 * MIN } };
  const squad = [
    { lineupSlotId: 0, proTeamId: 1 }, { lineupSlotId: 20, proTeamId: 2 }, { lineupSlotId: 2, proTeamId: 3 },
    { lineupSlotId: 21, proTeamId: 9 }, { lineupSlotId: 4, proTeamId: 4 }, { lineupSlotId: 4, proTeamId: null },
  ];
  same(A.kickoffTimes({ players: squad, kick: { ...K, 9: { 12: 3000 * MIN } }, week: 12 }), [1000 * MIN, 2000 * MIN],
    'two kickoff times: bench counts, two players in one game count once, IR and a bye do not');
  same(A.kickoffTimes({ players: squad, kick: {}, week: 12 }), [], 'no schedule: no times');
  same(A.kickoffTimes({ players: [], kick: K, week: 12 }), [], 'no players: no times');

  const T1 = 1000 * MIN;
  const T2 = 2000 * MIN;
  same(A.LEAD_MINUTES, [10, 2], 'checked 10 minutes and 2 minutes before a kickoff');
  same(A.alarmPlan({ kickoffs: [T2, T1], now: 0 }), [
    { name: `ff-kick-${T1}-10`, when: T1 - 10 * MIN }, { name: `ff-kick-${T1}-2`, when: T1 - 2 * MIN },
    { name: `ff-kick-${T2}-10`, when: T2 - 10 * MIN }, { name: `ff-kick-${T2}-2`, when: T2 - 2 * MIN },
  ], 'two alarms per kickoff, soonest first');
  same(A.alarmPlan({ kickoffs: [T1], now: T1 - 5 * MIN }), [{ name: `ff-kick-${T1}-2`, when: T1 - 2 * MIN }],
    'five minutes before: only the 2-minute alarm is left');
  same(A.alarmPlan({ kickoffs: [T1], now: T1 - 2 * MIN }), [], 'at the 2-minute mark itself: nothing left to set');
  same(A.alarmPlan({ kickoffs: [T1], now: T1 + 1 }), [], 'after kickoff: none');
  same(A.alarmPlan({ kickoffs: [T1, T1, T1], now: 0 }).length, 2, 'a repeated kickoff is one kickoff');
  same(A.alarmPlan({ kickoffs: [NaN, null, undefined, 'x'], now: 0 }), [], 'unreadable times: none');
  same(A.alarmPlan({ kickoffs: [], now: 0 }), [], 'no kickoffs: none');
  same(A.alarmPlan({ kickoffs: Array.from({ length: 50 }, (_, i) => (i + 1) * 100 * MIN), now: 0 }).length, 60, 'never more than 60 alarms');
  ok(A.isKickAlarm(`ff-kick-${T1}-10`) && !A.isKickAlarm('ff-tick') && !A.isKickAlarm(5), 'a kickoff alarm is known by its name');
  ok(A.isOurAlarm('ff-tick') && A.isOurAlarm(`ff-kick-${T1}-2`) && !A.isOurAlarm('other'), 'ours: the repeat and the kickoff alarms');
  same(A.TICK_MINUTES, 30, 'the slow repeat is every 30 minutes');

  // The real week: every alarm of team 4, set on the Tuesday before.
  const plan = A.alarmPlan({ kickoffs: times, now: times[0] - 3 * 24 * 60 * MIN });
  same(plan.length, times.length * 2, 'the real week: two alarms for each of team 4’s kickoff times');
}

// ===========================================================================
// PART 4 — the massive rule
// ===========================================================================
//
// The sample league, with the SITE's Values: js/season.js `fetchWireValues`
// gives every rostered player's Value (`lookup`) and every free agent's
// (`free`). The worker's rule is handed raw projections only and must come to
// the same numbers and the pick the sentence describes.
const got = await season.fetchWireValues({ demo: true });
const WEEKS = got.weeks;
const WEEK = WEEKS[0];
ok(WEEKS.length >= 1 && got.base && Object.keys(got.base.lines).length === 6, 'the sample league has frozen lines and weeks left', JSON.stringify(WEEKS));

const squadWeeks = new Map();
for (const w of WEEKS) {
  for (const t of demo.generateDemoWeekRosters(w).teams) for (const p of t.players) {
    if (!squadWeeks.has(p.playerId)) squadWeeks.set(p.playerId, {});
    squadWeeks.get(p.playerId)[w] = p.projected;
  }
}
const wireWeeks = new Map();
for (const w of WEEKS) for (const p of demo.generateDemoFreeAgents(w)) {
  if (!wireWeeks.has(p.playerId)) wireWeeks.set(p.playerId, {});
  wireWeeks.get(p.playerId)[w] = p.projected;
}
// Free in every week left, as on ESPN (the sample league moves a few players
// between weeks; the site's `free` leaves those out the same way).
const DEMO_WIRE = demo.generateDemoFreeAgents(WEEK).filter((p) => !got.byId.has(p.playerId)).map((p) => ({
  playerId: p.playerId, name: p.name, position: p.position, proTeamId: null, projected: p.projected,
  status: 'FREEAGENT', waiverClears: null, onTeamId: 0, locked: false, byWeek: wireWeeks.get(p.playerId),
}));
const demoTeam = (id) => {
  const t = demo.generateDemoWeekRosters(WEEK).teams.find((x) => x.id === id);
  const roster = t.players.map((p) => ({
    playerId: p.playerId, name: p.name, position: p.position, lineupSlotId: p.lineupSlotId, proTeamId: null,
    projected: p.projected, locked: false,
  }));
  return { name: t.name, roster, rosterWeeks: Object.fromEntries(roster.map((p) => [p.playerId, squadWeeks.get(p.playerId)])) };
};
const SLOTS = forecast.DEFAULT_SLOTS;
const pickFor = (autopilot, team, over = {}) => autopilot.pickCandidate({
  base: got.base, weeks: WEEKS, week: WEEK, byes: {}, slots: SLOTS, roster: team.roster, rosterWeeks: team.rosterWeeks,
  wire: DEMO_WIRE, ...over,
});

let EXAMPLE = null;
{
  same(DEMO_WIRE.length, got.free.size, 'the sample wire here is the site’s own list of free agents');
  for (let id = 1; id <= 10; id++) {
    const team = demoTeam(id);
    const res = pickFor(A, team);
    same(res.starters.length, 10, `team ${id}: ten starters`);
    ok(res.starters.every((s) => s.value === got.lookup(s.playerId)), `team ${id}: every starter’s Value is the site’s own`,
      JSON.stringify(res.starters.map((s) => [s.value, got.lookup(s.playerId)])));

    // The sentence, worked out separately from the site's numbers alone.
    const qualifies = [...got.free.entries()].filter(([, f]) => f.value !== null && res.starters.some((s) => {
      const v = got.lookup(s.playerId);
      return v !== null && espn.SLOT_ELIGIBILITY[s.slotId].includes(f.position) && f.value > v;
    }));
    const best = qualifies.reduce((a, b) => (a === null || b[1].value > a[1].value ? b : a), null);
    same(res.pick ? [res.pick.playerId, res.pick.value] : null, best ? [best[0], best[1].value] : null,
      `team ${id}: the pick is the free agent the sentence names, at the site’s Value`);
    if (id === 9) EXAMPLE = { team: team.name, pick: res.pick, starters: res.starters };
  }
  // Tim's own words as a test, on the sample league's team 9 ("Tim").
  ok(EXAMPLE && EXAMPLE.pick, 'the sample league’s team 9 has a free agent worth picking up');
  if (EXAMPLE && EXAMPLE.pick) {
    console.log(`EXAMPLE (sample league, team ${EXAMPLE.team}, weeks ${WEEKS.join('-')}): `
      + `${EXAMPLE.pick.name} (${EXAMPLE.pick.position}) Value ${EXAMPLE.pick.value.toFixed(1)} `
      + `> starter ${EXAMPLE.pick.over.name} Value ${EXAMPLE.pick.over.value.toFixed(1)}`);
    ok(EXAMPLE.pick.value > EXAMPLE.pick.over.value, 'the pick is worth more than the starter named');
  }
}

// ---- case by case, on team 9 ----
const T9 = demoTeam(9);
const BASE_PICK = pickFor(A, T9);
const flexStarter = BASE_PICK.starters.reduce((a, b) => (b.value < a.value ? b : a));
const TOP = DEMO_WIRE.find((m) => m.playerId === BASE_PICK.pick.playerId);
const cases = (autopilot) => {
  const out = {};
  const run = (over) => pickFor(autopilot, T9, over);
  const idOf = (r) => (r.pick ? r.pick.playerId : null);
  // 1. the plain pick
  out.plain = idOf(run({}));
  // 2. a wire where nobody beats a starter they could replace
  const dst = BASE_PICK.starters.find((s) => s.position === 'DST');
  const weakDst = DEMO_WIRE.filter((m) => m.position === 'DST');
  out.noneBeats = idOf(run({ wire: weakDst.filter((m) => (got.free.get(m.playerId).value ?? -1) <= dst.value) }));
  // 3. worth more than a starter — but only one they cannot replace
  out.wrongSlot = idOf(run({ wire: weakDst }));
  // 4. exactly the starter's Value: not higher
  const twin = T9.roster.find((p) => p.playerId === flexStarter.playerId);
  out.equal = idOf(run({ wire: [{ ...TOP, playerId: 900001, position: twin.position, byWeek: T9.rosterWeeks[twin.playerId] }] }));
  // 5. on waivers: never picked, handed back as waiting
  const waiv = run({ wire: [{ ...TOP, status: 'WAIVERS', waiverClears: 1796198400000 }] });
  out.waivers = [idOf(waiv), waiv.waiting.map((w) => [w.playerId, w.until])];
  // 6. the best is on waivers: the best FREE AGENT is taken instead
  const second = DEMO_WIRE.filter((m) => m.playerId !== TOP.playerId);
  out.nextBest = idOf(run({ wire: [{ ...TOP, status: 'WAIVERS' }, ...second] }));
  // 7. their game has started
  out.locked = idOf(run({ wire: [{ ...TOP, locked: true }] }));
  // 8. ESPN names a team
  out.onTeam = idOf(run({ wire: [{ ...TOP, onTeamId: 3 }] }));
  // 9. an add of theirs already failed this week
  out.skipped = idOf(run({ wire: [TOP], skip: [TOP.playerId] }));
  // 10. already on his roster
  out.mine = idOf(run({ wire: [{ ...TOP, playerId: T9.roster[0].playerId }] }));
  // 11. the starter they would beat is on IR: IR players are not starters
  const onIr = { ...T9, roster: T9.roster.map((p) => (p.playerId === flexStarter.playerId ? { ...p, lineupSlotId: 21 } : p)) };
  out.irStarters = pickFor(autopilot, onIr).starters.some((s) => s.playerId === flexStarter.playerId);
  // 12. two qualify: the higher Value, whatever the order
  out.order = idOf(run({ wire: DEMO_WIRE.slice().reverse() }));
  // 13. no status sent
  out.noStatus = idOf(run({ wire: [{ ...TOP, status: null }] }));
  return out;
};
{
  const c = cases(A);
  same(c.plain, TOP.playerId, 'the plain pick');
  same(c.noneBeats, null, 'nobody beats a starter they could replace: no pick');
  ok(c.wrongSlot === null || got.free.get(c.wrongSlot).value > BASE_PICK.starters.find((s) => s.position === 'DST').value,
    'a D/ST is only picked over the D/ST (never because a K or a WR is worth less)');
  same(c.equal, null, 'the same Value as the starter is not higher: no pick');
  same(c.waivers, [null, [[TOP.playerId, 1796198400000]]], 'a player on waivers is never picked; they are handed back with when they clear');
  ok(c.nextBest !== null && c.nextBest !== TOP.playerId, 'the best is on waivers: the best free agent is picked instead');
  same(c.locked, null, 'their game has started: no pick');
  same(c.onTeam, null, 'ESPN names a team for them: no pick');
  same(c.skipped, null, 'an add of theirs failed this week: not tried again');
  same(c.mine, null, 'already on his roster: no pick');
  same(c.irStarters, false, 'a player on IR is not one of his starters');
  same(c.order, TOP.playerId, 'the highest Value wins whatever order the wire comes in');
  same(c.noStatus, null, 'no status sent: no pick');

  same(pickFor(A, T9, { base: null }).why, 'no-lines', 'no frozen lines: no pick, and it says why');
  same(pickFor(A, T9, { base: { ...got.base, lines: {} } }).why, 'no-lines', 'empty lines: the same');
  same(pickFor(A, T9, { weeks: [] }).why, 'no-weeks', 'no weeks left: no pick');
  same(pickFor(A, { roster: [], rosterWeeks: {} }).why, 'no-starters', 'no roster: no pick');
  same(pickFor(A, T9, { wire: [] }).pick, null, 'an empty wire: no pick');
  same(pickFor(A, T9, { wire: [{ ...TOP, byWeek: {} }] }).pick, null, 'a free agent with no projections has no Value: no pick');

  // Only the STARTERS count. Team 9's kicker is worth more than its starting
  // flex; a free agent with that kicker's own numbers is worth more than
  // several of team 9's players — but not more than the one starter a kicker
  // could replace (the kicker himself), so nobody is picked.
  {
    const k = BASE_PICK.starters.find((s) => s.position === 'K');
    const kRow = T9.roster.find((p) => p.playerId === k.playerId);
    const twinK = { ...TOP, playerId: 900002, position: 'K', byWeek: T9.rosterWeeks[kRow.playerId] };
    same(pickFor(A, T9, { wire: [twinK] }).pick, null, 'a kicker no better than his kicker is not picked, whoever else they out-value');
    const dstS = BASE_PICK.starters.find((s) => s.position === 'DST');
    ok(dstS.value > flexStarter.value, 'team 9’s D/ST is worth more than its weakest starter', `${dstS.value} vs ${flexStarter.value}`);
    const twinD = { ...TOP, playerId: 900003, position: 'DST', byWeek: T9.rosterWeeks[dstS.playerId] };
    same(pickFor(A, T9, { wire: [twinD] }).pick, null, 'a D/ST worth more than his weakest starter, but no more than his D/ST, is not picked');
  }
  // At most three waiting lines, best first.
  const many = DEMO_WIRE.map((m) => ({ ...m, status: 'WAIVERS', waiverClears: 5 }));
  const w = pickFor(A, T9, { wire: many }).waiting;
  ok(w.length <= 3 && w.every((x, i) => i === 0 || x.value <= w[i - 1].value), 'at most three waiting lines, highest Value first');
}

// ===========================================================================
// PART 5 — each part of the rule matters
// ===========================================================================
{
  const real = JSON.stringify(cases(A));
  const MUTANTS = [
    ['higher, not equal', 'value > s.value);', 'value >= s.value);'],
    ['a slot they could fill', "(L.SLOT_ELIGIBILITY[s.slotId] || []).includes(m.position) && ", ''],
    ['free agents only', "f.status === 'FREEAGENT' && ", ''],
    ['on no team', 'f.onTeamId === 0 && ', ''],
    ['game not started', '!f.locked && ', ''],
    ['not one that failed', ' && !barred.has(f.playerId)', ''],
    ['not already his', ' || mine.has(m.playerId)', ''],
    ['IR players are not starters', 'const active = (roster || []).filter((p) => p && p.lineupSlotId !== IR_SLOT);', 'const active = (roster || []).filter((p) => p);'],
    ['the highest Value', '.sort((a, b) => b.f.value - a.f.value || a.i - b.i)', '.sort((a, b) => a.i - b.i)'],
    ['waivers are handed back', "ranked.filter((f) => f.status === 'WAIVERS')", "ranked.filter((f) => f.status === 'NEVER')"],
  ];
  for (const [what, from, to] of MUTANTS) {
    ok(AUTOPILOT_SRC.split(from).length === 2, `${what}: written once in the rule`, from);
    let broken = null;
    try { broken = JSON.stringify(cases(load(AUTOPILOT_SRC.replace(from, to)).Autopilot)); } catch (err) { broken = `threw ${err && err.message}`; }
    ok(broken !== real, `${what}: with it removed the cases come out differently`);
  }
  // And the alarm rule.
  const alarmCases = (autopilot) => JSON.stringify([
    autopilot.alarmPlan({ kickoffs: [1000 * MIN], now: 1000 * MIN - 5 * MIN }),
    autopilot.alarmPlan({ kickoffs: [1000 * MIN], now: 1000 * MIN + 1 }),
    autopilot.kickoffTimes({ players: [{ lineupSlotId: 21, proTeamId: 1 }, { lineupSlotId: 0, proTeamId: 2 }], kick: { 1: { 12: 5 }, 2: { 12: 7 } }, week: 12 }),
  ]);
  const realAlarms = alarmCases(A);
  for (const [what, from, to] of [
    ['only alarms still ahead', 'if (when > now) out.push(', 'out.push('],
    ['IR is not waited for', 'if (!p || p.lineupSlotId === IR_SLOT) continue;', 'if (!p) continue;'],
    ['both lead times', 'const LEAD_MINUTES = [10, 2];', 'const LEAD_MINUTES = [10];'],
  ]) {
    ok(AUTOPILOT_SRC.split(from).length === 2, `${what}: written once`, from);
    ok(alarmCases(load(AUTOPILOT_SRC.replace(from, to)).Autopilot) !== realAlarms, `${what}: with it changed the alarms come out differently`);
  }
}

// ===========================================================================
// PART 6 — what the site may ask, the memory, the panel's lines
// ===========================================================================
{
  const SET = { type: 'AUTOPILOT_SET', leagueId: '1241838', season: 2026, teamId: 4, lineups: true, pickups: false, drops: false, ir: true };
  same(A.parseSet(SET), { ok: true, cfg: { leagueId: '1241838', season: 2026, teamId: 4 }, ask: { lineups: true, pickups: false, drops: false, ir: true }, memory: null },
    'a plain ask');
  same(A.DECISIONS, ['lineups', 'pickups', 'drops', 'ir'], 'the four decisions');
  for (const d of A.DECISIONS) {
    const { [d]: gone, ...rest } = SET;
    same(A.parseSet(rest), { ok: false, reason: 'bad-request' }, `refused: no word on ${d} (a decision is never on by being left out)`);
    same(A.parseSet({ ...SET, [d]: 'true' }), { ok: false, reason: 'bad-request' }, `refused: ${d} as text`);
  }
  for (const [msg, why] of [
    [{ ...SET, allowDrop: true }, 'the popup’s drop key'],
    [{ ...SET, allowIr: true }, 'the popup’s IR key'],
    [{ ...SET, items: [{ type: 'DROP', playerId: 1 }] }, 'a player to drop'],
    [{ ...SET, playerId: 123 }, 'a player to add'],
    [{ ...SET, items: [{ type: 'ADD', playerId: 1 }] }, 'items'],
    [{ ...SET, allow: true }, 'an "allow"'],
    [{ ...SET, allowPickup: true }, 'the popup’s own key'],
    [{ ...SET, lineups: 'true' }, 'a switch that is text'],
    [{ ...SET, pickups: 1 }, 'a switch that is a number'],
    [{ ...SET, teamId: '4' }, 'a team id that is text'],
    [{ ...SET, teamId: 0 }, 'team 0'],
    [{ ...SET, leagueId: '12/3' }, 'a league id that is not digits'],
    [{ ...SET, season: 26 }, 'a two-digit season'],
    [null, 'nothing'],
  ]) same(A.parseSet(msg), { ok: false, reason: 'bad-request' }, `refused: ${why}`);
  same(A.parseSet({ ...SET, leagueId: 1241838 }).cfg.leagueId, '1241838', 'a numeric league id is read as text');

  const mem = (week, checkedAt, team = 4) => ({ v: 1, week, team, lineup: { 1: 0 }, checkedAt });
  same(A.parseSet({ ...SET, memory: mem(12, 5) }).memory, mem(12, 5), 'the page’s lineup memory is taken when it is this team’s');
  same(A.parseSet({ ...SET, memory: mem(12, 5, 7) }).memory, null, 'another team’s memory is dropped');
  same(A.parseSet({ ...SET, memory: { v: 2, week: 12, team: 4, lineup: {} } }).memory, null, 'another version’s memory is dropped');
  same(A.parseSet({ ...SET, memory: 'x' }).memory, null, 'memory that is not an object is dropped');

  same(A.newerMemory(null, null), null, 'no memory either side');
  same(A.newerMemory(mem(12, 5), null), mem(12, 5), 'the page sends none: the worker’s stands');
  same(A.newerMemory(null, mem(12, 5)), mem(12, 5), 'the worker has none: the page’s is taken');
  same(A.newerMemory(mem(12, 9), mem(12, 5)), mem(12, 9), 'same week: the later check wins (the worker’s)');
  same(A.newerMemory(mem(12, 5), mem(12, 9)), mem(12, 9), 'same week: the later check wins (the page’s)');
  same(A.newerMemory(mem(12, 9), mem(13, 1)), mem(13, 1), 'a later week wins');
  same(A.newerMemory(mem(13, 1), mem(12, 9)), mem(13, 1), 'an earlier week loses');

  ok(A.sameCfg({ leagueId: '1', season: 2026, teamId: 4 }, { leagueId: 1, season: '2026', teamId: 4 }), 'the same league, season and team');
  ok(!A.sameCfg({ leagueId: '1', season: 2026, teamId: 4 }, { leagueId: '1', season: 2026, teamId: 5 }), 'another team is another setting');
  ok(!A.sameCfg(null, null), 'nothing is not a setting');

  const fresh = A.cleanState(undefined);
  const ALL_OFF = { lineups: false, pickups: false, drops: false, ir: false };
  same(fresh, {
    v: 1, cfg: null, ask: ALL_OFF, memory: null, plan: null, future: null, pickups: [], waiting: [], refused: null, pickAt: 0, scanAt: 0,
    seen: {}, looked: {}, drops: [], looksOut: [], noDrop: [], dropAt: 0, irMoves: [], stuck: [], irRefused: null,
    practice: { seen: {}, looked: {}, dropped: [], last: {}, future: null, scanAt: 0, at: 0, lineupAt: 0 }, log: [],
  }, 'nothing stored: everything off');
  same(A.cleanState({ v: 1, ask: { lineups: 'yes', pickups: 1, drops: 'on', ir: {} } }).ask, ALL_OFF, 'only a plain true is on');
  same(A.cleanState({ v: 7, ask: { lineups: true, pickups: true, drops: true, ir: true } }).ask, ALL_OFF, 'an unknown stored version is started over');
  // A state kept by an older shape of this worker (two decisions): the new two are off.
  same(A.cleanState({ v: 1, ask: { lineups: true, pickups: true } }).ask, { lineups: true, pickups: true, drops: false, ir: false },
    'a state kept before drops and IR moves existed: both start off');
  same(A.historyAdd(Array.from({ length: 25 }, (_, i) => i), 'new').length, 20, 'twenty pickups are remembered');
  same(A.historyAdd([1, 2], 'new')[0], 'new', 'newest first');

  // The panel's lines.
  const when = (ms) => `t${ms}`;
  const view = {
    pickups: [
      { ok: true, playerId: 7, name: 'Quinton Hargett', position: 'WR', value: 1.54, week: 12, at: 111 },
      { ok: false, playerId: 8, name: 'Cal Reed', position: 'RB', value: 2, week: 12, at: 222, reason: 'not-free-agent' },
      { ok: true, playerId: 9, name: 'Old Pick', position: 'TE', value: 3, week: 11, at: 99 },
    ],
    waiting: [{ playerId: 10, name: 'Cameron Dicker', position: 'K', value: 0.8, until: 333 }],
  };
  const notes = A.pickupNotes(view, { week: 12, href: 'https://fantasy.espn.com/football/team?leagueId=1&teamId=4', when });
  same(notes.map((n) => [n.title, n.detail]), [
    ['Picked up Quinton Hargett (WR)', 'Value 1.5 · t111'],
    ['Could not pick up Cal Reed (RB)', 'no longer a free agent'],
    ['Cameron Dicker (K) is on waivers', 'Until t333 · claim on ESPN · Value 0.8'],
  ], 'this week’s pickup, the one that failed, and the one on waivers (until when is in the detail, which is never cut short) — last week’s is not shown');
  same(A.pickupNotes({ waiting: [{ playerId: 10, name: 'Cameron Dicker', position: 'K', value: 0.8 }] }, { week: 12, when }).map((n) => [n.title, n.detail]),
    [['Cameron Dicker (K) is on waivers', 'Claim on ESPN · Value 0.8']], 'no clearing time known: the line says so without one');
  ok(notes.every((n) => n.title.length <= 40), 'every title is short enough to read whole on a laptop', notes.map((n) => n.title.length).join(','));
  ok(notes.every((n) => n.kind === 'auto-pickup' && n.level === 'now' && n.action.label === 'Open ESPN' && /^https:\/\/fantasy\.espn\.com\//.test(n.action.href)),
    'each line is in "This week" with an Open ESPN link');
  same(new Set(notes.map((n) => n.id)).size, 3, 'each line has its own id');
  same(A.pickupNotes(null, { week: 12 }), [], 'nothing from the worker: no lines');
  same(A.pickupNotes({ pickups: [view.pickups[0]] }, { week: 12 })[0].action, null, 'no ESPN address known: no link');
  ok(!/\b(he|him|his)\b/i.test(notes.map((n) => `${n.title} ${n.detail}`).join(' ')), 'players are "they" in the words shown');

  same(A.viewKey('1241838', 2026, 4), 'ff.autopilot.1241838-2026-4', 'where the page keeps the worker’s answer');
  for (const [have, want, yes] of [
    ['0.6.0', '0.6.0', true], ['0.6.1', '0.6.0', true], ['0.10.0', '0.6.0', true], ['1.0', '0.6.0', true],
    ['0.5.9', '0.6.0', false], ['0.5.0', '0.6.0', false], ['', '0.6.0', false], [null, '0.6.0', false],
    [undefined, '0.6.0', false], ['abc', '0.6.0', false], ['0.6', '0.6.0', true],
  ]) same(A.versionAtLeast(have, want), yes, `extension ${JSON.stringify(have)} ${yes ? 'is' : 'is not'} at least ${want}`);
  same(JSON.parse(src('extension/manifest.json')).version, '0.7.0', 'the extension is version 0.7.0');
}

// ===========================================================================
// PART 7 — drops and IR moves: who is looked into, what is kept, the lines
// ===========================================================================
{
  const HENDERSON = 4432710;
  const LOVE = 4870808;
  const DAY = 24 * 60 * 60 * 1000;

  // Who is looked into at all: on injured reserve AND projected 0 this week.
  same(A.outListed(FX.league, 4, 12).map((p) => p.playerId).sort(), [HENDERSON, LOVE].sort(),
    'the public league’s team 4: its two players on injured reserve, both projected 0 this week');
  ok(A.outListed(FX.league, 4, 12).every((p) => p.injuryStatus === 'INJURY_RESERVE' && p.projected === 0 && p.name), 'each row carries the status, the 0 and the name');
  const edit = (change) => { const l = clone(FX.league); change(l.teams.find((t) => t.id === 4).roster.entries); return l; };
  const playerIn = (es, id) => es.find((e) => e.playerId === id).playerPoolEntry.player;
  for (const status of ['OUT', 'DOUBTFUL', 'QUESTIONABLE', 'SUSPENSION', 'ACTIVE', undefined]) {
    same(A.outListed(edit((es) => { playerIn(es, LOVE).injuryStatus = status; }), 4, 12).map((p) => p.playerId), [HENDERSON],
      `a player listed ${JSON.stringify(status)} is not looked into`);
  }
  same(A.outListed(edit((es) => { playerIn(es, LOVE).stats.find((s) => s.statSourceId === 1 && s.scoringPeriodId === 12).appliedTotal = 3.5; }), 4, 12)
    .map((p) => p.playerId), [HENDERSON], 'on injured reserve but projected this week: not looked into');
  same(A.outListed(edit((es) => { playerIn(es, LOVE).stats = []; }), 4, 12).map((p) => p.playerId), [HENDERSON],
    'on injured reserve with no projection sent: not looked into (nothing is not a 0)');
  same(A.outListed(FX.league, 5, 12), [], 'a team whose roster was not read: nobody');
  same(A.outListed(null, 4, 12), [], 'no read: nobody');
  ok(A.outListed(edit((es) => { for (const e of es) Object.assign(e.playerPoolEntry.player, { injuryStatus: 'OUT' }); }), 4, 12).length === 0,
    'a whole team listed Out: nobody (Out is not out for the season)');

  // The times kept per player.
  same(A.seenKeep({ 1: 100, 2: 200, 3: 300 }, [1, 3], 1000), { 1: 100, 3: 300 }, 'a player no longer listed is forgotten');
  same(A.seenKeep({ 1: 100 }, [1, 2], 1000), { 1: 100 }, 'a newly listed player is NOT given a time here: only a reading that proves it does');
  same(A.seenKeep({ 1: 5000 }, [1], 1000), {}, 'a time in the future is thrown away');
  same(A.seenKeep({ 1: 'soon', 2: 0, 3: -5, 4: null }, [1, 2, 3, 4], 1000), {}, 'so is anything that is not a time');
  same(A.seenKeep(null, [1], 1000), {}, 'nothing kept: nothing');
  same(A.seenKeep({ 1: 100 }, null, 1000), {}, 'nobody listed: nothing');

  // Who is looked into on this run.
  const rows = [{ playerId: 1 }, { playerId: 2 }, { playerId: 3 }];
  const look = (o) => { const p = A.dropLook({ listed: rows, looked: {}, now: 10 * DAY, every: DAY, ...o }); return p && p.playerId; };
  same(look({}), 1, 'nobody looked into yet: the first listed');
  same(look({ looked: { 1: 10 * DAY - 1000 } }), 2, 'one looked into a moment ago: the next');
  same(look({ looked: { 1: 10 * DAY - 1000, 2: 10 * DAY - 2000, 3: 10 * DAY - 3000 } }), null, 'all looked into within the day: nobody');
  same(look({ looked: { 1: 9 * DAY, 2: 10 * DAY - 2000, 3: 10 * DAY - 3000 } }), 1, 'exactly a day on: looked into again');
  same(look({ looked: { 1: 9 * DAY + 1, 2: 10 * DAY - 2000, 3: 10 * DAY - 3000 } }), null, 'a moment short of a day: not yet');
  same(look({ looked: { 1: 8 * DAY, 2: 7 * DAY, 3: 8.5 * DAY } }), 2, 'several due: the one looked into longest ago');
  same(look({ looked: { 1: 8 * DAY }, skip: [2] }), 3, 'a player ESPN refused to drop is skipped');
  same(look({ skip: [1, 2, 3] }), null, 'all skipped: nobody');
  same(A.dropLook({ listed: [], looked: {}, now: 1, every: DAY }), null, 'nobody listed: nobody');

  // Every line autopilot adds.
  const when = (ms) => `t${ms}`;
  const view = {
    pickups: [{ ok: true, playerId: 7, name: 'Quinton Hargett', position: 'WR', value: 1.54, week: 12, at: 111 }],
    waiting: [],
    drops: [
      { ok: true, playerId: 20, name: 'Dax Moreno', position: 'RB', week: 12, at: 444 },
      { ok: false, playerId: 21, name: 'Eli Ford', position: 'TE', week: 12, at: 555, reason: 'espn-409' },
      { ok: false, playerId: 22, name: 'Sam Lowe', position: 'WR', week: 12, at: 556, reason: 'timeout' },
      { ok: true, playerId: 23, name: 'Old Drop', position: 'QB', week: 11, at: 9 },
    ],
    looksOut: [{ playerId: 30, name: 'Kit Vale', position: 'WR' }],
    irMoves: [
      { ok: true, playerId: 40, name: 'Ray Dunn', position: 'RB', kind: 'to-ir', week: 12, at: 666 },
      { ok: true, playerId: 41, name: 'Abe Cole', position: 'WR', kind: 'from-ir', week: 12, at: 777 },
      { ok: false, playerId: 42, name: 'Lou Park', position: 'K', kind: 'to-ir', week: 12, at: 888, reason: 'not-eligible' },
      { ok: true, playerId: 43, name: 'Old Move', position: 'TE', kind: 'to-ir', week: 11, at: 8 },
    ],
    stuck: [{ playerId: 50, name: 'Jo Marsh' }],
  };
  const notes = A.actionNotes(view, { week: 12, href: 'https://fantasy.espn.com/football/team?leagueId=1&teamId=4', when });
  same(notes.map((n) => [n.kind, n.title, n.detail]), [
    ['auto-pickup', 'Picked up Quinton Hargett (WR)', 'Value 1.5 · t111'],
    ['auto-drop', 'Dropped Dax Moreno (RB)', 'On IR, projected 0 every week left, out for the season · t444'],
    ['auto-drop', 'Could not drop Eli Ford (TE)', 'ESPN refused (409)'],
    ['auto-drop', 'Could not drop Sam Lowe (WR)', 'ESPN did not answer; check your roster'],
    ['auto-drop', 'Kit Vale (WR) looks out for the season', 'Keeper league: not dropped'],
    ['auto-ir', 'Moved Ray Dunn (RB) to IR', 't666'],
    ['auto-ir', 'Moved Abe Cole (WR) off IR to the bench', 't777'],
    ['auto-ir', 'Could not move Lou Park (K) to IR', 'ESPN says not IR-eligible'],
    ['auto-ir', 'Jo Marsh is healthy but on IR', 'No open roster spot: make room on ESPN'],
  ], 'the pickup, the drop with its three facts and when, what could not be done and why, the keeper-league line, the IR moves, and who needs a hand decision — last week’s are not shown');
  ok(notes.every((n) => n.level === 'now' && n.action && n.action.label === 'Open ESPN'), 'each line is in "This week" with an Open ESPN link');
  same(new Set(notes.map((n) => n.id)).size, notes.length, 'each line has its own id');
  same(A.actionNotes(null, { week: 12 }), [], 'nothing from the worker: no lines');
  same(A.actionNotes({ pickups: view.pickups }, { week: 12, when }), A.pickupNotes({ pickups: view.pickups }, { week: 12, when }),
    'a view from before drops and IR moves existed: the pickup lines, unchanged');
  ok(!/\b(he|him|his|man|men)\b/i.test(notes.map((n) => `${n.title} ${n.detail}`).join(' ')), 'players are "they" in the words shown');
}

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
