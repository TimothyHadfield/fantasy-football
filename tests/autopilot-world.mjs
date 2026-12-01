// The made-up ESPN and the made-up Chrome the autopilot suites run the worker
// in (test-autopilot-worker.mjs, test-autopilot-practice.mjs). Not a suite.
//
// extension/background.js runs AS SHIPPED in a vm context whose only fetch is
// this file's, so no request can reach ESPN.
//
// FF_PRACTICE=1 runs the same scenarios with no permission at all: every
// popup switch reads as absent, and ESPN's write host and chrome.tabs THROW.
// `stats` counts what was tried.

import fs from 'node:fs';
import vm from 'node:vm';
import { repoFile, moduleUrl } from './repo.mjs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
const season = await import(moduleUrl('js/season.js'));
// Frozen Value lines in the site's own shape (the sample league's), as the
// site mirrors them into the extension's storage.
export const BASE = await season.fetchValueBase({ demo: true });

export const src = (rel) => fs.readFileSync(repoFile(rel), 'utf8');
export const BACKGROUND = src('extension/background.js');
export const FX = JSON.parse(src('tests/fixtures/autopilot-1241838-2026-wk12.json'));
/** A `node` run with FF_PRACTICE=1: see the top. */
export const PRACTICE = process.env.FF_PRACTICE === '1';
export const stats = { workers: 0, runs: 0, reads: 0, writeTries: 0, tabTries: 0, rows: 0, realActs: 0 };
const ALLOW_RE = /^allow(Lineup|Pickup|Drop|Ir)$/;
export const clone = (v) => JSON.parse(JSON.stringify(v));

export const EXT_ID = 'abcdefghijklmnopabcdefghijklmnop';
export const SITE = 'https://timothyhadfield.github.io';
export const LIVE = { id: EXT_ID, origin: SITE, url: `${SITE}/fantasy-football/notifications.html`, tab: { id: 7 }, frameId: 0 };
export const LOCAL = { id: EXT_ID, origin: 'http://localhost:8000', url: 'http://localhost:8000/notifications.html', tab: { id: 8 }, frameId: 0 };
export const POPUP = { id: EXT_ID, origin: `chrome-extension://${EXT_ID}`, url: `chrome-extension://${EXT_ID}/popup.html` };
export const FRAME = { ...LIVE, frameId: 3 };
export const WRITE_HOST = 'lm-api-writes.fantasy.espn.com';
export const READ_HOST = 'lm-api-reads.fantasy.espn.com';
export const WRITE_URL = `https://${WRITE_HOST}/apis/v3/games/ffl/seasons/2026/segments/0/leagues/1241838/transactions/`;
export const swidOf = (n) => `{${String(n).padStart(8, '0')}-AAAA-4BBB-8CCC-${String(n).padStart(12, '0')}}`;
export const MIN = 60 * 1000;
export const BIG = 9000001;      // a free agent worth far more than his starters
export const KING = 9000002;     // one worth even more, but ON WAIVERS
export const HENDERSON = 4432710;  // on IR in the real read; projected 0 every week left; ESPN expects them back 21 December
export const LOVE = 4870808;       // on IR in the real read; projected again from week 15
export const BENCH_A = 4685512;    // a healthy bench player in the real read
export const SET = { type: 'AUTOPILOT_SET', leagueId: '1241838', season: 2026, teamId: 4, lineups: true, pickups: true, drops: false, ir: false };
export const NONE_ASKED = { lineups: false, pickups: false, drops: false, ir: false };
export const HOUR = 60 * 60 * 1000;

// Team 4's real kickoff times in week 12, and a clock that starts a day before the first.
export const kickOf = {};
for (const t of FX.pro.settings.proTeams) {
  const times = ((t.proGamesByScoringPeriod || {})['12'] || []).map((g) => g.date);
  if (times.length) kickOf[t.id] = Math.min(...times);
}
export const realTeam = FX.league.teams.find((t) => t.id === 4);
export const KICKOFFS = [...new Set(realTeam.roster.entries.filter((e) => e.lineupSlotId !== 21)
  .map((e) => kickOf[e.playerPoolEntry.player.proTeamId]).filter(Boolean))].sort((a, b) => a - b);
export const T0 = KICKOFFS[0] - 24 * 60 * MIN;

/**
 * A made-up ESPN holding the public league's team 4.
 * @param {Object} o
 * @param {boolean} o.open       one bench player fewer: a roster spot is open
 * @param {boolean} o.benchStar  a bench RB is projected far above the starters
 * @param {boolean} o.keeper     the league keeps players, as the public league really does (2 a team)
 *
 * ESPN's word on each injury (`card`) and the later weeks' projections of the
 * two players on IR (`projWeek`) start as they were really read: neither is
 * out for the season. A test that wants one to be says so itself.
 */
export function makeWorld({ open = true, benchStar = false, keeper = false } = {}) {
  const league = clone(FX.league);
  if (!keeper) league.settings.draftSettings = { keeperCount: 0, keeperCountFuture: 0 };
  const team = league.teams.find((t) => t.id === 4);
  const proj = {};
  const card = {};
  for (const e of FX.card.players) card[e.id] = clone(e.player.injuryDetails);
  const projWeek = {};
  for (const [w, byId] of Object.entries(FX.irProj)) for (const [id, v] of Object.entries(byId)) (projWeek[id] = projWeek[id] || {})[w] = v;
  for (const e of team.roster.entries) {
    e.playerPoolEntry.lineupLocked = false;
    e.playerPoolEntry.rosterLocked = false;
    const line = e.playerPoolEntry.player.stats.find((s) => s.statSourceId === 1 && s.statSplitTypeId === 1 && s.scoringPeriodId === 12);
    proj[e.playerId] = line ? line.appliedTotal : 4;
  }
  if (open) {
    const bench = team.roster.entries.filter((e) => e.lineupSlotId === 20);
    team.roster.entries.splice(team.roster.entries.indexOf(bench[bench.length - 1]), 1);
  }
  if (benchStar) {
    const rb = team.roster.entries.find((e) => e.lineupSlotId === 20 && e.playerPoolEntry.player.defaultPositionId === 2);
    proj[rb.playerId] = 35;
  }
  const wire = clone(FX.wire.players);
  for (const e of wire) {
    const line = e.player.stats.find((s) => s.statSourceId === 1 && s.statSplitTypeId === 1 && s.scoringPeriodId === FX.wireWeek);
    proj[e.player.id] = line ? line.appliedTotal : 0;
  }
  const made = (id, name, status, extra = {}) => ({
    draftAuctionValue: 0, id, keeperValue: 0, keeperValueFuture: 0, lineupLocked: false, onTeamId: 0, rosterLocked: false,
    status, tradeLocked: false, ...extra,
    player: {
      active: true, defaultPositionId: 2, droppable: true, eligibleSlots: [2, 3, 23, 7, 20, 21], firstName: name.split(' ')[0],
      fullName: name, id, injured: false, injuryStatus: 'ACTIVE', lastName: name.split(' ')[1], proTeamId: 6, stats: [], universeId: 2,
    },
  });
  wire.push(made(BIG, 'Big Back', 'FREEAGENT'));
  proj[BIG] = 40;
  wire.push(made(KING, 'Waiver King', 'WAIVERS', { waiverProcessDate: T0 + 3000 * MIN }));
  proj[KING] = 50;
  return { league, team, wire, proj, projWeek, card, week: 12, swid: swidOf(4), writeReply: null, writeThrows: null, readsFail: false };
}

/** Anything: a missing answer that can be read on and on (practice mode's scenarios only). */
const NIL = (() => {
  const wrap = (v) => {
    if (v === undefined || v === null) return nil;
    if (typeof v !== 'object') return v;
    return new Proxy(v, {
      get(t, k) {
        if (k === 'then') return undefined;
        if (k === 'toJSON') return () => t;
        const x = t[k];
        if (typeof x === 'function') return (...a) => wrap(x.apply(t, a));
        return typeof k === 'symbol' ? x : wrap(x);
      },
    });
  };
  const nil = new Proxy(function none() {}, {
    get(t, k) {
      if (k === 'then') return undefined;
      if (k === 'toJSON') return () => null;
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === Symbol.iterator) return [][Symbol.iterator].bind([]);
      return nil;
    },
    apply: () => nil,
  });
  return { of: wrap };
})();

/** The worker, a made-up ESPN and a made-up Chrome around it. */
export function makeWorker(world, { stored = {}, alarms = {} } = {}) {
  const calls = [];
  const clock = { now: T0 };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(clock.now); }
    static now() { return clock.now; }
  }
  stats.workers += 1;
  const local = new Map(Object.entries(stored).filter(([k]) => !(PRACTICE && ALLOW_RE.test(k))));
  const held = new Map(Object.entries(alarms));
  const made = [];          // alarms created, in order
  const hooks = { message: null, alarm: null, installed: null, startup: null, changed: null };

  // One week's projection per read. A week named in projWeek wins; null there means ESPN sent no line.
  const statFor = (id, w) => {
    const own = world.projWeek[id] && w in world.projWeek[id];
    const v = own ? world.projWeek[id][w] : world.proj[id] ?? 0;
    const score = world.scores && world.scores[w] ? world.scores[w][id] : undefined;
    const actual = score === undefined ? [] : [{ appliedTotal: score, proTeamId: 0, scoringPeriodId: w, seasonId: 2026, statSourceId: 0, statSplitTypeId: 1 }];
    return v === null ? actual : [...actual, { appliedTotal: v, proTeamId: 0, scoringPeriodId: w, seasonId: 2026, statSourceId: 1, statSplitTypeId: 1 }];
  };
  const leagueFor = (w, onlyTeam) => ({
    ...world.league,
    scoringPeriodId: w,
    teams: world.league.teams.map((t) => {
      const { roster, ...rest } = t;
      if (!roster || (onlyTeam && t.id !== onlyTeam)) return rest;
      return {
        ...rest,
        roster: {
          entries: roster.entries.map((e) => ({
            ...e, playerPoolEntry: { ...e.playerPoolEntry, player: { ...e.playerPoolEntry.player, stats: statFor(e.playerId, w) } },
          })),
        },
      };
    }),
  });
  const json = (body, status = 200) => ({
    ok: status >= 200 && status < 300, status,
    headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => clone(body),
  });

  const espn = async (url, init = {}) => {
    const u = new URL(url);
    const call = { url, host: u.host, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null,
      views: u.searchParams.getAll('view'), week: u.searchParams.get('scoringPeriodId'), team: u.searchParams.get('rosterForTeamId') };
    calls.push(call);
    // Something changing at ESPN (or in the popup) in the middle of a run.
    if (world.onCall) world.onCall(call, { local });
    if (u.host === WRITE_HOST) {
      if (PRACTICE) { stats.writeTries += 1; throw new Error('PRACTICE reached the write host'); }
      if (world.writeThrows) throw world.writeThrows;
      const reply = world.writeReply ? world.writeReply(call.body) : { status: 200, body: { status: 'EXECUTED' } };
      if (reply.status === 200) {
        for (const it of call.body.items) {
          if (it.type === 'ADD') {
            const i = world.wire.findIndex((e) => e.player.id === it.playerId);
            const [e] = world.wire.splice(i, 1);
            world.team.roster.entries.push({
              acquisitionDate: clock.now, acquisitionType: 'ADD', injuryStatus: 'NORMAL', lineupSlotId: 20,
              pendingTransactionIds: null, playerId: it.playerId, playerPoolEntry: { ...e, status: 'ONTEAM', onTeamId: 4 }, status: 'NORMAL',
            });
          } else if (it.type === 'LINEUP') {
            world.team.roster.entries.find((e) => e.playerId === it.playerId).lineupSlotId = it.toLineupSlotId;
          } else if (it.type === 'DROP') {
            const i = world.team.roster.entries.findIndex((e) => e.playerId === it.playerId);
            if (i >= 0) world.team.roster.entries.splice(i, 1);
          }
        }
      }
      return json(reply.body, reply.status);
    }
    if (u.host !== READ_HOST) throw new Error(`a request left for ${u.host}`);
    if (world.readsFail) return json({}, 500);
    if (call.views.includes('proTeamSchedules_wl')) return json(FX.pro);
    const w = call.week ? Number(call.week) : world.week;
    if (call.views.includes('kona_playercard')) {
      // ESPN's own word on an injury rides on this view alone.
      const ids = (JSON.parse(call.headers['x-fantasy-filter'] || '{}').players || {}).filterIds.value;
      return json({
        players: world.team.roster.entries.filter((e) => ids.includes(e.playerId)).map((e) => ({
          id: e.playerId, onTeamId: 4, status: 'ONTEAM',
          player: {
            id: e.playerId, fullName: e.playerPoolEntry.player.fullName, injuryStatus: e.playerPoolEntry.player.injuryStatus,
            ...(world.card[e.playerId] ? { injuryDetails: world.card[e.playerId] } : {}),
          },
        })),
      });
    }
    if (call.views.includes('kona_player_info')) {
      const filter = JSON.parse(call.headers['x-fantasy-filter'] || '{}').players || {};
      const withStats = (e) => ({ ...e, player: { ...e.player, stats: statFor(e.player.id, w) } });
      if (filter.filterIds) {
        const ids = filter.filterIds.value;
        const rostered = world.team.roster.entries.map((e) => e.playerPoolEntry);
        return json({ players: [...world.wire, ...rostered].filter((e) => ids.includes(e.player.id)).map(withStats) });
      }
      return json({ players: world.wire.map(withStats) });
    }
    return json(leagueFor(w, call.team ? Number(call.team) : null));
  };

  const context = {
    console: { log() {}, warn() {}, error() {}, debug() {} },
    URL, URLSearchParams, AbortSignal, setTimeout, clearTimeout,
    Date: FakeDate,
    importScripts: (...names) => {
      for (const name of names) {
        if (!/^[\w-]+\.js$/.test(name)) throw new Error(`importScripts("${name}") leaves the extension folder`);
        vm.runInContext(src('extension/' + name), context, { filename: name });
      }
    },
    fetch: espn,
    chrome: {
      runtime: {
        id: EXT_ID,
        getManifest: () => ({ version: '0.7.0' }),
        getURL: (p) => `chrome-extension://${EXT_ID}/${p || ''}`,
        onMessage: { addListener: (fn) => { hooks.message = fn; } },
        onInstalled: { addListener: (fn) => { hooks.installed = fn; } },
        onStartup: { addListener: (fn) => { hooks.startup = fn; } },
      },
      storage: {
        local: {
          get: async (keys) => {
            const out = {};
            for (const k of [].concat(keys)) if (local.has(k) && !(PRACTICE && ALLOW_RE.test(k))) out[k] = clone(local.get(k));
            return out;
          },
          set: async (obj) => { for (const [k, v] of Object.entries(obj)) local.set(k, clone(v)); },
          remove: async (keys) => { for (const k of [].concat(keys)) local.delete(k); },
        },
        session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
        onChanged: { addListener: (fn) => { hooks.changed = fn; } },
      },
      tabs: new Proxy({}, { get: () => () => { stats.tabTries += 1; throw new Error('the worker touched a tab'); } }),
      cookies: { get: async ({ name }) => (name === 'SWID' && world.swid ? { value: world.swid } : null) },
      alarms: {
        create: async (name, info) => { held.set(name, clone(info)); made.push(name); },
        clear: async (name) => held.delete(name),
        getAll: async () => [...held.entries()].map(([name, info]) => ({ name, scheduledTime: info.when || 0, periodInMinutes: info.periodInMinutes })),
        onAlarm: { addListener: (fn) => { hooks.alarm = fn; } },
      },
    },
  };
  vm.createContext(context);
  vm.runInContext(BACKGROUND, context, { filename: 'background.js' });

  const send = (msg, sender = LIVE) => new Promise((resolve) => {
    let answered = false;
    const kept = hooks.message(msg, sender, (res) => { answered = true; resolve(res); });
    if (!kept && !answered) resolve(undefined);
  });
  /** Let everything the worker started by itself finish (its stand-ins all answer at once). */
  const idle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  const writes = () => calls.filter((c) => c.host === WRITE_HOST);
  const adds = () => writes().filter((c) => c.body && c.body.type === 'FREEAGENT');
  const items = (c) => (c.body && Array.isArray(c.body.items) ? c.body.items : []);
  const touchesIr = (it) => it.type === 'LINEUP' && (it.fromLineupSlotId === 21 || it.toLineupSlotId === 21);
  const drops = () => writes().filter((c) => items(c).some((it) => it.type === 'DROP'));
  const irs = () => writes().filter((c) => items(c).some(touchesIr));
  // A lineup change: starters and bench only.
  const lineups = () => writes().filter((c) => c.body && c.body.type === 'ROSTER' && items(c).every((it) => it.type === 'LINEUP' && !touchesIr(it)));
  const scans = () => calls.filter((c) => c.views.includes('kona_player_info') && !/filterIds/.test(c.headers['x-fantasy-filter'] || ''));
  const cards = () => calls.filter((c) => c.views.includes('kona_playercard'));
  /** One run asked for by the live site; the result of each decision. */
  const run = async (force = true) => (await send({ type: 'AUTOPILOT_RUN', ...(force ? { force: true } : {}) })).data;
  const w = { send, run, idle, calls, clock, local, held, made, hooks, writes, adds, lineups, drops, irs, scans, cards };
  if (!PRACTICE) return w;
  // The same scenarios, practised: what they go on to read off a result that
  // is not there must not stop them, so answers are handed over soft.
  const soft = (fn) => (...a) => { const r = fn(...a); return r && r.then ? r.then(NIL.of) : NIL.of(r); };
  const note = async (msg, sender) => {
    const res = await send(msg, sender);
    const d = res && res.data;
    if (msg && msg.type === 'AUTOPILOT_RUN' && d) {
      stats.runs += 1;
      if (d.result && (d.result.lineup || d.result.pickup || d.result.drop || d.result.ir)) stats.realActs += 1;
      const kept = local.get('autopilot');
      const real = kept && [kept.pickups, kept.drops, kept.irMoves, Object.keys(kept.seen), Object.keys(kept.looked)].some((l) => l.length);
      if (real) stats.realActs += 1;
    }
    stats.rows += d && Array.isArray(d.log) ? (d.log.every((r) => r.mode === 'practice') ? d.log.length : 1e9) : 0;
    stats.reads += calls.length;
    return res;
  };
  return {
    ...w, send: soft(note), run: soft(async (force = true) => (await note({ type: 'AUTOPILOT_RUN', ...(force ? { force: true } : {}) })).data),
    writes: soft(writes), adds: soft(adds), lineups: soft(lineups), drops: soft(drops), irs: soft(irs),
    local: { ...Object.fromEntries(['has', 'set', 'delete', 'entries'].map((k) => [k, local[k].bind(local)])), get: soft((k) => local.get(k)) },
  };
}

export const MIRROR = { siteMirror: { at: 1, from: 'site', keys: { 'ff.value.1241838-2026': JSON.stringify(BASE) } } };
export const BOTH_ON = { allowLineup: true, allowPickup: true, ...MIRROR };
export const ALL_ON = { allowLineup: true, allowPickup: true, allowDrop: true, allowIr: true, ...MIRROR };
export const kickAlarms = (w) => [...w.held.keys()].filter((n) => n.startsWith('ff-kick-')).sort();
export const wantKick = KICKOFFS.flatMap((t) => [`ff-kick-${t}-10`, `ff-kick-${t}-2`]).sort();
