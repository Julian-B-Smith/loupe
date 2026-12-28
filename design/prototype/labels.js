// Names that do not fit in their box go beside the map, each tied to its box by a pointer line (Q-051; Julian,
// 2026-12-26: "each visible box always has a visible label even if they need to be connected to pointer lines").
// Pure geometry, no DOM: render.js says which boxes need a name and draws what comes back.
//
// One column a side, in the order of the boxes they name. Straight pointers from a column to points can always be
// untangled by swapping the rows of a crossing pair: each swap shortens the total length, so it ends.
export const OUT = { pitch: 18, tight: 13, h: 13, pad: 8, gap: 12 };

const side = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
export const crosses = ([a, b, c, d], [e, f, g, h]) => side(a, b, c, d, e, f) * side(a, b, c, d, g, h) < 0 && side(e, f, g, h, a, b) * side(e, f, g, h, c, d) < 0;

// items: { id, w, side?: 'left' | 'right', box, at: { left: [x, y], right: [x, y] } } (box: the part of the box on screen;
// at: where the pointer lands by choice, by side).
// frame: { x, x2, left, right, span: { left: [y, y2], right: [y, y2] } }: the pane, each column's width (0: none on that
// side) and the height the page's own controls leave it.
// texts: boxes of the names and counts on the map: no row lies on one, and a pointer lands where it runs behind fewest.
// keepOff: other spots no row may stand on (the pointers already drawn).
// Returns rows { item, side, x, y, w, h, line: [x1, y1, x2, y2] } and `over`, the items no column had room for.
const through = ([x1, y1, x2, y2], b) => { // a segment against a box, by slabs
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[x1, x2 - x1, b.x, b.x + b.w], [y1, y2 - y1, b.y, b.y + b.h]]) {
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; continue; }
    const a = (lo - p) / d, c = (hi - p) / d; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  }
  return t0 < t1;
};

export function placeOutside(items, frame, texts = [], keepOff = []) {
  const slots = {}, xOf = s => (s === 'left' ? [frame.x, frame.x + frame.left] : [frame.x2 - frame.right, frame.x2]);
  // The free rows of a column: one label high, clear of every text already standing there.
  for (const s of ['left', 'right']) {
    const [x, x2] = xOf(s), [y, y2] = frame.span[s], here = texts.concat(keepOff).filter(b => b.x < x2 && x < b.x + b.w).sort((a, b) => a.y - b.y);
    const runs = []; let from = y;
    here.forEach(b => { if (b.y - 1 > from) runs.push([from, Math.min(b.y - 1, y2)]); from = Math.max(from, b.y + b.h + 1); });
    if (from < y2) runs.push([from, y2]);
    slots[s] = runs.filter(([a, b]) => b - a >= OUT.h);
  }
  const fits = (s, pitch) => slots[s].reduce((n, [a, b]) => n + Math.floor((b - a - OUT.h) / pitch) + 1, 0), cap = { left: fits('left', OUT.tight), right: fits('right', OUT.tight) };
  const q = { left: [], right: [] }, over = [], mid = (frame.x + frame.x2) / 2, only = !frame.right ? 'left' : !frame.left ? 'right' : null;
  items.forEach(it => { (q[only || it.side || (it.at.left[0] + it.at.right[0] < 2 * mid ? 'left' : 'right')]).push(it); });
  // A full column hands on the boxes nearest the middle; an input or output keeps its side while there is room.
  for (const [a, b] of [['left', 'right'], ['right', 'left']]) while (q[a].length > cap[a]) {
    const far = q[a].reduce((m, it) => (!!it.side - !!m.side || Math.abs(it.at[b][0] - mid) - Math.abs(m.at[b][0] - mid)) < 0 ? it : m), i = q[a].indexOf(far);
    q[a].splice(i, 1); (q[b].length < cap[b] && !only ? q[b] : over).push(far);
  }
  // Neither column much longer than the other, so none hangs far below the boxes it names (Both, a small map).
  if (!only) for (const [a, b] of [['left', 'right'], ['right', 'left']]) while (q[a].length > q[b].length * 1.3 + 4 && q[b].length < cap[b]) {
    const free = q[a].filter(it => !it.side); if (!free.length) break;
    const far = free.reduce((m, it) => (Math.abs(it.at[b][0] - xOf(b)[0]) < Math.abs(m.at[b][0] - xOf(b)[0]) ? it : m));
    q[a].splice(q[a].indexOf(far), 1); q[b].push(far);
  }
  const rows = [];
  for (const s of ['left', 'right']) {
    const col = q[s].slice().sort((a, b) => a.at[s][1] - b.at[s][1] || a.at[s][0] - b.at[s][0] || (a.id < b.id ? -1 : 1));
    if (!col.length) continue;
    let pitch = OUT.pitch; while (pitch > OUT.tight && fits(s, pitch) < col.length) pitch -= 1;
    // Where each row would sit with the column to itself: rows that meet move apart evenly about their boxes.
    const groups = [];
    col.forEach((it, i) => {
      groups.push({ sum: it.at[s][1] - OUT.h / 2 - i * pitch, n: 1 });
      for (let g = groups.length - 1; g && groups[g - 1].sum / groups[g - 1].n > groups[g].sum / groups[g].n; g--) { groups[g - 1].sum += groups[g].sum; groups[g - 1].n += groups[g].n; groups.pop(); }
    });
    const wants = groups.flatMap(g => Array(g.n).fill(g.sum / g.n)).map((w, i) => w + i * pitch);
    // Rows go down the free runs nearest their boxes, keeping enough rows free below for the rest.
    const rowsAt = slots[s].flatMap(([a, b]) => Array.from({ length: Math.floor((b - a - OUT.h) / pitch) + 1 }, (_, i) => [a + i * pitch, a + i * pitch + (b - a - OUT.h) % pitch])), ys = [];
    let r = 0;
    col.forEach((_, i) => {
      const want = wants[i], last = rowsAt.length - (col.length - i);
      while (r < last && rowsAt[r + 1][0] <= want) r++;
      // A row may slip down by its run's spare height; the row above slipped by no more, so a pitch below it always fits.
      ys[i] = Math.max(rowsAt[r][0], Math.min(rowsAt[r][1], Math.max(want, i ? ys[i - 1] + pitch : want))); r++;
    });
    const edge = s === 'left' ? frame.x + frame.left : frame.x2 - frame.right, line = i => [edge, ys[i] + OUT.h / 2, ...col[i].at[s]];
    for (let again = true, n = 0; again && n < 200; n++) {
      again = false;
      for (let i = 0; i < col.length; i++) for (let j = i + 1; j < col.length; j++) if (crosses(line(i), line(j))) { [col[i], col[j]] = [col[j], col[i]]; again = true; }
    }
    // Then each pointer lands on the spot of its box where it runs behind the fewest names, crossing no other pointer.
    const to = col.map(it => it.at[s]), full = i => [edge, ys[i] + OUT.h / 2, ...to[i]];
    col.forEach((it, i) => {
      const hits = l => texts.reduce((n, b) => n + through(l, b), 0), now = hits(full(i)); if (!now) return;
      let best = [now, 0];
      for (const fx of s === 'left' ? [0, 0.5, 1] : [1, 0.5, 0]) for (const fy of [0, 0.25, 0.5, 0.75, 1]) {
        const p = [it.box.x + 3 + fx * Math.max(0, it.box.w - 6), it.box.y + 3 + fy * Math.max(0, it.box.h - 6)], l = [edge, ys[i] + OUT.h / 2, ...p], n = hits(l), len = Math.hypot(l[2] - l[0], l[3] - l[1]);
        if ((n < best[0] || (n === best[0] && len < best[1])) && !col.some((_, j) => j !== i && crosses(l, full(j)))) { best = [n, len]; to[i] = p; }
      }
    });
    col.forEach((it, i) => rows.push({ item: it, side: s, x: s === 'left' ? edge - it.w : edge, y: ys[i], w: it.w, h: OUT.h, line: full(i) }));
  }
  return { rows, over };
}
