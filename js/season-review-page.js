// THE SEASON REVIEW PAGE (season-review.html).
//
// Tim, 2026-12-15: "One thing is fantasy the regular season ended so we could
// do some stuff with that." One manager at a time: record and luck, best and
// worst week, points left on the bench, best pickup, every trade, and the
// league's awards, with a picture to send like Summary's.
//
// NOTHING IS CALCULATED HERE. js/season-review.js puts the review together
// from figures the site already has (its header names the owner of each); this
// file reads the league the way the pages that own those figures read it, and
// draws:
//
//   record, place,    the games `fetchSeasonData` hands the Stats and Summary
//   points, LUCK      pages (the sample league: `generateDemoLeague`), over
//                     the weeks in which every game is final (`finishedWeeks`,
//                     js/summary-trend.js)
//   bench             each week's rosters as the Week recap reads them (the
//                     sample league: `generateDemoWeekRosters`)
//   pickups, trades   the season's moves and rosters as the Decisions page
//                     reads them (`fetchDecisionWorld`, js/season.js)
//
// The draft against the perfect draft is NOT here: the Draft page's review is
// built inside js/draft-page.js and cannot be read from another page yet.

import { generateDemoLeague } from './demo.js';
import { generateDemoWeekRosters } from './demo-rosters.js';
import { fetchSeasonData, fetchSchedule, fetchDecisionWorld } from './season.js';
import * as espn from './espn.js';
import * as capture from './capture.js';
import { finishedWeeks } from './summary-trend.js';
import { standingsExplain } from './standings-table.js';
import { statCard, clearPops, wirePops } from './pop.js';
import { statsHref, weekHref } from './links.js';
import { resultStripsHtml, swingHtml, sharedMax, esc } from './mini-viz.js';
import { scope } from './prefs.js';
import { savedConfig, onConnection } from './connection.js';
import {
  buildReview, factsOf, reviewText, recordText, signedText, pointsText, placeText,
} from './season-review.js';
import { CARD_W, CARD_SCALE, INK, cardFont, clip, safeContext, sizeCard, fileSlug, wireSend } from './send-card.js';

const $ = (id) => document.getElementById(id);
const prefs = scope('review');
const POP = 'rv';
/** How many pickups the box lists: the box never scrolls. */
const PICKUPS_SHOWN = 5;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const one = (v) => (isNum(v) ? v.toFixed(1) : '—');
const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

const state = {
  source: prefs.get('source', 'demo'),
  league: null,        // { season, name, isDemo, teams, played }
  weeks: [],           // the weeks completely over
  seasonWeeks: null,   // how many the regular season has
  weekTeams: null,     // week -> rosters, for the bench
  moveTeams: null,     // week -> rosters the moves are followed on (sample league only)
  moves: null,
  nameOf: null,
  extras: 'none',      // 'loading' | 'ready' | 'failed': the rosters and moves
  extrasWhy: '',
  review: null,
  teamId: null,
  cardDrawn: false,
  cardText: '',
  token: 0,
};

// ------------------------------------------------------------------ loading

function setStatus(msg, isError = false) {
  const el = $('sourceStatus');
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? 'var(--err)' : 'var(--dim)';
}

async function loadDemo() {
  state.token++;
  setStatus('Generated sample data — not your real league.');
  const d = generateDemoLeague();
  const weeks = [...new Set(d.games.map((g) => g.week))].sort((a, b) => a - b);
  state.league = {
    season: d.season, name: d.name, isDemo: true,
    teams: d.teams.map((t) => ({ id: t.id, name: t.name })),
    played: d.games,
  };
  state.weeks = weeks;
  state.seasonWeeks = weeks.length;
  // The Week recap's rosters for the bench; the Decisions page's sample world
  // for the moves (its one trade is not in the recap's rosters).
  state.weekTeams = new Map(weeks.map((w) => [w, generateDemoWeekRosters(w).teams]));
  const world = await fetchDecisionWorld({ demo: true });
  state.moveTeams = world.rosters;
  state.moves = world.moves;
  state.nameOf = (id) => world.players.get(id) || null;
  state.extras = 'ready';
  state.extrasWhy = '';
  state.teamId = null;
  return true;
}

async function loadLive() {
  // Never read localStorage for the league directly — see PROGRESS.md rule 6.
  const cfg = savedConfig();
  if (!cfg) {
    setStatus('No league connected yet. Connect one on the bar above first.', true);
    return false;
  }
  espn.configure({ leagueId: cfg.leagueId, season: cfg.season });
  setStatus('Loading your league from ESPN…');
  const token = ++state.token;
  try {
    const data = await fetchSeasonData({
      onProgress: (done, total, label) => setStatus(`${label} (${done}/${total})`),
    });
    const schedule = capture.normalizeSchedule(await fetchSchedule(), { isDemo: false });
    if (token !== state.token) return false;
    // A week counts once every game of it is final (the Summary graphs' rule).
    const weeks = finishedWeeks(schedule, Infinity);
    const want = new Set(weeks);
    state.league = {
      season: data.season, name: data.name, isDemo: false,
      teams: data.teams,
      played: data.games.filter((g) => want.has(g.week)),
    };
    state.weeks = weeks;
    state.seasonWeeks = schedule.weeks.length;
    state.weekTeams = null;
    state.moveTeams = null;
    state.moves = null;
    state.nameOf = null;
    state.extras = weeks.length ? 'loading' : 'none';
    state.extrasWhy = '';
    const mine = cfg.teamId;
    state.teamId = data.teams.some((t) => String(t.id) === String(mine)) ? data.teams.find((t) => String(t.id) === String(mine)).id : null;
    setStatus(weeks.length
      ? `Loaded ${data.name}. Reading rosters and moves…`
      : `Connected to ${data.name}, but no week of ${data.season} is finished yet.`);
    if (weeks.length) loadExtras(token, data.name);
    return true;
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), true);
    return false;
  }
}

/** The rosters and the moves, read after the page is on screen. */
async function loadExtras(token, name) {
  try {
    const world = await fetchDecisionWorld({
      onProgress: (done, total, label) => { if (token === state.token) setStatus(`${label} (${done}/${total})`); },
    });
    if (token !== state.token) return;
    state.weekTeams = world.rosters;
    state.moves = world.moves;
    state.nameOf = (id) => world.players.get(id) || null;
    state.extras = 'ready';
    setStatus(`Loaded ${name}.`);
  } catch (err) {
    if (token !== state.token) return;
    state.extras = 'failed';
    state.extrasWhy = err && err.message ? err.message : String(err);
    setStatus(`Loaded ${name}, but not its rosters and moves: ${state.extrasWhy}`, true);
  }
  render();
}

// ------------------------------------------------------------------ drawing

const attr = (spec) => (spec ? statCard(spec, { prefix: POP }) : '');
const signedHtml = (v) => `<span class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${signedText(v)}</span>`;

function currentTeam() {
  const R = state.review;
  if (!R || !R.teams.length) return null;
  return R.teams.find((t) => String(t.id) === String(state.teamId)) || R.teams[0];
}

function render() {
  const L = state.league;
  if (!L) return;
  $('modeBadge').className = 'badge ' + (L.isDemo ? 'demo' : 'live');
  $('modeBadge').textContent = L.isDemo ? 'Demo' : 'Live';

  state.review = buildReview({
    league: L, weeks: state.weeks, seasonWeeks: state.seasonWeeks,
    weekTeams: state.weekTeams, moveTeams: state.moveTeams, moves: state.moves, nameOf: state.nameOf,
  });
  const R = state.review;
  const team = currentTeam();
  if (team) state.teamId = team.id;

  $('pageSub').textContent = `${L.isDemo ? 'Sample season' : L.name} · ${L.season} · ` +
    (R.through === null ? 'no finished week yet'
      : R.complete ? `regular season, weeks ${R.weeks[0]}–${R.through}`
        : `through week ${R.through} of ${R.seasonWeeks}`);

  const none = !team;
  $('rvEmpty').hidden = !none;
  for (const id of ['panelSeason', 'rvMoves', 'panelAwards', 'rvBar']) $(id).hidden = none;
  clearPops(POP);
  if (none) { state.cardDrawn = false; state.cardText = ''; return; }

  renderPicker(R, team);
  renderSeason(R, team);
  renderPickups(team);
  renderTrades(team);
  renderAwards(R, team);
  renderCard(R, team);
}

function renderPicker(R, team) {
  const sel = $('teamSelect');
  const rows = R.teams.slice().sort((a, b) => (a.place ?? 99) - (b.place ?? 99));
  sel.innerHTML = rows.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  sel.value = String(team.id);
}

function renderSeason(R, team) {
  const n = R.teams.length;
  $('seasonLede').textContent = R.complete
    ? `${team.name}’s regular season, weeks ${R.weeks[0]}–${R.through}.`
    : `${team.name}’s season through week ${R.through} of ${R.seasonWeeks}.`;

  const statsTeam = R.stats.teams.find((t) => t.id === team.id);
  const ex = isNum(team.luck) ? standingsExplain(R.stats, statsTeam, 'luckScore') : null;
  const num = (x) => (x.signed ? signedText(x.value) : one(x.value));
  const weekCard = (g, label) => (g ? attr({
    title: team.name,
    sub: `${label} · week ${g.week}`,
    rows: [{ label: 'Scored', value: one(g.points) }, { label: g.opp, value: one(g.oppPoints) }],
    total: { label: g.result === 'T' ? 'Tied' : g.result === 'W' ? 'Won' : 'Lost', value: one(g.points - g.oppPoints) },
    href: weekHref(g.week), hrefLabel: 'Open Schedule',
  }) : '');
  const weekSmall = (g) => (g ? `Week ${g.week} · ${g.result === 'T' ? 'tied' : g.result === 'W' ? 'beat' : 'lost to'} ${esc(g.opp)}` : '');
  const luckMax = sharedMax(R.teams.map((t) => t.luck));

  const bench = team.bench;
  let benchTile;
  if (bench) {
    benchTile = `<div class="stat"${attr({
      title: team.name, sub: 'Left on the bench', head: ['Wk', 'Scored', 'Left'],
      rows: bench.weeks.map((w) => ({ lead: String(w.week), label: one(w.scored), value: one(w.missed) })),
      total: { label: 'Total', value: pointsText(bench.total) },
      foot: bench.left.length ? `Not read: week ${bench.left.join(', ')}.` : 'Best lineup by real scores, less what was scored.',
    })}><div class="k">Left on bench</div><div class="v">${pointsText(bench.total)}</div>` +
      `<small>${bench.weeks.length} week${bench.weeks.length === 1 ? '' : 's'}</small></div>`;
  } else {
    benchTile = `<div class="stat"><div class="k">Left on bench</div><div class="v">—</div>` +
      `<small>${state.extras === 'loading' ? 'Reading rosters…' : 'Rosters not read'}</small></div>`;
  }

  $('rvTiles').innerHTML =
    `<div class="stat"${attr({
      title: team.name, sub: 'Record',
      rows: [{ label: 'Won', value: String(team.record.w) }, { label: 'Lost', value: String(team.record.l) },
        ...(team.record.t ? [{ label: 'Tied', value: String(team.record.t) }] : [])],
      total: { label: 'Place', value: team.place ? `${placeText(team.place)} of ${n}` : '—' },
      foot: 'By wins, then points.',
      href: statsHref(team.id), hrefLabel: 'Open Stats',
    })}><div class="k">Record</div><div class="v">${recordText(team.record)}</div>` +
      `<small>${team.place ? `${placeText(team.place)} of ${n}` : ''}</small></div>` +

    `<div class="stat"${ex ? attr({
      title: team.name, sub: 'LUCK',
      rows: ex.rows.map((x) => ({ label: x.label, value: num(x) })),
      total: { label: 'LUCK', value: num(ex.foot) },
      href: statsHref(team.id), hrefLabel: 'Open Stats',
    }) : ''}><div class="k">Luck</div><div class="v">${isNum(team.luck) ? signedHtml(team.luck) : '—'}${swingHtml(team.luck, luckMax)}</div>` +
      `<small>${team.luckPlace ? `${placeText(team.luckPlace)} luckiest` : ''}</small></div>` +

    `<div class="stat"${attr({
      title: team.name, sub: 'Points',
      rows: [{ label: 'Games', value: String(team.games) }, { label: 'A week', value: one(team.avg) }],
      total: { label: 'Total', value: pointsText(team.points) },
      href: statsHref(team.id), hrefLabel: 'Open Stats',
    })}><div class="k">Points</div><div class="v">${pointsText(team.points)}</div>` +
      `<small>${one(team.avg)} a week</small></div>` +

    `<div class="stat"${weekCard(team.best, 'Best week')}><div class="k">Best week</div>` +
      `<div class="v">${team.best ? one(team.best.points) : '—'}</div><small>${weekSmall(team.best)}</small></div>` +
    `<div class="stat"${weekCard(team.worst, 'Worst week')}><div class="k">Worst week</div>` +
      `<div class="v">${team.worst ? one(team.worst.points) : '—'}</div><small>${weekSmall(team.worst)}</small></div>` +
    benchTile;

  // THE SEASON AS WEEKS: the Stats page's Standings graph, this manager's row
  // (js/mini-viz.js `resultStripsHtml`, the same scale rule as js/stats-page.js).
  const all = R.stats.teams.flatMap((t) => t.weekly.map((g) => g.actual)).filter(isNum);
  const avgByWeek = new Map(R.weeks.map((w) => [w, meanOf(R.stats.teams.flatMap((t) => t.weekly.filter((g) => g.week === w).map((g) => g.actual)))]));
  const lo = Math.max(0, Math.min(...all) - (Math.max(...all) - Math.min(...all)) * 0.15);
  $('rvStrip').innerHTML = resultStripsHtml(
    [{ id: team.id, name: team.name, me: true, record: recordText(team.record), games: team.weekly }],
    R.weeks, { lo: Math.floor(lo), hi: Math.max(...all, 1), avgByWeek, height: 64 },
  );
}

function renderPickups(team) {
  const box = $('pickupsBody');
  if (!team.pickups) {
    box.innerHTML = `<p class="empty-line">${state.extras === 'loading' ? 'Reading rosters and moves…' : esc(state.extrasWhy || 'Moves not read.')}</p>`;
    $('pickupsKey').textContent = '';
    return;
  }
  const rows = team.pickups.filter((p) => p.starts > 0);
  if (!rows.length) {
    box.innerHTML = `<p class="empty-line">${team.pickups.length ? 'No pickup has started a game.' : 'No pickups.'}</p>`;
    $('pickupsKey').textContent = '';
    return;
  }
  const shown = rows.slice(0, PICKUPS_SHOWN);
  box.innerHTML = '<div class="table-scroll"><table class="rv-table"><thead><tr>' +
    '<th class="txt">Player</th><th>Added</th><th>Starts</th><th>Points</th></tr></thead><tbody>' +
    shown.map((p) => `<tr><td class="txt name">${esc(p.name)}${p.position ? ` <span class="rv-pos">${esc(p.position)}</span>` : ''}</td>` +
      `<td>Wk ${p.week}</td><td>${p.starts}</td>` +
      `<td${attr({
        title: p.name, sub: `For ${team.name}`, head: ['Wk', '', 'Pts'],
        rows: p.byWeek.map((w) => ({ lead: String(w.week), label: w.started ? 'Started' : 'Bench', value: one(w.pts) })),
        total: { label: 'Started', value: pointsText(p.points) },
      })}><b>${pointsText(p.points)}</b></td></tr>`).join('') +
    '</tbody></table></div>';
  $('pickupsKey').textContent = rows.length > shown.length ? `Top ${shown.length} of ${rows.length} who started.` : '';
}

function renderTrades(team) {
  const box = $('tradesBody');
  if (!team.trades) {
    box.innerHTML = `<p class="empty-line">${state.extras === 'loading' ? 'Reading rosters and moves…' : esc(state.extrasWhy || 'Moves not read.')}</p>`;
    return;
  }
  if (!team.trades.length) { box.innerHTML = '<p class="empty-line">No trades.</p>'; return; }
  const side = (label, men, pts, ahead, holder) => `<tr><td class="txt rv-side">${label}</td>` +
    `<td class="txt name">${men.map((p) => esc(p.name)).join(', ') || 'Nobody'}</td>` +
    `<td${attr({
      title: `${label} · ${holder}`, sub: 'Started since',
      rows: men.map((p) => ({ label: p.name, note: `${p.starts} start${p.starts === 1 ? '' : 's'}`, value: one(p.points) })),
      total: { label: 'Total', value: pointsText(pts) },
    })}>${ahead ? `<b>${pointsText(pts)}</b>` : pointsText(pts)}</td></tr>`;
  box.innerHTML = '<div class="table-scroll"><table class="rv-table"><tbody>' +
    team.trades.map((tr) => `<tr class="rv-trade"><th class="txt" colspan="3">Week ${tr.week} · ${esc(tr.partner)}</th></tr>` +
      side('Got', tr.got, tr.gotPoints, tr.gotPoints > tr.gavePoints, `for ${team.name}`) +
      side('Gave', tr.gave, tr.gavePoints, tr.gavePoints > tr.gotPoints, `for ${tr.partner}`)).join('') +
    '</tbody></table></div>';
}

/** What each award ranks: the figure, how it prints, and which end wins. */
const AWARD_FIGURES = {
  record: { of: (t) => t.place, text: (t) => recordText(t.record), dir: -1 },
  points: { of: (t) => t.points, text: (t) => pointsText(t.points), dir: 1 },
  high: { of: (t) => (t.best ? t.best.points : null), text: (t) => `${one(t.best.points)} · wk ${t.best.week}`, dir: 1 },
  low: { of: (t) => (t.worst ? t.worst.points : null), text: (t) => `${one(t.worst.points)} · wk ${t.worst.week}`, dir: -1 },
  lucky: { of: (t) => t.luck, text: (t) => signedText(t.luck), dir: 1 },
  unlucky: { of: (t) => t.luck, text: (t) => signedText(t.luck), dir: -1 },
  bench: { of: (t) => (t.bench ? t.bench.total : null), text: (t) => pointsText(t.bench.total), dir: 1 },
  pickup: { of: (t) => (t.pickup ? t.pickup.points : null), text: (t) => `${pointsText(t.pickup.points)} · ${t.pickup.name}`, dir: 1 },
};

function renderAwards(R, team) {
  const body = $('awardsBody');
  if (!R.awards.length) { body.innerHTML = '<p class="empty-line">No awards yet.</p>'; return; }
  body.innerHTML = '<div class="table-scroll"><table class="rv-table"><thead><tr>' +
    '<th class="txt">Award</th><th class="txt">Manager</th><th></th></tr></thead><tbody>' +
    R.awards.map((a) => {
      const f = AWARD_FIGURES[a.key];
      // The card: everybody on that one figure, the winner's end first.
      const ranked = f ? R.teams.filter((t) => isNum(f.of(t))).sort((x, y) => f.dir * (f.of(y) - f.of(x))) : [];
      const card = ranked.length ? attr({
        title: a.label,
        rows: ranked.map((t, i) => ({ lead: String(i + 1), label: t.name, value: f.text(t) })),
      }) : '';
      return `<tr class="${String(a.teamId) === String(team.id) ? 'me' : ''}"><td class="txt">${esc(a.label)}</td>` +
        `<td class="txt name">${esc(a.name)}</td>` +
        `<td${card}><b>${esc(a.text)}</b>${a.detail ? ` <span class="rv-pos">${esc(a.detail)}</span>` : ''}</td></tr>`;
    }).join('') + '</tbody></table></div>';
}

// ------------------------------------------------------------------ the image

/**
 * The review as a picture for the group chat: Summary's card (js/send-card.js),
 * the same size, ink and demo band. One manager's facts, their trades, and the
 * league's awards. Every string on it is one the page prints.
 */
function renderCard(R, team) {
  const L = state.league;
  state.cardText = reviewText(R, team, { leagueName: L.name, season: L.season, isDemo: L.isDemo });
  $('shareText').textContent = state.cardText;
  const canvas = $('shareCanvas');
  if (!canvas) return;
  const ctx = safeContext(canvas);

  const pad = 28;
  const facts = factsOf(R, team);
  const trades = team.trades || [];
  const awards = R.awards;
  const demoBand = L.isDemo ? 46 : 0;
  const rowH = 36;
  const headH = 44;
  const top = demoBand + 150;
  const H = top + facts.length * rowH +
    (trades.length ? headH + trades.length * rowH : 0) +
    (awards.length ? headH + awards.length * rowH : 0) + 22;

  sizeCard(canvas, H);
  if (!ctx) {
    state.cardDrawn = false;
    $('cardWrap').hidden = true;
    sender.controls(true);
    return;
  }
  $('cardWrap').hidden = false;
  ctx.setTransform(CARD_SCALE, 0, 0, CARD_SCALE, 0, 0);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK.bg;
  ctx.fillRect(0, 0, CARD_W, H);

  // The demo band, first and loudest (Summary's rule).
  if (L.isDemo) {
    ctx.fillStyle = INK.demoBg;
    ctx.fillRect(0, 0, CARD_W, demoBand);
    ctx.fillStyle = INK.warn;
    ctx.font = cardFont(20, '700');
    ctx.textAlign = 'center';
    ctx.fillText('DEMO DATA — NOT A REAL LEAGUE', CARD_W / 2, demoBand / 2 + 7);
    ctx.textAlign = 'left';
  }

  ctx.fillStyle = INK.text;
  ctx.font = cardFont(30, '700');
  ctx.fillText(clip(ctx, team.name, CARD_W - pad * 2), pad, demoBand + 46);
  ctx.fillStyle = INK.dim;
  ctx.font = cardFont(17);
  ctx.fillText(clip(ctx, `${L.name} · ${L.season} season review`, CARD_W - pad * 2), pad, demoBand + 74);
  ctx.fillText(R.complete ? `Regular season, weeks ${R.weeks[0]}–${R.through}` : `Through week ${R.through} of ${R.seasonWeeks}`,
    pad, demoBand + 98);

  let y = demoBand + 114;
  const rule = () => {
    ctx.strokeStyle = INK.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, y + 0.5);
    ctx.lineTo(CARD_W - pad, y + 0.5);
    ctx.stroke();
  };
  const row = (left, right, i, tone = INK.text) => {
    if (i % 2 === 1) {
      ctx.fillStyle = INK.rowAlt;
      ctx.fillRect(pad - 8, y + 2, CARD_W - pad * 2 + 16, rowH);
    }
    const base = y + rowH - 11;
    ctx.textAlign = 'right';
    ctx.font = cardFont(21, '600');
    ctx.fillStyle = tone;
    const rightText = clip(ctx, right, CARD_W - pad * 2 - 150);
    ctx.fillText(rightText, CARD_W - pad, base);
    const used = typeof ctx.measureText === 'function' ? ctx.measureText(rightText).width : 200;
    ctx.textAlign = 'left';
    ctx.font = cardFont(21);
    ctx.fillStyle = INK.dim;
    ctx.fillText(clip(ctx, left, CARD_W - pad * 2 - used - 18), pad, base);
    y += rowH;
  };
  const heading = (text) => {
    y += headH - 12;
    ctx.font = cardFont(16, '700');
    ctx.fillStyle = INK.dim;
    ctx.textAlign = 'left';
    ctx.fillText(text, pad, y);
    y += 12;
    rule();
  };

  rule();
  y += 6;
  facts.forEach(([k, v], i) => row(k, v, i,
    k === 'Luck' && isNum(team.luck) ? (team.luck > 0 ? INK.accent : team.luck < 0 ? INK.err : INK.text) : INK.text));
  if (trades.length) {
    heading('TRADES');
    trades.forEach((tr, i) => row(
      `Wk ${tr.week} · ${tr.got.map((p) => p.name).join(', ') || 'nobody'} for ${tr.gave.map((p) => p.name).join(', ') || 'nobody'}`,
      `${pointsText(tr.gotPoints)} to ${pointsText(tr.gavePoints)}`, i));
  }
  if (awards.length) {
    heading('LEAGUE AWARDS');
    awards.forEach((a, i) => row(a.label, `${a.name} · ${a.text}${a.detail ? ` · ${a.detail}` : ''}`, i));
  }

  state.cardDrawn = true;
  sender.controls(false);
}

// ------------------------------------------------------------------- controls

const sender = wireSend({
  $,
  noun: 'review',
  card: () => {
    const team = currentTeam();
    const L = state.league;
    return {
      drawn: state.cardDrawn,
      text: state.cardText,
      name: `${fileSlug(L && L.name)}-${fileSlug(team && team.name)}-season-review.png`,
      title: team && L ? `${team.name} — ${L.season} season review` : 'Season review',
    };
  },
});

function paintSource() {
  $('sourceToggle').querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.src === state.source));
}

// One load at a time: the connection bar can announce a league while the page
// is already fetching one, and two runs would race.
let loading = false;
let sourcePicked = false;

async function selectSource(src) {
  if (loading) return;
  loading = true;
  try {
    const ok = src === 'demo' ? await loadDemo() : await loadLive();
    if (ok) {
      state.source = src;
      prefs.set('source', src);
      render();
    }
  } finally {
    loading = false;
  }
  paintSource();
}

$('sourceToggle').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-src]');
  if (!btn) return;
  sourcePicked = true;
  selectSource(btn.dataset.src);
});

$('teamSelect').addEventListener('change', (e) => {
  const R = state.review;
  const t = R && R.teams.find((x) => String(x.id) === e.target.value);
  if (!t) return;
  state.teamId = t.id;
  render();
});

// One delegated set of listeners per box; the markup is redrawn underneath.
for (const id of ['rvTiles', 'pickupsBody', 'tradesBody', 'awardsBody']) wirePops($(id));
// A bar of the season strip: that week (the Stats page's card).
wirePops($('rvStrip'), {
  selector: 'rect[data-week]',
  card: (el) => {
    const R = state.review;
    const team = currentTeam();
    const w = Number(el.dataset.week);
    const g = team && team.weekly.find((r) => r.week === w);
    if (!g) return null;
    const opp = R.teams.find((x) => x.id === g.oppId);
    const avg = meanOf(R.stats.teams.flatMap((x) => x.weekly.filter((r) => r.week === w).map((r) => r.actual)));
    return {
      title: team.name,
      sub: `Week ${w}`,
      rows: [
        { label: 'Scored', value: one(g.actual) },
        { label: opp ? opp.name : 'Opponent', value: one(g.oppActual) },
        { label: 'Avg', value: one(avg) },
      ],
      total: { label: g.tied ? 'Tied' : g.won ? 'Won' : 'Lost', value: one(g.actual - g.oppActual) },
      href: weekHref(w), hrefLabel: 'Open Schedule',
    };
  },
});

// ------------------------------------------------------------------- boot

paintSource();

/** The remembered source, but never a blank page (the Summary page's boot). */
async function start() {
  if (prefs.get('source') === 'live' && savedConfig()) {
    loading = true;
    try {
      if (await loadLive()) {
        state.source = 'live';
        render();
        return;
      }
      // Keep the reason on screen: demo numbers after a failed read must say so.
      const why = $('sourceStatus').textContent;
      await loadDemo();
      state.source = 'demo';
      render();
      setStatus(`${why} Showing demo data instead.`, true);
    } finally {
      loading = false;
      paintSource();
    }
    return;
  }
  await loadDemo();
  state.source = 'demo';
  render();
  paintSource();
}

start();

// The connection bar probes in the background, so a league arriving after the
// page has booted is the normal case.
let triedLive = false;
onConnection((conn) => {
  if (!conn) return;
  if (triedLive || sourcePicked || state.source === 'live') return;
  triedLive = true;
  selectSource('live');
});

// Sync now, or a roster move js/season.js noticed: the league is read again.
document.addEventListener('ff:refresh', (e) => {
  if (state.source === 'live') e.detail.waitUntil(selectSource('live'));
});
