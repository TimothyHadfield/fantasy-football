// THE PLAYER MENU on the Players page (Tim, 2026-12-01). The page hands in
// `ctx`, its own functions, so every number here is the one its tables and
// cards print; the arithmetic that is new is js/player-detail.js. Nothing is
// read here: `ctx.open()` / `ctx.askWeeks()` are the page's own purchases.

import * as D from './player-detail.js';
import { wirePops, hidePop } from './pop.js';
import { trendSvg, linesSvg, niceScale } from './player-history.js';
import { ordinal } from './heat.js';
import { refLine, refLabel, meanOf } from './charts.js';

const DASH = '—';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f1 = (v) => (v === null || v === undefined ? DASH : D.round1(v).toFixed(1));
const signed = (v) => (v === null ? DASH : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`);
const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const posName = (p) => (p === 'DST' ? 'D/ST' : p);

const TABS = [['weeks', 'Weeks'], ['proj', 'Proj history'], ['score', 'Scoring'], ['rank', 'Ranks']];

// `low`: a smaller number is the better one. `signed`: prints its sign.
export const CATEGORIES = [
  { key: 'pts', label: 'Season points' },
  { key: 'avg', label: 'Points per game' },
  { key: 'proj', label: 'Rest of season proj' },
  { key: 'value', label: 'Value' },
  { key: 'po', label: 'Playoff proj' },
  { key: 'wk', label: 'This week’s proj' },
  { key: 'start', label: 'Start avg' },
  { key: 'vs', label: 'Score vs proj', signed: true },
  { key: 'swing', label: 'Consistency', low: true, word: 'weekly swing' },
];

let ctx = null;
let el = null;
const at = { id: null, tab: 'weeks', cat: 'avg', group: 'pos', back: null, scroll: 0, after: null, pushed: false, cards: new Map() };

export const isOpen = () => at.id !== null;

// ------------------------------------------------------------ opening, closing

function build() {
  if (el) return;
  el = document.createElement('div');
  el.id = 'playerDetail';
  el.className = 'pd';
  el.hidden = true;
  el.innerHTML = '<div class="pd-card" role="dialog" aria-modal="true" aria-labelledby="pdName"></div>';
  document.body.appendChild(el);
  wirePops(el, { selector: '.pd-hit', card: (x) => at.cards.get(x.getAttribute('data-k')) || null });
  wirePops(el, { selector: '.pa-pt, .pa-wk', card: (x) => ctx.histCard(x, at.hist) });
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target.closest('[data-pd-close]')) return void close();
    const tab = e.target.closest('button[data-tab]');
    if (tab) { at.tab = tab.dataset.tab; return void draw(); }
    const cat = e.target.closest('button[data-cat]');
    if (cat) { at.cat = cat.dataset.cat; draw(); return; }
    if (e.target.closest('[data-pd-list]')) {
      e.preventDefault();
      const id = at.id;
      close(() => ctx.jump(id));
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.id === 'pdCat') at.cat = e.target.value;
    else if (e.target.id === 'pdGroup') at.group = e.target.value;
    else return;
    draw();
  });
  document.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') return void close();
    if (e.key !== 'Tab') return;
    const all = [...el.querySelectorAll('button, a[href], select, [tabindex="0"]')];
    const first = all[0];
    const last = all[all.length - 1];
    if (!all.includes(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('popstate', () => { if (isOpen()) shut(); });
    window.addEventListener('resize', () => { if (isOpen()) draw(); });
  }
}

/** Open a man's menu. `from`: the element focus goes back to. */
export function open(id, page, from = null) {
  ctx = page;
  if (!ctx.man(id)) return false;
  build();
  hidePop();
  if (!isOpen()) {
    at.back = from;
    at.backRow = from && from.closest ? { table: from.closest('table'), row: from.closest('tr') && from.closest('tr').getAttribute('data-player') } : null;
    at.scroll = window.scrollY || 0;
    at.pushed = false;
    try {
      window.history.pushState({ ...(window.history.state || {}), pd: id }, '');
      at.pushed = true;
    } catch { /* no history here: Close and Escape still work */ }
  }
  at.id = id;
  at.tab = 'weeks';
  at.cat = 'avg';
  at.group = 'pos';
  el.hidden = false;
  document.documentElement.classList.add('pd-open');
  el.scrollTop = 0;
  ctx.open(id);
  draw();
  const h = el.querySelector('#pdName');
  if (h && h.focus) h.focus({ preventScroll: true });
  return true;
}

/** Close: through the browser's Back, so one press of Back never lands on a closed menu. */
export function close(after = null) {
  if (!isOpen()) return;
  at.after = after;
  if (at.pushed) { window.history.back(); return; }
  shut();
}

function shut() {
  const { back, backRow, scroll, after } = at;
  at.id = null;
  at.after = null;
  hidePop();
  el.hidden = true;
  el.querySelector('.pd-card').innerHTML = '';
  document.documentElement.classList.remove('pd-open');
  if (window.scrollTo && Math.abs((window.scrollY || 0) - scroll) > 1) window.scrollTo(0, scroll);
  // The table may have been drawn again meanwhile: the same man's name in it.
  let to = back && back.isConnected ? back : null;
  if (!to && backRow && backRow.table && backRow.row) to = backRow.table.querySelector(`tr[data-player="${backRow.row}"] a.pref`);
  if (to && to.focus) { to.focus({ preventScroll: true }); hidePop(); }
  if (after) after();
}

// ------------------------------------------------------------------- the parts

/** A season of finished weeks as `weekOf` rows, the week in play last once their game is over. */
const rowsFor = (m) => ctx.weeks().filter((w) => ctx.isOver(m, w)).map((week) => ({ week, ...D.weekOf(ctx.game(m, week)) }));

const card = (k, spec) => { at.cards.set(k, spec); return `class="pd-hit" data-k="${k}" tabindex="0" role="img"`; };
const width = () => Math.min(820, Math.max(240, (el.querySelector('.pd-card').clientWidth || 390) - (window.innerWidth <= 760 ? 28 : 44)));

function weeksHtml(m) {
  const said = { bye: 'Bye', out: 'Did not play', unread: ctx.loading(m) ? 'Reading' : DASH, noscore: DASH };
  let next = false;
  const trs = ctx.weeks().map((week) => {
    const g = ctx.isOver(m, week) ? D.weekOf(ctx.game(m, week)) : null;
    const opp = ctx.opponent(m, week);
    const po = ctx.isPlayoff(week) ? ' <small>PO</small>' : '';
    const head = `<td class="name">${week}${po}</td>`;
    if (g) {
      if (g.kind === 'bye') return `<tr>${head}<td class="left">Bye</td><td>${DASH}</td><td>${DASH}</td><td>${DASH}</td></tr>`;
      const score = g.kind === 'game' ? f1(g.act) : `<small>${said[g.kind]}</small>`;
      return `<tr>${head}<td class="left">${esc(opp || DASH)}</td><td>${f1(g.proj)}</td><td>${score}</td>` +
        `<td class="${tone(g.diff)}">${signed(g.diff)}</td></tr>`;
    }
    const f = ctx.ahead(m, week);
    const cls = next ? '' : ' class="next"';
    next = true;
    if (f.kind === 'bye') return `<tr${cls}>${head}<td class="left">Bye</td><td>${DASH}</td><td></td><td></td></tr>`;
    const v = f.kind === 'num' ? `${f.est ? '~' : ''}${f1(f.v)}` : f.kind === 'wait' ? '<small>·</small>' : f.mark ? `<small>${esc(f.mark)}</small>` : DASH;
    return `<tr${cls}>${head}<td class="left">${esc(opp || DASH)}</td><td>${v}</td><td></td><td></td></tr>`;
  }).join('');
  return '<table class="pd-weeks"><thead><tr><th class="name">Wk</th><th class="left">Opp</th><th>Proj</th><th>Score</th><th>Diff</th></tr></thead>' +
    `<tbody>${trs}</tbody></table>`;
}

function projHtml(m) {
  at.hist = null;
  if (ctx.isDemo()) return '<p class="pd-note">Sample data has no saved projections.</p>';
  const { hist, note, from, to } = ctx.history(m);
  at.hist = hist;
  const w = width();
  const line = note ? `<p class="pd-note">${esc(note)}</p>` : '';
  if (!hist.points.length && !hist.lines.length) return line;
  // No week they project has a number (out, then a bye): no graph, so no heading for it.
  const lines = hist.lines.some((l) => l.pts.some((x) => x.proj !== null)) ? linesSvg(hist.lines, { width: w, height: 210 }) : '';
  return `${line}<h3>Future proj by week</h3><div class="pd-chart">${trendSvg(hist.points, { width: w, height: 210, fromWeek: from, toWeek: to })}</div>` +
    (lines ? `<h3>Each week’s proj over time</h3><div class="pd-chart">${lines}</div>` +
    '<p class="panel-note pa-key"><span class="pa-ramp" aria-hidden="true"></span> red = oldest saved week, green = now</p>' : '');
}

const tile = (label, value, small = '') => `<div class="pd-tile"><span>${label}</span><b>${value}</b>${small ? ` <small>${small}</small>` : ''}</div>`;

function scoreHtml(m) {
  const rows = rowsFor(m);
  const s = D.scoringOf(rows);
  if (!s.n) return `<p class="pd-note">${ctx.loading(m) ? 'Reading the finished weeks…' : 'No games held.'}</p>`;
  const td = ctx.touchdowns(m, rows.filter((r) => r.kind === 'game').map((r) => r.week));
  const g = ctx.glance(m);
  const start = ctx.startText(m);
  const tiles = [
    tile('Points per game', f1(g.avg)),
    tile('Season points', f1(s.total)),
    tile('Start avg', esc(start)),
    tile('Best', f1(s.best.act), `wk ${s.best.week}`),
    tile('Worst', f1(s.worst.act), `wk ${s.worst.week}`),
    tile('Weekly swing', s.swing === null ? DASH : `±${f1(s.swing)}`),
    tile('Score vs proj', s.vsProj === null ? DASH : signed(s.vsProj), s.vsProj === null ? '' : `${f1(s.act)} / ${f1(s.proj)}`),
    tile('Beat proj', s.missed ? `${s.beat} of ${s.missed}` : DASH),
    tile('Touchdowns', td ? String(td.td) : DASH, td && td.games < s.n ? `in ${td.games} of ${s.n} games` : ''),
    tile('Games', String(s.n)),
  ].join('');
  const gap = !s.known ? `<p class="pd-note">${ctx.loading(m) ? 'Still reading some weeks.' : 'Some weeks could not be read.'}</p>` : '';
  return `<div class="pd-tiles">${tiles}</div>${gap}<h3>Each game</h3><div class="pd-chart">${gamesSvg(rows)}</div>` +
    `<p class="pd-note">Bar = score, white line = proj</p><h3>Spread</h3><div class="pd-chart">${spreadSvg(rows, s)}</div>`;
}

function gamesSvg(rows) {
  const w = width(), h = 190, L = 30, R = 8, T = 8, B = 20;
  const vals = rows.flatMap((r) => [r.act, r.proj]).filter((v) => v !== null);
  const { top, ticks } = niceScale(Math.max(...vals));
  const low = Math.min(0, ...vals);
  const bottom = low < 0 ? -Math.ceil(-low / 5) * 5 : 0;
  const y = (v) => T + ((top - v) / (top - bottom)) * (h - T - B);
  const step = (w - L - R) / rows.length;
  const bw = Math.min(24, step * 0.62);
  const avg = meanOf(rows.filter((r) => r.kind === 'game').map((r) => r.act));
  let g = [...(bottom ? [bottom] : []), ...ticks].map((t) => `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text x="${L - 5}" y="${(y(t) + 3.5).toFixed(1)}" text-anchor="end">${t}</text>`).join('');
  rows.forEach((r, i) => {
    const cx = L + step * (i + 0.5);
    let body = `<rect class="hit" x="${(cx - step / 2).toFixed(1)}" y="${T}" width="${step.toFixed(1)}" height="${h - T - B}"/>`;
    if (r.act !== null) {
      const a = y(Math.max(0, r.act)), b = y(Math.min(0, r.act));
      body += `<rect class="bar" x="${(cx - bw / 2).toFixed(1)}" y="${a.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, b - a).toFixed(1)}" rx="2"/>`;
    }
    if (r.proj !== null) body += `<line class="tick" x1="${(cx - bw / 2 - 2).toFixed(1)}" x2="${(cx + bw / 2 + 2).toFixed(1)}" y1="${y(r.proj).toFixed(1)}" y2="${y(r.proj).toFixed(1)}"/>`;
    const word = { bye: 'Bye', out: 'Did not play', unread: 'Not read', noscore: 'No score' }[r.kind];
    const spec = { title: `Week ${r.week}`, rows: [{ label: 'Proj', value: r.proj }, { label: 'Score', value: word || r.act }].map((x) => ({ ...x, value: x.value ?? DASH })), ...(r.diff === null ? {} : { total: { label: 'Diff', value: signed(r.diff) } }), ...(avg === null ? {} : { foot: `His avg ${f1(avg)} a game` }) };
    g += `<g ${card(`g${r.week}`, spec)} aria-label="Week ${r.week}: ${word || f1(r.act)}">${body}</g>` +
      `<text x="${cx.toFixed(1)}" y="${h - 6}" text-anchor="middle">${r.week}</text>`;
  });
  // His average over the games he played: the site's dashed line, over the bars.
  if (avg !== null) g += refLine(L, y(avg), w - R, y(avg), 'ff-ref pd-avg') + refLabel(w - R - 2, y(avg) - 4, `Avg ${f1(avg)}`, 'end');
  return `<svg class="pd-svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="group" aria-label="Score and projection in each finished week">${g}</svg>`;
}

function spreadSvg(rows, s) {
  const games = rows.filter((r) => r.kind === 'game');
  const w = width(), h = 92, L = 14, R = 14, base = 58;
  const lo = Math.floor(Math.min(0, ...games.map((r) => r.act)) / 5) * 5;
  const { top, ticks } = niceScale(Math.max(...games.map((r) => r.act)));
  const x = (v) => L + ((v - lo) / (top - lo)) * (w - L - R);
  let g = [...(lo ? [lo] : []), ...ticks].map((t) => `<line class="grid" x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="6" y2="${base + 12}"/><text x="${x(t).toFixed(1)}" y="${h - 8}" text-anchor="middle">${t}</text>`).join('');
  if (s.box) {
    g += `<rect class="box" x="${x(s.box.q1).toFixed(1)}" y="${base - 34}" width="${Math.max(1, x(s.box.q3) - x(s.box.q1)).toFixed(1)}" height="44" rx="3"/>` +
      `<line class="tick" x1="${x(s.box.median).toFixed(1)}" x2="${x(s.box.median).toFixed(1)}" y1="${base - 34}" y2="${base + 10}"/>`;
  }
  // His average game: a dashed tick across the dots' band, named above it.
  const avg = meanOf(games.map((r) => r.act));
  if (avg !== null) {
    g += refLine(x(avg), 4, x(avg), base + 12, 'ff-ref pd-avg') +
      refLabel(Math.min(w - R - 2, x(avg) + 3), 12, 'Avg', x(avg) > w - R - 24 ? 'end' : 'start');
  }
  const put = [];
  for (const r of [...games].sort((a, b) => a.act - b.act)) {
    const cx = x(r.act);
    const up = put.filter((p) => Math.abs(p - cx) < 9).length;
    put.push(cx);
    const cy = base - (up % 5) * 8;
    g += `<g ${card(`s${r.week}`, { title: `Week ${r.week}`, rows: [{ label: 'Score', value: r.act }], ...(avg === null ? {} : { foot: `His avg ${f1(avg)} a game` }) })} aria-label="Week ${r.week}: ${f1(r.act)}"><circle class="hit" cx="${cx.toFixed(1)}" cy="${cy}" r="10"/><circle class="dot" cx="${cx.toFixed(1)}" cy="${cy}" r="4.5"/></g>`;
  }
  const what = s.box ? '<p class="pd-note">Box = middle half of games, line = median, dashed = average</p>' : '';
  return `<svg class="pd-svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="group" aria-label="Every game’s score">${g}</svg>${what}`;
}

// --------------------------------------------------------------------- ranks

/** One man's number in a category, rounded as printed, or null. */
export function figure(key, m, memo) {
  const num = (v) => D.round1(typeof v === 'number' ? v : null);
  if (key === 'avg') { const v = num(ctx.glance(m).avg); return v === 0 ? null : v; }
  if (key === 'proj') return num(ctx.restProj(m));
  if (key === 'value') return num(ctx.value(m));
  if (key === 'po') return num(ctx.playoffProj(m));
  if (key === 'wk') return num(ctx.weekProj(m));
  if (key === 'start') return num(ctx.start(m));
  let s = memo.get(m.p.playerId);
  if (!s) { s = D.scoringOf(rowsFor(m)); memo.set(m.p.playerId, s); }
  if (key === 'pts') return s.total;
  if (key === 'vs') return s.vsProj;
  return s.swing;
}

function groups(m) {
  const pos = posName(m.p.position);
  return [['pos', pos, (x) => x.p.position === m.p.position], ['all', 'All positions', () => true],
    ['rostered', `Rostered ${pos}`, (x) => !x.wire && x.p.position === m.p.position],
    ...(ctx.startersKnown() ? [['start', `Starting ${pos}`, (x) => x.p.position === m.p.position && ctx.starts(x)]] : [])];
}

function rankHtml(m) {
  const gs = groups(m);
  const g = gs.find((x) => x[0] === at.group) || gs[0];
  const people = ctx.people();
  const mine = people.find((x) => String(x.p.playerId) === String(at.id));
  const inIt = Boolean(mine && g[2](mine));
  // Someone outside the group is placed among it.
  const set = people.filter((x) => g[2](x) || x === mine);
  const memo = new Map();
  const table = CATEGORIES.map((c) => {
    const rows = set.map((x) => ({ m: x, v: figure(c.key, x, memo) })).filter((r) => r.v !== null);
    const own = rows.find((r) => r.m === mine);
    return { c, rows, v: own ? own.v : null, place: own ? D.placeOf(rows.map((r) => r.v), own.v, c.low) : null };
  });
  const now = table.find((t) => t.c.key === at.cat) || table[1];
  const say = (c, v) => (v === null ? DASH : c.signed ? signed(v) : c.low ? `±${f1(v)}` : f1(v));
  const pick = (id, label, opts, on) => `<label><span class="ctl-label">${label}</span><select id="${id}">${opts.map(([k, l]) =>
    `<option value="${k}"${k === on ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  const name = m.p.name;
  const place = now.place
    ? `<b>${ordinal(now.place.rank)}</b> of ${now.place.n}${now.place.tied ? ', tied' : ''}` +
      `${now.place.pct === null ? '' : ` · ${ordinal(Math.round(now.place.pct))} percentile`}`
    : `${DASH}`;
  const why = now.place ? '' : ctx.loading(m) ? ' Still reading weeks.' : ` No ${esc(now.c.label.toLowerCase())} for ${esc(name)}.`;
  const outside = !inIt ? `<p class="pd-note">${esc(name)} is not in this group: shown where they would rank.</p>` : '';
  const trs = table.map((t) => `<tr${t.c.key === now.c.key ? ' class="on"' : ''}><td class="name"><button type="button" data-cat="${t.c.key}">${t.c.label}</button></td>` +
    `<td>${say(t.c, t.v)}</td><td>${t.place ? `${ordinal(t.place.rank)} <small class="muted">of ${t.place.n}</small>` : DASH}</td>` +
    `<td>${t.place && t.place.pct !== null ? ordinal(Math.round(t.place.pct)) : DASH}</td></tr>`).join('');
  return `<div class="pd-picks">${pick('pdCat', 'Category', CATEGORIES.map((c) => [c.key, c.label]), now.c.key)}` +
    `${pick('pdGroup', 'Compare with', gs, g[0])}</div>` +
    `<p class="pd-place">${place}${why}</p>${outside}<div class="pd-chart">${bellSvg(now, name, say)}</div>` +
    `<table class="pd-all"><thead><tr><th class="name">Category</th><th>Number</th><th>Rank</th><th>Percentile</th></tr></thead><tbody>${trs}</tbody></table>`;
}

function bellSvg(t, name, say) {
  const d = D.distribution(t.rows.map((r) => r.v));
  if (!d) return '';
  const w = width(), h = 220, L = 12, R = 12, T = 30, base = h - 34;
  const x = (v) => L + ((v - d.lo) / (d.hi - d.lo)) * (w - L - R);
  let g = `<line class="grid" x1="${L}" x2="${w - R}" y1="${base}" y2="${base}"/>`;
  const names = (rs) => rs.slice().sort((a, b) => b.v - a.v).slice(0, 8).map((r) => ({ label: r.m.p.name, value: say(t.c, r.v) }));
  if (d.bars) {
    const top = Math.max(...d.bars.map((b) => b.n), ...d.curve.map((p) => p.y));
    const y = (n) => base - (n / top) * (base - T);
    d.bars.forEach((b, i) => {
      if (!b.n) return;
      const inBar = t.rows.filter((r) => Math.floor(r.v / d.width + 1e-9) === Math.round(b.from / d.width));
      const x0 = x(b.from), x1 = x(b.to);
      const spec = { title: `${f1(b.from)} to ${f1(b.to)}`, sub: `${b.n} of ${d.n}`, rows: names(inBar), ...(b.n > 8 ? { foot: `and ${b.n - 8} more` } : {}) };
      g += `<g ${card(`b${i}`, spec)} aria-label="${b.n} at ${f1(b.from)} to ${f1(b.to)}"><rect class="hit" x="${x0.toFixed(1)}" y="${T}" width="${(x1 - x0).toFixed(1)}" height="${base - T}"/>` +
        `<rect class="bar" x="${(x0 + 1).toFixed(1)}" y="${y(b.n).toFixed(1)}" width="${Math.max(1, x1 - x0 - 2).toFixed(1)}" height="${(base - y(b.n)).toFixed(1)}" rx="2"/></g>`;
    });
    g += `<path class="curve" pointer-events="none" d="${d.curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join('')}"/>`;
  } else {
    const put = new Map();
    t.rows.slice().sort((a, b) => a.v - b.v).forEach((r, i) => {
      const up = put.get(r.v) || 0;
      put.set(r.v, up + 1);
      g += `<g ${card(`d${i}`, { title: r.m.p.name, rows: [{ label: t.c.label, value: say(t.c, r.v) }] })} aria-label="${esc(r.m.p.name)} ${say(t.c, r.v)}">` +
        `<circle class="hit" cx="${x(r.v).toFixed(1)}" cy="${base - 8 - up * 12}" r="11"/><circle class="dot${String(r.m.p.playerId) === String(at.id) ? ' me' : ''}" cx="${x(r.v).toFixed(1)}" cy="${base - 8 - up * 12}" r="5"/></g>`;
    });
  }
  // The group's average (the footer's number) as the site's dashed line.
  if (d.sd !== null && Number.isFinite(d.mean)) {
    const ax = x(d.mean);
    g += refLine(ax, T, ax, base, 'ff-ref pd-avg') +
      refLabel(ax > w - 40 ? ax - 3 : ax + 3, T + 9, 'Avg', ax > w - 40 ? 'end' : 'start');
  }
  if (t.v !== null) {
    const cx = x(t.v);
    const side = cx < w * 0.2 ? ['start', cx - 2] : cx > w * 0.8 ? ['end', cx + 2] : ['middle', cx];
    g += `<line class="mine" pointer-events="none" x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${T - 8}" y2="${base}"/>` +
      `<text class="me" x="${side[1].toFixed(1)}" y="14" text-anchor="${side[0]}">${esc(name)} ${say(t.c, t.v)}</text>`;
  }
  const ends = [d.lo, (d.lo + d.hi) / 2, d.hi];
  ends.forEach((v, i) => { g += `<text x="${x(v).toFixed(1)}" y="${base + 15}" text-anchor="${['start', 'middle', 'end'][i]}">${t.c.signed ? signed(D.round1(v)) : f1(v)}</text>`; });
  const foot = d.sd === null ? `${d.n} player${d.n === 1 ? '' : 's'}`
    : `${d.n} players · average ${t.c.signed ? signed(D.round1(d.mean)) : f1(d.mean)} · SD ${f1(d.sd)}`;
  g += `<text x="${w / 2}" y="${h - 3}" text-anchor="middle">${foot}${t.c.low ? ' · left is steadier' : ''}</text>`;
  return `<svg class="pd-svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(t.c.label)}: where they sit in the group">${g}</svg>`;
}

// ------------------------------------------------------------------- the paint

/** Draw, or draw again as weeks land. Scroll and focus stay where they were. */
export function draw() {
  if (!isOpen()) return;
  const m = ctx.man(at.id);
  if (!m) return;
  if (at.tab !== 'proj') ctx.askWeeks(at.tab === 'rank' ? ctx.people() : [m]);
  const box = el.querySelector('.pd-card');
  const keep = el.scrollTop;
  const a = document.activeElement;
  const key = a && el.contains(a)
    ? a.id ? `#${a.id}` : ['tab', 'cat', 'k', 'pdClose', 'pdList'].map((k) => {
      const n = `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      return a.hasAttribute(n) ? `[${n}="${a.getAttribute(n)}"]` : null;
    }).find(Boolean) : null;
  // A preview open on a mark about to be drawn again would be left pointing at nothing.
  const body = { weeks: weeksHtml, proj: projHtml, score: scoreHtml, rank: rankHtml }[at.tab];
  at.cards = new Map();
  const { p } = m;
  const team = p.proTeam ? ` ${p.proTeam}` : '';
  const owner = ctx.owner(m);
  const trade = ctx.tradeHref(m);
  const html = `<div class="pd-head"><h2 id="pdName" tabindex="-1">${esc(p.name)} <small>${esc(posName(p.position))}${esc(team)} · ${esc(owner)}</small>${ctx.injury(m)}</h2>` +
    '<button type="button" class="pd-x" data-pd-close="">Close</button></div>' +
    `<div class="pd-line">${ctx.glanceHtml(m)}<span class="pd-links"><a href="waivers.html?player=${esc(p.playerId)}" data-pd-list="">${ctx.listed(at.id) ? 'Hide row' : 'Show in list'}</a>` +
    `${trade ? `<a href="${esc(trade)}">Trade</a>` : ''}</span></div>` +
    `<div class="segmented pd-tabs">${TABS.map(([k, l]) => `<button type="button" data-tab="${k}"${k === at.tab ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"'}>${l}</button>`).join('')}</div>` +
    `<div class="pd-body">${body(m)}</div>`;
  if (html === at.html && box.innerHTML) return;
  at.html = html;
  hidePop();
  box.innerHTML = html;
  el.scrollTop = keep;
  if (key) { const to = el.querySelector(key); if (to && to.focus && to !== document.activeElement) to.focus({ preventScroll: true }); }
}
