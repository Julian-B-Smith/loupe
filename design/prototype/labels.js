// Names that do not fit in their box go beside the map, each tied to its box by a pointer line (Q-051; Julian,
// 2026-12-26: "each visible box always has a visible label even if they need to be connected to pointer lines").
// Pure geometry, no DOM: render.js says which boxes need a name and draws what comes back.
export const OUT = { line: 13, gap: 5, char: 7.2, pad: 8, edge: 8, share: 0.4, keep: 0.75, min: 84, few: 10, rest: 38 }; // rest: the fit's margins beside one column and the map (render.js fitB)

// The columns' widths. They depend on the pane, the layout and the zoom, never on the pan, so nothing jumps as the map is
// dragged. Together they take at most `share` of the pane, and `mapW` (the least the fitted map may keep) is left alone:
// a phone's columns once squeezed the map to 24 px. longest: characters of the longest name; count: how many need one.
// H: a pane where two columns could not hold them all keeps its map whole instead, and says how many names wait for a zoom.
export function columns({ W, H = Infinity, count, longest, mapW = 0, both = false }) {
  if (!count || count * OUT.line > 2 * H) return { left: 0, right: 0 };
  const room = Math.max(OUT.min, Math.min(W * OUT.share, W - mapW - OUT.rest)), want = longest * OUT.char + OUT.pad + OUT.edge;
  const two = (both || count > OUT.few) && room / 2 >= OUT.min, w = Math.min(want, two ? room / 2 : room);
  return { left: w, right: two ? w : 0 };
}

// A name in lines of at most n characters, broken at its spaces; null when one word is longer than that.
export function wrap(text, n) {
  const lines = [];
  for (const word of text.split(' ')) {
    if (word.length > n) return null;
    const l = lines.length - 1;
    if (l >= 0 && lines[l].length + 1 + word.length <= n) lines[l] += ' ' + word; else lines.push(word);
  }
  return lines;
}

const turn = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
export const crosses = ([a, b, c, d], [e, f, g, h]) => turn(a, b, c, d, e, f) * turn(a, b, c, d, g, h) < 0 && turn(e, f, g, h, a, b) * turn(e, f, g, h, c, d) < 0;
export function through([x1, y1, x2, y2], b) { // a segment against a box, by slabs
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[x1, x2 - x1, b.x, b.x + b.w], [y1, y2 - y1, b.y, b.y + b.h]]) {
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; continue; }
    const a = (lo - p) / d, c = (hi - p) / d; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  }
  return t0 < t1;
}

// items: { id, text, box, area, at: { left: [x, y], right: [x, y] } } (box: the part of the box on screen; at: where the
// pointer lands by choice, from each side, never past the box's middle; area: the smallest go first when room runs out).
// frame: { x, x2, left, right, span: { left: [y, y2], right: [y, y2] } }: the pane, each column's width (0: none) and the
// height the page's own controls leave it.
// texts: boxes of the names and counts on the map: no row lies on one, and a pointer lands where it runs behind fewest.
// keepOff: other spots no row may stand on. Returns rows { item, side, lines, x, y, w, h, line } and `over`, the items
// there was no room for.
export function placeOutside(items, frame, texts = [], keepOff = []) {
  const xOf = s => (s === 'left' ? [frame.x, frame.x + frame.left] : [frame.x2 - frame.right, frame.x2]), over = [], runs = {};
  // The free runs of a column, clear of every text already standing there.
  for (const s of ['left', 'right']) {
    const [x, x2] = xOf(s), [y, y2] = frame.span[s]; let from = y; runs[s] = [];
    if (x2 > x) {
      texts.concat(keepOff).filter(b => b.x < x2 && x < b.x + b.w).sort((a, b) => a.y - b.y).forEach(b => { if (b.y - 1 > from) runs[s].push([from, Math.min(b.y - 1, y2)]); from = Math.max(from, b.y + b.h + 1); });
      if (from < y2) runs[s].push([from, y2]);
    }
  }
  const chars = Math.floor((Math.max(frame.left, frame.right) - OUT.pad) / OUT.char);
  const mid = it => it.box.x + it.box.w / 2;
  let all = [];
  items.forEach(it => { const lines = wrap(it.text, chars); if (lines) all.push({ it, lines, h: lines.length * OUT.line }); else over.push(it); });
  const down = (s, y, h) => { for (const [a, b] of runs[s]) if (Math.max(a, y) + h <= b) return Math.max(a, y); return Infinity; };
  const up = (s, y, h) => { for (let i = runs[s].length - 1; i >= 0; i--) { const [a, b] = runs[s][i], p = Math.min(y, b - h); if (p >= a) return p; } return -Infinity; };
  const inOrder = (s, list) => list.slice().sort((a, b) => a.it.at[s][1] - b.it.at[s][1] || a.it.at[s][0] - b.it.at[s][0] || (a.it.id < b.it.id ? -1 : 1));
  // The lowest each row may stand with all those under it still on the column; null when they do not all fit.
  const latest = (s, col, gap) => { const l = []; let y = Infinity; for (let i = col.length - 1; i >= 0; i--) { y = up(s, y - col[i].h - (i < col.length - 1 ? gap : 0), col[i].h); if (y === -Infinity) return null; l[i] = y; } return l; };
  const fits = (s, list) => !list.length || !!latest(s, inOrder(s, list), 0);
  // Left takes the boxes whose middles lie leftmost, right the rest. A pointer stays on its own side of its box's middle,
  // so one from the left can never cross one from the right.
  all.sort((a, b) => mid(a.it) - mid(b.it) || (a.it.id < b.it.id ? -1 : 1));
  let cut = 0;
  for (;;) {
    const n = all.length; if (!n) break;
    let lo = 0, hi = n; // the cuts both columns can take
    while (lo < n && !fits('right', all.slice(lo))) lo++;
    while (hi > 0 && !fits('left', all.slice(0, hi))) hi--;
    if (lo <= hi) {
      const half = all.findIndex(q => mid(q.it) > (frame.x + frame.x2) / 2), near = half < 0 ? n : half;
      // Near the pane's middle, but neither column much longer than the other: none hangs far below the boxes it names.
      cut = Math.max(lo, Math.min(hi, frame.left && frame.right ? Math.max(Math.floor(n * 0.4), Math.min(Math.ceil(n * 0.6), near)) : frame.left ? n : 0)); break;
    }
    const small = all.reduce((m, q) => (q.it.area < m.it.area ? q : m)); over.push(small.it); all = all.filter(q => q !== small);
  }
  const rows = [];
  for (const [s, list] of [['left', all.slice(0, cut)], ['right', all.slice(cut)]]) {
    if (!list.length) continue;
    const col = inOrder(s, list), edge = xOf(s)[s === 'left' ? 1 : 0];
    let gap = OUT.gap, last; while (!(last = latest(s, col, gap))) gap = Math.max(0, gap - 1);
    // Where each row would sit with the column to itself (rows that meet move apart evenly about their boxes), then down
    // the free runs from there.
    const ys = [], settle = () => {
      const tops = [], groups = []; let sum = 0;
      last = latest(s, col, gap); if (!last) return false;
      col.forEach(q => { tops.push(sum); sum += q.h + gap; });
      col.forEach((q, i) => {
        groups.push({ sum: q.it.at[s][1] - q.h / 2 - tops[i], n: 1 });
        for (let g = groups.length - 1; g && groups[g - 1].sum / groups[g - 1].n > groups[g].sum / groups[g].n; g--) { groups[g - 1].sum += groups[g].sum; groups[g - 1].n += groups[g].n; groups.pop(); }
      });
      const want = groups.flatMap(g => Array(g.n).fill(g.sum / g.n)).map((w, i) => w + tops[i]);
      col.forEach((q, i) => { ys[i] = Math.min(last[i], down(s, Math.max(want[i], i ? ys[i - 1] + col[i - 1].h + gap : -Infinity), q.h)); });
      return true;
    };
    settle();
    // Straight pointers from one column can be untangled by swapping the rows of a crossing pair: each swap shortens the
    // total length (all but exactly, where rows differ in height), so it ends; the count is a backstop.
    const to = col.map(q => q.it.at[s]), line = i => [edge, ys[i] + col[i].h / 2, ...to[i]];
    const swap = (i, j) => { [col[i], col[j]] = [col[j], col[i]]; [to[i], to[j]] = [to[j], to[i]]; };
    for (let again = true, n = 0; again && n < 300; n++) {
      again = false;
      for (let i = 0; i < col.length && !again; i++) for (let j = i + 1; j < col.length && !again; j++) if (crosses(line(i), line(j))) { swap(i, j); if (settle()) again = true; else { swap(i, j); settle(); } }
    }
    // Then each pointer lands on the spot of its box, on its own side of the middle, where it crosses no other and runs
    // behind the fewest names.
    for (let n = 0; n < 2; n++) col.forEach((q, i) => {
      const b = q.it.box, score = l => [col.reduce((c, _, j) => c + (j !== i && crosses(l, line(j))), 0), texts.reduce((c, t) => c + through(l, t), 0), Math.hypot(l[2] - l[0], l[3] - l[1])];
      const less = (a, c) => a[0] - c[0] || a[1] - c[1] || a[2] - c[2];
      let best = score(line(i)); if (!best[0] && !best[1]) return;
      for (const fx of [0, 0.25, 0.5]) for (const fy of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
        const inX = Math.min(3, b.w / 2), inY = Math.min(3, b.h / 2), x = inX + fx * (b.w - 2 * inX);
        const p = [s === 'left' ? b.x + x : b.x + b.w - x, b.y + inY + fy * (b.h - 2 * inY)], c = score([edge, ys[i] + q.h / 2, ...p]);
        if (less(c, best) < 0) { best = c; to[i] = p; }
      }
    });
    // Rows too tall and too packed to untangle: the smaller box of a crossing pair waits for a zoom, and is counted.
    const gone = new Set();
    col.forEach((q, i) => { for (let j = i + 1; j < col.length; j++) if (!gone.has(i) && !gone.has(j) && crosses(line(i), line(j))) gone.add(q.it.area < col[j].it.area ? i : j); });
    col.forEach((q, i) => { if (gone.has(i)) { over.push(q.it); return; } const w = Math.max(...q.lines.map(l => l.length)) * OUT.char + OUT.pad; rows.push({ item: q.it, side: s, lines: q.lines, x: s === 'left' ? edge - w : edge, y: ys[i], w, h: q.h, line: line(i) }); });
  }
  return { rows, over };
}
