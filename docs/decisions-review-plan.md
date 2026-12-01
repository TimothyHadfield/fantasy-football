# Decisions review — plan

> **Tim asked (2026-10-05):** "I want to make a new decisions review section, which basically allows the user to select any user and have a list of all the decisions they've made, and what would have happened if they hadn't made that that decision. In this section, we will see when a user add/drops a player, when they start one player over another, and when they accepted a trade. I also want to be able to add potential trades as if they were accepted (if this trade happened this week, what would have happened).
>
> Because we know what every single player scored every single week, we can accurately create these "mirror universes" as if they were real.
>
> In every one of these possibilities, the biggest thing I want to see is the act weekly total for that team each previous week, whether that would have changed the outcome of a matchup, and how much it would have changed the overall record.
>
> To show this "change", base it off of the trade section where we display the current season by week chart, and then the hypothetical season by week chart, as well as an option to switch the hypothetical season by week chart to a difference season by week chart which visually shows the change in what happened.
>
> So this style of current, hypothetical, and difference should be shown for the following charts: season by week, Standings and season totals, and "the chart" in the summary section.
>
> For the roster lineup decision hypothetical, show 2 different possibilities: a "reasonable" hypothetical if the user just acted reasonably and started the player with the highest proj (some users might already be doing this and don't have a hypothetical for this), and a "perfect" hypothetical if the user could forsee the future and started the optimal lineup that would give them the most points in rhetrospect.
>
> For the add/drop decision, make sure that if a user added and dropped a player in a single action, then the hypothetical counts both those actions, not just one of them.
>
> Remember that some of these actions mean that other users also had different actual scores, or potentially could not do what they did in real life.
>
> For example, I dropped a QB that scored a lot of points, making my act be lower than my hypothetical if I hadn't dropped them. However, in real life an opponent user also picked that QB up, and won a game because of the higher score. In the hypothetical where I didn't drop the QB, the opponent also couldn't have picked them up and would have started another player. For now, we will just assume that the other user behaved completely static and just played reasonably (started highest proj they had, rather than anything else). Because this is assuming things in this hypothetical world that probably wouldn't happen, we will calculate certain predictions of this hypothetical world by how much noise it has.
>
> Noise is how determined that specific action would be based on the hypothetical. It should consider how closely a certain aspect of something is from the thing that changed, as well as how different it could be in another scenario.
>
> Here is an example of noise calculated: In the hypothetical world where the 3-2 player trade between me and mitchell didn't happen, I would keep Ja'marr chase and Omarian Hampton, and Mitchell would keep James Cook III, Jefferson, and Wilson. The week after that trade was declined, almost everything would have no noise, however, the week after that, there might be some noise in other user's positions, because mitchell or me might've offered another player a trade in that scenario. This noise would be little because that is unlikely, however the longer the weeks, the more likely it is a trade with those player's could happen and other positions would start to get more noise.
>
> In another hypothetical where I didn't pick up a player who recieved a ton of points, there would be more noise around user's low performing QBs because it would be a higher likelyhood that they might pick up the player and different things would have happened.
>
> to display noise, just dim the certain cells that have noise down depeneding on the level of noise they have. Additionally, because often the user might not care about noise, have a "display noise" switch at the top of this section that is by defualt turned off.
>
> I also eventually want to be able to combine hypotheticalls, but lets just start with this for now."
> **Instruction:** build ("lets just start with this for now"). Combining hypotheticals is explicitly later.

**Status:** NOTHING IS BUILT · reviewed by plan-reviewer 2026-10-05 (5 blockers fixed: phone, request cost, the allowed player read, item-by-item replay, effective week) · Read first: "The contract" and "Phases".

## Decided by Tim
- 2026-10-05 · Other teams in a mirror universe stay static and play "reasonably" (highest projection they had).
- 2026-10-05 · An add and a drop made in one action are undone together.
- 2026-10-05 · Noise is shown by dimming cells; a "Display noise" switch at the top, off by default.
- 2026-10-05 · Lineup hypotheticals come in two kinds: reasonable (highest projection) and perfect (hindsight).
- 2026-10-05 · Combining hypotheticals: not now.

## The answer (one sentence)
ESPN's public feed already lists every add, drop and lineup move with the players and the time, and gives any player's score for every week, so the mirror universes can be replayed exactly in the browser by one new pure module and shown on one new page.

## Blockers / deciding constraint
- None hard. The deciding constraint is **one engine, one contract**: every display (weekly totals, flipped matchups, the three charts, noise) reads the same `mirror` object, so the engine is built and tested first.
- No accepted trade exists in the public test league (1241838), so the shape of ESPN's trade records is **not measured**. Trades are also detected from week-to-week roster changes as a fallback.

## What the evidence says
- `view=mTransactions2&scoringPeriodId=N` returns that week's moves for a public league: wk 1 = 207 (170 draft), wk 2 = 41, wk 3 = 52, wk 4 = 45 · *measured* 2026-10-05, curl on league 1241838.
- An executed WAIVER or FREEAGENT move carries `items[]` with `type: ADD|DROP`, `playerId`, `fromTeamId`, `toTeamId`, plus `proposedDate`/`processDate` and `teamId`. An add with a drop is ONE transaction with two items · *measured*, same read.
- Lineup moves are `type: ROSTER` with `LINEUP` items (24–32 a week). Failed waivers carry a `FAILED_*` status · *measured*.
- Transactions name players by id only · *measured*.
- `view=kona_player_info&scoringPeriodId=N` with `X-Fantasy-Filter: {"players":{"filterIds":{"value":[ids]}}}` returns, for ANY player rostered or not, that week's actual AND projection (Drew Lock, dropped and unowned, wk 2: actual 21.4, projected 15.7) plus every week's actuals · *measured* 2026-10-05. This view is already allowed by the extension (`extension/background.js:72`); `kona_playercard` is NOT, so it is not used.
- Past weeks' rosters carry lineup slot, started, actual and projected per player (`season.fetchWeeksRosters`) · *documented in code*, `js/season.js:607,812`.
- `computeLeagueStats(data)` is pure and accepts altered games · *documented in code*, `js/stats.js:519`; Summary already calls it with a filtered list.
- `forecast.optimalLineup(players, slots)` ranks on `projected`; pass actual as projected for the hindsight lineup · *documented in code*, `js/forecast.js:166`.
- The Trade page's season-by-week current/after/difference renderer is private to `js/trade-page.js` and built on projections, not actual points · *documented in code* (8743–8905).
- Stats' standings (`renderMainTable`) and Summary's table (`renderTable`) are page-private and read page state · *documented in code*.
- Nothing parses transactions today; `espn.fetchTransactions()` is only used by the debug page. `mTransactions2` is allowed by the extension. `UNSHARED_VIEWS` (`js/espn.js:130`) means the read is never de-duplicated, so a final week's moves and player-weeks are frozen in `js/store.js` after the first read (cost: 2 requests per final week once, then 0; the open week is not read at all) · *documented in code*.

## What exists today
No page reviews past decisions. Trade prices FUTURE weeks on projections. Analysis "Roster detail" shows one team-week as it happened. The data layer freezes each decided week's rosters in `js/store.js`.

## The contract (what every builder codes against)

New pure module **`js/decisions.js`** (no DOM, no fetch). Input, assembled by the page:

```js
world = {
  slots,                 // lineup slots, as forecast.optimalLineup takes them
  teams: [{ id, name, teamName }],
  weeks: [1, 2, 3],      // weeks with EVERY game final, ascending
  games: [{ week, homeId, awayId, homeActual, awayActual, homeProjected, awayProjected }],
  rosters: Map<week, [{ id, players: [{ playerId, name, position, slot, lineupSlotId,
                                         started, projected, actual }] }]>,
  moves: [{ id, kind: 'add'|'drop'|'adddrop'|'trade', week, at, teamId,
            adds: [playerId], drops: [playerId],
            trade: null | { withTeamId, gives: [playerId], gets: [playerId] } }],  // time order
  players: Map<playerId, { name, position,
            byWeek: { [week]: { actual, projected, kickoff } } }>,   // kickoff ms, null on a bye
            // must cover every id named in any move and every rostered player
  limits: { roster },    // roster size, for the note only
}
```

Output:

```js
listDecisions(world, teamId) -> [{
  id, kind: 'adddrop'|'add'|'drop'|'trade'|'lineup-reasonable'|'lineup-perfect',
  week,                  // null for the whole-season lineup entries
  label,                 // "Added Bryce Young, dropped Drew Lock"
  detail,                // lineup kinds: [{ week, out, in }] the swaps that differ
  empty,                 // true when the hypothetical equals what happened
}]
mirror(world, decision | { kind: 'whatif-trade', week, teamId, withTeamId, gives, gets }) -> {
  teams: Map<teamId, { byWeek: { [week]: { total, realTotal, projected, realProjected, changed,
            starters: [{ playerId, name, position, slot, slotId, actual, projected, isNew }],
            realStarters: [same shape] } } }>,
            // total = realTotal + (sum of mirror starters' actual − sum of real starters' actual),
            // so an untouched team-week equals its real total EXACTLY
  games,                 // world.games with the mirror actual totals
  flips: [{ week, teamId, oppId, real: 'W'|'L'|'T', mirror: 'W'|'L'|'T' }],
  records: Map<teamId, { real: {w,l,t}, mirror: {w,l,t} }>,
  skipped: [{ moveId, teamId, week, reason }],   // real moves that could not happen
  noise: Map<teamId, { [week]: 0..1 }>,
}
rosterAt(world, teamId, week) -> [players]   // for the what-if trade pickers
```

**Replay rules (maths, decided here):**
1. *Undoing a move.* The added players go back to the pool and the dropped players stay. A move made in ESPN week `s` at time `at` counts for a player from week `s` if his NFL game that week kicked off after `at` (or he had none), otherwise from week `s + 1`. The week-end rosters are only a cross-check, so a player added and dropped inside one week is still handled. A trade: both sides keep their own men. A what-if trade: the players swap from the chosen week on.
2. *Later real moves are replayed in time order, item by item.* An add happens if that player is free in the mirror, otherwise it is skipped and listed in `skipped`. A drop of a man the team does not hold in the mirror is a no-op and the add beside it still stands. A trade happens only if every player in it is where the trade needs him; otherwise the whole trade is skipped. Roster-size limits are not enforced (noted under the charts when a team ends one over).
3. *Lineups.* A team-week whose mirror roster equals its real roster scores exactly what it really scored. Where the roster differs, the lineup is changed as little as possible: real starters still on the roster keep their slots; an empty slot takes the highest-projected eligible bench player; a player who is on the mirror roster but was not on the real one starts only if his projection beats the starter in a slot he can fill. This is one READING of Tim's "static … started highest proj they had" (the other reading re-picks the whole lineup by projection, which would show differences the decision did not cause); Tim is told which was taken. IR-slot players are not eligible to start.
4. *Lineup decisions.* Only the picked team changes. Reasonable = `optimalLineup` on that week's projections; perfect = on actual points. Offered per week and as "every week". `empty` when the real lineup already matches (ties in projection count as matching).
5. *A week counts* only when every game in it is final.

**Noise (reasoned constants, in one exported table so they can be tuned):** per team-week, `noise = 1 − Π(1 − sᵢ)` over these sources:
- *Time, for the teams the decision touched* (decision team, trade partner, any team with a skipped move): 0 in the first affected week, then +0.10 per week.
- *Time, for everyone else:* 0 for the first two affected weeks, then +0.03 per week (Tim's "the longer the weeks, the more likely").
- *A freed player* (the mirror leaves a player unowned who really was owned): each other team gets `clamp((his points that week − that team's lowest starter he could replace) / 20, 0, 0.6)` (Tim's "more noise around user's low performing QBs").
- Lineup decisions: 0 everywhere.
Dimming: cell opacity `1 − 0.65 × noise`, only when the switch is on.

## Options
| Option | What it is | Cost (effort, $, risk) | How it fails |
|---|---|---|---|
| A | Replay from ESPN's transaction feed + per-player weekly scores, pure engine, new page | 4 phases, $0, medium | A move ESPN does not list (commissioner edits) is missed; trade record shape unmeasured |
| B | Infer every decision from week-to-week roster changes only | Smaller, $0 | Cannot tell an add+drop pair from two separate moves, loses order within a week — breaks Tim's "single action" rule |
| C | Put it inside the Trade page | No new tab | Trade page is 7,300 lines and about the future; Tim asked for a new section |

## Recommendation (ranked)
1. If only one thing is built, build **A phase 1** (engine + add/drops + lineups + weekly totals, flips and record) because it answers "the biggest thing I want to see".
2. Then the three current / hypothetical / difference charts, then trades, then noise.

## Deliberately NOT planned
- ~~Combining hypotheticals~~ · Tim: later. The engine takes one decision; `mirror` is written so a list can be added.
- ~~Refactoring the Trade page's season-by-week onto a shared renderer~~ · high risk in a 7,300-line file for no visible gain; the new page gets its own small renderer using the same class names and look.
- ~~Modelling what other teams WOULD have done instead~~ · Tim: static for now; that uncertainty is what noise shows.
- ~~Re-running draft decisions~~ · not asked.
- ~~Listing each of the ~28 weekly lineup moves as its own decision~~ · the week's lineup is the decision; the swaps that differ are its detail.

## How this could be wrong
- ESPN's trade records may not look as assumed → the roster-change fallback finds any trade (two teams exchanging players between consecutive weeks); checked against Tim's league when he connects it.
- The week a move takes effect is taken from the real rosters, not from ESPN's `scoringPeriodId` → disproved if a fixture shows a player added after his game counted that week.
- The noise constants are judgement, not measurement → they cannot be "verified"; they sit in one table and Tim tunes them by eye.
- Minimal-change lineups could hide a real knock-on (a kept QB would have changed who Tim flexed) → the starters are shown, so it is visible.

## Phases (each ships on its own)
1. **Engine.** `js/decisions.js` + `tests/test-decisions.mjs` on a hand fixture: the add+drop pair undone together; the dropped-QB case (the opponent can no longer add him, starts his best-projected QB instead, a matchup flips); a later "add Y, drop QB" by that opponent still adds Y; an untouched team-week equals its real total exactly; reasonable is `empty` when the team already started its best projections; perfect ≥ real and perfect ≥ reasonable; a trade undone on both sides; a what-if trade; noise 0 for lineup decisions, rising by week, higher for the team with the weakest QB when a QB is freed. Each rule seen failing when broken.
2. **Data + page.** `espn.parseTransactions`, `espn.fetchTransactions(week)`, `espn.fetchPlayersWeek(ids, week)`, `season.fetchDecisionWorld()` (frozen per final week in `js/store.js`), `decisions.html` + `js/decisions-page.js`: team picker (any team), decision list, and for the picked decision the team's actual weekly totals as current / hypothetical / difference, flipped matchups, the record change, the "Display noise" switch, and "Add a trade as if accepted". New "Decisions" tab on every page (nav-check, link-check, test-pages-render, text-audit + a `tests/text-ceilings.json` entry; all nine tabs checked at 393px). Done when the live league's list matches ESPN's Recent Activity for one team by hand, and 393px + laptop screenshots are looked at. Trades cannot be checked on real data until Tim's own league is read on his laptop.
3. **The three charts.** Season by week (slot rows × weeks, actual points), Standings and season totals (same columns as Stats, `computeLeagueStats` on the mirror games; skill and luck use the mirror's projected totals), and the Summary chart (record, luck, title %, last %: the season simulation run from the mirror's banked results with today's real rosters going forward, SAME seed in both worlds). Each: current beside hypothetical, with a switch turning hypothetical into difference. Done when an `empty` decision gives all-zero differences on every chart and a fixture decision's difference cells match hand numbers.
4. **Phone.** The world for final weeks rides in the cloud copy so the page works on Tim's iPhone for his private league. Additive only: nothing existing in Firestore is changed or removed.
5. *(later, needs a go)* Combining hypotheticals.

## Questions for Tim
a. Tab name "Decisions"? · recommended: yes (his own word) (assumed; Tim to confirm)
b. When another team's roster changes in a mirror, keep their real lineup and change only what the missing or returning player forces (rather than re-picking their whole lineup by projection)? · recommended: yes (assumed; Tim to confirm)
c. Summary chart in the mirror: title % and last % are re-simulated from the mirror's results with today's real rosters going forward. OK? · recommended: yes (assumed; Tim to confirm)
d. A move that could not have happened in the mirror is listed under the charts ("Could not have happened: …"), keeping whichever half was still possible. OK? · recommended: yes (assumed; Tim to confirm)
e. A word ceiling for the new page in the text audit (set to whatever the plain build measures)? · recommended: yes (assumed; Tim to confirm)

## BUILT 2026-10-05
- Shipped: phases 1–4, live at d4d58b2. `js/decisions.js`, `season.fetchDecisionWorld` (+ espn/store/cloud parts), `js/standings-table.js`, `js/summary-table.js`, `js/actual-season-table.js`, `js/view-switch.js`, `decisions.html`, `js/decisions-page.js`, "Decisions" tab on every page.
- Plan was wrong about: one player read returning every week's projection (it is one week per request); plain drops (they are ROSTER transactions with a DROP item, not FREEAGENT/WAIVER); the roster limit (week-end rosters include IR, so size is compared with the real roster, as `extra`). Added after building: a skipped add also cancels the drop beside it. The laptop builds the cloud copy's decision weeks at every sync, not only when the page is opened.
- Verified: suites test-decisions 94, test-decision-data 167, shared-tables-check 208, test-decision-cloud 75, decisions-check 79; Stats/Summary tables byte-identical before/after on demo and league 1241838 at 393 and 1440; live league 1241838 weeks 1–3 (41 moves): every decision of every team mirrors without error, team 7 perfect-hindsight numbers on the page match the engine; screenshots looked at, phone and laptop width.
- Still open: a real accepted trade (record shape assumed, roster-change fallback untested on real data); the Firestore round trip to Tim's iPhone; his private league through the extension; noise constants (judgement); Questions a–e are assumed, not answered; phase 5 (combining) needs a go.

## BUILT 2026-10-06 (after the plan: clarity work Tim asked for)
- Shipped (0f09d2b, 31b874d, 877576a, 8ddf1cf): tables sort and fit; Points/wk tile + column; "Biggest swap" line; every Diff opens the swaps behind it (`weekSwaps(cell)`: Slot / Started / Instead / ±); one decimal everywhere with Diff = the printed difference; Opp proj filled; Season by week sorts with heat; a click on a previewed number scrolls to Season by week with that week outlined; changed players outlined + bold in both halves; dim projection left of each actual; Avg column on the right.
- Verified: decisions-check 381, test-decisions 200 (new checks failed on the code before each change); headless 393 / 1280 / 1440 on league 1241838, screenshots looked at.
- Still open: his iPhone and private league; the Points/wk tile can be 0.1 off printed Total ÷ weeks; a man who only moved slots is not marked; wording is Tim's.

## Automatic decisions — planned and BUILT 2026-12-01

> **Tim asked (2026-12-01):** "the deceisions menu is a little funky because it doesn't think about automatic decisions or whatnot. For example if I don't have a QB after the trade, it assumes I just don't pick one up at all. Additionally if I played sub-optamilly don"
> **Tim answered the rest:** "keep any mistakes that that player made that don't relate to the specific "what if" change. If they do relate, assume the most reasonable, simple action." ("that player" = that manager. No switch.)

### What it did before (measured, engine of 3c500d3)
| World | Mirrors | Leave a starting slot empty | Start a newcomer projected 0 (bye, out) | Either |
|---|---|---|---|---|
| 1241838 (12 weeks), every move undone | 168 | 13 | 56 | 63 (114 team-weeks) |
| 1241838, 9,000 one-for-one what-ifs (weeks 3 and 7, every pair of starters) | 9,000 | 3,408 | 5,337 | 6,716 |
| Demo, every move undone | 221 | 0 | 3 | 3 |
| Demo, 7,290 what-ifs | 7,290 | 2,700 | 1,513 | 3,799 |

Worked example, no QB: team 7 added Jared Goff and dropped Quentin Johnston in week 3. Undone, team 7 has no QB in weeks 4 and 5: 105.58 → 85.10 (Goff's 20.48 and nobody), and starts Drew Lock at 0 in week 3.

### The rule
A slot is TOUCHED when the man who really started in it is not on the mirror roster. Only those slots, and received men, are decided again, on that week's pre-game projections. Everything else, mistakes and real empty slots included, stays exactly as played.
1. **Touched slot** (narrowest slot first): the best-projected man of the bench and the received men who is eligible for it. A man projected 0 (bye, out) or with no projection cannot play, so he is no one.
2. **Nobody for that slot:** the fewest starters shift to let a usable bench man in (a WR in the FLEX slides to WR, a back takes the FLEX); among equally few, the better-projected bench man. Own bench before the wire.
3. **Still nobody:** a pickup, the highest pre-game projection that week among free agents. Nothing for it: the 0-projected man of rule 1 as before, else empty.
4. **A received man left over** takes a league slot the team has nobody in, else the place of the ONE worst-projected starter he is eligible to replace and out-projects, touched or not. (Harder case, decided yes: starting him is the simple use of him. Real holdings on 1241838, the three weeks before each real drop: 234 held weeks, 109 started, only 9 benched while out-projecting a starter, so managers nearly always do it.) When he does not out-project anyone he sits.
5. **Free agent** = on no real roster that week, owned by nobody in the mirror, not dropped after his kickoff that week. So a man freed by the decision (really on a roster) is never the pickup, and neither is the undone add itself.
6. **His stay is one week at a time.** He is kept while the slot still needs him and no free agent is projected higher (a tie keeps him). The moment a real manager owns him he is that manager's, and the next best is picked up. So no real later pickup is ever undone and no knock-on is invented.
7. **Two teams, one man:** a team that already holds its pickup goes first and nobody can take him from it; then worst real record before that week, fewer points, lower id (waiver order). Equal projections: the man already held, then the lower id.
8. **Roster size:** with no open spot the drop is the bench man not in IR with the lowest AVERAGE projection so far (that week's own projection named bye-week stars: 40 of 52 later started, against 18 of 52). He cannot change that week (he was not starting) and comes back when the pickup goes, so it never changes a score; the engine only names him (`mirror.pickups`).
   - **Except (same day, coordinator):** for rules 1 and 2 the bench stays first unless the best free agent is projected at least DOUBLE the man who would come in, and 5 or more above him. Never by an estimate.
9. **Past wire not held:** the slot counts the positional floor (`floor.slotFloor`, third-best free agent today), marked an estimate. No floor either: as rule 3's last line. Never invented.
10. Same in the week in play (a pickup still playing counts his projection) and in every week held. Lineup decisions (Reasonable, Perfect) are untouched: they change no roster.

"As played" against "automatic" stays a possible setting: `mirror(world, decision, { automatic: false })` is the old engine's lineups; nothing on the page passes it.

### Past wire: what the app held, and the one new read
Held before: rosters, moves and the lines of men named in a move. Those are only men somebody later wanted, so a wire made from them would be hindsight. New read: `kona_player_info` sorted by that week's PROJECTED total (stat set `11<season><week>`), top 250, one request per decided week, ONCE (the best 12 unowned men per position are then frozen with the week, and ride to the phone in the same decisions document), and one per five minutes for a week in play. Measured on week 5: 300 rows strictly by projection, every free QB, K and D/ST in it. `filterStatus` is not used: it is TODAY's ownership.

### Ground truth, by hand (written before the code; ESPN's raw feed, no engine)
1. **No QB.** Goff undone, week 4. Free QBs by projection: Kyler Murray 19.21, Marcus Mariota 18.52, Darnold 16.99, Stroud 16.82. Murray scored 11.48, so 105.58 − 20.48 + 11.48 = **96.58**. (Stroud's 23.08 must not be chosen.)
2. **Two teams, one QB** (fixture): both left with no QB, the wire holds Ace 18 and Bo 15. The 0-1 team gets Ace, the 1-0 team Bo. Next week Ace is projected 14 and Bo 20: each keeps their own unless better is free, so Ace's team stays with Ace (Bo is held) and Bo's keeps Bo.
3. **Mistake kept, mistake related** (fixture): a team really benched a WR projected 14 for one projected 9, and the decision takes its RB. The WR mistake stays to the decimal; the RB slot takes the RB projected 8 over the one projected 7, though the 7 scored 30.

### Three strongest objections, answered
- **"A pickup taken back when somebody really adds him understates the team."** Yes: he would have kept a breakout. The other way round the mirror must undo real pickups, and each undone pickup undoes more. Measured below (rule 6's cost), and it only ever affects an otherwise empty slot.
- **"The best-projected free agent flatters" (the Rejected Trade line).** There it would raise every freed bench spot; here it only fills a slot that would otherwise be 0. Men who were free all week and nobody took are by definition the ones no rival claimed. Third-best is kept for where the wire is not known.
- **"ESPN's stored projection is the last one, minutes before kickoff, not Tuesday's."** True of every projection on this page, and the lineup decisions use it already. It never contains the score.

### BUILT 2026-12-01 (measured on 1241838, 12 weeks, and the demo; old engine against new)
- **No hole, no change:** 105 of 105 moves undone, 2,284 of 2,284 live what-ifs, 218 + 3,491 in the demo: byte-identical. Lineup decisions 22 + 22 identical. `automatic: false` identical everywhere. Untouched team-weeks exact and every total adds up.
- **Holes:** 63 of 168 undone moves changed (112 team-weeks, +1,231.16 points in all, flips 106 → 94), 111 pickups, 0 estimates, no slot left empty. What-ifs: 6,681 of 9,000 changed, none left empty. Demo: 3 and 3,799. One undone move and 140 what-if team-weeks still start a 0-projected received man: each in a slot the team REALLY left empty (as before).
- **Received men:** the engine already did rule 4, so "related mistakes" change 0 mirrors beyond the holes.
- **Rule 6's cost:** of the 34 pickups followed by another at the position, 5 ended because a real manager added the man, 29 because a better one was free. Two teams never needed the same position in one week; the pickup was always the top free man (rank 1 of the 12 held).
- **Drops:** 52 of 111 need one; 18 of those men start later in the mirror, which is why the drop is only named.
- **Reads:** 12 more requests on a cold 1241838 load (48 against 36), 0 on the second; about 7 KB more stored per week; the phone asks ESPN nothing.
- **Hand case 1 matches** (96.58). Tests: 19 new assertions in `test-decisions.mjs` fail on the old engine; the unrelated-mistake, no-hindsight, tie, waiver-order and late-drop ones were each also seen failing with their rule broken.
- **On the page:** a small `picked up` (or `estimate`) after the man's name in the Diff's swap list.
- **Weeks stored before this build:** a laptop visit reads their wire afterwards (tested: nothing else stored changes); until then the slot is an estimate.

### LIGHTER READS AND "BENCH UNLESS DOUBLE", same day (supersedes the Reads lines above)
- **When:** never with the first result. The page draws, then asks (one week at a time) for the weeks whose free agents can change a listed decision: `mirror().asks` = a hole, or an incoming man projected 10 or less (no free agent was projected over 19.21). A refused or empty decided week waits 6 hours; the week in play is read at most every 30 minutes. The Trade page and the histories read none. The sync reads a missing decided week's once.
- **Size, 12 weeks of 1241838, compressed / parsed:** 11.87 / 71.7 MB before; 6.13 / 22.8 MB through the extension; 1.01 / 4.93 MB direct (two light views the extension's `ALLOWED_VIEWS` does not pass; adding them there would give it the small size too). The frozen 12 a position are identical in all 12 weeks for all three.
- **250 men hold fewer than 12** for RB in weeks 1-4 and 12 (8-10), QB in weeks 10-11 (11, 8) and D/ST every week (5-11). The same before the trim.
- **Bench rule, why:** undone moves, 269 filled touched slots: best free agent more than 5 better in 6 (2.2%). What-ifs, 72,003: 2,545 (3.5%).
- **Bench rule, what changed:** 5 undone moves, 5 slots, +29.9 points, nothing else. Hand case: week 5, Cowboys D/ST 7.45 (scored -2) over Ravens D/ST 2.43 (scored 5). A fixture has a backup at 2 who scored 60: 18 is picked up.

## Sources
- Measured reads, 2026-10-05: `lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/2026/segments/0/leagues/1241838?view=mTransactions2&scoringPeriodId=1..4` and `?view=kona_playercard` with `X-Fantasy-Filter: {"players":{"filterIds":{"value":[…]}}}`.
