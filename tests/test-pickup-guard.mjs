// The second write: one free agent into an open roster spot — every refusal,
// and the exact body sent.
//
//   node test-pickup-guard.mjs
//
// Tim, 2026-11-30: "If a massive player on the waivers pops up and you have a
// free spot open, automatically pick him up."
//
// extension/pickup-guard.js is pure, so it is run here as shipped, in a vm
// context beside lineup-guard.js (whose member-id check it uses). NOTHING here
// talks to ESPN: no test may ever send a request to its write host, and none
// could — there is no fetch in this file.
//
// THE FIXTURE is shaped like the public test league 1241838 as read on
// 2026-11-30 (mTeam + mRoster + mSettings, and one kona_player_info entry):
// the same slot counts (17 roster spots and 2 IR), the same acquisition
// settings and transaction counters, `isTransactionLocked`, `onTeamId: 0` and
// `lineupLocked` on a free agent.
//
// EVERY GATE IS SHOWN TO MATTER (part three): the guard's source is broken one
// rule at a time and the same probe must then come out differently. A test
// that still passes against a broken guard proves nothing.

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

const LINEUP_GUARD = fs.readFileSync(repoFile('extension/lineup-guard.js'), 'utf8');
const SOURCE = fs.readFileSync(repoFile('extension/pickup-guard.js'), 'utf8');

function load(source) {
  const context = { console, URL };
  vm.createContext(context);
  vm.runInContext(LINEUP_GUARD, context, { filename: 'lineup-guard.js' });
  vm.runInContext(source, context, { filename: 'pickup-guard.js' });
  return context.PickupGuard;
}
const G = load(SOURCE);

const LEAGUE_ID = '1241838';
const SEASON = 2026;
const WEEK = 12;
const swidOf = (n) => `{${String(n).padStart(8, '0')}-AAAA-4BBB-8CCC-${String(n).padStart(12, '0')}}`;
const ME = swidOf(4);
const FA = 4362081;          // the free agent asked for

// The public league's own counts: 1 QB, 2 RB, 3 WR, 1 TE, 1 FLEX, 1 D/ST, 1 K, 7 bench = 17; 2 IR.
const SLOT_COUNTS = {
  0: 1, 1: 0, 2: 2, 3: 0, 4: 3, 5: 0, 6: 1, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 0, 15: 0,
  16: 1, 17: 1, 18: 0, 19: 0, 20: 7, 21: 2, 22: 0, 23: 1, 24: 0,
};
const STARTING = [0, 2, 2, 4, 4, 4, 6, 23, 16, 17];

/** A league read. `active` = how many of team 4's players are off IR (17 is full), `ir` = on IR. */
function makeLeague({ active = 16, ir = 1 } = {}) {
  const teams = [];
  for (let id = 1; id <= 10; id++) {
    const n = id === 4 ? active : 17;
    const slots = [...STARTING, ...Array(Math.max(0, n - STARTING.length)).fill(20)].slice(0, n)
      .concat(Array(id === 4 ? ir : 1).fill(21));
    const entries = slots.map((slot, i) => {
      const playerId = id * 100000 + i;
      return {
        acquisitionDate: 1786889842327, acquisitionType: 'DRAFT', injuryStatus: 'NORMAL',
        lineupSlotId: slot, pendingTransactionIds: null, playerId,
        playerPoolEntry: {
          appliedStatTotal: 0, id: playerId, lineupLocked: false, onTeamId: id, rosterLocked: false,
          status: 'ONTEAM', tradeLocked: false, player: { id: playerId, fullName: `Player ${playerId}` },
        },
        status: 'NORMAL',
      };
    });
    teams.push({
      id, abbrev: `T${id}`, name: `Team ${id}`, isActive: true, isTransactionLocked: false,
      owners: [swidOf(id)], primaryOwner: swidOf(id),
      transactionCounter: {
        acquisitionBudgetSpent: 0, acquisitions: 18, drops: 18,
        matchupAcquisitionTotals: { 11: 1, 12: 1 }, misc: 0, moveToActive: 48, moveToIR: 6, paid: 0, trades: 0,
      },
      roster: { entries },
    });
  }
  return {
    gameId: 1, id: Number(LEAGUE_ID), scoringPeriodId: WEEK, seasonId: SEASON, segmentId: 0,
    settings: {
      name: 'L',
      acquisitionSettings: {
        acquisitionBudget: 100, acquisitionLimit: -1, acquisitionType: 'WAIVERS_TRADITIONAL',
        isUsingAcquisitionBudget: true, matchupAcquisitionLimit: 0, matchupLimitPerScoringPeriod: false,
        minimumBid: 0, transactionLockingEnabled: false, waiverHours: 24,
      },
      rosterSettings: { lineupSlotCounts: SLOT_COUNTS },
    },
    status: { currentMatchupPeriod: WEEK, finalScoringPeriod: 17, latestScoringPeriod: WEEK, isActive: true },
    teams,
  };
}

/** One kona_player_info entry, as ESPN sends a free agent. */
const makePlayer = (over = {}) => ({
  draftAuctionValue: 0, id: FA, keeperValue: 0, lineupLocked: false, onTeamId: 0, rosterLocked: false,
  status: 'FREEAGENT', tradeLocked: false, player: { id: FA, fullName: 'Free Agent', defaultPositionId: 5 },
  ...over,
});

const MSG = { leagueId: LEAGUE_ID, season: SEASON, week: WEEK, teamId: 4, items: [{ type: 'ADD', playerId: FA }] };

/** parse + check, the way background.js does. */
function run(guard, input = {}) {
  const { msg = MSG, league = makeLeague(), player = makePlayer(), swid = ME } = input;
  // Not a default: `allowed: undefined` must reach the guard as undefined.
  const allowed = 'allowed' in input ? input.allowed : true;
  const parsed = guard.parseRequest(msg);
  if (!parsed.ok) return parsed;
  return guard.check({ request: parsed.request, league, player, swid, allowed });
}
const refuses = (reason, msg, input) => same(run(G, input), { ok: false, reason }, `${msg} → ${reason}`);

// ===========================================================================
// PART ONE — what is sent
// ===========================================================================
{
  const res = run(G);
  same(res, {
    ok: true,
    body: {
      isLeagueManager: false,
      teamId: 4,
      type: 'FREEAGENT',
      memberId: ME,
      scoringPeriodId: WEEK,
      executionType: 'EXECUTE',
      items: [{ playerId: FA, type: 'ADD', toTeamId: 4 }],
    },
  }, 'a free agent, an open spot, his own team: the body is exactly the FREEAGENT add');
  same(Object.keys(res.body.items[0]), ['playerId', 'type', 'toTeamId'], 'the item carries nothing else (no slot, no bid, no fromTeamId)');
  ok(!('bidAmount' in res.body), 'no bid is ever sent');

  // The member id is the owner string as ESPN wrote it, found case-insensitively.
  const lower = makeLeague();
  lower.teams[3].owners = [ME.toLowerCase()];
  same(run(G, { league: lower }).body.memberId, ME.toLowerCase(), 'memberId is the league’s own owner string');

  // A D/ST (ESPN's one negative id band) can be added.
  const dst = { ...MSG, items: [{ type: 'ADD', playerId: -16012 }] };
  same(run(G, { msg: dst, player: makePlayer({ id: -16012, player: { id: -16012 } }) }).ok, true, 'a D/ST id is accepted');

  same(G.rosterSize(makeLeague()), 17, 'roster size is the slot counts with IR left out (17 here, as on ESPN)');
  same(G.freeSpots(makeLeague(), makeLeague().teams[3]), 1, '16 off IR of 17: one spot');
  same(G.freeSpots(makeLeague({ active: 14, ir: 2 }), makeLeague({ active: 14, ir: 2 }).teams[3]), 3, '14 off IR of 17: three spots');
}

// ===========================================================================
// PART TWO — everything that is refused
// ===========================================================================

// ---- the switch ----
for (const allowed of [false, undefined, null, 'true', 1]) {
  refuses('off', `the popup switch ${JSON.stringify(allowed)}`, { allowed });
}

// ---- the shape: any drop, more than one add, anything that is not an add ----
const item = (over) => ({ ...MSG, items: [{ type: 'ADD', playerId: FA, ...over }] });
refuses('has-drop', 'a DROP alone', { msg: { ...MSG, items: [{ type: 'DROP', playerId: 400003 }] } });
refuses('has-drop', 'an ADD with a DROP (ESPN’s own swap)', { msg: { ...MSG, items: [{ type: 'ADD', playerId: FA }, { type: 'DROP', playerId: 400003 }] } });
refuses('has-drop', 'a DROP first, then the ADD', { msg: { ...MSG, items: [{ type: 'DROP', playerId: 400003 }, { type: 'ADD', playerId: FA }] } });
refuses('has-drop', 'a DROP dressed up with extra fields', { msg: { ...MSG, items: [{ type: 'DROP', playerId: 400003, fromTeamId: 4, x: 1 }] } });
refuses('too-many', 'two ADDs', { msg: { ...MSG, items: [{ type: 'ADD', playerId: FA }, { type: 'ADD', playerId: FA + 1 }] } });
for (const type of ['LINEUP', 'TRADE', 'WAIVER', 'add', undefined, null, 1]) {
  refuses('not-add', `an item of type ${JSON.stringify(type)}`, { msg: { ...MSG, items: [{ type, playerId: FA }] } });
}
for (const [msg, why] of [
  [{ ...MSG, items: [] }, 'no items'],
  [{ ...MSG, items: 'ADD' }, 'items not a list'],
  [{ ...MSG, items: [null] }, 'a null item'],
  [{ ...MSG, bidAmount: 5 }, 'a bid on the request'],
  [{ ...MSG, memberId: swidOf(1) }, 'a member id supplied from outside'],
  [{ ...MSG, isLeagueManager: true }, 'isLeagueManager supplied from outside'],
  [{ ...MSG, executionType: 'EXECUTE' }, 'an execution type supplied from outside'],
  [item({ toTeamId: 9 }), 'a toTeamId on the item'],
  [item({ bidAmount: 5 }), 'a bid on the item'],
  [item({ fromLineupSlotId: 20 }), 'a slot on the item'],
  [item({ playerId: String(FA) }), 'a player id that is text'],
  [item({ playerId: 0 }), 'player id 0'],
  [item({ playerId: 1.5 }), 'a fractional player id'],
  [item({ playerId: -5 }), 'a negative id outside the D/ST band'],
  [{ ...MSG, leagueId: '12/../3' }, 'a league id that is not digits'],
  [{ ...MSG, season: 26 }, 'a two-digit season'],
  [{ ...MSG, week: '12' }, 'a week that is text'],
  [{ ...MSG, week: 0 }, 'week 0'],
  [{ ...MSG, teamId: '4' }, 'a team id that is text'],
  [null, 'nothing at all'],
  ['ADD', 'a string'],
]) {
  refuses('bad-request', why, { msg });
}

// ---- who he is, and whose team ----
refuses('signed-out', 'no SWID', { swid: null });
refuses('signed-out', 'a SWID that is not one', { swid: 'abc' });
refuses('not-your-team', 'somebody else’s team', { msg: { ...MSG, teamId: 7 } });
refuses('not-your-team', 'an owner who is not in this league', { swid: swidOf(99) });
refuses('not-your-team', 'a team this league does not have', { msg: { ...MSG, teamId: 42 } });
{
  const co = makeLeague();
  co.teams[3].owners = [swidOf(77), ME];
  same(run(G, { league: co }).ok, true, 'a co-owner’s own team is his');
}

// ---- the read ----
refuses('read-failed', 'no league read', { league: null });
refuses('read-failed', 'a league read with no teams', { league: { scoringPeriodId: WEEK, seasonId: SEASON } });
{
  const l = makeLeague(); delete l.scoringPeriodId;
  refuses('read-failed', 'no scoring period in the read', { league: l });
}
{
  const l = makeLeague(); l.scoringPeriodId = WEEK + 1;
  refuses('stale', 'ESPN is on another week', { league: l });
  const s = makeLeague(); s.seasonId = SEASON - 1;
  refuses('stale', 'another season', { league: s });
}
{
  const l = makeLeague(); delete l.settings.rosterSettings;
  refuses('read-failed', 'no slot counts', { league: l });
  const a = makeLeague(); delete a.settings.acquisitionSettings;
  refuses('read-failed', 'no acquisition settings', { league: a });
  const r = makeLeague(); delete r.teams[3].roster;
  refuses('read-failed', 'his team has no roster in the read', { league: r });
}

// ---- the team is locked ----
for (const v of [true, undefined, null, 'false']) {
  const l = makeLeague(); l.teams[3].isTransactionLocked = v;
  if (v === undefined) delete l.teams[3].isTransactionLocked;
  refuses('locked-team', `isTransactionLocked ${JSON.stringify(v)}`, { league: l });
}

// ---- a free spot ----
refuses('no-spot', 'a full roster (17 of 17 off IR)', { league: makeLeague({ active: 17, ir: 0 }) });
refuses('no-spot', 'a full roster with BOTH IR slots empty: an empty IR slot is not a spot', { league: makeLeague({ active: 17, ir: 0 }) });
refuses('no-spot', 'a full roster and one on IR', { league: makeLeague({ active: 17, ir: 1 }) });
refuses('no-spot', 'over the limit already (18 off IR)', { league: makeLeague({ active: 18, ir: 0 }) });
same(run(G, { league: makeLeague({ active: 16, ir: 2 }) }).ok, true, '16 off IR and 2 on IR (18 players): the IR pair do not fill the spot');

// ---- the acquisition limit ----
const withLimit = (acq, counter = {}) => {
  const l = makeLeague();
  Object.assign(l.settings.acquisitionSettings, acq);
  Object.assign(l.teams[3].transactionCounter, counter);
  return l;
};
refuses('limit', 'the season limit reached (18 of 18)', { league: withLimit({ acquisitionLimit: 18 }) });
refuses('limit', 'the season limit passed (18 of 10)', { league: withLimit({ acquisitionLimit: 10 }) });
refuses('limit', 'a season limit of 0: no adds allowed', { league: withLimit({ acquisitionLimit: 0 }) });
same(run(G, { league: withLimit({ acquisitionLimit: 19 }) }).ok, true, 'one left under the season limit (18 of 19): allowed');
same(run(G, { league: withLimit({ acquisitionLimit: -1 }) }).ok, true, 'a season limit of -1 is no limit (the public league)');
refuses('limit', 'the matchup limit reached (1 of 1 this matchup)', { league: withLimit({ matchupAcquisitionLimit: 1 }) });
same(run(G, { league: withLimit({ matchupAcquisitionLimit: 2 }) }).ok, true, 'one left under the matchup limit (1 of 2): allowed');
same(run(G, { league: withLimit({ matchupAcquisitionLimit: 0 }) }).ok, true, 'a matchup limit of 0 is no limit (the public league adds under it)');
same(run(G, { league: withLimit({ matchupAcquisitionLimit: 1 }, { matchupAcquisitionTotals: { 11: 5 } }) }).ok, true,
  'adds made in an earlier matchup do not count against this one');
refuses('read-failed', 'a season limit that is not a number', { league: withLimit({ acquisitionLimit: '5' }) });
refuses('read-failed', 'a limit set but no count of his adds', { league: withLimit({ acquisitionLimit: 30 }, { acquisitions: undefined }) });

// ---- the player ----
refuses('read-failed', 'no read of the player', { player: null });
refuses('read-failed', 'a read of a different player', { player: makePlayer({ id: FA + 1, player: { id: FA + 1 } }) });
refuses('not-free-agent', 'a player ON WAIVERS is never claimed', { player: makePlayer({ status: 'WAIVERS', waiverProcessDate: 1796198400000 }) });
refuses('not-free-agent', 'a player on another roster', { player: makePlayer({ status: 'ONTEAM', onTeamId: 2 }) });
refuses('not-free-agent', 'no status sent', { player: makePlayer({ status: undefined }) });
refuses('not-free-agent', 'FREEAGENT but ESPN names a team', { player: makePlayer({ onTeamId: 3 }) });
refuses('not-free-agent', 'FREEAGENT but no onTeamId sent', { player: makePlayer({ onTeamId: undefined }) });
refuses('locked', 'their game has started', { player: makePlayer({ lineupLocked: true }) });
refuses('locked', 'no lock flag sent', { player: makePlayer({ lineupLocked: undefined }) });
{
  // Already on his roster (ESPN's two reads disagreeing): not a free agent.
  const l = makeLeague();
  l.teams[3].roster.entries[10].playerId = FA;
  refuses('not-free-agent', 'a player already on his roster', { league: l });
}

// ---- ESPN's answer ----
same(G.outcome(200, { status: 'EXECUTED' }), { ok: true }, '200 EXECUTED is the only success');
same(G.outcome(200, null), { ok: true }, 'a 200 that could not be read is left to the re-read');
same(G.outcome(200, { status: 'PENDING' }), { ok: false, reason: 'not-executed' }, 'a 200 that is PENDING did not happen');
same(G.outcome(409, { details: [{ type: 'TRAN_PLAYER_NOT_FREEAGENT' }] }), { ok: false, reason: 'not-free-agent' }, 'ESPN: not a free agent');
same(G.outcome(409, { details: [{ type: 'TRAN_PLAYER_NOT_AVAILABLE' }] }), { ok: false, reason: 'not-free-agent' }, 'ESPN: on another roster');
same(G.outcome(409, { details: [{ type: 'TRAN_ROSTER_LIMIT_EXCEEDED_ONE' }] }), { ok: false, reason: 'no-spot' }, 'ESPN: roster full');
same(G.outcome(409, { details: [{ type: 'TRAN_SOMETHING_ELSE' }] }), { ok: false, reason: 'espn-409' }, 'any other 409 is named by its status');
same(G.outcome(500, null), { ok: false, reason: 'espn-500' }, 'a 500');
same(G.outcome(401, null), { ok: false, reason: 'espn-401' }, 'a 401');

// ===========================================================================
// PART THREE — every gate matters: break one rule, the probe must change
// ===========================================================================
//
// [what is broken, the text removed or changed, its replacement, a probe that
// the SHIPPED guard refuses]. The broken guard must not give the same refusal.
const SWAP = { ...MSG, items: [{ type: 'ADD', playerId: FA }, { type: 'DROP', playerId: 400003 }] };
const MUTANTS = [
  ['the switch', "if (allowed !== true) return no('off');", '', { allowed: false }],
  ['the drop refusal', "it.type === 'DROP') return no('has-drop');", "it.type === 'NEVER') return no('has-drop');", { msg: SWAP }],
  ['one item only', "if (msg.items.length > 1) return no('too-many');", '',
    { msg: { ...MSG, items: [{ type: 'ADD', playerId: FA }, { type: 'ADD', playerId: FA + 1 }] } }],
  ['ADD only', "if (it.type !== 'ADD') return no('not-add');", '', { msg: { ...MSG, items: [{ type: 'TRADE', playerId: FA }] } }],
  ['unknown request fields', "if (!REQUEST_FIELDS.has(key)) return no('bad-request');", ';', { msg: { ...MSG, bidAmount: 5 } }],
  ['unknown item fields', "if (!ITEM_FIELDS.has(key)) return no('bad-request');", ';', { msg: item({ toTeamId: 9 }) }],
  ['his own team', 'return owner ? { team: t, memberId: owner } : null;', "return { team: t, memberId: owner || 'x' };", { msg: { ...MSG, teamId: 7 } }],
  ['the week', "if (request.week !== current) return no('stale');", '', { league: Object.assign(makeLeague(), { scoringPeriodId: WEEK + 1 }) }],
  ['the team lock', "if (team.isTransactionLocked !== false) return no('locked-team');", '',
    { league: (() => { const l = makeLeague(); l.teams[3].isTransactionLocked = true; return l; })() }],
  ['the free spot', "if (spots < 1) return no('no-spot');", '', { league: makeLeague({ active: 17, ir: 1 }) }],
  ['IR is not a spot', 'if (Number(slot) === IR_SLOT) continue;', '', { league: makeLeague({ active: 17, ir: 0 }) }],
  ['players on IR do not fill a spot — and are not counted as open ones', 'if (e.lineupSlotId !== IR_SLOT) active += 1;', 'active += 0;',
    { league: makeLeague({ active: 17, ir: 1 }) }],
  ['the season limit', 'if (counter.acquisitions >= season) return true;', '', { league: withLimit({ acquisitionLimit: 18 }) }],
  ['the matchup limit', 'if (made >= matchup) return true;', '', { league: withLimit({ matchupAcquisitionLimit: 1 }) }],
  ['free agents only', "if (player.status !== 'FREEAGENT') return no('not-free-agent');", '', { player: makePlayer({ status: 'WAIVERS' }) }],
  ['on no team', "if (player.onTeamId !== 0) return no('not-free-agent');", '', { player: makePlayer({ onTeamId: 3 }) }],
  ['game not started', "if (player.lineupLocked !== false) return no('locked');", '', { player: makePlayer({ lineupLocked: true }) }],
  ['the right player was read', "if (id !== request.playerId) return no('read-failed');", '', { player: makePlayer({ id: FA + 1, player: { id: FA + 1 } }) }],
];
for (const [what, from, to, input] of MUTANTS) {
  const real = run(G, input);
  ok(real.ok === false, `${what}: the shipped guard refuses the probe`, JSON.stringify(real));
  ok(SOURCE.split(from).length === 2, `${what}: the rule is written once in the guard`, from);
  let broken = null;
  try { broken = run(load(SOURCE.replace(from, to)), input); } catch (err) { broken = { threw: String(err && err.message) }; }
  ok(JSON.stringify(broken) !== JSON.stringify(real), `${what}: with the rule removed the probe comes out differently`,
    `still ${JSON.stringify(broken)}`);
}

// ---- the source itself ----
{
  ok(!/fetch\(|chrome\./.test(SOURCE.replace(/\/\/.*$/gm, '')), 'the guard has no fetch and no chrome.*: it is pure');
  const code = SOURCE.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  same((code.match(/isLeagueManager/g) || []).length, 1, 'isLeagueManager is written once in the code');
  ok(/isLeagueManager:\s*false,/.test(code), 'and it is the literal false');
  same((code.match(/type: 'ADD'/g) || []).length, 1, 'one ADD item is built, in one place');
  same((code.match(/'DROP'/g) || []).length, 1, 'DROP appears once in the code: the refusal');
  ok(!/WAIVER'|TRADE|bidAmount/.test(code.replace(/TRAN_\w+/g, '')), 'no waiver claim, trade or bid can be built');
}

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
