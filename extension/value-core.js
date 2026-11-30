// A PLAYER'S VALUE — the arithmetic, one copy, loaded from two places.
//
// The extension's worker decides a pickup by Value with no site tab open
// (Tim, 2026-11-30: "If a massive player on the waivers pops up and you have a
// free spot open, automatically pick him up"), and Value is one number on this
// site: one function. So the functions `playerValue` is made of moved here from
// js/value.js, as a plain script with no import and no export — the worker
// loads it with importScripts('value-core.js'), js/value.js imports this very
// file and re-exports what it hangs on globalThis. What Value MEANS, and Tim's
// words for every rule, is written at the top of js/value.js.
//
// Pure: no DOM, no fetching, no storage.

globalThis.FFValueCore = (() => {
  'use strict';

  /** What a point between the two lines counts for. */
  const BENCH_WEIGHT = 0.5;
  const BASE_VERSION = 1;

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  const isBye = (byeWeek, w) => byeWeek !== null && byeWeek !== undefined && Number(byeWeek) === Number(w);
  const reader = (byWeek) => (w) => (byWeek instanceof Map ? byWeek.get(w) : byWeek ? byWeek[w] : null);

  /**
   * THE RAW AVERAGE: the weeks he has left, his bye left out, a 0 counted as 0
   * (the rule before 2026-10-22). Only the LINES are made from this, so they
   * never depend on themselves, and it is what `restAvg` falls back to while no
   * line is known.
   *
   * @param {Object<number, number|null>|Map<number, number|null>} byWeek week ->
   *   ESPN's projection for him that week (null or absent: not counted)
   * @param {number[]} weeks the weeks still to be played
   * @param {number|null} [byeWeek] his team's bye, when known
   * @returns {number|null} null when no week counts
   */
  function rawAvg(byWeek, weeks, byeWeek = null) {
    const get = reader(byWeek);
    let sum = 0;
    let n = 0;
    for (const w of weeks || []) {
      if (isBye(byeWeek, w)) continue;
      const v = num(get(w));
      if (v === null) continue;
      sum += v;
      n += 1;
    }
    return n ? sum / n : null;
  }

  /** Is this a baseline this code can read? */
  function isBase(base) {
    return Boolean(base && base.v === BASE_VERSION && base.lines && typeof base.lines === 'object' &&
      Object.values(base.lines).every((l) => l && num(l.waiver) !== null && num(l.starter) !== null));
  }

  /** The line at a position, or null. */
  function lineOf(base, position) {
    return isBase(base) && base.lines[position] ? base.lines[position] : null;
  }

  /**
   * THE BASE A 0 OR A BYE COUNTS AS (Tim, 2026-10-22): his position's waiver
   * line, in points a week — the average where his Value is 0. null with no
   * lines or no line at his position (then nothing is filled).
   */
  function fillOf(base, position) {
    const line = lineOf(base, position);
    return line ? line.waiver : null;
  }

  /**
   * Tim's 2026-10-22 rule over a list of weeks: a week projected 0 (or less) and
   * his bye week count as `fill`; a week with no number is skipped; a positive
   * projection is his. `fill` must be a number.
   */
  function filledAvg(byWeek, weeks, byeWeek, fill) {
    const get = reader(byWeek);
    let sum = 0;
    let n = 0;
    let read = 0;
    for (const w of weeks || []) {
      const v = num(get(w));
      if (v !== null) read += 1;
      if (isBye(byeWeek, w)) { sum += fill; n += 1; continue; }
      if (v === null) continue;
      sum += v > 0 ? v : fill;
      n += 1;
    }
    // A man nothing at all was read for has no average, not the base.
    return n && read ? sum / n : null;
  }

  /**
   * A MAN'S AVERAGE over the weeks he has left — what his Value is made from.
   * With `fill` (his position's waiver line): a 0 and his bye count as that.
   * Without it (no lines yet): `rawAvg`, the old rule.
   *
   * @returns {number|null} null when no week counts
   */
  function restAvg(byWeek, weeks, byeWeek = null, fill = null) {
    return num(fill) !== null ? filledAvg(byWeek, weeks, byeWeek, fill) : rawAvg(byWeek, weeks, byeWeek);
  }

  /**
   * A man's value: points over the waiver line; the ones below the starter line
   * count half, the ones above it in full. Never below 0.
   *
   * @param {object|null} base what `buildBase` returned
   * @param {string} position
   * @param {number|null} avg his `restAvg` (with the base filled in)
   * @returns {number|null} to the tenth; null when it cannot be said (no
   *   baseline, no line at his position, no average)
   */
  function valueOf(base, position, avg) {
    const line = lineOf(base, position);
    const a = num(avg);
    if (!line || a === null) return null;
    if (a <= line.waiver) return 0;
    const bench = Math.min(a, line.starter) - line.waiver;
    const over = Math.max(0, a - line.starter);
    return Math.round((bench * BENCH_WEIGHT + over) * 10) / 10;
  }

  /**
   * A MAN'S VALUE — THE ONE FIGURE EVERY PAGE PRINTS FOR HIM, and the one the
   * extension's pickup rule compares. `valueOf` his `restAvg` over the weeks
   * left, a 0 and his bye counted as his position's waiver line.
   *
   * @returns {number|null} as `valueOf`
   */
  function playerValue(base, position, byWeek, weeks, byeWeek = null) {
    return valueOf(base, position, restAvg(byWeek, weeks, byeWeek, fillOf(base, position)));
  }

  return {
    BENCH_WEIGHT, BASE_VERSION, num, isBye, reader,
    rawAvg, isBase, lineOf, fillOf, filledAvg, restAvg, valueOf, playerValue,
  };
})();
