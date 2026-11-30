// THE DROP GUARD — the third thing this extension may write to ESPN: dropping
// one player of his own who is out for the season, with no doubt.
//
// Tim, 2026-11-30: "If a player is out for the season, no-doubt, automatically
// drop them."
//
// Pure: no fetch, no chrome.*. background.js makes the reads and hands them
// in; this file answers "may this be sent, and as exactly what?".
// tests/test-drop-guard.mjs.
//
// THE REQUEST (one POST to .../leagues/{id}/transactions/):
//
//   { "isLeagueManager": false, "teamId": 4, "type": "ROSTER",
//     "memberId": "{HIS-SWID}", "scoringPeriodId": 12, "executionType": "EXECUTE",
//     "items": [ { "playerId": 123, "type": "DROP", "fromTeamId": 4 } ] }
//
// A drop with no add is a ROSTER transaction, NOT a FREEAGENT one.
//
// SOURCES (read 2026-11-30):
//  [A] jwulff/fantasy-sports docs/research/06-espn-add-drop-surface.md §0, §3
//      (football, probed live): FREEAGENT with only a DROP is refused, 409
//      TRAN_INVALID_ITEM_TYPE_COUNT "TransactionType FREEAGENT may only contain
//      one item for MoveType: ADD."; ROSTER with only a DROP "passed shape
//      validation" (409 TRAN_PLAYER_NOT_ON_TEAM for a player not on the team).
//      `fromTeamId` is required (409 TRAN_ITEM_FROM_TEAM_ID_MISSING); ESPN fills
//      fromLineupSlotId, toTeamId 0 and toLineupSlotId -1 itself.
//  [B] ValeQRamos/benchboss docs/api/04-writes-transactions.md §3 (basketball,
//      a live log): "A drop with no add is a ROSTER transaction with DROP
//      items, not FREEAGENT" — 129 such, none as FREEAGENT.
//  [C] the same shape in code: krmisystems/fantasy-football-manager
//      docs/ESPN_HTTP_COMPATIBILITY.md ("Drop | ROSTER"), gagandaroach
//      fantasy-yolo write/payloads.py, tedfoley ff.py, ethandbard
//      gamedaybot/espn/writes.py.
//
// NOT CONFIRMED — nobody could try it, and no test here may:
//  - a FOOTBALL drop-only request by a team owner actually executing, and its
//    answer (assumed "status": "EXECUTED", as for lineups and adds);
//  - ESPN's refusal for an undroppable or a locked player (so both are refused
//    HERE, off the read, before anything is sent);
//  - one public repo sends a FREEAGENT drop-only body, but says itself it was
//    never sent live; [A] measured that shape refused.
//
// "NO DOUBT" — every one of these, off reads the worker has just made itself
// (`proven`):
//   1. ESPN's injury status for him is exactly INJURY_RESERVE (ESPN's "IR":
//      not OUT, not SUSPENSION, not DOUBTFUL);
//   2. ESPN projects him exactly 0 in EVERY week the league still plays, its
//      playoff weeks included (a week with no projection at all is not a 0);
//   3. ESPN itself says out for the season: the site's own return-week rule
//      (extension/injury-core.js `returnWeek`, the one behind "back wk N")
//      answers 'season'. A return week, a return date, or no word: not dropped;
//   4. all three were ALSO true on a reading at least 24 hours ago (the worker
//      keeps the time of the first reading on which they held, and forgets it
//      the moment one stops holding): one odd reading never drops anybody.
// AND (`check`): the popup's drop switch is on; it is his own team (his member
// id among its owners); ESPN is on this week; the team is not locked; the
// league keeps no keepers (draftSettings.keeperCount and keeperCountFuture are
// both exactly 0 — anything else, or not sent, counts as a keeper league); he
// is on that roster; his game has not started; ESPN lets him be dropped.
//
// EVERYTHING ELSE IS REFUSED: any ADD, a second item, any other type or field.

globalThis.DropGuard = (() => {
  'use strict';

  const no = (reason) => ({ ok: false, reason });
  const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
  /** A player must have looked out for the season this long before they are dropped. */
  const WAIT_MS = 24 * 60 * 60 * 1000;
  const OUT_STATUS = 'INJURY_RESERVE';

  const REQUEST_FIELDS = new Set(['type', 'leagueId', 'season', 'week', 'teamId', 'items']);
  const ITEM_FIELDS = new Set(['type', 'playerId']);

  /** Exactly one DROP of one player. */
  function parseRequest(msg) {
    if (!msg || typeof msg !== 'object') return no('bad-request');
    if (!Array.isArray(msg.items) || !msg.items.length) return no('bad-request');
    for (const it of msg.items) if (it && typeof it === 'object' && it.type === 'ADD') return no('has-add');
    if (msg.items.length > 1) return no('too-many');
    const it = msg.items[0];
    if (!it || typeof it !== 'object') return no('bad-request');
    if (it.type !== 'DROP') return no('not-drop');
    for (const key of Object.keys(msg)) if (!REQUEST_FIELDS.has(key)) return no('bad-request');
    for (const key of Object.keys(it)) if (!ITEM_FIELDS.has(key)) return no('bad-request');
    const leagueId = String(msg.leagueId);
    if (!/^\d{1,12}$/.test(leagueId)) return no('bad-request');
    if (!/^\d{4}$/.test(String(msg.season))) return no('bad-request');
    if (!isInt(msg.week) || msg.week < 1 || msg.week > 25) return no('bad-request');
    if (!isInt(msg.teamId) || msg.teamId < 1 || msg.teamId > 9999) return no('bad-request');
    if (!isInt(it.playerId) || it.playerId < 1) return no('bad-request');
    return { ok: true, request: { leagueId, season: Number(msg.season), week: msg.week, teamId: msg.teamId, playerId: it.playerId } };
  }

  /** Does this league keep players between seasons? Anything but two plain zeros is yes. */
  function keeperLeague(league) {
    const d = league && league.settings && league.settings.draftSettings;
    return !(d && d.keeperCount === 0 && d.keeperCountFuture === 0);
  }

  /** The weeks the league still plays: ESPN's current week through its last. [] when unreadable. */
  function weeksLeft(league) {
    const cur = league && league.scoringPeriodId;
    const fin = league && league.status && league.status.finalScoringPeriod;
    if (!isInt(cur) || !isInt(fin) || cur < 1 || fin > 25 || cur > fin) return [];
    const out = [];
    for (let w = cur; w <= fin; w += 1) out.push(w);
    return out;
  }

  /**
   * The four "no doubt" facts: `facts` now, and the same a day ago.
   *
   * @param {Object} o
   * @param {Object} o.player      his `player` object off the roster read
   * @param {number[]} o.weeks     the weeks left (`weeksLeft`)
   * @param {Object} o.proj        `{ week: ESPN's projection }` from a read of each week
   * @param {Object|null} o.details `parseInjuryDetails` of a kona_playercard read of him
   * @param {Object|null} o.kick   `{ proTeamId: { week: ms } }`
   * @param {number} o.firstSeenAt when the worker first saw him listed like this
   * @param {number} o.now
   * @returns {{ok:true}|{ok:false, reason}}
   */
  function proven({ player, weeks, proj, details, kick = null, firstSeenAt, now }) {
    const three = facts({ player, weeks, proj, details, kick });
    if (!three.ok) return three;
    if (!Number.isFinite(firstSeenAt) || !Number.isFinite(now) || now - firstSeenAt < WAIT_MS) return no('too-soon');
    return { ok: true };
  }

  /** Facts 1 to 3 on ONE reading (the worker keeps the time of the first reading on which they held). */
  function facts({ player, weeks, proj, details, kick = null }) {
    if (!player || typeof player !== 'object') return no('read-failed');
    if (player.injuryStatus !== OUT_STATUS) return no('not-out');
    if (!Array.isArray(weeks) || !weeks.length || !proj || typeof proj !== 'object') return no('read-failed');
    for (const w of weeks) if (proj[w] !== 0) return no('has-projection');
    if (!details || details.playerId !== player.id) return no('may-return');
    if (globalThis.FFInjuryCore.returnWeek(details, kick, player.proTeamId) !== 'season') return no('may-return');
    return { ok: true };
  }

  /**
   * The request against what ESPN says right now.
   * @returns {{ok:false, reason}|{ok:true, body}} the body is the whole POST
   */
  function check({ request, league, swid, allowed, proj, details, kick, firstSeenAt, now }) {
    if (allowed !== true) return no('off');
    const me = globalThis.LineupGuard.normalizeSwid(swid);
    if (!me) return no('signed-out');
    if (!league || typeof league !== 'object' || !Array.isArray(league.teams)) return no('read-failed');
    const current = league.scoringPeriodId;
    if (!isInt(current)) return no('read-failed');
    if (league.seasonId !== request.season) return no('stale');
    if (request.week !== current) return no('stale');
    const mine = globalThis.PickupGuard.teamOf(league, request.teamId, me);
    if (!mine) return no('not-your-team');
    const team = mine.team;
    if (team.isTransactionLocked !== false) return no('locked-team');
    if (keeperLeague(league)) return no('keeper-league');
    const entries = team.roster && Array.isArray(team.roster.entries) ? team.roster.entries : null;
    if (!entries) return no('read-failed');
    const entry = entries.find((e) => e && e.playerId === request.playerId);
    if (!entry) return no('not-on-roster');
    const pool = entry.playerPoolEntry || {};
    const player = pool.player || null;
    if (!player || player.id !== request.playerId) return no('read-failed');
    if (pool.lineupLocked !== false || pool.rosterLocked !== false) return no('locked');
    if (player.droppable !== true) return no('undroppable');
    const weeks = weeksLeft(league);
    if (!weeks.length) return no('read-failed');
    const facts = proven({ player, weeks, proj, details, kick, firstSeenAt, now });
    if (!facts.ok) return facts;
    return {
      ok: true,
      body: {
        // Never true, and not a parameter.
        isLeagueManager: false,
        teamId: team.id,
        type: 'ROSTER',
        memberId: mine.memberId,
        scoringPeriodId: current,
        executionType: 'EXECUTE',
        items: [{ playerId: request.playerId, type: 'DROP', fromTeamId: team.id }],
      },
    };
  }

  /** ESPN's answer to the POST, as {ok:true} or a short reason. */
  function outcome(status, body) {
    if (status >= 200 && status < 300) {
      if (body && typeof body.status === 'string' && body.status !== 'EXECUTED') return no('not-executed');
      return { ok: true };
    }
    const types = ((body && Array.isArray(body.details)) ? body.details : []).map((d) => (d && d.type) || '');
    if (types.includes('TRAN_PLAYER_NOT_ON_TEAM')) return no('not-on-roster');
    return no(`espn-${status}`);
  }

  return { WAIT_MS, OUT_STATUS, parseRequest, keeperLeague, weeksLeft, facts, proven, check, outcome };
})();
