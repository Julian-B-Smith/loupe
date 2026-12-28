// Routes lines round the files instead of through them (Q-050). A line whose plain curve crosses no file keeps that
// curve; any other runs along the gaps the layout leaves: out of its file's side, down the gap beside it, along the gap
// between two rows, down the gap beside the other end, and in. Pure geometry in world units, so a route does not change
// with pan or zoom, and one router serves every frame of a layout.
import { L } from './layout.js';

const HX = L.flowGap / 2, HY = L.rowGap / 2;   // from a file's edge to the middle of the gap beside it, and below it
const SPREAD_X = HX - 6, SPREAD_Y = HY - 2;    // how far lines sharing a gap may spread from its middle, clear of the files
// Costs in world px: a turn; a file run through; one run so close that lines sharing the gap would spread onto it; a
// section's name run through.
const BEND = 30, THROUGH = 1e6, CLOSE = 300, HEADER = 200;
const CROWD = { v: 8, h: 20 };                 // each line already in a gap: a row gap holds fewer apart than the wider one beside a file
const REACH = 40000;                           // the most places the search looks at for one line, so no map can hang a frame

const below = (xs, x) => { let lo = 0, hi = xs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] < x) lo = m + 1; else hi = m; } return lo; }; // how many of sorted xs come before x

// Does a straight piece pass inside a box?
const meets = (x0, y0, x1, y1, r) => {
  let a = 0, b = 1; const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - r.x], [dx, r.x + r.w - x0], [-dy, y0 - r.y], [dy, r.y + r.h - y0]]) { if (p === 0) { if (q <= 0) return false; } else if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p); }
  return b - a > 1e-6;
};

// Boxes by their top edge, so one straight run is tested against the few level with it.
const boxesByTop = list => {
  const s = [...list].sort((a, b) => a.y - b.y), ys = s.map(r => r.y), tall = Math.max(0, ...s.map(r => r.h));
  return (x0, y0, x1, y1, px, py) => { for (let i = below(ys, y0 - tall - py), n = below(ys, y1 + py); i < n; i++) { const r = s[i]; if (r.y + r.h > y0 - py && r.x < x1 + px && r.x + r.w > x0 - px) return true; } return false; };
};

const routers = new WeakMap();
export function routerFor(P) {
  let r = routers.get(P); if (!r) routers.set(P, (r = makeRouter(P)));
  return r;
}

// Has this layout been routed at this zoom?
export const routed = (P, k) => { const r = routers.get(P); return !!(r && r.plan && r.plan.k === k && r.plan.done); };

function makeRouter(P) {
  // What a line must not run through: files, fold rows, ports, and boxes that stand for files.
  const solid = [...Object.values(P.nodes), ...Object.values(P.folds || {}), ...Object.values(P.plates || {}),
    ...Object.values((P.iso && P.iso.ports) || {}), ...Object.values(P.sections).filter(s => s.collapsed), ...(P.lensOut ? [P.lensOut] : [])];
  const heads = Object.values(P.sections).filter(s => !s.collapsed).map(s => ({ x: s.x, y: s.y, w: s.w, h: L.header - 8 }));
  const rows = [...new Set(solid.flatMap(r => [r.y - HY, r.y + r.h + HY]))].sort((a, b) => a - b);
  // The boxes a whole line at this y (or x) meets, kept: a few hundred distinct lines serve every route. How many of them
  // a run meets is then two binary searches: those that start before its end, less those that end before its start.
  const memo = (list, a, b, c, d, grow = 0) => {
    const m = new Map();
    return at => {
      let v = m.get(at); if (v) return v;
      const boxes = list.filter(r => at > r[a] - grow + 0.5 && at < r[a] + r[b] + grow - 0.5);
      m.set(at, (v = { boxes, from: Float64Array.from(boxes, r => r[c]).sort(), to: Float64Array.from(boxes, r => r[c] + r[d]).sort() }));
      return v;
    };
  };
  const count = (v, p, q) => { const lo = p < q ? p : q, hi = p < q ? q : p; return v.from.length && hi > lo ? Math.max(0, below(v.from, hi - 0.5) - below(v.to, lo + 0.5)) : 0; };
  const rowsOf = (list, grow) => memo(list, 'y', 'h', 'x', 'w', grow), colsOf = (list, grow) => memo(list, 'x', 'w', 'y', 'h', grow);
  const solidAtY = rowsOf(solid, 1), solidAtX = colsOf(solid, 1), /* 1: a line along a border is in the way too */ headAtY = rowsOf(heads), headAtX = colsOf(heads), nearY = rowsOf(solid, SPREAD_Y), nearX = colsOf(solid, SPREAD_X);
  const H = (y, x1, x2) => count(solidAtY(y), x1, x2) * THROUGH + count(headAtY(y), x1, x2) * HEADER;
  const channelH = (y, x1, x2) => H(y, x1, x2) + count(nearY(y), x1, x2) * CLOSE;
  const V = (x, y1, y2) => count(solidAtX(x), y1, y2) * THROUGH + count(nearX(x), y1, y2) * CLOSE + count(headAtX(x), y1, y2) * HEADER;

  // Lines already routed this pass, per gap, so later ones prefer an emptier gap: without it dozens took the same
  // shortest way and drew as one thick band. The search below, for the few lines three runs cannot take round, does not
  // count them: it would look at the whole map for each. A pass (`begin`) routes every line of a frame in one order from
  // an empty map, so what is drawn depends on the layout and the zoom alone, never on the frames before it.
  let used = new Map();
  const begin = () => { used = new Map(); };
  const crowd = (o, at, p, q) => { const l = used.get(o + at); if (!l) return 0; const lo = Math.min(p, q), hi = Math.max(p, q); let n = 0; for (let i = 0; i < l.length; i += 2) if (l[i] < hi && l[i + 1] > lo) n++; return n * CROWD[o]; };
  const take = (o, at, p, q) => {
    const lo = Math.min(p, q), hi = Math.max(p, q), k = o + at; let l = used.get(k); if (!l) used.set(k, (l = [])); l.push(lo, hi);
  };
  // The shortest way along the gaps with any number of turns (A* over every gap's crossing points), for a line three
  // runs cannot take round: sections side by side have rows at different heights, so no one row gap spans them.
  let grid = null;
  const makeGrid = () => {
    const xs = [...new Set(solid.flatMap(r => [r.x - HX, r.x + r.w + HX]))].sort((p, q) => p - q), nx = xs.length, ny = rows.length;
    const down = new Float64Array(nx * ny), across = new Float64Array(nx * ny); // cost to the next row, the next column
    xs.forEach((x, i) => { for (let j = 0; j + 1 < ny; j++) down[i * ny + j] = rows[j + 1] - rows[j] + V(x, rows[j], rows[j + 1]); });
    rows.forEach((y, j) => { for (let i = 0; i + 1 < nx; i++) across[i * ny + j] = xs[i + 1] - xs[i] + channelH(y, xs[i], xs[i + 1]); });
    return { xs, nx, ny, down, across, g: new Float64Array(nx * ny * 2), from: new Int32Array(nx * ny * 2), seen: new Int32Array(nx * ny * 2), run: 0 };
  };
  function search(a, b, side, by) {
    const Q = grid || (grid = makeGrid()), { xs, nx, ny, down, across, g, from, seen } = Q, run = ++Q.run;
    const ay = a.y + a.h / 2, rowAt = y => Math.min(ny - 1, below(rows, y));
    const heap = []; // [f, state]; state = place * 2 + (1 when it was reached along a row)
    const push = (f, s) => { let i = heap.length; heap.push([f, s]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= f) break; heap[i] = heap[p]; i = p; } heap[i] = [f, s]; };
    const pop = () => { const top = heap[0], e = heap.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= e[0]) break; heap[i] = heap[c]; i = c; } heap[i] = e; } return top; };
    const ins = [['l', b.x, b.x - HX], ['r', b.x + b.w, b.x + b.w + HX]].filter(q => !side || q[0] === side);
    const g1 = ins[0][2], g2 = ins[ins.length - 1][2];
    const guess = p => Math.abs(rows[p % ny] - by) + Math.min(Math.abs(g1 - xs[(p / ny) | 0]), Math.abs(g2 - xs[(p / ny) | 0]));
    const reach = (s, cost, prev) => { if (seen[s] === run && g[s] <= cost) return; if (cost >= THROUGH) return; seen[s] = run; g[s] = cost; from[s] = prev; push(cost + guess(s >> 1), s); };
    // The nearest gaps outside each side of a box: its own when it is a file, and for a section the next one out.
    const beside = (x, dir) => { const i = below(xs, x - 0.05); return (dir > 0 ? [i, i + 1, i + 2] : [i - 1, i - 2, i - 3]).filter(k => k >= 0 && k < nx && Math.abs(xs[k] - x) > 5); };
    [[a.x + a.w, 1], [a.x, -1]].forEach(([ax, dir]) => beside(ax, dir).forEach(i => {
      const x = xs[i], j = rowAt(ay); [j - 1, j].forEach(k => { if (k >= 0) reach((i * ny + k) * 2, Math.abs(x - ax) + H(ay, ax, x) + Math.abs(rows[k] - ay) + V(x, ay, rows[k]), -1); });
    }));
    const goals = new Map();
    ins.forEach(([sd, bx]) => beside(bx, sd === 'r' ? 1 : -1).forEach(i => { const x = xs[i], j = rowAt(by); [j - 1, j].forEach(k => { if (k >= 0) goals.set(i * ny + k, { side: sd, cost: Math.abs(x - bx) + H(by, x, bx) + Math.abs(rows[k] - by) + V(x, by, rows[k]) }); }); }));
    let best = null, looked = 0;
    while (heap.length && looked++ < REACH) {
      const [f, s] = pop(); if (best && f >= best.cost) break;
      const p = s >> 1, along = s & 1, c = g[s]; if (f > c + guess(p) + 1e-6) continue;
      const goal = goals.get(p); if (goal) { const t = c + goal.cost + (along ? BEND : 0); if (!best || t < best.cost) best = { cost: t, s, side: goal.side }; }
      const i = (p / ny) | 0, j = p % ny;
      if (j + 1 < ny) reach((p + 1) * 2, c + down[p] + (along ? BEND : 0), s);
      if (j) reach((p - 1) * 2, c + down[p - 1] + (along ? BEND : 0), s);
      if (i + 1 < nx) reach((p + ny) * 2 + 1, c + across[p] + (along ? 0 : BEND), s);
      if (i) reach((p - ny) * 2 + 1, c + across[p - ny] + (along ? 0 : BEND), s);
    }
    if (!best) return null;
    const at = []; for (let s = best.s; s >= 0; s = from[s]) at.unshift([xs[((s >> 1) / ny) | 0], rows[(s >> 1) % ny]]);
    const turns = [at[0][0]]; let dir = 'v';
    for (let i = 1; i < at.length; i++) { const d = at[i][0] === at[i - 1][0] ? 'v' : 'h'; if (d !== dir) { turns.push(d === 'h' ? at[i][1] : at[i][0]); dir = d; } }
    if (dir === 'h') turns.push(at[at.length - 1][0]);
    return { cost: best.cost, turns, side: best.side };
  }

  // a, b: the two ends' boxes; by: the height the line lands at on b (or on the collector bar beside it). side: 'l' or 'r' when the line must reach b from that side. Returns the route's turns
  // { turns, side, through }: `turns` alternates x, y, x ... (down a gap, along one, down the next), `through` counts the
  // files it could not avoid. One or three runs serve most lines; the rest take as many as a search needs.
  function route(a, b, side, by) {
    const ay = a.y + a.h / 2;
    let best = null;
    const offer = (cost, r) => { if (!best || cost < best.cost - 1e-6) best = { cost, ...r }; };
    const outs = [[a.x + a.w, a.x + a.w + HX], [a.x, a.x - HX]], ins = [['l', b.x, b.x - HX], ['r', b.x + b.w, b.x + b.w + HX]].filter(q => !side || q[0] === side);
    ins.forEach(([s, bx, x2]) => outs.forEach(([ax, x1]) => {
      // One vertical, in either end's gap.
      [x1, x2].forEach(x => {
        if ((x - ax) * (x1 - ax) < 0 || (x - bx) * (x2 - bx) < 0) return; // it would start back across its own file
        offer((Math.abs(x - ax) > HX + 1 ? 60 * crowd('h', ay, ax, x) : 0) + (Math.abs(x - bx) > HX + 1 ? 60 * crowd('h', by, bx, x) : 0) + Math.abs(x - ax) + Math.abs(x - bx) + Math.abs(by - ay) + 2 * BEND + H(ay, ax, x) + V(x, ay, by) + crowd('v', x, ay, by) + H(by, x, bx), { turns: [x], side: s });
      });
      const base = Math.abs(x1 - ax) + Math.abs(x2 - x1) + Math.abs(x2 - bx) + 4 * BEND + H(ay, ax, x1) + H(by, x2, bx);
      const lo = Math.min(ay, by), hi = Math.max(ay, by);
      for (const cy of rows) {
        const len = base + (hi - lo) + 2 * Math.max(0, lo - cy, cy - hi);
        if (best && len >= best.cost) continue;
        const down = len + V(x1, ay, cy); if (best && down >= best.cost) continue;
        const mid = down + channelH(cy, x1, x2) + V(x2, cy, by); if (best && mid >= best.cost) continue;
        offer(mid + crowd('v', x1, ay, cy) + crowd('h', cy, x1, x2) + crowd('v', x2, cy, by), { turns: [x1, cy, x2], side: s });
      }
    }));
    if (best.cost >= THROUGH) { const far = search(a, b, side, by); if (far && far.cost < best.cost) best = far; }
    best.through = Math.floor(best.cost / THROUGH);
    const ends = [ay, ...best.turns, by]; best.turns.forEach((at, i) => take(i % 2 ? 'h' : 'v', at, ends[i], ends[i + 2]));
    if (Math.abs(best.turns[0] - (a.x + a.w / 2)) > a.w / 2 + HX + 1) take('h', ay, a.x + a.w / 2, best.turns[0]);
    const last = best.turns[best.turns.length - 1]; if (Math.abs(last - (b.x + b.w / 2)) > b.w / 2 + HX + 1) take('h', by, b.x + b.w / 2, last);
    return best;
  }
  // Does a plain cubic (world points) run through a file? Its own two ends count: it starts and stops on their borders, so
  // a point inside one means it doubles back through it (to a collector bar on the far side, say).
  function crosses(p) {
    const lo = Math.min(p[1], p[3], p[5], p[7]), hi = Math.max(p[1], p[3], p[5], p[7]), xl = Math.min(p[0], p[2], p[4], p[6]), xh = Math.max(p[0], p[2], p[4], p[6]);
    const near = solid.filter(r => r.x < xh && r.x + r.w > xl && r.y < hi && r.y + r.h > lo);
    if (!near.length) return false;
    let x0 = p[0], y0 = p[1];
    for (let i = 1; i <= 64; i++) { // 64 straight pieces: on HORDE's longest curve under 1 px from it
      const t = i / 64, c = 1 - t, x = c * c * c * p[0] + 3 * c * c * t * p[2] + 3 * c * t * t * p[4] + t * t * t * p[6], y = c * c * c * p[1] + 3 * c * c * t * p[3] + 3 * c * t * t * p[5] + t * t * t * p[7];
      if (near.some(r => meets(x0, y0, x, y, r))) return true;
      x0 = x; y0 = y;
    }
    return false;
  }
  // A bus line between a box and its rail (o 'v': the rail is the vertical at `at`; 'h': the horizontal). Null when the
  // straight line meets no file. Else the first way round: out of the box's side into the gap beside it, then to a gap
  // between rows and along it to a vertical rail, or straight up or down a gap to a horizontal one. It meets the rail at
  // `meet`, at least `apart` from every other meeting point in `taken` (world units along the rail).
  function toRail(a, o, at, taken, apart, ends) {
    const ay = a.y + a.h / 2, mx = a.x + a.w / 2, free = m => taken.every(t => Math.abs(t - m) >= apart);
    let best = null;
    // Meeting the rail past its `ends` makes it longer: no further than its way is clear.
    const longer = m => { const e = m < ends[0] ? ends[0] : m > ends[1] ? ends[1] : m; return e === m ? 0 : 2 * Math.abs(e - m) + (o === 'v' ? V(at, m, e) : H(at, m, e)); };
    const sides = [[a.x + a.w, a.x + a.w + HX], [a.x, a.x - HX]], offer = (cost, r) => { if (!best || cost < best.cost - 1e-6) best = { cost, ...r }; };
    if (o === 'v') {
      const ax = mx <= at ? a.x + a.w : a.x; if (count(solidAtY(ay), ax, at) === 0) return null;
      sides.forEach(([sx, x1]) => rows.forEach(row => [0, -SPREAD_Y, SPREAD_Y].forEach(d => { const cy = row + d; if (free(cy)) offer(HX + Math.abs(cy - ay) + Math.abs(at - x1) + H(ay, sx, x1) + V(x1, ay, cy) + H(cy, x1, at) + longer(cy), { sx, x1, meet: cy }); })));
    } else {
      const sy = ay <= at ? a.y + a.h : a.y; if (count(solidAtX(mx), sy, at) === 0) return null;
      sides.forEach(([sx, x1]) => [0, -5, 5, -10, 10, -SPREAD_X, SPREAD_X].forEach(d => { const x = x1 + d; if (free(x)) offer(HX + Math.abs(d) + Math.abs(at - ay) + H(ay, sx, x) + V(x, ay, at) + longer(x), { sx, x1: x, meet: x }); }));
    }
    return best && best.cost < THROUGH ? best : null;
  }
  // The clear height around y at this x, for a collector bar: how far up and down it can reach before a box.
  function clearAround(x, y) {
    let lo = -Infinity, hi = Infinity;
    for (const r of solidAtX(x).boxes) { if (r.y + r.h <= y) lo = Math.max(lo, r.y + r.h + 3); else if (r.y >= y) hi = Math.min(hi, r.y - 3); }
    return [lo, hi];
  }
  // How far a run may move sideways from its gap's middle before it meets a file or, along a row, a section's name.
  const ROOM_X = 60, ROOM_Y = 16, wideX = colsOf(solid, ROOM_X), wideY = rowsOf([...solid, ...heads.map(h => ({ ...h, y: h.y + 6, h: h.h - 12 }))], ROOM_Y);
  function slack(o, at, lo, hi) {
    const [p, s1, q, s2, list, max] = o === 'v' ? ['x', 'w', 'y', 'h', wideX(at).boxes, ROOM_X] : ['y', 'h', 'x', 'w', wideY(at).boxes, ROOM_Y];
    let down = -max, up = max;
    for (const r of list) if (r[q] < hi + HY && r[q] + r[s2] > lo - HY) { if (r[p] + r[s1] <= at + 0.5) down = Math.max(down, Math.min(0, r[p] + r[s1] + 2 - at)); else if (r[p] >= at - 0.5) up = Math.min(up, Math.max(0, r[p] - 2 - at)); }
    return [down, up];
  }
  // Do straight runs through these points meet a file, or run along its border? A run may end on one.
  const boxAt = boxesByTop(solid);
  function hits(pts) {
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
      if (boxAt(x0, y0, x1, y1, x0 === x1 ? 0.3 : -0.3, y0 === y1 ? 0.3 : -0.3)) return true;
    }
    return false;
  }
  // Would turns of this radius cut the corner of a file inside them?
  function clips(pts, radius) {
    for (let i = 1; i < pts.length - 1; i++) {
      const [p, q, r] = [pts[i - 1], pts[i], pts[i + 1]], d1 = Math.hypot(q.x - p.x, q.y - p.y), d2 = Math.hypot(r.x - q.x, r.y - q.y), c = Math.min(radius, d1 / 2, d2 / 2); if (!d1 || !d2) continue;
      for (const t of [0.25, 0.5, 0.75]) { const u = (1 - t) * (1 - t) * c, w = t * t * c, x = q.x - (q.x - p.x) / d1 * u + (r.x - q.x) / d2 * w, y = q.y - (q.y - p.y) / d1 * u + (r.y - q.y) / d2 * w; if (boxAt(x, y, x, y, 0.3, 0.3)) return true; }
    }
    return false;
  }
  return { begin, route, crosses, toRail, slack, clearAround, hits, clips };
}

// Lines that share a gap get a track each, as near its middle as leaves `want` between them, using what clear room the
// gap has; a gap too full for that spaces them as evenly as it can. Every gap is settled together, since two gaps side by
// side can reach into the same room. `segs`: one entry per run along a gap, { line, at, lo, hi, o: 'v' | 'h', slack:
// [least, most], set(offset) }, taken in an order that does not depend on how they came; `fixed` runs (a line's long way out of
// its file, or into the other) cannot move, so they are placed first.
export function spreadTracks(segs, want) {
  const placed = { v: new Map(), h: new Map() }, CELL = 64;
  segs.sort((a, b) => !!b.fixed - !!a.fixed || a.at - b.at || a.lo - b.lo || a.hi - b.hi || (a.line < b.line ? -1 : 1)).forEach(s => {
    const near = [], P = placed[s.o], c0 = Math.floor((s.at + s.slack[0] - want) / CELL), c1 = Math.floor((s.at + s.slack[1] + want) / CELL);
    for (let c = c0; c <= c1; c++) (P.get(c) || []).forEach(q => { if (q.lo < s.hi && q.hi > s.lo) near.push(q.pos); });
    near.sort((a, b) => a - b);
    // The free places: the middle itself, `want` beside each line there, and halfway between each two.
    const lo = s.at + s.slack[0], hi = s.at + s.slack[1], cands = [s.at, lo, hi];
    near.forEach((x, i) => { cands.push(x - want, x + want); if (i) cands.push((x + near[i - 1]) / 2); });
    let best = s.at, bestGap = -1, bestOff = 0;
    for (const x of cands) {
      if (x < lo || x > hi) continue;
      const i = below(near, x), gap = Math.min(want, i < near.length ? near[i] - x : want, i ? x - near[i - 1] : want);
      const off = Math.abs(x - s.at); if (gap > bestGap + 1e-6 || (gap > bestGap - 1e-6 && off < bestOff - 1e-6)) { best = x; bestGap = gap; bestOff = off; }
    }
    const cell = Math.floor(best / CELL); (P.get(cell) || P.set(cell, []).get(cell)).push({ pos: best, lo: s.lo, hi: s.hi });
    s.set(best - s.at);
  });
}

// The path through a list of points, turning in small arcs. A quadratic per turn, straight runs between.
export function bentPath(pts, radius) {
  const f = n => String(Math.round(n * 10) / 10), out = [`M${f(pts[0].x)} ${f(pts[0].y)}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], q = pts[i], r = pts[i + 1], d1 = Math.hypot(q.x - p.x, q.y - p.y), d2 = Math.hypot(r.x - q.x, r.y - q.y);
    const c = Math.min(radius, d1 / 2, d2 / 2); if (c < 0.5) { out.push(`L${f(q.x)} ${f(q.y)}`); continue; }
    out.push(`L${f(q.x - (q.x - p.x) / d1 * c)} ${f(q.y - (q.y - p.y) / d1 * c)}`, `Q${f(q.x)} ${f(q.y)} ${f(q.x + (r.x - q.x) / d2 * c)} ${f(q.y + (r.y - q.y) / d2 * c)}`);
  }
  const e = pts[pts.length - 1]; out.push(`L${f(e.x)} ${f(e.y)}`);
  return out.join('');
}
