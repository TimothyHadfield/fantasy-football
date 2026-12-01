// Autopilot's practice mode and its history (extension 0.7.0).
//
//   node test-autopilot-practice.mjs
//
// Practice = a decision the site asks for that the popup does not allow. It
// writes down the move it would have made and sends ESPN NOTHING. The worker
// runs as shipped in a made-up ESPN (autopilot-world.mjs); the first part runs
// EVERY scenario of test-autopilot-worker.mjs with the write host and
// chrome.tabs throwing, and zero of them may be reached.
//
// Seen to fail (2026-12-01) when: the exactly-true permission check is removed;
// a practice run calls the real write; practice shares `seen` with the real run.

import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  src, BACKGROUND, WRITE_HOST, READ_HOST, MIN, HOUR, BIG, HENDERSON, LOVE, BENCH_A, SET, KICKOFFS, T0,
  makeWorld, makeWorker, MIRROR, ALL_ON, clone,
} from './autopilot-world.mjs';

let pass = 0;
let fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const D0 = T0 - 4 * 24 * HOUR;
const kept = (w) => w.local.get('autopilot');
const ONLY = (d) => ({ ...SET, lineups: false, pickups: false, drops: false, ir: false, [d]: true });
const ALL_ASKED = { ...SET, lineups: true, pickups: true, drops: true, ir: true };
const entryIn = (world, id) => world.team.roster.entries.find((e) => e.playerId === id);
const cutFrom = (world, id) => world.team.roster.entries.splice(world.team.roster.entries.indexOf(entryIn(world, id)), 1);
const hurt = (world, id, status = 'OUT') => Object.assign(entryIn(world, id).playerPoolEntry.player, { injured: true, injuryStatus: status });
const outWorld = (o = {}) => {
  const world = makeWorld({ open: false, ...o });
  world.card[HENDERSON] = { outForSeason: true, type: 'Knee' };
  cutFrom(world, LOVE);
  return world;
};
const runAt = async (w, at, force = true) => { w.clock.now = at; return w.run(force); };
/** The popup's switch moved, as Chrome tells the worker. */
const allow = async (w, key, v) => { w.local.set(key, v); w.hooks.changed({ [key]: { newValue: v } }, 'local'); await w.idle(); };
/** What the real run keeps: practice must never move any of it. */
const REAL = ['memory', 'pickups', 'waiting', 'refused', 'seen', 'looked', 'drops', 'looksOut', 'noDrop', 'dropAt', 'irMoves', 'stuck', 'irRefused', 'pickAt', 'scanAt', 'future'];
const realOf = (s) => Object.fromEntries(REAL.map((k) => [k, s[k]]));

// ===========================================================================
// 1. Every worker scenario, practised, with the write host and tabs THROWING
// ===========================================================================
{
  const res = spawnSync(process.execPath, [fileURLToPath(new URL('./test-autopilot-worker.mjs', import.meta.url))],
    { env: { ...process.env, FF_PRACTICE: '1' }, encoding: 'utf8', timeout: 60000 });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('PRACTICE ')) || '';
  let s = {};
  try { s = JSON.parse(line.slice(9)); } catch { /* told below */ }
  ok(res.status === 0 && line, 'every worker scenario runs to its end in practice', `${res.status} ${(res.stderr || '').slice(0, 400)}`);
  same([s.writeTries, s.tabTries], [0, 0], 'zero writes were tried, zero tabs touched');
  same(s.realActs, 0, 'nothing was decided for real, and nothing the real run keeps was touched');
  ok(s.workers >= 90 && s.runs >= 170 && s.rows >= 50, 'and that was not an empty run (workers, runs, rows written down)', line);
}

// ===========================================================================
// 2. One run of all four: what is written down, and nothing else is changed
// ===========================================================================
{
  // Two open spots? One: a bench player Out, an IR slot open, a free agent worth it, a star on the bench.
  const world = makeWorld({ open: true, benchStar: true });
  cutFrom(world, LOVE);
  hurt(world, BENCH_A);
  const w = makeWorker(world, { stored: MIRROR });
  await w.send(ALL_ASKED);
  const before = realOf(kept(w));
  const rosterBefore = JSON.stringify(world.team.roster.entries);
  const run = await w.run();
  same(Object.keys(run.result), ['act', 'practice'], 'nothing is reported as really done');
  same([w.writes().length, w.calls.every((c) => c.host === READ_HOST && c.method === 'GET')], [0, true], 'ESPN is only read');
  same(JSON.stringify(world.team.roster.entries), rosterBefore, 'the roster on ESPN is as it was');
  same(realOf(kept(w)), before, 'nothing the real run keeps has moved');
  const row = (d) => run.log.find((r) => r.decision === d);
  ok(run.log.every((r) => r.mode === 'practice' && r.at === T0 && r.week === 12 && r.leagueId === '1241838' && r.season === 2026 && r.teamId === 4),
    'each row says practice, when, which week, league, season and team');
  same([row('ir').playerId, row('ir').kind, row('ir').ok], [BENCH_A, 'to-ir', true], 'the IR move');
  ok(row('pickup').playerId === BIG && row('pickup').ok && row('pickup').value > row('pickup').over.value, 'the pickup, with the two Values compared', JSON.stringify(row('pickup')));
  const l = row('lineup');
  ok(l.ok && l.into.length >= 1 && l.out.length >= 1 && l.into.some((p) => p.proj === 35), 'the lineup: who goes in, who comes out, their projections', JSON.stringify(l));
  ok(l.into.reduce((a, p) => a + p.proj, 0) > l.out.reduce((a, p) => a + p.proj, 0), 'and it is worth more');
  same(run.log.length, 3, 'one row each');
  ok(!JSON.stringify(run).includes('AAAA-4BBB'), 'his ESPN member id is not handed to the page');

  // The same would-have moves again and again: written down once.
  for (const m of [3, 31, 62]) await runAt(w, T0 + m * MIN);
  same(kept(w).log.length, 3, 'the same moves on later runs are not written down again');
  // A different pickup is a new row.
  world.wire.splice(world.wire.findIndex((e) => e.player.id === BIG), 1);
  await runAt(w, T0 + 95 * MIN);
  world.wire.push({ ...clone(world.wire.find((e) => e.status === 'FREEAGENT')), id: 9000009, player: { ...clone(world.wire[0].player), id: 9000009, fullName: 'Next Back', defaultPositionId: 2 } });
  world.proj[9000009] = 38;
  await runAt(w, T0 + 130 * MIN);
  same(kept(w).log.filter((r) => r.decision === 'pickup').map((r) => r.name)[0], 'Next Back', 'a different player is written down, newest first');
  same(w.writes().length, 0, 'still zero writes');

  // The spacing: a page load a moment later reads nothing.
  const n = w.calls.length;
  same([(await runAt(w, T0 + 131 * MIN, false)).result, w.calls.length], [{ act: 'skip', reason: 'recent' }, n], 'a page load a minute later does nothing');
  // The alarms run it with no page open.
  same(w.held.get('ff-tick'), { periodInMinutes: 30 }, 'the 30-minute repeat is up in practice');
  w.clock.now = T0 + 170 * MIN;
  w.hooks.alarm({ name: 'ff-tick' });
  await w.idle();
  ok(w.calls.length > n && w.writes().length === 0, 'and the alarm practises with no tab open: reads, zero writes');

  // Signed out, somebody else's team, ESPN down: nothing is written down.
  for (const [what, breakIt] of [
    ['signed out', (x) => { x.swid = null; }], ['not his team', (x) => { x.swid = '{00000005-AAAA-4BBB-8CCC-000000000005}'; }], ['ESPN down', (x) => { x.readsFail = true; }],
  ]) {
    const x = makeWorld({ benchStar: true });
    breakIt(x);
    const v = makeWorker(x, { stored: MIRROR });
    await v.send({ ...SET, pickups: true });
    const r = await v.run();
    ok(r.log.every((y) => y.ok === false) && v.writes().length === 0, `${what}: no move it "would" have made, zero writes`, JSON.stringify(r.log));
  }

  // The log keeps the last hundred.
  const full = makeWorker(makeWorld({ benchStar: true }), {
    stored: { ...MIRROR, autopilot: { v: 1, cfg: { leagueId: '1241838', season: 2026, teamId: 4 }, ask: { lineups: true }, log: Array.from({ length: 130 }, (_, i) => ({ at: i, week: 1, leagueId: '1241838', season: 2026, teamId: 4, decision: 'ir', mode: 'practice', ok: true })) } },
  });
  const rf = await full.run();
  same([rf.log.length, rf.log[0].decision], [100, 'lineup'], 'the last hundred rows are kept, newest first');
  // Another league takes over: its page is shown none of these rows, and they are not lost.
  const other = await full.send({ ...SET, leagueId: '777', teamId: 2 });
  same([other.data.log, kept(full).log.length], [[], 100], 'another league is shown none of it; nothing is lost');
}

// ===========================================================================
// 3. Mixed: one allowed, one practised
// ===========================================================================
{
  const w = makeWorker(makeWorld({ benchStar: true }), { stored: { allowPickup: true, ...MIRROR } });
  await w.send(SET);
  const run = await w.run();
  same([w.adds().length, w.lineups().length, run.result.pickup.act], [1, 0, 'added'], 'pickups allowed, lineups not: one add, the lineup only practised');
  same(run.log.map((r) => [r.decision, r.mode]), [['lineup', 'practice']], 'one practice row: the lineup');
  same(run.memory, null, 'the lineup rule’s memory is not touched by practice');
}

// ===========================================================================
// 4. The permission flips in the middle of a run, both ways
// ===========================================================================
for (const [d, key, part, make] of [
  ['lineups', 'allowLineup', 'lineup', () => makeWorld({ benchStar: true })],
  ['pickups', 'allowPickup', 'pickup', () => makeWorld()],
  ['ir', 'allowIr', 'ir', () => { const x = makeWorld({ open: false }); cutFrom(x, LOVE); hurt(x, BENCH_A); return x; }],
  ['drops', 'allowDrop', 'drop', () => outWorld()],
]) {
  // ON, at every one of the run's requests in turn: the run stays practice.
  let calls = 1;
  for (let at = 1; at <= calls; at += 1) {
    const x = make();
    const w = makeWorker(x, { stored: MIRROR });
    w.clock.now = d === 'drops' ? D0 : T0;
    await w.send(ONLY(d));
    if (d === 'drops') await runAt(w, D0);
    let n = 0;
    x.onCall = (call, { local }) => { n += 1; if (n === at) { local.set(key, true); w.hooks.changed({ [key]: { newValue: true } }, 'local'); } };
    const run = d === 'drops' ? await runAt(w, D0 + 25 * HOUR) : await w.run();
    calls = Math.max(calls, n);
    await w.idle();
    ok(w.writes().length === 0 && run.result.practice && !(part in run.result), `${d}: allowed at request ${at} of the run: that run stays practice, zero writes`, JSON.stringify(run.result));
  }
  ok(calls >= 2, `${d}: (the flip was tried at each of the run’s requests)`, String(calls));

  // OFF, before the write: refused by the write's own check, zero writes.
  const y = make();
  const v = makeWorker(y, { stored: ALL_ON });
  v.clock.now = d === 'drops' ? D0 : T0;
  await v.send(ONLY(d));
  if (d === 'drops') await runAt(v, D0);
  y.onCall = (call, { local }) => { local.set(key, false); };
  const off = d === 'drops' ? await runAt(v, D0 + 25 * HOUR) : await v.run();
  same(v.writes().length, 0, `${d}: the permission turned off mid-run: zero writes`);
  ok(!off.result.practice, `${d}: and that run is not turned into practice half-way`);
  y.onCall = null;
  await v.idle();
  const next = d === 'drops' ? await runAt(v, D0 + 26 * HOUR) : await runAt(v, T0 + 3 * MIN);
  ok(next.result.practice && v.writes().length === 0, `${d}: the next run is practice, zero writes`, JSON.stringify(next.result));
}

// ===========================================================================
// 5. Drops: practice's readings never count for a real one
// ===========================================================================
{
  const w = makeWorker(outWorld(), { stored: { ...ALL_ON, allowDrop: false } });
  w.clock.now = D0;
  await w.send(ONLY('drops'));
  same((await runAt(w, D0)).result.practice.drops, { act: 'seen', playerId: HENDERSON }, 'practice, first reading: noted in practice’s own times');
  same([kept(w).seen, kept(w).looked, Object.keys(kept(w).practice.seen)], [{}, {}, [String(HENDERSON)]], 'the real readings stay empty');
  same((await runAt(w, D0 + 23 * HOUR)).result.practice.drops, { act: 'none' }, '23 hours on: not looked into again');
  const r2 = await runAt(w, D0 + 25 * HOUR);
  same([r2.result.practice.drops.act, r2.log.map((r) => [r.decision, r.name, r.ok])], ['would', [['drop', 'TreVeyon Henderson', true]]], 'a day on, every fact holding: "would drop"');
  for (const n of [2, 3, 4]) await runAt(w, D0 + n * 25 * HOUR);
  same([kept(w).log.length, w.writes().length], [1, 0], 'days later: still one row, zero writes');

  // Permission is turned on. Practice's readings are cleared; the real drop starts from nothing.
  const D1 = D0 + 101 * HOUR;
  w.clock.now = D1;
  await allow(w, 'allowDrop', true);
  same([kept(w).practice.seen, kept(w).practice.looked, kept(w).seen], [{}, {}, {}], 'permission on: practice’s drop readings are cleared');
  same((await runAt(w, D1 + MIN)).result.drop, { act: 'seen', playerId: HENDERSON }, 'the first REAL reading: noted, not dropped');
  for (const h of [2, 12, 23.9]) await runAt(w, D1 + h * HOUR);
  same(w.writes().length, 0, 'zero writes until a day after permission was turned on');
  same((await runAt(w, D1 + 25 * HOUR)).result.drop.act, 'dropped', 'the drop, on a second reading a day after');
  same(w.writes().length, 1, 'one write');

  // Off and on again between two real readings: the day starts over.
  for (const told of [true, false]) {
    const v = makeWorker(outWorld(), { stored: ALL_ON });
    v.clock.now = D0;
    await v.send(ONLY('drops'));
    await runAt(v, D0);
    if (told) { await allow(v, 'allowDrop', false); await allow(v, 'allowDrop', true); } else {
      // The event was missed, but a run happened while it was off.
      v.local.set('allowDrop', false);
      await runAt(v, D0 + 10 * HOUR);
      v.local.set('allowDrop', true);
    }
    same([(await runAt(v, D0 + 25 * HOUR)).result.drop.act, v.writes().length], ['seen', 0], `off and on again between readings (${told ? 'Chrome said so' : 'a run while off'}): a first reading again`);
  }
  // A hundred practice days can never add up to one real reading.
  const z = makeWorker(outWorld(), { stored: { ...ALL_ON, allowDrop: 'true' } });
  z.clock.now = D0;
  await z.send(ONLY('drops'));
  for (let i = 0; i < 12; i++) await runAt(z, D0 + i * 7 * HOUR);
  z.local.set('allowDrop', true);   // and the event is missed altogether
  same([(await runAt(z, D0 + 90 * HOUR)).result.drop.act, z.writes().length], ['seen', 0], 'practice readings, the event missed: still a first reading, zero writes');
  same(kept(z).practice.seen, {}, 'and practice’s are cleared by the run itself');

  // Taken back on a later practice reading; a keeper league is refused with why.
  const t = outWorld();
  const tw = makeWorker(t, { stored: MIRROR });
  tw.clock.now = D0;
  await tw.send(ONLY('drops'));
  await runAt(tw, D0);
  t.projWeek[HENDERSON][17] = 3;
  same([(await runAt(tw, D0 + 25 * HOUR)).result.practice.drops.reason, kept(tw).practice.seen, kept(tw).log], ['has-projection', {}, []], 'projected again: the practice day starts over, no row');
  const kw = makeWorker(outWorld({ keeper: true }), { stored: MIRROR });
  kw.clock.now = D0;
  await kw.send(ONLY('drops'));
  await runAt(kw, D0);
  const kr = await runAt(kw, D0 + 25 * HOUR);
  same(kr.log.map((r) => [r.decision, r.ok, r.reason]), [['drop', false, 'keeper-league']], 'a keeper league: refused, and why');
}

// ===========================================================================
// 6. The lineup's one row a week: superseded, frozen at kickoff, then scored
// ===========================================================================
{
  const world = makeWorld({ open: false, benchStar: true });
  const w = makeWorker(world, { stored: MIRROR });
  await w.send(ONLY('lineups'));
  const first = (await w.run()).log[0];
  // A better bench player: the row is replaced, never a second one.
  const wr = world.team.roster.entries.find((e) => e.lineupSlotId === 20 && e.playerPoolEntry.player.defaultPositionId === 3);
  world.proj[wr.playerId] = 33;
  const r2 = await runAt(w, T0 + 3 * MIN);
  same(r2.log.length, 1, 'one lineup row a week');
  ok(r2.log[0].into.some((p) => p.id === wr.playerId) && r2.log[0].at === T0 + 3 * MIN && !first.into.some((p) => p.id === wr.playerId), 'superseded by the newer one');
  world.proj[wr.playerId] = 34;
  const r3 = await runAt(w, T0 + 6 * MIN);
  ok(r3.log[0].at === T0 + 3 * MIN && r3.log[0].into.some((p) => p.proj === 34), 'the same move with new numbers keeps its time');
  // Nothing better any more (he made the change himself): the row goes.
  const saveProj = { ...world.proj };
  for (const e of world.team.roster.entries) if (e.lineupSlotId === 20) world.proj[e.playerId] = 0;
  same((await runAt(w, T0 + 9 * MIN)).log, [], 'nothing it would change any more: no row');
  Object.assign(world.proj, saveProj);
  const r4 = (await runAt(w, T0 + 12 * MIN)).log[0];

  // A player in it kicks off: frozen, whatever comes after.
  const kickOf = kept(w).plan.kick;
  const moved = [...r4.into, ...r4.out];
  const firstKick = Math.min(...moved.map((p) => kickOf[p.team] && kickOf[p.team][12]).filter(Number.isFinite));
  ok(KICKOFFS.includes(firstKick), '(a player in the row really plays this week)');
  await runAt(w, firstKick - 2 * MIN);
  const last = kept(w).log[0];
  world.proj[wr.playerId] = 60;
  await runAt(w, firstKick + MIN);
  same([kept(w).log.length, kept(w).log[0].into, kept(w).log[0].frozen], [1, last.into, true], 'frozen once a player in it has kicked off');

  // The week is over: one read of its scores.
  for (const p of moved) entryIn(world, p.id);
  const scores = Object.fromEntries(moved.map((p, i) => [p.id, 10 + i * 1.5]));
  const want = Math.round((r4.into.reduce((a, p) => a + scores[p.id], 0) - r4.out.reduce((a, p) => a + scores[p.id], 0)) * 10) / 10;
  ok(!('points' in kept(w).log[0]), 'no points while the week is not over');
  world.week = 13;
  world.league.scoringPeriodId = 13;
  world.scores = { 12: scores };
  const n = w.calls.length;
  const done = await runAt(w, KICKOFFS[KICKOFFS.length - 1] + 30 * HOUR);
  const scored = done.log.find((r) => r.week === 12);
  same(scored.points, want, 'points = what went in scored, less what came out scored');
  same(w.calls.slice(n).filter((c) => c.week === '12').length, 1, 'one read of the finished week');
  await runAt(w, w.clock.now + HOUR);
  same(w.calls.slice(n).filter((c) => c.week === '12').length, 1, 'and never again');
  same(w.writes().length, 0, 'zero writes throughout');

  // No score for one of them: no figure, not a guess.
  const P = (() => { const c = { console }; vm.createContext(c); for (const f of ['lineup-core.js', 'autopilot.js', 'practice.js']) vm.runInContext(src('extension/' + f), c); return c.Practice; })();
  const cfg = { leagueId: '1', season: 2026, teamId: 4 };
  const mk = (over = {}) => ({ week: 12, ...cfg, decision: 'lineup', mode: 'practice', ok: true, into: [{ id: 1, team: 5 }], out: [{ id: 2, team: 6 }], ...over });
  const scoreOf = (row, actuals, byes = {}) => { const log = [row]; P.score(log, { cfg, week: 12, actuals, byes }); return log[0].points; };
  same(scoreOf(mk(), { 1: 7.1, 2: 11.5 }), -4.4, 'a move that cost points is negative');
  same(scoreOf(mk(), { 1: 7.1 }), null, 'a missing score: no figure');
  same(scoreOf(mk(), { 1: 7.1 }, { 6: 12 }), 7.1, 'a known bye scored 0');
  same([scoreOf(mk({ ok: false }), { 1: 1, 2: 2 }), scoreOf(mk({ decision: 'pickup' }), { 1: 1, 2: 2 }), scoreOf(mk({ teamId: 5 }), { 1: 1, 2: 2 })], [undefined, undefined, undefined], 'a refused row, a pickup and another team’s row get none');
  same([P.weekToScore([mk()], cfg, 12), P.weekToScore([mk()], cfg, 13)], [null, 12], 'a week is scored only once ESPN is past it');
  same(P.actualsOf({ teams: [{ id: 4, roster: { entries: [{ playerId: 1, playerPoolEntry: { player: { stats: [{ statSourceId: 1, statSplitTypeId: 1, scoringPeriodId: 12, appliedTotal: 9 }] } } }] } }] }, 4, 12), {}, 'a projection is never taken for a score');

  // Real lineups: one row a week, the runs of the week folded together.
  const log = [];
  const pl = [1, 2, 3].map((i) => ({ playerId: i, name: `P${i}`, position: 'RB', projected: i * 5, proTeamId: i }));
  const real = (act, moves, reason) => P.noteRealLineup(log, { cfg, week: 12, now: 1, act, reason, moves, players: pl, byes: null });
  const inn = (id) => ({ playerId: id, fromSlotId: 20, toSlotId: 2 });
  const out = (id) => ({ playerId: id, fromSlotId: 2, toSlotId: 20 });
  real('failed', [inn(2), out(1)], 'locked');
  same([log.length, log[0].ok, log[0].reason], [1, false, 'locked'], 'a refused lineup is written down, with why');
  real('set', [inn(2), out(1)]);
  real('set', [inn(3), out(2)]);
  same([log.length, log[0].into.map((p) => p.id), log[0].out.map((p) => p.id)], [1, [3], [1]], 'two runs of a week: in and out of the lineup overall');
  real('failed', [inn(1), out(3)], 'timeout');
  same([log.length, log[0].ok], [1, true], 'a refusal after a lineup really was set does not hide it');
  real('set', [inn(1), out(3)]);
  same(log, [], 'all of it undone: no row');
}

// ===========================================================================
// 7. A lineup really set takes the place of the week's practice row
// ===========================================================================
{
  const w = makeWorker(makeWorld({ open: false, benchStar: true }), { stored: MIRROR });
  await w.send(ONLY('lineups'));
  await w.run();
  same(kept(w).log.map((r) => r.mode), ['practice'], '(practised first)');
  await allow(w, 'allowLineup', true);
  const run = await runAt(w, T0 + 3 * MIN);
  same([run.result.lineup.act, w.lineups().length, run.log.map((r) => [r.mode, r.ok])], ['set', 1, [['real', true]]], 'then allowed: set for real, one write, one row');
}

// ===========================================================================
// 8. The source: practice cannot write
// ===========================================================================
{
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  const code = strip(src('extension/practice.js'));
  ok(!/postTransaction|writeUrl|writeLineup|addFreeAgent|moveIr|dropPlayer|runAutoLineup|runAuto/.test(code), 'practice.js names none of the writing functions');
  ok(!/\bfetch\b|chrome|XMLHttpRequest|importScripts|WebSocket|sendBeacon|https?:|\.body\b/.test(code), 'no fetch, no chrome, no address, and no guard’s request body is read');
  ok(!/state\./.test(code), 'and it is not handed the worker’s state');
  const bg = strip(BACKGROUND);
  const fn = bg.slice(bg.indexOf('async function apPractise'), bg.indexOf('async function apScore'));
  ok(fn.length > 200 && !/postTransaction|writeUrl|writeLineup|addFreeAgent|moveIr|dropPlayer|apPickup|apDrop\b|apIr\b|apLineup/.test(fn), 'what hands it its reads hands it nothing that writes');
  same((fn.match(/state\.\w+/g) || []).sort(), ['state.cfg', 'state.irRefused', 'state.log', 'state.noDrop', 'state.plan', 'state.practice', 'state.refused'], 'of what is kept: its own state, the log, the plan, and copies of the refusals');
  same((bg.match(/Practice\.run\(/g) || []).length, 1, 'practice is run from one place');
  ok(!/practice|Practice/.test(bg.slice(bg.indexOf('async function postTransaction'), bg.indexOf('const AP_KEY'))), 'and no writing function knows of it');
  ok(new RegExp(WRITE_HOST).test(bg), '(the write host is where it was)');
}

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
