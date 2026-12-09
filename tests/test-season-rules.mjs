// What counts as a RESULT, what counts as the REGULAR SEASON, and the small
// reads around them — js/season.js and js/espn.js, then the two pages that
// rank a table by record.
//
//   node test-season-rules.mjs            all scenarios, one child each
//   node test-season-rules.mjs <scenario> one (no loader needed by any of them)
//
// Every number here starts life as a RAW ESPN payload fed through a stub
// `fetch`, so the real decoders, the real routing and the real pages are what
// is under test. The fixture is shaped to make each rule falsifiable:
//
//   week 1   A–C 50–50 TIE          B–D 150–10 HOME
//   week 2   A–D 50–40 HOME         B–C 150–151 AWAY
//   week 3   A–B 0–0 UNDECIDED      C–D 30–20 UNDECIDED   <- Thursday night
//   week 4   A–B 200–0 HOME, playoffTierType WINNERS_BRACKET
//            C–D  90–80 HOME, LOSERS_CONSOLATION_LADDER
//            (and a bye seed: home only, UNDECIDED)
//
// Records through the regular season: A 1-0-1 (PF 100), B 1-1 (PF 300),
// C 1-0-1 (PF 201), D 0-2 (PF 50). By ESPN's order — win percentage with a
// tie as half a win, then points for — that is C, A, B, D. Sorting by wins
// alone puts B first; counting week 3 makes C 2-0-1; counting week 4 makes A
// 2-0-1 and first. Each of those mistakes moves a visible answer.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { REPO, moduleUrl } from './repo.mjs';

// ------------------------------------------------------------------ scoring

let pass = 0;
const fails = [];
const ok = (msg, cond, extra = '') => {
  if (cond) pass++;
  else fails.push(`${msg}${extra ? ` — ${String(extra).slice(0, 300)}` : ''}`);
};
const eq = (a, b, msg) =>
  ok(msg, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

// ------------------------------------------------------------------ fixture

const LEAGUE_ID = '5550001';
const SEASON = 2026;
const TEAMS = [
  { id: 1, abbrev: 'A', name: 'Alpha' },
  { id: 2, abbrev: 'B', name: 'Bravo' },
  { id: 3, abbrev: 'C', name: 'Charlie' },
  { id: 4, abbrev: 'D', name: 'Delta' },
];

const game = (week, h, hp, a, ap, winner, tier = 'NONE') => ({
  matchupPeriodId: week,
  home: { teamId: h, totalPoints: hp },
  away: { teamId: a, totalPoints: ap },
  winner,
  playoffTierType: tier,
});

function scheduleRaw({ legacy = false, three = false } = {}) {
  const games = [
    game(1, 1, 50, 3, 50, 'TIE'),
    game(1, 2, 150, 4, 10, 'HOME'),
    game(2, 1, 50, 4, 40, 'HOME'),
    game(2, 2, 150, 3, 151, 'AWAY'),
    // ESPN order puts his game (Delta's) SECOND, so "his game first" is a
    // real reordering rather than an accident of the feed.
    game(3, 1, 0, 2, 0, 'UNDECIDED'),
    game(3, 3, 30, 4, 20, 'UNDECIDED'),
    game(4, 1, 200, 2, 0, 'HOME', 'WINNERS_BRACKET'),
    game(4, 3, 90, 4, 80, 'HOME', 'LOSERS_CONSOLATION_LADDER'),
    { matchupPeriodId: 4, home: { teamId: 1, totalPoints: 0 }, winner: 'UNDECIDED', playoffTierType: 'WINNERS_BRACKET' },
  ];
  if (three) {
    // Week 3 decided as well (A–B 60–70 AWAY, C–D 30–20 HOME), for the "one
    // played week's lineups could not be read" scenarios: four of six games
    // still have a projection, which is MORE than half and covers every team.
    // Records then: A 1-1-1 (PF 160), B 2-1 (370), C 2-0-1 (231), D 0-3 (70).
    games[4] = game(3, 1, 60, 2, 70, 'AWAY');
    games[5] = game(3, 3, 30, 4, 20, 'HOME');
  }
  if (legacy) {
    // An old synced copy / hand fixture: no `winner`, no tier. Week 3's
    // in-progress game then counts as played under the old points rule — the
    // fallback keeps exactly the behaviour these payloads always had.
    for (const g of games) { delete g.winner; delete g.playoffTierType; }
    return games.filter((g) => g.matchupPeriodId <= 3);
  }
  return games;
}

function leaguePayload(opts) {
  return {
    settings: {
      name: 'Rules League',
      size: 4,
      scheduleSettings: { matchupPeriodCount: 3, playoffTeamCount: 2 },
      rosterSettings: { lineupSlotCounts: { 0: 1, 20: 1 } },
    },
    members: [],
    teams: TEAMS.map((t) => ({ id: t.id, name: t.name, abbrev: t.abbrev, roster: { entries: [] } })),
    schedule: scheduleRaw(opts),
  };
}

/**
 * ESPN's glance fields as measured on public league 1241838, 2026-10-02
 * (Omarion Hampton, week 4): `ratings` on the pool entry, and the season line
 * (statSourceId 0, split 0) beside LAST season's, which must not be the one read.
 */
const GLANCE_RATINGS = { 0: { positionalRanking: 23, totalRanking: 104, totalRating: 30.4 } };
const GLANCE_STATS = [
  { statSourceId: 0, statSplitTypeId: 0, scoringPeriodId: 0, seasonId: 2025, appliedTotal: 119.7, appliedAverage: 13.3 },
  { statSourceId: 0, statSplitTypeId: 0, scoringPeriodId: 0, seasonId: SEASON, appliedTotal: 30.4, appliedAverage: 10.133333333333333 },
];

/** One QB starting, one on the bench, projections for every week. */
function rosterPayload(week, mode = {}) {
  return {
    settings: { name: 'Rules League' },
    members: [],
    teams: TEAMS.map((t) => ({
      id: t.id,
      name: t.name,
      abbrev: t.abbrev,
      roster: {
        entries: [0, 20].map((slot, i) => ({
          playerId: t.id * 100 + i,
          lineupSlotId: slot,
          playerPoolEntry: {
            ...(mode.glance && t.id === 1 && i === 0 ? { ratings: GLANCE_RATINGS } : {}),
            player: {
              id: t.id * 100 + i,
              fullName: `${t.abbrev} QB${i}`,
              defaultPositionId: 1,
              proTeamId: 1 + i,
              injuryStatus: 'ACTIVE',
              stats: [
                { scoringPeriodId: week, statSourceId: 1, statSplitTypeId: 1, appliedTotal: 20 + t.id + i },
                ...(week <= 2
                  ? [{ scoringPeriodId: week, statSourceId: 0, statSplitTypeId: 1, appliedTotal: i ? 30 + t.id : 10 + t.id }]
                  : []),
                { seasonId: SEASON, statSourceId: 1, statSplitTypeId: 0, appliedTotal: 300 + t.id },
                ...(mode.glance && t.id === 1 && i === 0 ? GLANCE_STATS : []),
              ],
            },
          },
        })),
      },
    })),
  };
}

const WAIVER_MS = 1789714800000;

function wirePayload(week) {
  const fa = (id, status, extra = {}) => ({
    id,
    status,
    ...extra,
    player: {
      id,
      fullName: `Free ${id}`,
      defaultPositionId: 2,
      proTeamId: 3,
      stats: [{ scoringPeriodId: week, statSourceId: 1, statSplitTypeId: 1, appliedTotal: 5 }],
    },
  });
  return {
    players: [
      fa(901, 'WAIVERS', { waiverProcessDate: WAIVER_MS }),
      fa(902, 'FREEAGENT'),
      fa(903, undefined),
      fa(904, 'WAIVERS'),              // no date: status kept, clears unknown
      fa(905, 'FREEAGENT', { waiverProcessDate: WAIVER_MS }), // a date on a FA means nothing
    ],
  };
}

const BYES = { settings: { proTeams: [{ id: 1, byeWeek: 7 }, { id: 2, byeWeek: 9 }, { id: 0, byeWeek: 0 }] } };

/**
 * A counting ESPN. `mode.failNext` makes the next N league reads fail; `mode.dead`
 * refuses everything (a phone that cannot reach a private league);
 * `mode.failWeek` refuses that one week's roster read, every time.
 */
function installFetch(mode = {}) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    if (mode.dead) return { ok: false, status: 401, async json() { return {}; } };
    if (mode.failNext > 0) {
      mode.failNext--;
      return { ok: false, status: 500, async json() { return {}; } };
    }
    let body;
    if (/proTeamSchedules_wl/.test(u)) body = BYES;
    else if (/kona_player_info/.test(u)) body = wirePayload(Number((u.match(/scoringPeriodId=(\d+)/) || [])[1] || 1));
    else if (mode.failWeek && Number((u.match(/scoringPeriodId=(\d+)/) || [])[1]) === mode.failWeek) {
      return { ok: false, status: 500, async json() { return {}; } };
    } else if (/scoringPeriodId=(\d+)/.test(u)) body = rosterPayload(Number(u.match(/scoringPeriodId=(\d+)/)[1]), mode);
    else {
      body = leaguePayload(mode);
      // As ESPN does (checked on league 1241838): no `settings` unless asked.
      if (!/view=mSettings/.test(u)) delete body.settings;
    }
    return { ok: true, status: 200, async json() { return JSON.parse(JSON.stringify(body)); } };
  };
  return calls;
}

const leagueCalls = (calls) => calls.filter((u) => /\/leagues\//.test(u));

// ------------------------------------------------------------ scenarios

const SCENARIOS = {
  // 1 + 2: fetchSchedule and fetchSeasonData on a live payload.
  async schedule() {
    const cloud = await import(moduleUrl('js/cloud.js'));
    cloud.configure({ apiKey: '' });           // no cloud at all
    const espn = await import(moduleUrl('js/espn.js'));
    const season = await import(moduleUrl('js/season.js'));
    espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
    installFetch();

    const s = await season.fetchSchedule();
    eq(s.leagueName, 'Rules League', 'the league name comes through (mSettings rides on the matchups read)');
    eq(s.playoffs && s.playoffs.playoffTeams, 2, 'the playoff field size comes through');
    eq(s.weeks, [1, 2, 3], 'regular season only: the playoff week is not a schedule week');
    eq(s.games.length, 6, 'six regular-season games');
    ok('no playoff game in games', s.games.every((g) => g.week <= 3));
    ok('no playoff game in byWeek', !s.byWeek.has(4));
    eq(s.playoffGames.length, 3, 'the playoff and consolation games are kept apart');
    eq(s.playoffGames.map((g) => g.tier),
      ['WINNERS_BRACKET', 'LOSERS_CONSOLATION_LADDER', 'WINNERS_BRACKET'], 'each carries its tier');
    const bye = s.playoffGames[2];
    eq([bye.awayId, bye.played], [null, false], 'the bye seed is a bye and never a result');

    const w3 = s.byWeek.get(3);
    const live = w3.find((g) => g.homeId === 3);
    eq([live.homeScore, live.awayScore], [30, 20], 'the in-progress game keeps its running points');
    eq(live.played, false, 'both sides have points but ESPN says UNDECIDED: NOT played');
    eq([live.margin, live.winner], [null, null], 'an undecided game has no margin and no winner');
    eq(w3.find((g) => g.homeId === 1).played, false, 'an unstarted game is not played');

    const tie = s.byWeek.get(1).find((g) => g.homeId === 1);
    eq([tie.played, tie.winner, tie.margin], [true, 'tie', 0], 'a TIE is a result, and a tie');
    const away = s.byWeek.get(2).find((g) => g.homeId === 2);
    eq([away.played, away.winner, away.margin], [true, 'away', -1], 'an AWAY win');
    eq(s.games.filter((g) => g.played).length, 4, 'four decided games in all');
    eq(Object.keys(s.games[0]).sort(),
      ['awayId', 'awayName', 'awayScore', 'homeId', 'homeName', 'homeScore', 'margin', 'played', 'week', 'winner'],
      'the normalised game shape is unchanged');
    // `early` exists ONLY on a matchup settled before ESPN decided it (every
    // starter finished — tests/test-done.mjs). A decided game, and an undecided
    // one nothing could settle, carry no such key: not `early: false`.
    ok('no game here carries an `early` key', s.games.every((g) => !('early' in g)));

    const d = await season.fetchSeasonData();
    eq(d.games.length, 4, 'the stats path keeps only decided regular-season games');
    eq([...new Set(d.games.map((g) => g.week))].sort(), [1, 2], 'no week-3 and no week-4 game reaches the stats');
    eq(d.weeks, 2, 'two weeks played');
    ok('every stats game has a projection', d.games.every((g) => g.homeProjected > 0 && g.awayProjected > 0));
  },

  // 1 (fallback): no `winner` field, the old points rule.
  async legacy() {
    const cloud = await import(moduleUrl('js/cloud.js'));
    cloud.configure({ apiKey: '' });
    const espn = await import(moduleUrl('js/espn.js'));
    const season = await import(moduleUrl('js/season.js'));
    espn.configure({ leagueId: LEAGUE_ID, season: SEASON });
    installFetch({ legacy: true });

    const s = await season.fetchSchedule();
    eq(s.weeks, [1, 2, 3], 'no tier means regular season');
    const w3 = s.byWeek.get(3);
    eq(w3.find((g) => g.homeId === 3).played, true, 'no winner field: points on the board still count, as before');
    eq(w3.find((g) => g.homeId === 3).winner, 'home', 'and the winner comes from the points');
    eq(w3.find((g) => g.homeId === 1).played, false, 'no winner field and no points: not played');
    const d = await season.fetchSeasonData();
    eq(d.games.length, 5, 'the stats path applies the same fallback');

    // The rules in isolation.
    eq(season.isDecidedEntry({ home: { totalPoints: 1 }, away: { totalPoints: 2 }, winner: 'UNDECIDED' }), false, 'UNDECIDED beats points');
    eq(season.isDecidedEntry({ home: { totalPoints: 0 }, away: { totalPoints: 0 }, winner: 'TIE' }), true, 'a 0-0 TIE is decided');
    eq(season.isDecidedEntry({ home: { totalPoints: 5 }, winner: 'HOME' }), false, 'a bye is never a result');
    eq(season.isRegularSeasonEntry({ playoffTierType: 'NONE' }), true, 'NONE is regular season');
    eq(season.isRegularSeasonEntry({}), true, 'absent is regular season');
    eq(season.isRegularSeasonEntry({ playoffTierType: 'WINNERS_CONSOLATION_LADDER' }), false, 'a ladder is not');
  },

  // 4, 5, 9, 10 with no cloud.
  async reads() {
    const cloud = await import(moduleUrl('js/cloud.js'));
    cloud.configure({ apiKey: '' });
    const espn = await import(moduleUrl('js/espn.js'));
    const season = await import(moduleUrl('js/season.js'));
    espn.configure({ leagueId: LEAGUE_ID, season: SEASON });

    // --- 4: waiver status on the parsed free agent
    const parsed = wirePayload(3).players.map((e) => espn.parseFreeAgent(e, 3));
    eq(parsed.map((p) => p.status), ['WAIVERS', 'FREEAGENT', null, 'WAIVERS', 'FREEAGENT'], 'status per entry');
    eq(parsed.map((p) => p.waiverClears), [WAIVER_MS, null, null, null, null], 'waiverClears only on a dated WAIVERS entry');

    // --- 9: de-duplication
    let calls = installFetch();
    const [a, b] = await Promise.all([espn.fetchMatchups(), espn.fetchMatchups()]);
    eq(leagueCalls(calls).length, 1, 'two concurrent identical reads cost one request');
    ok('and share one answer', a === b);
    await espn.fetchMatchups();
    eq(leagueCalls(calls).length, 1, 'a third within the minute is shared too');
    await Promise.all([espn.fetchRosters(1), espn.fetchRosters(2), espn.fetchRosters(1)]);
    eq(leagueCalls(calls).length, 3, 'different weeks are different reads');
    await espn.fetchFreeAgents(1, 100);
    await espn.fetchFreeAgents(1, 150);
    await espn.fetchFreeAgents(1, 100);
    // 3 + two most-owned lists (100, 150) + ONE week-1 top-projections read,
    // which both share (js/espn.js fetchFreeAgents, 2026-12-08).
    eq(leagueCalls(calls).length, 6, 'a different filter is a different read');
    await espn.fetchDraft();
    await espn.fetchDraft();
    eq(leagueCalls(calls).length, 8, 'the polled draft read is never shared');

    espn.clearReadCache();
    calls = installFetch({ failNext: 1 });
    let threw = false;
    try { await espn.fetchMatchups(); } catch { threw = true; }
    ok('a failing read rejects', threw);
    const again = await espn.fetchMatchups();
    eq(leagueCalls(calls).length, 2, 'a failure is not shared: the retry asks again');
    ok('and gets an answer', again && Array.isArray(again.schedule));

    espn.configure({ leagueId: '5550002' });
    await espn.fetchMatchups();
    eq(leagueCalls(calls).length, 3, 'another league is another read');
    espn.configure({ leagueId: LEAGUE_ID });

    // --- 5: bye weeks, direct
    espn.clearReadCache();
    const byesFail = installFetch({ dead: true });
    const empty = await season.fetchByeWeeks();
    eq(empty, {}, 'a failed bye read is {} and does not throw');
    calls = installFetch();
    const byes = await season.fetchByeWeeks();
    eq(byes, { 1: 7, 2: 9 }, 'byes by pro team id, zero-byes dropped (failure was not cached)');
    byes[1] = 99;
    const byes2 = await season.fetchByeWeeks();
    eq(byes2, { 1: 7, 2: 9 }, 'cached, and each caller gets its own copy');
    eq(calls.filter((u) => /proTeamSchedules_wl/.test(u)).length, 1, 'one bye request for the page');
    ok('the dead ESPN was asked once', byesFail.length === 1);

    // --- 10: the wire honours the limit, and carries the status (live path).
    // After the bye checks: the wire reads the byes too (the bye rule), and
    // run first it would cache a good answer before the failure case.
    const wire = await season.fetchWireWeek(3, 100);
    eq(wire.map((p) => p.status), ['WAIVERS', 'FREEAGENT', null, 'WAIVERS', 'FREEAGENT'], 'fetchWireWeek carries status');
    ok('fetchWireWeek asked ESPN for the limit given', calls.some((u) => /kona_player_info/.test(u)));


    espn.configure({ leagueId: 'demo' });
    const demo = await season.fetchByeWeeks();
    eq(demo, {}, 'demo never claims a bye');
    eq(calls.filter((u) => /proTeamSchedules_wl/.test(u)).length, 1, 'and asks nobody (the wire reused the cached byes)');
  },

  // The player card's glance line (Tim, 2026-10-02): ESPN's season average and
  // position rank, off both payload shapes, and null — never a throw — when a
  // payload (or an older cached week) has neither.
  async glance() {
    const cloud = await import(moduleUrl('js/cloud.js'));
    cloud.configure({ apiKey: '' });
    const espn = await import(moduleUrl('js/espn.js'));
    const season = await import(moduleUrl('js/season.js'));
    espn.configure({ leagueId: LEAGUE_ID, season: SEASON });

    // Free-agent shape (kona_player_info `players[]`): ratings on the ENTRY.
    const fa = {
      id: 3054211,
      status: 'FREEAGENT',
      ratings: { 0: { positionalRanking: 32, totalRanking: 300, totalRating: 13 } },
      player: {
        id: 3054211, fullName: 'Cameron Dicker', defaultPositionId: 5, proTeamId: 24,
        stats: [
          { scoringPeriodId: 4, statSourceId: 1, statSplitTypeId: 1, appliedTotal: 8.2 },
          { statSourceId: 0, statSplitTypeId: 0, scoringPeriodId: 0, seasonId: 2025, appliedTotal: 150, appliedAverage: 8.8 },
          { statSourceId: 0, statSplitTypeId: 0, scoringPeriodId: 0, seasonId: SEASON, appliedTotal: 13, appliedAverage: 4.333333333333333 },
        ],
      },
    };
    const got = espn.parseFreeAgent(fa, 4);
    eq([got.seasonAvg, got.posRank], [4.333333333333333, 32], 'free agent: THIS season’s appliedAverage and ratings[0].positionalRanking');
    const bare = espn.parseFreeAgent(wirePayload(4).players[0], 4);
    eq([bare.seasonAvg, bare.posRank], [null, null], 'free agent with no season line and no ratings: both null');
    const lastYear = espn.parseFreeAgent({ ...fa, ratings: {}, player: { ...fa.player, stats: fa.player.stats.slice(0, 2) } }, 4);
    eq([lastYear.seasonAvg, lastYear.posRank], [null, null], 'only LAST season’s line, empty ratings: null, never last year’s 8.8');

    // NO GAMES PLAYED → null, so pages print "—" (rule 5; audit finding 15).
    // Lines copied from public league 1241838's mRoster read, 2026-10-14: Zach
    // Charbonnet (OUT, no games: `stats` {}), De'Zhaun Stribling (played one
    // game, scored 0: "210": 1), Omarion Hampton (five games, 47.1).
    const seasonLine = (total, avg, stats) => ({
      appliedAverage: avg, appliedStats: {}, appliedTotal: total, externalId: String(SEASON),
      id: `00${SEASON}`, proTeamId: 0, scoringPeriodId: 0, seasonId: SEASON,
      statSourceId: 0, statSplitTypeId: 0, stats,
    });
    eq(espn.seasonAverageOf([seasonLine(0, 0, {})], SEASON), null,
      'a man with no games played (ESPN’s 0.00, no stat 210): Avg is null, not 0.0');
    eq(espn.seasonAverageOf([seasonLine(0, 0, { 155: 1, 210: 1 })], SEASON), 0,
      'a man who played one game and scored 0 keeps his real 0.0');
    eq(espn.seasonAverageOf([seasonLine(47.1, 9.42, { 210: 5, 53: 22 })], SEASON), 9.42,
      'a man with five games keeps ESPN’s own average');
    const noGames = espn.parseFreeAgent({ ...fa, player: { ...fa.player, stats: [fa.player.stats[0], seasonLine(0, 0, {})] } }, 4);
    eq(noGames.seasonAvg, null, 'free agent with no games: seasonAvg null on the parsed row');

    // Roster shape (mRoster `teams[].roster.entries[]`): ratings on playerPoolEntry.
    installFetch({ glance: true });
    const week = await season.fetchWeekRosters(4);
    const players = week.teams.flatMap((t) => t.players);
    const hampton = players.find((p) => p.playerId === 100);
    eq([hampton.seasonAvg, hampton.posRank], [10.133333333333333, 23], 'rostered: 10.1333 (not 2025’s 13.3) and RB #23 as measured');
    const others = players.filter((p) => p.playerId !== 100);
    ok('every other rostered man: both null, not 0 or undefined',
      others.length > 0 && others.every((p) => p.seasonAvg === null && p.posRank === null),
      JSON.stringify(others.map((p) => [p.seasonAvg, p.posRank])));
  },

  // 2, 4, 5, 10 through the cloud: sync on a "desktop", read on a "phone".
  async cloud() {
    const cloud = await import(moduleUrl('js/cloud.js'));
    const ownerUid = (readFileSync(path.join(REPO, 'js/cloud.js'), 'utf8').match(/ownerUid:\s*'([^']*)'/) || [])[1];
    const docs = new Map();
    const user = { uid: ownerUid, email: 't@example.com', name: 'T' };
    cloud.configure({
      transport: {
        async signIn() { return user; },
        async signOut() {},
        currentUser() { return user; },
        onAuth(cb) { cb(user); return () => {}; },
        async getDoc(p) { const r = docs.get(p); return r === undefined ? null : JSON.parse(r); },
        async setDoc(p, d) { docs.set(p, JSON.stringify(d)); },
      },
    });
    const espn = await import(moduleUrl('js/espn.js'));
    const season = await import(moduleUrl('js/season.js'));
    espn.configure({ leagueId: LEAGUE_ID, season: SEASON });

    // Desktop: nothing synced yet, so every read goes to ESPN.
    installFetch();
    const payload = await season.buildCloudPayload();
    eq(payload.weeks, [1, 2, 3, 4], 'the sync covers the regular season AND the playoff week');
    eq(payload.schedule.weeks, [1, 2, 3], 'while the synced schedule stays regular-season');
    eq(payload.byes, { 1: 7, 2: 9 }, 'the byes go up');
    const w = payload.wire.get(1);
    eq(w.map((p) => p.status), ['WAIVERS', 'FREEAGENT', null, 'WAIVERS', 'FREEAGENT'], 'the wire goes up with its status');
    const up = await cloud.syncUp(LEAGUE_ID, SEASON, payload);
    ok('the sync is written', up.ok, up.reason);

    // Phone: ESPN refuses everything; the cloud must answer.
    espn.clearReadCache();
    const calls = installFetch({ dead: true });

    const byes = await season.fetchByeWeeks();
    eq(byes, { 1: 7, 2: 9 }, 'byes come from the synced copy');

    const wire = await season.fetchWireWeek(1, 3);
    eq(wire.length, 3, 'the synced wire is sliced to the limit asked for');
    eq(wire.map((p) => p.status), ['WAIVERS', 'FREEAGENT', null], 'status survives the round trip');
    eq(wire.map((p) => p.waiverClears), [WAIVER_MS, null, null], 'waiverClears survives the round trip');
    const all = await season.fetchWireWeek(1);
    eq(all.length, 5, 'no limit: the whole synced list');

    const s = await season.fetchSchedule();
    eq(s.weeks, [1, 2, 3], 'the synced schedule is regular-season only');
    eq(s.playoffGames.length, 3, 'with its playoff games alongside');
    eq(s.byWeek.get(3).find((g) => g.homeId === 3).played, false, 'the in-progress game is still not played');

    const d = await season.fetchSeasonData();
    eq(d.games.length, 4, 'the stats path from the cloud sees the same four results');
    eq(leagueCalls(calls).length + calls.filter((u) => /proTeam/.test(u)).length, 0, 'the phone asked ESPN for nothing');
  },

  // 3, 6, 7, 8: the home page, booted on a fresh device with a league saved.
  async 'home-live'() { await homeScenario({ demoPref: false }); },
  async 'home-demo-pref'() { await homeScenario({ demoPref: true }); },

  // 3 on the stats page, end to end.
  async 'stats-ties'() {
    const { document } = await bootPage('stats.html', 'js/stats-page.js', {
      'ff.prefs': JSON.stringify({ 'stats.source': 'live' }),
    });
    await until(() => /Loaded/.test(document.getElementById('sourceStatus')?.textContent || ''));
    const glance = (document.getElementById('glance')?.textContent || '').replace(/\s+/g, ' ');
    ok('Best record is Charlie, 1–0–1 on points for', /Best record\s*1–0–1 Charlie/.test(glance), glance.slice(0, 300));
    const rows = Array.from(document.querySelectorAll('#mainTable tbody tr')).map((tr) => ({
      name: tr.children[0].textContent.trim(),
      rec: tr.children[1].textContent.trim(),
      key: Number(tr.children[1].getAttribute('data-v')),
    }));
    eq(Object.fromEntries(rows.map((r) => [r.name, r.rec]).sort()),
      { Alpha: '1–0–1', Bravo: '1–1', Charlie: '1–0–1', Delta: '0–2' },
      'records count only decided regular-season games');
    const order = [...rows].sort((a, b) => b.key - a.key).map((r) => r.name);
    eq(order, ['Charlie', 'Alpha', 'Bravo', 'Delta'], 'the W–L sort key is ESPN order: win %, then points for');
  },

  // ONE PLAYED WEEK'S LINEUPS COULD NOT BE READ (week 3 of three). Every decided
  // game still counts — record, points, weeks — and the page's own status says
  // projections are missing. It used to keep only the four games that had a
  // projection and say "Loaded 6 games".
  async 'week-gap'() {
    const cloud = await import(moduleUrl('js/cloud.js'));
    cloud.configure({ apiKey: '' });
    const espn = await import(moduleUrl('js/espn.js'));
    const season = await import(moduleUrl('js/season.js'));
    espn.configure({ leagueId: LEAGUE_ID, season: SEASON });

    // All three weeks readable: nothing about the normal case moves.
    installFetch({ three: true });
    const whole = await season.fetchSeasonData();
    eq([whole.games.length, whole.weeks, whole.gamesFound, whole.gamesWithProjections, whole.projectionsAvailable],
      [6, 3, 6, 6, true], 'every week readable: six games, all with projections');
    eq(whole.weeksWithoutProjections, [], 'and no week is named as missing');

    espn.clearReadCache();
    const calls = installFetch({ three: true, failWeek: 3 });
    const d = await season.fetchSeasonData();
    gapChecks(d, 'live');
    eq(calls.filter((u) => /scoringPeriodId=3\b/.test(u)).length, 1, 'the refused week is asked for once, not retried');
    // The four games that do have a projection are exactly what they were.
    eq(d.games.filter((g) => g.week < 3), whole.games.filter((g) => g.week < 3), 'weeks 1–2 are untouched by the gap');
  },

  // The same gap on the phone: the desktop's sync could not read week 3 either.
  async 'week-gap-cloud'() {
    const cloud = await import(moduleUrl('js/cloud.js'));
    const ownerUid = (readFileSync(path.join(REPO, 'js/cloud.js'), 'utf8').match(/ownerUid:\s*'([^']*)'/) || [])[1];
    const docs = new Map();
    const user = { uid: ownerUid, email: 't@example.com', name: 'T' };
    cloud.configure({
      transport: {
        async signIn() { return user; },
        async signOut() {},
        currentUser() { return user; },
        onAuth(cb) { cb(user); return () => {}; },
        async getDoc(p) { const r = docs.get(p); return r === undefined ? null : JSON.parse(r); },
        async setDoc(p, d) { docs.set(p, JSON.stringify(d)); },
      },
    });
    const espn = await import(moduleUrl('js/espn.js'));
    const season = await import(moduleUrl('js/season.js'));
    espn.configure({ leagueId: LEAGUE_ID, season: SEASON });

    installFetch({ three: true, failWeek: 3 });
    const payload = await season.buildCloudPayload();
    ok('the sync went up without week 3', !payload.rosters.has(3) && payload.rosters.has(2), [...payload.rosters.keys()].join(','));
    const up = await cloud.syncUp(LEAGUE_ID, SEASON, payload);
    ok('the sync is written', up.ok, up.reason);

    espn.clearReadCache();
    const calls = installFetch({ dead: true });
    gapChecks(await season.fetchSeasonData(), 'phone');
    eq(leagueCalls(calls).length, 0, 'the phone asked ESPN for nothing');
  },

  // And on the Stats page itself.
  async 'stats-gap'() {
    const { document } = await bootPage('stats.html', 'js/stats-page.js', {
      'ff.prefs': JSON.stringify({ 'stats.source': 'live' }),
    }, { three: true, failWeek: 3 });
    await until(() => /Loaded/.test(document.getElementById('sourceStatus')?.textContent || ''));
    const status = (document.getElementById('sourceStatus')?.textContent || '').replace(/\s+/g, ' ');
    // WHICH week, in the page's own gap wording, and that luck leaves it out
    // (2026-10-06; it used to say the luck figures "will be wrong").
    eq(status, 'Loaded 6 games from Rules League. Incomplete: week 3 projections missing — luck leaves it out.',
      'the status names the week whose projections are missing');
    ok('"Incomplete:" is marked up as on the rest of the page',
      /<strong>Incomplete:<\/strong>/.test(document.getElementById('sourceStatus').innerHTML));

    // WEEK 3 IS NOT IN ANY LUCK NUMBER. Its games have no projection, so
    // "actual minus projected" there would be the whole score. Expected values
    // are worked out here from the games, over weeks 1–2 only.
    const season = await import(moduleUrl('js/season.js'));
    const d = await season.fetchSeasonData();
    const sides = d.games.flatMap((g) => [
      { id: g.homeId, week: g.week, act: g.homeActual, proj: g.homeProjected },
      { id: g.awayId, week: g.week, act: g.awayActual, proj: g.awayProjected },
    ]);
    const one = (v) => (v > 0 ? '+' : '') + (Math.round(v * 10) / 10).toFixed(1);
    const heads = Array.from(document.querySelectorAll('#mainTable thead tr')).pop();
    const col = (label) => Array.from(heads.children).findIndex((th) => th.textContent.trim() === label);
    const main = Array.from(document.querySelectorAll('#mainTable tbody tr'));
    const cell = (tr, label) => tr.children[col(label)].textContent.replace(/[▲▼]/g, '').trim();
    const luckWk = {};
    const wantLuckWk = {};
    for (const t of d.teams) {
      const read = sides.filter((s) => s.id === t.id && s.week < 3);
      wantLuckWk[t.name] = one(read.reduce((a, s) => a + s.act - s.proj, 0) / read.length);
      const tr = main.find((r) => r.children[0].textContent.trim() === t.name);
      luckWk[t.name] = cell(tr, 'Luck/wk');
    }
    eq(luckWk, wantLuckWk, 'Luck/wk is the average over the two weeks that have a projection');
    ok('every team still has a Luck score and a Skill', main.every((tr) =>
      /^[+-]?\d/.test(cell(tr, 'Luck score')) && /^[+-]?\d/.test(cell(tr, 'Skill'))),
      main.map((tr) => `${cell(tr, 'Luck score')}/${cell(tr, 'Skill')}`).join(' '));

    // Week by week: a dash in week 3 for the measures formed from a projection,
    // the score itself still there, and the Avg column over weeks 1–2.
    const weekly = (metric) => {
      document.querySelector(`#weeklyMetric button[data-metric="${metric}"]`)
        .dispatchEvent(new window.Event('click', { bubbles: true }));
      return Array.from(document.querySelectorAll('#weeklyTable tbody tr'))
        .map((tr) => Array.from(tr.children).map((c) => c.textContent.replace(/[▲▼]/g, '').trim()))
        .filter((r) => d.teams.some((t) => t.name === r[0]));
    };
    for (const metric of ['luck', 'luckProj', 'projected']) {
      const rows = weekly(metric);
      ok(`week 3 is a dash for every team (${metric})`, rows.length === 4 && rows.every((r) => r[3] === '—'),
        rows.map((r) => r.join(' ')).join(' | '));
      ok(`weeks 1–2 are numbers (${metric})`, rows.every((r) => /\d/.test(r[1]) && /\d/.test(r[2])),
        rows.map((r) => r.join(' ')).join(' | '));
    }
    const proj = weekly('luckProj');
    const whole = (v) => (v > 0 ? '+' : '') + String(Math.round(v));
    for (const t of d.teams) {
      const read = sides.filter((s) => s.id === t.id && s.week < 3);
      const want = read.reduce((a, s) => a + s.act - s.proj, 0) / read.length;
      const row = proj.find((r) => r[0] === t.name);
      eq(row[row.length - 1].replace('−', '-'), whole(want).replace('+0', '0').replace(/^-0$/, '0'),
        `${t.name}: the Avg of Act − Proj skips week 3`);
    }
    ok('the scores of week 3 are still shown', weekly('actual').every((r) => /^\d+$/.test(r[3])),
      weekly('actual').map((r) => r[3]).join(' '));
    const rows = Array.from(document.querySelectorAll('#mainTable tbody tr')).map((tr) => ({
      name: tr.children[0].textContent.trim(),
      rec: tr.children[1].textContent.trim(),
    }));
    eq(Object.fromEntries(rows.map((r) => [r.name, r.rec]).sort()),
      { Alpha: '1–1–1', Bravo: '2–1', Charlie: '2–0–1', Delta: '0–3' },
      'the records count all three weeks');
    const table = (document.getElementById('mainTable')?.textContent || '').replace(/\s+/g, ' ');
    ok('points for is the whole season (Bravo 370.0)', /370\.0/.test(table), table.slice(0, 400));
    // The page has no <main>; its scripts are external, so the body is its text.
    const text = document.body.textContent || '';
    ok('the page text was read', text.length > 500, text.length);
    ok('nothing on the page reads NaN or undefined', !/NaN|undefined/.test(text),
      (text.match(/.{0,40}(NaN|undefined).{0,40}/s) || [''])[0]);
    // Nor in what a hover would read out, nor as a "-0".
    const markup = document.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, '');
    ok('nor does its markup', !/NaN|undefined/.test(markup), (markup.match(/.{0,60}(NaN|undefined).{0,60}/s) || [''])[0]);
    ok('and no figure is a minus zero', !/(^|[\s>(])[-−]0(\.0+)?(?![\d.])/.test(text),
      (text.match(/.{0,40}[\s>(][-−]0(\.0+)?(?![\d.]).{0,40}/s) || [''])[0]);
  },

  // The same gap on Summary, which reads the luck figures off js/stats.js.
  async 'summary-gap'() {
    const { document } = await bootPage('summary.html', 'js/summary-page.js', {
      'ff.prefs': JSON.stringify({ 'summary.source': 'live' }),
    }, { three: true, failWeek: 3 });
    await until(() => /Live/.test(document.getElementById('modeBadge')?.textContent || ''));
    await new Promise((r) => setTimeout(r, 2500));
    const text = (document.body.textContent || '').replace(/\s+/g, ' ');
    ok('the page went live and has its text', /Live/.test(document.getElementById('modeBadge')?.textContent || '') && text.length > 500,
      `${document.getElementById('modeBadge')?.textContent} / ${document.getElementById('sourceStatus')?.textContent}`);
    ok('nothing on Summary reads NaN or undefined', !/NaN|undefined/.test(text),
      (text.match(/.{0,40}(NaN|undefined).{0,40}/) || [''])[0]);
    ok('and no figure is a minus zero', !/(^|[\s(])[-−]0(\.0+)?(?![\d.])/.test(text),
      (text.match(/.{0,40}[\s(][-−]0(\.0+)?(?![\d.]).{0,40}/) || [''])[0]);
  },
};

/** What `fetchSeasonData` must hand back when week 3's lineups were unreadable. */
function gapChecks(d, where) {
  eq(d.games.length, 6, `${where}: all six decided games are kept`);
  eq([...new Set(d.games.map((g) => g.week))].sort(), [1, 2, 3], `${where}: week 3 is in the games`);
  eq([d.weeks, d.gamesFound, d.gamesWithProjections], [3, 6, 4], `${where}: three weeks, six found, four with projections`);
  eq(d.projectionsAvailable, false, `${where}: projections are reported incomplete, so the page says so`);
  eq(d.weeksWithoutProjections, [3], `${where}: and the missing week is named`);
  const w3 = d.games.filter((g) => g.week === 3);
  eq(w3.map((g) => [g.homeActual, g.awayActual]), [[60, 70], [30, 20]], `${where}: week 3 keeps its scores`);
  eq(w3.map((g) => [g.homeProjected, g.awayProjected]), [[0, 0], [0, 0]],
    `${where}: its missing projection is 0, the "none" every reader already skips`);
  const pf = new Map();
  for (const g of d.games) {
    pf.set(g.homeId, (pf.get(g.homeId) || 0) + g.homeActual);
    pf.set(g.awayId, (pf.get(g.awayId) || 0) + g.awayActual);
  }
  eq([1, 2, 3, 4].map((id) => pf.get(id)), [160, 370, 231, 70], `${where}: points for is the whole season`);
}

// ---------------------------------------------------------- page harness

async function until(cond, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
}

async function bootPage(page, moduleRel, extraStore = {}, mode = {}) {
  const { parseHTML } = await import('linkedom');
  const html = readFileSync(path.join(REPO, page), 'utf8');
  const { window, document } = parseHTML(html);

  const SelectProto = window.HTMLSelectElement?.prototype;
  if (SelectProto) {
    Object.defineProperty(SelectProto, 'value', {
      configurable: true,
      get() {
        const s = this.querySelector('option[selected]') || this.querySelector('option');
        return s ? s.getAttribute('value') ?? s.textContent : '';
      },
      set(v) {
        for (const o of this.querySelectorAll('option')) {
          if ((o.getAttribute('value') ?? o.textContent) === String(v)) o.setAttribute('selected', '');
          else o.removeAttribute('selected');
        }
      },
    });
  }
  const kids = (el, tag) => (el ? Array.from(el.children).filter((c) => c.tagName === tag) : []);
  const TableProto = Object.getPrototypeOf(document.createElement('table'));
  Object.defineProperty(TableProto, 'tBodies', { configurable: true, get() { return kids(this, 'TBODY'); } });
  Object.defineProperty(TableProto, 'tHead', { configurable: true, get() { return kids(this, 'THEAD')[0] || null; } });
  const RowProto = Object.getPrototypeOf(document.createElement('tr'));
  Object.defineProperty(RowProto, 'cells', {
    configurable: true,
    get() { return Array.from(this.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH'); },
  });

  const store = new Map(Object.entries({
    'ff.connection': JSON.stringify({ leagueId: LEAGUE_ID, season: SEASON, teamId: 4 }),
    ...extraStore,
  }));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
    key: (i) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
  window.location = { origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '' };
  window.postMessage = () => {};
  window.localStorage = localStorage;

  Object.assign(globalThis, {
    window, document, localStorage,
    HTMLElement: window.HTMLElement,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    Node: window.Node,
    location: window.location,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });

  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '' });
  const calls = installFetch(mode);
  const mod = await import(moduleUrl(moduleRel));
  return { window, document, mod, calls };
}

async function homeScenario({ demoPref }) {
  const { document, mod, calls } = await bootPage(
    'index.html', 'js/home-page.js',
    demoPref ? { 'ff.prefs': JSON.stringify({ 'home.source': 'demo' }) } : {}
  );
  const text = (id) => (document.getElementById(id)?.textContent || '').replace(/\s+/g, ' ').trim();

  if (demoPref) {
    await new Promise((r) => setTimeout(r, 1500));
    eq(text('modeBadge'), 'Demo', 'an explicit Demo choice is respected');
    eq(leagueCalls(calls).filter((u) => /mMatchupScore/.test(u)).length, 0, 'and the league schedule is not read');
    return;
  }

  const live = await until(() => text('modeBadge') === 'Live');
  ok('a fresh device with a saved league goes live on its own', live, text('sourceStatus'));
  await until(() => /Week 3/.test(text('matchupsTitle')));

  eq(text('matchupsTitle'), 'Week 3 of 3', 'lands on week 3: week 2 is decided, week 3 is not (week 4 is playoffs)');
  eq(document.querySelectorAll('#weekSelect option').length, 3, 'three regular-season weeks to pick from');

  const cards = Array.from(document.querySelectorAll('#matchups .game'));
  eq(cards.length, 2, 'two matchups in week 3');
  ok('his game (Delta) is first', cards[0] && cards[0].classList.contains('mine') && /Delta/.test(cards[0].textContent));
  ok('and still highlighted', cards[0] && cards[0].className.includes('mine'));
  eq(cards.filter((c) => c.classList.contains('upcoming')).length, 2, 'the in-progress game is not shown as final');
  // His game is UNDER WAY (30–20, undecided), and since 2026-09-17 Home prices
  // a game exactly as Schedule does — which quotes no win chance for a game in
  // progress. tests/home-winpct-check.mjs covers the percentage itself.
  const meta = cards[0] ? cards[0].querySelector('.gmeta').textContent : '';
  ok('his in-progress game carries no win chance, as on Schedule', !/win chance \d/.test(meta), meta);
  ok('the basis is stated: our model, not ESPN’s', /our model, not ESPN/.test(text('matchupsNote')), text('matchupsNote'));
  ok('the method sits behind the toggle', /not one measured on this league/.test(text('matchupsExplain')) && !document.getElementById('matchupsExplain').closest('details').hasAttribute('hidden'), text('matchupsExplain'));

  // Bench: week 3 is not final, so week 2 is shown and says so.
  const benchRows = document.querySelectorAll('#bench tbody tr').length;
  eq(benchRows, 4, 'the bench panel shows the last final week, all four teams');
  ok('its key says which week', /Week 2, the latest final week/.test(text('benchKey')), text('benchKey'));
  ok('and the key is visible', !document.getElementById('benchKey').hasAttribute('hidden'));
  ok('the note is about week 2', /in week 2\./.test(text('benchNote')), text('benchNote'));

  // THE STANDINGS PANEL IS GONE. Home's Team / W-L / PF / PA / Diff table was
  // deleted on 2026-09-23 - an ESPN screen, the same call Tim made about the
  // Schedule one on 2026-09-17 - so the assertions that read its order off this
  // page, and the two on the `winPct` export that only that table called, went
  // with it. tests/test-capture.mjs already follows this pattern for the
  // Schedule deletion.
  //
  // THE RULE ITSELF IS NOT UNGUARDED. "Win percentage with a tie as half a win,
  // then points for" lives in `capture.standingsKey`, which seeds the simulated
  // bracket and is exercised directly in tests/test-capture.mjs - including the
  // exact case this block used to make, that 1-0-1 ranks above 2-1. The Stats
  // page's Standings & season totals table sorts on the same rule, and
  // tests/stats-order.mjs reads that order back off the rendered page.
  //
  // The season below is kept: the bench-week rule still needs one.
  const sched = {
    leagueName: 'x', teams: [{ id: 1, name: 'X' }, { id: 2, name: 'Y' }, { id: 3, name: 'Z' }, { id: 4, name: 'W' }],
    weeks: [1, 2, 3],
    byWeek: new Map(),
    games: [],
  };
  const g = (week, h, hs, a, as) => ({
    week, homeId: h, awayId: a, homeScore: hs, awayScore: as, played: true,
    homeName: '', awayName: '', margin: hs - as, winner: hs > as ? 'home' : as > hs ? 'away' : 'tie',
  });
  sched.games = [g(1, 1, 150, 3, 10), g(1, 2, 50, 4, 50), g(2, 1, 150, 4, 10), g(2, 2, 60, 3, 10), g(3, 1, 140, 3, 141)];
  for (const x of sched.games) {
    if (!sched.byWeek.has(x.week)) sched.byWeek.set(x.week, []);
    sched.byWeek.get(x.week).push(x);
  }
  eq(mod.benchWeekFor(sched, 3), 3, 'a final week is its own bench week');
}

// ------------------------------------------------------------------ run

const scen = process.argv[2];
if (scen) {
  try {
    await SCENARIOS[scen]();
  } catch (err) {
    fails.push(`threw: ${err && err.stack || err}`);
  }
  console.log(JSON.stringify({ scen, pass, fails }));
  process.exit(fails.length ? 1 : 0);
}

const self = fileURLToPath(import.meta.url);
let total = 0;
let bad = 0;
for (const name of Object.keys(SCENARIOS)) {
  const res = spawnSync(process.execPath, [self, name], { encoding: 'utf8', timeout: 60000 });
  const line = (res.stdout || '').trim().split('\n').filter(Boolean).pop() || '';
  let r = null;
  try { r = JSON.parse(line); } catch { /* below */ }
  if (!r) {
    bad++;
    console.log(`FAIL ${name}\n  stdout=${(res.stdout || '').slice(0, 800)}\n  stderr=${(res.stderr || '').slice(0, 1500)}`);
    continue;
  }
  total += r.pass;
  console.log(`${r.fails.length ? 'FAIL' : 'PASS'} ${name}  (${r.pass} assertions)`);
  for (const f of r.fails) console.log(`   - ${f}`);
  if (r.fails.length) bad++;
}
if (bad) {
  console.log(`\n${bad} scenario(s) failed`);
  process.exit(1);
}
console.log(`\nAll ${total} assertions passed across ${Object.keys(SCENARIOS).length} scenarios`);
