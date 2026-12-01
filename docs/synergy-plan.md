# Synergy: how well two players fit together

**Status: AUTHORIZED and BUILT (2026-12-01, branch ff-synergy); see BUILT at the end.**

## Tim's words (2026-12-01)
"I want to talk about something called "synergy" which basically means that certain players have certain relations with other players. For example a player who is the backup for another player has a particular relationship where if the starter goes down, the backup goes up (emmit johnson and Keneath). There's also certain players that are unrelated completely on seperate teams, but are the same position and happen to line up with each other really well, where their schedule is aligned in such a way where one's easy weeks are lined up with the other's hard/bye weeks and vice versa. Two players with good synergy might make an overall avg proj of 20 where 2 players with bad synergy might make an overal proj of like 17. This works really well with DEF and QB because their proj fluctuates a lot, but all players have this to some degree and especially with BYE weeks. Come up with some idea of how to measure or display this and put it somewhere in the cite and then let me know."

## Answer in one sentence
For two players at one position, start whichever is projected higher each week: the average is **Together**, and **Synergy** is how far that beats the same two players with their weeks lined up at random.

If only one thing is built, build the partner list. (Second: the backup line.)

## Two parts
1. **Schedule fit** (same position). a(w), b(w) = ESPN's projection in each week still to come; a bye or a 0 counts as the position's waiver line (the site's rule, `fillOf`).
   - Together = mean over weeks of max(a(w), b(w)).
   - Random = mean over ALL pairs of weeks (w, v) of max(a(w), b(v)): what these two would make if their weeks had nothing to do with each other. Exact, no dice.
   - **Synergy = Together − Random.** Positive: one's good weeks fall on the other's bad ones. Two flat players score about 0; two who rise and fall together score below 0. Ends rounded first, then subtracted.
   - Regular season and playoff weeks to come, following the page's existing Playoffs choice.
2. **Backup** (same NFL team, same position): weeks the starter did not play (`played` from Start avg, else unknown) against weeks both played: what the other scored, with the number of weeks. Facts from finished weeks, never a forecast; a bye is not a missed week. **Which pairs: "The Backup rule", at the end of this file** (the first build's rule was wrong on real data).

## Where
Players page, one box "Synergy": choose a player (your roster first; opens on the player of yours with the most to gain from a partner), and a list of partners at that position: Together, Synergy, who holds them (a free agent first, or everyone, by the page's own choice), best first by Together. A row's preview: week by week, both projections, the one who'd start marked. Backup line above the list when there is one. K and D/ST are included here: Tim named DEF, and this is not a trade suggestion.

Not done without asking: Value, trade gains, the finder, Autopilot, win chances.

## Ground truth
- Hand example: A = 20, 10, 20, 10; B = 10, 20, 10, 20 → Together 20, Random 17.5, Synergy +2.5. Same B = A → Together 15, Random 17.5, Synergy −2.5.
- A flat player with anyone: Synergy 0. A bye covered raises it; a shared bye lowers it.
- Symmetric: (A, B) = (B, A).
- Real D/ST and QB pairs on the public league 1241838: print the spread of Synergy, and check that a top pair's weeks do alternate by eye.

## How it fails
- Projections far out are nearly flat (ESPN gives rough ones), so Synergy late in the list is often mostly byes. Say so behind the ?.
- The figure counts one starting slot. RB and WR fill several, so it understates nothing but answers only "either of these two in one slot"; said behind the ?.
- "Best pick each week" assumes the higher projection starts; half the time a close call is a coin flip.

## BUILT (2026-12-01, branch ff-synergy)
`js/synergy.js` (pure), `js/synergy-page.js` (the box), one `synergy.draw({...})` at the end of `render()` in `js/waivers-page.js`. Suite `test-synergy.mjs`. No ESPN reads: it draws what the page holds.

**Measured, public league 1241838, 2026-12-01 (weeks 13–14 left, playoffs 15–17), every pair at a position, unrounded Synergy:**

| | weeks 13–14: min / median / max | weeks 13–17: min / median / max | Together over the better one alone, 13–17: median / 90th / max |
|---|---|---|---|
| D/ST | −0.83 / 0 / 0.88 | −0.83 / 0 / 0.48 | 0.42 / 0.82 / 1.28 |
| QB | −0.86 / 0 / 1.25 | −1.22 / 0 / 0.85 | 0.05 / 0.68 / 2.25 |
| TE | −0.57 / 0 / 1.82 | −0.36 / 0 / 0.41 | 0 / 0.19 / 1.81 |
| RB | −1.70 / 0 / 1.42 | −0.97 / 0 / 0.55 | 0 / 0.29 / 1.87 |
| WR | −1.07 / 0 / 1.16 | −0.77 / 0 / 0.35 | 0 / 0.17 / 1.78 |
| K | −0.31 / 0 / 0.24 | −0.18 / 0 / 0.18 | 0 / 0.18 / 0.49 |

Useful at D/ST and QB; at RB, WR and TE it is nearly all byes (80%+ of pairs print 0.0); at K it is too small to use. Hence sorted by Together.

**Where the plan was wrong or silent:**
- "The page's existing Playoffs choice": Players had none. The box has the site's Playoffs switch (`site.countPlayoffs`, shared with Stats and Analysis), off by default. One week left = no figure.
- Playoff weeks are only held after "Rest of season" is pressed (no new reads), so the key says which are not read.
- Tim's 20 against 17 is not reachable this late: the widest swing between two QB pairs is about 2 points.
- "Most to gain from a partner" = Together with the best free agent minus the better of the two alone. Over the player's own average, it would always open on the worst bench player.
- A week's game already begun is not a week to come and is left out. A player at 0 or bye in every counted week is nobody's partner (IR quarterbacks would fill the list at the waiver line). A player ESPN gave no number in one counted week is left out.
- A bye's waiver line can beat the other player's real projection; that week counts the line, as the rule says.
- Backup direction: was "whoever scored more a game"; replaced the same day, see "The Backup rule".

**Proposed, not built:** a Gain column (Together over the better one alone), the last column above. Synergy averages about 0 by construction and is 0 whenever one player starts every week; Gain says what the pairing is worth in points. It already chooses the opening player.

## Which weeks, and the draft (2026-12-01, branch synergy2)
Tim: "for synergy, be able to select between remaining season (regular or playoffs) or all season, only taking in the proj of past. I want it to be a tool that is best early in the season, especially the draft."

**Rules.** One selector: **Regular** = regular-season weeks not finished and not under way; **Playoffs** = the same of the league's own playoff weeks; **All season** = every week from 1 to the last playoff week. A finished week is the projection ESPN had before kickoff (`pre`), NEVER the score, and never the "projected" of a finished week (that can hold a score's stand-in). ESPN kept it in all 12 finished weeks for 284 of 287 players read. Out or 0 = the waiver line, as always; a bye follows that week's NFL team. A finished week with no projection kept is left out of every figure of that player's pairs (both players' weeks must match) and drawn as a dash with the number of weeks counted. A week TO COME with none still leaves the player out. Two weeks at least. Empty: "No regular-season weeks left." / "No playoff weeks left." / one week left = no figure. A week to come keeps the site's own return-week fill for a rostered injured player (`withReturnWeeks`). The Backup line's finished weeks follow the selector too (regular, playoff, or both); its rule is unchanged.

**Ground truth, worked by hand before coding.** 1241838 (14 regular weeks, playoffs 15–17, week 13 about to start), ESPN's raw weekly lines read by a script using none of the site's code. QB waiver line 16.86. Daniels (bye 7, out weeks 3–4: ESPN says 0): 16.84 19.79 **line line** 20.50 19.94 **line** 22.80 19.81 17.67 19.56 21.94 | 22.76 17.98 | 21.06 16.04 15.11. Goff (bye 6): 15.78 17.01 16.62 17.31 19.41 **line** 18.48 16.09 19.41 17.29 14.77 17.02 | 18.67 21.39 | 15.61 16.97 16.93.

| | weeks | Together | Random | Synergy |
|---|---|---|---|---|
| Regular | 13–14 | (22.76 + 21.39) / 2 = 22.1 | 21.4 | +0.7 |
| Playoffs | 15–17 | (21.06 + 16.97 + 16.93) / 3 = 18.3 | 18.1 | +0.2 |
| All season | 1–17 | 19.4 | 19.5 | −0.1 |

Scores in those weeks (Daniels 32.26 in week 5, Goff 29.78 in week 2) enter nowhere: week 2 counts 17.01, not 29.78.

**Draft room.** The same box and engine, hidden until you have a pick: your picks against the players still available, all season by default. No frozen waiver line exists before a season: the stand-in is the average of the three best left once a typical draft has taken QB 22, RB 51, WR 67, TE 20, K 10, D/ST 17 (counted on 1241838's squads, 10 teams), marked as estimated. **Listed:** the first 40 available on the room's own board, and at each position you own the next ones until ten, so a late-round player cannot top round 2. **Load:** one request a position (`espn.fetchPlayersWeeks`, all 17 weeks; the stand-in line needs the whole depth), from your first pick there on, one at a time, after the room has drawn. Measured 2026-12-01, five positions: 85 requests before, 5 after (1.1 MB compressed, 4.2 MB raw); 3,400 player-weeks and 13,056 pair figures identical. No league = the season's projection spread evenly, so only byes separate players ("Byes only").

## The Backup rule (2026-12-01, branch ff-backup)
**What was wrong, measured on 1241838 (weeks 1–12):** 80 pairs, 103 players showed a line. Today's NFL team was used for every week (Brissett/Jackson, Jones/Penix were not teammates in the weeks counted), and the starter was whoever scored more a game (Pierce, 3 games, over Barkley, 9). 30 of the 80 had a single week without the starter or no week with, 20 printed a figure that did not rise, 50 were WRs.

**A line shows only when all of these hold:**
1. **Teammates that week.** Both stat lines name the same NFL team in the week counted (`gameTeam`, off the actual line's `proTeamId`: present on all 1,866 finished roster lines), and they are teammates today. Unknown = the week is not counted.
2. **The larger role.** In weeks both played, ESPN projected the starter at least 1.5 times the other. The projection, not the score: it is made before the game, so neither one big game nor a long absence can flip it. The exact ratio, never rounded.
3. **At least two weeks without the starter and two with.**
4. **Raised.** Without the starter the other scored more (on the printed figures) AND ESPN projected them higher.
5. **QB, RB and TE only.** Several WRs play at once, so whose backup one is cannot be told.

**Why, measured on all 846 QB/RB/WR/TE (hold-out: a raise found in two weeks of each side, does it hold in the pair's other weeks?):** WR 60% at 1× (56% for any two teammates: near a coin flip); RB 65–69%; TE 81–87% at two weeks but 58–60% at one (small); QB 4 of 4. Any role multiple from 1 to 3 predicts alike at RB (65–69%), so 1.5 is a choice of meaning, not a fitted number: below it they share the job. Three weeks instead of two was no better (59–68%) and loses pairs.

**The two reads** (`season.js` `refreshStoredWeeks`, `fetchBackLines`; started by `synergy-page.js` `askBack`: box on screen, QB/RB/TE chosen, value base in; never on a synced copy). (a) Finished weeks stored without `gameTeam` are re-read once, mark per week `ff.weekrev.1`; the same read replaces the bye rule's wrong zeros. (b) Missing lines of QB/RB/TE with a same-position teammate on the page: one request a finished week by ids, kept in `ff.backlines.1`. Measured (headless, 2026-12-01): a first connect 12 requests; a browser with 12 old weeks 12 + 12, once; the next visit 0. Cousins week 6, put to 0 in the store: back to 18.3.

**Kept on 1241838 with the missing lines in: 12 pairs, 24 players.** New: Johnson without Walker 24.0 (3) · 6.7 (8); Gordon without Achane 12.3 (8) · 4.6 (3); Wilson without Price 11.8 (3) · 7.3 (5) (exact ratio 1.5044); Ekeler without Croskey-Merritt 4.7 (4) · 4.2 (4). The other eight: Allen without Hall 15.2 (5) · with 5.9 (7) (exact ratio 1.886 on all seven weeks; on the four weeks first held it was 1.4999 and would fall); Lock without Darnold 16.5 (3) · with 4.3 (3); Coleman without Harvey 18.5 (5) · 4.0 (2); Knight without Love 6.2 (5) · 0.6 (6); Lloyd without Jacobs 5.8 (8) · 3.3 (2); Kiner without Henderson 4.3 (5) · 2.4 (6); Kamara without Etienne 10.4 (5) · 6.5 (5); Marks without Montgomery 8.2 (4) · 7.4 (6).

**Dropped (before the two reads): 72 of 80 (50 WR).** Close calls: Jones without Mason (1.04); Demercado without Montgomery (raised in points, not in projection); Price without Charbonnet and Mayer without Bowers (not raised).

**Johnson / Walker: genuine, passes the rule on ESPN's full lines** (without 32.1, 22.3, 17.6 = 24.0 (3); with 6.7 (8); projected 18.4 to 4.7), **and shows on 1241838** now that the weeks he was on neither a roster nor the wire read are asked for.

**Known limits:** a week in which a third player was also out is not separated. A synced copy made before `gameTeam` hides the line until the desktop syncs again (it reads nothing).
