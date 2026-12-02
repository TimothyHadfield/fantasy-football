# Redesign shell notes (slice 0, for page builders)

Short contract for slices 1-7. Everything here is in `css/app.css` (frozen for you), `js/sections.js` (frozen) and the header block of every page (frozen). Need a change in one of them: write the exact diff in your report.

## Tokens (use these, never a new number)
- Type: `--fs-1` 11 · `--fs-2` 12 · `--fs-3` 13 · `--fs-4` 15 · `--fs-5` 18 · `--fs-6` 22. Exceptions: `--fs-input` 16 (touch fields, stops iOS zoom), `--fs-mark` 10 (marks inside fixed-width cells).
- Space: `--sp-1` 4 · `--sp-2` 8 · `--sp-3` 12 · `--sp-4` 16 · `--sp-5` 24. Hairlines 1-3 px stay literal. Negative: `calc(-1 * var(--sp-3))`.
- Table cells: `--cell-y` 5, `--cell-x` 9 (7 on the phone). Panel padding: `--pad-panel` (16, 13 on the phone).
- Table rules (`th`/`td` selectors) in app.css were left on their literal sizes on purpose: column widths on the phone are counted in them.

## Breakpoints
- **760 px and under** = phone: tabs at the foot, second row full width.
- **1100 px and up** = `.grid-2` / `.grid-3` go side by side.
- Touch sizing keys off `@media (hover: none)`, never width (44 px floor; 40 px inside `.controls` and on chips).

## Bottom bar
- `--tabbar-h`: the phone tab bar's full height (56 px + the safe area). 0 on a laptop, in the ESPN embed and on the main menu.
- Anything you pin to the foot of the window: `bottom: var(--tabbar-h)`. The body already pads by it. Existing sheets (`.tipcard.sheet`, `.tipsheet`, `.dr-pop.sheet`, `.wkx-float.sheet`, `.wi-sheet`, `.espn-outcome`) are handled in app.css.
- z-index: bar is 40. Sticky table heads stay under 40; pop-ups, sheets, cards 50 and up.

## Page shape
title + badge -> `.page-bar` -> `.sec-chips` -> panels -> `.page-foot`

```html
<div class="page-bar">
  <div class="ctl"><label class="ctl-label" for="xTeam">Team</label><select id="xTeam"></select></div>
</div>
```

```html
<div class="page-foot">
  <div class="segmented" id="sourceToggle">...the same buttons and ids...</div>
  <div class="panel-note" id="sourceStatus"></div>
</div>
```

```html
<div class="controls">
  <div class="ctl"><span class="ctl-label">Show</span><div class="segmented">...buttons...</div></div>
</div>
```
`.controls`: wraps; buttons 32 px (mouse) / 40 px (finger); on the phone two or three groups a row and a segmented control's buttons split its width.

```html
<div class="grid-2">
  <section class="panel">...</section><section class="panel">...</section>
</div>
```
(`.grid-3` the same with three. The older auto-fit `.panel-row` still exists.)

```html
<div class="tiles">
  <div class="stat"><div class="k">Avg</div><div class="v">112.4</div><small>rank 3</small></div>
</div>
```

```html
<p class="key-line"><span>Green adds wins</span><span>red costs them</span></p>
<details class="explain"><summary>How this works</summary><p class="panel-note">...</p></details>
```
`.key-line` is one line of small type; anything longer goes in `details.explain`. (analysis.html has its own page-local `.key-line`, which wins there.)

```html
<table><tr><th class="txt">Team</th><th class="num">Pts</th></tr>
<tr><td class="txt">Autumn</td><td class="num">112.4</td></tr></table>
```
Numbers are right-aligned by default; `.txt` for left, `.num` to say it.

```html
<p class="empty-line">No weeks left to play.</p>
```
Quiet empty state: one dim line, no box (`.empty` is the old boxed one).

## Section chips (`js/sections.js`)
1. Load it in the page head: `<script type="module" src="js/sections.js"></script>`.
2. Put the chip row under the title: `<div class="sec-chips" aria-label="Stats sections"></div>` (empty; the script fills it).
3. Give every panel a group: `<section class="panel" data-section="Weeks">`. Untagged things (title, Data source) always show.
- Chips appear in the order the groups first appear in the page, plus "All" last. Default: the first group; the choice is remembered per page (`localStorage` `ff.sections.<page>`).
- Hidden panels get `data-sec-off` (not `hidden`, which pages use themselves). A wrapper whose every child is off is hidden too.
- When a chip shows panels: `resize` on `window` and `sections:shown` (bubbles) on each panel, next frame. `js/charts.js` graphs redraw by themselves (ResizeObserver). A hand-drawn graph that reads its width once must redraw on `sections:shown` or `resize`.
- The embed (`html.espn-embed`) gets no chips and nothing hidden.
- Proven on Stats: Standings / Weeks / Outlook / Projections.

## `reveal()`
```js
import { reveal } from './sections.js';
reveal(el);            // or reveal('panelId'); true when it switched section
el.scrollIntoView();   // only after
```
Call it before any scroll to, focus on or open of something that may be in a hidden section (deep links like Trade `?with&get&send`, "jump to" links). `location.hash` deep links are handled for you. `currentSection()` returns the group showing ("All" for everything).

## Nav (hand-written, `tests/nav-check.mjs` pins it)
Five tabs: Home `index.html`, Team `analysis.html`, Trade `trade.html`, Players `waivers.html`, League `stats.html`. The group tab carries `class="here"`; the page in `nav.subnav` carries `class="active" aria-current="page"`. Home and Trade have no second row (their tab is `here active`).

## Connection strip
`#connBar` is one line (`#connToggle`: dot, league, state). Everything it held is in `#connMore`, opened by a tap, with the same ids (`connLeague`, `connSync`, `connTeam`, sign-in...). It reads the page's `#modeBadge`: keep that id and its `live` / `demo` class.

## Don't
- Don't edit the header block, app.css, sections.js or charts.js; report the diff instead.
- Don't rename or drop an id, `data-` attribute or class; don't use `data-sec-off` yourself.
- Don't add a font size or gap that isn't a token; don't pin anything at `bottom: 0` on the phone.
- Don't put a panel in two groups, or wrap panels from different groups in one `.grid-2` (half of it would empty out).
- Don't scroll to an element without `reveal()` first.
