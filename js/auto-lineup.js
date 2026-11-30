// AUTO-SET BEST LINEUP — the decision, and the run with everything handed in.
//
// Tim, 2026-10-31: "could you make a feature in the notifications setting that
// is "fix all future ESPN lineups", which basically automatically sets all my
// lineups on espn so that the players with the highest proj that week are in
// and playing and I can look over them? right now I have to manually change
// them If I'm curious about it. Just a quality of life thing."
//
// ESPN TAKES A LINEUP CHANGE FOR THE CURRENT WEEK ONLY (409
// TRAN_INVALID_SCORINGPERIOD_NOT_CURRENT; sources at the top of
// extension/lineup-guard.js). So "all future lineups" is: each week is set as
// soon as it IS the current week, on the next page load on the laptop with the
// extension. No future week is ever written.
//
// THE LINEUP. ESPN's own weekly projection, with the bye rule (0 in his NFL
// team's bye week) — never Value, never the waiver floor. Solved by the site's
// one lineup solver, js/forecast.js `optimalLineup`, over the men who can still
// move:
//   - a man whose game has started (locked) neither moves in nor out: a locked
//     starter keeps his slot, a locked bench man stays on the bench;
//   - IR stays IR;
//   - a tie keeps the man who is in: starters go into the solver first, and its
//     sort is stable, so an equal bench man never takes a starter's place;
//   - a chosen man keeps his own slot where the lineup allows it, so a lineup
//     with the same men in it moves nobody (fewest moves, `assign`).
// Nothing is sent unless the best lineup projects MORE than the one in place.
//
// RESPECTING HIS OWN EDITS. What the auto-set last wrote is remembered per
// league, season and team, for the week (`ff.autolineup.<league>-<season>-
// <team>`). On a later load in the same week it re-solves (projections move)
// only while ESPN's lineup is still the one it wrote; if he changed it by hand,
// that week is left alone. A new week always starts fresh.
//
// Pure except `runAutoLineup`, which is handed every read, write and the
// storage, so tests/auto-lineup-check.mjs runs it without a browser or ESPN.
//
// THE CODE IS IN extension/lineup-core.js (2026-11-30). The extension's worker
// runs this same rule from its own alarms, right before each kickoff, with no
// site tab open (docs/autopilot-plan.md) — and a worker cannot import a module
// from js/. So the one copy is a plain script both can load; this file hands
// its functions on under the names every page already uses.

import '../extension/lineup-core.js';

const CORE = globalThis.FFLineupCore;

/** A full re-sort is one request of at most this many moves (extension 0.5.3, `full`). */
export const MOVES_LIMIT = CORE.MOVES_LIMIT;

/** Two page loads closer than this share one check (each check is one fresh roster read). */
export const CHECK_EVERY_MS = CORE.CHECK_EVERY_MS;

export const {
  memoryKey, projOf, lineupOf, bestLineup, sameLineup, decide, movesText, noteFor, runAutoLineup,
} = CORE;
