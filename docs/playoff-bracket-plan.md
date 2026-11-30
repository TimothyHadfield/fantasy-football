# Playoff bracket, picks and one team's guide (2026-11-29)

## Tim's words
"in the playoffs section, show the expected playoff bracket based on current predictions and allow the user to select specific teams on if they move on or not. Also allow the user to select a specific team and have it tell that user what position in the bracket gives them the best overall chance, and which matchups they should be rooting for in the final 2 weeks of the regular season, so that their position in the bracket is easiest."

Taken as: a **Bracket** box (drawn as a bracket, tap a team to move them on) and a **Team guide** box (pick a team: best seed, who to root for), both at the top of the Playoffs page.

## Ground truth (read, never hard-coded)
- The league's own settings, `settings.scheduleSettings` → `espn.parsePlayoffs` → `data.playoffs`: how many teams make it (`playoffTeams`), the regular season's length, weeks per round, `reseed`, `seedingRule`, `divisions`.
- Public league 1241838, read 2026-11-29: 10 teams, 14 regular weeks, 6 playoff teams, 1 week a round (weeks 15–17), `playoffReseed: false`, seeding rule `H2H_RECORD`, 2 divisions. Tim's league (from his pasted settings, not read here): 10 teams, 14 weeks, 6 teams, weeks 15–17, reseeding off, seeding tie-break total points for.
- What the site's simulation already does (`forecast.simulateSeason`), and so what the bracket does: seeds = the simulated final table (wins, a tie as half, then points for); a FIXED bracket (1v8, 4v5, 2v7, 3v6, padded seeds are byes, so 6 teams = seeds 1 and 2 skip round one); no reseeding; a tied playoff game goes to the higher seed; consolation games are not played.
- Not modelled, as on Schedule: divisions and a head-to-head seeding tie-break. The box says so when the league has `reseed: true`.

## The new figures (all counted from the same simulated seasons as Playoffs % / Bye % / Title %)
One run: `simulateSeason`, the Playoffs page's inputs, 10,000 seasons, Schedule's seed. It now also keeps, per season, every team's table place, the champion and who won each regular-season game (`record: true`). No second simulator.

**Bracket**
- **Seed slots:** the N teams with the highest Playoffs % (so the bracket never draws a team the Teams table rates below one it leaves out), numbered 1…N in order of their average simulated final table place. Every team appears once.
- **Gets here:** how often the team reached that round. Round one = Playoffs %; the last = Title %.
- **Wins:** the chance the team shown beats the other team shown that week (`forecast.winProbability`, that week's two projected totals, the league's spread: the same game the simulation plays).
- **Later slots:** the picked team, or with no pick the side more likely to win the game shown.
- **A pick** ("they move on"): in every simulated season that team wins its game in that round and the other team shown loses theirs (a team marked out that has a bye that round loses its next game). The regular season and the seeds do not change. No picks = the page's own run, number for number.
- **After the regular season:** the seeds are certain, so it is the real bracket; a playoff game already final is locked as a pick.

**Team guide**
- **Best position:** for each seed 1…N and "miss": how many of the 10,000 seasons the team ended there, and its title chance in just those seasons. Best = the highest title chance among seeds with at least 30 seasons (first written as 100; lowered on seeing the sample league mark an 11% seed best beside bye seeds at 24–29% from 34 and 95 seasons). "—" when it never happened.
- **Who to root for:** for each regular-season game left, the team's Title / Playoffs / Bye chance in the seasons one side won minus the seasons the other side won. Whole per cent ends, subtracted. A difference under 2.5 times its sampling error (the gap luck alone makes between two such halves, worked out from the share of all the seasons together: the usual two-share test), or 0 when printed, or with one result seen in fewer than 30 seasons, is "doesn't matter". (First written with each half's own spread; changed 2026-11-30 after league 1241838 showed "+36%" on a game in progress that one side won in nearly every season: a 0% half has no spread of its own.) Their own games are listed first as "Win v X". More than 10 games that don't matter (early in a season) are counted in one line instead of listed.

## How others do it
- ESPN's bracket view: fixed bracket by seed, byes for the top seeds, one column per round. Same shape here.
- ESPN's NFL Playoff Machine: tap a winner for each game and the seeds follow. Here taps are on bracket games, and chances follow.
- Playoff-odds sites (NYT playoff simulator, PlayoffStatus "what if" tables): a team's chance with a game won versus lost, from simulated seasons. Same method as "who to root for".
- FiveThirtyEight-style forecasts: chance to reach each round per team. Same as "Gets here".
- None of them give title chance by seed for one fantasy team; that table is new.

## Not built
- Forcing a team into or out of the playoff field itself (it needs filtering seasons, a second method beside picks).
- Reseeding brackets, divisions, head-to-head seeding tie-breaks, consolation games.
- More than 10,000 seasons for the guide (it would stop matching Playoffs % on the same page).
- Saving picks between visits.

## Follow-up 2026-11-30: Proj in the bracket
Tim: "in the playoff bracket, show what each team is proj each week so you know what you're up against depending on what happens."
- Every team row of every round gets a **Proj** cell before "Gets here": that team's projected points in that round's week. A bye row's cell is empty; a week with no projection shows "—"; the champion slot has none.
- ONE number: `weekFigures(teams, proj, weeks)` in `js/playoffs-page.js` makes the figure (best-lineup projection, one decimal, the league scale for that week). The Teams table's week columns and the bracket both draw from it (`ctx.proj`), so the bracket cell is the Teams table's cell: same text, colour step and end-of-scale mark. The Teams table's markup is byte-identical to before.
- A pick changes who is drawn in the next round, so the next round shows the moved-on team's own figure for that week.
- "Wins" beside it is the chance from the two Proj figures shown and the league's spread (checked in the page suite). Exception: a week ESPN has not projected for every team is played with a stand-in average (`roundBasis: 'modelled'`), while Proj shows what the Teams table shows for that week.
- Layout: five columns a row (seed, name, Proj, Gets here, Wins). 393 px: one line, no sideways scroll, a 19-letter name whole. 761–1319 px: the rounds go two to a row (four across squeezed names to 30–70 px). 1320 px and up: four across, the champion's column narrower.
