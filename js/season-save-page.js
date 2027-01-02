// The "Save whole season" button on Schedule's Time machine: progress while it
// reads, the zip into Downloads, and the check's answer in plain words.
// Everything that is not drawing is js/season-save.js.

import { savedConfig } from './connection.js';
import { saveSeason, checkSeason } from './season-save.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const mb = (bytes) => `${Math.max(1, Math.round(bytes / 1048576))} MB`;

let busy = false;

const title = document.title;
/** The state also goes first in the tab's title: a save takes minutes, and the tab is often behind another. */
const draw = (html) => {
  const box = $('seasonSaveState');
  box.innerHTML = html;
  document.title = `${(box.querySelector('p')?.textContent || '').slice(0, 90)} · ${title}`;
};
/** Edge and Chrome put a hidden tab to sleep, on battery within minutes; one that holds a lock stays awake. */
const awake = (work) => (navigator.locks ? navigator.locks.request('ff-season-save', work) : work());
const line = (html) => `<p>${html}</p>`;

/** Leaving the page would throw a half-made copy away: let the browser ask. */
const stay = (e) => { e.preventDefault(); e.returnValue = ''; };

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

async function run() {
  if (busy) return;
  const cfg = savedConfig();
  if (!cfg) { draw(line('<span class="neg">Connect a league first.</span>')); return; }
  busy = true;
  const btn = $('seasonSave');
  btn.disabled = true;
  window.addEventListener('beforeunload', stay);
  const began = Date.now();
  try {
    const res = await saveSeason({
      leagueId: cfg.leagueId,
      season: cfg.season,
      onProgress: ({ done, total, label, bytes }) => draw(line(
        `<strong>Saving ${Math.min(99, Math.floor((done / total) * 100))}%</strong> · ${esc(label)} · ${mb(bytes)}. Keep this page open.`)),
    });
    if (!res.ok) { draw(line(`<span class="neg"><strong>Nothing saved.</strong></span> ${esc(res.error)}`)); return; }
    const check = await checkSeason(res.blob, {
      onProgress: ({ done, total }) => draw(line(`<strong>Checking</strong> · ${done} of ${total}`)),
    });
    download(res.blob, res.name);
    const mins = Math.max(1, Math.round((Date.now() - began) / 60000));
    draw(
      line(`<span class="${check.ok ? 'pos' : 'neg'}"><strong>${esc(check.summary)}</strong></span>`) +
      line(`In Downloads: ${esc(res.name)} (${mb(res.blob.size)}, ${mins} min).`) +
      check.lines.map((l) => line(
        l.ok === null
          ? `<strong>Note</strong> ${esc(l.text)}`
          : `<span class="${l.ok ? 'pos' : 'neg'}"><strong>${l.ok ? 'Pass' : 'Fail'}</strong></span> ${esc(l.text)}`)).join(''));
  } catch (err) {
    draw(line(`<span class="neg"><strong>Nothing saved.</strong></span> ${esc(err.message)}`));
  } finally {
    busy = false;
    btn.disabled = false;
    window.removeEventListener('beforeunload', stay);
  }
}

$('seasonSave').addEventListener('click', () => awake(run));

// schedule.html#save-season presses the button by itself (Tim, 2027-01-01: he
// wants the save done for him). The mark is taken off first, so a reload or Back
// doesn't save again.
if (location.hash === '#save-season') {
  history.replaceState(history.state, '', location.pathname + location.search);
  $('seasonSave').scrollIntoView({ block: 'center' });
  awake(run);
}
