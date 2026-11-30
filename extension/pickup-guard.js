// THE SECOND WRITE: adding ONE free agent into an OPEN roster spot — every rule
// that decides whether a pickup may be sent, and the exact body ESPN gets.
//
// Tim, 2026-11-30: "could you make it so that you can turn on a setting that
// automatically makes obvious decisions on the cite for you? If a massive
// player on the waivers pops up and you have a free spot open, automatically
// pick him up."
//
// His earlier yes was "Yes, lineup only" (2026-10-11). This message allows ONE
// more kind of write and nothing wider: a free agent, added to HIS OWN team,
// while a roster spot is open. No drop, no waiver claim, no bid, no trade,
// nobody else's team. Which player is worth it is extension/autopilot.js; this
// file only refuses.
//
// Pure, like lineup-guard.js: no chrome.*, no fetch, no storage, so
// tests/test-pickup-guard.mjs runs every line without a browser. background.js
// loads it with importScripts after lineup-guard.js (whose `normalizeSwid` this
// uses, so "his own team" is decided by one piece of code for both writes).
//
// ---------------------------------------------------------------------------
// THE REQUEST
// ---------------------------------------------------------------------------
//
//   POST https://lm-api-writes.fantasy.espn.com/apis/v3/games/ffl/seasons/
//        {season}/segments/0/leagues/{leagueId}/transactions/
//
//   { "isLeagueManager": false,
//     "teamId": 7,
//     "type": "FREEAGENT",
//     "memberId": "{SWID-GUID}",
//     "scoringPeriodId": 13,
//     "executionType": "EXECUTE",
//     "items": [ { "playerId": 4429023, "type": "ADD", "toTeamId": 7 } ] }
//
// SOURCES (GitHub, read 2026-11-30):
//
//   [A] github.com/jwulff/fantasy-sports —
//       docs/research/06-espn-add-drop-surface.md and its capture
//       06-espn-add-drop-surface/p1-freeagent-add-no-drop.json. MEASURED against
//       a real football league on 2026-10-15: this body WITHOUT memberId passed
//       ESPN's shape check and reached its player check (409
//       TRAN_PLAYER_NOT_FREEAGENT — that player was on waivers). Also measured
//       there: toTeamId is required (409 TRAN_ITEM_TO_TEAM_ID_MISSING); a
//       FREEAGENT request "may only contain one item for MoveType: ADD"
//       (TRAN_INVALID_ITEM_TYPE_COUNT); a full roster is 409
//       TRAN_ROSTER_LIMIT_EXCEEDED_ONE; a player on another roster is 409
//       TRAN_PLAYER_NOT_AVAILABLE; any bidAmount in a league with no budget is
//       409 TRAN_ACQUISITION_BUDGET_NOT_SUPPORTED; the roster limit is the sum
//       of lineupSlotCounts less IR; every refusal is a 409 with one typed
//       details[] entry.
//   [B] github.com/moneypro/fantasy_basketball_tools —
//       .agents/skills/espn-add-drop/references/api.md. Basketball; executed
//       for real on 2026-10-21 (200, status EXECUTED): the same envelope, an
//       ADD with a DROP, no memberId.
//   [C] github.com/AbdulsaboorS/fantasybasketballbot — espn_transactions.py.
//       Basketball; "Confirmed body format from browser capture (Feb 2026)":
//       the same envelope, the item { playerId, type: "ADD", toTeamId }.
//   [D] github.com/tedfoley/fantasy-football — ff.py. Football: the same
//       envelope WITH memberId (and bidAmount: 0).
//   [E] github.com/gagandaroach/fantasy-yolo — src/fantasy_yolo/write/
//       payloads.py, "Mirrored from ESPN's own client": the same envelope WITH
//       memberId, the same ADD item; "ESPN deserializes strictly. Any unknown
//       or null key is a 400."
//
// All five agree on the host and path, type FREEAGENT, executionType EXECUTE,
// isLeagueManager false, teamId, the current scoringPeriodId, and one ADD item
// made of playerId and toTeamId.
//
// NOT confirmed — nobody could, and no test here may send a write:
//   - NO SOURCE SHOWS A FOOTBALL FREE-AGENT ADD WITH NO DROP ACTUALLY
//     EXECUTING. [A] reached the player check; [B] and [C] executed in
//     basketball, with a drop. The first real pickup is the first proof.
//   - memberId. [D] and [E] send it; [A], [B] and [C] do not. It is sent, as
//     the lineup request sends it (four sources there): [A] shows the envelope
//     is accepted without it, [D]/[E] with it.
//   - bidAmount is left out. [A] measured it refused where the league has no
//     budget; what a budget league wants for a FREE agent is unmeasured (only
//     [D] sends 0).
//   - A browser extension's Origin on the write host, and rate limits: as for
//     lineups.
//   - The acquisition-limit fields beyond what the public test league shows
//     (acquisitionLimit -1 = none; matchupAcquisitionLimit 0 with teams still
//     adding = none). A season limit of 0 is read here as "no adds allowed".
//
// ---------------------------------------------------------------------------
// WHAT IS REFUSED, AND WHY HERE
// ---------------------------------------------------------------------------
//
// ESPN cannot be relied on to refuse a write to somebody else's team (see the
// top of lineup-guard.js), and it would happily execute an add WITH a drop —
// that is how its own page swaps players. So every one of these is refused
// before anything is sent:
//
//   off              the popup's "Let the site add free agents" is not on
//   bad-request      malformed, an unknown field (a bid, a comment), a bad id
//   has-drop         any DROP item, alone or beside the add
//   too-many         more than one item
//   not-add          an item that is not an ADD (LINEUP, TRADE, …)
//   signed-out       no SWID
//   read-failed      the league or the player read is not what ESPN sends
//   stale            another season, or not ESPN's current week
//   not-your-team    his member id is not among that team's owners
//   locked-team      ESPN marks the team transaction-locked (or sent no flag)
//   no-spot          as many players off IR as the league's roster size
//   limit            the season's or the matchup's acquisition limit is reached
//   not-free-agent   the player's status is not exactly FREEAGENT, or they are
//                    on a team (a player ON WAIVERS is never claimed)
//   locked           their game this week has started
//
// After the POST: not-executed (a 2xx that is not EXECUTED), no-spot,
// not-free-agent (ESPN's own 409s), espn-<status>.

globalThis.PickupGuard = (() => {
  'use strict';

  const IR_SLOT = 21;
  const SEASON_RE = /^\d{4}$/;
  const LEAGUE_ID_RE = /^\d{1,12}$/;

  const REQUEST_FIELDS = new Set(['type', 'leagueId', 'season', 'week', 'teamId', 'items']);
  const ITEM_FIELDS = new Set(['type', 'playerId']);

  const no = (reason) => ({ ok: false, reason });
  const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
  const normalizeSwid = (v) => globalThis.LineupGuard.normalizeSwid(v);

  function playerIdOk(v) {
    if (!isInt(v)) return false;
    // A D/ST is the one negative id ESPN uses: -16001 … -16034.
    if (v <= -16001 && v >= -16034) return true;
    return v > 0 && v <= 1e9;
  }

  /**
   * The shape of what was asked. Nothing here knows about ESPN yet. Strings
   * that look like numbers are refused, not coerced.
   */
  function parseRequest(msg) {
    if (!msg || typeof msg !== 'object') return no('bad-request');
    if (!Array.isArray(msg.items) || msg.items.length < 1) return no('bad-request');
    // A drop is named for what it is BEFORE anything else is looked at, so an
    // add-and-drop, or a drop dressed up with extra fields, is never anything
    // but `has-drop`.
    for (const it of msg.items) if (it && typeof it === 'object' && it.type === 'DROP') return no('has-drop');
    if (msg.items.length > 1) return no('too-many');
    const it = msg.items[0];
    if (!it || typeof it !== 'object') return no('bad-request');
    if (it.type !== 'ADD') return no('not-add');

    for (const key of Object.keys(msg)) if (!REQUEST_FIELDS.has(key)) return no('bad-request');
    for (const key of Object.keys(it)) if (!ITEM_FIELDS.has(key)) return no('bad-request');

    const leagueId = String(msg.leagueId);
    if (!LEAGUE_ID_RE.test(leagueId)) return no('bad-request');
    const seasonText = String(msg.season);
    if (!SEASON_RE.test(seasonText)) return no('bad-request');
    if (!isInt(msg.week) || msg.week < 1 || msg.week > 25) return no('bad-request');
    if (!isInt(msg.teamId) || msg.teamId < 1 || msg.teamId > 9999) return no('bad-request');
    if (!playerIdOk(it.playerId)) return no('bad-request');

    return {
      ok: true,
      request: { leagueId, season: Number(seasonText), week: msg.week, teamId: msg.teamId, playerId: it.playerId },
    };
  }

  /** The league's roster size: every slot it has, IR left out. null when unreadable. */
  function rosterSize(league) {
    const counts = league && league.settings && league.settings.rosterSettings
      && league.settings.rosterSettings.lineupSlotCounts;
    if (!counts || typeof counts !== 'object') return null;
    let size = 0;
    for (const [slot, n] of Object.entries(counts)) {
      if (Number(slot) === IR_SLOT) continue;
      if (!isInt(n) || n < 0) return null;
      size += n;
    }
    return size > 0 ? size : null;
  }

  /**
   * How many roster spots are open on this team: the roster size less the
   * players not on IR. An empty IR slot is not a spot. null when unreadable.
   */
  function freeSpots(league, team) {
    const size = rosterSize(league);
    const entries = team && team.roster && Array.isArray(team.roster.entries) ? team.roster.entries : null;
    if (size === null || !entries) return null;
    let active = 0;
    for (const e of entries) {
      if (!e || !isInt(e.lineupSlotId)) return null;
      if (e.lineupSlotId !== IR_SLOT) active += 1;
    }
    return Math.max(0, size - active);
  }

  /**
   * Is an acquisition limit reached? true / false, or null when the league's
   * own numbers cannot be read (which is treated as "do nothing").
   */
  function limitReached(league, team) {
    const acq = league && league.settings && league.settings.acquisitionSettings;
    if (!acq || typeof acq !== 'object') return null;
    const counter = (team && team.transactionCounter) || null;

    const season = acq.acquisitionLimit;
    if (!isInt(season)) return null;
    if (season >= 0) {
      if (!counter || !isInt(counter.acquisitions)) return null;
      if (counter.acquisitions >= season) return true;
    }

    const matchup = acq.matchupAcquisitionLimit;
    if (matchup !== undefined && matchup !== null) {
      if (!isInt(matchup)) return null;
      if (matchup > 0) {
        const period = league.status && league.status.currentMatchupPeriod;
        if (!isInt(period) || !counter) return null;
        const totals = counter.matchupAcquisitionTotals;
        if (totals !== undefined && (totals === null || typeof totals !== 'object')) return null;
        const made = totals && totals[String(period)] !== undefined ? totals[String(period)] : 0;
        if (!isInt(made)) return null;
        if (made >= matchup) return true;
      }
    }
    return false;
  }

  /** His team in this league read, by member id, with the owner string ESPN wrote. */
  function teamOf(league, teamId, swid) {
    const me = normalizeSwid(swid);
    if (!me || !league || !Array.isArray(league.teams)) return null;
    for (const t of league.teams) {
      if (!t || t.id !== teamId) continue;
      const owner = (Array.isArray(t.owners) ? t.owners : []).find((o) => normalizeSwid(o) === me);
      return owner ? { team: t, memberId: owner } : null;
    }
    return null;
  }

  /**
   * The request against what ESPN says RIGHT NOW.
   *
   * @param request a parseRequest() result's `request`
   * @param league  the league read background.js just made (mTeam, mRoster, mSettings)
   * @param player  that one player's pool entry, read just now (kona_player_info)
   * @param swid    the owner's member id, from his own ESPN cookie
   * @param allowed the popup's pickup switch — refused unless exactly true
   * @returns {ok:false, reason} or {ok:true, body} — the body is the whole POST
   */
  function check({ request, league, player, swid, allowed }) {
    if (allowed !== true) return no('off');
    if (!request || typeof request !== 'object') return no('bad-request');
    if (!normalizeSwid(swid)) return no('signed-out');
    if (!league || typeof league !== 'object' || !Array.isArray(league.teams)) return no('read-failed');

    const current = league.scoringPeriodId;
    if (!isInt(current)) return no('read-failed');
    if (league.seasonId !== request.season) return no('stale');
    if (request.week !== current) return no('stale');

    const mine = teamOf(league, request.teamId, swid);
    if (!mine) return no('not-your-team');
    const { team, memberId } = mine;
    // Anything but a plain `false` counts as locked: if ESPN ever stops sending
    // the flag, this stops, rather than guessing.
    if (team.isTransactionLocked !== false) return no('locked-team');

    const spots = freeSpots(league, team);
    if (spots === null) return no('read-failed');
    if (spots < 1) return no('no-spot');

    const capped = limitReached(league, team);
    if (capped === null) return no('read-failed');
    if (capped) return no('limit');

    // The player, as ESPN has them now.
    if (!player || typeof player !== 'object') return no('read-failed');
    const id = player.player && player.player.id !== undefined ? player.player.id : player.id;
    if (id !== request.playerId) return no('read-failed');
    if (player.status !== 'FREEAGENT') return no('not-free-agent');
    if (player.onTeamId !== 0) return no('not-free-agent');
    if (team.roster.entries.some((e) => e && e.playerId === request.playerId)) return no('not-free-agent');
    if (player.lineupLocked !== false) return no('locked');

    return {
      ok: true,
      body: {
        // Never true, and not a parameter.
        isLeagueManager: false,
        teamId: team.id,
        type: 'FREEAGENT',
        memberId,
        scoringPeriodId: current,
        executionType: 'EXECUTE',
        // One item, built here from two numbers. There is no code path that
        // puts a second item, or any other type, into this list.
        items: [{ playerId: request.playerId, type: 'ADD', toTeamId: team.id }],
      },
    };
  }

  /** ESPN's answer to the POST, as {ok:true} or a short reason. */
  function outcome(status, body) {
    if (status >= 200 && status < 300) {
      if (body && typeof body.status === 'string' && body.status !== 'EXECUTED') return no('not-executed');
      return { ok: true };
    }
    const details = (body && Array.isArray(body.details)) ? body.details : [];
    const types = details.map((d) => (d && d.type) || '');
    if (types.some((t) => t === 'TRAN_PLAYER_NOT_FREEAGENT' || t === 'TRAN_PLAYER_NOT_AVAILABLE')) return no('not-free-agent');
    if (types.some((t) => t.startsWith('TRAN_ROSTER_LIMIT'))) return no('no-spot');
    return no(`espn-${status}`);
  }

  return { IR_SLOT, parseRequest, rosterSize, freeSpots, limitReached, teamOf, check, outcome };
})();
