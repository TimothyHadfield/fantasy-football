// Team value by week (Tim, 2026-11-29): "make a graph in the analysis that
// shows team value over time (week 1, 2, 3) based on what each player's value
// was at that time. Show dotted lines that show where trades were made."
// The maths and the drawing: js/team-value-history.js.
//
//   node test-team-value-history.mjs
//
// EVERY COPY HERE IS MADE BY THE REAL PRODUCER (js/capture.js `historyFrom`, the
// one call that writes a saved projection copy) from squads in js/season.js's
// shape at a real size (ten squads of sixteen). Two leagues:
//   A. a small one whose numbers are worked by hand below;
//   B. the sample league, whole (its squads, add/drops and its one trade).
// A man's Value in a week is checked against the two functions the site already
// has for it: js/value.js `playerValue` and js/value-change.js's "then".

import { moduleUrl } from './repo.mjs';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
const netCalls = [];
globalThis.fetch = async (u) => { netCalls.push(String(u)); throw new Error(`unexpected network call: ${u}`); };

const capture = await import(moduleUrl('js/capture.js'));
const value = await import(moduleUrl('js/value.js'));
const vc = await import(moduleUrl('js/value-change.js'));
const playerHistory = await import(moduleUrl('js/player-history.js'));
const season = await import(moduleUrl('js/season.js'));
const demo = await import(moduleUrl('js/demo-rosters.js'));

let tvh = null;
try { tvh = await import(moduleUrl('js/team-value-history.js')); } catch (err) { tvh = null; console.log(`FAIL: js/team-value-history.js does not load — ${String(err && err.message).slice(0, 160)}`); }

let pass = 0;
let fail = 0;
function check(ok, msg) {
  if (ok) pass++;
  else { fail++; console.log(`FAIL: ${msg}`); }
}
const t10 = (v) => Math.round(v * 10);
const count = (s, re) => (String(s).match(re) || []).length;

if (!tvh) {
  check(false, 'the module is missing, so nothing below can run');
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(1);
}

// =========================================================================
// A. THE HAND-WORKED LEAGUE
//
// Lines: WR waiver 8 / starter 12, RB waiver 7 / starter 11.
// Value(avg) = (min(avg, starter) − waiver) × 0.5 + max(0, avg − starter).
// Ten squads of sixteen: man i is an RB (i even) or a WR (i odd) projected
// 9 + (i mod 5) every week. Squad 3's first man is the Star (WR): 15 a week,
// 0 in his bye (week 9).
//
// Squad 3 as of week 8 (weeks 8–17):
//   Star: nine weeks at 15 and the bye at the waiver line 8 -> 14.3 -> 2 + 2.3 = 4.3
//   RBs i = 2,4,6,8,10,12,14 at 11,13,10,12,9,11,13 -> 2.0+4.0+1.5+3.0+1.0+2.0+4.0 = 17.5
//   WRs i = 1,3,5,7,9,11,13,15 at 10,12,9,11,13,10,12,9 -> 1.0+2.0+0.5+1.5+3.0+1.0+2.0+0.5 = 11.5
//   team value 4.3 + 17.5 + 11.5 = 33.3
// Any other squad (man 0 is an RB at 9 -> 1.0): 1.0 + 17.5 + 11.5 = 30.0
// =========================================================================
const BASE = { v: 1, setAt: 0, week: 1, lines: {
  WR: { waiver: 8, starter: 12, agents: 3, starters: 30 },
  RB: { waiver: 7, starter: 11, agents: 3, starters: 30 },
} };
const STAR = 4262921;
const LATE = 777001;      // joins squad 3 in week 10 only
const TEAMS = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `Manager ${i + 1}`, teamName: `Team ${i + 1}` }));
const starProj = (w) => (w === 9 ? 0 : 15);

/** Squads in js/season.js's shape for one week. `swap` moves man 2 of squads 3 and 4 across. */
function squads(w, { starAt = starProj, late = false, swap = false, only = null } = {}) {
  const out = [];
  for (const t of TEAMS) {
    if (only !== null && t.id !== only) continue;
    const players = [];
    for (let i = 0; i < 16; i++) {
      let owner = t.id;
      if (swap && i === 2 && (t.id === 3 || t.id === 4)) owner = t.id === 3 ? 4 : 3;
      const id = 1000 + (owner - 1) * 16 + i + 1;
      players.push({
        playerId: id, name: `Man ${id}`, position: i % 2 ? 'WR' : 'RB', proTeam: 'MIN',
        lineupSlotId: i < 9 ? i : 20, injuryStatus: 'ACTIVE', projected: 9 + (i % 5), done: false,
      });
    }
    if (t.id === 3) {
      players[0] = { playerId: STAR, name: 'Star Receiver', position: 'WR', proTeam: 'KC', lineupSlotId: 4, injuryStatus: 'ACTIVE', projected: starAt(w), done: false };
      if (late && w >= 10) players.push({ playerId: LATE, name: 'Late Arrival', position: 'WR', proTeam: 'MIN', lineupSlotId: 20, injuryStatus: 'ACTIVE', projected: 20, done: false });
    }
    out.push({ id: t.id, name: t.name, teamName: t.teamName, players });
  }
  return out;
}

/** A saved copy as of `asOf`, written the way js/capture.js writes one. */
function copyOf(asOf, opts = {}) {
  const weeks = [];
  for (let w = asOf; w <= 17; w++) weeks.push(w);
  const rows = capture.historyFrom(new Map(weeks.map((w) => [w, squads(w, opts)])), weeks);
  return {
    v: 1, leagueId: '1241838', season: 2026, week: asOf, takenAt: '2026-11-01T18:00:00.000Z',
    ...(opts.only !== undefined && opts.only !== null ? { partial: true } : {}), ...rows,
  };
}
const byeOf = (row) => (row.team === 'KC' ? 9 : null);
const SWAP = { id: 't1', kind: 'trade', week: 8, at: 0, teamId: 3, trade: { withTeamId: 4, gives: [1035], gets: [1051] } };

const COPY6 = copyOf(6);
const COPY8 = copyOf(8, { late: true, swap: true });

check(JSON.stringify(COPY8.cols) === JSON.stringify(capture.PLAYER_COLS) && Object.keys(COPY8.teams).length === 10 &&
  COPY8.teams['1'].length === 16 && COPY8.teams['3'].length === 17 && COPY8.weeks.length === 10,
  'the fixture is a real copy: the producer’s columns, ten squads of sixteen, ten weeks');

// ---------------------------------------------------------------- one week
{
  const at = tvh.teamValueAt(COPY8, BASE, { byeOf });
  const three = at.get('3');
  check(at.size === 10, `ten squads valued, got ${at.size}`);
  check(three && three.value === 33.3, `squad 3 as of week 8 is 33.3 by hand, got ${three && three.value}`);
  check(at.get('1').value === 30, `squad 1 as of week 8 is 30.0 by hand, got ${at.get('1').value}`);
  const star = three.players.find((p) => String(p.id) === String(STAR));
  check(star && star.value === 4.3 && star.name === 'Star Receiver' && star.pos === 'WR', `the Star is worth 4.3 then, got ${star && star.value}`);
  check(three.players.length === 16 && !three.players.some((p) => String(p.id) === String(LATE)),
    `a man who only joins in a later week is not on the week-8 squad (16 men), got ${three.players.length}`);
  // The trade is in this copy: squad 3 holds squad 4's man 2 (1051), and 4 holds 1035.
  check(three.players.some((p) => p.id === 1051) && at.get('4').players.some((p) => p.id === 1035), 'the copy’s own squads decide who is on a team');
  check(t10(three.value) === three.players.reduce((a, p) => a + (p.value === null ? 0 : t10(p.value)), 0), 'the rows add up to the team value');
  // The site's "then" (js/value-change.js) for the same man off the same copy.
  const res = vc.valueChange({ base: BASE, position: 'WR', playerId: STAR, nowByWeek: {}, nowWeeks: [10, 11], byeWeek: 9, currentWeek: 10, copies: [COPY8] });
  check(res.asOf === 8 && res.then === star.value, `the same figure as Change in value’s “then” (${res.then})`);
  // No lines: no value, and no team value (never a zero).
  const none = tvh.teamValueAt(COPY8, null, { byeOf });
  check(none.get('3').value === null && none.get('3').players.every((p) => p.value === null), 'no frozen lines: no value, not 0');
}

// ---------------------------------------------------------------- the weeks, the gaps, now
const NOW = {
  week: 10,
  teams: TEAMS.map((t) => ({
    id: t.id,
    players: [
      { id: 9000 + t.id, name: `Now One ${t.id}`, pos: 'WR', value: 3.25 },
      { id: 9100 + t.id, name: `Now Two ${t.id}`, pos: 'RB', value: 1.04 },
      { id: 9200 + t.id, name: `Now Three ${t.id}`, pos: 'K', value: null },
    ],
  })),
};
const PART9 = copyOf(9, { only: 3 });
const COPY10 = copyOf(10);
const HIST = tvh.teamValueHistory({ base: BASE, copies: [COPY8, COPY6, PART9, COPY10], now: NOW, byeOf, teams: TEAMS, nowWeek: 10 });
{
  check(JSON.stringify(HIST.weeks) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), `weeks 1 to now, got ${JSON.stringify(HIST.weeks)}`);
  check(HIST.teams.length === 10 && HIST.teams.every((t, i) => t.id === TEAMS[i].id && t.name === TEAMS[i].name && t.slot === i),
    'ten teams, in league order, each on its own colour slot');
  const weeksOf = (id) => HIST.teams.find((t) => t.id === id).points.map((p) => p.week).join();
  check(weeksOf(1) === '6,8,10', `squad 1 has points for weeks 6, 8 and 10 only (a gap is no point), got ${weeksOf(1)}`);
  check(weeksOf(3) === '6,8,9,10', `a one-team copy gives only that team a point (week 9), got ${weeksOf(3)}`);
  check(HIST.first === 6 && JSON.stringify(HIST.held) === JSON.stringify([6, 8, 9, 10]), `first saved week 6, got ${HIST.first} / ${JSON.stringify(HIST.held)}`);
  const pt = (id, w) => HIST.teams.find((t) => t.id === id).points.find((p) => p.week === w);
  // As of week 6 (weeks 6–17): the Star's eleven at 15 and one bye at 8 -> 14.4 -> 2 + 2.4 = 4.4.
  check(pt(3, 6).value === 33.4 && pt(3, 8).value === 33.3, `squad 3: 33.4 as of week 6, 33.3 as of week 8, got ${pt(3, 6).value}, ${pt(3, 8).value}`);
  // As of week 9 the bye week is still ahead: eight at 15 and the bye at 8 -> 14.2 -> 4.2.
  check(pt(3, 9).value === 33.2, `squad 3 as of week 9 (one-team copy) 33.2, got ${pt(3, 9).value}`);
  // Now: the page's own Values, never the copy of the same week (3.25 -> 3.3, 1.04 -> 1.0).
  check(pt(3, 10).live === true && pt(3, 10).value === 4.3 && pt(3, 10).players.length === 3 && !pt(3, 8).live,
    `the week under way uses today’s Values (3.3 + 1.0 = 4.3), got ${pt(3, 10).value}`);
  check(pt(3, 10).players[0].value === 3.3 && pt(3, 10).players[2].value === null, 'now’s men are printed to a tenth; a man with no Value stays blank');
  let adds = true;
  let n = 0;
  for (const t of HIST.teams) for (const p of t.points) {
    n++;
    if (t10(p.value) !== p.players.reduce((a, m) => a + (m.value === null ? 0 : t10(m.value)), 0)) adds = false;
  }
  check(adds && n === 31, `every point’s rows add up to its figure (${n} points)`);
  // Without today's Values the copy of the current week stands, marked as now.
  const held = tvh.teamValueHistory({ base: BASE, copies: [COPY8, COPY10], byeOf, teams: TEAMS, nowWeek: 10 });
  const last = held.teams[2].points[held.teams[2].points.length - 1];
  check(last.week === 10 && last.live === true && last.players.length === 16, 'with no live squads the current week’s copy is the now point');
  // No lines, or nothing saved: no points at all, and nothing thrown.
  const empty = tvh.teamValueHistory({ base: null, copies: [COPY8], byeOf, teams: TEAMS, nowWeek: 10 });
  check(empty.teams.every((t) => t.points.length === 0) && empty.first === null, 'no lines: no points');
  const bad = tvh.teamValueHistory({ base: BASE, copies: [null, {}, { week: 3 }, { week: 4, weeks: [4], teams: { 1: 'x' } }], teams: TEAMS, nowWeek: 10 });
  check(bad.teams.every((t) => t.points.length === 0), 'a copy it cannot read is skipped, not thrown on');
}

// ---------------------------------------------------------------- trades
{
  const trades = tvh.tradesFrom([
    SWAP,
    { id: 'x', kind: 'adddrop', week: 8, teamId: 3, adds: [1], drops: [2] },
    // ESPN lists a trade once per side sometimes: the mirror is the same trade.
    { id: 't1b', kind: 'trade', week: 8, at: 0, teamId: 4, trade: { withTeamId: 3, gives: [1051], gets: [1035] } },
    { id: 't2', kind: 'trade', week: 3, at: 0, teamId: 1, trade: { withTeamId: 2, gives: [5], gets: [] } },
  ]);
  check(trades.length === 2, `two trades (the mirror is one, an add/drop is none), got ${trades.length}`);
  const t = trades.find((x) => x.week === 8);
  check(t && String(t.a) === '3' && String(t.b) === '4' && t.toA.join() === '1051' && t.toB.join() === '1035', `who went where, got ${JSON.stringify(t)}`);
  const placed = tvh.placeTrades(trades, HIST);
  // Week 8's saved squads already show the trade: the line sits before week 8.
  check(placed.find((x) => x.week === 8).x === 7.5, `the trade is before week 8’s point, got ${placed.find((x) => x.week === 8).x}`);
  // Saved before the trade (the copy of week 8 without the swap): after the point.
  const before = tvh.teamValueHistory({ base: BASE, copies: [COPY6, copyOf(8)], byeOf, teams: TEAMS, nowWeek: 10 });
  check(tvh.placeTrades(trades, before).find((x) => x.week === 8).x === 8.5, 'a copy saved before the trade: the line is after that week’s point');
  // No point that week: before it.
  check(placed.find((x) => x.week === 3).x === 2.5, 'no point that week: the line is before the week');
  // Two trades in one gap are drawn apart.
  const two = tvh.placeTrades([...trades, { key: 'k', week: 8, a: 5, b: 6, toA: [1065], toB: [1081] }], HIST).filter((x) => x.week === 8);
  check(two.length === 2 && two[0].x !== two[1].x && two.every((x) => x.x > 7 && x.x < 8), `two trades in one gap do not overlap, got ${two.map((x) => x.x)}`);
  check(tvh.tradesFrom(null).length === 0 && tvh.placeTrades(null, HIST).length === 0, 'no moves: no trades');

  const card = tvh.tradeCard(placed.find((x) => x.week === 8), { teamName: (id) => `Manager ${id}`, playerName: (id) => `Man ${id}` });
  check(card.title === 'Trade' && card.sub === 'Week 8', `trade preview title, got "${card.title}" / "${card.sub}"`);
  check(card.rows.length === 2 && card.rows.some((r) => r.label === 'Man 1051' && r.value === 'to Manager 3') &&
    card.rows.some((r) => r.label === 'Man 1035' && r.value === 'to Manager 4'), `the preview names who went where, got ${JSON.stringify(card.rows)}`);
}

// ---------------------------------------------------------------- the drawing
{
  const trades = tvh.placeTrades(tvh.tradesFrom([SWAP]), HIST);
  const svg = tvh.chartSvg(HIST, { width: 361, trades });
  check(/^<svg[^>]*viewBox="0 0 361 /.test(svg), 'an svg as wide as it was given (no sideways scroll at 393)');
  check(count(svg, /<path class="tv-line[^"]*" data-team=/g) === 10, `one line per team, got ${count(svg, /<path class="tv-line[^"]*" data-team=/g)}`);
  check(count(svg, /<g class="pa-pt tv-pt[^"]*" data-team="\d+" data-week="\d+"/g) === 31, `one focusable point per team-week (31), got ${count(svg, /<g class="pa-pt tv-pt/g)}`);
  // Squad 1 has weeks 6, 8, 10: three separate runs, never joined across a missing week.
  const d1 = (svg.match(/<path class="tv-line[^"]*" data-team="1"[^>]* d="([^"]*)"/) || [])[1] || '';
  check(count(d1, /M/g) === 3 && count(d1, /L/g) === 0, `a missing week breaks the line, got "${d1}"`);
  const d3 = (svg.match(/<path class="tv-line[^"]*" data-team="3"[^>]* d="([^"]*)"/) || [])[1] || '';
  check(count(d3, /M/g) === 2 && count(d3, /L/g) === 2, `weeks 8, 9, 10 are joined, got "${d3}"`);
  check(count(svg, /<line class="tv-trade[^"]*"[^>]*stroke-dasharray=/g) === 1 && /data-trade="0"/.test(svg), 'the trade is a dotted line with a preview target');
  for (const w of [1, 5, 10]) check(new RegExp(`<text class="pa-tick"[^>]*>${w}</text>`).test(svg), `week ${w} is on the axis`);
  check(/aria-label="Manager 3, week 8: 33\.3"/.test(svg) && /aria-label="Manager 3, week 10 \(now\): 4\.3"/.test(svg), 'each point says its team, week and value');
  check(!/ dim"/.test(svg), 'nothing is dimmed until a team is picked');

  const lit = tvh.chartSvg(HIST, { width: 361, trades, highlight: 3 });
  check(/<path class="tv-line on" data-team="3"/.test(lit) && count(lit, /<path class="tv-line dim"/g) === 9, 'a picked team is drawn strongly, the other nine dimmed');
  check(lit.lastIndexOf('<path class="tv-line') === lit.indexOf('<path class="tv-line on"'), 'the picked team’s line is drawn last, on top');
  check(/<line class="tv-trade on"/.test(lit), 'the picked team’s trade is drawn strongly');
  const other = tvh.chartSvg(HIST, { width: 361, trades, highlight: 7 });
  check(/<line class="tv-trade dim"/.test(other), 'another team’s trade is faint');
  check(tvh.chartSvg({ weeks: [], teams: [] }, {}) === '' && tvh.chartSvg(null, {}) === '', 'nothing to draw: an empty string');

  const card = tvh.pointCard(HIST, 3, 8);
  check(card.title === 'Manager 3' && card.sub === 'Week 8' && card.rows.length === 16 && card.total.value === 33.3 && card.total.label === 'Team value',
    `the point’s preview: team, week, sixteen men, 33.3 — got ${card.title} / ${card.sub} / ${card.rows.length} / ${card.total.value}`);
  check(card.rows[0].label === 'Star Receiver' && card.rows[0].value === 4.3 && /WR/.test(card.rows[0].note), 'the men are listed best first, with a position');
  check(tvh.pointCard(HIST, 3, 10).sub === 'Week 10 (now)' && tvh.pointCard(HIST, 3, 7) === null, 'now says so; a week with no point has no preview');
}

// =========================================================================
// B. THE SAMPLE LEAGUE, WHOLE
// =========================================================================
{
  const got = await season.fetchPlayerValues({ demo: true });
  const world = await season.fetchDecisionWorld({ demo: true });
  const later = new Map(got.weeks.map((w) => [w, { teams: demo.generateDemoWeekRosters(w).teams, agents: demo.generateDemoFreeAgents(w) }]));
  const nowWeek = got.weeks[0];
  const copies = tvh.demoCopies({ world, later, historyFrom: capture.historyFrom, nowWeek });
  check(copies.length === nowWeek && copies.every((c, i) => c.week === i + 1 && c.weeks[0] === c.week &&
    c.weeks[c.weeks.length - 1] === got.weeks[got.weeks.length - 1] && Object.keys(c.teams).length === 10),
    `a copy for every week 1–${nowWeek}, each from its own week to the last, got ${copies.length}`);
  check(copies.every((c) => Object.values(c.teams).every((rows) => rows.length === 16 && rows.every((r) => r.length === 7 && r[6].length === c.weeks.length))),
    'each is ten squads of sixteen in the saved shape');

  const now = tvh.demoNow({ copies, base: got.base, lookup: got.lookup, nowWeek });
  check(now && now.week === nowWeek && now.teams.length === 10 && now.teams.every((t) => t.players.length === 16), 'the week under way: ten squads of sixteen');
  const hist = tvh.teamValueHistory({ base: got.base, copies, now, teams: world.teams, nowWeek });
  const pts = hist.teams.flatMap((t) => t.points);
  check(hist.teams.length === 10 && pts.length === 10 * nowWeek && pts.every((p) => typeof p.value === 'number' && p.value > 0),
    `the sample league draws a real line: ${10 * nowWeek} points, got ${pts.length}`);
  check(hist.first === 1 && hist.weeks.length === nowWeek, 'from week 1 to now, no gap');

  // Each man's figure is the site's one Value function on that copy's numbers…
  const five = copies[4];
  const autumn = hist.teams.find((t) => t.id === 1).points.find((p) => p.week === 5);
  let same = 0;
  let thens = 0;
  for (const p of autumn.players) {
    const man = playerHistory.manIn(five, p.id);
    if (man && value.playerValue(got.base, man.pos, man.byWeek, five.weeks.filter((w) => w >= 5), null) === p.value) same++;
    // …and the same as Change in value's "then" for a team whose last game was week 5.
    const res = vc.valueChange({ base: got.base, position: p.pos, playerId: p.id, nowByWeek: {}, nowWeeks: got.weeks, byeWeek: null, currentWeek: 6, copies });
    if (res.asOf === 5 && res.then === p.value) thens++;
  }
  check(autumn.players.length === 16 && same === 16, `week 5: all sixteen figures are value.playerValue’s, got ${same}`);
  check(thens === 16, `week 5: all sixteen equal Change in value’s “then”, got ${thens}`);

  // Now: the Values printed everywhere else on the site today.
  let known = 0;
  let agree = 0;
  for (const t of hist.teams) {
    for (const p of t.points[t.points.length - 1].players) {
      const v = got.lookup(p.id);
      if (v === null) continue;
      known++;
      if (v === p.value) agree++;
    }
  }
  check(known >= 120 && agree === known, `now: every man with a Value on the site today prints the same one here (${agree}/${known})`);

  // The sample league's one trade: week 5, already in week 5's squads.
  const trades = tvh.placeTrades(tvh.tradesFrom(world.moves), hist);
  check(trades.length === 1 && trades[0].week === 5 && trades[0].x === 4.5, `one trade, drawn before week 5, got ${JSON.stringify(trades.map((t) => [t.week, t.x]))}`);
  const wk = (id, w) => hist.teams.find((t) => t.id === id).points.find((p) => p.week === w).players.map((p) => p.id);
  const tr = trades[0];
  check(tr.toA.every((id) => wk(tr.a, 5).includes(id) && !wk(tr.a, 4).includes(id)) && tr.toB.every((id) => wk(tr.b, 5).includes(id) && !wk(tr.b, 4).includes(id)),
    'the men traded are on their new teams from week 5 on, and not before');
  const card = tvh.tradeCard(tr, {
    teamName: (id) => world.teams.find((t) => t.id === id).name,
    playerName: (id) => (world.players.get(id) || {}).name,
  });
  check(card.rows.length === 2 && card.rows.every((r) => /^to (Autumn|Jonas)$/.test(r.value) && r.label && !/^Player /.test(r.label)), `the trade names both men and where they went, got ${JSON.stringify(card.rows)}`);

  const svg = tvh.chartSvg(hist, { width: 329, trades, highlight: 1 });
  // Seen on the phone, 2026-11-30: the picked team's tap targets (r 12) reached
  // across half a week (10.4 at this width) and covered the trade line where the
  // team's own line crossed it. A target never reaches the line half a week off.
  {
    const lineX = Number((/<line class="tv-trade on" x1="([\d.]+)"/.exec(svg) || [])[1]);
    const hits = [...svg.matchAll(/<circle class="pa-hit" cx="([\d.]+)" cy="[\d.]+" r="([\d.]+)"\/>/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const reach = hits.filter(([cx, r]) => Math.abs(cx - lineX) < r);
    check(hits.length === nowWeek && Number.isFinite(lineX) && reach.length === 0,
      `no point's tap target covers the trade line, got ${reach.length} of ${hits.length} reaching x ${lineX}`);
    check(hits.every(([, r]) => r >= 6), 'and a target stays big enough for a finger at phone width');
  }
  // A picked team's points are the targets; the other nine teams' are background dots.
  check(count(svg, /<path class="tv-line/g) === 10 && count(svg, /<line class="tv-trade on"/g) === 1 &&
    count(svg, /<g class="pa-pt tv-pt/g) === nowWeek && count(svg, /<circle class="tv-bg"/g) === 9 * nowWeek,
    'the sample league’s graph: ten lines, every point, its trade');
}

check(netCalls.length === 0, `nothing was asked of the network, got ${netCalls.slice(0, 2).join(' | ')}`);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
