# December wave: the improvements worth building

**Status: AUTHORIZED, NOT BUILT (2026-11-30).** One builder at a time (Tim, 2026-11-30: "lighten the load"). Each phase ships on its own.

## AFTER REVIEW (2026-11-30): this section overrides everything below it
**Order: B, C, A, D, F, E. G is cut.** B is useless after the last regular-season week (14), and C matters before the playoffs.

- **B.** "Your week" and who to root for come from the existing `bracket.rootGuide` (`bracket.js:404`), never a second calculation. Games under way are shown locked. Simulate with `SIM_SEED`, unpooled, and compare at 10,000. Test: forced wins exact; 0/100 only where no tie crosses the cut line (forced scores stay random). Bye can stay random.
- **C.** `gainOf` with the playoff weeks; zero is the FLOOR (recorded exception), so call `fetchFloors`, `setIrSlots`, `setCutValue`. An open roster spot must not force a drop. Show what the drop costs in the remaining regular-season weeks.
- **A.** Separate pure practice choosers with separate stored state (added to `cleanState`); never the real `runAuto*` with a fake write, which corrupts memory and `seen`. The practice function holds no reference to `postTransaction` or `writeUrl`. Turning permission on clears practice drop readings; test a flip mid-run both ways. Notifications must let a site switch turn on without the popup permission (0.7.0 only), with the greyed-out text replaced. `apOn` and the `test-autopilot-worker` assertions that expect nothing become "zero writes"; neither side on stays nothing at all. Practice adds 30-minute ESPN reads. Log: one lineup row a week, superseded until lock, only the final one scored; the existing pickup/drop/IR lists are not printed twice.
- **D.** Home runs no simulation and has no executed transactions. Store every roster's ids and diff: wire to team = added, team to wire = dropped, team to team = "moved" (not proven a trade). An add then drop in between is missed: say so behind the ?. Odds only if every needed week is already held. TWO records, baseline and latest: compare with the baseline, rotate only when latest is 6 h old.
- **F.** (Corrected 2026-11-30.) A played flag DOES exist: stat 210 on each weekly line, carried as `played` by Start avg (`docs/start-avg-plan.md`); a missing stats map is unknown. Players known not to have played are counted apart; "projected, scored 0" is the group for unknowns. Rostered players only, said so. Top ten needs n of 5 or more, with n shown. (The "projection-drift" line below is wrong: that was a different feature.)
- **E.** There is no all-play in `js/`: build it, and don't call it Luck. Lineup = actual vs the team's PROJECTION-best lineup scored on real points (`lineup-reasonable`), since hindsight-best is mostly luck. Compute Players independently and then test that the three sum (handle byes). The acquisition preview is cut: it needs the full Decisions read.
- **G cut:** cards ignore the mouse (`css/app.css:834`), a Stats dot click already opens a page, and `#highlightTeam` is saved as "My team" (`stats-page.js:3592`). Highlight already follows a team.
- Boxes: four new plus History. Little prose; explanations behind the ?; word ceilings are Tim's call.

## Tim's words
- "what clear improvements do you think we could make to the fantasy app based on what you've inferred from my preferences and where we've been going with the projecT?"
- After a list of ten: "build all the improvements you genuenily think should be built."

## Answer in one sentence
Make Autopilot trustworthy before it touches ESPN, put the playoff race in Tim's hands, then explain results (why someone is winning, whether ESPN is right). Extend the pages that already half-do each thing: no new page, at most three new boxes.

If only one thing is built, build A. Order: A, B, C, D, E, F, G.

## What already exists (do not rebuild)
My season on Schedule has title/last swings per game (`js/must-win.js`, `forced` games in `forecast.simulateSeason`). Playoffs has Bracket, Team guide (pick winners of playoff rounds only) and a playoff player list (`js/playoffs-players.js`). Summary Over time has odds by week. Stats has per-team luck, Decisions has the cost of lineups/moves/trades, Draft has draft value. Snapshots, projection copies (`js/proj-history.js`, with `rec.wire`) hold the past.

## A. Autopilot practice and history (1 + 2)
- **Practice = the site's decision switch on, the extension popup's permission off.** Today that pair does nothing. Now the worker runs the same chooser and the same guards, and records the move it WOULD have made. No new switch. Permission on = real, as now.
- **Safety, the whole point:** the practice branch ends before any token, tab or request to ESPN's write host. The mode is fixed at the start of a decision from the popup permission; only the existing exactly-true check leads to a write. Test: with fetch/tabs stubbed to throw on the write host, every decision in practice makes no write, over all existing worker scenarios; a mutation that skips the check must fail.
- Practice does not change roster state, so a decision that depends on an earlier one (lineup after a pickup) is judged on the roster as it is. The line says only its own move. The same would-have move is logged once, until it changes. A drop still needs its two readings 24 h apart.
- **Log:** `chrome.storage.local`, newest first, 100 entries cap: when, week, league, decision, mode (practice/real), out → in, the two numbers it compared, the result (done / refused and why). Nothing to Firestore.
- **Shown:** in the Autopilot area of Notifications, a `<details>` "History", each row one line ("Would start Y over X · +3.2"), practice marked. Once the week is final: points gained or lost, (points of who it put in) − (points of who it took out), only for a lineup move and only from finished scores. A pickup or drop gets no points figure: no honest counterfactual.
- Extension 0.7.0; page and older extension keep working (the history is hidden when the extension doesn't answer). No site page can name a player.

## B. The playoff race (4)
- On Schedule, beside My season (not a new page): **"Rest of season"** — every remaining regular-season game as a two-way pick (tap a team, tap again to clear, default = simulated). Beside it each team's Playoff %, Bye %, Title %, with the change from no picks. Uses `forced` in `simulateSeason`, same seed with and without picks, so the difference is the picks.
- **Your week:** one line "Win 91% · Lose 64%" (playoff chance; Title % when both ≥ 98 or both ≤ 2 since the playoff figure says nothing), and the one OTHER game this week that moves it most ("Root for X over Y: +7").
- Runs 10,000, one run a task. Reset button. Picks not saved. After the regular season the box is absent.
- Ground truth: all games forced → standings equal hand-counted standings, every % 0 or 100 for making the field (tiebreak by points as in the sim); no picks = Schedule's own figures exactly; picking a game's winner both ways and weighting by win chance reproduces the unpicked % within Monte Carlo error.
- How others do it: ESPN's Playoff Machine (NFL), NYT playoff simulator: pick winners → odds redraw. Same shape.

## C. Playoff stash (5)
- On the existing Playoffs player list, a column **Gain**: what adding that player does to YOUR best lineup summed over the playoff weeks, after dropping the player whose loss costs least over those weeks (named in the preview). Available players only; "—" for taken and for your own. Uses the Players page's gain engine if it fits (`js/waiver-gain.js`), same zero = base rule, positions and IR rules. Sortable.
- Ground truth: a 2-week hand-built roster with the answer worked by hand; a player worse than the bench at every slot gains 0; never below 0.

## D. What changed (3)
- Home, one compact box **"Since you last looked"**: your Playoff % and Title % then → now; the three biggest rest-of-season projection moves among your players (each with from → to); every add, drop and trade in the league since. Nothing changed = the box says so in one line; first visit = it isn't there.
- "Last looked" = a small per-league record in localStorage (time, odds, your players' remaining projections), replaced when at least 6 h old at page load, so reloads don't wipe it. Compared against reads Home already makes; odds from the existing sim. Transactions from a read the site already has; the synced phone copy makes no ESPN request (rule 20) and shows only what the copy holds.
- A player's projection move compares only the weeks still to come in BOTH records, so a week being played is never a "drop".

## E. Why they win (6)
- Stats, one box **"Where wins come from"**: a row a team; columns that ADD UP: actual wins − league-average wins = **Players** + **Lineup** + **Schedule** (wins above average).
  - Schedule = actual wins − expected wins by all-play (existing luck figure, reused).
  - Lineup = all-play wins with actual scores − all-play wins had every team played its best lineup, less the league mean of that difference (so it sums to 0 across teams).
  - Players = the remainder: best-lineup all-play wins − average. Exact identity, tested.
- **Draft, trades and pickups are not split out of Players as wins**: they interact (a drafted player is traded for a wire player), and any split in wins would be invented. Instead a preview on Players shows the points its starters scored by how each man arrived (drafted / added / traded), facts not a model. If acquisition data is absent, no preview.
- Ground truth: 4-team, 3-week hand example in the plan's test; identity for every team; a team that always starts its best lineup in a league where all do has Lineup 0.

## F. Is ESPN right? (7)
- Stats, one box **"ESPN's projections"**: by position, weeks finished: count, average miss (actual − projected, signed), average size of miss, share beaten. Started players and the bench both, K and D/ST kept. Second view **Players**: the ten most over- and under-projected with at least 5 played weeks.
- Uses the projections stored for finished weeks (what the Players dots already use). A signed miss gets "could be chance" when its 95% interval (by week, so one wild week doesn't count as 50 independent players) spans 0. Zero-minute/injured weeks: a played game only; a projected man who didn't play is counted and shown apart, never mixed in as a huge miss.
- Was parked "until December" as Projection-drift chart: F comes late in the order, so it builds in December. Not used to change any projection on the site.

- **BUILT 2026-12-01** (`js/proj-accuracy.js`, `js/proj-accuracy-page.js`, suite test-proj-accuracy 65). Choices: the pooled mean with a week-clustered standard error, t on W-1 weeks (with equal counts a week, exactly the t interval of weekly averages); a projection of 0 is no forecast; a week with an unread starter is left out whole; regular-season weeks; three buttons Positions | Too high | Too low.
- **Reproduced on 1241838, weeks 1-12, from raw ESPN lines with a script importing none of our code:** every row's count, the miss, size and share beaten. It first disagreed by two games (Cousins week 6, Harrison week 8): the bye rule used TODAY's NFL team for a played week. Fixed in `fetchWeekRosters` and `parseFreeAgent` (the score line's own team); a week stored before the fix keeps its wrong 0 until read again.
- **Findings (signed miss, 95% by week):** QB -0.36 [-1.52, 0.81], RB -0.21 [-1.31, 0.88], WR -0.32 [-0.57, -0.07], TE -0.60 [-1.31, 0.11], K -0.94 [-1.83, -0.05], D/ST +0.27 [-0.91, 1.46], all -0.32 [-0.64, 0.01], n 1,777. WR (t 2.85, p about .016) and K (t 2.32, p about .04) pass one at a time; neither survives a correction for six positions (.05/6 = .008). WR passes only because its 12 weekly averages happen to sit close together: game by game it is t 1.1. Nothing worth adjusting for.
- **Departure from the spec (2026-12-01, the manager's call):** "could be chance" judges the positions TOGETHER (Holm at 5% on the same week-clustered t p-values, `judge` / `tP`); the All row alone. Marking WR and K would have implied a bias that isn't established. The printed 95% range stays each position's own, so it can miss 0 and still be chance; "How this works" says so. Suite 65 → 76, seven of the new ones seen failing on the old rule.
- **NOT verified:** iPhone, the synced copy. A week a browser stored before the bye fix keeps its wrong 0 (Cousins, Harrison) until it is read again.
- Requests, 5 interleaved pairs of fresh loads against c332ae3 (before the box), each request compared by URL and ESPN filter: 33 identical in every load; two one-player `kona_player_info` week reads (weeks 10 and 11) come and go with timing on the old build too, so the total is 33 to 35 there and 34 here. Warm: 19 identical in all ten. One `proSchedule` read on both sides: the bye weeks add none.

## G. Follow a dot (8)
- Stats: tapping a dot or a team row in any of the four graphs already shows a card; the card gets **Follow**. Following rings that team's (or player's) dots in all four graphs and dims the rest. One thing at a time; tap Follow again or the highlight picker's "none" to clear. Reuses `#highlightTeam` for teams so there is one control, not two. Not saved between visits.

## Deliberately NOT planned
- 9, a phone check on his device: only he can do it; a WebKit run on every page at 393 px after the wave is ours.
- 10, trim pass: removing things is his call; a list goes to him after the wave.
- Injury-chance pricing, more trade-finder options, Claude's choice to skip (Tim was told, 2026-11-30), not his rejections. Variance helper: on the Rejected list since 2026-09-20 (+0.4 pts of win chance).

## Rules for all phases
PROGRESS.md "rules not to be re-litigated", Standing instructions and design-taste. House panel shape; word ceilings (`text-audit`). 393 px and laptop screenshots, demo + public league 1241838; NEVER 476225250. New pure file per phase with its own suite, seen to fail on a mutation. Site works on a phone without the extension. No Firestore schema change. Push first, full tests behind.
