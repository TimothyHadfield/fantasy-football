// THE "ESPN's projections" BOX on Stats (docs/december-wave-plan.md, phase F).
// The maths is js/proj-accuracy.js; this draws it.
//
// It asks ESPN for nothing (rule 20): `drawProjAccuracy` is handed the weekly
// rosters the Schedule-luck read already brought back.

import { projAccuracy, printedRow, MIN_GAMES, TOP, EARLIER, GAP_FLOOR, MIN_PAIRS } from './proj-accuracy.js';
import { signedText } from './view-switch.js';
import { esc, fmt, dash } from './standings-table.js';
import { enableSort, resort } from './sortable.js';
import { wirePops, hidePop } from './pop.js';
import { playerHref } from './links.js';
import { playerCardFromWeeks, registerRun, clearRuns, tipAttr, wireTips } from './player-card.js';
import { scope } from './prefs.js';

const $ = (id) => document.getElementById(id);
const prefs = scope('stats');
const VIEWS = ['positions', 'over', 'under', 'gap'];
const TABLE = { positions: 'paPos', over: 'paOver', under: 'paUnder', gap: 'paGap' };
const posName = (k) => (k === 'DST' ? 'D/ST' : k);
const count = (n) => n.toLocaleString('en-US');
const plural = (n, word) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;
const hide = (el, on) => { if (on) el.setAttribute('hidden', ''); else el.removeAttribute('hidden'); };

let view = VIEWS.includes(prefs.get('projAccView', 'positions')) ? prefs.get('projAccView', 'positions') : 'positions';
let rows = new Map();       // data-pa -> the row it is, for the previews (wired once)
let wired = false;

/** The box's one line: ESPN against a player's own average so far, once a game has three before it. */
export function versusLine(v) {
  if (!v || !v.n) return 'Scored minus projected, rostered players only.';
  const by = Math.abs(v.diff).toFixed(1);
  if (v.chance || by === '0.0') return 'Rostered players only. ESPN was not clearly closer than their own averages.';
  return `Rostered players only. ${v.diff < 0 ? 'ESPN was closer than a player’s own average'
    : 'A player’s own average was closer than ESPN'} by ${by} a game.`;
}

const gapName = (r) => (r.to === Infinity ? `${r.from}+` : `${r.from}–${r.to}`);
const signed2 = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}`;
const pct = (v) => `${Math.round(v)}%`;

function gapRow(r) {
  const key = `d:${r.from}`;
  rows.set(key, r);
  return `<tr><td class="name" data-v="${r.from}">${gapName(r)}</td><td>${count(r.n)}</td>` +
    `<td data-pa="${key}" data-v="${r.share}" tabindex="0">${pct(r.share)}${r.chance ? '<small>could be chance</small>' : ''}</td></tr>`;
}

/** The tables share one cell: the ones not showing are invisible, so the box holds still. */
function paintView() {
  for (const b of $('paView').querySelectorAll('button')) {
    const on = b.dataset.view === view;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  for (const v of VIEWS) {
    const box = $(TABLE[v]).parentNode;
    if (v === view) { box.removeAttribute('aria-hidden'); box.removeAttribute('inert'); }
    else { box.setAttribute('aria-hidden', 'true'); box.setAttribute('inert', ''); }
  }
}

function cardOf(key) {
  const r = rows.get(key);
  if (!r) return null;
  if (key.startsWith('d:')) {
    return {
      title: `${gapName(r)} points apart`,
      sub: r.range ? plural(r.range.weeks, 'week') : undefined,
      rows: [{ label: 'Pairs', html: count(r.n) }, { label: 'Higher one won', html: count(r.won) }],
      total: { label: 'Share', html: pct(r.share) },
      totals: r.range ? [{ label: '95% range', html: `${pct(r.range.lo)} to ${pct(r.range.hi)}` }] : [],
    };
  }
  const p = printedRow(r);
  const lines = [{ label: 'Scored', html: fmt(p.act) }, { label: 'Projected', html: fmt(p.proj) }];
  const spec = { title: r.name || posName(r.position), rows: lines, total: { label: 'Avg miss', html: signedText(p.miss) } };
  if (key.startsWith('p:')) {
    return {
      ...spec,
      totals: [{ label: 'Avg size', html: fmt(p.size) }, { label: 'Beaten', html: `${r.beat} of ${r.n}` }],
    };
  }
  return {
    ...spec,
    sub: r.range ? plural(r.range.weeks, 'week') : undefined,
    totals: [
      ...(r.range ? [{ label: '95% range', html: `${signedText(r.range.lo)} to ${signedText(r.range.hi)}` }] : []),
      ...(r.out ? [{ label: 'Didn’t play', html: count(r.out) }] : []),
      ...(r.zero ? [{ label: 'Projected, scored 0', html: count(r.zero) }] : []),
    ],
  };
}

const missCell = (key, r, p) => `<td data-pa="${esc(key)}" data-v="${p.miss}" tabindex="0">${signedText(p.miss)}` +
  `${r.chance ? '<small>could be chance</small>' : ''}</td>`;

function positionRow(r, name) {
  const p = printedRow(r);
  if (!r.n) return `<tr><td class="name">${name}</td><td>0</td><td>${dash}</td><td>${dash}</td><td>${dash}</td></tr>`;
  const key = `g:${r.position || 'all'}`;
  rows.set(key, r);
  return `<tr><td class="name">${name}</td><td>${count(r.n)}</td>${missCell(key, r, p)}` +
    `<td>${fmt(p.size)}</td><td>${p.beat}%</td></tr>`;
}

function playerRow(r, held, weeks, demo, byes) {
  const p = printedRow(r);
  const key = `p:${r.playerId}`;
  const href = playerHref(r.playerId);
  rows.set(key, { ...r, chance: false });
  const run = registerRun(playerCardFromWeeks(held, {
    playerId: r.playerId, name: r.name, position: r.position, proTeam: r.proTeam, proTeamId: r.proTeamId,
  }, { weeks, currentWeek: r.week, demo, href, byes }), 'projacc');
  return `<tr><td class="name"><a class="pref" href="${esc(href)}"${tipAttr(run)}` +
    ` aria-label="${esc(r.name)} — open them on the Players page">${esc(r.name)}</a></td>` +
    `<td>${esc(posName(r.position))}</td><td>${r.n}</td>${missCell(key, { chance: false }, p)}</tr>`;
}

/**
 * @param {Object} o
 * @param {Map|null} o.held week -> that week's rosters, as Stats holds them
 * @param {number[]|null} o.weeks the finished weeks, null while not known
 * @param {boolean} o.reading the rosters are still being read
 * @param {boolean} o.demo
 * @param {Object|null} o.byes the NFL bye weeks, for what a 0 means on a player's card
 */
export function drawProjAccuracy({ held, weeks, reading, demo, byes = null }) {
  if (!$('panelProjAcc')) return;
  if (!wired) {
    wired = true;
    $('paView').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-view]');
      if (!b || !VIEWS.includes(b.dataset.view)) return;
      view = b.dataset.view;
      prefs.set('projAccView', view);
      hidePop();
      paintView();
    });
    for (const v of VIEWS) {
      wirePops($(TABLE[v]), { selector: 'td[data-pa]', card: (el) => cardOf(el.dataset.pa) });
      enableSort($(TABLE[v]));
    }
    wireTips($('paOver'));
    wireTips($('paUnder'));
  }
  hidePop();
  clearRuns('projacc');
  rows = new Map();

  const out = held && weeks && weeks.length ? projAccuracy({ weekTeams: held, weeks }) : null;
  const any = Boolean(out && out.all.n);
  for (const id of ['paBody', 'paLede']) hide($(id), !any);
  if (any) $('paLede').textContent = versusLine(out.versus);
  const weeksOf = (l) => `${l.length === 1 ? 'Week' : 'Weeks'} ${l.join(', ')}`;
  const msg = !any
    ? (weeks && !weeks.length ? 'No finished week yet.'
      : reading ? 'Reading the weekly lineups…' : 'The weekly lineups could not be read.')
    : out.left.length ? `${weeksOf(out.left)} left out: lineups not read.` : '';
  $('paMsg').textContent = msg;
  hide($('paMsg'), !msg);
  const body = (v) => $(TABLE[v]).querySelector('tbody');
  if (!any) {
    for (const v of VIEWS) body(v).innerHTML = '';
    $('paPos').querySelector('tfoot').innerHTML = '';
    $('paNote').innerHTML = '';
    paintView();
    return;
  }

  const cardWeeks = [...held.keys()].map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  body('positions').innerHTML = out.positions.map((r) => positionRow(r, esc(posName(r.position)))).join('');
  $('paPos').querySelector('tfoot').innerHTML = positionRow({ ...out.all, name: 'All positions' }, 'All');
  for (const v of ['over', 'under']) {
    body(v).innerHTML = out[v].length
      ? out[v].map((r) => playerRow(r, held, cardWeeks, demo, byes)).join('')
      : `<tr><td class="name" colspan="4">Nobody has ${MIN_GAMES} games yet.</td></tr>`;
  }
  body('gap').innerHTML = out.gaps.length ? out.gaps.map(gapRow).join('')
    : `<tr><td class="name" colspan="3">No gap has ${MIN_PAIRS} pairs yet.</td></tr>`;
  for (const v of VIEWS) resort($(TABLE[v]));
  const apart = [
    out.all.out ? `${count(out.all.out)} didn’t play` : '',
    out.all.zero ? `${count(out.all.zero)} projected, scored 0` : '',
  ].filter(Boolean).join(' · ');
  paintView();

  const para = (l) => `<p>${l}</p>`;
  $('paNote').innerHTML = [
    `${weeksOf(out.weeks)}, regular season. Every player on a roster that week, starters and bench. Free agents are ` +
      'not here, so this is not ESPN&rsquo;s record on everyone.',
    '<strong>Avg miss</strong> = scored minus projected before the game. Below zero, ESPN was too high. ' +
      '<strong>Avg size</strong> = the same, ignoring the sign. <strong>Beaten</strong> = scored more than projected; ' +
      'a few big games lift the average, so under half is normal.',
    '<strong>Could be chance</strong> = not far enough from 0 to rule out luck, with the positions judged together ' +
      '(Holm, 5%) and All judged alone. The 95% range on each is its own, so it can miss 0 and still be chance. It treats each week as ' +
      'one observation (Student&rsquo;s t, week-clustered), because one odd Sunday moves a whole position. ' +
      'Judged this way, about one season in twenty would show any position as more than luck when none is.',
    `<strong>Too high</strong> and <strong>Too low</strong> = the ${TOP} players projected furthest too high and too low, ` +
      `with ${MIN_GAMES} or more games. Among this many players, some land this far out by luck alone.`,
    '<strong>By gap</strong> = every two rostered players at one position in one week, both projected ' +
      `${GAP_FLOOR} or more, by how far apart their projections were, and how often the higher one scored more. 50% is a coin toss. ` +
      `Tied scores are left out, and so is a gap with under ${MIN_PAIRS} pairs. The gaps are judged together, by week.`,
    ...(out.versus.n ? ['<strong>Own average</strong> = the average of a player&rsquo;s earlier games this season, once there are ' +
      `${EARLIER} (${plural(out.versus.n, 'game')} here). It counts only weeks they were on a roster, played, and ESPN projected above 0, ` +
      'so it leans on ESPN to know who was going to play.' +
      `${out.versus.range ? ` ESPN&rsquo;s miss minus the average&rsquo;s: ${signed2(out.versus.diff)} a game, 95% range ${signed2(out.versus.range.lo)} to ${signed2(out.versus.range.hi)}.` : ''}`] : []),
    '<strong>Didn&rsquo;t play</strong> = projected, and ESPN&rsquo;s stat line for the week is empty. ' +
      '<strong>Projected, scored 0</strong> = an older copy that doesn&rsquo;t say whether they played. Neither is a miss; ' +
      `a 0 from a player who did play is.${apart ? ` Left out: ${apart}.` : ''}`,
    `A projection of 0 (a bye, or ruled out before the game) is not counted${out.all.zeroScored
      ? `, even for the ${plural(out.all.zeroScored, 'time')} a player then scored` : ''}.` +
      (out.all.unread ? ` ${plural(out.all.unread, 'score')} missing.` : ''),
    'Nothing on the site is adjusted by this.',
  ].map(para).join('');
}
