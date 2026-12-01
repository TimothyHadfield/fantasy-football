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

export const { DECISIONS, actionNotes, whyNot, viewKey, versionAtLeast, sameCfg } = AP;

/** The first extension whose worker runs autopilot. An older one sets the lineup from the page, as before. */
export const MIN_VERSION = '0.6.0';
/** The first whose worker practises what its popup does not allow, and keeps a history (extension/practice.js). */
export const PRACTICE_VERSION = '0.7.0';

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
    // Practice rows and the lineups really set (extension 0.7.0).
    log: list('log'),
  };
}

/**
 * THE HISTORY (Tim, 2026-12-01: "what, when, why, points gained or cost"), newest
 * first: the worker's log (practice rows, and the lineups really set) and the
 * pickups, drops and IR moves really made — those of `printedWeek` left out,
 * which "This week" already says. Why = the two numbers that were compared.
 * Points: a finished week's lineup rows only.
 *
 * @returns {Array<{what:string, practice:boolean, at:number, week:number, points:number|null}>}
 */
export function historyRows(view, { printedWeek = null } = {}) {
  const list = (k) => (view && Array.isArray(view[k]) ? view[k] : []).filter((r) => r && typeof r === 'object');
  const names = (side) => (Array.isArray(side) ? side : []).map((p) => p.name || '?').join(', ');
  const sum = (side) => (Array.isArray(side) ? side : []).reduce((a, p) => a + (Number(p.proj) || 0), 0);
  const signed = (v) => `${v < 0 ? '-' : '+'}${Math.abs(v).toFixed(1)}`;
  const who = (r) => `${r.name || 'a player'}${r.position ? ` (${r.position})` : ''}`;
  const verb = (r, doing, done) => (r.mode === 'practice' ? `Would ${doing}` : r.ok ? done : `Could not ${doing}`);
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  const value = (v) => (Number.isFinite(v) ? v.toFixed(1) : '');
  const what = (r) => {
    const no = r.ok ? '' : whyNot(r.reason) || 'refused';
    if (r.decision === 'lineup') {
      const over = names(r.out);
      return join(`${verb(r, 'start', 'Started')} ${names(r.into)}${over ? ` over ${over}` : ''}`, signed(sum(r.into) - sum(r.out)), no);
    }
    if (r.decision === 'pickup') {
      const over = r.over && r.over.name ? ` over ${r.over.name}${value(r.over.value) ? ` ${value(r.over.value)}` : ''}` : '';
      return join(`${verb(r, 'pick up', 'Picked up')} ${who(r)}`, value(r.value) && `Value ${value(r.value)}${over}`, no);
    }
    if (r.decision === 'drop') return join(`${verb(r, 'drop', 'Dropped')} ${who(r)}`, 'out for the season', no);
    return join(`${verb(r, 'move', 'Moved')} ${who(r)} ${r.kind === 'from-ir' ? 'off IR to the bench' : 'to IR'}`, no);
  };
  const real = (k, decision) => list(k).filter((r) => Number(r.week) !== Number(printedWeek ?? NaN))
    .map((r) => ({ ...r, decision, mode: 'real' }));
  return [...list('log'), ...real('pickups', 'pickup'), ...real('drops', 'drop'), ...real('irMoves', 'ir')]
    .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))
    .map((r) => ({
      what: what(r), practice: r.mode === 'practice', at: Number(r.at) || 0, week: Number(r.week),
      points: r.decision === 'lineup' && Number.isFinite(r.points) ? r.points : null,
    }));
}

/** Did this run change the roster on ESPN? (Then the pages read it again.) A practice run never does. */
export function wrote(result) {
  const r = result || {};
  const did = (part, act) => Boolean(r[part] && r[part].act === act);
  return did('lineup', 'set') || did('pickup', 'added') || did('drop', 'dropped') || did('ir', 'moved');
}
