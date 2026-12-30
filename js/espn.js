// ESPN Fantasy Football API connection layer.
//
// This module ONLY fetches and decodes data. It makes no decisions about
// draft strategy, rankings, or scoring — that belongs elsewhere.
//
// Requests go straight from the browser to ESPN. That works because ESPN
// reflects our Origin and sets Access-Control-Allow-Credentials: true, so
// `credentials: 'include'` carries your existing espn.com login cookies.
// Public leagues need no login at all.

import * as bridge from './bridge.js';
import '../extension/lineup-core.js';
import '../extension/injury-core.js';

const HOST = 'https://lm-api-reads.fantasy.espn.com';

// ---------------------------------------------------------------- ID decoding
// These maps are facts about ESPN's schema, not opinions.

// The position and slot tables live in extension/lineup-core.js (2026-11-30),
// the one file the extension's worker and the site both load, so the lineup
// solver reads the same table wherever it runs.
export const POSITIONS = globalThis.FFLineupCore.POSITIONS;

export const SLOT_LABELS = globalThis.FFLineupCore.SLOT_LABELS;

// Which positions may legally occupy each lineup slot.
export const SLOT_ELIGIBILITY = globalThis.FFLineupCore.SLOT_ELIGIBILITY;

export const PRO_TEAMS = {
  0: 'FA', 1: 'ATL', 2: 'BUF', 3: 'CHI', 4: 'CIN', 5: 'CLE', 6: 'DAL', 7: 'DEN',
  8: 'DET', 9: 'GB', 10: 'TEN', 11: 'IND', 12: 'KC', 13: 'LV', 14: 'LAR',
  15: 'MIA', 16: 'MIN', 17: 'NE', 18: 'NO', 19: 'NYG', 20: 'NYJ', 21: 'PHI',
  22: 'ARI', 23: 'PIT', 24: 'LAC', 25: 'SF', 26: 'SEA', 27: 'TB', 28: 'WSH',
  29: 'CAR', 30: 'JAX', 33: 'BAL', 34: 'HOU',
};

// ------------------------------------------------------------------- settings

let config = { leagueId: '', season: 2026 };

export function configure({ leagueId, season }) {
  if (leagueId !== undefined) config.leagueId = String(leagueId).trim();
  if (season !== undefined) config.season = Number(season);
  return { ...config };
}

export function getConfig() {
  return { ...config };
}

/** Raised when ESPN says we aren't allowed to see this league. */
export class AuthError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'AuthError';
  }
}

// ------------------------------------------------------------------ transport

async function request(path, { filter } = {}) {
  const headers = { Accept: 'application/json' };
  if (filter) headers['x-fantasy-filter'] = JSON.stringify(filter);

  let res;
  try {
    res = await fetch(HOST + path, { headers, credentials: 'include' });
  } catch (err) {
    // A network-level failure here is usually the browser blocking the
    // cross-site cookie, not ESPN being down.
    throw new Error(
      'Could not reach ESPN. If this is a private league, your browser may be ' +
      'blocking cross-site cookies for espn.com. Details: ' + err.message
    );
  }

  if (res.status === 401 || res.status === 403) {
    // This is the expected answer for a private league, and being logged in to
    // espn.com is usually NOT enough to fix it. The page is served from a
    // different site than ESPN, so sending your ESPN cookies is a third-party
    // cookie — which Safari and Firefox block outright and Chrome increasingly
    // does too. A browser page also cannot set the Cookie header itself, so
    // the espn_s2/SWID trick that server-side tools use is not available here.
    //
    // The reliable fix is on ESPN's side: a league marked viewable to the
    // public needs no cookies at all.
    throw new AuthError(
      `ESPN will not show league ${config.leagueId} to this site. The fix is one ` +
      'setting: on espn.com open your league, then LM Tools → League Settings ' +
      '→ Basic Settings, and set "Make League Viewable to Public" to Yes. ' +
      'That makes the league readable without any login, which is what a site ' +
      'like this one needs. It is read-only visibility — nobody can join, ' +
      'edit or transact. Being logged in to espn.com does not help on its own, ' +
      'because your browser will not send ESPN cookies to a different site.'
    );
  }
  if (res.status === 404) {
    throw new Error(`League ${config.leagueId} not found for season ${config.season}.`);
  }
  if (!res.ok) {
    throw new Error(`ESPN returned HTTP ${res.status}.`);
  }
  return res.json();
}

function leaguePath(views = []) {
  if (!config.leagueId) throw new Error('No league ID configured.');
  const qs = views.length ? '?' + views.map((v) => `view=${v}`).join('&') : '';
  return `/apis/v3/games/ffl/seasons/${config.season}/segments/0/leagues/${config.leagueId}${qs}`;
}

/**
 * How long a finished league read is shared with later identical reads.
 *
 * Several parts of one page ask ESPN the same question within seconds — the
 * stats page reads the matchups for its table and again for schedule luck, and
 * the background cloud sync re-reads every week's rosters a page has just
 * fetched. Sixty seconds covers those without letting anything go meaningfully
 * stale; the wire, the shape that decays fastest, is fine at a minute.
 */
const SHARE_MS = 60 * 1000;

/** key -> { promise, settledAt } — in flight when settledAt is null. */
const shared = new Map();

/** Views whose whole point is to change between two reads a few seconds apart. */
const UNSHARED_VIEWS = new Set(['mDraftDetail', 'mTransactions2']);

/**
 * One league read, through the bridge extension when it is installed and by
 * direct fetch when it is not.
 *
 * Routing here rather than at each call site means every page that already
 * uses this module gets private-league access for free the moment the
 * extension appears, with no changes of their own.
 *
 * IDENTICAL READS SHARE ONE PROMISE — same league, season, route, views, week
 * and filter — while one is in flight and for SHARE_MS after it lands. A
 * FAILURE IS NEVER SHARED: the entry is dropped the moment the read rejects,
 * so a retry really does ask again. Callers must treat the payload as
 * read-only, which every decoder in this file and in season.js already does.
 */
async function leagueRead(views, opts = {}) {
  if (!config.leagueId) throw new Error('No league ID configured.');

  // Wait for the extension's hello before choosing a route — see
  // `bridge.settled`. Asking too early sent a private league's first read
  // straight to ESPN, which refused it.
  await bridge.settled();

  // Reads that exist to be POLLED are never shared: the draft page asks for
  // the draft every four seconds, and a minute-old answer would freeze it.
  if (views.some((v) => UNSHARED_VIEWS.has(v))) return leagueReadNow(views, opts);

  const key = JSON.stringify([
    config.leagueId, config.season, bridge.isAvailable() ? 'bridge' : 'direct',
    views, opts.scoringPeriodId ?? null, opts.filter ?? null,
  ]);
  const now = Date.now();
  for (const [k, e] of shared) {
    if (e.settledAt !== null && now - e.settledAt > SHARE_MS) shared.delete(k);
  }
  const hit = shared.get(key);
  if (hit) return hit.promise;

  const entry = { promise: null, settledAt: null };
  entry.promise = leagueReadNow(views, opts).then(
    (data) => { entry.settledAt = Date.now(); return data; },
    (err) => { if (shared.get(key) === entry) shared.delete(key); throw err; }
  );
  shared.set(key, entry);
  return entry.promise;
}

/** Forget every shared read. For tests, and for anything that must re-ask. */
export function clearReadCache() {
  shared.clear();
}

async function leagueReadNow(views, { filter, scoringPeriodId } = {}) {
  if (bridge.isAvailable()) {
    const res = await bridge.league({
      leagueId: config.leagueId,
      season: config.season,
      views,
      scoringPeriodId,
      filter,
    });
    if (res.ok) return res.data;
    if (res.status === 401 || res.status === 403) throw new AuthError(res.error);
    throw new Error(res.error || 'The bridge extension could not read the league.');
  }

  let path = leaguePath(views);
  if (scoringPeriodId) path += `&scoringPeriodId=${scoringPeriodId}`;
  return request(path, { filter });
}

// --------------------------------------------------------------------- reads

/** Raw league payload. Pass whichever views you need. */
export function fetchLeague(views = ['mSettings', 'mTeam']) {
  return leagueRead(views);
}

/** Draft picks and draft status. This is what you'd poll during a live draft. */
export function fetchDraft() {
  return leagueRead(['mDraftDetail']);
}

/** Every team's current roster. */
export function fetchRosters(scoringPeriodId) {
  return leagueRead(['mRoster', 'mTeam'], { scoringPeriodId });
}

/**
 * Matchups and scores for the season.
 *
 * `mSettings` rides along because nothing else on this read carries
 * `settings`: without it (checked against league 1241838, 2026-09-16) the
 * league's name decoded as "League" and every playoff setting — field size,
 * regular-season length — as null, so the pages fell back to guesses. It adds
 * about 8 KB to a 276 KB answer.
 */
export function fetchMatchups() {
  return leagueRead(['mMatchupScore', 'mTeam', 'mSettings']);
}

/**
 * Adds, drops, trades, waiver claims — raw. Decode with `parseTransactions`.
 *
 * ONE WEEK PER READ: `week` is the scoringPeriodId and ESPN answers with that
 * week's transactions only (measured on public league 1241838, 2026-10-05:
 * week 1 = 207 of which 170 are the draft, week 2 = 41, week 3 = 52). Without a
 * week ESPN sends the current one, which is what the debug page's probe asks.
 */
export function fetchTransactions(week) {
  const wk = Number(week);
  return leagueRead(['mTransactions2'], Number.isInteger(wk) && wk > 0 ? { scoringPeriodId: wk } : {});
}

/**
 * What is waiting on ESPN — trade offers and waiver claims — raw. Decode the
 * trade offers with js/pending.js `pendingTrades`.
 *
 * ONLY A LOGGED-IN OWNER IS TOLD: through the bridge the answer carries
 * `pendingTransactions`; read without a login (measured on public league
 * 1241838, 2026-10-11) the view is accepted and the key is simply absent. The
 * view is on the extension's allow-list (extension/background.js).
 */
export function fetchPendingTransactions() {
  return leagueRead(['mPendingTransactions']);
}

// ------------------------------------------------- what the managers DID
//
// For the Decisions review (docs/decisions-review-plan.md). Every shape below
// was read off public league 1241838 on 2026-10-05 EXCEPT the trade, which that
// league has never made — see `parseTransactions`.

/** How many player ids one `fetchPlayersWeek` request carries. */
const PLAYER_IDS_PER_READ = 100;

/**
 * ANY players' week, rostered or not, by id — raw `players[]` entries. Decode
 * each with `parsePlayerWeek`.
 *
 * `kona_player_info` with `scoringPeriodId` and a `filterIds` filter returns
 * that week's actual AND projection for exactly the ids asked (measured
 * 2026-10-05: Drew Lock, unowned, week 2 — actual 21.4, projected 15.71; 63 ids
 * in one request came back as 63 entries, about 12 KB each). Two things it does
 * NOT take, both measured: a `limit` ("Limit request must be accompanied by a
 * sort", HTTP 400), and other weeks — one request prices one week, like
 * everything else here. So the ids go a hundred to a request.
 *
 * @param {Array<number>} ids ESPN player ids (a D/ST's is negative)
 * @param {number} week the scoringPeriodId
 * @returns {Promise<Array>} entries in no promised order; an id ESPN does not
 *   know is simply absent
 */
export async function fetchPlayersWeek(ids, week) {
  const want = [...new Set((ids || []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < want.length; i += PLAYER_IDS_PER_READ) {
    const filter = { players: { filterIds: { value: want.slice(i, i + PLAYER_IDS_PER_READ) } } };
    const data = await leagueRead(['kona_player_info'], { filter, scoringPeriodId: Number(week) });
    out.push(...(data?.players || []));
  }
  return out;
}

/**
 * SEVERAL WEEKS of the players asked, in one request per hundred: the same raw
 * entries as `fetchPlayersWeek`, with every week's projected and scored line.
 * Measured on 1241838, 2026-12-01: `filterStatsForCurrentSeasonScoringPeriodId`
 * is the filter that carries them (TopScoringPeriodIds and additionalValue do
 * not); 100 men's 17 weeks, 527 KB compressed, every line equal to the weekly
 * read's. The Ranks filters keep most of the unused expert rankings out.
 */
export async function fetchPlayersWeeks(ids, weeks) {
  const want = [...new Set((ids || []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  const { season } = config;
  const out = [];
  for (let i = 0; i < want.length; i += PLAYER_IDS_PER_READ) {
    const filter = { players: {
      filterIds: { value: want.slice(i, i + PLAYER_IDS_PER_READ) },
      filterStatsForCurrentSeasonScoringPeriodId: { value: weeks },
      filterStatsForSourceIds: { value: [0, 1] }, filterStatsForSplitTypeIds: { value: [1] },
      filterRanksForScoringPeriodIds: { value: [18] }, filterRanksForRankTypes: { value: ['PPR'] }, filterRanksForSlotIds: { value: [23] },
    } };
    const data = await leagueRead(['kona_player_info'], { filter });
    for (const e of data?.players || []) {
      out.push({ ...e, player: { ...e.player, stats: ((e.player && e.player.stats) || []).filter((s) => Number(s.seasonId) === Number(season)) } });
    }
  }
  return out;
}

/**
 * ESPN's own preseason draft rank for the players asked: `{ playerId: rank }`.
 *
 * `draftRanksByRankType` rides on every `kona_player_info` entry (measured
 * 2026-10-08, league 1241838, week 5: Gibbs PPR 1, Robinson 2, a D/ST 520 — the
 * ranks ESPN set before the season, not a running one). The PPR list, as the
 * draft room's pool reads it, else the standard one; a man with neither, or
 * with ESPN's 0 for "unranked", is left out.
 */
export async function fetchDraftRanks(ids) {
  const want = [...new Set((ids || []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  const out = {};
  for (let i = 0; i < want.length; i += PLAYER_IDS_PER_READ) {
    const filter = { players: { filterIds: { value: want.slice(i, i + PLAYER_IDS_PER_READ) } } };
    const data = await leagueRead(['kona_player_info'], { filter });
    for (const e of data?.players || []) {
      const by = e?.player?.draftRanksByRankType || {};
      const rank = Number(by.PPR?.rank) || Number(by.STANDARD?.rank) || 0;
      const id = e?.player?.id ?? e?.id;
      if (rank > 0 && id !== undefined && id !== null) out[id] = rank;
    }
  }
  return out;
}

/**
 * THE WEEK'S BEST SCORERS ACROSS THE NFL, rostered or not — raw `players[]`
 * entries, best first. Decode each with `parsePlayerWeek`. For the week recap.
 *
 * `sortAppliedStatTotalForScoringPeriodId` with `scoringPeriodId` sorts by what
 * each man scored THAT week (measured on public league 1241838, 2026-10-19,
 * week 6: 300 entries strictly descending, 27.3 down to 0.0, each carrying the
 * week's actual and projection; the top 200 held 29 QB, 40 RB, 59 WR, 31 TE,
 * 23 K, 18 D/ST). About 15 KB an entry, so the page keeps a compact copy.
 */
export async function fetchWeekLeaders(week, limit = 200) {
  const filter = {
    players: {
      limit,
      sortAppliedStatTotalForScoringPeriodId: { sortAsc: false, sortPriority: 1, value: Number(week) },
    },
  };
  const data = await leagueRead(['kona_player_info'], { filter, scoringPeriodId: Number(week) });
  return data?.players || [];
}

/**
 * THE WEEK'S BEST PROJECTIONS ACROSS THE NFL, rostered or not — raw `players[]`
 * entries, best first. Decode with `parsePlayerWeek`. For the Decisions review's
 * free agents: sorted on ESPN's own PRE-GAME line of that week (stat set
 * `11<season><week>`), so nothing in the choice has seen a score. No status
 * filter: that would be today's ownership, not that week's. Measured on 1241838,
 * 2026-12-01, weeks past: strictly by projection.
 *
 * WHAT IT WEIGHS. Plain, 250 men are 6.0 MB (990 KB compressed), nearly all of
 * it articles, rankings and other weeks' stats. ESPN's draft-room view carries
 * the same men and lines in 0.41 MB (84 KB), without names (`players_wl` has
 * them) or the period on a stat line, put back here. The extension lets only
 * the views it lists through, so there it is the plain view with the stats and
 * rankings filtered: 1.9 MB (510 KB). All three gave the same free agents, 12
 * a position, in each of 1241838's 12 weeks.
 */
export async function fetchWeekProjected(week, limit = 250) {
  const filter = {
    players: {
      limit,
      sortAppliedStatTotal: { sortAsc: false, sortPriority: 1, value: `11${config.season}${Number(week)}` },
      filterStatsForSourceIds: { value: [0, 1] },
      filterStatsForSplitTypeIds: { value: [1] },
      filterRanksForScoringPeriodIds: { value: [99] }, // no such week: no rankings
    },
  };
  await bridge.settled();
  const views = bridge.isAvailable() ? ['kona_player_info'] : ['kona_player_info_edit_draft_strategy', 'players_wl'];
  // Not shared: megabytes the caller keeps a few KB of, once a week.
  const data = await leagueReadNow(views, { filter, scoringPeriodId: Number(week) });
  const list = data?.players || [];
  for (const e of list) for (const s of e?.player?.stats || []) if (s.scoringPeriodId === undefined) s.scoringPeriodId = Number(week);
  return list;
}

/**
 * ESPN'S OWN WORD ON AN INJURY, for the players asked — raw `players[]` entries.
 * Decode each with `parseInjuryDetails`.
 *
 * `player.injuryDetails` = `{ expectedReturnDate: [y, m, d], outForSeason,
 * type }` rides ONLY on `kona_playercard` (measured on public league 1241838,
 * 2026-10-14: the 15 rostered men listed out/IR came back as 15 entries in one
 * request, each with the field; `mRoster` and `kona_player_info` carry none of
 * it). Same `filterIds` filter as `fetchPlayersWeek`, a hundred ids a request.
 * About 12 KB an entry, so callers ask only for the men who are out.
 *
 * @param {Array<number>} ids ESPN player ids
 * @returns {Promise<Array>}
 */
export async function fetchInjuryDetails(ids) {
  const want = [...new Set((ids || []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < want.length; i += PLAYER_IDS_PER_READ) {
    const filter = { players: { filterIds: { value: want.slice(i, i + PLAYER_IDS_PER_READ) } } };
    const data = await leagueRead(['kona_playercard'], { filter });
    out.push(...(data?.players || []));
  }
  return out;
}

/**
 * One `fetchInjuryDetails` entry: `{ playerId, outForSeason, returnDate, type }`,
 * or null when ESPN said nothing usable about him (no `injuryDetails`, or no
 * true/false `outForSeason` on it) — null is "not known", never "not out".
 * `returnDate` is ESPN's expected return as 'YYYY-MM-DD', or null.
 */
// The code is extension/injury-core.js: the extension's worker asks the same question.
export const parseInjuryDetails = globalThis.FFInjuryCore.parseInjuryDetails;

/**
 * One `fetchPlayersWeek` entry, cut to what a week of his is: who he is, what
 * he was projected and what he scored.
 *
 * `projected` is ESPN's number AS SENT — the caller applies the bye rule
 * (`byeAdjustedProjection`) with `proTeamId`, so a stored copy never freezes a
 * projection decoded while the byes could not be read. `proTeamId` is the team
 * he PLAYED FOR that week when his score line names one (it does: Lock's week-2
 * line says 26), else his team now — a man traded between NFL teams since kicked
 * off with his old one.
 */
export function parsePlayerWeek(entry, week) {
  const p = entry?.player || {};
  const line = (source) => (p.stats || []).find(
    (s) => s.statSourceId === source && s.statSplitTypeId === 1 && s.scoringPeriodId === Number(week)
  );
  const proj = line(1);
  const act = line(0);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    playerId: p.id ?? entry?.id ?? null,
    name: p.fullName || '',
    position: POSITIONS[p.defaultPositionId] || 'UNK',
    proTeamId: act && act.proTeamId > 0 ? act.proTeamId : (p.proTeamId ?? null),
    projected: num(proj?.appliedTotal),
    actual: num(act?.appliedTotal),
    ...playedField(act),
    ...gameTeamField(act),
  };
}

/**
 * Whether he PLAYED that week, off his own actual stat line: ESPN sends an empty
 * stats map for a man who did not (measured on 1241838, 2026-11-30: every line
 * is either `{}` and 0, or has games played, stat 210, on it — kickers and
 * D/ST too). Null with no line or no map: "not known", never "no".
 */
export function playedOf(line) {
  if (!line || line.statSourceId !== 0 || !line.stats || typeof line.stats !== 'object') return null;
  return Object.keys(line.stats).length > 0;
}

/** `played`, only when the line says; a week kept before it was read lacks it. */
function playedField(line) {
  const played = playedOf(line);
  return played === null ? {} : { played };
}

/**
 * The NFL team a stat line was made FOR. `proTeamId` is today's, and a man who
 * changed teams keeps it on every old week. Measured on 1241838, 2026-12-01: all
 * 1,866 finished roster lines name one, played or not; a bye has no line. Absent
 * when the line doesn't say: "not known".
 */
export function gameTeamField(line) {
  return line && line.statSourceId === 0 && line.proTeamId > 0 ? { gameTeam: line.proTeamId } : {};
}

/**
 * TOUCHDOWNS A MAN SCORED OR THREW that week, off his own stat line (the one
 * ESPN's score comes from), and the points they were worth here. Passing 4,
 * rushing 25, receiving 43, fumble recovered 63, blocked kick 93, returns
 * 101-104; 94 and 105 are ESPN's subtotals and are not added
 * (docs/dot-graphs-plan.md). Null with no line: "not known", never 0.
 *
 * The weekly roster's line says what each stat was worth (`appliedStats`); the
 * kona_player_info line does not, so there `rules` (the league's scoring items
 * and the man's defaultPositionId) price the counts. With neither, `tdPts` is
 * left out unless there were none to price.
 */
const TD_STATS = [4, 25, 43, 63, 93, 101, 102, 103, 104];
export function touchdownsOf(line, rules = null) {
  if (!line || line.statSourceId !== 0 || !line.stats || typeof line.stats !== 'object') return null;
  const items = rules && Array.isArray(rules.items) && rules.items.length ? rules.items : null;
  let td = 0, tdPts = 0;
  for (const id of TD_STATS) {
    const n = Number(line.stats[id]) || 0;
    td += n;
    if (line.appliedStats) tdPts += Number(line.appliedStats[id]) || 0;
    else if (n && items) {
      const item = items.find((i) => i.statId === id);
      const own = item && item.pointsOverrides && item.pointsOverrides[rules.pos];
      tdPts += n * (Number(own ?? (item && item.points)) || 0);
    }
  }
  return line.appliedStats || items || !td ? { td, tdPts } : { td };
}

/**
 * These men's actual stat lines for EVERY week of the season, one read per
 * hundred men (measured on 1241838, 2026-11-30). Raw `players[]` entries.
 */
export async function fetchPlayersLines(ids) {
  const want = [...new Set((ids || []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < want.length; i += 100) {
    const filter = { players: {
      filterIds: { value: want.slice(i, i + 100) },
      filterStatsForTopScoringPeriodIds: { value: 18, additionalValue: [`00${config.season}`] },
    } };
    const data = await leagueRead(['kona_player_info'], { filter });
    out.push(...(data?.players || []));
  }
  return out;
}

/** When a transaction took effect: the waiver run that processed it, else when it was made. */
function transactionAt(t) {
  for (const v of [t.processDate, t.proposedDate]) {
    const ms = Number(v);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return 0;
}

/**
 * One trade as a key: the two teams and who went which way. The same key from
 * two records is the same trade — see `dropRepeatTrades`.
 */
export function tradeKey(move) {
  const t = move && move.trade;
  if (!t) return '';
  const a = { id: move.teamId, gives: [...(t.gives || [])].sort((x, y) => x - y) };
  const b = { id: t.withTeamId, gives: [...(t.gets || [])].sort((x, y) => x - y) };
  const [lo, hi] = a.id <= b.id ? [a, b] : [b, a];
  return `${lo.id}>${hi.id}:${lo.gives.join(',')}|${hi.gives.join(',')}`;
}

/**
 * The same trade listed twice is listed once.
 *
 * It can arrive twice by three roads: ESPN records the ACCEPT and, after the
 * league's review, the UPHOLD; the two can sit in two different weeks' reads;
 * and js/season.js also finds trades from the rosters themselves. Two records
 * with the same key no more than a week apart are one trade, and the LATER one
 * is kept — that is when the players actually moved. (A week apart, not "ever":
 * a swap made, undone and made again is three trades.)
 *
 * @param {Array} moves in time order
 * @returns {Array} the same moves, repeats removed, order kept
 */
export function dropRepeatTrades(moves) {
  const out = [];
  const last = new Map(); // key -> index in `out`
  for (const m of moves || []) {
    if (!m || m.kind !== 'trade') { out.push(m); continue; }
    const key = tradeKey(m);
    const at = last.get(key);
    if (at !== undefined && Math.abs(Number(m.week) - Number(out[at].week)) <= 1) {
      // ESPN's own record beats one worked out from the rosters.
      if (m.inferred && !out[at].inferred) continue;
      out[at] = null;
    }
    last.set(key, out.length);
    out.push(m);
  }
  return out.filter(Boolean);
}

/**
 * ESPN's transactions for one week -> the moves the managers made, in time
 * order: `{ id, kind, week, at, teamId, adds, drops, trade }`.
 *
 * WHAT COUNTS (all measured on league 1241838, weeks 1–4, 2026-10-05):
 *
 *   only `status: 'EXECUTED'`. A waiver claim that lost is the same record with
 *   a `FAILED_*` status, and one withdrawn is `CANCELED`.
 *
 *   an ADD or a DROP item, on a `FREEAGENT`, `WAIVER` or `ROSTER` transaction.
 *   A manager who drops a man WITHOUT adding one does it from his roster page,
 *   and ESPN files that as `ROSTER` with one `DROP` item — the same type as the
 *   two dozen lineup changes a week, whose items are `LINEUP` and are not moves.
 *
 *   ONE TRANSACTION IS ONE MOVE, with every ADD and every DROP on it together
 *   (Tim: "if a user added and dropped a player in a single action, then the
 *   hypothetical counts both"): `adddrop` when it has both, else `add` / `drop`.
 *
 *   never the draft (`DRAFT`, see `parseDraftRosters`), nor `FUTURE_ROSTER`.
 *
 * `at` is `processDate` — the waiver run — else `proposedDate`, in epoch ms; a
 * free-agent add has only the second. `week` is the transaction's own
 * `scoringPeriodId`.
 *
 * A TRADE IS ASSUMED, NOT MEASURED: the test league has never made one. The
 * shape coded here is the commonly documented one — a `TRADE_ACCEPT` and, once
 * the league's review has passed, a `TRADE_UPHOLD`, each carrying `TRADE` items
 * with `fromTeamId` / `toTeamId` — read defensively: any item of an executed
 * `TRADE_*` record that moves a man between two real teams is a trade item,
 * whatever its own type says; a `TRADE_VETO` cancels the trade it names (by
 * `relatedTransactionId` or by the same men); ACCEPT and UPHOLD of one trade are
 * one move (`dropRepeatTrades`). js/season.js also finds trades from the rosters
 * (`inferTrades`), so a trade ESPN records some other way is still listed.
 *
 * @param {Object} raw a `fetchTransactions(week)` payload
 * @returns {Array} moves, oldest first
 */
export function parseTransactions(raw) {
  const list = Array.isArray(raw?.transactions) ? raw.transactions : [];
  const asked = Number(raw?.scoringPeriodId);
  const weekOf = (t) => {
    const w = Number(t.scoringPeriodId);
    return Number.isInteger(w) && w > 0 ? w : (Number.isInteger(asked) && asked > 0 ? asked : null);
  };
  const real = (id) => Number.isFinite(Number(id)) && Number(id) > 0;

  // What a veto names, three ways, because nobody has seen one.
  const vetoed = new Set();
  const menOf = (t) => (t.items || [])
    .filter((i) => real(i.fromTeamId) && real(i.toTeamId))
    .map((i) => `${i.playerId}:${i.fromTeamId}>${i.toTeamId}`).sort().join(',');
  for (const t of list) {
    if (!t || t.status !== 'EXECUTED' || !/^TRADE_(VETO|DECLINE|CANCEL)/.test(String(t.type))) continue;
    for (const k of [t.relatedTransactionId, menOf(t)]) if (k) vetoed.add(k);
  }

  const moves = [];
  list.forEach((t, order) => {
    if (!t || t.status !== 'EXECUTED') return;
    const type = String(t.type);
    const items = Array.isArray(t.items) ? t.items : [];
    const base = { week: weekOf(t), at: transactionAt(t), order };

    if (type === 'TRADE_ACCEPT' || type === 'TRADE_UPHOLD') {
      if ([t.id, t.relatedTransactionId, menOf(t)].some((k) => k && vetoed.has(k))) return;
      // One move per pair of teams; ESPN allows only two, but nothing here
      // depends on that.
      const pairs = new Map();
      for (const i of items) {
        if (!real(i.fromTeamId) || !real(i.toTeamId) || i.fromTeamId === i.toTeamId) continue;
        const key = [i.fromTeamId, i.toTeamId].sort((a, b) => a - b).join('-');
        if (!pairs.has(key)) pairs.set(key, []);
        pairs.get(key).push(i);
      }
      let n = 0;
      for (const sent of pairs.values()) {
        const teams = [...new Set(sent.flatMap((i) => [i.fromTeamId, i.toTeamId]))].sort((a, b) => a - b);
        const teamId = teams.includes(t.teamId) ? t.teamId : teams[0];
        const withTeamId = teams.find((id) => id !== teamId);
        moves.push({
          ...base,
          id: n++ ? `${t.id}#${n}` : String(t.id),
          kind: 'trade',
          teamId,
          // A man cut to make room rides on the same record.
          adds: [],
          drops: items.filter((i) => i.type === 'DROP' && i.fromTeamId === teamId).map((i) => i.playerId),
          trade: {
            withTeamId,
            gives: sent.filter((i) => i.fromTeamId === teamId).map((i) => i.playerId),
            gets: sent.filter((i) => i.toTeamId === teamId).map((i) => i.playerId),
          },
        });
        // The partner's own cut, as the plain drop it is.
        const his = items.filter((i) => i.type === 'DROP' && i.fromTeamId === withTeamId).map((i) => i.playerId);
        if (his.length) {
          moves.push({
            ...base, id: `${t.id}#drop${withTeamId}`, kind: 'drop', teamId: withTeamId,
            adds: [], drops: his, trade: null,
          });
        }
      }
      return;
    }

    if (type !== 'FREEAGENT' && type !== 'WAIVER' && type !== 'ROSTER') return;
    const adds = items.filter((i) => i.type === 'ADD').map((i) => i.playerId);
    const drops = items.filter((i) => i.type === 'DROP').map((i) => i.playerId);
    if (!adds.length && !drops.length) return;
    moves.push({
      ...base,
      id: String(t.id),
      kind: adds.length && drops.length ? 'adddrop' : adds.length ? 'add' : 'drop',
      teamId: t.teamId,
      adds,
      drops,
      trade: null,
    });
  });

  moves.sort((a, b) => a.at - b.at || a.order - b.order);
  return dropRepeatTrades(moves.map(({ order, ...m }) => m));
}

/**
 * Who drafted whom, `{ [teamId]: [playerId] }`, off the same payload — the
 * week-1 read is the one that carries the `DRAFT` records. It is the rosters as
 * they stood before anybody made a move, which is what `inferTrades` in
 * js/season.js sets week 1's rosters against. `{}` on any other week.
 */
export function parseDraftRosters(raw) {
  const out = {};
  for (const t of raw?.transactions || []) {
    if (!t || t.type !== 'DRAFT' || t.status !== 'EXECUTED') continue;
    for (const i of t.items || []) {
      if (i.type !== 'DRAFT' || !(Number(i.toTeamId) > 0)) continue;
      (out[i.toTeamId] = out[i.toTeamId] || []).push(i.playerId);
    }
  }
  return out;
}

/**
 * The player pool. Projections come back scored under THIS league's rules
 * because we query through the league path rather than ESPN's defaults.
 *
 * @param {number} limit how many players to pull, ordered by draft rank
 */
export async function fetchPlayers(limit = 500) {
  const s = config.season;
  const filter = {
    players: {
      limit,
      // Ask for: this season's projection, this season's actuals,
      // and last season's actuals.
      filterStatsForTopScoringPeriodIds: {
        value: 2,
        additionalValue: [`00${s}`, `10${s}`, `00${s - 1}`],
      },
      sortDraftRanks: { sortPriority: 1, sortAsc: true, value: 'PPR' },
    },
  };
  const data = await leagueRead(['kona_player_info'], { filter });
  return (data.players || []).map((e) => normalizePlayer(e, s));
}

/**
 * Everyone who is not on a roster, with their projection for ONE week.
 *
 * Two traps here, both established by testing against a real league rather
 * than reasoned about:
 *
 * 1. The week comes from `scoringPeriodId` on the URL, and it only works when
 *    `filterStatsForTopScoringPeriodIds` is ABSENT. Sending both — which is
 *    what `fetchPlayers` does for the season totals it wants — silently
 *    suppresses the weekly stat line entirely and you get no projection at all.
 * 2. There is no bulk form. Asking for thirteen weekly stat-set ids in
 *    `additionalValue` returns only the current week. A season of weeks costs a
 *    request per week, exactly like rosters do.
 *
 * @param {number} scoringPeriodId the week to price
 * @param {number} [limit] how many players, ordered by how widely owned
 * @returns {Promise<Array>} raw player entries; decode with parseFreeAgent
 */
export async function fetchFreeAgents(scoringPeriodId, limit = 150, topProjected = TOP_PROJECTED) {
  const filter = {
    players: {
      filterStatus: { value: ['FREEAGENT', 'WAIVERS'] },
      limit,
      // Most-owned first: that is the order in which a waiver wire is worth
      // reading, and it is what ESPN's own list does.
      sortPercOwned: { sortPriority: 1, sortAsc: false },
    },
  };
  const week = Number(scoringPeriodId);
  // THE WEEK'S TOP PROJECTIONS TOO (Tim, 2026-12-08: Pat Bryant had "some of
  // the highest proj on waivers for this week, but he doesn't even exist on
  // our fantasy cite"). Most-owned alone misses a man nobody owns yet who is
  // projected well this week. ESPN sorts by a week's projection with the stat
  // key "11<season><week>" (source 1 projected, split 1 weekly), measured on
  // public league 1241838 on 2026-12-08: week 14 came back Mendoza 18.0,
  // Shedeur Sanders 16.5, Richardson 16.5 ... the same order as sorting the
  // 600 most-owned by hand. Those not already listed are added AFTER the
  // most-owned, flagged `topProjected`, so a reader slicing the first `limit`
  // still gets ESPN's most-owned list and can keep the flagged ones on purpose.
  // A failed second read changes nothing.
  const byProj = topProjected > 0 && Number.isInteger(week) && week > 0
    ? leagueRead(['kona_player_info'], {
      filter: {
        players: {
          filterStatus: { value: ['FREEAGENT', 'WAIVERS'] },
          limit: topProjected,
          sortAppliedStatTotal: { sortAsc: false, sortPriority: 1, value: `11${config.season}${week}` },
        },
      },
      scoringPeriodId,
    }).catch(() => null)
    : null;
  const [owned, top] = await Promise.all([leagueRead(['kona_player_info'], { filter, scoringPeriodId }), byProj]);
  if (!top || !Array.isArray(top.players) || !top.players.length || !owned) return owned;
  const idOf = (e) => e?.player?.id ?? e?.id;
  const seen = new Set((owned.players || []).map(idOf));
  const extra = top.players.filter((e) => idOf(e) != null && !seen.has(idOf(e))).map((e) => ({ ...e, topProjected: true }));
  return extra.length ? { ...owned, players: [...(owned.players || []), ...extra] } : owned;
}
/** How many of a week's best-projected free agents are added to the most-owned list. */
export const TOP_PROJECTED = 50;

/**
 * A week's projection with the BYE RULE applied: exactly 0 when his NFL team is
 * off that week, whatever ESPN sent; otherwise ESPN's number untouched.
 *
 * WHY IT IS NEEDED (verified against public league 1241838, 2026-09-16): ESPN
 * returns 0.00 on a bye for every position EXCEPT D/ST, which it projects at
 * 3–7 points in its team's FUTURE bye weeks (Lions D/ST 4.41 in week 6, their
 * bye) and sends no projection at all for in PAST bye weeks. Left alone, the
 * optimal lineup starts a defence that is not playing, and the grids draw a
 * past bye as "—".
 *
 * `byes` is `fetchByeWeeks()`'s `{proTeamId: byeWeek}`. An empty or missing map
 * is "unknown" and changes nothing — which is demo, and a failed bye read. Only
 * ever applied to a PROJECTION; an actual score is a fact and is never touched.
 *
 * Called in exactly two places, one per shape: `parseFreeAgent` below (the
 * wire) and `fetchWeekRosters` in js/season.js (rosters). Every consumer —
 * projection totals, optimal lineups, trade pricing, readings, the cloud copy —
 * reads one of those two, so none of them needs to know about this.
 */
export function byeAdjustedProjection(projected, proTeamId, week, byes) {
  if (!byes || proTeamId === null || proTeamId === undefined) return projected;
  const bye = Number(byes[proTeamId]);
  if (!Number.isFinite(bye) || bye <= 0) return projected;
  return bye === Number(week) ? 0 : projected;
}

/**
 * One free-agent entry, reduced to what the add-players table shows.
 *
 * @param {Object} entry a `players[]` element from fetchFreeAgents
 * @param {number} week the scoringPeriodId that entry was fetched for
 * @param {Object} [byes] `{proTeamId: byeWeek}`; see `byeAdjustedProjection`
 */
/**
 * ESPN's own season average for a man — the "AVG" its app prints — or null.
 *
 * The season line is statSourceId 0, statSplitTypeId 0 for THIS season
 * (`appliedAverage`); the same payload also carries last season's line, which is
 * why the season id is checked. Measured on public league 1241838, 2026-10-02:
 * Omarion Hampton 30.4 total, 10.1333 average after three games.
 */
export function seasonAverageOf(stats, seasonId) {
  const line = (stats || []).find(
    (s) => s && s.statSourceId === 0 && s.statSplitTypeId === 0 && s.seasonId === seasonId
  );
  // NO GAMES, NO AVERAGE (rule 5; audit finding 15, 2026-10-14). ESPN sends
  // 0.00 for a man who has not played (Zach Charbonnet, measured on 1241838):
  // the line's `stats` has no games played (stat "210"). A man who played and
  // scored 0 keeps his 0 (De'Zhaun Stribling: "210": 1). A line without a
  // `stats` map at all says nothing either way and keeps ESPN's figure.
  if (line && line.stats && typeof line.stats === 'object' && !(Number(line.stats['210']) > 0)) {
    return null;
  }
  return typeof line?.appliedAverage === 'number' && Number.isFinite(line.appliedAverage)
    ? line.appliedAverage
    : null;
}

/**
 * ESPN's position rank — `ratings['0'].positionalRanking` — or null. It rides on
 * the pool entry (a roster's `playerPoolEntry`, or a free-agent `players[]`
 * element), not on `player`. Hampton: RB #23 on 2026-10-02.
 */
export function positionRankOf(entry) {
  const r = entry?.ratings?.['0']?.positionalRanking;
  return typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : null;
}

export function parseFreeAgent(entry, week, byes = null) {
  const p = entry?.player || {};
  const weekly = (p.stats || []).find(
    (s) => s.statSourceId === 1 && s.statSplitTypeId === 1 && s.scoringPeriodId === week
  );
  const seasonProj = (p.stats || []).find(
    (s) => s.statSourceId === 1 && s.statSplitTypeId === 0 && s.seasonId === config.season
  );
  // What he actually scored that week. Only a PLAYED week has one: read for a
  // past week, the wire carries the actual beside the projection (statSourceId
  // 0, split 1 — measured on public league 1241838 on 2026-09-29, week 1 read in
  // week 4). The Players page's played-weeks preview is its one reader.
  const weeklyActual = (p.stats || []).find(
    (s) => s.statSourceId === 0 && s.statSplitTypeId === 1 && s.scoringPeriodId === week
  );

  return {
    playerId: p.id,
    name: p.fullName || '',
    position: POSITIONS[p.defaultPositionId] || 'UNK',
    proTeam: PRO_TEAMS[p.proTeamId] ?? 'FA',
    proTeamId: p.proTeamId ?? null,
    injuryStatus: p.injuryStatus || 'ACTIVE',
    // Only when true: added for his projection, past the most-owned list (fetchFreeAgents).
    ...(entry?.topProjected === true ? { topProjected: true } : {}),
    percentOwned: p.ownership?.percentOwned ?? null,
    seasonProjected: seasonProj?.appliedTotal ?? null,
    // The projection for the week this was fetched for. Null means ESPN had
    // nothing, which is NOT the same as a bye — a bye is 0 (forced to 0 when
    // the byes are known, because ESPN's D/ST bye projection is not).
    projected: byeAdjustedProjection(
      typeof weekly?.appliedTotal === 'number' ? weekly.appliedTotal : null,
      weeklyActual?.proTeamId > 0 ? weeklyActual.proTeamId : p.proTeamId ?? null,
      week,
      byes
    ),
    // A fact, so never bye-adjusted (see byeAdjustedProjection). Null before
    // kickoff and for a man with no line that week.
    actual: typeof weeklyActual?.appliedTotal === 'number' ? weeklyActual.appliedTotal : null,
    ...playedField(weeklyActual),
    ...gameTeamField(weeklyActual),
    // ESPN's season average and position rank, for the player card's glance
    // line. Null when ESPN sent none (and on any wire synced before these).
    seasonAvg: seasonAverageOf(p.stats, config.season),
    posRank: positionRankOf(entry),
    // Whether he can be added straight away or has to clear waivers first.
    // Both ride on the ENTRY, not on `player` (verified against league 1241838,
    // 2026-09-16): `status` is 'FREEAGENT' or 'WAIVERS', and a WAIVERS entry
    // carries `waiverProcessDate`, epoch milliseconds. Anything else is null —
    // "ESPN did not say", never "free agent".
    status: entry?.status === 'WAIVERS' || entry?.status === 'FREEAGENT' ? entry.status : null,
    waiverClears:
      entry?.status === 'WAIVERS' && Number.isFinite(entry?.waiverProcessDate) && entry.waiverProcessDate > 0
        ? entry.waiverProcessDate
        : null,
  };
}

/**
 * Every NFL team's kickoff in each week, `{ [proTeamId]: { [week]: epochMs } }`,
 * off the same `proTeamSchedules_wl` payload the bye weeks come from
 * (`proGamesByScoringPeriod[week][].date`, docs/espn-draft-api.md §5.1). The
 * earliest game when a week has two; no entry for a bye or a game with no date.
 * `{}` means unknown. For the Trade page's "accept by" line (js/accept-by.js).
 */
export function parseProKickoffs(data) {
  const out = {};
  for (const t of data?.settings?.proTeams || []) {
    if (!t || !t.id) continue;
    const byWeek = {};
    for (const [week, games] of Object.entries(t.proGamesByScoringPeriod || {})) {
      const times = (Array.isArray(games) ? games : [])
        .map((g) => Number(g && g.date))
        .filter((ms) => Number.isFinite(ms) && ms > 0);
      if (times.length) byWeek[week] = Math.min(...times);
    }
    if (Object.keys(byWeek).length) out[t.id] = byWeek;
  }
  return out;
}

/**
 * Every NFL team's game in each week, `{ [proTeamId]: { [week]: { at, done } } }`,
 * off the same payload as `parseProKickoffs`: `at` is the kickoff (epoch ms, the
 * earliest game when a week has two) and `done` is ESPN's own `statsOfficial`
 * for that game — false while it is being played, true once it is over
 * (measured 2026-10-04 mid-afternoon: games 143 and 163 minutes old false,
 * games 348 minutes old true). For the week in progress (`capture.liveWeek`).
 */
export function parseProGames(data) {
  const out = {};
  for (const t of data?.settings?.proTeams || []) {
    if (!t || !t.id) continue;
    const byWeek = {};
    for (const [week, games] of Object.entries(t.proGamesByScoringPeriod || {})) {
      let first = null;
      for (const g of Array.isArray(games) ? games : []) {
        const at = Number(g && g.date);
        if (!Number.isFinite(at) || at <= 0) continue;
        // The opponent, when the game names both teams (the Players page's menu).
        const home = g.homeProTeamId === t.id;
        const opp = home ? g.awayProTeamId : g.homeProTeamId;
        if (!first || at < first.at) first = { at, done: g.statsOfficial === true, ...(opp > 0 ? { opp, home } : {}) };
      }
      if (first) byWeek[week] = first;
    }
    if (Object.keys(byWeek).length) out[t.id] = byWeek;
  }
  return out;
}

// The last pro-schedule read, so the bye read, the kickoff read and the games
// read share ONE request on a page that wants more than one of them — in
// whichever order they are asked. Only a read that ANSWERED is kept; one that
// answered with no games at all is kept too, as "ESPN was asked and said
// nothing", so `heldProGames()` can tell that from "nobody has asked".
let kickoffStash = null; // { season, kickoffs, games, byes }

function byesOf(data) {
  const byes = {};
  for (const t of data?.settings?.proTeams || []) {
    if (t.byeWeek) byes[t.id] = t.byeWeek;
  }
  return byes;
}

async function readProSchedule() {
  const view = 'proTeamSchedules_wl';
  let data;
  await bridge.settled();
  if (bridge.isAvailable()) {
    const res = await bridge.seasonView({ season: config.season, view });
    if (!res.ok) throw new Error(res.error || 'Could not read the season schedule.');
    data = res.data;
  } else {
    data = await request(`/apis/v3/games/ffl/seasons/${config.season}?view=${view}`);
  }
  const kickoffs = parseProKickoffs(data);
  kickoffStash = { season: config.season, kickoffs, games: parseProGames(data), byes: byesOf(data) };
  return data;
}

/**
 * Let go of the held NFL schedule, so the next ask reads it again. For **Sync
 * now** (js/season.js `forgetOpen`): which games are over is on this payload,
 * and a page left open since noon would otherwise keep noon's answer.
 */
export function clearProSchedule() {
  kickoffStash = null;
}

/** The held read, when it has games in it. An empty one is asked for again. */
const stashWithGames = () =>
  (kickoffStash && kickoffStash.season === config.season && Object.keys(kickoffStash.kickoffs).length
    ? kickoffStash
    : null);

/** The NFL games by pro team id and week; reuses the bye read's payload when there was one. */
export async function fetchProGames() {
  const held = stashWithGames();
  if (held) return held.games;
  return parseProGames(await readProSchedule());
}

/**
 * The same, only if a pro-schedule read has already landed on this page — never
 * a request. Null is "nobody has asked"; `{}` is "asked, and ESPN listed no games".
 */
export function heldProGames() {
  return kickoffStash && kickoffStash.season === config.season ? kickoffStash.games : null;
}

/** Kickoffs by pro team id and week; reuses the bye read's payload when there was one. */
export async function fetchProKickoffs() {
  const held = stashWithGames();
  if (held) return held.kickoffs;
  return parseProKickoffs(await readProSchedule());
}

/**
 * Bye weeks by pro team id. Reuses a games read that has already landed (same
 * payload) when it carried both games and byes; otherwise it asks, as ever.
 */
export async function fetchByeWeeks() {
  const held = stashWithGames();
  if (held && Object.keys(held.byes).length) return { ...held.byes };
  return byesOf(await readProSchedule());
}

// ------------------------------------------------- people, not team names
//
// A squad's ESPN `name` is a joke name people change mid-season. The PERSON
// behind it is in a separate league-level array, `raw.members`, and the join is
// `teams[i].owners[]` / `teams[i].primaryOwner` -> `members[j].id` (both are
// SWID strings like `{XXXXXXXX-....}`).
//
// Two traps, both established by probing live leagues — see
// `docs/espn-draft-api.md` §7:
//
// 1. **`members[].firstName` / `.lastName` are only populated when the request
//    asks for `view=mTeam`.** Every other shape — no view at all, or the
//    plausible-looking `view=mMembers` — returns the same `members` array with
//    `displayName` present and the name fields MISSING. So "no real names" can
//    mean "wrong view", not "ESPN withholds them".
// 2. **`members` can be longer than `teams`** (a league member who owns no
//    squad), and a team can carry two owners, whose `primaryOwner` is not
//    necessarily `owners[0]`.
//
// Everything here degrades to the team name, so a payload with no members (a
// bridge read without mTeam, a stub, an old snapshot) behaves exactly as it did
// before names existed.

/** The person behind one `members[]` entry, or null if ESPN named nobody. */
function personName(member) {
  const full = [member?.firstName, member?.lastName]
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean)
    .join(' ');
  // displayName is the ESPN handle ("justlikepudge"). It is a poor label but a
  // far better one than a SWID, so it is the last resort before giving up.
  return full || (member?.displayName || '').trim() || null;
}

/**
 * SWID -> person's name, from a league payload's `members` array.
 *
 * Keys are upper-cased: ESPN returned matching casing on both sides of the join
 * in every league observed, but a lookup that silently misses would show a joke
 * name with no error, so the normalisation is cheap insurance.
 *
 * @param {Object} raw a league payload fetched with `view=mTeam`
 * @returns {Map<string, string>} empty when the payload carries no members
 */
export function memberNames(raw) {
  const out = new Map();
  for (const m of raw?.members || []) {
    const name = personName(m);
    if (m?.id && name) out.set(String(m.id).toUpperCase(), name);
  }
  return out;
}

/** Two co-owners are shown; beyond that the rest are counted, not listed. */
function joinOwners(names) {
  if (names.length <= 2) return names.join(' & ');
  return `${names[0]} & ${names[1]} +${names.length - 2}`;
}

/**
 * How a squad should be labelled on every page.
 *
 * The person's name is the primary label, because that is what the league calls
 * each other; the ESPN team name is kept alongside it as `teamName` so a page
 * can still show the thing he sees inside ESPN.
 *
 * @param {Object} t one `raw.teams[]` entry
 * @param {Map<string,string>} names from `memberNames(raw)`
 * @returns {{name: string, teamName: string, owner: ?string, ownerNames: string[]}}
 */
export function teamIdentity(t, names) {
  const teamName =
    (t?.name || `${t?.location || ''} ${t?.nickname || ''}`).trim() || `Team ${t?.id}`;

  // primaryOwner first: in a two-owner squad it was NOT owners[0] (league
  // 643894, team 9), and the primary owner is the one the league thinks of as
  // holding the team.
  const ids = [];
  for (const id of [t?.primaryOwner, ...(t?.owners || [])]) {
    const key = id ? String(id).toUpperCase() : '';
    if (key && !ids.includes(key)) ids.push(key);
  }

  const ownerNames = ids.map((id) => names.get(id)).filter(Boolean);

  return {
    // No owner, or an owner ESPN names nobody for, falls back to the team name
    // — which is exactly what every page showed before this existed.
    name: ownerNames.length ? joinOwners(ownerNames) : teamName,
    teamName,
    owner: ownerNames.length ? joinOwners(ownerNames) : null,
    ownerNames,
  };
}

// ------------------------------------------------------------------ decoding

function statEntry(stats, seasonId, sourceId) {
  return (stats || []).find(
    (s) => s.seasonId === seasonId && s.statSourceId === sourceId && s.statSplitTypeId === 0
  );
}

function statTotal(stats, seasonId, sourceId) {
  const hit = statEntry(stats, seasonId, sourceId);
  return hit ? hit.appliedTotal : null;
}

// Raw (unscored) stat lines, keyed by ESPN's numeric stat ids. Only the
// well-established ids are used here — ESPN publishes no schema for these, and
// the community maps disagree past the common ones.
const STAT_RUSH_YARDS = '24';
const STAT_RUSH_TDS = '25';

function rushingLine(stats, season) {
  const proj = statEntry(stats, season, 1);
  const raw = proj?.stats || {};
  return {
    rushYards: Number(raw[STAT_RUSH_YARDS]) || 0,
    rushTds: Number(raw[STAT_RUSH_TDS]) || 0,
  };
}

function normalizePlayer(entry, season) {
  const p = entry.player || {};
  const own = p.ownership || {};
  const adp = own.averageDraftPosition;

  return {
    id: p.id,
    name: p.fullName || `${p.firstName || ''} ${p.lastName || ''}`.trim(),
    position: POSITIONS[p.defaultPositionId] || 'UNK',
    proTeam: PRO_TEAMS[p.proTeamId] ?? 'FA',
    proTeamId: p.proTeamId,
    eligibleSlots: p.eligibleSlots || [],
    projected: statTotal(p.stats, season, 1),        // ESPN's projection
    actualThisSeason: statTotal(p.stats, season, 0),
    actualLastSeason: statTotal(p.stats, season - 1, 0),
    // ESPN uses 0 to mean "unranked", which is not the same as first overall.
    adp: adp && adp > 0 ? adp : null,
    auctionValue: own.auctionValueAverage ?? null,
    percentOwned: own.percentOwned ?? null,
    percentStarted: own.percentStarted ?? null,
    draftRank: p.draftRanksByRankType?.PPR?.rank ?? null,
    injuryStatus: p.injuryStatus || 'ACTIVE',
    injured: Boolean(p.injured),
    // Projected rushing production. The draft engine uses this to separate
    // late-round QBs: since 2019 every overall QB1 has run for 350+ yards and
    // 4+ touchdowns.
    ...rushingLine(p.stats, season),
  };
}

/** Flatten ESPN's league payload into something readable. */
/**
 * THE BRACKET, READ FROM THE LEAGUE RATHER THAN GUESSED.
 *
 * `settings.scheduleSettings` carries the whole playoff shape and nothing here
 * decoded it, so the season simulation had to carry a hardcoded fallback for
 * the one number that decides who is even in the bracket. It is a real
 * per-league answer, not a constant that happens to be right: probing two
 * public leagues on 2026-09-16 returned `playoffTeamCount` 6 and 4, and
 * `matchupPeriodCount` 14 and 15.
 *
 * This is also what settles a contradiction in Tim's own account of his league
 * — he said four teams make his playoffs and his pasted settings said six. The
 * league is asked rather than either being believed.
 *
 * `matchupPeriodCount` is the length of the REGULAR season, and the matchup
 * feed stops there, so the playoff weeks are the numbers straight after it.
 * `playoffSeedingRule` differs between leagues too (`H2H_RECORD` vs
 * `TOTAL_POINTS_SCORED`) and is passed through rather than interpreted here.
 *
 * Every field is optional. A payload without `scheduleSettings` — an older
 * archived reading, a stub, anything fetched without `mSettings` — yields
 * nulls, and a caller must treat a null as "ESPN did not say" rather than as a
 * number. That is the same rule the rest of this file follows for a missing
 * projection.
 */
function parsePlayoffs(settings) {
  const s = settings.scheduleSettings || {};
  const num = (v) => (Number.isFinite(v) && v > 0 ? Number(v) : null);
  return {
    regularSeasonWeeks: num(s.matchupPeriodCount),
    playoffTeams: num(s.playoffTeamCount),
    weeksPerPlayoffRound: num(s.playoffMatchupPeriodLength),
    // Deliberately `=== true`: absent must not read as "reseeding is on".
    reseed: s.playoffReseed === true,
    seedingRule: typeof s.playoffSeedingRule === 'string' ? s.playoffSeedingRule : null,
    divisions: Array.isArray(s.divisions) ? s.divisions.length : null,
  };
}

/**
 * THE TRADE RULES, read from the league (AUDIT §6.7, 2026-09-21).
 *
 * `settings.tradeSettings` rides the same `mSettings` read as the bracket and
 * nothing decoded it. `deadlineDate` is epoch milliseconds — the moment after
 * which a trade can no longer be ACCEPTED — and `revisionHours` is the review
 * window before an accepted trade goes through. Null means "ESPN did not say",
 * never a number: a payload without `tradeSettings`, and every test stub,
 * yields nulls and the Trade page says nothing about a deadline.
 */
export function parseTrades(settings) {
  const t = (settings && settings.tradeSettings) || {};
  const ms = Number(t.deadlineDate);
  return {
    deadline: Number.isFinite(ms) && ms > 0 ? ms : null,
    reviewHours: Number.isFinite(t.revisionHours) && t.revisionHours >= 0 ? t.revisionHours : null,
  };
}

export function parseLeague(raw) {
  const settings = raw.settings || {};
  const roster = settings.rosterSettings || {};
  const draft = settings.draftSettings || {};
  const lineupSlotCounts = roster.lineupSlotCounts || {};

  const starterSlots = {};
  let bench = 0;
  let ir = 0;
  for (const [slotId, count] of Object.entries(lineupSlotCounts)) {
    if (!count) continue;
    const id = Number(slotId);
    if (id === 20) bench = count;
    else if (id === 21) ir = count;
    else starterSlots[id] = count;
  }

  const names = memberNames(raw);

  const teams = (raw.teams || []).map((t) => ({
    id: t.id,
    // `name` is the PERSON — see teamIdentity(). The ESPN team name is still
    // here as `teamName`, and `owners` is still the raw SWID array.
    ...teamIdentity(t, names),
    abbrev: t.abbrev || '',
    owners: t.owners || [],
    // ESPN's own place for the team, by the league's own tie-break and
    // divisions. Once the regular season is over it IS the playoff seed.
    seed: Number.isFinite(t.playoffSeed) && t.playoffSeed > 0 ? t.playoffSeed : null,
    roster: (t.roster?.entries || []).map((e) => ({
      playerId: e.playerId,
      lineupSlotId: e.lineupSlotId,
      name: e.playerPoolEntry?.player?.fullName || '',
    })),
  }));

  const detail = raw.draftDetail || {};

  return {
    id: settings.name ? config.leagueId : config.leagueId,
    name: settings.name || 'League',
    season: config.season,
    size: raw.teams?.length || settings.size || 0,
    scoringFormat: detectScoringFormat(settings.scoringSettings),
    starterSlots,
    benchSlots: bench,
    irSlots: ir,
    rosterSize: Object.values(starterSlots).reduce((a, b) => a + b, 0) + bench,
    playoffs: parsePlayoffs(settings),
    trades: parseTrades(settings),
    teams,
    draft: {
      type: draft.type || 'SNAKE',
      pickOrder: draft.pickOrder || [],
      inProgress: Boolean(detail.inProgress),
      complete: Boolean(detail.drafted),
      picks: (detail.picks || []).map((p) => ({
        playerId: p.playerId,
        teamId: p.teamId,
        round: p.roundId,
        roundPick: p.roundPickNumber,
        overall: p.overallPickNumber,
        keeper: Boolean(p.keeper),
        autodrafted: Boolean(p.autoDraftTypeId),
      })),
    },
  };
}

// Receptions are scoring stat id 53.
/**
 * Name the scoring format from the reception rule (stat id 53).
 *
 * A league may score receptions per position rather than flat, in which case
 * `points` is 0 and the real values live in `pointsOverrides`, keyed by
 * defaultPositionId. Reading `points` alone reports such a league as
 * "Standard", which is badly wrong — it is how a TE-premium half-PPR league
 * gets mistaken for one that does not count catches at all.
 */
function detectScoringFormat(scoringSettings) {
  const rec = (scoringSettings?.scoringItems || []).find((i) => i.statId === 53);
  if (!rec) return 'Standard';

  const overrides = rec.pointsOverrides || {};
  const perPos = Object.entries(overrides).map(([id, v]) => [Number(id), Number(v)]);

  // Wide receiver is the reference point for naming the format.
  const wr = perPos.find(([id]) => id === 3)?.[1];
  const te = perPos.find(([id]) => id === 4)?.[1];
  const base = wr ?? (perPos.length ? Math.max(...perPos.map(([, v]) => v)) : null)
    ?? rec.points ?? 0;

  const name = base >= 0.9 ? 'PPR'
    : base >= 0.4 ? 'Half PPR'
    : base > 0 ? `${base} PPR`
    : 'Standard';

  return te != null && wr != null && te > wr ? `${name} (TE premium)` : name;
}

/**
 * Confirm we can actually read the league. Returns a short summary on success.
 */
export async function testConnection() {
  const raw = await fetchLeague(['mSettings', 'mTeam', 'mDraftDetail']);
  return parseLeague(raw);
}
