// WHAT WAS KNOWN BEFORE A WEEK'S GAMES (the season vault, slice 3). Pure.
//
// The one way a projection or a score gets into js/advice-check.js. Advice made
// now about a week that is over must not see the week's answer, so this hands
// out two separate things:
//
//   asOf(weekTeams, week)      every squad of that week: slot, position, and the
//                              projection from BEFORE the game (js/start-avg.js
//                              `pregameOf`: once a game is over ESPN's score
//                              replaces `projected`). No score, and nothing of
//                              any later week: only that week's entry is opened.
//   scoresOf(weekTeams, week)  what those players then scored. For marking the
//                              advice, never for making it.
//
// REFUSED BY NAME (`REFUSED`): what a finished week's squad carries as it is
// TODAY, not as it was. Reading one off a player from `asOf` throws.
//
// tests/test-advice-check.mjs turns every score, and everything after the week,
// into 999: the advice must not move.

import { pregameOf } from './start-avg.js';

export const REFUSED = ['actual', 'projected', 'pregame', 'played', 'done', 'injuryStatus', 'percentOwned', 'percentStarted',
  'proTeam', 'proTeamId', 'value', 'seasonProjected'];

const guard = Object.create(null);
for (const key of REFUSED) {
  Object.defineProperty(guard, key, { get() { throw new Error(`as-of: "${key}" was not known before the games`); } });
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const men = (t) => t.players || [...(t.starters || []), ...(t.bench || [])];

/**
 * @returns {Array<{id, men:Array<{playerId, name, position, slotId, started, proj:number|null, lost:boolean}>}>|null}
 *   null when the week is not held. `proj` null = ESPN gave none; `lost` = there
 *   was one, and only the score that replaced it is held.
 */
export function asOf(weekTeams, week) {
  const teams = weekTeams && weekTeams.get(week);
  if (!teams || !teams.length) return null;
  return teams.map((t) => ({
    id: t.id,
    men: men(t).map((p) => {
      const proj = pregameOf(p);
      return Object.assign(Object.create(guard), {
        playerId: p.playerId, name: p.name, position: p.position, slotId: p.lineupSlotId, started: Boolean(p.started),
        proj: isNum(proj) ? proj : null, lost: p.done === true && !isNum(proj),
      });
    }),
  }));
}

/**
 * What everybody scored that week: `Map(playerId -> {points, known})`. Not known:
 * a game still open, or no score held for a player nobody says sat out.
 * @returns {Map|null} null when the week is not held
 */
export function scoresOf(weekTeams, week) {
  const teams = weekTeams && weekTeams.get(week);
  if (!teams || !teams.length) return null;
  const out = new Map();
  for (const p of teams.flatMap(men)) {
    const has = isNum(p.actual);
    const satOut = p.played === false || !(isNum(p.projected) && p.projected > 0);
    out.set(p.playerId, { points: has ? p.actual : 0, known: p.done !== false && (has || satOut) });
  }
  return out;
}
