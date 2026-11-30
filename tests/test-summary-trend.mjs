// The Summary page's "Over time" graphs: the maths and the drawing, on their
// own (js/summary-trend.js).
//
//   node test-summary-trend.mjs
//
// Tim, 2026-11-29: "in the summary section, add graphs that show graphs that
// show how user's place or other things have changed over time throughout the
// week."
//
// GROUND TRUTH: the public league 1241838's real scores, weeks 1-11 of 2026
// (tests/schedule-1241838-2026.json, read from ESPN on 2026-11-30). The place
// after every week is counted here, by this file's own code, from those scores
// and set against the module's; the records and points behind the last one are
// ESPN's own (`espnRecord`, `espnPF` in the fixture). Place is the SITE'S
// standings order — wins (a tie half), then points for, `capture.standingsKey`
// — which is not ESPN's playoff seed in a league that splits ties head to head.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleUrl } from './repo.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

let pass = 0;
const fails = [];
const ok = (name, cond, detail = '') => {
  if (cond) pass++;
  else fails.push(`${name}${detail ? ` — ${String(detail).slice(0, 400)}` : ''}`);
};
const eq = (a, b, msg) => ok(msg, Object.is(a, b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let trend = null;
try { trend = await import(moduleUrl('js/summary-trend.js')); } catch (e) { ok('js/summary-trend.js loads', false, e.message); }

if (trend) {
  const capture = await import(moduleUrl('js/capture.js'));
  const { computeLeagueStats } = await import(moduleUrl('js/stats.js'));
  const { generateDemoLeague } = await import(moduleUrl('js/demo.js'));
  const { pct } = await import(moduleUrl('js/summary-table.js'));
  const {
    METRICS, finishedWeeks, placesAfter, luckThrough, seriesOf, figureText, changeText, trendSvg, pointSpec,
  } = trend;

  eq(METRICS.map((m) => m.label).join(' | '), 'Place | Title % | Playoff % | Luck', 'the four graphs, in the switch order');

  // ---- the real league ---------------------------------------------------------
  const fx = JSON.parse(readFileSync(path.join(HERE, 'schedule-1241838-2026.json'), 'utf8'));
  const schedule = (games) => capture.normalizeSchedule({
    leagueName: 'Public test league',
    teams: fx.teams.map((t) => ({ id: t.id, name: `Team ${t.id}` })),
    games: games.map((g) => ({
      week: g.week,
      homeId: g.homeId, homeName: `Team ${g.homeId}`, homeScore: g.homeScore,
      awayId: g.awayId, awayName: `Team ${g.awayId}`, awayScore: g.awayScore,
      played: g.played !== false,
    })),
  }, { isDemo: false });
  const data = schedule(fx.games);
  eq(fx.games.length, 55, 'the fixture is eleven finished weeks of five games');

  // Standings counted here, not by the module.
  const standAfter = (week) => {
    const row = new Map(fx.teams.map((t) => [t.id, { id: t.id, w: 0, l: 0, t: 0, pf: 0 }]));
    for (const g of fx.games) {
      if (g.week > week) continue;
      const h = row.get(g.homeId);
      const a = row.get(g.awayId);
      h.pf += g.homeScore; a.pf += g.awayScore;
      if (g.homeScore > g.awayScore) { h.w++; a.l++; } else if (g.awayScore > g.homeScore) { a.w++; h.l++; } else { h.t++; a.t++; }
    }
    return [...row.values()].sort((x, y) =>
      ((y.w + y.t / 2) / (y.w + y.l + y.t)) - ((x.w + x.t / 2) / (x.w + x.l + x.t)) || y.pf - x.pf);
  };

  // The count above is ESPN's own record and points, team for team.
  const last = standAfter(11);
  ok('through week 11 this count is ESPN’s own record and points for, every team',
    fx.teams.every((t) => {
      const r = last.find((x) => x.id === t.id);
      return r.w === t.espnRecord[0] && r.l === t.espnRecord[1] && r.t === t.espnRecord[2] && Math.abs(r.pf - t.espnPF) < 0.01;
    }), JSON.stringify(last));
  ok('and the order after week 11 is 8, 10, 2, 7, 6, 1, 3, 4, 9, 5 (wins, then points)',
    same(last.map((r) => r.id), [8, 10, 2, 7, 6, 1, 3, 4, 9, 5]), last.map((r) => r.id).join());

  eq(finishedWeeks(data, 11).join(), '1,2,3,4,5,6,7,8,9,10,11', 'every one of the eleven weeks is finished');
  eq(finishedWeeks(data, 5).join(), '1,2,3,4,5', 'and "through week 5" stops at 5');

  let wrong = [];
  for (let w = 1; w <= 11; w++) {
    const got = placesAfter(data, w);
    const want = standAfter(w);
    want.forEach((r, i) => { if (got.get(r.id) !== i + 1) wrong.push(`wk ${w} team ${r.id}: ${got.get(r.id)} vs ${i + 1}`); });
    if (got.size !== 10) wrong.push(`wk ${w}: ${got.size} teams`);
  }
  ok('place after each of the eleven weeks = the standings counted from the real scores (110 places)', !wrong.length, wrong.join('; '));
  eq(placesAfter(data, 11).get(8), 1, 'team 8 is first after week 11');
  eq(placesAfter(data, 11).get(5), 10, 'team 5 is last after week 11');
  eq(placesAfter(data, 11).get(7), 4, 'team 7 (7-4, fewest points of the three) is 4th, where ESPN’s head-to-head seed says 2nd');

  // A WEEK HALF PLAYED is not a finished week: no place is drawn for it.
  const partial = schedule(fx.games.concat([
    { week: 12, homeId: 8, awayId: 5, homeScore: 120, awayScore: 90 },                    // final
    { week: 12, homeId: 10, awayId: 2, homeScore: 60, awayScore: 0, played: false },      // one side only: in progress
    { week: 12, homeId: 7, awayId: 6, homeScore: 0, awayScore: 0, played: false },        // not started
    { week: 12, homeId: 1, awayId: 3, homeScore: 0, awayScore: 0, played: false },
    { week: 12, homeId: 4, awayId: 9, homeScore: 0, awayScore: 0, played: false },
  ]));
  eq(finishedWeeks(partial, 12).join(), '1,2,3,4,5,6,7,8,9,10,11', 'a week with a game still to finish is not a finished week');

  // ---- LUCK: the table's own number ------------------------------------------------
  const d = generateDemoLeague();
  const L = { season: d.season, name: d.name, isDemo: true, teams: d.teams, played: d.games };
  const banked5 = d.games.filter((g) => g.week <= 5);
  const direct = computeLeagueStats({
    season: d.season, name: d.name, isDemo: true,
    weeks: new Set(banked5.map((g) => g.week)).size, teams: d.teams, games: banked5, injuries: [],
  });
  const luck5 = luckThrough(L, 5);
  ok('LUCK through week 5 is stats.js’s luckScore over the games of weeks 1-5, every team',
    direct.teams.every((t) => Object.is(luck5.luckById.get(t.id), t.luckScore)) && luck5.weeksPlayed === 5,
    JSON.stringify([...luck5.luckById]));
  ok('and a team with no game yet has no LUCK (null, not 0)',
    luckThrough({ ...L, played: d.games.filter((g) => g.week === 1).slice(0, 1) }, 1).luckById.get(
      d.teams.find((t) => ![d.games.filter((g) => g.week === 1)[0].homeId, d.games.filter((g) => g.week === 1)[0].awayId].includes(t.id)).id) === null);

  // ---- the lines ------------------------------------------------------------------------
  const teams = fx.teams.map((t) => ({ id: t.id, name: `Team ${t.id}` }));
  const series = seriesOf(teams, [1, 2, 3, 4, 5], (w) => (w === 3 ? null : placesAfter(data, w)));
  eq(series.length, 10, 'one line per manager');
  ok('a week with no figure is a gap (null), never a number',
    series.every((s) => s.pts.length === 5 && s.pts[2].v === null && s.pts[0].v !== null && s.pts[4].v !== null),
    JSON.stringify(series[0]));
  eq(series.find((s) => s.id === 8).pts[4].v, standAfter(5).findIndex((r) => r.id === 8) + 1, 'and a point is that week’s figure');

  // ---- what a point says ------------------------------------------------------------------
  eq(figureText('place', 1), '1st', 'place 1 reads 1st');
  eq(figureText('place', 2), '2nd', '2 reads 2nd');
  eq(figureText('place', 3), '3rd', '3 reads 3rd');
  eq(figureText('place', 11), '11th', '11 reads 11th');
  eq(figureText('title', 0.176), pct(0.176), 'Title % prints as the table prints it');
  eq(figureText('playoffs', 0.004), '<1%', 'a chance under half a percent prints <1%, as in the table');
  eq(figureText('luck', 7.24), '+7.2', 'LUCK prints signed, to a tenth');
  eq(figureText('luck', -0.04), '0.0', 'and a rounded zero carries no sign');
  eq(figureText('title', null), '—', 'no figure is a dash');
  // A printed difference is its two printed ends subtracted: round first.
  eq(changeText('title', 0.124, 0.176), '+6', '12% -> 18% is +6, not the +5 of 5.2 rounded');
  eq(changeText('luck', 1.04, 1.16), '+0.2', '1.0 -> 1.2 is +0.2, not +0.1');
  eq(changeText('place', 5, 3), 'up 2', 'from 5th to 3rd is up 2');
  eq(changeText('place', 2, 6), 'down 4', 'from 2nd to 6th is down 4');
  eq(changeText('place', 4, 4), 'no change', 'and the same place is no change');
  eq(changeText('title', null, 0.2), null, 'no earlier figure, no change line');

  const spec = pointSpec({ metric: 'place', name: 'Team 8', week: 5, v: 2, prev: 4, prevWeek: 4, of: 10 });
  ok('a point’s preview names the manager, the week and the figure',
    spec.title === 'Team 8' && /week 5/i.test(spec.sub) && spec.rows.some((r) => r.label === 'Place' && /2nd of 10/.test(r.value)),
    JSON.stringify(spec));
  ok('and how it moved since the week before', spec.rows.some((r) => /week 4/i.test(r.label) && /up 2/.test(r.value)), JSON.stringify(spec));

  // ---- the drawing --------------------------------------------------------------------------
  const all = seriesOf(teams, finishedWeeks(data, 11), (w) => placesAfter(data, w));
  const svg = trendSvg(all, { metric: 'place', width: 361, height: 240, mine: 8, hi: 5 });
  ok('an svg in the house graph style', /^<svg class="pa-svg st-svg[ "]/.test(svg) && /viewBox="0 0 361 240"/.test(svg), svg.slice(0, 160));
  // A team picked out by name is said on the graph itself, so the rest can step further back
  // than they do behind the reader's own line alone.
  ok('a highlighted team marks the graph as picked', /^<svg class="pa-svg st-svg st-picked"/.test(svg), svg.slice(0, 60));
  ok('the reader’s own line alone does not',
    /^<svg class="pa-svg st-svg"/.test(trendSvg(all, { metric: 'place', width: 361, height: 240, mine: 8 })));
  eq((svg.match(/<path class="st-line/g) || []).length, 10, 'one line per manager');
  eq((svg.match(/<g class="st-pt/g) || []).length, 110, 'a point for each manager in each week');
  ok('no broken number in it', !/NaN|undefined|Infinity/.test(svg));
  ok('the reader’s own line stands out', /<path class="st-line[^"]* mine[^"]*"[^>]*data-team="8"/.test(svg), (svg.match(/<path class="st-line[^>]*data-team="8"[^>]*>/) || [''])[0]);
  ok('and the highlighted one is marked', /<path class="st-line[^"]* hi[^"]*"[^>]*data-team="5"/.test(svg), (svg.match(/<path class="st-line[^>]*data-team="5"[^>]*>/) || [''])[0]);
  const cyOf = (team, week) => {
    const m = svg.match(new RegExp(`<g class="st-pt[^"]*" data-team="${team}" data-week="${week}"[^>]*>.*?<circle class="st-dot" cx="([\\d.]+)" cy="([\\d.]+)"`));
    return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
  };
  ok('first place is drawn at the top, last at the bottom', cyOf(8, 11) && cyOf(5, 11) && cyOf(8, 11).y < cyOf(5, 11).y, JSON.stringify([cyOf(8, 11), cyOf(5, 11)]));
  ok('and weeks run left to right', cyOf(8, 1).x < cyOf(8, 11).x && cyOf(8, 1).x >= 20 && cyOf(8, 11).x <= 361);
  ok('every place is on the axis', /<text class="pa-tick"[^>]*>1<\/text>/.test(svg) && /<text class="pa-tick"[^>]*>10<\/text>/.test(svg));

  // A gap breaks the line and draws no point.
  const gapped = seriesOf(teams, [1, 2, 3, 4, 5], (w) => (w === 3 ? null : placesAfter(data, w)));
  const gsvg = trendSvg(gapped, { metric: 'place', width: 360, height: 240 });
  const d8 = (gsvg.match(/<path class="st-line[^>]*data-team="8"[^>]* d="([^"]*)"/) || [])[1] || '';
  eq((d8.match(/M/g) || []).length, 2, 'a gap splits the line in two rather than bridging it');
  eq((gsvg.match(/<g class="st-pt/g) || []).length, 40, 'and the missing week has no points');

  // A percentage graph: 0 at the foot, and the points where the figures say.
  const pts = seriesOf(teams.slice(0, 2), [1, 2, 3], (w) => new Map([[teams[0].id, 0.1 * w], [teams[1].id, null]]));
  const psvg = trendSvg(pts, { metric: 'title', width: 360, height: 240 });
  ok('a percentage graph is scaled in percent from 0', /<text class="pa-tick"[^>]*>0%<\/text>/.test(psvg) && !/NaN/.test(psvg), psvg.slice(0, 400));
  eq((psvg.match(/<g class="st-pt/g) || []).length, 3, 'a manager with no figure at all draws no point');
  eq((psvg.match(/<path class="st-line/g) || []).length, 1, 'and no line');

  // LUCK crosses zero: the zero line is on the graph.
  const lk = seriesOf(teams.slice(0, 2), [1, 2, 3], (w) => new Map([[teams[0].id, -12.4 + w], [teams[1].id, 8 * w]]));
  const lsvg = trendSvg(lk, { metric: 'luck', width: 360, height: 240 });
  ok('a LUCK graph draws its zero line', /class="pa-grid st-zero"/.test(lsvg) && !/NaN/.test(lsvg), lsvg.slice(0, 300));

  eq(trendSvg([], { metric: 'place' }), '', 'nothing to draw is an empty string');
}

if (fails.length) {
  for (const f of fails) console.log(`FAIL ${f}`);
  console.log(`${pass} passed, ${fails.length} failed`);
  process.exit(1);
}
console.log(`All ${pass} assertions passed`);
