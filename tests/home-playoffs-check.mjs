// Home in the playoff weeks (Tim, 2026-12-15: "the regular season ended so we
// could do some stuff with that"): js/home-playoffs.js and where its box sits.
//
// THE POINT OF THE SUITE: the box makes no figure of its own. Every number it
// shows is worked out here a second time straight from js/bracket.js (the
// Playoffs page's Bracket box) and must be the same number, not a close one.
//
//   node home-playoffs-check.mjs
//
// The league is the sample schedule with the regular season finished, the
// shape `season.fetchSchedule` hands Home; the playoff games are in ESPN's
// shape (`tier`, `played`, `winner`), as js/season.js sends them.

import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { REPO } from './repo.mjs';

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const mod = (f) => import(pathToFileURL(path.join(REPO, f)).href);

const capture = await mod('js/capture.js');
const bracket = await mod('js/bracket.js');
const demoRosters = await mod('js/demo-rosters.js');
const hp = await mod('js/home-playoffs.js');

// ------------------------------------------------------------- the league
const raw = demoRosters.generateDemoSchedule();
const base = capture.normalizeSchedule(raw, { isDemo: true });
const weeks = capture.playoffWeeks(base);
const weekTeams = new Map(weeks.map((w) => [w, demoRosters.generateDemoWeekRosters(w).teams]));
const proj = capture.buildProjection(base, weekTeams, null).proj;
const over = capture.simulationInputs({
  data: base, isRemaining: (g) => g.week >= weeks[0], proj,
  sigma: capture.leagueSpread(base, (g) => g.week < weeks[0], null).sigma,
});
const RUN = { runs: hp.SIM_RUNS, seed: hp.SIM_SEED };
const live = (playoffGames = []) => ({ ...base, isDemo: false, playoffGames });

// The same run count and seed as the Playoffs page, read off its source.
{
  const src = readFileSync(path.join(REPO, 'js/playoffs-page.js'), 'utf8');
  const runs = Number((src.match(/export const SIM_RUNS = (\d+);/) || [])[1]);
  const seed = Number((src.match(/export const SIM_SEED = (\d+);/) || [])[1]);
  ok(runs === hp.SIM_RUNS && seed === hp.SIM_SEED, 'the run count and seed are the Playoffs page’s',
    `${hp.SIM_RUNS}/${hp.SIM_SEED} against ${runs}/${seed}`);
}

ok(over.games.length === 0, 'the regular season is over: no game left to play');
const sim = bracket.runBracket(over, RUN);
const view = bracket.bracketView(sim);
const rounds = view.rounds.length;
const reach = bracket.reachOf(sim);
const first = view.rounds[0];
const games0 = first.matches.filter((m) => !m.bye);
const byes0 = first.matches.filter((m) => m.bye).map((m) => m.winner);
const field = new Set(first.matches.flatMap((m) => [m.a, m.b]).filter(Boolean).map((s) => s.teamId));
const outsider = base.teams.find((t) => !field.has(t.id));
ok(games0.length >= 2 && rounds >= 2, 'the sample bracket has a first round of at least two games', `${games0.length} games, ${rounds} rounds`);

// ------------------------------------------------------ when the box shows
ok(hp.inPlayoffWeeks(base) === false, 'never on the sample league');
ok(hp.inPlayoffWeeks(live()) === !capture.openWeeks(base).length,
  'shown once every regular-season game is final and a playoff week is open');
{
  const openGame = { ...base.games[base.games.length - 1], played: false, homeScore: 0, awayScore: 0 };
  const mid = capture.normalizeSchedule({ ...raw, games: base.games.slice(0, -1).concat(openGame) }, { isDemo: false });
  ok(hp.inPlayoffWeeks(mid) === false, 'not while a regular-season game is still to play');
  const all = weeks.flatMap((w) => [{ week: w, homeId: base.teams[0].id, awayId: base.teams[1].id, homeScore: 100, awayScore: 90, played: true, winner: 'home', tier: 'WINNERS_BRACKET' }]);
  ok(hp.inPlayoffWeeks(live(all)) === false, 'not once every playoff week is decided');
}

// --------------------------------------------- 1. a team playing this week
{
  const m0 = games0[0];
  const me = m0.b.teamId;            // the lower seed, so the box must turn the game round
  const opp = m0.a.teamId;
  const m = hp.playoffLead({ data: live(), inputs: over, proj, teamId: me });
  ok(m && m.round === 0 && m.week === weeks[0] && m.name === hp.roundName(0, rounds), 'PLAYING: the round is the first one', JSON.stringify(m && [m.round, m.week, m.name]));
  ok(m.me === 'playing' && m.mine.a.id === me && m.mine.b.id === opp, 'PLAYING: their own game, their side first');
  // The Bracket box's own two figures for this game (`bracketView`): the
  // higher seed's is `matchChance`, the lower seed's is one minus it.
  const p = m0.b.win;
  ok(m0.a.win === bracket.matchChance(sim, 0, opp, me) && m.mine.a.win === p && m.mine.b.win === m0.a.win,
    'PLAYING: the win chance is the Bracket box’s', `${m.mine.a.win} against ${p}`);
  ok(m.mine.a.proj === proj.get(weeks[0]).get(me) && m.mine.b.proj === proj.get(weeks[0]).get(opp), 'PLAYING: Proj is that week’s projection for each team');
  ok(m.mine.a.seed === m0.b.seed && m.mine.b.seed === m0.a.seed, 'PLAYING: the seeds are the bracket’s');
  const r = reach.get(me);
  ok(m.title === r[r.length - 1] && m.final === r[rounds - 1], 'PLAYING: Title and Final are the bracket’s “Gets here”', `${m.title}/${m.final} against ${r[r.length - 1]}/${r[rounds - 1]}`);
  ok(m.others.length === games0.length - 1 && m.others.every((g) => g.a.id !== me && g.b.id !== me), 'PLAYING: the other games of the round follow');
  ok(m.byes.map((s) => s.id).sort().join() === byes0.slice().sort().join(), 'PLAYING: the byes are the bracket’s');

  // Who to root for: the Bracket box's own pick, made each way, by hand here.
  ok(m.root.length === m.others.length && m.root.length > 0, 'PLAYING: one root line for each other game', String(m.root.length));
  for (const row of m.root) {
    const titleIf = (w, l) => {
      const run = bracket.runBracket(over, { ...RUN, picks: [{ round: 0, teamId: w, win: true }, { round: 0, teamId: l, win: false }] });
      const rr = bracket.reachOf(run).get(me);
      return rr[rr.length - 1];
    };
    const pa = titleIf(row.a.id, row.b.id);
    const pb = titleIf(row.b.id, row.a.id);
    const want = pa >= pb ? row.a.id : row.b.id;
    const points = Math.round(Math.max(pa, pb) * 100) - Math.round(Math.min(pa, pb) * 100);
    const matters = points !== 0 && Math.abs(pa - pb) > bracket.NOISE_Z * bracket.noise(pa, RUN.runs, pb, RUN.runs).se;
    ok(row.rootId === want && row.otherId !== want && row.titleIfRoot === Math.max(pa, pb) && row.titleIfOther === Math.min(pa, pb),
      'ROOT: the side to root for is the one whose win leaves the higher title chance', `${row.rootId} against ${want} (${pa} / ${pb})`);
    ok(row.points === points && row.matters === matters, 'ROOT: the gap and whether it clears the noise are the Playoffs page’s rule', `${row.points}/${row.matters} against ${points}/${matters}`);
  }

  // The markup.
  const h = hp.leadHtml(m, { teamId: me });
  const { document } = parseHTML(`<div id="b">${h.body}</div><p id="n">${h.note}</p>`);
  const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const oppName = base.teams.find((t) => t.id === opp).name;
  ok(h.lede === `You play ${oppName}.`, 'DRAWN: the lede names the opponent', h.lede);
  ok(h.lede.split(/\s+/).length <= 10, 'DRAWN: the lede is ten words or fewer', h.lede);
  const mineRows = [...document.querySelectorAll('.po-mine .game.mine .side')];
  ok(mineRows.length === 2 && mineRows[0].getAttribute('data-team') === String(me) && /\(you\)/.test(text(mineRows[0])), 'DRAWN: their game leads, their side marked');
  ok(text(mineRows[0].querySelector('.tscore')) === `${Math.round(p * 100)}%` && text(mineRows[0].querySelector('.tproj')) === proj.get(weeks[0]).get(me).toFixed(1),
    'DRAWN: the row prints Proj and the win chance', text(mineRows[0]));
  const tiles = [...document.querySelectorAll('#playoffTiles .stat')].map((s) => [text(s.querySelector('.k')), text(s.querySelector('.v'))]);
  const pc = (x) => `${Math.round(x * 100)}%`;
  ok(JSON.stringify(tiles) === JSON.stringify([['Win this week', pc(p)], ['Reach the final', pc(r[rounds - 1])], ['Win the title', pc(r[r.length - 1])]]),
    'DRAWN: three tiles — this week, the final, the title', JSON.stringify(tiles));
  const rootLines = [...document.querySelectorAll('#playoffRoot .gswap')];
  ok(rootLines.length === m.root.length && rootLines.every((el, i) => (m.root[i].matters
    ? el.getAttribute('data-root') === String(m.root[i].rootId) && new RegExp(`title \\+${m.root[i].points}%`).test(text(el))
    : /doesn’t matter/.test(text(el)))), 'DRAWN: each root line says who, and by how much or that it doesn’t matter', rootLines.map(text).join(' | '));
  ok(document.querySelectorAll('a[href="playoffs.html"]').length === 1, 'DRAWN: one link to the full bracket');
  ok(/our model, not ESPN/.test(text(document.getElementById('n'))), 'DRAWN: the note says the figures are our model, not ESPN’s');
}

// ---------------------------------------------------- 2. a team on a bye
if (byes0.length) {
  const me = byes0[0];
  const m = hp.playoffLead({ data: live(), inputs: over, proj, teamId: me });
  const r = reach.get(me);
  ok(m.me === 'bye' && m.mine === null && m.others.length === games0.length, 'BYE: no game of their own; every game of the round is listed');
  ok(m.title === r[r.length - 1] && m.root.length === games0.length, 'BYE: the title chance and a root line for each game');
  const h = hp.leadHtml(m, { teamId: me });
  ok(h.lede === 'You have a bye this week.' && !/Win this week/.test(h.body) && /Win the title/.test(h.body), 'BYE: said in the lede; no “win this week” tile', h.lede);
} else ok(true, 'BYE: the sample field has no byes');

// ------------------------------------- 3. out of the field, and no team picked
{
  const m = hp.playoffLead({ data: live(), inputs: over, proj, teamId: outsider.id });
  ok(m.me === 'out' && m.title === null && m.final === null && m.root.length === 0 && m.others.length === games0.length,
    'OUT: no chance, no root lines; the round’s games are still listed', JSON.stringify([m.me, m.title, m.root.length]));
  ok(/out of the title bracket/.test(hp.leadHtml(m, { teamId: outsider.id }).lede), 'OUT: said in the lede');
  const none = hp.playoffLead({ data: live(), inputs: over, proj, teamId: null });
  ok(none.me === 'none' && none.mine === null && none.title === null && none.root.length === 0 && none.others.length === games0.length,
    'NO TEAM: the round’s games, nothing about “you”');
  ok(/Pick your team/.test(hp.leadHtml(none).lede), 'NO TEAM: the lede asks for one');
}

// ------------------------------------------- 4. ESPN's real games this week
{
  // The same pairs as the simulation seeds, home and away as ESPN lists them.
  const realGames = games0.map((g) => ({
    week: weeks[0], homeId: g.b.teamId, awayId: g.a.teamId, homeScore: 0, awayScore: 0,
    played: false, winner: null, tier: 'WINNERS_BRACKET',
  }));
  const me = games0[0].a.teamId;
  const m = hp.playoffLead({ data: live(realGames), inputs: over, proj, teamId: me });
  const r = reach.get(me);
  ok(m.agrees === true && m.me === 'playing' && m.mine.b.id === games0[0].b.teamId && m.title === r[r.length - 1],
    'REAL: ESPN’s pairs are the seeded ones, so every figure stands');

  // A consolation game for a team outside the field.
  const other = base.teams.find((t) => !field.has(t.id) && t.id !== outsider.id);
  const cons = { week: weeks[0], homeId: other.id, awayId: outsider.id, homeScore: 0, awayScore: 0, played: false, winner: null, tier: 'LOSERS_CONSOLATION_LADDER' };
  const mc = hp.playoffLead({ data: live(realGames.concat(cons)), inputs: over, proj, teamId: outsider.id });
  ok(mc.me === 'out' && mc.mine && mc.mine.a.id === outsider.id && mc.mine.b.id === other.id && mc.title === null && mc.others.length === games0.length,
    'REAL: out of the bracket, their own game that week is still shown first');
  ok(!/Win this week/.test(hp.leadHtml(mc, { teamId: outsider.id }).body), 'REAL: a consolation game gets no playoff tile');

  // ESPN pairs the field differently (a tie-break the simulation does not model).
  const swapped = [
    { ...realGames[0], homeId: games0[0].a.teamId, awayId: games0[1].a.teamId },
    { ...realGames[1], homeId: games0[0].b.teamId, awayId: games0[1].b.teamId },
  ];
  const md = hp.playoffLead({ data: live(swapped), inputs: over, proj, teamId: me });
  ok(md.agrees === false && md.me === 'playing' && md.mine.b.id === games0[1].a.teamId, 'DIFFERENT: the game shown is ESPN’s real one');
  ok(md.mine.a.win === bracket.matchChance(sim, 0, me, games0[1].a.teamId), 'DIFFERENT: its win chance is still the bracket’s function for that pair');
  ok(md.title === null && md.final === null && md.root.length === 0 && md.byes.length === 0, 'DIFFERENT: nothing about the rounds after it');
  ok(/not the one the simulation seeds/.test(hp.leadHtml(md, { teamId: me }).note), 'DIFFERENT: the note says why');
}

// ------------------------------------------------- 5. the round under way
{
  // The first game final, the second still to play.
  const realGames = games0.map((g, i) => ({
    week: weeks[0], homeId: g.a.teamId, awayId: g.b.teamId,
    homeScore: i === 0 ? 121.4 : 0, awayScore: i === 0 ? 98.2 : 0,
    played: i === 0, winner: i === 0 ? 'home' : null, tier: 'WINNERS_BRACKET',
  }));
  const d = live(realGames);
  const locks = bracket.locksFrom(realGames, over.playoff.weeks);
  const simL = bracket.runBracket(over, { ...RUN, locks });
  const won = games0[0].a.teamId;
  const lost = games0[0].b.teamId;
  const m = hp.playoffLead({ data: d, inputs: over, proj, teamId: won });
  const r = bracket.reachOf(simL).get(won);
  ok(m.round === 0 && m.me === 'won' && m.mine.final && m.mine.a.score === 121.4 && m.mine.b.score === 98.2, 'UNDER WAY: a game already final shows its real score');
  ok(m.title === r[r.length - 1], 'UNDER WAY: the title chance is the run that holds the real result', `${m.title} against ${r[r.length - 1]}`);
  ok(m.root.length === games0.length - 1, 'UNDER WAY: the game still to play has its root line');
  const ml = hp.playoffLead({ data: d, inputs: over, proj, teamId: lost });
  ok(ml.me === 'lost' && ml.root.length === 0 && (ml.title === null || ml.title === 0), 'UNDER WAY: the beaten team is told so, with no root lines', JSON.stringify([ml.me, ml.title]));
  const h = hp.leadHtml(m, { teamId: won });
  ok(/^You beat /.test(h.lede) && /121\.4/.test(h.body) && !/Win this week/.test(h.body), 'UNDER WAY: drawn as a result, not a chance', h.lede);

  // Both final: the box moves on to the next round.
  const both = realGames.map((g, i) => ({ ...g, played: true, winner: 'home', homeScore: 120 + i, awayScore: 90 + i }));
  const next = hp.playoffLead({ data: live(both), inputs: over, proj, teamId: won });
  ok(next.round === 1 && next.week === weeks[1] && next.name === hp.roundName(1, rounds) && next.me === 'playing',
    'NEXT ROUND: once the round is decided the next one leads', JSON.stringify([next.round, next.week, next.me]));
}

// ---------------------------------------------------------- 6. the page
{
  const { document } = parseHTML(readFileSync(path.join(REPO, process.env.FF_INDEX || 'index.html'), 'utf8'));
  const $ = (id) => document.getElementById(id);
  const order = [...document.querySelectorAll('section.panel')];
  const at = (el) => order.indexOf(el && el.closest('section.panel'));
  ok($('playoffPanel') && $('playoffPanel').hasAttribute('hidden'), 'PAGE: the playoff box is in the page, hidden until it has something to say');
  ok($('playoffPanel') && at($('playoffPanel')) === 0, 'PAGE: it is the first box', String(at($('playoffPanel'))));
  ok(at($('playoffPanel')) < at($('sincePanel')) && at($('sincePanel')) < at($('matchups')) && at($('pendingMoves')) > at($('playoffPanel')),
    'PAGE: Since you last looked and the moves waiting sit under it');
  const foot = document.querySelector('.page-foot');
  ok(foot && foot.contains($('sourceToggle')) && foot.contains($('sourceStatus')) && foot.contains($('progressBar')),
    'PAGE: Demo / My ESPN league, the status line and the season bar are in the foot row');
  ok(!order.some((s) => /Data source/.test(s.querySelector('h2') ? s.querySelector('h2').textContent : '')), 'PAGE: no Data source box among the panels');
  const bar = document.querySelector('.page-bar');
  ok(bar && bar.contains($('weekSelect')) && order.every((s) => !s.contains($('weekSelect'))), 'PAGE: the week picker is in the pickers row under the title');
  ok($('matchupsNote') && $('matchupsNote').closest('details.explain') === $('matchupsExplain').closest('details.explain'),
    'PAGE: the matchups note sits behind “How this works”');
  for (const id of ['matchups', 'deadlines', 'injuries', 'injuryNote', 'bench', 'benchKey', 'benchScaleKey', 'benchNote', 'recapPanel', 'recapWeek', 'sinceBody', 'modeBadge', 'pageSub', 'connBar']) {
    ok(Boolean($(id)), `PAGE: #${id} is still there`);
  }
  ok(document.querySelector('a[href="debug.html"]') !== null, 'PAGE: the debug link is still there');
}

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
