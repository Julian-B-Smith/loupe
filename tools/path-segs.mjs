// An SVG path as drawn, as short straight segments [x0, y0, x1, y1]: what the geometry tests measure lines by (Q-050).
export const pathSegs = (d) => {
  const out = []; let x = 0, y = 0;
  const go = (a, b) => { out.push([x, y, a, b]); x = a; y = b; };
  for (const m of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (m[2].match(/-?[\d.]+/g) || []).map(Number), k = m[1];
    if (k === 'M') [x, y] = n; else if (k === 'H') go(n[0], y); else if (k === 'V') go(x, n[0]); else if (k === 'L') go(n[0], n[1]);
    else if (k === 'C') { const p = [x, y, ...n]; for (let i = 1; i <= 50; i++) { const t = i / 50, c = 1 - t; go(c * c * c * p[0] + 3 * c * c * t * p[2] + 3 * c * t * t * p[4] + t * t * t * p[6], c * c * c * p[1] + 3 * c * c * t * p[3] + 3 * c * t * t * p[5] + t * t * t * p[7]); } }
    else if (k === 'Q') { const p = [x, y, ...n]; for (let i = 1; i <= 6; i++) { const t = i / 6, c = 1 - t; go(c * c * p[0] + 2 * c * t * p[2] + t * t * p[4], c * c * p[1] + 2 * c * t * p[3] + t * t * p[5]); } }
    else throw new Error('path command not measured: ' + k); // never skipped: an unmeasured line would pass every check
  }
  return out;
};
// Does a segment pass inside a box (by more than `edge` px, so a line may end on its border)?
export const segIn = ([x0, y0, x1, y1], r, edge = 0.5) => {
  let t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - r.x - edge], [dx, r.x + r.w - edge - x0], [-dy, y0 - r.y - edge], [dy, r.y + r.h - edge - y0]]) {
    if (p === 0) { if (q <= 0) return false; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
  }
  return t1 - t0 > 1e-6;
};
