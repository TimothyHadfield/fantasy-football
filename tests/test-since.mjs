// Since you last looked (js/since.js): the two records, what is compared with
// what, and what is never concluded from something that was not read.
//
//   node test-since.mjs
//
// The league is the size and shape Home holds: ten teams of sixteen, weeks
// 14-17 to come, store-shaped squads.

import {
  ROTATE_MS, keyOf, makeRecord, readPair, writePair, step, rosterMoves, projMoves, oddsMoves,
  changes, byTeam, weekSpan,
} from '../js/since.js';

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ` — ${extra}` : ''}`); }
};
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

const H = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1, 18);
const POS = ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'K', 'DST'];
const man = (id, w = 14) => ({
  playerId: id, name: `Man ${id}`, position: POS[id % POS.length], projected: 8 + (id % 13) + (w % 3),
  actual: null, slot: 'BE', lineupSlotId: 20,
});
const league = (w = 14) => Array.from({ length: 10 }, (_, t) => ({
  id: t + 1, players: Array.from({ length: 16 }, (_, i) => man((t + 1) * 100 + i, w)),
}));
const rec = (o = {}) => {
  const weeks = o.weeks || new Map([14, 15, 16, 17].map((w) => [w, league(w)]));
  return makeRecord({
    at: T0, readAt: o.at ?? T0, teamId: 1, teamCount: 10, teams: league(),
    odds: { playoffs: 0.6, title: 0.1 }, ...o, weeks,
  });
};
/** A league with `edit(teams)` done to it. */
const edited = (edit, w = 14) => { const t = league(w); edit(t); return t; };
const drop = (teams, id) => { for (const t of teams) t.players = t.players.filter((p) => p.playerId !== id); };
const add = (teams, team, id) => teams.find((t) => t.id === team).players.push(man(id));
const short = (m) => m.map((x) => [x.id, x.from, x.to]);

// ---------- the record ----------
{
  const r = rec();
  eq(Object.keys(r.squads).length, 10, 'every team kept');
  eq(Object.keys(r.proj).length, 16, 'projections are your players only');
  eq(Object.keys(r.proj[100]), ['14', '15', '16', '17'], 'for every week handed in');
  ok(JSON.stringify(r).length < 12000, 'a record is small', JSON.stringify(r).length);
  ok(makeRecord({ at: T0, readAt: T0, teamCount: 10, teams: [] }) === null, 'no roster read is no record');
  ok(makeRecord({ at: T0, readAt: T0, teamCount: 10, teams: null }) === null, 'nor is null');
  ok(rec({ teams: edited((t) => { t[4].players = []; }) }).squads[5] === undefined, 'a squad with nobody was not read');
  ok(rec({ odds: { playoffs: 0.5, title: null } }).odds === null, 'half the odds is none');
  ok(Object.keys(rec({ teamId: null }).proj).length === 0, 'no team, no projections');
  const gap = new Map([[14, edited((t) => { t[0].players[0].projected = null; })]]);
  ok(rec({ weeks: gap }).proj[100] === undefined, 'a week with no projection is not a zero');
}

// ---------- the two records ----------
{
  const first = step(null, rec());
  ok(first.then === null, 'first visit: nothing to compare');
  ok(changes(first.then, first.now) === null, 'first visit: no box');

  const r1 = rec({ at: T0 + 1 * H, teams: edited((t) => add(t, 2, 999)) });
  const second = step(first.pair, r1);
  eq(second.then.at, T0, 'an hour later compares with the first visit');
  eq(second.pair.base.at, T0, 'and keeps it');
  eq(second.pair.latest.at, T0 + H, 'latest is this visit');

  // A reload never wipes the box: thirty in a row, all the same news.
  let pair = second.pair;
  let last = null;
  for (let i = 1; i <= 30; i++) { last = step(pair, rec({ at: T0 + H + i * 60000, teams: edited((t) => add(t, 2, 999)) })); pair = last.pair; }
  eq(short(rosterMoves(last.then, last.now)), [[999, null, '2']], 'thirty reloads later the add is still news');

  eq(step(first.pair, rec({ at: T0 + ROTATE_MS - 1 })).pair.base.at, T0, 'a minute short of six hours does not rotate');
  const six = step(second.pair, rec({ at: T0 + H + ROTATE_MS }));
  eq(six.pair.base.at, T0 + H, 'six hours after the last visit, that visit is the base');
  eq(six.then.at, T0 + H, 'and what is compared with');
  eq(short(rosterMoves(six.then, rec({ teams: edited((t) => add(t, 2, 999)) }))), [], 'what was already seen is not news again');

  // An older reading (the synced copy) undoes nothing.
  const old = step(second.pair, rec({ at: T0 + 2 * H, readAt: T0 - 5 * H }));
  eq(old.pair, second.pair, 'an older reading is not kept');
  eq(short(rosterMoves(old.then, old.now)), [[999, null, '2']], 'nor shown as a drop');
  const tick = step(second.pair, rec({ at: T0 - 9 * H, readAt: T0 + 9 * H }));
  eq(tick.pair.base.at, T0, 'a clock put back does not rotate');

  // One team unread on this visit keeps its men for the next.
  const part = step(first.pair, rec({ at: T0 + H, teams: edited((t) => { t[4].players = []; }) }));
  eq(part.pair.latest.squads[5].length, 16, 'an unread team keeps the men it was last seen with');
  ok(part.pair.latest.men[500]?.[0] === 'Man 500', 'and their names');
  const bare = step(first.pair, rec({ at: T0 + H, odds: null, weeks: new Map() }));
  ok(bare.pair.latest.odds?.playoffs === 0.6, 'odds not held on a reload are not lost');
  eq(Object.keys(bare.pair.latest.proj[100]).length, 4, 'nor are the weeks');
  const later = step(first.pair, rec({ at: T0 + 7 * H, odds: null, weeks: new Map() }));
  ok(later.pair.latest.odds === null, 'but old odds are never carried into another sitting');
  eq(Object.keys(later.pair.latest.proj).length, 0, 'nor old projections');
}

// ---------- who changed hands ----------
{
  const a = rec();
  const now = (edit) => rec({ at: T0 + 8 * H, teams: edited(edit) });
  eq(short(rosterMoves(a, rec())), [], 'the same rosters: nothing');
  eq(short(rosterMoves(a, now((t) => add(t, 3, 999)))), [[999, null, '3']], 'wire to team is added');
  eq(short(rosterMoves(a, now((t) => drop(t, 205)))), [[205, '2', null]], 'team to wire is dropped');
  eq(short(rosterMoves(a, now((t) => { drop(t, 205); add(t, 7, 205); }))), [[205, '2', '7']], 'team to team is one move, no add or drop');
  eq(rosterMoves(a, now((t) => drop(t, 205)))[0].name, 'Man 205', 'a dropped man keeps his name');
  eq(short(rosterMoves(a, now((t) => { t[1].players.reverse(); t[1].players[0].lineupSlotId = 21; }))), [], 'order and lineup slots are no move');

  // An unread roster is unknown, never a drop or an add.
  eq(short(rosterMoves(a, now((t) => { t[4].players = []; }))), [], 'an unread team dropped nobody');
  eq(short(rosterMoves(a, now((t) => { t.splice(4, 1); }))), [], 'nor did a team missing altogether');
  const gap = rec({ teams: edited((t) => { t[4].players = []; }) });
  eq(short(rosterMoves(gap, rec())), [], 'a team unread last time added nobody');
  eq(short(rosterMoves(gap, now((t) => { drop(t, 205); add(t, 7, 205); }))), [[205, '2', '7']], 'team to team is known either way');
  eq(short(rosterMoves(a, now((t) => { t[4].players = []; drop(t, 205); }))), [], 'with a team unread, a man gone may be on it');
  eq(short(rosterMoves(gap, now((t) => add(t, 3, 999)))), [], 'and a man new may have come from it');

  eq(byTeam([{ id: 1, from: null, to: '2' }, { id: 2, from: null, to: '1' }], 1).map((r) => r.team), ['1', '2'],
    'your team leads even when another moved first');
  const rows = byTeam(rosterMoves(a, now((t) => { add(t, 3, 999); drop(t, 301); drop(t, 105); add(t, 1, 998); drop(t, 700); add(t, 8, 700); })), 1);
  eq(rows[0].team, '1', 'your team leads');
  eq([rows[0].added.map((m) => m.id), rows[0].dropped.map((m) => m.id)], [[998], [105]], 'with its add and drop together');
  eq(rows.find((r) => r.team === '8').moved.map((m) => m.id), [700], 'a move is under the team that has him');
  ok(!rows.find((r) => r.team === '7'), 'and only there');
}

// ---------- projections ----------
{
  const put = (id, vals) => new Map(Object.entries(vals).map(([w, v]) => [Number(w), edited((t) => {
    const p = t[0].players.find((q) => q.playerId === id);
    if (p) p.projected = v;
  }, Number(w))]));
  const four = { 14: 10, 15: 10, 16: 10, 17: 10 };
  const a = rec({ weeks: put(100, four) });
  eq(projMoves(a, rec({ weeks: put(100, four) })), [], 'the same projections: nothing');
  const up = projMoves(a, rec({ weeks: put(100, { ...four, 16: 14.5 }) }));
  eq([up[0].id, up[0].from, up[0].to, up[0].diff, up[0].weeks], [100, 40, 44.5, 4.5, [14, 15, 16, 17]], 'from, to, and the difference of the two');

  // Week 14 is being played: it is in the old record and not in the new.
  eq(projMoves(a, rec({ weeks: put(100, { 15: 10, 16: 10, 17: 10 }) })), [], 'a week being played is never a drop');
  eq(projMoves(rec({ weeks: put(100, { 14: 10, 15: 10 }) }), rec({ weeks: put(100, four) })), [], 'a week not held last time is never a rise');
  const both = projMoves(a, rec({ weeks: put(100, { 15: 10, 16: 8, 17: 10, 18: 30 }) }));
  eq([both[0].diff, both[0].weeks], [-2, [15, 16, 17]], 'only weeks in both');

  // Printed ends subtract to the printed difference.
  const r = projMoves(rec({ weeks: put(100, { 14: 10.04, 15: 10 }) }), rec({ weeks: put(100, { 14: 10.06, 15: 10 }) }))[0];
  eq([r.from, r.to, r.diff], [20, 20.1, 0.1], 'rounded first, then subtracted');

  // A 0 counts as his position's base, at both ends.
  const out = rec({ weeks: put(100, { ...four, 16: 0 }) });
  eq(projMoves(a, out)[0].diff, -10, 'with no base known a 0 is 0');
  eq(projMoves(a, out, { fill: () => 7 })[0].diff, -3, 'with one, it is the base');
  eq(projMoves(out, out, { fill: () => 7 }), [], 'a bye at both ends is nothing');

  // The three biggest, either way.
  const many = new Map([[15, edited((t) => t[0].players.forEach((p, i) => { p.projected += [0, 1, -5, 2, 4, -3][i] || 0; }), 15)]]);
  eq(projMoves(rec(), rec({ weeks: many })).map((m) => m.diff), [-5, 4, -3], 'the three biggest, up or down');

  // A man picked up since was not yours then.
  const got = rec({ teams: edited((t) => add(t, 1, 999)), weeks: new Map([[15, edited((t) => add(t, 1, 999), 15)]]) });
  ok(!projMoves(rec(), got).some((m) => m.id === 999), 'a man picked up since has no move');
}

// ---------- odds ----------
{
  const o = (playoffs, title) => rec({ odds: { playoffs, title } });
  eq(oddsMoves(o(0.6, 0.1), o(0.604, 0.1)), null, 'the same printed percent is no change');
  eq(oddsMoves(o(0.6, 0.1), o(0.71, 0.1)).map((r) => [r.k, r.from, r.to]), [['playoffs', 0.6, 0.71], ['title', 0.1, 0.1]], 'then and now, both');
  eq(oddsMoves(rec({ odds: null }), o(0.5, 0.1)), null, 'unknown then: none');
  eq(oddsMoves(o(0.5, 0.1), rec({ odds: null })), null, 'unknown now: none');
  ok(oddsMoves(o(0.002, 0), o(0, 0)) !== null, '<1% to 0% is a change');
}

// ---------- the whole box ----------
{
  const c = changes(rec(), rec({ at: T0 + 8 * H }));
  ok(c.nothing && c.complete && c.since === T0, 'nothing changed is said');
  ok(!changes(rec(), rec({ odds: { playoffs: 0.9, title: 0.1 } })).nothing, 'odds alone is something');
  ok(changes(rec(), rec({ teams: edited((t) => { t[4].players = []; }) })).complete === false, 'and is not claimed of a league half read');
  eq([weekSpan([14, 15, 16]), weekSpan([14, 16]), weekSpan([17])], ['14–16', '14, 16', '17'], 'the weeks compared');
}

// ---------- storage ----------
{
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
  const who = { leagueId: '1241838', season: 2026, teamId: 1 };
  const s = mem();
  ok(readPair(s, keyOf(who)) === null, 'nothing kept yet');
  const pair = { base: rec(), latest: rec({ at: T0 + H }) };
  ok(writePair(s, keyOf(who), pair), 'kept');
  eq(readPair(s, keyOf(who)), pair, 'and read back whole');
  for (const other of [{ leagueId: '5' }, { season: 2025 }, { teamId: 2 }, { teamId: null }]) {
    ok(readPair(s, keyOf({ ...who, ...other })) === null, `${JSON.stringify(other)} starts over`);
  }
  for (const bad of ['', '{', 'null', '[]', '7', '{"base":{},"latest":{}}',
    JSON.stringify({ ...pair, latest: { ...pair.latest, squads: { 1: 'x' } } }),
    JSON.stringify({ ...pair, base: { ...pair.base, at: 'x' } }),
    JSON.stringify({ ...pair, base: { ...pair.base, odds: { playoffs: 'x' } } }),
    JSON.stringify({ ...pair, base: { ...pair.base, men: { 1: null } } }),
    JSON.stringify({ ...pair, base: { ...pair.base, proj: { 1: null } } })]) {
    const b = mem();
    b.setItem('k', bad);
    ok(readPair(b, 'k') === null, `corrupt is absent: ${bad.slice(0, 30)}`);
  }
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };
  ok(readPair(blocked, 'k') === null && writePair(blocked, 'k', pair) === false, 'blocked storage never throws');
  ok(readPair(null, 'k') === null && writePair(undefined, 'k', pair) === false, 'nor does none at all');
}

if (fail) { console.log(`\n${pass} passed, ${fail} failed`); process.exit(1); }
console.log(`\nAll ${pass} assertions passed`);
