// SENDING A PICTURE: the Summary page's Send pop-up, as a module a second page
// can use (the Season review, 2026-12-15).
//
// js/summary-page.js draws its own card and keeps its own copy of these
// helpers; this file is the same code path lifted out, word for word where it
// can be, so the review's Send behaves exactly as Summary's does: Share hands a
// PNG to the phone's share sheet, Download saves it, Copy puts the text on the
// clipboard, and every failure SAYS something. Nothing is sent by the page.
//
// The page owns the drawing (it knows what is on the card) and the markup
// (the same ids as summary.html's pop-up). `wireSend` does the rest.

export const CARD_W = 760;
export const CARD_SCALE = 2;

// The site's own palette (js/summary-page.js `INK`): a canvas cannot read a
// CSS custom property. Keep in step with :root in css/app.css by eye.
export const INK = {
  bg: '#171a21',
  band: '#0f1115',
  line: '#272c36',
  text: '#e6e8ec',
  dim: '#8b93a1',
  accent: '#3ba55d',
  err: '#e0525f',
  warn: '#d9a441',
  demoBg: '#3a2f10',
  rowAlt: '#1a1d25',
};

export const cardFont = (size, weight = '400') =>
  `${weight} ${size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;

/** Truncate to fit, with a real ellipsis, measured rather than guessed at. */
export function clip(ctx, text, maxWidth) {
  const s = String(text);
  if (typeof ctx.measureText !== 'function') return s;
  if (ctx.measureText(s).width <= maxWidth) return s;
  let cut = s;
  while (cut.length > 1 && ctx.measureText(cut + '…').width > maxWidth) cut = cut.slice(0, -1);
  return cut + '…';
}

/** A 2d context, or null in anything that has no canvas at all. */
export function safeContext(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return null;
  let ctx = null;
  try { ctx = canvas.getContext('2d'); } catch { return null; }
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.setTransform !== 'function') {
    return null;
  }
  return ctx;
}

/**
 * Size a canvas for a card `height` logical pixels tall: a 2x bitmap, and ONLY
 * the width set in CSS (the height follows the bitmap's aspect ratio, so a
 * phone that shrinks the width does not squash the picture).
 */
export function sizeCard(canvas, height) {
  canvas.width = CARD_W * CARD_SCALE;
  canvas.height = height * CARD_SCALE;
  canvas.style.width = `${CARD_W}px`;
  canvas.style.height = 'auto';
  canvas.style.aspectRatio = `${CARD_W} / ${height}`;
}

/**
 * Can this browser hand a FILE to a share sheet? `navigator.share` alone is not
 * the question: desktop Chrome shares a URL and refuses a file. Asked with a
 * one-byte probe so the button is right on the first paint.
 */
export function canShareFiles() {
  try {
    if (typeof navigator === 'undefined' || !navigator) return false;
    if (typeof navigator.share !== 'function') return false;
    if (typeof navigator.canShare !== 'function') return false;
    if (typeof File !== 'function') return false;
    const probe = new File([new Uint8Array([0])], 'probe.png', { type: 'image/png' });
    return Boolean(navigator.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

/** A drawn canvas as a PNG blob, or null when there is nothing to make one from. */
export function canvasBlob(canvas) {
  return new Promise((resolve) => {
    if (!canvas) return resolve(null);
    if (typeof canvas.toBlob === 'function') {
      try {
        canvas.toBlob((b) => resolve(b || null), 'image/png');
        return;
      } catch { /* fall through to the data-URL route */ }
    }
    if (typeof canvas.toDataURL === 'function') {
      try {
        const url = canvas.toDataURL('image/png');
        const bin = atob(url.split(',')[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return resolve(new Blob([bytes], { type: 'image/png' }));
      } catch { /* nothing else to try */ }
    }
    resolve(null);
  });
}

/** `my-league-season-review.png`: lower case, dashes, never empty. */
export const fileSlug = (s) =>
  String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'league';

/**
 * Wire a Send pop-up carrying summary.html's ids.
 *
 * @param {Object} o
 * @param {(id:string)=>Element} o.$ the page's getElementById
 * @param {()=>{drawn:boolean, text:string, name:string, title:string}} o.card
 *   what is on the card right now: whether the image was drawn, the text copy,
 *   the PNG's file name and the share sheet's title
 * @param {string} [o.noun] what the picture is called in a message ('chart', 'review')
 * @returns {{open:Function, close:Function, status:Function, controls:Function, canShare:boolean}}
 */
export function wireSend({ $, card, noun = 'chart' }) {
  const canShare = canShareFiles();

  const status = (msg, isError = false) => {
    const el = $('shareStatus');
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? 'var(--err)' : 'var(--dim)';
  };

  // WHETHER THE SHARE BUTTON EXISTS IS A FACT ABOUT THE BROWSER, not about this
  // draw; Download is never disabled, because a disabled button explains nothing.
  const controls = (noCanvas = false) => {
    $('shareBtn').hidden = !canShare;
    const parts = [canShare
      ? 'Share opens your phone’s share sheet: pick the group, and you see the message ' +
        'before it sends.'
      : 'This browser will not let a page share a file, so use Download or Copy as text — ' +
        'or open this page on your iPhone for the share sheet.'];
    if (noCanvas) {
      parts.push(`This browser cannot draw to a canvas, so there is no image — the text below is ` +
        `the same ${noun} and pastes into any chat.`);
    }
    $('shareHint').textContent = parts.join(' ');
  };

  const blobNow = () => (card().drawn ? canvasBlob($('shareCanvas')) : Promise.resolve(null));

  async function onShare() {
    const c = card();
    const blob = await blobNow();
    if (!blob) {
      status(`There is no image to share — the ${noun} could not be drawn here.`, true);
      return;
    }
    const file = new File([blob], c.name, { type: 'image/png' });
    // Asked again with the REAL file: a browser can accept a one-byte png and
    // refuse a 400KB one.
    if (!navigator.canShare?.({ files: [file] })) {
      status('This browser refused to share the image. Use Download or Copy as text instead.', true);
      return;
    }
    try {
      await navigator.share({ files: [file], title: c.title });
      status('Handed to your share sheet. Nothing has been sent by this page.');
    } catch (err) {
      // A cancelled share is not a failure and must not be reported as one.
      const cancelled = err && err.name === 'AbortError';
      status(cancelled
        ? 'Share cancelled — nothing was sent.'
        : `Could not share: ${err && err.message ? err.message : err}. Try Download instead.`, !cancelled);
    }
  }

  async function onDownload() {
    const c = card();
    const blob = await blobNow();
    if (!blob) {
      status('The image could not be drawn in this browser, so there is nothing to save. ' +
        `The text version below is the same ${noun} — select it and copy it.`, true);
      return;
    }
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = c.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoked on a timer: some browsers have not started reading the blob
      // by the time click() returns.
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      status(`Saved ${c.name} to your downloads.`);
    } catch (err) {
      status(`Could not save the image: ${err && err.message ? err.message : err}`, true);
    }
  }

  async function onCopy() {
    const text = card().text;
    if (!text) {
      status('There is nothing to copy yet.', true);
      return;
    }
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('this browser gives the page no clipboard');
      }
      await navigator.clipboard.writeText(text);
      status(`Copied the ${noun} as text. Paste it straight into the group chat.`);
    } catch (err) {
      status(`Could not write to the clipboard (${err && err.message ? err.message : err}). ` +
        'The same text is in the box below — select it and copy it by hand.', true);
      try { $('shareText').focus(); } catch { /* focus is a nicety, not the fix */ }
    }
  }

  // The pop-up: focus goes to Close on the way in and back on the way out.
  let opener = null;
  const open = () => {
    opener = document.activeElement;
    status('');
    $('sendModal').hidden = false;
    try { $('sendClose').focus(); } catch { /* focus is a nicety */ }
  };
  const close = () => {
    if ($('sendModal').hidden) return;
    $('sendModal').hidden = true;
    try { if (opener && typeof opener.focus === 'function') opener.focus(); } catch { /* same */ }
    opener = null;
  };

  $('shareBtn').addEventListener('click', onShare);
  $('downloadBtn').addEventListener('click', onDownload);
  $('copyBtn').addEventListener('click', onCopy);
  $('sendOpen').addEventListener('click', open);
  $('sendClose').addEventListener('click', close);
  $('sendBack').addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  status('');
  controls(false);
  return { open, close, status, controls, canShare };
}
