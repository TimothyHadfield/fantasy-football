// The draft room's board by position (Tim, 2026-12-02: "show a draft board or
// something so I can easily see how many players from each position I've
// already drafted").
//
// Two things, both drawn from the room's picks as they stand:
// 1. A one-line count in the sticky bar: my men at each position against the
//    league's starting slots (draft-model.js LEAGUE.starters). FLEX counts the
//    RB/WR/TE men past their own slots. Filled, part filled or empty.
// 2. A grid: teams across, each team's 1st, 2nd, ... pick down (in a snake that
//    is the round), a cell a pick coloured by position, my column marked.
//
// Pure helpers first (tested in tests/test-draft-board.mjs), then the drawing.

import { LEAGUE, slotAtPick, roundOf } from './draft-model.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/** The order the count reads in. */
const ORDER = ['QB', 'RB', 'WR', 'TE', 'FLEX', 'K', 'DST'];
const LABEL = { DST: 'D/ST' };

/**
 * My men at each position against the starting slots.
 * @param {string[]} positions one position per man of mine ('QB', 'RB', ... 'DST')
 * @returns {Array<{pos, label, have, need, state:'full'|'part'|'empty'}>}
 */
export function positionCounts(positions, starters = LEAGUE.starters, flexEligible = LEAGUE.flexEligible) {
  const n = {};
  for (const p of positions || []) n[p] = (n[p] || 0) + 1;
  const out = [];
  for (const pos of ORDER) {
    const need = starters[pos] || 0;
    if (!need) continue;
    const have = pos === 'FLEX'
      ? flexEligible.reduce((a, q) => a + Math.max(0, (n[q] || 0) - (starters[q] || 0)), 0)
      : n[pos] || 0;
    out.push({ pos, label: LABEL[pos] || pos, have, need, state: have >= need ? 'full' : have > 0 ? 'part' : 'empty' });
  }
  return out;
}

/**
 * The grid: one column a team, one row a team's nth pick.
 * Columns are ESPN's teams when every pick says its team (a followed draft,
 * snake or auction), in the order each first picked; else the snake's slots.
 * @param {Object} o
 * @param {Array<{playerId, overall, mine, teamId?}>} o.drafted
 * @param {number} o.teams
 * @param {number} o.rounds
 * @param {number} o.slot my slot (1 = first pick)
 * @param {number} o.current the pick on the clock
 * @returns {{cols:Array<{key, mine:boolean}>, rows:Array<Array<{d?:Object, next?:boolean, mine?:boolean}>>}}
 */
export function boardGrid({ drafted, teams, rounds, slot, current }) {
  const list = (drafted || []).slice().sort((a, b) => a.overall - b.overall);
  const byTeam = list.length > 0 && list.every((d) => d.teamId !== undefined && d.teamId !== null);
  const keyOf = (d) => (byTeam ? `t${d.teamId}` : `s${slotAtPick(d.overall, teams)}`);
  const keys = [];
  if (byTeam) {
    for (const d of list) if (!keys.includes(keyOf(d))) keys.push(keyOf(d));
    for (let i = keys.length; i < teams; i++) keys.push(`x${i}`);
  } else {
    for (let s = 1; s <= teams; s++) keys.push(`s${s}`);
  }
  const mineKey = (list.find((d) => d.mine) && keyOf(list.find((d) => d.mine))) || (byTeam ? null : `s${slot}`);
  const picks = new Map(keys.map((k) => [k, []]));
  for (const d of list) picks.get(keyOf(d)).push(d);
  const depth = Math.max(rounds || 0, ...[...picks.values()].map((x) => x.length));
  // The pick on the clock, where a snake puts it.
  const nextAt = !byTeam && current <= teams * rounds ? { r: roundOf(current, teams) - 1, k: `s${slotAtPick(current, teams)}` } : null;
  const rows = [];
  for (let r = 0; r < depth; r++) {
    rows.push(keys.map((k) => {
      const d = picks.get(k)[r];
      if (d) return { d, mine: k === mineKey };
      return { next: Boolean(nextAt && nextAt.r === r && nextAt.k === k), mine: k === mineKey };
    }));
  }
  return { cols: keys.map((k) => ({ key: k, mine: k === mineKey })), rows };
}

/** A short name for a cell: the last name, a D/ST's team. */
export function cellName(name, pos) {
  const s = String(name || '').trim();
  if (pos === 'DST') return s.replace(/\s*D\/ST$/i, '');
  const words = s.split(/\s+/);
  while (words.length > 1 && /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(words[words.length - 1])) words.pop();
  return words[words.length - 1] || s;
}

/**
 * Draw both into the page.
 * @param {Object} o boardGrid's options, plus
 * @param {function} o.playerOf id -> {name, pos} or null
 * @param {function} [o.cardAttr] id -> the preview attribute for a cell
 */
export function drawBoard(o) {
  const counts = document.getElementById('posCounts');
  const grid = document.getElementById('dboardGrid');
  const mine = (o.drafted || []).filter((d) => d.mine).map((d) => o.playerOf(d.playerId)).filter(Boolean);
  if (counts) {
    counts.innerHTML = positionCounts(mine.map((p) => p.pos)).map((c) =>
      `<span class="pc-${c.state}" data-pos="${c.pos}"><b>${esc(c.label)}</b> ${c.have}/${c.need}</span>`).join('');
  }
  if (!grid) return;
  const { cols, rows } = boardGrid(o);
  const head = '<tr><th class="dbd-rd"></th>' + cols.map((c, i) =>
    `<th class="${c.mine ? 'dbd-me' : ''}">${c.mine ? 'You' : i + 1}</th>`).join('') + '</tr>';
  const body = rows.map((row, r) => `<tr><th class="dbd-rd">${r + 1}</th>` + row.map((c) => {
    const me = c.mine ? ' dbd-me' : '';
    if (!c.d) return `<td class="dbd-c dbd-open${me}${c.next ? ' dbd-next' : ''}"></td>`;
    const p = o.playerOf(c.d.playerId);
    const pos = p ? p.pos : '';
    const attr = p && o.cardAttr ? o.cardAttr(c.d.playerId) : '';
    return `<td class="dbd-c${me}" data-pos="${esc(pos)}"><span${attr}>${esc(p ? cellName(p.name, pos) : '?')}</span></td>`;
  }).join('') + '</tr>').join('');
  // A readable cell on the phone (the grid scrolls sideways), the width shared out on a laptop.
  grid.innerHTML = `<table class="dbd-grid" style="min-width:${30 + cols.length * 66}px"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}
