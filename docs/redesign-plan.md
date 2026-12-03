# Redesign and player analysis — plan

> **Tim asked (2026-12-01):** "could you work on improveing the design and layout of the fantasy app. Make sure everything is very clean, the flow and organization makes sense, wordinsss is removed or hidden, etc.? Additionally maybe improve certain aspects of it like incorporating details such as targets, yards, snaps played, yrd/carry, etc. Make some cool new graphs and creative displays throughout the cite. A lot of them don't necessarily have to relate to fantasy, it can also just be player analysis. You pretty much have complete freedom, including reorganizing the top tab groups, redesining things, etc. Make sure you deploy many sug agents to carry out your wide range of tasks. Don't get rid of anything we've done, just clean it up for now. If you feel like we should just tell me your recommendation at the end summary and then let me know."
> **Instruction:** design freedom for this pass; remove nothing (move, merge, collapse or restyle only); removal ideas go to Tim as a list.

**Status:** NOTHING IS BUILT · audit and plan only, 2026-12-01 · Read first: "New navigation", "Builder slices", "Risks".

## Decided by Tim
- 2026-12-01 · Complete freedom on layout and top tab groups for this pass (overrides "Tim designs this one").
- 2026-12-01 · Nothing is removed. Every feature stays reachable.
- 2026-12-01 · Many builders in parallel.

## The answer (one sentence)
Five top tabs instead of ten, a one-line connection strip instead of a 267 px box, every panel in the same compact shape with its words behind "How this works", and a new **Player lab** page with ten usage graphs: seven work from ESPN numbers the site already reads, three need one free nightly data file.

## What the audit measured
Headless WebKit on the live site, 2026-12-01, 393×852 (demo data; Home live) and 1440×900 (public league 1241838, live). Screenshots: `C:\Users\timha\AppData\Local\Temp\claude\ce985f5ce351c512\86af4e5a-0c0b-426f-ba1e-04cd04fcc10d\scratchpad\shots`.

| Page | Phone height | Laptop height | Panels | Controls (phone) | Prose words shown (phone) |
|---|---|---|---|---|---|
| Home | 3.9 screens | 2.6 | 5 | 4 | 106 |
| Stats | **9.6** | 6.5 | 16 | 30 | 268 |
| Analysis | 7.0 | 5.2 | 8 | 54 | 276 |
| Schedule | 6.7 | 4.3 | 7 | 32 | 198 |
| Playoffs | 5.2 | 3.4 | 5 | 25 | 94 |
| Players | 5.3 | 3.9 | 5 | 38 | 116 |
| Trade | 7.8 | 5.0 | 4 | **74** | 258 |
| Decisions | 6.2 | 4.6 | 7 | 45 | 150 |
| Draft | 3.5 | 2.3 | 4 | 14 | 20 |
| Summary | 2.5 | 2.0 | 3 | 18 | 76 |

Site-wide findings (all *measured*):
- **Half the first phone screen is chrome.** Header 91 px + connection box 267 px (a 50-word paragraph) on every page; the first panel starts at y = 460–580 of 852. Then a "Data source" panel (134–696 px) comes before any content on 7 pages. On Trade the first trade row is 1.4 screens down.
- **The connection box says "Not connected" while the page badge says LIVE** (public league read works). Contradicts itself.
- **Ten top tabs.** On the phone about five fit; the rest scroll sideways out of sight.
- **Data source sits in four different places:** first panel (Stats, Analysis, Players, Trade, Decisions, Summary, Home), between panels (Schedule), last panel (Playoffs), bare row at the bottom (Draft).
- **Keys are 4–8 lines long** (Analysis "All teams" 73 words, "Season by week" 80, Players 7 lines twice). The house rule is one sentence.
- **Controls stack one per row on the phone**, full width, 46 px each: Analysis shows 5 rows of controls (~330 px) before its first grid; Players repeats a 14-control block in two boxes.
- **19 font sizes in `css/app.css`, 16 more in `trade.html`, 25 spacing values.** 4,446 lines of page-local CSS sit inside the HTML files (trade 1,548, analysis 872, waivers 578, schedule 416).
- Laptop is in better shape: Stats and Schedule already use half and third-width boxes. The waste there is the top 270 px and full-width boxes holding small things (Team value graph, Data source).
- Cleanest pages today: **Draft** and **Playoffs**. They are the model.

## New navigation
Five groups. Phone: a **bottom tab bar** with the five; a short second row at the top for the pages in the group (four at most, no sideways scroll). Laptop: the five in the header, the second row under it. The bell and the "Fantasy Football" link to the main menu stay where they are. **No file is renamed**, so every existing link and deep link keeps working.

| Top tab | Second row | What it holds |
|---|---|---|
| **Home** | (none) | this week, since you last looked, injuries, bench, week recap |
| **Team** | Analysis · Decisions · Draft | your roster and every roster |
| **Trade** | (none) | finder, custom trades, team needs |
| **Players** | All players · Player lab | wire, taken, who to start, synergy; the new usage graphs |
| **League** | Stats · Schedule · Playoffs · Summary | standings, graphs, odds, bracket, the weekly chart |

Long pages also get **section chips** under the title (one shared helper). A chip shows one group of panels; "All" shows everything as today.

| Old place | New place |
|---|---|
| Home tab (`index.html`) | Home |
| Stats tab (`stats.html`) | League › Stats · chips: Standings / Weeks / Outlook / Projections |
| Schedule tab (`schedule.html`) | League › Schedule · chips: My season / Simulate / Matchups / Time machine |
| Playoffs tab (`playoffs.html`) | League › Playoffs · chips: Bracket / Teams / Players |
| Summary tab (`summary.html`) | League › Summary |
| Analysis tab (`analysis.html`) | Team › Analysis · chips: All teams / One team |
| Decisions tab (`decisions.html`) | Team › Decisions |
| Draft tab (`draft.html`) | Team › Draft (keeps its own Our draft / Draft room switch) |
| Players tab (`waivers.html`) | Players › All players · chips: Available / Taken / Synergy |
| Player analysis box (top of Players) | stays on Players in wave 1; also shown in Player lab; after the lab is live it becomes a one-line search that opens the lab |
| (new) `player.html` | Players › Player lab |
| Trade tab (`trade.html`) | Trade · chips: Finder / Custom / Team needs |
| Bell (`notifications.html`) | bell, unchanged |
| "Fantasy Football" → main menu (`leagues.html`) | unchanged |
| Connection box on every page | one-line strip; tap to open the same box |
| "Data source" panel (Demo / My ESPN league) on 10 pages | same switch, same ids, one slim row at the **bottom** of every page (as Draft and Playoffs do now) |
| Team / week / goal pickers inside Data source | slim row directly under the page title |
| `debug.html` | unchanged (not in the nav today either) |

## Design system cleanup
All in `css/app.css` and `js/connection.js`, plus the header block of every page. Owned by slice 0.
- **Tokens:** a type scale of six sizes (11, 12, 13, 15, 18, 22) and a spacing scale (4, 8, 12, 16, 24) as CSS variables; `app.css` moves onto them. Page slices move their own page-local CSS onto them.
- **Connection strip:** dot + league name + state in one line (≤ 44 px on the phone, was 267). The paragraph, the ID field and sign-in open on tap. Never says "Not connected" while a public league is being read.
- **Page shape, same on every page:** title + badge → pickers row (`.page-bar`) → section chips → panels → Demo / live row (`.page-foot`).
- **Panel shape (the house shape, enforced):** title → one lede of 10 words or fewer → one wrapped controls row → table or graph → one-line key → `<details class="explain">`. Legend chips beyond one line go inside the details.
- **Controls:** one `.controls` row that wraps; segmented buttons 32 px on laptop, 40 px on the phone, two or three to a row instead of one. Switches stay inside each box and stay synced (project rule).
- **Boxes:** `.grid-2` / `.grid-3` for half and third-width boxes from 1100 px up; one `.tiles` style for stat tiles.
- **Tables:** one row height, one header style, right-aligned numbers. Sideways scroll on the phone stays (accepted).
- **Nav:** five-group header, second row (`nav.subnav`), phone bottom bar with safe-area padding; bottom sheets sit above it.
- **Section chips:** `js/sections.js` (new): panels carry `data-section`; `reveal(el)` for deep links; choice remembered per page.
- **Empty states:** one quiet line (Stats shows three boxes that only say "No weeks left to play.").

## Per page cleanup
Ceilings in `tests/text-ceilings.json` only go down. Each slice re-measures its page with `node text-audit.mjs <page>` and reports the number; the lead lowers the ceiling at merge (one shared file, one editor). Targets below are *reasoned*.

**Home** (256 → about 170)
- Matchup cards: one header for the list instead of "UPCOMING · ESPN BOX SCORE · PROJ · PTS" five times; the "Projected: X by 8.9" sentence becomes a win-chance bar.
- Injury report: 9 of 10 rows show "—" in both extra columns; hide a column that is empty for every row.
- Left on the bench: the "biggest miss" cell wraps to four lines a row (907 px tall on the phone); one line, projections in the preview.
- The two-line notes under each box go behind "How this works". Week picker moves to the pickers row; the "60 of 70 games played" bar goes behind it.

**Stats** (328 → about 220)
- Chips: Standings (glance, standings, where wins come from) · Weeks (week by week, weekly scores, weekly luck, score distribution, score spread) · Outlook (schedule luck, roster strength, future proj diff) · Projections (ESPN's projections, accuracy, projected vs actual ×2, preseason vs now, early season).
- Standings key: three lines → one. Ledes of 18 words → 10 or fewer.
- Week by week: seven buttons in two rows → one select on the phone.
- The three line graphs each repeat a ten-name legend; one compact legend row each.

**Analysis** (381 → about 230)
- Chips: All teams (All teams, Weekly totals, Team value) · One team (Season by week, Proj changes, Who to start, Roster detail).
- Keys of 6–8 lines → one line; the chip legend goes inside "How this grid works".
- One team picker for the whole One team section (today it repeats in two boxes).
- Laptop: Team value graph and Proj changes side by side as half boxes.

**Schedule** (391 → about 260)
- Order: My season, Rest of season, Simulate, Matchups, Head to head, Time machine. Data source leaves the middle of the page.
- "Chances are our model, not ESPN's" stays, as a short tag in the box head (rule 1), not a sentence in each lede.
- The two-division warning (38 words, orange) → one line + details. The red "NOT recorded" line on demo data → neutral.
- Simulate tiles: 3 × 2 instead of 2 × 3 on the phone.

**Playoffs** (165 → about 150): chips only, tokens, pickers row. Already clean.

**Players** (312 → about 200)
- Available players comes first (today it starts 1.8 screens down the phone); then Taken, then Synergy.
- The Position / Weeks to price / Show / Marks block: one wrapped row (about 90 px, was about 330), in both boxes, still synced.
- FLEX note, the ESPN request-count note and the "Nobody is set as you…" paragraph (50 words) go behind "?"; the last becomes "Pick your team" with the picker.
- Legend: one line + details.

**Trade** (444 → about 300) · layout and words only, no maths
- Data source box (696 px on the phone): goal and team stay as the pickers row; source, value on, week and re-read go in a closed "Setup" details.
- Finder footnotes (five paragraphs, 88 words) → one-line key + details. Card column heads fit one line on the phone.
- Custom trades (2,826 px on the phone): the two "Tick who moves…" hints become one; the two rosters sit side by side from 700 px; laptop drops the empty side margins.
- The goal switch stays in each box head (synced), smaller.

**Decisions** (167 → about 60): Knock-on effects (130 words) → a one-line count with the list in details. Current and Hypothetical side by side on laptop; on the phone one switch Current / Hypothetical / Difference instead of two stacked tables.

**Draft, Summary, Notifications, Main menu:** tokens, pickers row and foot row only. Summary's "100,000 simulated seasons… in 444ms on this device" goes into details.

## New player-analysis displays
All on the new **Player lab** (`player.html`): search a player, or open it from any player name. Stat ids are *measured* (week 12, league 1241838, checked against nflverse and ESPN's game log; `docs/usage-data-research.md`). One ESPN read returns every week for 100 players (`espn.fetchPlayersLines`, already used for touchdowns).

| # | Display | Fields | Source |
|---|---|---|---|
| 1 | **Usage log:** week-by-week strip of carries, yards, yards per carry, targets, catches, receiving yards, YAC, first downs | ESPN 23, 24, 39, 58, 53, 42, 59, 212, 213, 210 | ESPN, already read |
| 2 | **Opportunity heat grid:** players down, weeks across, cell = carries + targets; switch Targets / Carries / Touches / Yards | 23, 58, 24, 42 | ESPN |
| 3 | **Usage vs points:** dots, touches a game against points a game, fit line; above the line = efficient or touchdown-lucky | 23, 58, points | ESPN |
| 4 | **Efficiency bars:** yards per carry, yards per target, catch rate, yards per catch, YAC share, against the position's middle; QBs get completion %, yards per attempt, TD : INT, sacks | 39, 42/58, 53/58, 60, 59/42; QB 0, 1, 3, 4, 20, 21, 64 | ESPN |
| 5 | **Where the points come from:** stacked weekly bar of yardage, catches, touchdowns, other; a "touchdown share" tile | stat counts × the league's scoring items | ESPN |
| 6 | **Comparison radar:** two or three players, each axis a rank within the position (touches, targets, yards per touch, TD rate, catch rate, steadiness, Start avg) | as 1–5 + `start-avg.js` | ESPN |
| 7 | **Boom / bust strip:** every week's score as a dot against its projection, with floor, middle and ceiling | projection + score per week | ESPN, already read |
| 8 | **Snap share over weeks:** line, with the team's other backs or receivers faint behind | `snp`, `sp` | usage file |
| 9 | **Target share and air yards:** target share %, air-yards share, depth of target (air yards ÷ targets) | `ts`, `ay`, `tgt` | usage file |
| 10 | **Red-zone work and team split:** carries and targets inside the 20 by week; who gets the ball on one NFL team | `rzc`, `rzt`, team | usage file |

- **Usage file** = one free nightly GitHub Action that turns nflverse's public files into `data/usage-2026.json` (about 40 KB gzipped, keyed by ESPN id; prototype measured). $0. Needs the credit line "Usage data: nflverse (CC-BY 4.0)". ESPN has no snaps, air yards or red-zone numbers. No free source has routes run.
- **Phase A** (1–7) ships with no new infrastructure. **Phase B** (8–10) ships when the Action is in. The usage file also carries carries, targets and yards, so the phone's synced copy can show the lab with zero ESPN requests (rule 20).
- **Ground truth before building:** Bijan Robinson week 12 = 27 carries, 151 yards, 5.6, 2 catches on 2 targets, 32 yards, 82% of snaps; CeeDee Lamb week 12 = 10 targets, 7 catches, 134 yards, 88% of snaps, 35.7% target share. The suite must fail on the unfixed decode first.
- **Small displays inside the page slices** (existing numbers only, no new formula): Home win-chance bar; Analysis roster radar per team (position ranks from the All teams grid); Trade gain-by-week spark in each offer card; Draft value-by-round bars.

## Builder slices
Slice 0 goes first, alone, and is merged before the rest branch. Then seven slices with no shared files. At most five builders at once (laptop memory rule), so the seven run as five then two. Worktrees: `C:/Users/timha/AppData/Local/Temp/claude/wt/fantasy-football-<name>`.

**Frozen for every slice 1–7** (ask the lead; changed serially afterwards): `css/app.css`, `js/connection.js`, `js/sections.js`, `js/charts.js`, `js/heat.js`, `js/pop.js`, `js/player-card.js`, `js/sortable.js`, `js/view-switch.js`, `js/standings-table.js`, `js/summary-table.js`, `js/actual-season-table.js`, `js/links.js`, `js/espn.js`, `js/season.js`, `js/store.js`, `js/prefs.js`, `extension/*`, `tests/text-ceilings.json`, `tests/counts.json`, the `<header class="site">` and subnav block of every page. **Rule for all:** never rename or drop an `id`, `data-` attribute or class (about 40 suites read the pages); page CSS stays in the page's own `<style>`.

| # | Slice | Goal | Files owned | Suites | Verify |
|---|---|---|---|---|---|
| 0 | **Shell** (first) | tokens, five-tab nav + second row + phone bottom bar, connection strip, `.page-bar` / `.page-foot` / `.controls` / `.grid-2` / key styles, section chips helper, stub `player.html` | `css/app.css`, `js/connection.js`, `js/sections.js` (new), the head + header block of all 13 pages, `leagues.html`, `debug.html`, `tests/nav-check.mjs`, `tests/text-ceilings.json` | nav-check, site-status-check, bell-check, menu-account-check, leagues-check, link-check, touch-check, pop-check, test-espn-embed, test-pages-render, text-audit | 393 + 1440 shots of every page; first panel above y = 260 on the phone (was 460–580); chips proven on Stats graphs (drawn after reveal) |
| 1 | **Home + light pages** | Home, Summary, Decisions, Draft, Notifications bodies | `index.html`, `js/home-page.js`, `js/week-summary-page.js`, `summary.html`, `js/summary-page.js`, `decisions.html`, `js/decisions-page.js`, `draft.html`, `js/draft-page.js`, `css/draft.css`, `notifications.html`, `js/notifications-page.js` | test-home, home-winpct-check, recap-previews-check, test-summary, summary-asof-check, summary-trend-check, decisions-check, draft-review-check, draft-whatif-check, notify-check | shots; Home first matchup above the fold at 393 |
| 2 | **Stats** | chips, keys, ledes, legends | `stats.html`, `js/stats-page.js` | stats-order, stats-weeks, stats-fit, scatter-check, charts-check, opp-check, pre-now-check, future-check, shared-tables-check, test-dot-graphs | shots of each chip |
| 3 | **Schedule + Playoffs** | order, chips, tags | `schedule.html`, `js/schedule-page.js`, `playoffs.html`, `js/playoffs-page.js`, `js/playoffs-bracket.js`, `js/playoffs-players.js`, `css/playoffs-*.css` | fc-test, cross-sim-check, record-live-check, test-playoff-race, playoffs-check, playoffs-bracket-check, playoffs-players-check | shots; bracket tap still re-runs |
| 4 | **Analysis + shared grids** | chips, one-line keys, one team picker, roster radar | `analysis.html`, `js/analysis-page.js`, `js/team-value-page.js`, `js/proj-avg-grid.js`, `js/who-to-start.js` | an-test, team-value-check, proj-changes-check, opp-outline-check, roster-link-check, wv-start-check, tr-value-check | shots; the same grids still draw on Trade and Players |
| 5 | **Players** | order, compact controls, words | `waivers.html`, `js/waivers-page.js`, `js/synergy-page.js` | wv-test, wv-marks-check, taken-check, pa-check, cmp-check, hot-check, test-synergy | shots; Available table above y = 500 at 393 |
| 6 | **Trade** | layout and words only | `trade.html`, `js/trade-page.js`, `js/trade-cards.js` | tr-thisweek, tr-them, tr-yes, tr-fit, tr-depth, tr-value, tr-send-after, custom-trade-check, test-trade-cards; `tr-test` stub scenarios only | shots; first trade card on the first phone screen; `data-ranked` still set |
| 7 | **Player lab** | displays 1–7, then the Action and 8–10 | `player.html` (body), `js/player-lab-page.js`, `js/usage.js`, `js/usage-charts.js`, `css/player-lab.css`, `tests/test-usage.mjs` + fixture, `.github/workflows/usage-data.yml`, `tools/build-usage.py`, `data/usage-2026.json` | test-usage (new), link-check; text-audit entry for the new page goes through the lead | hand check against the ground-truth lines; shots; zero ESPN requests on the synced copy |

After the wave (one builder): player names open the lab from the player card; the Players page's Player analysis box becomes the lab search; WebKit 393 sweep of every page; `/checkpoint`.

## Recommend removing (Tim decides)
Nothing here is removed by this plan.
- **Demo / My ESPN league switch on every page.** One switch on the main menu would do; ten copies is the largest single source of clutter.
- **Trade "All teams · proj avg" grid.** The same grid is on Analysis (All teams → Proj avg). A link would do.
- **Playoffs "Players" list.** Near-copy of the Players page with playoff weeks; could be a "Playoffs" option there.
- **Analysis "Weekly totals".** Same team-by-week totals as Stats "Week by week".
- **Stats "Score distribution".** The fourth view of the same weekly scores (grid, line graph, score spread).
- **`debug.html`.** Not linked from anywhere.

## Deliberately NOT planned
- ~~Renaming page files~~ · breaks deep links and about 40 suites for no visible gain.
- ~~Moving page CSS out of the HTML files~~ · pure refactor; suites read those files.
- ~~A nav drawn by JavaScript~~ · the hand-copied nav paints first and `nav-check` guards it.
- ~~Any change to trade ranking, `EPS`, `TIE_BAND`, Value or the simulation~~ · not a design matter.
- ~~Routes run~~ · no free source.
- ~~Live snap share on Sundays (Sleeper)~~ · undocumented endpoint; nightly is enough to start.

## Risks
- **Tests pin the pages.** About 40 suites load page HTML and look up ids; `counts.json` may not fall; `nav-check` pins the nav and must change in slice 0's own push. CI deploys only when green, so merges go one at a time with the touched suites run first.
- **Section chips hide panels.** Deep links and `scrollIntoView` calls (Trade `?with&get&send`, Analysis, Players) must call `reveal()` first; a graph drawn while hidden has no width. Slice 0 proves it on Stats. Fallback: chips scroll to the section instead of hiding.
- **Phone bottom bar** against bottom sheets (`pop.js`), the iOS safe area and the ESPN-tabs embed (`espn-embed.css` hides the header; it must hide the new bars too).
- **Trade page:** 606 KB of JS, 1,548 lines of CSS, a 25–60 minute full suite. Slice 6 is markup, CSS and word moves only.
- **Open worktrees:** `ff-espn-right` (Stats, work in progress) and `ff-backup` (Synergy) touch files slices 2 and 5 own, and nine older worktrees are still registered. Merge or park them first.
- **Word ceilings:** `player.html` is a new entry (growth needs its dated reason: this ask).
- **nflverse timing:** numbers land the night after games; corrections by Thursday. The lab says "as of".

## How this could be wrong
- Five tabs hide things Tim uses daily one tap deeper → he says so after the first look; the second row is one line to change.
- Chips make a page feel like it lost content → the "All" chip restores today's page.
- ESPN ids differ for a position not checked (K, D/ST) → the lab shows skill positions only until measured.

## Questions for Tim
Defaults are taken unless he says otherwise.
a. Tab names and order **Home · Team · Trade · Players · League** (Trade in the middle)? · recommended: yes.
b. Phone **bottom tab bar**? · recommended: yes.
c. Section chips **show one section at a time** (not just jump)? · recommended: yes, with "All".
d. New page named **Player lab**? · recommended: yes.
e. Add the free nightly data file for snaps, air yards and red zone, with the nflverse credit line? · recommended: yes.
f. Any of the six "Recommend removing" items? · recommended: the Demo / live switch and the Trade proj avg grid.

## Sources
- `docs/usage-data-research.md` (ESPN stat ids, nflverse and Sleeper, measured 2026-12-01)
- `tests/text-ceilings.json`, `tests/nav-check.mjs`, `tests/text-audit.mjs`
- Audit screenshots and `metrics-*.json` in the scratchpad folder above

## BUILT 2026-12-02 (partial; stopped by Tim)
- **Shipped (main aac3daa, deploy-now 46842366590):** slice 0 shell, 7a Player lab + card links, 7b nightly usage file (main since 12-01), Stats, Schedule + Playoffs, Players (64b09ed), plus Tim's draft-room asks (weeks from pick 1, position counts, board grid).
- **Not shipped:** Home, Analysis, Trade slices: stopped mid-work on Tim's "finish up now … stop running all the agents"; uncommitted in `wt/fantasy-football-rd-{home,analysis,trade}`.
- **Where the plan was wrong:** it assumed builders could run in parallel at normal speed; with ~20 agents on the laptop (games wave too) the CPU sat at 100% and slices took hours. Run 2–3 at a time.
- **Verified:** builders' suites per slice; manager headless WebKit 393 of five pages on the merged tree. CI red on test-cloud-wiring, touch-check, wv-start-check (fix next). Removal list + questions a–f not yet reported to Tim.
