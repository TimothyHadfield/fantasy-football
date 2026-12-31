// The phone bridge, WIRED IN: js/season.js's substitution and the bar above it.
//
//   node test-cloud-wiring.mjs            all scenarios
//   node test-cloud-wiring.mjs substitute just that one
//
// `tests/test-cloud.mjs` proves that what goes up comes back down unchanged.
// This suite proves the other half, which is the half that can silently not
// happen: that a phone with no extension actually GETS it, that a desktop with
// one is untouched, and that a site with no Firebase project configured — which
// is the state the repo ships in — behaves exactly as it did before any of this
// existed.
//
// Three things shape how it is written.
//
// 1. EVERY SCENARIO IS ITS OWN CHILD PROCESS. An ES module initialises once per
//    process, and this suite deliberately puts the same modules into opposite
//    states: js/bridge.js decides whether there is a browser to listen to at
//    import time, and js/cloud.js holds one injected transport. Two scenarios
//    in one process would be two scenarios watching each other's globals. Every
//    page suite here already fans out this way for the same reason.
//
// 2. THE BRIDGE IS SIMULATED AT ITS OWN SEAM, not stubbed away. `js/bridge.js`
//    talks to the extension by `window.postMessage` and believes in it when a
//    HELLO arrives, so the fake below is a window that answers. That means
//    `bridge.isAvailable()`, `espn.leagueRead()`'s routing and season.js's
//    "prefer the extension" test are all the real code, and the only fiction is
//    the extension itself.
//
// 3. THE TWO SOURCES CARRY DIFFERENT NUMBERS. Cloud squads are projected on a
//    10.x scale and live ones on a 50.x scale, and the two leagues have
//    different names. So "it served the cloud" is a claim about which numbers
//    reached the page, not about which function was called — a test that only
//    counted calls would pass just as happily against a substitution that
//    fetched the right thing and then drew the wrong one.

import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { REPO, moduleUrl, repoFile } from './repo.mjs';

// =========================================================================
// SCORING
// =========================================================================

const results = [];
let pass = 0;
const fails = [];

const ok = (msg, cond, extra = '') => {
  if (cond) { pass++; results.push(`   ok ${msg}`); }
  else { fails.push(`${msg}${extra ? ` — ${String(extra).slice(0, 300)}` : ''}`); results.push(`   FAIL ${msg}${extra ? ` — ${String(extra).slice(0, 300)}` : ''}`); }
};
const eq = (a, b, msg) => ok(msg, Object.is(a, b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const near = (a, b, msg, tol = 0.05) =>
  ok(msg, typeof a === 'number' && Math.abs(a - b) <= tol, `got ${a}, want ~${b}`);

// =========================================================================
// THE FIXTURE
// =========================================================================
//
// Small on purpose — four teams, three weeks — because what is being tested is
// which SOURCE the numbers came from, and nothing here is about size. The
// shapes are exact: the roster payloads below are fed through the REAL
// `season.fetchWeekRosters`, so what gets synced is literally what the site
// would have synced rather than a hand-written approximation of it. A
// hand-written one is how a suite ends up asserting that the test file agrees
// with itself.

const TEAMS = [
  { id: 1, name: 'Tim', teamName: 'The Aardvarks', abbrev: 'AAR' },
  { id: 2, name: 'Ben', teamName: 'Benned For Life', abbrev: 'BEN' },
  { id: 3, name: 'Cal', teamName: 'Calamity', abbrev: 'CAL' },
  { id: 4, name: 'Dee', teamName: 'Deep Threats', abbrev: 'DEE' },
];
const WEEKS = [1, 2, 3];
const PLAYED_THROUGH = 2;      // weeks 1 and 2 have scores; week 3 has not
// What a sync publishes: the regular season AND the playoff weeks, asked for by
// number because bracket games do not exist until seeding. Four teams and no
// playoff setting is a four-team field — two rounds — so weeks 4 and 5.
const SYNCED_WEEKS = [1, 2, 3, 4, 5];

// Nine starters then six on the bench, which is the shape every page assumes.
const SLOTS = [0, 2, 2, 4, 4, 6, 23, 16, 17, 20, 20, 20, 20, 20, 20];
const POS = [1, 2, 2, 3, 3, 4, 2, 16, 5, 2, 3, 1, 4, 3, 2];  // ESPN position ids

/**
 * One ESPN league payload with rosters, at whichever scale is asked for.
 *
 * `scale` is the whole trick: 10 for the copy that gets synced, 50 for the copy
 * ESPN is serving live. Any number the pages show can then be traced to one
 * source or the other without asking the code which path it took.
 */
// OUT FOR THE SEASON (2026-10-14). Off unless a scenario turns it on, so every
// other scenario's request counts are what they were. On: three men are out —
// ESPN says 114 is out for the season, 213 is back on 10/25, and says nothing
// usable about 312 (no `injuryDetails`), so he is "not known".
let OUT_MEN = false;
const OUT_STATUS = { 114: 'INJURY_RESERVE', 213: 'OUT', 312: 'INJURY_RESERVE' };
const OUT_DETAILS = {
  114: { expectedReturnDate: [2027, 2, 15], outForSeason: true, type: 'Knee - ACL' },
  213: { expectedReturnDate: [2026, 10, 25], outForSeason: false, type: 'Ankle' },
};

/** `kona_playercard` for the ids in a filterIds filter, in ESPN's shape. */
function cardPayload(filter) {
  const ids = (filter && filter.players && filter.players.filterIds && filter.players.filterIds.value) || [];
  return {
    players: ids.map((id) => ({
      id, onTeamId: Math.floor(id / 100), status: 'ONTEAM',
      player: {
        id, fullName: `Player ${id}`, injured: true, injuryStatus: OUT_STATUS[id] || 'ACTIVE',
        ...(OUT_DETAILS[id] ? { injuryDetails: OUT_DETAILS[id] } : {}),
      },
    })),
  };
}

function rosterPayload(week, scale, leagueName) {
  return {
    settings: { name: leagueName, size: TEAMS.length, rosterSettings: { lineupSlotCounts: { 0: 1, 2: 2, 4: 2, 6: 1, 23: 1, 16: 1, 17: 1, 20: 6 } } },
    status: { currentMatchupPeriod: week },
    members: [],
    teams: TEAMS.map((t) => ({
      id: t.id,
      name: t.teamName,
      abbrev: t.abbrev,
      roster: {
        entries: SLOTS.map((slot, i) => ({
          playerId: t.id * 100 + i,
          lineupSlotId: slot,
          playerPoolEntry: {
            player: {
              fullName: `${t.abbrev} Player ${i}`,
              defaultPositionId: POS[i],
              proTeamId: (i % 30) + 1,
              injuryStatus: (OUT_MEN && OUT_STATUS[t.id * 100 + i]) || 'ACTIVE',
              ownership: { percentOwned: 50 + i },
              stats: [
                { scoringPeriodId: week, statSourceId: 1, statSplitTypeId: 1, appliedTotal: scale + i + week * 0.1 },
                ...(week <= PLAYED_THROUGH
                  ? [{ scoringPeriodId: week, statSourceId: 0, statSplitTypeId: 1, appliedTotal: scale + i + 1 }]
                  : []),
                { seasonId: 2026, statSourceId: 1, statSplitTypeId: 0, appliedTotal: (scale + i) * 13 },
              ],
            },
          },
        })),
      },
    })),
  };
}

/** The free-agent payload `fetchFreeAgents` reads, in the shape it comes in. */
function wirePayload(week, scale, count = 6) {
  return {
    players: Array.from({ length: count }, (_, i) => ({
      player: {
        id: 9000 + i,
        fullName: `Free Agent ${i}`,
        defaultPositionId: POS[i % POS.length],
        proTeamId: (i % 30) + 1,
        injuryStatus: 'ACTIVE',
        ownership: { percentOwned: 30 - i },
        stats: [
          { scoringPeriodId: week, statSourceId: 1, statSplitTypeId: 1, appliedTotal: scale - i },
          { seasonId: 2026, statSourceId: 1, statSplitTypeId: 0, appliedTotal: (scale - i) * 13 },
        ],
      },
    })),
  };
}

/** The matchup payload `fetchSchedule` and `fetchSeasonData` read. */
function matchupPayload(scale, leagueName) {
  const schedule = [];
  for (const week of WEEKS) {
    const pairs = week === 1 ? [[1, 2], [3, 4]] : week === 2 ? [[1, 3], [2, 4]] : [[1, 4], [2, 3]];
    for (const [home, away] of pairs) {
      const played = week <= PLAYED_THROUGH;
      schedule.push({
        matchupPeriodId: week,
        home: { teamId: home, totalPoints: played ? scale * 10 + home : 0 },
        away: { teamId: away, totalPoints: played ? scale * 10 + away + 3 : 0 },
      });
    }
  }
  return {
    settings: { name: leagueName, size: TEAMS.length, rosterSettings: { lineupSlotCounts: { 0: 1, 2: 2, 4: 2, 6: 1, 23: 1, 16: 1, 17: 1, 20: 6 } } },
    status: { currentMatchupPeriod: PLAYED_THROUGH + 1 },
    members: [],
    teams: TEAMS.map((t) => ({ id: t.id, name: t.teamName, abbrev: t.abbrev, roster: { entries: [] } })),
    schedule,
  };
}

const CLOUD = { scale: 10, name: 'The Synced League' };
const LIVE = { scale: 50, name: 'The Live League' };
const LEAGUE_ID = '476225250';
const SEASON = 2026;

// =========================================================================
// A FAKE FIRESTORE
// =========================================================================
//
// Deliberately the same shape as the one in tests/test-cloud.mjs: six methods,
// every document JSON round-tripped on the way in and out so nothing survives
// by shared reference. It counts reads, because "with the extension present,
// the cloud is not read" is one of the two claims this whole suite exists to
// make, and a count is the only way to assert it — a substitution that read the
// cloud and then discarded the answer would look identical from the outside.

// The fake user is the league's owner. The repo pins a real ownerUid in
// DEFAULT_CONFIG, and cloud.js refuses any other account before it writes, so a
// made-up uid here would be turned away as a stranger.
const OWNER_UID = (readFileSync(repoFile('js/cloud.js'), 'utf8')
  .match(/ownerUid:\s*'([^']*)'/) || [])[1] || 'uid-tim';

// `arrivesAfter`: the session of an earlier visit being restored — nobody is
// signed in when the page first asks, and `user` arrives that many milliseconds
// later, which is how the real SDK always answers.
function makeFake({ user = { uid: OWNER_UID, email: 'tim@example.com', name: 'Tim' }, arrivesAfter = null } = {}) {
  const docs = new Map();
  const log = { reads: 0, writes: 0, paths: [], readPaths: [] };
  let here = arrivesAfter == null ? user : null;
  return {
    docs,
    log,
    user,
    async signIn() { return user; },
    async signOut() { /* nothing to do */ },
    currentUser() { return here; },
    onAuth(cb) {
      if (arrivesAfter == null) cb(user);
      else setTimeout(() => { here = user; cb(user); }, arrivesAfter);
      return () => {};
    },
    async getDoc(p) {
      log.reads++;
      log.readPaths.push(p);
      const raw = docs.get(p);
      return raw === undefined ? null : JSON.parse(raw);
    },
    async setDoc(p, data) {
      log.writes++;
      log.paths.push(p);
      docs.set(p, JSON.stringify(data));
    },
  };
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Backdate a sync, per shape.
 *
 * The point of the exercise: cloud.js calls the wire stale after a DAY and the
 * squads after a WEEK, so a three-day-old sync is one of each. Nothing else in
 * the suite can prove that the two thresholds are really separate, because a
 * fresh sync satisfies both and a month-old one fails both.
 */
function backdate(fake, ages) {
  const p = `leagues/${LEAGUE_ID}/seasons/${SEASON}`;
  const meta = JSON.parse(fake.docs.get(p));
  const iso = (ms) => new Date(Date.now() - ms).toISOString();
  meta.syncedShapes = {
    rosters: iso(ages.rosters),
    wire: iso(ages.wire),
    schedule: iso(ages.schedule),
  };
  meta.syncedAt = meta.syncedShapes.rosters;
  fake.docs.set(p, JSON.stringify(meta));
}

// =========================================================================
// STANDING IN FOR ESPN
// =========================================================================

/**
 * A counting `fetch` that answers as ESPN.
 *
 * Installed in every scenario, including the ones where ESPN must NOT be
 * asked: there, the count staying at zero IS the assertion. It answers rather
 * than throwing so that a test which accidentally lets a request through fails
 * on the numbers it drew, which names the defect, instead of on an exception,
 * which only says something went wrong somewhere.
 */
function installFetch(scale, name) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    calls.push(u);
    const week = Number((u.match(/scoringPeriodId=(\d+)/) || [])[1] || 0);
    if (/kona_playercard/.test(u)) {
      let filter = null;
      try { filter = JSON.parse((opts && opts.headers && opts.headers['x-fantasy-filter']) || 'null'); } catch { /* none */ }
      calls.filters = (calls.filters || []).concat([filter]);
      const card = cardPayload(filter);
      return { ok: true, status: 200, async json() { return card; } };
    }
    const body = /kona_player_info/.test(u)
      ? wirePayload(week || 1, scale)
      : week || /mRoster/.test(u)
        ? rosterPayload(week || 1, scale, name)
        : matchupPayload(scale, name);
    return { ok: true, status: 200, async json() { return body; } };
  };
  return calls;
}

/** What the extension would answer, for one request. Shared by both fakes. */
function bridgeAnswer(req, scale, name) {
  if (req.type === 'PING') return { version: 'test' };
  if (req.type === 'GET_CONFIG') return { leagueId: LEAGUE_ID };
  if (req.type === 'PROBE') {
    return {
      leagueId: LEAGUE_ID, season: SEASON, name, teamCount: TEAMS.length,
      teams: TEAMS.map((t) => ({ id: t.id, name: t.name })),
    };
  }
  if (req.type === 'SEASON') {
    return { settings: { proTeams: [{ id: 1, byeWeek: 5 }, { id: 2, byeWeek: 6 }] } };
  }
  if (req.type === 'LEAGUE') {
    const views = req.views || [];
    if (views.includes('kona_playercard')) return cardPayload(req.filter);
    if (views.includes('kona_player_info')) return wirePayload(req.scoringPeriodId || 1, scale);
    if (req.scoringPeriodId || views.includes('mRoster')) return rosterPayload(req.scoringPeriodId || 1, scale, name);
    return matchupPayload(scale, name);
  }
  return null;
}

/**
 * A bare window that answers as the bridge extension.
 *
 * MUST be installed before js/bridge.js is first imported: that module decides
 * once, at import, whether there is a window to listen to at all. Everything
 * after that is the real bridge — the HELLO below is what makes
 * `bridge.isAvailable()` true, and the replies are what `espn.leagueRead()`
 * routes through when it is.
 */
function installBridge(scale, name) {
  const handlers = [];
  const calls = [];
  const win = {
    location: { origin: 'http://localhost', href: 'http://localhost/' },
    addEventListener(type, fn) { if (type === 'message') handlers.push(fn); },
    removeEventListener() {},
    postMessage(msg) {
      if (!msg || msg.source !== 'ff-site') return;
      const req = msg.request || {};
      calls.push(req.type);
      const data = bridgeAnswer(req, scale, name);
      queueMicrotask(() => deliver({ source: 'ff-ext', id: msg.id, ok: true, data }));
    },
  };
  globalThis.window = win;
  function deliver(payload) {
    for (const fn of handlers) fn({ source: win, data: payload });
  }
  return { calls, hello: () => deliver({ source: 'ff-ext', type: 'HELLO', version: 'test' }) };
}

/**
 * The same extension, attached to a real (linkedom) window so a whole page can
 * be booted with it. The page needs its own window for everything else, so the
 * bare one above cannot be used here.
 */
function attachBridge(window, scale, name) {
  const calls = [];
  window.postMessage = (msg) => {
    if (!msg || msg.source !== 'ff-site') return;
    const req = msg.request || {};
    calls.push(req.type);
    const data = bridgeAnswer(req, scale, name);
    queueMicrotask(() => {
      const ev = new window.Event('message');
      ev.data = { source: 'ff-ext', id: msg.id, ok: true, data };
      ev.source = window;
      window.dispatchEvent(ev);
    });
  };
  return calls;
}

// =========================================================================
// SHARED SETUP
// =========================================================================

/**
 * Put a full season into the fake cloud, exactly the way the desktop would.
 *
 * Through the real `buildCloudPayload` and the real `syncUp`, against a fetch
 * answering as ESPN. Hand-writing documents into the store instead would test
 * that `readDown` can read what this file writes, which is not a fact about
 * the site.
 */
async function seedCloud(cloud, espn, season, fake, byes = null) {
  const calls = installFetch(CLOUD.scale, CLOUD.name);
  espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
  cloud.configure({ transport: fake });
  const payload = await season.buildCloudPayload();
  if (byes) payload.byes = byes;
  const res = await cloud.syncUp(LEAGUE_ID, SEASON, payload, {});
  return { res, calls, payload };
}

// =========================================================================
// SCENARIOS
// =========================================================================

const SCENARIOS = {};

// -------------------------------------------------------------- substitute
//
// The load-bearing one. No extension, a sync sitting in the cloud, and the
// claim is that every fetcher in js/season.js serves it without asking ESPN
// for anything at all.

SCENARIOS.substitute = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));

  const fake = makeFake();
  const seeded = await seedCloud(cloud, espn, season, fake, { 1: 5 });
  ok('the desktop published a season', seeded.res.ok, seeded.res.reason);
  eq(seeded.payload.rosters.size, SYNCED_WEEKS.length, 'every week of squads went up, playoff weeks included');
  eq(seeded.payload.wire.size, SYNCED_WEEKS.length, 'and every week of the wire with it');
  ok('the whole span went, not just this week',
    [...seeded.payload.rosters.keys()].join(',') === SYNCED_WEEKS.join(','),
    [...seeded.payload.rosters.keys()].join(','));

  // Three days old: past the wire's one-day limit, well inside the squads'
  // week. This is the case the two thresholds exist to tell apart.
  backdate(fake, { rosters: 3 * DAY, wire: 3 * DAY, schedule: 3 * DAY });

  // From here ESPN must not be touched. The counter starts again at zero and
  // the payloads it would answer with are the LIVE ones, so anything that
  // slipped through would show up as a 50-point projection.
  const espnCalls = installFetch(LIVE.scale, LIVE.name);
  fake.log.reads = 0;

  // --- rosters, the whole span ---------------------------------------------
  const seen = [];
  const weekTeams = await season.fetchWeeksRosters(WEEKS, {
    onProgress: (done, total, week) => seen.push([done, total, week]),
  });
  eq(espnCalls.length, 0, 'ZERO ESPN calls: the span came out of the cloud');
  eq(weekTeams.size, WEEKS.length, 'every week came back');
  eq(weekTeams.get(1).length, TEAMS.length, 'with every squad in it');
  near(weekTeams.get(1)[0].players[0].projected, CLOUD.scale + 0 + 0.1,
    'and the numbers are the synced ones, not ESPN\'s');
  eq(seen.length, WEEKS.length, 'progress was reported for every week');
  eq(seen[seen.length - 1][0], seen[seen.length - 1][1],
    'and it reached the end, so a page\'s progress line clears');

  // The views cloud.js strips on the way up and rebuilds on the way down. A
  // page that got `players` and no `starters` would render an empty lineup.
  const t1 = weekTeams.get(1)[0];
  eq(t1.starters.length, 9, 'the starters view came back');
  eq(t1.bench.length, 6, 'and the bench with it');
  ok('the team totals came back as numbers', typeof t1.projectedTotal === 'number', t1.projectedTotal);

  // --- one week on its own --------------------------------------------------
  const one = await season.fetchWeekRosters(2);
  eq(espnCalls.length, 0, 'a single week is served from the cloud too');
  eq(one.week, 2, 'for the week that was asked for');
  near(one.teams[0].players[0].projected, CLOUD.scale + 0 + 0.2, 'with that week\'s synced numbers');

  // --- the schedule ---------------------------------------------------------
  const sched = await season.fetchSchedule();
  eq(espnCalls.length, 0, 'and so is the schedule');
  eq(sched.leagueName, CLOUD.name, 'it is the synced league');
  ok('byWeek came back as a Map, which is what every page indexes into',
    sched.byWeek instanceof Map, typeof sched.byWeek);
  eq(sched.byWeek.get(1).length, 2, 'with that week\'s games in it');
  eq(sched.weeks.length, WEEKS.length, 'and the full week list');
  ok('a played week is marked played', sched.byWeek.get(1)[0].played === true);
  ok('and an unplayed one is not', sched.byWeek.get(3)[0].played === false);

  // The Backup line's two reads (js/season.js): weeks 1 and 2 are played, week 1 stored without `gameTeam`.
  {
    const had = globalThis.localStorage;
    const cfg = espn.getConfig();
    const mem = new Map([[`ff.weeks.1.${cfg.leagueId}.${cfg.season}.1`, JSON.stringify({
      v: 1, at: Date.now(), final: true, finalAt: Date.now(), byesKnown: true, sig: '', teams: [{ id: 1, players: [{ playerId: 101, actual: 5 }] }] })]]);
    globalThis.localStorage = {
      getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
      key: (n) => [...mem.keys()][n] ?? null, get length() { return mem.size; },
    };
    const held = mem.get([...mem.keys()][0]);
    await season.fetchBackLines(new Map([[1, [101]], [2, [101]]]));
    eq(espnCalls.length, 0, 'the Backup line reads nothing on a synced copy');
    await season.refreshStoredWeeks([1, 2]);
    eq([espnCalls.length, mem.get([...mem.keys()][0]) === held, mem.size].join(), '0,true,1', 'and re-reads no stored week, and marks none');
    globalThis.localStorage = had;
  }

  // Two callers, two objects: the cache is shared and must not be shareable.
  const again = await season.fetchSchedule();
  ok('each caller gets its own games, so one cannot poison the next',
    again.games[0] !== sched.games[0]);

  // --- the stats page's season ---------------------------------------------
  const seasonData = await season.fetchSeasonData();
  eq(espnCalls.length, 0, 'the stats page\'s season is built from the cloud too');
  eq(seasonData.isDemo, false, 'and it is not demo data');
  eq(seasonData.games.length, 4, 'two played weeks, two games each');
  ok('every game carries a projection re-read from the synced squads',
    seasonData.games.every((g) => g.homeProjected > 0 && g.awayProjected > 0),
    JSON.stringify(seasonData.games[0]));
  eq(seasonData.name, CLOUD.name, 'named as the synced league');

  // --- one read for all of it ----------------------------------------------
  // 1 index + 5 roster weeks (3 regular, 2 playoff) + 1 schedule. Four
  // fetchers ran; if each had asked the cloud for itself this would be four
  // times as many.
  eq(fake.log.reads, 7, 'the whole page load cost seven document reads');

  // --- the ages the bar draws ----------------------------------------------
  const src = await season.cloudSource();
  ok('the bar can see where the numbers came from', Boolean(src), 'cloudSource() was null');
  eq(src.ages.wire.stale, true, 'a three-day-old WIRE is reported stale');
  eq(src.ages.rosters.stale, false, 'while squads of exactly the same age are not');
  eq(src.ages.schedule.stale, false, 'nor the schedule');
  eq(src.ages.rosters.described, '3 days ago', 'and the age is in words, not a timestamp');
  ok('the raw age is there too, for anything that wants to decide for itself',
    src.ages.wire.ageMs > DAY, src.ages.wire.ageMs);

  // Nine days: now BOTH are stale, which is what turns the whole bar red.
  backdate(fake, { rosters: 9 * DAY, wire: 9 * DAY, schedule: 9 * DAY });
  const status = await cloud.cloudStatus(LEAGUE_ID, SEASON);
  eq(status.ages.rosters.stale, true, 'squads past a week are stale as well');
  eq(status.ages.wire.stale, true, 'and the wire the more so');
};

// ------------------------------------------------------------- bridge-wins
//
// The other half of the same decision. With the extension present the cloud is
// not preferred, and — the part that needs a counter to prove — it is not even
// asked.

SCENARIOS['bridge-wins'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));

  // Seed while there is no bridge, which is how it happens in life: the sync
  // is already up there from an earlier sitting.
  const fake = makeFake();
  const seeded = await seedCloud(cloud, espn, season, fake);
  ok('a season is sitting in the cloud', seeded.res.ok, seeded.res.reason);

  // Now the extension turns up. js/bridge.js was imported above with no
  // window, so this scenario proves the negative rather than the positive —
  // see `bridge-live` for the same claim with the bridge really routing.
  const before = fake.log.reads;
  const espnCalls = installFetch(LIVE.scale, LIVE.name);
  const bridge = await import(moduleUrl('js/bridge.js'));
  eq(bridge.isAvailable(), false, 'no extension in this process');

  const weekTeams = await season.fetchWeeksRosters(WEEKS);
  ok('with no extension the synced copy is served', weekTeams.size === WEEKS.length);
  near(weekTeams.get(1)[0].players[0].projected, CLOUD.scale + 0.1, 'and it is the synced numbers');
  eq(espnCalls.length, 0, 'and ESPN was not asked');
  ok('which cost document reads', fake.log.reads > before);
};

// ------------------------------------------------------------- bridge-live
//
// The real thing: a window that answers as the extension, so
// `bridge.isAvailable()` is true and `espn.leagueRead()` routes through it.

SCENARIOS['bridge-live'] = async () => {
  const ext = installBridge(LIVE.scale, LIVE.name);

  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));
  const bridge = await import(moduleUrl('js/bridge.js'));

  const fake = makeFake();
  const seeded = await seedCloud(cloud, espn, season, fake);
  ok('a season is in the cloud, and a good one', seeded.res.ok, seeded.res.reason);

  ext.hello();
  eq(bridge.isAvailable(), true, 'the extension announced itself');

  const espnCalls = installFetch(LIVE.scale, LIVE.name);
  fake.log.reads = 0;
  ext.calls.length = 0;

  const weekTeams = await season.fetchWeeksRosters(WEEKS);
  eq(weekTeams.size, WEEKS.length, 'the span came back');
  near(weekTeams.get(1)[0].players[0].projected, LIVE.scale + 0.1,
    'and it is ESPN\'s live numbers, not the synced ones');
  eq(fake.log.reads, 0, 'THE CLOUD WAS NOT READ AT ALL — not preferred, not even asked');
  ok('it went through the extension', ext.calls.filter((c) => c === 'LEAGUE').length >= WEEKS.length,
    ext.calls.join(','));
  eq(espnCalls.length, 0, 'so no direct fetch was needed either');

  const sched = await season.fetchSchedule();
  eq(sched.leagueName, LIVE.name, 'the schedule is live too');
  eq(fake.log.reads, 0, 'and still nothing read from the cloud');

  const one = await season.fetchWeekRosters(3);
  near(one.teams[0].players[0].projected, LIVE.scale + 0.3, 'a single week is live as well');
  eq(fake.log.reads, 0, 'still nothing');

  // And the bar's own question, answered the same way.
  const src = await season.cloudSource();
  eq(src, null, 'so the bar is told there is no synced source in play');
  eq(fake.log.reads, 0, 'asking that cost nothing either');
};

// ---------------------------------------------------------------- no-cloud
//
// The state the repo shipped in until Tim's project existed, and the one that
// has to be boring: with no project, js/cloud.js is inert and nothing about
// season.js is different from what it was before any of this was written.
// The repo now carries a real project (2026-09-16), so the blank config is
// made here rather than assumed — the "Turn it off" route in
// docs/firebase-setup.md is exactly this, and it must keep working.

SCENARIOS['no-cloud'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));

  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  eq(cloud.isConfigured(), false, 'with the four strings blanked, no Firebase project is configured');

  const calls = installFetch(LIVE.scale, LIVE.name);
  espn.configure({ leagueId: LEAGUE_ID, season: SEASON });

  const sched = await season.fetchSchedule();
  eq(sched.leagueName, LIVE.name, 'the schedule still comes from ESPN');
  ok('through a real request', calls.length === 1, calls.join(','));

  const weekTeams = await season.fetchWeeksRosters(WEEKS);
  eq(weekTeams.size, WEEKS.length, 'and so do the squads');
  const byeReads = calls.filter((u) => /proTeamSchedules_wl/.test(u)).length;
  eq(calls.length - byeReads, 1 + WEEKS.length, 'at exactly one request per week, as always');
  eq(byeReads, 1, 'plus ONE bye-week read for the whole span (the bye rule), not one per week');
  near(weekTeams.get(2)[0].players[0].projected, LIVE.scale + 0.2, 'with ESPN\'s numbers');

  const src = await season.cloudSource();
  eq(src, null, 'there is no synced source');

  // Not configured means NOT ON THE NETWORK. Every one of these has to be a
  // decision made locally, or a site with no project would be making a round
  // trip on every page load to be told so.
  const before = calls.length;
  const down = await cloud.readDown(LEAGUE_ID, SEASON, {});
  eq(down.ok, false, 'readDown refuses without a project');
  eq(down.rosters instanceof Map, true, 'and still hands back the shapes a page reaches for');
  eq(down.ages.wire.stale, true, 'with "never synced" reported as stale, which is the truth');
  const up = await cloud.syncUp(LEAGUE_ID, SEASON, {}, {});
  eq(up.ok, false, 'syncUp refuses too');
  eq(calls.length, before, 'and none of that touched the network');

  // Demo is refused on its own account, whatever else is true.
  const demo = await cloud.syncUp('demo', SEASON, { leagueName: 'Demo' }, {});
  eq(demo.ok, false, 'demo data is never synced');
};

// -------------------------------------------------------------- page-synced
//
// The whole thing, end to end, through a real page: index.html with its real
// modules, no extension, a league saved from an earlier visit and a season
// sitting in the cloud. This is where the connection bar is asserted, because
// the bar's sentence is the only thing on a phone that says these numbers are
// a copy and how old it is.

SCENARIOS['page-synced'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));

  // Three men out (2026-10-14), so ESPN's out-for-season flag has to ride the
  // synced copy for the page to have it.
  OUT_MEN = true;
  const fake = makeFake();
  const seeded = await seedCloud(cloud, espn, season, fake);
  ok('a season was published', seeded.res.ok, seeded.res.reason);
  eq(seeded.calls.filter((u) => /kona_playercard/.test(u)).length, 1,
    'OUT FOR THE SEASON: the sync asked ESPN once for the out men\'s injury details');
  backdate(fake, { rosters: 3 * DAY, wire: 3 * DAY, schedule: 3 * DAY });

  const { document, store } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 1 },
    espnScale: LIVE,           // anything ESPN answers with would be wrong here
  });

  const bar = document.getElementById('connBar');
  const text = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('the connection bar rendered', text.length > 10, text);
  ok('IT SAYS THE NUMBERS ARE A COPY, in words', /synced copy/i.test(text), text);
  ok('and that they are not live', /not live/i.test(text), text);
  // This harness has no touch screen, so it is the computer (Tim, 2026-10-21).
  ok('ON A COMPUTER it blames the extension, not a phone',
    !/phone/i.test(text.split(/squads/i)[0]) && /extension is not answering/i.test(text), text);
  ok('it names the league that was synced', text.includes(CLOUD.name), text);
  ok('and how old the squads are', /squads 3 days ago/i.test(text), text);
  ok('THE WIRE IS CALLED OUT SEPARATELY, being stale at the same age',
    /waiver wire 3 days ago .* out of date/i.test(text) || /waiver wire 3 days ago/i.test(text), text);
  ok('the wire is marked out of date and the squads are not',
    /out of date/i.test(text) && !/squads 3 days ago . out of date/i.test(text), text);
  ok('the bar is not claiming a live connection', !/^connected to/i.test(text), text);

  const chips = bar ? bar.querySelectorAll('.conn-chip.is-stale').length : 0;
  eq(chips, 1, 'exactly one age is drawn as stale — the wire, not the squads');

  // Three days is inside the squads' week, so the bar is green rather than red.
  eq(bar.className, 'conn ok', 'and the bar itself is not in its loud state yet');

  // The page itself: it left demo behind and the numbers on screen are the
  // synced ones. The badge is the page's own claim about which it is showing,
  // so it is the right thing to read — the word "Demo" also appears in the
  // source toggle, which is a control rather than a statement.
  const badge = document.getElementById('modeBadge');
  eq(badge && badge.textContent, 'Live', 'the page left demo data behind');
  const body = document.body.textContent.replace(/\s+/g, ' ');
  ok('and it is the synced league on screen', body.includes(CLOUD.name), body.slice(0, 300));
  ok('with real rows drawn from it', document.querySelectorAll('tbody td').length > 10,
    String(document.querySelectorAll('tbody td').length));

  // And nothing was asked of ESPN to draw any of it.
  eq(store.espnCalls.length, 0, 'the page made no ESPN requests at all');

  // OUT FOR THE SEASON on the synced copy: the flags are there, and asking for
  // them asked ESPN for nothing — no kona_playercard, no anything (rule 20).
  {
    const wk = await season.fetchWeekRosters(3);
    const man = (id) => wk.teams.flatMap((t) => t.players).find((p) => String(p.playerId) === String(id));
    eq(store.espnCalls.filter((u) => /kona_playercard/.test(u)).length, 0,
      'OUT FOR THE SEASON: the synced copy made no kona_playercard request');
    eq(store.espnCalls.length, 0, 'nor any other ESPN request to get them');
    eq(man(114) && man(114).injuryDetails && man(114).injuryDetails.outForSeason, true,
      'and still has ESPN\'s flag: 114 is out for the season');
    eq(man(213) && man(213).injuryDetails && man(213).injuryDetails.outForSeason, false,
      'and 213 is not (back 2026-10-25)');
  }

  // The main menu's list says this league came from the synced copy, which is
  // what stops "Add a league" asking ESPN from the phone (rule 20).
  eq((JSON.parse(store.saved.get('ff.leagues') || '{}')).source, 'cloud', 'and the main menu’s list notes that it is the synced copy');
};

// ---------------------------------------------------------------- page-stale
//
// The same page with a nine-day-old sync. Everything below the bar is out of
// date, so the bar stops being a note and becomes a warning.

SCENARIOS['page-stale'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));

  const fake = makeFake();
  await seedCloud(cloud, espn, season, fake);
  backdate(fake, { rosters: 9 * DAY, wire: 9 * DAY, schedule: 9 * DAY });

  const { document } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 1 },
    espnScale: LIVE,
  });

  const bar = document.getElementById('connBar');
  const text = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
  eq(bar.className, 'conn stale', 'THE WHOLE BAR GOES LOUD, not a corner of it');
  ok('it leads with the warning rather than mentioning it in passing',
    /^out of date\b/i.test(text), text);
  ok('it names how old the numbers are', /9 days ago/i.test(text), text);
  ok('and says plainly that nothing on the page is current',
    /nothing on this page is current/i.test(text), text);
  ok('and what to do about it', /on your computer/i.test(text), text);
  ok('both ages are drawn stale now',
    bar.querySelectorAll('.conn-chip.is-stale').length >= 2,
    String(bar.querySelectorAll('.conn-chip.is-stale').length));
};

// ----------------------------------------------------------------- page-plain
//
// The control. No Firebase project (blanked here, as "Turn it off" does): the
// page must be indistinguishable from what it was before any of this existed.

SCENARIOS['page-plain'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  eq(cloud.isConfigured(), false, 'no project configured');

  const { document, store } = await bootPage('index.html', {});

  const bar = document.getElementById('connBar');
  const text = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('the bar still renders', text.length > 10, text);
  ok('it is the ordinary not-connected state', /not connected/i.test(text), text);
  ok('there is still a league ID field', !!document.getElementById('connLeague'));
  ok('and a Connect button', !!document.getElementById('connSync'));
  ok('NOTHING about the cloud is offered', !/sign in with google/i.test(text), text);
  ok('and nothing about syncing', !/send to phone/i.test(text), text);
  ok('no age is claimed', !document.querySelector('.conn-chip'));

  const body = document.body.textContent.replace(/\s+/g, ' ');
  ok('the page drew its demo season as before', /Demo/i.test(body), body.slice(0, 200));
  ok('with real rows in it', document.querySelectorAll('tbody td').length > 10,
    String(document.querySelectorAll('tbody td').length));
  eq(store.espnCalls.length, 0, 'and made no network calls');
  ok('and the main menu’s list is not written by a browser that connected to nothing', !store.saved.has('ff.leagues'));
};

// ---------------------------------------------------------------- connect-box
//
// The bar as somebody new meets it (a new-user test, 2026-12-30): a league
// LINK pasted into the box was sent to ESPN whole, whose refusal read as "this
// league is private" for a public one; the sign-in sentence sat after "try your
// ID:", between the words and the field they lead to; and the line went on
// saying "pick your team" once a team was picked.

SCENARIOS['connect-box'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ transport: makeFake({ user: null }) });
  const { document, store } = await bootPage('index.html', { espnScale: LIVE });
  const $ = (id) => document.getElementById(id);
  const said = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const click = (el) => el.dispatchEvent(new globalThis.Event('click', { bubbles: true }));
  const type = async (text) => {
    $('connLeague').value = text;
    $('connLeague').dispatchEvent(new globalThis.Event('input', { bubbles: true }));
    click($('connSync'));
    // Past the wait for an extension that is not there, and the read after it.
    await new Promise((r) => setTimeout(r, 2000));
  };

  const lead = () => said(document.querySelector('.conn-main'));
  ok('LAPTOP: the sign-in sentence is there', /sign in below to read the copy it sent\./.test(lead()), lead());
  ok('LAPTOP: the sentence before the field is the one that leads into it', /enter the ID of a public one:$/.test(lead()), lead());

  const asked = store.espnCalls.length;
  await type('Tim and friends');
  eq(said(document.querySelector('.conn-err')), 'Enter a league ID or ESPN link.', 'words that are not an ID are said to be that');
  eq(store.espnCalls.length, asked, 'and ESPN is not asked about them');
  ok('nor is anything saved', !store.saved.has('ff.connection'), store.saved.get('ff.connection'));

  // The phone's sentence, drawn by the next change of state.
  const mouse = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  await type('');
  ok('PHONE: the sign-in sentence is there', /sign in below to read the copy it sent\./.test(lead()), lead());
  ok('PHONE: the sentence before the field is the one that leads into it', /try your ID:$/.test(lead()), lead());
  eq(said(document.querySelector('.conn-err')), 'Enter your league ID.', 'an empty box still asks for the ID');
  globalThis.matchMedia = mouse;

  await type('https://fantasy.espn.com/football/league?leagueId=1241838&seasonId=2026');
  const leagueReads = store.espnCalls.slice(asked).filter((u) => /\/leagues\//.test(u));
  ok('A PASTED LINK: ESPN is asked for the league in it',
    leagueReads.length > 0 && leagueReads.every((u) => /\/leagues\/1241838(\?|$)/.test(u)), leagueReads[0]);
  eq(JSON.parse(store.saved.get('ff.connection') || '{}').leagueId, '1241838', 'and the ID is what is saved');
  ok('it connected, with no error', !document.querySelector('.conn-err') && said($('connBar')).includes(LIVE.name), said($('connBar')));

  const line = () => said(document.querySelector('.conn-state'));
  eq(line(), 'Live · pick your team', 'with no team chosen the line asks for one');
  const team = $('connTeam');
  team.value = '2';
  team.dispatchEvent(new globalThis.Event('change', { bubbles: true }));
  eq(JSON.parse(store.saved.get('ff.connection')).teamId, 2, 'the team is saved');
  eq(line(), 'Live', 'A TEAM PICKED: the line stops asking');
  ok('and the list was not rebuilt under the finger', $('connTeam') === team);
};

// ------------------------------------------------------------- stats-reading
//
// Two Stats panels said "The weekly lineups could not be read" for as long as
// the read took, because they were painted before it began (the same new-user
// test). ESPN's answer for the week still to play is held back here.

SCENARIOS['stats-reading'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  let release;
  const held = new Promise((r) => { release = r; });
  const { document } = await bootPage('stats.html', {
    prefs: { 'stats.source': 'live' },
    connection: { leagueId: '1241838', season: SEASON, teamId: null },
    espnScale: LIVE,
    fetchWith: (inner) => async (url, opts) => {
      if (/mRoster/.test(url) && /scoringPeriodId=3/.test(url)) await held;
      return inner(url, opts);
    },
    waitMs: 3000,
  });
  const msgs = () => ['winMsg', 'paMsg'].map((id) => {
    const el = document.getElementById(id);
    return el.hasAttribute('hidden') ? '' : el.textContent.replace(/\s+/g, ' ').trim();
  });
  ok('the league is on screen', /Live League/.test(document.getElementById('pageSub').textContent), document.getElementById('pageSub').textContent);
  eq(msgs().join(' | '), 'Reading the weekly lineups… | Reading the weekly lineups…', 'WHILE IT READS: both panels say it is being read');
  release();
  await new Promise((r) => setTimeout(r, 1500));
  ok('AFTER: neither says it is reading or could not be read', !msgs().some((m) => /Reading|could not/.test(m)), msgs().join(' | '));
};
// The other end of the wire: the machine WITH the extension, publishing
// unasked. This is the half that has to happen by itself — Tim opening the
// site on his computer is the only event that refreshes what his phone sees,
// and if it needed a button press it would not happen.

SCENARIOS['desktop-sync'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake();
  cloud.configure({ transport: fake });

  const { document, store } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 1 },
    withBridge: LIVE,
    waitMs: 5000,
  });

  const bar = document.getElementById('connBar');
  const text = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('the desktop connected live through the extension', /connected to/i.test(text), text);
  ok('and it says it is the live league', text.includes(LIVE.name), text);

  // 5 roster weeks + 5 wire weeks (3 regular, 2 playoff) + the schedule +
  // the league index. The account's saved league (users/<uid>) is a
  // separate, one-off write.
  // The Decisions review's weeks ride along in documents of their own, not
  // counted in "12 files": one per week ESPN has decided.
  const isDecision = (p) => /\/decisions\//.test(p);
  const seasonWrites = fake.log.paths.filter((p) => !p.startsWith('users/') && !isDecision(p)).length;
  eq(seasonWrites, 12, 'it published the whole season without being asked');
  eq(fake.log.paths.filter(isDecision).map((p) => p.split('/').pop()).join(','),
    Array.from({ length: PLAYED_THROUGH }, (_, i) => i + 1).join(','),
    'and each decided week’s moves with it, for the Decisions review on the phone');
  // Remembered in a key of its own, so the next automatic sync sends a decided
  // week again only if it changed (js/cloud.js compares these marks).
  const sent = JSON.parse(store.saved.get('ff.cloud.decisions') || '{}')[`${LEAGUE_ID}::${SEASON}`] || {};
  eq(Object.keys(sent).join(','), Array.from({ length: PLAYED_THROUGH }, (_, i) => i + 1).join(','),
    'and the bar noted which weeks it sent');
  eq(Object.keys(JSON.parse(store.saved.get('ff.cloud') || '{}')[`${LEAGUE_ID}::${SEASON}`] || {}).sort().join(','),
    'at,ok,reason,wrote', 'without changing the shape of its own sync record');
  ok('the whole span went up, not just this week',
    [...fake.docs.keys()].filter((k) => /\/rosters\//.test(k)).length === SYNCED_WEEKS.length,
    [...fake.docs.keys()].join(' '));
  ok('and the wire with it',
    [...fake.docs.keys()].filter((k) => /\/wire\//.test(k)).length === SYNCED_WEEKS.length);
  ok('the league index went LAST, so it never promises a week that is missing',
    [...fake.docs.keys()].pop() === `leagues/${LEAGUE_ID}/seasons/${SEASON}`,
    [...fake.docs.keys()].pop());
  // THE OWNER'S PATHS, every one, spelled out ("Anyone can sign up",
  // 2026-10-10, moved nothing of the owner's). The fake user is the real
  // pinned owner (`OWNER_UID`).
  const S0 = 'leagues/476225250/seasons/2026';
  eq(JSON.stringify([...new Set(fake.log.paths)].sort()), JSON.stringify([
    S0,
    `${S0}/decisions/1`, `${S0}/decisions/2`,
    `${S0}/parts/schedule`,
    `${S0}/rosters/1`, `${S0}/rosters/2`, `${S0}/rosters/3`, `${S0}/rosters/4`, `${S0}/rosters/5`,
    `${S0}/wire/1`, `${S0}/wire/2`, `${S0}/wire/3`, `${S0}/wire/4`, `${S0}/wire/5`,
    `users/${OWNER_UID}`,
  ].sort()), 'THE OWNER WRITES EXACTLY THE DOCUMENTS IT ALWAYS HAS, at the paths it always has');
  eq(Object.keys(JSON.parse(store.saved.get('ff.cloud') || '{}')).join(), `${LEAGUE_ID}::${SEASON}`,
    'and its notes of what it sent keep the names they have always had');

  ok('the bar says when it last sent', /sent to your phone/i.test(text), text);
  ok('and how much went', /12 files/.test(text), text);
  ok('there is a button to send again', !!document.getElementById('connCloudSync'));
  ok('it did NOT offer a sign-in, being signed in already', !/sign in with google/i.test(text), text);
  // THE BAR NEVER PROBED ESPN DIRECTLY. It waits for the extension's 400ms
  // rather than racing it — a desktop that probed first would label itself by
  // whichever answered soonest. (index.html's own module starts a live load on
  // import, before any of this, and that one request is not the bar's.)
  ok('the bar never fell back to a direct probe',
    store.espnCalls.filter((u) => /mSettings/.test(u)).length === 0, store.espnCalls.join(' '));

  // The main menu's list (js/leagues.js) is kept current by the bar.
  const menu = JSON.parse(store.saved.get('ff.leagues') || '{}');
  const mine = (menu.leagues || []).find((e) => e.leagueId === LEAGUE_ID) || {};
  eq(JSON.stringify([mine.name, mine.teamCount, mine.seasons, mine.teams, menu.source]),
    JSON.stringify([LIVE.name, TEAMS.length, [SEASON], { [SEASON]: { id: 1, name: 'Tim' } }, 'espn']),
    'the main menu’s list now holds the league: its name, size, this season, the "You are" team, read live');
};

// ------------------------------------------------------------ profile-saved
//
// Typed once: the desktop that connects while signed in puts the league and
// the team on the ACCOUNT, and does it once rather than on every page load.

SCENARIOS['profile-saved'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake();
  cloud.configure({ transport: fake });

  const { store } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 3 },
    withBridge: LIVE,
    waitMs: 3000,
  });

  const doc = fake.docs.get(`users/${OWNER_UID}`);
  ok('the account now holds the league', !!doc, [...fake.docs.keys()].join(' '));
  const p = doc ? JSON.parse(doc) : {};
  eq(p.leagueId, String(LEAGUE_ID), 'the league id');
  eq(p.teamId, 3, 'and the team chosen on this device');
  eq(p.season, SEASON, 'and the season');
  eq(fake.log.paths.filter((x) => x.startsWith('users/')).length, 1, 'written exactly once');
  ok('this browser noted it, so the next page load does not write again',
    (store.saved.get('ff.profileSaved') || '').includes(String(LEAGUE_ID)), store.saved.get('ff.profileSaved'));

  // Demo is never remembered: nothing but the owner's own document was written.
  ok('no other account document', [...fake.docs.keys()].filter((k) => k.startsWith('users/')).length === 1);
};

// ------------------------------------------------------------ profile-phone
//
// The other device: nothing saved in this browser at all — a new iPhone, or
// the home-screen app with its own storage — but signed in to the same
// account. It must find the league and team by itself and connect.

SCENARIOS['profile-phone'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));

  const fake = makeFake();
  const seeded = await seedCloud(cloud, espn, season, fake);
  ok('a season was published', seeded.res.ok, seeded.res.reason);
  await fake.setDoc(`users/${OWNER_UID}`, { leagueId: String(LEAGUE_ID), season: SEASON, teamId: 2, updatedAt: 'x' });
  const writesBefore = fake.log.writes;

  const { document, store } = await bootPage('index.html', {
    espnScale: LIVE,   // anything ESPN answers with would be wrong here
    waitMs: 3000,
  });

  const bar = document.getElementById('connBar');
  const text = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('THE PHONE CONNECTED WITHOUT BEING TOLD THE LEAGUE', /synced copy/i.test(text), text);
  ok('to the account\'s league', text.includes(CLOUD.name), text);

  const conn = JSON.parse(store.saved.get('ff.connection') || '{}');
  eq(conn.leagueId, String(LEAGUE_ID), 'the league id is now saved in this browser');
  eq(conn.teamId, 2, 'and so is the team, from the account');
  const picked = document.querySelector('#connTeam option[selected]');
  eq(picked && picked.getAttribute('value'), '2', 'the team picker shows it');

  eq(fake.log.writes, writesBefore, 'and it wrote nothing back — the account already said so');
  eq(store.espnCalls.length, 0, 'ESPN was never asked');
};

// A device that already has a league of its own keeps it.
SCENARIOS['profile-no-override'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake();
  cloud.configure({ transport: fake });
  await fake.setDoc(`users/${OWNER_UID}`, { leagueId: '999999', season: SEASON, teamId: 7, updatedAt: 'x' });

  const { store } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 1 },
    withBridge: LIVE,
    waitMs: 3000,
  });

  const conn = JSON.parse(store.saved.get('ff.connection') || '{}');
  eq(conn.leagueId, String(LEAGUE_ID), 'the league typed on this device is kept');
  eq(conn.teamId, 1, 'and its team');
  const p = JSON.parse(fake.docs.get(`users/${OWNER_UID}`));
  eq(p.leagueId, String(LEAGUE_ID), 'and the account follows the device that last connected');
};

// ----------------------------------------------------------- desktop-throttled
//
// And the reason it is not on every page load. Six pages in a sitting is six
// syncs, which is fourteen ESPN requests and twenty-eight writes each time, to
// publish numbers that have not moved.

SCENARIOS['desktop-throttled'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake();
  cloud.configure({ transport: fake });

  const { document } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 1 },
    cloudRecord: {
      [`${LEAGUE_ID}::${SEASON}`]: { at: Date.now() - 60 * 60 * 1000, ok: true, wrote: 8, reason: '' },
    },
    withBridge: LIVE,
    waitMs: 3000,
  });

  eq(fake.log.paths.filter((p) => !p.startsWith('users/')).length, 0,
    'an hour after a good sync, it does not publish again');

  const bar = document.getElementById('connBar');
  const text = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('but it still says when it last did', /sent to your phone 1 h ago/i.test(text), text);
  ok('and the button is there for anyone who wants it now anyway',
    !!document.getElementById('connCloudSync'));
};

// =========================================================================
// THE MAIN MENU: EARLIER SEASONS, AND LEAGUES CHOSEN THERE
// =========================================================================
//
// Tim, 2026-10-10: "look into past leagues aswell". An earlier season opened
// from the menu is READ and nothing else. Every cloud copy is first-copy-wins
// (the Value lines above all), so one minted from a finished season could never
// be taken back; the account's saved league is where the phone lands, and it
// must stay on this season; and there is no week to save, so nothing is said
// about one.

const PAST = SEASON - 1;

SCENARIOS['past-season'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake();
  cloud.configure({ transport: fake });
  // The account already holds this season's league and team.
  const profile = { leagueId: String(LEAGUE_ID), season: SEASON, teamId: 2, updatedAt: 'x' };
  await fake.setDoc(`users/${OWNER_UID}`, profile);
  fake.log.writes = 0;
  fake.log.paths.length = 0;

  const { document, store } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: PAST, teamId: 3 },
    withBridge: LIVE,
    waitMs: 5000,
  });

  const bar = document.getElementById('connBar');
  const text = bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '';
  ok('the earlier season connected live through the extension', /connected to/i.test(text) && text.includes(LIVE.name), text);
  eq(JSON.parse(store.saved.get('ff.connection') || '{}').season, PAST, 'and it is the earlier season that is connected');

  eq(fake.log.paths.join(' '), '', 'NOTHING WAS SENT TO THE CLOUD: no squads, no schedule, no Value lines, no decisions');
  eq(store.saved.has('ff.cloud'), false, 'no sync was even attempted (no sync record)');
  eq(fake.docs.get(`users/${OWNER_UID}`), JSON.stringify(profile), 'THE ACCOUNT’S LEAGUE IS UNTOUCHED: still this season, still its team');
  eq(store.saved.has('ff.profileSaved'), false, 'and this browser did not note a profile write');

  eq([...store.saved.keys()].filter((k) => /^ff\.snap/.test(k)).join(' '), '', 'no reading was taken, and no attempt noted');
  ok('no "NOT recorded" chip', !document.getElementById('connCapture'));
  const savedChip = document.getElementById('connSaved');
  ok('and no "Week N saved / not saved yet" chip', !savedChip || savedChip.hasAttribute('hidden'), savedChip && savedChip.textContent);
  ok('nothing in the bar speaks of a week being saved', !/saved|recorded/i.test(text), text);
  ok('there is no Send to phone button', !document.getElementById('connCloudSync'));
  ok('nor a claim about sending', !/sent to your phone|not sent to your phone/i.test(text), text);
  ok('it still says who is signed in', /signed in as tim@example\.com/i.test(text), text);

  // The menu's list learns the season and the team chosen for it.
  const mine = ((JSON.parse(store.saved.get('ff.leagues') || '{}')).leagues || []).find((e) => e.leagueId === LEAGUE_ID) || {};
  eq(JSON.stringify([mine.seasons, mine.teams]), JSON.stringify([[PAST], { [PAST]: { id: 3, name: 'Cal' } }]),
    'the main menu’s list holds the earlier season and the "You are" team for it');
};

// The account's team belongs to the account's season. A league-season opened
// from the menu with no team chosen is not handed this season's team id.
SCENARIOS['past-season-team'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake();
  cloud.configure({ transport: fake });
  await fake.setDoc(`users/${OWNER_UID}`, { leagueId: String(LEAGUE_ID), season: SEASON, teamId: 2, updatedAt: 'x' });
  fake.log.writes = 0;

  const { document, store } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: PAST, teamId: null },
    withBridge: LIVE,
    waitMs: 3000,
  });
  const conn = JSON.parse(store.saved.get('ff.connection') || '{}');
  eq(JSON.stringify([conn.leagueId, conn.season, conn.teamId]), JSON.stringify([LEAGUE_ID, PAST, null]),
    'the league-season chosen on the menu is kept, and this season’s team is NOT put on it');
  const picked = document.querySelector('#connTeam option[selected]');
  eq(picked ? picked.getAttribute('value') : '', '', 'the team picker still asks');
  eq(fake.log.writes, 0, 'and nothing is written to the account');
};

// The control for the one above: the SAME season still takes the account's team.
SCENARIOS['profile-team-same-season'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake();
  cloud.configure({ transport: fake });
  await fake.setDoc(`users/${OWNER_UID}`, { leagueId: String(LEAGUE_ID), season: SEASON, teamId: 2, updatedAt: 'x' });

  const { store } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: null },
    withBridge: LIVE,
    waitMs: 3000,
  });
  eq(JSON.parse(store.saved.get('ff.connection') || '{}').teamId, 2, 'this season, with no team chosen here, takes the account’s as before');
};

// ------------------------------------------------------------- menu-opened
//
// `leagues.open()` writes the slot with no name and no teams. The bar must ASK
// before it says anything — also on a browser with no extension and no account,
// which until now only reconnected by itself when it had one of the two.

SCENARIOS['menu-opened'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  installStorage();
  const leagues = await import(moduleUrl('js/leagues.js'));
  leagues.add({ leagueId: LEAGUE_ID, name: 'Before', teamCount: 4, seasons: [SEASON], season: SEASON, team: { id: 4, name: 'Dee' } });
  const opened = leagues.open(LEAGUE_ID, SEASON);
  eq(opened.ok, true, 'the menu opened the league');
  const slot = globalThis.localStorage.getItem('ff.connection');
  eq(slot, JSON.stringify({ leagueId: LEAGUE_ID, season: SEASON, teamId: 4 }), 'leaving only the league, season and team in the slot');

  const { document, store } = await bootPage('index.html', {
    prefs: JSON.parse(globalThis.localStorage.getItem('ff.prefs')),
    connection: JSON.parse(slot),
    extra: { 'ff.leagues': globalThis.localStorage.getItem('ff.leagues') },
    espnScale: LIVE,
    waitMs: 3000,
  });
  const text = (document.getElementById('connBar') || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  ok('THE BAR PROBED BY ITSELF and now names the league', /connected to/i.test(text) && text.includes(LIVE.name), text);
  ok('through a real request for the league', store.espnCalls.some((u) => /mSettings/.test(u)), store.espnCalls.join(' '));
  const conn = JSON.parse(store.saved.get('ff.connection') || '{}');
  eq(JSON.stringify([conn.teamId, conn.league && conn.league.name]), JSON.stringify([4, LIVE.name]), 'with the team the menu opened it as');
  const menu = JSON.parse(store.saved.get('ff.leagues') || '{}');
  eq(JSON.stringify([menu.probe, (menu.leagues[0] || {}).name]), JSON.stringify([null, LIVE.name]),
    'and the list is told: probed, and the league’s real name');
};

// The control: the same slot with no menu behind it is left for a Connect
// press, exactly as before the menu existed.
SCENARIOS['menu-not-opened'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  const { document, store } = await bootPage('index.html', {
    prefs: { 'home.source': 'demo' },   // so any ESPN request here is the bar's own
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 4 },
    espnScale: LIVE,
    waitMs: 3000,
  });
  const text = (document.getElementById('connBar') || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  ok('with no extension, no account and no menu, the bar does not probe by itself', /not connected/i.test(text), text);
  eq(store.espnCalls.filter((u) => /mSettings/.test(u)).length, 0, 'and asks ESPN nothing for the league');
};

// ------------------------------------------------------------ removed-sticks
//
// Remove on the menu empties the connection slot. Two things used to refill an
// empty slot unasked — the league id in the extension's popup and the league
// on the account — and either would walk the site straight back in.

SCENARIOS['removed-sticks'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake();
  cloud.configure({ transport: fake });
  await fake.setDoc(`users/${OWNER_UID}`, { leagueId: String(LEAGUE_ID), season: SEASON, teamId: 2, updatedAt: 'x' });

  // What `leagues.remove()` leaves behind: an empty slot and the league noted
  // as removed. Written by hand because js/leagues.js imports js/bridge.js,
  // which must not load before the page's window has its extension attached;
  // tests/test-leagues.mjs holds `remove()` to exactly this shape.
  const { document, store } = await bootPage('index.html', {
    extra: { 'ff.leagues': { v: 1, leagues: [], removed: [LEAGUE_ID], probe: null, source: null } },
    withBridge: LIVE,          // its popup holds this very league id
    waitMs: 3000,
  });
  const text = (document.getElementById('connBar') || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  ok('the extension is there', /bridge extension detected/i.test(text) && store.bridgeCalls.includes('GET_CONFIG'), text);
  ok('THE SITE DID NOT WALK BACK IN: the bar asks for a league id', !!document.getElementById('connLeague') && !/connected to/i.test(text), text);
  eq(store.bridgeCalls.filter((c) => c === 'PROBE').length, 0, 'the removed league was never probed');
  ok('and it is not saved back into the slot', !JSON.parse(store.saved.get('ff.connection') || '{}').leagueId, store.saved.get('ff.connection'));
  eq((JSON.parse(store.saved.get('ff.leagues') || '{}').leagues || []).length, 0, 'nor put back on the list');
};

// The control: with nothing removed, the popup's league id still connects by itself.
SCENARIOS['popup-league'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  const { document, store } = await bootPage('index.html', { withBridge: LIVE, waitMs: 3000 });
  const text = (document.getElementById('connBar') || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  ok('a league id typed in the extension’s popup connects by itself, as before', /connected to/i.test(text) && text.includes(LIVE.name), text);
  eq(store.bridgeCalls.filter((c) => c === 'PROBE').length, 1, 'through one probe');
};

// --------------------------------------------------------------- menu-phone
//
// RULE 20, on the menu: "Add a league" on the phone's synced copy asks ESPN
// nothing. Here the slot is as the menu itself leaves it — no `source` — and
// the list has no note either, so the answer has to come from js/season.js's
// own `cloudSource()`.

SCENARIOS['menu-phone'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));
  const leagues = await import(moduleUrl('js/leagues.js'));

  const fake = makeFake();
  const seeded = await seedCloud(cloud, espn, season, fake);
  ok('a season was published', seeded.res.ok, seeded.res.reason);

  const map = installStorage();
  map.set('ff.connection', JSON.stringify({ leagueId: LEAGUE_ID, season: SEASON, teamId: 1 }));
  espn.configure({ leagueId: '', season: SEASON });   // the menu page has told js/espn.js nothing
  const calls = installFetch(LIVE.scale, LIVE.name);

  const res = await leagues.lookup('1241838');
  eq(calls.length, 0, 'ON THE SYNCED COPY, LOOKING A LEAGUE UP MAKES ZERO ESPN REQUESTS');
  ok('and says why instead', res.ok === false && /synced copy/i.test(res.reason || ''), JSON.stringify(res));

  // A league nobody has synced is not a synced copy, and may be asked for.
  map.set('ff.connection', JSON.stringify({ leagueId: '555', season: SEASON, teamId: null }));
  espn.configure({ leagueId: '555', season: SEASON });
  const live = await leagues.lookup('1241838');
  eq(JSON.stringify([live.ok, live.name, calls.length]), JSON.stringify([true, LIVE.name, 1]),
    'with no synced copy behind the open league, the same call reads ESPN once');
};

// =========================================================================
// ANOTHER GOOGLE ACCOUNT ("Anyone can sign up", Tim 2026-10-10)
// =========================================================================
//
// Not the owner: it keeps a copy of its own under users/{uid}/leagues/, the
// bar says nothing about whose league it is, and what this browser remembers
// having sent is kept per account — the owner may have used the same browser
// an hour ago.

const FRIEND = { uid: 'uid-friend', email: 'friend@example.com', name: 'A Friend' };
const MINE = `users/${FRIEND.uid}/`;

SCENARIOS['account-desktop'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const fake = makeFake({ user: FRIEND });
  cloud.configure({ transport: fake });

  // The owner synced this league from this browser an hour ago.
  const KEY = `${LEAGUE_ID}::${SEASON}`;
  const ownerRecord = { at: Date.now() - 60 * 60 * 1000, ok: true, wrote: 8, reason: '' };
  const ownerMarks = { 1: 'the-owners-mark-for-week-1', 2: 'the-owners-mark-for-week-2' };
  const { document, store } = await bootPage('index.html', {
    prefs: { 'home.source': 'live' },
    connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 1 },
    cloudRecord: { [KEY]: ownerRecord },
    extra: { 'ff.cloud.decisions': { [KEY]: ownerMarks } },
    withBridge: LIVE,
    waitMs: 5000,
  });

  const text = (document.getElementById('connBar') || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  const season = fake.log.paths.filter((p) => !/\/decisions\//.test(p) && p !== `users/${FRIEND.uid}`);
  eq(season.length, 12, 'ANOTHER ACCOUNT’S DESKTOP PUBLISHES THE SEASON: not refused, and not held back by the owner’s sync an hour ago');
  eq(fake.log.paths.filter((p) => !p.startsWith(MINE) && p !== `users/${FRIEND.uid}`).join(' '), '',
    'every document under users/{uid}/ — nothing at leagues/');
  eq([...fake.docs.keys()].filter((p) => p.startsWith('leagues/')).length, 0, 'the owner’s paths hold nothing of it');
  ok('its league index is at users/{uid}/leagues/{id}/seasons/{season}', fake.docs.has(`${MINE}leagues/${LEAGUE_ID}/seasons/${SEASON}`),
    [...fake.docs.keys()].slice(-3).join(' '));
  eq(fake.log.paths.filter((p) => /\/decisions\//.test(p)).map((p) => p.replace(MINE, '')).join(),
    `leagues/${LEAGUE_ID}/seasons/${SEASON}/decisions/1,leagues/${LEAGUE_ID}/seasons/${SEASON}/decisions/2`,
    'the decided weeks went too — the owner’s marks for them did not stop this account’s');

  ok('the bar says it was sent', /sent to your phone/i.test(text) && /12 files/.test(text), text);
  ok('and nothing about whose league it is', !/belongs|not the account|not the one/i.test(text), text);

  const records = JSON.parse(store.saved.get('ff.cloud') || '{}');
  const marks = JSON.parse(store.saved.get('ff.cloud.decisions') || '{}');
  eq(Object.keys(records).sort().join(), [KEY, `${FRIEND.uid}/${KEY}`].sort().join(), 'this account’s sync record has a name of its own');
  eq(JSON.stringify(records[KEY]), JSON.stringify(ownerRecord), 'THE OWNER’S RECORD IS EXACTLY AS IT WAS');
  eq(JSON.stringify(marks[KEY]), JSON.stringify(ownerMarks), 'and so are the owner’s marks for the decided weeks');
  eq(Object.keys(marks[`${FRIEND.uid}/${KEY}`] || {}).join(), '1,2', 'this account’s marks are its own');

  const profile = JSON.parse(fake.docs.get(`users/${FRIEND.uid}`) || '{}');
  eq(Object.keys(profile).sort().join(), 'leagueId,season,teamId,updatedAt', 'its saved league is the same four fields, at users/{uid}');
};

// The phone of that account: nothing saved in the browser, signed in — and
// sign-in answers a beat after the page, as it really does. The owner has a
// copy of the very same league id in the same Firestore.
SCENARIOS['account-phone'] = async () => {
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));

  const desk = makeFake({ user: FRIEND });
  const seeded = await seedCloud(cloud, espn, season, desk);
  ok('the account’s desktop published a season', seeded.res.ok, seeded.res.reason);
  ok('(under its own account)', seeded.res.ok && [...desk.docs.keys()].every((p) => p.startsWith(MINE)), [...desk.docs.keys()].slice(0, 2).join(' '));

  const fake = makeFake({ user: FRIEND, arrivesAfter: 30 });
  for (const [p, raw] of desk.docs) {
    fake.docs.set(p, raw);
    // The owner's copy of the same league: same documents, another name.
    const theirs = p.replace(MINE, '');
    const doc = JSON.parse(raw);
    if (theirs === `leagues/${LEAGUE_ID}/seasons/${SEASON}`) doc.leagueName = 'The Owner League';
    fake.docs.set(theirs, JSON.stringify(doc));
  }
  fake.docs.set(`users/${FRIEND.uid}`, JSON.stringify({ leagueId: String(LEAGUE_ID), season: SEASON, teamId: 2, updatedAt: 'x' }));
  cloud.configure({ transport: fake });

  const { document, store } = await bootPage('index.html', {
    espnScale: LIVE,   // anything ESPN answers with would be wrong here
    waitMs: 3500,
  });

  const text = (document.getElementById('connBar') || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  ok('THE OTHER ACCOUNT’S PHONE CONNECTED TO ITS SYNCED COPY', /synced copy/i.test(text), text);
  ok('its own league', text.includes(CLOUD.name) && !text.includes('The Owner League'), text);
  ok('with no sentence about whose league it is', !/belongs|not the account|not the one/i.test(text), text);
  const conn = JSON.parse(store.saved.get('ff.connection') || '{}');
  eq([conn.leagueId, conn.teamId].join(), `${LEAGUE_ID},2`, 'the league and team came from its account');
  eq(store.espnCalls.length, 0, 'ESPN WAS NEVER ASKED');
  ok('the cloud was read', fake.log.readPaths.length > 1, fake.log.readPaths.join(' '));
  eq(fake.log.readPaths.filter((p) => !p.startsWith(MINE) && p !== `users/${FRIEND.uid}`).join(' '), '',
    'AND NOT ONE READ WENT TO leagues/ — though sign-in answered after the page had loaded');
  eq(fake.log.paths.join(' '), '', 'nothing was written');
};

// =========================================================================
// BOOTING A REAL PAGE
// =========================================================================
//
// The shims are the same set tests/test-pages-render.mjs installs and are
// needed for the same reason: linkedom implements the DOM this site uses but
// not <select>.value, the table conveniences, or a window location. See
// tests/README.md for the two gotchas.

async function bootPage(page, { prefs = null, connection = null, espnScale = null, cloudRecord = null, withBridge = null, waitMs = 2200, extra = null, fetchWith = null } = {}) {
  const { parseHTML } = await import('linkedom');
  const html = readFileSync(repoFile(page), 'utf8');
  const { window, document } = parseHTML(html);

  const SelectProto = window.HTMLSelectElement?.prototype;
  if (SelectProto) {
    Object.defineProperty(SelectProto, 'value', {
      configurable: true,
      get() {
        const sel = this.querySelector('option[selected]') || this.querySelector('option');
        return sel ? sel.getAttribute('value') ?? sel.textContent : '';
      },
      set(v) {
        for (const o of this.querySelectorAll('option')) {
          if ((o.getAttribute('value') ?? o.textContent) === String(v)) o.setAttribute('selected', '');
          else o.removeAttribute('selected');
        }
      },
    });
  }

  const TableProto = Object.getPrototypeOf(document.createElement('table'));
  const kids = (el, tag) => (el ? Array.from(el.children).filter((c) => c.tagName === tag) : []);
  Object.defineProperty(TableProto, 'tBodies', { configurable: true, get() { return kids(this, 'TBODY'); } });
  Object.defineProperty(TableProto, 'tHead', { configurable: true, get() { return kids(this, 'THEAD')[0] || null; } });
  Object.defineProperty(TableProto, 'rows', {
    configurable: true,
    get() {
      const head = kids(this, 'THEAD')[0];
      const rows = [];
      if (head) rows.push(...kids(head, 'TR'));
      for (const b of kids(this, 'TBODY')) rows.push(...kids(b, 'TR'));
      rows.push(...kids(this, 'TR'));
      return rows;
    },
  });
  const RowProto = Object.getPrototypeOf(document.createElement('tr'));
  Object.defineProperty(RowProto, 'cells', {
    configurable: true,
    get() { return Array.from(this.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH'); },
  });

  const saved = new Map();
  if (prefs) saved.set('ff.prefs', JSON.stringify(prefs));
  if (connection) saved.set('ff.connection', JSON.stringify(connection));
  if (cloudRecord) saved.set('ff.cloud', JSON.stringify(cloudRecord));
  // Anything else a scenario needs in the browser beforehand (the main menu's list).
  for (const [k, v] of Object.entries(extra || {})) saved.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  const localStorage = {
    getItem: (k) => (saved.has(k) ? saved.get(k) : null),
    setItem: (k, v) => saved.set(k, String(v)),
    removeItem: (k) => saved.delete(k),
    clear: () => saved.clear(),
  };

  // Every ESPN request is counted and answered with numbers that are WRONG for
  // the scenario, so a page that let one through fails on what it drew.
  const espnCalls = espnScale
    ? installFetch(espnScale.scale, espnScale.name)
    : (() => { const c = []; globalThis.fetch = async (u) => { c.push(String(u)); throw new Error(`unexpected network call: ${u}`); }; return c; })();
  if (fetchWith) globalThis.fetch = fetchWith(globalThis.fetch);

  // js/bridge.js decides at import whether there is a window at all, and in
  // these scenarios its first import is below — so the extension has to be
  // attached to this window BEFORE the page modules load.
  if (!window.location) window.location = { origin: 'http://localhost', href: 'http://localhost/' };
  if (!window.postMessage) window.postMessage = () => {};
  const bridgeCalls = withBridge ? attachBridge(window, withBridge.scale, withBridge.name) : [];

  Object.assign(globalThis, {
    document, localStorage,
    HTMLElement: window.HTMLElement,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    Node: window.Node,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  if (!globalThis.window) globalThis.window = window;
  window.localStorage = localStorage;
  window.requestAnimationFrame = globalThis.requestAnimationFrame;
  window.ResizeObserver = globalThis.ResizeObserver;

  const srcs = [];
  const re = /<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(html))) srcs.push(m[1]);
  for (const src of srcs) await import(pathToFileURL(path.join(REPO, src)).href);

  // The bar's own bridge ping waits 400ms and then times out at 1200ms, and
  // the page's live load is behind that. Two seconds is comfortably past both;
  // a scenario that also publishes a season asks for longer.
  await new Promise((r) => setTimeout(r, waitMs));

  return { window, document, store: { espnCalls, bridgeCalls, saved } };
}

// --------------------------------------------------------------- newerWins
//
// Tim, 2026-10-08: "there are some parts of the cite that are clearly not
// caught up, even though the top bar says it's synced."
//
// On the synced copy a week can be held twice: in this browser's own store and
// in the cloud. One week on its own used to take the STORE first, and a span of
// weeks the CLOUD first — so after a new sync, one page showed the new teams and
// the next the old ones, and the span path wrote an older sync over a newer
// stored week. Both now take whichever was read from ESPN later. And none of it
// may cost an ESPN request (rule 20).

SCENARIOS.newerWins = async () => {
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));

  const HOUR = 60 * 60 * 1000;
  const fake = makeFake();
  const seeded = await seedCloud(cloud, espn, season, fake);
  ok('the desktop published a season', seeded.res.ok, seeded.res.reason);
  // The sync is an hour old.
  backdate(fake, { rosters: HOUR, wire: HOUR, schedule: HOUR });

  const WEEK = 3; // not played: the kind of week a trade changes
  const keyOf = () => [...map.keys()].find((k) => k.startsWith('ff.weeks.') && k.endsWith(`.${SEASON}.${WEEK}`));
  ok('the week is in this browser\'s store', !!keyOf(), [...map.keys()].join(','));
  /** This browser's own copy of the week: `ageMs` old, and recognisable. */
  const plant = (ageMs, marker) => {
    const e = JSON.parse(map.get(keyOf()));
    e.at = Date.now() - ageMs;
    // As on a real device, where the byes were read: this file's ESPN has no
    // bye table, and a week decoded without one asks for it again.
    e.byesKnown = true;
    e.teams[0].players[0].projected = marker;
    map.set(keyOf(), JSON.stringify(e));
    return e.at;
  };
  const held = () => JSON.parse(map.get(keyOf()));

  const espnCalls = installFetch(LIVE.scale, LIVE.name);

  // --- stored BEFORE the sync: the sync is the newer one --------------------
  plant(3 * HOUR, 777);
  const one = await season.fetchWeekRosters(WEEK);
  near(one.teams[0].players[0].projected, CLOUD.scale + 0 + 0.1 * WEEK,
    'ONE WEEK, stored before the sync: the newer synced copy is served');
  const span = await season.fetchWeeksRosters([WEEK]);
  near(span.get(WEEK)[0].players[0].projected, CLOUD.scale + 0 + 0.1 * WEEK,
    'and a SPAN of weeks agrees with it');

  // --- stored AFTER the sync: this browser's copy is the newer one ----------
  const at = plant(10 * 60 * 1000, 888);
  const span2 = await season.fetchWeeksRosters([WEEK]);
  eq(span2.get(WEEK)[0].players[0].projected, 888,
    'A SPAN, stored after the sync: this browser\'s newer copy is served');
  eq(held().teams[0].players[0].projected, 888, 'and the older sync was NOT written over it');
  eq(held().at, at, 'nor was its clock put back');
  const one2 = await season.fetchWeekRosters(WEEK);
  eq(one2.teams[0].players[0].projected, 888, 'and ONE WEEK on its own agrees');

  ok('ZERO ESPN calls through all of it', espnCalls.length === 0, espnCalls.join(' '));
};

// =========================================================================
// PLAYER VALUE: THE FROZEN LINES (docs/value-plan.md)
// =========================================================================
//
// Tim, 2026-10-09: "I only want a player's value to change if their actual
// future projections have changed for some reason, not because we're moving the
// baselines or whatnot. This means you'll have to pick specific baselines and
// stick to them throughout the season."
//
// The fixture above cannot make a baseline at all — its ESPN has no bye table
// and its wire has no kicker or defence — which is why every scenario before
// this one carries none. These two get an ESPN that has both.
//
// THE NUMBERS, BY HAND. Weeks left are 3 (not played) and the playoff weeks 4
// and 5. A rostered man `i` is projected `R + i + week/10`, so his average is
// `R + i + 0.4` — the two QBs at i = 0 are on pro team 1, whose bye is week 4,
// and theirs is over weeks 3 and 5: `R + 0.4` as well. Free agent `i` is
// projected `S - i` every week; with nine of them the wire holds one QB (i 0),
// three RBs (1, 2, 6), two WRs (3, 4), a TE (5), a D/ST (7) and a K (8).
// Four teams of QB RB RB WR WR TE FLEX D/ST K start, league-wide: the four QBs
// at i 11; RBs i 14 and 9 and — in the four flex spots — i 6; WRs i 13 and 10;
// TEs i 12; the D/STs (7) and the Ks (8). So, at R = S = 10:
//   QB  waiver 10            starter 21.4      RB  waiver (9+8+4)/3 = 7   starter 16.4
//   WR  waiver (7+6)/2 = 6.5 starter 20.4      TE  waiver 5               starter 22.4
//   K   waiver 2             starter 18.4      DST waiver 3               starter 17.4

const VALUE_KEY = `ff.value.${LEAGUE_ID}-${SEASON}`;
const BYES_PAYLOAD = {
  settings: { proTeams: Array.from({ length: 15 }, (_, i) => ({ id: i + 1, byeWeek: i === 0 ? 4 : 9 })) },
};

/** A browser's localStorage, as a Map the test can look inside. */
function installStorage() {
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
  return map;
}

/**
 * ESPN with a bye table and a wire that has every position on it.
 *
 * `wireScale` moves the free agents and nothing else — "the free agents have
 * changed since". `byes: false` and `wireFails` are the two half-readings.
 */
function installValueFetch({ scale, name, wireScale = scale, byes = true, wireFails = null }) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    const week = Number((u.match(/scoringPeriodId=(\d+)/) || [])[1] || 0);
    if (/kona_player_info/.test(u) && wireFails === week) {
      return { ok: false, status: 500, async json() { return {}; } };
    }
    const body = /proTeamSchedules_wl/.test(u)
      ? (byes ? BYES_PAYLOAD : matchupPayload(scale, name))
      : /kona_player_info/.test(u)
        ? wirePayload(week || 1, wireScale, 9)
        : week || /mRoster/.test(u)
          ? rosterPayload(week || 1, scale, name)
          : matchupPayload(scale, name);
    return { ok: true, status: 200, async json() { return body; } };
  };
  return calls;
}
const wireReads = (calls) => calls.filter((u) => /kona_player_info/.test(u)).length;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lineIs = (base, pos, want, msg) => ok(msg, !!base && same(base.lines[pos], want),
  `got ${JSON.stringify(base && base.lines && base.lines[pos])}, want ${JSON.stringify(want)}`);

// -------------------------------------------------------------- value-sync
//
// The computer makes the lines, the sync carries them on the schedule, the
// phone reads them with no request — and a later sync never replaces them.

SCENARIOS['value-sync'] = async () => {
  const map = installStorage();
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));
  const fake = makeFake();
  espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
  cloud.configure({ transport: fake });
  /** What the cloud's schedule holds now, read the way a phone reads it. */
  const inCloud = async () => {
    const res = await cloud.readDown(LEAGUE_ID, SEASON, { shapes: ['schedule'] });
    return res && res.ok && res.schedule ? res.schedule.valueBase : undefined;
  };
  const sync = async () => {
    const payload = await season.buildCloudPayload();
    const res = await cloud.syncUp(LEAGUE_ID, SEASON, payload, {});
    return { payload, res };
  };

  // --- the first sync makes them ---------------------------------------------
  installValueFetch({ scale: CLOUD.scale, name: CLOUD.name });
  const first = await sync();
  ok('the desktop published a season', first.res.ok, first.res.reason);
  const base = first.payload.schedule.valueBase;
  ok('the sync\'s schedule carries valueBase', !!base && base.v === 1 && !!base.lines, JSON.stringify(base));
  eq(base && base.week, 3, 'set in the first week left');
  lineIs(base, 'QB', { waiver: 10, starter: 21.4, agents: 1, starters: 4 }, 'QB: the one free-agent QB, and the worst of the four starting QBs (the bye week left out of both)');
  lineIs(base, 'RB', { waiver: 7, starter: 16.4, agents: 3, starters: 12 }, 'RB: the top three free agents, and the worst starter counting the flex spots');
  lineIs(base, 'WR', { waiver: 6.5, starter: 20.4, agents: 2, starters: 8 }, 'WR');
  lineIs(base, 'TE', { waiver: 5, starter: 22.4, agents: 1, starters: 4 }, 'TE');
  lineIs(base, 'K', { waiver: 2, starter: 18.4, agents: 1, starters: 4 }, 'K');
  lineIs(base, 'DST', { waiver: 3, starter: 17.4, agents: 1, starters: 4 }, 'D/ST');
  ok('and this browser kept them', same(JSON.parse(map.get(VALUE_KEY) || 'null'), base), map.get(VALUE_KEY));
  ok('they are in the cloud\'s schedule document — no document of their own',
    same(await inCloud(), base) && ![...fake.docs.keys()].some((p) => /value/i.test(p)),
    [...fake.docs.keys()].join(' '));

  // --- valueBase round-trips to the phone ------------------------------------
  // A phone: nothing kept locally, and an ESPN that would answer differently.
  map.clear();
  season.forgetCloud();
  const phoneCalls = installValueFetch({ scale: LIVE.scale, name: LIVE.name, wireScale: 80 });
  const onPhone = await season.fetchValueBase();
  ok('valueBase round-trips to the phone', same(onPhone, base), JSON.stringify(onPhone));
  eq(phoneCalls.length, 0, 'fetchValueBase on the synced copy made ZERO ESPN requests');
  // What a page reads for itself anyway; the values then cost nothing on top.
  await season.fetchSchedule();
  await season.fetchWeeksRosters([3, 4, 5]);
  const pageReads = fake.log.reads;
  const vals = await season.fetchPlayerValues();
  eq(phoneCalls.length, 0, 'and so did fetchPlayerValues');
  ok('over the weeks left', same(vals.weeks, [3, 4, 5]), JSON.stringify(vals.weeks));
  ok('with the same lines', same(vals.base, base));
  eq(vals.byId.size, 60, 'everybody on a squad has an entry');
  eq(vals.byId.get(111).value, 5.7, 'a starting QB at the starter line: half of 21.4 − 10');
  // 2026-10-22 (Tim: a bye counts as the base): his bye week 4 counts as the
  // QB waiver line 10, so (10.4 + 10 + 10.4) / 3 = 10.27, half of 0.27 = 0.1.
  // (Before: the bye left out, half of 10.4 − 10 = 0.2.)
  eq(vals.byId.get(100).value, 0.1, 'the backup QB (bye week 4 counted as the waiver line 10): half of 10.27 − 10');
  eq(vals.byId.get(114).value, 12.7, 'the best RB: half of 16.4 − 7, plus all of 24.4 − 16.4');
  eq(vals.byId.get(114).position, 'RB', 'with his position');
  near(vals.byId.get(114).avg, 24.4, 'and his average over the weeks left', 1e-9);
  eq(vals.lookup('114'), 12.7, 'lookup(playerId) is what the player card asks');
  eq(vals.lookup(999999), null, 'and null for a man nobody holds');
  eq(fake.log.reads, pageReads, 'and not one document read beyond the ones the page had already made');
  eq(map.has(VALUE_KEY), false, 'the phone keeps no copy of its own: the cloud\'s is the one');
  ok('the sample league\'s are made in memory beside it, and never kept',
    !!(await season.fetchValueBase({ demo: true })) && !same(await season.fetchValueBase({ demo: true }), base) &&
    !map.has(VALUE_KEY) && phoneCalls.length === 0);

  // --- a second sync does not replace the first baseline ---------------------
  // The free agents have changed (every one is 20 points better) AND this
  // browser has lost its copy. The cloud's are adopted and sent back.
  // (A later sitting: nothing this page had read from ESPN is still held.)
  map.clear();
  season.forgetCloud();
  espn.clearReadCache();
  installValueFetch({ scale: CLOUD.scale, name: CLOUD.name, wireScale: 30 });
  const second = await sync();
  ok('the second sync went up', second.res.ok, second.res.reason);
  ok('a second sync does not replace the first baseline',
    same(second.payload.schedule.valueBase, base), JSON.stringify(second.payload.schedule.valueBase));
  ok('nor is it replaced in the cloud', same(await inCloud(), base), JSON.stringify(await inCloud()));
  ok('and the cleared browser has the first one again', same(JSON.parse(map.get(VALUE_KEY) || 'null'), base), map.get(VALUE_KEY));

  // This browser holding DIFFERENT lines changes nothing: the cloud's win.
  const other = JSON.parse(JSON.stringify(base));
  other.lines.QB.waiver = 99;
  other.lines.QB.starter = 99;
  map.set(VALUE_KEY, JSON.stringify(other));
  const third = await sync();
  ok('a browser with lines of its own still sends the cloud\'s', same(third.payload.schedule.valueBase, base),
    JSON.stringify(third.payload.schedule.valueBase.lines.QB));
  ok('and takes the cloud\'s as its own', same(JSON.parse(map.get(VALUE_KEY)), base), map.get(VALUE_KEY));

  // NOT VACUOUS: with none in the cloud and none here, the same sync makes NEW
  // lines off the changed wire — so the three syncs above really were holding.
  cloud.configure({ transport: makeFake() });   // a cloud this league was never synced to
  map.clear();
  const fresh = await sync();
  lineIs(fresh.payload.schedule.valueBase, 'QB', { waiver: 30, starter: 30, agents: 1, starters: 4 },
    '(with nothing to hold to, the changed wire WOULD have moved the lines: QB waiver 30, the starter never below it)');
};

// ------------------------------------------------------------ value-laptop
//
// The computer on its own, no sync involved: the lines are made on the first
// ask, kept in this browser, and never made again.

SCENARIOS['value-laptop'] = async () => {
  const map = installStorage();
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
  // A new page load: everything this module remembers is let go of.
  const reload = () => { season.forgetCloud(); espn.clearReadCache(); };

  // --- half a reading makes nothing, and keeps nothing -----------------------
  installValueFetch({ scale: LIVE.scale, name: LIVE.name, byes: false });
  eq(await season.fetchValueBase(), null, 'bye weeks unknown: no lines');
  eq(map.has(VALUE_KEY), false, '…and nothing kept');
  reload();
  installValueFetch({ scale: LIVE.scale, name: LIVE.name, wireFails: 4 });
  eq(await season.fetchValueBase(), null, 'one week of the wire refused: no lines');
  eq(map.has(VALUE_KEY), false, '…and nothing kept, so the next load tries again');
  reload();

  // --- the first whole reading makes them ------------------------------------
  const calls = installValueFetch({ scale: LIVE.scale, name: LIVE.name });
  const first = await season.fetchValueBase();
  lineIs(first, 'QB', { waiver: 50, starter: 61.4, agents: 1, starters: 4 }, 'made from ESPN: QB');
  lineIs(first, 'RB', { waiver: 47, starter: 56.4, agents: 3, starters: 12 }, 'RB');
  lineIs(first, 'K', { waiver: 42, starter: 58.4, agents: 1, starters: 4 }, 'K');
  // Two a week since 2026-12-08: the most-owned list and the week's top projections (js/espn.js fetchFreeAgents).
  eq(wireReads(calls), 6, 'one wire read (two requests) for each week left');
  ok('kept in this browser under the league and season', same(JSON.parse(map.get(VALUE_KEY) || 'null'), first), [...map.keys()].join(' '));
  ok('a second ask on the same page is the same answer', (await season.fetchValueBase()) === first);
  eq(wireReads(calls), 6, 'for no further request');
  eq((await season.fetchPlayerValues()).byId.get(111).value, 5.7, 'and a starting QB at the starter line is worth half of 61.4 − 50');

  // --- the free agents change; the lines do not ------------------------------
  reload();
  const later = installValueFetch({ scale: LIVE.scale, name: LIVE.name, wireScale: 80 });
  const second = await season.fetchValueBase();
  ok('a second fetchValueBase after the free agents changed returns the same lines',
    same(second, first), JSON.stringify(second && second.lines.QB));
  eq(wireReads(later), 0, 'without reading the wire at all');
  eq((await season.fetchPlayerValues()).byId.get(111).value, 5.7, 'so nobody\'s value moved');

  // NOT VACUOUS: with the kept copy gone, the same ask makes different lines.
  reload();
  map.delete(VALUE_KEY);
  const remade = await season.fetchValueBase();
  lineIs(remade, 'QB', { waiver: 80, starter: 80, agents: 1, starters: 4 },
    '(with nothing kept, the changed wire WOULD have moved them)');

  // --- a browser that cannot keep them hands none out ------------------------
  reload();
  map.delete(VALUE_KEY);
  const set = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = (k, v) => {
    if (k === VALUE_KEY) throw new Error('quota');
    set(k, v);
  };
  eq(await season.fetchValueBase(), null, 'lines that cannot be kept are not handed out (they would differ next load)');
  globalThis.localStorage.setItem = set;

  // --- the sample league ------------------------------------------------------
  const before = installValueFetch({ scale: LIVE.scale, name: LIVE.name });
  map.delete(VALUE_KEY);
  const demo = await season.fetchValueBase({ demo: true });
  ok('the sample league has lines at every position', !!demo && ['QB', 'RB', 'WR', 'TE', 'K', 'DST'].every((p) => demo.lines[p]), JSON.stringify(demo));
  const demoVals = await season.fetchPlayerValues({ demo: true });
  ok('and values for its men', demoVals.byId.size >= 150 && [...demoVals.byId.values()].some((r) => r.value > 0), String(demoVals.byId.size));
  eq(before.length, 0, 'for no request');
  eq(map.has(VALUE_KEY), false, 'and they are never kept');
};

// ------------------------------------------------------------ pending-sync
//
// The trade offers waiting (Tim, 2026-10-11: "messages on any trade
// notifications you have"). The computer reads them off ESPN, the sync carries
// them on the schedule — no document of their own — and the phone reads them
// back with no request, each stamped with when ESPN was asked.
//
// The records are the DOCUMENTED shape (js/pending.js lists the sources); no
// real one could be measured. I am team 1.

const WAITING_KEY = 'ff.connection';
const offerRecord = (id, teamId, legs, over = {}) => ({
  id, type: 'TRADE_PROPOSAL', status: 'PENDING', isPending: true, executionType: 'EXECUTE', teamId,
  memberId: '{00000000-0000-0000-0000-000000000000}', scoringPeriodId: 3,
  proposedDate: Date.now() - 3600 * 1000, expirationDate: Date.now() + 2 * DAY, teamActions: {},
  items: legs.map(([playerId, fromTeamId, toTeamId]) => ({ type: 'TRADE', playerId, fromTeamId, toTeamId })),
  ...over,
});

/** ESPN as before, plus an answer to `view=mPendingTransactions`. Returns the pending reads made. */
function answerPending(records) {
  const inner = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (!/mPendingTransactions/.test(u)) return inner(url);
    asked.push(u);
    const body = records === null ? { id: Number(LEAGUE_ID) } : { pendingTransactions: records };
    return { ok: true, status: 200, async json() { return body; } };
  };
  return asked;
}

SCENARIOS['pending-sync'] = async () => {
  const map = installStorage();
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));
  const fake = makeFake();
  espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
  cloud.configure({ transport: fake });
  const choose = (teamId) => map.set(WAITING_KEY, JSON.stringify({ leagueId: LEAGUE_ID, season: SEASON, teamId }));
  const sync = async () => {
    espn.clearReadCache();
    const payload = await season.buildCloudPayload();
    const res = await cloud.syncUp(LEAGUE_ID, SEASON, payload, {});
    return { payload, res };
  };
  const inCloud = async () => {
    const res = await cloud.readDown(LEAGUE_ID, SEASON, { shapes: ['schedule'] });
    return res && res.ok && res.schedule ? res.schedule.pendingTrades : 'no schedule';
  };
  const RECORDS = [
    offerRecord('offer-to-me', 3, [[301, 3, 1], [302, 3, 1], [101, 1, 3]]),
    offerRecord('offer-by-me', 1, [[102, 1, 2], [201, 2, 1]]),
    offerRecord('offer-theirs', 3, [[303, 3, 4], [401, 4, 3]]),
    { id: 'a-claim', type: 'WAIVER', status: 'PENDING', teamId: 1, items: [{ type: 'ADD', playerId: 900, toTeamId: 1 }] },
  ];

  // --- nobody chosen: nothing is asked and nothing rides ----------------------
  installFetch(CLOUD.scale, CLOUD.name);
  let asked = answerPending(RECORDS);
  const none = await sync();
  ok('a sync with no team chosen goes up', none.res.ok, none.res.reason);
  eq(asked.length, 0, 'with no team chosen ESPN is not asked for offers at all');
  ok('and the schedule carries no pendingTrades', !('pendingTrades' in none.payload.schedule));
  const plainWrites = none.res.wrote;

  // --- team 1 chosen: the sync reads them once and carries them ---------------
  choose(1);
  const before = Date.now();
  const first = await sync();
  const after = Date.now();
  ok('the sync went up', first.res.ok, first.res.reason);
  eq(asked.length, 1, 'one read of the offers a sync');
  const sent = first.payload.schedule.pendingTrades;
  ok('the sync\'s schedule carries pendingTrades', !!sent, JSON.stringify(Object.keys(first.payload.schedule)));
  eq(sent && sent.teamId, 1, 'saying whose they are');
  ok('and when ESPN was asked', !!sent && sent.at >= before && sent.at <= after, String(sent && sent.at));
  ok('my two offers, and neither the other teams\' nor the waiver claim',
    same((sent ? sent.offers : []).map((o) => o.id), ['offer-to-me', 'offer-by-me']), JSON.stringify(sent && sent.offers));
  ok('cut to the contract\'s fields', !!sent && sent.offers.every((o) =>
    same(Object.keys(o), ['id', 'withTeamId', 'get', 'send', 'proposedAt', 'expiresAt', 'fromMe'])), JSON.stringify(sent && sent.offers[0]));
  ok('the schedule beside them is what it was', same(first.payload.schedule.games, none.payload.schedule.games));
  eq(first.res.wrote, plainWrites, 'in the same number of documents');
  ok('no document of their own: they are in the schedule document',
    same(await inCloud(), sent) && ![...fake.docs.keys()].some((p) => /pending|offer/i.test(p)), [...fake.docs.keys()].join(' '));

  // --- the phone: nothing local but the team, and ESPN must not be asked ------
  season.forgetCloud();
  espn.clearReadCache();
  const phoneCalls = installFetch(LIVE.scale, LIVE.name);
  asked = answerPending([offerRecord('a-live-one', 2, [[202, 2, 1]])]);
  const onPhone = await season.fetchPendingTrades();
  eq(phoneCalls.length + asked.length, 0, 'fetchPendingTrades on the synced copy made ZERO ESPN requests');
  ok('the phone is told the two offers', same(onPhone.map((o) => o.id), ['offer-to-me', 'offer-by-me']), JSON.stringify(onPhone));
  ok('each with asOf — when the computer asked ESPN', onPhone.length === 2 && onPhone.every((o) => o.asOf === sent.at),
    JSON.stringify(onPhone.map((o) => o.asOf)));
  const { asOf, ...bare } = onPhone[0] || {};
  ok('and otherwise exactly what went up', same(bare, sent.offers[0]), JSON.stringify(bare));
  ok('to me: the men coming, the man leaving, not from me',
    same([onPhone[0].withTeamId, onPhone[0].get, onPhone[0].send, onPhone[0].fromMe], [3, [301, 302], [101], false]));
  ok('by me: fromMe', same([onPhone[1].withTeamId, onPhone[1].get, onPhone[1].send, onPhone[1].fromMe], [2, [201], [102], true]));
  ok('a caller may name the team itself', same((await season.fetchPendingTrades({ teamId: '1' })).map((o) => o.id), ['offer-to-me', 'offer-by-me']));

  // Whose they are is checked: a copy synced for team 1 says nothing to team 3.
  ok('a copy synced for team 1, asked for team 3: []', same(await season.fetchPendingTrades({ teamId: 3 }), []));
  choose(3);
  ok('nor to a phone whose chosen team is another', same(await season.fetchPendingTrades(), []));
  map.delete(WAITING_KEY);
  ok('nor to a phone with no team chosen', same(await season.fetchPendingTrades(), []));
  choose(1);
  eq(phoneCalls.length + asked.length, 0, 'and none of that asked ESPN either');

  // An offer that has lapsed since the sync is not shown as waiting.
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 3 * DAY;
    ok('three days on, both have lapsed: []', same(await season.fetchPendingTrades(), []));
  } finally {
    Date.now = realNow;
  }
  eq((await season.fetchPendingTrades()).length, 2, '(and back at today they are there again)');

  // A copy that carries no time of its own falls back on the sync's.
  {
    const p = `leagues/${LEAGUE_ID}/seasons/${SEASON}/parts/schedule`;
    const kept = fake.docs.get(p);
    const doc = JSON.parse(kept);
    const body = JSON.parse(doc.json.join(''));
    delete body.pendingTrades.at;
    body.pendingTrades.offers.push({ id: 'rubbish' }, null, 7);
    fake.docs.set(p, JSON.stringify({ ...doc, json: [JSON.stringify(body)] }));
    season.forgetCloud();
    const got = await season.fetchPendingTrades();
    const meta = JSON.parse(fake.docs.get(`leagues/${LEAGUE_ID}/seasons/${SEASON}`));
    ok('with no time of its own, asOf is the sync\'s', got.length === 2 && got.every((o) => o.asOf === Date.parse(meta.syncedAt)),
      JSON.stringify(got.map((o) => o.asOf)));
    ok('and rubbish in the copy is dropped, not thrown on', same(got.map((o) => o.id), ['offer-to-me', 'offer-by-me']));
    fake.docs.set(p, kept);
    season.forgetCloud();
  }

  // --- more than twenty waiting: twenty go up ---------------------------------
  installFetch(CLOUD.scale, CLOUD.name);
  asked = answerPending(Array.from({ length: 25 }, (_, i) => offerRecord(`many-${i}`, 3, [[500 + i, 3, 1], [101, 1, 3]])));
  const many = await sync();
  eq(many.payload.schedule.pendingTrades.offers.length, 20, 'twenty-five waiting: twenty go up');
  ok('the first twenty, in ESPN\'s order',
    same(many.payload.schedule.pendingTrades.offers.map((o) => o.id), Array.from({ length: 20 }, (_, i) => `many-${i}`)));

  // --- the offers are answered: the next sync takes them away -----------------
  installFetch(CLOUD.scale, CLOUD.name);
  asked = answerPending(null);          // ESPN's answer with nothing waiting: no key at all
  const gone = await sync();
  ok('the next sync went up', gone.res.ok, gone.res.reason);
  eq(asked.length, 1, '(ESPN was asked)');
  // Nothing waits any more, so no offer goes up; but the offer YOU sent left the
  // list without a known end, so it rides as ended (2026-10-22: "If a sent
  // trade is either expired or denied, put it in the notifications section").
  const left = gone.payload.schedule.pendingTrades;
  ok('with none waiting no offer goes up', left && same(left.offers, []), JSON.stringify(left));
  ok('only the offer you sent comes back, as no longer pending',
    left && same((left.ended || []).map((e) => [e.id, e.reason]), [['offer-by-me', 'gone']]), JSON.stringify(left && left.ended));
  const upNow = await inCloud();
  ok('and the cloud\'s schedule holds no offer, only that ended one', upNow && same(upNow.offers, []) && (upNow.ended || []).length === 1, JSON.stringify(upNow));
  season.forgetCloud();
  ok('so the phone is told none', same(await season.fetchPendingTrades(), []));

  // --- ESPN refusing the offers does not stop a sync --------------------------
  installFetch(CLOUD.scale, CLOUD.name);
  const inner = globalThis.fetch;
  globalThis.fetch = async (url) => (/mPendingTransactions/.test(String(url))
    ? { ok: false, status: 500, async json() { return {}; } }
    : inner(url));
  const refused = await sync();
  ok('a sync whose offers read is refused still goes up', refused.res.ok, refused.res.reason);
  ok('carrying none', !('pendingTrades' in refused.payload.schedule));
};

// ------------------------------------------------------------ pending-moves
//
// Tim, 2026-10-22: "If I have a player being pulled from the waivers that
// should show up somewhere. All of these types of things should be shown."
// The computer reads the waiting claims with the offers, names the men once,
// and the sync carries them on the same schedule; the phone reads them back
// with no request. Documented record shape (js/pending.js lists the sources).

const claimRecord = (id, bidAmount, add, drop, over = {}) => ({
  id, type: 'WAIVER', status: 'PENDING', isPending: true, executionType: 'EXECUTE', teamId: 1,
  bidAmount, scoringPeriodId: 3, proposedDate: Date.now() - 3600 * 1000, processDate: Date.now() + DAY,
  items: [
    ...(add !== null ? [{ type: 'ADD', playerId: add, fromTeamId: 0, toTeamId: 1 }] : []),
    ...(drop !== null ? [{ type: 'DROP', playerId: drop, fromTeamId: 1, toTeamId: 0 }] : []),
  ],
  ...over,
});

SCENARIOS['pending-moves'] = async () => {
  const map = installStorage();
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));
  const fake = makeFake();
  espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
  cloud.configure({ transport: fake });
  map.set(WAITING_KEY, JSON.stringify({ leagueId: LEAGUE_ID, season: SEASON, teamId: 1 }));
  const sync = async () => {
    espn.clearReadCache();
    const payload = await season.buildCloudPayload();
    const res = await cloud.syncUp(LEAGUE_ID, SEASON, payload, {});
    return { payload, res };
  };
  const RECORDS = [
    offerRecord('offer-to-me', 3, [[301, 3, 1], [101, 1, 3]]),
    offerRecord('offer-by-me', 1, [[102, 1, 2], [201, 2, 1]]),
    claimRecord('claim-faab', 7, 9001, 9002),
    claimRecord('claim-plain', 0, 9003, null),
    claimRecord('claim-theirs', 4, 9004, null, { teamId: 2 }),
  ];

  // --- the computer: one read, both kinds, the men named ----------------------
  installFetch(CLOUD.scale, CLOUD.name);
  let asked = answerPending(RECORDS);
  const live = await season.fetchPendingMoves();
  eq(asked.length, 1, 'one read of ESPN\'s waiting list for both kinds');
  ok('both trade directions', same(live.offers.map((o) => [o.id, o.fromMe]), [['offer-to-me', false], ['offer-by-me', true]]), JSON.stringify(live.offers));
  ok('my two claims, not another team\'s', same(live.claims.map((c) => c.id), ['claim-faab', 'claim-plain']), JSON.stringify(live.claims));
  const [faab, plain] = live.claims;
  ok('the FAAB claim: its bid, the man coming and going, named, first in line',
    !!faab && faab.bid === 7 && faab.add === 9001 && faab.drop === 9002 && faab.addName === 'Free Agent 1' && faab.dropName === 'Free Agent 2' && faab.order === 1,
    JSON.stringify(faab));
  ok('the no-FAAB claim: bid 0, nobody dropped, second in line',
    !!plain && plain.bid === 0 && plain.drop === null && plain.addName === 'Free Agent 3' && plain.order === 2, JSON.stringify(plain));

  // --- the sync carries them on the schedule ----------------------------------
  const up = await sync();
  ok('the sync went up', up.res.ok, up.res.reason);
  const sent = up.payload.schedule.pendingTrades;
  ok('the claims ride with the offers', !!sent && same(sent.claims.map((c) => c.id), ['claim-faab', 'claim-plain']), JSON.stringify(sent));
  ok('with their names', !!sent && sent.claims[0].addName === 'Free Agent 1');
  ok('still no document of their own', ![...fake.docs.keys()].some((p) => /pending|offer|claim/i.test(p)), [...fake.docs.keys()].join(' '));

  // --- the phone: zero ESPN requests ------------------------------------------
  season.forgetCloud();
  espn.clearReadCache();
  const phoneCalls = installFetch(LIVE.scale, LIVE.name);
  asked = answerPending([claimRecord('a-live-one', 1, 9005, null)]);
  const onPhone = await season.fetchPendingMoves();
  eq(phoneCalls.length + asked.length, 0, 'fetchPendingMoves on the synced copy made ZERO ESPN requests');
  ok('the phone is told both offers', same(onPhone.offers.map((o) => o.id), ['offer-to-me', 'offer-by-me']));
  ok('and both claims, bid and names as sent', same(onPhone.claims.map((c) => [c.id, c.bid, c.addName]), [['claim-faab', 7, 'Free Agent 1'], ['claim-plain', 0, 'Free Agent 3']]),
    JSON.stringify(onPhone.claims));
  ok('each with asOf', onPhone.claims.every((c) => c.asOf === sent.at));

  // --- time passes on the phone: processed claims and lapsed offers go --------
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 1.5 * DAY;
    const later = await season.fetchPendingMoves();
    ok('a day and a half on, the claims have processed: none shown', same(later.claims, []), JSON.stringify(later.claims));
    ok('the offers still stand (two days to answer)', later.offers.length === 2);
    Date.now = () => realNow() + 3 * DAY;
    ok('three days on, the offers have lapsed too', same((await season.fetchPendingMoves()).offers, []));
  } finally {
    Date.now = realNow;
  }
  eq(phoneCalls.length + asked.length, 0, 'and none of that asked ESPN');

  // --- an offer ESPN no longer lists is gone on the next sync -----------------
  installFetch(CLOUD.scale, CLOUD.name);
  asked = answerPending([RECORDS[1], RECORDS[3]]);
  const next = await sync();
  ok('the next sync carries only what ESPN still lists',
    same([next.payload.schedule.pendingTrades.offers.map((o) => o.id), next.payload.schedule.pendingTrades.claims.map((c) => c.id)], [['offer-by-me'], ['claim-plain']]),
    JSON.stringify(next.payload.schedule.pendingTrades));
  season.forgetCloud();
  installFetch(LIVE.scale, LIVE.name);
  const after = await season.fetchPendingMoves();
  ok('so the phone shows only those', same([after.offers.map((o) => o.id), after.claims.map((c) => c.id)], [['offer-by-me'], ['claim-plain']]));

  // --- claims only: still carried ---------------------------------------------
  installFetch(CLOUD.scale, CLOUD.name);
  answerPending([RECORDS[2]]);
  const onlyClaim = await sync();
  ok('a claim with no offer still rides', !!onlyClaim.payload.schedule.pendingTrades
    && same(onlyClaim.payload.schedule.pendingTrades.offers, []) && onlyClaim.payload.schedule.pendingTrades.claims.length === 1,
    JSON.stringify(onlyClaim.payload.schedule.pendingTrades));
};

// ---------------------------------------------------------- trade-outcome
//
// Tim, 2026-10-22: "If a sent trade is either expired or denied, put it in the
// notifications section …". The computer remembers the offers I sent; when one
// is no longer on ESPN's waiting list, ONE history read says why (or that it
// went through); the sync carries the ended ones; the phone shows them with no
// request, and a dismiss there is remembered there. I am team 1.

/** ESPN as before; the history read (`mTransactions2`) carries `transactions`. Returns those reads. */
function answerHistory(transactions) {
  const inner = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    const res = await inner(url, opts);
    if (!/mTransactions2/.test(u)) return res;
    asked.push(u);
    const body = { ...(await res.json()), transactions };
    return { ok: true, status: 200, async json() { return body; } };
  };
  return asked;
}

SCENARIOS['trade-outcome'] = async () => {
  const map = installStorage();
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));
  const outcome = await import(moduleUrl('js/trade-outcome.js'));
  const fake = makeFake();
  espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
  cloud.configure({ transport: fake });
  map.set(WAITING_KEY, JSON.stringify({ leagueId: LEAGUE_ID, season: SEASON, teamId: 1 }));
  const reads = (calls) => calls.filter((u) => /mTransactions2/.test(u)).length;
  const deq = (a, b, msg) => ok(msg, same(a, b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

  // Read 1: three of mine waiting and one to me. Nothing ended, no history read.
  const OFFERS = [
    offerRecord('mine-declined', 1, [[102, 1, 2], [201, 2, 1]]),
    offerRecord('mine-quiet', 1, [[103, 1, 3], [301, 3, 1]]),
    offerRecord('mine-accepted', 1, [[104, 1, 2], [202, 2, 1]]),
    offerRecord('to-me', 3, [[302, 3, 1], [105, 1, 3]]),
  ];
  let calls = installFetch(CLOUD.scale, CLOUD.name);
  answerPending(OFFERS);
  let hist = answerHistory([]);
  const first = await season.fetchPendingMoves();
  deq(first.ended, [],'while they wait, nothing has ended');
  eq(hist.length + reads(calls), 0, 'and ESPN\'s history is not asked');

  // Read 2: the list is empty. The history: a decline, an accept, nothing on the third.
  espn.clearReadCache();
  calls = installFetch(CLOUD.scale, CLOUD.name);
  answerPending([]);
  hist = answerHistory([
    { id: 'dec', type: 'TRADE_DECLINE', status: 'EXECUTED', relatedTransactionId: 'mine-declined', processDate: Date.now() - 60 * 1000 },
    { id: 'acc', type: 'TRADE_ACCEPT', status: 'EXECUTED', relatedTransactionId: 'mine-accepted', processDate: Date.now() - 60 * 1000 },
  ]);
  const second = await season.fetchPendingMoves();
  eq(hist.length, 1, 'gone from the list: ONE history read');
  ok('declined, and "no longer pending" for the one nothing explains',
    same(second.ended.map((e) => [e.id, e.reason]), [['mine-declined', 'declined'], ['mine-quiet', 'gone']]), JSON.stringify(second.ended));
  ok('the accepted one is never listed; nor the one sent TO me', !second.ended.some((e) => /accepted|to-me/.test(e.id)));

  // Read 3: nothing new missing: no history read, the ended ones still there.
  espn.clearReadCache();
  calls = installFetch(CLOUD.scale, CLOUD.name);
  answerPending([]);
  hist = answerHistory([]);
  const third = await season.fetchPendingMoves();
  eq(hist.length, 0, 'the next read asks the history nothing');
  deq(third.ended.map((e) => e.id), ['mine-declined', 'mine-quiet'], 'and still lists them until handled');

  // A read that could not have listed anything (no list in the answer, no bridge) judges nothing.
  espn.clearReadCache();
  installFetch(CLOUD.scale, CLOUD.name);
  answerPending(null);
  deq((await season.fetchPendingMoves()).ended.map((e) => e.id), ['mine-declined', 'mine-quiet'], 'an answer with no list changes nothing');

  // The sync carries them.
  espn.clearReadCache();
  installFetch(CLOUD.scale, CLOUD.name);
  answerPending([]);
  answerHistory([]);
  const payload = await season.buildCloudPayload();
  const res = await cloud.syncUp(LEAGUE_ID, SEASON, payload, {});
  ok('the sync went up', res.ok, res.reason);
  const up = payload.schedule.pendingTrades;
  ok('the schedule carries the ended offers, though nothing is waiting',
    !!up && same(up.offers, []) && same((up.ended || []).map((e) => [e.id, e.reason]), [['mine-declined', 'declined'], ['mine-quiet', 'gone']]),
    JSON.stringify(up));

  // The phone: a browser of its own (nothing remembered), zero ESPN requests.
  season.forgetCloud();
  espn.clearReadCache();
  for (const k of [...map.keys()]) if (k.startsWith('ff.trades.sent.')) map.delete(k);
  const phoneCalls = installFetch(LIVE.scale, LIVE.name);
  const onPhone = await season.fetchPendingMoves();
  eq(phoneCalls.length, 0, 'the phone made ZERO ESPN requests');
  deq(onPhone.ended.map((e) => [e.id, e.reason]), [['mine-declined', 'declined'], ['mine-quiet', 'gone']], 'and shows both ended offers');
  outcome.markHandled(LEAGUE_ID, SEASON, 1, 'mine-declined');
  deq((await season.fetchPendingMoves()).ended.map((e) => e.id), ['mine-quiet'], 'dismissed on the phone: gone there');
  eq(phoneCalls.length, 0, 'still no request');
};

// ---------------------------------------------------------- out-for-season
//
// Tim, 2026-10-12: "I just saw a trade offer with a player that was out for the
// rest of the season, which should never happen." ESPN's own flag
// (`injuryDetails.outForSeason`, kona_playercard only) is read once for the
// out men, kept in this browser, carried up in the sync, and read back on the
// phone with no request (rule 20).

SCENARIOS['out-for-season'] = async () => {
  OUT_MEN = true;
  const map = installStorage();
  const cloud = await import(moduleUrl('js/cloud.js'));
  const espn = await import(moduleUrl('js/espn.js'));
  const season = await import(moduleUrl('js/season.js'));
  const man = (teams, id) => teams.flatMap((t) => t.players).find((p) => String(p.playerId) === String(id));
  const cards = (calls) => calls.filter((u) => /kona_playercard/.test(u));

  // --- live, no cloud: one read for the whole span ----------------------------
  espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
  let calls = installFetch(LIVE.scale, LIVE.name);
  const live = await season.fetchWeeksRosters(WEEKS);
  eq(cards(calls).length, 1, 'live: ONE kona_playercard request for three weeks of rosters');
  ok('asking for exactly the three out men',
    same(((calls.filters || [])[0] || {}).players?.filterIds?.value, [114, 213, 312]), JSON.stringify(calls.filters));
  const w3 = live.get(3);
  eq(man(w3, 114).injuryDetails?.outForSeason, true, 'live: 114 carries ESPN\'s out-for-season flag');
  ok('live: 213 carries outForSeason false and his return date',
    same(man(w3, 213).injuryDetails, { outForSeason: false, returnDate: '2026-10-25', type: 'Ankle' }),
    JSON.stringify(man(w3, 213).injuryDetails));
  ok('live: 312, whom ESPN said nothing usable about, carries nothing (not known)',
    !('injuryDetails' in man(w3, 312)), JSON.stringify(man(w3, 312)));
  ok('live: a healthy man carries nothing', !('injuryDetails' in man(w3, 100)));
  ok('the starters view carries it too', man(w3.map((t) => ({ players: [...(t.starters || []), ...(t.bench || [])] })), 114)?.injuryDetails?.outForSeason === true);
  ok('kept in this browser', [...map.keys()].some((k) => k.startsWith('ff.injury.1.')), [...map.keys()].join(' '));
  await season.fetchWeekRosters(2);
  eq(cards(calls).length, 1, 'a later week read on the same page asks again for nothing');

  // --- the sync carries them ---------------------------------------------------
  espn.clearReadCache();     // the minute-long shared read would answer the sync
  const fake = makeFake();
  const seeded = await seedCloud(cloud, espn, season, fake);
  ok('the sync went up', seeded.res.ok, seeded.res.reason);
  eq(cards(seeded.calls).length, 1, 'the sync read the injury details once, fresh');
  const sent = seeded.payload.schedule.injuryDetails;
  ok('the sync\'s schedule carries injuryDetails', !!sent, JSON.stringify(Object.keys(seeded.payload.schedule)));
  ok('for 114 (out for the season) and 213 (back), not 312',
    !!sent && same(Object.keys(sent.byId).sort(), ['114', '213']) && sent.byId[114].outForSeason === true
      && sent.byId[213].outForSeason === false, JSON.stringify(sent));
  ok('with when ESPN was asked', !!sent && Number.isFinite(sent.at));

  // --- the phone: nothing local, ESPN must not be asked ------------------------
  // This browser's own copies go, as on a phone that never read ESPN.
  map.clear();
  season.forgetOpen();
  season.forgetCloud();
  espn.clearReadCache();
  calls = installFetch(LIVE.scale, LIVE.name);
  const onPhone = await season.fetchWeekRosters(3);
  eq(cards(calls).length, 0, 'PHONE: no kona_playercard request on the synced copy');
  eq(calls.length, 0, 'PHONE: no ESPN request at all');
  eq(man(onPhone.teams, 114).injuryDetails?.outForSeason, true, 'PHONE: 114 still carries ESPN\'s out-for-season flag');
  eq(man(onPhone.teams, 213).injuryDetails?.outForSeason, false, 'PHONE: and 213 still carries false');
  ok('PHONE: 312 carries nothing', !('injuryDetails' in man(onPhone.teams, 312)));

  // --- an older synced copy, from before this existed --------------------------
  {
    const p = `leagues/${LEAGUE_ID}/seasons/${SEASON}/parts/schedule`;
    const doc = JSON.parse(fake.docs.get(p));
    const body = JSON.parse(doc.json.join(''));
    delete body.injuryDetails;
    fake.docs.set(p, JSON.stringify({ ...doc, json: [JSON.stringify(body)] }));
    season.forgetCloud();
    const old = await season.fetchWeekRosters(3);
    // (The NFL schedule is re-read here after forgetCloud with or without this
    // change — measured 2026-10-14 — so the claim is about the injury read.)
    eq(cards(calls).length, 0, 'OLD COPY: still no kona_playercard request');
    ok('OLD COPY: nobody carries the flag — not known, so the old rule stands',
      old.teams.every((t) => t.players.every((p) => !('injuryDetails' in p))));
  }
};

// ------------------------------------------------------- the season's last copy
//
// js/cloud.js "the season vault" (its own suite is test-season-vault.mjs). Here,
// the bar: what it says of a copy marked final, that nothing automatic touches
// one, and that the button still sends once the season is an earlier one.

/** Every clock in the page moved to this moment. */
function setClock(y, m, d) {
  const Real = Date;
  const shift = new Real(y, m - 1, d, 12).getTime() - Real.now();
  globalThis.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); }
    static now() { return Real.now() + shift; }
  };
}

/**
 * A copy in the account, sent on that day and marked final. Made in a process of
 * its own (`--seed`): js/bridge.js decides at import whether there is a window,
 * so this one must not have loaded it before the page brings the extension.
 */
async function seedFinal(y, m, d) {
  const res = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--seed', y, m, d].map(String), { encoding: 'utf8' });
  const docs = JSON.parse(res.stdout.trim().split('\n').pop());
  const fake = makeFake();
  for (const [k, v] of docs) fake.docs.set(k, v);
  const p = `leagues/${LEAGUE_ID}/seasons/${SEASON}`;
  setClock(y, m, d);
  fake.docs.set(p, JSON.stringify({ ...JSON.parse(fake.docs.get(p)), final: { at: new Date().toISOString(), weeks: SYNCED_WEEKS.length } }));
  (await import(moduleUrl('js/cloud.js'))).configure({ transport: fake });
  return { fake, index: p };
}
async function seedOnly(y, m, d) {
  setClock(Number(y), Number(m), Number(d));
  const fake = makeFake();
  await seedCloud(await import(moduleUrl('js/cloud.js')), await import(moduleUrl('js/espn.js')), await import(moduleUrl('js/season.js')), fake);
  process.stdout.write(`${JSON.stringify([...fake.docs])}\n`, () => process.exit(0));
  await new Promise(() => {});
}
const barText = (document) => document.getElementById('connBar').textContent.replace(/\s+/g, ' ').trim();
const LIVE_PAGE = { prefs: { 'home.source': 'live' }, connection: { leagueId: LEAGUE_ID, season: SEASON, teamId: 1 } };

SCENARIOS['final-phone'] = async () => {
  await seedFinal(2027, 1, 8);
  setClock(2027, 9, 15);
  const { document, store } = await bootPage('index.html', { ...LIVE_PAGE, espnScale: LIVE });
  const text = barText(document);
  ok('the bar calls it the final copy, and says the season is over', /Final 2026 copy of .*The season is over\./.test(text) && text.includes(CLOUD.name), text);
  ok('and nothing about it is out of date', !/out of date|stale/i.test(text) && document.querySelectorAll('.conn-chip.is-stale').length === 0, text);
  eq(document.getElementById('connBar').className, 'conn ok', 'nor is the bar loud');
  ok('the league is on screen', document.querySelectorAll('tbody td').length > 10);
  eq(store.espnCalls.length, 0, 'and ESPN was never asked');
};

SCENARIOS['final-laptop'] = async () => {
  const { fake } = await seedFinal(2027, 1, 10);
  const { document, store } = await bootPage('index.html', { ...LIVE_PAGE, withBridge: LIVE, waitMs: 4000 });
  eq(fake.log.paths.filter((p) => !p.startsWith('users/')).join(' '), '', 'IN JANUARY, A FINAL COPY: the automatic send writes nothing');
  ok('the bar says it is up', /Final 2026 copy sent to your phone/.test(barText(document)), barText(document));
  ok('and noted it, so the next page does not ask again', /"final":true/.test(store.saved.get('ff.cloud') || ''), store.saved.get('ff.cloud'));
};

SCENARIOS['final-resend'] = async () => {
  const { fake, index } = await seedFinal(2027, 1, 10);
  setClock(2027, 9, 15);
  const { window, document } = await bootPage('index.html', { ...LIVE_PAGE, withBridge: LIVE, waitMs: 4000 });
  eq(fake.log.paths.filter((p) => !p.startsWith('users/')).join(' '), '', 'SEPTEMBER 2027: nothing of 2026 is sent by itself');
  const button = document.getElementById('connCloudSync');
  ok('but the button is there', Boolean(button), barText(document));
  if (!button) return;
  button.dispatchEvent(new window.Event('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 4000));
  ok('and sends the whole season again', fake.log.paths.filter((p) => /\/(rosters|wire)\//.test(p)).length === 2 * SYNCED_WEEKS.length, fake.log.paths.join(' '));
  eq(fake.log.paths.filter((p) => !p.startsWith('users/')).pop(), index, 'the index last');
  ok('and it is still the final copy', Boolean(JSON.parse(fake.docs.get(index)).final));
};

// =========================================================================
// RUNNER
// =========================================================================

const self = fileURLToPath(import.meta.url);
const asked = process.argv[2];

if (asked === '--seed') await seedOnly(...process.argv.slice(3));
if (asked) {
  const fn = SCENARIOS[asked];
  if (!fn) {
    console.log(`no scenario named ${asked}`);
    process.exit(2);
  }
  const rejections = [];
  process.on('unhandledRejection', (e) => rejections.push(String((e && e.message) || e)));
  try {
    await fn();
  } catch (err) {
    fails.push(`threw: ${(err && err.stack) || err}`);
  }
  // Nothing here may take a page down. A bar that throws leaves a reader
  // looking at half a page with no idea why.
  ok('no unhandled rejections', rejections.length === 0, rejections.join(' | '));

  console.log(results.join('\n'));
  console.log(JSON.stringify({ scenario: asked, pass, fails }));
  process.exit(fails.length ? 1 : 0);
}

const order = Object.keys(SCENARIOS);
let total = 0;
let failed = 0;
for (const name of order) {
  const res = spawnSync(process.execPath, [self, name], { encoding: 'utf8', timeout: 5 * 60 * 1000 });
  const out = (res.stdout || '') + (res.stderr || '');
  const line = (res.stdout || '').trim().split('\n').filter(Boolean).pop();
  let parsed = null;
  try { parsed = JSON.parse(line); } catch { /* fall through */ }

  if (!parsed) {
    failed++;
    console.log(`FAIL ${name} — no result`);
    console.log(out.trimEnd().split('\n').slice(-25).map((l) => `    ${l}`).join('\n'));
    continue;
  }
  total += parsed.pass;
  if (parsed.fails.length) {
    failed++;
    console.log(`FAIL ${name}  (${parsed.pass} passed, ${parsed.fails.length} failed)`);
    for (const f of parsed.fails) console.log(`   ✗ ${f}`);
  } else {
    console.log(`PASS ${name}  (${parsed.pass} assertions)`);
  }
}

console.log(failed
  ? `\n${failed} of ${order.length} scenarios failed`
  : `\nAll ${total} assertions passed across ${order.length} scenarios`);
process.exit(failed ? 1 : 0);
