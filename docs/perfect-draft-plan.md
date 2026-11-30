# Perfect draft: true maximum, season value, three goals (plan, 2026-11-30)

## Tim's words (2026-11-29)
"fantasy: could you also improve our algorithm with the perfect draft to optimize for the absolute max value we could get, assuming reasonable decisions from the other users? Additionally, don't measure value in the draft as current value (future weeks), measure it as total value (past scoring and future proj). Additionally, make a couple different settings on how to measure "perfect". for now, make it so You can optimize for max value (what we talked about), or maximum lowest weekly score (making the the lowest weekly score you would get if you played the specific players with the highest proj, and were limited by the positions. (this is more realistic because you have to ballence position in the draft with your team, not just select the players with the highest value). Also allow to filter "perfect" by highest avg scoring (if you played the players with the highest proj on your team each week.)"

## 1. Who is available ("reasonable decisions from the other users")
The same rule for all three goals. Only the selected team re-drafts. The other managers get no hindsight: they keep drafting in the order they really did, so each of them takes the earliest man in the real order who is still on the board. At each of its own picks the selected team may take ANY man still on the board (today: only up to its next pick). The men it passes over slide one pick later (`shiftUp`, unchanged). Drafted men only.

**What this allows, exactly.** Number the men by real pick. The team with picks p1 < p2 < … < pk can finish with a set of k men if and only if, for every j, at most j−1 of them were really taken before pick pj. (It cannot hold two men who were both gone before its second pick, and so on.) Proven in tests against every legal re-draft, played out pick by pick.

## 2. Value on the Draft page = the whole season
One new function in `js/value.js`, `seasonValue(base, position, byWeek, weeks, byeWeek)`: `valueOf` of the man's average over EVERY week of the season, with the league's same frozen lines.
- A week played counts what they scored.
- A week to come counts ESPN's projection.
- A bye or a 0 (either side) counts as their position's waiver line, as today's Value already does for weeks to come.
- A week with no number is skipped.
Today's Value (`playerValue`) is the same arithmetic over the weeks left only. It stays as it is on every other page and on the player card. On the Draft page the season figure replaces "Value now" everywhere: the column, the totals row, steals and misses, the heat scale, the perfect draft and the What if list. Label: "Value now" becomes "Season value"; the column "Now" becomes "Season".

## 3. The three goals
| Goal | What is made as large as possible | Method | Claim |
|---|---|---|---|
| Most value | the summed Season value of the team's picks | exact | true maximum |
| Best worst week | the team's lowest weekly score | search | best found |
| Best average week | the team's average weekly score | search | best found |

**Most value (exact).** Rule 1 is a nested "at most j−1 from the first pj−1 men" rule, where taking the men in value order is provably best: go through every man from highest value down and keep each one that still fits rule 1. Ties go to the team's own real picks, then the earlier pick, so nothing moves needlessly. Each kept man is seated at their own real slot when possible.

**Weekly score (goals 2 and 3).** The roster is the men the team drafts, held all season. Each week the lineup is the best legal lineup by that week's ESPN projection in the league's slots (`lineupOf`, the What if's own lineup code). A played week scores what that lineup really scored; a week to come scores its projection. Weeks counted: every regular-season and playoff week the page has projections for.

**The search.** Start from several rosters (the Most value answer, the real draft, the most season points), then swap one man at a time for any man rule 1 allows, keeping a swap only if the goal improves, until no swap helps; the best of the finishes wins. Best worst week breaks ties by the higher season total. Same draft, same answer every time. It runs in slices so a phone never freezes. Tests compare it with every legal roster on small drafts and print how often it finds the true best.

## 4. Tiny draft to check by hand
Three teams, snake, three rounds. Team A picks 1, 6, 7. Lineup: 1 QB + 1 RB. Week 1 is played, week 2 is to come.

| Pick | Team | Player | Pos | Season value | Wk 1 proj | Wk 1 scored | Wk 2 proj |
|---|---|---|---|---|---|---|---|
| 1 | A | m1 | QB | 4 | 18 | 20 | 14 |
| 2 | B | m2 | RB | 9 | 16 | 22 | 15 |
| 3 | C | m3 | QB | 2 | 15 | 14 | 15 |
| 4 | C | m4 | RB | 1 | 8 | 9 | 8 |
| 5 | B | m5 | QB | 3 | 14 | 10 | 16 |
| 6 | A | m6 | RB | 10 | 17 | 25 | 4 |
| 7 | A | m7 | QB | 2 | 12 | 13 | 12 |
| 8 | B | m8 | RB | 8 | 12 | 12 | 19 |
| 9 | C | m9 | QB | 6 | 16 | 9 | 24 |

Rule 1 for team A: at most one man from picks 1–5, at most two from picks 1–6. 34 rosters are legal.

| | Roster | Value | Wk 1 | Wk 2 | Lowest | Average |
|---|---|---|---|---|---|---|
| Real draft | m1 m6 m7 | 16 | 20+25 = 45 | 14+4 = 18 | 18 | 31.5 |
| Old rule (pick by pick) | m6 m5 m8 | 21 | | | | |
| Most value | m2 m6 m8 | **27** | 25 | 19 | 19 | 22 |
| Best worst week | m5 m6 m8 | 21 | 10+25 = 35 | 16+19 = 35 | **35** | 35 |
| Best average week | m1 m6 m8 | 22 | 20+25 = 45 | 14+19 = 33 | 33 | **39** |

- Most value: the best man from picks 1–5 is m2 (9), then m6 (10) and m8 (8). The old rule took m6 at pick 1 and lost m2. Most value has no quarterback, which is Tim's point about balance.
- Board for Most value: m2 goes to pick 1 and m1 slides to 2; m6 stays at 6; m8 goes to 7 and m7 slides to 8.

## 5. On screen
In the Draft board box, under the Drafted / Own now / Perfect draft switch and only while Perfect draft is on: a second switch "Most value · Best worst week · Best avg week" (remembered; "avg" so the three fit on one line at 393 px), and three figures in the box's tile style: Drafted, Perfect, +/−, for the figure the goal maximises. +/− is the two printed figures subtracted. The board slides as it does now. The explanation says exact for Most value and best found for the other two, and how many weeks are counted.

**As built (2026-11-30).** The two weekly goals are searched in 12 ms slices (`perfectSearchSteps`, run by `runSliced` in js/draft-page.js); until the search ends the real board stands and Perfect and +/− show "…". Measured: no single step over about 10 ms in node on the 170-pick fixture; about 1.2 s (worst week) and 0.7 s (average week) a team in node, 2 to 4.5 s in headless Safari's engine on the laptop under load. The column "Now" reads "Season" and the tab "Value now" reads "Season value" wherever the page has Value; a player's card keeps the site's own Value (the weeks left). Perfect draft stays snake-only, so the public league 1241838 (an auction) cannot show it live; its draft is checked as a snake in the suites.

## 6. Tests
- `test-value.mjs`: `seasonValue` (played and coming weeks, bye, 0, skipped weeks, equals `playerValue` before week 1).
- `test-perfect-draft.mjs` (new): the tiny draft above; rule 1 against every legal re-draft; Most value against brute force on random small drafts of several sizes, with the old rule beaten; goals 2 and 3 against brute force with the hit rate printed; same answer twice; speed on the 170-pick fixture.
- `test-draft-review.mjs`, `draft-review-check.mjs`: the old window rule's checks rewritten; the page's switch, figures, memory and words.
