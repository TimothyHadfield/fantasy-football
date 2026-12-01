# Dot graphs — more ways to analyze (Stats)

Tim, 2026-11-30, verbatim: "Make the dot graphs have more ways of analyzing. For example the player scores, allow to filter the color by number of TDs, or make one of the axis' number of TDs. For the score spread by team, make a color filtering by won or lossed that week (red/green, and a dotted virtical line showing where you're more likely to win than lose if you score that many points). Additionally show the score spread by team have an opponent scoring switch aswell. These aren't the only additions you should add, so be creative and think about how you can analyze them more in differen't unique ways. Make sure you also think about how all the buttons and whatnot are shown so it stays clean and not messy."

## How others do it
- A [fantasy baseball write-up](https://www.github.com/cdchan/fantasy-baseball/blob/master/INTRO.md) treats each weekly matchup as 1/0, fits a logistic regression on the stat and solves for the level with a 50% chance to win. Same method here, with points as the stat.
- Touchdown dependency ([SportsLine](https://www.sportsline.com/insiders/fantasy-football-2022-positive-touchdown-regression-ahead-for-these-10-key-players/)) = share of a player's fantasy points that came from touchdowns. → "TD share", "No-TD pts".
- [R-bloggers](https://www.r-bloggers.com/2023/12/measuring-manager-performance-in-fantasy-football/) judges luck by what a week would have done against everyone. → "Luck": won under the week's median, or lost over it.

## The 50% line
- Data: one row per team per finished week: (points, 1 won / 0 lost / ½ tied). The week still being played is left out.
- Model: P(win) = 1 / (1 + e^−(a + b·points)), maximum likelihood (Newton's method on centred, scaled points). **Line = −a / b**, the score where P = 50%.
- No line when: fewer than 20 team-weeks; no win or no loss; b ≤ 0; the fit does not settle; or the line falls outside the scores seen.
- Clean separation (every win above every loss): the likelihood has no maximum, so the line is the midpoint between the highest loss and the lowest win. A tie stops it counting as clean unless it lies in that gap.
- Every game is two rows (one per side), so they are not independent. That does not move the point; no ± is claimed.
- **Opponent** view: the chart shows each team's opponents' scores, coloured by the ROW team's result. Right of the line the row team is more likely to lose. It is the same number: "opponent scored x, I lost" is the opponent's "I scored x, I won", so both views are one data set read from two sides.

Ground truth (by hand):
1. At 100 points 1 win in 4, at 120 points 3 wins in 4. Logits −ln 3 and +ln 3, equal and opposite → **110**.
2. At 100 points 1 win in 4, at 130 points 2 wins in 3. Logits −1.0986 and 0.6931; 100 + 30 × 1.0986 / 1.7918 → **118.39**.
3. Losses at 90, 100; wins at 110, 120 → clean, midpoint **105**.
4. Losses at 110, 120; wins at 90, 100 → slope below 0 → **no line**.

## Touchdowns
The number on ESPN's actual stat line for that player-week (`statSourceId` 0, `statSplitTypeId` 1): **touchdowns the player scored or threw** = passing 4 + rushing 25 + receiving 43 + fumble recovered 63 + kick return 101 + punt return 102 + interception return 103 + fumble return 104 + blocked kick 93. Ids named in cwendt94/espn-api `constant.py`; checked on 1241838 weeks 1–11, 1,843 player-weeks: applied points per one = 4 for id 4 and 6 for 25, 43, 101, 103, 104 (the league's settings), and for every D/ST the sum of 93 + 101–104 equals ESPN's own total 105 (94 is a subtotal, not added). "TD pts" = the points ESPN applied to those ids.

The line was already in every weekly roster read and thrown away: now kept on the player as `td` / `tdPts`. A week stored before this has neither = **no data, never 0**; choosing a TD view then reads the missing men (one request per hundred men for every week at once) and adds the two numbers to this browser's stored weeks. The phone's synced copy asks ESPN for nothing (rule 20): no data until a sync carries them. No Firestore document or rule changes; two optional numbers inside the packed roster text.

## The views (one control line a graph, small labelled selects)
| Graph | Controls |
|---|---|
| Teams | X · Y: Projected, Actual, Opponent, Margin, Proj miss, Bench pts (best lineup − score), Week. Colour: None, Team, Week, Result, Luck, vs proj, Close (within 10) |
| Players | X · Y: Projected, Actual, TDs, No-TD pts, Proj miss, Average, Week. Colour: None, Position, Team, Week, TDs, TD share, vs proj, Lineup, Result |
| Preseason vs now | X · Y: Preseason, Season, Rest, Change. Colour: Position, Team, Change (±2) |
| Score spread | Show: Boxes, Dots. Scores: Own, Opponent. Colour: Team, Result, Luck, vs proj, Week. Sort: Median, Mean, Steady, Wins |

Rules: the default is the picture that was there. Choosing the other axis's choice swaps the two. The y = x line only between two numbers on one scale (projected, actual, average, opponent; preseason, season, rest); Off perfect only for projected (across) against actual (up), and preseason against season. No fitted line or R² where one axis is worked out from the other (margin and score, miss and score…). TDs and weeks are whole numbers, so dots are nudged sideways (drawing only; the line is fitted to the real numbers). Legend: one reserved strip of fixed height under every plot. Lost = a hollow dot, Won = filled, Tied = grey. A colour other than Team on Score spread needs the weeks, so it turns Show to Dots; Boxes turns Colour back to Team.

## BUILT (2026-11-30, branch ff-dots)
Everything above. Pure `js/dot-views.js`; drawing in `js/charts.js`; `espn.touchdownsOf` / `fetchPlayersLines`; `season.fillTouchdowns`; suite `test-dot-graphs.mjs` (83; 18 mutations of the first build all caught).

- **50% line, 1241838:** 116.9 over 120 team-weeks, weeks 1–12 (live; week 12 counted as finished). An independent gradient-descent fit on raw ESPN data: 116.85; the 11 closed weeks alone 116.1. Same number in the Opponent view.
- **Trap found:** the `kona_player_info` stat line (used to fill older weeks) has `stats` and `appliedTotal` but NO `appliedStats`, so "TD pts" came back 0. It is now priced from the league's scoring items (position override first); with no rules, TDs are known and TD pts are no data. Measured on 1241838: 11 closed weeks, 1,843 player-weeks, 563 with a touchdown: 0 counts and 0 points differ from the weekly roster's own numbers.
- Storage: the two fields add under 5% to the stored weeks; a man with none stores `td: 0` alone.
- 15 views at 393 and laptop: no overflow, no console errors, controls on one line, panel height equal across views.

Choices Tim did not specify: TD = scored or thrown; buttons became small selects ("Every week as a dot" is now Dots in Show); Luck = against the week's median; Close = within 10; a fixed legend strip, blank when nothing is coloured; Boxes resets Colour to Team; panel titles unchanged.

NOT verified: a real iPhone, the private league, TDs on a synced copy.
