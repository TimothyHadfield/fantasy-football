// ESPN'S WORD ON AN INJURY, AND THE WEEK A PLAYER IS DUE BACK — the one copy.
//
// Moved here unchanged from js/espn.js (`parseInjuryDetails`) and
// js/injury-gains.js (`returnWeek`) on 2026-11-30, so the extension's worker
// can ask the same question the site's pages do ("IR men due back: back wk N")
// before it ever drops a player: both files hand these same functions out.
// Pure: no DOM, no requests. A plain script (importScripts in the worker,
// `import '../extension/injury-core.js'` on the site).

globalThis.FFInjuryCore = (() => {
  'use strict';

  const num = (v) => typeof v === 'number' && Number.isFinite(v);

  /**
   * One `kona_playercard` entry: `{ playerId, outForSeason, returnDate, type }`,
   * or null when ESPN said nothing usable about him (no `injuryDetails`, or no
   * true/false `outForSeason` on it) — null is "not known", never "not out".
   * `returnDate` is ESPN's expected return as 'YYYY-MM-DD', or null.
   */
  function parseInjuryDetails(entry) {
    const p = (entry && entry.player) || {};
    const id = p.id ?? (entry && entry.id);
    const d = p.injuryDetails;
    if (id === undefined || id === null || !d || typeof d !== 'object') return null;
    if (typeof d.outForSeason !== 'boolean') return null;
    const r = Array.isArray(d.expectedReturnDate) ? d.expectedReturnDate.map(Number) : null;
    const pad = (n) => String(n).padStart(2, '0');
    const returnDate = r && r.length === 3 && r.every(Number.isInteger)
      ? `${r[0]}-${pad(r[1])}-${pad(r[2])}` : null;
    return {
      playerId: Number(id),
      outForSeason: d.outForSeason,
      returnDate,
      type: typeof d.type === 'string' && d.type ? d.type : null,
    };
  }

  /**
   * The week he is expected back: `'season'`, a week number, or null.
   *
   * @param {{outForSeason:boolean, returnDate:string|null}|null} details ESPN's word
   * @param {Object|null} kickoffs `{ [proTeamId]: { [week]: epochMs } }` (js/espn.js `parseProKickoffs`)
   * @param {number|string} proTeamId his NFL team
   * @returns {'season'|number|null}
   */
  function returnWeek(details, kickoffs, proTeamId) {
    if (!details) return null;
    if (details.outForSeason === true) return 'season';
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(details.returnDate || ''));
    if (!m) return null;
    // The start of that day, local time: a Sunday return is that Sunday's game.
    const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    const games = kickoffs && kickoffs[proTeamId];
    if (!games || typeof games !== 'object') return null;
    const weeks = Object.keys(games).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    for (const w of weeks) if (num(games[w]) && games[w] >= at) return w;
    return null;
  }

  return { parseInjuryDetails, returnWeek };
})();
