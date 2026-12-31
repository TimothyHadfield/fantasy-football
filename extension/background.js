// The bridge itself.
//
// Why this exists: the website is served from github.io, so when it asks
// espn.com for a private league the browser treats your ESPN login as a
// third-party cookie and refuses to send it. A page also cannot set the Cookie
// header itself. So a static site simply cannot read a private league.
//
// An extension can. Requests made from here are the extension's own, and
// because espn.com is in host_permissions the browser attaches your real ESPN
// cookies — extensions are treated as same-site for hosts they have permission
// for, so even SameSite=Strict cookies are sent. Reading needs no "cookies"
// permission; that permission is in the manifest for one thing only, which is
// finding out which team is the owner's before a lineup change (readSwid).
// Nothing is stored and nothing is forwarded: the data goes straight back to
// the tab that asked.
//
// SECURITY NOTE. A web page can ask this worker to make requests carrying the
// user's ESPN cookies, so every input from the page is hostile until proven
// otherwise. The URL is built with the URL API and then re-checked, because
// string interpolation here is exploitable: a leagueId of "1?view=x" rewrites
// the query string, and one containing "../.." walks to a different endpoint
// entirely. Do not "simplify" buildUrl back into a template literal.
//
// READS, AND EXACTLY FOUR WRITES.
//
// Until 2026-10-11 this extension could not write to ESPN at all: the manifest
// held the read host and nothing else. That changed on Tim's own decision, and
// only as far as he said. Asked "May the site change your ESPN lineup for you
// (through the laptop extension, using your ESPN login) when you press the
// button?", he answered: "Yes, lineup only" (Tim, 2026-10-11).
//
// On 2026-11-30 he asked for one more: "could you make it so that you can turn
// on a setting that automatically makes obvious decisions on the cite for you?
// If a massive player on the waivers pops up and you have a free spot open,
// automatically pick him up. Automatically make you lineups so that they're
// optimal for highest proj (and check right before each game starts)."
//
// WHAT IS ALLOWED:
//   1. THE LINEUP. Moving players between lineup slots (starters and bench) on
//      HIS OWN team, for the CURRENT week, while the popup's "Let the site set
//      my lineup" is on. Asked for by the live site — or, since 0.6.0, by this
//      worker's own alarms right before each kickoff, when the site has asked
//      for that (Notifications > Autopilot). See "The lineup write" below and
//      lineup-guard.js.
//   2. ONE FREE AGENT INTO AN OPEN ROSTER SPOT, on HIS OWN team, while the
//      popup's "Let the site add free agents" is on AND the site has asked for
//      pickups. Never with a drop. See "The pickup write" and pickup-guard.js.
//   3. DROPPING ONE PLAYER OF HIS OWN WHO IS OUT FOR THE SEASON, NO DOUBT
//      (Tim, later on 2026-11-30: "If a player is out for the season, no-doubt,
//      automatically drop them. Think of other obvious decisions that might be
//      able to be automated."), while the popup's drop switch is on AND the
//      site has asked for drops. Never with an add. See drop-guard.js.
//   4. AN IR MOVE: one of his own players into the IR slot, or a healthy one
//      out of it to the bench. A lineup-type move (nobody added or dropped),
//      with a popup switch of its own. See ir-guard.js.
// Every popup switch is OFF until he turns it on. Every condition is enforced
// in this extension, not in the page.
//
// WHAT IS STILL FORBIDDEN, and has no code path here: dropping anyone else,
// waiver claims, bids, proposing, accepting or declining a trade, anything on
// another manager's team, anything as league manager, any other week. The write
// host is named once, in writeUrl, that function can build one URL, and one
// function (postTransaction) sends to it — with a body only one of the four
// guards can have built. If you find yourself reaching for it from anywhere else, stop:
// that is a different feature and it needs Tim's own yes, as these did.
//
// STAGING A TRADE IS STILL NOT A WRITE. The block further down lets the site
// hand over a trade for content-espn-trade.js to TICK CHECKBOXES with, on
// ESPN's own trade page, in a tab the owner opened himself. No request is made
// to ESPN by this extension as a result, and "NEVER SUBMIT" in that file stands
// exactly as it did.

// The lineup rules live in their own file so they can be tested without a
// browser. A classic worker loads a second script this way, and it must happen
// here, synchronously, at the top.
importScripts('lineup-guard.js', 'lineup-core.js', 'value-core.js', 'injury-core.js', 'pickup-guard.js', 'drop-guard.js', 'ir-guard.js', 'autopilot.js', 'practice.js');

const READ_HOST = 'https://lm-api-reads.fantasy.espn.com';
const API_PREFIX = '/apis/v3/games/ffl/';

/**
 * Pages allowed to drive the bridge: an origin AND a path under it. Kept in
 * step with content-site.js and the manifest's content_scripts matches.
 *
 * The path is not decoration. Every project Tim publishes shares the
 * timothyhadfield.github.io origin, and its root is a different site of his,
 * so an origin-only check would let any of them read the private league or
 * stage a trade.
 */
const ALLOWED_SCOPES = [
  { origin: 'https://timothyhadfield.github.io', path: '/fantasy-football/' },
  { origin: 'http://localhost:8000', path: '/' },
  { origin: 'http://127.0.0.1:8000', path: '/' },
];

/**
 * Is this sender a page of the site? Both the origin Chrome vouches for and
 * the URL of the frame must agree, and the URL — parsed, so "/x/../" and
 * "%2e%2e" are already resolved — must sit under the allowed path.
 */
function senderIsSite(sender) {
  if (typeof sender.url !== 'string' || typeof sender.origin !== 'string') return false;
  let url;
  try { url = new URL(sender.url); } catch { return false; }
  if (url.origin !== sender.origin) return false;
  return ALLOWED_SCOPES.some((s) => url.origin === s.origin && url.pathname.startsWith(s.path));
}

// Where ESPN's trade builder lives. This is NOT an API host and NOT in
// host_permissions — it is where content-espn-trade.js runs, and the only
// reason the worker knows the string is to check who is asking for the staged
// trade and to build the deep link.
const TRADE_ORIGIN = 'https://fantasy.espn.com';
const TRADE_PATH = '/football/team/trade';

const ALLOWED_VIEWS = new Set([
  'mSettings', 'mTeam', 'mRoster', 'mMatchup', 'mMatchupScore',
  'mDraftDetail', 'mTransactions2', 'mNav', 'mStandings', 'mStatus',
  'kona_player_info', 'mPositionalRatings', 'mPendingTransactions',
  // ESPN's injury details (out for the season, return date): js/espn.js
  // `fetchInjuryDetails`. A read like kona_player_info, with a filterIds filter.
  'kona_playercard',
]);

const ALLOWED_SEASON_VIEWS = new Set(['proTeamSchedules_wl', 'kona_game_state']);

const SEASON_RE = /^\d{4}$/;
const LEAGUE_ID_RE = /^\d{1,12}$/;

function requireSeason(season) {
  const s = String(season);
  if (!SEASON_RE.test(s)) throw new Error('Season must be a four-digit year.');
  return s;
}

function requireLeagueId(leagueId) {
  const id = String(leagueId);
  if (!LEAGUE_ID_RE.test(id)) throw new Error('League ID must be digits only.');
  return id;
}

/**
 * Build a URL and then prove it is the one we meant.
 *
 * The assertion at the end is the real defence: even if a validator above is
 * ever loosened, a request that has escaped the ffl API path or the read host
 * cannot leave this function.
 */
function buildUrl(pathname, params) {
  const url = new URL(pathname, READ_HOST);
  for (const [k, v] of params || []) url.searchParams.append(k, v);
  if (url.origin !== READ_HOST || !url.pathname.startsWith(API_PREFIX)) {
    throw new Error('Refusing to build a request outside the ESPN read API.');
  }
  return url.toString();
}

function leagueUrl({ season, leagueId, views, scoringPeriodId, rosterForTeamId }) {
  const s = requireSeason(season);
  const id = requireLeagueId(leagueId);
  const list = Array.isArray(views) ? views : [];
  const params = list
    .filter((v) => ALLOWED_VIEWS.has(v))
    .map((v) => ['view', v]);
  if (scoringPeriodId != null) {
    const wk = Number(scoringPeriodId);
    // Week 0 is ESPN's name for "before week 1": the moves made between the
    // draft and the first game. For the list of moves alone (Save whole season).
    const lowest = Array.isArray(views) && views.length === 1 && views[0] === 'mTransactions2' && scoringPeriodId === 0 ? 0 : 1;
    if (!Number.isInteger(wk) || wk < lowest || wk > 25) throw new Error('Bad scoring period.');
    params.push(['scoringPeriodId', String(wk)]);
  }
  // One team's roster instead of every team's (a tenth of the answer). ESPN's
  // own parameter; measured on public league 1241838, 2026-11-30: mRoster comes
  // back for that team alone, mTeam and mSettings whole.
  if (rosterForTeamId != null) {
    const team = Number(rosterForTeamId);
    if (!Number.isInteger(team) || team < 1 || team > 9999) throw new Error('Bad team.');
    params.push(['rosterForTeamId', String(team)]);
  }
  return buildUrl(`${API_PREFIX}seasons/${s}/segments/0/leagues/${id}`, params);
}

function seasonUrl({ season, view }) {
  const s = requireSeason(season);
  if (!ALLOWED_SEASON_VIEWS.has(view)) throw new Error(`View "${view}" is not allowed.`);
  return buildUrl(`${API_PREFIX}seasons/${s}`, [['view', view]]);
}

/**
 * The league's own words (0.8.0, for Save whole season): its chat and message
 * board, and its activity list. A GET on the read host, one path, two views;
 * nothing here can post a message.
 */
const ALLOWED_TALK_VIEWS = new Set(['kona_league_communication', 'kona_league_messageboard']);

function communicationUrl({ season, leagueId, view }) {
  const s = requireSeason(season);
  const id = requireLeagueId(leagueId);
  if (!ALLOWED_TALK_VIEWS.has(view)) throw new Error(`View "${view}" is not allowed.`);
  return buildUrl(`${API_PREFIX}seasons/${s}/segments/0/leagues/${id}/communication/`, [['view', view]]);
}

const SIGN_IN_HELP =
  'ESPN would not answer. Check you are signed in to espn.com in this browser. ' +
  'If you block third-party cookies, or Edge tracking prevention is set to ' +
  'Strict, add espn.com to your allowed sites — that is the usual cause.';

async function espnFetch(url, filter, { fresh = false } = {}) {
  const headers = { Accept: 'application/json' };
  // ESPN's player pool is filtered through this header rather than the query
  // string. A sort clause is mandatory: without one it returns an empty list
  // rather than an error.
  if (filter) headers['x-fantasy-filter'] = JSON.stringify(filter);

  let res;
  try {
    // The service worker is killed if a fetch takes more than 30 seconds, which
    // would strand the caller with no reply at all. Fail first, with a message.
    res = await fetch(url, {
      headers,
      credentials: 'include',
      signal: AbortSignal.timeout(15000),
      // The read a write is checked against must be ESPN's answer now, never a
      // copy the browser kept.
      ...(fresh ? { cache: 'no-store' } : {}),
    });
  } catch (err) {
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      error: timedOut ? 'ESPN did not respond within 15 seconds.'
                      : `Could not reach ESPN: ${err.message}`,
    };
  }

  if (res.status === 401 || res.status === 403) {
    return { ok: false, status: res.status, error: SIGN_IN_HELP };
  }
  if (!res.ok) {
    return { ok: false, status: res.status, error: `ESPN returned HTTP ${res.status}.` };
  }
  // A signed-out session answers 200 with an HTML login page rather than a 401.
  const type = res.headers.get('content-type') || '';
  if (!type.includes('json')) {
    return { ok: false, status: res.status, error: SIGN_IN_HELP };
  }

  try {
    return { ok: true, status: res.status, data: await res.json() };
  } catch (err) {
    return { ok: false, status: res.status, error: `ESPN sent something unreadable: ${err.message}` };
  }
}

/** Confirm we can see the league, and report its teams. */
async function probe({ season, leagueId }) {
  const res = await espnFetch(leagueUrl({ season, leagueId, views: ['mTeam', 'mSettings'] }));
  if (!res.ok) return res;

  const d = res.data || {};
  const teams = (d.teams || []).map((t) => ({
    id: t.id,
    name: [t.location, t.nickname].filter(Boolean).join(' ').trim() || t.name || `Team ${t.id}`,
    abbrev: t.abbrev,
  }));

  // Which team is yours is deliberately not reported here. ESPN identifies
  // owners by the SWID in your cookie; the extension reads that only to check a
  // lineup change (readSwid) and never hands it, or what it implies, to a page.
  // The site asks you once and remembers.
  return {
    ok: true,
    status: res.status,
    data: {
      leagueId: String(leagueId),
      season: Number(season),
      name: d.settings?.name || `League ${leagueId}`,
      teamCount: d.settings?.size ?? teams.length,
      currentWeek: d.status?.currentMatchupPeriod ?? null,
      teams,
    },
  };
}

// ---------------------------------------------------------------------------
// Staging a trade for ESPN's own trade page
// ---------------------------------------------------------------------------
//
// The site stages {my players, their players, the two team ids}; the owner
// follows the deep link; content-espn-trade.js takes the staged trade ONCE and
// ticks his own side's checkboxes. ESPN's `players=` parameter has already
// ticked the other side. He then presses Propose Trade himself.
//
// Nothing here talks to ESPN. The whole feature is a note passed between two
// of our own scripts.
//
// TWO PROPERTIES DO THE SAFETY WORK, and both live here rather than in the
// content script, because the content script runs on espn.com and is the
// untrusted half:
//
//   EXPIRY. A staged trade a week old, silently ticking boxes on an unrelated
//   visit to the trade page, is exactly the surprise this must not spring. A
//   few minutes is long enough to follow a link and no longer.
//
//   SINGLE USE. It is deleted as it is handed over. Opening the trade page a
//   second time gets nothing, so a reload cannot re-tick a deal he has changed
//   his mind about.
//
// And the input is validated to the same standard as the URL builders above —
// the site is trusted only as far as the allowed-scope check, and a page in
// that scope can still be wrong.

const STAGE_KEY = 'stagedTrade';
const STAGE_TTL_MS = 5 * 60 * 1000;
// ESPN allows a big trade; nothing sane needs more than this, and an unbounded
// list is a way to make the content script chew through the page forever.
const MAX_PLAYERS_PER_SIDE = 12;
const MAX_NAME_LEN = 64;
const TEAM_ID_RE = /^\d{1,4}$/;

/** Fields a STAGE_TRADE message may carry. Anything else is a bug or an attack. */
const STAGE_FIELDS = new Set([
  'type', 'leagueId', 'season', 'myTeamId', 'theirTeamId',
  'myPlayers', 'theirPlayerIds',
]);

/**
 * session storage where it exists, local where it does not.
 *
 * session is the right home — it is wiped when the browser closes and is not
 * readable by content scripts directly — but it arrived later than MV3 itself,
 * so fall back rather than throwing on an older Edge.
 */
function stagingArea() {
  return (chrome.storage && chrome.storage.session) || chrome.storage.local;
}

function requireTeamId(value, what) {
  const id = String(value);
  if (!TEAM_ID_RE.test(id)) throw new Error(`${what} must be digits only.`);
  return id;
}

function requirePlayerId(value, what) {
  // Integers, and integers only. A string that happens to look numeric is
  // refused rather than coerced: the site knows these come from ESPN's API as
  // numbers, so anything else means something upstream is confused.
  //
  // A D/ST is the one NEGATIVE id ESPN uses: -16000 minus the NFL team id, so
  // -16001 to -16034 (docs/espn-draft-api.md). Refusing it refused every trade
  // with a defence in it, on either side. Only that band is let through — any
  // other negative is still nonsense.
  const dst = value <= -16001 && value >= -16034;
  if (typeof value !== 'number' || !Number.isInteger(value) || (!dst && (value <= 0 || value > 1e9))) {
    throw new Error(`${what} must be whole ESPN player ids.`);
  }
  return value;
}

function requireName(value, what) {
  if (value == null) return null;
  if (typeof value !== 'string') throw new Error(`${what}: a name must be text.`);
  // Control characters out: the name is drawn on espn.com, and while the badge
  // only ever uses textContent, a name carrying newlines would still wreck it.
  const name = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  if (name.length > MAX_NAME_LEN) throw new Error(`${what}: that name is too long.`);
  return name;
}

/** [{ id, name }] — accepts a bare id too, so a caller with no names still works. */
function requirePlayers(list, what) {
  if (!Array.isArray(list)) throw new Error(`${what} must be a list.`);
  if (!list.length) throw new Error(`${what} is empty.`);
  if (list.length > MAX_PLAYERS_PER_SIDE) {
    throw new Error(`${what} has more than ${MAX_PLAYERS_PER_SIDE} players.`);
  }
  const seen = new Set();
  return list.map((entry) => {
    const p = (entry && typeof entry === 'object') ? entry : { id: entry };
    for (const key of Object.keys(p)) {
      if (key !== 'id' && key !== 'name') throw new Error(`${what}: unexpected field "${key}".`);
    }
    const id = requirePlayerId(p.id, what);
    if (seen.has(id)) throw new Error(`${what} names player ${id} twice.`);
    seen.add(id);
    return { id, name: requireName(p.name, what) };
  });
}

function requirePlayerIds(list, what) {
  if (!Array.isArray(list)) throw new Error(`${what} must be a list.`);
  if (list.length > MAX_PLAYERS_PER_SIDE) {
    throw new Error(`${what} has more than ${MAX_PLAYERS_PER_SIDE} players.`);
  }
  return list.map((v) => requirePlayerId(v, what));
}

/**
 * The deep link, built with the URL API and then proved to be the one we meant.
 *
 * Same reasoning as buildUrl above, and the same refusal to interpolate: a
 * leagueId of "1&fromTeamId=9" would otherwise rewrite the rest of the query,
 * and that is a trade proposed to a team nobody chose.
 */
function tradeUrl({ leagueId, season, myTeamId, theirTeamId, theirPlayerIds }) {
  const url = new URL(TRADE_PATH, TRADE_ORIGIN);
  url.searchParams.set('leagueId', leagueId);
  url.searchParams.set('seasonId', season);
  url.searchParams.set('teamId', theirTeamId);      // whose roster you want from
  url.searchParams.set('fromTeamId', myTeamId);     // your own team
  url.searchParams.set('step', '1');
  if (theirPlayerIds.length) url.searchParams.set('players', theirPlayerIds.join(','));
  if (url.origin !== TRADE_ORIGIN || url.pathname !== TRADE_PATH) {
    throw new Error('Refusing to build a link outside ESPN’s trade page.');
  }
  return url.toString();
}

async function stageTrade(msg) {
  for (const key of Object.keys(msg || {})) {
    if (!STAGE_FIELDS.has(key)) throw new Error(`Unexpected field "${key}" in a staged trade.`);
  }

  const season = requireSeason(msg.season);
  const leagueId = requireLeagueId(msg.leagueId);
  const myTeamId = requireTeamId(msg.myTeamId, 'Your team id');
  const theirTeamId = requireTeamId(msg.theirTeamId, 'Their team id');
  if (myTeamId === theirTeamId) throw new Error('A trade needs two different teams.');

  const myPlayers = requirePlayers(msg.myPlayers, 'Your side');
  const theirPlayerIds = requirePlayerIds(msg.theirPlayerIds || [], 'Their side');

  const overlap = myPlayers.find((p) => theirPlayerIds.includes(p.id));
  if (overlap) throw new Error(`Player ${overlap.id} is on both sides of the trade.`);

  const now = Date.now();
  const record = {
    leagueId, season, myTeamId, theirTeamId, myPlayers, theirPlayerIds,
    stagedAt: now,
    expiresAt: now + STAGE_TTL_MS,
  };
  const url = tradeUrl(record);

  await stagingArea().set({ [STAGE_KEY]: record });
  return { ok: true, data: { url, expiresAt: record.expiresAt, count: myPlayers.length } };
}

/**
 * Hand the staged trade to the ESPN content script, and delete it.
 *
 * Serialised behind one promise so two trade tabs opening together cannot both
 * read the record before either has removed it. The delete happens BEFORE the
 * reply, so a caller that never comes back still consumed it.
 */
let takeQueue = Promise.resolve();

function takeStagedTrade(msg) {
  const run = async () => {
    const area = stagingArea();
    const stored = await area.get([STAGE_KEY]);
    const record = stored && stored[STAGE_KEY];
    if (!record) return { ok: true, data: null };

    if (!(typeof record.expiresAt === 'number') || Date.now() > record.expiresAt) {
      await area.remove([STAGE_KEY]);
      return { ok: true, data: null };
    }

    // The page says which league and teams it is showing. A record staged for a
    // different deal is left where it is rather than consumed — the owner may
    // be one tab away from the link it was meant for — and expiry clears it up
    // either way.
    const sameLeague = String(msg.leagueId || '') === record.leagueId;
    const sameMine = String(msg.myTeamId || '') === record.myTeamId;
    const sameTheirs = String(msg.theirTeamId || '') === record.theirTeamId;
    //
    // But it is SAID, not swallowed: a staged deal that does not fit the page he
    // just opened is almost always the deal he meant, on a screen ESPN pointed
    // somewhere else — and silence there is "my side isn't ticked" with no way to
    // tell why. Team ids only; no player is named to espn.com unless it matches.
    if (!sameLeague || !sameMine || !sameTheirs) {
      return {
        ok: true,
        data: null,
        mismatch: {
          staged: { leagueId: record.leagueId, myTeamId: record.myTeamId, theirTeamId: record.theirTeamId },
          page: {
            leagueId: String(msg.leagueId || ''),
            myTeamId: String(msg.myTeamId || ''),
            theirTeamId: String(msg.theirTeamId || ''),
          },
        },
      };
    }

    await area.remove([STAGE_KEY]);
    return {
      ok: true,
      data: {
        leagueId: record.leagueId,
        season: record.season,
        myTeamId: record.myTeamId,
        theirTeamId: record.theirTeamId,
        myPlayers: record.myPlayers,
        theirPlayerIds: record.theirPlayerIds,
      },
    };
  };

  const next = takeQueue.then(run, run);
  // Keep the chain alive whatever happens, or one rejection stops every later
  // take from ever running.
  takeQueue = next.then(() => undefined, () => undefined);
  return next;
}

// ---------------------------------------------------------------------------
// The lineup write: a lineup change on the owner's own team
// ---------------------------------------------------------------------------
//
// Allowed by Tim on 2026-10-11 ("Yes, lineup only"). The request shape, its
// sources and what nobody could confirm are at the top of lineup-guard.js.
//
// Every gate is here or in lineup-guard.js, in this order, and the page is
// believed about nothing:
//
//   1. WHO IS ASKING. The live site only — https://timothyhadfield.github.io
//      under /fantasy-football/, a top-level tab. Not localhost, not 127.0.0.1,
//      not this extension's own popup. The sender is Chrome's, not the page's.
//      (Or this worker's own autopilot run, which the live site alone can ask
//      for — see "Autopilot" below.)
//   2. THE SWITCH. chrome.storage.local "allowLineup" must be exactly true. Only
//      the popup sets it; a page cannot reach extension storage.
//   3. THE SHAPE. 1–4 moves, each a LINEUP move with whole-number slot ids
//      (1–20 for a request marked `full`: the site's "Auto-set best lineup",
//      2026-10-31, which must also leave a lineup the league's slots allow).
//   4. ONE AT A TIME. A second write while one is in flight is refused.
//   5. WHO HE IS. His ESPN member id, read from his own SWID cookie.
//   6. A FRESH READ of the league, made here, now.
//   7. HIS TEAM, THIS WEEK, THESE MEN, WHERE ESPN SAYS THEY ARE, NOT LOCKED.
//   8. ONE POST. No retry, ever: a request that timed out may have landed, and
//      sending it again is how a lineup gets changed twice.
//
// WHAT IS LEFT. While the switch is on, any script running on the live site's
// own pages can move his starters and bench for this week. That is the whole
// of it — the worst a compromised page can do is set a bad lineup he can put
// back on ESPN — and it is the risk he accepted by turning the switch on.

const WRITE_HOST = 'https://lm-api-writes.fantasy.espn.com';
const ALLOW_LINEUP_KEY = 'allowLineup';
const ALLOW_PICKUP_KEY = 'allowPickup';
const ALLOW_DROP_KEY = 'allowDrop';
const ALLOW_IR_KEY = 'allowIr';

/**
 * The only URL on the write host this extension can build. Same construction
 * as buildUrl, and the same proof at the end — it must be the transactions
 * endpoint of one league, and nothing else on that host.
 */
function writeUrl({ season, leagueId }) {
  const s = requireSeason(season);
  const id = requireLeagueId(leagueId);
  const path = `${API_PREFIX}seasons/${s}/segments/0/leagues/${id}/transactions/`;
  const url = new URL(path, WRITE_HOST);
  if (url.origin !== WRITE_HOST || url.pathname !== path || url.search || url.hash) {
    throw new Error('Refusing to build a write outside the transactions endpoint.');
  }
  return url.toString();
}

async function lineupSwitchOn() {
  const stored = await chrome.storage.local.get([ALLOW_LINEUP_KEY]);
  return stored[ALLOW_LINEUP_KEY] === true;
}

async function pickupSwitchOn() {
  const stored = await chrome.storage.local.get([ALLOW_PICKUP_KEY]);
  return stored[ALLOW_PICKUP_KEY] === true;
}

/**
 * His ESPN member id, from the SWID cookie. Asked for by the read host's URL:
 * the cookie belongs to .espn.com, so it is one of the cookies that URL is
 * sent, and the read host is a host this extension already has. Used to find
 * his team and as the request's memberId; never stored, never sent to the page.
 */
async function readSwid() {
  try {
    const cookie = await chrome.cookies.get({ url: `${READ_HOST}/`, name: 'SWID' });
    return LineupGuard.normalizeSwid(cookie && cookie.value);
  } catch {
    return null;
  }
}

/** One write at a time, whichever of the two it is. */
let writeInFlight = false;

/**
 * THE ONE PLACE A REQUEST LEAVES FOR THE WRITE HOST. `body` is what a guard's
 * `check` returned and nothing else; `outcome` is that guard's reading of
 * ESPN's answer. Sent once. Never retried: a request that timed out may have
 * landed.
 */
async function postTransaction(request, body, outcome) {
  let res;
  try {
    res = await fetch(writeUrl(request), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    // It may or may not have reached ESPN. Say which kind of not-knowing it
    // is and stop; whoever asked re-reads the roster to find out.
    return { ok: false, reason: err.name === 'TimeoutError' || err.name === 'AbortError' ? 'timeout' : 'network' };
  }
  let answer = null;
  try { answer = await res.json(); } catch { /* an unreadable answer is judged on its status */ }
  return outcome(res.status, answer);
}

/** The fresh league read a write is checked against. */
function readForWrite(request) {
  return espnFetch(
    leagueUrl({ season: request.season, leagueId: request.leagueId, views: ['mTeam', 'mRoster', 'mSettings'] }),
    null,
    { fresh: true }
  );
}

/**
 * Gates 2–8 of the lineup write. Whoever calls this has already answered gate
 * 1 (the live site's own message, or the autopilot run the live site set up).
 */
async function writeLineup(msg) {
  const no = (reason) => ({ ok: false, reason });

  if (!(await lineupSwitchOn())) return no('off');

  const parsed = LineupGuard.parseRequest(msg);
  if (!parsed.ok) return parsed;
  const request = parsed.request;

  if (writeInFlight) return no('busy');
  writeInFlight = true;
  try {
    const swid = await readSwid();
    if (!swid) return no('signed-out');

    const read = await readForWrite(request);
    // espnFetch gives the sign-in message for a 401, a 403, and a 200 that is
    // really ESPN's login page.
    if (!read.ok) return no(read.error === SIGN_IN_HELP ? 'signed-out' : 'read-failed');

    const checked = LineupGuard.check({ request, league: read.data, swid });
    if (!checked.ok) return checked;

    return await postTransaction(request, checked.body, LineupGuard.outcome);
  } finally {
    writeInFlight = false;
  }
}

async function setLineup(msg, sender) {
  if (!LineupGuard.senderIsLiveSite(sender)) return { ok: false, reason: 'origin' };
  return writeLineup(msg);
}

// ---------------------------------------------------------------------------
// The pickup write: one free agent into an open roster spot
// ---------------------------------------------------------------------------
//
// Allowed by Tim on 2026-11-30 (his words are at the top). The request shape,
// its five sources and what nobody could confirm are at the top of
// pickup-guard.js, with the list of everything it refuses.
//
// NO PAGE CAN ASK FOR THIS. There is no message that carries a player to add:
// the only caller is the autopilot run below, which chooses the player itself
// (autopilot.js `pickCandidate`) from reads it made itself. What a page can do
// is turn the asking on or off (AUTOPILOT_SET, the live site only) — and the
// popup's own switch must be on as well.
//
//   1. THE SWITCH. chrome.storage.local "allowPickup" must be exactly true.
//   2. THE SHAPE. Exactly one ADD item. Any DROP, a second item, a bid, any
//      other type or field is refused before anything is read.
//   3. ONE AT A TIME (shared with the lineup write).
//   4. WHO HE IS. His own SWID cookie.
//   5. A FRESH READ of the league, and of that one player, made here, now.
//   6. HIS TEAM, THIS WEEK, A SPOT OPEN, UNDER THE LIMIT, A FREE AGENT NOW.
//   7. ONE POST. No retry, ever.

async function addFreeAgent(msg) {
  const no = (reason) => ({ ok: false, reason });

  const allowed = await pickupSwitchOn();
  if (!allowed) return no('off');

  const parsed = PickupGuard.parseRequest(msg);
  if (!parsed.ok) return parsed;
  const request = parsed.request;

  if (writeInFlight) return no('busy');
  writeInFlight = true;
  try {
    const swid = await readSwid();
    if (!swid) return no('signed-out');

    const read = await readForWrite(request);
    if (!read.ok) return no(read.error === SIGN_IN_HELP ? 'signed-out' : 'read-failed');

    // That one player, as ESPN has them this second: status, team, lock.
    const one = await espnFetch(
      leagueUrl({ season: request.season, leagueId: request.leagueId, views: ['kona_player_info'], scoringPeriodId: request.week }),
      { players: { filterIds: { value: [request.playerId] } } },
      { fresh: true }
    );
    if (!one.ok) return no(one.error === SIGN_IN_HELP ? 'signed-out' : 'read-failed');
    const player = ((one.data && one.data.players) || []).find((p) => p && p.player && p.player.id === request.playerId) || null;

    const checked = PickupGuard.check({ request, league: read.data, player, swid, allowed });
    if (!checked.ok) return checked;

    return await postTransaction(request, checked.body, PickupGuard.outcome);
  } finally {
    writeInFlight = false;
  }
}

// ---------------------------------------------------------------------------
// The IR move and the drop (Tim, 2026-11-30: "If a player is out for the
// season, no-doubt, automatically drop them. Think of other obvious decisions
// that might be able to be automated.")
// ---------------------------------------------------------------------------
//
// Like the pickup: NO PAGE CAN ASK FOR EITHER. No message carries a player to
// move or to drop; the only caller is the autopilot run below, which chooses
// from reads it made itself, and each has its own switch in the popup.
// ir-guard.js and drop-guard.js hold the rules, their sources and what nobody
// could confirm.

async function switchOn(key) {
  const stored = await chrome.storage.local.get([key]);
  return stored[key] === true;
}

/** One player into the IR slot, or a healthy one out of it to the bench. */
async function moveIr(msg) {
  const no = (reason) => ({ ok: false, reason });
  const allowed = await switchOn(ALLOW_IR_KEY);
  if (!allowed) return no('off');
  const parsed = IrGuard.parseRequest(msg);
  if (!parsed.ok) return parsed;
  const request = parsed.request;
  if (writeInFlight) return no('busy');
  writeInFlight = true;
  try {
    const swid = await readSwid();
    if (!swid) return no('signed-out');
    const read = await readForWrite(request);
    if (!read.ok) return no(read.error === SIGN_IN_HELP ? 'signed-out' : 'read-failed');
    const checked = IrGuard.check({ request, league: read.data, swid, allowed });
    if (!checked.ok) return checked;
    return await postTransaction(request, checked.body, IrGuard.outcome);
  } finally {
    writeInFlight = false;
  }
}

/**
 * What "out for the season, no doubt" is judged on, read now: ESPN's
 * projection for him in every week left (a read of each), ESPN's own word on
 * the injury (kona_playercard), and the NFL kickoffs. null when a read fails.
 */
async function dropProof(cfg, league, playerId) {
  const proj = {};
  for (const w of DropGuard.weeksLeft(league)) {
    let data = league;
    if (w !== league.scoringPeriodId) {
      const res = await espnFetch(leagueUrl({
        season: cfg.season, leagueId: cfg.leagueId, views: ['mRoster'], scoringPeriodId: w, rosterForTeamId: cfg.teamId,
      }), null, { fresh: true });
      if (!res.ok) return null;
      data = res.data;
    }
    const row = Autopilot.rosterOf(data, cfg.teamId, w).find((p) => p.playerId === playerId);
    proj[w] = row ? row.projected : null;
  }
  const card = await espnFetch(
    leagueUrl({ season: cfg.season, leagueId: cfg.leagueId, views: ['kona_playercard'] }),
    { players: { filterIds: { value: [playerId] } } },
    { fresh: true }
  );
  if (!card.ok) return null;
  const entry = ((card.data && card.data.players) || []).find((e) => e && e.player && e.player.id === playerId) || null;
  const pro = await espnFetch(seasonUrl({ season: cfg.season, view: 'proTeamSchedules_wl' }));
  return {
    proj,
    details: FFInjuryCore.parseInjuryDetails(entry),
    kick: pro.ok ? Autopilot.parsePro(pro.data).kick : null,
  };
}

/**
 * Drop one player who is out for the season. `firstSeenAt` is the worker's own
 * record of the first reading on which every fact held. `sent: true` on
 * the answer means a request left for ESPN.
 */
async function dropPlayer(msg, firstSeenAt) {
  const no = (reason) => ({ ok: false, reason });
  const allowed = await switchOn(ALLOW_DROP_KEY);
  if (!allowed) return no('off');
  const parsed = DropGuard.parseRequest(msg);
  if (!parsed.ok) return parsed;
  const request = parsed.request;
  if (writeInFlight) return no('busy');
  writeInFlight = true;
  try {
    const swid = await readSwid();
    if (!swid) return no('signed-out');
    const read = await readForWrite(request);
    if (!read.ok) return no(read.error === SIGN_IN_HELP ? 'signed-out' : 'read-failed');
    const proof = await dropProof(request, read.data, request.playerId);
    if (!proof) return no('read-failed');
    const checked = DropGuard.check({ request, league: read.data, swid, allowed, ...proof, firstSeenAt, now: Date.now() });
    if (!checked.ok) return checked;
    return { ...(await postTransaction(request, checked.body, DropGuard.outcome)), sent: true };
  } finally {
    writeInFlight = false;
  }
}

/** "May this page press the button?" — the switch is on AND it is the live site. */
async function canSetLineup(sender) {
  const allowed = LineupGuard.senderIsLiveSite(sender) && (await lineupSwitchOn());
  return { ok: true, data: { allowed } };
}

// ---------------------------------------------------------------------------
// Autopilot: the four decisions, run from here with no site tab open
// ---------------------------------------------------------------------------
//
// Tim, 2026-11-30 (his words are at the top). docs/autopilot-plan.md.
//
// WHO TURNS IT ON. Two parties, and both are needed for each decision:
//   - the SITE ASKS: Notifications > Autopilot, sent here as AUTOPILOT_SET by
//     the live site's top-level tab alone (never localhost, never the popup);
//   - the EXTENSION ALLOWS: the popup's own switch for that decision.
// Asked for but not allowed is PRACTICE (0.7.0, practice.js): the move is
// written down and nothing is sent. Not asked for: nothing runs, and with
// nothing asked for the alarms are taken down.
//
// WHEN IT RUNS (autopilot.js): 10 and 2 minutes before every kickoff this week
// at which one of his players plays; every 30 minutes; and when a page of the
// site loads (AUTOPILOT_RUN). The alarms are Chrome's, so they ring with every
// tab closed while the browser runs — and they are made again from what is in
// chrome.storage.local every time this worker wakes, because a worker's own
// memory does not outlive it.
//
// WHAT A RUN DOES. One read of his own roster. Then, each only if it is on, in
// this order, one write at a time, the roster read again after every write:
//   IR moves  at most one (ir-guard.js `plan`);
//   the drop  at most one a day, and only on the second reading a day apart
//             that proves it (drop-guard.js);
//   pickups   if a roster spot is open: the Value scan, at most one add
//             (pickup-guard.js);
//   lineups   the site's own rule (lineup-core.js `runAutoLineup`), through
//             writeLineup like any other lineup change.
// Nothing is retried; what happened is kept for the page to show.

const AP_KEY = 'autopilot';
const AP_MIRROR = 'siteMirror';

async function apLoad() {
  const got = await chrome.storage.local.get([AP_KEY]);
  return Autopilot.cleanState(got[AP_KEY]);
}

function apSave(state) {
  return chrome.storage.local.set({ [AP_KEY]: state });
}

/** The popup's switches, one per decision. */
const AP_SWITCH = { lineups: ALLOW_LINEUP_KEY, pickups: ALLOW_PICKUP_KEY, drops: ALLOW_DROP_KEY, ir: ALLOW_IR_KEY };
async function apSwitches() {
  const s = await chrome.storage.local.get(Object.values(AP_SWITCH));
  return Object.fromEntries(Object.entries(AP_SWITCH).map(([d, key]) => [d, s[key] === true]));
}

/** Which decisions run: asked for by the site AND allowed in the popup. */
function apOn(state, allow) {
  const set = Boolean(state.cfg);
  return Object.fromEntries(Autopilot.DECISIONS.map((d) => [d, set && state.ask[d] === true && allow[d] === true]));
}

/** Which decisions are only practised: asked for by the site, NOT allowed in the popup. Never one of `apOn`'s. */
function apPractice(state, allow) {
  const set = Boolean(state.cfg);
  return Object.fromEntries(Autopilot.DECISIONS.map((d) => [d, set && state.ask[d] === true && allow[d] !== true]));
}

/** Does anything run at all, for real or in practice? (Then the alarms are up.) */
function apAny(state, allow) {
  return [apOn(state, allow), apPractice(state, allow)].some((m) => Object.values(m).some(Boolean));
}

/**
 * The readings of the mode a drop is NOT in are forgotten: practice's while
 * drops are allowed, the real ones while they are not. So a real drop always
 * has its two readings, a day apart, after the permission was turned on.
 */
function apDropReadings(state, allow) {
  if (allow.drops === true) {
    Practice.clearDrops(state.practice);
  } else {
    state.seen = {};
    state.looked = {};
  }
}

// One run at a time: a second waits for the first, so two never read and write
// the kept state across each other.
let apChain = Promise.resolve();
function apQueue(job) {
  const next = apChain.then(job, job);
  apChain = next.then(() => undefined, () => undefined);
  return next;
}

/**
 * Make Chrome's alarms match what is kept: the slow repeat and the kickoff
 * alarms still ahead while anything is on, none of ours otherwise. An alarm
 * already held is left alone (re-making the repeat would restart its clock).
 */
async function apAlarms(state, on) {
  if (!chrome.alarms) return;
  const want = new Map();
  if (on) {
    want.set(Autopilot.TICK_NAME, { periodInMinutes: Autopilot.TICK_MINUTES });
    const kickoffs = (state.plan && state.plan.kickoffs) || [];
    for (const a of Autopilot.alarmPlan({ kickoffs, now: Date.now() })) want.set(a.name, { when: a.when });
  }
  const held = new Set();
  for (const a of (await chrome.alarms.getAll()) || []) {
    if (!a || !Autopilot.isOurAlarm(a.name)) continue;
    if (want.has(a.name)) held.add(a.name);
    else await chrome.alarms.clear(a.name);
  }
  for (const [name, info] of want) if (!held.has(name)) await chrome.alarms.create(name, info);
}

/** This week's kickoffs and the bye weeks (read at most every six hours), then the times his own players kick off. */
async function apPlan(state, league, week, now) {
  const p = state.plan;
  const stale = !p || p.week !== week || !p.kick || !(now - p.madeAt >= 0 && now - p.madeAt < Autopilot.PLAN_MAX_AGE_MS);
  if (stale) {
    const res = await espnFetch(seasonUrl({ season: state.cfg.season, view: 'proTeamSchedules_wl' }));
    if (res.ok) {
      const pro = Autopilot.parsePro(res.data);
      const kick = {};
      for (const [id, byWeek] of Object.entries(pro.kick)) if (byWeek[week]) kick[id] = { [week]: byWeek[week] };
      state.plan = { week, madeAt: now, kick, byes: pro.byes, kickoffs: [] };
    } else if (!p || p.week !== week) {
      // Not known: no kickoff alarms this time. The slow repeat asks again.
      state.plan = null;
    }
  }
  if (state.plan) {
    state.plan.kickoffs = Autopilot.kickoffTimes({
      players: Autopilot.rosterOf(league, state.cfg.teamId, week), kick: state.plan.kick, week,
    });
  }
}

/** The Value lines the site froze, from its mirror in this extension's storage. null when there are none. */
async function apBase(cfg) {
  try {
    const got = await chrome.storage.local.get([AP_MIRROR]);
    const keys = got[AP_MIRROR] && got[AP_MIRROR].keys;
    const base = JSON.parse((keys && keys[`ff.value.${cfg.leagueId}-${cfg.season}`]) || 'null');
    return FFValueCore.isBase(base) && Object.keys(base.lines).length ? base : null;
  } catch {
    return null;
  }
}

/** His squad's projections for one later week: `{ playerId: projection }`, or null. */
async function apRosterWeek(cfg, week) {
  const res = await espnFetch(leagueUrl({
    season: cfg.season, leagueId: cfg.leagueId, views: ['mRoster'], scoringPeriodId: week, rosterForTeamId: cfg.teamId,
  }));
  if (!res.ok) return null;
  const out = {};
  for (const p of Autopilot.rosterOf(res.data, cfg.teamId, week)) out[p.playerId] = p.projected;
  return out;
}

/** The wire for one week, most owned first: `wireOf` rows, or null. */
async function apWireWeek(cfg, week, fresh) {
  const res = await espnFetch(
    leagueUrl({ season: cfg.season, leagueId: cfg.leagueId, views: ['kona_player_info'], scoringPeriodId: week }),
    {
      players: {
        filterStatus: { value: ['FREEAGENT', 'WAIVERS'] },
        limit: Autopilot.WIRE_LIMIT,
        sortPercOwned: { sortPriority: 1, sortAsc: false },
      },
    },
    { fresh: fresh === true }
  );
  return res.ok ? Autopilot.wireOf(res.data, week) : null;
}

/**
 * The Value scan: reads only. What it keeps between runs (`future`) is the
 * caller's own, so practice and the real run never share it.
 * @returns {Promise<{found?:Object, future?:Object, reason?:string}>}
 */
async function apScan({ cfg, league, week, now, plan, future, skip: barred }) {
  const skip = (reason) => ({ reason });
  const base = await apBase(cfg);
  if (!base) return skip('no-lines');
  const weeks = Autopilot.weeksLeft(league);
  if (!weeks.length || !plan) return skip('read-failed');

  const roster = Autopilot.rosterOf(league, cfg.teamId, week);
  const sig = roster.map((p) => p.playerId).sort((a, b) => a - b).join(',');
  // Later weeks' projections move slowly: kept for six hours, for this squad.
  const kept = future && future.sig === sig && future.week === week
    && now - future.madeAt >= 0 && now - future.madeAt < Autopilot.PLAN_MAX_AGE_MS
    && weeks.slice(1).every((w) => future.weeks && future.weeks[w]);
  if (!kept) {
    future = { sig, week, madeAt: now, weeks: {} };
    for (const w of weeks.slice(1)) {
      const [squad, wire] = await Promise.all([apRosterWeek(cfg, w), apWireWeek(cfg, w, false)]);
      if (!squad || !wire) return skip('read-failed');
      const proj = {};
      for (const m of wire) proj[m.playerId] = m.projected;
      future.weeks[w] = { squad, wire: proj };
    }
  }
  // Who is a free agent is this week's question, asked now.
  const wireNow = await apWireWeek(cfg, week, true);
  if (!wireNow) return { reason: 'read-failed', future };

  const rosterWeeks = {};
  for (const p of roster) {
    const byWeek = { [week]: p.projected };
    for (const w of weeks.slice(1)) byWeek[w] = future.weeks[w].squad[p.playerId] ?? null;
    rosterWeeks[p.playerId] = byWeek;
  }
  const wire = wireNow.map((m) => {
    const byWeek = { [week]: m.projected };
    for (const w of weeks.slice(1)) byWeek[w] = future.weeks[w].wire[m.playerId] ?? null;
    return { ...m, byWeek };
  });

  const found = Autopilot.pickCandidate({
    base, weeks, week, byes: plan.byes, slots: Autopilot.slotsOf(league), roster, rosterWeeks, wire, skip: barred,
  });
  return { found, future };
}

/** The pickup decision for one run. Never throws past its caller's catch. */
async function apPickup(state, league, week, now, { force }) {
  const cfg = state.cfg;
  const skip = (reason) => ({ act: 'skip', reason });

  // The cheap gates first, off the read in hand: no spot, no scan.
  const swid = await readSwid();
  if (!swid) return skip('signed-out');
  const mine = PickupGuard.teamOf(league, cfg.teamId, swid);
  if (!mine) return skip('not-your-team');
  const spots = PickupGuard.freeSpots(league, mine.team);
  if (!(spots > 0)) { state.waiting = []; return skip('no-spot'); }
  if (PickupGuard.limitReached(league, mine.team) !== false) return skip('limit');
  if (mine.team.isTransactionLocked !== false) return skip('locked-team');
  if (!force && now - state.scanAt >= 0 && now - state.scanAt < Autopilot.SCAN_EVERY_MS) return skip('recent');
  state.scanAt = now;

  const refused = state.refused && state.refused.week === week && Array.isArray(state.refused.ids) ? state.refused.ids : [];
  const scan = await apScan({ cfg, league, week, now, plan: state.plan, future: state.future, skip: refused });
  if (scan.future) state.future = scan.future;
  if (!scan.found) return skip(scan.reason);
  const found = scan.found;
  state.waiting = found.waiting;
  const pick = found.pick;
  if (!pick) return { act: 'none' };

  // ONE add, the best one. Everything about it is checked again in addFreeAgent.
  const res = await addFreeAgent({
    leagueId: cfg.leagueId, season: cfg.season, week, teamId: cfg.teamId,
    items: [{ type: 'ADD', playerId: pick.playerId }],
  });
  const entry = { at: now, week, playerId: pick.playerId, name: pick.name, position: pick.position, value: pick.value, ok: res.ok === true };
  if (!entry.ok) entry.reason = res.reason || 'unknown';
  state.pickups = Autopilot.historyAdd(state.pickups, entry);
  if (!entry.ok) {
    // Not tried again this week: a refusal is an answer, and a timeout may have landed.
    state.refused = { week, ids: [...refused, pick.playerId] };
    return { act: 'failed', reason: entry.reason, playerId: pick.playerId };
  }
  return { act: 'added', playerId: pick.playerId, name: pick.name, value: pick.value };
}

/** The IR decision for one run: at most one move (ir-guard.js `plan`). */
async function apIr(state, league, week, now) {
  const cfg = state.cfg;
  const refused = state.irRefused && state.irRefused.week === week && Array.isArray(state.irRefused.ids) ? state.irRefused.ids : [];
  const found = IrGuard.plan({ league, teamId: cfg.teamId, skip: refused });
  state.stuck = found.stuck;
  const m = found.move;
  if (!m) return { act: 'none' };
  const res = await moveIr({
    leagueId: cfg.leagueId, season: cfg.season, week, teamId: cfg.teamId,
    items: [{ type: 'IR', playerId: m.playerId, toSlotId: m.toSlotId }],
  });
  const row = Autopilot.rosterOf(league, cfg.teamId, week).find((p) => p.playerId === m.playerId);
  const entry = { at: now, week, playerId: m.playerId, name: m.name, position: row ? row.position : '', kind: m.kind, ok: res.ok === true };
  if (!entry.ok) entry.reason = res.reason || 'unknown';
  state.irMoves = Autopilot.historyAdd(state.irMoves, entry);
  if (!entry.ok) {
    state.irRefused = { week, ids: [...refused, m.playerId] };
    return { act: 'failed', reason: entry.reason, playerId: m.playerId };
  }
  // The lineup rule's memory follows: this was autopilot's move, not his edit.
  const mem = state.memory;
  if (mem && mem.v === 1 && Number(mem.week) === week) {
    for (const kept of [mem.lineup, mem.tried]) if (kept && typeof kept === 'object') kept[m.playerId] = m.toSlotId;
  }
  return { act: 'moved', playerId: m.playerId, kind: m.kind };
}

/** A reading that takes back "out for the season": the day starts over. */
const DROP_UNPROVEN = new Set(['not-out', 'has-projection', 'may-return']);

/**
 * The drop decision for one run. One listed player is looked into (each at
 * most once a day). The FIRST reading on which every fact holds only notes the
 * time; a drop is sent on a later reading, a day or more after, on which every
 * fact holds again. Never more than one drop a day; a player ESPN refused to
 * drop is not tried again.
 */
async function apDrop(state, league, week, now) {
  const cfg = state.cfg;
  const listed = Autopilot.outListed(league, cfg.teamId, week);
  const ids = listed.map((p) => p.playerId);
  state.seen = Autopilot.seenKeep(state.seen, ids, now);
  state.looked = Autopilot.seenKeep(state.looked, ids, now);
  state.noDrop = state.noDrop.filter((id) => ids.includes(id));
  state.looksOut = state.looksOut.filter((h) => h && ids.includes(h.playerId));
  if (now - state.dropAt >= 0 && now - state.dropAt < DropGuard.WAIT_MS) return { act: 'skip', reason: 'recent' };
  const p = Autopilot.dropLook({ listed, looked: state.looked, now, every: DropGuard.WAIT_MS, skip: state.noDrop });
  if (!p) return { act: 'none' };
  const id = p.playerId;
  state.looked[id] = now;
  const firstSeenAt = state.seen[id];
  const unproven = (reason) => {
    if (DROP_UNPROVEN.has(reason)) {
      delete state.seen[id];
      state.looksOut = state.looksOut.filter((h) => h.playerId !== id);
    }
    return { act: 'none', reason, playerId: id };
  };

  const keeper = DropGuard.keeperLeague(league);
  if (firstSeenAt === undefined || keeper) {
    // A reading with no write: the first one, or any in a keeper league.
    const proof = await dropProof(cfg, league, id);
    const team = league.teams.find((t) => t && t.id === cfg.teamId);
    const e = team && team.roster.entries.find((x) => x && x.playerId === id);
    if (!proof || !e || !e.playerPoolEntry) return unproven('read-failed');
    const facts = DropGuard.facts({ player: e.playerPoolEntry.player, weeks: DropGuard.weeksLeft(league), ...proof });
    if (!facts.ok) return unproven(facts.reason);
    if (firstSeenAt === undefined) {
      state.seen[id] = now;
      return { act: 'seen', playerId: id };
    }
    // Never dropped in a keeper league: said instead, on the same two readings.
    const out = now - firstSeenAt >= DropGuard.WAIT_MS;
    if (out && !state.looksOut.some((h) => h.playerId === id)) state.looksOut.push({ playerId: id, name: p.name, position: p.position });
    return { act: 'keeper', playerId: id, out };
  }

  const res = await dropPlayer({
    leagueId: cfg.leagueId, season: cfg.season, week, teamId: cfg.teamId, items: [{ type: 'DROP', playerId: id }],
  }, firstSeenAt);
  // Refused before anything was sent (projected again, a return date, locked...): nothing happened.
  if (!res.sent) return unproven(res.reason);
  state.dropAt = now;
  const entry = { at: now, week, playerId: id, name: p.name, position: p.position, ok: res.ok === true };
  if (!entry.ok) entry.reason = res.reason || 'unknown';
  state.drops = Autopilot.historyAdd(state.drops, entry);
  if (entry.ok) {
    delete state.seen[id];
    delete state.looked[id];
    return { act: 'dropped', playerId: id, name: p.name };
  }
  state.noDrop.push(id);
  return { act: 'failed', reason: entry.reason, playerId: id };
}

/** The lineup decision for one run: the site's own rule, with this worker's reads and write. */
function apLineup(state, league, week, now) {
  const cfg = state.cfg;
  const kick = (state.plan && state.plan.kick) || {};
  return FFLineupCore.runAutoLineup({
    cfg,
    on: true,
    now,
    // The two-minute spacing was judged in apRun, with the pickup's.
    force: true,
    canWrite: () => lineupSwitchOn(),
    readWeek: async () => ({
      week,
      players: Autopilot.rosterOf(league, cfg.teamId, week),
      slots: Autopilot.slotsOf(league),
      byes: (state.plan && state.plan.byes) || null,
      isLocked: (p) => p.locked === true || Boolean(kick[p.proTeamId] && kick[p.proTeamId][week] <= now),
    }),
    setLineup: (req) => writeLineup({
      type: 'SET_LINEUP',
      leagueId: String(req.leagueId),
      season: req.season,
      week: req.week,
      teamId: req.teamId,
      full: true,
      moves: req.moves.map((m) => ({ type: 'LINEUP', playerId: m.playerId, fromSlotId: m.fromSlotId, toSlotId: m.toSlotId })),
    }),
    store: { get: () => state.memory, set: (key, rec) => { state.memory = rec; } },
  });
}

/**
 * The decisions only practised, after the real ones. Hands practice.js the
 * practice state, the log, and READS: nothing that writes, and no other part
 * of what is kept (the refusals are copies).
 */
async function apPractise(state, league, week, now, { practice, due, force }) {
  const cfg = state.cfg;
  const plan = state.plan;
  const ids = (kept) => (kept && kept.week === week && Array.isArray(kept.ids) ? [...kept.ids] : []);
  try {
    return await Practice.run({
      p: state.practice, log: state.log, on: practice, due, force, cfg, league, week, now, plan,
      reads: {
        swid: readSwid,
        scan: ({ future, skip }) => apScan({ cfg, league, week, now, plan, future, skip }),
        proof: (playerId) => dropProof(cfg, league, playerId),
        player: async (playerId) => {
          const one = await espnFetch(
            leagueUrl({ season: cfg.season, leagueId: cfg.leagueId, views: ['kona_player_info'], scoringPeriodId: week }),
            { players: { filterIds: { value: [playerId] } } },
            { fresh: true }
          );
          return ((one.ok && one.data && one.data.players) || []).find((x) => x && x.player && x.player.id === playerId) || null;
        },
      },
      refused: { ir: ids(state.irRefused), pickups: ids(state.refused), drops: [...state.noDrop] },
    });
  } catch {
    return { act: 'skip', reason: 'error' };
  }
}

/** A finished week's lineup rows get their points: one read of that week's scores, once. */
async function apScore(state, week) {
  const cfg = state.cfg;
  const w = Practice.weekToScore(state.log, cfg, week);
  if (w === null) return;
  const res = await espnFetch(leagueUrl({
    season: cfg.season, leagueId: cfg.leagueId, views: ['mRoster'], scoringPeriodId: w, rosterForTeamId: cfg.teamId,
  }), null, { fresh: true });
  if (!res.ok) return;
  Practice.score(state.log, {
    cfg, week: w, actuals: Practice.actualsOf(res.data, cfg.teamId, w), byes: (state.plan && state.plan.byes) || null,
  });
}

/**
 * ONE RUN. `force`: the site's switch was just turned on. `alarm`: a kickoff
 * alarm rang. Either skips the two-minute spacing between checks.
 */
async function apRun({ force = false, alarm = false } = {}) {
  const state = await apLoad();
  // Fixed here for the whole run: what is practice stays practice (it holds
  // nothing that could write), and every real write asks its switch again.
  const allow = await apSwitches();
  const on = apOn(state, allow);
  const practice = apPractice(state, allow);
  apDropReadings(state, allow);
  if (!apAny(state, allow)) {
    await apAlarms(state, false);
    return { act: 'off' };
  }
  const cfg = state.cfg;
  const now = Date.now();
  const urgent = force || alarm;
  const recent = (at) => Number.isFinite(at) && now - at >= 0 && now - at < FFLineupCore.CHECK_EVERY_MS;
  const lineupDue = on.lineups && (urgent || !recent(state.memory && state.memory.checkedAt));
  // The roster decisions (IR moves, the drop, the pickup) share one spacing.
  const rosterDue = (on.ir || on.drops || on.pickups) && (urgent || !recent(state.pickAt));
  const due = {
    lineups: practice.lineups && (urgent || !recent(state.practice.lineupAt)),
    roster: (practice.ir || practice.drops || practice.pickups) && (urgent || !recent(state.practice.at)),
  };
  if (!lineupDue && !rosterDue && !due.lineups && !due.roster) {
    await apAlarms(state, true);
    return { act: 'skip', reason: 'recent' };
  }

  const read = async () => {
    const res = await espnFetch(
      leagueUrl({ season: cfg.season, leagueId: cfg.leagueId, views: ['mTeam', 'mRoster', 'mSettings'], rosterForTeamId: cfg.teamId }),
      null,
      { fresh: true }
    );
    const d = res.ok ? res.data : null;
    return d && Number.isInteger(d.scoringPeriodId) && d.seasonId === cfg.season && Array.isArray(d.teams) ? d : null;
  };

  const out = { act: 'ran' };
  let league = await read();
  if (!league) {
    await apAlarms(state, true);
    return { act: 'skip', reason: 'no-read' };
  }
  const week = league.scoringPeriodId;
  await apPlan(state, league, week, now);

  // IR moves -> the drop -> the pickup -> the lineup. One write at a time, and
  // after each one the roster is read again: the next rule sees what ESPN has.
  let wrote = false;
  const again = async () => {
    wrote = true;
    league = await read();
    if (league) await apPlan(state, league, week, now);
  };
  if (rosterDue) {
    state.pickAt = now;
    if (on.ir) {
      try { out.ir = await apIr(state, league, week, now); } catch { out.ir = { act: 'skip', reason: 'error' }; }
      if (out.ir.act === 'moved') await again();
    }
    if (on.drops && league) {
      try { out.drop = await apDrop(state, league, week, now); } catch { out.drop = { act: 'skip', reason: 'error' }; }
      if (out.drop.act === 'dropped') await again();
    }
    if (on.pickups && league) {
      try { out.pickup = await apPickup(state, league, week, now, { force }); } catch { out.pickup = { act: 'skip', reason: 'error' }; }
      if (out.pickup.act === 'added') await again();
    }
  }
  if (on.lineups && league && (lineupDue || wrote)) {
    try { out.lineup = await apLineup(state, league, week, now); } catch { out.lineup = { act: 'skip', reason: 'error' }; }
    try {
      if (out.lineup.act === 'set' || out.lineup.act === 'failed') {
        Practice.noteRealLineup(state.log, {
          cfg, week, now, act: out.lineup.act, reason: out.lineup.reason, moves: out.lineup.moves,
          players: Autopilot.rosterOf(league, cfg.teamId, week), byes: (state.plan && state.plan.byes) || null,
        });
      }
    } catch { /* the log is never the run's problem */ }
  }

  // What really happened is kept before anything below reads ESPN again.
  await apSave(state);
  if (league && (due.lineups || due.roster)) out.practice = await apPractise(state, league, week, now, { practice, due, force });
  try { await apScore(state, week); } catch { /* asked again on the next run */ }
  await apSave(state);
  await apAlarms(state, true);
  return out;
}

/** What the live site is shown: the switches, and what the last runs did. No SWID, no cookie. */
async function apView(state) {
  const allow = await apSwitches();
  // Who waits, is stuck or looks out is the real run's news: not while it is not allowed.
  const news = (d, list) => (allow[d] ? list : []);
  const next = Autopilot.alarmPlan({ kickoffs: (state.plan && state.plan.kickoffs) || [], now: Date.now() })[0];
  return {
    // Which league and team this is about: the page sent it, and shows nothing kept for another.
    cfg: state.cfg ? { leagueId: String(state.cfg.leagueId), season: state.cfg.season, teamId: state.cfg.teamId } : null,
    allow,
    ask: state.ask,
    memory: state.memory,
    pickups: state.pickups,
    waiting: news('pickups', state.waiting),
    drops: state.drops,
    looksOut: news('drops', state.looksOut),
    irMoves: state.irMoves,
    stuck: news('ir', state.stuck),
    // Practice rows and the lineups really set, with their points (practice.js).
    log: Practice.viewOf(state.log, state.cfg),
    week: state.plan ? state.plan.week : null,
    next: next ? next.when : null,
  };
}

/** The live site says which league and team, and which decisions it asks for. */
async function autopilotSet(msg, sender) {
  if (!LineupGuard.senderIsLiveSite(sender)) return { ok: false, reason: 'origin' };
  const parsed = Autopilot.parseSet(msg);
  if (!parsed.ok) return parsed;
  return apQueue(async () => {
    let state = await apLoad();
    if (!Autopilot.sameCfg(state.cfg, parsed.cfg)) {
      // A league that asks for nothing never takes the place of the one that
      // is running (he opened another league's page): told so, nothing kept.
      const asks = Object.values(parsed.ask).some(Boolean);
      if (state.cfg && !asks) return { ok: true, data: await apView({ ...Autopilot.cleanState(null), cfg: parsed.cfg }) };
      // Another league, season or team: nothing kept for the old one carries over.
      // (The log is per league and team: it stays, and is shown only for its own.)
      state = { ...Autopilot.cleanState(null), cfg: parsed.cfg, log: state.log };
    }
    state.ask = parsed.ask;
    state.memory = Autopilot.newerMemory(state.memory, parsed.memory);
    await apSave(state);
    await apAlarms(state, apAny(state, await apSwitches()));
    return { ok: true, data: await apView(state) };
  });
}

/** A page of the live site loaded (or its switch was just turned on): run now. */
async function autopilotRun(msg, sender) {
  if (!LineupGuard.senderIsLiveSite(sender)) return { ok: false, reason: 'origin' };
  return apQueue(async () => {
    const result = await apRun({ force: msg.force === true });
    return { ok: true, data: { result, ...(await apView(await apLoad())) } };
  });
}

async function autopilotState(sender) {
  if (!LineupGuard.senderIsLiveSite(sender)) return { ok: false, reason: 'origin' };
  return { ok: true, data: await apView(await apLoad()) };
}

/** The worker woke (install, browser start, an alarm, a message): put the alarms back from what is kept. */
function apWake() {
  return apQueue(async () => {
    const state = await apLoad();
    await apAlarms(state, apAny(state, await apSwitches()));
  }).catch(() => {});
}

// Registered synchronously at the top level, which MV3 requires. (The guards
// are for a browser with no alarms API: everything else here still works.)
if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm || !Autopilot.isOurAlarm(alarm.name)) return;
    apQueue(() => apRun({ alarm: Autopilot.isKickAlarm(alarm.name) })).catch(() => {});
  });
}
if (chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(() => { apWake(); });
if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(() => { apWake(); });
// A popup switch turned on or off: the alarms follow at once.
if (chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes || !Object.values(AP_SWITCH).some((key) => key in changes)) return;
    // The drop permission moved, either way: every drop reading starts over.
    if (ALLOW_DROP_KEY in changes) {
      apQueue(async () => {
        const state = await apLoad();
        Practice.clearDrops(state.practice);
        state.seen = {};
        state.looked = {};
        await apSave(state);
      }).catch(() => {});
    }
    apWake();
  });
}
apWake();

const HANDLERS = {
  PING: async () => ({ ok: true, data: { version: chrome.runtime.getManifest().version } }),

  /** Lets the site pick up the league ID entered in the popup. */
  GET_CONFIG: async () => {
    const { leagueId } = await chrome.storage.local.get(['leagueId']);
    return { ok: true, data: { leagueId: leagueId || null } };
  },

  PROBE: async (msg) => probe(msg),

  LEAGUE: async (msg) => espnFetch(
    leagueUrl({
      season: msg.season,
      leagueId: msg.leagueId,
      views: msg.views,
      scoringPeriodId: msg.scoringPeriodId,
    }),
    msg.filter
  ),

  SEASON: async (msg) => espnFetch(seasonUrl({ season: msg.season, view: msg.view })),

  COMMUNICATION: async (msg) => espnFetch(
    communicationUrl({ season: msg.season, leagueId: msg.leagueId, view: msg.view }),
    msg.filter
  ),

  STAGE_TRADE: async (msg) => stageTrade(msg),

  TAKE_STAGED_TRADE: async (msg) => takeStagedTrade(msg),

  SET_LINEUP: async (msg, sender) => setLineup(msg, sender),

  CAN_SET_LINEUP: async (msg, sender) => canSetLineup(sender),

  AUTOPILOT_SET: async (msg, sender) => autopilotSet(msg, sender),

  AUTOPILOT_RUN: async (msg, sender) => autopilotRun(msg, sender),

  AUTOPILOT_STATE: async (msg, sender) => autopilotState(sender),
};

/**
 * Who may ask for what.
 *
 * Everything defaults to the site's allowed scopes. TAKE_STAGED_TRADE is the
 * one exception: it is asked for by our content script on ESPN's trade page,
 * which is NOT an allowed site origin and must never become one — a page on
 * espn.com can reach the bridge only for this, and this returns a note we put
 * there ourselves minutes ago.
 *
 * The reverse matters just as much: STAGE_TRADE is deliberately absent from
 * this table, so espn.com cannot stage anything.
 */
const ESPN_ONLY = new Set(['TAKE_STAGED_TRADE']);

function senderMayAsk(type, sender) {
  if (ESPN_ONLY.has(type)) {
    // Must be a real tab on ESPN's own origin — not the popup, not the site.
    //
    // Worth being clear about what this does and does not admit. ESPN's own
    // page scripts cannot reach here at all: a web page can only call
    // chrome.runtime.sendMessage if the manifest lists it under
    // externally_connectable, and this manifest has no such key. So the only
    // thing that can arrive with sender.id === our id and this origin is OUR
    // content script, which the manifest runs on the trade path alone.
    return Boolean(sender.tab) && sender.origin === TRADE_ORIGIN;
  }
  const fromExtension = sender.url?.startsWith(chrome.runtime.getURL(''));
  return Boolean(fromExtension) || senderIsSite(sender);
}

// Registered synchronously at the top level, which MV3 requires.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only our own popup, or a page we explicitly trust, may drive this.
  //
  // A write must NOT simply join this table: any page in an allowed scope could
  // then drop players or send trades. The one write a page can ask for —
  // SET_LINEUP, allowed by Tim on 2026-10-11, "Yes, lineup only" — passes this
  // gate like any other request and is then held to its own, much narrower one
  // inside setLineup: the live site alone (never localhost, never the popup),
  // and only after he has turned the switch on in the popup, which is the
  // confirmation this comment always asked for. The pickup (2026-11-30) is not
  // in this table at all: no message carries a player to add. Any further
  // write needs the same: his yes, and a gate of its own. Staging a trade is not a write — see the block
  // above it — and is the only thing here any espn.com page may touch at all.
  if (sender.id !== chrome.runtime.id) return false;
  if (!senderMayAsk(msg?.type, sender)) {
    sendResponse({ ok: false, error: 'This page is not allowed to use the bridge.' });
    return false;
  }

  const handler = HANDLERS[msg?.type];
  if (!handler) {
    sendResponse({ ok: false, error: `Unknown request "${msg?.type}".` });
    return false;
  }
  handler(msg, sender)
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err.message }));
  return true; // keep the channel open for the async reply
});
