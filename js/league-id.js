// What a reader typed or pasted, as a league ID. One rule for every box that
// takes one: the Leagues page's Add box and the connection bar's League ID box.

/** '123456', or an ESPN address with `leagueId=123456` in it. Null otherwise. */
export function parseLeagueId(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const inLink = s.match(/[?&#]leagueId=(\d{1,12})(?!\d)/i);
  if (inLink) return inLink[1];
  return /^\d{1,12}$/.test(s) ? s : null;
}

/** Said when it is neither. */
export const NOT_A_LEAGUE = 'Enter a league ID or ESPN link.';
