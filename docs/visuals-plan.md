# More visuals: inventory and what was built (2026-12-09)

Tim, 2026-12-09: "I'd also just like more visuals on representing data and more creative ways to show them. (not necessarily just charts). Virtually anything should have the possibility to be represented by a graph of some sort." (The first half of that ask, Avg marks on graphs, shipped as 9971bf8 + b6d49bd.)

Rules kept: no new formula, metric or model (only numbers a page already prints); nothing removed; a picture sits beside its table or behind a "Table | Graph" switch inside the same box; house inks only (green good, red bad, `--good` blue neutral, the dashed "Avg"); hover/tap cards through `js/pop.js`; 393 px with no scroll inside a box; pictures are marked `data-viz` so `text-audit` counts them as data, like tables. Shared code: `js/mini-viz.js` (pure layout + markup), styles at the end of `css/app.css` ("MINI VISUALS"), suite `tests/test-mini-viz.mjs`.

## Inventory (page → numbers-only spot → the visual for it)

| Page · box | Now | Visual |
|---|---|---|
| Stats · Standings | season totals table | **Weeks**: a bar a week per team (height = points, green won / red lost), league Avg step |
| Stats · Where wins come from | 4-column table | **Diverging bars**, all four columns on one scale |
| Stats · Week by week | heat table | (already colour) — a calendar heat strip would repeat it |
| Schedule · Rest of season | pick list with %; team odds table | **Split bar** under each matchup; **meters** under Playoffs / Bye / Title |
| Schedule · My season | game list with Win %, Title ±, Last ± | meters on Win %, swing bars on ± |
| Playoffs · Team guide | seed chance table; root-for table | **meters** on Chance and Title from there; **swing bars** on root-for columns |
| Playoffs · Teams | Playoffs % / Bye % | meters |
| Players · Available | wire table | **Ladder**: every free agent as a dot on one line a position, your men as rings, Avg mark |
| Analysis · All teams | slot grid | **Lineup build**: each team's lineup as one stacked bar of its slots |
| Analysis · Weekly totals | week grid | **Rank by week** (bump chart off the same scores) |
| Trade · All teams proj avg | slot grid | Lineup build (same builder) |
| Trade · rows | Chance 6% → 10% | before→after slope tick (cell order is read by Trade suites: risky) |
| Trade · Custom, week by week | per-week gain table | diverging bars a week |
| Draft · Steals & misses | pick vs value table | slope pick → finish (Draft is parked: not touched) |
| Home · This week | your matchup numbers | split bar of win chance |
| Players · Taken | owner per player | waffle grid of positions per team |
| Summary · The chart | Record, Luck, Title %, Chance | meters on the % columns |

## Built (the ~8 picked for Tim's own use: trades, waivers, lineups)
1. Stats · Standings → Weeks strips (switch; Table stays the default).
2. Stats · Where wins come from → diverging bars (switch; opens on Graph).
3. Schedule · Rest of season → split bars + meters (inline).
4. Playoffs · Team guide → meters + swing bars (inline).
5. Players · Available → Ladder (switch; Table stays the default).
6. Analysis · All teams → Lineup build (switch).
7. Analysis · Weekly totals → Rank by week (switch).
8. Trade · All teams proj avg → Lineup build (switch).

Status per item and commits: PROGRESS.md "More visuals" line.

## Next ideas (not built)
Schedule My season meters/swings; Playoffs Teams meters; Summary % meters; Home matchup split bar; Trade custom week-by-week diverging bars; Trade Chance slope tick; Taken-players position waffle; Draft steals slope (Draft parked); Player lab already rich.
