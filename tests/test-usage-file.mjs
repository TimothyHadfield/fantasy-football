// THE NIGHTLY USAGE FILE: tools/build-usage.py joins nflverse onto ESPN ids,
// js/usage-file.js decodes it. A wrong join is the main risk, so both are held
// to ground truth checked by hand on 2026-12-01 (nflverse weekly stats, PFR
// snap counts, ESPN's own game log):
//   Bijan Robinson (ESPN 4430807) week 12: 27 carries, 151 rush yds, 2 targets,
//     2 catches, 32 rec yds, 82% of snaps
//   CeeDee Lamb (ESPN 4241389) week 12: 10 targets, 7 catches, 134 yds, 88% of
//     snaps, 35.7% target share
//
//   node test-usage-file.mjs
//
// Part 1 builds the file from a small cut of the real nflverse files
// (tests/fixtures/usage/, real columns and rows) with Python, standard library
// only. Part 2 reads the committed data/usage-2026.json. Part 3 is the loader.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO, HERE, moduleUrl } from './repo.mjs';

const { decodeUsage, loadUsage, _resetUsage } = await import(moduleUrl('js/usage-file.js'));

let pass = 0;
let fail = 0;
const ok = (cond, name, detail = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};
const near = (a, b, tol = 0.0005) => typeof a === 'number' && Math.abs(a - b) <= tol;

function groundTruth(u, label) {
  const b = u.week(4430807, 12);
  ok(b, `${label}: Bijan has a week 12`);
  if (b) {
    ok(b.team === 'ATL', `${label}: Bijan week 12 team ATL`, b.team);
    ok(b.car === 27, `${label}: Bijan 27 carries`, b.car);
    ok(b.ry === 151, `${label}: Bijan 151 rushing yards`, b.ry);
    ok(b.tgt === 2, `${label}: Bijan 2 targets`, b.tgt);
    ok(b.rec === 2, `${label}: Bijan 2 catches`, b.rec);
    ok(b.rey === 32, `${label}: Bijan 32 receiving yards`, b.rey);
    ok(b.snp === 51, `${label}: Bijan 51 snaps`, b.snp);
    ok(near(b.sp, 0.82), `${label}: Bijan 82% of snaps`, b.sp);
    ok(b.rzc === 4 && b.rzt === 0, `${label}: Bijan 4 red-zone carries, 0 targets`, `${b.rzc}/${b.rzt}`);
    ok(b.ay === 14, `${label}: Bijan 14 air yards`, b.ay);
  }
  const l = u.week(4241389, 12);
  ok(l, `${label}: Lamb has a week 12`);
  if (l) {
    ok(l.team === 'DAL', `${label}: Lamb week 12 team DAL`, l.team);
    ok(l.tgt === 10, `${label}: Lamb 10 targets`, l.tgt);
    ok(l.rec === 7, `${label}: Lamb 7 catches`, l.rec);
    ok(l.rey === 134, `${label}: Lamb 134 receiving yards`, l.rey);
    ok(near(l.sp, 0.88), `${label}: Lamb 88% of snaps`, l.sp);
    ok(near(l.ts, 0.357), `${label}: Lamb 35.7% target share`, l.ts);
    ok(l.ay === 136 && near(l.ays, 0.366), `${label}: Lamb 136 air yards, 36.6% air share`, `${l.ay} ${l.ays}`);
    ok(l.car === 0 && l.ry === 0 && l.rzc === 0 && l.rzt === 1, `${label}: Lamb 0 carries, 1 red-zone target (cut-off tail reads 0)`, JSON.stringify(l));
  }
  ok(u.player(4430807)?.name === 'Bijan Robinson' && u.player(4430807)?.pos === 'RB', `${label}: Bijan name and position`);
  ok(u.player(4241389)?.pos === 'WR', `${label}: Lamb is a WR`);
}

// ---- Part 1: build from the fixture --------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
const outFile = path.join(tmp, 'usage-2026.json');
const py = ['python3', 'python'].find((p) => spawnSync(p, ['--version']).status === 0);
ok(py, 'a Python is on the path');
const run = () => spawnSync(py, ['-I', path.join(REPO, 'tools/build-usage.py'), '--from-dir', path.join(HERE, 'fixtures/usage'),
  '--out', outFile, '--today', '2026-12-01'], { encoding: 'utf8' });
const r1 = run();
ok(r1.status === 0, 'build-usage.py runs on the fixture', r1.stderr);
const built = r1.status === 0 ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : null;
if (built) {
  const u = decodeUsage(built);
  groundTruth(u, 'fixture build');
  ok(built.season === 2026 && built.asOf === '2026-12-01', 'season and asOf recorded', `${built.season} ${built.asOf}`);
  ok(built.credit === 'Usage data: nflverse (CC-BY 4.0)', 'credit line in the file', built.credit);
  ok(/dropped \(no ESPN id\): 1 players from stats \['00-0041376'\], 1 with a snap \['CartNa00'\]/.test(r1.stdout), 'players with no ESPN id are dropped and counted', r1.stdout);
  ok(Object.values(built.players).every((p) => ['QB', 'RB', 'FB', 'WR', 'TE'].includes(p.p)), 'skill positions only (the fixture has defenders and linemen)');
  const atl = u.team('ATL', 12);
  ok(atl.some((p) => p.id === 4430807) && atl.every((p) => p.team === 'ATL'), 'team lookup: ATL week 12 holds Bijan and only ATL players', atl.length);
  const sumTs = u.team('DAL', 12).reduce((s, p) => s + (p.ts || 0), 0);
  ok(sumTs > 0.9 && sumTs <= 1.01, 'DAL week 12 target shares add to about 100%', sumTs.toFixed(3));
  ok(u.week(4430807, 11) === null, 'a week he did not play is null, not zeros');
  ok(u.player(999999999) === null, 'an unknown ESPN id is null');
  const before = fs.readFileSync(outFile, 'utf8');
  const r2 = spawnSync(py, ['-I', path.join(REPO, 'tools/build-usage.py'), '--from-dir', path.join(HERE, 'fixtures/usage'),
    '--out', outFile, '--today', '2026-12-09'], { encoding: 'utf8' });
  ok(/unchanged/.test(r2.stdout) && fs.readFileSync(outFile, 'utf8') === before, 'same data on a later night: file untouched (nothing to commit)', r2.stdout);
}
fs.rmSync(tmp, { recursive: true, force: true });

// ---- Part 2: the committed file ------------------------------------------
const realPath = path.join(REPO, 'data/usage-2026.json');
const real = JSON.parse(fs.readFileSync(realPath, 'utf8'));
const ur = decodeUsage(real);
groundTruth(ur, 'data/usage-2026.json');
ok(real.season === 2026 && /^\d{4}-\d\d-\d\d$/.test(real.asOf), 'committed file: season 2026 and an asOf date');
ok(ur.ids().length > 400, 'committed file: hundreds of players', ur.ids().length);
ok(real.weeks.every((w) => w >= 1 && w <= 18), 'committed file: regular-season weeks only', real.weeks.join());

// ---- Part 3: the loader --------------------------------------------------
_resetUsage();
let calls = 0;
const fakeFetch = async () => { calls++; return { ok: true, json: async () => real }; };
const [a, b] = await Promise.all([loadUsage('x.json', fakeFetch), loadUsage('x.json', fakeFetch)]);
const c = await loadUsage('x.json', fakeFetch);
ok(calls === 1 && a === b && b === c, 'the file is fetched once per page', calls);
ok(a.week(4241389, 12)?.tgt === 10, 'loaded copy answers lookups');
_resetUsage();
ok(await loadUsage('x.json', async () => ({ ok: false })) === null, 'a missing file gives null, not a throw');
_resetUsage();
ok(await loadUsage('x.json', async () => { throw new Error('offline'); }) === null, 'offline gives null, not a throw');
ok(decodeUsage(null) === null && decodeUsage({}) === null, 'a bad file decodes to null');

console.log(`test-usage-file.mjs: ${pass} passed, ${fail} failed`);
if (!fail) console.log(`All ${pass} assertions passed`);
process.exit(fail ? 1 : 0);
