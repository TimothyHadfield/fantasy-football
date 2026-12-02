# Player usage data: research (2026-12-01)

Research only. Nothing built. Every number below was **measured** on 2026-12-01 by fetching the real URL, unless marked *reasoned*.

## Recommendation

Read carries, rushing yards, receptions, targets, receiving yards, YAC and first downs **straight from ESPN** (already in the `kona_player_info` lines the site fetches), and add **one scheduled GitHub Action** that turns nflverse's weekly player stats + snap counts + play-by-play into a ~40 KB-gzipped `data/usage-2026.json` keyed by ESPN id, for snaps / snap share / air yards / target share / red-zone touches.

## Sources compared

| Source | Usage fields | Browser CORS from github.io | Cadence | Size | License / terms |
|---|---|---|---|---|---|
| **ESPN fantasy API** (`lm-api-reads.fantasy.espn.com`, `kona_player_info`) | carries, rush yds, YPC, rush 1st downs, receptions, targets, rec yds, YAC, yds/rec, rec 1st downs, fumbles, games played. **No snaps, no air yards, no target share, no red zone, no routes.** | Yes: `Access-Control-Allow-Origin: https://timothyhadfield.github.io` + `Allow-Credentials: true` | live during games; one request = one week | ~12 KB per player per week (raw entry) | unofficial, undocumented; already used by the site |
| **nflverse** `stats_player_week_2026` | all of the above plus `receiving_air_yards`, `target_share`, `air_yards_share`, `wopr`, `racr`, EPA, `passing_cpoe` | **No.** `github.com/.../releases/download/...` answers 302 with no `Access-Control-Allow-Origin`; the `release-assets.githubusercontent.com` target has none either | nightly after each game day, plus game-day runs; stat corrections land Wed→Thu night | 5.4 MB csv / 788 KB csv.gz / 593 KB parquet (weeks 1–12) | **CC-BY-4.0** (repo license) — credit "nflverse" on the page |
| **nflverse** `snap_counts_2026` (from PFR) | `offense_snaps`, `offense_pct`, defense/ST snaps; keyed by `pfr_player_id` | No (same as above) | 0/6/12/18 UTC daily in season | 1.5 MB csv / 309 KB gz | CC-BY-4.0 |
| **nflverse** `play_by_play_2026` | everything, incl. `yardline_100` → red-zone carries/targets | No | nightly | 12.5 MB csv.gz / 14 MB parquet | CC-BY-4.0 |
| nflverse `pfr_advstats` rec/rush | broken tackles, drops, ADOT-ish rec fields | No | 4×/day | 229 KB csv (rec) | CC-BY-4.0 |
| **Sleeper** `api.sleeper.app/v1/stats/nfl/regular/2026/{week}` | `off_snp`, `tm_off_snp` (→ snap share), `rush_att`, `rush_yd`, `rush_rz_att`, `rec_tgt`, `rec_rz_tgt`, `rec_air_yd` (**completed** air yards only), `rec_fd`, `rush_fd`, `rush_yac`, `rush_btkl` | **Yes**, `Access-Control-Allow-Origin: *` | live-ish (`s-maxage=600`) | 87 KB gzipped / 584 KB raw per week (2,404 players) | stats endpoint is **undocumented** (not in Sleeper's public API docs); no key |
| ESPN site gamelog `site.web.api.espn.com/.../athletes/{id}/gamelog` | per game: CAR, YDS, AVG, TD, LNG, REC, TGTS, YDS, AVG, TD, LNG, FUM | Yes, `*` | live (`max-age=11`) | 5 KB gz / 107 KB raw per player-season | unofficial |
| ESPN game summary `site.api.espn.com/.../summary?event={id}` | box score: rushing, receiving (incl. targets), passing | Yes, `*` | live | 48 KB gz / 545 KB raw per game | unofficial |

**Routes run:** no free source found. nflverse (stats, PFR advstats, FTN charting), Sleeper and ESPN carry none. FTN/nflverse *participation* data would allow it but is only published after the post-season ("It does not update during the season!", nflverse schedule page). PFF has it behind a paywall.

## ESPN stat ids (verified)

Fetched `kona_player_info`, league 1241838, season 2026, `scoringPeriodId=12`, `filterIds` = Bijan Robinson 4430807, CeeDee Lamb 4241389, Ja'Marr Chase 4362628. Actual line = `statSourceId 0, statSplitTypeId 1`; projection = `statSourceId 1` (same ids). Checked against **two independent sources** for week 12: nflverse `stats_player_week_2026` (NFL GSIS data) and ESPN's public gamelog (Bijan: 27 CAR, 151 YDS, 5.6, 2 REC, 2 TGTS, 32 YDS).

| id | Meaning | Bijan w12 | Lamb w12 | nflverse check |
|---|---|---|---|---|
| 23 | rushing attempts (carries) | 27 | — | carries 27 ✔ |
| 24 | rushing yards | 151 | — | 151 ✔ |
| 25 | rushing TDs | 1 | — | |
| 27–32 | rush yds per 5/10/20/25/50/100 (scoring buckets) | 30,15,7,6,3,1 | — | 151/5=30 … ✔ |
| 33, 34 | rush attempts per 5 / per 10 | 5, 2 | — | 27/5, 27/10 ✔ |
| 37 | 100–199 yd rushing game | 1 | — | |
| 39 | yards per carry | 5.59 | — | 151/27 ✔ |
| 40 | rushing yards (duplicate of 24) | 151 | — | |
| 41 | receptions | 2 | 7 | 2 / 7 ✔ |
| 42 | receiving yards | 32 | 134 | 32 / 134 ✔ |
| 43 | receiving TDs | | | |
| 47–52 | rec yds per 5/10/20/25/50/100 | | 26,13,6,5,2,1 | 134/5=26 ✔ |
| 53 | receptions (the id PPR scoring uses; = 41) | 2 | 7 | ✔ |
| 54, 55 | receptions per 5 / per 10 | | 1 | |
| 56 | 100–199 yd receiving game | | 1 | |
| **58** | **targets** | 2 | 10 | 2 / 10 ✔ (Chase 5 ✔) |
| 59 | receiving yards after catch | 18 | 48 | YAC 18 / 48 ✔ |
| 60 | yards per reception | 16 | 19.14 | ✔ |
| 61 | receiving yards (duplicate of 42) | 32 | 134 | |
| 66 / 67 / 68 | rushing / receiving / total fumbles | | | |
| 70 / 71 / 72 / 73 | rush / rec / total fumbles lost, turnovers | | | |
| 155 / 156 / 158 | team win / team loss / team points | 156=1, 158=6 | 156=1 | |
| 179 | 0–9 yd rushing TD bonus | 1 | | |
| 210 | games played | 1 | 1 | |
| **212** | **rushing first downs** | 8 | 0 | 8 ✔ |
| **213** | **receiving first downs** | 1 | 6 | 1 / 6 ✔ |

Passing ids (not re-measured, from the community `espn-api` map, consistent with the scoring-settings labels): 0 att, 1 comp, 3 yds, 4 TD, 20 INT, 21 comp %, 64 sacked, 211 passing 1st downs. Lamar Jackson and Puka Nacua came back with empty week-12 lines (did not play / bye).

**Snaps on ESPN: no.** No snap id appears in any line fetched (fantasy API), the community id map has none, and ESPN's public gamelog and box score have none. Snap share must come from nflverse (PFR) or Sleeper.

**Per-week cost on ESPN:** one `kona_player_info` request per week (the API takes one `scoringPeriodId`; measured earlier in `js/espn.js` notes), 100 ids per request. A season line (`statSplitTypeId 0`) gives totals in one read.

## Cross-check of the derived fields (week 12)

| Player | snaps (nflverse/PFR) | Sleeper `off_snp`/`tm_off_snp` | air yds (nflverse) | target share | RZ carries / targets (from pbp, `yardline_100 ≤ 20`) | Sleeper `rush_rz_att` / `rec_rz_tgt` |
|---|---|---|---|---|---|---|
| Bijan Robinson | 51, 82% | 51 / 62 = 82% ✔ | 14 | 9.5% | 4 / 0 | 4 ✔ / – |
| CeeDee Lamb | 68, 88% | 68 / 77 = 88% ✔ | 136 (Sleeper: 86 = completed only) | 35.7% | 0 / 1 | – / 1 ✔ |
| Ja'Marr Chase | 48, 81% | | 85 | 27.8% | 0 / 1 | |

## Player id matching (verified)

- nflverse `players.csv` has **`espn_id`**, `gsis_id`, `pfr_id`, `pff_id`, etc. 26,512 rows, 18,079 with an ESPN id.
- Weekly stats are keyed by `player_id` = GSIS id → `players.gsis_id` → `espn_id`. 2026 weeks 1–12, QB/RB/WR/TE: **4,005 rows, 3 without an ESPN id** (one player).
- Snap counts are keyed by `pfr_player_id` → `players.pfr_id` → `espn_id`. 4,534 skill rows, **17 unmatched** (two players).
- Bijan Robinson: ESPN 4430807 = GSIS 00-0038542 = PFR RobiBi01 ✔.
- Sleeper's own `players/nfl` (14.6 MB raw) has `espn_id` for only 1,402 of 3,048 active skill players (Bijan missing). For Sleeper use the **dynastyprocess crosswalk** `https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv` (2.6 MB, CORS `*`; has `sleeper_id` + `espn_id` + `gsis_id` + `pfr_id`; Bijan 9509 ↔ 4430807 ✔).

## Exact URLs

ESPN (browser, already used):
- `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/2026/segments/0/leagues/1241838?view=kona_player_info&scoringPeriodId=12` with header `X-Fantasy-Filter: {"players":{"filterIds":{"value":[4430807,4241389]}}}`
- `https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes/4430807/gamelog?season=2026`
- `https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=401873084`

nflverse (server/Action only; replace 2026 with any year back to 1999 for stats, 2012 for snaps):
- `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_2026.csv.gz` (also `.csv`, `.parquet`; season totals `stats_player_reg_2026.*`)
- `https://github.com/nflverse/nflverse-data/releases/download/snap_counts/snap_counts_2026.csv.gz`
- `https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_2026.csv.gz`
- `https://github.com/nflverse/nflverse-data/releases/download/players/players.csv.gz`
- `https://github.com/nflverse/nflverse-data/releases/download/pfr_advstats/advstats_week_rec_2026.csv.gz`
- Note: the old `player_stats/player_stats_2026.csv` release has no 2026 file; the current name is `stats_player`.
- Schedule: https://nflreadr.nflverse.com/articles/nflverse_data_schedule.html

Sleeper (browser OK): `https://api.sleeper.app/v1/stats/nfl/regular/2026/12`, `https://api.sleeper.app/v1/players/nfl`.

## Recommended pipeline (sketch)

1. **ESPN, in the browser, no new infrastructure:** decode ids 23, 24, 39, 41/53, 42, 58, 59, 60, 212, 213 from the lines `fetchPlayersWeek` already returns. That covers targets, receptions, rec/rush yards, carries, YPC with zero new requests for the weeks already loaded.
2. **GitHub Action in the fantasy-football repo** (same pattern as ESPN Proj Log), `cron: '0 13 * * *'` daily in season (07:00 MT; after nflverse's nightly run and the 12 UTC snap run), plus `workflow_dispatch`:
   - `curl -L` the four nflverse files above (≈15 MB total, pbp is most of it; fine on Actions).
   - Python, standard library only (`csv`, `gzip`, `json`): join stats by GSIS → ESPN id, snaps by PFR → ESPN id; count red-zone carries/targets from pbp (`yardline_100 ≤ 20`, `season_type == REG`, no 2-pt tries, no sacks).
   - Write `data/usage-2026.json`: `{season, cols:[w,car,ry,rec,tgt,rey,ay,ts,snp,sp,rzc,rzt], players:{<espnId>:[[week,…],…]}}`.
   - Commit only if the file changed.
3. **Site** fetches `data/usage-2026.json` (same origin, no CORS question), joins on ESPN id, shows snaps/snap %/air yards/target share/RZ beside ESPN's numbers. Add the credit line "Usage data: nflverse (CC-BY 4.0)".

**Size (measured with a prototype of step 2 on weeks 1–12):** 588 QB/RB/WR/TE players, **146 KB raw / 39 KB gzipped** (Pages serves gzip). A full 18-week season ≈ 220 KB raw / 60 KB gz *(reasoned, linear)*. Past seasons cost the same per year as one-time files (`usage-2025.json` etc.); no extra cron needed.

**Freshness:** nflverse data appears the night after games (stats) and within ~6 h (snaps); stat corrections by Thursday. If Tim wants snap share *during* Sunday, Sleeper's weekly endpoint is the only live, CORS-open source tested, at the cost of relying on an undocumented endpoint and a 2.6 MB id crosswalk.

Prototype scripts (not part of the repo): `C:\Users\timha\AppData\Local\Temp\claude\ce985f5ce351c512\86af4e5a-0c0b-426f-ba1e-04cd04fcc10d\scratchpad\slim.py`, `espn1.py`, `check.py`, `others.py`, `sl2.py`.
