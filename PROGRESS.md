# Fantasy Football — progress

Live: https://timothyhadfield.github.io/fantasy-football/ · Repo: https://github.com/TimothyHadfield/fantasy-football

## START HERE
_Last updated 2026-12-31 (Save whole season); last full checkpoint 2026-12-15. Nothing is in flight. For Claude only; Tim doesn't read this. Catch-up authorizes nothing: only "Authorized next steps" below is approved work._
1. Read this file, then the last entries of `chat.md`.
2. **Live = newest `main`** (each page carries its commit in `<meta name="build">`, stamped at deploy). The OneDrive checkout lags: `git fetch`, branch from `origin/main`. Leave the untracked `test-cloud-wiring.mjs`, `waivers-page.js`, `js/bots.js`, `tests/baseline-ai.js`, `$p/` there (not ours; stray files from other sessions).
3. Nothing is ever deleted; old detail is in `docs/archive/`. This file before the 12-15 trim, byte-identical: **`docs/archive/progress-2026-12-15.md`** (every Status line in full: ids, suites, measurements; each 12-15 builder's own Open and NOT verified lines). Before that: `progress-2026-12-03.md` (redesign wave, 12-01 pause notes), `progress-2026-11-30.md` ("trims" 3–10), `progress-2026-10-28.md` (Status 10-16 → 10-26), `progress-2026-10-16.md`, `progress-2026-10-15b.md` (Phase 2–4), `progress-2026-10-15.md` (Decisions D1–D16), `progress-2026-10-09.md`, `progress-2026-10-06.md` (per-feature paragraphs with data shapes: read the matching one before touching a feature), `progress-2026-10-02.md`, `progress-2026-09-21.md` (the old 250 KB PROGRESS), `handoff-2026-09-21.md` (rules 1–18 in full). Queues: `AUDIT.md`, `docs/trade-rework-plan.md` (4 and 6 not built).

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
- Anything built 11-30 → 12-15 (Season review, Home playoff box, the redesign slices, More visuals, Averages, Autopilot, Bracket, Perfect draft …) → its paragraph in `docs/archive/progress-2026-12-15.md`; page shape → `docs/redesign-shell-notes.md`.
- Trade test stub (`tests/tr-stub-season.mjs`) → its header, plus `specOf`'s env knobs (below, Traps).

## Goal right now
Tim, 2026-09-21: "I basically want to keep working on big improvements in the display, formating, and calculation system with the cite. Something I want to get down really well is the Trading system. I want the cite to offer virtually the perfect trade to the user."
Since 2026-09-29 he sends one concrete feature ask at a time. Tim, 2026-12-15: "One thing is fantasy the regular season ended so we could do some stuff with that." No job is in flight; the next thing he sees should be the list under "Open for Tim".

## Status (all on `main`, live)
Short lines, newest first. Full text (Tim's words, method, ids, suites, measurements): `docs/archive/progress-2026-12-15.md`.

**Season vault 2026-12-31** (plan: root `manager-data/ideas-2026-12-31/fantasy-vault-plan.md`; `js/cloud.js` "the season vault", test-season-vault): the account copy now also holds the draft (`parts/draft`), every weekly reading this laptop has (`parts/reading-N` once each, list `parts/readings`) and the playoff weeks' moves. The index gets `final` only from Jan 7 and only once every document reads back; automatic sends then skip it, the button (also for an earlier season, 2026 on) still sends. A refused week is named in the bar. +3 writes, +52 KB, 2.5 MB in all on 1241838; rules unchanged. An old open tab that syncs drops the mark; the next automatic send sets it again. **NOT verified:** the real Firestore copy, Tim's league. **Waiting for Tim:** open the site on the laptop on or after Jan 7 until the bar says "Final 2026 copy sent".

**Is ESPN right? 2026-12-31** (vault slice 2; Stats > ESPN's projections; `versusAverage`, `byGap` in `js/proj-accuracy.js`): "By gap" tab + one line against a player's own average. 1241838: 0.35 closer.

**Our advice 2026-12-31** (vault slice 3; `js/as-of.js` the only way in, `js/advice-check.js`, `js/advice-page.js`): 1241838 +2.27 ± 2.12. Cut-offs fixed: don't tune.

**Save whole season 2026-12-31** (87997c2; Schedule > Time machine; headers of `js/season-save.js`, `js/zip.js`): every ESPN answer, raw, in one zip in Downloads + a Pass/Fail check read off the zip. 1241838: 165 reads, 64 MB, 96 s. Extension 0.8.0 adds chat, activity, week 0 (extras: a refusal is only a Note). Live page + extension 0.7.1: complete, 4 min, extras noted. **Tim's league SAVED 01-01 22:16** (`Downloads/fantasy-season-476225250-2026-2027-01-01-2213.zip`, 63.5 MB, ~3 min; `checkSeason` rerun in Node on the file: all Pass, 164 parts, week 17 still open). Missing: chat, activity, week 0 (the running extension is still the old one; 0.8.0 is on disk in this checkout, which is the folder Edge loads; an Edge start at 14:06 did not pick it up). **Claude can do the save:** `Start-Process 'https://timothyhadfield.github.io/fantasy-football/schedule.html#save-season'` opens it in Tim's default browser, EDGE, and it starts by itself (10c9d97); the tab's title shows progress and a Web Lock keeps the tab awake (857266f; the first try, without these, gave no file in 13 min, cause not seen, sleeping tab suspected). Watch Downloads, then run `checkSeason` on the file (print only its lines). **NOT verified:** any chat answer (401 unsigned; shapes from cwendt94/espn-api). The Draft page's room and practice results are in `site/storage.json` too (their keys name no league). **Left:** final save Thu Jan 7; Tim reloads the extension in Edge before it.

**New-user bugs 2026-12-30** (list: `manager-data/new-user-test-2026-12.md` at the Code Projects root):
- Finished playoff rounds seat ESPN's own winners and seeds, on the bracket, Home and the odds (`playoffSeeds`/`realBracket` in `js/capture.js`, `seatReal` in `js/forecast.js`); unplayed rounds are simulated as before.
- Every league box takes an ID or a pasted ESPN link (`js/league-id.js`). "Pick your team" goes away on picking. "right nine" etc. follow the lineup size (`js/count-words.js`). The rest: chat.md 12-30.
- The "newer version" bar compares the build stamp, not only Last-Modified (`js/site-status.js`; both workflows write it).

**Built 2026-12-15 (evening wave):**
- **Season review (8e955a5; Tim's go: "Season review page: one page per manager … It can be sent as an image like Summary"):** `season-review.html`, fifth League link "Review". Manager picker + Send (`js/send-card.js`). Boxes: Season (six tiles + a bar a week), Draft, Best pickups, Trades, League awards. **No new formula:** pure `js/season-review.js` reads `luckThrough`, `missedPoints`, `fetchDecisionWorld`; regular season only. **Draft box + "Best draft" award (47b6012):** the Draft page's review moved, lines unchanged, into shared `js/draft-world.js` (`assembleDraft`, `demoDraftWorld`, `liveDraftWorld(cfg, {snakeOnly})`); `byeWeekOf` now in `js/bye-week.js`. The perfect draft is searched in slices (about 3–8 s). Auction (1241838): one line, no award. test-season-review 105.
- **Redesign: every page is now in the redesign's shape** (plan + Tim's ask verbatim: `docs/redesign-plan.md`, BUILT section; nothing removed). First part live 12-02 (aac3daa: shell with five tabs Home · Team · Trade · Players · League, phone bottom bar, connection strip, `js/sections.js` chips; Player lab `player.html` off the nightly nflverse file `data/usage-2026.json`, Action `usage-data.yml`; Draft room weeks + `js/draft-board.js`; Stats; Schedule + Playoffs; Players). The last three on 12-15, layout, order, chips and words only, no calculation touched:
  - **Analysis (aa73413)** (box "Roster shape", `#rosterRadar`) and **Trade (0687ead)** ("Setup" = `#tradeSetup`, closed, at the foot): 12-15 archive line 14.
  - **Home (f4672f5; new `js/home-playoffs.js`):** week picker in a `.page-bar`; Data source is the `.page-foot` (same ids); matchups note behind "How this works" with an "Our model" tag (rule 1). **Playoff box `#playoffPanel`**, first on the page, live leagues only, in the playoff weeks (`homePlayoffs.inPlayoffWeeks`): your game, three chance tiles, "Root for X over Y: title +N%", other games, byes, bracket link. NO NEW FIGURE: the Playoffs page's `loadLive` read and `bracket.runBracket` (10,000 runs, seed 20260901); games are ESPN's real `playoffGames`. Outside those weeks it reads nothing. home-playoffs-check 68.
- **Loose ends (72fbcee):** (1) Analysis "Team value by week" empty on 1241838 is NOT a break: measured, the box is empty 16–18 s while the weeks are read, then draws (same before the slice); it now says "No Values to draw yet." meanwhile. (2) Home: in playoff weeks `#pendingMoves` sits under `#matchups` (`placePending`); the injury table draws "Est. return" / "Up while out" only when some row has one; upcoming matchup cards draw `homeWinPct` as a `mini-viz.splitBarHtml` bar; the playoff box holds its space while it is read (`paintPlayoffBox`; shift when it fills = 0 px). (3) Player lab "Points by source" 100% Other on a real league: FIXED (`usage.scoringItemsOf(schedule)`; kept copies re-read once, `KEEP_V = 2`); Josh Allen on 1241838 now Touchdowns 52%, Yardage 57%, Catches 0%, Other −9%. Not built from the plan's Home list: the bench "biggest miss" one-liner.
- **CI fix (512167f):** two page bugs (`js/connection.js`: the stale strip leads with "Out of date"; `waivers.html`: Who to start back on top of its list, Tim's 10-09 ask) and two stale tests (touch-check, wv-start-check); `.tc-lab`/`.tc-held` rules now in `css/app.css`.

**Earlier (one line each):**
- **More visuals (12-09; Tim: "more visuals on representing data and more creative ways to show them. (not necessarily just charts)"):** `docs/visuals-plan.md`; shared pure `js/mini-viz.js` (bars, strips, meters, swing and split bars, dot ladders, stacked rows; "Table | Graph" switch `wireViewSwitch`, prefs `<page>.view.<box>`); pictures carry `data-viz` so text-audit counts them as data. No new figure. On Stats, Schedule, Playoffs, Analysis, Trade (`js/lineup-build.js`), Players. test-mini-viz 69.
- **Averages on the graphs (12-09; Tim: "I want graphs to have a little more advanced details, such as averages or medians shown for specific things depending on the settings"):** one look in `js/charts.js` (`REF`, `refLine`/`refPath`/`refLabel`, `meanOf`, `medianOf`, `meanAcross`, `meansByX`): a dashed "Avg" on the Stats, Schedule, Team value, Proj history, player menu and Player lab graphs; skipped where no honest average exists. stats-fit 199, charts-check 185.
- **December wave (11-30 → 12-01, `docs/december-wave-plan.md`):** Schedule Rest of season (pure `js/playoff-race.js`); Playoffs Gain column (Value < 1 allowed here, K and D/ST barred); Stats "Where wins come from" (`js/win-sources.js`) and "ESPN's projections" box (plan part F); Home Since you last looked (`js/since.js`; per device, baseline 6 h+ old); Synergy on Players + Draft room (`js/synergy*.js`; `docs/synergy-plan.md`); Start avg (`js/start-avg.js`; `docs/start-avg-plan.md`; "—" for players missing from the capped wire read); Players player menu (`js/player-detail.js`); Week recap laid out (`css/recap.css`).
- **Autopilot (11-30, 22c654d, extension 0.6.0; practice + History 12-01, 65bd435, extension 0.7.0; `docs/autopilot-plan.md`):** the worker (`extension/background.js` `apRun`) does IR move → drop → pickup → lineup, one write each, re-reading between. Each decision needs its Notifications switch AND its popup switch (all off); site switch on with popup switch off = practice (logged, nothing sent; `extension/practice.js`). Pickup = a FREE AGENT, never a claim. **To use: reload the extension, turn on its popup switches, then the Notifications switches.**
- **Draft (11-30 → 12-01, `docs/perfect-draft-plan.md`):** Perfect draft = true maximum (`perfectOrder` exact), Season value (`seasonValue`), three goals, search rebuilt 12-01 (8562dc1; ~1–2 s avg, 3–5 s low); Points each week table (`weeksTable`); Draft room "Your weeks so far", `followedTeam` / `followedSlot`, board.
- **Playoffs:** Bracket + Team guide (11-30, `docs/playoff-bracket-plan.md`; pure `js/bracket.js`; forcing a team into or out of the field NOT built); Proj per round (`weekFigures`); Playoffs switch `site.countPlayoffs` on Roster strength + All teams Proj avg (`js/count-weeks.js`).
- **Summary:** columns Record, LUCK, Title %, Chance (`relevantChance`); "Before week" + Send pop-up (`savedBefore`, `#sendModal`); "Over time" graphs (`js/summary-trend.js`). **Stats:** dot-graph selects (`js/dot-views.js`, `docs/dot-graphs-plan.md`); "Off perfect" = |fit slope − 1| (`charts.offPerfect`).
- **Analysis Team value by week (11-30):** `js/team-value-history.js` (pure), `js/team-value-page.js`; no saved copy = a gap; trades = dotted lines. **Change in value (11-10; Trade only since 11-29):** `js/value-change.js`.
- **Trade Chance = You over Them; they/them everywhere (11-10):** `scoreOffer`'s `theirs`; on-screen he/his/him → they/their/them for managers AND NFL players. **IR men due back (11-04):** "0.0 back wk 12", then "~13.8" (`season.js withReturnWeeks`; never the current week).
- **ESPN projection log (10-31):** separate repo https://github.com/TimothyHadfield/espn-proj-log, hourly Action, not wired in. **Player analysis panel (10-28)** on waivers.html, `js/player-history.js`.
- **Trade:** opens on a goal; finder → season sim on one seed → order by net increase with the goal-chance guard; custom box, Suggested (Playoffs switch `trade.sugPlayoffs`), saved/Assume, Ask AI, accept-by, bye pills, injury underline, trend arrows; sliced search (`data-ranked` on `#tradeTable` = done). No K/D/ST/Value < 1 in suggestions (`notToSuggest`). Player name → Custom trade (`trade.html?with&get&send`). Audit Phases 1–4 + phone cards (`docs/trade-audit-plan.md`).
- **Other pages:** Players (waivers.html: wire + taken, Gain, Who to start, Show my players, 💎/🪙), Player card (`js/player-card.js`), Schedule (sim, Time machine, backup export), Decisions, Main menu (`leagues.html`), Notifications (`docs/notifications-plan.md`). **Value (`docs/value-plan.md`):** rest-of-season avg over the frozen waiver line; Proj/Value switch; stub hook `FF_VALUE`. **Data layer:** store.js, cloud sync (Firestore `fantasy-football-th`), bridge extension for the private league, projection history + cloud carry.
- **Not built:** Phase 5a, rest of 5b, Phase 6 (old trade-rework plan; Claude recommends skipping). Cross-page ideas of 2026-10-09 (list in the 10-16 archive).

## Open for Tim (his to decide; defaults taken, he has answered none)
**From 2026-12-15, one list:**
- **Report still owed to him:** the redesign plan's "Recommend removing" list, all kept so far (per-page Demo / My ESPN league switch, Trade's All teams · proj avg grid, Playoffs Players list, Analysis Weekly totals, Stats Score distribution, `debug.html` and its footnote link) and its questions a–f. Draft-room question (recommended no, not done): fall back to league 1241838 for real points when none is connected.
- **Analysis:** chip names; the new "Roster shape" box kept beside Team value (remove it?); Team value says "No Values to draw yet." while a league is being read (not strictly true for those 16 s; a "Reading…" line would be new wording).
- **Trade:** chip names; Custom above the All teams grid; source, measure, week and cost in a closed "Setup" at the foot; the deadline line's wording left as it was.
- **Home:** the playoff box's words (the three tile names, "Root for X over Y: title +N%", "A v B: doesn’t matter to your title chance", its ledes); it shows on a live league in its playoff weeks only, not the sample league; its placeholder is a wordless dashed card under "Playoffs"; the win-chance bar sits between the two sides and the sentence; the injury table is the Player column alone when nobody has a return date or a gainer; the Week label is screen-reader only; Demo / My ESPN league + the season bar sit in the page foot; "Proj · Pts" on the first matchup card only.
- **Players / shell:** the Table | Ladder switch sits above Who to start; the stale strip says "Out of date" before the league name.
- **Season review:** nav word "Review"; box names, tile labels, award names; pickups and trades count STARTED points only; "who won" a trade is only the larger total in bold; top 5 pickups. Draft box: measured on "Best avg week", not "Most value" or "Best worst week"; "Best draft" = highest Drafted figure, not closest to their own perfect draft (ten searches, 30 s or more); the box sits second; the words "Auction draft: the perfect draft is for snake drafts only."; the page's word ceiling went 74 → 119.

**Older (in full: `docs/archive/progress-2026-12-15.md` "Open for Tim" and the archives it names):**
- 10-28 → 12-01 · wording, names and placement of: Since you last looked, Synergy (a Gain column proposed, not built), Autopilot (labels, alarms, thresholds), Dot graphs, Summary Over time + Before week + Chance, Bracket + Team guide + Proj, Draft room weeks, Perfect draft goals and the "Season value" name, Playoffs switch, Change in value, Trade Chance cell, Player analysis, past-trades table.
- trade.html prose ceiling (text-audit) is his call.
- Earlier: Trade audit question g; phone first trade card ~2.6 screens down; Schedule/Decisions sim chances still to the tenth; per-player current-week lock (reverses D12); availability discount. Held ideas: D/ST streaming by sportsbook line, laptop-free weekly save, Trade finder on the phone, league-wide best/worst moves.

## Authorized next steps
- **None open.** Every dated go from Tim is built and live: 11-30 "build all the improvements you genuenily think should be built." (`docs/december-wave-plan.md` A–F), 11-30 Start avg, 12-01 Perfect draft search (still true: 4 of 20 optima proven, never-starters did not fall), 12-01 Synergy, the 12-01 redesign ask (finished 12-15). The lines in full: 12-15 archive.
- 2026-12-15 · Tim's evening go ("alright do whatever work you think we should do related to fantasy football, board and card games, and smart advisor. …") was for that evening's wave. It is spent; it does not carry over.
- **Not authorized, and each needs a plan Tim sees first (`/plan`):** the 2027 season rollover. ("Is ESPN right?" and "Our advice" are BUILT, on his 12-31 go; advice on pickups and trades is not.) Also not authorized: 5a, the rest of 5b, Phase 6, the 2026-10-09 cross-page ideas, the six 12-01 ideas (Fragility, Projection trust, Dead bench spots, Same-game ties, Manager habits, Flex timing).

## Standing instructions
- **Push every change when it is done.** Tim judges by the deployed site. Never push failing tests. Split into sensible commits.
- **No long test runs before a push** (Tim, 2026-10-06: "make sure you don't ever do long test runs again, and if you do it can be after the push"). Run only the suites the change touches.
- **Live in a minute** (Tim, 2026-10-06: "forget the test. push now."). After every site push: `gh workflow run deploy-now.yml -R TimothyHadfield/fantasy-football`, curl-confirm a changed file (compare with CRs stripped), tell him to hard-refresh.
- **Many agents at once** (Tim, 2026-10-06: "You should be deploying many more sub-agents"). One builder per separable part, own worktree. But 12-02, after hours of 15–20 agents: "It's been far too long working to not be done yet." → work small (2–4 builders), ship each piece live as it lands.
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
- **CI:** a second push within minutes cancels the first run, so "deploy FAILED (cancelled)" and "NOT live after 6 min" are usually false. Confirm by curling a changed file. The gated `tests` run takes ~16 min. The last run that was NOT cancelled is the truth.
- **Trade stub knobs (`tests/tr-stub-season.mjs` `specOf`):** `TR_SPARE_QB=1` builds the QB hole; `TR_BYE_MAN=110` gives Ana TE2 the week-8 bye; `TR_PO_SPIKE` adds playoff-week spikes. With K/D/ST barred, the base stub has 3 finder rows, all netting +10. Order and cap checks need `TR_SPARE_QB`.
- **Run-from-directory:** stub scenarios run from `tests/` as `node --import ./tr-register.mjs tr-test.mjs <name>` (prints `@@` JSON). Full tr-test takes ~18–60 min under load; run it in the background.
- **Other chats work on this repo at the same time.** Run `git fetch` and merge origin/main before every push. Never stage another session's uncommitted files.
- **Worktree cleanup:** `git worktree remove` often fails with "Permission denied" (OneDrive locks). The weekly sweep handles leftovers. Worktrees go under `C:/Users/timha/AppData/Local/Temp/claude/wt/`, never `.claude`. On 12-15 `git worktree list` still showed 23 old ones (not removed, not checked one by one). Branches `rd-analysis` and `rd-trade` read as unmerged only because their one commit each was cherry-picked (1b3c071, ce7435e). A swept worktree may hold no files: look at the branch's commits.
- **Commit messages on PowerShell 5.1:** a here-string with quotes splits into pathspecs; write the message to a file and `git commit -F <file>`. The handoff file is `PROGRESS.md` (capital), `git add progress.md` misses it. The chat file is `chat.md` (lower case; the project `CLAUDE.md` links it as `CHAT.md`).
- **Handoff caps:** this file 40 KB, `chat.md` 60 KB. A wave's builders each add lines and blow them in one evening (12-15: 61 KB and 64 KB): have builders add two or three lines, and run `/checkpoint` after a wave.
- **Local server:** port 18947 serves the main tree; 18961 served a different directory (wrong). Headless: `node ~/.claude/tools/phone-view.mjs <url> [--desktop] --do 'fill:#connLeague=1241838' --do 'click:#connSync' --do 'wait:#modeBadge.live' --out x.png`.
- `tests/text-ceilings.json` caps on-screen prose per page; raising one is Tim's call. Playoffs is 146 in the file (these notes said 165 until 12-15; the file wins). Its one long `measured` note line conflicts at every merge: keep both sides' text.
- `run-all.mjs` takes ~30–40 min serial (164 entries in `tests/counts.json` on 12-15). Counts there may only rise; they are floors, so a suite can count more today (the notes say nav-check 500, the file holds 244).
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
- Shared machine: Tim's OCR jobs can hold cores. Never `taskkill /IM node.exe`. Under a wave the laptop sits at 100% CPU and a suite takes 1–8 min; timeouts then are load, not bugs (rerun alone).
- Shell: multi-line `node -e` gets mangled; write scripts with Write, or use a python heredoc.
- Test account: none needed; the public league 1241838 is the live fixture (an AUCTION league, past its trade deadline, in its playoffs since week 15: no snake draft, no trades, no upcoming regular-season game to look at).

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
- 2026-12-15 · Season review and the Home playoff box add no formula: each figure is read off the module that already prints it (`luckThrough`, `missedPoints`, `js/draft-world.js`, `bracket.runBracket` with the Playoffs page's runs and seed). The Draft review lives in ONE place, `js/draft-world.js`, for both pages.

## NOT verified
**The 2026-12-15 work, one list** (each builder's own lines: 12-15 archive):
- **All of it:** never seen on an iPhone itself, on Tim's private league, or on the phone's real synced copy (code paths only). Locally only touched suites ran (tr-test: `fresh` only; no run-all); the full registry was green in CI on 9a87614 (run 49713364323), which is Linux, stub and sample data.
- **Home:** the win-chance bar on a matchup card was NEVER seen in a browser (no league on hand has an upcoming regular-season game): home-winpct-check on stub leagues only. Playoff box: Reach the final / Win the title were not read side by side with the Playoffs page by eye (equality is home-playoffs-check's); the states won / lost / bye / later rounds / "ESPN's pairs differ from the seeding" are stub-tested only (1241838 was in round 1); the placeholder's height with a team picked was set from the filled box (533 / 415 px) and not re-measured.
- **Trade slice:** a live league with full trades listed (1241838 is past its deadline: the empty note and Near misses were seen, trade cards on the sample league only).
- **Season review:** the real share sheet (Share is hidden in headless WebKit; Download and Copy not pressed); a real league with a trade; a league mid-season ("Through week N of M", suite only); a synced copy without decisions (the sentence in Pickups and Trades, code reading only); "My ESPN league" pressed with nothing connected. **Draft box:** a REAL snake league (only the sample league and the auction 1241838 were seen); the synced-copy and failed-read lines; the dots' card under a mouse hover (tapped only); the Draft page on a live league after the move to `js/draft-world.js` (demo + its three suites only).
- **wv-marks-check** failed once under load; cause not found.

**Earlier, short form** (full lists: 12-15 archive "NOT verified", `progress-2026-10-28.md`, `progress-2026-10-16.md`):
- **Everything since 10-16 is headless only** (WebKit 393 + desktop, demo + public league 1241838). Never seen on Tim's private league, his iPhone, or the real Firestore synced copy (stub-tested at real size).
- **Autopilot (11-30) + practice (12-01):** NO ESPN write ever tried (add, drop, IR move: bodies from the GitHub sources in each guard's header); alarms never run in a real Chrome; 0.6.0 / 0.7.0 never loaded in Tim's browser; 0.7.1 (888e293, 12-21: no "Extension context invalidated" spam after a reload, friendly "Refresh this page" bridge reply) checked only with a simulated dead chrome.*; at 393 px WITH an extension the five switches leave the list no room.
- **Ended trades / Pending moves:** NO REAL ESPN pending or trade-history record ever seen; shapes from cwendt94/espn-api and dustinJ15/fantasy (cited in `js/pending.js`, `js/trade-outcome.js`).
- **Draft:** Perfect draft and Draft room weeks on a real snake league or a draft in progress (1241838 is an auction; stub and demo only); 16 of 20 optima unproven; iPhone search speed; shared `optimalLineup` is not optimal in a league with both RB/WR and WR/TE slots (left alone).
- **Saved-reading paths** (Summary Before week + Over time, Team value by week, Player analysis, Change in value): stub or seeded copies only; 1241838 holds no saved readings and no trades.
- **Bracket + Team guide:** since 12-30 finished rounds are tested on 1241838's real results (one league, 2026); divisions, head-to-head tie-breaks and reseeding are not modelled.
- **Since / Synergy (12-01):** two real visits 6 h apart; Synergy's Backup line on a real synced copy.
- **Trade:** the Them half of Chance and the This week column on a real league mid-week; no real ESPN trade/offer record in the past-trades table.
- **Zero = base:** lineup trade engine and Proj-mode slot grids still use the positional floor, not the fill (on purpose). **IR return:** the Players trend-arrow note wording is stale.
- **ESPN tabs:** not seen signed in or in Tim's Chrome; a hard flick still blanks Analysis's bottom briefly.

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
- Pages: index, stats, analysis, schedule, playoffs, waivers (Players), trade, decisions, summary, season-review, player (Player lab), notifications, leagues, draft, debug.
- Trade: `js/trade.js` (engine, pure), `js/trade-odds.js`, `js/trade-page.js` (wiring, ~12k lines; `notToSuggest`, `thisWeekOf`, URL tick on load), `js/trade-cards.js` (`gainWeeksSpec`), `js/accept.js`, `js/ask-ai.js`, `js/accept-by.js`, `js/links.js`. Grid: `js/proj-avg-grid.js`.
- Playoffs: `js/playoffs-page.js`, `js/playoffs-players.js`, `js/bracket.js`, `js/playoffs-bracket.js`. Home: `js/home-page.js`, `js/home-playoffs.js`.
- Draft: `js/draft-review.js` (pure maths), `js/draft-world.js` (the review put together, shared by Draft and Season review), `js/draft-page.js` (drawing). Season review: `js/season-review.js` (pure), `js/season-review-page.js`, `js/send-card.js`.
- Pending / outcomes: `js/pending.js`, `js/pending-view.js`, `js/trade-outcome.js`. Recap: `js/week-summary.js`, `js/week-summary-page.js`, `js/injury-gains.js`.
- Shared: `js/espn.js`, `js/season.js`, `js/forecast.js`, `js/store.js`, `js/cloud.js`, `js/connection.js`, `js/sections.js`, `js/mini-viz.js`, `js/charts.js`, `js/player-card.js`, `js/value.js`, `js/heat.js`, `js/floor.js`, `js/sortable.js`, `js/prefs.js`, `js/usage.js`, demo `js/demo.js` + `js/demo-rosters.js`.
- Tests: `cd tests; node <suite>.mjs` (deps in `tests/node_modules`; `npm ci` in a fresh worktree); `node run-all.mjs` registry. Last full result: CI `tests` run 49713364323 on 9a87614, 2026-12-15, all five shards green. `tests/counts.json` that day: test-season-review 105, home-playoffs-check 68, home-winpct-check 138, team-value-check 47, test-usage 107, player-lab-check 122, an-test 2731, test-cloud-wiring 396/29, tr-test 1222.
- Hosting: Pages Source = GitHub Actions; `.github/workflows/test.yml` (five shards, every push, docs-only too) then gated deploy, only when green; `deploy-now.yml` (run by hand after every site push) publishes at once. `gh run list -R TimothyHadfield/fantasy-football -w tests`.
- Project path: `C:\Users\timha\OneDrive\Desktop\my-website\Code Projects\Fantasy Football`. Tim's league 476225250 (private, 10 teams, 14 regular weeks, 6-team playoffs weeks 15–17). Public test league 1241838.
