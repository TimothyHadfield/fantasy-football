// The dot graphs' ways of analyzing (Tim, 2026-11-30; docs/dot-graphs-plan.md).
// PURE: no page, no storage, no network. js/stats-page.js draws what these say.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tenth = (v) => Math.round(v * 10) / 10;

// ----------------------------------------------------------- the 50% line

/** Below this many team-weeks a fitted line is noise: none is drawn. */
export const WIN_LINE_MIN = 20;

/**
 * The score at which winning becomes more likely than losing: a one-variable
 * logistic fit of the result on the points, solved for P = 50%.
 *
 * @param {Array<{points:number, win:number}>} rows  win: 1, 0, or 0.5 for a tie
 * @returns {{at:number, n:number, clean:boolean, slope:number|null}|null}
 *   `clean` = every win outscored every loss, and `at` is the gap's midpoint.
 */
export function winLine(rows, { min = WIN_LINE_MIN } = {}) {
  const kept = (rows || []).filter((r) => r && isNum(r.points) && isNum(r.win));
  const n = kept.length;
  if (n < min || n < 2) return null;
  const won = kept.filter((r) => r.win > 0.5).map((r) => r.points);
  const lost = kept.filter((r) => r.win < 0.5).map((r) => r.points);
  const tied = kept.filter((r) => r.win === 0.5).map((r) => r.points);
  if (!won.length || !lost.length) return null;
  const topLoss = Math.max(...lost), lowWin = Math.min(...won);
  if (topLoss < lowWin && tied.every((t) => t >= topLoss && t <= lowWin)) {
    return { at: (topLoss + lowWin) / 2, n, clean: true, slope: null };
  }
  // Every loss above every win: the slope runs to minus infinity.
  if (Math.max(...won) < Math.min(...lost)) return null;
  const mean = kept.reduce((s, r) => s + r.points, 0) / n;
  const sd = Math.sqrt(kept.reduce((s, r) => s + (r.points - mean) ** 2, 0) / n);
  if (!(sd > 1e-9)) return null;

  const like = (a, b) => kept.reduce((s, r) => {
    const t = a + b * ((r.points - mean) / sd);
    // log(1 + e^t) without overflow.
    return s + r.win * t - (t > 0 ? t + Math.log1p(Math.exp(-t)) : Math.log1p(Math.exp(t)));
  }, 0);
  let a = 0, b = 0, cur = like(a, b), settled = false;
  for (let k = 0; k < 100 && !settled; k++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    for (const r of kept) {
      const z = (r.points - mean) / sd;
      const p = 1 / (1 + Math.exp(-(a + b * z)));
      const w = p * (1 - p);
      ga += r.win - p; gb += (r.win - p) * z;
      haa += w; hab += w * z; hbb += w * z * z;
    }
    const det = haa * hbb - hab * hab;
    if (!(det > 1e-12)) return null;
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    if (Math.abs(da) + Math.abs(db) < 1e-10) { settled = true; break; }
    // Newton, halved until the likelihood does not fall (it is concave).
    let step = 1, next = like(a + da, b + db);
    while (next < cur - 1e-12 && step > 1e-6) { step /= 2; next = like(a + step * da, b + step * db); }
    a += step * da; b += step * db; cur = next;
  }
  if (!settled || !(b > 1e-9)) return null;
  const at = mean - (a / b) * sd;
  const all = kept.map((r) => r.points);
  if (!(at >= Math.min(...all) && at <= Math.max(...all))) return null;
  return { at, n, clean: false, slope: b / sd };
}

/** `winLine`'s rows from the league's weekly rows, `skip` = the week being played. */
export function winRows(teams, skip = null) {
  const out = [];
  for (const t of teams || []) {
    for (const w of t.weekly || []) {
      if (w.week === skip || !isNum(w.actual) || !isNum(w.oppActual)) continue;
      out.push({ points: w.actual, win: w.tied ? 0.5 : w.won ? 1 : 0 });
    }
  }
  return out;
}

// ------------------------------------------------------- what a week was

export const median = (list) => {
  const v = (list || []).filter(isNum).sort((x, y) => x - y);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/** week -> the league's median score that week. The week being played has none. */
export function weekMedians(teams, skip = null) {
  const by = new Map();
  for (const t of teams || []) {
    for (const w of t.weekly || []) {
      if (w.week === skip || !isNum(w.actual)) continue;
      if (!by.has(w.week)) by.set(w.week, []);
      by.get(w.week).push(w.actual);
    }
  }
  return new Map([...by].map(([w, list]) => [w, median(list)]));
}

export const resultOf = (row) => (!row || !isNum(row.oppActual) ? 'none' : row.tied ? 'tied' : row.won ? 'won' : 'lost');

/** Won under the week's median = lucky; lost over it = unlucky; else fair. */
export function luckOf(row, medians) {
  const m = row && medians ? medians.get(row.week) : null;
  if (!isNum(m) || !isNum(row.oppActual)) return 'none';
  if (row.won && row.actual < m) return 'lucky';
  if (!row.won && !row.tied && row.actual > m) return 'unlucky';
  return 'fair';
}

export function projOf(projected, actual) {
  if (!isNum(projected) || !isNum(actual)) return 'none';
  return actual > projected ? 'beat' : actual < projected ? 'missed' : 'met';
}

/** A game decided by this much or less is close. */
export const CLOSE = 10;
export const closeOf = (row) => (!row || !isNum(row.oppActual) ? 'none'
  : Math.abs(tenth(row.actual - row.oppActual)) <= CLOSE ? 'close' : 'clear');

export const tdGroup = (td) => (!isNum(td) ? 'none' : td >= 3 ? '3' : td > 0 ? String(td) : '0');

/** The share of a score that came from touchdowns; null with no data or no points. */
export function tdShare(tdPts, actual) {
  return isNum(tdPts) && isNum(actual) && actual > 0 ? Math.max(0, Math.min(1, tdPts / actual)) : null;
}
export function shareGroup(td, tdPts, actual) {
  if (!isNum(td)) return 'none';
  if (td === 0) return 'zero';
  const s = tdShare(tdPts, actual);
  return s === null ? 'none' : s >= 0.5 ? 'most' : 'some';
}

/** Change from the preseason figure, two points or more either way. */
export const changeOf = (diff) => (!isNum(diff) ? 'none' : diff >= 2 ? 'up' : diff <= -2 ? 'down' : 'same');

/** The sample league's touchdowns: invented, like every other number on it. */
export function sampleTds(position, actual) {
  if (!isNum(actual)) return null;
  const per = position === 'QB' ? 9 : position === 'K' ? Infinity : position === 'DST' || position === 'D/ST' ? 13 : 10;
  return Math.min(5, Math.max(0, Math.floor(actual / per)));
}

/** Sort a finished list of spread rows. Ties keep the league's order. */
export function sortSpread(rows, by) {
  const sd = (v) => {
    const m = v.reduce((s, x) => s + x, 0) / v.length;
    return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length);
  };
  const avg = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  const key = {
    median: (r) => -r.box.median,
    average: (r) => -avg(r.values),
    steady: (r) => sd(r.values),
    wins: (r) => -r.wins,
  }[by] || ((r) => -r.box.median);
  return rows.map((r, i) => [key(r), i, r]).sort((p, q) => p[0] - q[0] || p[1] - q[1]).map((p) => p[2]);
}

// -------------------------------------------------------------- the choices

const GOOD = '#5ad17a', BAD = '#ff6b6b', GREY = '#8b93a1', WARN = '#e5b84b', BLUE = '#6ea8fe';
const NONE = { key: 'none', label: 'No data', color: GREY };

/** The groups a colouring makes. `hollow` = drawn as a ring, so it reads without colour. */
export const GROUPS = {
  result: [{ key: 'won', label: 'Won', color: GOOD }, { key: 'lost', label: 'Lost', color: BAD, hollow: true },
    { key: 'tied', label: 'Tied', color: GREY }, NONE],
  luck: [{ key: 'lucky', label: 'Lucky win', color: GOOD }, { key: 'unlucky', label: 'Unlucky loss', color: BAD, hollow: true },
    { key: 'fair', label: 'Fair', color: GREY }, { ...NONE, hollow: true }],
  proj: [{ key: 'beat', label: 'Beat', color: GOOD }, { key: 'missed', label: 'Missed', color: BAD, hollow: true },
    { key: 'met', label: 'Met', color: GREY }, { ...NONE, hollow: true }],
  close: [{ key: 'close', label: 'Close', color: WARN }, { key: 'clear', label: 'Not close', color: GREY, hollow: true }, NONE],
  td: [{ key: '0', label: '0 TD', color: '#566074' }, { key: '1', label: '1 TD', color: BLUE },
    { key: '2', label: '2 TD', color: WARN }, { key: '3', label: '3+ TD', color: '#ff5fa2' }, { ...NONE, hollow: true }],
  share: [{ key: 'most', label: 'Half or more', color: '#ff5fa2' }, { key: 'some', label: 'Under half', color: BLUE },
    { key: 'zero', label: 'No TD', color: '#566074' }, { ...NONE, hollow: true }],
  lineup: [{ key: 'start', label: 'Started', color: GOOD }, { key: 'bench', label: 'Bench', color: WARN, hollow: true }],
  change: [{ key: 'up', label: 'Up 2+', color: GOOD }, { key: 'down', label: 'Down 2+', color: BAD, hollow: true },
    { key: 'same', label: 'Within 2', color: GREY }, { ...NONE, hollow: true }],
};

/** Axes and colourings per graph, in menu order; the defaults are the old graphs. */
export const VIEWS = {
  teams: {
    axes: { proj: 'Projected', actual: 'Actual', opp: 'Opponent', margin: 'Margin', miss: 'Proj miss', bench: 'Bench pts', week: 'Week' },
    colours: { none: 'None', team: 'Team', week: 'Week', result: 'Result', luck: 'Luck', proj: 'vs proj', close: 'Close' },
    x: 'proj', y: 'actual', colour: 'none',
  },
  players: {
    axes: { proj: 'Projected', actual: 'Actual', td: 'TDs', notd: 'No-TD pts', miss: 'Proj miss', avg: 'Average', week: 'Week' },
    colours: { none: 'None', position: 'Position', team: 'Team', week: 'Week', td: 'TDs', share: 'TD share', proj: 'vs proj', lineup: 'Lineup', result: 'Result' },
    x: 'proj', y: 'actual', colour: 'none',
  },
  preNow: {
    axes: { pre: 'Preseason', avg: 'Season', rest: 'Rest', diff: 'Change' },
    colours: { position: 'Position', team: 'Team', change: 'Change' },
    x: 'pre', y: 'avg', colour: 'position',
  },
};

/** The spread's four controls, first = default. */
export const SPREAD = {
  show: { boxes: 'Boxes', dots: 'Dots' },
  scores: { own: 'Own', opp: 'Opponent' },
  colour: { team: 'Team', result: 'Result', luck: 'Luck', proj: 'vs proj', week: 'Week' },
  sort: { median: 'Median', average: 'Mean', steady: 'Steady', wins: 'Wins' },
};

/** What is drawn for whole numbers is nudged off its line: week and TDs. */
export const WHOLE = new Set(['week', 'td']);

/** Choosing the other axis's choice swaps the two, so they are never the same. */
export function chooseAxis(now, which, value) {
  const other = which === 'x' ? 'y' : 'x';
  return now[other] === value ? { ...now, [which]: value, [other]: now[which] } : { ...now, [which]: value };
}

const SAME_SCALE = [new Set(['proj', 'actual', 'avg', 'opp']), new Set(['pre', 'avg', 'rest'])];
// Pairs where one number is worked out from the other: a fitted line is arithmetic.
const MADE_OF = new Set(['actual|miss', 'miss|proj', 'actual|margin', 'margin|opp', 'actual|notd', 'notd|td',
  'avg|diff', 'diff|pre', 'actual|bench']);

/** Which lines and numbers mean something for this pair of axes. */
export function lineRules(graph, x, y) {
  const pair = [x, y].sort().join('|');
  const set = graph === 'preNow' ? SAME_SCALE[1] : SAME_SCALE[0];
  return {
    perfect: set.has(x) && set.has(y),
    off: (x === 'proj' && y === 'actual') || (x === 'pre' && y === 'avg'),
    fit: !MADE_OF.has(pair),
    perfectLabel: pair === 'actual|proj' ? 'Perfect projection' : pair === 'avg|pre' ? 'No change' : 'Equal',
  };
}

/** A dot's nudge along a whole-number axis, -0.3..0.3, the same on every draw. */
export function nudge(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (((h >>> 0) % 1000) / 999 - 0.5) * 0.6;
}

/** One dot's numbers, by axis. `row` is the team's week; `bench` the points left there. */
export function teamAxis(key, row, bench = null) {
  switch (key) {
    case 'proj': return isNum(row.projected) && row.projected > 0 ? row.projected : null;
    case 'actual': return isNum(row.actual) ? row.actual : null;
    case 'opp': return isNum(row.oppActual) ? row.oppActual : null;
    case 'margin': return isNum(row.actual) && isNum(row.oppActual) ? tenth(row.actual - row.oppActual) : null;
    case 'miss': return isNum(row.projected) && row.projected > 0 && isNum(row.actual) ? row.actual - row.projected : null;
    case 'bench': return isNum(bench) ? bench : null;
    case 'week': return row.week;
    default: return null;
  }
}

/** A player-week's numbers, by axis. A missing touchdown count is null, never 0. */
export function playerAxis(key, p) {
  switch (key) {
    case 'proj': return isNum(p.proj) ? p.proj : null;
    case 'actual': return isNum(p.actual) ? p.actual : null;
    case 'td': return isNum(p.td) ? p.td : null;
    case 'notd': return isNum(p.td) && isNum(p.tdPts) && isNum(p.actual) ? p.actual - p.tdPts : null;
    case 'miss': return isNum(p.proj) && isNum(p.actual) ? p.actual - p.proj : null;
    case 'avg': return isNum(p.avg) ? p.avg : null;
    case 'week': return p.week;
    default: return null;
  }
}

/** Does this choice need the touchdown counts? */
export const needsTds = (v) => [v.x, v.y].some((k) => k === 'td' || k === 'notd') || v.colour === 'td' || v.colour === 'share';
