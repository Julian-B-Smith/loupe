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

const routers = new WeakMap();
export function routerFor(P) {
  let r = routers.get(P); if (!r) routers.set(P, (r = makeRouter(P)));
  return r;
}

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
  const below = (xs, x) => { let lo = 0, hi = xs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] < x) lo = m + 1; else hi = m; } return lo; };
  const count = (v, p, q) => { const lo = p < q ? p : q, hi = p < q ? q : p; return v.from.length && hi > lo ? Math.max(0, below(v.from, hi - 0.5) - below(v.to, lo + 0.5)) : 0; };
  const rowsOf = (list, grow) => memo(list, 'y', 'h', 'x', 'w', grow), colsOf = (list, grow) => memo(list, 'x', 'w', 'y', 'h', grow);
  const solidAtY = rowsOf(solid), solidAtX = colsOf(solid), headAtY = rowsOf(heads), headAtX = colsOf(heads), nearY = rowsOf(solid, SPREAD_Y), nearX = colsOf(solid, SPREAD_X);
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
  function search(a, b, side, reachB) {
    const Q = grid || (grid = makeGrid()), { xs, nx, ny, down, across, g, from, seen } = Q, run = ++Q.run;
    const ay = a.y + a.h / 2, by = b.y + b.h / 2, rowAt = y => Math.min(ny - 1, below(rows, y));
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
    ins.forEach(([sd, bx]) => beside(bx, sd === 'r' ? 1 : -1).forEach(i => { const x = xs[i], j = rowAt(by); [j - 1, j].forEach(k => { if (k >= 0) goals.set(i * ny + k, { side: sd, cost: Math.abs(x - bx) + inBand(by, reachB, x, bx) + Math.abs(rows[k] - by) + V(x, by, rows[k]) }); }); }));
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

  // Lines into one end land spread over `reach` either side of its middle (render.js, arrivals), so the last run is
  // checked as a band that high, not as one line.
  const bands = new Map();
  const inBand = (y, reach, x1, x2) => { let m = bands.get(reach); if (!m) bands.set(reach, (m = rowsOf(solid, reach))); return count(m(y), x1, x2) * THROUGH; };
  // a, b: the two ends' boxes. side: 'l' or 'r' when the line must reach b from that side. Returns the route's turns
  // { turns, side, through }: `turns` alternates x, y, x ... (down a gap, along one, down the next), `through` counts the
  // files it could not avoid. One or three runs serve most lines; the rest take as many as a search needs.
  function route(a, b, side, reach = 0) {
    const ay = a.y + a.h / 2, by = b.y + b.h / 2;
    let best = null;
    const offer = (cost, r) => { if (!best || cost < best.cost - 1e-6) best = { cost, ...r }; };
    const outs = [[a.x + a.w, a.x + a.w + HX], [a.x, a.x - HX]], ins = [['l', b.x, b.x - HX], ['r', b.x + b.w, b.x + b.w + HX]].filter(q => !side || q[0] === side);
    ins.forEach(([s, bx, x2]) => outs.forEach(([ax, x1]) => {
      // One vertical, in either end's gap.
      [x1, x2].forEach(x => {
        if ((x - ax) * (x1 - ax) < 0 || (x - bx) * (x2 - bx) < 0) return; // it would start back across its own file
        offer(Math.abs(x - ax) + Math.abs(x - bx) + Math.abs(by - ay) + 2 * BEND + H(ay, ax, x) + V(x, ay, by) + crowd('v', x, ay, by) + H(by, x, bx) + (Math.abs(x - bx) > HX + 0.5 ? inBand(by, reach, x, bx) : 0), { turns: [x], side: s });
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
    if (best.cost >= THROUGH) { const far = search(a, b, side, reach); if (far && far.cost < best.cost) best = far; }
    best.through = Math.floor(best.cost / THROUGH);
    const ends = [ay, ...best.turns, by]; best.turns.forEach((at, i) => take(i % 2 ? 'h' : 'v', at, ends[i], ends[i + 2]));
    return best;
  }
  // Does a plain cubic (world points) run through a file? Its own two ends count: it starts and stops on their borders, so
  // a point inside one means it doubles back through it (to a collector bar on the far side, say).
  function crosses(p) {
    const lo = Math.min(p[1], p[3], p[5], p[7]), hi = Math.max(p[1], p[3], p[5], p[7]), xl = Math.min(p[0], p[2], p[4], p[6]), xh = Math.max(p[0], p[2], p[4], p[6]);
    const near = solid.filter(r => r.x < xh && r.x + r.w > xl && r.y < hi && r.y + r.h > lo);
    if (!near.length) return false;
    const steps = Math.min(400, Math.ceil((xh - xl + hi - lo) / 3)); // every 3 px or so: a corner cut is still a file crossed
    for (let i = 1; i < steps; i++) {
      const t = i / steps, c = 1 - t, x = c * c * c * p[0] + 3 * c * c * t * p[2] + 3 * c * t * t * p[4] + t * t * t * p[6], y = c * c * c * p[1] + 3 * c * c * t * p[3] + 3 * c * t * t * p[5] + t * t * t * p[7];
      if (near.some(r => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h)) return true;
    }
    return false;
  }
  // A bus line between a box and its rail (o 'v': the rail is the vertical at `at`; 'h': the horizontal). Null when the
  // straight line meets no file. Else the first way round: out of the box's side into the gap beside it, then to a gap
  // between rows and along it to a vertical rail, or straight up or down a gap to a horizontal one. It meets the rail at
  // `meet`, at least `apart` from every other meeting point in `taken` (world units along the rail).
  function toRail(a, o, at, taken, apart) {
    const ay = a.y + a.h / 2, mx = a.x + a.w / 2, free = m => taken.every(t => Math.abs(t - m) >= apart);
    let best = null;
    const sides = [[a.x + a.w, a.x + a.w + HX], [a.x, a.x - HX]], offer = (cost, r) => { if (!best || cost < best.cost - 1e-6) best = { cost, ...r }; };
    if (o === 'v') {
      const ax = mx <= at ? a.x + a.w : a.x; if (count(solidAtY(ay), ax, at) === 0) return null;
      sides.forEach(([sx, x1]) => rows.forEach(row => [0, -SPREAD_Y, SPREAD_Y].forEach(d => { const cy = row + d; if (free(cy)) offer(HX + Math.abs(cy - ay) + Math.abs(at - x1) + H(ay, sx, x1) + V(x1, ay, cy) + H(cy, x1, at), { sx, x1, meet: cy }); })));
    } else {
      const sy = ay <= at ? a.y + a.h : a.y; if (count(solidAtX(mx), sy, at) === 0) return null;
      sides.forEach(([sx, x1]) => [0, -5, 5, -10, 10, -SPREAD_X, SPREAD_X].forEach(d => { const x = x1 + d; if (free(x)) offer(HX + Math.abs(d) + Math.abs(at - ay) + H(ay, sx, x) + V(x, ay, at), { sx, x1: x, meet: x }); }));
    }
    return best && best.cost < THROUGH ? best : null;
  }
  // How far a run may move sideways from its gap's middle before it meets a file.
  function slack(o, at, lo, hi) {
    const [p, s1, q, s2, list, max] = o === 'v' ? ['x', 'w', 'y', 'h', nearX(at).boxes, SPREAD_X] : ['y', 'h', 'x', 'w', nearY(at).boxes, SPREAD_Y];
    let down = -max, up = max;
    for (const r of list) if (r[q] < hi && r[q] + r[s2] > lo) { if (r[p] + r[s1] <= at + 0.5) down = Math.max(down, Math.min(0, r[p] + r[s1] + 2 - at)); else if (r[p] >= at - 0.5) up = Math.min(up, Math.max(0, r[p] - 2 - at)); }
    return [down, up];
  }
  return { begin, route, crosses, toRail, slack };
}

// Lines that share a gap get a track each, spread about its middle, so each can still be followed. `segs`: one entry per
// run along a gap, { line, at, lo, hi, o: 'v' | 'h', slack: [least, most], set(offset) }. Order is by where a run starts, so it is stable.
export function spreadTracks(segs) {
  const by = new Map();
  segs.forEach(s => { const k = s.o + Math.round(s.at); (by.get(k) || by.set(k, []).get(k)).push(s); });
  by.forEach(list => {
    list.sort((a, b) => a.lo - b.lo || a.hi - b.hi || (a.line < b.line ? -1 : 1));
    const ends = [];
    list.forEach(s => { let t = ends.findIndex(e => e < s.lo - 1); if (t < 0) t = ends.length; ends[t] = s.hi; s.track = t; });
    const room = list[0].o === 'v' ? SPREAD_X : SPREAD_Y, step = Math.min(list[0].o === 'v' ? 5 : 3, ends.length > 1 ? 2 * room / (ends.length - 1) : 0);
    list.forEach(s => s.set(Math.max(s.slack[0], Math.min(s.slack[1], (s.track - (ends.length - 1) / 2) * step))));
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
