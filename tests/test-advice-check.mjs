// "OUR ADVICE" (js/as-of.js, js/advice-check.js, js/advice-page.js): start/sit, checked.
//
//   node test-advice-check.mjs
//
// The league is 1241838, weeks 1-16 of 2026, off ESPN's raw replies:
//   fixtures/proj-accuracy-1241838-2026.json   weeks -> [player no., position, projected, scored, played, slot]
//   fixtures/advice-1241838-2026.json          sizes: weeks -> [team, squad size] in the same order;
//                                              rows: [week, team, set, our rule, perfect, promised], worked out
//                                              by a separate script with a brute-force lineup, not by the site.
//
// AC_LEAK=1 runs the poison test with a reader that looks at the answer (the
// fail-first run: it must fail).
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { moduleUrl } from './repo.mjs';

const real = await import(moduleUrl('js/as-of.js'));
const { checkAdvice, averageOf, leagueOf, followedWeeks, ourLineup } = await import(moduleUrl('js/advice-check.js'));

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log(`FAIL ${msg}`); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const near = (a, b, msg, by = 0.0051) => ok(typeof a === 'number' && Math.abs(a - b) <= by, `${msg}: got ${a}, want ${b}`);

const read = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
const raw = read('proj-accuracy-1241838-2026.json').weeks;
const truth = read('advice-1241838-2026.json');
const SLOTS = [0, 2, 2, 4, 4, 4, 6, 23, 16, 17];
const league = () => new Map(Object.entries(raw).map(([week, list]) => {
  let at = 0;
  return [Number(week), truth.sizes[week].map(([id, size]) => ({
    id,
    players: list.slice(at, at += size).map(([no, position, projected, actual, played, slot]) => ({
      playerId: no, name: `Player ${no}`, position, projected, actual, played, lineupSlotId: slot, started: slot !== 20 && slot !== 21,
    })),
  }))];
}));
const weeks = Object.keys(raw).map(Number);
const run = (weekTeams, ws = weeks, more = {}) => checkAdvice({ weekTeams, weeks: ws, slots: SLOTS, ...more });
const L = league();
const all = run(L);
const mean = (rows, f) => rows.reduce((a, r) => a + f(r), 0) / rows.length;

// ---- the league, team-week by team-week, against the separate recount
eq([all.rows.length, all.left, all.teamLeft], [160, [], []], 'every team-week is read');
for (const [week, team, set, ours, , promised] of truth.rows) {
  const r = all.rows.find((x) => x.week === week && x.teamId === team);
  ok(r && Math.abs(r.set - set) < 0.006 && Math.abs(r.ours - ours) < 0.006 && Math.abs(r.promised - promised) < 0.0002,
    `week ${week} team ${team}: ${r && [r.set, r.ours, r.promised]} against ${[set, ours, promised]}`);
}
near(mean(all.rows, (r) => r.set), 116.30, 'set, weeks 1-16');
near(mean(all.rows, (r) => r.ours), 118.79, 'our rule, weeks 1-16');
{
  const l = leagueOf(all.rows);
  near(l.all.got, 2.49, 'got a week');
  near(l.all.give, 1.87, 'and its range');
  eq([l.all.luck, l.empty.n, l.choice.n], [false, 21, 76], 'more than luck; the two groups');
  near(l.empty.got, 10.85, 'empty chair');
  near(l.choice.got, 2.46, 'real choice');
  eq([l.empty.luck, l.choice.luck], [false, true], 'the empty chair is not luck, the real choice could be');
  const r = leagueOf(run(L, weeks.filter((w) => w <= 14)).rows);
  eq([r.all.n, r.empty.n, r.choice.n], [140, 18, 66], 'the regular season: 14 weeks');
  near(r.all.got, 2.265, 'regular season: got');
  near(r.all.give, 2.124, 'regular season: range');
}

// ---- week 1, team 4, by hand: in 16.9147 + 12.0338 + 10.5017, out 16.3893 + 9.0491 + 8.9742
{
  const r = all.rows.find((x) => x.week === 1 && x.teamId === 4);
  near(r.promised, 5.0376, 'week 1 team 4: promised', 0.0002);
  near(r.got, -8.76, 'week 1 team 4: got');
  eq([r.set.toFixed(2), r.ours.toFixed(2), r.promisedSaid, r.gotSaid, r.group, r.swaps.length], ['145.86', '137.10', 5.04, -8.76, 'choice', 3], 'as printed');
}
for (const r of all.rows) {
  ok(Math.abs(r.swaps.reduce((a, s) => a + s.got, 0) - r.got) < 0.02, `week ${r.week} team ${r.teamId}: the swaps add up to what it got`);
}

// ---- our lineup against every legal lineup, 20 team-weeks
{
  const FITS = { 0: ['QB'], 2: ['RB'], 4: ['WR'], 6: ['TE'], 16: ['DST'], 17: ['K'], 23: ['RB', 'WR', 'TE'] };
  const best = (men) => {
    let at = new Map([[0, 0]]);
    for (const m of men) {
      const next = new Map(at);
      for (const [mask, v] of at) {
        SLOTS.forEach((s, i) => {
          if (mask & (1 << i) || !FITS[s].includes(m.position)) return;
          const k = mask | (1 << i);
          if (!(next.get(k) >= v + (m.proj || 0))) next.set(k, v + (m.proj || 0));
        });
      }
      at = next;
    }
    return Math.max(...at.values());
  };
  for (const week of [2, 9]) {
    for (const t of real.asOf(L, week)) {
      const men = t.men.filter((m) => m.slotId !== 21);
      const ours = ourLineup(t.men, SLOTS);
      near(ours.reduce((a, s) => a + (s.man.proj || 0), 0), best(men), `week ${week} team ${t.id}: nothing legal projects higher`, 1e-6);
      ok(new Set(ours.map((s) => s.man)).size === ours.length && ours.every((s) => FITS[s.slotId].includes(s.man.position)), 'and it is legal');
    }
  }
}

// ---- POISON: after the week everything is 999, and so is every score of the week itself
{
  const leaky = {
    ...real,
    // Mixes in the player's season average, this week and later ones included.
    asOf: (wt, week) => real.asOf(wt, week).map((t) => ({
      ...t,
      men: t.men.map((m) => {
        const got = [...wt.values()].flatMap((ts) => ts.flatMap((x) => x.players)).filter((p) => p.playerId === m.playerId).map((p) => p.actual || 0);
        return { ...m, proj: m.proj === null ? null : (m.proj + got.reduce((a, b) => a + b, 0) / got.length) / 2 };
      }),
    })),
  };
  const using = process.env.AC_LEAK ? leaky : real;
  const adviceAt = (wt, week, reader) => reader.asOf(wt, week).map((t) => [t.id, ourLineup(t.men, SLOTS).map((s) => [s.man.playerId, s.slotId])]);
  const poisoned = (week) => {
    const wt = league();
    for (const [w, teams] of wt) {
      for (const p of teams.flatMap((t) => t.players)) {
        if (w >= week) p.actual = 999;
        if (w > week) p.projected = 999;
      }
    }
    return wt;
  };
  let moved = 0, seen = 0;
  for (const week of weeks) {
    const bad = poisoned(week);
    if (JSON.stringify(adviceAt(L, week, using)) !== JSON.stringify(adviceAt(bad, week, using))) moved++;
    if (JSON.stringify(adviceAt(L, week, leaky)) !== JSON.stringify(adviceAt(bad, week, leaky))) seen++;
  }
  eq(moved, 0, 'the advice does not move, any week');
  ok(seen > 8, `and a reader that leaks is caught (${seen} weeks)`);
  // A week over but not yet decided carries the score as `projected`.
  const over = league();
  for (const p of over.get(3).flatMap((t) => t.players)) { p.pregame = p.projected; p.projected = 999; p.done = true; }
  eq(adviceAt(over, 3, using), adviceAt(L, 3, using), 'nor does it read the score that replaced a projection');
  const man = real.asOf(L, 1)[0].men[0];
  for (const k of real.REFUSED) { let threw = false; try { void man[k]; } catch { threw = true; } ok(threw, `"${k}" is refused by name`); }
}

// ---- small squads: same, empty chair, open slot, IR, what is not held
{
  const m = (playerId, position, slot, projected, actual, more = {}) => ({
    playerId, name: `M${playerId}`, position, projected, actual, played: true, lineupSlotId: slot, started: slot < 20, ...more,
  });
  const one = (players, more) => checkAdvice({ weekTeams: new Map([[1, [{ id: 1, players }]]]), weeks: [1], slots: [0, 2], ...more });
  let r = one([m(1, 'QB', 0, 20, 5), m(2, 'RB', 2, 10, 3), m(3, 'RB', 20, 10, 30)]).rows[0];
  eq([r.changed, r.group, r.got, r.swaps], [false, null, 0, []], 'as good a lineup set: the same, though the bench man scored more');
  r = one([m(1, 'QB', 0, 20, 5), m(2, 'RB', 2, 0, 0), m(3, 'RB', 20, 8, 9)]).rows[0];
  eq([r.group, r.promised, r.got, r.swaps[0].empty], ['empty', 8, 9, true], 'a starter projected 0 is an empty chair');
  r = one([m(1, 'QB', 0, 20, 5), m(3, 'RB', 20, 8, 9)]).rows[0];
  eq([r.group, r.swaps[0].out, r.swaps[0].in], ['empty', null, 'M3'], 'so is an open slot');
  r = one([m(1, 'QB', 0, 20, 5), m(2, 'RB', 2, 9, 1), m(3, 'RB', 21, 30, 40)]).rows[0];
  eq(r.changed, false, 'a player on IR is not started');
  let c = one([m(1, 'QB', 0, 20, null, { played: null }), m(2, 'RB', 2, 9, 1)]);
  eq([c.rows.length, c.teamLeft], [0, [{ week: 1, teamId: 1 }]], 'a starter with no score held: left out and named, not 0');
  c = one([m(1, 'QB', 0, 20, 5, { done: true }), m(2, 'RB', 2, 9, 1)]);
  eq([c.rows.length, c.teamLeft.length], [0, 1], 'nor is a score taken for a projection that is gone');
  c = checkAdvice({ weekTeams: L, weeks: [1, 40], slots: SLOTS });
  eq([c.left, c.rows.length], [[40], 10], 'a week the copy lacks is named');
  eq(averageOf([]), { n: 0, got: null, give: null, luck: true }, 'nothing to average');
}

// ---- the autopilot's weeks
{
  const row = (week, more = {}) => ({ decision: 'lineup', mode: 'real', ok: true, week, at: `2026-12-0${week}`, ...more });
  const f = followedWeeks({ log: [row(3), row(4, { mode: 'practice' }), row(5, { ok: false }), row(6, { decision: 'pickup' })] }, { week: 7, last: { kind: 'set' } });
  eq([...f].sort(), [[3, { recorded: true, at: '2026-12-03' }], [7, { recorded: false, at: null }]], 'a real one is recorded, the older memory only says followed');
  eq(followedWeeks(null, { week: 7, last: { kind: 'best' } }).size, 0, 'already best is not "set"');
}

// ---- the box itself
{
  const html = readFileSync(new URL('../season-review.html', import.meta.url), 'utf8');
  const { document, window } = parseHTML(html);
  Object.assign(globalThis, { document, window });
  const { renderAdvice } = await import(moduleUrl('js/advice-page.js'));
  const $ = (id) => document.getElementById(id);
  const reg = weeks.filter((w) => w <= 14);
  const draw = (id, more = {}) => renderAdvice({
    $, team: { id, name: 'Somebody' }, mine: true, extras: 'ready', why: '', weekTeams: L, weeks: reg, slots: SLOTS, followed: new Map(), onCopy: false, ...more,
  });
  const line = (n) => [...$('advWeeks').querySelectorAll('tbody tr')][n].textContent.replace(/\s+/g, ' ').trim();
  draw(4);
  eq([...$('advTiles').querySelectorAll('.v')].map((x) => x.textContent), ['1,648.5', '1,658.5', '+10.0'], 'team 4: set, ours, and the one less the other');
  ok(/too few weeks to tell/.test($('advTiles').textContent), 'his season gets no verdict');
  eq($('advLeague').textContent, 'League: +2.3 ± 2.1 a week, checked before every kickoff. More than luck.', 'the league line');
  eq(line(0), '1+5.0−8.8', 'week 1: promised, got');
  ok([...$('advWeeks').querySelectorAll('tbody tr')].some((tr) => /same/.test(tr.textContent) && !/[+−]/.test(tr.textContent)), 'a week with our own lineup says same');
  ok(/Empty chair18\+10\.6/.test($('advGroups').textContent) && /Real choice66\+1\.9 ± 3\.\dcould be luck/.test($('advGroups').textContent), `the groups apart: ${$('advGroups').textContent}`);
  // A team whose lineup was the best one every week.
  const best = league();
  for (const teams of best.values()) {
    const t = teams[0];
    const ours = new Map(ourLineup(real.asOf(new Map([[1, [t]]]), 1)[0].men, SLOTS).map((s) => [s.man.playerId, s.slotId]));
    for (const p of t.players) if (p.lineupSlotId !== 21) { p.started = ours.has(p.playerId); p.lineupSlotId = ours.get(p.playerId) ?? 20; }
  }
  draw(best.get(1)[0].id, { weekTeams: best });
  eq([...$('advWeeks').querySelectorAll('tbody td.rv-pos')].map((x) => x.textContent), reg.map(() => 'same'), 'always the best lineup: same, every week');
  eq([...$('advTiles').querySelectorAll('.v')][2].textContent, '0.0', 'and no difference');
  eq($('advKey').textContent, '', 'nor a tap promised where there is nothing to open');
  draw(best.get(1)[0].id, { weekTeams: best, followed: new Map([[2, { recorded: true, at: null }], [3, { recorded: false, at: null }]]) });
  eq([line(1), line(2), line(3)], ['2 recordedfollowed', '3followed', '4same'], 'followed and recorded, not same');
  draw(4, { weeks: [...reg, 40], onCopy: true });
  ok(/Not held: week 40\./.test($('advKey').textContent) && /log stays on the laptop/.test($('advKey').textContent), 'what the copy lacks is said');
  draw(4, { extras: 'failed', why: 'Decisions need a fresh sync from your laptop.', weekTeams: null });
  ok(!$('advLine').hidden && /fresh sync/.test($('advLine').textContent) && $('advTiles').hidden, 'no squads: the reason, and no figures');
}

console.log(`${fail ? '' : 'All '}${pass} ${fail ? `passed, ${fail} failed` : 'assertions passed'}`);
process.exit(fail ? 1 : 0);
