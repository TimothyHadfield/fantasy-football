# Autopilot: obvious decisions made for you (2026-11-30)

## Tim's words
"in fantasy: could you make it so that you can turn on a setting that automatically makes obvious decisions on the cite for you? If a massive player on the waivers pops up and you have a free spot open, automatically pick him up. Automatically make you lineups so that they're optimal for highest proj (and check right before each game starts)."

Later the same day: "also for the fantasy decision thing: If a player is out for the season, no-doubt, automatically drop them. Think of other obvious decisions that might be able to be automated."

Taking it as: one "Autopilot" switch on Notifications over four decisions, each with its own switch (lineup, pickups, drops, IR moves), run by the Chrome extension so it works with every site tab closed. Everything off until he turns it on, in the site AND in the extension's own popup.

Write permission: "Yes, lineup only" (2026-10-11); the first message = adding a free agent into an open roster spot; the second = dropping a player of his own who is out for the season with no doubt. IR moves are lineup moves (a slot change on his own team) with their own switch. Nothing else: no trades, no waiver claims or bids, nobody else's team. The add request still refuses any drop item; a drop is its own request with its own guard.

## A run
Order: **IR move, drop, pickup, lineup.** Each only if its two switches are on; one request each; the roster is read again after every write; nothing is retried. A run happens:
- **10 minutes and again 2 minutes before every kickoff time this week at which a player on his roster (not IR) plays** (`chrome.alarms`);
- every 30 minutes (which also re-makes the kickoff alarms);
- on every page load of the site, and at once when a Notifications switch is moved.

Works with the site closed, but only while Chrome is running on the laptop and he is signed in to ESPN. One league at a time: the last league opened with something switched on. A page of another league that asks for nothing changes nothing.

No page can name a player to add, drop or move. The site says only which league, which team and which decisions; the worker chooses from reads it makes itself.

## Decision 1: Lineups
The rule is the existing one (js/auto-lineup.js, 2026-10-31), not a second one: the legal lineup with the highest ESPN projection this week; a locked player and IR are never moved; a tie moves nobody; after a hand edit the week is left alone; one whole-lineup request through extension/lineup-guard.js. What is new is WHEN (above).

One solver, loadable from both places: the solver and every lineup function moved to `extension/lineup-core.js`, a plain script (no import/export) that hangs `FFLineupCore` on `globalThis`. The worker loads it with `importScripts`; `js/forecast.js`, `js/espn.js` and `js/auto-lineup.js` import that same file and re-export from it. GitHub Pages already serves `extension/`.

Kickoff times come from ESPN's `proTeamSchedules_wl` (the read host, a view the extension already allows). No new host.

## Decision 2: Pickups
**The "massive" rule, in one sentence:** a free agent is picked up when their Value is higher than the Value of at least one player in your best starting lineup this week who plays a slot that free agent could fill; when several qualify, the one with the highest Value.

- Value is the site's one number (`playerValue`, moved to `extension/value-core.js` and re-exported by js/value.js): same frozen lines (the copy the site already mirrors into the extension), same rule for a 0 and a bye.
- "Best starting lineup this week" is the lineup solver's answer over his non-IR players (locks ignored: this asks who his starters are, not what can move).
- A starter whose Value is unknown is not compared. No lines stored yet = no pickup.

Gates, all inside the extension, each one a refusal reason:
1. Both switches on: Notifications "Auto-pick up free agents" (the site asks) AND the popup's "Let the site add free agents" (the extension allows). `off`
2. Signed in to ESPN (his own SWID cookie). `signed-out`
3. A league read the extension made itself, just now. `read-failed`, `stale` (wrong season or week)
4. His own team, by member id against the league's owners (the lineup guard's check). `not-your-team`
5. A free spot: fewer players off IR than the league's roster size (the sum of the slot counts, IR left out). An empty IR slot is not a free spot. `no-spot`
6. Under the league's acquisition limit, season and matchup (`acquisitionLimit`, `matchupAcquisitionLimit`; -1 and 0 = no limit, measured on the public league). `limit`
7. The team is not transaction-locked. `locked-team`
8. The player is a FREE AGENT in a read of that one player made just now: status exactly `FREEAGENT`, on no team, game not started. `not-free-agent`, `locked`
9. The request is exactly one ADD: anything with a DROP, a second item, a bid, another type or an unknown field is refused before any read. `has-drop`, `too-many`, `not-add`, `bad-request`
10. One POST, never retried. One pickup per run; a player ESPN refused is not tried again that week.

A player ON WAIVERS is never claimed. The panel says "NAME is on waivers" with "Until (time) · claim on ESPN"; once they clear to free agent the normal rule applies.

The Value scan (one roster read and one free-agent read per week left) happens only while a spot is open and the limit is not reached, and at most every 30 minutes.

## Decision 3: Drops ("out for the season, no-doubt")
**The rule, in one sentence:** a player of his own is dropped only when ESPN lists them on injured reserve, projects exactly 0 for them in every week the league still plays, and itself flags the injury as out for the season, on two readings at least 24 hours apart, in a league that keeps no keepers.

Every one of these, from reads the extension makes itself (`extension/drop-guard.js`):
1. ESPN's injury status is exactly `INJURY_RESERVE` (the value the site's roster reads already carry). `not-out`
2. ESPN's projection is an explicit 0 in EVERY week from the current one to `finalScoringPeriod`, playoffs included: one roster read per week. A missing line is not a 0. `has-projection`
3. The site's own return-week rule (`returnWeek`, moved to `extension/injury-core.js`, the function behind "back wk N / ~ estimate") answers "the season", which it does only when ESPN's player card says `outForSeason: true`. Any return week, any return date, or no word at all = not dropped. `may-return`
4. Two readings: the first one on which 1 to 3 all hold only stores the time; the drop goes on a later reading at least 24 hours after, on which all three hold again (the write re-reads everything itself). A reading in between that takes any of it back starts the day over. `too-soon`
5. Not a keeper league: `draftSettings.keeperCount` and `keeperCountFuture` both exactly 0; anything else, or unreadable, counts as a keeper league. There the player is never dropped; the panel says "NAME looks out for the season" instead. `keeper-league`
6. His own team (member id), ESPN's `droppable` true, the player and the team not locked, and both switches on. `not-your-team`, `undroppable`, `locked`, `locked-team`, `off`

At most one player looked into per run, each at most once a day; at most one drop a day; the request is one DROP item and nothing else; a player ESPN refused to drop is never sent again. A freed spot may be used by the pickup rule in its own later request.

Ground truth (public league 1241838, team 4, read 2026-11-30): its two players on IR are both correctly NOT droppable. TreVeyon Henderson: projected 0 in every week 12 to 17, but ESPN's card says back 21 December and `outForSeason: false` (fact 3 stops it; projections alone would have dropped a player who returns). Jeremiyah Love: projected again from week 15 (fact 2). And the league keeps 2 keepers (fact 5).

Request: same address as below, `type: "ROSTER"`, `items: [{ "playerId": N, "type": "DROP", "fromTeamId": T }]`. Sources and what nobody could confirm are in the header of `extension/drop-guard.js`. NOT confirmed: no source shows a football owner's drop-only request executing; ESPN's answers for an undroppable or locked player.

## Decision 4: IR moves (the manager's answer to "other obvious decisions")
**The rule, in one sentence:** when an IR slot is empty, a player of his whom ESPN marks injured (`injured: true`, status Out or injured reserve) is moved into it; and a player sitting in an IR slot whom ESPN marks healthy (`injured: false`, status Active) is moved to the bench when a roster spot is open.

- Out of IR is looked at first (ESPN blocks other roster moves while a healthy player sits there). No open spot = nothing is sent; the panel says "NAME is healthy but on IR: make room on ESPN".
- Into IR: injured reserve before Out, a bench player before a starter, never a locked one. This frees a roster spot the pickup rule may use later.
- At most one move per run; the body is the lineup guard's own (one LINEUP item, slot 20 or a starting slot to 21, or 21 to 20); a move ESPN refused is not tried again that week. The lineup rule itself still never touches IR.
- Sources (header of `extension/ir-guard.js`): a live football capture of 20 to 21 and 21 to 20 executing, and 409 `TRAN_ROSTER_INELIGIBLE_IR_NOT_INJURED` for a healthy player. NOT confirmed: a second live capture; how ESPN marks PUP/NFI; Questionable and Doubtful players are left where they are.

## Considered, not obvious enough (not built)
- Waiver claims: they spend waiver priority or budget.
- Swapping a kicker or defence for a better one this week: needs a drop that is a judgement call.
- Accepting or declining trades.
- Dropping anyone who is merely hurt or bad.
- Suggestion, not built: when a roster spot is open and nobody on the roster can play a starting slot this week (the "Add a K before week N" line), add the best-projected free agent at that position. It is an add into an open spot, but which player is a judgement call.

## ESPN's add request
`POST https://lm-api-writes.fantasy.espn.com/apis/v3/games/ffl/seasons/{season}/segments/0/leagues/{leagueId}/transactions/`

```json
{ "isLeagueManager": false, "teamId": 7, "type": "FREEAGENT", "memberId": "{SWID}",
  "scoringPeriodId": 13, "executionType": "EXECUTE",
  "items": [{ "playerId": 4429023, "type": "ADD", "toTeamId": 7 }] }
```

Sources (GitHub, read 2026-11-30):
- [A] jwulff/fantasy-sports `docs/research/06-espn-add-drop-surface.md` and its capture `p1-freeagent-add-no-drop.json`: MEASURED on a real football league, 2026-10-15. This body without `memberId` passed ESPN's shape check and reached the player check (409 `TRAN_PLAYER_NOT_FREEAGENT`, the player was on waivers). Also measured: `toTeamId` is required; a FREEAGENT request takes one ADD only; a full roster is 409 `TRAN_ROSTER_LIMIT_EXCEEDED_ONE`; any `bidAmount` with FAAB off is 409; roster size = slot counts minus IR.
- [B] moneypro/fantasy_basketball_tools `.agents/skills/espn-add-drop/references/api.md`: basketball, executed for real 2026-10-21 (200 EXECUTED), same envelope, add with a drop.
- [C] AbdulsaboorS/fantasybasketballbot `espn_transactions.py`: basketball, "Confirmed body format from browser capture (Feb 2026)", same envelope, item `{playerId, type: "ADD", toTeamId}`.
- [D] tedfoley/fantasy-football `ff.py`: football, same envelope with `memberId` and `bidAmount: 0`.
- [E] gagandaroach/fantasy-yolo `write/payloads.py`: "mirrored from ESPN's own client": same envelope with `memberId`, same ADD item; "any unknown or null key is a 400".

All five agree on: host and path, `type: FREEAGENT`, `executionType: EXECUTE`, `isLeagueManager: false`, `teamId`, the current `scoringPeriodId`, one ADD item of `playerId` + `toTeamId`.

NOT confirmed:
- **No source shows a football free-agent add with no drop actually executing** (A reached the player check, B and C executed in basketball with a drop). The first real pickup is the first proof.
- `memberId`: D and E send it, A, B and C do not. Sent here, as in the lineup request (four sources), since A shows ESPN accepts the envelope without it and D/E with it.
- `bidAmount` is left out (A: refused when the league has no budget; unknown what a budget league wants for a free agent, the public league uses a budget and its free agents cost nothing on ESPN's own page).
- A browser extension's Origin on the write host, and rate limits: as for lineups, never tried.
- That ESPN's acquisition-limit fields mean what they are read as here beyond the public league's values.

## Where a server could do it instead (parked: Tim's call)
- (b) GitHub Actions on a timer with his ESPN cookies as repo secrets. Cost: $0, but the cookies must be pasted in by hand and again whenever ESPN expires them. Risk: his ESPN login would sit in a public repo's secrets, and scheduled runs drift 5 to 30 minutes, so "right before kickoff" is not kept. Not built.
- (c) Firebase scheduled functions: needs the paid Blaze plan. Not built.
- Built: (a) extension alarms.

## What he sees
Notifications: the "Autopilot" switch, and (on the laptop with the extension) "Auto-set best lineup", "Auto-pick up free agents", "Auto-drop season-ending injuries", "Auto IR moves". A decision whose switch is off in the extension's popup is greyed out with a few words why. Autopilot comes on with the first decision turned on; turned off, it pauses all of them. Under "This week": "Lineup set for week N", "Picked up NAME (POS)" with their Value and the time, "NAME is on waivers" (until when, claim on ESPN), "Dropped NAME" with the three facts, "NAME looks out for the season" (keeper league), "Moved NAME to IR / off IR to the bench", "NAME is healthy but on IR", and "Could not ..." with the reason; each with an Open ESPN link. The last 20 of each are kept.

The popup: four switches, all off: "Let the site set my lineup", "Let the site add free agents", "Let the site drop players out for the season", "Let the site make IR moves".

## Files
- `extension/lineup-core.js` (the solver + lineup rule), `value-core.js` (Value), `injury-core.js` (the return-week rule), `pickup-guard.js`, `drop-guard.js`, `ir-guard.js` (each request and every refusal), `autopilot.js` (alarm times, ESPN parsing, the massive rule, the panel's lines), `background.js` (alarms, the run, the three AUTOPILOT messages), popup switches, manifest 0.6.0 + `alarms`.
- Site: `js/bridge.js` (three calls), `js/autopilot.js` (what the switches ask for), `js/connection.js` (hands the run to the worker when the extension is 0.6.0+, else the old page run), Notifications panel.

## Tests (each seen failing first; rules broken one at a time are each caught)
- `tests/test-pickup-guard.mjs`, `test-drop-guard.mjs`, `test-ir-guard.mjs`: every refusal, and the exact body.
- `tests/test-autopilot.mjs`: alarm times, ESPN parsing against the site's own parsers, the massive rule on the sample league with the site's own Values, the shared solver and return-week rule being the ones the site uses.
- `tests/test-autopilot-worker.mjs`: the worker with stubbed `chrome` and `fetch` on a real read of the public league: alarms made and re-made from storage, both switches needed for each decision, the two readings a day apart, the order of the four writes, one POST each and no retry.
- `tests/notify-check.mjs`: the panel with a made-up extension: what the page sends, the switches, the lines.
- No test sends anything to ESPN's write host. No ESPN write can be tried for real.

## Example
Sample league, team "Tim" (id 9), weeks 14 to 16 (tests/test-autopilot.mjs prints it): free agent Quinton Hargett (WR) has Value 1.5, higher than Kian Pemberton, who starts in the flex with Value 0.0, so Hargett is picked up. The Chiefs D/ST (Value 0.7) is not: the team's own D/ST has Value 2.0, and that is the only slot a defence could fill.
