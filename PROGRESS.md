# Fantasy Football — progress

Live: https://timothyhadfield.github.io/fantasy-football/ · Repo: https://github.com/TimothyHadfield/fantasy-football

## START HERE
1. Read this file, then the last entries of `chat.md`.
2. Then the Status lines, newest first. Trade finder plan (live): `docs/trade-fit-plan.md`; open for Tim: empty-week wording, a "3 for 3" button. Leave the untracked `test-cloud-wiring.mjs` and `waivers-page.js`. Item in full: `docs/archive/progress-2026-12-01c.md`. CI for 334a2a6 green.
3. Full history: lines shortened on 11-30 are in full in **`docs/archive/progress-2026-11-30.md`**. Before that: **`docs/archive/progress-2026-10-28.md`** (this file before the 10-28 trim, byte-identical). Older: `progress-2026-10-16.md`, `progress-2026-10-15b.md` (Phase 2–4), `progress-2026-10-15.md` (Decisions D1–D16), `progress-2026-10-09.md`, `progress-2026-10-06.md` (per-feature paragraphs with data shapes: read the matching one before touching a feature), `progress-2026-10-02.md`, `progress-2026-09-21.md` (the old 250 KB PROGRESS), `handoff-2026-09-21.md` (rules 1–18 in full). Queues: `AUDIT.md`, `docs/trade-rework-plan.md` (4 and 6 not built).

Last updated: 2026-12-01 (checkpoint; lines shortened that day are in full in `docs/archive/progress-2026-12-01.md` and `-12-01b.md`). **PAUSED 12-01 by Tim ("pause agents at a good stopping point for full reset"), nothing running; worktrees under `C:/Users/timha/AppData/Local/Temp/claude/wt/`, each with a handoff file to read first and delete before merging. Use new builders.**
   - **Decisions: pickups BUILT + live (12-01, ff-decide2):** a mirror team left with no usable starter picks up the best-projected man free that week; unrelated lineup mistakes stay. Rules, counts: `docs/decisions-review-plan.md` "Automatic decisions". Own bench first unless a free agent is projected double and 5+ more. Wire read (`fetchDecisionWire`): after the page draws, one week at a time, only weeks that need it, once (field `wire`); refused = not again for 6 h. Not verified: iPhone, synced copy on a real phone.
   - **F "ESPN's projections" BUILT + live** (Stats; findings and hand check in `docs/december-wave-plan.md` F). Not verified: iPhone, synced copy.
   - **Synergy Backup line FIXED (12-01, ff-backup):** 80 pairs → 12 on 1241838 (Johnson/Walker shows). Rule, the two bounded reads, counts: `docs/synergy-plan.md` "The Backup rule". Each week's NFL team is kept as `gameTeam` (wire + rosters); `proTeamId` is still today's. Old stored weeks are re-read once (also fixes the bye rule's stored zeros).

**REDESIGN WAVE IN PROGRESS (started 2026-12-01 evening; the pause above is over).** Tim's ask, verbatim, and the whole plan: `docs/redesign-plan.md` (design freedom for this pass; **nothing removed**, removals only recommended to him at the end; no maths changes). Shared builder brief: `C:/Users/timha/AppData/Local/Temp/claude/wt/_fantasy_redesign_brief.md`.
   - Integration branch **`redesign`** (pushed; the live site stays on `main` until the manager has looked at every page at 393 and 1440, then merge to main + `deploy-now.yml`).
   - Running since ~21:00: slice 0 shell (`wt/fantasy-football-shell`, branch `rd-shell` → pushes to `redesign`), slice 7a Player lab displays 1–7 (`wt/fantasy-football-lab`, `rd-lab` → `redesign`), slice 7b nightly nflverse usage file + Action (`wt/fantasy-football-usage`, `usage-data` → pushes to **main**, new files only).
   - Next: when slice 0 is on `redesign`, start slices 1–6 (Home + light pages, Stats, Schedule + Playoffs, Analysis, Players, Trade), at most five builders at once, each in `wt/fantasy-football-<name>` cut from `redesign`. Then: player names open the lab, 393 WebKit sweep, merge, deploy, `/checkpoint`, report to Tim with the plan's "Recommend removing" list and its questions a–f (defaults taken).
   - **Shell DONE on `redesign` (99af90d):** five tabs + phone bottom bar, one-line connection strip, tokens, shared classes, `js/sections.js` chips (proven on Stats), notes `docs/redesign-shell-notes.md`. Touched `js/charts.js` (redraw next frame, fixes a ResizeObserver loop). First panel at 393 now 173–236 px on most pages (Stats 292, Draft 342 left to page slices).
   - **Slices 1–6 running** as Workflow `fantasy-redesign-pages` (run wf_c49c5fc8-37b, Opus, worktrees `wt/fantasy-football-rd-<home|stats|sched|analysis|players|trade>`, each pushes to `redesign`). After: lead to-dos (player.html in text-audit page list, lab CSS onto tokens), player names open the lab, full 393 + 1440 sweep, merge `redesign` → main, `deploy-now.yml`, report with removal list + plan questions a–f.
   - **Player lab DONE on `redesign` (fe96e56, 2026-12-01 late):** `player.html`, displays 1–10 (usage log, opportunity grid, usage vs points, efficiency, points sources, radar, boom/bust, snap share, target share + air yards, red zone + team split); nflverse credit in foot. Suites test-usage 101, player-lab-check 115. ESPN requests: first visit 7, repeat 1, demo 0. Lead to-dos: add `player.html` to `text-audit.mjs` page list (+345 words); after the shell lands, give it the shell header (nav-check fails 2/258 until then) and move its CSS onto tokens. Shell builder (Opus, restarted after the Fable limit) still finishing its sweep.
   - **Lab wiring DONE on `redesign` (2fd09d2, 2026-12-01 late):** lab on shell classes/tokens, `player.html` in text-audit (331 words), a "Player lab" link on every player card (phone sheet + hover card). pop-check 152, player-lab-check 116. **Integration to-dos:** (1) move the 8 runtime `.tc-lab`/`.tc-held` rules (style id `tcLabStyle` in `js/player-card.js`) into `css/app.css` beside `.tc-actions`; (2) Players page name tap opens `js/player-detail-page.js`'s dialog: add the same `<a class="tc-lab" href="player.html?p=<id>">Player lab</a>` there; (3) live league: Josh Allen "Points by source" shows 100% Other (likely live box-score split bug, not checked). Not verified: phone sheet on Trade/Stats.
   - **Draft room DONE on `redesign` (2392824, 2026-12-02):** Tim: "I still can't see the real week-by-week results after the draft room. Also show a draft board or something so I can easily see how many players from each position I've already drafted." Causes (measured): the player table only showed after the draft ended, below Synergy; demo has no real points; the league read takes ~30 s with no sign. Now: "Points each week" under Your roster from pick 1 with a status line; position counts (QB 0/1 …) in the sticky bar; new draft board grid (`js/draft-board.js`, `tests/test-draft-board.mjs` 18). draft-review-check 692, whatif 60, perfect-draft 179. Open for Tim: fall back to league 1241838 for real points when none connected (recommended no; not done). Not verified: real iPhone, private league read on phone.
   - **SHIPPED 2026-12-02 ~01:35 (Tim: "you need to finish up now and get a result out on the cite and stop running all the agents"):** all workflows stopped (Fantasy pages + games); `redesign` fast-forwarded to main at **aac3daa**, deploy-now run 46842366590 green, live. Shipped: shell, Player lab + card links, draft room, Stats, Schedule + Playoffs, part of Players (waivers.html). **Not finished (stopped mid-work, uncommitted in their worktrees, NOT shipped):** Home (`wt/fantasy-football-rd-home`), Analysis (`-rd-analysis`), Trade (`-rd-trade`), rest of Players (`-rd-players`); those pages run in the new shell with their old content. **CI red on 3 suites (redesign run 46838559569):** test-cloud-wiring (page-stale: warning must lead), touch-check (mouse click-through 34/36: likely the labwire hover-card hold), wv-start-check (waivers position filter, from rd-players). Fix these first next session. Integration to-dos above (tc-lab CSS, Players-page lab link, Josh Allen 100% Other) still open.
   - All eleven older branches are merged into main (checked 12-01); their worktrees are leftovers for the weekly sweep.

Read-before-touching (sections of `docs/archive/progress-2026-09-21.md` unless noted):
- Trade engine / finder → "The Trade page", "Per-week trade valuation", "2026-09-21 — the Trade page opens on a goal"; `js/trade.js`, `js/trade-odds.js` headers.
- Trade ranks, ties, wording, precision → `docs/trade-rework-plan.md` "BUILT 2026-09-23" + rule 19. Do not touch `EPS` or `TIE_BAND` without reading both.
- Anything that spawns a child process in `tests/` → header of `tests/emit.mjs`, then the emit Traps.
- Colour scale → "The one red/green scale" (2026-09-19 later) + AUDIT §1.1.
- Floor → "The positional floor" (2026-09-18), "The floor is the THIRD-best free agent" (2026-09-19).
- Simulation / playoffs → "The playoffs, and the hybrid final placing".
- Time machine / archive → "The time machine" + AUDIT §2.
- Stats maths → "Stats module — reverse-engineered from Tim's 2025 sheet".
- Phone layout → "The phone (2026-09-15)"; archive HANDOFF "The phone layout".
- Cloud/phone read → "The cloud sync"; archive HANDOFF "The cloud, and the phone".
- Finished-counts-now, week in progress, decimal records, Decisions engine/partial week, projection history + cloud carry, stale-module trap → the paragraphs of those names in `docs/archive/progress-2026-10-06.md` Status.
- Any feature built 10-16 → 10-26 (Zero = base, Ended trades, Pending moves, Week recap, One Value, ESPN tabs, Draft What if…) → its Status paragraph in `docs/archive/progress-2026-10-28.md`.
- Trade test stub (`tests/tr-stub-season.mjs`) → its header, plus `specOf`'s env knobs (below, Traps).

## Goal right now
Tim, 2026-09-21: "I basically want to keep working on big improvements in the display, formating, and calculation system with the cite. Something I want to get down really well is the Trading system. I want the cite to offer virtually the perfect trade to the user."
Since 2026-09-29 he sends one concrete feature ask at a time.

## Status (all on `main`, live)
One line each. Full paragraphs (Tim's words, method, suites, measurements): `docs/archive/progress-2026-10-28.md` Status.
- **Perfect draft search rebuilt (2026-12-01, ff-pdraft 8562dc1):** avg 250 shakes, low 1200 + restarts, then every swap and pair swap; matches a longer search for 10/10 teams on 1241838 (low +1 to +5 points on 9). Ties broken by cover. ~1–2 s avg, 3–5 s low. Suite test-perfect-draft 179. `docs/perfect-draft-plan.md` section 7.
- **Players: player menu (2026-12-01, ff-player2):** a name in the three tables opens it (old click: its Trade / Show in list). Weeks, Proj history, Scoring, Ranks (normal curve over real bars, 9 categories). `js/player-detail.js` (pure), `-page.js`, `pd*` in waivers-page.js. Extra reads: finished weeks not held, 1 a week per 100 men, stored (`pdAsk`). Not verified: iPhone, synced copy, a league with saved copies. Suites test-player-detail 47, pa-check 106.
- **Players + Draft room: Synergy (2026-12-01):** weeks Regular | Playoffs | All season (a finished week = ESPN's pre-game projection, never the score); draft room: your picks against the board's next 40. `js/synergy.js`, `synergy-page.js`, `synergy-draft.js`, suite 171. `docs/synergy-plan.md`.
- **Home: Since you last looked (2026-12-01, 5c3d2a3):** odds, three projection moves, every roster move since a baseline 6 h+ old (localStorage, per device). `js/since.js`, suite 86.
- **Autopilot practice + History (2026-12-01, 65bd435; extension 0.7.0):** a site switch on with its popup switch off = practice: same chooser and guards, the move is logged, nothing sent (`extension/practice.js`: reads only). History under the switches. Suite test-autopilot-practice 119. Reads ESPN every 30 min while practising.
- **Schedule: Rest of season (2026-12-01, 812c9a9):** pick remaining winners, odds redraw; win/lose line, who to root for. Pure `js/playoff-race.js`. Suite playoff-race 693.
- **Playoffs: Gain column (2026-12-01, d0cec4d):** what adding a player does to your best playoff lineups after the cheapest drop. Value < 1 allowed here; K and D/ST barred. Suite test-playoff-stash 40.
- **Autopilot: lineup, pickups, drops, IR moves made by the extension (2026-11-30, 22c654d; extension 0.6.0; plan `docs/autopilot-plan.md`):** the worker (`extension/background.js` `apRun`; `chrome.alarms` 10 + 2 min before each kickoff a roster player plays in, every 30 min, each page load) does IR move → drop → pickup → lineup, one write each, re-reading between, tabs closed. Each decision needs its Notifications switch AND its popup switch (all off). Pickup = a FREE AGENT (never a claim) whose Value beats a starter's at a slot they fill, into an open spot. Drop rule, guards, suites: `docs/archive/progress-2026-12-01c.md` "Autopilot line". **To use: reload the extension, turn on its popup switches, then the Notifications switches.** Full: 11-30 archive "Tenth trim".
- **Stats dot graphs: more ways of analyzing (2026-11-30, branch ff-dots, plan `docs/dot-graphs-plan.md`):** one line of selects on all four (X, Y, Colour; Score spread Show, Scores, Colour, Sort). TDs (kept on the man as `td`/`tdPts`; older weeks read on first use, `season.fillTouchdowns`), won/lost + 50% line (logistic), opponents' scores. Pure `js/dot-views.js`. Suite test-dot-graphs 83.
- **Summary: "Over time" graphs (2026-11-30):** box under The chart: a line a manager, switch Place | Title % | Playoff % | Luck, week by week (`luckThrough`, `inputsAt`, `runTrend`); no saved reading = a gap. Pure `js/summary-trend.js`. Suites test-summary-trend 51, summary-trend-check 43. Tim's words and the full text: 11-30 archive, second + tenth trim.
- **Bracket: Proj for each round's week (2026-11-30, 35ea111):** every team row of every round has a **Proj** cell before "Gets here" = the Teams table's own cell for that round's week (`weekFigures`, js/playoffs-page.js). 761–1319 px: rounds two to a row. Suite playoffs-bracket-check 1367. Full: 11-30 archive "Sixth trim".
- **Points each week (2026-11-30, Tim):** one table (`draft-page.js weeksTable`): team total + every man, finished weeks, starters bold. Our draft (Drafted / Perfect / What if, + "Really scored"; Own now shows the draft) and the draft room once over. draft-review-check 649.
- **Draft room: "Your weeks so far" (2026-11-30, 6cb491e, 5168523, 3daf0f5):** under Your roster: AVG + a tile a finished week for your picks (`playedWeeks`). Following ESPN: yours = `followedTeam`, turn line = `followedSlot` (the connected team, else your slot). Suites test-perfect-draft 141, draft-review-check 611. Full: 11-30 archive, trims 7–9.
- **Draft: Perfect draft = true maximum, Season value, three goals (2026-11-30, caac558, `docs/perfect-draft-plan.md`):** `perfectOrder` (js/draft-review.js) is exact; Value = `seasonValue` (js/value.js); weekly goals best found (`perfectSearchSteps`). Full: 11-30 archive "Fifth trim".
- **Analysis: Team value by week graph (2026-11-30):** box after Weekly totals, one line per team; week N = that week's roster at `value.playerValue` off the projection copy saved as of week N; no copy = a gap; trades = dotted lines. Pure `js/team-value-history.js`; page `js/team-value-page.js`. Suites test-team-value-history 66, team-value-check 46. Full: 11-30 archive "Fourth trim".
- **Playoffs switch on Roster strength + All teams Proj avg; Change in value is Trade only (2026-11-29):** one saved choice (`site.countPlayoffs`, off): on = regular-season weeks to come plus playoff weeks to come (`capture.playoffWeeksLeft`); pure `js/count-weeks.js`. Change in value removed from every Proj | Value switch except Trade's custom lists. Suites playoff-switch-check 42, value-change-check 36. Full: 11-30 archive, third + tenth trim.
- **Playoffs: Bracket + Team guide (2026-11-30, e53b860, plan `docs/playoff-bracket-plan.md`):** two boxes at the top of Playoffs off the page's own 10,000-season run. Bracket: tap a team = they win that round (re-run, result forced); real results locked. Team guide: Best position, Who to root for. Pure `js/bracket.js`; page `js/playoffs-bracket.js`. Suite test-bracket 918. Forcing a team into or out of the field is NOT built. Full: 11-30 archive, third + tenth trim.
- **Summary: "Before week" + Send pop-up (2026-11-30, 434ac0d):** `savedBefore`, `#sendModal`. Suite summary-asof-check 58. Full: 11-30 archive, `-12-01c`.
- **Stats "Off perfect" = |slope − 1| (2026-11-10):** `charts.offPerfect` = |fit slope − 1| (intercept ignored). Suites scatter-check 230, stats-fit 155. Full text: 11-30 archive.
- **Summary: Record, LUCK, Title %, Chance (2026-11-10):** Chance = Bye % when Playoff % ≥ 90, Loser % when ≤ 10, else Playoff %, tagged, on the table, image and text. Pure `relevantChance` in js/summary-table.js. Suites summary-pick-check 44, test-summary 669. Full text: 11-30 archive.
- **Change in value (2026-11-10; Trade only since 11-29):** Value now − `value.playerValue` on the projection copy saved as of their last played week. Pure `js/value-change.js`. Suite test-value-change 36. Full: 11-30 archive.
- **Trade Chance = you over them; they/them everywhere (2026-11-10):** Chance cell = **You** (ranks the list) over **Them** (their chance at the SAME goal, same run; `scoreOffer`'s `theirs`, `theirGoalSpec`). The other-goal preview is gone. On-screen he/his/him for managers AND NFL players → they/their/them. Suite `tr-them-check` 60. Full text: 11-30 archive.
- **IR men due back: "back wk N", then a "~" estimate (2026-11-04, 1f003bd):** season.js `withReturnWeeks`: weeks current..return−1 draw "0.0 back wk 12"; later weeks where ESPN says exactly 0 (not a bye) get their last healthy projection (`projEst`, "~13.8"), never the current week. Pure parts in `js/injury-gains.js`. Suite test-ir-return 38. Full text: 11-30 archive.
- **Notifications: Auto-set best lineup (2026-10-31, 50329fa; extension 0.5.3):** since 11-30 Autopilot's lineup decision. Suites auto-lineup-check 91, test-lineup-guard 392. Full: 11-30 archive, `-12-01c`.
- **ESPN projection log (2026-10-31, separate repo https://github.com/TimothyHadfield/espn-proj-log, folder `Code Projects/ESPN Proj Log`):** GitHub Actions hourly reads every player's projections via public league 1241838, no login; `log/<season>/<date>.csv` = one row per points change. Not wired into the site. Full text: 11-30 archive.
- **Players: Player analysis panel (2026-10-28, ea0339e):** search a player by name on waivers.html. Graph 1 = future proj per saved copy; graph 2 = one line per saved copy over target weeks. Pure `js/player-history.js`. Suites test-player-history 53, pa-check 44. Full text: 11-30 archive.
- **Projection copies keep the wire (2026-10-28, 59d001a):** `rec.wire` = top 25 QB/RB/WR/TE + 10 K/DST free agents with ESPN's ROS total; no extra request. Reader `projHistory.wireAsOf`. Full text: 11-30 archive.
- **Custom trade (2026-10-28, 2f047e6):** Save keeps the ticks; "Past trades with X" table under the lists (`js/trade-history.js`). Suite custom-trade-check 29. Full text: 11-30 archive.
- **Extension 0.5.2 (2026-10-28, 666ac12):** badge only when a ticked player is missing. test-espn-tick 85+. Full: `-12-01c`.
- **Trade rows: no ± band, no yes word; "This week" column (2026-10-28, 1eb80ab):** band gone from every Trade figure, yes word from rows. **This week** after Gain = lineup projection in the first unplayed week with the deal minus without (`thisWeekOf`, js/trade-page.js). Suites `tr-thisweek-check` 81, `tr-yes-check` 42. Full text: 11-30 archive.
- **Draft "What if" (2026-10-26, 02e0faa):** swap a team's pick for anyone drafted later; men in between slide (FLIP); swaps stack; Undo / Back to normal; box with record, PF, PA, rank, playoffs ± vs real. Suites test-draft-whatif 58, draft-whatif-check 60.
- **Zero = base (2026-10-22):** a future 0 or bye counts as his position's frozen waiver line (`value.fillOf`, `filledWeek`, `restAvg`/`restProjAvg` with `fill`); lines still built from `rawAvg`. `docs/zero-base-plan.md`.
- **Ended trades + pending on Notifications (2026-10-22 night):** `js/trade-outcome.js`; sent offers remembered in `ff.trades.sent.<league>-<season>`; a missing one costs ONE `mTransactions2+mRoster+mTeam` read → declined / expired / vetoed / no longer pending; Follow up + Dismiss; every offer is level `pending`.
- **Pending moves (2026-10-22 late):** one `mPendingTransactions` read (`season.fetchPendingMoves`; `js/pending.js`, `js/pending-view.js`): offers as Pending saved-trade rows on Trade (never written to `trade.custom`); claims on Home `#pendingMoves`, Notifications "Pending", Players tag; phone via `schedule.pendingTrades`.
- **Week recap laid out (2026-12-01, Tim: "insanely messy"):** Results, The week (tiles), Booms, Busts; folds: Standings, Missed points, Positions, New injuries. `css/recap.css`. Every name and figure opens its card. Suite `recap-previews-check` 33.
- **10-17 → 10-19 lines** (Home recap + injury columns, One Value, Week recap, Proj avg weeks, proj avg grid, Best combo removed, Opponents of, icon, ESPN tabs): `docs/archive/progress-2026-12-01.md`.
- **Trade:** opens on a goal; finder → season sim on one seed → order by net increase with the goal-chance guard; custom box, Suggested (Playoffs switch `trade.sugPlayoffs`), saved/Assume, Ask AI, accept-by, bye pills, injury underline, trend arrows; sliced search (`data-ranked` on `#tradeTable` = done). No K/D/ST/Value < 1 in suggestions (`notToSuggest`). Player name → Custom trade (`trade.html?with&get&send`). Audit Phases 1–4 + phone cards (`docs/trade-audit-plan.md`).
- **Projection recheck (2026-10-16, 7cde86f):** `season.recheck()` also reloads on a current-week projection change.
- **Playoffs page (2026-10-16):** teams' Playoffs %/Bye % + playoff-week projections; players taken and available with Avg/Future/Playoff columns, Proj | Value switch. Suites `playoffs-check` 165, `playoffs-players-check` 178.
- **Other pages:** Players (waivers.html: wire + taken, Gain, Who to start, Show my players, 💎/🪙), Player card (`js/player-card.js`), Analysis, Stats, Schedule (sim, Time machine, backup export), Home, Summary, Decisions, Draft, Main menu (`leagues.html`), Notifications (`docs/notifications-plan.md`).
- **Value (`docs/value-plan.md`):** rest-of-season avg over the frozen waiver line; Proj/Value switch on Analysis, Players, Trade, Playoffs. Stub hook `FF_VALUE`.
- **Data layer:** store.js, cloud sync (Firestore `fantasy-football-th`), bridge extension for the private league, projection history + cloud carry.
- **Not built:** Phase 5a, rest of 5b, Phase 6 (old trade-rework plan; Claude recommends skipping). Cross-page ideas of 2026-10-09 (not authorized; list in the 10-16 archive).

## Open for Tim (his to decide)
Choices Claude made and Tim hasn't confirmed, in full: `docs/archive/progress-2026-10-28.md` "Open for Tim" (10-16 → 10-22 wording, labels, placements) and `docs/archive/progress-2026-10-15.md`.
- 2026-11-30 · Autopilot labels, alarms and thresholds; Dot graphs wording: `progress-2026-12-01b.md`.
- 2026-12-01 · Since you last looked: top of Home, kept per device, every move listed. Synergy: sorted by Together (draft: by Synergy); a Gain column (pair over the better one alone) proposed, not built.
- 2026-11-30 · Summary Over time: wording, placement, Place by wins then points. In full: 11-30 archive.
- 2026-11-30 · Bracket Proj: head word "Proj" before "Gets here"; coloured like the Teams table; bye row left empty; rounds two to a row at 761–1319 px; word ceiling 162 → 165. In full: 11-30 archive.
- 2026-11-30 · Draft room weeks: title, tiles AVG / WK n, note; under Your roster; followed: your team from the connection, else your slot; Setup slot dimmed shut when ESPN's. 11-30 archive.
- 2026-11-30 · Draft Perfect draft: goal labels and tiles; "Season value" / "Season" names; card keeps the site's Value; only drafted players taken. In full: 11-30 archive.
- 2026-11-30 · Bracket + Team guide; Summary Before week: names, placement, picks not saved, week wording. In full: 11-30 archive and `progress-2026-12-01b.md`.
- 10-28 → 11-29 · Playoffs switch, Change in value, Summary Chance, Trade Chance cell, Player analysis, past-trades table: `progress-2026-12-01b.md` and the 11-30 archive.
- trade.html prose ceiling (text-audit) is his call.
- Earlier: Trade audit question g; phone first trade card ~2.6 screens down; Schedule/Decisions sim chances still to the tenth; per-player current-week lock (reverses D12); availability discount. Held ideas: D/ST streaming by sportsbook line, laptop-free weekly save, Trade finder on the phone, league-wide best/worst moves.

## Authorized next steps
- **2026-11-30 · Tim: "build all the improvements you genuenily think should be built."** → `docs/december-wave-plan.md` B, C, A BUILT. E BUILT + live 12-01 (`js/win-sources.js`, Stats "Where wins come from", suite 595; hand-checked on 1241838). D BUILT + live 12-01 (626a26b). F after Start avg (both G and the points split cut). Read AFTER REVIEW first. Up to 5 builders (Tim, 11-30). After the wave: WebKit 393 check of every page, a trim list for Tim (remove nothing uninvited).
- **2026-11-30 · Tim: "go ahead and build it as recommended. Also implement it somehow into the draft room"** → `docs/start-avg-plan.md`: BUILT + live 12-01 (334a2a6; `js/start-avg.js`, suite 46): `Start 14.2 (8)` in previews, Player analysis table, Draft "Start" column. Known: "—" for players missing from the capped wire read; a week over but undecided shows the score as Proj in Player analysis' strip (older bug, untouched). Not verified: iPhone, synced copy, Trade card on a live league.
- **2026-12-01 · Tim: Perfect draft "picks players with no value and don't ever start … make sure the algorithim is "perfect""** → BUILT, merged 12-01 (Status). Still true: 4 of 20 optima proven, never-starters did not fall (team 6 keeps 3).
- **2026-12-01 · Tim: "synergy" … "put it somewhere in the cite and then let me know"** → BUILT + live 12-01, Tim told. Its Backup line needs Start avg's `played`: after that merges, see it on real data.
- Not authorized: 5a, the rest of 5b, Phase 6, the 2026-10-09 cross-page ideas.
- Pages Source = GitHub Actions: the gated `tests` run publishes only when green; `deploy-now.yml` publishes at once (used after every push).

## Standing instructions
- **Push every change when it is done.** Tim judges by the deployed site. Never push failing tests. Split into sensible commits.
- **No long test runs before a push** (Tim, 2026-10-06: "make sure you don't ever do long test runs again, and if you do it can be after the push"). Run only the suites the change touches.
- **Live in a minute** (Tim, 2026-10-06: "forget the test. push now."). After every site push: `gh workflow run deploy-now.yml -R TimothyHadfield/fantasy-football`, curl-confirm a changed file (compare with CRs stripped), tell him to hard-refresh.
- **Many agents at once** (Tim, 2026-10-06: "You should be deploying many more sub-agents"). One builder per separable part, own worktree.
- **Tim, 2026-10-08:** "if you ever have a recommended option for something, just go with it, you don't need to ask me if you recommend it."
- **Give links, not prose directions.** **Prose, not mechanics.** **Complement ESPN, don't replace it.**
- He checks numbers by hand against ESPN; when he says one is wrong he is usually right.
- His vocabulary: "players"/"users" can mean managers; "graph"/"chart" can mean a table; "cite" = site; "prepare md files for chat reset" = /checkpoint. "Player section" = the Players page (waivers.html). "Bars" in Trade = the split cells (top = you, bottom = him).
- He sends asks mid-task: finish what is in flight first, then build the new ask (a builder in parallel is fine).
- House panel shape: title → one `.lede` → controls → table → one-line key → `<details class="explain">`. Run `text-audit.mjs` after adding words.
- House preview: hover/focus card for a mouse, tap = bottom sheet; rows add up to the cell; one preview per number.
- A printed difference equals its two printed ends subtracted; round first, then sign.
- Session start: check `C:\Users\timha\Downloads\fantasy-archive-*.json` and `data/snapshots/`.
- **Summary columns** (Tim, 2026-11-10): "from now on for fantasy summary I want the columns to be record, luck, title, and then the most relevant % for that player (either bye, playoff, or loser). this means for users who have a 98% for playoffs, BYE will be shown. if you have 5% playoff and 29% loser, loser will be shown." Rule: Playoff % ≥ 90 → Bye, ≤ 10 → Loser, else Playoff (`relevantChance`).
- **A 0 counts as the base** (Tim, 2026-10-22): "I do want to count the 0 everywhere, but not as a pure 0. Make the number the base of that position. For example if a 0 value equals 13 pts proj for a WR, then replace the 0 with 13 when counting for future proj. this is also the case for BYE weeks." The base is the waiver line (manager's pick). Week cells still show ESPN's real 0/BYE.

## The rules that must not be re-litigated (full text: archive HANDOFF)
1. ESPN publishes projections, never odds — every % is our model and says so.
2. ESPN projects every future week incl. 15–18; bye = 0.00 ≠ null. D/ST projects in its bye → site forces 0 in a known bye week.
3. No bulk form: one request per week.
4. Free-agent week works only without a stats filter alongside `scoringPeriodId`.
5. Statistics return null below their data thresholds; pages print "—".
6. Never read localStorage for league config directly — `savedConfig()`/`onConnection()`.
7. State the basis of every derived number in a panel note.
8. ESPN keeps no projection history — capture it while on screen (`js/snapshots.js`).
9. A squad is its team id, never its label.
10. Trades priced by the lineup each week; per week first, total as sub-number.
11. A combo's gain is not the sum of its trades' gains.
12. Archive's durable home is `data/snapshots/<league>-<season>.json`; a console 404 when absent is expected.
13. Positional floor = 3rd-best free agent (by ROS ÷ games left); never changes who starts.
14. One red/green scale (`js/heat.js`), ±1 SD; tint is a background-image, rows set `background-color` only.
15. `js/store.js`: played week final, future week fresh 6 h, unknown never final; `recheck()` also reloads on a current-week projection change.
16. A key under a coloured table is one sentence; thresholds behind the toggle.
17. Player card: bold = "he starts" (future weeks only).
18. Trade page opens on a goal; lists ordered by net increase (2026-10-09) with the goal guard.
19. A tie is a display grouping on top of a strict sort, never a sort key; never widen `EPS`.
20. A page showing the phone's synced copy makes zero ESPN requests.
21. **No K, D/ST or Value < 1 man in a suggestion** (Tim, 2026-10-16: "stop suggesting to trade K and DEF in the suggested trades list" / "don't suggest to trade with any player who has a value under 1"). Test fixtures adapt; the rule doesn't.

## Traps
- **CI fails when a suite's assertion count FALLS** (`tests/counts.json`; 10-28 tr-yes-check 87 → 42 on purpose). Update that entry by hand (or `node run-all.mjs --bless`, ~35 min) in the same push.
- **Changing a Trade row's cells breaks other suites' cell indexes:** tr-test (`trioOff`, appeal/value index), `tr-yes-check`, `test-notify-trades` (row shape) all read rows by position. Grep tests for the old order before pushing (10-28 CI went red on test-notify-trades).
- **A sent offer gone from the waiting list costs one extra ESPN read** (`mTransactions2+mRoster+mTeam`, season.js `trackSent`); Home's request count check (`home-winpct-check`) counts the pending-moves read. Never let `git worktree remove --force` touch a worktree holding a node_modules JUNCTION: it deletes the target's files (happened 10-22; `npm ci` restored). Remove the junction first with `cmd /c rmdir`.
- **ESPN injury status is TODAY's only** (measured 10-19). The recap saves the latest week's injuries only between ESPN closing the week and the next week's first kickoff (`nextUnderWay`); older weeks are rebuilt from "played, then sat out" and claim no status. A man who sat out is filed as projected 0.0 / actual 0.0, not null.
- **ESPN tabs: never go back to page-tall frames scrolled by ESPN's page.** Chrome does not draw off-screen cross-origin frames, so they blank while scrolling. `page.screenshot` hides this; only a screencast during a real scroll shows it (`tools/espn-tab-check.mjs`).
- **CI:** a second push within minutes cancels the first run, so "deploy FAILED (cancelled)" and "NOT live after 6 min" are usually false. Confirm by curling a changed file. The gated `tests` run takes ~16 min.
- **Trade stub knobs (`tests/tr-stub-season.mjs` `specOf`):** `TR_SPARE_QB=1` builds the QB hole; `TR_BYE_MAN=110` gives Ana TE2 the week-8 bye; `TR_PO_SPIKE` adds playoff-week spikes. With K/D/ST barred, the base stub has 3 finder rows, all netting +10. Order and cap checks need `TR_SPARE_QB`.
- **Run-from-directory:** stub scenarios run from `tests/` as `node --import ./tr-register.mjs tr-test.mjs <name>` (prints `@@` JSON). Full tr-test takes ~18–60 min under load; run it in the background.
- **Other chats work on this repo at the same time.** Run `git fetch` and merge origin/main before every push. Never stage another session's uncommitted files.
- **Worktree cleanup:** `git worktree remove` often fails with "Permission denied" (OneDrive locks). The weekly sweep handles leftovers. Worktrees go under `C:/Users/timha/AppData/Local/Temp/claude/wt/`, never `.claude`.
- **Commit messages on PowerShell 5.1:** a here-string with quotes splits into pathspecs; write the message to a file and `git commit -F <file>`. The handoff file is `PROGRESS.md` (capital), `git add progress.md` misses it.
- **Local server:** port 18947 serves the main tree; 18961 served a different directory (wrong). Headless: `node ~/.claude/tools/phone-view.mjs <url> [--desktop] --do 'fill:#connLeague=1241838' --do 'click:#connSync' --do 'wait:#modeBadge.live' --out x.png`.
- `tests/text-ceilings.json` caps on-screen prose per page; raising one is Tim's call. Playoffs is 165.
- `run-all.mjs` takes ~30–40 min serial (~75 suites). Counts in `tests/counts.json` may only rise.
- **Network outages kill subagents.** Resume with SendMessage. Builders' fresh worktrees need `npm ci` in tests.
- Chaining a push after test output with `;` pushes even when a suite failed.
- Suites reading Trade must wait for `data-ranked` / `settle()`, never a fixed time.
- `settleGoal` returns on "not ranked by your…"; `searchOnce` has its own wait.
- The stub answers instantly; test load order with `TR_WEEK_DELAY=150`.
- He gains is reach-weighted under "Win it all"; the flat figure is `offer.theirPoints`; page code goes through `hisSideOf()`. Never feed netted numbers to the sim.
- A child scenario returns via `emit()` from `tests/emit.mjs`, never `console.log` + `process.exit`.
- Green on Windows is not green on CI.
- An assertion guarded by `if (x.length)` with no else passes vacuously.
- `.pending` in `css/app.css` is a whole notice banner. `textContent` reads sr-only text too.
- Stale-module trap: Pages serves js with `max-age=600`; a new export can take ten minutes.
- Tim's league (476225250, private; never read it) has a 1-day trade review period.
- Shared machine: Tim's OCR jobs can hold cores. Never `taskkill /IM node.exe`.
- Shell: multi-line `node -e` gets mangled; write scripts with Write, or use a python heredoc.
- Test account: none needed; the public league 1241838 is the live fixture.

## Decisions
Full text of D1–D16 and every 2026-09-27 → 2026-10-07 decision: `docs/archive/progress-2026-10-15.md` "Decisions".
- 2026-10-15 · Yes-chance (`js/accept.js`) replaces D3; words likely ≥ 60%, unlikely < 35%.
- D4 · Title goal prices playoff weeks; "last" goal = regular season only.
- D9 · Floor applied at assessment, never selection.
- D10 · Private league via `extension/` bridge; phone reads a Firestore sync.
- D11 · `TIE_BAND = 0.4` pp. D12 · A kicked-off week is out of a trade's span. D13 · Child scenarios return via `tests/emit.mjs`.
- 2026-10-09 · Trade lists ordered by net increase; 10-15 goal guard on top, judging the unrounded change.
- 2026-10-15 · Forced cut = least points lost first, Value breaks ties. Floor ranks the wire by ROS ÷ games left.
- 2026-10-12 · +1 a week floor on finder rows; Total = Appeal + both gains.
- 2026-10-16 · K/D/ST/Value < 1 barred through the engine's existing `skip` (ticked men still pass), not a post-filter, so Suggested and the finder agree.
- 2026-10-16 · Test fallout from that rule fixed with stub env knobs (`TR_SPARE_QB`, `TR_BYE_MAN`), not by loosening the rule.
- 2026-10-16 · Name → trade passes state by URL params (the site's existing `with/get/send` deep link), stripped after use.
- ~~2026-10-16 · Playoffs Future avg skips 0 weeks; Playoff avg counts them (Tim).~~ Replaced 2026-10-22: in both, a 0 or bye counts as the waiver line.
- 2026-10-22 · A future 0/bye week = his position's frozen WAIVER line (not the starter line, not a mix). Lines stay built from the raw average (no circularity). `docs/zero-base-plan.md`.
- 2026-10-18 · Proj avg = regular-season weeks not yet started; season over → whole season again. One rule, `projAvgWeeks` in `js/proj-avg-grid.js`.
- 2026-10-19 · A man's Value is ONE figure everywhere: `value.playerValue` = `valueOf(restAvg over every week left)`. Only week/slot cells are per-week conversions.
- 💎/🪙 flat ±2 on the plain average, Tim 2026-10-19. Marks (Trade + Players) and Appeal read ESPN's plain season average; exactly 2.0 counts. e23309a.
- 2026-11-04 · An IR man's weeks after his return = his last healthy projection (backtest: MAE 1.33, the best of four rules; figures in the 11-30 archive). Estimates feed every future-week sum (Future avg, trend arrows, Proj avg), on purpose: one seam.
- 2026-10-28 · This week = raw lineup change in the first unplayed week (not netted, not reach-weighted), ends rounded before subtracting; the ± band stays only where the method is explained.

## NOT verified
- **Since / Synergy / Perfect draft (12-01):** Since: a signed-in phone copy, two real visits 6 h apart, odds equal to Schedule's to the digit. Synergy: the Backup line on a real synced copy, Tim's league and an iPhone. Perfect draft: 16 of 20 optima unproven, iPhone speed, a live snake league; shared `optimalLineup` is not optimal in a league with both RB/WR and WR/TE slots (left alone). No full run-all on any.
Full per-feature lists for 10-16 → 10-22: `docs/archive/progress-2026-10-28.md` "NOT verified". Short form:
- **Everything since 10-16 is headless only** (WebKit 393 + desktop, demo + public league 1241838). Never seen on Tim's private league, his iPhone, or the real Firestore synced copy (stub-tested at real size).
- **Autopilot (11-30):** NO ESPN write ever tried (add, drop, IR move: bodies from the GitHub sources in each guard's header); alarms never run in a real Chrome; 0.6.0 not loaded in Tim's Chrome; panel seen headless only, with a made-up extension on 1241838; at 393 px WITH an extension the five switches leave the list no room. Full: 11-30 archive.
- **Practice (12-01):** 0.7.0 never loaded in his Edge; live ESPN and "Gained/Cost" past-week scores stub only; notify-check `demo` failed once for the builder, 4/4 on merged main.
- **Dot graphs (11-30):** no iPhone; private league's TDs; TDs reaching the phone's synced copy. Plan BUILT.
- **Summary Over time (11-30):** past-week Title % / Playoff % on a real league are stub-tested only (1241838 has no saved readings, so it draws today's point and says "No saved projections for 11 of 12 weeks"; the private league's archive was not read); speed on a real iPhone not measured.
- **Bracket Proj (11-30):** WebKit only (393, 1024, 1440; demo + 1241838), no real iPhone; a played playoff week ("—") and a partly projected week seen with stub data only. Full: 11-30 archive.
- **Draft room weeks (11-30):** a draft in progress, the slot rule and the ESPN-slot turn line: stub-tested only (1241838: auction). Teams/Rounds typed. Trim 9.
- **Draft Perfect draft goals (11-30):** demo data only (1241838 is an auction); no iPhone speed; weekly goals best found. Full: 11-30 archive.
- **Team value by week (11-30):** headless only; a multi-week line and a trade line on a real league are suite-tested only (1241838 holds no saved copy and has no trades). Full: 11-30 archive.
- **Bracket + Team guide (11-30):** headless only (demo + 1241838), no real iPhone; real playoff results stub-tested only; seeds after the regular season come from the sim, not ESPN; divisions, head-to-head tie-breaks and reseeding are not modelled; Schedule's "Title ±" can differ by about a point from the guide. Full list: 11-30 archive "Third trim".
- **Summary Before week (11-30):** the saved-reading path is stub-tested only (1241838 has no archive; the private league's was not read); picking a past week logs a 404 for the missing archive file. Full: 11-30 archive.
- **Player analysis / wire / past-trades table (10-28):** seeded copies + stubs only; no real wire row seen in the graph; no real ESPN trade/offer record in the table; full tr-test of the changed `custom`/`savedGroups` scenarios left to CI; extension 0.5.2 not reloaded in Tim's Chrome.
- **Playoffs switch (11-29):** headless on 1241838 (weeks 13–14 regular, 15–17 playoff to come) and the stub. Not seen: a regular season that is over with playoff weeks left, a playoff week in progress, Tim's league, his iPhone. Full: 11-30 archive.
- **Chance you/them + they/them (11-10):** demo league + suites only; the Them half is not seen on a real league. Full: 11-30 archive.
- **This week column (10-28):** stub + suites + live curl; not seen at 393 px on his league mid-week.
- **Ended trades / Pending moves:** NO REAL ESPN pending or trade-history record ever seen; shapes from cwendt94/espn-api and dustinJ15/fantasy (cited in `js/pending.js`, `js/trade-outcome.js`).
- **Zero = base:** lineup trade engine and Proj-mode slot grids still use the positional floor, not the fill (on purpose).
- **ESPN tabs:** not seen signed in, in Tim's Chrome, or on his private league; hard flick still blanks Analysis's bottom briefly.
- **Draft What if:** a card opened over the board after a swap on a phone (likely the test's mouse).
- **IR return (11-04):** headless on 1241838; the phone's synced-copy path not seen with real Firestore data; the Players trend-arrow note wording is stale; tr-test 1222/1222 alone but timed out inside run-all. Full: 11-30 archive.
- Playoffs %/Bye % = Schedule's sim: same seed reasoned and tested on demo only.
- Earlier (10-06 → 10-15) gaps: `docs/archive/progress-2026-10-16.md` NOT verified.

## Rejected / parked
- ~~Injury-aware trade pricing~~ · 2026-09-20 · needs a miss probability ESPN doesn't publish.
- ~~D/ST streaming by Vegas totals~~ · 2026-09-20 · no odds feed (2026-10-06: a free feed found; his call).
- ~~Near-tie variance helper~~ · 2026-09-20 · +0.4 pts win prob.
- ~~Buy-low/sell-high from usage~~ · 2026-09-20 · research project.
- ~~Three-team trades~~ · ESPN blocks them.
- ~~Projection-drift chart~~ · until December.
- ~~Pure client-side private-league read~~ · impossible (third-party cookies).
- Draft page · parked except the What if and Synergy Tim asked for; don't touch unless asked.
- ~~V20 disable the week picker~~ · 2026-09-27 · measured live, not inert.
- ~~"Also send" suggestions~~ · 2026-09-29 · Tim: "I haven't found them usefull at all yet".
- ~~Trade custom lists' SD hover~~ · 2026-10-06 · Tim: "Remove the SD one."
- ~~Silencing the snapshot-probe 404~~ · 2026-10-06 · needs a hack.
- ~~2-for-1 fills the freed spot from the wire~~ · 2026-10-15 · changes 0 with the floor; "best" FA flatters.
- ~~`run-all --jobs` by default~~ · 2026-10-06 · saves little, timing suites flake.
- ~~Best combo panel~~ · 2026-10-18 · Tim: "Remove the best combo section of the cite". Don't bring it back.
- ~~Depth map on Trade~~ · 2026-10-18 · Tim: "the depth map is useless and I don't like it".
- ~~Trade audit Phase 4 💎/🪙 scaling~~ · 2026-10-19 · Tim: "… Keep it at the +2/-2 mark". Reverted e23309a; don't bring it back.
- ~~± band and yes word on Trade rows~~ · 2026-10-28 · Tim asked them removed.
- ~~TR_SPARE_QB alone for trade-progress's bye card~~ · 2026-10-16 · it took Bills D/ST's slot; the bye moved to Ana TE2 instead.

## Map
- Pages: index, stats, analysis, schedule, playoffs, waivers (Players), trade, decisions, summary, notifications, leagues, draft, debug.
- Trade: `js/trade.js` (engine, pure), `js/trade-odds.js`, `js/trade-page.js` (wiring, ~12k lines; `notToSuggest`, `thisWeekOf`, URL tick on load), `js/trade-cards.js` (`gainWeeksSpec`), `js/accept.js`, `js/ask-ai.js`, `js/accept-by.js`, `js/links.js`. Grid: `js/proj-avg-grid.js`.
- Playoffs: `js/playoffs-page.js`, `js/playoffs-players.js`.
- Pending / outcomes: `js/pending.js`, `js/pending-view.js`, `js/trade-outcome.js`. Recap: `js/week-summary.js`, `js/week-summary-page.js`, `js/injury-gains.js`.
- Shared: `js/espn.js`, `js/season.js`, `js/forecast.js`, `js/store.js`, `js/cloud.js`, `js/connection.js`, `js/player-card.js`, `js/value.js`, `js/heat.js`, `js/floor.js`, `js/sortable.js`, `js/prefs.js`, demo `js/demo.js` + `js/demo-rosters.js`.
- Tests: `cd tests; node <suite>.mjs` (deps in `tests/node_modules`); `node run-all.mjs` registry. Measured 2026-10-28: tr-test 1224/1224, tr-thisweek-check 81, tr-yes-check 42, test-notify-trades 76. Earlier counts in the archive Map.
- Hosting: Pages Source = GitHub Actions; `.github/workflows/test.yml` (five shards) then gated deploy; `deploy-now.yml` publishes at once. `gh run list -R TimothyHadfield/fantasy-football -w tests`.
- Project path: `C:\Users\timha\OneDrive\Desktop\my-website\Code Projects\Fantasy Football`. Tim's league 476225250 (private, 10 teams, 14 regular weeks, 6-team playoffs weeks 15–17). Public test league 1241838.
