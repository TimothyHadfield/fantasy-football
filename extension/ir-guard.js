// THE IR GUARD — moving one of his own players into the IR slot, or a healthy
// one out of it. A lineup-type move: nobody is added or dropped ("Yes, lineup
// only", Tim 2026-10-11), with a switch of its own.
//
// Asked for on 2026-11-30 as the manager's answer to Tim's "Think of other
// obvious decisions that might be able to be automated."
//
// Pure: no fetch, no chrome.*. `plan` picks the move off a roster read; `check`
// says whether it may be sent — and the body is the LINEUP GUARD's own
// (extension/lineup-guard.js `check`), one item:
//
//   { ..., "type": "ROSTER", "items": [ { "playerId": 123, "type": "LINEUP",
//     "fromLineupSlotId": 20, "toLineupSlotId": 21 } ] }
//
// SOURCES (read 2026-11-30):
//  [A] cvillarr23/fantasy-browser-worker docs/espn/transactions.md "IR moves"
//      (football, live): that item in a ROSTER envelope, an INJURY_RESERVE
//      player 20 -> 21: "HTTP 200, status: EXECUTED"; 21 -> 20: the same; an
//      ACTIVE player into 21: 409 TRAN_ROSTER_INELIGIBLE_IR_NOT_INJURED.
//  [B] court-vision/backend tests/unit/test_fantasy_writer_client.py
//      (basketball, IR slot 13, a captured answer): the same error type, "is
//      not eligible for the IL/IR slot, player is not injured."
//  [C] krmisystems/fantasy-football-manager docs/ESPN_HTTP_COMPATIBILITY.md
//      (football, from ESPN's page code): "Move into or out of IR | ROSTER ...
//      Same lineup item fields".
//  WHO MAY SIT ON IR: ESPN's help page "Players on Injured Reserve (IR)":
//      "players with either the Out (O) or Injured/Reserve (IR) status may be
//      placed into the IR slot"; suspended players may not. ESPN's own Manage
//      IR list filters on `player.injured` ([A], [C]): true for OUT and
//      INJURY_RESERVE. `eligibleSlots` is no mark: 21 is in every player's.
//  WHEN ONE MUST COME OUT: the same help page — a player who goes "from OUT to
//      no longer having an injury designation" makes the roster INVALID, and
//      "If you have a healthy player in an IR/IL slot, you cannot add any new
//      players"; a player who is only upgraded to Questionable or Doubtful
//      does NOT. So only a player with no designation (ACTIVE) is moved out.
//
// NOT CONFIRMED: a second live football capture of 20 <-> 21; ESPN's answer
// when a healthy player on IR blocks another move; how PUP/NFI players are
// marked (they are not moved unless ESPN says injured and OUT/INJURY_RESERVE).
//
// THE TWO RULES (`plan`), at most one move a run:
//   OUT OF IR  a player in the IR slot whom ESPN marks not injured and ACTIVE
//              goes to the bench — only if a roster spot is open. With none
//              open nothing is moved and they are handed back as `stuck`.
//   INTO IR    with an IR slot empty: a player not in it whom ESPN marks
//              injured, with status INJURY_RESERVE or OUT, whose game has not
//              started. INJURY_RESERVE before OUT, the bench before a starter.

globalThis.IrGuard = (() => {
  'use strict';

  const no = (reason) => ({ ok: false, reason });
  const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
  const IR_SLOT = 21;
  const BENCH_SLOT = 20;
  const IR_STATUS = ['INJURY_RESERVE', 'OUT'];

  const playerOf = (e) => (e && e.playerPoolEntry && e.playerPoolEntry.player) || null;
  /** ESPN marks him for the IR slot: injured, and Out or on IR. */
  const eligible = (p) => Boolean(p) && p.injured === true && IR_STATUS.includes(p.injuryStatus);
  /** ESPN says he has no injury designation at all. */
  const healthy = (p) => Boolean(p) && p.injured === false && p.injuryStatus === 'ACTIVE';

  /** How many more players the IR slots can take; null when unreadable. */
  function irRoom(league, team) {
    const counts = league && league.settings && league.settings.rosterSettings
      && league.settings.rosterSettings.lineupSlotCounts;
    const n = counts && counts[String(IR_SLOT)];
    const entries = team && team.roster && Array.isArray(team.roster.entries) ? team.roster.entries : null;
    if (!isInt(n) || !entries) return null;
    return n - entries.filter((e) => e && e.lineupSlotId === IR_SLOT).length;
  }

  /**
   * The one IR move worth making, if any.
   * @param {Object} o
   * @param {Object} o.league a roster read (mTeam, mRoster, mSettings)
   * @param {number} o.teamId
   * @param {Array<number>} [o.skip] players whose move already failed this week
   * @returns {{ move:{playerId,name,kind,fromSlotId,toSlotId}|null, stuck:Array<{playerId,name}> }}
   */
  function plan({ league, teamId, skip = [] }) {
    const none = { move: null, stuck: [] };
    const team = ((league && league.teams) || []).find((t) => t && t.id === teamId);
    const entries = team && team.roster && Array.isArray(team.roster.entries) ? team.roster.entries : null;
    if (!entries) return none;
    const barred = new Set(skip || []);
    const row = (e, kind, toSlotId) => ({
      playerId: e.playerId, name: (playerOf(e) && playerOf(e).fullName) || '', kind, fromSlotId: e.lineupSlotId, toSlotId,
    });
    const unlocked = (e) => e.playerPoolEntry && e.playerPoolEntry.lineupLocked === false;

    // Out of IR first: a healthy player there blocks his other moves.
    const back = entries.filter((e) => e && e.lineupSlotId === IR_SLOT && healthy(playerOf(e)));
    if (back.length) {
      const spots = globalThis.PickupGuard.freeSpots(league, team);
      if (!(spots > 0)) return { move: null, stuck: back.map((e) => ({ playerId: e.playerId, name: playerOf(e).fullName || '' })) };
      const e = back.find((x) => unlocked(x) && !barred.has(x.playerId));
      return { move: e ? row(e, 'from-ir', BENCH_SLOT) : null, stuck: [] };
    }

    const room = irRoom(league, team);
    if (!(room > 0)) return none;
    const rank = (e) => IR_STATUS.indexOf(playerOf(e).injuryStatus) * 2 + (e.lineupSlotId === BENCH_SLOT ? 0 : 1);
    const into = entries
      .filter((e) => e && e.lineupSlotId !== IR_SLOT && eligible(playerOf(e)) && unlocked(e) && !barred.has(e.playerId))
      .map((e, i) => ({ e, i }))
      .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)[0];
    return { move: into ? row(into.e, 'to-ir', IR_SLOT) : null, stuck: [] };
  }

  const REQUEST_FIELDS = new Set(['type', 'leagueId', 'season', 'week', 'teamId', 'items']);
  const ITEM_FIELDS = new Set(['type', 'playerId', 'toSlotId']);

  /** Exactly one move, to the IR slot or from it to the bench. */
  function parseRequest(msg) {
    if (!msg || typeof msg !== 'object') return no('bad-request');
    for (const key of Object.keys(msg)) if (!REQUEST_FIELDS.has(key)) return no('bad-request');
    if (!Array.isArray(msg.items) || !msg.items.length) return no('bad-request');
    if (msg.items.length > 1) return no('too-many');
    const it = msg.items[0];
    if (!it || typeof it !== 'object') return no('bad-request');
    if (it.type !== 'IR') return no('not-ir');
    for (const key of Object.keys(it)) if (!ITEM_FIELDS.has(key)) return no('bad-request');
    const leagueId = String(msg.leagueId);
    if (!/^\d{1,12}$/.test(leagueId)) return no('bad-request');
    if (!/^\d{4}$/.test(String(msg.season))) return no('bad-request');
    if (!isInt(msg.week) || msg.week < 1 || msg.week > 25) return no('bad-request');
    if (!isInt(msg.teamId) || msg.teamId < 1 || msg.teamId > 9999) return no('bad-request');
    if (!isInt(it.playerId) || it.playerId < 1) return no('bad-request');
    if (it.toSlotId !== IR_SLOT && it.toSlotId !== BENCH_SLOT) return no('bad-slot');
    return {
      ok: true,
      request: { leagueId, season: Number(msg.season), week: msg.week, teamId: msg.teamId, playerId: it.playerId, toSlotId: it.toSlotId },
    };
  }

  /**
   * The move against what ESPN says right now. The body, the week, the owner,
   * the lock and the slot are the lineup guard's own checks.
   */
  function check({ request, league, swid, allowed }) {
    if (allowed !== true) return no('off');
    const me = globalThis.LineupGuard.normalizeSwid(swid);
    if (!me) return no('signed-out');
    if (!league || typeof league !== 'object' || !Array.isArray(league.teams)) return no('read-failed');
    const mine = globalThis.PickupGuard.teamOf(league, request.teamId, me);
    if (!mine) return no('not-your-team');
    const team = mine.team;
    const entries = team.roster && Array.isArray(team.roster.entries) ? team.roster.entries : null;
    if (!entries) return no('read-failed');
    const entry = entries.find((e) => e && e.playerId === request.playerId);
    if (!entry) return no('not-on-roster');
    const player = playerOf(entry);
    if (!player) return no('read-failed');

    if (request.toSlotId === IR_SLOT) {
      if (entry.lineupSlotId === IR_SLOT) return no('same-slot');
      if (!eligible(player)) return no('not-eligible');
      const room = irRoom(league, team);
      if (room === null) return no('read-failed');
      if (room < 1) return no('ir-full');
    } else {
      if (entry.lineupSlotId !== IR_SLOT) return no('not-on-ir');
      if (!healthy(player)) return no('still-hurt');
      const spots = globalThis.PickupGuard.freeSpots(league, team);
      if (spots === null) return no('read-failed');
      if (spots < 1) return no('no-spot');
    }
    return globalThis.LineupGuard.check({
      request: {
        leagueId: request.leagueId, season: request.season, week: request.week, teamId: request.teamId, full: false,
        moves: [{ playerId: request.playerId, fromSlotId: entry.lineupSlotId, toSlotId: request.toSlotId }],
      },
      league,
      swid,
    });
  }

  /** ESPN's answer to the POST. */
  function outcome(status, body) {
    const types = ((body && Array.isArray(body.details)) ? body.details : []).map((d) => (d && d.type) || '');
    if (!(status >= 200 && status < 300) && types.includes('TRAN_ROSTER_INELIGIBLE_IR_NOT_INJURED')) return no('not-eligible');
    return globalThis.LineupGuard.outcome(status, body);
  }

  return { IR_SLOT, BENCH_SLOT, IR_STATUS, eligible, healthy, irRoom, plan, parseRequest, check, outcome };
})();
