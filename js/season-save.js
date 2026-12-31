// SAVE WHOLE SEASON: everything ESPN returns for one league's season, as ESPN
// sent it, in one zip on his laptop, and a check of that zip.
//
// Tim, 2026-12-31: "we need to make sure all details about everything in the
// season are completely saved in the fantasy football app as we're approaching
// the end of the season because I believe we won't have access to it anymore
// after the season ends."
//
// ---------------------------------------------------------------------------
// THE FILE
//
//   manifest.json                    every request: address, filter, time, size, checksum;
//                                    and every request that FAILED, with ESPN's reason
//   league/settings.json             settings, teams, standings, status
//   league/draft.json                every pick, bid and keeper
//   league/schedule.json             every matchup and score
//   league/pending.json              offers and claims waiting (his login only)
//   league/position-ratings.json
//   nfl/schedule.json, nfl/game-state.json
//   weeks/week-NN/rosters.json       every team's lineup and bench, with stat lines
//   weeks/week-NN/matchups.json      that week's box scores
//   weeks/week-NN/transactions.json  adds, drops, bids, failed claims, trades, lineup changes
//   weeks/week-NN/players-P.json     EVERY player, free agents too, 200 to a page
//   players/details-P.json           injury details and history of the rostered players
//   weeks/week-00/transactions.json  the moves between the draft and week 1  (extras:
//   chat/board*.json                 chat and message board                   extension
//   chat/activity-P.json             ESPN's activity list                     0.8.0)
//   site/archive.json                Export archive's own file: Import… on Schedule reads it
//   site/storage.json                the rest of what this browser keeps for the league
//
// RAW ANSWERS, never this site's trimmed shapes: what a later page will need is
// not known today. (Through the extension an answer arrives already parsed, so
// it is written out again as JSON: the same data, not the same bytes.)
//
// READS ONLY, one at a time. Measured on public league 1241838, 2026-12-31: a
// week's rosters are 6 MB and take 2–9 s, its 1,072 players 14 MB. The
// extension gives up on a read after 15 s, which is why the players come 200 at
// a time. There is NO pause between requests: Chrome slows the timers of a
// hidden tab to one a minute, and this takes minutes.
//
// A FAILED REQUEST IS NEVER SKIPPED QUIETLY: it is tried three times, then
// written in the manifest, and the check fails. Pressing again within the hour
// asks only for what is missing.
//
// THE CHECK READS THE ZIP, nothing else (`checkSeason`): it opens the finished
// file, unpacks every part, compares every checksum, and works out what should
// be there from ESPN's own settings in it, never from the manifest's list. So a
// week that is missing is missing however it went missing.

import * as bridge from './bridge.js';
import * as backup from './backup.js';
import { pack, zipOf, openZip, sha256 } from './zip.js';

export const FORMAT = 'fantasy-season';
const HOST = 'https://lm-api-reads.fantasy.espn.com';
export const PAGE = 200;
/** ESPN lists about 1,100 players; a season that needs more pages than this is not one. */
const MAX_PAGES = 30;
const CARD_IDS = 100;
const REUSE_MS = 60 * 60 * 1000;
/** The extension allows a read 15 s, and an answer this size takes a moment to cross. */
const READ_TIMEOUT_MS = 45000;
export const OLD_EXTENSION = 'Reload the extension in Chrome, then save again.';
/** ESPN's chat and activity come a page at a time; a league with more pages than this is not one. */
const TALK_PAGE = 100;
const MAX_TALK_PAGES = 30;
/**
 * The kinds of activity ESPN lists (adds, drops, trades), as every open-source
 * reader of this address asks for them (cwendt94/espn-api). Not measured here:
 * ESPN answers this address only to a signed-in member.
 */
const ACTIVITY_KINDS = [178, 180, 179, 239, 181, 244];
/** Lineup slots that score nothing: bench and IR. */
const RESTING = new Set([20, 21]);

const two = (n) => String(n).padStart(2, '0');
const weekDir = (w) => `weeks/week-${two(w)}`;
const isCount = (n) => Number.isInteger(n) && n > 0;

// ----------------------------------------------------------------- the reads

/** The address a request goes to: what the manifest says was asked. */
export function addressOf({ season, leagueId, views, week, seasonView, talkView }) {
  const base = `${HOST}/apis/v3/games/ffl/seasons/${season}`;
  if (seasonView) return `${base}?view=${seasonView}`;
  if (talkView) return `${base}/segments/0/leagues/${leagueId}/communication/?view=${talkView}`;
  return `${base}/segments/0/leagues/${leagueId}?${views.map((v) => `view=${v}`).join('&')}` +
    (week == null ? '' : `&scoringPeriodId=${week}`);
}

/**
 * One request, through the extension when it is there and straight to ESPN when
 * it is not (a public league). Not js/espn.js's reader: that one keeps answers
 * for a minute for other parts of a page, and here that would be a hundred
 * megabytes.
 * @returns {Promise<{ok:boolean, status:number, data?:Object, error?:string}>}
 */
export async function espnRead(req) {
  await bridge.settled();
  if (bridge.isAvailable()) {
    const res = req.seasonView
      ? await bridge.seasonView({ season: req.season, view: req.seasonView, timeoutMs: READ_TIMEOUT_MS })
      : req.talkView
        ? await bridge.communication({
          leagueId: req.leagueId, season: req.season, view: req.talkView, filter: req.filter, timeoutMs: READ_TIMEOUT_MS,
        })
        : await bridge.league({
          leagueId: req.leagueId, season: req.season, views: req.views,
          scoringPeriodId: req.week ?? undefined, filter: req.filter, timeoutMs: READ_TIMEOUT_MS,
        });
    if (res.ok) return { ok: true, status: 200, data: res.data };
    // An extension from before 0.8.0 knows neither the chat nor week 0: asking again changes nothing.
    if (/Unknown request|Bad scoring period/.test(res.error || '')) return { ok: false, status: 400, error: OLD_EXTENSION };
    return { ok: false, status: res.status || 0, error: res.error || 'The extension could not read it.' };
  }
  try {
    const headers = { Accept: 'application/json' };
    if (req.filter) headers['x-fantasy-filter'] = JSON.stringify(req.filter);
    const res = await fetch(addressOf(req), {
      headers, credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, error: 'ESPN will not show this league here. Use the laptop, with the extension on and ESPN signed in.' };
    }
    if (!res.ok) return { ok: false, status: res.status, error: `ESPN returned HTTP ${res.status}.` };
    return { ok: true, status: res.status, data: await res.json() };
  } catch (err) {
    return { ok: false, status: 0, error: `ESPN did not answer (${err.message}).` };
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A refusal is an answer; a timeout or a server error is worth asking again. */
const worthAgain = (res) => !res.ok && !(res.status >= 400 && res.status < 500 && res.status !== 429);

// --------------------------------------------------------------- what is held

/**
 * Records whose key names no league, taken as they stand: the preferences, the
 * copy of ESPN's draft, the followed draft (slot and picks), the practice results.
 */
const NAMELESS = new Set(['ff.prefs', 'ff-draft-review-v1', 'ff-draft-room-v1', 'ff-draft-history-v1']);

/**
 * What this browser alone keeps for the league, as it is stored: every `ff`
 * key with the league and season in its name, and the NAMELESS ones below. Not
 * the account, the sync notes or other leagues' choices.
 */
export function siteStorage(leagueId, season, storage = globalThis.localStorage) {
  const out = {};
  const mine = new RegExp(`(^|\\D)${leagueId}\\D+${season}(\\D|$)`);
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !/^ff[.-]/.test(k) || /^ff\.(cloud|leagues|profileSaved)/.test(k)) continue;
      if (NAMELESS.has(k) || mine.test(k)) out[k] = storage.getItem(k);
    }
  } catch { /* what was read so far still stands */ }
  return out;
}

// --------------------------------------------------------------------- saving

/** Parts kept from an attempt that came back incomplete, for the next press. */
let held = null;

export function forgetHeld() { held = null; }

/**
 * Read the season and build the zip.
 *
 * @param {Object} o
 * @param {string} o.leagueId
 * @param {number} o.season
 * @param {(p:{done:number, total:number, label:string, bytes:number})=>void} [o.onProgress]
 * @returns {Promise<{ok:boolean, error?:string, blob?:Blob, name?:string, manifest?:Object}>}
 *   `ok` means there is a zip, not that it is complete: that is `checkSeason`'s to say
 */
export async function saveSeason({
  leagueId, season, onProgress = () => {}, read = espnRead, now = () => Date.now(),
  storage = globalThis.localStorage, pause = wait,
}) {
  const id = String(leagueId);
  const yr = Number(season);
  const began = now();
  const key = `${id}-${yr}`;
  const reuse = held && held.key === key && began - held.at < REUSE_MS ? held.parts : new Map();
  const parts = new Map();
  const failed = [];
  /** Extras ESPN or an old extension refused: said, but the season is whole without them. */
  const extrasFailed = [];
  let done = 0;
  let total = 60;
  let bytes = 0;
  let refusedInARow = 0;
  let stopped = '';

  /** One request into the zip. Answers with its data, or null when it failed. */
  async function take(name, label, req, factsOf = () => null, { extra = false } = {}) {
    const full = { season: yr, leagueId: id, ...req };
    const before = reuse.get(name);
    if (before) {
      parts.set(name, before);
      bytes += before.packed.packed.size;
      done++;
      return { facts: before.facts };
    }
    onProgress({ done, total, label, bytes });
    const entry = { name, url: addressOf(full), ...(req.filter ? { filter: req.filter } : {}) };
    if (stopped) {
      (extra ? extrasFailed : failed).push({ ...entry, error: stopped });
      return null;
    }
    const start = now();
    let res = await read(full);
    for (const ms of [2000, 6000]) {
      if (!worthAgain(res)) break;
      await pause(ms);
      res = await read(full);
    }
    done++;
    if (!res.ok || !res.data || typeof res.data !== 'object') {
      const error = res.error || 'ESPN sent an empty answer.';
      (extra ? extrasFailed : failed).push({ ...entry, status: res.status || 0, error });
      if (extra) return null;
      // Signed out, or offline: a hundred more refusals would say nothing new.
      if (++refusedInARow >= 5) stopped = `Not asked: ESPN had refused five in a row (${error})`;
      return null;
    }
    refusedInARow = 0;
    const ms = now() - start;
    // ONE ANSWER IN MEMORY AT A TIME: the parsed one is let go before it is
    // compressed, and only the compressed bytes are kept when this returns.
    const facts = factsOf(res.data);
    const text = JSON.stringify(res.data);
    res = null;
    const packed = await pack(name, text);
    parts.set(name, {
      packed, facts,
      entry: { ...entry, at: new Date(start).toISOString(), ms,bytes: packed.size, sha256: packed.sha256 },
    });
    bytes += packed.packed.size;
    return { facts };
  }

  const settings = await take('league/settings.json', 'League',
    { views: ['mSettings', 'mTeam', 'mStatus', 'mNav', 'mStandings'] }, (d) => ({ ...seasonShape(d), name: d.settings?.name || '' }));
  if (!settings) return { ok: false, error: failed[0].error };
  const { lastWeek, nowWeek, name: leagueName } = settings.facts;
  if (!isCount(lastWeek)) return { ok: false, error: 'ESPN did not say how many weeks this season has.' };
  // Six pages of players, rosters, matchups and transactions a week; the rest once.
  total = 16 + lastWeek * 9;

  await take('league/draft.json', 'Draft', { views: ['mDraftDetail'] });
  await take('league/schedule.json', 'Schedule', { views: ['mMatchupScore'] });
  await take('league/pending.json', 'Pending moves', { views: ['mPendingTransactions'] });
  await take('league/position-ratings.json', 'Ratings', { views: ['mPositionalRatings'] });
  await take('nfl/schedule.json', 'NFL schedule', { seasonView: 'proTeamSchedules_wl' });
  await take('nfl/game-state.json', 'NFL schedule', { seasonView: 'kona_game_state' });

  const owned = new Set();
  for (let w = 1; w <= lastWeek; w++) {
    const at = `Week ${w}`;
    const roster = await take(`${weekDir(w)}/rosters.json`, at, { views: ['mRoster', 'mTeam'], week: w },
      (d) => (d.teams || []).flatMap((t) => (t.roster?.entries || []).map((e) => e.playerId)));
    if (w === Math.min(nowWeek, lastWeek)) for (const p of roster?.facts || []) owned.add(p);
    await take(`${weekDir(w)}/matchups.json`, at, {
      views: ['mMatchup', 'mMatchupScore'], week: w,
      filter: { schedule: { filterMatchupPeriodIds: { value: settings.facts.periodsOf[w] || [w] } } },
    });
    await take(`${weekDir(w)}/transactions.json`, at, { views: ['mTransactions2'], week: w });
    let misses = 0;
    for (let p = 1; p <= MAX_PAGES; p++) {
      const page = await take(`${weekDir(w)}/players-${p}.json`, at, {
        views: ['kona_player_info'], week: w,
        filter: { players: { limit: PAGE, offset: (p - 1) * PAGE, sortPercOwned: { sortPriority: 1, sortAsc: false } } },
      }, (d) => (Array.isArray(d.players) ? d.players.length : 0));
      if (page && page.facts < PAGE) break;
      // Past a page that failed the list still goes on; past two it is anyone's guess.
      if (!page && (++misses > 1 || stopped)) break;
    }
  }
  // ESPN's calendar runs on after the last game: moves made since.
  for (let w = lastWeek + 1; w <= Math.min(nowWeek, 25); w++) {
    await take(`${weekDir(w)}/transactions.json`, 'After the season', { views: ['mTransactions2'], week: w });
  }
  const men = [...owned].sort((a, b) => a - b);
  for (let i = 0; i * CARD_IDS < men.length; i++) {
    await take(`players/details-${i + 1}.json`, 'Injury details', {
      views: ['kona_playercard'], filter: { players: { filterIds: { value: men.slice(i * CARD_IDS, (i + 1) * CARD_IDS) } } },
    });
  }

  // THE EXTRAS, last, so that nothing they do can cost the season: the moves
  // before week 1, the message board and chat, the activity list.
  const EXTRA = { extra: true };
  await take(`${weekDir(0)}/transactions.json`, 'Before week 1', { views: ['mTransactions2'], week: 0 }, undefined, EXTRA);
  const board = await take('chat/board.json', 'Chat', { talkView: 'kona_league_messageboard' },
    (d) => Object.keys(d.topicsByType || {}), EXTRA);
  // ESPN names the kinds of topic there are; each is then asked for by name,
  // since the first answer may hold only the newest of each.
  for (const type of (board?.facts || []).filter((t) => /^\w+$/.test(t))) {
    await take(`chat/board-${type}.json`, 'Chat', {
      talkView: 'kona_league_messageboard',
      filter: { topicsByType: { [type]: { sortMessageDate: { sortPriority: 1, sortAsc: false } } } },
    }, undefined, EXTRA);
  }
  const topicsSeen = new Set();
  for (let p = 1; p <= MAX_TALK_PAGES; p++) {
    const page = await take(`chat/activity-${p}.json`, 'Activity', {
      talkView: 'kona_league_communication',
      filter: {
        topics: {
          filterType: { value: ['ACTIVITY_TRANSACTIONS'] }, limit: TALK_PAGE, offset: (p - 1) * TALK_PAGE,
          limitPerMessageSet: { value: 25 }, sortMessageDate: { sortPriority: 1, sortAsc: false },
          filterIncludeMessageTypeIds: { value: ACTIVITY_KINDS },
        },
      },
    }, (d) => (d.topics || []).map((t) => t.id), EXTRA);
    // ESPN may give fewer than asked for on every page, so the end is a page with nothing new.
    const fresh = (page?.facts || []).filter((t) => !topicsSeen.has(t));
    if (!fresh.length) break;
    for (const t of fresh) topicsSeen.add(t);
  }

  // What only this browser has.
  onProgress({ done, total, label: 'This site’s own records', bytes });
  const own = [
    ['site/archive.json', () => backup.exportBackup(id, yr).json],
    ['site/storage.json', () => JSON.stringify(siteStorage(id, yr, storage))],
  ];
  for (const [name, make] of own) {
    try {
      const packed = await pack(name, make());
      parts.set(name, { packed, entry: { name, at: new Date(now()).toISOString(), bytes: packed.size, sha256: packed.sha256 } });
      bytes += packed.packed.size;
    } catch (err) {
      failed.push({ name, error: `This site’s own records could not be read (${err.message}).` });
    }
  }

  const manifest = {
    format: FORMAT, v: 1, sport: 'ffl', leagueId: id, season: yr, leagueName,
    startedAt: new Date(began).toISOString(), finishedAt: new Date(now()).toISOString(),
    files: [...parts.values()].map((p) => p.entry), failed, extrasFailed,
  };
  const list = await pack('manifest.json', JSON.stringify(manifest, null, 1));
  const blob = zipOf([list, ...[...parts.values()].map((p) => p.packed)], now());

  // The site's own records are read again every time; they cost nothing.
  for (const [name] of own) parts.delete(name);
  held = failed.length ? { key, at: reuse.size ? held.at : began, parts } : null;

  const d = new Date(began);
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
  return { ok: true, blob, manifest, name: `fantasy-season-${id}-${yr}-${stamp}${failed.length ? '-incomplete' : ''}.zip` };
}

// ------------------------------------------------------------------ the check

/** How long the season is and where it stands, off ESPN's settings answer. */
export function seasonShape(d) {
  const byPeriod = d.settings?.scheduleSettings?.matchupPeriods || {};
  const periodsOf = {};
  for (const [period, weeks] of Object.entries(byPeriod)) {
    for (const w of weeks || []) (periodsOf[w] ||= []).push(Number(period));
  }
  const lastWeek = Number(d.status?.finalScoringPeriod) || Math.max(0, ...Object.keys(periodsOf).map(Number));
  return {
    lastWeek, periodsOf,
    nowWeek: Number(d.scoringPeriodId) || Number(d.status?.latestScoringPeriod) || 1,
    teams: (d.teams || []).map((t) => ({
      id: t.id, name: t.name || [t.location, t.nickname].filter(Boolean).join(' ') || `Team ${t.id}`,
    })),
  };
}

const close = (a, b) => Math.abs(a - b) < 0.05;
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
const some = (list, n = 3) => list.slice(0, n).join('; ') + (list.length > n ? `; and ${list.length - n} more` : '');
const weeksText = (list) => `week${list.length === 1 ? '' : 's'} ${list.join(', ')}`;

/** What a team's starters scored that week, off each man's own stat line. */
function startersTotal(team, week) {
  let sum = 0;
  for (const e of team.roster?.entries || []) {
    if (RESTING.has(e.lineupSlotId)) continue;
    const line = (e.playerPoolEntry?.player?.stats || []).find(
      (s) => s.statSourceId === 0 && s.statSplitTypeId === 1 && s.scoringPeriodId === week);
    sum += Number(line?.appliedTotal) || 0;
  }
  return sum;
}

/**
 * Open a saved season and say whether it is whole.
 *
 * @param {Blob} blob
 * @returns {Promise<{ok:boolean, final:boolean, summary:string, lines:Array<{id:string, ok:boolean, text:string}>}>}
 *   `final` is true once ESPN has closed every week; before that a passing file
 *   is a safety copy
 */
export async function checkSeason(blob, { onProgress = () => {} } = {}) {
  const lines = [];
  const say = (id, ok, text) => lines.push({ id, ok, text });
  const done = (final = false, openWeeks = []) => {
    const ok = lines.every((l) => l.ok !== false);
    const summary = !ok
      ? 'Not complete. Press Save whole season again.'
      : final
        ? 'Complete. This is the whole season.'
        : `Safety copy complete. Save again after week ${openWeeks[openWeeks.length - 1]} is over.`;
    return { ok, final, summary, lines };
  };

  let zip;
  let manifest;
  try {
    zip = await openZip(blob);
    manifest = JSON.parse((await zip.text('manifest.json')).text);
    if (manifest.format !== FORMAT || !Array.isArray(manifest.files)) throw new Error('It is not a saved season.');
  } catch (err) {
    say('file', false, `The file could not be opened. ${err.message}`);
    return done();
  }

  // 1. EVERY PART OPENS, AND IS WHAT WAS SAVED. Only what the later checks need
  // is kept of each: the parts together are several hundred megabytes.
  const has = new Map(zip.names.map((n) => [n, null]));
  const bad = [];
  let count = 0;
  for (const f of manifest.files) {
    onProgress({ done: count++, total: manifest.files.length });
    try {
      const { text, bytes } = await zip.text(f.name);
      if (bytes.length !== f.bytes || (await sha256(bytes)) !== f.sha256) throw new Error('changed');
      has.set(f.name, factsFor(f.name, JSON.parse(text)));
    } catch {
      bad.push(f.name);
      has.delete(f.name);
    }
  }
  say('file', !bad.length, bad.length
    ? `File: ${plural(bad.length, 'part')} damaged or missing (${some(bad)}).`
    : `File: reopened, all ${plural(count, 'part')} match their checksums.`);

  const missed = manifest.failed || [];
  if (missed.length) {
    say('requests', false, `ESPN did not answer ${plural(missed.length, 'request')}: ` +
      `${some(missed.map((m) => m.name))}. ${missed[0].error}`);
  }

  const shape = has.get('league/settings.json');
  if (!shape || !isCount(shape.lastWeek) || !shape.teams.length) {
    say('weeks', false, 'League settings are missing, so nothing else can be checked.');
    return done();
  }
  const nameOf = new Map(shape.teams.map((t) => [t.id, t.name]));
  const weeks = Array.from({ length: shape.lastWeek }, (_, i) => i + 1);
  const games = has.get('league/schedule.json') || [];
  const inWeek = (g, w) => (shape.periodsOf[w] || []).includes(g.period);
  // OVER once ESPN has moved past it, or has decided every game in it (the last
  // week, before the calendar turns).
  const over = weeks.filter((w) => {
    const here = games.filter((g) => inWeek(g, w) && g.sides.length === 2);
    return w < shape.nowWeek || (here.length > 0 && here.every((g) => g.decided));
  });
  const open = weeks.filter((w) => !over.includes(w));

  // 2. EVERY WEEK, EVERY TEAM.
  const holes = [];
  for (const w of weeks) {
    const rosters = has.get(`${weekDir(w)}/rosters.json`);
    const gone = [];
    if (!rosters) gone.push('rosters');
    else {
      const empty = shape.teams.filter((t) => !(rosters.find((r) => r.id === t.id)?.men.length));
      if (empty.length) gone.push(`${empty.map((t) => t.name).join(', ')} without a roster`);
    }
    if (!has.get(`${weekDir(w)}/matchups.json`)) gone.push('box scores');
    if (!has.get(`${weekDir(w)}/transactions.json`)) gone.push('moves');
    if (gone.length) holes.push(`week ${w}: ${gone.join(', ')}`);
  }
  const waiting = open.length
    ? ` ${open.map((w) => `Week ${w} ${w === shape.nowWeek ? 'is not over yet' : 'is not played yet'}`).join('. ')}.`
    : '';
  say('weeks', !holes.length, holes.length
    ? `Weeks: missing ${some(holes)}.`
    : `Weeks: all ${weeks.length}, with ${plural(shape.teams.length, 'roster')} in each.${waiting}`);

  // 3. EVERY PLAYER, free agents too: pages without a gap, ended by a short one.
  const short = [];
  let most = 0;
  for (const w of weeks) {
    const ids = new Set();
    let ended = false;
    for (let p = 1; !ended; p++) {
      const page = has.get(`${weekDir(w)}/players-${p}.json`);
      if (!page) break;
      for (const id of page) ids.add(id);
      ended = page.length < PAGE;
    }
    if (!ended || !ids.size) short.push(w);
    most = Math.max(most, ids.size);
  }
  say('players', !short.length, short.length
    ? `Players: the list is not whole in ${weeksText(short)}.`
    : `Players: ${plural(most, 'player')} a week, free agents included.`);

  // 4. THE STARTERS ADD UP to what ESPN scored the team, commissioner's
  // adjustments aside.
  const off = [];
  let sides = 0;
  for (const g of games) {
    const its = weeks.filter((w) => inWeek(g, w));
    if (!its.length || !its.every((w) => over.includes(w))) continue;
    for (const s of g.sides) {
      const rows = its.map((w) => has.get(`${weekDir(w)}/rosters.json`)?.find((r) => r.id === s.teamId));
      if (rows.some((r) => !r)) continue;   // its week is already said to be missing
      sides++;
      const sum = rows.reduce((n, r) => n + r.total, 0);
      const want = s.total - s.adjustment;
      if (!close(sum, want)) off.push(`week ${its.join('–')} ${nameOf.get(s.teamId) || `team ${s.teamId}`}: ${sum.toFixed(1)}, ESPN says ${want.toFixed(1)}`);
    }
  }
  if (!sides && over.length) say('scores', false, 'Scores: none could be checked.');
  else {
    say('scores', !off.length, off.length
      ? `Scores: starters do not add up in ${off.length} of ${sides} (${some(off)}).`
      : `Scores: starters add up to ESPN’s score, ${sides} of ${sides}.`);
  }

  // 5. EVERY GAME THAT IS OVER HAS A RESULT.
  const due = games.filter((g) => g.sides.length === 2 && weeks.some((w) => inWeek(g, w) && over.includes(w)));
  const blank = due.filter((g) => !g.decided);
  const noGames = over.filter((w) => !games.some((g) => inWeek(g, w)));
  say('results', games.length > 0 && !blank.length && !noGames.length, !games.length
    ? 'Results: the schedule is missing.'
    : blank.length || noGames.length
      ? `Results: missing in ${weeksText([...new Set([...noGames, ...blank.flatMap((g) => weeks.filter((w) => inWeek(g, w)))])].sort((a, b) => a - b))}.`
      : `Results: ${due.length} of ${due.length} games.`);

  // 6. THE DRAFT: a whole number of rounds, a player on every pick.
  const picks = has.get('league/draft.json') || [];
  const rounds = picks.reduce((n, p) => Math.max(n, p.round), 0);
  const named = picks.filter((p) => p.playerId).length;
  const want = shape.teams.length * rounds;
  say('draft', want > 0 && named === want, !picks.length
    ? 'Draft: missing.'
    : named === want
      ? `Draft: ${plural(named, 'pick')} (${shape.teams.length} teams × ${rounds} rounds).`
      : `Draft: ${named} of ${want} picks.`);

  // 7. WHAT THE SITE ALONE HOLDS: how much there was is said, not judged. Weeks
  // he never opened were never recorded, and nothing here can bring them back.
  const site = has.get('site/archive.json');
  say('site', Boolean(site && has.get('site/storage.json')), site
    ? `This site: ${plural(site.readings, 'weekly reading')}, ${plural(site.copies, 'projection copy').replace('copys', 'copies')}, ` +
      `${plural(site.decisions, 'Decisions week')}, ${plural(site.trades, 'saved trade')}.`
    : 'This site: its own records are missing.');

  // 8. THE EXTRAS, said and never judged (`ok: null`): a league can have no chat,
  // and ESPN gives no count to hold these against.
  const early = has.get(`${weekDir(0)}/transactions.json`);
  const missedExtras = manifest.extrasFailed || [];
  const why = (re) => missedExtras.find((m) => re.test(m.name))?.error || '';
  say('early', early ? true : null, early
    ? `Before week 1: ${plural(early.moves, 'move')}.`
    : `Before week 1: not saved. ${why(/week-00/)}`);
  const talk = new Map();
  for (const [name, part] of has) if (/^chat\/board/.test(name) && part) for (const [id, at] of part) talk.set(id, at);
  const acts = new Map();
  for (const [name, part] of has) if (/^chat\/activity/.test(name) && part) for (const [id, at] of part) acts.set(id, at);
  const chatGap = why(/^chat\/board/);
  const actGap = why(/^chat\/activity/);
  say('chat', chatGap ? null : true, chatGap
    ? `Chat: ${talk.size ? `only ${plural(talk.size, 'message')} saved` : 'not saved'}. ${chatGap}`
    : `Chat: ${plural(talk.size, 'message')}${span([...talk.values()])}.`);
  say('activity', actGap ? null : true, actGap
    ? `Activity list: ${acts.size ? `only ${plural(acts.size, 'message')} saved` : 'not saved'}. ${actGap}`
    : `Activity list: ${plural(acts.size, 'message')}${span([...acts.values()])}.`);

  return done(!open.length, open);
}

/** ", Sep 2 to Dec 30": the first and last day some messages were written. */
function span(times) {
  const known = times.filter((t) => t > 0).sort((a, b) => a - b);
  if (!known.length) return '';
  const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `, ${day(known[0])} to ${day(known[known.length - 1])}`;
}

/** Every message in some topics: `[id, when]`. A topic with none in it counts as one itself. */
const messagesOf = (topics) => (Array.isArray(topics) ? topics : []).flatMap((t) => {
  const rows = Array.isArray(t.messages) && t.messages.length ? t.messages : [t];
  return rows.map((m) => [m.id ?? `${t.id}-${m.date}`, Number(m.date) || 0]);
});

/** The little the checks need of one part, so the part itself can be let go. */
function factsFor(name, d) {
  if (name === 'league/settings.json') return seasonShape(d);
  if (name === 'league/draft.json') {
    return (d.draftDetail?.picks || []).map((p) => ({ round: Number(p.roundId) || 0, playerId: p.playerId > 0 || p.playerId < -1 ? p.playerId : 0 }));
  }
  if (name === 'league/schedule.json') {
    return (d.schedule || []).map((g) => ({
      period: g.matchupPeriodId,
      decided: Boolean(g.winner) && g.winner !== 'UNDECIDED',
      sides: [g.home, g.away].filter((s) => s && s.teamId != null)
        .map((s) => ({ teamId: s.teamId, total: Number(s.totalPoints) || 0, adjustment: Number(s.adjustment) || 0 })),
    }));
  }
  const week = Number((/^weeks\/week-(\d+)\//.exec(name) || [])[1]);
  if (/\/rosters\.json$/.test(name)) {
    // ESPN's answer names the week it is for: another week's roster is not this one's.
    if (Number.isInteger(d.scoringPeriodId) && d.scoringPeriodId !== week) return null;
    return (d.teams || []).map((t) => ({
      id: t.id, men: (t.roster?.entries || []).map((e) => e.playerId), total: startersTotal(t, week),
    }));
  }
  if (/\/matchups\.json$/.test(name)) return Array.isArray(d.schedule) ? { games: d.schedule.length } : null;
  // `transactions` is simply absent in a week with none, so the answer itself is the fact.
  if (/\/transactions\.json$/.test(name)) return { moves: (d.transactions || []).length };
  if (/\/players-\d+\.json$/.test(name)) return Array.isArray(d.players) ? d.players.map((p) => p.id) : null;
  if (/^chat\/board/.test(name)) return Object.values(d.topicsByType || {}).flatMap(messagesOf);
  if (/^chat\/activity/.test(name)) return messagesOf(d.topics);
  if (name === 'site/archive.json') {
    const n = (v) => (Array.isArray(v) ? v.length : 0);
    return { readings: n(d.snapshots), copies: n(d.projhist) + n(d.projhistPart), decisions: n(d.decisions), trades: n(d.prefs?.['trade.custom']) };
  }
  return true;
}
