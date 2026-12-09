// The wire read adds the week's best projections (Tim, 2026-12-08: Pat Bryant
// had "some of the highest proj on waivers for this week, but he doesn't even
// exist on our fantasy cite"). js/espn.js fetchFreeAgents asks ESPN twice: the
// most-owned list, then the top projections for that week ("11<season><week>"),
// and adds the second list's new men after the first, flagged `topProjected`.
// js/season.js keeps the flagged men when it slices the synced copy.
//
// Run from tests/: node test-wire-proj.mjs

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './repo.mjs';

let pass = 0, fail = 0;
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra !== '' ? ' — ' + extra : ''}`); }
};

const entry = (id, name, own, proj, week) => ({
  id,
  player: {
    id, fullName: name, defaultPositionId: 3, proTeamId: 7, ownership: { percentOwned: own },
    stats: [{ statSourceId: 1, statSplitTypeId: 1, scoringPeriodId: week, appliedTotal: proj }],
  },
});
const OWNED = [entry(1, 'Most Owned', 60, 5, 14), entry(2, 'Second Owned', 40, 9, 14)];
const TOP = [entry(9, 'Pat Bryant', 6, 12, 14), entry(2, 'Second Owned', 40, 9, 14)];

const asked = [];
let failTop = false;
globalThis.fetch = async (url, opts = {}) => {
  const f = JSON.parse(opts.headers?.['x-fantasy-filter'] || '{}');
  asked.push(f);
  const byProj = Boolean(f.players?.sortAppliedStatTotal);
  if (byProj && failTop) return { ok: false, status: 500, json: async () => ({}) };
  const body = { players: byProj ? TOP : OWNED };
  return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) };
};

const espn = await import(pathToFileURL(path.join(REPO, 'js/espn.js')).href);
espn.configure({ leagueId: '1241838', season: 2026 });

const raw = await espn.fetchFreeAgents(14, 100);
const ids = (raw.players || []).map((e) => e.player.id);
ok(JSON.stringify(ids) === '[1,2,9]', 'most-owned first, then the new top projection (no repeat)', JSON.stringify(ids));
const proj = asked.find((f) => f.players?.sortAppliedStatTotal);
ok(proj && proj.players.sortAppliedStatTotal.value === '11202614' && proj.players.sortAppliedStatTotal.sortAsc === false,
  'the second read sorts by week 14\'s projection, highest first', JSON.stringify(proj));
ok(proj && proj.players.limit === espn.TOP_PROJECTED && JSON.stringify(proj.players.filterStatus.value) === '["FREEAGENT","WAIVERS"]', 'only free agents and waivers, TOP_PROJECTED of them');
const parsed = raw.players.map((e) => espn.parseFreeAgent(e, 14));
ok(parsed[2].name === 'Pat Bryant' && parsed[2].topProjected === true, 'the added man carries topProjected');
ok(!('topProjected' in parsed[0]) && !('topProjected' in parsed[1]), 'a most-owned man has no flag (shape unchanged)');

asked.length = 0;
espn.clearReadCache();
failTop = true;
const raw2 = await espn.fetchFreeAgents(14, 100);
ok(JSON.stringify((raw2.players || []).map((e) => e.player.id)) === '[1,2]', 'a failed second read leaves the most-owned list as it was');

asked.length = 0;
espn.clearReadCache();
failTop = false;
await espn.fetchFreeAgents(14, 100, 0);
ok(asked.length === 1, 'topProjected 0 asks once');

// The synced copy's slice keeps the flagged men (js/season.js fetchWireWeek).
const src = readFileSync(path.join(REPO, 'js/season.js'), 'utf8');
ok(/players\.filter\(\(p, i\) => i < n \|\| p\.topProjected === true\)/.test(src), 'season.js keeps topProjected men when slicing the synced wire');

console.log(fail ? `${pass} passed, ${fail} failed` : `All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
