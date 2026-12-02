/**
 * SECTION CHIPS (2026-12-01, docs/redesign-plan.md "Section chips"; the
 * contract for page builders is docs/redesign-shell-notes.md).
 *
 * Tim: "Make sure everything is very clean, the flow and organization makes
 * sense". A long page shows one group of panels at a time:
 *
 *   <div class="sec-chips" data-sections></div>          <- the chip row
 *   <section class="panel" data-section="Standings">...  <- each panel
 *
 * The chips are built here from the `data-section` values, in the order they
 * first appear in the page, with "All" last (everything, as the page was).
 * Anything without `data-section` (the Data source row, the title) always
 * shows. The choice is remembered per page in this browser.
 *
 * Hidden panels carry `data-sec-off` (css/app.css hides it). Not `hidden`:
 * the pages set and clear `hidden` on their own panels, and the two must not
 * fight. A wrapper (`.panel-row`, `.grid-2`) whose every child is off is
 * marked off too, so it leaves no gap.
 *
 * A graph drawn while its panel was off has no width. When a chip shows it,
 * a `resize` event goes to the window and `sections:shown` to each panel, so
 * js/charts.js (ResizeObserver) and anything listening redraw at real width.
 *
 * `reveal(el)`: call it before you scroll to, focus or open anything that may
 * sit in a hidden section (a deep link, "jump to"). It switches to the
 * element's section and returns true when it had to.
 */

const OFF = 'data-sec-off';
const ALL = 'All';

let row = null;
let names = [];
let current = ALL;

function storeKey() {
  const page = (location.pathname.split('/').pop() || 'index.html').replace(/\.html?$/, '') || 'index';
  return `ff.sections.${page}`;
}

function remembered() {
  try { return localStorage.getItem(storeKey()); } catch { return null; }
}

function remember(name) {
  try { localStorage.setItem(storeKey(), name); } catch { /* private window: forget it */ }
}

function panels() {
  return Array.from(document.querySelectorAll('[data-section]'));
}

/** The section an element belongs to (its own or an ancestor's), or null. */
function sectionOf(el) {
  const host = el && el.closest ? el.closest('[data-section]') : null;
  return host ? host.getAttribute('data-section') : null;
}

function paintChips() {
  if (!row) return;
  for (const b of row.querySelectorAll('button[data-sec]')) {
    const on = b.getAttribute('data-sec') === current;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}

/** Show one section (or All). Redraws what was hidden. */
function show(name, { save = true } = {}) {
  if (name !== ALL && !names.includes(name)) name = ALL;
  const was = current;
  current = name;
  const list = panels();
  const shown = [];
  for (const el of list) {
    const off = name !== ALL && el.getAttribute('data-section') !== name;
    if (!off && el.hasAttribute(OFF)) shown.push(el);
    if (off) el.setAttribute(OFF, ''); else el.removeAttribute(OFF);
  }
  // Wrappers: off when every element child is off.
  const parents = new Set(list.map((el) => el.parentElement).filter(Boolean));
  for (const p of parents) {
    if (p.hasAttribute('data-section')) continue;
    const kids = Array.from(p.children).filter((k) => k.tagName !== 'SCRIPT' && k.tagName !== 'TEMPLATE');
    const allOff = kids.length > 0 && kids.every((k) => k.hasAttribute(OFF));
    if (allOff) p.setAttribute(OFF, ''); else p.removeAttribute(OFF);
  }
  paintChips();
  if (save) remember(name);
  if (shown.length || was !== name) {
    // Next frame: layout has the real widths by then.
    const kick = () => {
      for (const el of shown) el.dispatchEvent(new CustomEvent('sections:shown', { bubbles: true }));
      window.dispatchEvent(new Event('resize'));
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(kick); else setTimeout(kick, 0);
  }
}

/**
 * Make sure `el` is on screen-able: switch to its section if it is hidden.
 * @param {Element|string} el  the element, or its id
 * @returns {boolean} true when the section had to change
 */
export function reveal(el) {
  const node = typeof el === 'string' ? document.getElementById(el) : el;
  if (!node || !names.length) return false;
  const name = sectionOf(node);
  if (!name || current === ALL || current === name) return false;
  show(name, { save: false });
  return true;
}

/** The section showing now ("All" when everything is). */
export function currentSection() {
  return current;
}

function revealHash() {
  const id = decodeURIComponent((location.hash || '').slice(1));
  if (!id) return;
  const node = document.getElementById(id);
  if (node && reveal(node) && typeof node.scrollIntoView === 'function') {
    requestAnimationFrame(() => node.scrollIntoView({ block: 'start' }));
  }
}

function init() {
  // Inside an ESPN tab (js/espn-embed-boot.js, synchronous, before any module)
  // the extension picks the panels itself: no chips, nothing hidden.
  if (document.documentElement.classList.contains('espn-embed')) return;
  row = document.querySelector('.sec-chips');
  const list = panels();
  names = [];
  for (const el of list) {
    const n = el.getAttribute('data-section');
    if (n && !names.includes(n)) names.push(n);
  }
  if (!row || names.length < 2) return; // nothing to choose between

  row.setAttribute('role', 'group');
  if (!row.hasAttribute('aria-label')) row.setAttribute('aria-label', 'Sections');
  row.innerHTML = [...names, ALL]
    .map((n) => `<button type="button" class="sec-chip" data-sec="${n.replace(/"/g, '&quot;')}" aria-pressed="false">${n.replace(/</g, '&lt;')}</button>`)
    .join('');
  row.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[data-sec]');
    if (b) show(b.getAttribute('data-sec'));
  });

  const saved = remembered();
  show(saved && (saved === ALL || names.includes(saved)) ? saved : names[0], { save: false });
  revealHash();
  window.addEventListener('hashchange', revealHash);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
