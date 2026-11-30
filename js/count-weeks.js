// WHICH WEEKS COUNT — the regular season alone, or the playoff weeks too.
//
// Tim, 2026-11-29: "make the roster strenght have a switch for it to include
// playoffs or not, and if there's a good way for other graphs to do that
// aswell, make those have it also."
//
// ONE RULE, ONE CHOICE. `countedWeeks` is the only place that decides whether a
// playoff week is in an average; every box with the Playoffs switch hands it
// the weeks it would count and how to tell a playoff week, and averages what
// comes back. The choice itself is one preference for the whole site
// (`site.countPlayoffs`), so the boxes that show the same figure — Stats'
// Roster strength, Analysis' All teams on Proj avg — cannot disagree.
//
// OFF IS THE SITE AS IT WAS: playoff weeks are left out, which is what every
// one of these boxes did before the switch existed.
//
// The rule is pure. The rest is the preference and the switch's wiring.

import * as prefs from './prefs.js';

/** The preference's name: one for every page (not namespaced to one). */
export const PREF = 'site.countPlayoffs';

/** Is the site counting playoff weeks? Off until the switch is flipped. */
export const playoffsOn = () => prefs.get(PREF, false) === true;

/**
 * The weeks an average counts, out of `weeks`, in the order given.
 *
 * @param {number[]} weeks the weeks the box would count (still to come, read…)
 * @param {((w:number)=>boolean)|number[]} isPlayoff how to tell a playoff
 *   week: a test, or the league's playoff weeks themselves
 * @param {boolean} [on] count the playoff weeks; the saved choice when left out
 */
export function countedWeeks(weeks, isPlayoff, on = playoffsOn()) {
  const po = typeof isPlayoff === 'function'
    ? isPlayoff
    : (w) => (isPlayoff || []).map(Number).includes(Number(w));
  return (weeks || []).filter((w) => on === true || !po(w));
}

/** Does this one week count? `countedWeeks` asked about a single week. */
export const weekCounts = (week, isPlayoff, on = playoffsOn()) =>
  countedWeeks([week], isPlayoff, on).length === 1;

/**
 * Wire a page's Playoffs switches: each shows the saved choice, a flip saves
 * it, lights every other switch on the page and calls `repaint` once.
 *
 * @param {string[]} ids the checkbox inputs' ids (a missing one is skipped)
 * @param {() => void} repaint draw everything the choice changes
 */
export function wireSwitches(ids, repaint) {
  const boxes = (ids || [])
    .map((id) => (typeof document !== 'undefined' ? document.getElementById(id) : null))
    .filter(Boolean);
  const show = () => { for (const b of boxes) b.checked = playoffsOn(); };
  for (const box of boxes) {
    box.addEventListener('change', (e) => {
      // `null` clears it: off is the absence of the choice, as it always was.
      prefs.set(PREF, e.target.checked ? true : null);
      show();
      if (typeof repaint === 'function') repaint();
    });
  }
  show();
  return show;
}
