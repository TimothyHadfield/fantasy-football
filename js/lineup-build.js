// LINEUP BUILD — a lineup grid drawn as one stacked bar a squad (Tim,
// 2026-12-09: "more visuals on representing data"; docs/visuals-plan.md).
//
// Used by the Analysis page's "All teams" and the Trade page's "All teams ·
// proj avg". It READS THE TABLE AS DRAWN (`stackRowsFromTable`): each slot's
// printed number is one segment, in its position's colour, so a squad's bar is
// as long as its slots add up to, and where it is thin shows at a glance. The
// dashed mark is the league's average of the Total column. Nothing is computed
// that the table does not already print.

import * as mv from './mini-viz.js';
import { meanOf } from './charts.js';
import { wirePops } from './pop.js';

/**
 * Draw (or redraw) the picture of `table` into `box`, and wire the box's
 * "Table | Graph" switch inside `panel`.
 * @param {Object} o { table, box, panel, store, skip }
 */
export function drawLineupBuild({ table, box, panel, store = null, skip = [] }) {
  if (!table || !box) return;
  if (panel) mv.wireViewSwitch(panel, panel.querySelector('.mv-switch[data-mv-box="lineup"]'), { store, fallback: 'table' });
  const { slots, rows } = mv.stackRowsFromTable(table, { skip });
  if (!rows.length) { box.innerHTML = ''; return; }
  const sorted = rows.slice().sort((a, b) => (b.total ?? -Infinity) - (a.total ?? -Infinity));
  const avg = meanOf(sorted.map((r) => r.total));
  const fmt = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
  box.innerHTML = mv.stackRowsHtml(sorted, { colorOf: (k) => mv.slotColor(k), text: fmt, avg }) + mv.slotKeyHtml(slots);
  box.__mvRows = sorted;
  box.__mvAvg = avg;
  wirePops(box, {
    selector: '.mv-seg[data-part]',
    card: (el) => {
      const r = (box.__mvRows || []).find((x) => String(x.id) === el.dataset.team);
      if (!r) return null;
      const part = r.parts.find((p) => p.key === el.dataset.part);
      return {
        title: r.name,
        sub: el.dataset.part,
        rows: [{ label: el.dataset.part, value: fmt(part ? part.value : null) }],
        totals: [{ label: 'League avg', value: fmt(box.__mvAvg) }],
        total: { label: 'Total', value: fmt(r.total) },
      };
    },
  });
}
