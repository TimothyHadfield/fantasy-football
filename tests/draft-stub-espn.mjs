// js/espn.js for draft-review-check.mjs: the real module, with the two reads
// the "Our draft" view makes answered from the fixtures and COUNTED
// (`globalThis.__dr`). Everything else — `parsePlayerWeek`,
// `byeAdjustedProjection`, `configure`, the slot tables — is the real code.
//
//   fetchDraft()          ESPN's mDraftDetail payload, as captured
//   fetchPlayersWeek()    raw `players[]` entries in kona_player_info's shape,
//                         so the page decodes them with the real parser

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// (The loader leaves an import made from tests/ alone, so this is the real one.
// The three functions exported by name below win over its own.)
export * from '../js/espn.js';

const DRAFT = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-1241838-2026.json'), 'utf8'));
const FX = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-players-1241838-2026.json'), 'utf8'));
const POS_ID = { QB: 1, RB: 2, WR: 3, TE: 4, K: 5, DST: 16 };

// ESPN's preseason PPR rank of each of the 170, as kona_player_info sent them on 2026-10-08.
const RANKS = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-ranks-1241838-2026.json'), 'utf8')).ranks;

const calls = (globalThis.__dr = globalThis.__dr || { draft: 0, players: 0, playerIds: 0, schedule: 0, squads: 0, byes: 0, ranks: 0, rankIds: 0 });

export async function fetchDraftRanks(ids) {
  calls.ranks++;
  calls.rankIds += ids.length;
  const out = {};
  for (const id of ids) if (RANKS[id] > 0) out[id] = RANKS[id];
  return out;
}

/** ESPN's picks without the last pick of the draft and the last pick of one other team. */
export function shortPicks(picks) {
  const sorted = picks.slice().sort((x, y) => x.overallPickNumber - y.overallPickNumber);
  const last = sorted[sorted.length - 1];
  const other = sorted.slice().reverse().find((p) => p.teamId !== last.teamId);
  return sorted.filter((p) => p !== last && p !== other);
}

export async function fetchDraft() {
  calls.draft++;
  const raw = JSON.parse(JSON.stringify(DRAFT));
  // DR_SNAKE=1: the same men in the same order, as a snake would send them.
  if (process.env.DR_SNAKE === '1') {
    raw.settings.draftSettings.type = 'SNAKE';
    for (const p of raw.draftDetail.picks) p.bidAmount = 0;
  }
  // DR_SHORT=1: two teams never made their last pick (each left a roster spot
  // empty), so two slots of the board's last row are empty.
  if (process.env.DR_SHORT === '1') raw.draftDetail.picks = shortPicks(raw.draftDetail.picks);
  // DR_EMPTY=1: the league before it has drafted — ESPN sends no picks.
  if (process.env.DR_EMPTY === '1') {
    raw.draftDetail.picks = [];
    raw.draftDetail.drafted = false;
  }
  // A DRAFT IN PROGRESS: `globalThis.__drPicks = n` and ESPN has only the first
  // n picks so far (the Draft room following along; set by the child itself).
  if (Number.isFinite(globalThis.__drPicks)) {
    const all = raw.draftDetail.picks.slice().sort((x, y) => x.overallPickNumber - y.overallPickNumber);
    raw.draftDetail.picks = all.slice(0, globalThis.__drPicks);
    raw.draftDetail.drafted = globalThis.__drPicks >= all.length;
  }
  return raw;
}

// THE ROOM'S LIVE POOL (js/draft-page.js `loadLivePool`): the 170 drafted men,
// each with his season's projection, and no byes. Nothing on the wire.
export async function fetchPlayers() {
  return Object.entries(FX.players).map(([id, p]) => ({
    id: Number(id), name: p.name, position: p.position, proTeam: '', proTeamId: p.proTeamId,
    projected: Object.values(p.weeks).reduce((a, [proj]) => a + (proj || 0), 0),
    adp: null, percentOwned: 50, injuryStatus: p.injuryStatus || 'ACTIVE',
  }));
}

export async function fetchByeWeeks() {
  return {};
}

export async function fetchPlayersWeek(ids, week) {
  calls.players++;
  calls.playerIds += ids.length;
  const out = [];
  for (const id of ids) {
    const p = FX.players[id];
    if (!p) continue;
    const [projected, actual] = p.weeks[week] || [null, null];
    const stats = [];
    const line = (statSourceId, appliedTotal) => stats.push({
      statSourceId, statSplitTypeId: 1, scoringPeriodId: Number(week), appliedTotal, proTeamId: p.proTeamId,
    });
    if (projected !== null) line(1, projected);
    if (actual !== null) line(0, actual);
    out.push({ id: Number(id), onTeamId: 0, player: { id: Number(id), fullName: p.name, defaultPositionId: POS_ID[p.position], proTeamId: p.proTeamId, stats } });
  }
  return out;
}

// The Synergy box's read (js/synergy-draft.js), counted apart: it is not "Our draft"'s.
export async function fetchPlayersWeeks(ids, weeks) {
  const { players, playerIds } = calls;
  const men = new Map();
  for (const w of weeks) {
    for (const e of await fetchPlayersWeek(ids, w)) {
      if (men.has(e.id)) men.get(e.id).player.stats.push(...e.player.stats);
      else men.set(e.id, e);
    }
  }
  Object.assign(calls, { players, playerIds, synergy: (calls.synergy || 0) + 1 });
  return [...men.values()];
}

// The connection bar's probe: no league answers in the harness.
export async function fetchLeague() {
  throw new Error('no network in the harness');
}
