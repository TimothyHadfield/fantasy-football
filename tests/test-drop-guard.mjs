// The drop: one player of his own who is out for the season, no doubt — every
// refusal, and the exact body sent.
//
//   node test-drop-guard.mjs
//
// Tim, 2026-11-30: "If a player is out for the season, no-doubt, automatically
// drop them."
//
// extension/drop-guard.js is pure, so it is run here as shipped, in a vm
// context beside the files it leans on (lineup-guard.js for the member id,
// pickup-guard.js for "his team", injury-core.js for the site's own return-week
// rule). NOTHING here talks to ESPN: no test may ever send a request to its
// write host, and none could — there is no fetch in this file.
//
// THE FIXTURE is the public test league 1241838 as read on 2026-11-30
// (tests/fixtures/autopilot-1241838-2026-wk12.json): team 4's roster, ESPN's
// own word on its two players on injured reserve (kona_playercard) and ESPN's
// projection for each in every week left. AS READ, NEITHER MAY BE DROPPED, and
// that is the first thing checked:
//   - TreVeyon Henderson: on IR, projected 0 in EVERY week left — and ESPN
//     expects them back on 21 December. Projections alone would have dropped a
//     player who returns for the fantasy final.
//   - Jeremiyah Love: on IR, projected 0 for three weeks, then 11 points.
//   - and the league keeps 2 players a team, so nobody is dropped there at all.
// The cases that ARE allowed are that same read with one made-up change, named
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
const SOURCE = src('extension/drop-guard.js');
const BESIDE = ['lineup-guard.js', 'pickup-guard.js', 'injury-core.js'].map((f) => [f, src('extension/' + f)]);

function load(source) {
  const context = { console, URL };
  vm.createContext(context);
  for (const [name, code] of BESIDE) vm.runInContext(code, context, { filename: name });
  vm.runInContext(source, context, { filename: 'drop-guard.js' });
  return context;
}
const CTX = load(SOURCE);
const G = CTX.DropGuard;

const FX = JSON.parse(src('tests/fixtures/autopilot-1241838-2026-wk12.json'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const swidOf = (n) => `{${String(n).padStart(8, '0')}-AAAA-4BBB-8CCC-${String(n).padStart(12, '0')}}`;
const ME = swidOf(4);
const HENDERSON = 4432710;
const LOVE = 4870808;
const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 30, 18, 0, 0);
const WEEKS = [12, 13, 14, 15, 16, 17];
const MSG = { type: 'DROP_PLAYER', leagueId: '1241838', season: 2026, week: 12, teamId: 4, items: [{ type: 'DROP', playerId: HENDERSON }] };

const realTeam = FX.league.teams.find((t) => t.id === 4);
const realEntry = (id) => realTeam.roster.entries.find((e) => e.playerId === id);
const cardOf = (id) => CTX.FFInjuryCore.parseInjuryDetails(FX.card.players.find((e) => e.id === id));
const projOf = (id) => Object.fromEntries(WEEKS.map((w) => [w, FX.irProj[w][id]]));

// ===========================================================================
// PART ONE — the real read: nobody may be dropped
// ===========================================================================
{
  same(G.weeksLeft(FX.league), WEEKS, 'the weeks the league still plays: 12 to 17, its playoff weeks included');
  same([realEntry(HENDERSON).playerPoolEntry.player.injuryStatus, realEntry(LOVE).playerPoolEntry.player.injuryStatus],
    ['INJURY_RESERVE', 'INJURY_RESERVE'], 'both are on injured reserve in the read');
  same(projOf(HENDERSON), { 12: 0, 13: 0, 14: 0, 15: 0, 16: 0, 17: 0 }, 'Henderson is projected 0 in every week left');
  same(cardOf(HENDERSON), { playerId: HENDERSON, outForSeason: false, returnDate: '2026-12-21', type: 'Illness' }, 'but ESPN expects them back on 21 December');
  same(G.facts({ player: realEntry(HENDERSON).playerPoolEntry.player, weeks: WEEKS, proj: projOf(HENDERSON), details: cardOf(HENDERSON), kick: null }),
    { ok: false, reason: 'may-return' }, 'Henderson is NOT out for the season: ESPN gives a return');
  ok(projOf(LOVE)[12] === 0 && projOf(LOVE)[13] === 0 && projOf(LOVE)[14] === 0 && projOf(LOVE)[15] > 9, 'Love is projected 0 for three weeks, then again', JSON.stringify(projOf(LOVE)));
  same(G.facts({ player: realEntry(LOVE).playerPoolEntry.player, weeks: WEEKS, proj: projOf(LOVE), details: cardOf(LOVE), kick: null }),
    { ok: false, reason: 'has-projection' }, 'Love is NOT out for the season: ESPN projects them in week 15');
  same(FX.league.settings.draftSettings, { keeperCount: 2, keeperCountFuture: 2 }, 'the public league keeps 2 players a team');
  same(G.keeperLeague(FX.league), true, 'so it is a keeper league');
  const asRead = G.check({
    request: G.parseRequest(MSG).request, league: FX.league, swid: ME, allowed: true,
    proj: projOf(HENDERSON), details: cardOf(HENDERSON), kick: null, firstSeenAt: NOW - 25 * HOUR, now: NOW,
  });
  same(asRead, { ok: false, reason: 'keeper-league' }, 'asked to drop Henderson off the real read, the guard refuses');
}

/**
 * The read with the made-up changes that make a drop allowed: the league keeps
 * nobody, ESPN says Henderson is out for the season, and nobody is locked (in
 * the real read, made on the Monday of week 12, every player carried
 * `lineupLocked: true` and `rosterLocked: true`).
 */
function makeLeague() {
  const league = clone(FX.league);
  league.settings.draftSettings = { keeperCount: 0, keeperCountFuture: 0 };
  for (const e of league.teams.find((t) => t.id === 4).roster.entries) {
    e.playerPoolEntry.lineupLocked = false;
    e.playerPoolEntry.rosterLocked = false;
  }
  return league;
}
const OUT = { playerId: HENDERSON, outForSeason: true, returnDate: null, type: 'Knee' };
const base = () => ({
  msg: MSG, league: makeLeague(), swid: ME, allowed: true,
  proj: projOf(HENDERSON), details: OUT, kick: null, firstSeenAt: NOW - 25 * HOUR, now: NOW,
});
const entryOf = (league, id = HENDERSON) => league.teams.find((t) => t.id === 4).roster.entries.find((e) => e.playerId === id);
const poolOf = (league, id) => entryOf(league, id).playerPoolEntry;
/** `base()` with one thing changed: `change(input)` edits it in place. */
const input = (change) => { const i = base(); if (change) change(i); return i; };

function run(guard, i) {
  const parsed = guard.parseRequest(i.msg);
  if (!parsed.ok) return parsed;
  return guard.check({
    request: parsed.request, league: i.league, swid: i.swid, allowed: 'allowed' in i ? i.allowed : true,
    proj: i.proj, details: i.details, kick: i.kick, firstSeenAt: i.firstSeenAt, now: i.now,
  });
}

// ===========================================================================
// PART TWO — what is sent
// ===========================================================================
{
  const res = run(G, base());
  same(res, {
    ok: true,
    body: {
      isLeagueManager: false, teamId: 4, type: 'ROSTER', memberId: ME, scoringPeriodId: 12, executionType: 'EXECUTE',
      items: [{ playerId: HENDERSON, type: 'DROP', fromTeamId: 4 }],
    },
  }, 'out for the season on two readings a day apart: exactly one DROP of that player, from his own team');
  same(Object.keys(res.body.items[0]).sort(), ['fromTeamId', 'playerId', 'type'], 'the item carries those three fields and no others');
  ok(!JSON.stringify(res.body).includes('ADD'), 'nobody is added');
  same(G.parseRequest(MSG), { ok: true, request: { leagueId: '1241838', season: 2026, week: 12, teamId: 4, playerId: HENDERSON } }, 'the request, parsed');
  same(run(G, input((i) => { i.firstSeenAt = NOW - 24 * HOUR; })).ok, true, 'first seen exactly 24 hours ago: allowed');
  same(run(G, input((i) => { i.swid = encodeURIComponent(ME.toLowerCase()); })).ok, true, 'his member id as the cookie holds it (percent-encoded, lower case): the same person');
  same(G.WAIT_MS, 24 * HOUR, 'the wait is 24 hours');
  same(G.OUT_STATUS, 'INJURY_RESERVE', 'the one status that counts: ESPN’s INJURY_RESERVE');
}

// ===========================================================================
// PART THREE — everything that is refused
// ===========================================================================
const refuses = (reason, what, change) => same(run(G, input(change)), { ok: false, reason }, what);

// ---- the request ----
for (const [what, msg] of [
  ['no message', null],
  ['a string', 'drop'],
  ['no items', { ...MSG, items: undefined }],
  ['items not a list', { ...MSG, items: { type: 'DROP', playerId: HENDERSON } }],
  ['an empty list', { ...MSG, items: [] }],
  ['an item that is not an object', { ...MSG, items: [7] }],
  ['a field nobody asked for', { ...MSG, isLeagueManager: true }],
  ['a member id from the page', { ...MSG, memberId: swidOf(5) }],
  ['a bid', { ...MSG, bidAmount: 3 }],
  ['an item with a team to drop from', { ...MSG, items: [{ type: 'DROP', playerId: HENDERSON, fromTeamId: 5 }] }],
  ['an item with a slot', { ...MSG, items: [{ type: 'DROP', playerId: HENDERSON, toLineupSlotId: 20 }] }],
  ['a league id with a path in it', { ...MSG, leagueId: '1241838/../9' }],
  ['a league id with a query in it', { ...MSG, leagueId: '1241838?view=x' }],
  ['no season', { ...MSG, season: undefined }],
  ['a season of five digits', { ...MSG, season: 20266 }],
  ['a week of 0', { ...MSG, week: 0 }],
  ['a week of 26', { ...MSG, week: 26 }],
  ['a week as text', { ...MSG, week: '12' }],
  ['a team id of 0', { ...MSG, teamId: 0 }],
  ['a team id as text', { ...MSG, teamId: '4' }],
  ['a player id as text', { ...MSG, items: [{ type: 'DROP', playerId: String(HENDERSON) }] }],
  ['a player id of 0', { ...MSG, items: [{ type: 'DROP', playerId: 0 }] }],
  ['a negative player id', { ...MSG, items: [{ type: 'DROP', playerId: -16001 }] }],
  ['a player id that is not whole', { ...MSG, items: [{ type: 'DROP', playerId: 1.5 }] }],
]) same(G.parseRequest(msg), { ok: false, reason: 'bad-request' }, `refused as a bad request: ${what}`);

same(G.parseRequest({ ...MSG, items: [{ type: 'DROP', playerId: HENDERSON }, { type: 'ADD', playerId: 4362081 }] }), { ok: false, reason: 'has-add' }, 'a drop WITH an add is refused');
same(G.parseRequest({ ...MSG, items: [{ type: 'ADD', playerId: 4362081 }, { type: 'DROP', playerId: HENDERSON }] }), { ok: false, reason: 'has-add' }, 'an add with a drop, the other way round');
same(G.parseRequest({ ...MSG, items: [{ type: 'ADD', playerId: 4362081 }] }), { ok: false, reason: 'has-add' }, 'an add alone is not this guard’s to send');
same(G.parseRequest({ ...MSG, items: [{ type: 'DROP', playerId: HENDERSON }, { type: 'DROP', playerId: LOVE }] }), { ok: false, reason: 'too-many' }, 'two drops in one request are refused');
for (const type of ['LINEUP', 'TRADE', 'WAIVER', 'drop', 'Drop', undefined, null, 7]) {
  same(G.parseRequest({ ...MSG, items: [{ type, playerId: HENDERSON }] }), { ok: false, reason: 'not-drop' }, `an item of type ${JSON.stringify(type)} is refused`);
}

// ---- the switch, and who he is ----
for (const allowed of [false, undefined, null, 'true', 1, {}]) {
  refuses('off', `the popup's drop switch as ${JSON.stringify(allowed)}: off`, (i) => { i.allowed = allowed; });
}
for (const swid of [null, '', 'not-a-swid', '{1234}']) refuses('signed-out', `a member id of ${JSON.stringify(swid)}: signed out`, (i) => { i.swid = swid; });

// ---- the read ----
refuses('read-failed', 'no league read', (i) => { i.league = null; });
refuses('read-failed', 'a read with no teams', (i) => { delete i.league.teams; });
refuses('read-failed', 'a read with no current week', (i) => { delete i.league.scoringPeriodId; });
refuses('stale', 'another season', (i) => { i.league.seasonId = 2025; });
refuses('stale', 'ESPN has moved on to week 13', (i) => { i.league.scoringPeriodId = 13; });
refuses('stale', 'asked for a week ESPN is not on', (i) => { i.msg = { ...MSG, week: 13 }; });

// ---- his team ----
refuses('not-your-team', 'somebody else’s team', (i) => { i.msg = { ...MSG, teamId: 5 }; });
refuses('not-your-team', 'a team the league does not have', (i) => { i.msg = { ...MSG, teamId: 99 }; });
refuses('not-your-team', 'his team, signed in as another manager', (i) => { i.swid = swidOf(5); });
refuses('not-your-team', 'a team with no owners listed', (i) => { i.league.teams.find((t) => t.id === 4).owners = []; });
refuses('locked-team', 'ESPN has the team locked', (i) => { i.league.teams.find((t) => t.id === 4).isTransactionLocked = true; });
refuses('locked-team', 'the team lock was not sent', (i) => { delete i.league.teams.find((t) => t.id === 4).isTransactionLocked; });

// ---- a keeper league: never ----
refuses('keeper-league', 'the league as it really is (keeps 2)', (i) => { i.league.settings.draftSettings = clone(FX.league.settings.draftSettings); });
refuses('keeper-league', 'keepers this season only', (i) => { i.league.settings.draftSettings = { keeperCount: 1, keeperCountFuture: 0 }; });
refuses('keeper-league', 'keepers from next season', (i) => { i.league.settings.draftSettings = { keeperCount: 0, keeperCountFuture: 1 }; });
refuses('keeper-league', 'the keeper counts were not sent', (i) => { i.league.settings.draftSettings = {}; });
refuses('keeper-league', 'no draft settings at all', (i) => { delete i.league.settings.draftSettings; });
refuses('keeper-league', 'a keeper count that is not a number', (i) => { i.league.settings.draftSettings = { keeperCount: '0', keeperCountFuture: 0 }; });
same([G.keeperLeague(null), G.keeperLeague({}), G.keeperLeague(makeLeague())], [true, true, false], 'unreadable counts as a keeper league; two plain zeros do not');

// ---- the player ----
refuses('not-on-roster', 'a player who is not on his team', (i) => { i.msg = { ...MSG, items: [{ type: 'DROP', playerId: 4362081 }] }; i.details = { ...OUT, playerId: 4362081 }; });
refuses('not-on-roster', 'a player on another team’s roster', (i) => {
  const mine = i.league.teams.find((t) => t.id === 4).roster.entries;
  const e = mine.splice(mine.findIndex((x) => x.playerId === HENDERSON), 1)[0];
  i.league.teams.find((t) => t.id === 5).roster = { entries: [e] };
});
refuses('read-failed', 'his roster was not sent', (i) => { delete i.league.teams.find((t) => t.id === 4).roster; });
refuses('read-failed', 'the entry carries no player', (i) => { delete poolOf(i.league, HENDERSON).player; });
refuses('read-failed', 'the entry carries a different player', (i) => { poolOf(i.league, HENDERSON).player.id = LOVE; });
refuses('locked', 'their game has started', (i) => { poolOf(i.league, HENDERSON).lineupLocked = true; });
refuses('locked', 'the lock was not sent', (i) => { delete poolOf(i.league, HENDERSON).lineupLocked; });
refuses('locked', 'ESPN has them roster-locked', (i) => { poolOf(i.league, HENDERSON).rosterLocked = true; });
refuses('locked', 'the roster lock was not sent', (i) => { delete poolOf(i.league, HENDERSON).rosterLocked; });
refuses('undroppable', 'ESPN says they cannot be dropped', (i) => { poolOf(i.league, HENDERSON).player.droppable = false; });
refuses('undroppable', 'ESPN did not say they can be dropped', (i) => { delete poolOf(i.league, HENDERSON).player.droppable; });
refuses('read-failed', 'the league’s last week was not sent', (i) => { delete i.league.status.finalScoringPeriod; });

// ---- fact 1: ESPN's status is INJURY_RESERVE, and only that ----
for (const status of ['OUT', 'DOUBTFUL', 'QUESTIONABLE', 'SUSPENSION', 'ACTIVE', 'DAY_TO_DAY', 'RESERVE_RETIRED', 'injury_reserve', undefined, null]) {
  refuses('not-out', `a status of ${JSON.stringify(status)} is not "out for the season"`, (i) => { poolOf(i.league, HENDERSON).player.injuryStatus = status; });
}

// ---- fact 2: projected exactly 0 in EVERY week left ----
for (const w of WEEKS) {
  refuses('has-projection', `projected 0.1 in week ${w}: not dropped`, (i) => { i.proj = { ...i.proj, [w]: 0.1 }; });
  refuses('has-projection', `no projection read for week ${w}: not dropped (nothing is not a 0)`, (i) => { i.proj = { ...i.proj, [w]: null }; });
}
refuses('has-projection', 'the last week missing from what was read', (i) => { delete i.proj[17]; });
refuses('has-projection', 'a projection as text', (i) => { i.proj = { ...i.proj, 14: '0' }; });
refuses('has-projection', 'Love’s real projections (0, 0, 0, then 11 points)', (i) => { i.proj = projOf(LOVE); });
refuses('read-failed', 'no projections handed in', (i) => { i.proj = null; });

// ---- fact 3: the site's own return-week rule says 'season' ----
refuses('may-return', 'ESPN said nothing about the injury', (i) => { i.details = null; });
refuses('may-return', 'ESPN’s real word on Henderson: back on 21 December', (i) => { i.details = cardOf(HENDERSON); });
refuses('may-return', 'not out for the season, no date either', (i) => { i.details = { playerId: HENDERSON, outForSeason: false, returnDate: null, type: 'Knee' }; });
refuses('may-return', 'a return date after the season, but no "out for the season" from ESPN', (i) => { i.details = { playerId: HENDERSON, outForSeason: false, returnDate: '2027-02-01', type: 'Knee' }; });
refuses('may-return', 'out for the season as text', (i) => { i.details = { ...OUT, outForSeason: 'true' }; });
refuses('may-return', 'ESPN’s word on a DIFFERENT player', (i) => { i.details = { ...OUT, playerId: LOVE }; });
{
  // The very function the site's "back wk N" uses, not a copy.
  const calls = [];
  const ctx = load(SOURCE);
  const real = ctx.FFInjuryCore.returnWeek;
  ctx.FFInjuryCore.returnWeek = (...a) => { calls.push(a); return real(...a); };
  run(ctx.DropGuard, base());
  same(calls.length, 1, 'the return week is asked of extension/injury-core.js `returnWeek`, once');
  const gains = fs.readFileSync(repoFile('js/injury-gains.js'), 'utf8');
  ok(/export const returnWeek = globalThis\.FFInjuryCore\.returnWeek;/.test(gains), 'and js/injury-gains.js hands out that same function (one copy)');
  ok(!/function returnWeek/.test(gains) && !/function returnWeek/.test(SOURCE), 'there is no second return-week rule');
  ctx.FFInjuryCore.returnWeek = () => 14;
  same(run(ctx.DropGuard, base()), { ok: false, reason: 'may-return' }, 'whenever that rule gives a week, nobody is dropped');
  ctx.FFInjuryCore.returnWeek = () => null;
  same(run(ctx.DropGuard, base()), { ok: false, reason: 'may-return' }, 'or when it does not know');
}

// ---- fact 4: seen like this at least 24 hours ago as well ----
refuses('too-soon', 'first seen 23 hours 59 minutes ago', (i) => { i.firstSeenAt = NOW - 24 * HOUR + 60 * 1000; });
refuses('too-soon', 'first seen this very reading', (i) => { i.firstSeenAt = NOW; });
refuses('too-soon', 'never seen before', (i) => { i.firstSeenAt = undefined; });
refuses('too-soon', 'a first sighting that is not a time', (i) => { i.firstSeenAt = '2026-11-29'; });
refuses('too-soon', 'a first sighting in the future', (i) => { i.firstSeenAt = NOW + 48 * HOUR; });
refuses('too-soon', 'no clock', (i) => { i.now = undefined; });

// ---- ESPN's answer ----
same(G.outcome(200, { status: 'EXECUTED' }), { ok: true }, 'ESPN says EXECUTED');
same(G.outcome(200, { status: 'PENDING' }), { ok: false, reason: 'not-executed' }, 'a 200 that was not executed is not a drop');
same(G.outcome(200, { status: 'CANCELED' }), { ok: false, reason: 'not-executed' }, 'nor one that was cancelled');
same(G.outcome(409, { details: [{ type: 'TRAN_PLAYER_NOT_ON_TEAM' }] }), { ok: false, reason: 'not-on-roster' }, 'ESPN: not on the team');
same(G.outcome(409, { details: [{ type: 'TRAN_INVALID_ITEM_TYPE_COUNT' }] }), { ok: false, reason: 'espn-409' }, 'any other 409 is named by its status');
same(G.outcome(500, null), { ok: false, reason: 'espn-500' }, 'a 500');
same(G.outcome(401, null), { ok: false, reason: 'espn-401' }, 'a 401');

// ===========================================================================
// PART FOUR — every gate matters: break one rule, the probe must change
// ===========================================================================
//
// [what is broken, the text removed or changed, its replacement, the change
// that makes the SHIPPED guard refuse]. The broken guard must not refuse the same way.
const MUTANTS = [
  ['the switch', "if (allowed !== true) return no('off');", '', (i) => { i.allowed = false; }],
  ['no add', "it.type === 'ADD') return no('has-add');", "it.type === 'NEVER') return no('has-add');",
    (i) => { i.msg = { ...MSG, items: [{ type: 'ADD', playerId: 4362081 }, { type: 'DROP', playerId: HENDERSON }] }; }],
  ['one item only', "if (msg.items.length > 1) return no('too-many');", '',
    (i) => { i.msg = { ...MSG, items: [{ type: 'DROP', playerId: HENDERSON }, { type: 'DROP', playerId: LOVE }] }; }],
  ['DROP only', "if (it.type !== 'DROP') return no('not-drop');", '', (i) => { i.msg = { ...MSG, items: [{ type: 'TRADE', playerId: HENDERSON }] }; }],
  ['unknown request fields', "if (!REQUEST_FIELDS.has(key)) return no('bad-request');", ';', (i) => { i.msg = { ...MSG, isLeagueManager: true }; }],
  ['unknown item fields', "if (!ITEM_FIELDS.has(key)) return no('bad-request');", ';', (i) => { i.msg = { ...MSG, items: [{ type: 'DROP', playerId: HENDERSON, fromTeamId: 5 }] }; }],
  ['his own team', "if (!mine) return no('not-your-team');", "if (!mine) return no('whatever');", (i) => { i.swid = swidOf(5); }],
  ['the season', "if (league.seasonId !== request.season) return no('stale');", '', (i) => { i.league.seasonId = 2025; }],
  ['the week', "if (request.week !== current) return no('stale');", '', (i) => { i.league.scoringPeriodId = 13; i.proj = { ...i.proj }; }],
  ['the team lock', "if (team.isTransactionLocked !== false) return no('locked-team');", '', (i) => { i.league.teams.find((t) => t.id === 4).isTransactionLocked = true; }],
  ['never in a keeper league', "if (keeperLeague(league)) return no('keeper-league');", '', (i) => { i.league.settings.draftSettings = { keeperCount: 2, keeperCountFuture: 2 }; }],
  ['a keeper count not sent is a keeper league', 'return !(d && d.keeperCount === 0 && d.keeperCountFuture === 0);', 'return Boolean(d && (d.keeperCount > 0 || d.keeperCountFuture > 0));',
    (i) => { i.league.settings.draftSettings = {}; }],
  ['keepers from next season count', 'd.keeperCount === 0 && d.keeperCountFuture === 0', 'd.keeperCount === 0', (i) => { i.league.settings.draftSettings = { keeperCount: 0, keeperCountFuture: 1 }; }],
  ['on his roster', "if (!entry) return no('not-on-roster');", "if (!entry) return no('whatever');", (i) => { i.msg = { ...MSG, items: [{ type: 'DROP', playerId: 4362081 }] }; }],
  ['game not started', 'pool.lineupLocked !== false || ', '', (i) => { poolOf(i.league, HENDERSON).lineupLocked = true; }],
  ['not roster-locked', ' || pool.rosterLocked !== false', '', (i) => { poolOf(i.league, HENDERSON).rosterLocked = true; }],
  ['ESPN lets them be dropped', "if (player.droppable !== true) return no('undroppable');", '', (i) => { poolOf(i.league, HENDERSON).player.droppable = false; }],
  ['fact 1: on injured reserve', "if (player.injuryStatus !== OUT_STATUS) return no('not-out');", '', (i) => { poolOf(i.league, HENDERSON).player.injuryStatus = 'OUT'; }],
  ['fact 2: projected 0 every week', "for (const w of weeks) if (proj[w] !== 0) return no('has-projection');", '', (i) => { i.proj = projOf(LOVE); }],
  ['fact 2: EVERY week, the last one too', 'for (let w = cur; w <= fin; w += 1) out.push(w);', 'for (let w = cur; w < fin; w += 1) out.push(w);', (i) => { i.proj = { ...i.proj, 17: 9 }; }],
  ['fact 2: nothing is not a 0', 'if (proj[w] !== 0) return', 'if (proj[w] > 0) return', (i) => { i.proj = { ...i.proj, 15: null }; }],
  ['fact 3: ESPN says out for the season', "!== 'season') return no('may-return');", "=== 'never') return no('may-return');", (i) => { i.details = cardOf(HENDERSON); }],
  ['fact 3: ESPN’s word is about this player', 'if (!details || details.playerId !== player.id) return', 'if (!details) return', (i) => { i.details = { ...OUT, playerId: LOVE }; }],
  ['fact 4: a day apart', '|| now - firstSeenAt < WAIT_MS) return', ') return', (i) => { i.firstSeenAt = NOW - HOUR; }],
  ['fact 4: a full day', 'const WAIT_MS = 24 * 60 * 60 * 1000;', 'const WAIT_MS = 60 * 60 * 1000;', (i) => { i.firstSeenAt = NOW - 2 * HOUR; }],
  ['fact 4: a first sighting must exist', '!Number.isFinite(firstSeenAt) || ', '', (i) => { i.firstSeenAt = undefined; }],
];
for (const [what, from, to, change] of MUTANTS) {
  const real = run(G, input(change));
  ok(real.ok === false, `${what}: the shipped guard refuses the probe`, JSON.stringify(real));
  ok(SOURCE.split(from).length === 2, `${what}: the rule is written once in the guard`, from);
  let broken = null;
  try { broken = run(load(SOURCE.replace(from, to)).DropGuard, input(change)); } catch (err) { broken = { threw: String(err && err.message) }; }
  ok(JSON.stringify(broken) !== JSON.stringify(real), `${what}: with the rule removed the probe comes out differently`,
    `still ${JSON.stringify(broken)}`);
}

// ---- the source itself ----
{
  const code = SOURCE.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(!/fetch\(|chrome\./.test(code), 'the guard has no fetch and no chrome.*: it is pure');
  same((code.match(/isLeagueManager/g) || []).length, 1, 'isLeagueManager is written once in the code');
  ok(/isLeagueManager:\s*false,/.test(code), 'and it is the literal false');
  same((code.match(/type: 'DROP'/g) || []).length, 1, 'one DROP item is built, in one place');
  same((code.match(/'ADD'/g) || []).length, 1, 'ADD appears once in the code: the refusal');
  ok(/type: 'ROSTER'/.test(code) && !/FREEAGENT/.test(code), 'a drop is a ROSTER transaction, never a FREEAGENT one');
  ok(!/WAIVER'|TRADE|bidAmount|toTeamId/.test(code.replace(/TRAN_\w+/g, '')), 'no waiver claim, trade, bid or receiving team can be built');
  // The ADD guard still refuses any drop item.
  const P = CTX.PickupGuard;
  same(P.parseRequest({ leagueId: '1241838', season: 2026, week: 12, teamId: 4, items: [{ type: 'ADD', playerId: 4362081 }, { type: 'DROP', playerId: HENDERSON }] }),
    { ok: false, reason: 'has-drop' }, 'the pickup guard still refuses a request with a drop in it');
  same(P.parseRequest({ leagueId: '1241838', season: 2026, week: 12, teamId: 4, items: [{ type: 'DROP', playerId: HENDERSON }] }),
    { ok: false, reason: 'has-drop' }, 'and a drop alone');
}

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
