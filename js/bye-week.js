// HIS NFL TEAM'S BYE WEEK.
//
// Moved here from js/player-card.js on 2026-12-15, unchanged, so that a module
// with no page under it (js/draft-world.js) can ask without loading the card.
// js/player-card.js still exports it under the same name: every page that
// imports it from there keeps working.

/**
 * His NFL team's bye week, or null when it is not known.
 *
 * A `byeWeek` carried on the player wins (the Players page's sample wire has
 * one); otherwise it is looked up by `proTeamId` in the `fetchByeWeeks()` map.
 */
export function byeWeekOf(p, byes) {
  if (!p) return null;
  if (Number.isFinite(p.byeWeek)) return p.byeWeek;
  if (!byes || p.proTeamId === null || p.proTeamId === undefined) return null;
  const b = Number(byes[p.proTeamId]);
  return Number.isFinite(b) && b > 0 ? b : null;
}
