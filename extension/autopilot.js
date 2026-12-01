// AUTOPILOT — when the worker runs, how it reads ESPN, and which free agent is
// "massive". Everything here is pure; background.js does the reading, the
// alarms and the writes, and hands this file what it read.
//
// Tim, 2026-11-30: "could you make it so that you can turn on a setting that
// automatically makes obvious decisions on the cite for you? If a massive
// player on the waivers pops up and you have a free spot open, automatically
// pick him up. Automatically make you lineups so that they're optimal for
// highest proj (and check right before each game starts)."
//
// WHEN ("right before each game starts"): 10 minutes and again 2 minutes before
// every kickoff time this week at which a player on his roster (not IR) plays
// (`kickoffTimes`, `alarmPlan`), plus one slow repeat every 30 minutes that
// looks for a pickup and makes the kickoff alarms again.
//
// WHO IS MASSIVE (`pickCandidate`), in one sentence: a free agent is picked up
// when their Value is higher than the Value of at least one player in his best
// starting lineup this week who plays a slot that free agent could fill; when
// several qualify, the one with the highest Value.
//   - Value is the site's one number (extension/value-core.js `playerValue`),
//     off the lines the site froze and already mirrors into the extension.
//   - The best starting lineup is the one lineup solver's answer
//     (extension/lineup-core.js `optimalLineup`) over his players not on IR.
//   - A player ON WAIVERS who would qualify is never claimed: they are handed
//     back as `waiting`, for a line that says so.
//
// TWO MORE DECISIONS (Tim, later the same day: "If a player is out for the
// season, no-doubt, automatically drop them. Think of other obvious decisions
// that might be able to be automated."): the drop (extension/drop-guard.js has
// the whole rule) and IR moves (extension/ir-guard.js). Here: who is looked
// into for a drop (`outListed`, `dropLook`), the times kept per player
// (`seenKeep`), and the panel's lines for all of it (`actionNotes`).
// Each run goes IR moves -> drop -> pickup -> lineup, one write at a time.
//
// Loaded by the worker with importScripts after lineup-core.js, value-core.js
// and pickup-guard.js; the Notifications page imports this very file for the
// lines it draws (`pickupNotes`). tests/test-autopilot.mjs.

globalThis.Autopilot = (() => {
  'use strict';

  /** Minutes before a kickoff at which the lineup is checked. */
  const LEAD_MINUTES = [10, 2];
  /** The slow repeat. */
  const TICK_MINUTES = 30;
  const TICK_NAME = 'ff-tick';
  const KICK_PREFIX = 'ff-kick-';
  /** The Value scan (a read per week left) runs at most this often. */
  const SCAN_EVERY_MS = 30 * 60 * 1000;
  /** Kickoff times and future weeks' projections are read again after this long. */
  const PLAN_MAX_AGE_MS = 6 * 60 * 60 * 1000;
  const MAX_ALARMS = 60;
  /** Pickups remembered. */
  const HISTORY_MAX = 20;
  /** Rows of the log (practice.js) remembered. */
  const LOG_MAX = 100;
  /** Free agents read per week, most owned first: the Players page's own number. */
  const WIRE_LIMIT = 150;
  const IR_SLOT = 21;
  const BENCH_SLOT = 20;

  const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
  const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  // ------------------------------------------------------------ ESPN -> rows

  /** ESPN's projection for him in one week (stat source 1, split 1), or null. js/espn.js `parsePlayerWeek`'s rule. */
  function projAt(stats, week) {
    const line = (Array.isArray(stats) ? stats : []).find(
      (s) => s && s.statSourceId === 1 && s.statSplitTypeId === 1 && s.scoringPeriodId === Number(week)
    );
    return finite(line && line.appliedTotal);
  }

  /**
   * His squad for one week off a league read (mRoster): the rows the lineup
   * solver takes. `projected` is ESPN's number as sent (the bye rule is the
   * solver's, with `byes`); `locked` is ESPN's own flag, anything but a plain
   * false counting as locked — the lineup guard's rule.
   */
  function rosterOf(league, teamId, week) {
    const team = ((league && league.teams) || []).find((t) => t && String(t.id) === String(teamId));
    const entries = team && team.roster && Array.isArray(team.roster.entries) ? team.roster.entries : [];
    const POS = globalThis.FFLineupCore.POSITIONS;
    return entries.filter((e) => e && e.playerPoolEntry).map((e) => {
      const pool = e.playerPoolEntry || {};
      const p = pool.player || {};
      const played = (Array.isArray(p.stats) ? p.stats : []).find(
        (s) => s && s.statSourceId === 0 && s.statSplitTypeId === 1 && s.scoringPeriodId === Number(week)
      );
      return {
        playerId: e.playerId ?? p.id ?? null,
        name: p.fullName || '',
        position: POS[p.defaultPositionId] || 'UNK',
        lineupSlotId: e.lineupSlotId,
        proTeamId: played && played.proTeamId > 0 ? played.proTeamId : (p.proTeamId ?? null),
        projected: projAt(p.stats, week),
        locked: pool.lineupLocked !== false,
        injuryStatus: typeof p.injuryStatus === 'string' ? p.injuryStatus : null,
      };
    });
  }

  /**
   * His players ESPN lists on injured reserve AND projects 0 this week: the
   * only ones a drop is ever looked into for.
   */
  function outListed(league, teamId, week) {
    return rosterOf(league, teamId, week)
      .filter((p) => p.injuryStatus === 'INJURY_RESERVE' && p.projected === 0 && isInt(p.playerId));
  }

  /**
   * The times kept per player (`{ playerId: ms }`: the first reading on which
   * they looked out for the season, the last time they were looked into), kept
   * only for players still listed: the moment a reading no longer lists one,
   * theirs is forgotten and the day starts over.
   */
  function seenKeep(seen, ids, now) {
    const out = {};
    for (const id of ids || []) {
      const was = seen ? Number(seen[id]) : NaN;
      if (Number.isFinite(was) && was > 0 && was <= now) out[id] = was;
    }
    return out;
  }

  /**
   * Who is looked into for a drop on this run: one listed player not looked
   * into within `every` ms, the one looked into longest ago (never, first).
   * @returns {Object|null} a `rosterOf` row
   */
  function dropLook({ listed, looked, now, every, skip = [] }) {
    const barred = new Set(skip || []);
    const at = (p) => (looked && Number.isFinite(looked[p.playerId]) ? looked[p.playerId] : 0);
    const due = (listed || []).filter((p) => p && !barred.has(p.playerId) && !(now - at(p) >= 0 && now - at(p) < every));
    return due.map((p, i) => ({ p, i })).sort((a, b) => at(a.p) - at(b.p) || a.i - b.i).map((x) => x.p)[0] || null;
  }

  /** The league's starting slots as a flat list (bench and IR left out), ids ascending. */
  function slotsOf(league) {
    const counts = league && league.settings && league.settings.rosterSettings
      && league.settings.rosterSettings.lineupSlotCounts;
    const out = [];
    if (!counts || typeof counts !== 'object') return out;
    const ELIG = globalThis.FFLineupCore.SLOT_ELIGIBILITY;
    for (const id of Object.keys(counts).map(Number).sort((a, b) => a - b)) {
      if (id === BENCH_SLOT || id === IR_SLOT || !ELIG[id]) continue;
      const n = counts[String(id)];
      for (let i = 0; isInt(n) && i < n; i += 1) out.push(id);
    }
    return out;
  }

  /** One week of the wire (kona_player_info) as rows. js/espn.js `parseFreeAgent`'s rules. */
  function wireOf(data, week) {
    const POS = globalThis.FFLineupCore.POSITIONS;
    return ((data && data.players) || []).filter((e) => e && e.player).map((e) => {
      const p = e.player;
      return {
        playerId: p.id,
        name: p.fullName || '',
        position: POS[p.defaultPositionId] || 'UNK',
        proTeamId: p.proTeamId ?? null,
        projected: projAt(p.stats, week),
        status: e.status === 'WAIVERS' || e.status === 'FREEAGENT' ? e.status : null,
        waiverClears: e.status === 'WAIVERS' && Number.isFinite(e.waiverProcessDate) && e.waiverProcessDate > 0
          ? e.waiverProcessDate : null,
        onTeamId: e.onTeamId,
        locked: e.lineupLocked !== false,
      };
    });
  }

  /**
   * `proTeamSchedules_wl` -> every NFL team's kickoff by week and its bye week:
   * `{ kick: { [proTeamId]: { [week]: epochMs } }, byes: { [proTeamId]: week } }`.
   * js/espn.js `parseProKickoffs`' rule (the earliest game of the week).
   */
  function parsePro(data) {
    const kick = {};
    const byes = {};
    for (const t of (data && data.settings && data.settings.proTeams) || []) {
      if (!t || !t.id) continue;
      if (isInt(t.byeWeek) && t.byeWeek > 0) byes[t.id] = t.byeWeek;
      const byWeek = {};
      for (const [week, games] of Object.entries(t.proGamesByScoringPeriod || {})) {
        const times = (Array.isArray(games) ? games : [])
          .map((g) => Number(g && g.date))
          .filter((ms) => Number.isFinite(ms) && ms > 0);
        if (times.length) byWeek[week] = Math.min(...times);
      }
      if (Object.keys(byWeek).length) kick[t.id] = byWeek;
    }
    return { kick, byes };
  }

  /** The weeks left: ESPN's current scoring period through its last one. [] when unreadable. */
  function weeksLeft(league) {
    const cur = league && league.scoringPeriodId;
    const fin = league && league.status && league.status.finalScoringPeriod;
    if (!isInt(cur) || !isInt(fin) || cur < 1 || fin > 25 || cur > fin) return [];
    const out = [];
    for (let w = cur; w <= fin; w += 1) out.push(w);
    return out;
  }

  // ----------------------------------------------------------------- alarms

  /**
   * The kickoff times this week at which one of his players plays: distinct,
   * ascending, epoch ms. A player on IR is not waited for.
   */
  function kickoffTimes({ players, kick, week }) {
    const seen = new Set();
    for (const p of players || []) {
      if (!p || p.lineupSlotId === IR_SLOT) continue;
      const at = kick && kick[p.proTeamId] && kick[p.proTeamId][week];
      if (Number.isFinite(at) && at > 0) seen.add(at);
    }
    return [...seen].sort((a, b) => a - b);
  }

  /**
   * The alarms to hold: for every kickoff, one 10 minutes and one 2 minutes
   * before it — only those still ahead of `now`.
   * @returns {Array<{name:string, when:number}>} soonest first
   */
  function alarmPlan({ kickoffs, now }) {
    const out = [];
    for (const at of [...new Set(kickoffs || [])]) {
      if (!Number.isFinite(at)) continue;
      for (const lead of LEAD_MINUTES) {
        const when = at - lead * 60 * 1000;
        if (when > now) out.push({ name: `${KICK_PREFIX}${at}-${lead}`, when });
      }
    }
    return out.sort((a, b) => a.when - b.when).slice(0, MAX_ALARMS);
  }

  const isKickAlarm = (name) => typeof name === 'string' && name.startsWith(KICK_PREFIX);
  const isOurAlarm = (name) => name === TICK_NAME || isKickAlarm(name);

  // --------------------------------------------------------- the massive rule

  const byeOf = (byes, proTeamId) => {
    const b = byes && proTeamId !== null && proTeamId !== undefined ? Number(byes[proTeamId]) : NaN;
    return Number.isFinite(b) ? b : null;
  };

  /**
   * The free agent worth picking up, if any. See the top for the rule.
   *
   * @param {Object} o
   * @param {Object} o.base        the frozen Value lines (js/value.js `buildBase`)
   * @param {number[]} o.weeks     the weeks left
   * @param {number} o.week        the current week
   * @param {Object} o.byes        `{ proTeamId: byeWeek }`
   * @param {number[]} o.slots     the league's starting slots
   * @param {Array} o.roster       his squad this week (`rosterOf` rows)
   * @param {Object} o.rosterWeeks `{ playerId: { week: projection } }` over `weeks`
   * @param {Array} o.wire         the wire: `wireOf` rows of the current week,
   *   each with `byWeek: { week: projection }` over `weeks`
   * @param {Array<number>} [o.skip] player ids not to pick (an add of theirs failed this week)
   * @returns {{ pick:Object|null, waiting:Array, starters:Array, why?:string }}
   */
  function pickCandidate({ base, weeks, week, byes = null, slots, roster, rosterWeeks, wire, skip = [] }) {
    const V = globalThis.FFValueCore;
    const L = globalThis.FFLineupCore;
    const none = (why) => ({ pick: null, waiting: [], starters: [], why });
    if (!V.isBase(base) || !Object.keys(base.lines).length) return none('no-lines');
    if (!Array.isArray(weeks) || !weeks.length) return none('no-weeks');

    const active = (roster || []).filter((p) => p && p.lineupSlotId !== IR_SLOT);
    const mine = new Set((roster || []).map((p) => p && p.playerId));
    const solved = L.optimalLineup(
      active.map((p) => ({ position: p.position, projected: L.projOf(p, week, byes), p })), slots || []
    );
    const starters = solved.starters.map((s) => ({
      playerId: s.p.playerId,
      name: s.p.name,
      position: s.p.position,
      slotId: s.slotId,
      value: V.playerValue(base, s.p.position, (rosterWeeks && rosterWeeks[s.p.playerId]) || {}, weeks,
        byeOf(byes, s.p.proTeamId)),
    }));
    if (!starters.length) return none('no-starters');

    const barred = new Set(skip || []);
    const found = [];
    for (const m of wire || []) {
      if (!m || m.playerId === null || m.playerId === undefined || mine.has(m.playerId)) continue;
      const value = V.playerValue(base, m.position, m.byWeek || {}, weeks, byeOf(byes, m.proTeamId));
      if (value === null) continue;
      // The starters this player could stand in for, and is worth more than.
      const beaten = starters.filter((s) => s.value !== null
        && (L.SLOT_ELIGIBILITY[s.slotId] || []).includes(m.position) && value > s.value);
      if (!beaten.length) continue;
      const over = beaten.reduce((a, b) => (b.value < a.value ? b : a));
      found.push({
        playerId: m.playerId, name: m.name, position: m.position, value,
        over: { name: over.name, value: over.value },
        status: m.status, until: m.waiverClears ?? null, locked: m.locked === true, onTeamId: m.onTeamId,
      });
    }
    // Highest Value first; the wire's own order (most owned) settles a tie.
    const ranked = found.map((f, i) => ({ f, i })).sort((a, b) => b.f.value - a.f.value || a.i - b.i).map((x) => x.f);
    const pick = ranked.find((f) => f.status === 'FREEAGENT' && f.onTeamId === 0 && !f.locked && !barred.has(f.playerId)) || null;
    const waiting = ranked.filter((f) => f.status === 'WAIVERS').slice(0, 3)
      .map((f) => ({ playerId: f.playerId, name: f.name, position: f.position, value: f.value, until: f.until }));
    return { pick, waiting, starters };
  }

  // ----------------------------------------------------- what the site sends

  const DECISIONS = ['lineups', 'pickups', 'drops', 'ir'];
  const SET_FIELDS = new Set(['type', 'leagueId', 'season', 'teamId', ...DECISIONS, 'memory']);

  /**
   * AUTOPILOT_SET, checked: which league and team, and which decisions the site
   * asks for. The site only ASKS — the popup's own switches allow.
   */
  function parseSet(msg) {
    const no = { ok: false, reason: 'bad-request' };
    if (!msg || typeof msg !== 'object') return no;
    for (const key of Object.keys(msg)) if (!SET_FIELDS.has(key)) return no;
    const leagueId = String(msg.leagueId);
    if (!/^\d{1,12}$/.test(leagueId)) return no;
    if (!/^\d{4}$/.test(String(msg.season))) return no;
    if (!isInt(msg.teamId) || msg.teamId < 1 || msg.teamId > 9999) return no;
    for (const d of DECISIONS) if (typeof msg[d] !== 'boolean') return no;
    const m = msg.memory;
    const memory = m && typeof m === 'object' && m.v === 1 && isInt(m.week) && String(m.team) === String(msg.teamId)
      && m.lineup && typeof m.lineup === 'object' ? m : null;
    return {
      ok: true,
      cfg: { leagueId, season: Number(msg.season), teamId: msg.teamId },
      ask: { lineups: msg.lineups, pickups: msg.pickups, drops: msg.drops, ir: msg.ir },
      memory,
    };
  }

  /** The lineup memory to go on with: the page's copy only when it is the newer one. */
  function newerMemory(mine, theirs) {
    if (!theirs) return mine || null;
    if (!mine || mine.v !== 1) return theirs;
    if (Number(theirs.week) !== Number(mine.week)) return Number(theirs.week) > Number(mine.week) ? theirs : mine;
    return (Number(theirs.checkedAt) || 0) > (Number(mine.checkedAt) || 0) ? theirs : mine;
  }

  const sameCfg = (a, b) => Boolean(a && b && String(a.leagueId) === String(b.leagueId)
    && Number(a.season) === Number(b.season) && Number(a.teamId) === Number(b.teamId));

  /** Practice's own kept state (practice.js): nothing the real run reads or writes. */
  function cleanPractice(s) {
    const o = s && typeof s === 'object' ? s : {};
    const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    return {
      seen: obj(o.seen), looked: obj(o.looked), dropped: Array.isArray(o.dropped) ? o.dropped : [], last: obj(o.last),
      future: o.future && typeof o.future === 'object' ? o.future : null,
      scanAt: Number(o.scanAt) || 0, at: Number(o.at) || 0, lineupAt: Number(o.lineupAt) || 0,
    };
  }

  /** What is kept in chrome.storage.local, made whole (a first run, or an older shape). */
  function cleanState(s) {
    const o = s && typeof s === 'object' && s.v === 1 ? s : {};
    return {
      v: 1,
      cfg: o.cfg && typeof o.cfg === 'object' ? o.cfg : null,
      ask: Object.fromEntries(DECISIONS.map((d) => [d, Boolean(o.ask && o.ask[d] === true)])),
      memory: o.memory && typeof o.memory === 'object' ? o.memory : null,
      plan: o.plan && typeof o.plan === 'object' ? o.plan : null,
      future: o.future && typeof o.future === 'object' ? o.future : null,
      pickups: Array.isArray(o.pickups) ? o.pickups.slice(0, HISTORY_MAX) : [],
      waiting: Array.isArray(o.waiting) ? o.waiting : [],
      refused: o.refused && typeof o.refused === 'object' ? o.refused : null,
      pickAt: Number(o.pickAt) || 0,
      scanAt: Number(o.scanAt) || 0,
      // Drops: per player the first reading that proved it and the last look;
      // the history; who is never tried again; when the last drop was sent.
      seen: o.seen && typeof o.seen === 'object' ? o.seen : {},
      looked: o.looked && typeof o.looked === 'object' ? o.looked : {},
      drops: Array.isArray(o.drops) ? o.drops.slice(0, HISTORY_MAX) : [],
      looksOut: Array.isArray(o.looksOut) ? o.looksOut : [],
      noDrop: Array.isArray(o.noDrop) ? o.noDrop : [],
      dropAt: Number(o.dropAt) || 0,
      // IR moves: the history, who is stuck, whose move failed this week.
      irMoves: Array.isArray(o.irMoves) ? o.irMoves.slice(0, HISTORY_MAX) : [],
      stuck: Array.isArray(o.stuck) ? o.stuck : [],
      irRefused: o.irRefused && typeof o.irRefused === 'object' ? o.irRefused : null,
      // Practice (0.7.0): its own readings, and the log of every move (practice.js).
      practice: cleanPractice(o.practice),
      log: Array.isArray(o.log) ? o.log.filter((r) => r && typeof r === 'object').slice(0, LOG_MAX) : [],
    };
  }

  /** Newest first, the last 20. */
  function historyAdd(list, entry) {
    return [entry, ...(Array.isArray(list) ? list : [])].slice(0, HISTORY_MAX);
  }

  // ------------------------------------------------------- the panel's lines

  /** Short words for a pickup that did not go through. */
  const FAILED = {
    off: 'the extension switch is off',
    'signed-out': 'signed out of ESPN',
    'no-spot': 'no open roster spot',
    limit: 'the add limit is reached',
    'not-free-agent': 'no longer a free agent',
    locked: 'their game had started',
    'locked-team': 'ESPN has your team locked',
    stale: 'ESPN moved on',
    timeout: 'ESPN did not answer; check your roster',
    network: 'ESPN did not answer; check your roster',
  };

  const valueText = (v) => (Number.isFinite(v) ? `Value ${v.toFixed(1)}` : '');

  /**
   * The pickup lines for Notifications' "This week": what was picked up this
   * week (newest first), what could not be, and who is waiting on waivers.
   *
   * @param {{pickups?:Array, waiting?:Array}|null} view what the worker handed the page
   * @param {Object} o
   * @param {number} o.week
   * @param {string|null} o.href     ESPN's page for his team
   * @param {(ms:number)=>string} o.when  a time as words
   * @returns {Array<{id, kind, level, title, detail, action}>}
   */
  function pickupNotes(view, { week, href = null, when = (ms) => new Date(ms).toISOString() } = {}) {
    const action = href ? { label: 'Open ESPN', href } : null;
    const out = [];
    const row = (id, title, detail) => out.push({ id, kind: 'auto-pickup', level: 'now', title, detail, action });
    const join = (...parts) => parts.filter(Boolean).join(' · ');
    for (const h of (view && Array.isArray(view.pickups) ? view.pickups : [])) {
      if (!h || Number(h.week) !== Number(week)) continue;
      const who = `${h.name || 'a player'} (${h.position || '?'})`;
      if (h.ok) row(`auto-pickup-${h.playerId}-${h.at}`, `Picked up ${who}`, join(valueText(h.value), when(h.at)));
      else row(`auto-pickup-${h.playerId}-${h.at}`, `Could not pick up ${who}`, FAILED[h.reason] || '');
    }
    for (const w of (view && Array.isArray(view.waiting) ? view.waiting : [])) {
      if (!w) continue;
      // The time goes in the detail: a title is one line and is cut short on a laptop.
      const until = Number.isFinite(w.until) ? `Until ${when(w.until)}` : '';
      row(`auto-wait-${w.playerId}`, `${w.name || 'A player'} (${w.position || '?'}) is on waivers`,
        join(until, until ? 'claim on ESPN' : 'Claim on ESPN', valueText(w.value)));
    }
    return out;
  }

  /** Short words for a drop or an IR move that did not go through. */
  const NOT_DONE = {
    ...FAILED,
    'keeper-league': 'keeper league',
    undroppable: 'ESPN does not allow it',
    'not-on-roster': 'no longer on your roster',
    'not-out': 'no longer on injured reserve',
    'has-projection': 'ESPN projects them again',
    'may-return': 'ESPN no longer says out for the season',
    'not-eligible': 'ESPN says not IR-eligible',
    'ir-full': 'no IR slot open',
    'still-hurt': 'still listed as hurt',
    'not-executed': 'ESPN did not carry it out',
  };
  /** The reason as words; an answer from ESPN nobody has a word for is named by its number. */
  const whyNot = (reason) => NOT_DONE[reason] || (/^espn-\d{3}$/.test(reason || '') ? `ESPN refused (${reason.slice(5)})` : '');

  /**
   * EVERY line autopilot adds to Notifications' "This week": the pickups
   * (`pickupNotes`), then drops, IR moves, and the players it will not
   * touch by itself.
   * @param {Object|null} view what the worker handed the page
   * @param {{week:number, href?:string|null, when?:Function}} o as for `pickupNotes`
   */
  function actionNotes(view, o = {}) {
    const { week, href = null, when = (ms) => new Date(ms).toISOString() } = o;
    const action = href ? { label: 'Open ESPN', href } : null;
    const out = pickupNotes(view, o);
    const list = (k) => (view && Array.isArray(view[k]) ? view[k] : []).filter(Boolean);
    const who = (h) => `${h.name || 'a player'}${h.position ? ` (${h.position})` : ''}`;
    const row = (id, kind, title, detail) => out.push({ id, kind, level: 'now', title, detail, action });
    for (const h of list('drops')) {
      if (Number(h.week) !== Number(week)) continue;
      if (h.ok) {
        row(`auto-drop-${h.playerId}-${h.at}`, 'auto-drop', `Dropped ${who(h)}`,
          `On IR, projected 0 every week left, out for the season · ${when(h.at)}`);
      } else {
        row(`auto-drop-${h.playerId}-${h.at}`, 'auto-drop', `Could not drop ${who(h)}`, whyNot(h.reason));
      }
    }
    for (const h of list('looksOut')) {
      row(`auto-out-${h.playerId}`, 'auto-drop', `${who(h)} looks out for the season`, 'Keeper league: not dropped');
    }
    for (const h of list('irMoves')) {
      if (Number(h.week) !== Number(week)) continue;
      const did = h.kind === 'from-ir' ? 'off IR to the bench' : 'to IR';
      if (h.ok) row(`auto-ir-${h.playerId}-${h.at}`, 'auto-ir', `Moved ${who(h)} ${did}`, when(h.at));
      else row(`auto-ir-${h.playerId}-${h.at}`, 'auto-ir', `Could not move ${who(h)} ${did}`, whyNot(h.reason));
    }
    for (const h of list('stuck')) {
      row(`auto-stuck-${h.playerId}`, 'auto-ir', `${who(h)} is healthy but on IR`, 'No open roster spot: make room on ESPN');
    }
    return out;
  }

  /** Where the page keeps the worker's last answer, per league, season and team. */
  const viewKey = (leagueId, season, teamId) => `ff.autopilot.${leagueId}-${season}-${teamId}`;

  /** Is extension version `have` at least `want`? ("0.6.0" style; anything unreadable is no.) */
  function versionAtLeast(have, want) {
    const parts = (v) => (typeof v === 'string' && /^\d+(\.\d+){0,3}$/.test(v) ? v.split('.').map(Number) : null);
    const a = parts(have);
    const b = parts(want);
    if (!a || !b) return false;
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      const x = a[i] || 0;
      const y = b[i] || 0;
      if (x !== y) return x > y;
    }
    return true;
  }

  return {
    LEAD_MINUTES, TICK_MINUTES, TICK_NAME, KICK_PREFIX, SCAN_EVERY_MS, PLAN_MAX_AGE_MS, HISTORY_MAX, WIRE_LIMIT,
    DECISIONS, projAt, rosterOf, outListed, seenKeep, dropLook, slotsOf, wireOf, parsePro, weeksLeft,
    kickoffTimes, alarmPlan, isKickAlarm, isOurAlarm,
    pickCandidate, parseSet, newerMemory, sameCfg, cleanState, historyAdd,
    pickupNotes, actionNotes, whyNot, viewKey, versionAtLeast,
  };
})();
