# HANDOFF: fix the Backup line (Synergy box, waivers.html)

Worktree `C:/Users/timha/AppData/Local/Temp/claude/wt/fantasy-football-backup`, branch `ff-backup`, from main f91af00. Paused 2026-12-01 for a chat reset. **No code, test or plan has been changed yet**; this file is the only commit. Delete it in the last commit of the job, or leave that to the manager at merge.

## The brief (manager, verbatim)
"Synergy is merged and live with Start avg, and the Backup line shows wrong relations on real data. Fix it in a NEW worktree: C:/Users/timha/AppData/Local/Temp/claude/wt/fantasy-football-backup, branch ff-backup (made from main; npm ci in tests/).
Measured by the manager live on 1241838 (desktop, weeks 1-12 finished): 103 of 288 players show a line. Among them:
- "Saquon Barkley without Dameon Pierce: 8.6 (4 weeks) · with: 14.1 (1 week)": backwards. The starter is chosen by points per game played, so a man with one good game becomes the starter.
- "Jacoby Brissett without Lamar Jackson: 14.7 (6 weeks) · with: 12.5 (5 weeks)" and "Daniel Jones without Michael Penix Jr.: 10.2 (2 weeks) · with: 8.3 (8 weeks)": two QBs both playing the same many weeks. Suspected cause (not proven): the line uses TODAY's NFL team, so weeks before a move are counted as teammates. Establish the truth from raw ESPN lines first (per-week proTeamId on the actual stat lines, if the site's parsed data holds it or can without a new read).
Tim's words for what this must be: "a player who is the backup for another player has a particular relationship where if the starter goes down, the backup goes up (emmit johnson and Keneath)". So a line should appear only for a genuine pair: teammates in the weeks counted; the starter is clearly the man with the larger role over the season (not points in a tiny sample); enough weeks on each side to mean anything; and the starter's absence raising the other's score is what makes it a backup. Choose the plainest defensible rule, write it and its reasons in docs/synergy-plan.md (Backup section), and measure its effect: list every pair it keeps and every pair it drops on 1241838. Emmett Johnson / Kenneth Walker III must come out as the data truly says: report their raw weeks either way, don't tune the rule to make them appear. If team-by-week cannot be known without new ESPN reads, prefer hiding a doubtful pair to showing a wrong one. No new ESPN reads. Keep the on-screen wording of a kept line.
Tests: add cases for one-game starter, traded player, both QBs playing, too few weeks; see each fail on the current code. Suites: test-synergy, pa-check, text-audit, wv-start-check, link-check. Don't touch stats files (another builder has them). Hand-check three kept pairs against raw lines. Screenshot a kept line at 393 and 1440 and look at it. Same rules as before: no asking permission, no .claude writes, no installs except npm ci, no sub-agents, one headless browser, league 476225250 never read, commit on the branch with the Opus 5.5 trailer, no push or merge. Report what is NOT verified."

Also from the first brief: none of the site's reads from a synced copy (rule 20); no ESPN writes; explicit paths; nothing visible on Tim's screen; .md files only with Edit/Write.

## Done
- Worktree made, `npm ci` in tests/ done, code read.
- Raw ESPN weeks 1-12 of 1241838 measured (846 QB/RB/WR/TE), script `bk-raw.mjs` and data `bk-raw.json` in `C:/Users/timha/AppData/Local/Temp/claude/ce985f5ce351c512/41dc1ed3-efee-4f58-b5fe-5e330deddd16/scratchpad/` (may be swept; it only fetches `kona_player_info&scoringPeriodId=W` with `filterSlotIds` 0/2/4/6, limit 260).

## Raw findings (measured)
- **Every actual stat line (statSourceId 0, split 1, week W) that exists carries that week's `proTeamId`**, played or not: none was 0 or missing in 6,919 lines, and 208 played plus 114 not-played lines name a team other than today's. A bye has NO actual line at all (played unknown). The projection line's proTeamId is always 0, so useless.
- **So team-by-week IS in payloads the site already reads; no new read needed.** The site drops it: rosters and wire keep only today's `proTeamId`.
- **Was it team moves? Yes for the two QB pairs, no for Barkley/Pierce.**
  - Brissett: team 22 weeks 1-8, team 33 weeks 10-12 (16.5, 6.5, 25.6, 10.4, 24.8, 6.9, 16.5, 3.5, bye, 11.8, 13.7, 14.4). Lamar Jackson: 33 all year; played 1-4 and 8 (25.0, 14.8, 20.4, 18.9, 0.0), out 5-7 and 9-12. As teammates: 3 weeks without (10-12), 0 with.
  - Daniel Jones: 11 weeks 1-11, now 1, never shared a week with Penix (1 all year; out 1-2, played 3-10 and 12, bye 11).
  - Barkley and Pierce: both 21. Barkley played 1-4, 7, 8, 9, 11, 12 (8.5, 2.5, 8.5, 1.5, 14.1, 11.9, 8.2, 13.5, 0.7), out 5-6, bye 10. Pierce has no line weeks 1-4, played 5-7 (2.2, 13.0, 11.3), out 8, 9, 11, 12. Cause = starter picked by points a game (Pierce 8.8 in 3 games over Barkley 7.7 in 9). The right direction: Pierce without Barkley 7.6 (2 weeks), with 11.3 (1 week): not raised.
- **Emmett Johnson / Kenneth Walker III (both 12 all year): a genuine pair.** Walker played 1-4, 6-9 (32.6, 20.8, 20.3, 30.4, 26.9, 7.7, 10.4, 34.3), out 10-12, bye 5. Johnson played every week but the bye: with Walker 7.8, 4.5, 1.7, 1.5, 3.4, 2.7, 22.8, 9.4 = 6.7 (8 weeks); without 32.1, 22.3, 17.6 = 24.0 (3 weeks).
- Lead to check: "played" can be a cameo (Lock weeks 3 and 5, played true, 0.0, projection 0.0).

## Rule: NOT chosen, NOT measured (a starting proposal only)
1. Count a week only if both men's stat lines name the same NFL team that week (unknown team = week not counted, so old stored weeks hide the pair).
2. Starter = the clearly larger role, not points a game: e.g. more total pregame projection or points over those shared weeks/season, by a clear margin. Pick one, with a reason.
3. At least 2 weeks without AND 2 weeks with.
4. `without` > `with` on the raw means (decide about a tie on printed figures).
Beware circularity: a starter out long enough has fewer totals than his backup, so a total-over-season rule can flip a real pair. A measure over the weeks BOTH played (Walker's mean vs Johnson's) avoids that, but is the points-in-a-sample the manager objected to unless rule 3 guards it. Measure candidates before choosing. Do not tune to Johnson/Walker.

## Exact next step, then the rest
1. Extend bk-raw.mjs: over `bk-raw.json`, list all pairs under the CURRENT rule (today's team, starter by mean) and under candidates; choose; keep the kept/dropped lists for the report. Restrict to men the page holds (rosters + 100-a-week wire) to match the manager's 103 of 288.
2. Carry the team as a new optional field (suggest `gameTeam`, present only when the line has one > 0; leave `proTeamId` alone, other code depends on it being today's):
   - `js/espn.js` `parseFreeAgent` (~769, `weeklyActual.proTeamId`)
   - `js/season.js` roster line (~1521, `weekActual.proTeamId`, beside `playedField`)
   - `js/waivers-page.js` `absorbPastWire` 1639, `absorbPastRosters` 1656, `pastOf` 1741
   - `js/synergy-page.js` `backupHtml` ~109: drop the today's-team filter, or keep it as well (a choice: today's teammates only is the useful one)
   - `js/synergy.js` `backup()` at the end of the file
   Check the stored copies: finished weeks are kept in js/store.js for the season, and the cloud copy was uploaded, without the field. In those browsers the line hides until the week is read again: **measure whether a stored final week is ever re-read (season.js RECHECK_MS ~227, `1392`); if it is not, the line would vanish for Tim.** Report that plainly; Draft/stored `played` had the same problem, so see how Start avg solved it.
3. Tests in `tests/test-synergy.mjs` (backup cases near the end): one-game starter, traded player, both QBs playing, too few weeks, no raise, unknown team. See each FAIL on current code first. Raise its count in `tests/counts.json` (88 today, may only rise).
4. `docs/synergy-plan.md`: Backup item (line 19) and the BUILT bullet (line 60). `waivers.html` #synPanel explain text only if the rule makes it wrong (ceiling 312).
5. Suites: test-synergy, pa-check, text-audit, wv-start-check, link-check; hand-check three kept pairs; screenshots at 393 and 1440. Commit, no push.

## Screens and tools
`node $HOME/.claude/tools/phone-view.mjs <url> [--desktop] --local 'ff.connection={"leagueId":"1241838","season":2026,"teamId":1}' --local 'ff.prefs={"site.countPlayoffs":true,"waivers.source":"live","waivers.span":"all","waivers.synWho":"all"}' --do 'waitms:30000' ...` (in PowerShell write the JSON quotes as `\"`). Select `#synPick`, line `#synBack`, panel `#synPanel`. Serve this worktree on a fresh port (18977 and 18993 have been taken before) and check the page served is ours. Keep commands under ~175 s.

## Suites
None run in this worktree: nothing seen passing or failing here.

## NOT verified
The rule, its effect on the 103 players, whether stored and synced weeks get the field, that rosters (`mRoster`) payloads carry proTeamId on the actual line as the player-info payload does (measured only on kona_player_info), the line on screen.
