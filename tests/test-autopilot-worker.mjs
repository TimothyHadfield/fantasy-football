// Autopilot in the worker: the alarms, the two switches each decision needs,
// and what is — and is never — sent to ESPN. Four decisions: lineups, pickups,
// drops ("If a player is out for the season, no-doubt, automatically drop
// them", Tim, later on 2026-11-30) and IR moves.
//
//   node test-autopilot-worker.mjs
//
// Tim, 2026-11-30: "could you make it so that you can turn on a setting that
// automatically makes obvious decisions on the cite for you? If a massive
// player on the waivers pops up and you have a free spot open, automatically
// pick him up. Automatically make you lineups so that they're optimal for
// highest proj (and check right before each game starts)."
//
// extension/background.js runs here AS SHIPPED, in a vm context, the way
// test-extension.mjs runs it: `chrome` is a stand-in (storage, cookies, alarms,
// the wake-up events) and `fetch` is a MADE-UP ESPN held in this file. Nothing
// here can reach the network: the context has no other fetch, so no request
// can ever go to ESPN's write host, and no league but the public test league's
// saved answers (tests/fixtures/autopilot-1241838-2026-wk12.json) is read.
//
// The made-up ESPN answers the way the real one was measured to on 2026-11-30:
// one team's roster for `rosterForTeamId`, one week's projection per read, a
// player's status by `filterIds`, and it changes its roster when a write is
// accepted — so "pick up, then set the lineup" is seen end to end.

import fs from 'node:fs';
import vm from 'node:vm';
import { repoFile, moduleUrl } from './repo.mjs';

let pass = 0;
let fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg,
  `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
const season = await import(moduleUrl('js/season.js'));
// Frozen Value lines in the site's own shape (the sample league's), as the
// site mirrors them into the extension's storage.
const BASE = await season.fetchValueBase({ demo: true });

const src = (rel) => fs.readFileSync(repoFile(rel), 'utf8');
const BACKGROUND = src('extension/background.js');
const FX = JSON.parse(src('tests/fixtures/autopilot-1241838-2026-wk12.json'));
const clone = (v) => JSON.parse(JSON.stringify(v));

const EXT_ID = 'abcdefghijklmnopabcdefghijklmnop';
const SITE = 'https://timothyhadfield.github.io';
const LIVE = { id: EXT_ID, origin: SITE, url: `${SITE}/fantasy-football/notifications.html`, tab: { id: 7 }, frameId: 0 };
const LOCAL = { id: EXT_ID, origin: 'http://localhost:8000', url: 'http://localhost:8000/notifications.html', tab: { id: 8 }, frameId: 0 };
const POPUP = { id: EXT_ID, origin: `chrome-extension://${EXT_ID}`, url: `chrome-extension://${EXT_ID}/popup.html` };
const FRAME = { ...LIVE, frameId: 3 };
const WRITE_HOST = 'lm-api-writes.fantasy.espn.com';
const READ_HOST = 'lm-api-reads.fantasy.espn.com';
const WRITE_URL = `https://${WRITE_HOST}/apis/v3/games/ffl/seasons/2026/segments/0/leagues/1241838/transactions/`;
const swidOf = (n) => `{${String(n).padStart(8, '0')}-AAAA-4BBB-8CCC-${String(n).padStart(12, '0')}}`;
const MIN = 60 * 1000;
const BIG = 9000001;      // a free agent worth far more than his starters
const KING = 9000002;     // one worth even more, but ON WAIVERS
const HENDERSON = 4432710;  // on IR in the real read; projected 0 every week left; ESPN expects them back 21 December
const LOVE = 4870808;       // on IR in the real read; projected again from week 15
const BENCH_A = 4685512;    // a healthy bench player in the real read
const SET = { type: 'AUTOPILOT_SET', leagueId: '1241838', season: 2026, teamId: 4, lineups: true, pickups: true, drops: false, ir: false };
const NONE_ASKED = { lineups: false, pickups: false, drops: false, ir: false };
const HOUR = 60 * 60 * 1000;

// Team 4's real kickoff times in week 12, and a clock that starts a day before the first.
const kickOf = {};
for (const t of FX.pro.settings.proTeams) {
  const times = ((t.proGamesByScoringPeriod || {})['12'] || []).map((g) => g.date);
  if (times.length) kickOf[t.id] = Math.min(...times);
}
const realTeam = FX.league.teams.find((t) => t.id === 4);
const KICKOFFS = [...new Set(realTeam.roster.entries.filter((e) => e.lineupSlotId !== 21)
  .map((e) => kickOf[e.playerPoolEntry.player.proTeamId]).filter(Boolean))].sort((a, b) => a - b);
const T0 = KICKOFFS[0] - 24 * 60 * MIN;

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
function makeWorld({ open = true, benchStar = false, keeper = false } = {}) {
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

/** The worker, a made-up ESPN and a made-up Chrome around it. */
function makeWorker(world, { stored = {}, alarms = {} } = {}) {
  const calls = [];
  const clock = { now: T0 };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(clock.now); }
    static now() { return clock.now; }
  }
  const local = new Map(Object.entries(stored));
  const held = new Map(Object.entries(alarms));
  const made = [];          // alarms created, in order
  const hooks = { message: null, alarm: null, installed: null, startup: null, changed: null };

  // One week's projection per read. A week named in projWeek wins; null there means ESPN sent no line.
  const statFor = (id, w) => {
    const own = world.projWeek[id] && w in world.projWeek[id];
    const v = own ? world.projWeek[id][w] : world.proj[id] ?? 0;
    return v === null ? [] : [{ appliedTotal: v, proTeamId: 0, scoringPeriodId: w, seasonId: 2026, statSourceId: 1, statSplitTypeId: 1 }];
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
        getManifest: () => ({ version: '0.6.0' }),
        getURL: (p) => `chrome-extension://${EXT_ID}/${p || ''}`,
        onMessage: { addListener: (fn) => { hooks.message = fn; } },
        onInstalled: { addListener: (fn) => { hooks.installed = fn; } },
        onStartup: { addListener: (fn) => { hooks.startup = fn; } },
      },
      storage: {
        local: {
          get: async (keys) => {
            const out = {};
            for (const k of [].concat(keys)) if (local.has(k)) out[k] = clone(local.get(k));
            return out;
          },
          set: async (obj) => { for (const [k, v] of Object.entries(obj)) local.set(k, clone(v)); },
          remove: async (keys) => { for (const k of [].concat(keys)) local.delete(k); },
        },
        session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
        onChanged: { addListener: (fn) => { hooks.changed = fn; } },
      },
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
  return { send, run, idle, calls, clock, local, held, made, hooks, writes, adds, lineups, drops, irs, scans, cards };
}

const MIRROR = { siteMirror: { at: 1, from: 'site', keys: { 'ff.value.1241838-2026': JSON.stringify(BASE) } } };
const BOTH_ON = { allowLineup: true, allowPickup: true, ...MIRROR };
const ALL_ON = { allowLineup: true, allowPickup: true, allowDrop: true, allowIr: true, ...MIRROR };
const kickAlarms = (w) => [...w.held.keys()].filter((n) => n.startsWith('ff-kick-')).sort();
const wantKick = KICKOFFS.flatMap((t) => [`ff-kick-${t}-10`, `ff-kick-${t}-2`]).sort();

// ===========================================================================
// 1. A new install: nothing on, nothing set, nothing asked of ESPN
// ===========================================================================
{
  const w = makeWorker(makeWorld());
  await w.idle();
  same(w.calls.length, 0, 'a new worker asks ESPN for nothing');
  same([...w.held.keys()], [], 'and holds no alarms');
  ok(w.hooks.alarm && w.hooks.installed && w.hooks.startup && w.hooks.changed, 'it listens for alarms, install, browser start and its own switches');
  const st = await w.send({ type: 'AUTOPILOT_STATE' });
  same([st.ok, st.data.allow, st.data.ask], [true, NONE_ASKED, NONE_ASKED], 'everything is off until it is turned on: all four decisions');
  same([st.data.drops, st.data.looksOut, st.data.irMoves, st.data.stuck], [[], [], [], []], 'and nothing has been done');
  const run = await w.send({ type: 'AUTOPILOT_RUN', force: true });
  same(run.data.result, { act: 'off' }, 'a run with everything off does nothing');
  same(w.calls.length, 0, 'still nothing asked of ESPN');
}

// ===========================================================================
// 2. Only the live site's own tab may ask
// ===========================================================================
{
  const w = makeWorker(makeWorld(), { stored: BOTH_ON });
  await w.idle();
  for (const [who, sender] of [['localhost:8000 (which may read)', LOCAL], ['the popup', POPUP], ['a frame of the live site', FRAME]]) {
    for (const msg of [SET, { type: 'AUTOPILOT_RUN', force: true }, { type: 'AUTOPILOT_STATE' }]) {
      const res = await w.send(msg, sender);
      same(res, { ok: false, reason: 'origin' }, `${msg.type} from ${who} is refused`);
    }
  }
  ok(!w.local.has('autopilot'), 'nothing was kept from them');
  same(w.calls.length, 0, 'and ESPN was asked for nothing');
  same([...w.held.keys()], [], 'no alarms were made');

  // No message can carry a player to add.
  for (const type of ['ADD_FREE_AGENT', 'PICKUP', 'ADD_PLAYER', 'FREEAGENT', 'AUTOPILOT_ADD']) {
    const res = await w.send({ type, leagueId: '1241838', season: 2026, week: 12, teamId: 4, items: [{ type: 'ADD', playerId: BIG }] });
    ok(res && res.ok === false && /Unknown request/.test(res.error || ''), `there is no "${type}" request`);
  }
  for (const type of ['DROP_PLAYER', 'DROP', 'AUTOPILOT_DROP', 'MOVE_IR', 'IR', 'ROSTER']) {
    const res = await w.send({ type, leagueId: '1241838', season: 2026, week: 12, teamId: 4, items: [{ type: type === 'MOVE_IR' || type === 'IR' ? 'IR' : 'DROP', playerId: HENDERSON, toSlotId: 21 }] });
    ok(res && res.ok === false && /Unknown request/.test(res.error || ''), `there is no "${type}" request`);
  }
  const dropViaLineup = await w.send({ type: 'SET_LINEUP', leagueId: '1241838', season: 2026, week: 12, teamId: 4, moves: [{ type: 'DROP', playerId: HENDERSON, fromSlotId: 21, toSlotId: 20 }] });
  same(dropViaLineup, { ok: false, reason: 'not-lineup' }, 'a DROP dressed as a lineup move is refused');
  same(await w.send({ ...SET, playerId: BIG }), { ok: false, reason: 'bad-request' }, 'AUTOPILOT_SET with a player in it is refused');
  same(await w.send({ ...SET, items: [{ type: 'ADD', playerId: BIG }] }), { ok: false, reason: 'bad-request' }, 'AUTOPILOT_SET with items in it is refused');
  const viaLineup = await w.send({ type: 'SET_LINEUP', leagueId: '1241838', season: 2026, week: 12, teamId: 4, moves: [{ type: 'ADD', playerId: BIG, fromSlotId: 20, toSlotId: 2 }] });
  ok(viaLineup.ok === false, 'an ADD dressed as a lineup move is refused', JSON.stringify(viaLineup));
  same(w.writes().length, 0, 'none of that sent anything to the write host');
}

// ===========================================================================
// 3. Each decision needs BOTH switches: the site's ask and the popup's allow
// ===========================================================================
{
  // a. the site asks for both, the popup allows neither
  const a = makeWorker(makeWorld({ benchStar: true }), { stored: MIRROR });
  const setA = await a.send(SET);
  same([setA.ok, setA.data.ask, setA.data.allow], [true, { lineups: true, pickups: true, drops: false, ir: false }, NONE_ASKED], 'the site may ask; the popup has not allowed');
  same((await a.send({ type: 'AUTOPILOT_RUN', force: true })).data.result, { act: 'off' }, 'asked but not allowed: nothing runs');
  same(a.calls.length, 0, 'not even a read');
  same([...a.held.keys()], [], 'and no alarms');

  // b. the popup allows both, the site asks for neither
  const b = makeWorker(makeWorld({ benchStar: true }), { stored: BOTH_ON });
  await b.send({ ...SET, lineups: false, pickups: false });
  same((await b.send({ type: 'AUTOPILOT_RUN', force: true })).data.result, { act: 'off' }, 'allowed but not asked: nothing runs');
  same(b.calls.length, 0, 'not even a read');
  same([...b.held.keys()], [], 'and no alarms');

  // c. pickups allowed and asked; lineups asked but not allowed
  const c = makeWorker(makeWorld({ benchStar: true }), { stored: { allowPickup: true, ...MIRROR } });
  await c.send(SET);
  await c.send({ type: 'AUTOPILOT_RUN', force: true });
  same([c.adds().length, c.lineups().length], [1, 0], 'pickup switch only: one add, no lineup change');

  // d. lineups allowed and asked; pickups asked but not allowed
  const d = makeWorker(makeWorld({ benchStar: true }), { stored: { allowLineup: true, ...MIRROR } });
  await d.send(SET);
  await d.send({ type: 'AUTOPILOT_RUN', force: true });
  same([d.adds().length, d.lineups().length], [0, 1], 'lineup switch only: a lineup change, no add');
  same(d.scans().length, 0, 'and the wire is not even read');

  // e. both allowed; the site asks for lineups only
  const e = makeWorker(makeWorld({ benchStar: true }), { stored: BOTH_ON });
  await e.send({ ...SET, pickups: false });
  await e.send({ type: 'AUTOPILOT_RUN', force: true });
  same([e.adds().length, e.lineups().length], [0, 1], 'the site asks for lineups only: no add');

  // f. both allowed; the site asks for pickups only
  const f = makeWorker(makeWorld({ benchStar: true }), { stored: BOTH_ON });
  await f.send({ ...SET, lineups: false });
  await f.send({ type: 'AUTOPILOT_RUN', force: true });
  same([f.adds().length, f.lineups().length], [1, 0], 'the site asks for pickups only: no lineup change');

  // g. the popup switch must be exactly true
  for (const v of ['true', 1, {}, null]) {
    const g = makeWorker(makeWorld({ benchStar: true }), { stored: { allowLineup: v, allowPickup: v, ...MIRROR } });
    await g.send(SET);
    await g.send({ type: 'AUTOPILOT_RUN', force: true });
    same(g.calls.length, 0, `a stored switch of ${JSON.stringify(v)} is off`);
  }
}

// ===========================================================================
// 4. The whole thing: pick up the free agent, then set the lineup
// ===========================================================================
{
  const world = makeWorld();
  const w = makeWorker(world, { stored: BOTH_ON });
  await w.idle();
  const set = await w.send(SET);
  ok(set.ok, 'the site turns both on');
  same(w.calls.length, 0, 'turning it on reads nothing by itself');
  same([...w.held.keys()], ['ff-tick'], 'the 30-minute repeat is set at once');
  same(w.held.get('ff-tick'), { periodInMinutes: 30 }, 'every 30 minutes');

  const run = await w.send({ type: 'AUTOPILOT_RUN', force: true });
  ok(run.ok, 'the run answers');
  same(run.data.result.pickup, { act: 'added', playerId: BIG, name: 'Big Back', value: run.data.result.pickup.value }, 'the free agent was picked up');
  same(run.data.result.lineup.act, 'set', 'and then the lineup was set');

  // What left for the write host: two requests, in this order, to one address.
  const wr = w.writes();
  same(wr.map((c) => c.body.type), ['FREEAGENT', 'ROSTER'], 'two writes: the add, then the lineup');
  ok(wr.every((c) => c.url === WRITE_URL && c.method === 'POST'), 'both are POSTs to the one transactions address', wr.map((c) => c.url).join(' '));
  same(wr[0].body, {
    isLeagueManager: false, teamId: 4, type: 'FREEAGENT', memberId: swidOf(4), scoringPeriodId: 12, executionType: 'EXECUTE',
    items: [{ playerId: BIG, type: 'ADD', toTeamId: 4 }],
  }, 'the add is exactly one ADD of that free agent to his own team');
  ok(!JSON.stringify(wr.map((c) => c.body)).includes('DROP'), 'nothing is dropped');
  ok(!JSON.stringify(wr.map((c) => c.body)).includes(String(KING)), 'the player on waivers is in neither request');
  const move = wr[1].body.items.find((it) => it.playerId === BIG);
  ok(move && move.type === 'LINEUP' && move.fromLineupSlotId === 20 && [2, 23].includes(move.toLineupSlotId),
    'the lineup request starts the new player (off the bench into RB or FLEX)', JSON.stringify(move));
  ok(wr[1].body.items.every((it) => it.type === 'LINEUP'), 'the lineup request holds lineup moves only');

  // The order of events: the add was checked against reads made just before it.
  const iAdd = w.calls.indexOf(wr[0]);
  const before = w.calls.slice(0, iAdd);
  ok(before.some((c) => /filterIds/.test(c.headers['x-fantasy-filter'] || '') && JSON.stringify(JSON.parse(c.headers['x-fantasy-filter']).players.filterIds.value) === `[${BIG}]`),
    'that one player was read by id right before the add');
  const between = w.calls.slice(iAdd + 1, w.calls.indexOf(wr[1]));
  ok(between.some((c) => c.views.includes('mRoster')), 'the roster was read again between the add and the lineup');
  ok(w.calls.every((c) => c.host === READ_HOST || c.host === WRITE_HOST), 'every request went to ESPN’s two hosts');
  ok(w.calls.every((c) => !c.url.includes('/leagues/') || c.url.includes('/leagues/1241838')), 'and to the one league');

  // What the page is shown.
  const v = run.data;
  same(v.pickups.length, 1, 'one line of history');
  same([v.pickups[0].ok, v.pickups[0].name, v.pickups[0].position, v.pickups[0].week, v.pickups[0].at], [true, 'Big Back', 'RB', 12, T0], 'who, when and which week');
  ok(typeof v.pickups[0].value === 'number' && v.pickups[0].value > 0, 'with their Value');
  same(v.waiting.map((x) => [x.playerId, x.name, x.until]), [[KING, 'Waiver King', T0 + 3000 * MIN]], 'the player on waivers is listed, with when they clear');
  ok(v.memory && v.memory.last && v.memory.last.kind === 'set' && /Big Back/.test(v.memory.last.said), 'the lineup memory says what was started', JSON.stringify(v.memory && v.memory.last));
  ok(!JSON.stringify(v).includes('AAAA-4BBB'), 'his ESPN member id is not handed to the page');
  same(v.next, KICKOFFS[0] - 10 * MIN, 'the next check is 10 minutes before his first kickoff');

  // The alarms.
  same(kickAlarms(w), wantKick, 'two alarms for each of team 4’s kickoff times');
  ok(wantKick.length >= 6, 'several of them', String(wantKick.length));
  ok([...w.held.entries()].filter(([n]) => n.startsWith('ff-kick-')).every(([n, info]) => {
    const [, at, lead] = n.match(/^ff-kick-(\d+)-(\d+)$/);
    return info.when === Number(at) - Number(lead) * MIN && KICKOFFS.includes(Number(at)) && [10, 2].includes(Number(lead));
  }), 'each set for 10 or 2 minutes before a kickoff');

  // It is kept, not held in memory.
  const kept = w.local.get('autopilot');
  ok(kept && kept.v === 1 && kept.pickups.length === 1 && kept.plan && kept.plan.kickoffs.length === KICKOFFS.length, 'the state is in chrome.storage.local');

  // ---- right away again: nothing ----
  const n = w.calls.length;
  const again = await w.send({ type: 'AUTOPILOT_RUN' });
  same(again.data.result, { act: 'skip', reason: 'recent' }, 'a second page load a moment later does nothing');
  same(w.calls.length, n, 'and asks ESPN for nothing');

  // ---- three minutes on: the roster is read, the wire is not (the roster is full now) ----
  w.clock.now = T0 + 3 * MIN;
  await w.send({ type: 'AUTOPILOT_RUN' });
  same(w.writes().length, 2, 'three minutes on: nothing more is written (the lineup is the best, the roster is full)');
  same(w.calls.slice(n).filter((c) => c.views.includes('kona_player_info')).length, 0, 'and with no open spot the wire is not read');
}

// ===========================================================================
// 5. One request, never again
// ===========================================================================
for (const [what, breakIt, reason] of [
  ['ESPN answers 409', (world) => { world.writeReply = (b) => (b.type === 'FREEAGENT' ? { status: 409, body: { details: [{ type: 'TRAN_PLAYER_NOT_FREEAGENT' }] } } : { status: 200, body: { status: 'EXECUTED' } }); }, 'not-free-agent'],
  ['ESPN answers 500', (world) => { world.writeReply = (b) => (b.type === 'FREEAGENT' ? { status: 500, body: {} } : { status: 200, body: { status: 'EXECUTED' } }); }, 'espn-500'],
  ['the request times out', (world) => { world.writeThrows = Object.assign(new Error('timed out'), { name: 'TimeoutError' }); }, 'timeout'],
]) {
  const world = makeWorld();
  breakIt(world);
  const w = makeWorker(world, { stored: BOTH_ON });
  await w.send({ ...SET, lineups: false });
  const run = await w.send({ type: 'AUTOPILOT_RUN', force: true });
  same(run.data.result.pickup, { act: 'failed', reason, playerId: BIG }, `${what}: the pickup failed and says why`);
  same(w.adds().length, 1, `${what}: exactly one request was sent`);
  same([run.data.pickups[0].ok, run.data.pickups[0].reason, run.data.pickups[0].name], [false, reason, 'Big Back'], `${what}: the page is told`);

  // The next runs — forced, an alarm, half an hour on — never send that player again.
  world.writeThrows = null;
  world.writeReply = null;
  w.clock.now = T0 + 31 * MIN;
  await w.send({ type: 'AUTOPILOT_RUN', force: true });
  w.hooks.alarm({ name: 'ff-tick' });
  await w.idle();
  ok(w.adds().slice(1).every((c) => c.body.items[0].playerId !== BIG), `${what}: that player is never sent again this week`,
    JSON.stringify(w.adds().map((c) => c.body.items[0].playerId)));
  ok(w.adds().every((c) => c.body.items.length === 1 && c.body.items[0].type === 'ADD'), `${what}: every request is one ADD`);
}

// ===========================================================================
// 6. When nothing may be picked up, nothing is sent
// ===========================================================================
{
  // A full roster (the public league's team 4 as it really is: 17 of 17, 2 on IR).
  const full = makeWorker(makeWorld({ open: false }), { stored: BOTH_ON });
  await full.send({ ...SET, lineups: false });
  const run = await full.send({ type: 'AUTOPILOT_RUN', force: true });
  same(run.data.result.pickup, { act: 'skip', reason: 'no-spot' }, 'a full roster: no pickup');
  same(full.writes().length, 0, 'nothing sent');
  same(full.scans().length, 0, 'and the wire is not read');

  // Signed out.
  const world = makeWorld();
  world.swid = null;
  const out = makeWorker(world, { stored: BOTH_ON });
  await out.send(SET);
  await out.send({ type: 'AUTOPILOT_RUN', force: true });
  same(out.writes().length, 0, 'signed out of ESPN: nothing sent');

  // Somebody else's team.
  const other = makeWorld();
  other.swid = swidOf(5);
  const o = makeWorker(other, { stored: BOTH_ON });
  await o.send(SET);
  const ro = await o.send({ type: 'AUTOPILOT_RUN', force: true });
  same(ro.data.result.pickup, { act: 'skip', reason: 'not-your-team' }, 'a team that is not his: no pickup');
  same(o.writes().length, 0, 'and nothing sent, lineup included');

  // The add limit reached.
  const lim = makeWorld();
  lim.league.settings.acquisitionSettings.acquisitionLimit = 18;
  const l = makeWorker(lim, { stored: BOTH_ON });
  await l.send({ ...SET, lineups: false });
  same((await l.send({ type: 'AUTOPILOT_RUN', force: true })).data.result.pickup, { act: 'skip', reason: 'limit' }, 'the add limit reached: no pickup');
  same(l.writes().length, 0, 'nothing sent');

  // No frozen Value lines mirrored yet.
  const nl = makeWorker(makeWorld(), { stored: { allowLineup: true, allowPickup: true } });
  await nl.send({ ...SET, lineups: false });
  same((await nl.send({ type: 'AUTOPILOT_RUN', force: true })).data.result.pickup, { act: 'skip', reason: 'no-lines' }, 'no Value lines: no pickup');
  same(nl.writes().length, 0, 'nothing sent');

  // ESPN is down.
  const dw = makeWorld();
  dw.readsFail = true;
  const d = makeWorker(dw, { stored: BOTH_ON });
  await d.send(SET);
  same((await d.send({ type: 'AUTOPILOT_RUN', force: true })).data.result, { act: 'skip', reason: 'no-read' }, 'ESPN does not answer: nothing is decided');
  same(d.writes().length, 0, 'nothing sent');

  // Only the player on waivers is worth it: listed, never claimed.
  const ww = makeWorld();
  ww.wire = ww.wire.filter((e) => e.player.id === KING);
  const k = makeWorker(ww, { stored: BOTH_ON });
  await k.send({ ...SET, lineups: false });
  const rk = await k.send({ type: 'AUTOPILOT_RUN', force: true });
  same(rk.data.result.pickup, { act: 'none' }, 'only a player on waivers qualifies: nobody is picked up');
  same(k.writes().length, 0, 'no claim is sent');
  same(rk.data.waiting.map((x) => x.playerId), [KING], 'and the page is told who is waiting');

  // The free agent stopped being one between the scan and the add.
  const gone = makeWorld();
  const g = makeWorker(gone, { stored: BOTH_ON });
  await g.send({ ...SET, lineups: false });
  // Somebody else claims them in between: the wire list said FREEAGENT, the
  // read by id made right before the add says WAIVERS.
  gone.onCall = (call) => {
    if (/filterIds/.test(call.headers['x-fantasy-filter'] || '')) gone.wire.find((e) => e.player.id === BIG).status = 'WAIVERS';
  };
  const rg = await g.send({ type: 'AUTOPILOT_RUN', force: true });
  same(rg.data.result.pickup, { act: 'failed', reason: 'not-free-agent', playerId: BIG }, 'no longer a free agent at the last read: refused by the guard');
  same(g.writes().length, 0, 'and nothing was sent');

  // The popup's pickup switch is turned off while a run is under way (after
  // the run began, before the add): the write asks the switch again itself.
  const sw = makeWorld();
  const s = makeWorker(sw, { stored: BOTH_ON });
  await s.send({ ...SET, lineups: false });
  sw.onCall = (call, { local }) => { if (call.views.includes('kona_player_info')) local.set('allowPickup', false); };
  const rs = await s.send({ type: 'AUTOPILOT_RUN', force: true });
  same(rs.data.result.pickup, { act: 'failed', reason: 'off', playerId: BIG }, 'the popup switch turned off mid-run: the add is refused');
  same(s.writes().length, 0, 'and nothing was sent');

  // The same for the lineup switch.
  const lwd = makeWorld({ benchStar: true });
  const lsw = makeWorker(lwd, { stored: BOTH_ON });
  await lsw.send({ ...SET, pickups: false });
  lwd.onCall = (call, { local }) => { if (call.views.includes('mRoster')) local.set('allowLineup', false); };
  await lsw.send({ type: 'AUTOPILOT_RUN', force: true });
  same(lsw.writes().length, 0, 'the lineup switch turned off mid-run: no lineup is sent');
}

// ===========================================================================
// 7. The alarms are made again from what is kept, every time the worker wakes
// ===========================================================================
{
  // Take the state a real run left behind...
  const first = makeWorker(makeWorld(), { stored: BOTH_ON });
  await first.send(SET);
  await first.send({ type: 'AUTOPILOT_RUN', force: true });
  const kept = Object.fromEntries(first.local.entries());
  ok(kickAlarms(first).length === wantKick.length, 'a run leaves the kickoff alarms set');

  // ...and start a NEW worker on it with no alarms at all (the browser was restarted).
  const woke = makeWorker(makeWorld(), { stored: kept });
  await woke.idle();
  same(kickAlarms(woke), wantKick, 'a new worker makes every kickoff alarm again from chrome.storage.local');
  ok(woke.held.has('ff-tick'), 'and the 30-minute repeat');
  same(woke.calls.length, 0, 'without asking ESPN for anything');

  // Waking again changes nothing and re-makes nothing.
  const n = woke.made.length;
  woke.hooks.startup();
  woke.hooks.installed({ reason: 'update' });
  await woke.idle();
  same(woke.made.length, n, 'alarms already held are left alone (the repeat’s clock is not restarted)');

  // Woken late: only the alarms still ahead.
  const late = makeWorker(makeWorld(), { stored: kept });
  late.clock.now = KICKOFFS[0] - 5 * MIN;
  late.held.clear();
  late.hooks.startup();
  await late.idle();
  ok(!late.held.has(`ff-kick-${KICKOFFS[0]}-10`) && late.held.has(`ff-kick-${KICKOFFS[0]}-2`), 'woken 5 minutes before a kickoff: its 2-minute alarm only');

  // The popup switches go off: every alarm of ours comes down, others are untouched.
  const off = makeWorker(makeWorld(), { stored: kept, alarms: { 'someone-elses': { when: 5 } } });
  await off.idle();
  ok(off.held.size === wantKick.length + 2, 'alarms up');
  off.local.set('allowLineup', false);
  off.local.set('allowPickup', false);
  off.hooks.changed({ allowLineup: { newValue: false }, allowPickup: { newValue: false } }, 'local');
  await off.idle();
  same([...off.held.keys()], ['someone-elses'], 'both popup switches off: our alarms are cleared, nobody else’s');

  // One switch back on: they return.
  off.local.set('allowLineup', true);
  off.hooks.changed({ allowLineup: { newValue: true } }, 'local');
  await off.idle();
  same(kickAlarms(off), wantKick, 'the lineup switch back on: the alarms are back');
  same(off.calls.length, 0, 'all of that without a request');

  // The site turns everything off: alarms down.
  const s = makeWorker(makeWorld(), { stored: kept });
  await s.idle();
  await s.send({ ...SET, lineups: false, pickups: false });
  same([...s.held.keys()], [], 'the site’s switches off: no alarms');

  // Another team is chosen: nothing of the old one carries over.
  const t = makeWorker(makeWorld(), { stored: kept });
  await t.idle();
  const moved = await t.send({ ...SET, teamId: 5 });
  same([moved.data.pickups, moved.data.memory, kickAlarms(t)], [[], null, []], 'another team: the old history, memory and kickoff alarms are gone');
}

// ===========================================================================
// 8. An alarm runs it with no page open
// ===========================================================================
{
  const world = makeWorld({ benchStar: true });
  const first = makeWorker(world, { stored: BOTH_ON });
  await first.send({ ...SET, pickups: false });
  const kept = Object.fromEntries(first.local.entries());

  // A worker that has received NO message: only the alarm.
  const w = makeWorker(world, { stored: kept });
  await w.idle();
  same(w.calls.length, 0, 'waking alone asks nothing');
  w.clock.now = KICKOFFS[0] - 2 * MIN;
  w.hooks.alarm({ name: `ff-kick-${KICKOFFS[0]}-2`, scheduledTime: w.clock.now });
  await w.idle();
  same(w.lineups().length, 1, 'the 2-minute alarm sets the lineup with no page open');
  ok(w.lineups()[0].body.items.length >= 1 && w.lineups()[0].url === WRITE_URL, 'through the one transactions address');
  ok(w.local.get('autopilot').memory.last.kind === 'set', 'and what it did is kept for the page');

  // The same alarm a moment later (Chrome can ring twice): still run — but there is nothing left to move.
  w.hooks.alarm({ name: `ff-kick-${KICKOFFS[0]}-2` });
  await w.idle();
  same(w.lineups().length, 1, 'ringing again changes nothing: the lineup is already the best');

  // He changes the lineup by hand; the next alarm leaves it alone.
  const starter = world.team.roster.entries.find((e) => e.lineupSlotId === 17);
  const benchK = world.team.roster.entries.find((e) => e.lineupSlotId === 20);
  starter.lineupSlotId = 20;
  w.clock.now = KICKOFFS[1] - 10 * MIN;
  w.hooks.alarm({ name: `ff-kick-${KICKOFFS[1]}-10` });
  await w.idle();
  same(w.lineups().length, 1, 'he changed the lineup by hand: the alarm leaves it as he set it');
  same(w.local.get('autopilot').memory.last.kind, 'held', 'and says so');
  ok(benchK, 'fixture has a bench');

  // After a kickoff, players whose game has started are not moved.
  const lateWorld = makeWorld({ benchStar: true });
  const lw0 = makeWorker(lateWorld, { stored: BOTH_ON });
  await lw0.send({ ...SET, pickups: false });
  const lw = makeWorker(lateWorld, { stored: Object.fromEntries(lw0.local.entries()) });
  lw.clock.now = KICKOFFS[KICKOFFS.length - 1] + 5 * MIN;   // every game has kicked off
  lw.hooks.alarm({ name: 'ff-tick' });
  await lw.idle();
  same(lw.lineups().length, 0, 'after every kickoff nothing is moved, even with ESPN’s lock flags still false');

  // An alarm that is not ours does nothing.
  const x = makeWorker(makeWorld({ benchStar: true }), { stored: kept });
  await x.idle();
  x.hooks.alarm({ name: 'someone-elses' });
  x.hooks.alarm(null);
  await x.idle();
  same(x.calls.length, 0, 'somebody else’s alarm does nothing');

  // The slow repeat: a pickup scan no more than every 30 minutes.
  const pw = makeWorld();
  pw.wire = pw.wire.filter((e) => e.player.id === KING);    // nobody to pick up, so the spot stays open
  const p0 = makeWorker(pw, { stored: BOTH_ON });
  await p0.send({ ...SET, lineups: false });
  const p = makeWorker(pw, { stored: Object.fromEntries(p0.local.entries()) });
  p.hooks.alarm({ name: 'ff-tick' });
  await p.idle();
  const firstScans = p.scans().length;
  ok(firstScans >= 1, 'the repeat scans the wire', String(firstScans));
  same(firstScans, 6, 'one wire read per week left (12-17)');
  p.clock.now = T0 + 10 * MIN;
  p.hooks.alarm({ name: 'ff-tick' });
  await p.idle();
  same(p.scans().length, firstScans, 'ten minutes later: no second scan');
  p.clock.now = T0 + 31 * MIN;
  p.hooks.alarm({ name: 'ff-tick' });
  await p.idle();
  same(p.scans().length, firstScans + 1, '31 minutes later: this week’s wire is read again (later weeks are kept six hours)');
  same(p.writes().length, 0, 'and still nothing is sent for a player on waivers');
}

// ===========================================================================
// 9. IR moves: into an open IR slot, and a healthy player back off it
// ===========================================================================
const IR_ONLY = { ...SET, lineups: false, pickups: false, drops: false, ir: true };
const entryIn = (world, id) => world.team.roster.entries.find((e) => e.playerId === id);
const playerIn = (world, id) => entryIn(world, id).playerPoolEntry.player;
const cutFrom = (world, id) => world.team.roster.entries.splice(world.team.roster.entries.findIndex((e) => e.playerId === id), 1);
const hurt = (world, id, status = 'OUT') => Object.assign(playerIn(world, id), { injured: true, injuryStatus: status });
const heal = (world, id) => Object.assign(playerIn(world, id), { injured: false, injuryStatus: 'ACTIVE' });
{
  // The real team: IR full, nobody to move.
  const real = makeWorker(makeWorld({ open: false }), { stored: ALL_ON });
  await real.send(IR_ONLY);
  same((await real.run()).result.ir, { act: 'none' }, 'the public league’s team 4 as it is: no IR move to make');
  same(real.writes().length, 0, 'nothing sent');
  same([...real.held.keys()].includes('ff-tick'), true, 'IR moves alone keep the 30-minute repeat going');

  // a. An IR slot opens (one IR player gone) and a bench player is Out.
  const world = makeWorld({ open: false });
  cutFrom(world, LOVE);
  hurt(world, BENCH_A, 'OUT');
  const w = makeWorker(world, { stored: ALL_ON });
  await w.send(IR_ONLY);
  const run = await w.run();
  same(run.result.ir, { act: 'moved', playerId: BENCH_A, kind: 'to-ir' }, 'an open IR slot and a bench player marked Out: moved to IR');
  same(w.writes().length, 1, 'one request');
  same(w.writes()[0].body, {
    isLeagueManager: false, teamId: 4, type: 'ROSTER', memberId: swidOf(4), scoringPeriodId: 12, executionType: 'EXECUTE',
    items: [{ playerId: BENCH_A, type: 'LINEUP', fromLineupSlotId: 20, toLineupSlotId: 21 }],
  }, 'exactly one LINEUP item, bench to IR, on his own team');
  ok(w.writes()[0].url === WRITE_URL, 'to the one transactions address');
  same(run.irMoves.map((h) => [h.ok, h.playerId, h.name, h.position, h.kind, h.week, h.at]),
    [[true, BENCH_A, 'Jadarian Price', 'RB', 'to-ir', 12, T0]], 'the page is told who, which way and when');
  ok(w.calls.slice(w.calls.indexOf(w.writes()[0]) + 1).some((c) => c.views.includes('mRoster')), 'the roster is read again after the move');
  same(entryIn(world, BENCH_A).lineupSlotId, 21, '(the made-up ESPN now has them on IR)');
  w.clock.now = T0 + 3 * MIN;
  same((await w.run()).result.ir, { act: 'none' }, 'three minutes on: IR is full, nothing more');
  same(w.writes().length, 1, 'and nothing more sent');

  // b. A healthy player on IR, the roster full: nothing moved, a hand decision is named.
  const stuckWorld = makeWorld({ open: false });
  heal(stuckWorld, HENDERSON);
  const s = makeWorker(stuckWorld, { stored: ALL_ON });
  await s.send(IR_ONLY);
  const rs = await s.run();
  same([rs.result.ir, s.writes().length], [{ act: 'none' }, 0], 'a healthy player on IR and no open roster spot: nothing is sent');
  same(rs.stuck, [{ playerId: HENDERSON, name: 'TreVeyon Henderson' }], 'and the page is told who needs a hand decision');

  // c. A healthy player on IR, a roster spot open: back to the bench.
  const backWorld = makeWorld({ open: true });
  heal(backWorld, HENDERSON);
  const b = makeWorker(backWorld, { stored: ALL_ON });
  await b.send(IR_ONLY);
  const rb = await b.run();
  same(rb.result.ir, { act: 'moved', playerId: HENDERSON, kind: 'from-ir' }, 'a healthy player on IR and an open spot: moved off IR');
  same(b.writes().map((c) => c.body.items), [[{ playerId: HENDERSON, type: 'LINEUP', fromLineupSlotId: 21, toLineupSlotId: 20 }]], 'one LINEUP item, IR to bench');
  same(rb.stuck, [], 'nobody is stuck');

  // d. ESPN says no: said, and never tried again that week.
  for (const [what, breakIt, reason] of [
    ['ESPN answers "not injured"', (x) => { x.writeReply = () => ({ status: 409, body: { details: [{ type: 'TRAN_ROSTER_INELIGIBLE_IR_NOT_INJURED' }] } }); }, 'not-eligible'],
    ['ESPN answers 500', (x) => { x.writeReply = () => ({ status: 500, body: {} }); }, 'espn-500'],
    ['the request times out', (x) => { x.writeThrows = Object.assign(new Error('timed out'), { name: 'TimeoutError' }); }, 'timeout'],
  ]) {
    const bad = makeWorld({ open: false });
    cutFrom(bad, LOVE);
    hurt(bad, BENCH_A, 'INJURY_RESERVE');
    breakIt(bad);
    const x = makeWorker(bad, { stored: ALL_ON });
    await x.send(IR_ONLY);
    const rx = await x.run();
    same(rx.result.ir, { act: 'failed', reason, playerId: BENCH_A }, `${what}: the move failed and says why`);
    same([rx.irMoves[0].ok, rx.irMoves[0].reason], [false, reason], `${what}: the page is told`);
    bad.writeReply = null;
    bad.writeThrows = null;
    x.clock.now = T0 + 31 * MIN;
    await x.run();
    x.hooks.alarm({ name: 'ff-tick' });
    await x.idle();
    same(x.writes().length, 1, `${what}: exactly one request, never sent again this week`);
  }

  // e. Both switches, and the popup's is asked again at the write.
  const noAllow = makeWorld({ open: false });
  cutFrom(noAllow, LOVE);
  hurt(noAllow, BENCH_A);
  const na = makeWorker(noAllow, { stored: { ...ALL_ON, allowIr: false } });
  await na.send(IR_ONLY);
  same([(await na.run()).result, na.calls.length], [{ act: 'off' }, 0], 'the site asks for IR moves, the popup does not allow: nothing runs, nothing is read');
  const noAsk = makeWorker(noAllow, { stored: ALL_ON });
  await noAsk.send({ ...IR_ONLY, ir: false, lineups: true });
  await noAsk.run();
  same(noAsk.irs().length, 0, 'the popup allows, the site does not ask: no IR move (the lineup rule itself never touches IR)');
  const mid = makeWorld({ open: false });
  cutFrom(mid, LOVE);
  hurt(mid, BENCH_A);
  const m = makeWorker(mid, { stored: ALL_ON });
  await m.send(IR_ONLY);
  mid.onCall = (call, { local }) => { if (call.views.includes('mRoster')) local.set('allowIr', false); };
  same([(await m.run()).result.ir, m.writes().length], [{ act: 'failed', reason: 'off', playerId: BENCH_A }, 0], 'the IR switch turned off mid-run: nothing is sent');

  // f. Somebody else's team; a player whose game has started.
  const other = makeWorld({ open: false });
  cutFrom(other, LOVE);
  hurt(other, BENCH_A);
  other.swid = swidOf(5);
  const o = makeWorker(other, { stored: ALL_ON });
  await o.send(IR_ONLY);
  same([(await o.run()).result.ir.reason, o.writes().length], ['not-your-team', 0], 'a team that is not his: refused by the guard, nothing sent');
  const lockedWorld = makeWorld({ open: false });
  cutFrom(lockedWorld, LOVE);
  hurt(lockedWorld, BENCH_A);
  entryIn(lockedWorld, BENCH_A).playerPoolEntry.lineupLocked = true;
  const lk = makeWorker(lockedWorld, { stored: ALL_ON });
  await lk.send(IR_ONLY);
  same([(await lk.run()).result.ir, lk.writes().length], [{ act: 'none' }, 0], 'their game has started: not moved');

  // g. With lineups on too: the IR move is autopilot's own, not "his edit", and the lineup follows.
  const lw = makeWorld({ open: false });
  cutFrom(lw, LOVE);
  const g = makeWorker(lw, { stored: ALL_ON });
  await g.send({ ...IR_ONLY, lineups: true });
  const first = await g.run();
  ok(['best', 'set'].includes(first.result.lineup.act), 'first run: the lineup is looked at and remembered', JSON.stringify(first.result.lineup));
  const starter = lw.team.roster.entries.find((e) => e.lineupSlotId === 4);
  hurt(lw, starter.playerId, 'INJURY_RESERVE');
  lw.proj[starter.playerId] = 0;
  g.clock.now = T0 + 3 * MIN;
  const n = g.writes().length;
  const second = await g.run();
  same(second.result.ir, { act: 'moved', playerId: starter.playerId, kind: 'to-ir' }, 'a starter goes on injured reserve: moved from the lineup to IR');
  same(second.result.lineup.act, 'set', 'and the lineup rule then fills the empty slot (it does not read the IR move as his own edit)');
  const after = g.writes().slice(n);
  same(after.map((c) => c.body.items.map((it) => `${it.type}:${it.fromLineupSlotId}>${it.toLineupSlotId}`).join(',')).slice(0, 1), ['LINEUP:4>21'], 'first the IR move, alone in its request');
  ok(after.length === 2 && after[1].body.items.every((it) => it.type === 'LINEUP' && it.toLineupSlotId !== 21 && it.fromLineupSlotId !== 21),
    'then the lineup change, which never touches IR', JSON.stringify(after.map((c) => c.body.items)));
  ok(g.calls.slice(g.calls.indexOf(after[0]) + 1, g.calls.indexOf(after[1])).some((c) => c.views.includes('mRoster') && c.host === READ_HOST),
    'with the roster read again between the two');
}

// ===========================================================================
// 10. Drops: out for the season, no doubt, on two readings a day apart
// ===========================================================================
const DROPS_ONLY = { ...SET, lineups: false, pickups: false, drops: true, ir: false };
const D0 = T0 - 4 * 24 * HOUR;         // four days before the first kickoff
const DROP_BODY = (id) => ({
  isLeagueManager: false, teamId: 4, type: 'ROSTER', memberId: swidOf(4), scoringPeriodId: 12, executionType: 'EXECUTE',
  items: [{ playerId: id, type: 'DROP', fromTeamId: 4 }],
});
/** A world where ESPN says Henderson is out for the season (made up: really they are due back 21 December). */
function outWorld(o = {}) {
  const world = makeWorld({ open: false, ...o });
  world.card[HENDERSON] = { outForSeason: true, type: 'Knee' };
  return world;
}
/** The worker with the clock at `at`, and a run. */
const runAt = async (w, at, force = true) => { w.clock.now = at; return w.run(force); };
{
  // ---- the real read: nobody is ever dropped ----
  for (const keeper of [true, false]) {
    const real = makeWorker(makeWorld({ open: false, keeper }), { stored: ALL_ON });
    await real.send(DROPS_ONLY);
    const acts = [];
    for (let day = 0; day < 4; day++) {
      for (const min of [0, 3]) acts.push((await runAt(real, D0 + day * 24 * HOUR + min * MIN)).result.drop);
    }
    same(real.writes().length, 0, `the public league as really read${keeper ? '' : ' (even if it kept no keepers)'}: four days of runs, nothing is ever sent`);
    ok(acts.every((a) => a.act === 'none'), 'every look ends the same way: not out for the season', JSON.stringify(acts));
    same(new Set(acts.map((a) => `${a.playerId}:${a.reason}`)), new Set([`${LOVE}:has-projection`, `${HENDERSON}:may-return`]),
      'Love because ESPN projects them from week 15; Henderson because ESPN expects them back');
    same(real.local.get('autopilot').seen, {}, 'and no first sighting is ever kept for either');
    same((await real.send({ type: 'AUTOPILOT_STATE' })).data.looksOut, [], 'no "looks out for the season" line');
  }

  // ---- the whole thing ----
  const world = outWorld();
  const w = makeWorker(world, { stored: ALL_ON });
  w.clock.now = D0;
  await w.send(DROPS_ONLY);
  same([...w.held.keys()], ['ff-tick'], 'drops alone keep the 30-minute repeat going');

  // Day 0: one player is looked into per run.
  const r1 = await runAt(w, D0);
  same(r1.result.drop, { act: 'none', reason: 'has-projection', playerId: LOVE }, 'first run: Love is looked into — projected again, not out');
  const r2 = await runAt(w, D0 + 3 * MIN);
  same(r2.result.drop, { act: 'seen', playerId: HENDERSON }, 'next run: Henderson is looked into — every fact holds, the FIRST reading: noted, not dropped');
  same(w.writes().length, 0, 'nothing is sent on the first reading');
  same(w.local.get('autopilot').seen, { [HENDERSON]: D0 + 3 * MIN }, 'the time of that first reading is kept');
  // What that reading read: ESPN's word on the injury, and every week left.
  const look = w.calls.slice(w.calls.findIndex((c) => c.views.includes('kona_playercard') && JSON.stringify(JSON.parse(c.headers['x-fantasy-filter']).players.filterIds.value) === `[${HENDERSON}]`) - 5);
  same(look.filter((c) => c.views.includes('mRoster') && c.week).map((c) => Number(c.week)).slice(0, 5), [13, 14, 15, 16, 17], 'a roster read for each later week (13 to 17) for their projection');
  same(w.cards().length, 2, 'and one read of ESPN’s word on the injury per look');
  ok(w.calls.every((c) => c.host === READ_HOST), 'all of it on the read host');

  // The rest of day 0: nothing is read again for either, nothing is sent.
  for (const h of [1, 6, 12, 23]) await runAt(w, D0 + h * HOUR);
  same([w.cards().length, w.writes().length], [2, 0], 'for the next 23 hours: neither is looked into again, nothing is sent');
  const early = await runAt(w, D0 + 24 * HOUR);
  same(early.result.drop, { act: 'none', reason: 'has-projection', playerId: LOVE }, '24 hours after the first look: Love again (still projected)');
  same(w.writes().length, 0, 'Henderson, first read 3 minutes later, is not due yet: nothing sent');

  // Day 1, a day after Henderson's first reading: the second reading, and the drop.
  const r3 = await runAt(w, D0 + 24 * HOUR + 3 * MIN);
  same(r3.result.drop, { act: 'dropped', playerId: HENDERSON, name: 'TreVeyon Henderson' }, 'a day after the first reading, every fact still holding: dropped');
  same(w.writes().length, 1, 'one request');
  same([w.writes()[0].url, w.writes()[0].method], [WRITE_URL, 'POST'], 'a POST to the one transactions address');
  same(w.writes()[0].body, DROP_BODY(HENDERSON), 'exactly one DROP of that player from his own team, and nothing else');
  const iDrop = w.calls.indexOf(w.writes()[0]);
  const runStart = w.calls.findIndex((c, i) => i > w.calls.lastIndexOf(w.cards()[1]) && c.views.includes('mTeam') && c.team === '4' && w.calls.slice(i, iDrop).length < 12);
  const own = w.calls.slice(runStart, iDrop);
  ok(own.some((c) => c.views.includes('mTeam') && !c.team), 'the write made its own fresh read of the league', own.map((c) => c.views.join('+') + (c.week || '')).join(' '));
  same(own.filter((c) => c.views.includes('mRoster') && c.week).map((c) => Number(c.week)), [13, 14, 15, 16, 17], 'its own read of every later week');
  same(own.filter((c) => c.views.includes('kona_playercard')).length, 1, 'and its own read of ESPN’s word on the injury, right before sending');
  ok(w.calls.slice(iDrop + 1).some((c) => c.views.includes('mRoster')), 'the roster is read again after the drop');
  same(r3.drops.map((h) => [h.ok, h.playerId, h.name, h.position, h.week, h.at]), [[true, HENDERSON, 'TreVeyon Henderson', 'RB', 12, D0 + 24 * HOUR + 3 * MIN]],
    'the page is told who and when');
  ok(!JSON.stringify(r3).includes('AAAA-4BBB'), 'his ESPN member id is not handed to the page');
  ok(!world.team.roster.entries.some((e) => e.playerId === HENDERSON), '(the made-up ESPN no longer has them)');
  const kept = w.local.get('autopilot');
  same([kept.seen, kept.dropAt], [{}, D0 + 24 * HOUR + 3 * MIN], 'the first sighting is forgotten with the player; the time of the drop is kept');

  // ---- at most one drop a day ----
  const two = outWorld();
  two.card[LOVE] = { outForSeason: true, type: 'Ankle' };
  two.projWeek[LOVE] = { 12: 0, 13: 0, 14: 0, 15: 0, 16: 0, 17: 0 };
  const t = makeWorker(two, { stored: ALL_ON });
  t.clock.now = D0;
  await t.send(DROPS_ONLY);
  same([(await runAt(t, D0)).result.drop.act, (await runAt(t, D0 + 3 * MIN)).result.drop.act], ['seen', 'seen'], 'two players out for the season: each first seen');
  same((await runAt(t, D0 + 24 * HOUR + 5 * MIN)).result.drop.act, 'dropped', 'a day on: one is dropped');
  for (const min of [8, 60, 600, 23 * 60]) await runAt(t, D0 + 24 * HOUR + 5 * MIN + min * MIN);
  same(t.drops().length, 1, 'and for the next 23 hours the other is not: at most one drop a day');
  same((await runAt(t, D0 + 48 * HOUR + 6 * MIN)).result.drop.act, 'dropped', 'the day after: the other');
  same(t.drops().map((c) => c.body.items.length), [1, 1], 'each in a request of its own, one item');
  same(t.drops().map((c) => c.body.items[0].playerId).sort(), [HENDERSON, LOVE].sort(), 'the two of them');

  // ---- a fact stops holding between the two readings: the day starts over ----
  for (const [what, undo, redo, reason] of [
    ['ESPN projects them in week 16', (x) => { x.projWeek[HENDERSON][16] = 6.5; }, (x) => { x.projWeek[HENDERSON][16] = 0; }, 'has-projection'],
    ['ESPN sends no projection for week 14', (x) => { x.projWeek[HENDERSON][14] = null; }, (x) => { x.projWeek[HENDERSON][14] = 0; }, 'has-projection'],
    ['ESPN gives a return date', (x) => { x.card[HENDERSON] = { outForSeason: false, expectedReturnDate: [2026, 12, 21], type: 'Knee' }; }, (x) => { x.card[HENDERSON] = { outForSeason: true, type: 'Knee' }; }, 'may-return'],
    ['ESPN says nothing about the injury', (x) => { delete x.card[HENDERSON]; }, (x) => { x.card[HENDERSON] = { outForSeason: true, type: 'Knee' }; }, 'may-return'],
  ]) {
    const x = outWorld();
    cutFrom(x, LOVE);
    const v = makeWorker(x, { stored: ALL_ON });
    v.clock.now = D0;
    await v.send(DROPS_ONLY);
    same((await runAt(v, D0)).result.drop.act, 'seen', `${what}: first seen out for the season`);
    undo(x);
    same((await runAt(v, D0 + 25 * HOUR)).result.drop, { act: 'none', reason, playerId: HENDERSON }, `${what} a day later: not dropped`);
    same([v.writes().length, v.local.get('autopilot').seen], [0, {}], `${what}: nothing sent, and the first sighting is thrown away`);
    redo(x);
    same((await runAt(v, D0 + 50 * HOUR)).result.drop.act, 'seen', `${what}, then out for the season again: that is a FIRST reading once more`);
    same(v.writes().length, 0, `${what}: still nothing sent`);
    same((await runAt(v, D0 + 75 * HOUR)).result.drop.act, 'dropped', `${what}: dropped only a day after that`);
  }
  {
    // Off the injured-reserve list on a reading in between: forgotten at once.
    const x = outWorld();
    cutFrom(x, LOVE);
    const v = makeWorker(x, { stored: ALL_ON });
    v.clock.now = D0;
    await v.send(DROPS_ONLY);
    await runAt(v, D0);
    playerIn(x, HENDERSON).injuryStatus = 'OUT';
    same([(await runAt(v, D0 + 2 * HOUR)).result.drop, v.local.get('autopilot').seen], [{ act: 'none' }, {}], 'listed Out (not injured reserve) on a later reading: forgotten');
    playerIn(x, HENDERSON).injuryStatus = 'INJURY_RESERVE';
    same((await runAt(v, D0 + 25 * HOUR)).result.drop.act, 'seen', 'back on injured reserve a day after the first sighting: a first reading again, not a drop');
    same(v.writes().length, 0, 'nothing sent');
  }

  // ---- a keeper league: said, never done ----
  const kw = outWorld({ keeper: true });
  cutFrom(kw, LOVE);
  const k = makeWorker(kw, { stored: ALL_ON });
  k.clock.now = D0;
  await k.send(DROPS_ONLY);
  const k1 = await runAt(k, D0);
  same([k1.result.drop.act, k1.looksOut], ['seen', []], 'a keeper league, first reading: noted, no line yet');
  const k2 = await runAt(k, D0 + 25 * HOUR);
  same(k2.result.drop, { act: 'keeper', playerId: HENDERSON, out: true }, 'a day on, every fact holding: NOT dropped');
  same(k2.looksOut, [{ playerId: HENDERSON, name: 'TreVeyon Henderson', position: 'RB' }], 'the page gets "looks out for the season" instead');
  for (const d of [2, 3, 4]) await runAt(k, D0 + d * 25 * HOUR);
  same(k.writes().length, 0, 'days later: still nothing is ever sent in a keeper league');
  same((await k.send({ type: 'AUTOPILOT_STATE' })).data.looksOut.length, 1, 'and the line is still one line');
  kw.card[HENDERSON] = { outForSeason: false, expectedReturnDate: [2026, 12, 21], type: 'Knee' };
  same((await runAt(k, D0 + 6 * 25 * HOUR)).looksOut, [], 'ESPN gives a return date: the line goes away');

  // ---- ESPN says no: said, and that player is never sent again ----
  for (const [what, breakIt, reason] of [
    ['ESPN answers 409', (x) => { x.writeReply = () => ({ status: 409, body: { details: [{ type: 'TRAN_INVALID_ITEM_TYPE_COUNT' }] } }); }, 'espn-409'],
    ['ESPN answers "not on the team"', (x) => { x.writeReply = () => ({ status: 409, body: { details: [{ type: 'TRAN_PLAYER_NOT_ON_TEAM' }] } }); }, 'not-on-roster'],
    ['ESPN answers 200 but not EXECUTED', (x) => { x.writeReply = () => ({ status: 202, body: { status: 'PENDING' } }); }, 'not-executed'],
    ['the request times out', (x) => { x.writeThrows = Object.assign(new Error('timed out'), { name: 'TimeoutError' }); }, 'timeout'],
  ]) {
    const x = outWorld();
    cutFrom(x, LOVE);
    const v = makeWorker(x, { stored: ALL_ON });
    v.clock.now = D0;
    await v.send(DROPS_ONLY);
    await runAt(v, D0);
    breakIt(x);
    const bad = await runAt(v, D0 + 25 * HOUR);
    same(bad.result.drop, { act: 'failed', reason, playerId: HENDERSON }, `${what}: the drop failed and says why`);
    same([bad.drops[0].ok, bad.drops[0].reason, bad.drops[0].name], [false, reason, 'TreVeyon Henderson'], `${what}: the page is told`);
    x.writeReply = null;
    x.writeThrows = null;
    for (const d of [2, 3, 4]) await runAt(v, D0 + d * 25 * HOUR);
    v.hooks.alarm({ name: 'ff-tick' });
    await v.idle();
    same(v.drops().length, 1, `${what}: exactly one request, and that player is never sent again`);
  }

  // ---- everything else that stops it ----
  /** First reading at D0, then `change`, then the run a day later: what it did and what was sent. */
  const second = async (change, stored = ALL_ON, set = DROPS_ONLY) => {
    const x = outWorld();
    cutFrom(x, LOVE);
    const v = makeWorker(x, { stored: ALL_ON });
    v.clock.now = D0;
    await v.send(DROPS_ONLY);
    await runAt(v, D0);
    await change(x, v);
    const res = await runAt(v, D0 + 25 * HOUR);
    return [res.result.drop || res.result, v.writes().length];
  };
  same(await second(() => {}), [{ act: 'dropped', playerId: HENDERSON, name: 'TreVeyon Henderson' }, 1], '(nothing changed: the drop goes through)');
  same(await second((x) => { x.swid = swidOf(5); }), [{ act: 'none', reason: 'not-your-team', playerId: HENDERSON }, 0], 'signed in as another manager: nothing sent');
  same(await second((x) => { x.swid = null; }), [{ act: 'none', reason: 'signed-out', playerId: HENDERSON }, 0], 'signed out of ESPN: nothing sent');
  same(await second((x) => { entryIn(x, HENDERSON).playerPoolEntry.lineupLocked = true; }), [{ act: 'none', reason: 'locked', playerId: HENDERSON }, 0], 'their game has started: nothing sent');
  same(await second((x) => { entryIn(x, HENDERSON).playerPoolEntry.rosterLocked = true; }), [{ act: 'none', reason: 'locked', playerId: HENDERSON }, 0], 'ESPN has them roster-locked (as on the Monday the league was read): nothing sent');
  same(await second((x) => { playerIn(x, HENDERSON).droppable = false; }), [{ act: 'none', reason: 'undroppable', playerId: HENDERSON }, 0], 'ESPN says they cannot be dropped: nothing sent');
  same(await second((x) => { x.team.isTransactionLocked = true; }), [{ act: 'none', reason: 'locked-team', playerId: HENDERSON }, 0], 'ESPN has the team locked: nothing sent');
  same(await second((x) => { x.league.settings.draftSettings = { keeperCount: 0, keeperCountFuture: 1 }; }), [{ act: 'keeper', playerId: HENDERSON, out: true }, 0], 'the league turns out to keep players: nothing sent');
  same(await second((x, v) => { v.local.set('allowDrop', false); }), [{ act: 'off' }, 0], 'the popup’s drop switch turned off: nothing runs');
  {
    const x = outWorld();
    cutFrom(x, LOVE);
    const v = makeWorker(x, { stored: ALL_ON });
    v.clock.now = D0;
    await v.send(DROPS_ONLY);
    await runAt(v, D0);
    await v.send({ ...DROPS_ONLY, drops: false, lineups: true });
    await runAt(v, D0 + 25 * HOUR);
    same([v.drops().length, v.cards().length], [0, 1], 'the site stops asking for drops: nobody is looked into again, nobody is dropped');
  }
  same(await second((x) => { x.onCall = (call, { local }) => { if (call.views.includes('mTeam')) local.set('allowDrop', false); }; }),
    [{ act: 'none', reason: 'off', playerId: HENDERSON }, 0], 'the drop switch turned off mid-run: the write asks it again itself, nothing sent');
  same(await second((x) => { x.onCall = (call) => { if (call.views.includes('kona_playercard')) x.projWeek[HENDERSON][17] = 3; }; }).then((r) => r[1]), 1,
    '(a change after the last read is too late — the guard judged what ESPN said when it was asked)');
  same(await second((x) => { let n = 0; x.onCall = (call) => { if (call.views.includes('mRoster') && call.week === '15' && ++n === 1) x.projWeek[HENDERSON][17] = 3; }; }),
    [{ act: 'none', reason: 'has-projection', playerId: HENDERSON }, 0], 'a projection appearing while the write is reading: caught by the write’s own reads, nothing sent');

  // Both switches.
  const na = makeWorker(outWorld(), { stored: { ...ALL_ON, allowDrop: false } });
  await na.send(DROPS_ONLY);
  same([(await na.run()).result, na.calls.length], [{ act: 'off' }, 0], 'the site asks for drops, the popup does not allow: nothing runs, nothing is read');
  for (const v of ['true', 1, {}, null]) {
    const g = makeWorker(outWorld(), { stored: { ...MIRROR, allowDrop: v, allowIr: v } });
    await g.send({ ...DROPS_ONLY, ir: true });
    same([(await g.run()).result, g.calls.length], [{ act: 'off' }, 0], `a stored drop / IR switch of ${JSON.stringify(v)} is off`);
  }
  const noAsk = makeWorker(outWorld(), { stored: ALL_ON });
  noAsk.clock.now = D0;
  await noAsk.send({ ...SET, pickups: false });
  for (const d of [0, 1, 2]) { await runAt(noAsk, D0 + d * 25 * HOUR); await runAt(noAsk, D0 + d * 25 * HOUR + 3 * MIN); }
  same([noAsk.drops().length, noAsk.cards().length, noAsk.irs().length], [0, 0, 0], 'the popup allows drops and IR moves, the site asks for lineups only: nobody is looked into, dropped or moved');

  // A first sighting the worker did not make itself counts for nothing.
  const forged = outWorld();
  cutFrom(forged, LOVE);
  const fw = makeWorker(forged, { stored: { ...ALL_ON, autopilot: { v: 1, cfg: { leagueId: '1241838', season: 2026, teamId: 4 }, ask: { drops: true }, seen: { [HENDERSON]: D0 + 99 * 24 * HOUR } } } });
  same([(await runAt(fw, D0)).result.drop.act, fw.writes().length], ['seen', 0], 'a kept first sighting dated in the future is thrown away: a first reading, nothing sent');
}

// ===========================================================================
// 11. All four in one run: IR move, drop, pickup, lineup — one write at a time
// ===========================================================================
{
  const world = outWorld();
  cutFrom(world, LOVE);                 // an IR slot is open
  hurt(world, BENCH_A, 'OUT');          // a bench player ESPN marks Out
  const w = makeWorker(world, { stored: ALL_ON });
  w.clock.now = D0;
  // Day 0: only drops asked for, so Henderson is first seen and nothing else happens.
  await w.send(DROPS_ONLY);
  same([(await runAt(w, D0)).result.drop.act, w.writes().length], ['seen', 0], 'day 0: the first reading');

  // Day 1: everything asked for.
  w.clock.now = D0 + 25 * HOUR;
  await w.send({ ...SET, drops: true, ir: true });
  const run = await w.run();
  same([run.result.ir.act, run.result.drop.act, run.result.pickup.act, run.result.lineup.act], ['moved', 'dropped', 'added', 'set'],
    'one run: the IR move, the drop, the pickup, the lineup');
  const wr = w.writes();
  same(wr.map((c) => `${c.body.type}:${c.body.items.map((it) => it.type).join('+')}`).map((x, i) => (i === 3 ? x.replace(/(\+LINEUP)+$/, '') : x)),
    ['ROSTER:LINEUP', 'ROSTER:DROP', 'FREEAGENT:ADD', 'ROSTER:LINEUP'], 'four requests, in that order');
  same(wr[0].body.items, [{ playerId: BENCH_A, type: 'LINEUP', fromLineupSlotId: 20, toLineupSlotId: 21 }], '1: the bench player to IR, alone');
  same(wr[1].body, DROP_BODY(HENDERSON), '2: the drop, alone');
  same(wr[2].body.items, [{ playerId: BIG, type: 'ADD', toTeamId: 4 }], '3: the add, alone — never in the same request as the drop');
  ok(wr[3].body.items.every((it) => it.type === 'LINEUP') && wr[3].body.items.some((it) => it.playerId === BIG), '4: the lineup, starting the new player');
  ok(wr.every((c) => new Set(c.body.items.map((it) => it.type)).size === 1), 'no request mixes kinds of item');
  ok(wr.every((c) => c.url === WRITE_URL && c.method === 'POST' && c.body.isLeagueManager === false && c.body.teamId === 4 && c.body.memberId === swidOf(4)),
    'all four to the one address, as himself, on his own team');
  for (let i = 0; i < 3; i++) {
    const between = w.calls.slice(w.calls.indexOf(wr[i]) + 1, w.calls.indexOf(wr[i + 1]));
    ok(between.some((c) => c.host === READ_HOST && c.views.includes('mRoster') && c.views.includes('mTeam')), `the roster is read again between write ${i + 1} and write ${i + 2}`);
  }
  same(w.writes().length, 4, 'four writes in all, none sent twice');
  same([run.irMoves.length, run.drops.length, run.pickups.length], [1, 1, 1], 'a line of history for each');
  const notes = (() => {
    const ctx = { console };
    vm.createContext(ctx);
    for (const f of ['lineup-guard.js', 'lineup-core.js', 'value-core.js', 'pickup-guard.js', 'autopilot.js']) vm.runInContext(src('extension/' + f), ctx);
    return ctx.Autopilot.actionNotes(run, { week: 12, href: 'https://fantasy.espn.com/football/team?leagueId=1241838&teamId=4', when: () => 'Tue 10:00 AM' });
  })();
  same(notes.map((x) => x.title), [
    'Picked up Big Back (RB)', 'Waiver King (RB) is on waivers', 'Dropped TreVeyon Henderson (RB)',
    'Moved Jadarian Price (RB) to IR',
  ], 'and the panel’s lines say what was done');

  // The pickup rule may use a spot the drop freed — on its own rule, in its own request.
  const freed = outWorld();
  cutFrom(freed, LOVE);
  const f = makeWorker(freed, { stored: ALL_ON });
  f.clock.now = D0;
  await f.send(DROPS_ONLY);
  await runAt(f, D0);
  f.clock.now = D0 + 25 * HOUR;
  await f.send({ ...SET, lineups: false, drops: true });
  const rf = await f.run();
  same([rf.result.drop.act, rf.result.pickup], ['dropped', { act: 'skip', reason: 'no-spot' }],
    'a player dropped from IR frees no roster spot (IR was never one): no pickup follows');
  same(f.writes().map((c) => c.body.items.map((it) => it.type).join('+')), ['DROP'], 'one request: the drop');

  // A write that changes the roster is followed by the lineup rule even when the lineup was only just checked.
  const just = makeWorker(makeWorld({ open: true }), { stored: ALL_ON });
  await just.send({ ...SET, pickups: false });
  await just.run();
  just.clock.now = T0 + 90 * 1000;
  await just.send(SET);
  const rj = await just.run(false);
  same([rj.result.pickup.act, rj.result.lineup && rj.result.lineup.act], ['added', 'set'],
    'the lineup was checked 90 seconds ago, then a pickup lands: the lineup rule runs again at once');
}

// ===========================================================================
// 11b. One league at a time: a page of another league that asks for nothing
// ===========================================================================
{
  const w = makeWorker(makeWorld({ open: true }), { stored: ALL_ON });
  await w.send(SET);
  same((await w.run()).result.pickup.act, 'added', '(his league is running: one pickup made)');
  const HERE = { leagueId: '1241838', season: 2026, teamId: 4 };
  same((await w.send({ type: 'AUTOPILOT_STATE' })).data.cfg, HERE, 'what the page is shown names the league and team it is about');

  const other = await w.send({ ...SET, leagueId: '777', teamId: 2, lineups: false, pickups: false });
  same([other.ok, other.data.cfg, other.data.ask, other.data.pickups, other.data.memory],
    [true, { leagueId: '777', season: 2026, teamId: 2 }, NONE_ASKED, [], null],
    'another league’s page, asking for nothing: answered about that league — nothing asked, nothing done');
  const kept = w.local.get('autopilot');
  same([kept.cfg, kept.ask.lineups, kept.ask.pickups, kept.pickups.length], [HERE, true, true, 1], 'and the league that is running is left exactly as it was');
  ok([...w.held.keys()].includes('ff-tick'), 'its alarms too');

  const took = await w.send({ ...SET, leagueId: '777', teamId: 2, pickups: false });
  same([took.data.cfg.leagueId, took.data.ask.lineups, took.data.pickups], ['777', true, []], 'that league asks for something: it takes over, and nothing kept for the old one carries over');
  same(w.local.get('autopilot').cfg.leagueId, '777', 'one league at a time');
  await w.send({ ...SET, leagueId: '777', teamId: 2, lineups: false, pickups: false });
  same([w.local.get('autopilot').ask, [...w.held.keys()]], [NONE_ASKED, []], 'the running league turning everything off is obeyed: nothing asked, no alarms');
}

// ===========================================================================
// 12. The worker's source
// ===========================================================================
{
  const code = BACKGROUND.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  same((code.match(/method: 'POST'/g) || []).length, 1, 'one POST in the whole worker');
  same((code.match(/postTransaction\(/g) || []).length, 5, 'reached from four places: the lineup write, the pickup write, the drop and the IR move');
  same((code.match(/DropGuard\.check\(/g) || []).length, 1, 'the drop body comes from the drop guard, in one place');
  same((code.match(/IrGuard\.check\(/g) || []).length, 1, 'the IR move body comes from the IR guard, in one place');
  same([(code.match(/dropPlayer\(/g) || []).length, (code.match(/moveIr\(/g) || []).length], [2, 2], 'dropPlayer and moveIr are each called from one place: the autopilot run');
  ok(!/dropPlayer|moveIr|addFreeAgent/.test(code.slice(code.indexOf('const HANDLERS'))), 'and none of them from a message handler');
  ok(!/type: '(DROP|ADD|LINEUP)'/.test(code.replace(/items: \[\{ type: '(DROP|ADD|IR)', playerId: \w+(\.playerId)?(, toSlotId: m\.toSlotId)? \}\]/g, '').replace(/type: 'LINEUP', playerId: m\.playerId, fromSlotId/g, '')),
    'the worker builds no transaction item itself: only the requests it hands its own guards');
  same((code.match(/PickupGuard\.check\(/g) || []).length, 1, 'the pickup body comes from the guard, in one place');
  same((code.match(/addFreeAgent\(/g) || []).length, 2, 'addFreeAgent is called from one place: the autopilot run');
  ok(!/addFreeAgent/.test(code.slice(code.indexOf('const HANDLERS'))), 'and from no message handler');
  ok(!/setInterval|setTimeout/.test(code), 'no timers held in memory: only chrome.alarms');
  ok(/chrome\.alarms\.onAlarm\.addListener/.test(code) && /chrome\.runtime\.onStartup\.addListener/.test(code)
    && /chrome\.runtime\.onInstalled\.addListener/.test(code), 'alarm, start-up and install listeners are registered');
  const manifest = JSON.parse(src('extension/manifest.json'));
  same(manifest.permissions, ['storage', 'cookies', 'alarms'], 'one new permission: alarms');
  same(manifest.host_permissions, ['https://lm-api-reads.fantasy.espn.com/*', 'https://lm-api-writes.fantasy.espn.com/*'], 'no new hosts');
  same(manifest.version, '0.6.0', 'version 0.6.0');
  // The popup: a second switch, off by default.
  const popup = src('extension/popup.html');
  ok(/id="pickup"[^>]*role="switch"[^>]*aria-checked="false"/.test(popup.replace(/\s+/g, ' ')), 'the popup’s pickup switch starts off');
  ok(/allowPickup/.test(src('extension/popup.js')), 'and writes the key the worker reads');
  for (const [id, key] of [['drop', 'allowDrop'], ['ir', 'allowIr']]) {
    ok(new RegExp(`id="${id}"[^>]*role="switch"[^>]*aria-checked="false"`).test(popup.replace(/\s+/g, ' ')), `the popup’s ${id} switch starts off`);
    ok(src('extension/popup.js').includes(`'${key}'`) && BACKGROUND.includes(`'${key}'`), `and writes "${key}", the key the worker reads`);
  }
  same((popup.match(/role="switch"/g) || []).length, 4, 'four switches in the popup, one per decision');
  same((popup.slice(popup.indexOf('<body>')).match(/aria-checked="true"/g) || []).length, 0, 'none of them on in the file');
}

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
