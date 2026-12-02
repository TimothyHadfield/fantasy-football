# Usage file notes (`data/usage-2026.json`)

Built 2026-12-01 (slice 7b). Research behind it: `docs/usage-data-research.md`.

## What it is
One small JSON file with every skill player's weekly **snaps, snap share, targets, target share, air yards, air-yards share, carries, red-zone carries and red-zone targets**, plus catches, receiving yards, rushing yards and his NFL team that week. Keyed by **ESPN player id**, 2026 regular season only. ESPN's API has no snaps, air yards, target share or red-zone numbers; this fills that gap. It also carries carries/targets/yards so a synced phone copy can draw the Player lab with zero ESPN requests.

- Built by `tools/build-usage.py` (Python, standard library only).
- Refreshed by `.github/workflows/usage-data.yml` (nightly, Sept to Jan).
- Read by `js/usage-file.js` (`loadUsage()`, `decodeUsage()`): fetch once, lookups by ESPN id and by NFL team + week, `asOf`, `credit`. No DOM.
- Pinned by `tests/test-usage-file.mjs` (fixture `tests/fixtures/usage/`, a cut of the real nflverse files).

## Credit and licence (must be shown)
nflverse data is **CC-BY 4.0**. Any page that shows these numbers shows the credit line, which is also stored in the file as `credit`:

> Usage data: nflverse (CC-BY 4.0)

Source: https://github.com/nflverse/nflverse-data. Public NFL data only: nothing personal, no league data.

## Shape
```json
{
  "season": 2026,
  "asOf": "2026-12-02",
  "weeks": [1, 2, ..., 12],
  "credit": "Usage data: nflverse (CC-BY 4.0)",
  "source": "https://github.com/nflverse/nflverse-data",
  "license": "CC-BY-4.0",
  "cols": ["w","tm","snp","sp","tgt","rec","rey","ay","ts","ays","car","ry","rzc","rzt"],
  "teams": ["ARI","ATL","BAL", ...],
  "players": {
    "4430807": { "n": "Bijan Robinson", "p": "RB",
                 "w": [ ..., [12, 1, 51, 82, 2, 2, 32, 14, 95, 65, 27, 151, 4] ] }
  }
}
```
That example row is Bijan Robinson, week 12: team `teams[1]` = ATL, 51 snaps, 82% of snaps, 2 targets, 2 catches, 32 receiving yards, 14 air yards, 9.5% target share, 6.5% air-yards share, 27 carries, 151 rushing yards, 4 red-zone carries, and the last value (red-zone targets, 0) cut off.

**Compact storage, decoded by `js/usage-file.js`:** `tm` is an index into `teams`; `sp` is whole percent; `ts` and `ays` are tenths of a percent (357 = 35.7%); trailing zeros are cut off a row, so a missing tail value means 0. The loader returns `team` as the abbreviation and `sp`, `ts`, `ays` as fractions 0..1 (Lamb week 12: `sp 0.88`, `ts 0.357`).

`asOf` is the UTC date of the build that last found **changed** data (an unchanged night leaves the file, and its `asOf`, alone).

## Fields and where each comes from
| Field | Meaning | nflverse source |
|---|---|---|
| `w` | week (regular season) | all |
| `tm` | NFL team that week | weekly stats `team`, else snap counts `team` |
| `snp` | offensive snaps | `snap_counts_2026` `offense_snaps` (from Pro Football Reference) |
| `sp` | share of his team's offensive snaps | `snap_counts_2026` `offense_pct` (PFR rounds to whole percent) |
| `tgt`, `rec`, `rey` | targets, catches, receiving yards | `stats_player_week_2026` `targets`, `receptions`, `receiving_yards` |
| `ay` | air yards on all targets (caught or not; can be negative) | `receiving_air_yards` |
| `ts` | share of team targets | `target_share` |
| `ays` | share of team air yards | `air_yards_share` |
| `car`, `ry` | carries, rushing yards | `carries`, `rushing_yards` |
| `rzc`, `rzt` | carries and targets with the ball on or inside the opponent's 20 | counted from `play_by_play_2026`: `yardline_100 <= 20`, regular season, `play_type` run or pass (no kneels, spikes or two-point tries), sacks excluded from targets |

`snp`/`sp` are `null` in a week with a stats line but no snap line. A week with snaps but no stats line (a blocking tight end with no target) has zeros for the touch fields. A week he did not play has no row at all.

**Players:** QB, RB (PFR's "HB" folded into RB), FB, WR, TE.

**Join (the main risk):** weekly stats and play-by-play use the GSIS id, mapped to ESPN through nflverse `players.csv` (`gsis_id` -> `espn_id`); snap counts use the PFR id (`pfr_id` -> `espn_id`). Players with no ESPN id are dropped and the build prints them. On 2026-12-01: **1 player dropped from stats** (`00-0041376`), **3 skill players with a 2026 snap dropped** (PFR `CartNa00`, `DesrGr00`, `WhitCo05`).

## Size (measured 2026-12-01, weeks 1-12)
610 players, 4,587 player-weeks, **158 KB raw / 55 KB gzipped** (Pages serves gzip). A full 18-week season is about 240 KB / 82 KB (*reasoned*, linear). Without the compact encoding it was 239 KB / 64 KB.

## Ground truth (checked 2026-12-01, pinned in the test)
- Bijan Robinson week 12: 27 carries, 151 rush yds, 2 targets, 2 catches, 32 rec yds, 51 snaps = 82%, 4 red-zone carries (research: also matches Sleeper `rush_rz_att` 4).
- CeeDee Lamb week 12: 10 targets, 7 catches, 134 yds, 68 snaps = 88%, 35.7% target share, 1 red-zone target.
- Spot-checked against ESPN's public game log (`site.web.api.espn.com/.../athletes/{id}/gamelog?season=2026`), weeks 11 and 12, carries / rush yds / targets / catches / rec yds all equal: **Ja'Marr Chase** (4362628), **Jahmyr Gibbs** (4429795), **Trey McBride** (4361307). Their snaps were not checked against a second source.

## Update timing and the deploy
- Cron `0 13 * 1,9-12 *`: 13:00 UTC daily, September to January (after nflverse's nightly stats and its 12:00 UTC snap run). Stats appear the night after games; stat corrections by Thursday night. Also `workflow_dispatch`.
- The build job commits the file **only when its data changed** (`git diff`), as `github-actions[bot]`, rebasing onto main if someone pushed meanwhile.
- **What a data commit does to `test.yml`: nothing.** A push made with the workflow's `GITHUB_TOKEN` starts no other workflow (GitHub's loop guard), so there is no loop and no 5-shard test run per night. But it also means `test.yml`'s deploy never sees the new file, and the site is served from Pages deployments, not straight from the branch. So the workflow's `publish` job deploys main itself, the same steps as `deploy-now.yml` and the same `pages` concurrency group, **only when** `git diff` between the last green `tests` run on main and the new head lists nothing but `data/usage-*.json`. If main has untested changes, it publishes nothing, and the file goes out with the next normal push (tested, then deployed by `test.yml`).
- First real run, 2026-12-02 (https://github.com/TimothyHadfield/fantasy-football/actions/runs/46802016932): build 10 s, commit `ab161ae` by the bot, gate passed, publish 30 s; no `tests` run was started by the data commit; the file was served at https://timothyhadfield.github.io/fantasy-football/data/usage-2026.json (200, 158,380 bytes, 57.6 KB gzipped on the wire).
- Free tier: the repo is public, so GitHub-hosted runner minutes are free and unmetered. Each night is about 1 minute (build) plus about 1 minute (publish, only on nights the data changed): under 60 runner-minutes a month, versus about 55 minutes a night had each data commit run the 5-shard test.
- GitHub turns off cron schedules in a repo with no commits for 60 days; the bot's own data commits count as activity during the season. After a quiet off-season, re-enable it on the Actions tab if GitHub says it was disabled.

## Run it by hand
```
python tools/build-usage.py                       # downloads ~16 MB from nflverse, writes data/usage-2026.json
python tools/build-usage.py --from-dir DIR        # read week/snaps/pbp/players .csv(.gz) from DIR instead
gh workflow run usage-data.yml -R TimothyHadfield/fantasy-football [-f publish=true]
cd tests; node test-usage-file.mjs
```
The local run takes about 3 seconds after the download. Next season: change `--season 2026` in the workflow and the loader's `USAGE_URL` (an older season's file can be built once by hand and left alone).

## Not in it
- **Routes run**: no free source (research). Not in the file.
- Post-season weeks (regular season only), passing stats (attempts, completions, passing yards), touchdowns, fumbles, EPA, YAC, first downs (ESPN has YAC and first downs; read them there).
- Kickers, defences and linemen.
- Any season but 2026.
- `tests/test-usage-file.mjs` is not yet in `tests/run-all.mjs`'s suite list (a frozen file for this slice): CI does not run it until the lead adds the line `['test-usage-file.mjs', 'the nightly usage file: nflverse joined onto ESPN ids, held to week-12 ground truth']` there **and** `"test-usage-file.mjs": { "assertions": 63 }` to `tests/counts.json` in the same commit (a counts entry with no suite-list entry makes a full `run-all` fail with "recorded but never ran", so it was left out). CI's ubuntu runner has `python3`, which the suite needs.
