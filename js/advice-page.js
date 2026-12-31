// "OUR ADVICE" ON THE SEASON REVIEW: the drawing (the season vault, slice 3).
//
// Tim, 2026-12-31: "was our advice any good?". Every figure is js/advice-check.js's.
// One manager's season never gets a verdict ("too few weeks to tell"); the
// league line carries it. A difference is printed as its two printed ends
// subtracted. A tap on a week opens its swaps (js/pop.js).

import { checkAdvice, leagueOf, followedWeeks } from './advice-check.js';
import { statCard } from './pop.js';
import { esc } from './mini-viz.js';
import { signedText, pointsText } from './season-review.js';
import { viewKey } from './autopilot.js';
import { memoryKey } from './auto-lineup.js';

const round1 = (v) => Math.round(v * 10) / 10 + 0;
const signed2 = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`;
const toned = (v, text) => `<span class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${text}</span>`;
const weekList = (ws) => `week${ws.length === 1 ? '' : 's'} ${ws.join(', ')}`;

const kept = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
/** The autopilot's weeks for a team, off what this browser holds. */
export const followedHere = (cfg) => (cfg && cfg.teamId !== null && cfg.teamId !== undefined
  ? followedWeeks(kept(viewKey(cfg.leagueId, cfg.season, cfg.teamId)), kept(memoryKey(cfg.leagueId, cfg.season, cfg.teamId)))
  : new Map());

let last = { weekTeams: null, weeks: '', check: null };
/** The whole league's check, worked out once for the same squads and weeks. */
function checked(weekTeams, weeks, slots) {
  const key = weeks.join();
  if (last.weekTeams !== weekTeams || last.weeks !== key) last = { weekTeams, weeks: key, check: checkAdvice({ weekTeams, weeks, slots }) };
  return last.check;
}

function sheetOf(r, name, auto) {
  const swaps = r.swaps.map((s) => `<tr><td class="name">${s.in ? esc(s.in) : 'Nobody'}</td>` +
    `<td class="name">${s.out ? esc(s.out) : 'Open slot'}${s.empty && s.out ? '<span class="sc-note">no points due</span>' : ''}</td>` +
    `<td class="num">${signed2(s.promised)}</td><td class="num">${toned(s.got, signed2(s.got))}</td></tr>`).join('');
  return {
    title: name, sub: `Week ${r.week}${r.group === 'empty' ? ' · empty chair' : r.group === 'choice' ? ' · real choice' : ''}`,
    tableHtml: '<table class="sc-rows"><thead><tr><th class="name">Start</th><th class="name">Sit</th><th class="num">Promised</th><th class="num">Got</th></tr></thead>' +
      `<tbody>${swaps}</tbody><tfoot><tr class="sc-total"><td class="name" colspan="2">${r.set.toFixed(2)} → ${r.ours.toFixed(2)}</td>` +
      `<td class="num">${signed2(r.promisedSaid)}</td><td class="num">${signed2(r.gotSaid)}</td></tr></tfoot></table>`,
    foot: auto ? `Autopilot set this week${auto.recorded ? '; its log has it' : ''}.` : '',
  };
}

/**
 * @param {Object} o
 * @param {Function} o.$ by id
 * @param {{id, name}} o.team the manager on show
 * @param {boolean} o.mine is that Tim's own team
 * @param {'none'|'loading'|'ready'|'failed'} o.extras the squads, `why` they are not here
 * @param {Map} o.weekTeams @param {number[]} o.weeks @param {number[]} o.slots
 * @param {Map} o.followed `followedHere`
 * @param {boolean} o.onCopy served by the synced copy, which has no autopilot log
 */
export function renderAdvice({ $, team, mine, extras, why, weekTeams, weeks, slots, followed, onCopy }) {
  const parts = ['advTiles', 'advLeague', 'advCols', 'advKey', 'advExplain'];
  const only = (text) => {
    $('advLine').textContent = text;
    $('advLine').hidden = !text;
    for (const id of parts) $(id).hidden = Boolean(text);
  };
  if (extras !== 'ready' || !weekTeams) return only(extras === 'loading' ? 'Reading rosters…' : why || 'Rosters not read.');
  const check = checked(weekTeams, weeks, slots);
  const rows = check.rows.filter((r) => String(r.teamId) === String(team.id));
  const missing = [...check.left, ...check.teamLeft.filter((x) => String(x.teamId) === String(team.id)).map((x) => x.week)].sort((a, b) => a - b);
  if (!rows.length) return only(missing.length ? `Not held: ${weekList(missing)}.` : 'No finished week yet.');
  only('');

  const set = round1(rows.reduce((a, r) => a + r.set, 0));
  const ours = round1(rows.reduce((a, r) => a + r.ours, 0));
  const diff = round1(ours - set);
  const tile = (k, v, small) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><small>${small}</small></div>`;
  $('advTiles').innerHTML =
    tile(mine ? 'You set' : 'Was set', pointsText(set), `${rows.length} week${rows.length === 1 ? '' : 's'}`) +
    tile('Our lineup', pointsText(ours), '&nbsp;') +
    tile('+/−', toned(diff, signedText(diff)), 'too few weeks to tell');

  const L = leagueOf(check.rows);
  const give = (a) => (a.give === null ? '' : ` ± ${a.give.toFixed(1)}`);
  $('advLeague').textContent = `League: ${signedText(L.all.got)}${give(L.all)} a week, checked before every kickoff. ` +
    `${L.all.give === null ? 'Too few weeks to tell' : L.all.luck ? 'Could be luck' : 'More than luck'}.`;
  const group = (label, a) => `<tr><td class="txt">${label}</td><td>${a.n}</td><td>${a.n
    ? `${signedText(a.got)}${give(a)}${a.luck ? '<div class="rv-pos">could be luck</div>' : ''}` : '—'}</td></tr>`;
  $('advGroups').innerHTML = '<table class="rv-table"><thead><tr><th class="txt">League</th><th>Lineups</th><th>Got, avg</th></tr></thead><tbody>' +
    group('Empty chair', L.empty) + group('Real choice', L.choice) + group('All lineups', L.all) +'</tbody></table>';

  $('advWeeks').innerHTML = '<table class="rv-table"><thead><tr><th class="txt">Week</th><th>Promised</th><th>Got</th></tr></thead><tbody>' +
    rows.map((r) => {
      const auto = mine ? followed.get(r.week) : null;
      const tags = [r.group === 'empty' ? 'empty chair' : '', auto && r.changed ? 'followed' : '', auto && auto.recorded ? 'recorded' : ''].filter(Boolean);
      const week = `<td class="txt">${r.week}${tags.length ? ` <span class="rv-pos">${tags.join(' · ')}</span>` : ''}</td>`;
      if (!r.changed) return `<tr>${week}<td colspan="2" class="rv-pos">${auto ? 'followed' : 'same'}</td></tr>`;
      const got = round1(r.gotSaid);
      return `<tr class="adv-go"${statCard(sheetOf(r, team.name, auto), { prefix: 'rv' })}>${week}<td>${signedText(round1(r.promisedSaid))}</td>` +
        `<td>${toned(got, signedText(got))}</td></tr>`;
    }).join('') + '</tbody></table>';
  $('advKey').textContent = [rows.some((r) => r.changed) ? 'Tap a week for the swaps.' : '',missing.length ? `Not held: ${weekList(missing)}.` : '',
    mine && onCopy && !followed.size ? 'The autopilot’s log stays on the laptop.' : ''].filter(Boolean).join(' ');
}
