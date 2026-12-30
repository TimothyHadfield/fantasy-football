// The playoff bracket, picks and one team's guide (js/bracket.js), and the two
// things js/forecast.js's simulateSeason gained for them: `record` (what each
// simulated season came to) and `playoff.picks` (a playoff result fixed).
//
//   node test-bracket.mjs
//
// Tim, 2026-11-29: "show the expected playoff bracket based on current
// predictions and allow the user to select specific teams on if they move on
// or not. Also allow the user to select a specific team and have it tell that
// user what position in the bracket gives them the best overall chance, and
// which matchups they should be rooting for in the final 2 weeks".
//
// The league is the size and shape of the one the page is used on: ten teams,
// twelve weeks banked, ten games left over weeks 13-14, a six-team bracket in
// weeks 15-17 with its own projection per week, a 22.8-point spread.

import { simulateSeason, winProbability, bracketSeeds } from '../js/forecast.js';
import * as bracket from '../js/bracket.js';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const close = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, msg, `got ${a}, want ${b} (tol ${tol})`);
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg,
  `${JSON.stringify(a).slice(0, 160)} vs ${JSON.stringify(b).slice(0, 160)}`);

// ---------------------------------------------------------------- the league
const N = 10;
const RUNS = 10000;
const SEED = 20260901;
const teamIds = Array.from({ length: N }, (_, i) => i + 1);
const strength = [131, 127, 125, 123, 121, 119, 117, 114, 110, 106];
const ring = (r) => {
  const list = [1, ...Array.from({ length: N - 1 }, (_, i) => 2 + ((i + r) % (N - 1)))];
  return Array.from({ length: N / 2 }, (_, i) => [list[i], list[N - 1 - i]]);
};
const scoreOf = (id, w, k) => strength[id - 1] + ((id * k + w * 13) % 41) - 20;
function league(lastBanked) {
  const banked = new Map(teamIds.map((id) => [id, { wins: 0, pointsFor: 0 }]));
  for (let w = 1; w <= lastBanked; w++) {
    for (const [h, a] of ring(w - 1)) {
      const hs = scoreOf(h, w, 7), as = scoreOf(a, w, 11);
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
ok(inputs.games.length === 10, 'ten games left: the last two weeks', String(inputs.games.length));
const rowOf = (res, id) => res.teams.find((t) => t.teamId === id);
const plain = simulateSeason({ ...inputs, runs: RUNS, seed: SEED });

// ------------------------------------------- simulateSeason: nothing moved
ok(!('record' in plain), 'a run that did not ask for a record carries none');
const base = bracket.runBracket(inputs, { runs: RUNS, seed: SEED });
ok(Boolean(base.record), 'runBracket keeps the record');
same(base.teams, plain.teams, 'NO PICKS: every team figure is the existing simulation’s, digit for digit');
same(base.playoff, plain.playoff, 'and the bracket it describes is the same');
for (const id of teamIds) {
  ok(rowOf(base, id).pTitle === rowOf(plain, id).pTitle, `team ${id}: bracket title chance = Title %`);
}
const emptyPicks = bracket.runBracket(inputs, { runs: RUNS, seed: SEED, picks: [] });
same(emptyPicks.teams, plain.teams, 'an empty pick list is no picks');

// ------------------------------------------------------------- the record
const rec = base.record;
ok(rec.runs === RUNS && rec.field === 6 && rec.byes === 2, 'the record says runs, field and byes',
  `${rec.runs} ${rec.field} ${rec.byes}`);
ok(rec.games.length === 10 && rec.games.every((g, i) => g.homeId === inputs.games[i].homeId && g.week === inputs.games[i].week),
  'the record lists the games played out, in order, with their week');
for (const id of teamIds) {
  const i = teamIds.indexOf(id);
  let made = 0, bye = 0, title = 0;
  for (let r = 0; r < RUNS; r++) {
    const place = rec.place[r * N + i];
    if (place < 6) made++;
    if (place < 2) bye++;
    if (rec.champ[r] === i) title++;
  }
  ok(made / RUNS === rowOf(plain, id).pPlayoffs, `team ${id}: recorded seasons in the field = Playoffs %`);
  ok(bye / RUNS === rowOf(plain, id).pBye, `team ${id}: recorded seasons with a bye = Bye %`);
  ok(title / RUNS === rowOf(plain, id).pTitle, `team ${id}: recorded titles = Title %`);
}
for (let r = 0; r < 50; r++) {
  const seen = new Set();
  for (let i = 0; i < N; i++) seen.add(rec.place[r * N + i]);
  if (seen.size !== N) { ok(false, `season ${r}: the table places are a permutation`); break; }
}
pass++;

// --------------------------------------------------------- best position
const seedTotals = new Array(7).fill(0);
for (const id of teamIds) {
  const g = bracket.seedGuide(base, id);
  const row = rowOf(plain, id);
  ok(g.rows.length === 7 && g.rows[6].seed === null, `team ${id}: one row per seed and one for missing`);
  const seeds = g.rows.slice(0, 6);
  close(seeds.reduce((a, x) => a + x.p, 0), row.pPlayoffs, 1e-12, `team ${id}: seed chances add up to Playoffs %`);
  close(g.rows.reduce((a, x) => a + x.p, 0), 1, 1e-12, `team ${id}: seeds and missing add up to 100%`);
  close(g.rows.reduce((a, x) => a + (x.seasons ? x.p * x.title : 0), 0), row.pTitle, 1e-12,
    `team ${id}: title-by-seed weighted by seed chance adds back to Title %`);
  ok(seeds.every((x, s) => x.p === row.seeds[s]), `team ${id}: each seed chance is the simulation’s own`);
  ok(g.rows.every((x) => x.seasons === Math.round(x.p * RUNS)), `team ${id}: the season count is behind each chance`);
  ok(g.rows.every((x) => (x.seasons === 0) === (x.title === null)), `team ${id}: a seed never held has no title chance`);
  ok(g.rows[6].seasons === 0 || g.rows[6].title === 0, `team ${id}: missing the playoffs never wins the title`);
  if (g.best !== null) {
    const b = seeds[g.best - 1];
    ok(b.seasons >= bracket.MIN_SEASONS, `team ${id}: the best seed has enough seasons behind it`);
    ok(seeds.every((x) => x.seasons < bracket.MIN_SEASONS || x.title <= b.title), `team ${id}: no well-sampled seed beats the best`);
  }
  g.rows.forEach((x, s) => { seedTotals[s] += x.p; });
  ok(g.overall.title === row.pTitle && g.overall.playoffs === row.pPlayoffs, `team ${id}: overall figures are the simulation’s`);
}
for (let s = 0; s < 6; s++) close(seedTotals[s], 1, 1e-12, `seed ${s + 1}: its chances across the league add up to 100%`);
close(seedTotals[6], N - 6, 1e-12, 'missing: four teams miss every season');
ok(bracket.seedGuide(base, 1).best !== null, 'the strongest team has a best seed marked');
ok(bracket.seedGuide(base, 999) === null, 'an unknown team has no guide');

// --------------------------------------------------------- who to root for
for (const id of [1, 5, 6, 7, 10]) {
  const g = bracket.rootGuide(base, id);
  const row = rowOf(plain, id);
  ok(g.rows.length === 10, `team ${id}: one line per game left`, String(g.rows.length));
  ok(g.rows.filter((x) => x.own).length === 2, `team ${id}: their own two games are marked`);
  for (const x of g.rows) {
    const n = x.home.seasons + x.away.seasons;
    ok(n === RUNS, `team ${id} wk ${x.week}: every season is on one side or the other`);
    const share = x.home.seasons / n;
    for (const [k, whole] of [['title', row.pTitle], ['playoffs', row.pPlayoffs], ['bye', row.pBye]]) {
      close(share * x.home[k] + (1 - share) * x.away[k], whole, 1e-12,
        `team ${id} wk ${x.week} ${x.homeId}v${x.awayId}: ${k} if home / if away, weighted, adds back to the whole`);
    }
    const p = winProbability(x.homeProj, x.awayProj, inputs.sigma);
    close(share, p, 4 * Math.sqrt(p * (1 - p) / RUNS), `team ${id} wk ${x.week}: the home share of seasons is the game’s win chance`);
    for (const k of ['title', 'playoffs', 'bye']) {
      const f = x[k];
      const a = Math.round(x[f.side === 'home' ? 'home' : 'away'][k] * 100);
      const b = Math.round(x[f.side === 'home' ? 'away' : 'home'][k] * 100);
      ok(f.points === a - b, `team ${id} wk ${x.week}: the ${k} difference is its two printed ends subtracted`, `${f.points} vs ${a}-${b}`);
      ok(f.matters === (f.points !== 0 && Math.abs(f.diff) > bracket.NOISE_Z * f.se), `team ${id} wk ${x.week}: ${k} matters only outside the noise`);
    }
    if (x.own) ok(x.root === x.mine, `team ${id} wk ${x.week}: in their own game the side is their own`);
    else ok((x.root === null) === !(x.title.matters || x.playoffs.matters || x.bye.matters), `team ${id} wk ${x.week}: no side when nothing matters`);
    if (!x.own && x.root) {
      const k = x.title.matters ? 'title' : x.playoffs.matters ? 'playoffs' : 'bye';
      ok(x[x.root][k] > x[x.root === 'home' ? 'away' : 'home'][k], `team ${id} wk ${x.week}: the side to root for is the better one on ${k}`);
    }
  }
  const own = g.rows.filter((x) => x.own);
  ok(g.rows.indexOf(own[0]) === 0 && g.rows.indexOf(own[1]) === 1 && own[0].week <= own[1].week, `team ${id}: own games first, by week`);
  const rest = g.rows.slice(2);
  ok(rest.every((x, i) => i === 0 || Boolean(rest[i - 1].root) >= Boolean(x.root)), `team ${id}: games that matter before games that do not`);
}
// A bubble team's own game moves its playoff chance by far more than the noise.
{
  const bubble = teamIds.map((id) => rowOf(plain, id)).sort((a, b) => Math.abs(a.pPlayoffs - 0.5) - Math.abs(b.pPlayoffs - 0.5))[0];
  const g = bracket.rootGuide(base, bubble.teamId);
  const own = g.rows.filter((x) => x.own);
  ok(own.some((x) => x.playoffs.matters && x.playoffs.points > 5), `bubble team ${bubble.teamId}: winning their own game is worth playoff points`,
    JSON.stringify(own.map((x) => x.playoffs.points)));
  ok(g.rows.some((x) => !x.own && x.root), `bubble team ${bubble.teamId}: at least one other game is worth rooting in`);
  ok(g.rows.some((x) => !x.own && !x.root), `bubble team ${bubble.teamId}: at least one other game does not matter`);
}
// A game that cannot matter: two seasons that differ only by a result between
// teams with nothing to do with the picked one give a difference inside the noise.
{
  const tiny = bracket.noise(0.10, 5000, 0.105, 5000);
  ok(tiny.se > 0.005 && tiny.se < 0.007, 'the sampling error of a difference comes from the two counts', String(tiny.se));
  ok(bracket.noise(0, 0, 0.5, 100).se === Infinity, 'no seasons on a side: no difference can be claimed');
  // A game all but decided: one side won 10 seasons of 10,000 and the team
  // made the playoffs in none of them. 0% has no spread of its own, so the
  // error must come from the share of all the seasons together — else the
  // game reads as worth the team's whole 36% (seen live on league 1241838).
  const lop = bracket.noise(0.36, 9990, 0, 10);
  ok(lop.se === Infinity, 'a side seen in fewer than MIN_SEASONS seasons claims nothing', String(lop.se));
  const thin = bracket.noise(0.36, 9960, 0, 40);
  ok(thin.se > 0.07 && thin.se < 0.08, 'a 0% side still has a sampling error: the pooled share’s', String(thin.se));
  ok(bracket.noise(0.36, 5000, 0.36, 5000).se > 0.009, 'equal shares: the pooled error is the usual one');
}
// The same thing through the whole guide: one game made hopelessly one-sided.
// Whatever the handful of upset seasons happened to hold, no team is told the
// game matters.
{
  const lopsided = league(12);
  const g0 = lopsided.games[3];
  g0.homeProj = g0.awayProj + 100;
  const sim = bracket.runBracket(lopsided, { runs: RUNS, seed: SEED });
  let thinSeen = false;
  for (const id of teamIds) {
    if (id === g0.homeId || id === g0.awayId) continue;
    const x = bracket.rootGuide(sim, id).rows.find((r) => r.homeId === g0.homeId && r.awayId === g0.awayId);
    if (x.away.seasons > 0 && x.away.seasons < bracket.MIN_SEASONS) thinSeen = true;
    ok(!x.title.matters && !x.playoffs.matters && !x.bye.matters && x.root === null,
      `team ${id}: a game one side wins ${x.home.seasons} seasons of ${RUNS} is never worth rooting in`,
      JSON.stringify([x.title.points, x.playoffs.points, x.bye.points]));
  }
  ok(thinSeen, 'the fixture has a handful of upset seasons, not none');
}

// ------------------------------------------------------------------ the view
const view = bracket.bracketView(base);
ok(view.rounds.length === 3, 'three rounds for six teams');
same(view.rounds.map((r) => r.week), [15, 16, 17], 'each round names its week');
// The six likeliest playoff teams, in order of average simulated table place;
// then the rest the same way.
{
  const all = teamIds.map((id) => rowOf(plain, id))
    .map((t) => ({ id: t.teamId, p: t.pPlayoffs, mean: t.tablePlaces.reduce((a, q, i) => a + q * (i + 1), 0) }));
  const inField = new Set(all.slice().sort((a, b) => b.p - a.p || a.mean - b.mean).slice(0, 6).map((x) => x.id));
  const expectSeeds = all.slice().sort((a, b) => (inField.has(b.id) - inField.has(a.id)) || a.mean - b.mean).map((x) => x.id);
  same(view.seeds.map((s) => s.teamId), expectSeeds, 'seed order = the six likeliest playoff teams by average simulated table place, then the rest');
  const drawn = view.seeds.slice(0, 6), left = view.seeds.slice(6);
  ok(drawn.every((s) => left.every((o) => s.pPlayoffs >= o.pPlayoffs)), 'no team left out of the bracket is likelier to make the playoffs than one drawn in it');
}
ok(view.seeds.every((s, i) => s.seed === i + 1), 'seeds are numbered from 1');
// A team that is second or last (never third) against one that is steadily
// second or third: the better AVERAGE place is not the likelier playoff team.
// The bracket draws the likelier one, as the Teams table would lead a reader
// to expect.
{
  const t = (teamId, tablePlaces) => ({ teamId, tablePlaces, pPlayoffs: tablePlaces[0] + tablePlaces[1] });
  const fake = {
    teams: [t('A', [1, 0, 0, 0]), t('B', [0, 0.40, 0.60, 0]), t('C', [0, 0.45, 0, 0.55]), t('D', [0, 0.15, 0.40, 0.45])],
    record: { rounds: 1, field: 2 },
  };
  same(bracket.expectedSeeds(fake).map((s) => s.teamId), ['A', 'C', 'B', 'D'],
    'the field is the likeliest playoff teams, even when another team’s average place is better');
}
const r0 = view.rounds[0].matches;
same(r0.map((m) => [m.a?.seed ?? null, m.b?.seed ?? null]), [[1, null], [4, 5], [2, null], [3, 6]],
  'round one in bracket order: 1 bye, 4v5, 2 bye, 3v6');
ok(r0[0].bye && r0[2].bye && !r0[1].bye && !r0[3].bye, 'the top two seeds have byes');
for (const m of r0) {
  for (const s of [m.a, m.b]) {
    if (!s) continue;
    ok(s.reach === rowOf(plain, s.teamId).pPlayoffs, `seed ${s.seed}: round one “gets here” is Playoffs %`);
  }
}
for (const [ri, round] of view.rounds.entries()) {
  const ids = round.matches.flatMap((m) => [m.a, m.b]).filter(Boolean).map((s) => s.teamId);
  ok(new Set(ids).size === ids.length, `round ${ri + 1}: every team at most once`);
  for (const m of round.matches) {
    if (m.bye) continue;
    const want = winProbability(inputs.playoff.proj.get(round.week).get(m.a.teamId),
      inputs.playoff.proj.get(round.week).get(m.b.teamId), inputs.sigma);
    ok(m.a.win === want && Math.abs(m.a.win + m.b.win - 1) < 1e-12, `round ${ri + 1} game ${m.index}: win chances are that week’s head to head and add to 100%`);
    const fav = m.a.win >= m.b.win ? m.a : m.b;
    ok(m.winner === fav.teamId, `round ${ri + 1} game ${m.index}: with no pick the favourite goes on`);
  }
}
{
  const semis = view.rounds[1].matches;
  ok(semis.length === 2 && semis[0].a.teamId === r0[0].a.teamId && semis[0].b.teamId === r0[1].winner &&
    semis[1].a.teamId === r0[2].a.teamId && semis[1].b.teamId === r0[3].winner, 'the bracket is fixed: 1 meets 4v5’s winner, 2 meets 3v6’s');
  for (const m of semis) for (const s of [m.a, m.b]) {
    const t = rowOf(plain, s.teamId);
    close(s.reach, t.places[0] + t.places[1] + t.places[2] + t.places[3], 1e-12, `team ${s.teamId}: semi-final “gets here” is finishing in the top four`);
  }
  const final = view.rounds[2].matches[0];
  for (const s of [final.a, final.b]) ok(s.reach === rowOf(plain, s.teamId).pFinal, `team ${s.teamId}: final “gets here” is the simulation’s final chance`);
  ok(view.champion.teamId === final.winner && view.champion.reach === rowOf(plain, final.winner).pTitle, 'the champion slot shows Title %');
  ok(view.picks.length === 0 && Object.keys(view.choices).length === 0, 'no picks, no forced results');
}
// Reach chances, league-wide: four reach the semis, two the final, one wins.
{
  const reach = bracket.reachOf(base);
  const sum = (r) => teamIds.reduce((a, id) => a + reach.get(id)[r], 0);
  close(sum(0), 6, 1e-9, 'six reach round one');
  close(sum(1), 4, 1e-9, 'four reach the semi-finals');
  close(sum(2), 2, 1e-9, 'two reach the final');
  close(sum(3), 1, 1e-9, 'one wins it');
}

// ------------------------------------------------------------------ a pick
const game = r0[3];                       // 3 v 6
const dog = game.winner === game.a.teamId ? game.b : game.a;   // the underdog
const favd = game.winner === game.a.teamId ? game.a : game.b;
let choices = bracket.toggleChoice({}, 0, game.index, dog.teamId);
let v1 = bracket.bracketView(base, choices);
same(v1.picks, [{ round: 0, teamId: dog.teamId, win: true }, { round: 0, teamId: favd.teamId, win: false }],
  'tapping a team: they win that round, the other team shown loses it');
const picked = bracket.runBracket(inputs, { runs: RUNS, seed: SEED, picks: v1.picks });
v1 = bracket.bracketView(picked, choices);
ok(v1.rounds[0].matches[3].winner === dog.teamId && v1.rounds[1].matches[1].b.teamId === dog.teamId, 'the picked team is drawn in the next round');
ok(v1.rounds[0].matches[3].a.state && v1.rounds[0].matches[3].b.state, 'both rows of the picked game carry a state');
for (const id of teamIds) {
  const a = rowOf(plain, id), b = rowOf(picked, id);
  ok(a.pPlayoffs === b.pPlayoffs && a.pBye === b.pBye && JSON.stringify(a.tablePlaces) === JSON.stringify(b.tablePlaces) &&
    JSON.stringify(a.seeds) === JSON.stringify(b.seeds) && a.meanWins === b.meanWins,
  `team ${id}: a pick moves nothing in the regular season`);
}
close(teamIds.reduce((a, id) => a + rowOf(picked, id).pTitle, 0), 1, 1e-9, 'with a pick, title chances still add up to 100%');
ok(rowOf(picked, favd.teamId).pTitle === 0 && rowOf(picked, favd.teamId).pFinal === 0, 'the team forced out wins nothing downstream',
  `${rowOf(picked, favd.teamId).pTitle}`);
ok(rowOf(picked, dog.teamId).pTitle > rowOf(plain, dog.teamId).pTitle, 'the team moved on gains title chance');
{
  // The team forced out reaches the semi-final only in seasons where it had a bye.
  const reach = bracket.reachOf(picked).get(favd.teamId);
  close(reach[1], rowOf(plain, favd.teamId).pBye, 1e-12, 'forced out: only a first-round bye still reaches the semi-final');
  // The team moved on reaches the semi-final in every season it made the playoffs.
  close(bracket.reachOf(picked).get(dog.teamId)[1], rowOf(plain, dog.teamId).pPlayoffs, 1e-12, 'moved on: every playoff season reaches the semi-final');
}
// A second tap on the same team clears it; the other team swaps it.
same(bracket.toggleChoice(choices, 0, game.index, dog.teamId), {}, 'tapping the same team again clears the pick');
same(bracket.toggleChoice(choices, 0, game.index, favd.teamId), { [`0:${game.index}`]: favd.teamId }, 'tapping the other team swaps it');
same(bracket.runBracket(inputs, { runs: RUNS, seed: SEED, picks: bracket.bracketView(base, {}).picks }).teams, plain.teams,
  'UNDO: with the picks cleared every figure is back, digit for digit');
// A later-round pick on a team no longer drawn there is dropped.
{
  const semi = view.rounds[1].matches[1];           // 2 v winner(3v6) = the favourite
  let c = bracket.toggleChoice({}, 1, semi.index, favd.teamId);   // the favourite wins the semi
  ok(bracket.bracketView(base, c).picks.length === 2, 'a semi-final pick stands while that team is drawn there');
  c = bracket.toggleChoice(c, 0, game.index, dog.teamId);         // then the underdog knocks them out
  const v = bracket.bracketView(base, c);
  same(Object.keys(v.choices), [`0:${game.index}`], 'a pick on a team no longer drawn in that game is dropped');
  ok(v.picks.length === 2, 'and only the live pick is sent to the simulation');
}
// Picks down one side: the final’s teams follow, and the champion is the pick.
{
  let c = bracket.toggleChoice({}, 0, r0[1].index, r0[1].b.teamId);      // 5 beats 4
  let v = bracket.bracketView(base, c);
  c = bracket.toggleChoice(c, 1, 0, r0[1].b.teamId);                     // 5 beats 1
  v = bracket.bracketView(base, c);
  c = bracket.toggleChoice(c, 2, 0, r0[1].b.teamId);                     // 5 wins the final
  v = bracket.bracketView(base, c);
  const res = bracket.runBracket(inputs, { runs: RUNS, seed: SEED, picks: v.picks });
  v = bracket.bracketView(res, c);
  ok(v.champion.teamId === r0[1].b.teamId, 'three picks carry the 5 seed to the champion slot');
  close(rowOf(res, r0[1].b.teamId).pTitle, bracket.reachOf(res).get(r0[1].b.teamId)[1], 1e-12,
    'moved on in every round they are drawn in: they win it whenever they reach the semi-final');
  close(teamIds.reduce((a, id) => a + rowOf(res, id).pTitle, 0), 1, 1e-9, 'and the title chances still add up to 100%');
}

// ------------------------------------------------ the regular season finished
const done = league(14);
ok(done.games.length === 0, 'a finished regular season has no games left');
const finalTable = teamIds.slice().sort((a, b) =>
  (done.banked.get(b).wins - done.banked.get(a).wins) || (done.banked.get(b).pointsFor - done.banked.get(a).pointsFor));
const real = bracket.runBracket(done, { runs: RUNS, seed: SEED });
const rv = bracket.bracketView(real);
same(rv.seeds.slice(0, 6).map((s) => s.teamId), finalTable.slice(0, 6), 'FINISHED: the seeds are the real final table (wins, then points for)');
ok(rv.seeds.slice(0, 6).every((s) => rowOf(real, s.teamId).pPlayoffs === 1), 'every seeded team is in, for certain');
same(rv.rounds[0].matches.map((m) => [m.a?.teamId ?? null, m.b?.teamId ?? null]),
  [[finalTable[0], null], [finalTable[3], finalTable[4]], [finalTable[1], null], [finalTable[2], finalTable[5]]],
  'the real bracket: 1 and 2 on byes, 4v5 and 3v6');
for (const m of rv.rounds[0].matches) {
  if (m.bye) continue;
  const p = winProbability(done.playoff.proj.get(15).get(m.a.teamId), done.playoff.proj.get(15).get(m.b.teamId), done.sigma);
  ok(m.a.win === p, 'each real game shows its head-to-head win chance');
  // And the simulated seasons agree with it: the share that reached the semi-final.
  close(bracket.reachOf(real).get(m.a.teamId)[1], p, 4 * Math.sqrt(p * (1 - p) / RUNS), 'the simulated share that won it matches that chance');
}
{
  // Forcing a team out: exactly nothing downstream, everyone else still 100%.
  const m = rv.rounds[0].matches[1];
  const c = bracket.toggleChoice({}, 0, m.index, m.b.teamId);
  const v = bracket.bracketView(real, c);
  const res = bracket.runBracket(done, { runs: RUNS, seed: SEED, picks: v.picks });
  const out = bracket.reachOf(res).get(m.a.teamId);
  same(out, [1, 0, 0, 0], 'FORCED OUT with the seeds certain: in the field, and 0 in every later round');
  same(bracket.reachOf(res).get(m.b.teamId).slice(0, 2), [1, 1], 'the team moved on is in the semi-final in every season');
  close(teamIds.reduce((a, id) => a + rowOf(res, id).pTitle, 0), 1, 1e-9, 'the others’ title chances still add up to 100%');
  const g = bracket.seedGuide(res, m.a.teamId);
  ok(g.rows.filter((x) => x.seasons).length === 1 && g.rows.find((x) => x.seasons).title === 0, 'their guide: one certain seed, no title from it');
  ok(bracket.rootGuide(res, m.a.teamId).rows.length === 0, 'no regular-season game left to root in');
}

// ----------------------------------- a playoff round already played is locked
{
  const m45 = rv.rounds[0].matches[1], m36 = rv.rounds[0].matches[3];
  const playoffGames = [
    { week: 15, tier: 'WINNERS_BRACKET', homeId: m45.a.teamId, awayId: m45.b.teamId, homeScore: 101.2, awayScore: 120.4, played: true, winner: 'away' },
    { week: 15, tier: 'WINNERS_BRACKET', homeId: m36.a.teamId, awayId: m36.b.teamId, homeScore: 131, awayScore: 99.5, played: true, winner: 'home' },
    { week: 15, tier: 'LOSERS_CONSOLATION_LADDER', homeId: finalTable[6], awayId: finalTable[7], homeScore: 90, awayScore: 80, played: true, winner: 'home' },
    { week: 16, tier: 'WINNERS_BRACKET', homeId: finalTable[0], awayId: m45.b.teamId, homeScore: 0, awayScore: 0, played: false, winner: null },
  ];
  const locks = bracket.locksFrom(playoffGames, done.playoff.weeks);
  same(locks.results, [
    { round: 0, winnerId: m45.b.teamId, loserId: m45.a.teamId },
    { round: 0, winnerId: m36.a.teamId, loserId: m36.b.teamId },
  ], 'final bracket games become results; consolation and unplayed games do not');
  same(locks.decided, [0], 'round one is decided');
  // Week 15 is over, so its projection is no longer read (capture.rosterPlan).
  const later = { ...done, playoff: { ...done.playoff, proj: new Map([...done.playoff.proj].filter(([w]) => w !== 15)) } };
  ok(simulateSeason({ ...later, runs: 200, seed: SEED }).teams[0].pTitle === null, 'the plain simulation has no bracket once a playoff week is gone');
  const res = bracket.runBracket(later, { runs: RUNS, seed: SEED, locks });
  const v = bracket.bracketView(res, {}, locks);
  ok(v.rounds[0].matches[1].locked && v.rounds[0].matches[1].winner === m45.b.teamId, 'the played game is locked on its real winner');
  ok(v.rounds[0].decided && !v.rounds[1].decided, 'and its round is marked decided');
  same(bracket.reachOf(res).get(m45.a.teamId), [1, 0, 0, 0], 'the real loser is out');
  same(bracket.reachOf(res).get(m36.a.teamId).slice(0, 2), [1, 1], 'the real winner is in the semi-final');
  ok(v.rounds[1].matches[0].b.teamId === m45.b.teamId && v.rounds[1].matches[1].b.teamId === m36.a.teamId, 'the semi-finals are the real ones');
  close(teamIds.reduce((a, id) => a + rowOf(res, id).pTitle, 0), 1, 1e-9, 'title chances add up to 100%');
  const c = bracket.toggleChoice({}, 0, 1, m45.a.teamId);
  same(bracket.bracketView(res, c, locks).choices, {}, 'a locked game cannot be picked the other way');
}

// ------------------------------------------------- the field is the league’s
{
  const four = { ...inputs, playoff: { ...inputs.playoff, teams: 4, weeks: [15, 16] } };
  const res = bracket.runBracket(four, { runs: 4000, seed: SEED });
  const v = bracket.bracketView(res);
  ok(v.rounds.length === 2 && v.rounds[0].matches.length === 2 && v.rounds[0].matches.every((m) => !m.bye), 'four teams: two rounds, no byes');
  same(v.rounds[0].matches.map((m) => [m.a.seed, m.b.seed]), [[1, 4], [2, 3]], 'four teams: 1v4 and 2v3');
  same(bracketSeeds(4), [1, 4, 2, 3], 'which is forecast.js’s own bracket order');
  const g = bracket.seedGuide(res, 1);
  ok(g.rows.length === 5, 'four seeds and missing in the guide');
  ok(bracket.bracketView(simulateSeason({ ...inputs, playoff: null, runs: 100, seed: 1 })) === null, 'no bracket in the simulation, no view');
}

// ------------------------------- ESPN's own seeds and games (a real December)
//
// League 1241838 as ESPN had it on 2026-12-30, week 17 to come. Teams 8 and 10
// both finished 9-5; the league breaks that head to head, so ESPN seeds 8
// first though 10 scored 125 more. The site seeded by points, so its
// semi-finals were pairs that never met, neither result locked, and team 8,
// beaten in its semi-final, was drawn in the final (a new-user test).
{
  const raw = JSON.parse(readFileSync(new URL('./fixtures/playoffs-1241838-2026-wk17.json', import.meta.url), 'utf8'));
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
  };
  globalThis.fetch = async (url) => {
    if (!/leagues\/|leagueHistory/.test(String(url))) throw new Error(`no network: ${url}`);
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => raw, text: async () => JSON.stringify(raw) };
  };
  const capture = await import('../js/capture.js');
  const season = await import('../js/season.js');
  const home = await import('../js/home-playoffs.js');
  (await import('../js/espn.js')).configure({ leagueId: '1241838', season: 2026 });
  const schedule = await season.fetchSchedule({ settle: false });
  const build = (sched) => {
    const data = capture.normalizeSchedule(sched, { isDemo: false });
    // The last week is the only one still to play, so the only one projected.
    const wk17 = new Map([[17, new Map(data.teams.map((t) => [t.id, 120 + (t.id % 4)]))]]);
    const league = capture.simulationInputs({
      data, isRemaining: (g) => capture.gameState(g) !== 'final', proj: wk17, sigma: 24,
    });
    const locks = bracket.locksFrom(data.playoffGames, league.playoff.weeks);
    const sim = bracket.runBracket(league, { runs: 4000, seed: SEED, locks });
    return { data, proj: wk17, league, sim, view: bracket.bracketView(sim, {}, locks) };
  };
  const pairsOf = (r) => r.matches.filter((m) => !m.bye).map((m) => [m.a.teamId, m.b.teamId].sort((a, b) => a - b).join('v')).sort();
  const check = (label, sched) => {
    const { data, proj, league, sim, view } = build(sched);
    same(league.playoff.weeks, [15, 16, 17], `${label}: three rounds, weeks 15 to 17`);
    same(view.rounds.map(pairsOf), [['2v3', '6v7'], ['2v10', '6v8'], ['6v10']], `${label}: every round is ESPN's own games`);
    ok(view.rounds[0].matches.concat(view.rounds[1].matches).every((m) => m.bye || m.locked), `${label}: every game already played is locked on its result`);
    same(view.rounds[1].matches.map((m) => m.winner).sort((a, b) => a - b), [6, 10], `${label}: the teams going on are the ones that won`);
    ok(rowOf(sim, 8).pTitle === 0 && rowOf(sim, 8).pFinal === 0, `${label}: the beaten semi-finalist has no title chance and no final`, `${rowOf(sim, 8).pTitle} ${rowOf(sim, 8).pFinal}`);
    ok(rowOf(sim, 6).pFinal === 1 && rowOf(sim, 10).pFinal === 1, `${label}: the finalists are in the final for certain`);
    close(rowOf(sim, 6).pTitle + rowOf(sim, 10).pTitle, 1, 1e-9, `${label}: one of the two wins the title`);
    same(teamIds.filter((id) => rowOf(sim, id).pBye === 1).sort((a, b) => a - b), [8, 10], `${label}: the byes are ESPN's`);
    // Home's playoff box, off the same run.
    const lead = home.playoffLead({ data, inputs: league, proj, teamId: 6, runs: 4000, seed: SEED });
    ok(lead && lead.agrees === true && lead.me === 'playing' && lead.mine.b.id === 10, `${label}: Home draws the same final and agrees with the bracket`, JSON.stringify(lead && [lead.agrees, lead.me]));
    ok(lead && lead.title === rowOf(sim, 6).pTitle, `${label}: and quotes the same title chance`);
    const beaten = home.playoffLead({ data, inputs: league, proj, teamId: 8, runs: 4000, seed: SEED });
    ok(beaten && !beaten.title, `${label}: Home gives the beaten team no title chance`, JSON.stringify(beaten && [beaten.me, beaten.title]));
    return { view, league };
  };
  const espnOrder = raw.teams.slice().sort((a, b) => a.playoffSeed - b.playoffSeed).map((t) => t.id);
  const live = check('ESPN', schedule);
  same(live.view.seeds.slice(0, 6).map((s) => s.teamId), espnOrder.slice(0, 6), 'the seeds are ESPN’s');
  // A copy synced before the site kept ESPN's seeds: read off the games.
  const older = { ...schedule, teams: schedule.teams.map((t) => { const { seed: gone, ...rest } = t; return rest; }) };
  check('OLDER COPY', older);
  // The cache key moves with them, so a repaint cannot keep the old bracket.
  ok(JSON.stringify(live.league.keyParts) !== JSON.stringify(build({ ...older, playoffGames: [] }).league.keyParts), 'the seeds and games are in the cache key');
  // Not while the season is still being played: ESPN's order today is no seed.
  const wk14 = { ...schedule, playoffGames: [], games: schedule.games.map((g) => (g.week === 14 ? { ...g, played: false, winner: null, homeScore: 0, awayScore: 0 } : g)) };
  delete wk14.byWeek;
  const mid = capture.simulationInputs({
    data: capture.normalizeSchedule(wk14, { isDemo: false }), isRemaining: (g) => capture.gameState(g) !== 'final', proj: null, sigma: 24,
  });
  ok(mid.games.length === 5 && !('seeds' in mid.playoff) && !('real' in mid.playoff), 'a season still being played is seeded by the simulation, as before');
}

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
