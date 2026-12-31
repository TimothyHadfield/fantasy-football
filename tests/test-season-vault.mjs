// THE SEASON VAULT (js/cloud.js "the season vault", js/season.js
// `buildCloudPayload`): a finished season in the account, whole, that the phone
// reads with ESPN switched off.
//
//   node test-season-vault.mjs
//
// The payload is built by the REAL `season.buildCloudPayload` off a fetch
// standing in for ESPN, sent by the real `syncUp` to a fake Firestore, and read
// back by the real phone paths with every ESPN request counted. The league is
// made up: four teams, three regular weeks, two playoff weeks, all played.

import { moduleUrl } from './repo.mjs';

let pass = 0;
const fails = [];
const ok = (msg, cond, extra = '') => {
  if (cond) pass++;
  else fails.push(`${msg}${extra !== '' ? ` — ${String(extra).slice(0, 300)}` : ''}`);
};
const eq = (a, b, msg) => ok(msg, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
process.on('unhandledRejection', (e) => fails.push(`unhandled: ${(e && e.stack) || e}`));

// ------------------------------------------------------------------ the clock

const RealDate = Date;
let shift = 0;
class FakeDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); }
  static now() { return RealDate.now() + shift; }
}
globalThis.Date = FakeDate;
const setClock = (y, m, d, h = 12) => { shift = new RealDate(y, m - 1, d, h).getTime() - RealDate.now(); };

const map = new Map();
globalThis.localStorage = {
  getItem: (k) => (map.has(k) ? map.get(k) : null),
  setItem: (k, v) => map.set(k, String(v)),
  removeItem: (k) => map.delete(k),
  key: (i) => [...map.keys()][i] ?? null,
  get length() { return map.size; },
};

// ----------------------------------------------------------------- the league

const L = '1241838';
const S = 2026;
const ROOT = `leagues/${L}/seasons/${S}`;
const TEAMS = [1, 2, 3, 4];
const WEEKS = [1, 2, 3, 4, 5];
const SLOTS = [0, 2, 2, 4, 4, 6, 23, 16, 17, 20, 20];
const POS = [1, 2, 2, 3, 3, 4, 2, 16, 5, 2, 3];
const lineup = { lineupSlotCounts: { 0: 1, 2: 2, 4: 2, 6: 1, 23: 1, 16: 1, 17: 1, 20: 2 } };
const settings = {
  name: 'Vault League', size: 4, rosterSettings: lineup,
  scheduleSettings: { matchupPeriodCount: 3, playoffTeamCount: 4 },
  draftSettings: { type: 'AUCTION', pickOrder: TEAMS },
};
// Man 199 was drafted by team 1 and is on nobody's squad in any week.
const CUT = 199;

const stat = (week, i) => [
  { scoringPeriodId: week, statSourceId: 1, statSplitTypeId: 1, appliedTotal: 10 + i },
  { scoringPeriodId: week, statSourceId: 0, statSplitTypeId: 1, appliedTotal: 11 + i },
];
const refuse = new Set();   // what this ESPN will not answer, e.g. 'roster 2'
let calls = [];

function answer(url, opts) {
  const u = String(url);
  const week = Number((u.match(/scoringPeriodId=(\d+)/) || [])[1] || 0);
  const filter = JSON.parse((opts && opts.headers && opts.headers['x-fantasy-filter']) || 'null');
  const status = { currentMatchupPeriod: 6, latestScoringPeriod: 18 };
  if (/proTeamSchedules|\/seasons\/\d+\?view=/.test(u) && !/\/leagues\//.test(u)) return ['pro', { settings: { proTeams: [{ id: 1, byeWeek: 5 }] } }];
  if (/mDraftDetail/.test(u)) {
    const men = TEAMS.flatMap((t) => SLOTS.map((_, i) => t * 100 + i));
    men[10] = CUT;
    return ['draft', {
      settings, draftDetail: {
        drafted: true,
        picks: men.map((playerId, i) => ({
          playerId, teamId: Math.floor(playerId / 100), overallPickNumber: i + 1, roundId: 1 + Math.floor(i / 4),
          roundPickNumber: 1 + (i % 4), bidAmount: 3 + i, keeper: false,
        })),
      },
    }];
  }
  if (/mTransactions2/.test(u)) {
    return [`moves ${week}`, {
      scoringPeriodId: week, status, teams: [],
      transactions: [{
        id: `t${week}`, type: 'FREEAGENT', status: 'EXECUTED', teamId: 2, scoringPeriodId: week, proposedDate: RealDate.UTC(2026, 8, 7 * week), processDate: RealDate.UTC(2026, 8, 7 * week),
        items: [{ type: 'ADD', playerId: 201, toTeamId: 2, fromTeamId: 0 }],
      }],
    }];
  }
  if (/kona_playercard/.test(u)) return ['card', { players: [] }];
  if (/kona_player_info/.test(u)) {
    const ids = filter && filter.players && filter.players.filterIds && filter.players.filterIds.value;
    if (ids) {
      return [`men ${week}`, { players: ids.map((id) => ({ id, player: { id, fullName: `Cut ${id}`, defaultPositionId: 2, proTeamId: 3, stats: stat(week, 1), draftRanksByRankType: { PPR: { rank: 7 } } } })) }];
    }
    return [`wire ${week}`, { players: [0, 1, 2].map((i) => ({ player: { id: 9000 + i, fullName: `Free ${i}`, defaultPositionId: POS[i], proTeamId: 2, injuryStatus: 'ACTIVE', ownership: { percentOwned: 5 }, stats: stat(week, -5) } })) }];
  }
  if (week || /mRoster/.test(u)) {
    return [`roster ${week}`, {
      settings, status, members: [],
      teams: TEAMS.map((t) => ({
        id: t, name: `Team ${t}`, abbrev: `T${t}`,
        roster: { entries: SLOTS.map((slot, i) => ({
          playerId: t * 100 + i, lineupSlotId: slot,
          playerPoolEntry: { player: { fullName: `Man ${t}-${i}`, defaultPositionId: POS[i], proTeamId: 2 + i, injuryStatus: 'ACTIVE', ownership: { percentOwned: 50 }, stats: stat(week, i) } },
        })) },
      })),
    }];
  }
  const PAIRS = { 1: [[1, 2], [3, 4]], 2: [[1, 3], [2, 4]], 3: [[1, 4], [2, 3]], 4: [[1, 4], [2, 3]], 5: [[1, 2]] };
  return ['schedule', {
    settings, status, members: [],
    teams: TEAMS.map((t) => ({ id: t, name: `Team ${t}`, abbrev: `T${t}`, roster: { entries: [] } })),
    schedule: Object.entries(PAIRS).flatMap(([w, pairs]) => pairs.map(([h, a]) => ({
      matchupPeriodId: Number(w), winner: 'HOME', ...(Number(w) > 3 ? { playoffTierType: 'WINNERS_BRACKET' } : {}),
      home: { teamId: h, totalPoints: Number(w) === 1 && h === 3 ? 145.86 : 120 + h, pointsByScoringPeriod: { [w]: 1 } },
      away: { teamId: a, totalPoints: 90 + a, pointsByScoringPeriod: { [w]: 1 } },
    }))),
  }];
}
globalThis.fetch = async (url, opts) => {
  if (!/espn\.com/.test(String(url))) return { ok: false, status: 404, async json() { return null; }, async text() { return ''; } };
  const [what, body] = answer(url, opts);
  calls.push(what);
  if (refuse.has(what)) return { ok: false, status: 500, async json() { return {}; }, async text() { return ''; } };
  return { ok: true, status: 200, async json() { return JSON.parse(JSON.stringify(body)); }, async text() { return JSON.stringify(body); } };
};

// The extension, quiet until `hello()`: before it says so there is only the phone.
const heard = [];
const deliver = (data) => { for (const fn of heard) fn({ source: globalThis.window, data }); };
globalThis.window = {
  location: { origin: 'http://localhost', href: 'http://localhost/' },
  addEventListener(type, fn) { if (type === 'message') heard.push(fn); },
  removeEventListener() {},
  postMessage(msg) {
    if (!msg || msg.source !== 'ff-site') return;
    const q = msg.request || {};
    let data = { version: 'test' };
    if (q.type === 'SEASON' || q.type === 'LEAGUE') {
      const url = `${q.type === 'SEASON' ? 'https://espn.com/proTeamSchedules' : 'https://espn.com/leagues/1'}?${(q.views || []).map((v) => `view=${v}`).join('&')}&scoringPeriodId=${q.scoringPeriodId || ''}`;
      const [what, body] = answer(url, { headers: { 'x-fantasy-filter': JSON.stringify(q.filter || null) } });
      calls.push(what);
      data = JSON.parse(JSON.stringify(body));
    }
    queueMicrotask(() => deliver({ source: 'ff-ext', id: msg.id, ok: true, data }));
  },
};
const hello = () => deliver({ source: 'ff-ext', type: 'HELLO', version: 'test' });

function makeFake() {
  const docs = new Map();
  const f = {
    docs, reads: [], writes: [], lose: null, failReads: false,
    signIn: async () => f.user, signOut: async () => {},
    user: { uid: 'u', email: 'tim@example.com', name: 'T' },
    currentUser: () => f.user, onAuth: (cb) => { cb(f.user); return () => {}; },
    async getDoc(p) { f.reads.push(p); if (f.failReads) throw new Error('unavailable'); return docs.has(p) ? JSON.parse(docs.get(p)) : null; },
    async setDoc(p, d) { f.writes.push(p); if (p !== f.lose) docs.set(p, JSON.stringify(d)); },
    body: (p) => (docs.has(p) ? JSON.parse(JSON.parse(docs.get(p)).json.join('')) : { docs: {} }),
  };
  return f;
}

// ------------------------------------------------------------------- the suite

const cloud = await import(moduleUrl('js/cloud.js'));
const espn = await import(moduleUrl('js/espn.js'));
const season = await import(moduleUrl('js/season.js'));
const snapshots = await import(moduleUrl('js/snapshots.js'));
const dw = await import(moduleUrl('js/draft-world.js'));
const cfg = { leagueId: L, season: S };

const reading = (week, mark = 'laptop') => ({
  v: 2, leagueId: L, season: S, week, takenAt: `2026-09-0${week}T00:00:00.000Z`, isDemo: false, leagueName: mark,
  teams: TEAMS.map((id) => ({ id, name: `Team ${id}` })), games: [{ week, homeId: 1, awayId: 2, played: false }], proj: {}, strength: {}, slots: null, weeksCovered: [],
});
const freshBrowser = () => { map.clear(); season.forgetCloud(); season.forgetOpen(); espn.clearReadCache(); };
const send = async (fake, opts = {}) => {
  cloud.configure({ transport: fake, ownerUid: '' });
  return cloud.syncUp(L, S, opts.payload, opts);
};
/** A payload read with no copy up there, as the laptop with the extension reads it. */
const build = async () => {
  freshBrowser();
  cloud.configure({ transport: makeFake(), ownerUid: '' });
  espn.configure(cfg);
  for (const w of [1, 2]) snapshots.save(reading(w));
  calls = [];
  return season.buildCloudPayload();
};

setClock(2027, 1, 6);
const payload = await build();
const laptopDraft = await dw.liveDraftWorld(cfg).catch((e) => ({ error: e }));

// ---- 1. what goes up
eq([...payload.rosters.keys()].sort(), WEEKS, 'every week of squads, playoffs too');
ok('the draft goes up', payload.draft && payload.draft.draft && payload.draft.draft.picks.length === 44, JSON.stringify(Object.keys(payload)));
eq(payload.draft?.draft.picks[4].bid, 7, 'with what each pick cost');
eq(payload.draft?.weeks?.[2]?.men?.[CUT]?.slice(0, 5), [`Cut ${CUT}`, 'RB', 3, 11, 12], 'and the weeks a drafted man was on nobody’s squad');
eq((payload.readings || []).map((r) => r.week), [1, 2], 'this browser’s readings go up');
eq([4, 5].map((w) => payload.decisions?.get(w)?.moves?.length), [1, 1], 'the playoff weeks’ moves go up');
eq(payload.decisions?.get(4)?.names?.[201]?.[0], 'Man 2-1', 'naming the men moved');
eq(payload.finalCheck, { weeks: WEEKS, moves: WEEKS, draft: true, over: true }, 'and what a final copy has to hold');
eq(payload.refused, undefined, 'nothing was refused');

// ---- 2. final: not before January 7, and only once read back
{
  const early = makeFake();
  const r = await send(early, { payload, now: new RealDate(2027, 0, 6, 23, 59).getTime() });
  ok('January 6: sent', r.ok, r.reason);
  ok('January 6: not final', !r.final && !('final' in JSON.parse(early.docs.get(ROOT))));
}
const fake = makeFake();
const JAN7 = new RealDate(2027, 0, 7, 9).getTime();
let r = await send(fake, { payload, now: JAN7 });
ok('January 7: sent', r.ok, r.reason);
eq(r.final?.weeks, 5, 'January 7: final, five weeks');
eq(r.lacking, undefined, 'and nothing lacking');
eq(fake.writes[fake.writes.length - 1], ROOT, 'the index is still the last thing written');
eq(fake.reads[0], ROOT, 'and the first thing read, before any write');
for (const p of [...WEEKS.flatMap((w) => [`rosters/${w}`, `wire/${w}`, `decisions/${w}`]), 'parts/schedule', 'parts/draft']) {
  ok(`${p} was read back before the mark`, fake.reads.includes(`${ROOT}/${p}`));
}
ok('at most 16 fields in the index (the rules’ limit)', Object.keys(JSON.parse(fake.docs.get(ROOT))).length <= 16);
ok('every new document’s name is one the rules allow', [...fake.docs.keys()].every((p) => p === ROOT || /^[0-9a-z-]{1,12}$/.test(p.split('/').pop())), [...fake.docs.keys()].join(' '));
eq((await cloud.cloudStatus(L, S)).final?.weeks, 5, 'cloudStatus says it is final');

// ---- 3. a final copy and the next sends
fake.writes.length = 0;
r = await send(fake, { payload, now: JAN7 + 9e6 });
eq([r.ok, r.skipped, r.wrote, fake.writes.length], [true, true, 0, 0], 'an automatic send leaves a final copy alone');
r = await send(fake, { payload, now: JAN7 + 9e6, force: true });
ok('the button still sends', r.ok && r.wrote > 5 && fake.writes.length > 5, JSON.stringify(r));
ok('and it stays final', Boolean(r.final) && Boolean(JSON.parse(fake.docs.get(ROOT)).final));
fake.failReads = true;
fake.writes.length = 0;
r = await send(fake, { payload });
eq([r.ok, fake.writes.length], [false, 0], 'an index that cannot be read: nothing is written over what may be final');
fake.failReads = false;

// ---- 4. a document that did not land
{
  const hole = makeFake();
  hole.lose = `${ROOT}/rosters/3`;
  r = await send(hole, { payload, now: JAN7 });
  ok('a week that cannot be read back: not final', !r.final);
  eq(r.lacking, ['week 3 squads'], 'and it is named');
  const bare = makeFake();
  r = await send(bare, { payload: { ...payload, byes: {} }, now: JAN7 });
  eq([Boolean(r.final), r.lacking], [false, ['the bye weeks']], 'no bye weeks, here or from an earlier send: not final');
}

// ---- 5. ESPN refuses a week
{
  refuse.add('roster 2');
  refuse.add('draft');
  const p = await build();
  refuse.clear();
  ok('a refused week is named, not dropped in silence', (p.refused || []).includes('week 2 squads'), JSON.stringify(p.refused));
  ok('so is a refused draft', (p.refused || []).includes('the draft'), JSON.stringify(p.refused));
  const f = makeFake();
  r = await send(f, { payload: p, now: JAN7 });
  ok('it is sent, not final, and says what is missing', r.ok && !r.final && ['week 2 squads', 'the draft'].every((x) => (r.lacking || []).includes(x)), JSON.stringify(r.lacking));
  r = await send(makeFake(), { payload: p, now: JAN7 - 40 * 864e5 });
  ok('before January it says so too', (r.lacking || []).includes('week 2 squads'), JSON.stringify(r.lacking));
}

// ---- 6. a reading is written once
{
  const before = fake.docs.get(`${ROOT}/parts/reading-1`);
  await send(fake, { payload: { ...payload, readings: [reading(1, 'another browser'), reading(3)] }, force: true });
  eq(fake.docs.get(`${ROOT}/parts/reading-1`), before, 'a reading that is up is never written over');
  eq(Object.keys(fake.body(`${ROOT}/parts/readings`).docs), ['1', '2', '3'], 'and a new week joins the list');
}

// ---- 7. SEPTEMBER 2027, on the phone, ESPN switched off
setClock(2027, 9, 15);
freshBrowser();
cloud.configure({ transport: fake, ownerUid: '' });
espn.configure(cfg);
calls = [];
const src = await season.cloudSource();
ok('the copy opens', Boolean(src && src.found));
eq([src.ages.rosters.stale, src.ages.wire.stale, src.ages.schedule.stale], [false, false, false], 'eight months old and not "out of date": it is final');
const sched = await season.fetchSchedule();
eq(sched.games.find((g) => g.week === 1 && g.homeId === 3)?.homeScore, 145.86, 'week 1 opens at 145.86');
eq((await season.fetchWeeksRosters(WEEKS)).size, 5, 'every week’s squads');
eq(snapshots.list(L, S).map((s) => s.week), [1, 2, 3], 'the weeks’ readings are on the phone');
const world = await dw.liveDraftWorld(cfg).catch((e) => ({ error: e }));
eq(world.draft?.picks?.[4]?.bid, 7, `the draft opens with its bids ${world.error ? world.error.message : ''}`);
eq(world.men?.get(CUT)?.byWeek?.[2]?.act, 12, 'and the cut man’s weeks');
ok('the laptop read a draft to compare with', laptopDraft.rv && laptopDraft.rv.rows.length === 44, laptopDraft.error);
eq(world.rv?.rows.map((x) => [x.playerId, x.soFar, x.diff]), laptopDraft.rv?.rows.map((x) => [x.playerId, x.soFar, x.diff]), 'the phone’s draft review is the laptop’s, man for man');
const opened = await season.fetchDecisionWorld().catch(() => null);
ok('the decisions open', Boolean(opened));
{
  // "Our advice" off the copy. Every squad benches man 9 (RB, 19 projected) and
  // man 10 (WR, 20) behind men 1, 2, 6 (11, 12, 16) and 3, 4 (13, 14): the best
  // lineup starts 9 and 6 at RB, 10 and 4 at WR and 3 at FLEX, and sits men 1
  // and 2: 19 + 20 - 11 - 12 = 16 promised, and 16 got (each scored 1 over).
  const { checkAdvice } = await import(moduleUrl('js/advice-check.js'));
  const c = checkAdvice({ weekTeams: opened?.rosters, weeks: [1, 2, 3, 4], slots: opened?.slots });
  eq([c.rows.length, c.left, c.teamLeft], [12, [4], []], 'our advice reads the regular weeks off the copy, and names a week it lacks');
  eq([...new Set(c.rows.map((x) => `${x.promised}/${x.got}`))], ['16/16'], 'with the figures worked out by hand');
}
eq(calls, [], 'AND ESPN WAS ASKED FOR NOTHING');
fake.reads.length = 0;
season.forgetCloud();
await season.cloudSource();
eq(fake.reads.filter((p) => /reading/.test(p)), [], 'the same sync is not asked for its readings twice');

// ---- 8. a copy from before the vault
{
  for (const p of ['draft', 'readings', 'reading-1', 'reading-2', 'reading-3']) fake.docs.delete(`${ROOT}/parts/${p}`);
  freshBrowser();
  calls = [];
  const e = await dw.liveDraftWorld(cfg).then(() => null, (x) => x);
  eq(e && e.message, 'The draft needs a fresh sync from your laptop.', 'an older copy says what is missing');
  eq(calls, [], 'and asks ESPN for nothing');
  eq((await season.fetchWeeksRosters(WEEKS)).size, 5, 'and everything else opens');
}

// ---- 9. sent again in September: what can no longer be made is kept
{
  const p = `${ROOT}/parts/schedule`;
  const doc = JSON.parse(fake.docs.get(p));
  const body = fake.body(p);
  body.valueBase = { v: 1, setAt: 1, week: 1, lines: { QB: { starter: 15, waiver: 10 }, RB: { starter: 10, waiver: 5 } } };
  body.injuryDetails = { at: 1, byId: { 101: { outForSeason: true } } };
  fake.docs.set(p, JSON.stringify({ ...doc, json: [JSON.stringify(body)] }));
  freshBrowser();
  hello();
  calls = [];
  const again = await season.buildCloudPayload();
  ok('the laptop with the extension read ESPN itself, not the copy', calls.includes('roster 2') && calls.includes('schedule'), calls.join(' '));
  eq(again.schedule.injuryDetails, body.injuryDetails, 'who was out for the season stays on it');
  eq(again.schedule.valueBase, body.valueBase, 'and so do the Value lines');
  fake.failReads = true;
  freshBrowser();
  refuse.clear();
  const threw = await season.buildCloudPayload().then(() => false, () => true);
  ok('a copy that cannot be checked is not replaced', threw);
  fake.failReads = false;
}

for (const f of fails) console.log(`  FAIL  ${f}`);
console.log(`${fails.length ? '' : 'All '}${pass} ${fails.length ? 'passed, ' + fails.length + ' failed' : 'assertions passed'}`);
process.exit(fails.length ? 1 : 0);
