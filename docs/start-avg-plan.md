# Start avg: what a player scores when you'd actually start them

**Status: AUTHORIZED, NOT BUILT (Tim, 2026-11-30): "alright go ahead and build it as recommended. Also implement it somehow into the draft room though because it helps me understand the "perfect draft" better."** Scope: phase 1 plus the Draft page; the Players column stays unbuilt. Run the plan-reviewer first. This section wins over what follows.

## AFTER REVIEW (2026-11-30): overrides everything below
- **Finished weeks:** the card has no reliable source (`currentWeek` is the PICKED week on Analysis and Trade). Expose `lookup.weeks` (`season.js:2714-2773`) through `value.js:275-289`; require every week before its minimum, plus any game of this week already done. No second page-set source: `valueSource.fill` is the line; compute off the card's run after `filledRun`. Skip byes explicitly.
- **`played`:** read at `season.js:1482-1514`, `espn.js:384-400`, `espn.js:769-805`; carried through the rebuilds that drop fields (`season.js:4351`; `waivers-page.js:1601, 1617, 1703`; `draft-page.js:1601, 1658, 1988, 2007`; `player-card.js:1203`; trade-page ~784). A stats map `{}` = did not play; only a MISSING map = null. Exclude only `actual === 0 && played === false`. Verify `kona_player_info` first. Old finals, cloud copies, `ff.loose.*`, `ff-draft-review-v1`, demo have none: a 0 there counts. Not added to decision records.
- **Draft:** compute in `assemble` (`base` is local, 1683); raw result carried apart from `act`. Undrafted Own-now players miss free-agent weeks (1648): "—" unless complete. Column Start appended LAST, figure only, count in the preview, hidden without lines. Screenshot auction and snake at 393 and 1440 (laptop's 380 px panel is the tightest). **The Draft page refuses a synced copy (`draft-page.js:2053`), so this column does not show on Tim's iPhone.**
- **Where a card can't show it:** Playoffs players, Recap, and on a synced phone most players who were off a roster some week. Wire players are capped on Players.
- Under 3 counted weeks: nothing on the card, "—" in tables. Below-line only in Player analysis (rows go before the demo return, `waivers-page.js:3630`; `waivers.html` is at its 302-word ceiling, so replace words, don't add).
- The ? says: by projection; a past 0 counts as 0 (Season value uses the line there); old copies need a Sync; it is not a forecast. Season value does NOT simply count every played week: never print that.
- **Files:** new `js/start-avg.js`, `tests/test-start-avg.mjs`, a recorded fixture that includes `{}`; `js/{espn,season,value,player-card,who-to-start,trade-page,waivers-page,draft-page}.js`, `waivers.html`, `draft.html`, `css/app.css`, `tests/{draft-review-check,pop-check,pa-check,run-all}.mjs`, `counts.json`. Not value-core, draft-review, cloud, store. Draft checks to update: `draft-review-check.mjs` heads 983-1815, indexes 985-992, 1141, 1236, 1321, 1450, 1768, previews 1336, 1499, 1779; `pop-check.mjs` 392, 417-431.
- Cut: a Trade line.

## Draft page and settled checks (2026-11-30)
- **"Draft room" = the Draft page**, where Perfect draft lives (`js/draft-page.js`). Why it helps: Season value is built from every week (a 0 or bye at the line), including weeks nobody would have started the player, while Best worst week and Best avg week only count weeks they make the lineup by projection. Start avg shows that gap. Caveat for the ?: the lineup there is relative to the team's own roster, Start avg is against the league's line, so the two won't match exactly.
- **What:** one column **Start** in the team's panel (Drafted, Own now and Perfect draft), beside Season, and a row "Start avg 14.2 (8)" in the board cell's preview. The column always prints the figure when known (a table with holes is harder to read); the preview keeps the hide rule only on the normal player card. No change to the Perfect draft's goals, order, totals, colours, steals or misses. No column in the live drafting room: season-to-season is untested.
- **Counts `act` only with a real result.** `assemble` files a missing score as 0 (`finite(g.actual) ?? 0`, `squadWeek`), so it needs the played flag too, carried as its own field; don't change `act`, which Season value reads.
- **Didn't play: settled, measured.** In public league 1241838 week 12, 31 of 186 finished roster lines scored 0, and only 4 of those have stat 210 = 1. Weekly lines carry it. Keep it as `played` true/false on the roster read; null where a line has no stats map (an older copy or cache): a projected-above-the-line 0 with `played` null is counted and the ? says so. Never drop a real 0.
- **The name is free as far as one search showed.** ESPN's consistency ratings use "Start" for a week whose SCORE was good enough to start, a count after the fact. Ours is by PROJECTION. The ? says "by projection".
- Stored copies: check the snapshot/cloud/cache shapes before adding a field, and keep an old copy readable. No Firestore schema change; a copy without `played` uses null.

## Tim's words (2026-11-30)
"I'm curious about a specific new stat which would count only their scoring when they are proj over a certain amount (maybe at value level, or a little above), basically telling you how much they score when you actually start them, because if they score a lot when they're proj very little (when you don't start them) and then score a little when they're proj a lot (when you start them), then that's much worse than the other way around. Think about this stat and give me a plan of implementation before you build. I'm thinking of displaying it on previews and maybe many other sections like draft room, trade, and many more."

## Answer in one sentence
Build it as a record of what happened ("Start avg", on the player preview first), and keep it out of Value, trade gains and projections, because over five seasons it did not predict later scores.

If only one thing is built, build phase 1.

## Measured (2026-11-30)
Data: ESPN's public default PPR league, seasons 2022–2026 (2026 through the finished weeks), about 500 most-rostered players each, QB/RB/WR/TE, weeks 1–17, 24,232 player-weeks with a projection and a score. A player who didn't play (stat 210) is left out. Lines are APPROXIMATE for a 10-team league: the median weekly projection at a fixed position rank, a low one standing in for the Value 0 line and a higher one for the starter line. They are not the site's own frozen lines. Scripts: `Code Projects/manager-data/analysis/start-avg/`. No private league was read.

| Question | Value 0 line | Starter line |
|---|---|---|
| Player-seasons with 4+ counted weeks | 893 | 585 |
| Every played week counted, so it equals their average | 52% | 43% |
| Differs from their average by 2+ points | 10% | 14% |
| Counted weeks' miss (actual − projected): odd vs even weeks, r | −0.09 | −0.09 |
| Same miss, weeks 1–8 vs later counted weeks, r | −0.03 | 0.01 |
| Swing (miss above the line − miss below it): real spread vs spread from chance | 3.5 vs 3.8 | 4.1 vs 4.2 |
| Swing, odd vs even weeks, r | 0.04 (n 86) | −0.08 (n 74) |
| Predicting later counted-week scores from weeks 1–8, r: Start avg / plain average / ESPN's projection for those weeks | .58 / .60 / .78 | .51 / .51 / .70 |

What that says:
- **The idea is right about the past.** Points in weeks you'd bench them never reached a lineup. 2026, weeks 1–12: Emmett Johnson 18.8 in 5 counted weeks against a 12.7 average; Bryce Young 14.9 in 8 counted weeks, and 24.0 in the 3 below the line.
- **No sign it is a skill.** Nobody measurably keeps beating their projection in the weeks they'd be started; the swing is no wider than chance alone gives.
- **It would not improve a forecast.** It predicted about as well as the plain average (slightly worse in every cut tried), and both are behind ESPN's projection, which had the advantage of being made later.
- Not tested: K and D/ST, other scoring rules, season-to-season, the site's own lines, 12- and 14-team leagues.

## The formula
- **Counted week:** finished for that player, with a projection made before the game at or above their position's line. Use `pregame` when `done` is true, never the score that replaces `projected`.
- **Line:** the league's frozen **Value 0 line** (`lineOf(...).waiver`). Chosen over the starter line: it is "value level", already exists, doesn't move, and keeps about half again as many weeks.
- **Start avg** = mean actual score over counted weeks. A real 0 or a negative counts.
- **Didn't play:** left out if the week's data proves it. ESPN's public player data has games played as stat 210; whether the roster reads the site makes carry it is UNCHECKED. If they don't, count the 0 and say so behind the ?.
- **Below the line** gets the same arithmetic, shown only in the detail.
- Fewer than 3 counted weeks: "—". Always print how many weeks. No red/green colour: the scale would read as a forecast.

## Where it goes
| Place | What | Verdict |
|---|---|---|
| Player preview | `Start 14.2 (8)` on the line with Avg and Proj; hidden when every week counts, since it equals the average | **Phase 1** |
| Player analysis (Players page) | two rows: at or above the line, and below it, each with weeks, projected, scored | **Phase 1** |
| Players table | sortable Start avg column, off until switched on inside the box | Phase 2 |
| Draft page (read as the draft review) | Start avg beside Season value, as hindsight on a pick | Phase 2 |
| Trade | already in every player preview from phase 1; a line for the players in a custom trade if he wants more | Phase 1 / ask |
| Analysis | team view: points scored by players in counted weeks | Not recommended; little use beyond Lineup in the December wave |
| Live draft room | last season's figure | Not recommended: season-to-season is untested, and nothing within a season carried over |
| Value, trade finder order and gains, win chances, Autopilot | | **Never, on this evidence** |

## How others built it
One web search (2026-11-30): no site defines this stat under this name. The nearest is ESPN's consistency ratings, whose "Start" is a week with a start-worthy score.

## How to build it
- Pure `js/start-avg.js`: `startAvg({ rows, line })` → `{ start, under, n, nUnder }`. One function for every place, as with One Value.
- The preview gets it as the card opens, through one page-set source like `setValueSource`, from weeks already held. **No new ESPN reads, and none from a synced copy (rule 20).** A week not held is not a 0: with any finished week unread, print "—" in tables and no figure on the card.
- Weeks on nobody's roster: use the card's own filled line where it has one, or else the figure would leave out a free agent's weeks.
- Tests: a hand-worked six-week player; a finished week must use `pregame` (mutation: use `projected`); exactly on the line counts; a bye never counts; unread weeks give no figure. Compare three players by hand against public league 1241838.
- Screens: 393 px and laptop; the preview line must not wrap at 393 px; word ceilings.

## How it fails
- Read as a forecast. Hence no colour, no effect on Value, and the ? says it describes the past.
- 3–6 weeks is mostly noise: one week's score usually misses its projection by 6–8 points, so 6 weeks average out to about ±3.
- ESPN's lines shift with scoring rules, so the count of weeks differs between leagues.

## Questions for Tim (recommended answer first)
- A. Line = Value 0? **Yes.**
- B. Name "Start avg"? **Yes.**
- C. Build phase 1 only, then see if it earns the Players and Draft columns? **Yes.**
