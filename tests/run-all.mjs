// Runs every suite in tests/ and prints one line each.
//
//   npm test                 -> all of them
//   node run-all.mjs fc wv   -> only suites whose name contains fc or wv
//   node run-all.mjs --bless -> record today's counts in counts.json
//
// Each suite gets its OWN child process, and that is not tidiness: an ES
// module initialises once per process and the page modules self-boot on
// import, so two page suites in one process would see each other's DOM. Most
// of the suites already fan out into a child per scenario for the same reason;
// this is the same trick one level up.
//
// A suite passes if it exits 0. The count in the line is scraped from whatever
// summary the suite prints -- they do not all phrase it the same way, and it
// is not worth rewriting eleven working suites to agree.
//
// AND THE COUNT IS NOW COMPARED (AUDIT §3.5). It used to be printed and
// nothing else, which is how a deliberate break that silently moved fc-test
// from 1004 assertions to 992 -- because one whole block sits behind an
// `if (x.length)` -- looked exactly like a green run. So:
//
//   * a count that DROPS fails the run, naming the suite and both numbers;
//   * a count that RISES is fine, printed, and left for `--bless` to record;
//   * a suite listed in counts.json that no longer runs at all fails too,
//     because renaming a suite is the other way a count disappears.
//
// `counts.json` is a committed record, not a cache. Raising or lowering a
// number in it is a decision: run `node run-all.mjs --bless` on a green run,
// and say in the commit message what changed and why.

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COUNTS_FILE = path.join(HERE, 'counts.json');

// Cheapest first, so a broken engine shows up before the slow page boots.
const SUITES = [
  ['test-forecast.mjs', 'win probability, sigma calibration, optimal lineup, win-total distribution'],
  ['test-sim.mjs', 'the Monte Carlo season simulation'],
  ['test-must-win.mjs', 'which games swing a season: one game forced won and lost on the same draws, and what it moves'],
  ['test-playoff-race.mjs', 'the playoff race: games left as picks, every team’s odds with them, win / lose / root for this week'],
  ['test-since.mjs', 'since you last looked: the two records, roster moves, projection moves, odds, and what an unread roster or week never says'],
  ['test-bracket.mjs', 'the playoff bracket, picks and one team’s guide: no picks = the simulation digit for digit, seed and root-for sums add back, a team forced out is 0 downstream, a finished season is the real bracket'],
  ['test-projection.mjs', 'the shared projection module'],
  ['test-lineup-avg.mjs', 'a squad’s best-lineup week, and the two averages on it: roster strength and the future proj diff, byes and no-games-left included'],
  ['test-floor.mjs', 'the positional floor: no slot assessed below the waiver wire'],
  ['test-floor-ros.mjs', 'the floor ranked by rest-of-season average per game (Tim 2026-10-15): byes ahead, the this-week fallback, the words'],
  ['test-value.mjs', 'a player\'s Value: the average over the weeks left against two frozen lines at his position'],
  ['test-start-avg.mjs', 'Start avg (Tim, 2026-11-30): the average score in finished weeks projected at or above the Value 0 line, who did not play off ESPN’s own lines, and the card that prints it'],
  ['test-value-change.mjs', 'Change in value (Tim, 2026-11-10): Value now minus Value off the copy saved before his last game, byes skipped, a dash with no copy'],
  ['test-team-value-history.mjs', 'Team value by week (Tim, 2026-11-30): each roster\'s Value added up off the copy saved that week, gaps with no copy, today\'s point, and where a trade\'s dotted line goes'],
  ['test-heat.mjs', 'the shared red/green scale: one number against the rest of its own kind'],
  ['test-heat-sweep.mjs', 'the scale walked outward: depth never falls with distance, the deepest step holds past the end'],
  ['test-proj-trend.mjs', 'the preseason arrows: ESPN’s preseason stats re-scored, the >2 a week threshold'],
  ['test-past-season.mjs', 'an earlier season of a league: no Value lines made, kept or sent — and this season untouched; the trade offers waiting, every way to none'],
  ['test-pending.mjs', 'the trade offers waiting on ESPN for one team: the documented shape, and everything ESPN might send instead'],
  ['test-mini-viz.mjs', 'the small pictures (Tim, 2026-12-09: "more visuals"): bars, strips, meters, dots and stacks placed from the numbers they are handed, and the Table | Graph switch'],
  ['heat-draw-check.mjs', 'the red/green tint draws on even rows, your own row and under hover (the CSS cascade, run)'],
  ['sortable-check.mjs', 'click-to-sort on its own: data-v, the text fallback, and every glyph heat.js can emit'],
  ['charts-check.mjs', 'the inline-SVG charts on their own: marks placed from the data, identity never by hue alone'],
  ['pop-check.mjs', 'the preview foundation: the stat card (hover shows, click follows, a tap opens a sheet), the deep links, the player card built from the weeks read'],
  ['test-loose-weeks.mjs', 'a player’s preview never says "off": his weeks on no roster read from ESPN (kona_player_info) as the card opens, another squad’s weeks off that squad'],
  ['scatter-check.mjs','the projected-vs-actual scatter: the least-squares line by hand, one scale on both axes, the preview that is a link'],
  ['shared-tables-check.mjs', 'the standings, the Summary chart and season-by-week as current / hypothetical / difference: hand-made inputs, signed cells, the dimming'],
  ['test-bye-rule.mjs', 'a known bye week projects 0 (ESPN projects D/STs through theirs), playoff weeks in the phone copy, points for to the tenth'],
  ['test-assumed-trade.mjs', 'the assumed trade site-wide: the Trade page keeps its moves, every forward page reads both squads traded from the next unplayed week, played weeks and kept readings stay real'],
  ['test-season-rules.mjs', 'played means ESPN decided it, ties count half, playoff games kept apart, waiver status, byes'],
  ['test-store.mjs', 'the weeks kept in this browser between pages: two freshness clocks, eviction, and the seam in season.js'],
  ['test-decision-data.mjs', 'what the managers did, from ESPN: real transaction payloads decoded, a decided week’s moves frozen, the world’s cold and warm cost'],
  ['nav-check.mjs','the hand-copied nav: the same links in the same order on every page'],
  ['playoffs-check.mjs', 'the Playoffs page: one row per team, Playoffs % and Bye % straight from the simulation, one column per playoff week with each team’s best-lineup projection'],
  ['playoffs-bracket-check.mjs', 'the Playoffs page’s Bracket and Team guide: the bracket draws from the page’s own run, a tap fixes a result and moves the figures downstream, Clear picks puts the first screen back, both guide tables follow the picker and the picks'],
  ['bell-check.mjs', 'the bell in the top bar: where it sits, its name, the count (now + soon) only for a team this season, a plain bell when the loader is missing or fails'],
  ['leagues-check.mjs', 'the main menu: the leagues and their seasons, opening one, Add by id or pasted link, Remove behind its confirm step, the empty state'],
  ['site-status-check.mjs', 'the Site updated stamp, the newer-version bar, the failed-to-load strip'],
  ['test-extension.mjs', 'the bridge worker: URL injection, who may drive it, and the staged trade'],
  ['test-bridge-settle.mjs', 'a private league’s first read waits for the extension’s hello'],
  ['test-lineup-guard.mjs', 'the one write: a lineup change on your own team, this week, switch on, live site only — every refusal and the exact body sent'],
  ['test-bridge-lineup.mjs', 'the site’s half of the lineup change: canSetLineup and setLineup never reject, and say why not'],
  ['auto-lineup-check.mjs', 'Auto-set best lineup: the highest-projection legal lineup (bye 0, locked and IR untouched, ties kept), one full request, his own edits left alone, never on the sample league or with the switch off'],
  ['test-pickup-guard.mjs', 'the free-agent add: one ADD into an open spot on your own team, switch on — every refusal (a drop, a waiver player, a full roster, the limit) and the exact body'],
  ['test-drop-guard.mjs', 'the out-for-the-season drop: injured reserve, 0 every week left, ESPN’s own out-for-season flag, a day apart, never in a keeper league — every refusal and the exact body'],
  ['test-ir-guard.mjs', 'IR moves: an injured man into an empty IR slot, a healthy one out to an open spot, one move, never a locked man — every refusal'],
  ['test-autopilot.mjs', 'autopilot’s rules: the alarm times before each kickoff, ESPN parsed as the site parses it, the "massive" pickup rule on the sample league, one solver and one return-week rule'],
  ['test-autopilot-worker.mjs', 'autopilot in the worker (chrome and fetch stubbed): alarms made and re-made, both switches for each decision, IR then drop then pickup then lineup, one POST each, never a retry'],
  ['test-autopilot-practice.mjs', 'autopilot’s practice mode: every worker scenario with no permission and zero writes, the permission flipped mid-run both ways, its own drop readings, the one lineup row a week and its points'],
  ['test-espn-tick.mjs', 'ticking your own side on ESPN’s trade page — and never submitting'],
  ['test-espn-tabs.mjs', 'the Analysis and Trade tabs on ESPN’s league pages: ESPN’s own nav markup, the framed pages and their seed, back/forward, re-renders'],
  ['test-espn-embed.mjs', 'the site pages framed by those tabs: only when ESPN frames them, the seed, which panels stay, the luck picker, the scoped skin'],
  ['owner-names.mjs', 'real names instead of team names: the ESPN members join'],
  ['test-snapshots.mjs', 'the time machine: what is recorded, and what comes back'],
  ['test-backup.mjs', 'Export archive / Import: every kind of saved week and the preferences in one file, back byte for byte, nothing overwritten'],
  ['test-season-save.mjs', 'Save whole season: every request in the zip as ESPN sent it, one at a time, a failed one said and asked again; the check fails when a week, a page of players, a pick or a byte is gone'],
  ['test-leagues.mjs', 'the main menu’s data layer: the list of leagues, park and restore on a switch, the mark that stops a stale page overwriting, looking a league up'],
  ['test-accounts.mjs', 'an account’s main menu: the list in a document of its own, two lists merged (newest "You are", removed stays removed), sent marks kept per account'],
  ['menu-account-check.mjs', 'the main menu signed in: the sign-in control, a second device shows the account’s leagues, one read on load and one write on a change'],
  ['test-trade.mjs', 'the trade engine: replacement level, the depth map, the finder'],
  ['test-cloud.mjs', 'the phone bridge: what is synced up, what comes back down, and how old it is'],
  ['test-cloud-wiring.mjs', 'the phone bridge WIRED IN: the substitution in season.js and the bar above it'],
  ['test-decision-cloud.mjs', 'the decisions review on the phone: the world rides in the synced copy and reads back the same'],
  ['test-season-vault.mjs', 'the season’s last copy: draft, readings and playoff moves in it, "final" only from January 7 and only once read back, a refused week named, and 2026 opened in September 2027 with no ESPN'],
  ['test-trade-weekly.mjs', 'the weekly measure: depth across the season'],
  ['test-trade-cut.mjs', 'the forced cut: the man whose loss costs the priced weeks least goes, so receiving never lowers a week'],
  ['test-trade-moves.mjs', 'what a trade makes a manager do: who he must drop, what he must add, and giving a kicker away is never a gain'],
  ['test-out-for-season.mjs', 'ESPN\'s own out-for-season flag: the kona_playercard decoder and the rule the Trade page bars a man by'],
  ['test-ir-return.mjs', 'a man due back from IR: "back wk N" before his return week, his last healthy projection as a "~" estimate from it on, never IR'],
  ['test-past-trades.mjs', 'no undoing a trade already made: a man you sent a manager is not bought back from him, nor a man you got sent back'],
  ['test-custom-hint.mjs', 'the custom box\'s hints: the one extra tick that puts Value, You and Total in range is orange, a man already traded between the two is red, and each squad\'s needed and held positions'],
  ['test-trade-bench.mjs', 'the bench-value switch: a deal that leaves your lineup level is kept on request, and every offer names your forced cut'],
  ['test-trade-net.mjs', 'net gain: your change minus his in the weeks you play him, and the pruned finder keeps what an exhaustive one does'],
  ['test-trade-suggest.mjs', 'the Suggested list under the custom builder: every completion of the ticked men, against a brute force'],
  ['test-trade-three.mjs', 'three-man packages: Tim’s own 3-for-3 is found and priced, pruned = exhaustive, `skip` holds, and `keep` gates before the one-per-trade dedupe'],
  ['test-trade-fit.mjs', 'Tim’s trade checklist (pure): the two gates, seven checks, near misses, order, two per manager, Flip, and no repeat of an offer sent in the last 7 days; his two saved 3-for-3 trades pass'],
  ['test-trade-odds.mjs', 'the goal: a trade ranked by the title (or last-place) chance it moves, and will he say yes'],
  ['test-accept.mjs', 'will he say yes, rebuilt: an even deal near 50%, an Out man or a lineup loss lowers it, a filled hole raises it, out of the race lowers it; likely / maybe / unlikely and a why'],
  ['test-list-order.mjs', 'the finder’s order: net increase, but a deal that lowers your goal chance never above one that does not, and the +1 gate needs the chance not to fall; the custom Suggested list takes the same order (no gate) and Notifications never keeps a lowering deal'],
  ['test-trade-cards.mjs', 'the trade page’s previews: a gain is never red on a plus, and every card ends on the number its cell prints'],
  ['test-live-week.mjs', 'the week in progress: played out from its score so far and the share of the spread left, not from kickoff'],
  ['test-done.mjs', 'what has finished counts now: a finished player’s score is his number, a finished matchup is final before ESPN closes the week'],
  ['test-trade-progress.mjs', 'the trade page in a week partly played: a finished man’s number is his score, and one early final does not end the week'],
  ['test-live-week.mjs','the week in progress: played out from its score so far and the share of the spread left, not from kickoff'],
  ['test-decisions.mjs', 'the decisions review: one decision undone and the season replayed, flips, records, noise'],
  ['test-draft-review.mjs', 'the draft looked back on: where each man went, what he is worth now, the bar at each position, on the real league’s draft'],
  ['test-draft-board.mjs', 'the draft room’s board by position: my picks against the starting slots, and the grid of every pick, snake or auction'],
  ['test-draft-whatif.mjs','the draft’s what if: a later man taken at a pick, the men between moved one later, the season played again with it'],
  ['test-perfect-draft.mjs', 'the perfect draft (Tim, 2026-11-29): who a team may take, Most value exact against every legal re-draft, the board nearest the real one, a roster’s weeks through the What if’s lineup, Best worst week / Best average week searched and their hit rate against brute force'],
  ['test-start-sit.mjs','start A over B: the swaps to the best legal lineup, their points, their share of the win chance, who is locked'],
  ['test-notify.mjs', 'the notification lines: a swap and its moves, a starter who is out or on bye, a coming week with a hole, pick-ups, trade offers, saved deals, a saved trade to send after a played week, their order'],
  ['test-trade-outcome.mjs', 'a trade you sent that ended without going through: declined, expired, vetoed or gone, read from ESPN’s history; never an accepted one, never one sent to you; dismissed stays gone'],
  ['notify-check.mjs', 'the Notifications page: one list under four headings (Pending always shown), one button a line, Follow up / Dismiss on an ended offer, the count it saves, the one-click lineup change believed only when the roster shows it, an earlier season, no team'],
  ['test-value-measure.mjs', 'the Value measurement search: a surname, an initial, dots and apostrophes left out, a slipped letter, a position; the sums'],
  ['test-outlook-mark.mjs', 'the diamond and the coin: projected 2 or more a week above / below his plain average, as printed; nothing when either number is missing'],
  ['test-accept-by.mjs','when a trade must be accepted: first kickoff among the men you get, minus the league’s review'],
  ['test-send-after.mjs', 'Send after week N: the weeks a trade sent later is priced over, and a week since played counting as now'],
  ['test-ask-ai.mjs','the "Ask AI" text: both sides’ +/-, the men, the date and league, nothing undefined'],
  ['hot-check.mjs', 'the hot/cold thresholds on the analysis grid'],
  ['test-pages-render.mjs', 'every page boots its real modules against its real HTML'],
  ['test-home.mjs', 'the home page and the debug page, pre-kickoff included'],
  ['stats-weeks.mjs', 'the stats page at 1/2/3/5/13 weeks of season'],
  ['stats-order.mjs', 'the stats page’s panels, in the order Tim asked for'],
  ['opp-check.mjs', 'opponent strength on the stats page'],
  ['future-check.mjs', 'roster strength and future proj diff beside schedule luck: worked on paper, and week for week against the Analysis page'],
  ['test-dot-graphs.mjs', 'the dot graphs’ ways of analyzing: the 50% line by hand, won/lost/luck, touchdowns off ESPN’s stats, which lines an axis pair may have'],
  ['test-win-sources.mjs', 'where wins come from: four teams and three weeks by hand, the three parts add up for every team, byes, ties and weeks not read'],
  ['test-proj-accuracy.mjs', 'ESPN’s projections: the average miss by hand with its weekly interval, who is a miss and who is counted apart, the over and under lists'],
  ['test-advice-check.mjs', '“Our advice”: 160 team-weeks of league 1241838 against a separate brute-force recount, week 1 team 4 by hand, later scores turned into 999 with the advice unmoved, the two groups, same / followed / recorded, and what a copy lacks said'],
  ['stats-fit.mjs','the stats page’s two projected-vs-actual graphs: which team-weeks and player-weeks are dots, and where a tapped dot links'],
  ['test-pre-vs-now.mjs', 'preseason vs now: which players are rows, and the position, rostered and user filters'],
  ['pre-now-check.mjs', 'the stats page’s preseason-vs-now panel: both views, the three filters, the sort, and when it stays hidden'],
  ['fc-test.mjs', 'the schedule page forecast and simulation panels'],
  ['test-capture.mjs', 'the weekly reading: identical from the schedule page and the bar, refusals, status line'],
  ['test-proj-history.mjs', 'projection history: every squad’s roster and its projection in every week ahead, kept once a week beside the reading, and read back'],
  ['test-projhist-cloud.mjs', 'projection history in the cloud: each saved week goes up once and is never rewritten, and a browser without it reads it back'],
  ['cross-sim-check.mjs', 'Summary and Schedule simulate with identical inputs'],
  ['home-winpct-check.mjs', 'Home and Schedule quote the same win chance for the same game'],
  ['home-playoffs-check.mjs', 'Home in the playoff weeks: your game, your chance and who to root for are the Bracket box’s own figures; the page’s new shape'],
  ['test-waiver-gain.mjs', 'Gain on the Players page: an add-and-drop priced by the Trade engine, against a brute force, and the prune proved'],
  ['test-playoff-stash.mjs', 'Gain on the Playoffs page: the playoff weeks only, over the floor, an open spot, the drop and its regular-season cost, no K or D/ST'],
  ['wv-test.mjs', 'the waiver-wire page'],
  ['cmp-check.mjs', 'the waiver page compared against your own roster'],
  ['wv-start-check.mjs', 'Players: the Analysis page’s Who to start box above the free agents, for the position picked — the shared renderer’s rows, and nothing asked of ESPN'],
  ['test-player-history.mjs', 'Player analysis maths: a man’s future proj in each saved week (bye and 0 as the waiver line, a free agent from ESPN’s rest-of-season total), each week’s proj line by line, red to green'],
  ['pa-check.mjs', 'Players: Player analysis — the search, his card, future proj by week from saved weeks worked by hand, each week’s proj red to green, the previews, the sample league'],
  ['test-player-detail.mjs', 'the player menu’s maths: rank with ties, percentile, mean, SD and the bell curve recomputed another way, a week (bye, out, real 0, not read) and a season of them'],
  ['test-synergy.mjs', 'Synergy maths: Together, Random and their difference (the plan’s hand examples), byes and 0s as the waiver line, an unread week unknown, the Backup weeks; Regular, Playoffs and All season through the box (the score never read), preseason, the draft room'],
  ['test-usage-file.mjs', 'the nightly usage file: the ESPN-id join, snaps and snap share, target share, air yards and red-zone work decoded and pinned to week-12 ground truth (Bijan Robinson, CeeDee Lamb)'],
  ['test-usage.mjs', 'the Player lab decode: ESPN stat lines and the usage file into counts, ratios, shares and ranks, held to week-12 ground truth (Bijan Robinson, CeeDee Lamb)'],
  ['player-lab-check.mjs', 'the Player lab page on the sample league: displays 1 to 10 against the same data worked out by plain loops, the credit line, no network call'],
  ['wv-marks-check.mjs', 'Players: Show my players, the diamond / coin by a name and its filter, and the green name for a bye already played'],
  ['taken-check.mjs', 'the taken-players table: owners, positional ranks, no colour'],
  ['playoffs-players-check.mjs', 'the Playoffs page’s player list: its columns, first-name owners, Future and Playoff as means with every 0 week counted, Playoff − Avg, free agents'],
  ['playoffs-live-check.mjs', 'Playoffs player list on a live league: Values asked under the league being read, and a league connected mid-load is read (sweep 2026-10-16 rows 12, 13)'],
  ['done-check.mjs', 'the Players page mid-week: a finished game shows the score, plain, in both tables'],
  ['link-check.mjs', 'the player click-through ACROSS pages — the one seam no single-page suite sees'],
  ['value-change-check.mjs', 'Change in value is on Trade only (Tim, 2026-11-29): Players, Analysis and Playoffs are Proj | Value, and a saved "change" opens on Value'],
  ['playoff-switch-check.mjs', 'the Playoffs switch (Tim, 2026-11-29): Stats Roster strength and Analysis All teams Proj avg count the playoff weeks or not, one saved choice, previews add up'],
  ['value-match-check.mjs','one man, one Value: Players, Trade and his card print the same figure (Tim, 2026-10-19)'],
  ['an-test.mjs', 'the analysis page'],
  ['opp-outline-check.mjs', 'Analysis Weekly totals: “Opponents of” boxes the picked team’s opponent in each week, schedule and bracket'],
  ['proj-changes-check.mjs', 'Analysis: the Position | Player rows, and Proj changes — a saved week as Total or as now minus then'],
  ['roster-link-check.mjs', 'a link into the roster detail (?team=&week=): lands, saves nothing, applied once'],
  ['team-value-check.mjs', 'Analysis: the Team value by week graph on the sample league and on a league with two saved weeks: lines, gaps, the trade line, the cards, picking a team'],
  ['pages-done-check.mjs', 'the week in progress on Analysis, Home, Stats, Schedule and Summary: finished players and early-final matchups count'],
  ['record-live-check.mjs', 'a record while its game is being played: 3–2 at 20% reads 3.2–2.8, the same on Stats, Summary and Schedule'],
  ['tr-test.mjs', 'the trade page: the depth map, the finder, and the controls'],
  ['tr-send-after-check.mjs', 'Trade: Send now / after week N in the custom box — the weeks up to N unchanged, every figure over the weeks after it, kept on a saved trade'],
  ['custom-trade-check.mjs', 'Trade custom box (Tim, 2026-10-28): Save keeps the ticks, the red box is the normal box with a red tick, past trades and offers with the picked manager under the lists'],
  ['tr-fixes-check.mjs', 'Trade: Ask AI offers let go on repaint, focus back on what opened the pop-up, Enter on a saved row (sweep 2026-10-16 rows 5, 15, 16)'],
  ['tr-value-check.mjs','Trade: the Proj | Value switch on the custom lists, the season boxes and the assumed trade, and Value on its player cards'],
  ['test-depth.mjs', 'Depth on the Trade grid: men who start in under 20% of the weeks left (exactly 20% is not), their Values added'],
  ['tr-depth-check.mjs', 'Trade: the All teams grid’s Depth column after Team, its totals by hand from the stub, a dash with no Value lines'],
  ['tr-yes-check.mjs', 'Trade: will they say yes as a word (likely / maybe / unlikely) in each row\'s Chance card (not on the row), the pop-up and the custom box, its preview adding up, their lineup input flat'],
  ['tr-thisweek-check.mjs', 'Trade: the This week column after Gain, you on top and them under, each half its card\'s with − now for one week'],
  ['tr-them-check.mjs', 'Trade: the Chance cell is your chance over theirs at the selected goal, one simulated run, their change the printed ends subtracted and coloured for them'],
  ['tr-fit-check.mjs', 'Trade finder by the checklist on the stub league: a ✓ n/7 tag per row, two per manager, near misses under their line, a sent offer’s near-copies left out, Flip only for a manager other than the seller'],
  ['test-notify-trades.mjs', 'Trade keeps its best deals for Notifications: both printed gains above zero, the page’s order, three at most, written when the list is final and never for demo, an earlier season or another squad'],
  ['decisions-check.mjs', 'the decisions review page: a squad’s decisions, the weekly totals and the flipped matchup with one undone, the three charts beside their hypotheticals, noise, a what-if trade'],
  ['draft-review-check.mjs', 'the Draft page’s "Our draft": the board, a team’s steals and misses, the previews, and what it asks of ESPN — nothing on the phone’s copy'],
  ['draft-whatif-check.mjs', 'the Draft page’s what if: a pick clicked, the men after it, the swap and the board’s slide, the box under the board, Undo and Back to normal'],
  ['test-summary.mjs', 'the weekly summary page: LUCK, title %, the Chance column, and the image that gets sent'],
  ['summary-pick-check.mjs', 'the Summary Chance column: Bye at 90%+ playoffs, Loser at 10% or less, else Playoff; the edges, missing figures, the outcome once settled'],
  ['summary-asof-check.mjs', 'the Summary page’s "Before week": a past week rebuilt from results through the week before and the projections saved before it (or ESPN’s, said), the current week untouched; Send… and its pop-up'],
  ['test-summary-trend.mjs', 'the Summary page’s "Over time" maths: place after each week against standings counted from league 1241838’s real scores, LUCK through a week, gaps, the words and the line graph'],
  ['summary-trend-check.mjs', 'the Summary page’s "Over time" box: Place | Title % | Playoff % | Luck, every line ending on the table’s figure, past weeks simulated only when asked and reused by "Before week", gaps where no reading was saved, highlight and previews'],
  ['test-week-summary.mjs', 'the week recap: only finished weeks offered, missed points, booms and busts, new injuries and how long, the standings move'],
  ['test-season-review.mjs', 'the season review: a hand-counted league (record, bench, pickup, trade, awards), the sample season against the Stats page and the week recap, league 1241838 against ESPN’s own record and points; the Draft box and Best draft against the figures read off the Draft page, an auction left out'],
  ['recap-cloud-check.mjs','the week recap and the injury report on Home, as the phone’s synced copy serves them: every block filled, Est. return and Up while out, nothing asked of ESPN'],
  ['recap-previews-check.mjs', 'the week recap’s previews: every player opens his player card, every manager and score a stat card; hover beside, tap = sheet'],
  ['touch-check.mjs', 'the analysis grids on a screen with no hover — the tap-opened card'],
  // Last, because it boots all seven pages and is the slowest thing here that
  // is not tr-test. It measures the prose a reader is SHOWN and fails a page
  // that grew past its ceiling (AUDIT §3.2) — the instrument rule 16 depends on.
  ['text-audit.mjs', 'the words on screen per page, against the ceilings in text-ceilings.json'],
];

// The dumps are not suites -- they print rendered panels so a refactor can be
// proved a no-op by diffing before against after. See the README.
const NOT_SUITES = ['fc-dump.mjs', 'sim-dump.mjs'];

/**
 * Pull the numbers out of a suite's own summary line.
 *
 * Returns whatever it could find, keyed by what the number IS -- assertions,
 * scenarios, pages -- because the suites count different things and comparing
 * assertions against pages would be nonsense.
 */
function countsOf(out) {
  const got = {};
  const scenarios = (out.match(/^PASS /gm) || []).length;

  let m = out.match(/All ([\d,]+) assertions passed/);
  if (!m) m = out.match(/([\d,]+) passed, [\d,]+ failed/);
  if (m) got.assertions = Number(m[1].replace(/,/g, ''));

  m = out.match(/All (\d+) pages rendered/) || out.match(/All (\d+) pages OK/);
  if (m) got.pages = Number(m[1]);

  if (scenarios) got.scenarios = scenarios;
  return got;
}

/** The same numbers, phrased the way the run has always phrased them. */
function summarise(got) {
  const n = (v) => v.toLocaleString('en-US');
  if (got.assertions != null) {
    return got.scenarios
      ? `${n(got.assertions)} assertions across ${got.scenarios} scenarios`
      : `${n(got.assertions)} assertions`;
  }
  if (got.pages != null) return `${got.pages} pages`;
  if (got.scenarios != null) return `${got.scenarios} scenarios`;
  return 'ok';
}

function readCounts() {
  try {
    const j = JSON.parse(readFileSync(COUNTS_FILE, 'utf8'));
    return j && typeof j.suites === 'object' ? j : { suites: {} };
  } catch {
    return { suites: {} };
  }
}

const args = process.argv.slice(2);
const bless = args.includes('--bless');
const filters = args.filter((a) => !a.startsWith('--'));
const chosen = filters.length
  ? SUITES.filter(([f]) => filters.some((q) => f.includes(q)))
  : SUITES;

if (!chosen.length) {
  console.log(`No suite matches ${filters.join(', ')}. Known suites:`);
  for (const [f] of SUITES) console.log('  ' + f);
  process.exit(2);
}

const failures = [];
const started = Date.now();
const recorded = readCounts();
const measured = {};
const drops = [];   // counts that fell — a failure
const rises = [];   // counts that grew — fine, and worth blessing

// SEVERAL AT ONCE (Tim, 2026-10-06: "is the 40 minute test really necessary? Is
// there any way we can speed it up"). Each suite is its own node process that
// shares nothing with the others, so a pool of them is the same run in a
// fraction of the time. OPT IN with `--jobs=N`: measured 2026-10-06 at six,
// the run only fell from 32 to 27 minutes (tr-test's own scenarios run one at a
// time and set the floor) and cmp-check failed under the load while passing
// alone, so one at a time stays the default. The suites in
// SOLO make a claim about SPEED and are run alone, first, on an idle machine.
const SOLO = ['test-trade-weekly.mjs'];
const jobsArg = args.find((a) => a.startsWith('--jobs='));
const JOBS = Math.max(1, jobsArg ? Number(jobsArg.slice(7)) || 1 : 1);

function runSuite(file) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const chunks = [];
    const child = spawn(process.execPath, [path.join(HERE, file)], { cwd: HERE });
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => chunks.push(d));
    // 25 MINUTES, NOT TEN. `tr-test` needs ~6 min on an idle machine and hit
    // the old cap whenever Tim's OCR jobs held the cores — a SIGTERM that looks
    // exactly like a broken suite. The cap is here to stop a hang, not to
    // police speed (`test-trade-weekly` owns the speed claim, scaled by a
    // measured machine factor), so it is set well clear of the slowest suite.
    const timer = setTimeout(() => child.kill(), 25 * 60 * 1000);
    const done = (status, signal) => {
      clearTimeout(timer);
      resolve({ file, t0, res: { status, signal, stdout: Buffer.concat(chunks).toString('utf8'), stderr: '' } });
    };
    child.on('error', () => done(null, 'spawn'));
    child.on('close', done);
  });
}

function report({ file, t0, res }) {
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const out = (res.stdout || '') + (res.stderr || '');
  const ok = res.status === 0;

  if (ok) {
    const got = countsOf(out);
    measured[file] = got;
    // A failed suite's count means nothing (it stopped early), so only a
    // passing suite is compared.
    const was = recorded.suites[file];
    const notes = [];
    if (!was) {
      notes.push('not yet in counts.json — run --bless');
    } else {
      for (const kind of ['assertions', 'scenarios', 'pages']) {
        if (was[kind] == null) continue;
        if (got[kind] == null) {
          drops.push([file, kind, was[kind], 'nothing']);
          notes.push(`${kind} no longer reported (was ${was[kind]})`);
        } else if (got[kind] < was[kind]) {
          drops.push([file, kind, was[kind], got[kind]]);
          notes.push(`${kind} FELL ${was[kind]} -> ${got[kind]}`);
        } else if (got[kind] > was[kind]) {
          rises.push([file, kind, was[kind], got[kind]]);
          notes.push(`${kind} up ${was[kind]} -> ${got[kind]}`);
        }
      }
    }
    const tag = notes.length ? `  (${notes.join('; ')})` : '';
    console.log(`PASS  ${file.padEnd(22)} ${summarise(got).padEnd(38)} ${secs}s${tag}`);
  } else {
    console.log(`FAIL  ${file.padEnd(22)} exit ${res.status ?? res.signal ?? '?'}${' '.repeat(28)}${secs}s`);
    failures.push([file, out]);
  }
}

// ONE SLICE OF THE RUN: `--shard=I/N`, for CI, where N machines each take a
// slice and the site is published only when all are green. Slice 1 is tr-test
// ON ITS OWN — it is the longest suite by far (~12 of the ~30 minutes) and so
// sets how long a deploy waits; the others are dealt round the remaining
// slices. One slice (N = 1) is the whole run.
const shardArg = args.find((a) => a.startsWith('--shard='));
const [SHARD, SHARDS] = shardArg ? shardArg.slice(8).split('/').map(Number) : [1, 1];
if (!(SHARDS >= 1 && SHARD >= 1 && SHARD <= SHARDS)) {
  console.log(`--shard=I/N needs 1 <= I <= N, got ${shardArg}`);
  process.exit(2);
}
const LONGEST = 'tr-test.mjs';
function inShard(file, all) {
  if (SHARDS === 1) return true;
  if (file === LONGEST) return SHARD === 1;
  const others = all.filter((f) => f !== LONGEST);
  return others.indexOf(file) % (SHARDS - 1) === SHARD - 2;
}

// A name listed twice is run once.
const everything = [...new Set(chosen.map(([f]) => f))];
const queue = everything.filter((f) => inShard(f, everything));
for (const file of queue.filter((f) => SOLO.includes(f))) report(await runSuite(file));
const rest = queue.filter((f) => !SOLO.includes(f));
await Promise.all(Array.from({ length: Math.min(JOBS, rest.length) }, async () => {
  while (rest.length) report(await runSuite(rest.shift()));
}));

// A suite that used to exist and did not run at all is the other way a count
// vanishes, so a full run checks the record for names it never saw.
const missing = filters.length
  ? []
  : Object.keys(recorded.suites).filter((f) => !chosen.some(([g]) => g === f));

if (failures.length) {
  for (const [file, out] of failures) {
    console.log(`\n---------- ${file} ----------`);
    // Long lines are CUT. One scenario's page state is a single 300 KB line,
    // and printing it whole buries every assertion above it — which is exactly
    // how a real CI failure arrived on 2026-09-23 with nothing readable in it.
    // ON CI, EVERY LINE. A failure there cannot be re-run by hand, and the
    // last 40 lines were not enough to name one on 2026-09-23: the suite
    // crashed with a three-line stack and no assertion in it.
    const keep = process.env.CI ? -100000 : -40;
    console.log(out.trimEnd().split('\n').slice(keep)
      .map((l) => (l.length > 400 ? `${l.slice(0, 400)}... [${l.length} chars]` : l))
      .join('\n'));
  }
}

const total = ((Date.now() - started) / 1000).toFixed(1);
console.log(
  failures.length
    ? `\n${failures.length} of ${queue.length} suites failed  (${total}s)`
    : `\nAll ${queue.length} suites passed  (${total}s)`
);

// ------------------------------------------------------------ the count gate
if (rises.length && !bless) {
  console.log('\nCounts grew (fine — record them with `node run-all.mjs --bless`):');
  for (const [file, kind, was, now] of rises) console.log(`  ${file}  ${kind} ${was} -> ${now}`);
}
if (drops.length) {
  console.log('\nCOUNTS FELL. An assertion that stopped running is a test that stopped testing:');
  for (const [file, kind, was, now] of drops) console.log(`  ${file}  ${kind} ${was} -> ${now}`);
  console.log('  Put the missing assertions back, or — if they went on purpose — say so to Tim');
  console.log('  and run `node run-all.mjs --bless` to record the new numbers.');
}
if (missing.length) {
  console.log('\nRECORDED BUT NEVER RAN (renamed or deleted?):');
  for (const f of missing) console.log(`  ${f}`);
}

if (bless) {
  if (!Object.keys(measured).length) {
    console.log('\nNothing to --bless: no suite passed.');
  } else {
    // Only PASSING suites are recorded — a suite that stopped early has no
    // count — and the record is merged, so blessing a filtered run cannot wipe
    // the suites it did not run.
    const next = {
      _: 'Per-suite counts off a green run. run-all.mjs FAILS when one of these '
        + 'falls (AUDIT §3.5); a rise is fine and is recorded by `node run-all.mjs --bless`. '
        + 'Do not hand-edit: re-bless on a green run and say what changed.',
      measured: new Date().toISOString().slice(0, 10),
      suites: { ...recorded.suites, ...measured },
    };
    writeFileSync(COUNTS_FILE, JSON.stringify(next, null, 2) + '\n');
    console.log(`\nRecorded ${Object.keys(measured).length} suite counts in counts.json.`);
    if (failures.length) {
      console.log('NOT recorded (they failed in this run, so they have no count):');
      for (const [file] of failures) console.log(`  ${file}`);
    }
  }
}

console.log(`(not run here, they print panels rather than assert: ${NOT_SUITES.join(', ')})`);
process.exit(failures.length || (drops.length && !bless) || missing.length ? 1 : 0);
