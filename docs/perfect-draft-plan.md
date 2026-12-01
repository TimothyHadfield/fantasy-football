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

## 7. BUILT 2026-12-01: the two weekly goals rebuilt (replaces "The search" of section 3 and section 5's timings)
Tim, 2026-12-01: "there's some issues with the perfect draft when prioritizing points, especially with player's lower in the draft. It picks players with no value and don't ever start over better players or a second defence which would cover for the times the other defence does poorly or other types of decisions. could you look over it and make sure the algorithim is "perfect""

**Causes found (measured on 1241838, ten teams, 170 picks, 17 weeks, weeks 1-12 played, real frozen lines).**
1. The search stopped early: only one-man swaps and 16 shakes. It missed the best on 3 of 10 teams (avg) and 9 of 10 (worst week).
2. Worst week gave a climb nothing to follow: one swap seldom lifts the lowest week, two or three do.
3. A man who never starts was level with any other, so the last step put the team's own real pick back, whatever he was worth.
4. Shakes only ever left from the best roster, so it stayed in one neighbourhood.

**What is compared now:** the goal's figure; for worst week the season total; COVER; Season value; only then nothing moves needlessly. Cover = every week, every starting spot's man out in turn, the week again, summed, with a wire man at each position projected for and scoring the frozen waiver line. The wire plays by projection. A floor under the replacement's SCORE (the literal reading) was measured and dropped: added as an 18th man, Value 0 men who change no lineup gain +1.3 each under it, −3.8 under the wire rule. It pays for lucky weeks nobody would have started them in.

**The search:** lineups kept as numbers (`weekBook`, checked against `lineupOf`), climbs, 250 (avg) / 1200 (worst week) shakes of 2-4 men with restarts, worst week also climbing on how far the weeks fall short of a mark, then every one-man and every PAIR swap on all the figures.

**Near-truth:** three more seeds with 500 / 3000 shakes, plus an integer program (HiGHS, `x` a man, exact lineups) that knows nothing of this code. Old / new / near-truth:

| Team | avg old | new | near | worst old | new | near | never start, avg | never start, worst |
|---|---|---|---|---|---|---|---|---|
| 1 | 172.32 | 172.32 | 172.32 (proven) | 148.62 | 152.32 | 152.32 | 0 → 0 | 0 → 0 |
| 2 | 162.06 | 162.06 | 162.06 (proven) | 144.76 | 146.38 | 146.38 | 0 → 0 | 0 → 0 |
| 3 | 166.46 | 166.78 | 166.78 | 147.35 | 150.67 | 150.67 | 1 → 1 | 0 → 1 |
| 4 | 166.21 | 167.09 | 167.09 | 145.99 | 148.56 | 148.56 | 0 → 0 | 0 → 0 |
| 5 | 176.10 | 176.10 | 176.10 | 154.33 | 159.26 | 159.26 | 0 → 0 | 0 → 0 |
| 6 | 161.22 | 161.22 | 161.22 (proven) | 145.42 | 145.42 | 145.42 (proven) | 3 → 3 | 3 → 3 |
| 7 | 159.44 | 159.44 | 159.44 | 143.10 | 144.37 | 144.37 | 0 → 0 | 0 → 0 |
| 8 | 182.73 | 182.78 | 182.78 | 161.96 | 164.53 | 164.53 | 0 → 0 | 0 → 0 |
| 9 | 176.29 | 176.29 | 176.29 | 154.82 | 158.34 | 158.34 | 0 → 0 | 0 → 0 |
| 10 | 183.99 | 183.99 | 183.99 | 159.36 | 163.18 | 163.18 | 0 → 0 | 0 → 0 |

"Proven": the program showed none better by more than 0.02 a week (avg) / 0.01 (worst). The rest are unproven: the program ran out of time. The men who still never start are the best cover the rule allows at no cost to the goal (the suite tries every swap): the rule leaves the last spots only the last men of the draft. One seed in forty each missed team 7 and team 9's worst week at 900 shakes; hence 1200.

Speed in node: avg 1.2-2.3 s a team, worst week 2.9-5.4 s; a typical slice is under 1 ms. A phone will be slower (not measured).

**Not touched:** `optimalLineup` (shared) is not optimal for a league with both an RB/WR and a WR/TE slot (they do not nest). The search matches it exactly.

## 6. Tests
- `test-value.mjs`: `seasonValue` (played and coming weeks, bye, 0, skipped weeks, equals `playerValue` before week 1).
- `test-perfect-draft.mjs` (new): the tiny draft above; rule 1 against every legal re-draft; Most value against brute force on random small drafts of several sizes, with the old rule beaten; goals 2 and 3 against brute force with the hit rate printed; same answer twice; speed on the 170-pick fixture.
- `test-draft-review.mjs`, `draft-review-check.mjs`: the old window rule's checks rewritten; the page's switch, figures, memory and words.
