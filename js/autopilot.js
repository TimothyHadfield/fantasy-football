// AUTOPILOT — the site's side: which decisions are asked for, and the lines.
//
// Tim, 2026-11-30: "could you make it so that you can turn on a setting that
// automatically makes obvious decisions on the cite for you? If a massive
// player on the waivers pops up and you have a free spot open, automatically
// pick him up. Automatically make you lineups so that they're optimal for
// highest proj (and check right before each game starts)." And later that day:
// "If a player is out for the season, no-doubt, automatically drop them. Think
// of other obvious decisions that might be able to be automated."
//
// The deciding and the writing happen in the extension's worker (extension/
// background.js), which also runs with no tab open. THE CODE IS IN
// extension/autopilot.js, a plain script the worker and this page both load;
// this file hands its functions on, and adds the one thing only the site
// knows: what its switches say (`asked`). docs/autopilot-plan.md.

import '../extension/autopilot.js';

const AP = globalThis.Autopilot;

export const { DECISIONS, actionNotes, viewKey, versionAtLeast, sameCfg } = AP;

/** The first extension whose worker runs autopilot. An older one sets the lineup from the page, as before. */
export const MIN_VERSION = '0.6.0';

/** The saved switch behind each decision (`ff.prefs` -> `notify.<name>`, per league). */
export const PREF = { lineups: 'autoLineup', pickups: 'autoPickup', drops: 'autoDrop', ir: 'autoIr' };

/**
 * What the switches ask for.
 *
 * Every decision is off until its own switch is turned on. The Autopilot
 * switch is over all of them: never touched, it is on as soon as one decision
 * is (so the lineup switch people already had on keeps working); turned off by
 * hand, nothing is asked for until it is turned on again.
 *
 * @param {(key:string, fallback:*)=>*} get  a read of the `notify` prefs
 * @returns {{on:boolean, each:Object<string,boolean>, ask:Object<string,boolean>}}
 *   `on` the Autopilot switch; `each` every decision's own switch; `ask` what
 *   is sent to the extension (a decision's switch AND Autopilot)
 */
export function asked(get) {
  const each = {};
  for (const d of DECISIONS) each[d] = get(PREF[d], false) === true;
  const master = get('autopilot', null);
  const on = master === true || (master !== false && Object.values(each).some(Boolean));
  const ask = {};
  for (const d of DECISIONS) ask[d] = on && each[d];
  return { on, each, ask };
}

/** The worker's answer with only what the panel draws, for the league and team it is about; null for another's. */
export function keepView(view, cfg, now = Date.now()) {
  if (!view || typeof view !== 'object' || !sameCfg(view.cfg, cfg)) return null;
  const list = (k) => (Array.isArray(view[k]) ? view[k] : []);
  return {
    v: 1,
    at: now,
    week: Number.isInteger(view.week) ? view.week : null,
    allow: view.allow && typeof view.allow === 'object' ? view.allow : {},
    pickups: list('pickups'),
    waiting: list('waiting'),
    drops: list('drops'),
    looksOut: list('looksOut'),
    irMoves: list('irMoves'),
    stuck: list('stuck'),
  };
}

/** Did this run change the roster on ESPN? (Then the pages read it again.) */
export function wrote(result) {
  const r = result || {};
  const did = (part, act) => Boolean(r[part] && r[part].act === act);
  return did('lineup', 'set') || did('pickup', 'added') || did('drop', 'dropped') || did('ir', 'moved');
}
