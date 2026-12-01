// The playoff race (js/playoff-race.js): picks on the games left, and one
// team's week.
//
//   node test-playoff-race.mjs
//
// Ground truth (docs/december-wave-plan.md, AFTER REVIEW): forced wins exact;
// 0 / 100% for making the field only where no tie crosses the cut line; no
// picks = the Schedule simulation's own figures at 10,000; a game picked both
// ways, weighed by its win chance, gives back the unpicked figure. The league is
// the size and shape the page is used on.

import { simulateSeason, winProbability, winProbabilityLive } from '../js/forecast.js';
import { rootGuide, expectedSeeds, MIN_SEASONS } from '../js/bracket.js';
import {
  RACE_RUNS, SAFE, DEAD, gameKey, raceGames, livePicks, togglePick, raceRun, raceOdds, weekOf,
} from '../js/playoff-race.js';

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const close = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, msg, `got ${a}, want ${b} (tol ${tol})`);

const N = 10, SEED = 20260901, opts = { seed: SEED };
const teamIds = Array.from({ length: N }, (_, i) => i + 1);
const strength = [131, 127, 125, 123, 121, 119, 117, 114, 110, 106];
const ring = (r) => {
  const list = [1, ...Array.from({ length: N - 1 }, (_, i) => 2 + ((i + r) % (N - 1)))];
  return Array.from({ length: N / 2 }, (_, i) => [list[i], list[N - 1 - i]]);
};
function league(lastBanked) {
  const banked = new Map(teamIds.map((id) => [id, { wins: 0, pointsFor: 0 }]));
  const score = (id, w, k) => strength[id - 1] + ((id * k + w * 13) % 41) - 20;
  for (let w = 1; w <= lastBanked; w++) {
    for (const [h, a] of ring(w - 1)) {
      const hs = score(h, w, 7), as = score(a, w, 11);
      banked.get(h).pointsFor += hs;
      banked.get(a).pointsFor += as;
      banked.get(hs >= as ? h : a).wins += 1;
    }
  }
  const games = [];
  for (let w = lastBanked + 1; w <= 14; w++) {
    for (const [h, a] of ring(w - 1)) {
      games.push({
        week: w, homeId: h, awayId: a,
        homeProj: strength[h - 1] + ((h + w) % 5) - 2, awayProj: strength[a - 1] + ((a * 3 + w) % 5) - 2,
      });
    }
  }
  const proj = new Map([15, 16, 17].map((w) => [w,
    new Map(teamIds.map((id) => [id, strength[id - 1] + ((id * 5 + w) % 9) - 4]))]));
  return { teamIds, banked, games, sigma: 22.8, playoff: { teams: 6, weeks: [15, 16, 17], proj } };
}
const inputs = league(12);
const rowOf = (sim, id) => sim.teams.find((t) => t.teamId === id);
const runWith = (inp, picks) => raceRun(inp, raceGames(inp, picks), opts);

// ---------- no picks = the Schedule simulation, figure for figure ----------
ok(RACE_RUNS === 10000, 'the box plays 10,000 seasons');
const plain = simulateSeason({ ...inputs, runs: 10000, seed: SEED });
const base = runWith(inputs, {});
ok(JSON.stringify(base.teams) === JSON.stringify(plain.teams), 'no picks: every team’s every figure is Simulate season’s, digit for digit');
ok(Boolean(base.record), 'and the run keeps the record the week line is read from');

// ---------- the games, and taps ----------
const games = raceGames(inputs);
ok(games.length === 10 && games.every((g) => !g.locked && !g.pick), 'ten games left, none locked, none picked');
games.forEach((g, i) => close(g.pHome,
  winProbability(inputs.games[i].homeProj, inputs.games[i].awayProj, 22.8), 1e-12, `${g.key}: the chance shown is the page’s own`));
const g0 = games[0];
ok(JSON.stringify(togglePick(games, g0.key, 'home')) === JSON.stringify({ [g0.key]: 'home' }), 'a tap picks that side');
const picked = raceGames(inputs, { [g0.key]: 'home' });
ok(JSON.stringify(togglePick(picked, g0.key, 'away')) === JSON.stringify({ [g0.key]: 'away' }), 'the other side swaps it');
ok(JSON.stringify(togglePick(picked, g0.key, 'home')) === '{}', 'the same side again clears it');
ok(JSON.stringify(togglePick(picked, '1:1:2', 'home')) === JSON.stringify({ [g0.key]: 'home' }), 'a game not on the list changes nothing');
ok(JSON.stringify(livePicks(raceGames(inputs, { '1:1:2': 'home', [g0.key]: 'x' }))) === '{}', 'a pick of a game gone, or of no side, is dropped');
{
  // The same two teams meeting twice: one pick, one game.
  const twice = { ...inputs, games: [...inputs.games, { ...inputs.games[0], week: 14 }] };
  ok(raceGames(twice, { [g0.key]: 'home' }).filter((g) => g.pick).length === 1, 'a pair meeting twice is two games');
}
{
  const shuffled = raceGames({ ...inputs, games: inputs.games.slice().reverse() });
  ok(shuffled.every((g, i) => i === 0 || shuffled[i - 1].week <= g.week), 'games are listed by week');
}

// ---------- games under way are locked ----------
{
  const live = { ...inputs, games: inputs.games.map((g, i) => (i === 0 ? { ...g, homeLeft: 0.4, awayLeft: 0.7 } : g)) };
  const l = raceGames(live, { [g0.key]: 'away' });
  ok(l[0].locked && l[0].underWay && l[0].pick === null, 'a game under way is locked and keeps no pick');
  ok(l.slice(1).every((g) => !g.locked), 'and only that one');
  const p0 = live.games[0];
  close(l[0].pHome, winProbabilityLive(p0.homeProj, p0.awayProj, 22.8, 0.4, 0.7), 1e-12, 'its chance is the live one');
  ok(Math.abs(l[0].pHome - games[0].pHome) > 0.01, 'which differs from the pre-game chance');
  ok(JSON.stringify(togglePick(l, g0.key, 'home')) === '{}', 'a tap on it does nothing');
  ok(JSON.stringify(raceRun(live, l, opts).teams) === JSON.stringify(raceRun(live, raceGames(live), opts).teams),
    'a pick made before it started no longer counts');
  const told = raceGames(inputs, { [g0.key]: 'home' }, new Set([g0.key]));
  ok(told[0].locked && told[0].underWay && told[0].pick === null, 'so is a live game the projections cannot tell, once named');
  const gap = raceGames({ ...inputs, games: inputs.games.map((g, i) => (i === 0 ? { ...g, homeProj: null } : g)) }, { [g0.key]: 'home' });
  ok(gap[0].locked && !gap[0].underWay && gap[0].pHome === null && gap[0].pick === null, 'a game with no projection takes no pick and shows no chance');
}

// ---------- every game forced: wins are exact ----------
// Sides by the favourite, by the underdog, and alternating.
const ways = {
  favourites: (g) => (g.pHome >= 0.5 ? 'home' : 'away'),
  upsets: (g) => (g.pHome >= 0.5 ? 'away' : 'home'),
  alternating: (g, i) => (i % 2 ? 'home' : 'away'),
};
let settled = 0, tied = 0;
for (const [name, side] of Object.entries(ways)) {
  const picks = Object.fromEntries(games.map((g, i) => [g.key, side(g, i)]));
  const sim = runWith(inputs, picks);
  const wins = new Map(teamIds.map((id) => [id, inputs.banked.get(id).wins]));
  for (const g of games) {
    const id = picks[g.key] === 'home' ? g.homeId : g.awayId;
    wins.set(id, wins.get(id) + 1);
  }
  for (const id of teamIds) close(rowOf(sim, id).meanWins, wins.get(id), 1e-9, `${name}: team ${id} ends on exactly the wins counted by hand`);
  for (const id of teamIds) {
    const above = teamIds.filter((x) => x !== id && wins.get(x) > wins.get(id)).length;
    const level = teamIds.filter((x) => x !== id && wins.get(x) === wins.get(id)).length;
    const p = rowOf(sim, id).pPlayoffs;
    if (above + level < 6) { settled++; ok(p === 1, `${name}: team ${id} is in whatever the tiebreak says`, String(p)); }
    else if (above >= 6) { settled++; ok(p === 0, `${name}: team ${id} is out whatever the tiebreak says`, String(p)); }
    else { tied++; ok(p >= 0 && p <= 1, `${name}: team ${id} is level across the cut line`); }
  }
}
ok(settled >= 15, 'most teams are settled by wins alone in these', `${settled} settled, ${tied} on a tiebreak`);

// The same with scores on the cut line random: two teams level for 6th share it.
{
  const even = {
    teamIds, sigma: 22.8,
    banked: new Map(teamIds.map((id) => [id, { wins: [12, 11, 10, 9, 8, 6, 6, 3, 2, 1][id - 1], pointsFor: 1400 }])),
    games: [[1, 10], [2, 9], [3, 8], [4, 5], [6, 7]].map(([h, a]) => ({ week: 14, homeId: h, awayId: a, homeProj: 120, awayProj: 120 })),
    playoff: inputs.playoff,
  };
  const g = raceGames(even).find((x) => x.homeId === 6);
  const open = runWith(even, {});
  close(rowOf(open, 6).pPlayoffs, 0.5, 0.02, 'level 6th and 7th, a coin flip: half each');
  const six = runWith(even, { [g.key]: 'home' });
  ok(rowOf(six, 6).pPlayoffs === 1 && rowOf(six, 7).pPlayoffs === 0, 'picked: 6 is in every season and 7 in none');
  const seven = runWith(even, { [g.key]: 'away' });
  ok(rowOf(seven, 6).pPlayoffs === 0 && rowOf(seven, 7).pPlayoffs === 1, 'and the other way about');
  const odds = raceOdds(open, six);
  ok(odds.find((r) => r.teamId === 6).playoffs.points === 100 - Math.round(rowOf(open, 6).pPlayoffs * 100), 'the change is the two printed ends subtracted');
}

// ---------- both ways, weighed by the chance, give back the whole ----------
for (const g of games) {
  const h = runWith(inputs, { [g.key]: 'home' });
  const a = runWith(inputs, { [g.key]: 'away' });
  for (const id of teamIds) {
    for (const key of ['pPlayoffs', 'pBye', 'pTitle']) {
      // Each run counts 10,000 seasons: four errors of a difference of two.
      const p = rowOf(base, id)[key];
      const tol = 4 * Math.sqrt(2 * Math.max(p * (1 - p), 0.0005) / RACE_RUNS);
      close(g.pHome * rowOf(h, id)[key] + (1 - g.pHome) * rowOf(a, id)[key], p, tol, `${g.key} both ways gives back team ${id} ${key}`);
    }
  }
  const others = teamIds.filter((id) => id !== g.homeId && id !== g.awayId);
  ok(others.every((id) => rowOf(h, id).meanWins === rowOf(base, id).meanWins), `${g.key}: no other team’s wins move, bit for bit (one seed)`);
}

// ---------- the odds table ----------
{
  const none = raceOdds(base);
  ok(none.length === N && none.every((r) => [r.playoffs, r.bye, r.title].every((f) => f.points === 0 && f.was === f.now)), 'no picks: no change anywhere');
  ok(JSON.stringify(none.map((r) => r.teamId)) === JSON.stringify(expectedSeeds(base).map((s) => s.teamId)), 'rows are in the bracket’s seed order');
  const picks = Object.fromEntries(games.map((g) => [g.key, ways.upsets(g)]));
  const sim = runWith(inputs, picks);
  const odds = raceOdds(base, sim);
  ok(JSON.stringify(odds.map((r) => r.teamId)) === JSON.stringify(none.map((r) => r.teamId)), 'a pick never moves a row');
  const seeds = expectedSeeds(sim);
  ok(odds.every((r) => seeds[r.seed.now - 1].teamId === r.teamId && expectedSeeds(base)[r.seed.was - 1].teamId === r.teamId), 'each seed is the bracket’s own, before and after');
  ok(odds.some((r) => r.seed.now !== r.seed.was), 'and upsets everywhere move some');
  for (const r of odds) {
    for (const [k, key] of [['playoffs', 'pPlayoffs'], ['bye', 'pBye'], ['title', 'pTitle']]) {
      ok(r[k].was === rowOf(base, r.teamId)[key] && r[k].now === rowOf(sim, r.teamId)[key], `team ${r.teamId} ${k}: both ends are the runs’ own`);
      ok(r[k].points === Math.round(r[k].now * 100) - Math.round(r[k].was * 100), `team ${r.teamId} ${k}: the change is the printed ends subtracted`);
    }
  }
}
ok(raceOdds(simulateSeason({ ...inputs, playoff: null, runs: 50 })) === null, 'no bracket, no odds');

// ---------- one team's week ----------
let sawTitle = 0, sawPlayoffs = 0, sawRoot = 0;
const leagues = [[inputs, base], [league(8), null], [league(13), null]];
for (const [inp, ready] of leagues) {
  const sim = ready || runWith(inp, {});
  const week = inp.games[0].week;
  for (const id of teamIds) {
    const w = weekOf(sim, id, week);
    const guide = rootGuide(sim, id);
    const own = guide.rows.find((r) => r.own && r.week === week);
    const tag = `week ${week} team ${id}`;
    ok(JSON.stringify([w.win, w.lose]) === JSON.stringify([own[own.mine], own[own.mine === 'home' ? 'away' : 'home']]), `${tag}: win and lose are rootGuide’s two halves`);
    ok(w.oppId === (own.homeId === id ? own.awayId : own.homeId), `${tag}: against that week’s opponent`);
    const p = [w.win.playoffs, w.lose.playoffs];
    const want = (p[0] >= SAFE && p[1] >= SAFE) || (p[0] <= DEAD && p[1] <= DEAD) ? 'title' : 'playoffs';
    ok(w.metric === want, `${tag}: playoffs, or title when the playoff chance says nothing`, `${p} ${w.metric}`);
    if (want === 'title') sawTitle++; else sawPlayoffs++;
    close((w.win.seasons * w.win[w.metric] + w.lose.seasons * w.lose[w.metric]) / RACE_RUNS,
      rowOf(sim, id)[w.metric === 'title' ? 'pTitle' : 'pPlayoffs'], 1e-12, `${tag}: the two, weighed, are the team’s own chance`);
    // The other game that moves it most, by hand over every other game that week.
    const rest = guide.rows.filter((r) => !r.own && r.week === week && r[w.metric].matters);
    const most = Math.max(0, ...rest.map((r) => Math.abs(r.home[w.metric] - r.away[w.metric])));
    if (!rest.length) ok(w.root === null, `${tag}: no other game clears the noise, so none is named`);
    else {
      sawRoot++;
      close(w.root.up[w.metric] - w.root.down[w.metric], most, 1e-12, `${tag}: the named game is the biggest mover that week, better side first`);
      ok(![w.root.forId, w.root.overId].includes(id), `${tag}: and is not their own`);
      ok(w.root.points === Math.round(w.root.up[w.metric] * 100) - Math.round(w.root.down[w.metric] * 100) && w.root.points > 0, `${tag}: its figure is the printed ends subtracted`);
      const r = rest.find((x) => [x.homeId, x.awayId].includes(w.root.forId));
      ok(JSON.stringify(r.homeId === w.root.forId ? r.home : r.away) === JSON.stringify(w.root.up) && [r.homeId, r.awayId].includes(w.root.overId) && w.root.overId !== w.root.forId, `${tag}: and the team named is the one whose win that is`);
    }
  }
}
ok(sawTitle > 0 && sawPlayoffs > 0 && sawRoot > 0, 'the fixtures reach a title week, a playoff week and a game to root in', `${sawTitle} ${sawPlayoffs} ${sawRoot}`);
ok(weekOf(base, 99, 13) === null, 'a team not in the league has no week');
{
  const w = weekOf(base, 5, 99);
  ok(w.metric === 'playoffs', 'and playoffs, for a team still in doubt');
  ok(w.win === null && w.lose === null && w.oppId === null && w.root === null && w.overall === rowOf(base, 5)[w.metric === 'title' ? 'pTitle' : 'pPlayoffs'], 'a week with no game: no win or lose, the chance as it stands');
}
{
  // A game all but over: the losing side is a handful of seasons, or none.
  const lop = { ...inputs, games: inputs.games.map((g, i) => (i === 0 ? { ...g, homeProj: 200, awayProj: 100 } : g)) };
  const sim = runWith(lop, {});
  const own = rootGuide(sim, lop.games[0].homeId).rows.find((r) => r.own && r.week === 13);
  ok(own.away.seasons < MIN_SEASONS, 'the fixture’s lost side is too thin to lean on', String(own.away.seasons));
  const w = weekOf(sim, lop.games[0].homeId, 13);
  ok(w.lose === null && w.win !== null, 'and it has no figure, the other has');
}

// The metric line at its edges, and the better side when title and playoffs
// point opposite ways, off a hand-built record rather than luck.
{
  // Six teams, two in the field; 200 seasons. Team 1's own game: won in the
  // even seasons. `inWhen(r, won)` says when it makes the field.
  const make = (inWhen, titleWhen = () => false, otherWon = (r) => r % 4 < 2) => {
    const runs = 400, n = 4;
    const rec = {
      runs, teamIds: [1, 2, 3, 4], field: 2, byes: 0, rounds: 1, order: [1, 2], roundMean: [[1, 1, 1, 1]],
      games: [{ week: 14, homeId: 1, awayId: 2, homeProj: 1, awayProj: 1 }, { week: 14, homeId: 3, awayId: 4, homeProj: 1, awayProj: 1 }],
      place: new Uint8Array(runs * n), champ: new Int16Array(runs).fill(-1), homeWon: new Uint8Array(runs * 2),
    };
    for (let r = 0; r < runs; r++) {
      const won = r % 2 === 0, other = otherWon(r);
      rec.homeWon[r * 2] = won ? 1 : 0;
      rec.homeWon[r * 2 + 1] = other ? 1 : 0;
      rec.place[r * n] = inWhen(r, won, other) ? 0 : 3;
      if (titleWhen(r, won, other)) rec.champ[r] = 0;
    }
    return { record: rec, teams: [1, 2, 3, 4].map((id) => ({ teamId: id, pTitle: 0, pPlayoffs: 0.5, pBye: 0 })) };
  };
  const m = (f, t, o) => weekOf(make(f, t, o), 1, 14);
  ok(m((r) => Math.floor(r / 2) % 50 !== 0).metric === 'title', 'exactly 98% both ways: title');
  ok(m((r) => Math.floor(r / 2) % 40 !== 0).metric === 'playoffs', '97.5% both ways: playoffs');
  ok(m((r) => Math.floor(r / 2) % 50 === 0).metric === 'title', 'exactly 2% both ways: title');
  ok(m((r) => Math.floor(r / 2) % 40 === 0).metric === 'playoffs', '2.5% both ways: playoffs');
  ok(m((r, won) => won).metric === 'playoffs', '100% and 0%: playoffs, the week that matters most of all');
  ok(m((r, won) => won || Math.floor(r / 2) % 40 !== 0).metric === 'playoffs', 'safe only if they win: playoffs');
  const flip = m((r, won, other) => !other, (r, won, other) => other && r % 4 === 0);
  ok(flip.metric === 'playoffs' && flip.root.forId === 4 && flip.root.overId === 3 && flip.root.points === 100,
    'title and playoffs pointing opposite ways: the side is the one for the chance shown', JSON.stringify(flip.root));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
