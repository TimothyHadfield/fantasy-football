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
2. **Backup** (same NFL team, same position): weeks the starter did not play (`played` from Start avg, else unknown) against weeks both played: what the other scored, with the number of weeks. Facts from finished weeks, never a forecast; fewer than 1 week without the starter = not shown; a bye is not a missed week. A mere teammate with no missed weeks gets no figure.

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
- Backup direction: the starter is whoever scored more a game in weeks they played; a week counts only if the other is known to have played. Not for D/ST. Finished weeks, `actual` and (from Start avg) `played` are held in `pastOf`, so it needs no read; until that branch merges `played` is absent and no line shows.

**Proposed, not built:** a Gain column (Together over the better one alone), the last column above. Synergy averages about 0 by construction and is 0 whenever one player starts every week; Gain says what the pairing is worth in points. It already chooses the opening player.

Not done: PROGRESS.md (the manager's merge).
