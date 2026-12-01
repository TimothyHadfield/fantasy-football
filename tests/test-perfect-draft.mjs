// Checks the Draft page's PERFECT DRAFT in js/draft-review.js (Tim, 2026-11-29:
// "improve our algorithm with the perfect draft to optimize for the absolute max
// value we could get, assuming reasonable decisions from the other users … make
// a couple different settings on how to measure "perfect" … max value … maximum
// lowest weekly score … highest avg scoring"). docs/perfect-draft-plan.md.
//
//   node test-perfect-draft.mjs
//
// THE PROOF IS BRUTE FORCE. `everyRedraft` below plays out EVERY legal re-draft
// pick by pick, straight from the rule (the selected team takes any man still
// on the board; every other team takes the earliest man left in the real
// order). It knows nothing of how js/draft-review.js finds its answer. Small
// made-up drafts of several sizes, many seeds, every team.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { HERE, moduleUrl } from './repo.mjs';

const R = await import(moduleUrl('js/draft-review.js'));
const { slotsFromCounts } = await import(moduleUrl('js/forecast.js'));
const { SLOT_ELIGIBILITY } = await import(moduleUrl('js/espn.js'));
const V = await import(moduleUrl('js/value.js'));
const { BASE } = await import('./draft-stub-value.mjs');
const { demoPlayerPool } = await import(moduleUrl('js/draft-demo.js'));

let pass = 0;
let fail = 0;
const ok = (cond, name, detail = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${name}${detail ? ` — ${String(detail).slice(0, 400)}` : ''}`); }
};
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
const near = (a, b, name, tol = 1e-9) => ok(typeof a === 'number' && Math.abs(a - b) <= tol, name, `got ${a}, want ${b}`);
/** A block that needs code the old module does not have fails once, by name, instead of stopping the suite. */
const block = (name, fn) => {
  try { fn(); } catch (e) { ok(false, `${name}: ran`, e && e.message); }
};

// ------------------------------------------------------------- the brute force

/** Every legal re-draft's board (player ids, in pick order). */
function everyRedraft(picks, teamId) {
  const slots = picks.slice().sort((a, b) => a.overall - b.overall);
  const out = [];
  const board = [];
  const go = (i, left) => {
    if (i === slots.length) { out.push(board.slice()); return; }
    if (String(slots[i].teamId) === String(teamId)) {
      for (let k = 0; k < left.length; k++) {
        board.push(left[k]);
        go(i + 1, left.filter((_, x) => x !== k));
        board.pop();
      }
    } else {
      board.push(left[0]);
      go(i + 1, left.slice(1));
      board.pop();
    }
  };
  go(0, slots.map((p) => p.playerId));
  return out;
}
const slotIdx = (picks, teamId) => picks.map((p, i) => (String(p.teamId) === String(teamId) ? i : -1)).filter((i) => i >= 0);
/** The men a team holds on a board. */
const heldOn = (picks, teamId, board) => slotIdx(picks, teamId).map((i) => board[i]);
const setKey = (ids) => ids.slice().sort((a, b) => a - b).join(',');
/** Every roster a team can legally finish with: Map<key, ids>. */
function everyRoster(picks, teamId) {
  const out = new Map();
  for (const b of everyRedraft(picks, teamId)) {
    const ids = heldOn(picks, teamId, b);
    out.set(setKey(ids), ids.slice().sort((a, b2) => a - b2));
  }
  return out;
}
const menOf = (order) => order.map((p) => p.playerId);
const teamMen = (order, teamId) => order.filter((p) => String(p.teamId) === String(teamId)).map((p) => p.playerId);

/** THE OLD RULE (before 2026-11-29), kept here to be beaten: pick by pick, the best man from this pick to the next one. */
function oldRule(picks, worthOf, teamId) {
  const slots = picks.slice().sort((a, b) => a.overall - b.overall);
  const worth = (id) => (typeof worthOf(id) === 'number' ? worthOf(id) : -Infinity);
  const men = slots.map((p) => p.playerId);
  for (let i = 0; i < slots.length; i++) {
    if (String(slots[i].teamId) !== String(teamId)) continue;
    let end = slots.length - 1;
    for (let j = i + 1; j < slots.length; j++) if (slots[j].teamId === slots[i].teamId) { end = j; break; }
    let best = i;
    for (let k = i + 1; k <= end; k++) if (worth(men[k]) > worth(men[best])) best = k;
    if (best > i) men.splice(i, 0, men.splice(best, 1)[0]);
  }
  return slots.filter((p) => String(p.teamId) === String(teamId)).map((p) => men[slots.indexOf(p)]);
}

const rng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
/** A snake of `teams` × `rounds`; pick n is man 100 + n. */
function snake(teams, rounds) {
  const picks = [];
  for (let o = 1; o <= teams * rounds; o++) {
    const r = Math.ceil(o / teams);
    const k = o - (r - 1) * teams;
    picks.push({ overall: o, round: r, roundPick: k, teamId: r % 2 ? k : teams + 1 - k, playerId: 100 + o, bid: null, keeper: false });
  }
  return picks;
}
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// ------------------------------------------------- the plan's tiny draft, by hand
// docs/perfect-draft-plan.md §4. Three teams, a snake, three rounds: team 1
// picks 1, 6 and 7. One QB and one RB start. Week 1 is played, week 2 to come.
//                 pos   value  wk1 proj  wk1 scored  wk2 proj
const TINY = {
  1: ['QB', 4, 18, 20, 14],
  2: ['RB', 9, 16, 22, 15],
  3: ['QB', 2, 15, 14, 15],
  4: ['RB', 1, 8, 9, 8],
  5: ['QB', 3, 14, 10, 16],
  6: ['RB', 10, 17, 25, 4],
  7: ['QB', 2, 12, 13, 12],
  8: ['RB', 8, 12, 12, 19],
  9: ['QB', 6, 16, 9, 24],
};
const tinyPicks = [1, 2, 3, 3, 2, 1, 1, 2, 3].map((teamId, i) => ({
  overall: i + 1, round: Math.floor(i / 3) + 1, roundPick: (i % 3) + 1, teamId, playerId: i + 1, bid: null, keeper: false,
}));
const tinyValue = (id) => TINY[id][1];
const tinyMan = (id) => (TINY[id] ? {
  position: TINY[id][0],
  byWeek: {
    1: { proj: TINY[id][2], act: TINY[id][3], counts: TINY[id][3], done: true },
    2: { proj: TINY[id][4], act: null, counts: TINY[id][4], done: false },
  },
} : null);
const TINY_SLOTS = [0, 2];
const TINY_WEEKS = [1, 2];

{
  // (The old rule, for the record: m6 at pick 1 — and m2 is gone by pick 6.)
  eq([oldRule(tinyPicks, tinyValue, 1), sum(oldRule(tinyPicks, tinyValue, 1).map(tinyValue))], [[6, 5, 8], 21],
    'tiny: (the old pick-by-pick rule took m6, m5, m8 = 21)');
  eq(everyRoster(tinyPicks, 1).size, 34, 'tiny: 34 rosters are legal for team 1 (played out pick by pick)');

  // MOST VALUE: m2 (the one man it may take from picks 1-5), m6, m8 = 27.
  const best = R.perfectOrder(tinyPicks, tinyValue, 1);
  eq(teamMen(best, 1).slice().sort((a, b) => a - b), [2, 6, 8], 'tiny, most value: m2, m6 and m8');
  eq(sum(teamMen(best, 1).map(tinyValue)), 27, 'tiny, most value: 9 + 10 + 8 = 27, where the old rule made 21');
  eq(menOf(best), [2, 1, 3, 4, 5, 6, 8, 7, 9], 'tiny, most value: m2 to pick 1 (m1 slides to 2), m6 stays at 6, m8 to 7 (m7 slides to 8)');
  eq(best.map((p) => p.teamId), tinyPicks.map((p) => p.teamId), 'tiny: every slot keeps its team');
  eq([best[0].from, best[1].from, best[6].from, best[7].from], [2, 1, 8, 7], 'tiny: each man says where he was really taken');
}
block('tiny: the rule', () => {
  // At most one man from picks 1-5, at most two from picks 1-6.
  eq(R.perfectLegal(tinyPicks, 1, [2, 6, 8]), true, 'tiny, the rule: m2 m6 m8 is legal');
  eq(R.perfectLegal(tinyPicks, 1, [1, 2, 9]), false, 'tiny, the rule: two men from picks 1-5 is not');
  eq(R.perfectLegal(tinyPicks, 1, [2, 5, 6]), false, 'tiny, the rule: nor is m2 m5 m6');
  eq(R.perfectLegal(tinyPicks, 1, [7, 8, 9]), true, 'tiny, the rule: three late men are');
  eq(R.perfectLegal(tinyPicks, 1, [8, 9]), false, 'tiny, the rule: a roster short a man is not a draft');
  eq(R.perfectLegal(tinyPicks, 1, [8, 9, 99]), false, 'tiny, the rule: nor one with a man nobody drafted');
});
block('tiny: the weeks', () => {
  // THE REAL DRAFT m1 m6 m7. Week 1: QB m1 (18 beats m7's 12) scored 20, RB m6 25 = 45.
  // Week 2: m1 14 + m6 4 = 18.
  const real = R.rosterWeeks([1, 6, 7], tinyMan, TINY_WEEKS, TINY_SLOTS);
  eq(real.map((w) => [w.week, w.pts]), [[1, 45], [2, 18]], 'tiny, real draft: week 1 = 20 + 25 = 45, week 2 = 14 + 4 = 18');
  eq(real.map((w) => w.starters.slice().sort((a, b) => a - b)), [[1, 6], [1, 6]], 'tiny, real draft: m1 and m6 start both weeks (m7 is projected less)');
  const f = R.rosterFigures(real);
  eq([f.low, f.avg, f.total, f.weeks], [18, 31.5, 63, 2], 'tiny, real draft: lowest week 18, average 31.5');
  // Most value has no quarterback: one man a week.
  eq(R.rosterWeeks([2, 6, 8], tinyMan, TINY_WEEKS, TINY_SLOTS).map((w) => w.pts), [25, 19], 'tiny, most value: no QB — m6 25, then m8 19');
  // The lineup is picked on the PROJECTION and scored on what was scored: m9 (16) over m5 (14) in week 1 scores 9.
  eq(R.rosterWeeks([5, 6, 9], tinyMan, TINY_WEEKS, TINY_SLOTS).map((w) => w.pts), [34, 28], 'tiny: the projection picks the lineup, the score counts: 9 + 25, then 24 + 4');
  eq(R.rosterFigures([]), { low: null, avg: null, total: 0, weeks: 0 }, 'tiny: no weeks, no figures');
  eq(R.countedWeeks([1, 2, 3], tinyMan, [1, 6, 7]), [1, 2], 'tiny: a week nobody has a projection for is not counted');
});
block('the room: the weeks already played', () => {
  // Tim, 2026-11-30: "show what you would have scored each week if you played
  // the player with the highest proj for all the weeks that have already finished."
  // One QB and one RB start. Three weeks are over, week 4 is not.
  //                      wk1 proj/scored  wk2 proj/scored  wk3 proj/scored  wk4 proj
  const ROOM = {
    10: ['QB', [18, 22], [null, 30], [20, 6], [19, null]], // week 2: no projection (his bye), though a score is on file
    11: ['RB', [15, 5], [8, 9], [14, 14], [13, null]],
    12: ['RB', [10, 20], [12, 11], [9, 25], [11, null]],
    13: ['WR', [14, 40], [14, 40], [14, 40], [14, null]], // no slot for a receiver
  };
  const roomMan = (id) => (ROOM[id] ? {
    position: ROOM[id][0],
    byWeek: Object.fromEntries(ROOM[id].slice(1).map(([proj, act], i) => [i + 1, { proj, act, counts: act ?? proj, done: act !== null }])),
  } : null);
  const DONE = [1, 2, 3];
  eq(typeof R.playedWeeks, 'function', 'the room: js/draft-review.js has `playedWeeks`');
  const all = R.playedWeeks([10, 11, 12, 13], roomMan, DONE, TINY_SLOTS);
  // Week 1: RB 11 was projected 15 against 12's 10 and starts, though 12 scored 20 on the bench: 22 + 5 = 27.
  // Week 2: the QB has no projection and sits out (his 30 is never looked at); RB 12 (12 v 8) scored 11.
  // Week 3: QB 6 + RB 11 (14 v 9) 14 = 20, though 12 scored 25.
  eq(all.rows.map((r) => [r.week, r.pts]), [[1, 27], [2, 11], [3, 20]], 'the room: weeks 27, 11, 20 — the projection picks, the score counts');
  eq(all.rows.map((r) => r.starters.slice().sort((a, b) => a - b)), [[10, 11], [12], [10, 11]], 'the room: the bench man who outscored the starter stays on the bench');
  near(all.avg, 58 / 3, 'the room: the average is the plain average of those weeks, 58 / 3');
  eq(all.rows.length, 3, 'the room: a week not finished is not shown');
  // The same lineups goals 2 and 3 are measured on.
  eq(all.rows.map((r) => r.pts), R.rosterWeeks([10, 11, 12, 13], roomMan, DONE, TINY_SLOTS).map((r) => r.pts), 'the room: the same weekly lineups as the goals (`rosterWeeks`)');
  near(all.avg, R.rosterFigures(R.rosterWeeks([10, 11, 12, 13], roomMan, DONE, TINY_SLOTS)).avg, 'the room: the same average (`rosterFigures`)');
  // It climbs as the team fills: an empty slot scores nothing.
  eq(R.playedWeeks([], roomMan, DONE, TINY_SLOTS).rows.map((r) => r.pts), [0, 0, 0], 'the room: no picks yet, every week 0');
  eq(R.playedWeeks([], roomMan, DONE, TINY_SLOTS).avg, 0, 'the room: no picks yet, average 0');
  eq(R.playedWeeks([12], roomMan, DONE, TINY_SLOTS).rows.map((r) => r.pts), [20, 11, 25], 'the room: one RB — his own weeks');
  eq(R.playedWeeks([12, 10], roomMan, DONE, TINY_SLOTS).rows.map((r) => r.pts), [42, 11, 31], 'the room: then the QB — 20 + 22, 11, 25 + 6');
  eq(R.playedWeeks([13], roomMan, DONE, TINY_SLOTS).rows.map((r) => r.pts), [0, 0, 0], 'the room: a man no slot takes scores nothing');
  // A man with no weekly numbers at all is left out, and named.
  eq(R.playedWeeks([12, 99], roomMan, DONE, TINY_SLOTS).rows.map((r) => r.pts), [20, 11, 25], 'the room: a man with no numbers changes nothing');
  eq(R.playedWeeks([12, 99, 10], roomMan, DONE, TINY_SLOTS).without, [99], 'the room: … and is named as having none');
  eq(all.without, [], 'the room: nobody is named when everyone has numbers');
  eq(R.playedWeeks([10, 11], roomMan, [], TINY_SLOTS), { rows: [], avg: null, without: [] }, 'the room: no week finished, nothing to show');
});
block('the room: whose picks are mine in a followed draft', () => {
  // The coordinator, 2026-11-30: in follow mode the room marked no pick as
  // yours, so "Your roster" and "Your weeks so far" stayed empty.
  eq(typeof R.followedTeam, 'function', 'follow: js/draft-review.js has `followedTeam`');
  // A snake of three teams: team 7 picks first, team 4 second, team 9 third, and back.
  const picks = [7, 4, 9, 9, 4, 7].map((teamId, i) => ({ overall: i + 1, round: Math.floor(i / 3) + 1, roundPick: (i % 3) + 1, teamId, playerId: 100 + i, bid: null, keeper: false }));
  const snake = { type: 'snake', done: false, order: [7, 4, 9], picks };
  const auction = { type: 'auction', done: false, order: [7, 4, 9], picks: picks.map((p) => ({ ...p, bid: 5 })) };
  const mine = { leagueId: '55', season: 2026, teamId: 4 };
  // THE SITE'S OWN TEAM for the league (the connection's) comes first, whatever the slot says.
  eq(R.followedTeam({ draft: snake, leagueId: '55', slot: 1, connection: mine }), 4, 'follow: the connected league — the team the site already has as mine');
  eq(R.followedTeam({ draft: auction, leagueId: 55, slot: 1, connection: mine }), 4, 'follow: an auction too, and a league id given as a number');
  eq(R.followedTeam({ draft: { type: 'snake', done: false, order: [], picks: [] }, leagueId: '55', slot: 1, connection: mine }), 4, 'follow: known before the first pick');
  eq(R.followedTeam({ draft: snake, leagueId: '55', slot: 3, connection: { ...mine, teamId: '4' } }), 4, 'follow: a team id kept as text is the same team');
  // ANOTHER LEAGUE, or no team chosen: the room's own "your slot" — the team picking there in a snake's first round.
  eq(R.followedTeam({ draft: snake, leagueId: '66', slot: 3, connection: mine }), 9, 'follow: another league than the connected one — the team in my slot (3rd: team 9)');
  eq(R.followedTeam({ draft: snake, leagueId: '55', slot: 1, connection: { leagueId: '55', season: 2026, teamId: null } }), 7, 'follow: connected with no team chosen — my slot (1st: team 7)');
  eq(R.followedTeam({ draft: snake, leagueId: '55', slot: 2, connection: null }), 4, 'follow: nothing connected — my slot (2nd: team 4)');
  eq(R.followedTeam({ draft: { ...snake, picks: picks.slice(0, 2) }, leagueId: '66', slot: 3, connection: mine }), null, 'follow: my slot has not picked yet — nobody yet');
  // An auction has no slots: without the site's own team nobody is mine (the room as it was).
  eq(R.followedTeam({ draft: auction, leagueId: '66', slot: 3, connection: mine }), null, 'follow: an auction of another league — nobody');
  eq(R.followedTeam({ draft: null, leagueId: '66', slot: 3, connection: null }), null, 'follow: no draft read — nobody');
});
block('the room: my slot in a followed draft', () => {
  // The manager, 2026-11-30: the turn line follows the same team as the roster.
  // In a snake of the connected league my slot is my team's place in ESPN's
  // own order, not the number typed in Setup.
  eq(typeof R.followedSlot, 'function', 'slot: js/draft-review.js has `followedSlot`');
  // ESPN's payload: three teams, 7 first, 4 second, 9 third, and back.
  const rawOf = (type, pickOrder, teams) => ({
    settings: { draftSettings: { type, ...(pickOrder ? { pickOrder } : {}) } },
    draftDetail: { drafted: false, picks: teams.map((teamId, i) => ({ overallPickNumber: i + 1, roundId: Math.floor(i / 3) + 1, roundPickNumber: (i % 3) + 1, teamId, playerId: 100 + i, bidAmount: type === 'AUCTION' ? 5 : 0 })) },
  });
  const made = [7, 4, 9, 9, 4, 7];
  const mine = { leagueId: '55', season: 2026, teamId: 4 };
  const typed = (slot) => ({ slot, own: false });
  // THE CONNECTED LEAGUE'S SNAKE: my team's place in ESPN's order, whatever was typed.
  eq(R.followedSlot({ raw: rawOf('SNAKE', [7, 4, 9], made), leagueId: '55', slot: 1, connection: mine }), { slot: 2, own: true }, 'slot: the connected league — team 4 is second in ESPN’s order, though 1 was typed');
  eq(R.followedSlot({ raw: rawOf('SNAKE', [7, 4, 9], []), leagueId: 55, slot: 3, connection: { ...mine, teamId: '4' } }), { slot: 2, own: true }, 'slot: known before the first pick (a numeric league id, a team id kept as text)');
  eq(R.followedSlot({ raw: rawOf('SNAKE', [7, 4, 9], made), leagueId: '55', slot: 1, connection: { ...mine, teamId: 9 } }), { slot: 3, own: true }, 'slot: team 9 is third');
  // ESPN sends no order: the team's own pick of round 1 says it, once made.
  eq(R.followedSlot({ raw: rawOf('SNAKE', null, made), leagueId: '55', slot: 1, connection: { ...mine, teamId: 9 } }), { slot: 3, own: true }, 'slot: no order sent — team 9 made the third pick of round 1');
  eq(R.followedSlot({ raw: rawOf('SNAKE', [], made.slice(0, 1)), leagueId: '55', slot: 1, connection: mine }), typed(1), 'slot: no order and my team has not picked — the typed slot for now');
  eq(R.followedSlot({ raw: rawOf('SNAKE', [7, 9], made), leagueId: '55', slot: 1, connection: mine }), { slot: 2, own: true }, 'slot: an order that leaves my team out — its pick of round 1');
  // EVERYTHING ELSE: the typed slot, exactly as before.
  eq(R.followedSlot({ raw: rawOf('SNAKE', [7, 4, 9], made), leagueId: '66', slot: 3, connection: mine }), typed(3), 'slot: another league than the connected one — the typed slot');
  eq(R.followedSlot({ raw: rawOf('SNAKE', [7, 4, 9], made), leagueId: '55', slot: 3, connection: { ...mine, teamId: null } }), typed(3), 'slot: connected with no team chosen — the typed slot');
  eq(R.followedSlot({ raw: rawOf('SNAKE', [7, 4, 9], made), leagueId: '55', slot: 3, connection: null }), typed(3), 'slot: nothing connected — the typed slot');
  eq(R.followedSlot({ raw: rawOf('AUCTION', [7, 4, 9], made), leagueId: '55', slot: 3, connection: mine }), typed(3), 'slot: an auction has no slots — the typed slot');
  eq(R.followedSlot({ raw: null, leagueId: '55', slot: 3, connection: mine }), typed(3), 'slot: no draft read — the typed slot');
  // ONE TEAM: whenever the slot is ESPN's, the picks marked mine are that team's.
  const raw = rawOf('SNAKE', [7, 4, 9], made);
  const at = R.followedSlot({ raw, leagueId: '55', slot: 1, connection: mine });
  eq([R.followedTeam({ draft: R.parseDraft(raw), leagueId: '55', slot: 1, connection: mine }), [7, 4, 9][at.slot - 1]], [4, 4], 'slot: and it is the slot of the team whose picks are mine');
});
block('the room: the practice pool’s men by name', () => {
  // The practice pool's names against ESPN's: one key for a man.
  eq(typeof R.nameKey, 'function', 'the room: js/draft-review.js has `nameKey`');
  eq(R.nameKey('Kenneth Walker III', 'RB'), R.nameKey('Kenneth Walker', 'RB'), 'the room: “Kenneth Walker III” is “Kenneth Walker”');
  eq(R.nameKey('Marvin Harrison Jr.', 'WR'), R.nameKey('marvin harrison', 'WR'), 'the room: “Jr.” and capitals are dropped');
  eq(R.nameKey("Ja'Marr Chase", 'WR'), R.nameKey('JaMarr Chase', 'WR'), 'the room: so is punctuation');
  ok(R.nameKey('Josh Allen', 'QB') !== R.nameKey('Josh Allen', 'LB'), 'the room: the position is part of the key');
  ok(R.nameKey('Broncos D/ST', 'DST') !== R.nameKey('Bills D/ST', 'DST'), 'the room: two defences are two keys');
  eq(R.nameKey('', 'RB'), null, 'the room: no name, no key');
  // Every man of the practice pool but none wrongly: measured against the preseason file.
  const base = JSON.parse(readFileSync(path.join(HERE, '..', 'data', 'baselines', '2026-preseason.json'), 'utf8'));
  const POS = { 1: 'QB', 2: 'RB', 3: 'WR', 4: 'TE', 5: 'K', 16: 'DST' };
  const index = R.nameIndex(Object.entries(base.players).map(([id, b]) => ({ playerId: Number(id), name: b.n, position: POS[b.p] })));
  const pool = demoPlayerPool();
  const found = pool.filter((p) => index.has(R.nameKey(p.name, p.pos)));
  eq(found.length, pool.length, `the room: all ${pool.length} men of the practice pool are found by name in the preseason file`);
  eq(index.get(R.nameKey('Bijan Robinson', 'RB')), 4430807, 'the room: Bijan Robinson is ESPN’s 4430807');
  // Two men under one key are nobody's: a wrong man's weeks are worse than none.
  const twice = R.nameIndex([{ playerId: 1, name: 'A B', position: 'RB' }, { playerId: 2, name: 'A B Jr.', position: 'RB' }, { playerId: 3, name: 'C D', position: 'RB' }]);
  eq([twice.has(R.nameKey('A B', 'RB')), twice.get(R.nameKey('C D', 'RB'))], [false, 3], 'the room: a name two men share finds neither');
});
block('tiny: best worst week', () => {
  // m5 m6 m8: 10 + 25 = 35, then 16 + 19 = 35. Nothing legal has a better worst week (the next is 34).
  const s = R.perfectSearch({ picks: tinyPicks, teamId: 1, goal: 'low', manOf: tinyMan, weeks: TINY_WEEKS, slots: TINY_SLOTS, worthOf: tinyValue });
  eq(s.ids.slice().sort((a, b) => a - b), [5, 6, 8], 'tiny, best worst week: m5, m6 and m8');
  eq([s.low, s.avg], [35, 35], 'tiny, best worst week: 35 both weeks, where the real draft’s worst is 18');
  eq(menOf(R.perfectBoard(tinyPicks, 1, s.ids)), [5, 1, 2, 3, 4, 6, 8, 7, 9], 'tiny, best worst week: m5 to pick 1 (m1-m4 slide), m6 stays, m8 to 7');
});
block('tiny: best average week', () => {
  // m1 m6 m8: 20 + 25 = 45, then 14 + 19 = 33: 39 a week.
  const s = R.perfectSearch({ picks: tinyPicks, teamId: 1, goal: 'avg', manOf: tinyMan, weeks: TINY_WEEKS, slots: TINY_SLOTS, worthOf: tinyValue });
  eq(s.ids.slice().sort((a, b) => a - b), [1, 6, 8], 'tiny, best average week: m1, m6 and m8');
  eq([s.low, s.avg], [33, 39], 'tiny, best average week: 45 and 33 = 39 a week, where the real draft averages 31.5');
  eq(menOf(R.perfectBoard(tinyPicks, 1, s.ids)), [1, 2, 3, 4, 5, 6, 8, 7, 9], 'tiny, best average week: only m8 moves, to pick 7');
  const v = R.perfectSearch({ picks: tinyPicks, teamId: 1, goal: 'value', manOf: tinyMan, weeks: TINY_WEEKS, slots: TINY_SLOTS, worthOf: tinyValue });
  eq(v.ids.slice().sort((a, b) => a - b), [2, 6, 8], 'tiny: the search asked for Most value hands back the exact answer');
});

// ------------------------------------------------------- the rule, proven
// A team with picks p1 < p2 < … can finish with a set of men if and only if at
// most j−1 of them were really taken before pick pj. Against every re-draft.
block('rule', () => {
  let sets = 0;
  let wrong = 0;
  for (const [teams, rounds] of [[2, 3], [3, 3], [2, 4], [4, 3], [3, 4]]) {
    const picks = snake(teams, rounds);
    const ids = picks.map((p) => p.playerId);
    for (let team = 1; team <= teams; team++) {
      const legal = everyRoster(picks, team);
      // every subset of `rounds` men
      const pickSet = (start, chosen) => {
        if (chosen.length === rounds) {
          sets++;
          if (R.perfectLegal(picks, team, chosen) !== legal.has(setKey(chosen))) wrong++;
          return;
        }
        for (let i = start; i < ids.length; i++) pickSet(i + 1, [...chosen, ids[i]]);
      };
      pickSet(0, []);
    }
  }
  ok(sets > 2500 && wrong === 0, `rule: perfectLegal agrees with every re-draft played out, for all ${sets} rosters of five small drafts`, `${wrong} wrong`);
});

// --------------------------------------------- MOST VALUE is the true maximum
{
  const SIZES = [[2, 4], [3, 3], [3, 4], [4, 3], [4, 4], [5, 3], [3, 5]];
  let cases = 0;
  let short = 0;
  let illegal = 0;
  let oldBeaten = 0;
  let oldBetter = 0;
  let worstGap = 0;
  for (const [teams, rounds] of SIZES) {
    const picks = snake(teams, rounds);
    for (let seed = 1; seed <= 12; seed++) {
      const rand = rng(seed * 1000 + teams * 10 + rounds);
      // Whole numbers 0-12, so equal values are common; one man in twelve has no value at all.
      const val = new Map(picks.map((p) => [p.playerId, rand() < 1 / 12 ? null : Math.floor(rand() * 13)]));
      const worthOf = (id) => val.get(id);
      const score = (ids) => sum(ids.map((id) => (val.get(id) === null ? -1000 : val.get(id))));
      for (let team = 1; team <= teams; team++) {
        cases++;
        const boards = everyRedraft(picks, team);
        const best = Math.max(...boards.map((b) => score(heldOn(picks, team, b))));
        const got = R.perfectOrder(picks, worthOf, team);
        if (!boards.some((b) => b.join() === menOf(got).join())) illegal++;
        const mine = score(teamMen(got, team));
        if (mine < best) { short++; worstGap = Math.max(worstGap, best - mine); }
        const old = score(oldRule(picks, worthOf, team));
        if (old < best) oldBeaten++;
        if (old > best) oldBetter++;
      }
    }
  }
  ok(cases >= 250, `most value: ${cases} cases (seven sizes, twelve seeds, every team)`);
  eq(illegal, 0, 'most value: every answer is a board some legal re-draft makes');
  eq(short, 0, `most value: the answer’s total is the largest of EVERY legal re-draft, in all ${cases} cases (worst shortfall ${worstGap})`);
  ok(oldBeaten > 0 && oldBetter === 0, `most value: the old pick-by-pick rule missed the maximum in ${oldBeaten} of the ${cases}, and never beat it`, `${oldBeaten} / ${oldBetter}`);
  console.log(`  most value: exact in ${cases - short}/${cases}; the old rule fell short in ${oldBeaten}`);
}

// --------------------------------------------- nothing moves needlessly
{
  const picks = snake(4, 4);
  const real = picks.map((p) => p.playerId);
  for (let team = 1; team <= 4; team++) {
    eq(menOf(R.perfectOrder(picks, () => 5, team)), real, `ties: every man worth the same, team ${team} — nothing moves`);
  }
  // Worth falls with the pick: the real draft already is the best.
  eq(menOf(R.perfectOrder(picks, (id) => 200 - id, 2)), real, 'ties: no man worth more than one taken before him — nothing moves');
  // The team's own last pick is worth most of all: it already holds him.
  const late = R.perfectOrder(picks, (id) => (id === 116 ? 500 : 200 - id), 1);
  const mine = teamMen(late, 1);
  eq(mine.filter((id) => [101, 108, 109, 116].includes(id)).length, 4, 'ties: the team’s own man (116, its last pick) worth most — its picks are its own four');
  eq(menOf(late), real, 'ties: and nothing moves');
  eq(R.perfectOrder([], () => 1, 1), [], 'no picks, no draft');
  eq(menOf(R.perfectOrder(picks, () => 1, 99)), real, 'a team that is not in the draft moves nothing');
  eq(menOf(R.perfectOrder(picks, (id) => (id === 110 ? 9 : 1), '1')), menOf(R.perfectOrder(picks, (id) => (id === 110 ? 9 : 1), 1)), 'the team may be named as text');
}

// ------------------------------------- the board for a roster: nearest the real
block('board', () => {
  let cases = 0;
  let notLegal = 0;
  let notNearest = 0;
  let wrongMen = 0;
  for (const [teams, rounds] of [[3, 3], [3, 4], [4, 3], [4, 4], [2, 5]]) {
    const picks = snake(teams, rounds);
    for (let team = 1; team <= teams; team++) {
      const boards = everyRedraft(picks, team);
      const idx = slotIdx(picks, team);
      const home = idx.map((i) => picks[i].playerId);
      /** Which of its picks keep their own man, as text: '1' kept, '0' not, in pick order. */
      const kept = (b) => idx.map((i, j) => (b[i] === home[j] ? '1' : '0')).join('');
      const bySet = new Map();
      for (const b of boards) {
        const k = setKey(heldOn(picks, team, b));
        if (!bySet.has(k)) bySet.set(k, []);
        bySet.get(k).push(b);
      }
      for (const [k, list] of bySet) {
        cases++;
        const ids = k.split(',').map(Number);
        const got = R.perfectBoard(picks, team, ids);
        const b = got ? menOf(got) : [];
        if (!list.some((x) => x.join() === b.join())) { notLegal++; continue; }
        if (setKey(heldOn(picks, team, b)) !== k) wrongMen++;
        // Of every legal board with these men, the most picks keeping their own man (the earliest picks first).
        const bestKept = list.map(kept).sort().reverse()[0];
        if (kept(b) !== bestKept) notNearest++;
      }
      eq(R.perfectBoard(picks, team, home) && menOf(R.perfectBoard(picks, team, home)), picks.map((p) => p.playerId),
        `board: ${teams}×${rounds} team ${team} — its own men are the real draft`);
    }
  }
  ok(cases > 1500, `board: ${cases} legal rosters seated`);
  eq([notLegal, wrongMen], [0, 0], 'board: every one is a board a legal re-draft makes, holding exactly those men');
  eq(notNearest, 0, 'board: and of all such boards, the one keeping the team’s own men at their own picks, the earliest picks first');
  eq(R.perfectBoard(snake(3, 3), 1, [101, 102, 103]), null, 'board: a roster the rule does not allow has no board');
});

// ----------------------------- BEST WORST WEEK and BEST AVERAGE WEEK: the search
// Small drafts with real positions and six weeks (three played), against every
// legal roster. The search is not proven exact: the hit rate is printed.
const POSITIONS = ['QB', 'RB', 'RB', 'RB', 'WR', 'WR', 'WR', 'TE'];
function league(teams, rounds, seed) {
  const picks = snake(teams, rounds);
  const rand = rng(seed);
  const WEEKS = [1, 2, 3, 4, 5, 6];
  const men = new Map();
  for (const p of picks) {
    const position = POSITIONS[Math.floor(rand() * POSITIONS.length)];
    // Better men go earlier, roughly; a quarterback scores more.
    const level = (position === 'QB' ? 16 : 9) + 8 * (1 - p.overall / picks.length) + rand() * 6;
    const byWeek = {};
    for (const w of WEEKS) {
      const off = rand() < 0.12;   // a bye, or out
      const proj = off ? 0 : Math.round((level + (rand() - 0.5) * 6) * 10) / 10;
      const done = w <= 3;
      const act = done ? (off ? 0 : Math.round(proj * (0.3 + rand() * 1.5) * 10) / 10) : null;
      byWeek[w] = { proj, act, counts: done ? act : proj, done };
    }
    men.set(p.playerId, { position, byWeek });
  }
  const worth = new Map(picks.map((p) => [p.playerId, sum(WEEKS.map((w) => men.get(p.playerId).byWeek[w].counts)) / 6]));
  return { picks, WEEKS, manOf: (id) => men.get(id) || null, worthOf: (id) => worth.get(id) };
}
const better = (goal, a, b) => (goal === 'low'
  ? a.low > b.low + 1e-9 || (Math.abs(a.low - b.low) <= 1e-9 && a.total > b.total + 1e-9)
  : a.total > b.total + 1e-9);

block('search', () => {
  const SLOTS = [0, 2, 4, 23];   // QB, RB, WR, FLEX
  const SIZES = [[3, 5, 14], [4, 4, 14], [4, 5, 6], [3, 6, 4]];
  for (const goal of ['low', 'avg']) {
    let cases = 0;
    let hits = 0;
    let over = 0;
    let dishonest = 0;
    let illegal = 0;
    let belowStart = 0;
    let unstable = 0;
    let worstMiss = 0;
    let allHits = 0;
    const LINES = { QB: 15, RB: 9, WR: 9, TE: 7 };
    const waiverOf = (pos) => LINES[pos] ?? null;
    for (const [teams, rounds, seeds] of SIZES) {
      for (let seed = 1; seed <= seeds; seed++) {
        const L = league(teams, rounds, seed * 77 + teams * 13 + rounds);
        const figures = (ids) => R.rosterFigures(R.rosterWeeks(ids, L.manOf, L.WEEKS, SLOTS));
        // (Two teams a league keep the suite quick: the first and the last to pick.)
        for (const team of [1, teams]) {
          cases++;
          const all = L.picks.map((p) => p.playerId);
          const B = R.weekBook(all, L.manOf, L.WEEKS, SLOTS, waiverOf);
          const coverOf = (ids) => B.cover(ids.map((id) => all.indexOf(id)));
          let best = null;
          let bestCover = -Infinity;
          for (const ids of everyRoster(L.picks, team).values()) {
            const f = figures(ids);
            if (best === null || !better(goal, best, f)) bestCover = best === null || better(goal, f, best) ? coverOf(ids) : Math.max(bestCover, coverOf(ids));
            if (best === null || better(goal, f, best)) best = f;
          }
          const args = { picks: L.picks, teamId: team, goal, manOf: L.manOf, weeks: L.WEEKS, slots: SLOTS, worthOf: L.worthOf, waiverOf };
          const s = R.perfectSearch(args);
          const f = figures(s.ids);
          if (!R.perfectLegal(L.picks, team, s.ids)) illegal++;
          if (Math.abs(f.low - s.low) > 1e-9 || Math.abs(f.avg - s.avg) > 1e-9) dishonest++;
          if (better(goal, f, best)) over++;
          const key = goal === 'low' ? 'low' : 'avg';
          if (Math.abs(f[key] - best[key]) <= 1e-9) hits++; else worstMiss = Math.max(worstMiss, (best[key] - f[key]) / best[key]);
          if (!better(goal, best, f) && coverOf(s.ids) >= bestCover - 1e-6) allHits++;
          const real = figures(teamMen(R.perfectOrder(L.picks, () => 1, team), team));
          const value = figures(teamMen(R.perfectOrder(L.picks, L.worthOf, team), team));
          if (f[key] < real[key] - 1e-9 || f[key] < value[key] - 1e-9) belowStart++;
          if (team === 1 && setKey(R.perfectSearch(args).ids) !== setKey(s.ids)) unstable++;
        }
      }
    }
    const said = goal === 'low' ? 'best worst week' : 'best average week';
    console.log(`  ${said}: the search found the true best in ${hits}/${cases} small drafts` +
      (hits < cases ? ` (worst miss ${(worstMiss * 100).toFixed(1)}% under it)` : '') + `, its tie-breaks and cover too in ${allHits}`);
    ok(cases >= 70, `${said}: ${cases} small drafts against every legal roster`);
    eq([illegal, dishonest, over], [0, 0, 0], `${said}: every answer is a legal roster, its figures are that roster’s own, and none beats the true best`);
    eq(belowStart, 0, `${said}: never worse than the real draft, nor than the Most value draft`);
    eq(unstable, 0, `${said}: the same draft gives the same answer twice`);
    eq(hits, cases, `${said}: the true best is found in every one of them`);
    eq(allHits, cases, `${said}: and of the rosters level on it, one with the most cover`);
  }
});

// The same answer in slices (how the page runs it) as all at once.
block('slices', () => {
  const L = league(4, 5, 4242);
  const args = { picks: L.picks, teamId: 2, goal: 'low', manOf: L.manOf, weeks: L.WEEKS, slots: [0, 2, 4, 23], worthOf: L.worthOf };
  const whole = R.perfectSearch(args);
  const it = R.perfectSearchSteps(args);
  let steps = 0;
  let last = it.next();
  while (!last.done) { steps++; last = it.next(); }
  ok(steps > 1, 'slices: the search can be run a slice at a time', steps);
  eq([setKey(last.value.ids), last.value.low, last.value.avg], [setKey(whole.ids), whole.low, whole.avg], 'slices: and ends on the same roster and figures');
});

// THE SEARCH'S OWN LINEUPS (`weekBook`: kept as numbers, a man walked in or out)
// are `lineupOf`'s, week for week, whatever the slots — RB/WR with WR/TE, which
// do not nest, among them — with ties in the projections and men with none.
block('lineups', () => {
  let checks = 0;
  let wrong = 0;
  let coverWrong = 0;
  const LINES = { QB: 15, RB: 9, WR: 8.5, TE: 7 };
  for (let seed = 1; seed <= 12; seed++) {
    const L = league(5, 6, 900 + seed);
    const rand = rng(seed);
    const ids = L.picks.map((p) => p.playerId);
    const men = new Map(ids.map((id) => {
      const m = L.manOf(id);
      // Whole numbers (ties are common), a man in ten with no projection that week, some scores below 0.
      return [id, { position: rand() < 0.05 ? '' : m.position, byWeek: Object.fromEntries(L.WEEKS.map((w) => [w, { proj: rand() < 0.1 ? null : Math.round(m.byWeek[w].proj), counts: Math.round(rand() * 25) - 2 }])) }];
    }));
    const manOf = (id) => men.get(id) || null;
    const score = (set, slots) => R.rosterWeeks(set.map((i) => ids[i]), manOf, L.WEEKS, slots).map((w) => w.pts);
    for (const slots of [[0, 2, 4, 23], [0, 2, 2, 4, 6, 23], [3, 5, 23, 7], [0, 2, 3, 4, 5, 20, 21]]) {
      const B = R.weekBook(ids, manOf, L.WEEKS, slots, (pos) => LINES[pos] ?? null);
      const made = B.book();
      const out = B.book();
      for (let t = 0; t < 12; t++) {
        const deck = ids.map((_, i) => i).sort(() => rand() - 0.5);
        const set = deck.slice(0, 6);
        const same = (got, want) => { checks++; if ([...got].some((v, i) => Math.abs(v - want[i]) > 1e-9)) wrong++; };
        B.make(made, set);
        B.bars(made);
        same(made.score, score(set, slots));
        // Every man walked out, and others walked into what is left.
        for (const m of set) {
          const rest = set.filter((x) => x !== m);
          B.takeOut(out, made, set, m);
          same(out.score, score(rest, slots));
          for (const x of deck.slice(6, 10)) {
            const want = score([...rest, x], slots);
            same(L.WEEKS.map((_, wi) => B.withIn(out, wi, x)), want);
            const inn = B.book();
            B.copy(inn, out);
            B.bringIn(inn, x);
            same(inn.score, want);
          }
        }
        // COVER, worked out from its definition: every spot's man out in turn, the wire to fall back on.
        const wire = Object.entries(LINES).flatMap(([position, v]) => Array.from({ length: slots.length + 1 }, (_, i) => ({ playerId: `w${position}${i}`, position, proj: v, act: v })));
        let cover = 0;
        for (const w of L.WEEKS) {
          const pool = [...set.slice().sort((p, q) => ids[p] - ids[q]).map((i) => ({ playerId: ids[i], position: men.get(ids[i]).position, proj: men.get(ids[i]).byWeek[w].proj, act: men.get(ids[i]).byWeek[w].counts })), ...wire];
          for (const s of R.lineupOf(pool, slots).starters) cover += R.lineupOf(pool.filter((p) => p.playerId !== s.playerId), slots).act;
        }
        if (Math.abs(cover - B.cover(set)) > 1e-6) coverWrong++;
      }
    }
  }
  ok(checks > 30000 && wrong === 0, `lineups: the search’s own lineups are lineupOf’s, in all ${checks} comparisons of four lineups`, `${wrong} wrong`);
  eq(coverWrong, 0, 'lineups: and its cover is the definition’s, worked out with lineupOf');
});

// ------------------------------------------- the spots nobody starts from
// Tim, 2026-12-01: "It picks players with no value and don't ever start over
// better players or a second defence which would cover for the times the other
// defence does poorly". Two teams, three rounds: team 1 picks 1, 4 and 5.
const COVER = (rows) => {
  const weeks = [1, 2];
  const men = new Map(rows.map(([position, ...pts], i) => [i + 1, { position, byWeek: Object.fromEntries(weeks.map((w, wi) => [w, { proj: pts[wi], act: pts[wi], counts: pts[wi], done: true }])) }]));
  const value = { RB: 5, DST: 5 };
  const worthOf = (id) => Math.max(0, sum(weeks.map((w) => men.get(id).byWeek[w].counts)) / 2 - value[men.get(id).position]);
  const picks = [1, 2, 2, 1, 1, 2].map((teamId, i) => ({ overall: i + 1, round: Math.floor(i / 2) + 1, roundPick: (i % 2) + 1, teamId, playerId: i + 1, bid: null, keeper: false }));
  return (goal, slots) => R.perfectSearch({ picks, teamId: 1, goal, manOf: (id) => men.get(id) || null, weeks, slots, worthOf, waiverOf: (pos) => value[pos] });
};
block('cover', () => {
  // One RB starts: m1 (20) both weeks. m4 and m5, the team's own, are projected 2
  // and 1: no value, never start. m6 (10, over the line of 5) never starts either,
  // but if m1 is out he plays. He takes a place; the other stays the team's own.
  const never = COVER([['RB', 20, 20], ['RB', 18, 18], ['RB', 17, 17], ['RB', 2, 2], ['RB', 1, 1], ['RB', 10, 10]]);
  // One defence starts beside the RB: m4 (8) both weeks. m6, a second defence at 7, never starts; m5, an RB at 4, is below the line.
  const second = COVER([['RB', 20, 20], ['RB', 18, 18], ['RB', 17, 17], ['DST', 8, 8], ['RB', 4, 4], ['DST', 7, 7]]);
  // Two defences alternating: m4 8 then 2, m6 2 then 8. Both, and each starts his week.
  const turns = COVER([['RB', 20, 20], ['RB', 18, 18], ['RB', 17, 17], ['DST', 8, 2], ['RB', 12, 12], ['DST', 2, 8]]);
  // A back below the line adds nothing: the second back (m6, 4) is level with the team's own (m5, 3), who stays.
  const none = COVER([['RB', 20, 20], ['RB', 18, 18], ['RB', 17, 17], ['RB', 10, 10], ['RB', 3, 3], ['RB', 4, 4]]);
  for (const goal of ['low', 'avg']) {
    const a = never(goal, [2]);
    eq([a.ids.slice().sort(), a.low, a.avg], [[1, 4, 6], 20, 20], `cover, ${goal}: a man worth something takes the place of one with no value who never starts`);
    const b = second(goal, [2, 16]);
    eq([b.ids.slice().sort(), b.low], [[1, 4, 6], 28], `cover, ${goal}: a second defence over a back below the waiver line`);
    // m1 in, the wire (5) and m4 behind: 40 + … by hand: week = 28; RB out 5 + 8, DST out 20 + 7; two weeks.
    near(b.cover, 2 * (13 + 27), `cover, ${goal}: its cover by hand, 2 × (5 + 8 + 20 + 7) = 80`);
    const c = turns(goal, [2, 16]);
    eq([c.ids.slice().sort(), c.low, c.avg], [[1, 4, 6], 28, 28], `cover, ${goal}: two defences that alternate are both taken, 20 + 8 each week`);
    eq(none(goal, [2]).ids.slice().sort(), [1, 4, 5], `cover, ${goal}: a man below the line adds nothing, so nothing moves`);
  }
});

// --------------------------------------------- the real league's draft, for size
// 1241838's 170 picks (ten teams × seventeen), as the page's snake test reads
// them: the same men in the same order. Weeks 1-4 played, 5-17 projected.
block('real size', () => {
  const draft = R.parseDraft(JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-1241838-2026.json'), 'utf8')));
  const FX = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-players-1241838-2026.json'), 'utf8'));
  const done = new Set(FX.finished);
  const men = new Map(Object.entries(FX.players).map(([id, p]) => [Number(id), {
    position: p.position,
    byWeek: Object.fromEntries(FX.weeks.map((w) => {
      const [proj, act] = p.weeks[w] || [null, null];
      const score = done.has(w) ? (act ?? 0) : null;
      return [w, { proj, act: score, counts: done.has(w) ? score : proj, done: done.has(w) }];
    })),
  }]));
  const manOf = (id) => men.get(Number(id)) || null;
  const slots = slotsFromCounts(FX.lineupSlotCounts).filter((s) => SLOT_ELIGIBILITY[s]);
  eq(slots.length, 10, 'real size: ten starters (QB, 2 RB, 3 WR, TE, FLEX, D/ST, K)');
  const total = (id) => sum(FX.weeks.map((w) => manOf(id).byWeek[w].counts ?? 0));
  const worthOf = (id) => total(id);
  const weeks = R.countedWeeks(FX.weeks, manOf, draft.picks.map((p) => p.playerId));
  eq(weeks.length, 17, 'real size: all seventeen weeks have projections and count');
  const teamId = draft.picks[0].teamId;

  let t0 = performance.now();
  const value = R.perfectOrder(draft.picks, worthOf, teamId);
  const msValue = performance.now() - t0;
  const realIds = draft.picks.filter((p) => p.teamId === teamId).map((p) => p.playerId);
  const valIds = teamMen(value, teamId);
  ok(sum(valIds.map(total)) > sum(realIds.map(total)), 'real size, most value: more season points than the real draft', `${sum(valIds.map(total))} v ${sum(realIds.map(total))}`);
  ok(R.perfectLegal(draft.picks, teamId, valIds), 'real size, most value: a legal roster');
  eq(new Set(menOf(value)).size, 170, 'real size, most value: every man on the board once');
  ok(msValue < 500, `real size, most value: made in ${msValue.toFixed(0)} ms`);

  const real = R.rosterFigures(R.rosterWeeks(realIds, manOf, weeks, slots));
  const said = [`    real draft: lowest week ${real.low.toFixed(1)}, average ${real.avg.toFixed(1)}`];
  for (const goal of ['low', 'avg']) {
    t0 = performance.now();
    const s = R.perfectSearch({ picks: draft.picks, teamId, goal, manOf, weeks, slots, worthOf });
    const ms = performance.now() - t0;
    const f = R.rosterFigures(R.rosterWeeks(s.ids, manOf, weeks, slots));
    const key = goal === 'low' ? 'low' : 'avg';
    ok(R.perfectLegal(draft.picks, teamId, s.ids) && s.ids.length === 17, `real size, ${goal}: a legal roster of seventeen`);
    near(s[key], f[key], `real size, ${goal}: the figure is that roster’s own, by the plain weekly lineups`);
    ok(f[key] > real[key], `real size, ${goal}: better than the real draft`, `${f[key]} v ${real[key]}`);
    ok(ms < 20000, `real size, ${goal}: found in ${ms.toFixed(0)} ms`);
    // The longest the page is ever held up: one slice.
    const it = R.perfectSearchSteps({ picks: draft.picks, teamId, goal, manOf, weeks, slots, worthOf });
    let longest = 0;
    let n = 0;
    for (;;) {
      const a = performance.now();
      const step = it.next();
      longest = Math.max(longest, performance.now() - a);
      n++;
      if (step.done) break;
    }
    ok(longest < 150, `real size, ${goal}: no slice holds the page more than ${longest.toFixed(0)} ms (${n} slices)`);
    said.push(`    ${goal}: ${f[key].toFixed(1)} (real ${real[key].toFixed(1)}), ${ms.toFixed(0)} ms, ${n} slices, longest ${longest.toFixed(0)} ms`);
  }
  console.log(`  real size (170 picks):\n${said.join('\n')}`);
});

// --------------------------------------------- the real league, week 12 on file
// Every man's real weeks, 1-12 played (fixtures/draft-weeks-1241838-2026-wk12.json),
// against the near-truth recorded with them: the best of many longer searches,
// some proven by an integer program (docs/perfect-draft-plan.md §7). The teams the
// first search missed; PD_ALL=1 does all ten.
block('near-truth', () => {
  const draft = R.parseDraft(JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-1241838-2026.json'), 'utf8')));
  const FX = JSON.parse(readFileSync(path.join(HERE, 'fixtures/draft-weeks-1241838-2026-wk12.json'), 'utf8'));
  const weeks = Array.from({ length: 17 }, (_, i) => i + 1);
  const slots = [0, 2, 2, 4, 4, 4, 6, 23, 16, 17];
  const men = new Map(Object.entries(FX.players).map(([id, p]) => [Number(id), { position: p.position, byWeek: Object.fromEntries(weeks.map((w) => {
    const done = w <= FX.finished;
    const act = done ? p.act[w - 1] ?? 0 : null;
    return [w, { proj: p.proj[w - 1], act, counts: done ? act : p.proj[w - 1], done }];
  })) }]));
  const manOf = (id) => men.get(Number(id)) || null;
  const worthOf = (id) => V.seasonValue(BASE, manOf(id).position, manOf(id).byWeek, weeks);
  const waiverOf = (pos) => V.fillOf(BASE, pos);
  const ids = draft.picks.map((p) => p.playerId);
  const B = R.weekBook(ids, manOf, weeks, slots, waiverOf);
  eq(men.size, 170, 'near-truth: 170 men’s weeks on file');
  const teams = process.env.PD_ALL ? { avg: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], low: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } : { avg: [3, 4, 6, 8], low: [2, 3, 5, 9] };
  for (const goal of ['avg', 'low']) {
    for (const t of teams[goal]) {
      const t0 = performance.now();
      const s = R.perfectSearch({ picks: draft.picks, teamId: t, goal, manOf, weeks, slots, worthOf, waiverOf });
      const ms = performance.now() - t0;
      const want = FX.best[goal][t];
      ok(R.perfectLegal(draft.picks, t, s.ids), `near-truth, ${goal} team ${t}: a legal roster`);
      if (goal === 'avg') ok(s.total >= want - 1e-6, `near-truth, avg team ${t}: the best known season total`, `${s.total} v ${want}`);
      else ok(s.low >= want[0] - 1e-6 && (s.low > want[0] + 1e-6 || s.total >= want[1] - 1e-6), `near-truth, low team ${t}: the best known lowest week, and its total`, `${s.low} ${s.total} v ${want}`);
      // Nobody on it can be swapped for a man with more cover at no cost to the goal.
      const set = s.ids.map((id) => ids.indexOf(id));
      let left = 0;
      for (const out of set) {
        for (let x = 0; x < ids.length; x++) {
          if (set.includes(x)) continue;
          const trial = [...set.filter((m) => m !== out), x];
          if (!R.perfectLegal(draft.picks, t, trial.map((i) => ids[i])) || B.cover(trial) <= s.cover + 1e-6) continue;
          const f = R.rosterFigures(R.rosterWeeks(trial.map((i) => ids[i]), manOf, weeks, slots));
          if (f.total >= s.total - 1e-9 && (goal === 'avg' || f.low >= s.low - 1e-9)) left++;
        }
      }
      eq(left, 0, `near-truth, ${goal} team ${t}: no spot could go to better cover at no cost`);
      console.log(`  ${goal} team ${t}: ${s[goal].toFixed(3)}, ${ms.toFixed(0)} ms`);
    }
  }
});

console.log(fail ? `\n${fail} failed, ${pass} passed` : `\nAll ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
