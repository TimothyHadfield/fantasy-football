// IR moves: one of his own players into the IR slot, or a healthy one out of
// it to the bench — which move is picked, every refusal, and the exact body.
//
//   node test-ir-guard.mjs
//
// Asked for on 2026-11-30 as the manager's answer to Tim's "Think of other
// obvious decisions that might be able to be automated." A lineup-type move
// (nobody is added or dropped: "Yes, lineup only", Tim 2026-10-11) with a
// switch of its own.
//
// extension/ir-guard.js is pure, so it is run here as shipped, in a vm context
// beside lineup-guard.js (which builds and checks the body) and pickup-guard.js
// (whose "open roster spot" count it uses). NOTHING here talks to ESPN: there
// is no fetch in this file.
//
// THE FIXTURE is the public test league 1241838 as read on 2026-11-30
// (tests/fixtures/autopilot-1241838-2026-wk12.json): team 4 with 17 players off
// IR (full) and 2 on it (full), both marked `injured: true`, INJURY_RESERVE;
// one bench player QUESTIONABLE with `injured: false`. As read, there is no
// move to make. Every other case is that read with one made-up change, named
// where it is made.
//
// EVERY GATE IS SHOWN TO MATTER (part four): the guard's source is broken one
// rule at a time and the same probe must then come out differently.

import fs from 'node:fs';
import vm from 'node:vm';
import { repoFile } from './repo.mjs';

let pass = 0;
let fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg,
  `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const src = (rel) => fs.readFileSync(repoFile(rel), 'utf8');
const SOURCE = src('extension/ir-guard.js');
const BESIDE = ['lineup-guard.js', 'pickup-guard.js'].map((f) => [f, src('extension/' + f)]);
function load(source) {
  const context = { console, URL };
  vm.createContext(context);
  for (const [name, code] of BESIDE) vm.runInContext(code, context, { filename: name });
  vm.runInContext(source, context, { filename: 'ir-guard.js' });
  return context;
}
const CTX = load(SOURCE);
const G = CTX.IrGuard;

const FX = JSON.parse(src('tests/fixtures/autopilot-1241838-2026-wk12.json'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const swidOf = (n) => `{${String(n).padStart(8, '0')}-AAAA-4BBB-8CCC-${String(n).padStart(12, '0')}}`;
const ME = swidOf(4);
const HENDERSON = 4432710;   // on IR in the read
const LOVE = 4870808;        // on IR in the read
const BENCH_Q = 4431611;     // bench, QUESTIONABLE, injured: false in the read
const BENCH_A = 4685512;     // bench, healthy
const BENCH_B = 4572680;     // bench, healthy
const STARTER = 4429615;     // a starting WR, healthy
const REQ = { leagueId: '1241838', season: 2026, week: 12, teamId: 4 };
const toIr = (playerId) => ({ ...REQ, items: [{ type: 'IR', playerId, toSlotId: 21 }] });
const offIr = (playerId) => ({ ...REQ, items: [{ type: 'IR', playerId, toSlotId: 20 }] });

const teamOf = (league) => league.teams.find((t) => t.id === 4);
const entryOf = (league, id) => teamOf(league).roster.entries.find((e) => e.playerId === id);
const playerOf = (league, id) => entryOf(league, id).playerPoolEntry.player;
/** The read with nobody locked (in the real read, made mid-week, every player was). */
function makeLeague(change) {
  const league = clone(FX.league);
  for (const e of teamOf(league).roster.entries) e.playerPoolEntry.lineupLocked = false;
  if (change) change(league);
  return league;
}
const hurt = (league, id, status = 'OUT') => { Object.assign(playerOf(league, id), { injured: true, injuryStatus: status }); };
const heal = (league, id) => { Object.assign(playerOf(league, id), { injured: false, injuryStatus: 'ACTIVE' }); };
const cut = (league, id) => { const es = teamOf(league).roster.entries; es.splice(es.findIndex((e) => e.playerId === id), 1); };
const irSlots = (league, n) => { league.settings.rosterSettings.lineupSlotCounts['21'] = n; };
const plan = (league, skip) => G.plan({ league, teamId: 4, skip });
const NONE = { move: null, stuck: [] };

// ===========================================================================
// PART ONE — which move is picked (`plan`)
// ===========================================================================
{
  // The real read.
  same([FX.league.settings.rosterSettings.lineupSlotCounts['21'], teamOf(FX.league).roster.entries.filter((e) => e.lineupSlotId === 21).length],
    [2, 2], 'the public league has 2 IR slots and team 4 fills both');
  same(plan(makeLeague()), NONE, 'the real read: IR full, nobody healthy on it — no move');
  same(plan(FX.league), NONE, 'and none with every player locked, as it was read');
  same([G.eligible(playerOf(FX.league, HENDERSON)), G.eligible(playerOf(FX.league, BENCH_Q)), G.eligible(playerOf(FX.league, BENCH_A))],
    [true, false, false], 'ESPN marks the IR players eligible, the QUESTIONABLE and the healthy ones not');
  ok(playerOf(FX.league, BENCH_A).eligibleSlots.includes(21) && playerOf(FX.league, STARTER).eligibleSlots.includes(21),
    '`eligibleSlots` holds 21 for healthy players too: it is not the mark');
  same(G.irRoom(FX.league, teamOf(FX.league)), 0, 'no room on IR in the real read');

  // ---- into IR ----
  const out = makeLeague((l) => { irSlots(l, 3); hurt(l, BENCH_A, 'OUT'); });
  same(plan(out), { move: { playerId: BENCH_A, name: playerOf(out, BENCH_A).fullName, kind: 'to-ir', fromSlotId: 20, toSlotId: 21 }, stuck: [] },
    'an IR slot open and a bench player marked Out: they go to IR');
  same(plan(makeLeague((l) => { cut(l, LOVE); hurt(l, BENCH_A, 'INJURY_RESERVE'); })).move.playerId, BENCH_A,
    'a slot opened by an IR player leaving: the injured bench player goes in');
  same(plan(makeLeague((l) => { hurt(l, BENCH_A, 'OUT'); })), NONE, 'IR full: nobody is moved in');
  same(plan(makeLeague((l) => { irSlots(l, 0); cut(l, LOVE); cut(l, HENDERSON); hurt(l, BENCH_A); })), NONE, 'a league with no IR slot: no move');
  same(plan(makeLeague((l) => { delete l.settings.rosterSettings.lineupSlotCounts['21']; hurt(l, BENCH_A); })), NONE, 'the IR count not sent: no move');

  for (const status of ['QUESTIONABLE', 'DOUBTFUL', 'SUSPENSION', 'DAY_TO_DAY', 'ACTIVE', 'PROBABLE']) {
    same(plan(makeLeague((l) => { irSlots(l, 3); Object.assign(playerOf(l, BENCH_A), { injured: true, injuryStatus: status }); })), NONE,
      `a player listed ${status} is not moved to IR, whatever \`injured\` says`);
  }
  same(plan(makeLeague((l) => { irSlots(l, 3); Object.assign(playerOf(l, BENCH_A), { injured: false, injuryStatus: 'OUT' }); })), NONE,
    'Out but not marked injured by ESPN: not moved');
  same(plan(makeLeague((l) => { irSlots(l, 3); Object.assign(playerOf(l, BENCH_A), { injuryStatus: 'OUT' }); delete playerOf(l, BENCH_A).injured; })), NONE,
    'the injured mark not sent: not moved');
  same(plan(makeLeague((l) => { irSlots(l, 3); })), NONE, 'the real QUESTIONABLE bench player (injured: false) stays where they are');

  same(plan(makeLeague((l) => { irSlots(l, 3); hurt(l, BENCH_A); entryOf(l, BENCH_A).playerPoolEntry.lineupLocked = true; })), NONE,
    'their game has started: not moved');
  same(plan(makeLeague((l) => { irSlots(l, 3); hurt(l, BENCH_A); delete entryOf(l, BENCH_A).playerPoolEntry.lineupLocked; })), NONE,
    'the lock not sent: not moved');
  same(plan(makeLeague((l) => { irSlots(l, 3); hurt(l, BENCH_A); }), [BENCH_A]), NONE, 'a player whose move already failed this week is skipped');

  // which one, when several qualify
  const many = (change) => makeLeague((l) => { irSlots(l, 3); change(l); });
  same(plan(many((l) => { hurt(l, STARTER, 'OUT'); hurt(l, BENCH_B, 'OUT'); })).move.playerId, BENCH_B, 'two Out: the bench player before the starter');
  same(plan(many((l) => { hurt(l, BENCH_A, 'OUT'); hurt(l, STARTER, 'INJURY_RESERVE'); })).move,
    { playerId: STARTER, name: playerOf(FX.league, STARTER).fullName, kind: 'to-ir', fromSlotId: 4, toSlotId: 21 },
    'a starter on injured reserve goes before a bench player who is only Out');
  same(plan(many((l) => { hurt(l, BENCH_A, 'OUT'); hurt(l, BENCH_B, 'OUT'); })).move.playerId, BENCH_A, 'two alike: the roster’s own order');
  same(plan(many((l) => { hurt(l, BENCH_A, 'OUT'); hurt(l, BENCH_B, 'OUT'); }), [BENCH_A]).move.playerId, BENCH_B, 'the first one skipped: the next');
  ok(plan(many((l) => { hurt(l, BENCH_A); hurt(l, BENCH_B); hurt(l, STARTER); })).move !== null
    && !Array.isArray(plan(many((l) => { hurt(l, BENCH_A); hurt(l, BENCH_B); })).move), 'never more than one move');

  // ---- out of IR ----
  const healed = makeLeague((l) => { heal(l, HENDERSON); });
  same(plan(healed), { move: null, stuck: [{ playerId: HENDERSON, name: 'TreVeyon Henderson' }] },
    'a healthy player on IR and a full roster: nothing is moved, and they are handed back as stuck');
  const room = makeLeague((l) => { heal(l, HENDERSON); cut(l, BENCH_B); });
  same(plan(room), { move: { playerId: HENDERSON, name: 'TreVeyon Henderson', kind: 'from-ir', fromSlotId: 21, toSlotId: 20 }, stuck: [] },
    'a healthy player on IR and an open roster spot: they go to the bench');
  for (const status of ['QUESTIONABLE', 'DOUBTFUL', 'OUT', 'INJURY_RESERVE', 'SUSPENSION']) {
    same(plan(makeLeague((l) => { cut(l, BENCH_B); Object.assign(playerOf(l, HENDERSON), { injured: false, injuryStatus: status }); })).move, null,
      `a player on IR listed ${status} is left there (only no designation at all brings them off)`);
  }
  same(plan(makeLeague((l) => { cut(l, BENCH_B); Object.assign(playerOf(l, HENDERSON), { injured: true, injuryStatus: 'ACTIVE' }); })).move, null,
    'ACTIVE but still marked injured: left on IR');
  same(plan(makeLeague((l) => { heal(l, HENDERSON); cut(l, BENCH_B); entryOf(l, HENDERSON).playerPoolEntry.lineupLocked = true; })), NONE,
    'healthy on IR but their game has started: not moved');
  same(plan(makeLeague((l) => { heal(l, HENDERSON); cut(l, BENCH_B); }), [HENDERSON]), NONE, 'healthy on IR but their move already failed: not tried again');
  same(plan(makeLeague((l) => { heal(l, HENDERSON); heal(l, LOVE); })).stuck.map((s) => s.playerId).sort(), [HENDERSON, LOVE].sort(),
    'two healthy on IR, no spot: both are named');
  // Out of IR comes first, and blocks nothing it should not.
  const both = makeLeague((l) => { irSlots(l, 3); heal(l, HENDERSON); cut(l, BENCH_B); hurt(l, BENCH_A); });
  same(plan(both).move.kind, 'from-ir', 'a healthy player on IR is brought off before anybody is put on');
  const stuckFirst = makeLeague((l) => { irSlots(l, 3); heal(l, HENDERSON); hurt(l, BENCH_A); });
  same(plan(stuckFirst), { move: null, stuck: [{ playerId: HENDERSON, name: 'TreVeyon Henderson' }] },
    'a healthy player stuck on IR: nobody else is moved either (ESPN blocks other moves while that is so)');

  // nonsense in
  same(G.plan({ league: null, teamId: 4 }), NONE, 'no read: no move');
  same(G.plan({ league: makeLeague(), teamId: 99 }), NONE, 'a team the league does not have: no move');
}

// ===========================================================================
// PART TWO — what is sent
// ===========================================================================
function run(guard, i) {
  const parsed = guard.parseRequest(i.msg);
  if (!parsed.ok) return parsed;
  return guard.check({ request: parsed.request, league: i.league, swid: 'swid' in i ? i.swid : ME, allowed: 'allowed' in i ? i.allowed : true });
}
const IN = () => ({ msg: toIr(BENCH_A), league: makeLeague((l) => { irSlots(l, 3); hurt(l, BENCH_A); }) });
const OFF = () => ({ msg: offIr(HENDERSON), league: makeLeague((l) => { heal(l, HENDERSON); cut(l, BENCH_B); }) });
{
  same(run(G, IN()), {
    ok: true,
    body: {
      isLeagueManager: false, teamId: 4, type: 'ROSTER', memberId: ME, scoringPeriodId: 12, executionType: 'EXECUTE',
      items: [{ playerId: BENCH_A, type: 'LINEUP', fromLineupSlotId: 20, toLineupSlotId: 21 }],
    },
  }, 'into IR: one LINEUP item, bench (20) to IR (21), on his own team');
  same(run(G, OFF()).body.items, [{ playerId: HENDERSON, type: 'LINEUP', fromLineupSlotId: 21, toLineupSlotId: 20 }],
    'out of IR: one LINEUP item, IR (21) to bench (20)');
  const starter = run(G, { msg: toIr(STARTER), league: makeLeague((l) => { irSlots(l, 3); hurt(l, STARTER, 'INJURY_RESERVE'); }) });
  same(starter.body.items, [{ playerId: STARTER, type: 'LINEUP', fromLineupSlotId: 4, toLineupSlotId: 21 }], 'a starter goes from the slot ESPN says they are in');
  ok(!/ADD|DROP/.test(JSON.stringify([run(G, IN()), run(G, OFF())])), 'nobody is added or dropped');
  // The body is the lineup guard's own.
  const viaLineup = CTX.LineupGuard.check({
    request: { ...REQ, full: false, moves: [{ playerId: BENCH_A, fromSlotId: 20, toSlotId: 21 }] }, league: IN().league, swid: ME,
  });
  same(run(G, IN()), viaLineup, 'the body is exactly what the lineup guard builds for that one move');
  same([G.IR_SLOT, G.BENCH_SLOT, G.IR_STATUS], [21, 20, ['INJURY_RESERVE', 'OUT']], 'slot 21, slot 20, and the two statuses ESPN’s help page names');
}

// ===========================================================================
// PART THREE — everything that is refused
// ===========================================================================
const refuses = (reason, what, make) => same(run(G, make()), { ok: false, reason }, what);
const inWith = (change) => () => { const i = IN(); change(i); return i; };
const offWith = (change) => () => { const i = OFF(); change(i); return i; };

for (const [what, msg] of [
  ['no message', null],
  ['no items', { ...REQ }],
  ['an empty list', { ...REQ, items: [] }],
  ['an item that is not an object', { ...REQ, items: ['IR'] }],
  ['a field nobody asked for', { ...toIr(BENCH_A), isLeagueManager: true }],
  ['lineup moves riding along', { ...toIr(BENCH_A), moves: [{ type: 'LINEUP', playerId: STARTER, fromSlotId: 4, toSlotId: 20 }] }],
  ['an item with a from-slot of its own', { ...REQ, items: [{ type: 'IR', playerId: BENCH_A, toSlotId: 21, fromSlotId: 4 }] }],
  ['a league id with a path in it', { ...toIr(BENCH_A), leagueId: '1241838/../9' }],
  ['a season of five digits', { ...toIr(BENCH_A), season: 20266 }],
  ['a week as text', { ...toIr(BENCH_A), week: '12' }],
  ['a team id of 0', { ...toIr(BENCH_A), teamId: 0 }],
  ['a player id as text', { ...REQ, items: [{ type: 'IR', playerId: String(BENCH_A), toSlotId: 21 }] }],
  ['a player id of 0', { ...REQ, items: [{ type: 'IR', playerId: 0, toSlotId: 21 }] }],
]) same(G.parseRequest(msg), { ok: false, reason: 'bad-request' }, `refused as a bad request: ${what}`);
same(G.parseRequest({ ...REQ, items: [toIr(BENCH_A).items[0], toIr(BENCH_B).items[0]] }), { ok: false, reason: 'too-many' }, 'two moves in one request are refused');
for (const type of ['LINEUP', 'ADD', 'DROP', 'TRADE', 'ir', undefined]) {
  same(G.parseRequest({ ...REQ, items: [{ type, playerId: BENCH_A, toSlotId: 21 }] }), { ok: false, reason: 'not-ir' }, `an item of type ${JSON.stringify(type)} is refused`);
}
for (const toSlotId of [0, 2, 4, 23, 22, 19, '21', undefined, null]) {
  same(G.parseRequest({ ...REQ, items: [{ type: 'IR', playerId: BENCH_A, toSlotId }] }), { ok: false, reason: 'bad-slot' }, `a move to slot ${JSON.stringify(toSlotId)} is refused: IR or bench only`);
}

for (const allowed of [false, undefined, null, 'true', 1]) {
  refuses('off', `the popup's IR switch as ${JSON.stringify(allowed)}: off`, inWith((i) => { i.allowed = allowed; }));
}
refuses('signed-out', 'no member id', inWith((i) => { i.swid = null; }));
refuses('read-failed', 'no league read', inWith((i) => { i.league = null; }));
refuses('not-your-team', 'signed in as another manager', inWith((i) => { i.swid = swidOf(5); }));
refuses('not-your-team', 'somebody else’s team', inWith((i) => { i.msg = { ...i.msg, teamId: 5 }; }));
refuses('read-failed', 'his roster was not sent', inWith((i) => { delete teamOf(i.league).roster; }));
refuses('not-on-roster', 'a player who is not on his team', inWith((i) => { i.msg = toIr(4362081); }));
refuses('read-failed', 'the entry carries no player', inWith((i) => { delete entryOf(i.league, BENCH_A).playerPoolEntry.player; }));
refuses('stale', 'another season', inWith((i) => { i.league.seasonId = 2025; }));
refuses('stale', 'ESPN has moved on a week', inWith((i) => { i.league.scoringPeriodId = 13; }));
refuses('locked', 'their game has started', inWith((i) => { entryOf(i.league, BENCH_A).playerPoolEntry.lineupLocked = true; }));
refuses('locked', 'the lock was not sent', inWith((i) => { delete entryOf(i.league, BENCH_A).playerPoolEntry.lineupLocked; }));

// into IR
refuses('same-slot', 'already on IR', inWith((i) => { i.msg = toIr(HENDERSON); }));
refuses('not-eligible', 'a healthy player', inWith((i) => { i.msg = toIr(BENCH_B); }));
refuses('not-eligible', 'the real QUESTIONABLE player', inWith((i) => { i.msg = toIr(BENCH_Q); }));
for (const status of ['QUESTIONABLE', 'DOUBTFUL', 'SUSPENSION', 'ACTIVE']) {
  refuses('not-eligible', `listed ${status}`, inWith((i) => { playerOf(i.league, BENCH_A).injuryStatus = status; }));
}
refuses('not-eligible', 'Out, but ESPN does not mark them injured', inWith((i) => { playerOf(i.league, BENCH_A).injured = false; }));
refuses('ir-full', 'no IR slot open', inWith((i) => { irSlots(i.league, 2); }));
refuses('ir-full', 'a league with no IR slot', inWith((i) => { irSlots(i.league, 0); }));
refuses('read-failed', 'the IR count was not sent', inWith((i) => { delete i.league.settings.rosterSettings.lineupSlotCounts['21']; }));

// out of IR
refuses('not-on-ir', 'a bench player "to the bench"', offWith((i) => { i.msg = offIr(BENCH_A); }));
refuses('not-on-ir', 'a starter to the bench is the lineup rule’s, not this one’s', offWith((i) => { i.msg = offIr(STARTER); }));
refuses('still-hurt', 'the IR player as really read (INJURY_RESERVE)', offWith((i) => { i.msg = offIr(LOVE); }));
for (const status of ['QUESTIONABLE', 'DOUBTFUL', 'OUT']) {
  refuses('still-hurt', `on IR and listed ${status}`, offWith((i) => { Object.assign(playerOf(i.league, HENDERSON), { injured: false, injuryStatus: status }); }));
}
refuses('no-spot', 'healthy on IR, the roster full', () => ({ msg: offIr(HENDERSON), league: makeLeague((l) => { heal(l, HENDERSON); }) }));
refuses('read-failed', 'the slot counts were not sent', offWith((i) => { delete i.league.settings.rosterSettings.lineupSlotCounts; }));

// ESPN's answer
same(G.outcome(200, { status: 'EXECUTED' }), { ok: true }, 'ESPN says EXECUTED');
same(G.outcome(200, { status: 'PENDING' }), { ok: false, reason: 'not-executed' }, 'a 200 that was not executed');
same(G.outcome(409, { details: [{ type: 'TRAN_ROSTER_INELIGIBLE_IR_NOT_INJURED' }] }), { ok: false, reason: 'not-eligible' }, 'ESPN: not injured, not eligible for IR');
same(G.outcome(409, { details: [{ type: 'TRAN_LINEUP_LOCKED' }] }), { ok: false, reason: 'locked' }, 'ESPN: locked');
same(G.outcome(409, { details: [{ type: 'TRAN_SOMETHING_ELSE' }] }), { ok: false, reason: 'espn-409' }, 'any other 409');
same(G.outcome(500, null), { ok: false, reason: 'espn-500' }, 'a 500');

// ===========================================================================
// PART FOUR — every gate matters: break one rule, the probe must change
// ===========================================================================
// [what is broken, the text, its replacement, a probe the SHIPPED guard answers one way]
const viaPlan = (change, skip) => (guard) => guard.plan({ league: makeLeague(change), teamId: 4, skip });
const viaRun = (make) => (guard) => run(guard, make());
const MUTANTS = [
  ['the switch', "if (allowed !== true) return no('off');", '', viaRun(inWith((i) => { i.allowed = false; }))],
  ['one move only', "if (msg.items.length > 1) return no('too-many');", '', (g) => g.parseRequest({ ...REQ, items: [toIr(BENCH_A).items[0], toIr(BENCH_B).items[0]] })],
  ['IR moves only', "if (it.type !== 'IR') return no('not-ir');", '', (g) => g.parseRequest({ ...REQ, items: [{ type: 'DROP', playerId: BENCH_A, toSlotId: 21 }] })],
  ['IR or bench only', "if (it.toSlotId !== IR_SLOT && it.toSlotId !== BENCH_SLOT) return no('bad-slot');", '', (g) => g.parseRequest({ ...REQ, items: [{ type: 'IR', playerId: BENCH_A, toSlotId: 2 }] })],
  ['unknown request fields', "if (!REQUEST_FIELDS.has(key)) return no('bad-request');", ';', (g) => g.parseRequest({ ...toIr(BENCH_A), isLeagueManager: true })],
  ['unknown item fields', "if (!ITEM_FIELDS.has(key)) return no('bad-request');", ';', (g) => g.parseRequest({ ...REQ, items: [{ type: 'IR', playerId: BENCH_A, toSlotId: 21, fromSlotId: 4 }] })],
  ['his own team (the IR guard’s own check)', "if (!mine) return no('not-your-team');", "if (!mine) return no('whatever');", viaRun(inWith((i) => { i.swid = swidOf(5); }))],
  ['check: eligible for IR', "if (!eligible(player)) return no('not-eligible');", '', viaRun(inWith((i) => { i.msg = toIr(BENCH_B); }))],
  ['check: room on IR', "if (room < 1) return no('ir-full');", '', viaRun(inWith((i) => { irSlots(i.league, 2); }))],
  ['check: only from IR to the bench', "if (entry.lineupSlotId !== IR_SLOT) return no('not-on-ir');", '', viaRun(offWith((i) => { i.msg = offIr(STARTER); }))],
  ['check: healthy before coming off', "if (!healthy(player)) return no('still-hurt');", '', viaRun(offWith((i) => { i.msg = offIr(LOVE); }))],
  ['check: a roster spot to come off into', "if (spots < 1) return no('no-spot');", '', viaRun(() => ({ msg: offIr(HENDERSON), league: makeLeague((l) => { heal(l, HENDERSON); }) }))],
  ['eligible: ESPN’s injured mark', 'p.injured === true && IR_STATUS.includes(p.injuryStatus)', 'IR_STATUS.includes(p.injuryStatus)',
    viaPlan((l) => { irSlots(l, 3); Object.assign(playerOf(l, BENCH_A), { injured: false, injuryStatus: 'OUT' }); })],
  ['eligible: Out or IR only', "const IR_STATUS = ['INJURY_RESERVE', 'OUT'];", "const IR_STATUS = ['INJURY_RESERVE', 'OUT', 'DOUBTFUL', 'SUSPENSION'];",
    viaPlan((l) => { irSlots(l, 3); hurt(l, BENCH_A, 'SUSPENSION'); })],
  ['healthy: no designation at all', "p.injured === false && p.injuryStatus === 'ACTIVE'", 'p.injured === false',
    viaPlan((l) => { cut(l, BENCH_B); Object.assign(playerOf(l, HENDERSON), { injured: false, injuryStatus: 'QUESTIONABLE' }); })],
  ['plan: IR must have room', 'if (!(room > 0)) return none;', '', viaPlan((l) => { hurt(l, BENCH_A); })],
  ['plan: a spot must be open to come off IR', 'if (!(spots > 0)) return', 'if (false) return', viaPlan((l) => { heal(l, HENDERSON); })],
  ['plan: not once their game has started', '&& eligible(playerOf(e)) && unlocked(e) && ', '&& eligible(playerOf(e)) && ',
    viaPlan((l) => { irSlots(l, 3); hurt(l, BENCH_A); entryOf(l, BENCH_A).playerPoolEntry.lineupLocked = true; })],
  ['plan: a failed move is not tried again', '&& unlocked(e) && !barred.has(e.playerId))', '&& unlocked(e))', viaPlan((l) => { irSlots(l, 3); hurt(l, BENCH_A); }, [BENCH_A])],
  ['plan: the bench before a starter', '(e.lineupSlotId === BENCH_SLOT ? 0 : 1)', '(e.lineupSlotId === BENCH_SLOT ? 1 : 0)',
    viaPlan((l) => { irSlots(l, 3); hurt(l, STARTER, 'OUT'); hurt(l, BENCH_B, 'OUT'); })],
  ['plan: players already on IR are not "moved in"', '.filter((e) => e && e.lineupSlotId !== IR_SLOT && eligible', '.filter((e) => e && eligible', viaPlan((l) => { irSlots(l, 3); })],
];
for (const [what, from, to, probe] of MUTANTS) {
  const real = probe(G);
  ok(SOURCE.split(from).length === 2, `${what}: the rule is written once in the guard`, from);
  let broken = null;
  try { broken = probe(load(SOURCE.replace(from, to)).IrGuard); } catch (err) { broken = { threw: String(err && err.message) }; }
  ok(JSON.stringify(broken) !== JSON.stringify(real), `${what}: with the rule removed the probe comes out differently`,
    `still ${JSON.stringify(broken)}`);
}

// ---- the source itself ----
{
  const code = SOURCE.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(!/fetch\(|chrome\./.test(code), 'the guard has no fetch and no chrome.*: it is pure');
  ok(!/isLeagueManager|executionType|'ROSTER'/.test(code), 'it builds no request body of its own');
  same((code.match(/LineupGuard\.check\(/g) || []).length, 1, 'the body comes from the lineup guard, in one place');
  ok(!/'ADD'|'DROP'|FREEAGENT|WAIVER|TRADE/.test(code.replace(/TRAN_\w+/g, '')), 'no add, drop, claim or trade can be built');
}

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
