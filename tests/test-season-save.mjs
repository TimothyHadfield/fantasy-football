// Save whole season: the requests, the zip, and the check of it —
// js/season-save.js and js/zip.js.
//
//   node test-season-save.mjs
//
// Why this suite exists: ESPN takes parts of a season away after it ends, so a
// file that says "complete" and is not cannot be made good later. The half that
// matters is the CHECK, so most of this takes a good save, breaks one thing the
// way it would really break (a week gone, a team without a roster, a damaged
// part, a page of players missing), and wants a fail that names it.
//
// The league is made up, in ESPN's shapes and ESPN's sizes (ten teams of 17,
// 17 weeks, 1,072 players in pages of 200: public league 1241838, 2026-12-31).

import { moduleUrl } from './repo.mjs';

let pass = 0;
const fails = [];
const ok = (name, cond, detail = '') => {
  if (cond) pass++;
  else fails.push(`${name}${detail ? ` — ${String(detail).slice(0, 400)}` : ''}`);
};
const eq = (a, b, name) => ok(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const store = new Map();
globalThis.localStorage = {
  get length() { return store.size; },
  key: (i) => [...store.keys()][i] ?? null,
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};

const { saveSeason, checkSeason, siteStorage, addressOf, forgetHeld, PAGE } = await import(moduleUrl('js/season-save.js'));
const { openZip, zipOf, pack } = await import(moduleUrl('js/zip.js'));

// ------------------------------------------------------------- the made-up league
const LEAGUE = '5550001';
const SEASON = 2026;
const TEAMS = 10;
const SIZE = 17;
const POOL = 1072;
const SLOTS = [0, 2, 2, 4, 4, 4, 6, 23, 16, 17, 20, 20, 20, 20, 20, 20, 21];
const round2 = (n) => Math.round(n * 100) / 100;
const pointsOf = (pid, w) => round2(((pid * 7 + w * 13) % 300) / 10);
const manOf = (t, i) => (i === 9 ? -16000 - t : 1000 + t * 100 + i);   // slot 16 is a D/ST: a negative id
const entryOf = (t, i, w, nowWeek, closed) => ({
  playerId: manOf(t, i), lineupSlotId: SLOTS[i],
  playerPoolEntry: {
    // ESPN's running total sits here too, and must not be read as the week's.
    appliedStatTotal: 999, id: manOf(t, i), onTeamId: t,
    player: {
      id: manOf(t, i), fullName: `Player ${t}-${i} é`,
      stats: [
        { statSourceId: 1, statSplitTypeId: 1, scoringPeriodId: w, appliedTotal: 11.1 },
        ...(w < nowWeek || closed ? [
          { statSourceId: 0, statSplitTypeId: 1, scoringPeriodId: w, appliedTotal: pointsOf(manOf(t, i), w) },
          { statSourceId: 0, statSplitTypeId: 0, scoringPeriodId: 0, appliedTotal: 200 },
        ] : []),
      ],
    },
  },
});
const teamTotal = (t, w) => SLOTS.reduce((n, s, i) => (s === 20 || s === 21 ? n : n + pointsOf(manOf(t, i), w)), 0);
const poolIds = [];
for (let t = 1; t <= TEAMS; t++) for (let i = 0; i < SIZE; i++) poolIds.push(manOf(t, i));
while (poolIds.length < POOL) poolIds.push(50000 + poolIds.length);

/** ESPN, answering `req` for this league. `nowWeek` 17 and not closed = today. */
function espn({ nowWeek = 17, closed = false } = {}) {
  const calls = [];
  let running = 0;
  const schedule = () => {
    const out = [];
    for (let w = 1; w <= 17; w++) {
      const isDone = w < nowWeek || closed;
      for (let g = 0; g < 5; g++) {
        const h = ((g * 2 + w) % TEAMS) + 1;
        const a = ((g * 2 + w + 1) % TEAMS) + 1;
        const side = (t) => ({
          // Team 3 was docked two points in week 4 by the league manager.
          teamId: t, adjustment: t === 3 && w === 4 ? -2 : 0,
          totalPoints: isDone ? round2(teamTotal(t, w) + (t === 3 && w === 4 ? -2 : 0)) : 0,
        });
        // Week 15: two teams have a bye, and ESPN never decides those.
        if (w === 15 && g < 2) out.push({ id: out.length + 1, matchupPeriodId: w, home: side(h), winner: 'UNDECIDED' });
        else out.push({ id: out.length + 1, matchupPeriodId: w, home: side(h), away: side(a), winner: isDone ? 'HOME' : 'UNDECIDED' });
      }
    }
    return out;
  };
  const answer = (req) => {
    if (req.seasonView) return { display: true, settings: { proTeams: [] } };
    // The shape cwendt94/espn-api reads; ESPN shows it only to a signed-in member.
    const topic = (kind, n) => ({ id: `${kind}${n}`, type: kind, date: Date.UTC(2026, 8, 2 + n, 18), messages: [{ id: `${kind}${n}-a`, date: Date.UTC(2026, 8, 2 + n, 18), content: 'hi' }] });
    if (req.talkView === 'kona_league_messageboard') {
      const only = Object.keys(req.filter?.topicsByType || {})[0];
      return { topicsByType: Object.fromEntries(['CHAT_LEAGUE', 'NOTE'].filter((k) => !only || k === only).map((k) => [k, Array.from({ length: only ? 12 : 3 }, (_, i) => topic(k, i))])) };
    }
    if (req.talkView) {
      const { limit, offset } = req.filter.topics;
      return { topics: Array.from({ length: 130 }, (_, i) => topic('ACT', i)).slice(offset, offset + limit) };
    }
    const views = req.views.join(',');
    const base = { id: Number(LEAGUE), seasonId: SEASON, scoringPeriodId: req.week ?? nowWeek };
    if (views.includes('mSettings')) {
      return {
        ...base,
        settings: { name: 'Made Up', scheduleSettings: { matchupPeriods: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [i + 1, [i + 1]])) } },
        status: { finalScoringPeriod: 17, latestScoringPeriod: nowWeek, currentMatchupPeriod: Math.min(17, nowWeek) },
        teams: Array.from({ length: TEAMS }, (_, i) => ({ id: i + 1, name: `Team ${i + 1}` })),
      };
    }
    if (views === 'mDraftDetail') {
      const picks = [];
      for (let r = 1; r <= SIZE; r++) for (let t = 1; t <= TEAMS; t++) picks.push({ id: picks.length + 1, roundId: r, teamId: t, playerId: manOf(t, r - 1), bidAmount: 3 });
      return { ...base, draftDetail: { drafted: true, picks } };
    }
    if (views === 'mMatchupScore') return { ...base, schedule: schedule() };
    if (views === 'mRoster,mTeam') {
      return { ...base, teams: Array.from({ length: TEAMS }, (_, i) => ({ id: i + 1, roster: { entries: SLOTS.map((_s, n) => entryOf(i + 1, n, req.week, nowWeek, closed)) } })) };
    }
    if (views === 'mMatchup,mMatchupScore') return { ...base, schedule: schedule().filter((g) => req.filter.schedule.filterMatchupPeriodIds.value.includes(g.matchupPeriodId)) };
    if (views === 'mTransactions2') return req.week === 3 ? base : { ...base, transactions: [{ id: `t${req.week}`, type: 'WAIVER', bidAmount: 12, status: 'FAILED_INVALIDPLAYERSOURCE' }] };
    if (views === 'kona_player_info') {
      const { limit, offset } = req.filter.players;
      return { players: poolIds.slice(offset, offset + limit).map((id) => ({ id, player: { id, fullName: `P${id}` } })), positionAgainstOpponent: {} };
    }
    if (views === 'kona_playercard') return { players: req.filter.players.filterIds.value.map((id) => ({ id })) };
    return base;
  };
  const read = async (req) => {
    calls.push(req);
    running++;
    if (running > 1) read.together = true;
    await Promise.resolve();
    running--;
    const broken = read.fault && read.fault(req, calls.length);
    if (broken) return broken;
    // A real answer is its own object each time.
    return { ok: true, status: 200, data: JSON.parse(JSON.stringify(answer(req))) };
  };
  read.calls = calls;
  read.together = false;
  return read;
}
const save = (read, more = {}) => saveSeason({ leagueId: LEAGUE, season: SEASON, read, pause: async () => {}, ...more });
const lineOf = (check, id) => check.lines.find((l) => l.id === id) || { ok: null, text: '(no such line)' };

const packs = new Map();
/** The same zip with some parts changed or gone; `tidy` takes them off the manifest too. */
async function alter(blob, change, { tidy = true } = {}) {
  const zip = await openZip(blob);
  const manifest = JSON.parse((await zip.text('manifest.json')).text);
  const out = [];
  const files = [];
  for (const f of manifest.files) {
    const { text } = await zip.text(f.name);
    const next = change(f.name, text);
    if (next === null) { if (!tidy) files.push(f); continue; }
    // An untouched part is packed once for the whole suite.
    const packed = next === text && packs.has(f.sha256) ? packs.get(f.sha256) : await pack(f.name, next);
    if (next === text) packs.set(f.sha256, packed);
    out.push({ ...packed, name: f.name });
    files.push(tidy ? { ...f, bytes: packed.size, sha256: packed.sha256 } : f);
  }
  return zipOf([await pack('manifest.json', JSON.stringify({ ...manifest, files })), ...out]);
}
const edit = (want, fn) => (name, text) => {
  if (name !== want) return text;
  const d = JSON.parse(text);
  fn(d);
  return JSON.stringify(d);
};

// ================================================= 1. today: week 17 still being played
store.set('ff.prefs', JSON.stringify({ '@league': `${LEAGUE}-${SEASON}`, 'trade.custom': [{ a: 1, b: 2, sendA: [1101], sendB: [1201] }] }));
store.set(`ff.value.${LEAGUE}-${SEASON}`, '{"lines":{}}');
store.set(`ff.weeks.9.${LEAGUE}.${SEASON}.4`, '{"kept":1}');
store.set(`ff.weeks.9.777.${SEASON}.4`, '{"other":1}');
store.set(`ff.value.1${LEAGUE}-${SEASON}`, '{"other":2}');
// The Draft page's own two: neither has a league in its name (js/draft-page.js save, pushHistory).
const ROOM = JSON.stringify({ mode: 'live', level: 'normal', source: 'live', leagueId: LEAGUE, slot: 4, espnSlot: { leagueId: LEAGUE, slot: 4 }, teams: 10, rounds: 17,
  drafted: Array.from({ length: 170 }, (_, i) => ({ playerId: 1000 + i, overall: i + 1, mine: i % 10 === 3 })) });
const HISTORY = JSON.stringify([{ at: 1, slot: 4, total: 1800 }]);
store.set('ff-draft-room-v1', ROOM);
store.set('ff-draft-history-v1', HISTORY);
store.set('ff.connection', JSON.stringify({ leagueId: LEAGUE, season: SEASON }));
store.set('ff.cloud', JSON.stringify({ [`uid/${LEAGUE}::${SEASON}`]: 1 }));
store.set('ff.profileSaved', 'someone');
store.set(`firebase:authUser:${LEAGUE}:${SEASON}`, 'token');

const today = espn();
const seen = [];
const first = await save(today, { onProgress: (p) => seen.push(p) });
ok('a file was made', first.ok && first.blob.size > 1000, JSON.stringify(first.error));
const good = await checkSeason(first.blob);
ok('a save during week 17 passes', good.ok, JSON.stringify(good.lines.filter((l) => !l.ok)));
ok('but it is a safety copy, not the final one', good.final === false && /^Safety copy complete\. Save again after week 17 is over\.$/.test(good.summary), good.summary);
ok('and says which week is still open', /Week 17 is not over yet/.test(lineOf(good, 'weeks').text), lineOf(good, 'weeks').text);
eq(good.lines.map((l) => l.id), ['file', 'weeks', 'players', 'scores', 'results', 'draft', 'site', 'early', 'chat', 'activity'], 'every check reports, in one order');
ok('1,072 players a week', /1,072 players/.test(lineOf(good, 'players').text), lineOf(good, 'players').text);
ok('158 team weeks add up: 16 weeks of ten, two of week 15’s ten on a bye with no opponent', /158 of 158/.test(lineOf(good, 'scores').text), lineOf(good, 'scores').text);
ok('78 results: 16 weeks of five, less the two byes', /78 of 78 games/.test(lineOf(good, 'results').text), lineOf(good, 'results').text);
ok('170 picks', /170 picks \(10 teams × 17 rounds\)/.test(lineOf(good, 'draft').text), lineOf(good, 'draft').text);
ok('one saved trade', /1 saved trade\./.test(lineOf(good, 'site').text), lineOf(good, 'site').text);

ok('requests go one at a time', today.together === false);
eq(today.calls.length, 7 + 17 * 9 + 2 + 7, 'seven once, nine a week, two of injury details, seven of extras');
const firstExtra = today.calls.findIndex((c) => c.talkView || c.week === 0);
ok('the extras come after everything else', firstExtra === 7 + 17 * 9 + 2);
ok('for the season itself: no week outside 1–17, no view the extension before 0.8.0 refuses',
  today.calls.slice(0, firstExtra).every((c) => (c.week == null || (c.week >= 1 && c.week <= 17)) && (c.seasonView || c.views.every((v) => ['mSettings', 'mTeam', 'mRoster', 'mMatchup', 'mMatchupScore', 'mDraftDetail', 'mTransactions2', 'mNav', 'mStandings', 'mStatus', 'kona_player_info', 'mPositionalRatings', 'mPendingTransactions', 'kona_playercard'].includes(v)))));
eq(addressOf({ season: 2026, leagueId: '12', views: ['mRoster', 'mTeam'], week: 4 }),
  'https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/2026/segments/0/leagues/12?view=mRoster&view=mTeam&scoringPeriodId=4', 'the address written down is ESPN’s read address');
const m = first.manifest;
ok('the manifest gives each request its address, time, size and checksum',
  m.files.filter((f) => !f.name.startsWith('site/')).every((f) => /^https:\/\/lm-api-reads\./.test(f.url) && f.at && Number.isFinite(f.ms) && f.bytes > 0 && /^[0-9a-f]{64}$/.test(f.sha256)));
ok('the player list’s filter is kept too', m.files.find((f) => f.name === 'weeks/week-02/players-3.json').filter.players.offset === 2 * PAGE);
ok('progress only goes up and never passes the end', seen.every((p, i) => p.done <= p.total && (!i || p.done >= seen[i - 1].done)), JSON.stringify(seen.at(-1)));
ok('the name says league, season and time', new RegExp(`^fantasy-season-${LEAGUE}-${SEASON}-\\d{4}-\\d\\d-\\d\\d-\\d{4}\\.zip$`).test(first.name), first.name);

const zip = await openZip(first.blob);
const w5 = JSON.parse((await zip.text('weeks/week-05/rosters.json')).text);
eq(w5.teams[2].roster.entries[4], entryOf(3, 4, 5, 17, false), 'an answer is in the file whole, exactly as ESPN sent it, accents included');
const kept = JSON.parse((await zip.text('site/storage.json')).text);
const DRAFT_KEYS = ['ff-draft-history-v1', 'ff-draft-room-v1'];
eq(Object.keys(kept).sort(), [...DRAFT_KEYS, 'ff.prefs', `ff.value.${LEAGUE}-${SEASON}`, `ff.weeks.9.${LEAGUE}.${SEASON}.4`].sort(), 'this league’s own keys, the draft room and the preferences, no other league’s, no account');
eq([kept['ff-draft-room-v1'], kept['ff-draft-history-v1']], [ROOM, HISTORY], 'the followed draft and the practice results are in the file as they are stored');
eq(Object.keys(siteStorage('777', SEASON)).sort(), [...DRAFT_KEYS, 'ff.prefs', `ff.weeks.9.777.${SEASON}.4`].sort(), 'and for the other league, its own');
const earlier = await checkSeason(await alter(first.blob, edit('site/storage.json', (d) => { for (const k of DRAFT_KEYS) delete d[k]; })));
ok('a file saved before the draft room was in it still passes', earlier.ok, JSON.stringify(earlier.lines.filter((l) => l.ok === false)));
eq(JSON.parse((await zip.text('site/archive.json')).text).backup, 1, 'the site’s own file is the one Import reads');

// ================================================= 2. after the season
const ended = espn({ nowWeek: 19, closed: true });
const last = await checkSeason((await save(ended)).blob);
ok('once ESPN has closed every week it is the whole season', last.ok && last.final && last.summary === 'Complete. This is the whole season.', JSON.stringify(last));
ok('and the moves made after the last week are asked for', [18, 19].every((w) => ended.calls.some((c) => c.week === w && c.views[0] === 'mTransactions2')));
ok('week 17 decided while the calendar still says 17 counts as over', (await checkSeason((await save(espn({ closed: true }))).blob)).final);

// ================================================= 3. the check fails when something is gone
const gone = (re) => (name, text) => (re.test(name) ? null : text);
const failsOn = async (what, blob, id, words) => {
  const c = await checkSeason(blob);
  const l = lineOf(c, id);
  ok(`${what}: fails`, c.ok === false && l.ok === false && words.test(l.text), JSON.stringify(c.lines.filter((x) => !x.ok)));
  ok(`${what}: is not called complete`, /^Not complete/.test(c.summary), c.summary);
};
await failsOn('week 9 gone, and off the manifest too', await alter(first.blob, gone(/week-09/)), 'weeks', /week 9: rosters, box scores, moves/);
await failsOn('week 9 gone but still on the manifest', await alter(first.blob, gone(/week-09/), { tidy: false }), 'file', /9 parts damaged or missing/);
await failsOn('one team without a roster', await alter(first.blob, edit('weeks/week-06/rosters.json', (d) => { d.teams[3].roster.entries = []; })), 'weeks', /week 6: Team 4 without a roster/);
await failsOn('another week’s rosters under this week’s name', await alter(first.blob, edit('weeks/week-06/rosters.json', (d) => { d.scoringPeriodId = 17; })), 'weeks', /week 6: rosters/);
await failsOn('a page of players missing', await alter(first.blob, gone(/week-11\/players-3/)), 'players', /week 11\./);
await failsOn('the last page of players missing', await alter(first.blob, gone(/week-12\/players-6/)), 'players', /week 12\./);
await failsOn('a starter’s points gone', await alter(first.blob, edit('weeks/week-08/rosters.json', (d) => { d.teams[1].roster.entries[2].playerPoolEntry.player.stats = []; })), 'scores', /1 of 158 \(week 8 Team 2: /);
await failsOn('an adjustment ESPN no longer explains', await alter(first.blob, edit('league/schedule.json', (d) => { for (const g of d.schedule) for (const s of [g.home, g.away]) if (s) s.adjustment = 0; })), 'scores', /week 4 Team 3/);
await failsOn('a finished game with no result', await alter(first.blob, edit('league/schedule.json', (d) => { d.schedule.find((g) => g.matchupPeriodId === 13).winner = 'UNDECIDED'; })), 'results', /missing in week 13\./);
await failsOn('a finished week with no games', await alter(first.blob, edit('league/schedule.json', (d) => { d.schedule = d.schedule.filter((g) => g.matchupPeriodId !== 2); })), 'results', /missing in week 2\./);
await failsOn('a draft pick gone', await alter(first.blob, edit('league/draft.json', (d) => { d.draftDetail.picks.splice(50, 1); })), 'draft', /169 of 170/);
await failsOn('no settings', await alter(first.blob, gone(/settings/)), 'weeks', /settings are missing/);
await failsOn('the site’s own records gone', await alter(first.blob, gone(/^site\//)), 'site', /missing/);
await failsOn('one part changed after it was saved', await alter(first.blob, edit('weeks/week-01/transactions.json', (d) => { d.transactions = []; }), { tidy: false }), 'file', /1 part damaged or missing \(weeks\/week-01\/transactions\.json\)/);
{
  const raw = new Uint8Array(await first.blob.arrayBuffer());
  const hurt = raw.slice();
  for (let i = 0; i < 40; i++) hurt[Math.floor(raw.length / 2) + i] ^= 0xff;
  ok('forty flipped bytes in the middle: fails', (await checkSeason(new Blob([hurt]))).ok === false);
  const cut = await checkSeason(new Blob([raw.slice(0, raw.length - 3000)]));
  ok('a file cut short: fails, and says it could not be opened', !cut.ok && /could not be opened/.test(cut.lines[0].text), JSON.stringify(cut));
}

// ================================================= 4. ESPN not answering
const TIMEOUT = { ok: false, status: 0, error: 'ESPN did not respond within 15 seconds.' };
{
  const r = espn();
  let left = 2;
  r.fault = (req) => (req.week === 7 && req.views[0] === 'mRoster' && left-- > 0 ? TIMEOUT : null);
  const res = await save(r);
  ok('a read that times out twice and then answers is simply there', res.manifest.failed.length === 0 && (await checkSeason(res.blob)).ok);
}
{
  const r = espn();
  r.fault = (req) => (req.week === 7 && req.views[0] === 'mRoster' ? TIMEOUT : null);
  const res = await save(r);
  const c = await checkSeason(res.blob);
  ok('a read that never answers is asked three times', r.calls.filter((q) => q.week === 7 && q.views[0] === 'mRoster').length === 3);
  ok('is written in the manifest with ESPN’s reason', res.manifest.failed.length === 1 && res.manifest.failed[0].name === 'weeks/week-07/rosters.json' && /15 seconds/.test(res.manifest.failed[0].error), JSON.stringify(res.manifest.failed));
  ok('and said on the page', !c.ok && /did not answer 1 request: weeks\/week-07\/rosters\.json/.test(lineOf(c, 'requests').text) && /week 7: rosters/.test(lineOf(c, 'weeks').text), JSON.stringify(c.lines));
  ok('the file’s name says incomplete', /-incomplete\.zip$/.test(res.name), res.name);

  const again = espn();
  const res2 = await save(again);
  eq(again.calls.map((q) => `${q.week}:${q.views}`), ['7:mRoster,mTeam'], 'pressed again, only the missing one is asked for');
  ok('and the file is whole', (await checkSeason(res2.blob)).ok && !/incomplete/.test(res2.name));
  const third = espn();
  await save(third);
  ok('a press after a whole save reads everything afresh', third.calls.length === today.calls.length, third.calls.length);
}
{
  const r = espn();
  r.fault = (req) => (req.week === 7 ? TIMEOUT : null);
  await save(r, { now: () => 1000 });
  const later = espn();
  await save(later, { now: () => 1000 + 61 * 60 * 1000 });
  ok('over an hour later nothing old is reused', later.calls.length === today.calls.length, later.calls.length);
}
{
  forgetHeld();
  const r = espn();
  r.fault = (req) => (req.week === 4 && req.filter?.players?.offset === PAGE ? { ok: false, status: 404, error: 'ESPN returned HTTP 404.' } : null);
  const res = await save(r);
  ok('a page that is refused is not asked again, and the pages after it still are',
    r.calls.filter((q) => q.week === 4 && q.filter?.players).length === 6 && res.manifest.failed.length === 1);
  ok('and the week’s list is called not whole', /not whole in week 4\./.test(lineOf(await checkSeason(res.blob), 'players').text));
}
{
  forgetHeld();
  const r = espn();
  r.fault = (_req, n) => (n > 40 ? { ok: false, status: 401, error: 'Sign in to ESPN.' } : null);
  const res = await save(r);
  eq(r.calls.length, 45, 'signed out half way: five refusals and it stops asking');
  ok('everything not asked for is still listed as missing', res.manifest.failed.length > 30 && res.manifest.failed.some((f) => /Not asked/.test(f.error)) && !(await checkSeason(res.blob)).ok);
  forgetHeld();
  const shut = espn();
  shut.fault = () => ({ ok: false, status: 401, error: 'Sign in to ESPN.' });
  const none = await save(shut);
  ok('signed out from the start: no file, and the reason', none.ok === false && none.error === 'Sign in to ESPN.' && !none.blob, JSON.stringify(none));
}

// ================================================= 5. the extras: chat, activity, before week 1
ok('chat: every kind of topic in full, counted once', lineOf(good, 'chat').text === 'Chat: 24 messages, Sep 2 to Sep 13.' && lineOf(good, 'chat').ok === true, lineOf(good, 'chat').text);
ok('activity: two pages, then an empty one', /^Activity list: 130 messages, /.test(lineOf(good, 'activity').text), lineOf(good, 'activity').text);
ok('before week 1: its moves', lineOf(good, 'early').text === 'Before week 1: 1 move.', lineOf(good, 'early').text);
{
  forgetHeld();
  const r = espn();
  r.fault = (req) => (req.talkView || req.week === 0 ? { ok: false, status: 400, error: 'Reload the extension in Chrome, then save again.' } : null);
  const res = await save(r);
  const c = await checkSeason(res.blob);
  ok('an old extension: the season is still whole, and the file is not called incomplete', c.ok && !/incomplete/.test(res.name) && res.manifest.failed.length === 0, JSON.stringify(c));
  ok('and the three are said to be missing, with what to do, neither pass nor fail',
    ['early', 'chat', 'activity'].every((id) => lineOf(c, id).ok === null && /not saved\. Reload the extension/.test(lineOf(c, id).text)), JSON.stringify(c.lines));
  ok('each asked once, and written in the manifest', r.calls.filter((q) => q.talkView || q.week === 0).length === 3 && res.manifest.extrasFailed.length === 3);
}
{
  const r = espn();
  r.fault = (req) => (req.talkView === 'kona_league_communication' && req.filter.topics.offset ? { ok: true, status: 200, data: { topics: [{ id: 'ACT0', date: 1 }, { id: 'ACT1', date: 1 }] } } : null);
  await save(r);
  ok('a list that repeats itself is not asked for ever', r.calls.filter((q) => q.talkView === 'kona_league_communication').length === 2);
}
eq(addressOf({ season: 2026, leagueId: '12', talkView: 'kona_league_messageboard' }),
  'https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/2026/segments/0/leagues/12/communication/?view=kona_league_messageboard', 'the chat’s address as written down');

// ------------------------------------------------------------------------------
for (const f of fails) console.log(`FAIL ${f}`);
console.log(`${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
