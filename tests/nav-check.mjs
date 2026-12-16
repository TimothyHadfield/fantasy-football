// The site nav is hand-copied into every page. This is what notices when one
// copy drifts: a page added to a group but not to the others, two links
// swapped, a label renamed in one place.
//
// THE SHELL (2026-12-01, docs/redesign-plan.md, docs/redesign-shell-notes.md).
// The nav is FIVE TABS and, for a group of more than one page, a SECOND ROW:
//
//   <header class="site">
//     <div class="wrap wide">
//       <a class="brand" href="leagues.html">Fantasy Football</a>
//       <nav> Home | Team | Trade | Players | League </nav>
//     </div>
//     <nav class="subnav" aria-label="League pages">
//       <div class="wrap wide"> Stats | Schedule | Playoffs | Summary | Review </div>
//     </nav>
//   </header>
//
// The map below is the one statement of it; a page is checked against the map,
// not against another page, so all fourteen cannot drift together.
//
// HARD checks (fail the suite):
//   - every section page has exactly one tabs nav, a plain <nav> in the header's
//     first .wrap beside the brand, with the five tabs in order;
//   - the tab of the group the page is in carries class="here", and no other;
//   - a group of more than one page has the second row, with that group's
//     pages in order, and the page's OWN link there is the one link marked
//     class="active" aria-current="page";
//   - a group of one (Home, Trade) has no second row: the tab is the page;
//   - a page outside the groups (notifications.html, debug.html) marks nothing;
//   - every page in the map exists and carries the nav;
//   - the first `header.site nav a.active` is the page's own link (other suites
//     read the nav that way).
//   - the phone's tab bar is in css/app.css: the tabs nav pinned to the foot of
//     the window, its height in --tabbar-h, every bottom sheet lifted by it, 0
//     in the ESPN embed; and every page's viewport line says viewport-fit=cover.
//
// THE MAIN MENU (leagues.html, 2026-10-10) is the one page with no site nav: it
// is outside the sections. That is checked rather than noted — exactly that
// page has none, so a section page that loses its nav fails here — and so is
// the way into it: on every other page the brand is a link to the menu, sitting
// in the header OUTSIDE the nav; on the menu it is plain text.
//
// THE CONNECTION STRIP (js/connection.js) is checked at the foot of this file:
// the one line, what opens under it, and the line a page reading a public
// league directly gets (a child process, `--scenario=direct`: the module can
// be booted once a process).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { REPO } from './repo.mjs';

const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

// ---- a page reading a public league directly: the strip's line (child) --------
//
// The league id is saved, the page has gone live from it on its own, and the
// bar has nothing to connect through (no bridge, no account). It used to say
// "Not connected" over a page marked LIVE.
if (process.argv.includes('--scenario=direct')) {
  const { bootDom, waitFor } = await import('./cap-harness.mjs');
  const { moduleUrl } = await import('./repo.mjs');
  const { document } = bootDom({
    html: '<!DOCTYPE html><html><body><div id="connBar"></div><h1>Page <span id="modeBadge" class="badge demo">Demo</span></h1></body></html>',
    store: { 'ff.config': { leagueId: '77', season: 2026 } },
    bridge: false,
  });
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  await import(moduleUrl('js/connection.js'));
  await waitFor(() => document.getElementById('connBar').children.length > 0, 10000);
  await new Promise((r) => setTimeout(r, 700));   // the bridge's 400ms to answer
  const read = () => ({
    league: text(document.querySelector('#connBar .conn-league')),
    state: text(document.querySelector('#connBar .conn-state')),
    cls: document.getElementById('connBar').getAttribute('class'),
    more: text(document.getElementById('connMore')),
    field: document.getElementById('connLeague') ? document.getElementById('connLeague').getAttribute('value') : null,
  });
  const demo = read();
  // The page's own read has worked: its badge says so.
  const badge = document.getElementById('modeBadge');
  badge.setAttribute('class', 'badge live');
  badge.textContent = 'Live';
  await new Promise((r) => setTimeout(r, 300));
  const live = read();
  console.log(JSON.stringify({ demo, live }));
  process.exit(0);
}

let pass = 0, fail = 0;
const warnings = [];
const ok = (cond, msg, extra = '') => {
  if (cond) pass++;
  else { fail++; console.log(`FAIL ${msg}${extra ? ' — ' + extra : ''}`); }
};
const warn = (msg) => warnings.push(msg);

// ---- the map -----------------------------------------------------------------
const TABS = [
  ['Home', 'index.html'],
  ['Team', 'analysis.html'],
  ['Trade', 'trade.html'],
  ['Players', 'waivers.html'],
  ['League', 'stats.html'],
];
/** Each tab's pages, in the second row's order. A group of one has no second row. */
const GROUPS = {
  Home: [['Home', 'index.html']],
  Team: [['Analysis', 'analysis.html'], ['Decisions', 'decisions.html'], ['Draft', 'draft.html']],
  Trade: [['Trade', 'trade.html']],
  Players: [['All players', 'waivers.html'], ['Player lab', 'player.html']],
  // Review (2026-12-15): the season review, Tim's go after "the regular season ended".
  League: [['Stats', 'stats.html'], ['Schedule', 'schedule.html'], ['Playoffs', 'playoffs.html'], ['Summary', 'summary.html'], ['Review', 'season-review.html']],
};
/** Pages that carry the nav and are in no group: nothing in it is marked. */
const OUTSIDE = ['debug.html', 'notifications.html'];
const MENU = 'leagues.html';
const BRAND = 'Fantasy Football';

const groupOf = (page) => Object.keys(GROUPS).find((g) => GROUPS[g].some(([, href]) => href === page)) || null;
const grouped = Object.values(GROUPS).flat().map(([, href]) => href);

const pages = fs.readdirSync(REPO).filter((f) => f.endsWith('.html')).sort();
ok(pages.length > 0, 'there are pages to check');

// ---- the map itself is sound --------------------------------------------------
ok(TABS.length === 5, 'five tabs');
ok(new Set(grouped).size === grouped.length, 'no page is in two groups', grouped.join(', '));
for (const [label, href] of TABS) {
  ok(Boolean(GROUPS[label]), `the ${label} tab has a group`);
  ok(GROUPS[label] && GROUPS[label][0][1] === href, `the ${label} tab opens its group's first page`, href);
}
for (const [label, href] of Object.values(GROUPS).flat()) {
  ok(label.length > 0 && label.split(/\s+/).length <= 3, `"${label}" is one to three words`);
  ok(/^[\w-]+\.html$/.test(href), `the link "${label}" is a plain relative page`, href);
  ok(fs.existsSync(path.join(REPO, href)), `${href} (in the nav) exists`);
}
for (const page of pages) {
  ok(page === MENU || OUTSIDE.includes(page) || Boolean(groupOf(page)), `${page} has a place: a group, outside them, or the main menu`);
}
for (const page of [...grouped, ...OUTSIDE, MENU]) ok(pages.includes(page), `${page} (in the map) is a page`);

// ---- every page against the map ----------------------------------------------
const linkOf = (a) => ({
  href: a.getAttribute('href'),
  label: text(a),
  classes: (a.getAttribute('class') || '').split(/\s+/).filter(Boolean),
  current: a.getAttribute('aria-current'),
  title: a.hasAttribute('title'),
});
const sig = (links) => links.map((l) => `${l.label} -> ${l.href}`).join(' | ');
const want = (rows) => rows.map(([label, href]) => `${label} -> ${href}`).join(' | ');

let withNav = 0;
const without = [];
for (const page of pages) {
  const html = fs.readFileSync(path.join(REPO, page), 'utf8');
  const { document } = parseHTML(html);

  // The brand, and the way to the main menu.
  const brands = [...document.querySelectorAll('header.site .brand')];
  ok(brands.length === 1, `${page} has one brand in its header`, `found ${brands.length}`);
  const brand = brands[0];
  if (brand) {
    ok(text(brand) === BRAND, `${page}: the brand reads "${BRAND}"`, text(brand));
    ok(!brand.closest('nav'), `${page}: the brand is outside the nav`);
    if (page === MENU) {
      ok(brand.tagName !== 'A' && !brand.querySelector('a') && document.querySelectorAll('header.site a').length === 0,
        `${page}: on the menu itself the brand is plain text, and the header links nowhere`, brand.outerHTML);
    } else {
      ok(brand.tagName === 'A' && brand.getAttribute('href') === MENU, `${page}: the brand is a link to the main menu`, brand.outerHTML);
      // A `title` draws nothing under a finger, and the words are the link's own.
      ok(!brand.hasAttribute('title'), `${page}: the brand carries no title`);
    }
  }

  // The SITE navs are the ones in the page header. A page may have other navs
  // of its own (the schedule page's "Jump to a panel", a chip row) and those
  // are not this test's business.
  const navs = [...document.querySelectorAll('header nav')];
  if (!navs.length) { without.push(page); continue; }
  withNav++;
  ok(navs.every((n) => n.closest('header.site')), `${page}: every header nav sits in header.site`);

  const tabNavs = navs.filter((n) => !(n.getAttribute('class') || '').split(/\s+/).includes('subnav'));
  const subNavs = navs.filter((n) => (n.getAttribute('class') || '').split(/\s+/).includes('subnav'));
  ok(tabNavs.length === 1, `${page} has one tabs <nav> in its header`, `found ${tabNavs.length}`);
  const tabsNav = tabNavs[0];
  if (!tabsNav) continue;

  // The tabs: a plain <nav>, the brand's sibling in the header's first .wrap
  // (js/connection.js mounts the bell between the two, and css/app.css pins
  // this nav to the foot of a phone's screen).
  ok(tabsNav.attributes.length === 0 && /<nav>\s*<a /.test(html), `${page}: the tabs are a plain <nav>, no attributes`);
  const firstWrap = document.querySelector('header.site .wrap');
  ok(tabsNav.parentNode === firstWrap && brand && brand.parentNode === firstWrap, `${page}: the tabs sit beside the brand, in the header's first .wrap`);
  ok(firstWrap && firstWrap.parentNode === document.querySelector('header.site'), `${page}: and that .wrap is the header's own child`);
  const tabs = [...tabsNav.querySelectorAll('a')].map(linkOf);
  ok(sig(tabs) === want(TABS), `${page}: the five tabs, in order`, `\n    want: ${want(TABS)}\n    have: ${sig(tabs)}`);
  ok(tabs.every((l) => !l.title), `${page}: no tab carries a title`);

  const group = groupOf(page);
  const rows = group ? GROUPS[group] : [];
  const single = rows.length === 1;
  const here = tabs.filter((l) => l.classes.includes('here')).map((l) => l.label);
  ok(group ? (here.length === 1 && here[0] === group) : here.length === 0,
    group ? `${page}: the ${group} tab is marked "here", and no other` : `${page} is in no group, so no tab is marked`, `here: ${here.join(', ') || 'none'}`);

  // The second row.
  ok(subNavs.length === (group && !single ? 1 : 0),
    group && !single ? `${page} has its group's second row` : `${page} has no second row`, `found ${subNavs.length}`);
  const sub = subNavs[0] || null;
  const subLinks = sub ? [...sub.querySelectorAll('a')].map(linkOf) : [];
  if (sub) {
    ok(sub.parentNode === document.querySelector('header.site'), `${page}: the second row is the header's own child`);
    ok(Boolean(firstWrap && (firstWrap.compareDocumentPosition(sub) & 4)), `${page}: and it comes after the tabs`);
    ok(text(sub).length > 0 && (sub.getAttribute('aria-label') || '') === `${group} pages`, `${page}: it is labelled "${group} pages"`, sub.getAttribute('aria-label') || '');
    ok(sub.children.length === 1 && /(^|\s)wrap(\s|$)/.test(sub.children[0].getAttribute('class') || '') &&
      sub.children[0].getAttribute('class') === firstWrap.getAttribute('class'), `${page}: its links sit in a .wrap of the header's own width`);
    ok(sig(subLinks) === want(rows), `${page}: the ${group} pages, in order`, `\n    want: ${want(rows)}\n    have: ${sig(subLinks)}`);
    ok(subLinks.every((l) => !l.title), `${page}: no second-row link carries a title`);
  }

  // Exactly one link is the page: in the second row, or the tab itself in a
  // group of one. Outside the groups, none.
  const all = [...tabs.map((l) => ({ ...l, row: 'tabs' })), ...subLinks.map((l) => ({ ...l, row: 'second' }))];
  const active = all.filter((l) => l.classes.includes('active'));
  const current = all.filter((l) => l.current != null);
  if (group) {
    const row = single ? 'tabs' : 'second';
    ok(active.length === 1 && active[0].href === page && active[0].row === row,
      `${page} marks its own link active, in the ${row === 'tabs' ? 'tabs' : 'second row'}, and no other`,
      `active: ${active.map((l) => `${l.row}:${l.href}`).join(', ') || 'none'}`);
    ok(current.length === 1 && current[0].href === page && current[0].row === row && current[0].current === 'page',
      `${page}: aria-current="page" on that link, and only there`, current.map((l) => `${l.row}:${l.href}=${l.current}`).join(', ') || 'none');
    // What other suites read (playoffs-check): the first active link in the
    // header is the page.
    const first = document.querySelector('header.site nav a.active');
    ok(first && first.getAttribute('href') === page, `${page}: the first active link in the header is the page`);
  } else {
    ok(active.length === 0 && current.length === 0, `${page} is in no group, so no link is active or current`,
      [...active, ...current].map((l) => l.href).join(', '));
  }
  ok(document.querySelectorAll('header.site nav a').length === TABS.length + rows.length * (group && !single ? 1 : 0),
    `${page}: the header's nav holds the tabs and the second row and nothing else`);

  // The phone's tab bar reaches the home-indicator strip only if the page says so.
  ok(/<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/.test(html), `${page}: the viewport line says viewport-fit=cover`);
}
ok(withNav > 0, 'at least one page has a nav');
ok(without.length === 1 && without[0] === MENU, `the main menu (${MENU}) is the only page with no site nav`, `without a nav: ${without.join(', ') || 'none'}`);
ok(withNav === grouped.length + OUTSIDE.length, 'every page in the map carries the nav', `${withNav} of ${grouped.length + OUTSIDE.length}`);

// ---- the phone's tab bar, in css/app.css --------------------------------------
//
// linkedom has no layout, so these read the stylesheet's own words: the rules
// a page builder would break by "tidying" them. What they look like is the
// screenshots' job (docs/redesign-shell-notes.md says how they were taken).
{
  const css = fs.readFileSync(path.join(REPO, 'css/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const flat = css.replace(/\s+/g, ' ');
  const rule = (selector) => {
    const at = flat.indexOf(`${selector} {`);
    return at < 0 ? '' : flat.slice(at, flat.indexOf('}', at) + 1);
  };
  ok(/:root \{[^}]*--tabbar-h: 0px;/.test(flat), 'app.css: --tabbar-h is 0 where there is no bar');
  ok(/@media \(max-width: 760px\) \{[^@]*:root \{ --tabbar-h: calc\(56px \+ env\(safe-area-inset-bottom, 0px\)\); \}/.test(flat),
    'app.css: on a phone --tabbar-h is the bar and the home-indicator strip');
  const bar = rule('header.site nav:not(.subnav)');
  ok(/position: fixed;/.test(bar) && /bottom: 0;/.test(bar) && /height: var\(--tabbar-h\);/.test(bar) &&
    /grid-template-columns: repeat\(5, minmax\(0, 1fr\)\);/.test(bar),
    'app.css: the tabs nav is pinned to the foot of a phone, five equal parts, --tabbar-h tall', bar);
  ok(/padding: [^;]*env\(safe-area-inset-bottom, 0px\);/.test(bar), 'app.css: and it clears the home-indicator strip', bar);
  ok(/body \{ padding-bottom: calc\(var\(--tabbar-h\) \+ var\(--sp-5\)\); \}/.test(flat), 'app.css: the page’s bottom padding holds the bar’s height');
  ok(/body \.tipcard\.sheet, body \.tipsheet, body \.dr-pop\.sheet, body \.wkx-float\.sheet, body \.wi-sheet \{ bottom: var\(--tabbar-h\); \}/.test(flat),
    'app.css: every bottom sheet sits on the bar, not under it');
  // Not `:root:not(:has(header.site nav))`: in WebKit that left <body> with no
  // custom properties on Stats and Trade (2026-12-01), so each says it itself.
  ok(/html\.espn-embed \{ --tabbar-h: 0px; \}/.test(flat) && !/:root:not\(:has\(/.test(flat), 'app.css: no bar, no room held: the ESPN embed (and no :root:has rule)');
  ok(/:root \{ --tabbar-h: 0px; \}/.test(fs.readFileSync(path.join(REPO, 'leagues.html'), 'utf8')), 'leagues.html: no bar, no room held: the main menu');
  const sub = rule('header.site nav.subnav .wrap');
  ok(/grid-auto-columns: minmax\(0, 1fr\);/.test(flat) && sub.length > 0, 'app.css: the second row is equal parts on a phone, never a sideways scroll');
  ok(!/header\.site nav[^{]*\{[^}]*overflow-x: auto/.test(flat), 'app.css: no header nav scrolls sideways');
  // The embed hides the whole header, and everything above lives in it.
  const embed = fs.readFileSync(path.join(REPO, 'css/espn-embed.css'), 'utf8');
  ok(/html\.espn-embed header\.site \{ display: none !important; \}/.test(embed), 'espn-embed.css hides the header, and so the tabs and the second row in it');
}

// The home-screen app. Every page must name the same manifest, and its scope
// must cover every page: on iOS a link to a page outside the scope drops out of
// the app into a browser view, which is exactly what "Home → Stats turns back
// into a website" was.
const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'manifest.webmanifest'), 'utf8'));
ok(manifest.scope === './', 'the manifest scope is the whole site folder', manifest.scope);
ok(manifest.display === 'standalone', 'the manifest opens as an app', manifest.display);
ok(fs.existsSync(path.join(REPO, manifest.start_url)), 'the manifest start page exists', manifest.start_url);
for (const icon of manifest.icons || []) {
  ok(fs.existsSync(path.join(REPO, icon.src)), `manifest icon ${icon.src} exists`);
}
for (const page of pages) {
  const html = fs.readFileSync(path.join(REPO, page), 'utf8');
  ok(/<link rel="manifest" href="manifest\.webmanifest">/.test(html), `${page} links the manifest`);
  ok(/<link rel="apple-touch-icon" href="apple-touch-icon\.png">/.test(html), `${page} has the home-screen icon`);
  ok(/<meta name="apple-mobile-web-app-capable" content="yes">/.test(html), `${page} stays in the app on iOS`);
}

// ---- the connection strip under the nav (js/connection.js), connected ---------
//
// docs/previews-plan.md, "Top bar": the quiet "Week 5 saved" chip is a LINK to
// the Schedule page's time panel, and the league's name opens a small card —
// the season, the week, and when it was last read. Booted for real, with the
// bridge extension answering at its own seam (cap-harness.mjs); `fetch` throws,
// so anything the bar asks of the network beyond that would show.
//
// THE ONE LINE (2026-12-01): a dot, the league and its state; everything the
// bar held is under it, shut until the line is pressed, ids unchanged.
{
  const { bootDom, waitFor } = await import('./cap-harness.mjs');
  const { moduleUrl } = await import('./repo.mjs');
  const errors = [];
  process.on('unhandledRejection', (r) => errors.push(String((r && r.stack) || r)));
  const { window, document } = bootDom({
    html: '<!DOCTYPE html><html><body><div id="connBar"></div></body></html>',
    store: { 'ff.connection': { leagueId: '99', season: 2026, teamId: 1 } },
    bridge: true,
    teams: [{ id: 1, name: 'One' }, { id: 2, name: 'Two' }],
  });
  const cloud = await import(moduleUrl('js/cloud.js'));
  cloud.configure({ apiKey: '', authDomain: '', projectId: '', appId: '', ownerUid: '' });
  await import(moduleUrl('js/connection.js'));
  const name = await waitFor(() => document.getElementById('connName'), 10000);
  await new Promise((r) => setTimeout(r, 150));
  const fire = (el, type, init = {}) => {
    const ev = new window.Event(type, { bubbles: true, cancelable: true });
    Object.assign(ev, init);
    el.dispatchEvent(ev);
  };
  const card = () => {
    const c = document.getElementById('statCard');
    return c && !c.hidden ? {
      head: text(c.querySelector('.tc-ident')), sheet: c.classList.contains('sheet'),
      rows: [...c.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map(text)),
      link: Boolean(c.querySelector('.tc-open')), close: Boolean(c.querySelector('.tc-close')),
    } : null;
  };

  // The line.
  const bar = document.getElementById('connBar');
  const toggle = () => document.getElementById('connToggle');
  const more = () => document.getElementById('connMore');
  ok(toggle() && toggle().tagName === 'BUTTON' && toggle().parentNode === bar && bar.children[0] === toggle(),
    'strip: the line is a button, the first thing in the bar');
  ok(toggle() && toggle().getAttribute('aria-expanded') === 'false' && toggle().getAttribute('aria-controls') === 'connMore',
    'strip: it says it is shut, and what it opens');
  ok(more() && more().parentNode === bar && more().hasAttribute('hidden') && bar.children.length === 2,
    'strip: everything else is under it, hidden until asked for');
  // The state is "Live", unless the loud chip under the line is up (here the
  // week's reading fails, since `fetch` throws): then the line says that too.
  const loud = document.getElementById('connCapture');
  const state = bar.querySelector('.conn-state');
  ok(text(bar.querySelector('.conn-league')) === 'Capture Stub League' &&
    (loud ? /^(Week \d+|This week) not recorded$/.test(text(state)) && /is-loud/.test(state.getAttribute('class')) : text(state) === 'Live'),
    'strip: the line reads the league and its state ("Live", or the failed reading the chip reports)', `${text(toggle())} / chip: ${text(loud)}`);
  ok(toggle() && toggle().querySelectorAll('.conn-dot').length === 1 && bar.querySelectorAll('.conn-dot').length === 1, 'strip: one dot, on the line');
  ok(/(^|\s)conn(\s|$)/.test(bar.getAttribute('class')) && /(^|\s)ok(\s|$)/.test(bar.getAttribute('class')) && !/is-open/.test(bar.getAttribute('class')),
    'strip: the bar keeps its state class', bar.getAttribute('class'));
  for (const id of ['connName', 'connTeam', 'connSync', 'connSaved']) {
    const el = document.getElementById(id);
    ok(el && more() && more().contains(el), `strip: #${id} is still there, under the line`);
  }
  // Pressing the line opens it without rebuilding what is in it.
  const teamBefore = document.getElementById('connTeam');
  fire(toggle(), 'click');
  ok(!more().hasAttribute('hidden') && toggle().getAttribute('aria-expanded') === 'true' && /is-open/.test(bar.getAttribute('class')),
    'strip: a press on the line opens it');
  ok(document.getElementById('connTeam') === teamBefore, 'strip: and nothing in it was rebuilt');
  fire(toggle(), 'click');
  ok(more().hasAttribute('hidden') && toggle().getAttribute('aria-expanded') === 'false' && !/is-open/.test(bar.getAttribute('class')),
    'strip: a second press shuts it');

  const chip = document.getElementById('connSaved');
  ok(chip && chip.tagName === 'A' && chip.getAttribute('href') === 'schedule.html#timePanel',
    'top bar: the saved chip is a link to the Schedule page’s time panel', chip ? `${chip.tagName} ${chip.getAttribute('href')}` : 'no chip');
  ok(chip && /conn-chip/.test(chip.getAttribute('class') || '') && /conn-saved/.test(chip.getAttribute('class') || ''), 'top bar: and still the same chip');

  ok(Boolean(name), 'top bar: the league’s name is an element of its own');
  if (name) {
    ok(text(name) === 'Capture Stub League' && name.tagName === 'STRONG', 'top bar: it reads as it did, in bold', `${name.tagName} ${text(name)}`);
    ok(!name.hasAttribute('title') && name.getAttribute('tabindex') === '0', 'top bar: no `title` beside its card, and the keyboard reaches it');
    ok(/^Connected to Capture Stub League · 2 teams · checked /.test(text(document.querySelector('#connBar .conn-main'))),
      'top bar: the sentence around it is unchanged', text(document.querySelector('#connBar .conn-main')));
    fire(name, 'mouseover');
    const c = card();
    ok(c && c.head === 'Capture Stub League' && !c.sheet && !c.close, 'top bar: pointing at the name opens the league’s card', JSON.stringify(c));
    ok(c && c.rows[0][0] === 'Season' && c.rows[0][1] === '2026', 'top bar: the season', JSON.stringify(c && c.rows));
    const last = c && c.rows[c.rows.length - 1];
    ok(last && /^Last read/.test(last[0]) && /\d{1,2}:\d{2}/.test(last[1]), 'top bar: and when it was last read, as a time', JSON.stringify(last));
    ok(c && !/\bSD\b|z-score|step \d of/i.test(JSON.stringify(c)), 'top bar: in plain words');
    fire(name, 'mouseout');
    ok(card() === null, 'top bar: moving off shuts it');
    // A finger: the same card as a sheet with a Close.
    const mouse = window.matchMedia;
    const touch = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    window.matchMedia = touch; globalThis.matchMedia = touch;
    fire(name, 'click');
    const s = card();
    window.matchMedia = mouse; globalThis.matchMedia = mouse;
    ok(s && s.sheet && s.close && s.rows.length === c.rows.length, 'top bar: a tap opens the same card as a sheet with a Close', JSON.stringify(s));
    fire(document.body, 'keydown', { key: 'Escape' });
  }
  ok(errors.length === 0, 'top bar: nothing thrown', errors.join(' | ').slice(0, 300));
}

// ---- a page reading a public league directly (the child process above) --------
{
  let out = null;
  let why = '';
  try {
    const raw = execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--scenario=direct'], { encoding: 'utf8', timeout: 60000 });
    out = JSON.parse(raw.trim().split('\n').pop());
  } catch (e) { why = String((e && e.message) || e).slice(0, 300); }
  ok(Boolean(out), 'strip, no bridge: the scenario ran', why);
  if (out) {
    ok(out.demo.league === 'Not connected' && out.demo.state === 'Demo data' && /(^|\s)off(\s|$)/.test(out.demo.cls),
      'strip, no bridge, sample data: "Not connected", "Demo data"', JSON.stringify(out.demo));
    ok(/Not connected\./.test(out.demo.more) && out.demo.field !== null, 'strip: the sentence and the league ID field are under the line', out.demo.more);
    ok(out.live.league === 'League 77' && out.live.state === 'Live',
      'strip: a page that has gone live from the saved league is NOT called "Not connected"', JSON.stringify(out.live));
    ok(!/not connected/i.test(`${out.live.league} ${out.live.state} ${out.live.more}`) && /(^|\s)ok(\s|$)/.test(out.live.cls),
      'strip: nowhere in the bar, and the dot is green', JSON.stringify(out.live));
    ok(out.live.field === '77', 'strip: the league ID field holds that league, ready for Connect', String(out.live.field));
  }
}

for (const w of warnings) console.log(`WARN ${w}`);
console.log(fail
  ? `${pass} passed, ${fail} failed`
  : `All ${pass} assertions passed (${withNav} pages, ${TABS.length} tabs, ${grouped.length} pages in ${Object.keys(GROUPS).length} groups${warnings.length ? `, ${warnings.length} warnings` : ''})`);
process.exit(fail ? 1 : 0);
