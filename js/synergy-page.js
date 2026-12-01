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
import { countedWeeks, playoffsOn, wireSwitches } from './count-weeks.js';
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
const plural = (n) => `${n} week${n === 1 ? '' : 's'}`;

let page = null;      // what the last render handed over
let view = null;      // what is on screen, for the previews
let pick = null;      // the player chosen by hand; null = the one it opens on
let wired = false;
let seen = false;     // the box is on screen now (a page still loading is short, so it passes through)
let asked = null;     // the connection the missing lines were asked for

/** Everybody at the six positions: each squad as it stands in the first week held, then the wire. */
function everyone() {
  const { state } = page;
  const first = page.weeks.find((w) => w >= (state.currentWeek ?? 0) && state.rosterWeeks.has(w));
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

/** The weeks still to come that count (the Playoffs switch), and which of them the page holds. */
function weeksOf() {
  const { state } = page;
  const ahead = page.weeks.filter((w) =>
    w >= (state.currentWeek ?? 0) && !state.playedWeeks.includes(w) && !page.underWay(w));
  const want = countedWeeks(ahead, page.isPlayoff);
  const have = want.filter((w) => state.weekData.has(w) && state.rosterWeeks.has(w));
  return { have, unread: want.filter((w) => !have.includes(w)), playoffs: ahead.some(page.isPlayoff) };
}

function runFor(m, weeks) {
  return syn.runOf((w) => page.proj(m.p, m.wire, w), weeks, byeWeekOf(m.p, page.state.byes),
    value.fillOf(page.state.value.base, m.p.position));
}

/** A player with no real projection in any of the weeks is nobody's partner. */
const real = (run) => Boolean(run) && run.some((r) => !r.filled);

/** Every partner of one player, best Together first. */
function partners(men, me, who) {
  return men
    .filter((m) => m !== me && m.p.position === me.p.position && (who === 'all' || m.wire))
    .map((m) => ({ m, r: syn.pair(me.run, m.run) }))
    .filter((x) => x.r)
    .sort((x, y) => syn.byTogether(x.r, y.r));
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
  return (me ? '' : '<option value="" selected>choose a player…</option>') +
    group('Your players', men.filter(isMine)) +
    group('Free agents', men.filter((m) => m.wire)) +
    group('Other teams', men.filter((m) => !m.wire && !isMine(m)));
}

/** Says whether they played and for whom: anything less is as good as no line. */
const whole = (l) => Boolean(l) && typeof l === 'object' && typeof l.played === 'boolean' && l.gameTeam > 0;

/** One finished week as the Backup rule reads it: the page's own line, else the one read for it. */
function lineOf(m, w) {
  const own = page.past(m.p, w, m.wire);
  const got = whole(own) ? own : page.back ? page.back(m.p, w) : null;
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
  const men = [...teams.values()].filter((g) => g.length > 1).flat();
  const need = new Map();
  for (const w of page.state.playedWeeks) {
    const ids = [];
    for (const m of men) {
      const own = page.past(m.p, w, m.wire);
      if (own === 'wait') return null;
      if (whole(own) || byeWeekOf(m.p, page.state.byes) === w || page.back(m.p, w) !== undefined) continue;
      ids.push(m.p.playerId);
    }
    if (ids.length) need.set(w, ids);
  }
  return need;
}

/** Ask for them, once a page load, when the box is on screen. */
function askBack(all, me) {
  if (!seen || asked === page.token || !page.ask || !me || !syn.BACKUP_POS.includes(me.p.position)) return;
  if (!page.state.playedWeeks.length || !value.isBase(page.state.value.base)) return;
  if (!missing(all)) return;
  const token = asked = page.token;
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
    const r = syn.backup({ weeks: page.state.playedWeeks, a: at(me), b: at(m), bye: byeWeekOf(me.p, page.state.byes) });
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
  const { me } = view;
  const cell = (x, starts) =>
    `<td class="num${starts ? ' syn-on' : ''}"><span>${x.used.toFixed(1)}</span>${x.filled ? `<small>${x.bye ? 'BYE' : '0.0'}</small>` : ''}</td>`;
  const body = me.run.map((a, i) => {
    const b = hit.m.run[i];
    const none = a.filled && b.filled;
    return `<tr><td class="num sc-lead">${a.week}</td>${cell(a, !none && a.used >= b.used)}${cell(b, !none && b.used > a.used)}</tr>`;
  }).join('');
  const last = (m) => esc(m.p.position === 'DST' ? m.p.name.replace(/ D\/ST$/, '') : m.p.name.split(' ').slice(1).join(' ') || m.p.name);
  const foot = (label, v, cls = '') => `<tr${cls}><td class="name" colspan="2">${label}</td><td class="num">${v}</td></tr>`;
  return {
    title: `${me.p.name} + ${hit.m.p.name}`,
    tableHtml: `<table class="sc-rows syn-card"><thead><tr><th class="num">Wk</th><th class="num">${last(me)}</th>` +
      `<th class="num">${last(hit.m)}</th></tr></thead><tbody>${body}</tbody><tfoot>` +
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
  $('synWho').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-who]');
    if (!btn) return;
    prefs.set('synWho', WHO(btn.dataset.who));
    hidePop();
    paint();
  });
  wireSwitches(['synPlayoffs'], () => { hidePop(); paint(); });
  enableSort($('synTable'), { defaultIndex: 1 });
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
  const { have, unread, playoffs } = weeksOf();
  const who = WHO(prefs.get('synWho', 'free'));
  const all = everyone();
  for (const m of all) m.run = runFor(m, have);
  const enough = have.length >= syn.MIN_WEEKS;
  const men = all.filter((m) => real(m.run));
  const me = pick !== null
    ? all.find((m) => String(m.p.playerId) === String(pick)) || null
    : enough ? opensOn(men) : null;

  $('synPlayoffsWrap').hidden = !playoffs;
  for (const b of $('synWho').querySelectorAll('button')) b.classList.toggle('on', b.dataset.who === who);
  const html = selectHtml(all, me);
  // Only when it changed: a native list that is open must not be rebuilt.
  if (view === null || view.html !== html) $('synPick').innerHTML = html;

  const rows = me && enough && real(me.run) ? partners(men, me, who) : [];
  view = { me, rows, html };
  const scale = heatScale(rows.flatMap((x) => [x.r.synergy, -x.r.synergy]));
  const table = $('synTable');
  table.hidden = !rows.length;
  table.classList.toggle('syn-free', who === 'free');
  table.querySelector('tbody').innerHTML = rows.map(({ m, r }) => {
    const heat = heatOf(r.synergy, scale);
    return `<tr data-id="${esc(m.p.playerId)}"><td class="name" data-syn>${esc(m.p.name)}</td>` +
      `<td class="num avg" data-syn data-v="${r.together}" tabindex="0">${r.together.toFixed(1)}</td>` +
      `<td class="num${heat ? ` ${heat.cls}` : ''}" data-syn data-v="${r.synergy}">${signed(r.synergy)}${heatMarkHtml(heat)}</td>` +
      `<td class="syn-own">${esc(m.owner || 'Free agent')}</td></tr>`;
  }).join('');
  resort(table);

  const back = me ? backupHtml(all, me) : '';
  $('synBack').innerHTML = back;
  $('synBack').hidden = !back;

  askBack(all, me);

  const words = [];
  if (!enough) {
    words.push(playoffs && !playoffsOn() && have.length + unread.length < syn.MIN_WEEKS ? 'Turn on Playoffs: one week left.'
      : unread.length ? 'Reading weeks…' : 'Needs two weeks to come.');
  } else if (value.isBase(state.value.base)) {
    words.push(range(have));
    if (me && !rows.length) words.push('nobody to show');
    if (rows.length > 10) words.push(`10 of ${rows.length}`);
    if (unread.length) words.push(`${range(unread).toLowerCase()} not read (Rest of season, below)`);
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
 * back(p, week), refresh(), ask(Map week -> ids) }.
 */
export function draw(p) {
  if (!$('synPanel')) return;
  if (page && page.token !== p.state.token) { pick = null; view = null; }
  page = { ...p, token: p.state.token };
  if (!wired) wire();
  paint();
}
