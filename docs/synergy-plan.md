# Synergy: how well two players fit together

**Status: AUTHORIZED (Tim, 2026-12-01), not built.**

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
