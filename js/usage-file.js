// THE NIGHTLY USAGE FILE (data/usage-2026.json), read one way for the site.
//
// ESPN has no snaps, air yards, target share or red-zone numbers, so a nightly
// GitHub Action (tools/build-usage.py, .github/workflows/usage-data.yml) slims
// nflverse's public files into one small file keyed by ESPN player id. This
// module fetches it once and answers lookups. No DOM. Shape and field meanings:
// docs/usage-file-notes.md. Any page that shows these numbers shows `credit`.
//
//   const u = await loadUsage();          // null if the file can't be read
//   u.player(4430807)                     // { id, name, pos, weeks: [{ w, team, snp, sp, ... }] }
//   u.week(4430807, 12)                   // one decoded week, or null
//   u.team('ATL', 12)                     // every skill player on ATL that week
//   u.asOf, u.season, u.weeks, u.credit

export const USAGE_URL = 'data/usage-2026.json';

// Stored compactly; decoded to plain numbers here. Shares come out as 0..1.
const SCALE = { sp: 100, ts: 1000, ays: 1000 };

function decodeRow(cols, teams, row) {
  const out = {};
  cols.forEach((c, i) => {
    let v = i < row.length ? row[i] : 0;    // a cut-off tail means 0
    if (c === 'tm') { out.team = v == null ? null : teams[v] ?? null; return; }
    if (v != null && SCALE[c]) v = v / SCALE[c];
    out[c] = v;
  });
  return out;
}

/** Turns the parsed file into lookups. Pure: no fetch, no DOM. */
export function decodeUsage(doc) {
  if (!doc || !doc.players || !Array.isArray(doc.cols)) return null;
  const { cols, teams = [] } = doc;
  const cache = new Map();
  const player = (id) => {
    const key = String(id);
    if (cache.has(key)) return cache.get(key);
    const p = doc.players[key];
    const got = p ? { id: Number(key), name: p.n, pos: p.p, weeks: p.w.map((r) => decodeRow(cols, teams, r)) } : null;
    cache.set(key, got);
    return got;
  };
  let byTeam = null;  // "ATL|12" -> [{ id, name, pos, ...week }]
  const team = (abbr, w) => {
    if (!byTeam) {
      byTeam = new Map();
      for (const id of Object.keys(doc.players)) {
        const p = player(id);
        for (const wk of p.weeks) {
          if (!wk.team) continue;
          const k = `${wk.team}|${wk.w}`;
          if (!byTeam.has(k)) byTeam.set(k, []);
          byTeam.get(k).push({ id: p.id, name: p.name, pos: p.pos, ...wk });
        }
      }
    }
    return byTeam.get(`${abbr}|${w}`) || [];
  };
  return {
    season: doc.season,
    asOf: doc.asOf,
    weeks: doc.weeks || [],
    credit: doc.credit,
    ids: () => Object.keys(doc.players).map(Number),
    player,
    week: (id, w) => player(id)?.weeks.find((x) => x.w === Number(w)) || null,
    team,
  };
}

let pending = null;

/** Fetches the file once per page; later calls share the same answer. */
export function loadUsage(url = USAGE_URL, fetchImpl = globalThis.fetch) {
  if (!pending) {
    pending = Promise.resolve()
      .then(() => fetchImpl(url))
      .then((r) => (r && r.ok ? r.json() : null))
      .then(decodeUsage)
      .catch(() => null);
  }
  return pending;
}

/** Tests only: forget the cached fetch. */
export function _resetUsage() { pending = null; }
