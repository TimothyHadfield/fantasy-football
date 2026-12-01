// THE SYNERGY BOX on the Players page (Tim, 2026-12-01; docs/synergy-plan.md).
// The maths is js/synergy.js; this is the box: who, the partner list, the
// week-by-week preview and the Backup line.
//
// `draw(page)` is called at the end of the page's own render with what the page
// holds. A week the page has not read is left out and said, never a 0. ONE thing
// is asked of ESPN, once and kept (js/season.js `refreshStoredWeeks`, then
// `fetchBackLines`; never on a synced copy): finished weeks the Backup line lacks, when the box is on screen
// and the page's own reads are in.

import * as syn from './synergy.js';
import * as value from './value.js';
import { byeWeekOf } from './player-card.js';
import { heatScale, heatOf, heatMarkHtml, describeHeat } from './heat.js';
import { enableSort, resort } from './sortable.js';
import { wirePops, hidePop } from './pop.js';
import { scope } from './prefs.js';

const $ = (id) => document.getElementById(id);
const prefs = scope('waivers');
const POS = ['QB', 'RB', 'WR', 'TE', 'K', 'DST'];
const WHO = (v) => (v === 'all' ? 'all' : 'free');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const posName = (p) => (p === 'DST' ? 'D/ST' : p);
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;
const range = (ws) => (ws.length === 1 ? `Week ${ws[0]}` : `Weeks ${ws[0]}–${ws[ws.length - 1]}`);
/** "Travis Etienne Jr." -> "T. Etienne Jr.": a column the phone has no room for. */
const short = (p) => (p.position === 'DST' ? p.name.replace(/ D\/ST$/, '') : p.name.replace(/^(\S)\S* (?=\S)/, '$1. '));
const plural = (n) => `${n} week${n === 1 ? '' : 's'}`;

let page = null;      // what the last render handed over
let view = null;      // what is on screen, for the previews
let pick = null;      // the player chosen by hand; null = the one it opens on
let wired = false;
let seen = false;     // the box is on screen now (a page still loading is short, so it passes through)
let asked = null;     // the connection (and choice) the missing lines were asked for
let shownHtml = null; // the select's options as drawn

const modeKey = () => (page.draft ? 'synWeeksDraft' : 'synWeeks');
/** Regular | Playoffs | All season. The draft opens on the whole season. */
function mode() {
  const kept = prefs.get(modeKey(), null);
  return syn.MODES.includes(kept) ? kept : page.draft ? 'all' : 'regular';
}
const over = (w) => page.state.playedWeeks.includes(w);

/** Everybody at the six positions: each squad as it stands in the first week held, then the wire. */
function everyone() {
  const { state } = page;
  const first = page.weeks.find((w) => w >= (state.currentWeek ?? 0) && state.rosterWeeks.has(w)) ??
    page.weeks.filter((w) => state.rosterWeeks.has(w)).pop(); // the season is over: as it ended
  const out = new Map();
  for (const t of (first === undefined ? null : state.rosterWeeks.get(first)) || []) {
    for (const p of t.players || []) {
      if (p.playerId === null || p.playerId === undefined || !POS.includes(p.position)) continue;
      out.set(String(p.playerId), { p, wire: false, owner: (t.name || '').trim() || `Team ${t.id}`, ownerId: t.id });
    }
  }
  for (const p of state.pool.values()) {
    if (POS.includes(p.position) && !out.has(String(p.playerId))) {
      out.set(String(p.playerId), { p, wire: true, owner: null, ownerId: null });
    }
  }
  return [...out.values()];
}

/** The weeks the selector asks for, and which of them the page holds. */
function weeksOf(all) {
  const { state } = page;
  const want = syn.weeksFor(mode(), { weeks: page.weeks, isPlayoff: page.isPlayoff, over, underWay: page.underWay, from: state.currentWeek ?? 0 });
  const held = (w) => (over(w) ? !all.some((m) => page.past(m.p, w, m.wire) === 'wait') : state.weekData.has(w) && state.rosterWeeks.has(w));
  const have = want.filter(held);
  const unread = want.filter((w) => !have.includes(w));
  const failed = (w) => Boolean((state.failedWeeks && state.failedWeeks.has(w)) || (state.failedRosterWeeks && state.failedRosterWeeks.has(w)));
  return { want, have, unread, coming: unread.filter((w) => over(w) || !failed(w)) };
}

/** A finished week's line: the page's own, else the one read for it. */
function pastLine(m, w, ok) {
  const own = page.past(m.p, w, m.wire);
  if (own === 'wait') return own;
  if (ok(own)) return own;
  const got = page.back ? page.back(m.p, w) : null;
  return ok(got) ? got : null;
}
const hasPre = (l) => Boolean(l) && typeof l === 'object' && typeof l.pre === 'number' && Number.isFinite(l.pre);

/**
 * A finished week is ESPN's projection from BEFORE the game (`pre`), never its
 * score, whatever else the line carries. None kept = null, and the week is left out.
 */
function projOf(m, w) {
  if (!over(w)) return page.proj(m.p, m.wire, w);
  const l = pastLine(m, w, hasPre);
  return l === 'wait' ? undefined : l ? l.pre : null;
}

/** The bye as that week's own NFL team had it; today's team when the line does not say. */
function byeOf(m, w) {
  const { byes } = page.state;
  const l = over(w) ? pastLine(m, w, (x) => Boolean(x) && typeof x === 'object' && x.gameTeam > 0) : null;
  const team = l && l !== 'wait' ? byes && byes[l.gameTeam] : null;
  return team ?? byeWeekOf(m.p, byes);
}

/** Nobody has drafted: no line can have been made yet (js/synergy.js `standIn`). */
const preseason = (all) => Boolean(page.draft) ||
  (!value.isBase(page.state.value.base) && !page.state.playedWeeks.length && all.length > 0 && all.every((m) => m.wire));

/** position -> its waiver line. */
function linesOf(all) {
  if (!preseason(all)) return (pos) => value.fillOf(page.state.value.base, pos);
  const kept = {};
  return (pos) => {
    if (pos in kept) return kept[pos];
    const avgs = (page.linePool || all).filter((m) => m.p.position === pos).map((m) => {
      const xs = page.weeks.map((w) => projOf(m, w)).filter((v) => typeof v === 'number' && v > 0);
      return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
    });
    return (kept[pos] = syn.standIn(avgs, pos, page.teams || 10));
  };
}

const runFor = (m, weeks, line) =>
  syn.runOf((w) => projOf(m, w), weeks, (w) => byeOf(m, w), line(m.p.position), over);

/** A player with no real projection in any of the weeks is nobody's partner. */
const real = (run) => Boolean(run) && run.some((r) => !r.filled && !r.gap);

/** Every partner of one player, best Together first. */
function partners(men, me, who) {
  return men
    .filter((m) => m !== me && m.p.position === me.p.position && (who === 'all' || m.wire))
    .map((m) => ({ m, me, r: syn.pair(me.run, m.run) }))
    .filter((x) => x.r)
    .sort((x, y) => (page.draft ? syn.bySynergy : syn.byTogether)(x.r, y.r));
}

/** The draft: each player still available with the pick of yours they fit best. */
function forAllPicks(men) {
  const best = new Map();
  for (const me of men.filter(isMine)) {
    for (const x of partners(men, me, 'free')) {
      const had = best.get(x.m);
      if (!had || syn.bySynergy(x.r, had.r) < 0) best.set(x.m, x);
    }
  }
  return [...best.values()].sort((x, y) => syn.bySynergy(x.r, y.r));
}

const isMine = (m) => m.ownerId !== null && page.team !== null && String(m.ownerId) === String(page.team);

/** The player of yours a free agent adds the most to, over the better of the two alone. */
function opensOn(men) {
  let best = null;
  for (const me of men.filter(isMine)) {
    for (const m of men) {
      if (!m.wire || m.p.position !== me.p.position) continue;
      const g = syn.gainOver(me.run, m.run);
      if (g !== null && (!best || g > best.g + 1e-9)) best = { g, me };
    }
  }
  return best ? best.me : null;
}

function selectHtml(men, me) {
  const order = (x, y) => POS.indexOf(x.p.position) - POS.indexOf(y.p.position) || x.p.name.localeCompare(y.p.name);
  const group = (label, list) => (list.length
    ? `<optgroup label="${label}">${list.sort(order).map((m) =>
      `<option value="${esc(m.p.playerId)}"${m === me ? ' selected' : ''}>${posName(m.p.position)} ${esc(m.p.name)}</option>`).join('')}</optgroup>`
    : '');
  if (page.draft) return `<option value=""${me ? '' : ' selected'}>All my picks</option>` + group('Your picks', men.filter(isMine));
  return (me ? '' : '<option value="" selected>choose a player…</option>') +
    group('Your players', men.filter(isMine)) +
    group('Free agents', men.filter((m) => m.wire)) +
    group('Other teams', men.filter((m) => !m.wire && !isMine(m)));
}

/** Says whether they played and for whom: anything less is as good as no line. */
const whole = (l) => Boolean(l) && typeof l === 'object' && typeof l.played === 'boolean' && l.gameTeam > 0;

/** One finished week as the Backup rule reads it: the page's own line, else the one read for it. */
function lineOf(m, w) {
  const got = pastLine(m, w, whole);
  return whole(got) ? { played: got.played, actual: got.actual, proj: got.pre ?? null, team: got.gameTeam } : null;
}

/**
 * The finished weeks' lines the box lacks, week -> ids: everyone with a teammate
 * at their position, so one request a week serves every pick. Null while the
 * page's own reads are still coming.
 */
function missing(all) {
  const teams = new Map();
  const key = (m) => `${m.p.position}:${Number(m.p.proTeamId)}`;
  for (const m of all) {
    if (!(Number(m.p.proTeamId) > 0) || !syn.BACKUP_POS.includes(m.p.position)) continue;
    teams.set(key(m), [...(teams.get(key(m)) || []), m]);
  }
  const mates = new Set([...teams.values()].filter((g) => g.length > 1).flat());
  const every = mode() === 'all'; // All season needs everyone's projection, not only the teammates' lines
  const need = new Map();
  for (const w of page.state.playedWeeks) {
    const ids = [];
    for (const m of all) {
      if (!every && !mates.has(m)) continue;
      const own = page.past(m.p, w, m.wire);
      if (own === 'wait') return null;
      if ((!mates.has(m) || whole(own)) && (!every || hasPre(own)) || byeWeekOf(m.p, page.state.byes) === w || page.back(m.p, w) !== undefined) continue;
      ids.push(m.p.playerId);
    }
    if (ids.length) need.set(w, ids);
  }
  return need;
}

/** Ask for them, once a page load, when the box is on screen. */
function askBack(all, me) {
  const key = `${page.token}:${mode() === 'all'}`;
  if (!seen || asked === key || !page.ask || !me || (mode() !== 'all' && !syn.BACKUP_POS.includes(me.p.position))) return;
  if (!page.state.playedWeeks.length || !value.isBase(page.state.value.base)) return;
  if (!missing(all)) return;
  const { token } = page;
  asked = key;
  // Stored weeks first: what they bring back need not be asked for by name.
  (async () => {
    await page.refresh();
    if (page.token !== token) return;
    const need = missing(everyone());
    if (need && need.size && await page.ask(need) && page.token === token) paint();
  })().catch(() => {});
}

/** The Backup lines, off the finished weeks the page holds (`played` is Start avg's; a line without one is unknown). Today's teammates only; js/synergy.js says which of them are a pair. */
function backupHtml(all, me) {
  const id = Number(me.p.proTeamId);
  if (!(id > 0) || !syn.BACKUP_POS.includes(me.p.position)) return '';
  const at = (m) => (w) => lineOf(m, w);
  const lines = [];
  for (const m of all) {
    if (m === me || m.p.position !== me.p.position || Number(m.p.proTeamId) !== id) continue;
    const r = syn.backup({ weeks: syn.pastFor(mode(), page.state.playedWeeks, page.isPlayoff), a: at(me), b: at(m), bye: byeWeekOf(me.p, page.state.byes) });
    if (r) lines.push({ r, starter: r.starter === 'a' ? me : m, other: r.starter === 'a' ? m : me });
  }
  return lines.sort((x, y) => y.r.n - x.r.n).slice(0, 2).map(({ r, starter, other }) =>
    `<div><b>${esc(other.p.name)}</b> without ${esc(starter.p.name)}: <b>${r.without.toFixed(1)}</b> (${plural(r.n)})` +
    `${r.withBoth === null ? '' : ` · with: <b>${r.withBoth.toFixed(1)}</b> (${plural(r.nBoth)})`}</div>`).join('');
}

/** A row's preview: the weeks, both projections, the one who'd start underlined. */
function cardFor(el) {
  const tr = el.closest('tr[data-id]');
  const hit = view && tr ? view.rows.find((x) => String(x.m.p.playerId) === tr.getAttribute('data-id')) : null;
  if (!hit) return null;
  const { me } = hit;
  const cell = (x, starts) => (x.gap ? '<td class="num">–</td>' :
    `<td class="num${starts ? ' syn-on' : ''}"><span>${x.used.toFixed(1)}</span>${x.filled ? `<small>${x.bye ? 'BYE' : '0.0'}</small>` : ''}</td>`);
  const body = me.run.map((a, i) => {
    const b = hit.m.run[i];
    const none = (a.filled && b.filled) || a.gap || b.gap;
    return `<tr><td class="num sc-lead">${a.week}</td>${cell(a, !none && a.used >= b.used)}${cell(b, !none && b.used > a.used)}</tr>`;
  }).join('');
  const last = (m) => esc(m.p.position === 'DST' ? m.p.name.replace(/ D\/ST$/, '') : m.p.name.split(' ').slice(1).join(' ') || m.p.name);
  const foot = (label, v, cls = '') => `<tr${cls}><td class="name" colspan="2">${label}</td><td class="num">${v}</td></tr>`;
  return {
    title: `${me.p.name} + ${hit.m.p.name}`,
    tableHtml: `<table class="sc-rows syn-card${me.run.length > 8 ? ' syn-long' : ''}"><thead><tr><th class="num">Wk</th><th class="num">${last(me)}</th>` +
      `<th class="num">${last(hit.m)}</th></tr></thead><tbody>${body}</tbody><tfoot>` +
      (hit.r.weeks < me.run.length ? foot('Weeks counted', `${hit.r.weeks} of ${me.run.length}`) : '') +
      foot('Together', hit.r.together.toFixed(1)) + foot('Random weeks', hit.r.random.toFixed(1)) +
      `${foot('Synergy', signed(hit.r.synergy), ' class="sc-total"')}</tfoot></table>`,
  };
}

function wire() {
  wired = true;
  $('synPick').addEventListener('change', (e) => {
    pick = e.target.value || null;
    hidePop();
    paint();
  });
  $('synWeeks').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-weeks]');
    if (!btn) return;
    prefs.set(modeKey(), btn.dataset.weeks);
    hidePop();
    paint();
  });
  if ($('synWho')) $('synWho').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-who]');
    if (!btn) return;
    prefs.set('synWho', WHO(btn.dataset.who));
    hidePop();
    paint();
  });
  enableSort($('synTable'), { defaultIndex: page.draft ? 2 : 1 });
  if (typeof IntersectionObserver === 'function') {
    const eye = new IntersectionObserver((es) => {
      seen = es[es.length - 1].isIntersecting;
      if (seen) paint();
    });
    eye.observe($('synPanel'));
  }
  wirePops($('synTable'), { selector: 'td[data-syn]', card: cardFor });
}

function paint() {
  const { state } = page;
  const all = everyone();
  const which = mode();
  const { want, have, unread, coming } = weeksOf(all);
  const who = page.draft ? 'free' : WHO(prefs.get('synWho', 'free'));
  // Regular fills in as its weeks land. The other two would draw a part of themselves first.
  const enough = have.length >= syn.MIN_WEEKS && (which === 'regular' || !coming.length);
  const line = linesOf(all);
  for (const m of all) m.run = enough ? runFor(m, have, line) : null;
  const men = all.filter((m) => real(m.run));
  const me = pick !== null
    ? all.find((m) => String(m.p.playerId) === String(pick)) || null
    : enough && !page.draft ? opensOn(men) : null;

  for (const b of $('synWeeks').querySelectorAll('button')) b.classList.toggle('on', b.dataset.weeks === which);
  if ($('synWho')) for (const b of $('synWho').querySelectorAll('button')) b.classList.toggle('on', b.dataset.who === who);
  const html = selectHtml(all, me);
  // Only when it changed: a native list that is open must not be rebuilt.
  if (shownHtml !== html) $('synPick').innerHTML = shownHtml = html;

  const rows = !enough ? [] : me ? (real(me.run) ? partners(men, me, who) : []) : page.draft ? forAllPicks(men) : [];
  view = { rows };
  const scale = heatScale(rows.flatMap((x) => [x.r.synergy, -x.r.synergy]));
  const table = $('synTable');
  table.hidden = !rows.length;
  table.classList.toggle('syn-free', who === 'free' && !page.draft);
  table.querySelector('tbody').innerHTML = rows.map(({ m, me: with_, r }) => {
    const heat = heatOf(r.synergy, scale);
    return `<tr data-id="${esc(m.p.playerId)}"><td class="name" data-syn>${esc(m.p.name)}${r.weeks < have.length ? ` <small>${plural(r.weeks)}</small>` : ''}</td>` +
      `<td class="num avg" data-syn data-v="${r.together}" tabindex="0">${r.together.toFixed(1)}</td>` +
      `<td class="num${heat ? ` ${heat.cls}` : ''}" data-syn data-v="${r.synergy}">${signed(r.synergy)}${heatMarkHtml(heat)}</td>` +
      `<td class="syn-own">${esc(page.draft ? short(with_.p) : m.owner || 'Free agent')}</td></tr>`;
  }).join('');
  resort(table);

  const back = me ? backupHtml(all, me) : '';
  $('synBack').innerHTML = back;
  $('synBack').hidden = !back;

  askBack(all, me);
  if (seen && page.load && (coming.length || page.draft)) page.load(coming);

  const words = [];
  const early = preseason(all);
  if (!want.length) {
    words.push(which === 'playoffs' ? 'No playoff weeks left.' : 'No regular-season weeks left.');
  } else if (want.length < syn.MIN_WEEKS) {
    words.push('One week left: needs two.');
  } else if (!enough) {
    words.push(coming.length ? 'Reading weeks…' : 'Needs two weeks read.');
  } else if (early || value.isBase(state.value.base)) {
    words.push(page.draft && page.flat ? `${range(have)}, byes only` : range(have));
    if ((me || page.draft) && !rows.length) words.push(page.draft && page.busy ? 'reading weeks…' : 'nobody to show');
    if (rows.length > 10) words.push(`10 of ${rows.length}`);
    if (unread.length) words.push(`${range(unread).toLowerCase()} not read`);
    if (page.busy && rows.length) words.push('still reading');
    if (early && rows.length) words.push('waiver line estimated');
  } else {
    // The waiver line (byes and 0.0 weeks) comes after the page: 15 s+ on a first connect.
    words.push('Loading…');
  }
  $('synKey').textContent = words.join(' · ');
  $('synScale').textContent = scale ? describeHeat(scale, { what: '0, a pair whose weeks have nothing to do with each other' }) : '';
}

/**
 * Draw the box off what the page holds. Called at the end of every render.
 * `p`: { state, weeks, isPlayoff, team, proj(p, wire, week), past(p, week, wire), underWay(week),
 * back(p, week), refresh(), ask(Map week -> ids), load(weeks) }; the draft room (js/synergy-draft.js) adds
 * { draft: true, teams, flat, busy, linePool }.
 */
export function draw(p) {
  if (!$('synPanel')) return;
  if (page && page.token !== p.state.token) { pick = null; view = null; shownHtml = null; }
  page = { ...p, token: p.state.token };
  if (!wired) wire();
  paint();
}
