// PRACTICE AND HISTORY — what Autopilot WOULD have done, and the log of it.
//
// Tim, 2026-12-01: "build all the improvements you genuenily think should be
// built." The items as he was told them: "Autopilot practice mode (writes down
// each move it would have made, 'bench X, start Y, +3.2', never touches ESPN)"
// and "Autopilot history (what, when, why, points gained or cost)."
// docs/december-wave-plan.md, section A after review.
//
// PRACTICE = a decision the site asks for that the popup does not allow.
//
// WHY THIS IS A FILE OF ITS OWN, and not the real run with a pretend write:
//   - Nothing here can reach ESPN's write host. This file has no fetch and no
//     chrome, names none of the worker's writing functions, and is handed READS
//     only (`run`'s `reads`). A guard's answer is used for its yes or no; the
//     request body it built is thrown away.
//   - It keeps its own state (`state.practice`, autopilot.js `cleanState`). The
//     real run's memory, readings, refusals and histories are never touched: a
//     practice reading can never count as one of the two readings a real drop
//     needs. `run` is handed the practice state and the log, and no other part.
//
// What is judged is his roster AS IT IS: practice changes nothing, so a move it
// would have made is still there to make on the next run. Each is written down
// once, until it changes. The lineup has one row a week, replaced until a
// player in it has kicked off; after the week it is given the points it gained
// or cost (finished scores only).
//
// Plain script, loaded by the worker after autopilot.js. Pure but for the reads
// it is handed. tests/test-autopilot-practice.mjs.

globalThis.Practice = (() => {
  'use strict';

  /** Rows kept. */
  const LOG_MAX = 100;

  const sameCfg = (r, cfg) => String(r.leagueId) === String(cfg.leagueId)
    && Number(r.season) === Number(cfg.season) && Number(r.teamId) === Number(cfg.teamId);
  const idsOf = (list) => list.map((p) => p.id).sort((a, b) => a - b).join(',');

  /** Newest first, the last hundred. */
  function add(log, row) {
    log.unshift(row);
    log.length = Math.min(log.length, LOG_MAX);
  }
  const remove = (log, row) => { const i = log.indexOf(row); if (i >= 0) log.splice(i, 1); };
  const lineupRow = (log, cfg, week, mode) => log.find(
    (r) => r && r.decision === 'lineup' && r.mode === mode && Number(r.week) === Number(week) && sameCfg(r, cfg)
  ) || null;
  const about = (cfg) => ({ leagueId: String(cfg.leagueId), season: cfg.season, teamId: cfg.teamId });

  /** Who goes in and who comes out, with the projection each was judged on. */
  function sides({ moves, players, week, byes }) {
    const L = globalThis.FFLineupCore;
    const byId = new Map((players || []).map((p) => [p.playerId, p]));
    const side = (id) => {
      const p = byId.get(id) || {};
      return { id, name: p.name || '', position: p.position || '', team: p.proTeamId ?? null, proj: L.projOf(p, week, byes) };
    };
    return {
      into: (moves || []).filter((m) => m.fromSlotId === L.BENCH_SLOT && m.toSlotId !== L.BENCH_SLOT).map((m) => side(m.playerId)),
      out: (moves || []).filter((m) => m.toSlotId === L.BENCH_SLOT && m.fromSlotId !== L.BENCH_SLOT).map((m) => side(m.playerId)),
    };
  }

  /**
   * The week's row for lineup changes that really were made: the run's moves
   * folded into what the earlier runs of the week did (a player put in and
   * later taken out again is neither). A refused one is noted, unless something
   * was really set this week.
   */
  function noteRealLineup(log, { cfg, week, now, act, reason = null, moves, players, byes }) {
    const { into, out } = sides({ moves, players, week, byes });
    if (!into.length && !out.length) return;
    const old = lineupRow(log, cfg, week, 'real');
    const base = { at: now, week, ...about(cfg), decision: 'lineup', mode: 'real' };
    if (act !== 'set') {
      if (old && old.ok) return;
      if (old) remove(log, old);
      add(log, { ...base, into, out, ok: false, reason: reason || 'unknown' });
      return;
    }
    // Not only practised any more: this week's practice row is the same news.
    const practised = lineupRow(log, cfg, week, 'practice');
    if (practised && !practised.frozen) remove(log, practised);
    const was = old && old.ok ? old : { into: [], out: [] };
    const without = (a, b) => a.filter((p) => !b.some((x) => x.id === p.id));
    const row = {
      ...base, ok: true,
      into: [...without(was.into, out), ...without(into, was.out)],
      out: [...without(was.out, into), ...without(out, was.into)],
    };
    if (old) remove(log, old);
    if (row.into.length || row.out.length) add(log, row);
  }

  /** The lineup: one row a week, superseded until a player in it has kicked off. */
  function lineup({ log, cfg, league, week, now, plan, swid }) {
    const L = globalThis.FFLineupCore;
    const A = globalThis.Autopilot;
    const players = A.rosterOf(league, cfg.teamId, week);
    const kick = (plan && plan.kick) || {};
    const byes = (plan && plan.byes) || null;
    const isLocked = (p) => p.locked === true || Boolean(kick[p.proTeamId] && kick[p.proTeamId][week] <= now);
    const old = lineupRow(log, cfg, week, 'practice');
    if (old && !old.frozen) {
      const inIt = new Set([...old.into, ...old.out].map((p) => p.id));
      if (players.some((p) => inIt.has(p.playerId) && isLocked(p))) old.frozen = true;
    }
    if (old && old.frozen) return { act: 'none', reason: 'locked' };

    const best = L.bestLineup({ players, slots: A.slotsOf(league), week, byes, isLocked });
    if (!best.moves.length) {
      if (old) remove(log, old);
      return { act: 'none' };
    }
    const parsed = globalThis.LineupGuard.parseRequest({
      type: 'SET_LINEUP', leagueId: String(cfg.leagueId), season: cfg.season, week, teamId: cfg.teamId, full: true,
      moves: best.moves.map((m) => ({ type: 'LINEUP', playerId: m.playerId, fromSlotId: m.fromSlotId, toSlotId: m.toSlotId })),
    });
    const judged = parsed.ok ? globalThis.LineupGuard.check({ request: parsed.request, league, swid }) : parsed;
    const row = {
      at: now, week, ...about(cfg), decision: 'lineup', mode: 'practice',
      ...sides({ moves: best.moves, players, week, byes }), ok: judged.ok === true, frozen: false,
    };
    if (!row.ok) row.reason = judged.reason;
    // The same move with newer numbers keeps the time it was first written down.
    if (old && idsOf(old.into) === idsOf(row.into) && idsOf(old.out) === idsOf(row.out)) row.at = old.at;
    if (old && row.at === old.at) log[log.indexOf(old)] = row;
    else {
      if (old) remove(log, old);
      add(log, row);
    }
    return { act: 'would', ok: row.ok };
  }

  /** Write a would-have move down once, until it changes. */
  function once(p, key, sig, write) {
    if (p.last[key] === sig) return;
    p.last[key] = sig;
    write();
  }

  async function pickup({ p, log, cfg, league, week, now, swid, reads, refused, force }) {
    const G = globalThis.PickupGuard;
    const A = globalThis.Autopilot;
    const none = (reason) => { delete p.last.pickup; return { act: 'none', reason }; };
    const mine = G.teamOf(league, cfg.teamId, swid);
    if (!mine) return none('not-your-team');
    if (!(G.freeSpots(league, mine.team) > 0)) return none('no-spot');
    if (G.limitReached(league, mine.team) !== false) return none('limit');
    if (mine.team.isTransactionLocked !== false) return none('locked-team');
    if (!force && now - p.scanAt >= 0 && now - p.scanAt < A.SCAN_EVERY_MS) return { act: 'skip', reason: 'recent' };
    p.scanAt = now;
    const scan = await reads.scan({ future: p.future, skip: refused });
    if (scan.future) p.future = scan.future;
    if (!scan.found) return { act: 'skip', reason: scan.reason };
    const pick = scan.found.pick;
    if (!pick) return none();
    // The check the real add would have met, on the same two reads.
    const request = G.parseRequest({
      leagueId: cfg.leagueId, season: cfg.season, week, teamId: cfg.teamId, items: [{ type: 'ADD', playerId: pick.playerId }],
    });
    if (!request.ok) return none(request.reason);
    const player = await reads.player(pick.playerId);
    const judged = G.check({ request: request.request, league, player, swid, allowed: true });
    once(p, 'pickup', `${pick.playerId}|${judged.ok ? '' : judged.reason}`, () => {
      const row = {
        at: now, week, ...about(cfg), decision: 'pickup', mode: 'practice', playerId: pick.playerId, name: pick.name,
        position: pick.position, value: pick.value, over: pick.over, ok: judged.ok === true,
      };
      if (!row.ok) row.reason = judged.reason;
      add(log, row);
    });
    return { act: 'would', ok: judged.ok === true };
  }

  function ir({ p, log, cfg, league, week, now, swid, refused }) {
    const G = globalThis.IrGuard;
    const m = G.plan({ league, teamId: cfg.teamId, skip: refused }).move;
    if (!m) { delete p.last.ir; return { act: 'none' }; }
    const request = G.parseRequest({
      leagueId: cfg.leagueId, season: cfg.season, week, teamId: cfg.teamId,
      items: [{ type: 'IR', playerId: m.playerId, toSlotId: m.toSlotId }],
    });
    const judged = request.ok ? G.check({ request: request.request, league, swid, allowed: true }) : request;
    const man = globalThis.Autopilot.rosterOf(league, cfg.teamId, week).find((x) => x.playerId === m.playerId);
    once(p, 'ir', `${m.kind}|${m.playerId}|${judged.ok ? '' : judged.reason}`, () => {
      const row = {
        at: now, week, ...about(cfg), decision: 'ir', mode: 'practice', playerId: m.playerId, name: m.name,
        position: man ? man.position : '', kind: m.kind, ok: judged.ok === true,
      };
      if (!row.ok) row.reason = judged.reason;
      add(log, row);
    });
    return { act: 'would', ok: judged.ok === true };
  }

  /** A reading that takes back "out for the season": the day starts over. */
  const UNPROVEN = new Set(['not-out', 'has-projection', 'may-return']);

  /** The drop: the same two readings a day apart, kept in practice's own times. */
  async function drop({ p, log, cfg, league, week, now, swid, reads, refused }) {
    const G = globalThis.DropGuard;
    const A = globalThis.Autopilot;
    const listed = A.outListed(league, cfg.teamId, week);
    const ids = listed.map((x) => x.playerId);
    p.seen = A.seenKeep(p.seen, ids, now);
    p.looked = A.seenKeep(p.looked, ids, now);
    p.dropped = p.dropped.filter((id) => ids.includes(id));
    const man = A.dropLook({ listed, looked: p.looked, now, every: G.WAIT_MS, skip: refused });
    if (!man) return { act: 'none' };
    const id = man.playerId;
    p.looked[id] = now;
    const unproven = (reason) => {
      if (UNPROVEN.has(reason)) {
        delete p.seen[id];
        p.dropped = p.dropped.filter((x) => x !== id);
      }
      return { act: 'none', reason, playerId: id };
    };
    const proof = await reads.proof(id);
    const team = league.teams.find((t) => t && t.id === cfg.teamId);
    const e = team && team.roster && team.roster.entries.find((x) => x && x.playerId === id);
    if (!proof || !e || !e.playerPoolEntry) return unproven('read-failed');
    const facts = G.facts({ player: e.playerPoolEntry.player, weeks: G.weeksLeft(league), ...proof });
    if (!facts.ok) return unproven(facts.reason);
    if (p.seen[id] === undefined) {
      p.seen[id] = now;
      return { act: 'seen', playerId: id };
    }
    const request = G.parseRequest({
      leagueId: cfg.leagueId, season: cfg.season, week, teamId: cfg.teamId, items: [{ type: 'DROP', playerId: id }],
    });
    const judged = request.ok
      ? G.check({ request: request.request, league, swid, allowed: true, ...proof, firstSeenAt: p.seen[id], now }) : request;
    if (!judged.ok && judged.reason === 'too-soon') return unproven('too-soon');
    if (!p.dropped.includes(id)) {
      p.dropped.push(id);
      const row = { at: now, week, ...about(cfg), decision: 'drop', mode: 'practice', playerId: id, name: man.name, position: man.position, ok: judged.ok === true };
      if (!row.ok) row.reason = judged.reason;
      add(log, row);
    }
    return { act: 'would', ok: judged.ok === true, playerId: id };
  }

  /**
   * ONE PRACTICE RUN over the decisions named in `on`. Changes `p` (the
   * practice state) and `log`, and nothing else.
   *
   * @param {Object} o
   * @param {Object} o.on        `{ lineups, pickups, drops, ir }`
   * @param {Object} o.due       `{ lineups, roster }`: the two spacings
   * @param {{swid, scan, player, proof}} o.reads  reads, each a promise
   * @param {{ir, drops, pickups}} o.refused  ids the real run would skip (copies)
   */
  async function run({ p, log, on, due, force = false, cfg, league, week, now, plan, reads, refused }) {
    const out = {};
    const swid = await reads.swid();
    const part = async (key, fn) => {
      if (!swid) { out[key] = { act: 'skip', reason: 'signed-out' }; return; }
      try { out[key] = await fn({ p, log, cfg, league, week, now, plan, swid, reads, refused: refused[key] || [], force }); }
      catch { out[key] = { act: 'skip', reason: 'error' }; }
    };
    if (due.roster) {
      p.at = now;
      if (on.ir) await part('ir', ir);
      if (on.drops) await part('drops', drop);
      if (on.pickups) await part('pickups', pickup);
    }
    if (on.lineups && due.lineups) {
      p.lineupAt = now;
      await part('lineups', lineup);
    }
    return out;
  }

  /** Forget the drop readings taken in practice. */
  function clearDrops(p) {
    p.seen = {};
    p.looked = {};
    p.dropped = [];
  }

  // ------------------------------------------------------- points, once final

  /** The oldest finished week with a lineup row not yet scored, or null. */
  function weekToScore(log, cfg, week) {
    const due = log.filter((r) => r && r.decision === 'lineup' && r.ok && !('points' in r) && sameCfg(r, cfg) && r.week < week);
    return due.length ? Math.min(...due.map((r) => r.week)) : null;
  }

  /** His players' finished scores for a week off that week's mRoster read: `{ playerId: points }`. */
  function actualsOf(league, teamId, week) {
    const team = ((league && league.teams) || []).find((t) => t && String(t.id) === String(teamId));
    const out = {};
    for (const e of (team && team.roster && team.roster.entries) || []) {
      const p = (e && e.playerPoolEntry && e.playerPoolEntry.player) || {};
      const line = (p.stats || []).find((s) => s && s.statSourceId === 0 && s.statSplitTypeId === 1 && s.scoringPeriodId === Number(week));
      if (line && Number.isFinite(line.appliedTotal)) out[e.playerId] = line.appliedTotal;
    }
    return out;
  }

  /**
   * Points gained (or cost) = what the players who went in scored, less what
   * those who came out scored. null when a score is missing: no figure, never a
   * guess. A player on a known bye scored 0.
   */
  function score(log, { cfg, week, actuals, byes }) {
    for (const r of log) {
      if (!r || r.decision !== 'lineup' || !r.ok || 'points' in r || r.week !== week || !sameCfg(r, cfg)) continue;
      const got = (x) => (Number.isFinite(actuals[x.id]) ? actuals[x.id] : byes && Number(byes[x.team]) === week ? 0 : NaN);
      const total = (list) => list.reduce((a, x) => a + got(x), 0);
      const points = total(r.into) - total(r.out);
      r.points = Number.isFinite(points) ? Math.round(points * 10) / 10 : null;
    }
  }

  /** What the page may see: this league's, season's and team's rows. */
  const viewOf = (log, cfg) => (cfg ? log.filter((r) => r && sameCfg(r, cfg)) : []);

  return { LOG_MAX, run, noteRealLineup, clearDrops, weekToScore, actualsOf, score, viewOf, add };
})();
