// The Playoffs page's Bracket and Team guide boxes (Tim, 2026-11-29;
// docs/playoff-bracket-plan.md). Drawing and taps only: every figure comes from
// js/bracket.js, which reads them off the page's own simulated seasons.
//
//   Bracket     the most likely bracket. A tap on a team moves them on from
//               that game (the same team again clears it, the other team swaps
//               it); "Clear picks" undoes all of them. Each pick re-plays the
//               bracket in every simulated season with that result fixed.
//   Team guide  one team: how often each seed and the title chance from there,
//               and for each game left which result is better for them.
//
// js/playoffs-page.js calls `updateBracket` whenever its Teams table is drawn.

import * as bracket from './bracket.js';
import { statCard, clearPops, wirePops } from './pop.js';
import { heatMarkHtml } from './heat.js';
import * as mv from './mini-viz.js';

// The player list's short manager names ("Andrew L"), so one manager reads the
// same in both boxes. Loaded the way the page loads that file — on its own, so
// this box still draws (with full names) if it cannot be.
let firstNames = null;
import('./playoffs-players.js').then((m) => {
  firstNames = m.firstNames;
  if (state.ctx) render();
}).catch(() => {});

const $ = (id) => document.getElementById(id);
const POP = 'pobr';
/** More "doesn't matter" games than this are counted in one line, not listed. */
export const FLAT_LIST_MAX = 10;
const MINUS = '−';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const count = (n) => Number(n).toLocaleString('en-US');

const state = {
  ctx: null,            // what the page last handed over
  base: null,           // { key, sim, locks } — the run with no picks
  picked: null,         // { key, sim } — the run with the picks, when there are any
  choices: {},          // 'round:index' -> teamId
  teamId: null,         // the guide's team; null = the reader's own
  pickerHtml: '',
  wired: false,
};

/** A whole per cent the way the page prints one (handed over by the page). */
const pct = (p) => (state.ctx && state.ctx.pct ? state.ctx.pct(p) : `${Math.round(p * 100)}%`);

/** A difference in whole points with its sign: "+3%", "−2%". */
function signed(points) {
  return `${points > 0 ? '+' : points < 0 ? MINUS : ''}${Math.abs(points)}%`;
}

function roundName(round, rounds) {
  if (round === rounds - 1) return 'Final';
  if (round === rounds - 2) return 'Semi-finals';
  return `Round ${round + 1}`;
}

// ---------------------------------------------------------------- the runs

/** The run with no picks: the page's own, unless real playoff results are in. */
function baseRun(ctx) {
  const { inputs, data } = ctx;
  if (!inputs) return null;
  const locks = bracket.locksFrom(data.playoffGames, inputs.playoff ? inputs.playoff.weeks : []);
  if (!locks.results.length) {
    // No real result to hold: the Teams table's run is the bracket's run.
    return ctx.sim && ctx.sim.record ? { key: inputs.key, sim: ctx.sim, locks: null } : null;
  }
  const key = `${inputs.key}|${JSON.stringify(locks)}`;
  if (state.base && state.base.key === key) return state.base;
  return { key, sim: bracket.runBracket(inputs, { runs: ctx.runs, seed: ctx.seed, locks }), locks };
}

/** The run the boxes show: with the picks when there are any. */
function currentRun() {
  const { ctx, base } = state;
  const first = bracket.bracketView(base.sim, state.choices, base.locks);
  if (!first) return null;
  state.choices = first.choices;
  if (!first.picks.length) {
    state.picked = null;
    return { sim: base.sim, view: first };
  }
  const key = `${base.key}|${JSON.stringify(first.picks)}`;
  if (!state.picked || state.picked.key !== key) {
    state.picked = {
      key,
      sim: bracket.runBracket(ctx.inputs, { runs: ctx.runs, seed: ctx.seed, picks: first.picks, locks: base.locks }),
    };
  }
  return { sim: state.picked.sim, view: bracket.bracketView(state.picked.sim, state.choices, base.locks) };
}

// --------------------------------------------------------------- the bracket

/**
 * A team's projected points in that round's week: the page's own figure for
 * its Teams table (`ctx.proj`, js/playoffs-page.js `weekFigures`), drawn as that
 * table draws it — one decimal, the same colour step and end-of-scale mark.
 * Nothing in a week the team sits out; "—" where the page has no projection.
 */
function projCell(m, s, week) {
  if (m.bye) return '<span class="br-num br-proj"></span>';
  const f = state.ctx && typeof state.ctx.proj === 'function' && week != null ? state.ctx.proj(week, s.teamId) : null;
  if (!f) return '<span class="br-num br-proj muted">—</span>';
  const h = f.heat;
  return `<span class="br-num br-proj${h ? ` ${h.cls}` : ''}">${f.text}${heatMarkHtml(h)}</span>`;
}

function teamRow(m, s, round, week, names, myId) {
  const name = names.get(s.teamId) || `Team ${s.teamId}`;
  const cls = ['br-team', s.state || '', s.teamId === myId ? 'me' : ''].filter(Boolean).join(' ');
  const win = m.bye ? '<span class="br-num muted">bye</span>'
    : s.state === 'in' ? '<span class="br-num br-mark">✓</span>'
      : s.state === 'out' ? '<span class="br-num br-mark muted">✕</span>'
        : `<span class="br-num">${s.win === null ? '—' : pct(s.win)}</span>`;
  const inner =
    `<span class="br-seed">${s.seed}</span><span class="br-name">${esc(name)}</span>` +
    projCell(m, s, week) +
    `<span class="br-num">${pct(s.reach)}</span>${win}`;
  if (m.bye || m.locked) return `<div class="${cls}" data-team="${esc(s.teamId)}">${inner}</div>`;
  // No aria-label: the button's own text (seed, name, both figures) is what
  // a screen reader should say, and aria-pressed says it is the one picked.
  return `<button type="button" class="${cls}" data-team="${esc(s.teamId)}" data-round="${round}" ` +
    `data-index="${m.index}" aria-pressed="${s.state === 'in'}">${inner}</button>`;
}

function bracketHtml(view, names, myId) {
  const rounds = view.rounds.length;
  const cols = view.rounds.map((r, round) => {
    const games = r.matches.map((m) =>
      `<div class="br-match${m.bye ? ' bye' : ''}${m.locked ? ' final' : ''}" data-round="${round}" data-index="${m.index}">` +
      [m.a, m.b].filter(Boolean).map((s) => teamRow(m, s, round, r.week, names, myId)).join('') +
      '</div>').join('');
    return `<div class="br-round" data-round="${round}">` +
      `<div class="br-head"><span class="br-wk">${roundName(round, rounds)}` +
      `${r.week != null ? ` <span class="muted">· Wk ${r.week}</span>` : ''}</span>` +
      '<span class="br-col" title="Their projected points that week: the Teams table’s figure.">Proj</span>' +
      '<span class="br-col" title="How often this team reached this round in the simulated seasons.">Gets here</span>' +
      '<span class="br-col" title="Their chance of beating the team shown that week.">Wins</span></div>' +
      `<div class="br-games">${games}</div></div>`;
  });
  const c = view.champion;
  const champ = c
    ? `<div class="br-round br-champ"><div class="br-head"><span class="br-wk">Champion</span>` +
      '<span class="br-col" title="How often this team won the title in the simulated seasons.">Title</span></div><div class="br-games"><div class="br-match bye">' +
      `<div class="br-team${c.teamId === myId ? ' me' : ''}" data-team="${esc(c.teamId)}">` +
      `<span class="br-seed">${c.seed}</span><span class="br-name">${esc(names.get(c.teamId) || '')}</span>` +
      `<span class="br-num">${pct(c.reach)}</span></div></div></div></div>`
    : '';
  return `<div class="br-rounds" style="--br-rounds:${rounds}">${cols.join('')}${champ}</div>`;
}

function bracketNote(sim, view, ctx) {
  const meta = sim.playoff || {};
  const field = meta.teams;
  const said = ctx.data.playoffs || {};
  // The regular season is over and the seeds are ESPN's: nothing to explain.
  const espns = meta.seedsFrom === 'espn';
  const parts = [
    espns ? 'Seeds are ESPN’s own.' : `Seeds: the ${field} teams with the highest Playoffs %, in order of their average place in the final table over the ` +
    `${count(sim.runs)} simulated seasons, each drawn once. In any one season the seeds can differ.`,
    'Proj is that team’s projected points in that round’s week: the figure, and the colour, of the Teams table’s column for that week. ' +
    'Move a team on and the next round shows what they are projected there.',
    'Gets here is how often that team reached that round in those seasons: Playoffs % in the first round, ' +
    'Title % in the champion’s slot. Wins is the chance of beating the team shown, from the two projected totals that week and the league’s spread.',
    'With no pick, the side more likely to win is drawn in the next round. A pick fixes that game in every simulated season: ' +
    'the team you move on wins its game in that round whoever it meets, and the other team shown loses theirs ' +
    '(with a bye that round, they lose their next game). The regular season and the seeds do not change.',
    `The bracket is fixed by seed${meta.byes ? `, the top ${meta.byes} skip the first round` : ''}, and a tied playoff game goes to the higher seed.` +
    `${espns ? '' : ' Seeds are ordered by wins, then points for; divisions and head-to-head tie-breaks are not modelled.' +
      `${said.reseed === true ? ' This league reseeds after each round; that is not modelled either.' : ''}`}`,
    view.rounds.some((r) => r.matches.some((m) => m.locked))
      ? 'A playoff game already final is locked on its real winner.' : '',
  ];
  return parts.filter(Boolean).map((s) => `<p>${s}</p>`).join('');
}

// ----------------------------------------------------------------- the guide

function seedTableHtml(guide) {
  const rows = guide.rows.map((r) => {
    const label = r.seed === null ? 'Miss' : String(r.seed);
    const best = r.seed !== null && r.seed === guide.best;
    const thin = r.seasons > 0 && r.seasons < bracket.MIN_SEASONS;
    const card = r.seasons ? statCard({
      title: r.seed === null ? 'Missing the playoffs' : `Seed ${r.seed}`,
      rows: [
        { label: 'Seasons there', value: `${count(r.seasons)} of ${count(guide.runs)}` },
        { label: 'Titles from there', value: count(Math.round(r.title * r.seasons)) },
      ],
      total: { label: 'Title chance', value: pct(r.title).replace('&lt;', '<').replace('&gt;', '>') },
      foot: thin ? 'Few seasons: a rough figure.' : '',
    }, { prefix: POP }) : '';
    return `<tr class="${[best ? 'best' : '', thin ? 'thin' : '', r.seasons ? '' : 'never'].filter(Boolean).join(' ')}" data-seed="${r.seed ?? 'miss'}">` +
      `<td class="name">${label}${best ? ' <span class="br-tag">best</span>' : ''}</td>` +
      `<td data-v="${r.p}">${r.seasons ? pct(r.p) + mv.meterHtml(r.p) : '<span class="muted">—</span>'}</td>` +
      `<td data-v="${r.title ?? ''}"${card}>${r.seasons ? pct(r.title) + mv.meterHtml(r.title) : '<span class="muted">—</span>'}</td>` +
      `<td class="muted">${count(r.seasons)}</td></tr>`;
  }).join('');
  return '<thead><tr><th class="name">Seed</th><th>Chance</th><th>Title from there</th><th>Seasons</th></tr></thead>' +
    `<tbody>${rows}</tbody>`;
}

function rootTableHtml(guide, short) {
  const KEYS = [['title', 'Title'], ['playoffs', 'Playoffs'], ['bye', 'Bye']];
  const nameOf = (id) => short.get(String(id)) || `Team ${id}`;
  const plain = (p) => pct(p).replace('&lt;', '<').replace('&gt;', '>');
  // Games that change nothing are each listed while they are few (the last
  // weeks of a season, which is what the box is for); early in a season there
  // are dozens, and one line says so instead.
  const flat = guide.rows.filter((r) => r.root === null);
  const fold = flat.length > FLAT_LIST_MAX;
  const listed = fold ? guide.rows.filter((r) => r.root !== null) : guide.rows;
  const folded = fold
    ? '<tr class="flat fold"><td></td>' +
      `<td class="name muted">${flat.length} other games</td>` +
      '<td colspan="3" class="d-zero" data-k="none">doesn’t matter</td></tr>'
    : '';
  // One scale for every swing bar in the table: the largest change shown.
  const swingMax = mv.sharedMax(listed.flatMap((r) => KEYS.map(([k]) => (r[k] && r[k].matters ? r[k].points : null))));
  const rows = listed.map((r) => {
    const rootId = r.root === 'home' ? r.homeId : r.root === 'away' ? r.awayId : null;
    const otherId = r.root === 'home' ? r.awayId : r.homeId;
    const game = `${nameOf(r.homeId)} v ${nameOf(r.awayId)}`;
    const open = `<tr class="${r.own ? 'own' : r.root ? '' : 'flat'}" data-home="${esc(r.homeId)}" data-away="${esc(r.awayId)}">` +
      `<td>${r.week ?? ''}</td>`;
    if (rootId === null) {
      // Nothing clears the noise: one cell says so; both ends are a tap away.
      const card = statCard({
        title: 'Doesn’t matter',
        sub: `Week ${r.week} · ${game}`,
        rows: KEYS.flatMap(([k, label]) => [
          { label: `${label}, ${nameOf(r.homeId)} wins`, value: plain(r.home[k]) },
          { label: `${label}, ${nameOf(r.awayId)} wins`, value: plain(r.away[k]) },
        ]),
        foot: 'Every difference is inside the simulation’s noise.',
      }, { prefix: POP });
      return `${open}<td class="name muted">${esc(game)}</td>` +
        `<td colspan="3" class="d-zero" data-k="none"${card}>doesn’t matter</td></tr>`;
    }
    const who = r.own
      ? `<strong>Win</strong> v ${esc(nameOf(otherId))}`
      : `<strong>${esc(nameOf(rootId))}</strong> over ${esc(nameOf(otherId))}`;
    const cells = KEYS.map(([k, label]) => {
      const f = r[k];
      const a = f.side === 'home' ? r.home : r.away;
      const b = f.side === 'home' ? r.away : r.home;
      const aId = f.side === 'home' ? r.homeId : r.awayId;
      const bId = f.side === 'home' ? r.awayId : r.homeId;
      const card = statCard({
        title: `${label} chance`,
        sub: `Week ${r.week} · ${nameOf(r.homeId)} v ${nameOf(r.awayId)}`,
        rows: [
          { label: `If ${nameOf(aId)} wins`, note: `${count(a.seasons)} seasons`, value: plain(a[k]) },
          { label: `If ${nameOf(bId)} wins`, note: `${count(b.seasons)} seasons`, value: plain(b[k]) },
        ],
        total: { label: 'Difference', value: signed(f.points) },
        foot: f.matters ? '' : 'Inside the simulation’s noise.',
      }, { prefix: POP });
      const cls = !f.matters ? 'd-zero' : f.points > 0 ? 'd-up' : 'd-down';
      return `<td class="${cls}" data-k="${k}" data-v="${f.matters ? f.points : 0}"${card}>${f.matters ? signed(f.points) + mv.swingHtml(f.points, swingMax) : '—'}</td>`;
    }).join('');
    return `${open}<td class="name">${who}</td>${cells}</tr>`;
  }).join('') + folded;
  const none = '<tr class="empty-row"><td colspan="5">The regular season is over: no games left to root in.</td></tr>';
  return '<thead><tr><th>Wk</th><th class="name">Root for</th><th>Title</th><th>Playoffs</th><th>Bye</th></tr></thead>' +
    `<tbody>${rows || none}</tbody>`;
}

function guideNote(sim) {
  const runs = count(sim.runs);
  return [
    `Both tables count the same ${runs} simulated seasons as Playoffs % and the bracket above, picks included.`,
    `Best position: how often this team ended the regular season on each seed, and how often it won the title in just those seasons. ` +
    `Best is the highest title chance among seeds held in at least ${bracket.MIN_SEASONS} seasons.`,
    'Who to root for: the seasons are split by who won that game, and this team’s chance is counted in each half. ' +
    'The figure is one half minus the other, in whole points; their own games come first.',
    `A difference shows “—” when it is under ${bracket.NOISE_Z} times the gap luck alone makes between two such halves ` +
    `(about 1 to 3 points with ${runs} seasons), when it prints as 0, or when one result came up in fewer than ` +
    `${bracket.MIN_SEASONS} seasons. Tap a figure for both ends.`,
  ].map((s) => `<p>${s}</p>`).join('');
}

// -------------------------------------------------------------------- render

function blank(msg) {
  $('poBracket').innerHTML = `<p class="br-empty">${msg}</p>`;
  $('poBracketNote').innerHTML = '';
  $('poBracketReset').disabled = true;
  $('poGuide').hidden = true;
  $('poGuideEmpty').hidden = false;
  $('poGuideEmpty').innerHTML = msg;
  $('poGuideKey').hidden = true;
  $('poGuideNote').innerHTML = '';
}

function syncPicker(data, myId) {
  const sel = $('poGuideTeam');
  const ids = data.teams.map((t) => String(t.id));
  const want = state.teamId !== null && ids.includes(String(state.teamId)) ? String(state.teamId)
    : myId !== null && myId !== undefined && ids.includes(String(myId)) ? String(myId) : ids[0];
  // The chosen option is written into the markup (and only when it changes),
  // so the picker is right however the page got here.
  const html = data.teams.map((t) =>
    `<option value="${esc(t.id)}"${String(t.id) === want ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
  if (state.pickerHtml !== html) { sel.innerHTML = html; state.pickerHtml = html; }
  return data.teams.find((t) => String(t.id) === want)?.id ?? null;
}

function render() {
  const ctx = state.ctx;
  if (!ctx || !ctx.data) return;
  wire();
  clearPops(POP);
  const myId = ctx.data.isDemo ? null : ctx.myTeamId ?? null;
  const teamId = syncPicker(ctx.data, myId);

  state.base = baseRun(ctx);
  const cur = state.base && state.base.sim ? currentRun() : null;
  if (!cur) {
    state.picked = null;
    return blank(ctx.message || 'No bracket to draw yet.');
  }
  const { sim, view } = cur;
  const names = new Map(ctx.data.teams.map((t) => [t.id, t.name]));

  $('poBracket').innerHTML = bracketHtml(view, names, myId);
  $('poBracketReset').disabled = !view.picks.length;
  $('poBracketNote').innerHTML = bracketNote(sim, view, ctx);

  const seeds = bracket.seedGuide(sim, teamId);
  const roots = bracket.rootGuide(sim, teamId);
  $('poGuide').hidden = false;
  $('poGuideEmpty').hidden = true;
  $('poSeedTable').innerHTML = seeds ? seedTableHtml(seeds) : '';
  const short = firstNames
    ? firstNames(ctx.data.teams)
    : new Map(ctx.data.teams.map((t) => [String(t.id), t.name]));
  $('poRootTable').innerHTML = roots ? rootTableHtml(roots, short) : '';
  $('poGuideKey').hidden = false;
  $('poGuideKey').textContent = 'First team winning minus the other. “—”: too small to tell.';
  $('poGuideNote').innerHTML = guideNote(sim);
}

function wire() {
  if (state.wired) return;
  state.wired = true;
  $('poBracket').addEventListener('click', (e) => {
    const btn = e.target.closest ? e.target.closest('button.br-team') : null;
    if (!btn) return;
    const team = state.ctx.data.teams.find((t) => String(t.id) === btn.dataset.team);
    if (!team) return;
    state.choices = bracket.toggleChoice(state.choices, Number(btn.dataset.round), Number(btn.dataset.index), team.id);
    render();
  });
  $('poBracketReset').addEventListener('click', () => {
    state.choices = {};
    render();
  });
  $('poGuideTeam').addEventListener('change', (e) => {
    const team = state.ctx.data.teams.find((t) => String(t.id) === e.target.value);
    state.teamId = team ? team.id : null;
    render();
  });
  wirePops($('poGuide'));
}

/**
 * Draw both boxes from what the page has.
 *
 * @param {Object} ctx
 * @param {Object} ctx.data     the normalised schedule
 * @param {Object|null} ctx.inputs `simInputs()`: the simulation's inputs + `key`
 * @param {Object|null} ctx.sim the page's run (made with `record: true`), or
 *        null while it is being worked out
 * @param {*} [ctx.myTeamId]
 * @param {number} ctx.runs
 * @param {number} ctx.seed
 * @param {(p:number)=>string} ctx.pct the page's whole-per-cent text
 * @param {(week:number, teamId:*)=>({text:string, heat:Object|null}|null)} [ctx.proj]
 *        a team's projected points in a playoff week, as the Teams table
 *        prints it (js/playoffs-page.js `weekFigures`)
 * @param {string} [ctx.message] what the Teams table says when it has no odds
 */
export function updateBracket(ctx) {
  if (!$('poBracket') || !$('poGuide')) return;
  // A different league: the picks and the picked team were about the old one.
  if (state.ctx && state.ctx.data && ctx.data &&
      state.ctx.data.leagueName !== ctx.data.leagueName) {
    state.choices = {};
    state.teamId = null;
  }
  state.ctx = ctx;
  render();
}
