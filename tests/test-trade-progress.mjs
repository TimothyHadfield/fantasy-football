// THE TRADE PAGE IN A WEEK THAT IS PARTLY PLAYED.
//
//   node test-trade-progress.mjs
//
// Tim, 2026-10-04: "any games that are completely finished are counted … for
// singular players that have finished their game, their numbers are individually
// updated … nothing is waiting on something else that it doesn't depend on."
//
// js/season.js now marks every man of a week ESPN has not closed (`done`,
// `pregame`, and `projected` overwritten with his score once he has finished),
// and a matchup can be `played` + `early` days before its week is. This boots
// trade.html on the stubbed league (tr-stub-season.mjs, `TR_PROGRESS`) through
// the `progress` scenario of tr-test.mjs, three times:
//
//   1      week 5 in progress, one of the two matchups final early, some men
//          finished, some mid-game with a running score, some still to play
//   quiet  week 5 in progress and ONE BENCH MAN finished: no matchup score has
//          moved, so the schedule alone cannot tell the week has begun
//   (off)  nothing marked — the page must be exactly what it was
//
// It is its own file, and not a block in tr-test.mjs, because that suite takes
// ten minutes and these three boots take one.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// The goal guard's band (a row that lowers your goal chance by more than this
// never sits above one that does not), read from the page's own module.
const { TIE_BAND: GUARD_BAND } = await import(pathToFileURL(path.join(HERE, '..', 'js', 'trade-odds.js')).href);

let pass = 0;
const fails = [];
const ok = (name, cond, detail = '') => {
  if (cond) pass++;
  else fails.push(`${name}${detail ? ` — ${String(detail).slice(0, 260)}` : ''}`);
};
const eq = (a, b, msg) => ok(msg, Object.is(a, b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

function run(variant) {
  // TR_SPARE_QB: since the finder stopped offering kickers and D/STs (Tim,
  // 2026-10-16, "stop suggesting to trade K and DEF") the base stub has three
  // rows, all netting +10, so the order checks below could not tell one order
  // from another; the QB hole gives rows of different nets. It takes the slot
  // `Bills D/ST` sat in, so TR_BYE_MAN puts the week-8 bye on `Ana TE2` (110).
  const env = { ...process.env, TR_DEADLINE: String(Date.now() + 60 * 86400000), TR_SPARE_QB: '1', TR_BYE_MAN: '110' };
  delete env.TR_PROGRESS;
  if (variant) env.TR_PROGRESS = variant;
  // Unmarked, the stub knows no kickoffs unless told: the coming week's first
  // game two days off, so "accept by" has a line to draw.
  else env.TR_KICKOFFS = String(Date.now() + 2 * 86400000);
  const res = spawnSync(process.execPath, ['--import', './tr-register.mjs', path.join(HERE, 'tr-test.mjs'), 'progress'], {
    encoding: 'utf8', cwd: HERE, env, maxBuffer: 64 * 1024 * 1024,
  });
  const line = (res.stdout || '').split('\n').find((l) => l.startsWith('@@'));
  if (!line) return { boot: `no result — exit ${res.status}: ${String(res.stderr || '').slice(-400)}` };
  return JSON.parse(line.slice(2));
}

const fmt = (n) => n.toFixed(1);
const span = (r) => (r.page.heads.find((h) => /weeks/.test(h)) || '').replace(/^.*\(|\).*$/g, '');
const outToo = (r) => /out too/.test(r.page.note);
/** One card's cell for a week: `cell(card, 'Proj', 5)`. */
const cell = (card, row, week) => (card ? card.rows[row][card.weeks.indexOf(String(week))] : undefined);
/**
 * The glance line's Proj (Tim, 2026-10-11: "the avg future proj", bye and out
 * weeks left out): the mean of his card's Proj cells from `from` on that carry
 * a number above zero. Never this week's score.
 */
const restOf = (card, from) => {
  const vs = card.weeks.map((w, i) => (Number(w) >= from ? Number(card.rows.Proj[i]) : NaN))
    .filter((v) => Number.isFinite(v) && v > 0);
  return vs.length ? fmt(vs.reduce((a, b) => a + b, 0) / vs.length) : '—';
};
const value = (list, name) => ((list.find((x) => x.name === name) || {}).v || '').replace(/[^\d.]/g, '');

// ---- 1. one matchup final early, the week still in progress ----------------
{
  const r = run('1');
  ok('it boots with a week in progress', !r.boot, r.boot);
  if (!r.boot) {
    const W = r.liveWeek;
    const { done, mid, wait, bye } = r.cards;
    eq(r.errors.length, 0, 'no console errors');
    eq(r.page.week, String(W), 'the page opens on the week in progress, not the one after it');
    ok('which is not called played', new RegExp(`^Week ${W} .*not played yet`).test(r.page.status), r.page.status);
    eq(span(r), `weeks ${W + 1}–14`, 'the priced span starts the week after: the week in progress is locked');
    ok('and the page says so', outToo(r) && new RegExp(`week ${W} is out too`, 'i').test(r.page.note));
    ok('accept-by counts from the week in progress: too late for it, in time for the next',
      new RegExp(`for wk ${W + 1}`).test(r.accept.text) && new RegExp(`too late for ${W}\\b`).test(r.accept.text),
      r.accept.text);
    ok('offers are found and ranked', r.page.trades > 0 && /ranked by your checklist \(tap ✓\), at most two per manager/.test(r.page.count),
      r.page.count);
    // TIM'S CHECKLIST (2026-10-31, "set up the new trade algorithm",
    // js/trade-fit.js, commit 1a3102c) REPLACED the net-increase order of
    // 2026-10-09 in the finder: a deal is kept at +2.0 a week to you or more,
    // rows run by how many of the seven checks they meet (the "✓ n/7" tag),
    // goal-lowering rows below, at most two per manager. This block held the
    // old order ("ranked by net increase", more than three rows, net never
    // rising) and had been red since that day. Same predicate as tr-test's
    // `fitOrdered`, on this stub's rows.
    {
      const tenths = (s) => Math.round(Number(String(s).replace('−', '-').replace('+', '').match(/^-?\d+\.\d/)[0]) * 10);
      const net = r.page.rows.map((t) => tenths(t.gainText) + tenths(t.theirText));
      const fitCount = (t) => { const m = String(t.fit || '').match(/^✓ (\d)\/7$/); return m ? Number(m[1]) : NaN; };
      const lowers = (t) => Number.isFinite(t.goalGain) && t.goalGain < -GUARD_BAND;
      const perManager = [...r.page.rows.reduce((m, t) => m.set(t.partner, (m.get(t.partner) || 0) + 1), new Map()).values()];
      const line = r.page.rows.map((t) => `${t.partner} ${t.fit} ${t.gainText.split('/wk')[0]}${lowers(t) ? ' lowers' : ''}`).join(' | ');
      ok('every offer carries its checklist tag and is worth +2.0 a week to you or more',
        r.page.rows.length === r.page.trades && r.page.rows.length >= 2 &&
        r.page.rows.every((t) => Number.isFinite(fitCount(t)) && tenths(t.gainText) >= 20), line);
      ok('the offers run by the checklist: most checks met first, goal-lowering rows below',
        r.page.rows.every((t, i, a) => {
          if (i === 0) return true;
          const lp = lowers(a[i - 1]) ? 1 : 0;
          const lt = lowers(t) ? 1 : 0;
          return lp < lt || (lp === lt && fitCount(a[i - 1]) >= fitCount(t));
        }), line);
      ok('and no manager has more than two rows', perManager.length > 0 && perManager.every((n) => n <= 2), line);
      // REPLACED, 2026-10-16. Was "and that is a different order from your
      // own gain alone". With no kicker or D/ST offered (Tim, 2026-10-16) the
      // rows this stub keeps net the same or run the same way by either order,
      // and rows of equal net keep the goal's order, so the claim has nothing
      // to stand on here. It is still held in tr-test on the sample league
      // ("NOR the order of your own gain alone"). What this stub can still
      // show is that the order above is a real test: rows of more than one net.
      ok('and the rows are of more than one net increase, so their order means something',
        new Set(net).size > 1, net.map((v) => v / 10).join(' '));
      // AND WHEN THE OFFERS CANNOT BE PLAYED OUT — "The selected week" prices
      // one week, so the goal has nothing to simulate. The list used to fall
      // back to the finder's own order ("Ranked by points").
      // (The ORDER of that list is held in tr-test on the demo league.)
      const L = r.weekMeasure.list;
      ok('on a measure the goal cannot play out, the line still says the checklist order, with why there is no chance column',
        /ranked by your checklist \(tap ✓\), at most two per manager\. No .* yet: /.test(L.count) && !/Ranked by points|ranked by net increase/.test(L.count),
        L.count.slice(0, 220));
      ok('and its rows are tagged and worth +2.0 a week to you as well',
        L.rows.length > 0 && L.rows.every((t) => Number.isFinite(fitCount(t)) && tenths(t.gainText) >= 20),
        L.rows.map((t) => `${t.partner} ${t.fit} ${t.gainText.split('/wk')[0]}`).join(' | '));
    }

    // A finished man: his number IS his score, and the card sets it against
    // the projection as it was.
    ok('a finished man’s glance line is his average over the weeks AHEAD, not his score',
      (done.glance || '').includes(`Proj ${restOf(done, W + 1)}`) && restOf(done, W + 1) !== fmt(r.want.done.act),
      `${done.glance} vs ${restOf(done, W + 1)}`);
    eq(cell(done, 'Proj', W), fmt(r.want.done.proj), 'his card’s Proj cell is the PRE-GAME projection');
    eq(cell(done, 'Act', W), fmt(r.want.done.act), 'and its Act cell his score');
    eq(value(r.weekMeasure.mine, 'Ana QB1'), fmt(r.want.done.act), '“The selected week” values him at his score');
    // A man mid-game, and one still to play.
    eq(cell(mid, 'Proj', W), fmt(r.want.mid.proj), 'a man mid-game keeps his projection');
    eq(cell(mid, 'Act', W), '', 'and his Act cell is blank: a running score is not a result');
    eq(value(r.weekMeasure.his, 'Cy WR1'), fmt(r.want.mid.proj), 'he is valued at the projection, not the running score');
    eq(cell(wait, 'Act', W), '', 'a man still to play has no Act');
    eq(cell(wait, 'Proj', W), fmt(r.want.wait.proj), 'and his projection');
    // The weeks ESPN has closed are untouched.
    eq(cell(done, 'Proj', W - 1), fmt(r.want.last.proj), 'a final week’s Proj cell is as it was');
    ok('and its Act cell is filled', /^\d/.test(cell(done, 'Act', W - 1) || ''), cell(done, 'Act', W - 1));
    // "No game that week" is `done` too, and must not read as a played game.
    eq(cell(bye, 'Proj', r.byeWeek), 'Bye', 'a bye is still a bye');
    eq(cell(bye, 'Act', r.byeWeek), '', 'with no score');
    ok('and the bye week is still priced', r.byeWeek > W && r.byeWeek <= 14 && span(r) === `weeks ${W + 1}–14`);
  }
}

// ---- 2. only a bench man has finished: no matchup score has moved ----------
{
  const r = run('quiet');
  ok('it boots with one bench man finished', !r.boot, r.boot);
  if (!r.boot) {
    const W = r.liveWeek;
    eq(r.errors.length, 0, 'no console errors');
    eq(r.page.week, String(W), 'the page opens on the week in progress');
    eq(span(r), `weeks ${W + 1}–14`, 'a week in which anyone has finished is out of the priced span');
    ok('and the page says so', outToo(r));
    ok('accept-by is too late for it', new RegExp(`too late for ${W}\\b`).test(r.accept.text), r.accept.text);
    eq(cell(r.cards.done, 'Act', W), '', 'a man who has not played has no Act');
    eq(cell(r.cards.done, 'Proj', W), fmt(r.want.done.proj), 'and his projection');
    ok('offers are still found', r.page.trades > 0);
  }
}

// ---- 3. nothing marked: exactly the page as it was -------------------------
{
  const r = run('');
  ok('it boots with nothing marked', !r.boot, r.boot);
  if (!r.boot) {
    const W = r.liveWeek;
    eq(r.errors.length, 0, 'no console errors');
    eq(r.page.week, String(W), 'the page opens on the first unplayed week');
    eq(span(r), `weeks ${W}–14`, 'which is inside the priced span');
    ok('nothing is “out too”', !outToo(r));
    ok('accept-by is in time for it', new RegExp(`for wk ${W}\\b`).test(r.accept.text) && !/too late/.test(r.accept.text),
      r.accept.text);
    eq(cell(r.cards.done, 'Proj', W), fmt(r.want.done.proj), 'a card’s Proj cell is the projection');
    eq(cell(r.cards.done, 'Act', W), '', 'and its Act cell is blank');
    ok('the glance line is his average over the weeks left', (r.cards.done.glance || '').includes(`Proj ${restOf(r.cards.done, W)}`),
      `${r.cards.done.glance} vs ${restOf(r.cards.done, W)}`);
    eq(value(r.weekMeasure.mine, 'Ana QB1'), fmt(r.want.done.proj), '“The selected week” is the projection');
    // ("and no played-week warning" went with the depth map that carried it,
    // 2026-10-18: Tim had it replaced by the All teams proj avg grid.)
  }
}

// ---------------------------------------------------------------------------

if (fails.length) for (const f of fails) console.log('FAIL ' + f);
console.log(`${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
