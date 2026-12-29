// render(container, data, state) draws the map and returns the element map.
// Draws in screen space: boxes scale with zoom, strokes and text stay a fixed size.
// No structural decisions here: grouping, bundling and membership come from view.json via layout().
import { layout, L, hubPlacement } from './layout.js';
import { routerFor, routed, bentPath } from './route.js';
import { settleTracks, joinNear, sharedStretches, tracksIn, TRACK } from './merge.js';
import { counterflow, conformity } from './standins.js';
import { diffKindOf, diffBoxText } from './inspect.js';
import { matrixPartition, MX } from './matrix.js';
import { elementFiles, selectionFiles } from './split.js';
import { stem, uniqueLabels } from './snapshot.js';
import { SPECS } from './specs.js';
import { placeOutside, columns, OUT } from './labels.js';
import { nodeName, isUnread, UNREAD } from './declared.js';

export const SPEC = {
  dash: { static: 'none', config: '10 4', runtime: '0.1 3.6', annotated: '9 3 1.5 3', inferred: '4 3.5', gap: '2 4' },
  cap: { runtime: 'round' },
  slot: { role: { audio: 3, param: 4, mod: 5 }, kind: { call: 1, instantiate: 1, include: 2, import: 2, inherit: 2, audio: 3, test: 6, data: 7, config: 7, reference: 8 } },
  glyph: { role: { audio: 'arrow-filled', mod: 'arrow-filled', param: 'dot' }, kind: { call: 'arrow-filled', instantiate: 'arrow-filled', include: 'arrow-hollow', import: 'arrow-hollow', inherit: 'arrow-hollow', test: 'arrow-hollow', data: 'dot', config: 'dot', reference: 'dot' } },
  lod: [{ name: 'overview', maxScale: 0.32 }, { name: 'structure', maxScale: 0.6 }, { name: 'detail', maxScale: null }],
  motion: { duration: 600, maxTotal: 900, crossFadeAbove: 300 },
  node: { inset: 8 }
};
// A provenance's dash. `declared` lives in the edge spec block, not in SPEC.dash: the matrix sizes its marks from that
// table's longest period (DASH_PERIOD), and adding a 22 px period there would change every crawl's matrix (Q-038).
export const provDash = p => SPEC.dash[p] ?? SPECS.edge.dashes[p] ?? 'none';
// Q-040 (Julian, 2026-11-06): a bundle is never drawn as more certain than its weakest edge, so a bundle of mixed
// provenance takes the dash of its least-trusted edge. Before, it drew as `static` (solid): an overlay `inferred` edge
// folded with declared ones made a solid line on a graph with no crawled edge at all. Least trusted first; a provenance
// outside the list (the schema allows none) ranks below them all.
export const TRUST = ['inferred', 'annotated', 'runtime', 'declared', 'config', 'static'];
const byTrust = (a, b) => TRUST.indexOf(a) - TRUST.indexOf(b) || (a < b ? -1 : 1);
export const leastTrusted = provs => [...provs].sort(byTrust)[0];
// "3 declared · 1 inferred", least trusted first; the counts add up to the bundle's total.
export const provCounts = edges => {
  const n = {}; edges.forEach(e => { n[e.provenance] = (n[e.provenance] || 0) + 1; });
  return Object.keys(n).sort(byTrust).map(p => `${n[p]} ${p}`).join(' · ');
};
export const MIXED_NOTE = 'a bundle of mixed provenance is drawn as its least-trusted edge';
export const SHARED_NOTE = 'one line for several edges in a full gap; striped when their colours differ; point at it to read what it holds';
export const slotOf = e => SPEC.slot.role[e.role] || SPEC.slot.kind[e.kind] || 8;

// How each node kind looks (node loupe-spec v3, ROADMAP Q-019). One place, used by nodes, isolate ports and the key,
// so they cannot drift apart (critic: isolate ports drew a missing file as an existing one). Kinds differ at every
// zoom by body (shape, fill, dash); a missing node's reason is a chip at detail zoom (Julian, 2026-10-17).
// Token names only: the caller wraps them in var(--loupe-*).
// Every reason in schema/graph.schema.json needs its own entry (render.test.mjs reads the enum): the fallback once
// told a reader that a tracked binary was missing (Q-047). `name` replaces the kind's words in the key.
const MISSING_CHIP = { generated: 'generated', unknown: 'not found', sibling: 'sibling', external: 'external', binary: 'binary' };
export function kindStyle(n) {
  const kind = (n && n.kind) || 'file', reason = n && n.missing && n.missing.reason;
  switch (kind) {
    case 'target': return { kind, fill: 'surface-group', stroke: 'ink-muted', dash: 'none', pill: true, ink: 'ink', chip: 'target', title: 'A build target' };
    case 'missing': return { kind, fill: 'surface-canvas', stroke: 'ink-faint', dash: SPEC.dash.gap, pill: false, ink: 'ink-muted', chip: MISSING_CHIP[reason] || 'missing',
      ...(isUnread(n) ? { name: UNREAD, title: `A binary file the code names: ${UNREAD}` }
        : { title: 'Referenced by the code, not in the tree: ' + (MISSING_CHIP[reason] || 'missing') }) };
    case 'external': return { kind, fill: 'surface-group-nested', stroke: 'ink-muted', dash: SPEC.dash.gap, pill: false, ink: 'ink-muted', chip: 'package', title: 'A package outside the repo' };
    case 'artifact': return { kind, fill: 'surface-group-nested', stroke: 'rule', dash: 'none', pill: false, ink: 'ink', chip: 'artifact', title: 'A set of files the code reads as a whole (in the tree)' };
    case 'block': return { kind, fill: 'surface-node', stroke: 'rule', dash: 'none', pill: false, ink: 'ink', chip: null, title: 'A declared block (not a file)' };
    case 'slot': return { kind, fill: 'surface-node', stroke: 'ink-muted', dash: SPEC.dash.gap, pill: false, ink: 'ink-muted', chip: 'slot', title: 'A declared slot: reserved, not built' };
    case 'symbol': return { kind, fill: 'surface-node', stroke: 'rule', dash: 'none', pill: false, ink: 'ink', chip: 'symbol', title: 'A symbol inside a file' };
    default: return { kind: 'file', fill: 'surface-node', stroke: 'rule', dash: 'none', pill: false, ink: 'ink', chip: null, title: 'A file' };
  }
}
// Body rect attributes for a kind (shared by nodes, ports and diff tints, so a tint never overflows a pill).
export const bodyShape = ks => ks.pill ? `rx="4" style="rx:var(--loupe-radius-pill);` : `rx="4" style="`;
// Labels are cut in the middle, keeping the start and the distinguishing end (Julian, 2026-10-17: unique at detail
// zoom). An end-cut made "HYPERSAW-impl" and "HYPERSAW_auv2" both read "HYPERSAW…" on the HORDE crawl.
// When two labels of one kind still cut to the same text (dated names share both ends: "2026-09-18-…-audit.md"),
// show what differs instead: drop the prefix the clashing labels share and cut the rest at its end.
export function distinctCuts(labels, n) {
  const out = labels.map(l => fitMid(l, n, 1));
  // Repeat on whatever still clashes: a smaller clashing group shares a longer prefix, so each pass shows more of
  // what differs. Ends when nothing clashes or a pass changes nothing (identical within n characters).
  for (let pass = 0; pass < 8; pass++) {
    const groups = new Map(); out.forEach((c, i) => { if (c && c !== labels[i]) (groups.get(c) || groups.set(c, []).get(c)).push(i); });
    let changed = false;
    for (const idx of groups.values()) {
      if (idx.length < 2 || new Set(idx.map(i => labels[i])).size < 2) continue;
      const ls = idx.map(i => labels[i]);
      let p = 0; while (ls.every(l => l[p] !== undefined && l[p] === ls[0][p])) p++;
      p = Math.max(0, p - 2); // two characters of context
      idx.forEach(i => { const rest = labels[i].slice(p), t = '…' + (rest.length <= n - 1 ? rest : rest.slice(0, n - 2) + '…'); if (t !== out[i]) { out[i] = t; changed = true; } });
    }
    if (!changed) break;
  }
  return out;
}
// A label that fits whole is never cut, however short the room (stress case wide-hub: "UI" read "U…").
export const fitMid = (s, px, cw) => { const n = Math.floor(px / cw); if (s.length <= n) return s; if (n < 3) return ''; const head = Math.ceil((n - 1) / 2), tail = n - 1 - head; return s.slice(0, head) + '…' + (tail ? s.slice(-tail) : ''); };
export const glyphOf = e => SPEC.glyph.role[e.role] || SPEC.glyph.kind[e.kind] || 'arrow-filled';
export const lodFor = k => (SPEC.lod.find(l => l.maxScale != null && k < l.maxScale) || SPEC.lod[SPEC.lod.length - 1]).name;

const NS = 'http://www.w3.org/2000/svg';
const v = n => `var(--loupe-${n})`;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => { const c = 1 - t; return 1 - c * c * c * (1 - 0.6 * t); };
const mid = r => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const f1 = n => Math.round(n * 10) / 10;

let CW = 0;
function charW() {
  if (CW) return CW;
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '500 11px "Martian Mono"';
  const w = ctx.measureText('abcdefghijklmnopqrstuvwxyz_').width / 27;
  if (document.fonts && document.fonts.check('500 11px "Martian Mono"')) CW = w;
  return w || 7.2;
}
const fit = (s, px, cw) => { const n = Math.floor(px / cw); return s.length <= n ? s : n < 3 ? '' : s.slice(0, n - 1) + '…'; };

const caches = new WeakMap();
function memo(data, key, fn) {
  let c = caches.get(data); if (!c) caches.set(data, (c = {}));
  return c[key] || (c[key] = fn());
}
function getLayout(data, state, view) {
  const key = ['L', view, (state.collapsed || []).join(','), hubPlacement(data, state), state.diff ? 'd' : '', view === 'design' ? JSON.stringify(state.offsets || {}) : '',
    view === 'design' ? [(state.unfolded || []).join(','), state.isolate || '', (state.isoOpen || []).join(','), state.lens || ''].join('/') : ''].join('|');
  return memo(data, key, () => layout(data, { ...state, view }));
}

function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  pts.forEach(p => { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
  pts.slice().reverse().forEach(p => { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); });
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const rectPts = (r, p) => [[r.x - p, r.y - p], [r.x + r.w + p, r.y - p], [r.x - p, r.y + r.h + p], [r.x + r.w + p, r.y + r.h + p]];
const union = rs => { rs = rs.filter(Boolean); if (!rs.length) return null; const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y)); return { x, y, w: Math.max(...rs.map(r => r.x + r.w)) - x, h: Math.max(...rs.map(r => r.y + r.h)) - y }; };

export function elementBounds(data, D, id) {
  const el = data.elements[id];
  if (!el) return D.nodes[id] || null;
  const nodesOf = ids => ids.map(n => D.nodes[n] || (D.proxy[n] && D.sections[D.proxy[n]]));
  switch (el.primitive) {
    case 'section': return D.sections[id];
    case 'lane': return D.lanes[id] && D.lanes[id].mode === 'inline' ? union([D.lanes[id], D.sections[D.lanes[id].section]]) : union(nodesOf(el.steps));
    case 'bus': return union(el.edges.map(e => data.edgeById[e]).filter(Boolean).flatMap(e => nodesOf([e.src, e.dst])));
    case 'hub': return union(nodesOf([el.node]));
    case 'set': case 'overlap': return union(nodesOf(el.members).concat(el.primitive === 'overlap' ? el.sets.map(s => D.sections[s]) : []));
    case 'twins': return union(el.members.map(m => D.sections[m]).concat(D.plates[id]));
    case 'band': return union(D.levels);
    case 'loop': return union(nodesOf(el.cycle));
  }
  return null;
}

function related(data, focus) {
  if (!focus) return null;
  const s = new Set();
  const nbrs = id => { s.add(id); data.edges.forEach(e => { if (e.src === id) s.add(e.dst); if (e.dst === id) s.add(e.src); }); };
  if (focus.type === 'node') nbrs(focus.id);
  else if (focus.type === 'edge') { const e = data.edgeById[focus.id]; if (e) { s.add(e.src); s.add(e.dst); } }
  else {
    const el = data.elements[focus.id]; if (!el) return null;
    const p = el.primitive;
    if (p === 'section') data.descendants(el.id).forEach(d => data.elements[d].members.forEach(m => s.add(m)));
    else if (p === 'set' || p === 'overlap') el.members.forEach(m => s.add(m));
    else if (p === 'bus') el.edges.forEach(id => { const e = data.edgeById[id]; if (e) { s.add(e.src); s.add(e.dst); } });
    else if (p === 'lane') el.steps.forEach(m => s.add(m));
    else if (p === 'twins') el.members.forEach(sec => data.descendants(sec).forEach(d => data.elements[d].members.forEach(m => s.add(m))));
    else if (p === 'hub') nbrs(el.node);
    else if (p === 'loop') el.cycle.forEach(m => s.add(m));
    else return null;
  }
  return s;
}

function edgePath(a, b) {
  const am = mid(a), bm = mid(b);
  if (Math.abs(am.x - bm.x) < Math.max(a.w, b.w) * 0.6) {
    const x1 = a.x + a.w, x2 = b.x + b.w, bend = 16 + Math.min(56, Math.abs(bm.y - am.y) * 0.22);
    return `M${f1(x1)} ${f1(am.y)}C${f1(x1 + bend)} ${f1(am.y)} ${f1(x2 + bend)} ${f1(bm.y)} ${f1(x2)} ${f1(bm.y)}`;
  }
  const fwd = bm.x > am.x, x1 = fwd ? a.x + a.w : a.x, x2 = fwd ? b.x : b.x + b.w;
  const dx = Math.max(24, Math.abs(x2 - x1) * 0.45) * (fwd ? 1 : -1);
  return `M${f1(x1)} ${f1(am.y)}C${f1(x1 + dx)} ${f1(am.y)} ${f1(x2 - dx)} ${f1(bm.y)} ${f1(x2)} ${f1(bm.y)}`;
}
// A point at t along a cubic path "M x0 y0 C x1 y1 x2 y2 x3 y3" (Q-034: pills slide along their line).
const bezAt = (d, t) => { const n = d.match(/-?[\d.]+/g).map(Number), c = 1 - t; return { x: c * c * c * n[0] + 3 * c * c * t * n[2] + 3 * c * t * t * n[4] + t * t * t * n[6], y: c * c * c * n[1] + 3 * c * c * t * n[3] + 3 * c * t * t * n[5] + t * t * t * n[7] }; };
// The same along any drawn line: a routed one (Q-050) is straight runs and small turns, measured by its length.
// The level and upright runs of what is drawn for the buses, read off the markup: [o, pos, from, to].
const busRuns = html => {
  const out = [], add = (x0, y0, x1, y1) => { if (Math.abs(x0 - x1) < 0.06) out.push(['v', x0, Math.min(y0, y1), Math.max(y0, y1)]); else if (Math.abs(y0 - y1) < 0.06) out.push(['h', y0, Math.min(x0, x1), Math.max(x0, x1)]); };
  for (const m of html.matchAll(/<line x1="([^"]*)" x2="([^"]*)" y1="([^"]*)" y2="([^"]*)"/g)) add(+m[1], +m[3], +m[2], +m[4]);
  for (const m of html.matchAll(/ d="([^"]*)"/g)) { let x = 0, y = 0; for (const [, c, a] of m[1].matchAll(/([MLHVQ])([^MLHVQ]*)/g)) { const n = a.trim().split(/[ ,]+/).map(Number), [nx, ny] = c === 'H' ? [n[0], y] : c === 'V' ? [x, n[0]] : n.slice(-2); if (c !== 'M' && c !== 'Q') add(x, y, nx, ny); x = nx; y = ny; } }
  return out.filter(r => r[3] - r[2] > 20);
};
const pathLength = d => { const n = d.match(/-?[\d.]+/g).map(Number); let len = 0; for (let i = 2; i < n.length; i += 2) len += Math.hypot(n[i] - n[i - 2], n[i + 1] - n[i - 1]); return len; };
const BAND = 5, STRIPE = 10; // px: the soft band under a line that several edges share, and one kind's stripe on a mixed one (Q-052)
const alongLine = d => {
  if (d.includes('C')) return t => bezAt(d, t);
  // A turn's control point is off the line: the line passes halfway between it and the turn's chord.
  const p = [];
  for (const [, c, args] of d.matchAll(/([MLQ])([^MLQ]*)/g)) {
    const n = args.trim().split(' ').map(Number), from = p[p.length - 1];
    if (c === 'Q') p.push([(from[0] + n[2]) / 4 + n[0] / 2, (from[1] + n[3]) / 4 + n[1] / 2], [n[2], n[3]]); else p.push(n);
  }
  const len = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1])), all = len.reduce((a, b) => a + b, 0);
  return t => {
    let at = t * all, i = 0; while (i < len.length - 1 && at > len[i]) at -= len[i++];
    const u = len[i] ? at / len[i] : 0; return { x: p[i][0] + (p[i + 1][0] - p[i][0]) * u, y: p[i][1] + (p[i + 1][1] - p[i][1]) * u };
  };
};

export function markerDefs(uid) {
  let s = '';
  for (let n = 0; n <= 8; n++) {
    const c = n ? v('edge-' + n) : v('ink-muted');
    s += `<marker id="${uid}-${n}-arrow-filled" viewBox="0 0 9 8" refX="8.6" refY="4" markerWidth="9" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 .4L9 4L0 7.6z" style="fill:${c}"/></marker>`;
    s += `<marker id="${uid}-${n}-arrow-hollow" viewBox="-1 -1 11 10" refX="8.6" refY="4" markerWidth="11" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 .6L8.4 4L0 7.4z" style="fill:${v('surface-canvas')};stroke:${c};stroke-width:1.25px;stroke-linejoin:round"/></marker>`;
    s += `<marker id="${uid}-${n}-dot" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><circle cx="4" cy="4" r="2.8" style="fill:${c}"/></marker>`;
  }
  for (let n = 1; n <= 8; n++) {
    const c = v('tier-' + n);
    s += `<marker id="${uid}-t${n}-arrow-filled" viewBox="0 0 9 8" refX="8.6" refY="4" markerWidth="9" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 .4L9 4L0 7.6z" style="fill:${c}"/></marker>`;
    s += `<marker id="${uid}-t${n}-arrow-hollow" viewBox="-1 -1 11 10" refX="8.6" refY="4" markerWidth="11" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 .6L8.4 4L0 7.4z" style="fill:${v('surface-canvas')};stroke:${c};stroke-width:1.25px;stroke-linejoin:round"/></marker>`;
    s += `<marker id="${uid}-t${n}-dot" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><circle cx="4" cy="4" r="2.8" style="fill:${c}"/></marker>`;
  }
  return `<defs>${s}</defs>`;
}
export function edgeStyle(e, emph, tier) {
  const p = e.provenance;
  return `stroke:${tier ? v('tier-' + tier) : v('edge-' + slotOf(e))};stroke-width:${emph ? v('stroke-edge-emph') : v('stroke-edge')};stroke-dasharray:${provDash(p)};stroke-linecap:${SPEC.cap[p] || 'butt'};fill:none`;
}

// The questions, audit marks or tour stops of the open stage, drawn as pins on their files: how many on each.
const pinCounts = (data, state) => {
  const st = data.stages || {}, n = {};
  (state.stage === 3 ? (st.dialogue || []).map(q => q.node) : state.stage === 4 ? (st.audit || []).map(q => q.nodes[0])
    : state.stage === 6 && st.tours ? ((st.tours[(state.tour && state.tour.index) || 0] || {}).steps || []).map(q => q.node) : []).forEach(id => { n[id] = (n[id] || 0) + 1; });
  return n;
};

let UID = 0;
export function render(container, data, state) {
  let svg = container.querySelector(':scope > svg[data-loupe]');
  if (!svg) {
    svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('data-loupe', 'l' + (++UID));
    svg.style.cssText = 'display:block;width:100%;height:100%;user-select:none;-webkit-user-select:none';
    container.appendChild(svg);
  }
  const uid = svg.getAttribute('data-loupe');
  const W = container.clientWidth || 800, H = container.clientHeight || 600;
  // The matrix lens (Q-030) replaces the map in the Design view while it is open; node-link stays the default.
  if (state.matrix && state.view === 'design' && data.elements[state.matrix.a]) return renderMatrix(svg, uid, W, H, data, state);
  const D = getLayout(data, state, 'design'), F = getLayout(data, state, 'flow');
  const morph = state.morph != null ? state.morph : state.view === 'design' ? 1 : 0;
  const em = ease(morph), designish = morph >= 0.5, decor = clamp((morph - 0.6) / 0.4);
  const zs = state.zoom || { auto: true };

  const portName = (P, info = id => data.nodes[id]) => P.kind === 'section' ? (data.elements[P.sec] ? data.elements[P.sec].label : P.sec) : P.kind === 'rest' ? `+${P.files} more files` : (info(P.file) || {}).label || P.file;
  // zoom
  let z, gut = { left: 0, right: 0 }; // gut: the columns of names beside the map (Q-051)
  const pinned = pinCounts(data, state);
  // How many boxes cannot hold their own name at this zoom, and the longest name: enough to size the columns before
  // anything is drawn, the same wherever the map is panned.
  const needNames = (k0, whole) => {
    const ports = Object.values((D.iso && D.iso.ports) || {}), secs = Object.entries(D.sections).filter(([id]) => data.elements[id]);
    const twin = new Set((data.byPrimitive.twins || []).flatMap(t => data.elements[t].members));
    const at = k => {
      const ov = lodFor(k) === 'overview';
      // As the header is drawn below: at detail a wide one takes the larger type and leaves room for its +/−.
      const tight = (label, w, id) => { const large = id && k >= 0.6 && w * k >= 100 && L.header * k >= 27; return label.length * (large ? 8.2 : OUT.char) > w * k - (id && k >= 0.6 && twin.has(id) ? 72 : large ? 42 : 14); };
      return [secs.filter(([id, q]) => (ov ? !!(data.parentOf[id] && D.sections[data.parentOf[id]]) : (q.collapsed ? q.h : L.header) * k < 11 || tight(data.elements[id].label + (q.collapsed ? ' '.repeat(22) : ''), q.w, id))).length, // a collapsed box's header holds its counts too
        ports.filter(P => P.h * k < 12 || tight(portName(P) + P.edges + '   ', P.w)).length];
    };
    // The larger type comes in with zoom, so the count can rise again: the most from here on in decides, and a column that
    // has gone while zooming in stays gone (critic M2: one blinked five times between 55% and 86%).
    const all = [k0, ...[0.6, 0.65, 0.7, 0.75, 0.8, 0.9, 1, 1.25].filter(k => k > k0)].map(at), pc = Math.max(...all.map(q => q[1])); let count = Math.max(...all.map(q => q[0]));
    if (whole && !all[0][0] && !all[0][1] && !zs.column && !Object.keys(pinned).length) return { count: 0 }; // fitted, and every name fits: no empty column
    if (secs.length + ports.length) count = Math.max(count, 1); // the pane can cut boxes off their names, or a pin lie on one
    return { count: count + pc, both: pc > 0, longest: Math.max(1, ...secs.map(([id]) => data.elements[id].label.length), ...ports.map(P => portName(P).length)) };
  };
  // The columns for a zoom. The fitted map keeps the same least width here as in the fit, so a first drag
  // changes no column the fit has. Where the fit needs none, the first drag brings one in (ROADMAP Q-051, note d).
  const colsFor = (k, whole, kFit, b) => columns({ W, ...needNames(k, whole), mapW: OUT.keep * kFit * b.w });
  {
    // padTop (Q-031): in Both each pane's own meter stands over its top-left corner, so the fit keeps below it.
    const padB = zs.padBottom || 0, padT = zs.padTop || 0, pad = zs.pad ?? 24;
    // The room is floored at 24 px: a pane shorter than its pads (Both, stacked, the divider far over) gave a negative k.
    // 12 px beside a column: what a follow asks for (split.js followPan), so a fitted pane stays still.
    const fitB = (b, { left: gl, right: gr } = { left: 0, right: 0 }) => { const k = Math.min(Math.max(24, W - Math.max(pad, gl + 12) - Math.max(pad, gr + 12)) / b.w, Math.max(24, H - pad * 2 - padB - padT) / b.h, zs.maxK || 1.25); return { k, x: clamp((W - b.w * k) / 2, gl + (gl && 12), Math.max(gl + (gl && 12), W - gr - (gr && 12) - b.w * k)) - b.x * k, y: padT + (H - padB - padT - b.h * k) / 2 - b.y * k }; };
    if (zs.auto) {
    let fb = zs.focus ? elementBounds(data, D, zs.focus) : null;
    if (fb) fb = { x: fb.x - 28, y: fb.y - 34, w: fb.w + 56, h: fb.h + 62 };
    const db = fb || D.bounds;
    if (em > 0) { const k0 = fitB(db).k; for (let i = 0; i < 2; i++) gut = colsFor(fitB(db, gut).k, !fb, k0, db); }
    const zd = fitB(db, gut), zf = fitB(F.bounds);
    z = { k: lerp(zf.k, zd.k, em), x: lerp(zf.x, zd.x, em), y: lerp(zf.y, zd.y, em) };
    } else {
      z = { k: zs.k, x: zs.x, y: zs.y };
      if (designish) gut = colsFor(z.k, false, fitB(D.bounds).k, D.bounds); // one column always stands, so none comes or goes with a drag
    }
  }
  // Where the map reaches a column, or is zoomed in, the columns are its edges: it is clipped to the room between them, as
  // to the pane. Zoomed out it stands clear of them until it is dragged there; then names lay over its lines (critic H-A).
  const inset = decor > 0 && (gut.left > 0 || gut.right > 0) && (lodFor(z.k) !== 'overview' || (gut.left > 0 && D.bounds.x * z.k + z.x < gut.left + 2) || (gut.right > 0 && (D.bounds.x + D.bounds.w) * z.k + z.x > W - gut.right - 2));
  // The part of the map the viewer's own controls leave free: below a pane's meter, above the key.
  const pane = { x: 2, y: (zs.padTop || 0) + 2, x2: W - 2, y2: H - (zs.padBottom || 0) - 2 };
  const onPane = b => b.x >= pane.x && b.y >= pane.y && b.x + b.w <= pane.x2 && b.y + b.h <= pane.y2;
  const lod = lodFor(z.k);
  // Lines off (Q-034; Julian, 2026-10-28): no line, pill or rail is drawn, and every edge is folded into the visible
  // ↑out ↓in count of the box at each of its ends, so the one rule holds (nothing hidden, everything counted).
  const linesOff = !!state.linesOff && designish;
  const ovw = designish && lod === 'overview', detail = lod === 'detail';
  // At overview a node is stood in for by its top section, or, when isolated, by its nearest ancestor that is laid out.
  const drawnTop = id => { let s = data.home[id], best = null; while (s) { if (D.sections[s]) best = s; s = data.parentOf[s]; } return best; };
  const S = r => ({ x: r.x * z.k + z.x, y: r.y * z.k + z.y, w: r.w * z.k, h: r.h * z.k });
  const cw = charW();
  const view = !inset ? pane : { ...pane, x: pane.x + gut.left, x2: pane.x2 - gut.right };
  const seenPart = (r, f = view) => { const x = Math.max(r.x, f.x), y = Math.max(r.y, f.y), x2 = Math.min(r.x + r.w, f.x2), y2 = Math.min(r.y + r.h, f.y2); return x2 - x >= Math.min(8, r.w) && y2 - y >= Math.min(8, r.h) && x2 > x && y2 > y ? { x, y, w: x2 - x, h: y2 - y } : null; };
  const inView = b => b.x >= view.x && b.y >= view.y && b.x + b.w <= view.x2 && b.y + b.h <= view.y2;
  const outside = []; // boxes on screen whose whole name is not in them (Q-051), placed beside the map once all are known
  // hh: the box's own band at its top, clear of what it holds; the pointer lands there.
  const nameOutside = (id, text, r, o = {}) => {
    const q = seenPart(r); if (!q || outside.some(o => o.id === id)) return; // the top names' retries come back with the same box
    const y = q.y + Math.min(q.h, o.hh && q.y === r.y ? o.hh : 12) / 2; outside.push({ id, text, box: q, area: r.w * r.h, at: { left: [q.x + Math.min(3, q.w / 2), y], right: [q.x + q.w - Math.min(3, q.w / 2), y] }, ...o }); };

  // stagger by group
  const tops = data.sections.filter(s => !data.parentOf[s]);
  const topIdx = {}; tops.forEach((t, i) => { topIdx[t] = i; });
  const tierOf = sec => ((topIdx[data.topOf(sec)] ?? 0) % 8) + 1;
  const hoverTier = (e, emph) => (emph && state.hover && data.home[e.src] ? tierOf(data.home[e.src]) : null);
  const G = tops.length, M = SPEC.motion;
  const stag = G > 1 ? (M.maxTotal - M.duration) / (G - 1) : 0;
  const big = data.nodeIds.length > M.crossFadeAbove;
  const tOf = id => {
    if (morph <= 0 || morph >= 1) return morph;
    if (big) return morph < 0.5 ? 0 : 1;
    const gi = topIdx[data.topOf(data.home[id])] ?? 0;
    return ease(clamp((morph * M.maxTotal - gi * stag) / M.duration));
  };
  const designRect = id => D.nodes[id] || (D.proxy[id] && D.sections[D.proxy[id]]) || null;
  const nodeRect = id => {
    const d = designRect(id), f = F.nodes[id];
    if (!d && !f) return null; if (!d) return S(f); if (!f) return S(d);
    const t = tOf(id);
    return S({ x: lerp(f.x, d.x, t), y: lerp(f.y, d.y, t), w: lerp(f.w, d.w, t), h: lerp(f.h, d.h, t) });
  };

  // focus
  const focus = state.hover || state.selection;
  const rel = related(data, focus);
  const selNode = state.selection && state.selection.type === 'node' ? state.selection.id : null;
  const hovNode = state.hover && state.hover.type === 'node' ? state.hover.id : null;
  const focEl = focus && focus.type === 'element' ? focus.id : null;
  // An input or output box under the pointer (a file one is a file): its name beside the map lights with it, and back.
  const focPort = focus && focus.type === 'port' ? focus.id : focus && focus.type === 'node' && D.iso && !D.iso.inside.has(focus.id) ? (Object.values(D.iso.ports).find(P => P.file === focus.id) || {}).key : null;
  const isDim = id => !!(rel && !rel.has(id));
  // The files a selection names (a file, or an edge's two ends). A stand-in holding one (its box zoomed out or collapsed,
  // a fold row, a port, the lens's outside box) is marked, so a selection made elsewhere (the other pane of Both, the
  // panel) is always marked on this map too (Q-031 criterion 2; before, a file selected zoomed out marked nothing).
  const selFiles = selectionFiles(data, state.selection);
  const dimK = new Set(state.dimmedKinds || []);

  // diff
  const df = state.diff && data.diff ? data.diff : null, side = state.diff && state.diff.side;
  const diffOf = diffKindOf(data, state); // inspect.js: one rule for files, tallies and the panel
  const removedById = {}; ((df && df.removed) || []).forEach(n => { removedById[n.id] = n; });
  // Removed ghosts get labels by the same rule as live nodes (stem, then unique within a kind), never an ad-hoc regex.
  const ghostLabels = (() => { const all = Object.values(data.nodes).map(n => ({ ...n })).concat(Object.values(removedById).map(r => ({ ...r, kind: r.kind || 'file', label: stem(r.path, r.kind || 'file') })));
    uniqueLabels(all); return Object.fromEntries(all.filter(n => removedById[n.id]).map(n => [n.id, n.label])); })();
  const nodeInfo = id => data.nodes[id] || (removedById[id] && { ...removedById[id], label: ghostLabels[id] });

  // drawn: every stand-in this frame actually draws (section ids, fold:<sec>, port keys, 'elsewhere'). conserve() checks node
  // proxies against it, so a proxy pointing at something not on screen reads as broken instead of balanced.
  const map = { zoom: z, lod, nodes: {}, edges: {}, elements: {}, layout: D, drawn: new Set(), settled: morph <= 0 || morph >= 1 };
  const headerKeep = []; // header counts and +/− buttons: tallies keep off them (Q-035)
  const bg = [], eg = [], ng = [], lg = [], matrix = []; // matrix: a hovered twins chip's grid, drawn over everything
  const underLg = []; // zoomed out, leaders are drawn under every name and count (Q-045: one struck through "horde 2")
  const textBoxes = []; // zoomed-out box labels, so the box tabs placed later keep off them (Q-034 critic S1)
  const leadSpots = []; // the overview's name leaders, as a string of small boxes: later names keep off them
  const ptr = []; // the pointer lines, between the edges and the files
  const outLg = []; // the names beside the map, over everything
  const routeStep = {};
  const setMarks = [];
  const busOf = {};
  (data.byPrimitive.bus || []).forEach(b => data.elements[b].edges.forEach(e => { busOf[e] = b; }));
  const pill = (x, y, text, o = {}) => {
    const w = text.length * (o.cw || cw * 0.92) + 14; let ax = o.anchor === 'middle' ? x - w / 2 : o.anchor === 'end' ? x - w : x;
    // A label is whole or not there: cut by a column of names, "×23" read "23" (critic H1). It moves in by what was cut.
    // free: one that was placed, clear of the columns and of the others (placePill, totalsTab).
    // One mostly behind the column goes behind it, as past the pane's edge, and so does one that would land on a section's name.
    if (inset && !o.free) for (const [on, e, s] of [[gut.left, view.x, 1], [gut.right, view.x2, -1]]) if (on && ax < e && ax + w > e) {
      const into = s > 0 ? e + 1 : e - w - 1, onName = textBoxes.some(b => into < b.x + b.w && b.x < into + w && y - 8.5 < b.y + b.h && b.y < y + 8.5);
      ax = (ax + w / 2 - e) * s > 0 && !onName ? into : s > 0 ? e - w - 1 : e + 1;
    }
    // Upright: the box is drawn where it is, not turned by a transform, so what reads the map's boxes (tests, clicks) sees it.
    if (o.upright) return `<g ${o.attr || ''}>${o.title ? `<title>${esc(o.title)}</title>` : ''}<rect x="${f1(x - 8.5)}" y="${f1(y - w / 2)}" width="17" height="${f1(w)}" rx="8.5" style="fill:${v('surface-panel')};stroke:${o.stroke || v('rule')};stroke-width:1px"/><text x="${f1(x + 3.5)}" y="${f1(y)}" transform="rotate(-90 ${f1(x + 3.5)} ${f1(y)})" text-anchor="middle" style="font:${v('type-count')};fill:${o.ink || v('ink-muted')}">${esc(text)}</text></g>`;
    return `<g ${o.attr || ''}>${o.title ? `<title>${esc(o.title)}</title>` : ''}<rect x="${f1(ax)}" y="${f1(y - 8.5)}" width="${f1(w)}" height="17" rx="8.5" style="fill:${o.fill || v('surface-panel')};stroke:${o.stroke || v('rule')};stroke-width:${o.sw || '1px'};stroke-dasharray:${o.dash || 'none'}"/><text x="${f1(ax + w / 2)}" y="${f1(y + 3.5)}" text-anchor="middle" style="font:${v('type-count')};fill:${o.ink || v('ink-muted')}">${esc(text)}</text></g>`;
  };
  const badge = (x, y, kind) => {
    const c = { pass: 'state-ok', warn: 'state-warn', fail: 'state-bad' }[kind], g = { pass: '✓', warn: '!', fail: '✕' }[kind];
    return `<g><circle cx="${f1(x)}" cy="${f1(y)}" r="7.5" style="fill:${v(c)};stroke:${v('surface-canvas')};stroke-width:1.5px"/><text x="${f1(x)}" y="${f1(y + 3.5)}" text-anchor="middle" style="font:700 10px/1 ${v('font-ui')};fill:${v('surface-node')}">${g}</text></g>`;
  };
  const halo = c => `paint-order:stroke;stroke:${v(c)};stroke-width:4px;stroke-linejoin:round`;
  const auditOf = el => state.stage === 4 ? { confirmed: 'pass', challenged: 'fail' }[el.status] : null;

  // The section box standing in for a file this frame, in whereIs's order; null when the file is drawn itself or a port,
  // the lens's outside box or a fold row stands in for it.
  const boxOf = f => {
    if (!designish || (D.iso && !D.iso.inside.has(f)) || (D.lens && !D.lens.inside.has(f))) return null;
    if (!D.nodes[f] && !ovw && D.foldOf[f]) return null;
    if (!D.nodes[f]) { const p = ovw ? drawnTop(f) : D.proxy[f]; return p && D.sections[p] ? p : null; }
    return ovw ? drawnTop(f) : null;
  };
  // Where a file is on screen this frame: its own box, or whatever stands in for it (a port, the lens's outside box, a
  // fold row, a collapsed or zoomed-out section). Pins sit on it, and map.locate (Q-031) frames a selection by it.
  const whereIs = id => {
    const iso = designish ? D.iso : null;
    if (iso && !iso.inside.has(id)) { const k = iso.portOf.in[id] || iso.portOf.out[id]; return k ? S(iso.ports[k]) : null; }
    if (designish && D.lens && !D.lens.inside.has(id)) return S(D.lensOut);
    if (designish && !D.nodes[id] && !ovw && D.foldOf[id]) return S(D.folds[D.foldOf[id]]);
    if (designish && !D.nodes[id]) { const p = ovw ? drawnTop(id) : D.proxy[id]; return p && D.sections[p] ? S(D.sections[p]) : null; }
    if (ovw) { const t = drawnTop(id); return t ? S(D.sections[t]) : null; }
    return nodeRect(id);
  };
  const iso0 = designish ? D.iso : null;
  const pinBoxes = Object.entries(pinned).flatMap(([id, n]) => { const q = whereIs(id); return q ? [{ x: q.x + q.w - 14 - (n - 1) * 18, y: q.y - 11, w: 20 + (n - 1) * 18, h: 20 }] : []; });
  const portFits = (P, r) => r.h >= 12 && inView(r) && portName(P, nodeInfo).length * (P.kind === 'section' ? 7.2 : cw) <= r.w - 16 - String(P.edges).length * cw * 0.92 - (P.kind === 'section' ? 14 : 0);
  // ---------- 1. backgrounds
  if (decor > 0) {
    bg.push(`<g style="opacity:${decor}">`);
    const band = (data.byPrimitive.band || []).map(id => data.elements[id])[0];
    if (band && D.levels.length && !D.iso) {
      map.elements[band.id] = 'drawn';
      D.levels.forEach((lv, i) => {
        const r = S(lv);
        bg.push(`<g data-el="${band.id}" data-level="${i}" style="cursor:move"><title>${esc(lv.label)} · drag to move the level</title><rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" style="fill:${v('surface-page')}"/><line x1="${f1(r.x)}" x2="${f1(r.x + r.w)}" y1="${f1(r.y)}" y2="${f1(r.y)}" style="stroke:${v('rule')};stroke-width:${v('stroke-group')}"/><line x1="${f1(r.x)}" x2="${f1(r.x + r.w)}" y1="${f1(r.y + r.h)}" y2="${f1(r.y + r.h)}" style="stroke:${v('rule')};stroke-width:${v('stroke-group')}"/></g>`);
        if (L.bandHead * z.k >= 17) lg.push(`<text data-el="${band.id}" data-level="${i}" x="${f1(r.x + 12)}" y="${f1(r.y + 14)}" style="cursor:move;font:${v('type-eyebrow')};letter-spacing:${v('tracking-eyebrow')};text-transform:uppercase;fill:${v('ink-faint')}">${esc(lv.label)} · level ${i + 1} of ${D.levels.length}</text>`);
      });
      const a = auditOf(band); if (a) { const r = S(D.levels[0]); lg.push(badge(r.x + r.w - 10, r.y + 10, a)); }
    }
    if (D.loose) {
      const r = S(D.loose);
      map.drawn.add('loose');
      bg.push(`<g data-loose="1"${ovw || linesOff ? ' data-holds="o:loose" style="cursor:pointer"' : ''}><title>Files homed in no section: the view has not placed them yet${ovw || linesOff ? '. Right-click to list the edges counted in this block.' : ''}</title><rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" style="rx:${v('radius-group')};fill:transparent;stroke:${v('rule')};stroke-width:${v('stroke-group')};stroke-dasharray:3 3"/></g>`);
      if (L.header * z.k >= 15) lg.push(`<text x="${f1(r.x + 12)}" y="${f1(r.y + 16)}" style="font:${v('type-eyebrow')};letter-spacing:${v('tracking-eyebrow')};text-transform:uppercase;fill:${v('ink-faint')}">${esc(D.loose.label)}</text>`);
    }
    if (D.gutter) {
      const r = S(D.gutter);
      bg.push(`<g data-level="gutter" style="cursor:move"><title>Outside layers · drag to move</title><rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" style="fill:transparent"/><line x1="${f1(r.x)}" x2="${f1(r.x)}" y1="${f1(r.y)}" y2="${f1(r.y + r.h)}" style="stroke:${v('rule')};stroke-width:${v('stroke-group')};stroke-dasharray:3 3"/></g>`);
      if (L.bandHead * z.k >= 17) lg.push(`<text data-level="gutter" x="${f1(r.x + 12)}" y="${f1(r.y + 14)}" style="cursor:move;font:${v('type-eyebrow')};letter-spacing:${v('tracking-eyebrow')};text-transform:uppercase;fill:${v('ink-faint')}">${esc(D.gutter.label)}</text>`);
    }
    // sets
    let slot = 0;
    const setSlot = {};
    // Boxes a set's label must not cover: files, section header bands, and the set labels already placed (critic: a hull
    // label moved off a file landed on the Presets label, under the DSP header).
    const setLabelBoxes = [], keepOut = () => [...Object.values(D.nodes).map(S), ...Object.values(D.sections).map(s => { const r = S(s); return { ...r, h: Math.min(r.h, L.header * z.k) }; }), ...setLabelBoxes];
    (data.byPrimitive.set || []).forEach(id => {
      const el = data.elements[id]; setSlot[id] = Math.min(4, ++slot);
      const rs = el.members.map(m => D.nodes[m] && S(D.nodes[m])).filter(Boolean);
      if (!rs.length || ovw) return;
      map.elements[id] = 'drawn';
      const c = v('set-' + setSlot[id]), on = focEl === id;
      const homes = new Set(el.members.filter(m => D.nodes[m]).map(m => data.home[m]));
      if (homes.size > 1) {
        // Members in different sections: a hull would sweep across unrelated boxes. Mark each member instead.
        rs.forEach(r => {
          setMarks.push(`<rect data-el="${id}" x="${f1(r.x - 4)}" y="${f1(r.y - 4)}" width="${f1(r.w + 8)}" height="${f1(r.h + 8)}" rx="7" style="fill:${c};stroke:${on ? v('accent') : c};stroke-width:${on ? 1.5 : 3}px"><title>${esc(el.label + ': ' + el.claim)}</title></rect>`);
          if (detail) setLabelBoxes.push({ x: r.x - 4, y: r.y - 12.5, w: el.label.length * cw * 0.85 + 14, h: 17 });
          if (detail) lg.push(pill(r.x - 4, r.y - 4, el.label, { stroke: c, fill: v('surface-node'), ink: v('ink-muted'), cw: cw * 0.85, attr: `data-el="${id}" style="cursor:pointer"`, title: el.label + ' · ' + el.members.length + ' files: ' + el.claim }));
        });
        return;
      }
      const pts = hull(rs.flatMap(r => rectPts(r, 7)));
      bg.push(`<polygon data-el="${id}" points="${pts.map(p => p.map(f1).join(',')).join(' ')}" style="fill:${c};stroke:${on ? v('accent') : c};stroke-width:${on ? 1.5 : 10}px;stroke-linejoin:round"><title>${esc(el.label + ': ' + el.claim)}</title></polygon>`);
      // The label goes where it covers nothing (stress case triple-overlap: "Realtime · 2" was drawn across the next
      // row's box, then, moved up, onto the Presets label under the DSP header).
      const text = `${el.label} · ${el.members.length}`, tw = text.length * cw * 0.92;
      const bot = pts.reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a)), topP = pts.reduce((a, b) => (b[1] < a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a));
      const boxes = keepOut(), hb = { x: Math.min(...pts.map(p => p[0])), y: Math.min(...pts.map(p => p[1])), x2: Math.max(...pts.map(p => p[0])), y2: Math.max(...pts.map(p => p[1])) };
      const clear = ([x, y]) => !boxes.some(r => x < r.x + r.w && r.x < x + tw && y - 10 < r.y + r.h && r.y < y + 3);
      // Below, above, then right of the hull; the first spot clear of every keep-out box, else below as before.
      const spots = [[bot[0] + 4, bot[1] + 13], [topP[0] + 4, topP[1] - 5], [hb.x2 + 6, (hb.y + hb.y2) / 2 + 4]];
      const [lx, ly] = spots.find(clear) || spots[0];
      setLabelBoxes.push({ x: lx, y: ly - 10, w: tw, h: 13 });
      // Its halo matches what it sits on: a section's fill (deepest box under it), else the canvas.
      const under = Object.values(D.sections).filter(sr => { const r = S(sr); return lx >= r.x && lx <= r.x + r.w && ly >= r.y && ly <= r.y + r.h; }).sort((a, b) => b.depth - a.depth)[0];
      lg.push(`<text data-el="${id}" x="${f1(lx)}" y="${f1(ly)}" style="font:${v('type-count')};fill:${v('ink-muted')};${halo(under ? (under.depth % 2 ? 'surface-group-nested' : 'surface-group') : 'surface-canvas')}">${esc(text)}</text>`);
    });
    // sections
    const secs = Object.entries(D.sections).sort((a, b) => a[1].depth - b[1].depth);
    const named = []; // zoomed out, names are placed together once every box is known (Q-045)
    secs.forEach(([id, s]) => {
      const el = data.elements[id], r = S(s);
      if (!el) return;
      map.elements[id] = 'drawn'; map.drawn.add(id);
      // on: this box is the selection (solid, stroke-hub); held: it stands in for a selected file or edge end (dashed
      // accent at stroke-group, token dash-holds; Julian, poll 2026-10-30: two claims, two looks).
      const on = focEl === id, held = !on && selFiles.some(f => boxOf(f) === id), fillC = s.depth % 2 ? 'surface-group-nested' : 'surface-group';
      const tn = tierOf(id), strokeC = on || held ? 'accent' : s.depth ? 'none' : 'tier-' + tn;
      bg.push(`<rect data-el="${id}" x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" rx="${s.depth ? 6 : 8}" style="fill:${v(fillC)};stroke:${strokeC === 'none' ? 'none' : v(strokeC)};stroke-width:${on ? v('stroke-hub') : v('stroke-group')}${held ? `;stroke-dasharray:${v('dash-holds')}` : ''}"/>`);
      if (r.h >= 12) { const rad = Math.min(s.depth ? 6 : 8, r.w / 2, r.h / 2), hh = Math.min(4, r.h * 0.2), cid = `${uid}-clip-${id.replace(/[^a-z0-9]/gi, '_')}`; bg.push(`<clipPath id="${cid}"><rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" rx="${f1(rad)}"/></clipPath><rect clip-path="url(#${cid})" x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(hh)}" style="fill:${v(s.depth ? 'tier-' + tn + '-soft' : 'tier-' + tn)};pointer-events:none"/>`); }
      const files = data.filesIn(id);
      const isTwin = (data.byPrimitive.twins || []).some(t => data.elements[t].members.includes(id));
      const countText = s.collapsed || ovw ? `${files} files · ${internalCount(data, id)} inside` : `${files} files`;
      if (ovw) { named.push({ id, el, r, files, countText, fillC, tn }); return; }
      const hs = (s.collapsed ? s.h : L.header) * z.k;
      const big = detail && r.w >= 100 && hs >= 27;
      const gFont = big ? v('type-group-label') : v('type-group-label-compact'), cFont = big ? v('type-count') : v('type-count-compact');
      const gcw = big ? 8.2 : 6.9, ccw = big ? cw * 0.92 : cw * 0.82;
      const countW = countText.length * ccw;
      const labelW = el.label.length * gcw;
      const showCount = !isTwin && (s.collapsed ? r.w > countW + 60 : r.w >= labelW + countW + 52);
      const label = fit(el.label, r.w - (showCount ? 50 + countW : isTwin && detail ? 72 : big ? 42 : 14), big ? gcw : 7.2) || (r.w > 26 ? el.label.slice(0, 1) + '…' : '');
      const ty = r.y + (big ? Math.min(19, hs * 0.66) : Math.min(13.5, Math.max(9.5, hs * 0.7)));
      const nx = r.x + (big ? 10 : 7), nw = el.label.length * (big ? 8.2 : 7.2), hb0 = { x: nx, y: ty - 9, w: nw, h: 11 };
      // Pins and set labels are drawn at fixed spots: a name under one goes beside the map, as one too long or cut off does (Q-051).
      const under = [...pinBoxes, ...setLabelBoxes].some(q => nx < q.x + q.w && q.x < nx + nw && hb0.y < q.y + q.h && q.y < hb0.y + 11);
      const inside = hs >= 11 && label === el.label && inView(hb0) && !under;
      if (!inside) nameOutside(id, el.label, r, { attr: `data-el="${id}"`, tip: el.label + ' · ' + countText, tn, hh: hs });
      const headerFits = hs >= 11 && !under && (inside || !s.collapsed || label === el.label); // 11: the name's height
      // A header cut to fit names its section in full in a tooltip (stress case long-names).
      // A header keeps tallies off it (critic H1: a collapsed box's tally covered its name); tabs keep their Q-034 spots.
      if (headerFits) { const hb = { x: nx, y: ty - 10, w: label.length * (big ? gcw : 7.2), h: 13 }; headerKeep.push(hb); if (label) textBoxes.push({ x: hb.x, y: ty - 8, w: hb.w, h: 9 }); }
      // Its count and +/− keep tallies off, not tabs (a tab may cross the header's border: Q-034's fit-zoom spots).
      if (headerFits && showCount) headerKeep.push({ x: r.x + r.w - 24 - countW, y: ty - 10, w: countW, h: 13 });
      if (big && !isTwin) headerKeep.push({ x: r.x + r.w - 20, y: ty - 10, w: 14, h: 14 });
      if (headerFits) lg.push(`<g data-el="${id}" style="cursor:pointer">${label !== el.label ? `<title>${esc(el.label + ' · ' + countText)}</title>` : ''}<text x="${f1(r.x + (big ? 10 : 7))}" y="${f1(ty)}" style="font:${gFont};letter-spacing:${v('tracking-group-label')};fill:${v('ink')};${halo(fillC)}">${esc(label)}</text>${showCount ? `<text x="${f1(r.x + r.w - 24)}" y="${f1(ty)}" text-anchor="end" style="font:${cFont};fill:${v('ink-faint')};${halo(fillC)}">${countText}</text>` : ''}</g>`);
      if (big && !isTwin) lg.push(`<g data-collapse="${id}" style="cursor:pointer"><title>${s.collapsed ? 'Expand' : 'Collapse'}</title><rect x="${f1(r.x + r.w - 20)}" y="${f1(ty - 10)}" width="14" height="14" rx="3" style="fill:transparent"/><text x="${f1(r.x + r.w - 13)}" y="${f1(ty + 0.5)}" text-anchor="middle" style="font:500 13px/1 ${v('font-ui')};fill:${v('ink-muted')}">${s.collapsed ? '+' : '−'}</text></g>`);
      const a = auditOf(el); if (a) lg.push(badge(r.x + r.w, r.y, a));
    });
    // Zoomed out: names (Q-045). Each box used to draw its own name without looking at any other, so a parent's lay over
    // its first child's, and a box too small for its name had none. Now top-level names are placed first and always in
    // full: across the box, turned down it, or beside it on a leader. A nested name is drawn only where it covers no
    // other; its tooltip has it in full either way. Pills, tabs and tallies are placed later and keep off all of them.
    if (named.length) {
      const NW = 7.2, gF = v('type-group-label-compact'), cF = v('type-count-compact'), ccw = cw * 0.82; // 7.2: 6.9 is narrower than the browser draws (L0006)
      const cross = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      const isTop = id => !data.parentOf[id] || !D.sections[data.parentOf[id]];
      // Pins and audit badges are drawn last, at fixed spots, so names keep off where they will be.
      const taken = [...pinBoxes];
      if (D.iso) { // the port headings and the "Elsewhere" pill, drawn last (section 5); their text is only bounded here
        ['in', 'out'].forEach(side => { const q = Object.values(D.iso.ports).find(o => o.side === side); if (q) { const b = S(q), w = 13 * 9; taken.push({ x: side === 'in' ? b.x : b.x + b.w - w, y: b.y - 21, w, h: 14 }); } });
        const b = S(D.sections[D.iso.sec]), w = 48 * cw * 0.92 + 14; taken.push({ x: b.x + b.w / 2 - w / 2, y: b.y - 39, w, h: 18 });
      }
      named.forEach(({ el, r }) => { if (auditOf(el)) taken.push({ x: r.x + r.w - 9, y: r.y - 9, w: 18, h: 18 }); });
      textBoxes.push(...taken); // tabs, pills and tallies keep off pins and badges too: a pin hid half of horde 2's tab
      const boxes = [...named.filter(n => isTop(n.id)).map(n => n.r), ...[D.loose, D.lensOut, ...Object.values((D.iso && D.iso.ports) || {})].filter(Boolean).map(S)];
      const free = b => !taken.some(q => cross(b, q));
      const nameAt = []; const put = (n, body, box) => { taken.push(box); nameAt.push(box); textBoxes.push(box); lg.push(`<g data-el="${n.id}" style="cursor:pointer"><title>${esc(n.el.label + ' · ' + n.countText)}</title>${body}</g>`); };
      // Where the pane cuts a box off its own name, the part still seen is named beside it instead (Q-051).
      const kept = (n, box) => inView(box) || !seenPart(n.r);
      const across = (n, text) => {
        const { r, files, fillC } = n, room = r.w - 14, box = { x: r.x + 7, y: r.y + 4, w: text.length * NW, h: 13 };
        if (!text || !free(box) || !kept(n, box)) return false;
        const count = [n.countText, files + ' files', String(files)].find(t => t.length * ccw <= room && r.h >= 30 && free({ x: r.x + 7, y: r.y + 17, w: t.length * ccw, h: 12 }));
        put(n, `<text x="${f1(r.x + 7)}" y="${f1(r.y + 14)}" style="font:${gF};fill:${v('ink')};${halo(fillC)}">${esc(text)}</text>${count ? `<text x="${f1(r.x + 7)}" y="${f1(r.y + 26)}" style="font:${cF};fill:${v('ink-faint')};${halo(fillC)}">${esc(count)}</text>` : ''}`, box);
        if (count) { const cb = { x: r.x + 7, y: r.y + 17, w: count.length * ccw, h: 12 }; taken.push(cb); textBoxes.push(cb); }
        return true;
      };
      // A tall narrow box carries its name down its length (Q-034; Julian chose it on stress case whole-repo). Turned 90°,
      // the glyphs sit to the right of the baseline x (critic S1's "impl" was covered on that side).
      const down = n => {
        const { r, el } = n, len = el.label.length * NW, bx = r.x + r.w / 2 - 4, box = { x: bx - 3, y: r.y + 8, w: 14, h: len + 4 };
        // 12 px clear at each end of a nested one: turned names in line read as one ("Records Docs", a parent and its child).
        const gap = isTop(n.id) ? 0 : 12;
        if (r.w < 13 || len > r.h - 16 || !free(box) || !kept(n, box) || nameAt.some(q => cross({ ...box, y: box.y - gap, h: box.h + gap * 2 }, q))) return false;
        put(n, `<text transform="rotate(90 ${f1(bx)} ${f1(r.y + 8)})" x="${f1(bx)}" y="${f1(r.y + 8)}" style="font:${gF};fill:${v('ink')};${halo(n.fillC)}">${esc(el.label)}</text>`, box);
        return true;
      };
      // Beside the box, tied to it by a leader and ringed in its colour; never over another top-level box, or it would read
      // as that box's name. On the pane whenever its box is.
      const beside = n => {
        const { r, el, tn } = n, w = el.label.length * NW + 14, h = 17, cx = r.x + r.w / 2, cy = r.y + r.h / 2, g = 7;
        const bp = { ...pane, x: pane.x + gut.left, x2: pane.x2 - gut.right }, onBp = b => b.x >= bp.x && b.y >= bp.y && b.x + b.w <= bp.x2 && b.y + b.h <= bp.y2; // the columns of names keep their room
        const seen = r.x < view.x2 && r.x + r.w > view.x && r.y < view.y2 && r.y + r.h > view.y;
        const ok = b => free({ x: b.x - 1, y: b.y - 1, w: w + 2, h: h + 2 }) && !boxes.some(q => cross({ x: b.x - 2, y: b.y - 2, w: w + 4, h: h + 4 }, q));
        const near = [[cx - w / 2, r.y - g - h], [cx - w / 2, r.y + r.h + g], [r.x + r.w + g, r.y], [r.x - g - w, r.y], [r.x + r.w + g, cy - h / 2], [r.x - g - w, cy - h / 2], [r.x, r.y - g - h], [r.x + r.w - w, r.y - g - h], [r.x, r.y + r.h + g], [r.x + r.w - w, r.y + r.h + g]].map(([x, y]) => ({ x, y, w, h }));
        // Then the map in rows one label high, nearest first: rows pack where a spiral leaves unusable gaps (40 modules in the
        // half-height pane of Both). A box off the map gets a spiral outwards from it instead, as no pane bounds it.
        let far = null;
        const rows = () => { const out = []; for (let y = view.y; y + h <= view.y2; y += h + 2) for (let x = view.x; x + w <= view.x2; x += 4) out.push({ x, y, w, h, d: Math.hypot(x + w / 2 - clamp(x + w / 2, r.x, r.x + r.w), y + h / 2 - clamp(y + h / 2, r.y, r.y + r.h)) }); return out.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x); };
        const spiral = () => Array.from({ length: 4000 }, (_, i) => { const a = (i + 1) * 2.39996, rr = 9 * Math.sqrt(i + 1); return { x: cx + rr * Math.cos(a) - w / 2, y: r.y + rr * Math.sin(a) - h / 2, w, h }; });
        const find = test => near.find(test) || (far = far || (seen ? rows() : spiral())).find(test);
        const lead = q => { const mx = q.x + w / 2, my = q.y + h / 2; return [clamp(mx, r.x, r.x + r.w), clamp(my, r.y, r.y + r.h), mx, my]; };
        // A leader over another box points at two boxes: prefer a spot whose leader crosses none, if one is within reach.
        const thru = ([x1, y1, x2, y2], o) => { for (let i = 1; i < 60; i++) { const x = x1 + (x2 - x1) * i / 60, y = y1 + (y2 - y1) * i / 60; if (x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h) return true; } return false; };
        // The same for other names: a leader running behind one chains the two (side by side: "Outside the repo - Build").
        const plain = q => { const l = lead(q); return Math.hypot(l[2] - l[0], l[3] - l[1]) < 260 && !boxes.some(o => o !== r && thru(l, o)) && !nameAt.some(o => thru(l, o)) && !leads.some(o => thru(o, q)); };
        const clean = seen && (find(q => onBp(q) && ok(q) && plain(q)) || find(q => inView(q) && ok(q) && plain(q)));
        if (seen && !clean) crowded.push(n);
        const b = clean || (seen && find(q => inView(q) && ok(q))) || (!seen && (find(ok) || near[0]));
        if (!b) { nameOutside(n.id, el.label, r, { attr: `data-el="${n.id}"`, tip: el.label + ' · ' + n.countText, tn }); return; }
        const [ex, ey, mx, my] = lead(b); leads.push([ex, ey, mx, my]);
        underLg.push(`<line data-name-leader="${n.id}" x1="${f1(ex)}" y1="${f1(ey)}" x2="${f1(mx)}" y2="${f1(my)}" style="stroke:${v('tier-' + tn)};stroke-width:${v('stroke-group')};stroke-dasharray:2 2"/>`);
        put(n, `<rect x="${f1(b.x)}" y="${f1(b.y)}" width="${f1(w)}" height="${h}" style="rx:${v('radius-node')};fill:${v('surface-panel')};stroke:${v('tier-' + tn)};stroke-width:${v('stroke-group')}"/><text x="${f1(mx)}" y="${f1(b.y + 12.5)}" text-anchor="middle" style="font:${gF};fill:${v('ink')}">${esc(el.label)}</text>`, { x: b.x - 1, y: b.y - 1, w: w + 2, h: h + 2 });
      };
      // A box with nothing drawn in it has room below its first line: a long name breaks at its spaces.
      const wrapped = n => {
        const { r, el } = n, room = Math.floor((r.w - 14) / NW), lines = [];
        if (secs.some(([id]) => data.parentOf[id] === n.id)) return false;
        for (const word of el.label.split(' ')) { const l = lines.length - 1; if (word.length > room) return false; if (l >= 0 && (lines[l] + ' ' + word).length <= room) lines[l] += ' ' + word; else lines.push(word); }
        const box = { x: r.x + 7, y: r.y + 4, w: Math.max(...lines.map(l => l.length)) * NW, h: lines.length * 13 };
        if (box.h > r.h - 8 || !free(box) || !kept(n, box)) return false;
        put(n, lines.map((l, i) => `<text x="${f1(r.x + 7)}" y="${f1(r.y + 14 + i * 13)}" style="font:${gF};fill:${v('ink')};${halo(n.fillC)}">${esc(l)}</text>`).join(''), box);
        return true;
      };
      const leads = [];
      // Greedy in order; a name left without a clean spot goes first in the next try (the sixth stands).
      let order = named.filter(n => isTop(n.id)), crowded = [];
      const logs = [taken, nameAt, textBoxes, lg, underLg, leads, outside], from = logs.map(l => l.length);
      for (let go = 0; go < 6; go++) {
        crowded = [];
        order.forEach(n => { if (!((n.r.h >= 18 && n.el.label.length * NW <= n.r.w - 14 && across(n, n.el.label)) || down(n))) beside(n); });
        if (!crowded.length || go === 5) break;
        const first = crowded; order = [...first, ...order.filter(n => !first.includes(n))];
        logs.forEach((l, i) => { l.length = from[i]; });
      }
      leads.forEach(([x1, y1, x2, y2]) => { const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 5); for (let i = 1; i < n; i++) leadSpots.push({ x: x1 + (x2 - x1) * i / n - 2, y: y1 + (y2 - y1) * i / n - 2, w: 4, h: 4 }); });
      taken.push(...leadSpots);
      named.filter(n => !isTop(n.id)).forEach(n => {
        const whole = n.el.label.length * NW <= n.r.w - 14;
        if (n.r.h >= 18 && whole && across(n, n.el.label)) return;
        if (down(n)) return;
        if (wrapped(n)) return;
        nameOutside(n.id, n.el.label, n.r, { attr: `data-el="${n.id}"`, tip: n.el.label + ' · ' + n.countText, tn: n.tn, hh: L.header * z.k });
      });
      named.forEach(n => { const a = auditOf(n.el); if (a) lg.push(badge(n.r.x + n.r.w, n.r.y, a)); });
    }
    if (iso0) Object.values(D.iso.ports).forEach(P => {
      const r = S(P), text = portName(P, nodeInfo); if (!portFits(P, r)) nameOutside(P.key, text, r, { attr: P.kind === 'file' ? `data-node="${esc(P.file)}"` : `data-port="${esc(P.key)}"`, tip: `${P.side === 'in' ? 'Input from' : 'Output to'} ${text}: ${P.edges} edge${P.edges === 1 ? '' : 's'}`, tn: 0 });
    });
    if (inset) for (const [k, x] of [['left', 0], ['right', W - gut.right - 2]]) if (gut[k]) outLg.push(`<rect data-names="${k}" x="${f1(x)}" y="0" width="${f1(gut[k] + 2)}" height="${H}" style="fill:${v('surface-panel')}"/><line x1="${f1(k === 'left' ? gut.left + 2 : x)}" x2="${f1(k === 'left' ? gut.left + 2 : x)}" y1="0" y2="${H}" style="stroke:${v('rule')};stroke-width:1px"/>`);
    map.gutter = gut; map.inset = inset;
    if (outside.length) {
      // names: how far down each side the page's own controls reach, from the top and from the bottom (index.html).
      const nm = zs.names || {}, span = Object.fromEntries(['left', 'right'].map(k => { const [a, b] = nm[k] || [0, 0]; return [k, [Math.max(pane.y, a) + 4, Math.max(pane.y + 24, (nm[k] ? H - b : pane.y2) - 4)]]; }));
      const { rows, over } = placeOutside(outside, { x: pane.x, x2: pane.x2, left: Math.max(0, gut.left - 6), right: Math.max(0, gut.right - 6), span }, textBoxes, leadSpots);
      // needNames goes by widths alone: a name lost to something lying on it, with no column set aside, asks for one, once.
      if (over.length && !gut.left && !zs.column) return render(container, data, { ...state, zoom: { ...zs, column: true } });
      map.outside = { rows, over, gutter: gut };
      rows.forEach(({ item: o, side: sd, lines, x, y, w, h, line }) => {
        const on = focEl === o.id || focPort === o.id, c = v(on ? 'accent' : o.tn ? 'tier-' + o.tn : 'ink-faint'), lx = sd === 'left' ? x + w - 4 : x + 4;
        const [x1, y1, x2, y2] = line.map(f1);
        // Over the edges and dotted, so it reads as a pointer, not as one of them; under the files, so it strikes no name.
        ptr.push(`<g data-out-line="${esc(o.id)}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:${c};stroke-width:${v(on ? 'stroke-hub' : 'stroke-group')};stroke-dasharray:2 2"/></g>`);
        lg.push(`<circle cx="${x2}" cy="${y2}" r="2.5" style="fill:${c}"/>`);
        outLg.push(`<g ${o.attr} data-out="${esc(o.id)}" style="cursor:pointer"><title>${esc(o.tip)}</title><rect x="${f1(x)}" y="${f1(y - 1)}" width="${f1(w)}" height="${h + 2}" rx="3" style="fill:${v(on ? 'accent-soft' : inset ? 'surface-panel' : 'surface-canvas')}"/>${lines.map((l, i) => `<text x="${f1(lx)}" y="${f1(y + 10 + i * OUT.line)}" text-anchor="${sd === 'left' ? 'end' : 'start'}" style="font:${v('type-group-label-compact')};fill:${v('ink')}">${esc(l)}</text>`).join('')}</g>`);
        textBoxes.push({ x, y, w, h });
      });
      // A pane too short for them all says so, never silently (the Both view's half-height pane).
      if (over.length) {
        const text = `${over.length} more names: zoom in`, w = text.length * cw * 0.92 + 14, spots = [];
        for (let y = Math.min(pane.y2, H - ((zs.names && zs.names.left) || [0, 0])[1]) - 12; y > pane.y + 12; y -= 6) for (const x of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9].map(q => q * W)) spots.push([clamp(x, w / 2 + 4, W - w / 2 - 4), y]);
        const [x, y] = spots.find(([x, y]) => !textBoxes.some(b => x - w / 2 - 2 < b.x + b.w && b.x < x + w / 2 + 2 && y - 10 < b.y + b.h && b.y < y + 10)) || spots[0];
        outLg.push(pill(x, y, text, { free: true, anchor: 'middle', attr: 'data-names-over="1"', title: over.map(o => o.text).join(', ') }));
      }
    }
    // twins plates
    (data.byPrimitive.twins || []).forEach(id => {
      const p = D.plates[id], el = data.elements[id];
      if (!p || ovw) return;
      map.elements[id] = 'drawn';
      const r = S(p), on = focEl === id, conf = memo(data, 'conf:' + id, () => conformity(data, id));
      const sx = r.x - 5;
      const lastTop = S({ x: 0, y: p.rowTops[p.rowTops.length - 1], w: 0, h: 0 }).y + 12;
      bg.push(`<line x1="${f1(sx)}" x2="${f1(sx)}" y1="${f1(r.y + r.h / 2)}" y2="${f1(lastTop)}" style="stroke:${v('ink-faint')};stroke-width:${v('stroke-group')}"/>`);
      p.rowTops.forEach(t => { const yy = S({ x: 0, y: t, w: 0, h: 0 }).y + 12; bg.push(`<line x1="${f1(sx)}" x2="${f1(r.x)}" y1="${f1(yy)}" y2="${f1(yy)}" style="stroke:${v('ink-faint')};stroke-width:${v('stroke-group')}"/>`); });
      bg.push(`<rect data-el="${id}" x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" rx="4" style="fill:${v('surface-panel')};stroke:${on ? v('accent') : v('ink-faint')};stroke-width:${on ? v('stroke-hub') : v('stroke-group')}"/>`);
      if (r.h >= 26) {
        lg.push(`<text data-el="${id}" x="${f1(r.x + 10)}" y="${f1(r.y + 14)}" style="font:${v('type-caption')};fill:${v('ink-muted')}">${esc(el.label)} · ${el.members.length} twins · ${el.interface.length} ports</text>`);
        if (r.h >= 40) { let cx = r.x + 10; el.interface.forEach(pt => { const w = pt.name.length * cw * 0.92 + 12; if (cx + w > r.x + r.w - 6) return; lg.push(`<rect x="${f1(cx)}" y="${f1(r.y + r.h - 20)}" width="${f1(w)}" height="15" rx="3" style="fill:${v('surface-node')};stroke:${v('rule')};stroke-width:1px"/><text x="${f1(cx + 6)}" y="${f1(r.y + r.h - 9)}" style="font:${v('type-count')};fill:${v('ink-muted')}">${esc(pt.name)}</text>`); cx += w + 6; }); }
      }
      // Past 4 ports the strip collapses to one "k/m" chip (twins spec; Julian, poll 2026-10-28): k the static
      // matches, coloured by the twin's worst mark. Hovering a chip draws the whole twins × ports grid, its row marked.
      const chipped = el.interface.length > 4, WORST = ['bad', 'warn', 'ok'], COL = { ok: 'state-ok', warn: 'state-warn', bad: 'state-bad' }, GLYPH = { ok: '✓', warn: '~', bad: '✕' };
      el.members.forEach(sec => {
        const s = D.sections[sec]; if (!s || s.collapsed) return;
        const sr = S(s), marks = detail && sr.w >= 120 && !chipped ? conf[sec] || [] : [];
        if (detail && sr.w >= 120 && chipped && conf[sec]) {
          const cs = conf[sec], k = cs.filter(c => c === 'ok').length, worst = WORST.find(w => cs.includes(w)) || 'ok', text = `${k}/${cs.length}`;
          const w = text.length * 6.4 + 10, x = sr.x + sr.w - 8 - w, y = sr.y + Math.min(17, Math.max(13, sr.h * 0.6)) - 9.5;
          const tip = `${el.label}: ${k} of ${cs.length} ports match statically. ` + el.interface.map((pt, i) => `${GLYPH[cs[i]]} ${pt.name}`).join(', ');
          lg.push(`<g data-el="${id}" data-twin="${esc(sec)}" data-conf="${text}" style="cursor:pointer"><title>${esc(tip)}</title><rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="13" rx="3" style="fill:${v('surface-node')};stroke:${v(COL[worst])};stroke-width:1.25px"/><text x="${f1(x + w / 2)}" y="${f1(y + 9.5)}" text-anchor="middle" style="font:${v('type-count')};fill:${v(COL[worst])}">${text}</text></g>`);
          if (state.hover && state.hover.id === id && state.hover.twin === sec) {
            const nameW = Math.max(...el.members.map(m => (data.elements[m].label || m).length)) * cw * 0.92 + 16, colW = Math.max(...el.interface.map(pt => pt.name.length)) * cw * 0.92 + 12;
            const gw = nameW + colW * el.interface.length + 8, gh = 22 + el.members.length * 16 + 6, gx = Math.max(4, x + w - gw), gy = Math.max(4, Math.min(y + 18, H - gh - 4));
            const cells = [`<rect x="${f1(gx)}" y="${f1(gy)}" width="${f1(gw)}" height="${f1(gh)}" rx="6" style="fill:${v('surface-panel')};stroke:${v('ink-faint')};stroke-width:1px"/>`];
            el.interface.forEach((pt, j) => cells.push(`<text data-head="${j}" x="${f1(gx + nameW + j * colW + colW / 2)}" y="${f1(gy + 15)}" text-anchor="middle" style="font:${v('type-count')};fill:${v('ink-muted')}">${esc(pt.name)}</text>`));
            el.members.forEach((m, r) => {
              const ry = gy + 22 + r * 16;
              if (m === sec) cells.push(`<rect x="${f1(gx + 3)}" y="${f1(ry)}" width="${f1(gw - 6)}" height="15" rx="3" style="fill:${v('accent-soft')}"/>`);
              cells.push(`<text x="${f1(gx + 8)}" y="${f1(ry + 11)}" style="font:${v('type-count')};fill:${v('ink')}">${esc(data.elements[m].label || m)}</text>`);
              (conf[m] || []).forEach((c, j) => cells.push(`<text x="${f1(gx + nameW + j * colW + colW / 2)}" y="${f1(ry + 11)}" text-anchor="middle" data-cell="${r},${j}" style="font:700 10px/1 ${v('font-ui')};fill:${v(COL[c])}">${GLYPH[c]}</text>`));
            });
            matrix.push(`<g data-twins-matrix="${esc(id)}">${cells.join('')}</g>`);
          }
        }
        marks.forEach((c, i) => {
          const x = sr.x + sr.w - 14 - (marks.length - 1 - i) * 15, y = sr.y + Math.min(17, Math.max(13, sr.h * 0.6)) - 9.5;
          const col = { ok: 'state-ok', warn: 'state-warn', bad: 'state-bad' }[c];
          lg.push(`<g><title>${esc(el.interface[i].name + ': ' + { ok: 'matches through a static edge', warn: 'matches only through overlay edges', bad: 'no matching edge' }[c])}</title><rect x="${f1(x - 6)}" y="${f1(y)}" width="12" height="12" rx="2" style="fill:${v('surface-node')};stroke:${v(col)};stroke-width:1.25px"/><text x="${f1(x)}" y="${f1(y + 9.5)}" text-anchor="middle" style="font:700 9px/1 ${v('font-ui')};fill:${v(col)}">${{ ok: '✓', warn: '~', bad: '✕' }[c]}</text></g>`);
        });
      });
      const a = auditOf(el); if (a) lg.push(badge(r.x + r.w, r.y, a));
    });
    // lanes
    (data.byPrimitive.lane || []).forEach(id => {
      const el = data.elements[id], P = D.lanes[id];
      if (!P || ovw) return;
      const prov = (el.source && el.source.provenance) || 'static', dash = provDash(prov), on = focEl === id;
      const stepEdges = data.edges.filter(e => el.steps.includes(e.dst));
      const spineSlot = stepEdges.length ? slotOf(stepEdges[0]) : 1;
      if (P.mode === 'inline') {
        if (D.sections[P.section] && D.sections[P.section].collapsed) return;
        map.elements[id] = 'drawn';
        const r = S(P), n = L.laneNotch * z.k, pt = L.lanePoint * z.k;
        bg.push(`<polygon data-el="${id}" points="${f1(r.x)},${f1(r.y)} ${f1(r.x + r.w / 2)},${f1(r.y + n)} ${f1(r.x + r.w)},${f1(r.y)} ${f1(r.x + r.w)},${f1(r.y + r.h - pt)} ${f1(r.x + r.w / 2)},${f1(r.y + r.h)} ${f1(r.x)},${f1(r.y + r.h - pt)}" style="fill:${v('lane-fill')};stroke:${on ? v('accent') : v('lane-edge')};stroke-width:${on ? v('stroke-hub') : v('stroke-group')};stroke-dasharray:${dash};stroke-linejoin:round"/>`);
        const gw = L.laneGutter * z.k, sx = r.x + gw / 2 + 1, dr = Math.min(8, gw / 2 - 2);
        // A folded middle (layout L.laneFoldAbove) leaves gaps: each disc keeps its step's own number.
        const ys = el.steps.map((s, i) => D.nodes[s] && [mid(S(D.nodes[s])).y, i]).filter(Boolean);
        if (ys.length > 1) bg.push(`<line x1="${f1(sx)}" x2="${f1(sx)}" y1="${f1(ys[0][0])}" y2="${f1(ys[ys.length - 1][0])}" style="stroke:${v('edge-' + spineSlot)};stroke-width:${v('stroke-edge-emph')};stroke-dasharray:${dash}"/>`);
        ys.forEach(([y, i]) => lg.push(dr >= 6.5 ? `<g><circle cx="${f1(sx)}" cy="${f1(y)}" r="${f1(dr)}" style="fill:${v('surface-panel')};stroke:${v('lane-edge')};stroke-width:${v('stroke-group')}"/><text x="${f1(sx)}" y="${f1(y + 3)}" text-anchor="middle" style="font:${dr >= 7.5 ? v('type-count') : v('type-count-compact')};fill:${v('ink')}">${i + 1}</text></g>` : `<circle cx="${f1(sx)}" cy="${f1(y)}" r="${f1(Math.max(2, dr))}" style="fill:${v('lane-edge')}"><title>Step ${i + 1}</title></circle>`));
        const lh = (L.laneHead - L.laneNotch) * z.k;
        if (lh >= 15 && lh < 34 && detail) lg.push(`<g data-el="${id}" style="cursor:pointer"><title>${esc(el.label)}</title><text x="${f1(r.x + 8)}" y="${f1(r.y + n + Math.min(13, lh * 0.72))}" style="font:${v('type-group-label-compact')};fill:${v('ink')}">${esc(fit(el.label + ' · ' + el.steps.length + ' steps', r.w - 16, 6.9))}</text></g>`);
        if (lh >= 34 && detail) {
          const src = prov === 'static' ? 'order from edges' : `order from ${prov}`;
          lg.push(`<g data-el="${id}" style="cursor:pointer"><text x="${f1(r.x + 10)}" y="${f1(r.y + n + 13)}" style="font:${v('type-group-label')};fill:${v('ink')}">${esc(fit(el.label, r.w - 70, 7.6))}</text><text x="${f1(r.x + r.w - 10)}" y="${f1(r.y + n + 13)}" text-anchor="end" style="font:${v('type-count')};fill:${v('ink-faint')}">${el.steps.length} steps</text><text x="${f1(r.x + 10)}" y="${f1(r.y + n + 27)}" style="font:${v('type-count')};fill:${v('ink-muted')}"><title>${esc(src + (el.source && el.source.evidence ? ': ' + el.source.evidence : ''))}</title>${esc(fit(src + (el.source && el.source.evidence ? ' · ' + el.source.evidence : ''), r.w - 20, cw * 0.92))}</text></g>`);
        }
      } else if (detail) {
        const rs = el.steps.map(s => D.nodes[s] && S(D.nodes[s]));
        if (rs.some(r => !r)) return;
        map.elements[id] = 'drawn';
        const pts = rs.map(r => [r.x + 10, r.y + r.h / 2]);
        bg.push(`<polyline data-el="${id}" points="${pts.map(p => p.map(f1).join(',')).join(' ')}" style="fill:none;stroke:${v('lane-fill')};stroke-width:7px;stroke-linejoin:round;stroke-linecap:round;opacity:.85"/>`);
        bg.push(`<polyline points="${pts.map(p => p.map(f1).join(',')).join(' ')}" style="fill:none;stroke:${on ? v('accent') : v('lane-edge')};stroke-width:${v('stroke-group')};stroke-dasharray:${dash};stroke-linejoin:round"/>`);
        rs.forEach((r, i) => { routeStep[el.steps[i]] = true; lg.push(`<g data-el="${id}" style="cursor:pointer"><title>${esc(el.label + ' · step ' + (i + 1) + ' of ' + rs.length)}</title><circle cx="${f1(r.x + 10)}" cy="${f1(r.y + r.h / 2)}" r="6.5" style="fill:${v('lane-fill')};stroke:${v('lane-edge')};stroke-width:${v('stroke-group')}"/><text x="${f1(r.x + 10)}" y="${f1(r.y + r.h / 2 + 3)}" text-anchor="middle" style="font:${v('type-count-compact')};fill:${v('ink')}">${i + 1}</text></g>`); });
        if (on) { const r = rs[0]; lg.push(pill(r.x - 6, r.y - 12, `${el.label} · ${rs.length} steps`, { stroke: v('lane-edge'), ink: v('ink') })); }
      }
    });
    // overlaps (marks drawn with nodes)
    (data.byPrimitive.overlap || []).forEach(id => { if (!ovw) map.elements[id] = 'drawn'; });
    // loops: circular ring hull
    (data.byPrimitive.loop || []).forEach(id => {
      const el = data.elements[id];
      if (el.classification !== 'circular' || ovw) return;
      const rs = el.cycle.map(m => D.nodes[m] && S(D.nodes[m])).filter(Boolean);
      if (!rs.length) return;
      map.elements[id] = 'drawn';
      const pts = hull(rs.flatMap(r => rectPts(r, 9)));
      bg.push(`<polygon data-el="${id}" points="${pts.map(p => p.map(f1).join(',')).join(' ')}" style="fill:none;stroke:${focEl === id ? v('accent') : v('ring')};stroke-width:${v('stroke-edge-emph')};stroke-linejoin:round"/>`);
      const top = pts.reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a));
      lg.push(pill(top[0], top[1] + 2, `cycle · ${el.cycle.length} files`, { stroke: v('ring'), ink: v('ink'), attr: `data-el="${id}"`, title: el.claim }));
    });
    bg.push('</g>');
  }

  // ---------- 2. edges
  const endpoint = id => {
    if (designish && D.lens && !D.lens.inside.has(id)) return { key: 'o:lens', rect: S(D.lensOut) };
    if (ovw) { const t = drawnTop(id); if (t) return { key: 's:' + t, rect: S(D.sections[t]) }; }
    if (ovw && D.foldOf[id] === 'loose' && D.loose) return { key: 'o:loose', rect: S(D.loose) };
    if (designish) {
      if (D.nodes[id]) return { key: 'n:' + id, rect: nodeRect(id), node: id };
      const fs = D.foldOf[id]; if (fs) return { key: 'f:' + fs, rect: S(D.folds[fs]) };
      const p = D.proxy[id]; if (p) return { key: 's:' + p, rect: S(D.sections[p]) };
      return null;
    }
    const r = nodeRect(id); return r ? { key: 'n:' + id, rect: r, node: id } : null;
  };
  const singles = [], bundles = {}, onRail = [];
  const inT = {}, outT = {}, inBox = {};
  // The box an edge end is counted in with lines off: a drawn file's nearest laid-out section (or the loose block); a
  // fold row counts in its section; a section, port or lens box stands for itself.
  const boxKey = (id, end) => {
    // A lane's folded middle (keyed by the lane) sits in the lane's own section.
    if (end.key[0] === 'f') { const f = D.folds[end.key.slice(2)]; return end.key === 'f:loose' ? 'o:loose' : f && f.lane ? 's:' + D.lanes[f.lane].section : 's:' + end.key.slice(2); }
    if (end.key[0] !== 'n') return end.key;
    let s = data.home[id]; while (s && !D.sections[s]) s = data.parentOf[s];
    return s ? 's:' + s : 'o:loose';
  };
  const boxRect = k => k.startsWith('s:') && D.sections[k.slice(2)] ? S(D.sections[k.slice(2)]) : k === 'o:loose' && D.loose ? S(D.loose)
    : k === 'o:lens' && D.lensOut ? S(D.lensOut) : k.startsWith('p:') && iso && iso.ports[k.slice(2)] ? S(iso.ports[k.slice(2)]) : null;
  const iso = designish ? D.iso : null, elsewhere = { edges: 0, files: 0 };
  const lensSeen = designish && D.lens ? { in: 0, cross: 0, out: 0 } : null;
  const portEnd = (side, id) => { const k = iso.portOf[side][id], P = k && iso.ports[k]; return P ? { key: 'p:' + k, rect: S(P) } : null; };
  data.edges.forEach(e => {
    let a, b;
    if (iso) {
      const si = iso.inside.has(e.src), di = iso.inside.has(e.dst);
      // One rule: an edge with no end in the isolated section is not drawn, so it is folded into the elsewhere count.
      if (!si && !di) { map.edges[e.id] = { via: 'folded', bundle: 'elsewhere', ends: ['elsewhere'] }; elsewhere.edges++; return; }
      a = si ? endpoint(e.src) : portEnd('in', e.src); b = di ? endpoint(e.dst) : portEnd('out', e.dst);
    } else { a = endpoint(e.src); b = endpoint(e.dst); }
    // Record how this frame routed the edge relative to the lens box; conserve() checks it against the lens's own counts.
    if (lensSeen && a && b) { const oa = a.key === 'o:lens', ob = b.key === 'o:lens'; lensSeen[oa && ob ? 'out' : oa || ob ? 'cross' : 'in']++; }
    if (!a || !b) return;
    if (linesOff) {
      const ka = boxKey(e.src, a), kb = boxKey(e.dst, b);
      // Zoomed out, an edge inside one box is inside that collapsed stand-in, exactly as with lines on.
      if (ka === kb && ovw) { map.edges[e.id] = { via: 'collapsed', group: ka.slice(2), ends: [ka] }; return; }
      map.edges[e.id] = { via: 'folded', bundle: 'lines-off', ends: ka === kb ? [ka] : [ka, kb] };
      if (ka === kb) inBox[ka] = (inBox[ka] || 0) + 1; else { outT[ka] = (outT[ka] || 0) + 1; inT[kb] = (inT[kb] || 0) + 1; }
      return;
    }
    // `ends`: the element keys this edge is drawn between (Q-028). Every element that stands for several edges opens
    // to the edges whose ends name it (inspect.js heldEdges). It sits on the same map.edges entry whose `via`
    // conserve() counts; conserve() itself reads only `via`.
    if (a.key === b.key) { map.edges[e.id] = { via: 'collapsed', group: a.key.slice(2), ends: [a.key] }; return; }
    const bus = busOf[e.id];
    if (designish && bus && D.rails[bus] && a.node && b.node) { onRail.push(e); map.edges[e.id] = { via: 'bus', bus, ends: [a.key, b.key] }; return; }
    let key = null, ra = a.rect, rb = b.rect;
    if ('sfpo'.includes(a.key[0]) || 'sfpo'.includes(b.key[0])) key = a.key + '>' + b.key;
    // Both ends need a laid-out home section: a loose node (Q-017) has none and is routed as itself (critic).
    else if (designish && lod === 'structure' && data.home[e.src] !== data.home[e.dst] && D.sections[data.home[e.src]] && D.sections[data.home[e.dst]]) {
      key = 's:' + data.home[e.src] + '>s:' + data.home[e.dst];
      ra = S(D.sections[data.home[e.src]]); rb = S(D.sections[data.home[e.dst]]);
    }
    if (key) { (bundles[key] = bundles[key] || { ra, rb, edges: [] }).edges.push(e); }
    else singles.push({ e, ra, rb, ends: [a.key, b.key] });
  });
  const placedPills = [], heavyOf = {};
  // Zoomed in, a count across the inner edge of a column of names would be cut in two (Q-051, critic H1): no spot for one.
  const atColumn = b => inset && ((gut.left > 0 && b.x < view.x && b.x + b.w > view.x) || (gut.right > 0 && b.x < view.x2 && b.x + b.w > view.x2));
  const pillBox = (p, n) => { const pw = ('×' + n).length * cw * 0.92 + 14; return { x: p.x - pw / 2 - 2, y: p.y - 10.5, w: pw + 4, h: 21 }; };
  // A pill keeps off other pills and box labels and, zoomed in, off every drawn file when its line allows (critic S2).
  const freeAt = (p, n, files = true) => { const a = pillBox(p, n), on = q => a.x < q.x + q.w && q.x < a.x + a.w && a.y < q.y + q.h && q.y < a.y + a.h; return !atColumn(a) && !placedPills.some(on) && !textBoxes.some(on) && (ovw || !files || !(fileBoxes().some(on) || headerKeep.some(on) || Object.values(D.folds).some(r => on(S(r))))); };
  // A pill takes the first spot along its own line, from the middle out, clear of every pill placed so far; failing
  // that, a spot spiralling out from the middle, tied back to the line by a leader (Q-034: slide, Julian's choice
  // zoomed in; the leader is the fallback that keeps "no two pills overlap" true when a line has no room).
  // `parts`: the line's own parts, longest first, when shared stretches part it (Q-052); its count sits on one of them.
  const placePill = (d, n, setLeader, parts = null) => {
    const on = alongLine(d), m0 = on(0.5);
    const along = (d.includes('C') ? [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82] : Array.from({ length: 41 }, (_, i) => 0.5 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.021)).map(on).concat(parts ? parts.slice(1).flatMap(q => { const o = alongLine(q); return [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, 0.95].map(o); }) : []);
    // On its line clear of files first; else on its line over a file (HORDE's crawl: its lines cross a grid of files,
    // and keeping off them sent 71 of 73 pills out on leaders); a leader only when its line has no room at all.
    // Zoomed out, a pill whose line's middle is on the map stays on the map (Q-045: whole-repo lost 6 to 12 of 40 off its edge).
    const onMap = p => { const b = pillBox(p, n); return b.x >= 0 && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H; }, clearOf = p => onPane(pillBox(p, n)), keep = !ovw ? () => true : clearOf(m0) ? clearOf : onMap(m0) ? onMap : () => true;
    let at = along.find(p => keep(p) && freeAt(p, n)) || along.find(p => keep(p) && freeAt(p, n, false));
    // No free spot on the map: off it, on its leader, rather than on top of a name.
    for (const far of ovw ? [keep, onMap, () => true] : [keep]) for (let i = 1; i <= (ovw ? 400 : 120) && !at; i++) { const a = i * 0.9, rr = 10 + i * (ovw ? 1.2 : 2.4), p = { x: m0.x + rr * Math.cos(a), y: m0.y + rr * Math.sin(a) }; if (far(p) && freeAt(p, n)) { at = p; setLeader({ x1: m0.x, y1: m0.y, x2: p.x, y2: p.y }); } }
    placedPills.push(pillBox(at || m0, n));
    return at || m0;
  };
  // Box totals: a tab on the box's bottom border, ↑ folded edges leaving, ↓ entering (and, lines off, those inside).
  // Placed before the pills so the pills avoid them.
  let fileBoxCache = null;
  const fileBoxes = () => fileBoxCache || (fileBoxCache = Object.keys(D.nodes).map(id => nodeRect(id)).filter(Boolean));
  const totalsTab = k => {
    const r = boxRect(k); if (!r) return;
    // Sized with the count font's own character width (cw × 0.92, as pill() uses): narrower, and the text ran past the tab.
    const t = `↑${outT[k] || 0} ↓${inT[k] || 0}${inBox[k] ? ' · ' + inBox[k] + ' inside' : ''}`, tw = t.length * cw * 0.92 + 14;
    const title = `${outT[k] || 0} edges leave this box and ${inT[k] || 0} enter it${inBox[k] ? `; ${inBox[k]} run inside it` : ''}${linesOff ? ' (lines are off)' : ', folded into the lines'}. Click to list them.`;
    // The tab opens to exactly the edges it counts (ADR 0029; inspect.js heldEdges 't:'): critic F1, it opened to nothing.
    const holds = `data-totals="${esc(k)}" data-holds="t:${esc(k)}" data-count="${(outT[k] || 0) + (inT[k] || 0) + (inBox[k] || 0)}" style="cursor:pointer"`;
    const onText = (x, y, w, h) => textBoxes.some(q => x < q.x + q.w && q.x < x + w && y < q.y + q.h && q.y < y + h);
    // Zoomed in a tab also keeps off every drawn file (a box's bottom padding is ~6 px at structure zoom: big-bus).
    const hit = (x, y, w, h) => atColumn({ x, y, w, h }) || placedPills.some(q => x < q.x + q.w && q.x < x + w && y < q.y + q.h && q.y < y + h) || onText(x, y, w, h) || (!ovw && fileBoxes().some(q => x < q.x + q.w && q.x < x + w && y < q.y + q.h && q.y < y + h));
    // Zoomed out, the tab of a box wholly on the map stays on the map (Q-045: a tab spiralled off its top edge, unread).
    const onMap = ovw && r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, offMap = (x, y, w, h) => onMap && (x < 0 || y < 0 || x + w > W || y + h > H), inPane = onMap && onPane(r), off = (x, y, w, h) => (inPane ? !onPane({ x, y, w, h }) : offMap(x, y, w, h));
    if (ovw && tw > r.w - 4) {
      // Zoomed out, a box narrower than its tab stacks it, ↑ over ↓ (over "n in"), inside its own bounds: the first
      // place from its lower end upwards clear of every label and tab. Whole-repo's 30 px columns leave only 38 px gaps
      // between their turned labels, too short for a 60 px tab run down the box (critic S1: it covered "impl").
      const rows = [`↑${outT[k] || 0}`, `↓${inT[k] || 0}`, ...(inBox[k] ? [`${inBox[k]} in`] : [])];
      const sw = Math.max(...rows.map(x => x.length)) * cw * 0.82 + 8, sh = rows.length * 11 + 4, x = r.x + r.w / 2 - sw / 2;
      if (sw <= r.w - 2) {
        let y = null; for (let yy = r.y + r.h - sh - 3; yy >= r.y + 3; yy -= 3) if (!hit(x, yy, sw, sh)) { y = yy; break; }
        if (y != null) {
          placedPills.push({ x, y, w: sw, h: sh });
          lg.push(`<g ${holds}><title>${esc(title)}</title><rect x="${f1(x)}" y="${f1(y)}" width="${f1(sw)}" height="${f1(sh)}" rx="4" style="fill:${v('surface-panel')};stroke:${v('rule')};stroke-width:1px"/>${rows.map((row, i) => `<text x="${f1(x + sw / 2)}" y="${f1(y + 11 + i * 11)}" text-anchor="middle" style="font:${v('type-count-compact')};fill:${v('ink')}">${esc(row)}</text>`).join('')}</g>`);
          return;
        }
      }
    }
    // Along the bottom border from the middle out, then the top border: a nested box's bottom sits just above its
    // parent's, so their tabs would otherwise stack (stress case deep-nesting, lines off).
    // Then its side borders and just inside its lower edge (twins sit 18 px apart: big-family, lines off, structure).
    const xs = [0, -0.3, 0.3, -0.45, 0.45], spots = [...xs.map(f => [r.x + r.w / 2 + f * r.w, r.y + r.h]), ...xs.map(f => [r.x + r.w / 2 + f * r.w, r.y]),
      [r.x + r.w, r.y + r.h / 2], [r.x, r.y + r.h / 2], [r.x + r.w / 2, r.y + r.h - 13], [r.x + r.w / 2, r.y + r.h / 2],
      ...xs.map(f => [r.x + r.w / 2 + f * r.w, r.y - 6])]; // last, higher on the top border: clear of the name in the header (Q-051)
    let at = spots.find(([x, y]) => !hit(x - tw / 2 - 2, y - 10.5, tw + 4, 21) && !off(x - tw / 2 - 2, y - 10.5, tw + 4, 21)), lead = null;
    // Last resort, as for pills: spiral out from the bottom border's middle, tied back to it by a leader.
    for (const far of ovw ? [off, offMap, () => false] : [off]) for (let i = 1; i <= 160 && !at; i++) { const a = i * 0.9, rr = 12 + i * 2.4, p = [r.x + r.w / 2 + rr * Math.cos(a), r.y + r.h + rr * Math.sin(a)]; if (!hit(p[0] - tw / 2 - 2, p[1] - 10.5, tw + 4, 21) && !far(p[0] - tw / 2 - 2, p[1] - 10.5, tw + 4, 21)) { at = p; lead = p; } }
    const [tx, ty] = at || spots[0];
    if (lead) (ovw ? underLg : lg).push(`<line data-tab-leader="${esc(k)}" x1="${f1(r.x + r.w / 2)}" y1="${f1(r.y + r.h)}" x2="${f1(tx)}" y2="${f1(ty)}" style="stroke:${v('rule')};stroke-width:1px;stroke-dasharray:2 2"/>`);
    placedPills.push({ x: tx - tw / 2 - 2, y: ty - 10.5, w: tw + 4, h: 21 });
    lg.push(`<g ${holds}>${pill(tx, ty, t, { free: true, anchor: 'middle', stroke: v('rule'), ink: v('ink'), title })}</g>`);
  };
  // A one-edge bundle is drawn as that edge.
  Object.entries(bundles).forEach(([key, b]) => { if (b.edges.length === 1) { const cut = key.indexOf('>', 2); singles.push({ e: b.edges[0], ra: b.ra, rb: b.rb, ends: [key.slice(0, cut), key.slice(cut + 1)] }); delete bundles[key]; } });
  // Arrivals (Q-034): lines ending on one element never land closer than an arrowhead (ARROW px) apart. Spread down its
  // side when its height leaves that room (stress case long-names: five on one point); otherwise, and always from
  // eight up (Julian, 2026-10-28; wide-hub: 40 on one point), they end on a collector bar beside it with one arrow in.
  // The critic found the first spread 1.8 px apart on HORDE: distinct coordinates, one point to the eye. Bundle lines
  // and single edges alike, zoomed out too. Every edge is still its own line; the bar opens to the edges it gathers.
  const ARROW = 9, arrive = {}, collectors = [];
  {
    const byEnd = {}, lines = [...Object.entries(bundles).map(([key, b]) => { const cut = key.indexOf('>', 2); return { id: 'b:' + key, ra: b.ra, rb: b.rb, end: key.slice(cut + 1), e: b.edges[0], edges: b.edges }; }),
      ...singles.map(sg => ({ id: sg.e.id, ra: sg.ra, rb: sg.rb, end: sg.ends[1], e: sg.e, edges: [sg.e] }))];
    lines.forEach(l => { (byEnd[l.end] = byEnd[l.end] || []).push(l); });
    const order = (p, q) => mid(p.ra).y - mid(q.ra).y || mid(p.ra).x - mid(q.ra).x || (p.id < q.id ? -1 : 1);
    Object.entries(byEnd).filter(([, g]) => g.length >= 2).sort(([a], [b]) => (a < b ? -1 : 1)).forEach(([end, g]) => {
      g.sort(order);
      const b = g[0].rb;
      if (g.length < 8 && b.h / (g.length + 1) >= ARROW) { g.forEach((l, i) => { arrive[l.id] = { x: b.x, y: b.y + b.h * (i + 1) / (g.length + 1), w: b.w, h: 0, spread: true }; }); return; }
      const fromLeft = g.filter(l => mid(l.ra).x < b.x).length >= g.length / 2, off = Math.min(16, Math.max(8, 18 * z.k)), bx = fromLeft ? b.x - off : b.x + b.w + off; // inside the gap beside it, zoomed out too
      const want = Math.max(b.h, Math.min(g.length * 5, 220)), room = designish && !ovw ? routerFor(D).clearAround((bx - z.x) / z.k, (mid(b).y - z.y) / z.k).map(y => y * z.k + z.y) : [-Infinity, Infinity];
      // Centred on its element, then moved or shortened to keep off a wider box above or below it (Q-050).
      const y0 = Math.max(room[0], Math.min(mid(b).y - want / 2, room[1] - want)), span = Math.min(want, room[1] - y0);
      g.forEach((l, i) => { arrive[l.id] = { x: bx, y: y0 + span * (i + 0.5) / g.length, w: 0, h: 0, bar: end }; });
      collectors.push({ key: end, x: bx, y1: y0, y2: y0 + span, to: fromLeft ? b.x : b.x + b.w, y: mid(b).y, e: g[0].e, n: g.reduce((a, l) => a + l.edges.length, 0) });
    });
  }
  // A rail inside its own section (Q-050) carries its label at the section's right edge: above the rail stands the
  // section's name, and at its near end the count of its merged taps. Its place is taken before any pill is placed.
  const insideLabel = id => { const R = D.rails[id], s = S(D.sections[R.inside]), el = data.elements[id], n = el.edges.filter(e => data.edgeById[e]).length, w = `${el.label} · ${n}`.length * cw * 0.92 + 14, x2 = s.x + s.w - 6; return { x: x2 - w, x2, y: R.y * z.k + z.y - 8.5, w, h: 17 }; };
  if (designish && !ovw && !linesOff && decor > 0) Object.keys(D.rails).filter(id => D.rails[id].inside).forEach(id => textBoxes.push(insideLabel(id)));
  // Zoomed in, a line whose plain curve would run through a file goes round it, along the gaps between files (Q-050;
  // Julian, 2026-12-26: "fix ... the crossing lines"). Not zoomed out, where no file is drawn, nor mid-morph; nor,
  // past ROUTE_LIVE lines, while a section is dragged or the zoom turns (state.moving): each step routes afresh, and the
  // whole of HORDE takes a second or so. A pane whose own routes stand (Both, the other pane turning) keeps them. The viewer draws once more when the hand stops.
  const ROUTE_LIVE = 600, pathOf = {}, ownOf = {}, sharedBy = {}, merged = [], mergedTurns = [], router = designish && !ovw && !linesOff && map.settled && !(state.moving && singles.length + Object.keys(bundles).length > ROUTE_LIVE && !routed(D, z.k)) ? routerFor(D) : null;
  const world = r => ({ x: Math.round((r.x - z.x) / z.k * 10) / 10, y: Math.round((r.y - z.y) / z.k * 10) / 10, w: Math.round(r.w / z.k * 10) / 10, h: Math.round(r.h / z.k * 10) / 10 });
  const edgeTitle = e => `${(nodeInfo(e.src) || {}).label} → ${(nodeInfo(e.dst) || {}).label} · ${e.kind}${e.role ? ' / ' + e.role : ''} · ${e.provenance}${e.condition ? ' · ' + e.condition.condition : ''}`;
  const edgeFocus = e => {
    if (!rel) return { emph: false, dim: false };
    const nodeF = focus.type === 'node' ? (e.src === focus.id || e.dst === focus.id) : focus.type === 'edge' ? e.id === focus.id : rel.has(e.src) && rel.has(e.dst);
    return { emph: nodeF, dim: !nodeF };
  };
  // Bus spec: past BUS_MERGE taps on one side of a rail, taps from the same section merge into one with a count. A merged
  // tap also splits by provenance, since "each tap keeps its own provenance pattern". Its edges stay `via: 'bus'` (in the
  // bus, counted by the meter); `tap` names the merged tap, which opens to exactly them (ADR 0029, inspect.js heldEdges).
  const BUS_MERGE = 20;
  const tapGroups = (bus, es, sideOf) => {
    const bySide = {}, out = [];
    es.forEach(e => (bySide[sideOf(e)] = bySide[sideOf(e)] || []).push(e));
    Object.keys(bySide).sort().forEach(side => {
      const list = bySide[side];
      if (list.length <= BUS_MERGE) { list.forEach(e => out.push({ edges: [e] })); return; }
      const by = {};
      list.forEach(e => { const k = `${bus}|${data.home[e.src] || '-'}|${e.provenance}|${side}`; (by[k] = by[k] || []).push(e); });
      Object.keys(by).sort().forEach(k => {
        if (by[k].length === 1) { out.push({ edges: by[k] }); return; }
        by[k].forEach(e => { map.edges[e.id].tap = 'm:' + k; });
        // j: this group's place among its section's merged groups, so two provenances from one section never share a
        // comb (critic H2: interleaved runtime taps vanished under the static comb).
        const pre = k.split('|').slice(0, 2).join('|'), j = out.filter(o => o.key && o.key.slice(2).split('|').slice(0, 2).join('|') === pre && o.side === side).length;
        out.push({ key: 'm:' + k, side, edges: by[k], j });
      });
    });
    return out;
  };
  // Where a merged tap's line meets the rail: first a gap between two of its own files (so the line runs between file
  // rows), then any spot along its comb; the nearest to the comb's middle that is 9 px (the spec's memberGap) from every
  // other tap and crosses no drawn file on its way (`clear`), so banks side by side, or one moved off the row grid
  // (critic M3), each take their own clear line. With no clear spot it takes the nearest free one: the stress test says
  // whether any tap still crosses a file.
  const freeAlong = (used, cands, lo, hi, clear) => {
    const c = (lo + hi) / 2, scan = []; for (let p = Math.ceil(lo); p <= hi; p++) scan.push(p);
    const by = xs => xs.slice().sort((a, b) => Math.abs(a - c) - Math.abs(b - c) || a - b), free = q => used.every(u => Math.abs(u - q) >= 9);
    const at = by(cands).find(q => free(q) && clear(q)) ?? by(scan).find(q => free(q) && clear(q)) ?? by(cands).find(free) ?? c;
    used.push(at); return at;
  };
  // ticks: one short path per source file; bar: the comb joining them; tap: the one line from the bar to the rail. An
  // edge in focus gets its own emphasised tick, so an edge opened from the list stands out from its siblings (critic M6).
  const mergedTap = (g, ticks, bar, tap, jx, jy, px, py, side) => {
    const e = g.edges[0], emph = g.edges.some(x => edgeFocus(x).emph), st = edgeStyle(e, emph, hoverTier(e, emph)), n = g.edges.length;
    const sec = data.home[e.src], from = sec && data.elements[sec] ? data.elements[sec].label : 'files in no section';
    const tk = g.edges.map((x, i) => { const f = edgeFocus(x).emph; return `<path${f ? ` data-edge="${x.id}"` : ''} d="${ticks[i]}" style="${edgeStyle(x, f, hoverTier(x, f))}"/>`; }).join('');
    map.drawn.add(g.key);
    const pw = String(n).length * cw * 0.92 + 14, x = px + (side === 'start' ? 4 : side === 'end' ? -4 - pw : -pw / 2); textBoxes.push({ x: x - 2, y: py - 10.5, w: pw + 4, h: 21 });
    return `<g data-holds="${esc(g.key)}" data-count="${n}" style="cursor:pointer"><title>${esc(`${n} taps from ${from} merged into one (${e.provenance}). Click to list the edges.`)}</title><path d="${bar}" style="${st}"/><path d="${tap}" style="${st}"/>${tk}<circle cx="${f1(jx)}" cy="${f1(jy)}" r="3" data-taps="${n}" style="fill:${v('edge-' + slotOf(e))}"/>${pill(px + (side === 'start' ? 4 : side === 'end' ? -4 : 0), py, String(n), { anchor: side, stroke: v('edge-' + slotOf(e)), ink: v('ink') })}</g>`;
  };
  // rails
  // Buses are drawn first, into layers of their own (added in their old place below), so the ×N pills and tabs keep off a
  // merged tap's count (Q-050 critic H4: a ×2 covered the presets' 45).
  const busEg = [], busLg = [];
  const drawBuses = (eg, lg) => {
    (data.byPrimitive.bus || []).forEach(id => {
      const R = D.rails[id], el = data.elements[id];
      if (!R) return;
      map.elements[id] = 'drawn';
      const mine = onRail.filter(e => busOf[e.id] === id);
      if (!mine.length) return;
      const slot = slotOf({ role: el.contract && el.contract.role, kind: mine[0].kind });
      const c = v('edge-' + slot), on = focEl === id || (state.hover && state.hover.id === id);
      const anyRel = rel && mine.some(e => rel.has(e.src) && rel.has(e.dst));
      const gOp = rel && !anyRel && !on ? 0.22 : 1;
      eg.push(`<g data-el="${id}" style="opacity:${gOp}">`);
      const exits = new Set(), used = []; // used: where taps already meet the rail
      // A tap or exit whose straight line would run through a file goes round it (Q-050); the rail then reaches to where
      // it meets. `far` keeps those points; `round` returns the way in screen units, or null for a straight line.
      const far = [], ends = R.o === 'v' ? [R.y1, R.y2] : [R.x1, R.x2], round = (r, at) => {
        const taken = used.map(u => (u - (R.o === 'v' ? z.y : z.x)) / z.k);
        // 9 px from every other tap (the spec's memberGap); on a rail with no such gap left, closer rather than through a file.
        const q = router && [9, 3, 0].reduce((got, px) => got || router.toRail(world(r), R.o, (at - (R.o === 'v' ? z.x : z.y)) / z.k, taken, px / z.k, ends), null);
        if (!q) return null;
        const sx = q.sx * z.k + z.x, x1 = q.x1 * z.k + z.x, meet = q.meet * z.k + (R.o === 'v' ? z.y : z.x); used.push(meet); far.push(meet);
        return { meet, pts: R.o === 'v' ? [{ x: sx, y: mid(r).y }, { x: x1, y: mid(r).y }, { x: x1, y: meet }, { x: at, y: meet }] : [{ x: sx, y: mid(r).y }, { x: x1, y: mid(r).y }, { x: x1, y: at }] };
      };
      let fr = null; const files = () => fr || (fr = Object.keys(D.nodes).map(nodeRect).filter(Boolean)); // drawn files, once a rail merges
      // A comb sits beyond every drawn file of its section, not just its own sources: a second comb 5 px further out
      // would otherwise land in the next row of files (horizontal rail, wrapping flow section).
      const homeRects = src => Object.keys(D.nodes).filter(n => data.home[n] === data.home[src]).map(nodeRect).filter(Boolean);
      if (R.o === 'v') {
        const rx = R.x * z.k + z.x, railAt = eg.push('') - 1; let y1 = R.y1 * z.k + z.y, y2 = R.y2 * z.k + z.y;
        const rail = () => (`<line x1="${f1(rx)}" x2="${f1(rx)}" y1="${f1(y1 - 6)}" y2="${f1(y2 + 6)}" style="stroke:${c};stroke-width:${on ? 4.5 : v('stroke-rail')};stroke-linecap:round"/>`);
        tapGroups(id, mine, e => (nodeRect(e.src).x + nodeRect(e.src).w <= rx ? 'l' : 'r')).forEach(g => {
          if (g.key) { // merged: a comb along the files' near edges, one tap from its middle to the rail
            const rs = g.edges.map(e => nodeRect(e.src)), left = g.side === 'l';
            const all = homeRects(g.edges[0].src), ex = left ? Math.max(...all.map(r => r.x + r.w)) : Math.min(...all.map(r => r.x)), cx = ex + (left ? 6 + 5 * g.j : -6 - 5 * g.j);
            const ys = rs.map(r => mid(r).y), y0 = Math.min(...ys), y1 = Math.max(...ys), so = ys.slice().sort((a, b) => a - b);
            const xa = Math.min(cx, rx), xb = Math.max(cx, rx), clear = y => !files().some(r => y > r.y && y < r.y + r.h && r.x < xb && r.x + r.w > xa);
            const ty = freeAlong(used, so.length > 1 ? so.slice(1).map((p, i) => (p + so[i]) / 2) : so, y0, y1, clear);
            const way = round({ x: cx, y: ty, w: 0, h: 0 }, rx);
            eg.push(mergedTap(g, rs.map(r => `M${f1(left ? r.x + r.w : r.x)} ${f1(mid(r).y)}H${f1(cx)}`), `M${f1(cx)} ${f1(y0)}V${f1(y1)}`, way ? bentPath(way.pts, 6) : `M${f1(cx)} ${f1(ty)}H${f1(rx)}`, rx, way ? way.meet : ty, cx, ty, left ? 'start' : 'end'));
            return;
          }
          const e = g.edges[0], a = nodeRect(e.src), ay = mid(a).y, { emph } = edgeFocus(e);
          const ax = a.x + a.w <= rx ? a.x + a.w : a.x, way = round(a, rx), jy = way ? way.meet : ay; if (!way) used.push(ay);
          eg.push(`<path data-edge="${e.id}" d="${way ? bentPath(way.pts, 6) : `M${f1(ax)} ${f1(ay)}H${f1(rx)}`}" style="${edgeStyle(e, emph, hoverTier(e, emph))}"><title>${esc(edgeTitle(e))}</title></path><circle cx="${f1(rx)}" cy="${f1(jy)}" r="3" style="fill:${c}"/>`);
        });
        mine.forEach(e => {
          const b = nodeRect(e.dst), by = mid(b).y, bx = b.x >= rx ? b.x : b.x + b.w;
          if (!exits.has(e.dst)) { exits.add(e.dst); const way = round(b, rx), jy = way ? way.meet : by; eg.push(`<path data-exit-of="${id}" d="${way ? bentPath(way.pts.reverse(), 6) : `M${f1(rx)} ${f1(by)}H${f1(bx)}`}" style="stroke:${c};stroke-width:${v('stroke-edge-emph')};fill:none" marker-end="url(#${uid}-${slot}-${glyphOf(e)})"/><circle cx="${f1(rx)}" cy="${f1(jy)}" r="2.5" style="fill:${v('surface-canvas')};stroke:${c};stroke-width:1.25px"/>`); }
        });
        y1 = Math.min(y1, ...far); y2 = Math.max(y2, ...far); eg[railAt] = rail();
        lg.push(`<g style="opacity:${decor * gOp}">${pill(rx, y2 + 20, `${el.label} · ${mine.length}`, { anchor: 'middle', stroke: c, ink: v('ink'), attr: `data-el="${id}" data-bus-count="${mine.length}" style="cursor:pointer"`, title: el.contract && el.contract.signature })}${on && el.contract ? pill(rx, y2 + 40, el.contract.signature, { anchor: 'middle', stroke: c, ink: v('ink'), fill: v('surface-node') }) : ''}</g>`);
      } else {
        const ry = R.y * z.k + z.y, railAt = eg.push('') - 1; let x1 = R.x1 * z.k + z.x, x2 = R.x2 * z.k + z.x;
        const rail = () => (`<line x1="${f1(x1 - 6)}" x2="${f1(x2 + 6)}" y1="${f1(ry)}" y2="${f1(ry)}" style="stroke:${c};stroke-width:${on ? 4.5 : v('stroke-rail')};stroke-linecap:round"/>`);
        tapGroups(id, mine, e => (nodeRect(e.src).y + nodeRect(e.src).h < ry ? 'a' : 'b')).forEach(g => {
          if (g.key) {
            // Sources in a wrapping flow section sit in rows: a tick runs out of its file's side into the column gap and
            // down (or up) the gap to the comb, never through the file below it (critic M4).
            const rs = g.edges.map(e => nodeRect(e.src)), above = g.side === 'a', gap = L.flowGap * z.k / 2;
            const all = homeRects(g.edges[0].src), ey = above ? Math.max(...all.map(r => r.y + r.h)) : Math.min(...all.map(r => r.y)), cy = ey + (above ? 6 + 5 * g.j : -6 - 5 * g.j);
            const gx = rs.map(r => r.x + r.w + Math.min(gap, 10)), x0 = Math.min(...gx), x1 = Math.max(...gx);
            const ya = Math.min(cy, ry), yb = Math.max(cy, ry), clear = x => !files().some(r => x > r.x && x < r.x + r.w && r.y < yb && r.y + r.h > ya);
            const tx = freeAlong(used, [...new Set(gx)], x0, R.inside ? x0 : x1, clear); // inside: at the near end, clear of the bus's name at the far one
            eg.push(mergedTap(g, rs.map((r, i) => `M${f1(r.x + r.w)} ${f1(mid(r).y)}H${f1(gx[i])}V${f1(cy)}`), `M${f1(x0)} ${f1(cy)}H${f1(x1)}`, `M${f1(tx)} ${f1(cy)}V${f1(ry)}`, tx, ry, tx, cy + (above ? 12 : -12), 'middle'));
            return;
          }
          const e = g.edges[0], a = nodeRect(e.src), ax = mid(a).x, { emph } = edgeFocus(e);
          const ay = a.y + a.h < ry ? a.y + a.h : a.y, way = round(a, ry), jx = way ? way.meet : ax; if (!way) used.push(ax);
          eg.push(`<path data-edge="${e.id}" d="${way ? bentPath(way.pts, 6) : `M${f1(ax)} ${f1(ay)}V${f1(ry)}`}" style="${edgeStyle(e, emph, hoverTier(e, emph))}"><title>${esc(edgeTitle(e))}</title></path><circle cx="${f1(jx)}" cy="${f1(ry)}" r="3" style="fill:${c}"/>`);
        });
        mine.forEach(e => {
          const b = nodeRect(e.dst);
          if (!exits.has(e.dst)) {
            exits.add(e.dst);
            const bx = mid(b).x;
            if (b.y > ry) { const way = round(b, ry); eg.push(`<path data-exit-of="${id}" d="${way ? bentPath(way.pts.reverse(), 6) : `M${f1(bx)} ${f1(ry)}V${f1(b.y)}`}" style="stroke:${c};stroke-width:${v('stroke-edge-emph')};fill:none" marker-end="url(#${uid}-${slot}-${glyphOf(e)})"/>`); }
            else { eg.push(`<path d="M${f1(b.x - 18)} ${f1(ry)}H${f1(b.x)}" style="stroke:${c};stroke-width:${v('stroke-edge-emph')};fill:none" marker-end="url(#${uid}-${slot}-${glyphOf(e)})"/><path d="M${f1(b.x + b.w + 18)} ${f1(ry)}H${f1(b.x + b.w)}" style="stroke:${c};stroke-width:${v('stroke-edge-emph')};fill:none" marker-end="url(#${uid}-${slot}-${glyphOf(e)})"/>`); }
          }
        });
        x1 = Math.min(x1, ...far); x2 = Math.max(x2, ...far); eg[railAt] = rail();
        lg.push(`<g style="opacity:${decor * gOp}">${pill(R.inside ? insideLabel(id).x2 : x1 - 6, R.inside ? ry : ry - 14, `${el.label} · ${mine.length}`, { anchor: R.inside ? 'end' : 'start', stroke: c, ink: v('ink'), attr: `data-el="${id}" data-bus-count="${mine.length}" style="cursor:pointer"`, title: el.contract && el.contract.signature })}${on && el.contract ? pill(x1 - 6, ry - 34, el.contract.signature, { stroke: c, ink: v('ink'), fill: v('surface-node') }) : ''}</g>`);
      }
      eg.push('</g>');
    });
  };
  if (decor > 0 && !ovw) drawBuses(busEg, busLg);
  // How a line that stands for several edges looks: a bundle's look (Q-040), heavier the more it holds (Q-052).
  const lookOf = es => { const slots = new Set(es.map(slotOf)), prov = leastTrusted(new Set(es.map(e => e.provenance))); return { slots, slot: slots.size === 1 ? [...slots][0] : 0, prov, dash: TRUST.includes(prov) ? provDash(prov) : provDash('inferred') }; };
  const weightOf = (L, n) => (L.slots.size > 1 ? 1.25 : f1(Math.min(3, 1 + Math.round(Math.log2(n)) * 0.3)));
  const kindsIn = es => { const by = {}; es.forEach(e => { const k = `${e.role || e.kind} (${e.provenance})`; by[k] = (by[k] || 0) + 1; }); return Object.keys(by).sort((a, b) => by[b] - by[a] || (a < b ? -1 : 1)).map(k => `${by[k]} ${k}`).join(' · '); };
  // Routed once the buses stand, so that lines side by side keep off rails and taps too (Q-052).
  if (router) {
    // Which lines there are and where they run depends on the layout and the zoom, not the pan, so a pan reuses them.
    const lines = [...Object.entries(bundles).map(([key, b]) => ['b:' + key, b.ra, b.rb, b.edges]), ...singles.map(sg => [sg.e.id, sg.ra, sg.rb, [sg.e]])];
    const plan = router.plan && router.plan.k === z.k ? router.plan : (router.plan = { k: z.k, by: new Map() }), runs = [];
    if (!plan.done) router.begin();
    // The first run stays outside its own box and the last outside the box, or the collector bar, it leads to: moved
    // further in, the line would overshoot and come back.
    const outside = ([lo, hi], at, box, side, gap) => { const x = side === 'l' ? box.x - gap - at : box.x + box.w + gap - at; return side === 'l' ? [Math.min(lo, x), Math.min(hi, x)] : [Math.max(lo, x), Math.max(hi, x)]; };
    if (!plan.done) lines.forEach(([id, ra, rb, es]) => {
      const at = arrive[id], off = r => ({ ...r, x: r.x - z.x, y: r.y - z.y }), n = edgePath(off(ra), off(at || rb)).match(/-?[\d.]+/g).map(Number), a = world(ra), b = world(rb), by = at ? Math.round((mid(at).y - z.y) / z.k * 10) / 10 : b.y + b.h / 2;
      if (!router.crosses(n.map(c => c / z.k))) return;
      const slots = new Set(es.map(slotOf)), cls = `${slots.size === 1 ? [...slots][0] : 0}|${leastTrusted(new Set(es.map(e => e.provenance)))}`;
      const r = router.route(a, b, at && at.bar ? (at.x < rb.x ? 'l' : 'r') : null, by), t = r.turns.slice();
      plan.by.set(id, { r, t, a, b, by, end: at && at.bar ? Math.round((at.x - z.x) / z.k * 10) / 10 : r.side === 'l' ? b.x : b.x + b.w });
      const line = plan.by.get(id), ends = [a.y + a.h / 2, ...r.turns, by], last = r.turns.length - 1;
      // A long way out of its file, or into the other, runs level at the file's own height: it takes a track by a small
      // jog near the file (`hop`: where the jog stands and how far it goes).
      const hop = (key, y, side, x) => {
        const len = Math.abs(x - side); if (len <= 30) return;
        const jx = side + Math.sign(x - side) * Math.min(12, len / 3), lo = Math.min(x, jx), hi = Math.max(x, jx), h = line[key] = { x: jx, d: 0 };
        h.slack = router.slack('h', y, lo, hi).map(d => Math.max(-1.5 * TRACK / z.k, Math.min(1.5 * TRACK / z.k, d)));
        runs.push({ line: id, cls, o: 'h', at: y, lo, hi, slack: h.slack, hop: true, set: d => { h.d = d; } });
      };
      hop('out', ends[0], t[0] > a.x + a.w ? a.x + a.w : a.x, t[0]); hop('into', by, line.end, t[t.length - 1]);
      r.turns.forEach((v, i) => { const p = ends[i], q = ends[i + 2], o = i % 2 ? 'h' : 'v', lo = Math.min(p, q), hi = Math.max(p, q); let room = router.slack(o, v, lo, hi); if (!i) room = outside(room, v, a, v > a.x + a.w / 2 ? 'r' : 'l', 6); if (i === last) room = outside(room, v, b, r.side, at && at.bar ? Math.abs(at.x - (r.side === 'l' ? rb.x : rb.x + rb.w)) / z.k + 1 : 6); runs.push({ line: id, cls, o, at: v, lo, hi, slack: room, set: d => { t[i] = v + d; } }); });
    });
    if (!plan.done) {
      const pitch = TRACK / z.k, bars = busRuns([...busEg, ...collectors.map(c => `<line x1="${c.x}" x2="${c.x}" y1="${c.y1}" y2="${c.y2}"`)].join('')).map(([o, pos, lo, hi]) => { const [p, q] = o === 'v' ? [z.x, z.y] : [z.y, z.x]; return { o, pos: (pos - p) / z.k, lo: (lo - q) / z.k, hi: (hi - q) / z.k }; });
      settleTracks(runs, pitch, bars); plan.done = true;
      // Moving one run lengthens the runs it joins, which can take them into a file the gap's middle cleared. Such a line
      // moves one run to another track, else every run to the track nearest its gap's middle, else to the middles.
      const room = new Map(); runs.forEach(q => { if (!q.hop) (room.get(q.line) || room.set(q.line, []).get(q.line)).push([q.at, q.slack]); });
      plan.by.forEach((line, id) => {
        const { r, t, a, by, end, out, into } = line, ay = a.y + a.h / 2, y0 = () => ay + (out ? out.d : 0), y1 = () => by + (into ? into.d : 0);
        const at = line.at = T => {
          const n = T.length - 1, pts = [{ x: T[0] > a.x + a.w ? a.x + a.w : a.x, y: ay }]; if (out) pts.push({ x: out.x, y: ay }, { x: out.x, y: y0() });
          pts.push({ x: T[0], y: y0() }); for (let i = 1; i <= n; i += 2) pts.push({ x: T[i - 1], y: T[i] }, { x: T[i + 1], y: T[i] });
          pts.push({ x: T[n], y: y1() }); if (into) pts.push({ x: into.x, y: y1() }, { x: into.x, y: by }); pts.push({ x: end, y: by }); return pts;
        };
        if (router.hits(at(t))) {
          const slack = i => (room.get(id).find(q => q[0] === r.turns[i]) || [0, [0, 0]])[1], T = r.turns.map((c, i) => tracksIn(c, slack(i), pitch)), was = [out && out.d, into && into.d];
          const tries = [...T.flatMap((xs, i) => xs.map(x => t.map((c, j) => (j === i ? x : c)))), T.map(xs => xs[0]), r.turns], jogs = [[was[0], was[1]], ...(out || into ? [[0, was[1]], [was[0], 0], [0, 0]] : [])];
          const set = ([p, q]) => { if (out) out.d = p; if (into) into.d = q; };
          let ok = null; for (const jog of jogs) { set(jog); if ((ok = [t.slice(), ...tries].find(q => !router.hits(at(q))))) break; }
          if (ok) ok.forEach((c, i) => { t[i] = c; }); else set(was);
        }
      });
      plan.by.forEach(line => { line.pts = line.at(line.t); });
      // A run left off the tracks (a file stood in the way) joins the line it would crowd, where it would.
      joinNear(plan.by, pitch, { least: 8 / z.k, same: 1 / z.k, head: 6 / z.k, tail: 14 / z.k });
      plan.by.forEach(line => { line.radius = router.clips(line.pts, 6 / z.k) ? 1.5 : 6; });
      Object.assign(plan, sharedStretches(plan.by, 12 / z.k, 14 / z.k));
    }
    const seen = pts => pts.map(p => ({ x: p.x * z.k + z.x, y: p.y * z.k + z.y }));
    plan.by.forEach(({ pts, radius }, id) => { pathOf[id] = bentPath(seen(pts), radius); ownOf[id] = plan.own.get(id).map(p => bentPath(seen(p), radius)); });
    const edgesOf = new Map(lines.map(([id, , , es]) => [id, es]));
    const X = g => (g.o === 'v' ? z.x : z.y), Y = g => (g.o === 'v' ? z.y : z.x), run = (g, lo, hi) => { const p = f1(g.pos * z.k + X(g)), a = f1(lo * z.k + Y(g)), b = f1(hi * z.k + Y(g)); return g.o === 'v' ? `M${p} ${a}L${p} ${b}` : `M${a} ${p}L${b} ${p}`; };
    // What each stretch holds and how it looks is the same however the map is panned, so it is worked out once.
    if (!plan.held) {
      plan.held = plan.stretches.map(g => {
        // Drawn in parts that look alike: a piece where lines join or leave changes the look only when the kinds, the
        // least-trusted provenance or the rounded weight does.
        const parts = [], pieces = g.pieces.map(q => ({ lo: q.lo, hi: q.hi, es: q.lines.flatMap(id => edgesOf.get(id)) }));
        pieces.forEach(q => {
          const L = lookOf(q.es), w = weightOf(L, q.es.length), look = [...L.slots].sort().join() + '|' + L.prov + '|' + w, last = parts[parts.length - 1];
          if (last && last.look === look) last.hi = q.hi; else parts.push({ look, L, w, lo: q.lo, hi: q.hi, es: q.es });
        });
        return { key: g.key, o: g.o, pos: g.pos, lo: g.lo, hi: g.hi, ...(es => ({ all: es.length, words: kindsIn(es) }))([...new Set(pieces.flatMap(q => q.es))]), pieces, parts };
      });
      plan.sharedBy = {};
      plan.held.forEach(g => g.pieces.forEach(q => q.es.forEach(e => { const mine = plan.sharedBy[e.id] = plan.sharedBy[e.id] || [], m = mine[mine.length - 1]; if (m && m[0] === g.key && m[2] === q.lo) m[2] = q.hi; else mine.push([g.key, q.lo, q.hi]); })));
      plan.bends = plan.turns.map(t => { const es = t.lines.flatMap(id => edgesOf.get(id)), L = lookOf(es); return { es, L, w: weightOf(L, es.length), pts: t.pts }; });
    }
    Object.assign(sharedBy, plan.sharedBy);
    plan.held.forEach(g => merged.push({ key: g.key, o: g.o, p: g.pos * z.k + X(g), a: g.lo * z.k + Y(g), b: g.hi * z.k + Y(g), at: s => (s - Y(g)) / z.k, all: g.all, words: g.words, pieces: g.pieces, parts: g.parts.map(q => ({ ...q, d: run(g, q.lo, q.hi) })) }));
    plan.bends.forEach(t => mergedTurns.push({ ...t, d: bentPath(seen(t.pts), 6) }));
  }
  // Lines in a gap too full to show them apart (Q-052; merge.js): one line for the stretch they share, on a soft band that
  // says it stands for several, with their count. Each line keeps its own two ends and turns into and out of it, so none
  // is hidden: every edge names its stretches (`shared`), and each opens to exactly those (inspect.js heldEdges 'g:').
  // Its look is a bundle's (Q-040): the kind's colour, grey for mixed kinds, and the dash of its least-trusted edge.
  if (merged.length) {
    map.stretches = merged.length; map.routes = pathOf; // each line's whole way, unparted: what a selected line draws, and what the tests hold the lists to
    const bands = [], cores = [], one = (o, attr, on) => {
      const { slots, slot, prov, dash } = o.L, c = on ? v('accent') : slot ? v('edge-' + slot) : v('ink-muted'), op = rel || o.es.every(e => dimK.has(e.role || e.kind)) ? 0.22 : 1;
      // The band of a line that holds several kinds is striped in their colours, so the mix shows wherever the line is seen.
      const kinds = on ? [c] : [...slots].sort((a, b) => a - b).map(x => v('edge-' + x));
      kinds.forEach((k, i) => bands.push(`<path ${attr} d="${o.d}" style="${attr.includes('turn') ? 'pointer-events:none' : 'cursor:pointer'};stroke:${k};stroke-width:${BAND}px;${kinds.length > 1 ? `stroke-dasharray:${STRIPE} ${STRIPE * (kinds.length - 1)};stroke-dashoffset:${-STRIPE * i};` : ''}fill:none;opacity:${op}"/>`));
      cores.push(`<path${attr.includes('turn') ? '' : ' data-core="1"'} d="${o.d}" style="pointer-events:none;stroke:${c};stroke-width:${o.w}px;stroke-dasharray:${dash};stroke-linecap:${SPEC.cap[prov] || 'butt'};fill:none;opacity:${op}"/>`);
    };
    const picked = key => !!(state.selection && state.selection.type === 'holds' && String(state.selection.id).split('@')[0] === key);
    merged.forEach(g => { const on = picked(g.key); bands.push(`<g><title>${esc(`${g.all} edges share this line, joining and leaving it along the way: ${g.words}. Click to list those that run here.`)}</title>`); g.parts.forEach(q => one(q, `data-holds="${esc(g.key)}" data-merged="${g.o}"`, on)); bands.push('</g>'); });
    mergedTurns.forEach(t => one(t, `data-merged-turn="${t.es.length}"`, false));
    eg.push(`<g data-merged-bands="1" style="opacity:0.45">${bands.join('')}</g>`, ...cores);
  }
  // Its count, on the part of the stretch that is on screen, from the middle out: level where that is clear of files,
  // names and other counts, else turned upright, which a gap between two columns of files has room for.
  const mergedCounts = () => {
    if (!merged.length) return;
    const CELL = 96, grid = new Map(), cells = b => { const out = []; for (let i = Math.floor(b.x / CELL); i <= Math.floor((b.x + b.w) / CELL); i++) for (let j = Math.floor(b.y / CELL); j <= Math.floor((b.y + b.h) / CELL); j++) out.push(i + ',' + j); return out; };
    const near = { x: view.x - 200, y: view.y - 200, x2: view.x2 + 200, y2: view.y2 + 200 }, add = b => { if (b.x < near.x2 && b.x + b.w > near.x && b.y < near.y2 && b.y + b.h > near.y) cells(b).forEach(c => (grid.get(c) || grid.set(c, []).get(c)).push(b)); };
    // Every pill already drawn, read off the markup: a bus's name is one that placedPills does not hold.
    const drawnPills = [...[...busLg, ...lg].join('').matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="17" rx="8.5"/g)].map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: 17 }));
    [...fileBoxes(), ...headerKeep, ...Object.values(D.folds).map(S), ...placedPills, ...drawnPills, ...textBoxes].forEach(add);
    const clear = b => b.x >= view.x && b.x + b.w <= view.x2 && b.y >= view.y && b.y + b.h <= view.y2 && !cells(b).some(c => (grid.get(c) || []).some(q => b.x < q.x + q.w && q.x < b.x + b.w && b.y < q.y + q.h && q.y < b.y + b.h));
    const spots = merged.map(g => { const [lo, hi, p0, p1] = g.o === 'v' ? [view.y, view.y2, view.x, view.x2] : [view.x, view.x2, view.y, view.y2]; return g.p > p0 && g.p < p1 ? { g, a: Math.max(g.a, lo), b: Math.min(g.b, hi) } : null; }).filter(q => q && q.b - q.a >= 24).sort((p, q) => q.g.all - p.g.all || (q.b - q.a) - (p.b - p.a) || (p.g.key < q.g.key ? -1 : 1));
    // The place a count names lies inside its piece, never on the border where lines join: there two pieces' edges meet.
    const inside = (q, w) => { const pad = Math.min(0.02, (q.hi - q.lo) / 2); return Math.round(clamp(w, q.lo + pad, q.hi - pad) * 1000) / 1000; };
    spots.forEach(({ g, a, b }) => {
      const pieceAt = t => { const w = g.at(t); return g.pieces.find(q => w >= q.lo && w <= q.hi) || g.pieces[0]; }, here = t => pieceAt(t).es, m = (a + b) / 2, half = (b - a) / 2;
      let at = null;
      for (const turned of [false, true]) {
        for (let i = 0; !at && i * 6 <= half - 8.5; i++) for (const sgn of i ? [1, -1] : [1]) {
          const t = m + sgn * i * 6, es = here(t), w = ('×' + es.length).length * cw * 0.92 + 14; if (i * 6 > half - (turned === (g.o === 'v') ? w / 2 : 8.5)) continue;
          const [x, y] = g.o === 'v' ? [g.p, t] : [t, g.p], [bw, bh] = turned ? [17, w] : [w, 17], box = { x: x - bw / 2 - 1, y: y - bh / 2 - 1, w: bw + 2, h: bh + 2 };
          if (clear(box)) { at = { x, y, t, es, turned, box }; break; }
        }
        if (at) break;
      }
      // No room on the line: beside it, on a pointer, as a bundle's count does.
      if (!at) for (let i = 1; !at && i <= 12; i++) { const a = i * 0.9, r = 14 + i * 2.2, [mx, my] = g.o === 'v' ? [g.p, m] : [m, g.p], x = mx + r * Math.cos(a), y = my + r * Math.sin(a), es = here(m), w = ('×' + es.length).length * cw * 0.92 + 14, box = { x: x - w / 2 - 1, y: y - 9.5, w: w + 2, h: 19 }; if (clear(box)) { at = { x, y, t: m, es, turned: false, box }; lg.push(`<line data-merged-leader="1" x1="${f1(mx)}" y1="${f1(my)}" x2="${f1(x)}" y2="${f1(y)}" style="stroke:${v('ink-muted')};stroke-width:1px;stroke-dasharray:2 2;opacity:${rel ? v('opacity-dim') : 1}"/>`); } }
      if (!at) return;
      add(at.box); placedPills.push(at.box);
      const { slot, prov } = lookOf(at.es), n = at.es.length, on = state.selection && state.selection.type === 'holds' && String(state.selection.id).split('@')[0] === g.key;
      lg.push(`<g data-holds="${esc(g.key)}@${inside(pieceAt(at.t), g.at(at.t))}" data-count="${n}" data-merged-count="1" style="cursor:pointer;opacity:${rel ? v('opacity-dim') : 1}">${pill(at.x, at.y, '×' + n, { free: true, upright: at.turned, anchor: 'middle', stroke: on ? v('accent') : slot ? v('edge-' + slot) : v('ink-muted'), ink: v('ink'), title: `${n} edges run along this line here: ${kindsIn(at.es)}${new Set(at.es.map(e => e.provenance)).size > 1 ? ` · mixed provenance, drawn as ${prov}` : ''}${g.all > n ? `; ${g.all} join it somewhere along its length` : ''}. Click to list them.` })}</g>`);
    });
  };
  // Zoomed out (Q-034, "heavy", Julian 2026-10-28): a bundle is a line whose weight grows with its count; only each
  // box's heaviest outgoing line keeps a pill; every box carries its totals. Every line and pill still opens its edges.
  Object.entries(bundles).forEach(([key, b]) => {
    const cut = key.indexOf('>', 2), ends = [key.slice(0, cut), key.slice(cut + 1)];
    const bar = arrive['b:' + key] && arrive['b:' + key].bar;
    b.edges.forEach(e => { map.edges[e.id] = { via: 'folded', bundle: key, ends, ...(bar ? { collector: bar } : {}) }; });
    const slots = new Set(b.edges.map(slotOf)), provs = new Set(b.edges.map(e => e.provenance));
    const slot = slots.size === 1 ? [...slots][0] : 0, prov = leastTrusted(provs), counts = provCounts(b.edges);
    // The cap is part of the pattern: runtime's 0.1 px dashes are dots only when round (critic H1: butt drew ~3% ink).
    // A provenance outside TRUST takes the inferred dash, as spine.js does, never solid.
    const dash = TRUST.includes(prov) ? provDash(prov) : provDash('inferred');
    const anyFocus = rel && b.edges.some(e => rel.has(e.src) && rel.has(e.dst));
    const dim = rel && !anyFocus;
    const at = arrive['b:' + key], own = ownOf['b:' + key], d = own ? own.join('') : edgePath(b.ra, at || b.rb), c = slot ? v('edge-' + slot) : v('ink-muted');
    const sel = !!(state.selection && state.selection.type === 'bundle' && state.selection.id === key);
    if (ovw) {
      const [ka, kb] = ends;
      outT[ka] = (outT[ka] || 0) + b.edges.length; inT[kb] = (inT[kb] || 0) + b.edges.length;
      eg.push(`<path data-bundle="${esc(key)}" data-count="${b.edges.length}" d="${d}" style="cursor:pointer;stroke:${sel ? v('accent') : c};stroke-width:${f1(Math.min(7, 0.8 + Math.log2(b.edges.length)))}px;stroke-dasharray:${dash};stroke-linecap:${SPEC.cap[prov] || 'butt'};fill:none;opacity:${dim ? 0.2 : 0.55}"${at && !at.spread ? '' : ` marker-end="url(#${uid}-${slot}-arrow-filled)"`}><title>${b.edges.length} edges folded · ${counts}. Click to list them.</title></path>`);
      if (!heavyOf[ka] || heavyOf[ka].n < b.edges.length || (heavyOf[ka].n === b.edges.length && key < heavyOf[ka].key)) heavyOf[ka] = { key, n: b.edges.length, d, c, sel, dim, provs, counts };
      return;
    }
    let leader = null;
    // Its count sits on the line's own part, the longest where a shared stretch parts it (Q-052).
    const parts = own && own.length > 1 ? own.slice().sort((p, q) => pathLength(q) - pathLength(p)) : null;
    const m = placePill(parts ? parts[0] : d, b.edges.length, lp => { leader = lp; }, parts);
    // Clickable (ADR 0029): the line and its ×N pill open the bundle's edges in the inspector (inspect.js).
    eg.push(`<path data-bundle="${esc(key)}" data-count="${b.edges.length}" d="${(sel || anyFocus) && own ? pathOf['b:' + key] : d}" style="cursor:pointer;stroke:${sel ? v('accent') : c};stroke-width:${sel ? v('stroke-hub') : v('stroke-edge-emph')};stroke-dasharray:${dash};stroke-linecap:${SPEC.cap[prov] || 'butt'};fill:none;opacity:${dim ? v('opacity-dim') : 1}" ${at && !at.spread ? '' : ` marker-end="url(#${uid}-${slot}-arrow-filled)"`}><title>${b.edges.length} edges folded · ${counts}</title></path>`);
    bundlePill(key, b.edges.length, m, { c, sel, dim, provs, counts }, leader);
  });
  mergedCounts();
  function bundlePill(key, n, m, o, leader) {
    if (leader) (ovw ? underLg : lg).push(`<line x1="${f1(leader.x1)}" y1="${f1(leader.y1)}" x2="${f1(leader.x2)}" y2="${f1(leader.y2)}" style="stroke:${o.c};stroke-width:1px;stroke-dasharray:2 2"/>`);
    lg.push(`<g data-bundle="${esc(key)}" data-count="${n}" style="cursor:pointer;opacity:${o.dim ? v('opacity-dim') : 1}">${pill(m.x, m.y, '×' + n, { free: true, anchor: 'middle', stroke: o.sel ? v('accent') : o.c, sw: o.sel ? v('stroke-hub') : '1px', ink: v('ink'), title: n + ' edges folded into one line' + (o.provs.size > 1 ? ` · mixed provenance, drawn as ${leastTrusted(o.provs)}: ${o.counts}` : ' · ' + o.counts) + '. Click to list them.' })}</g>`);
  }
  // Deepest boxes first: a nested box's tab takes its own border, and its parent's moves around it.
  const depthOf = k => (k.startsWith('s:') && D.sections[k.slice(2)] ? D.sections[k.slice(2)].depth : -1);
  // Lines off, every drawn box carries a tab, ↑0 ↓0 included (criterion 7: "every box"); zoomed out, every box with folded lines.
  // Zoomed out a file stands in by its top box (drawnTop), so only top boxes count edges and only they carry tabs.
  const allBoxes = linesOff ? [...Object.keys(D.sections).filter(sx => !ovw || !data.parentOf[sx] || !D.sections[data.parentOf[sx]]).map(sx => 's:' + sx), ...(D.loose ? ['o:loose'] : [])] : [];
  if (ovw || linesOff) [...new Set([...allBoxes, ...Object.keys(outT), ...Object.keys(inT), ...Object.keys(inBox)])].sort((a, b) => depthOf(b) - depthOf(a) || (a < b ? -1 : 1)).forEach(totalsTab);
  Object.keys(heavyOf).sort().forEach(k => { const h = heavyOf[k]; let leader = null; const m = placePill(h.d, h.n, lp => { leader = lp; }); bundlePill(h.key, h.n, m, h, leader); });
  if (linesOff) map.linesOff = true;
  // Collector (Q-034; Julian, 2026-10-28): eight or more single edges into one element end on a short bar beside it, spread by where
  // they come from, and one arrow runs from the bar into the element (stress case wide-hub: 40 arrowheads on one point).
  // Every edge is still its own drawn line.
  singles.forEach(({ e, ra, rb, ends }) => {
    if (arrive[e.id]) rb = arrive[e.id];
    const { emph, dim } = edgeFocus(e), off = dimK.has(e.role || e.kind);
    // No bus fade here: a single always draws. (A fade to 0 once counted an edge as drawn that was invisible; review v4 B2.)
    const op = dim || off ? 0.22 : 1;
    map.edges[e.id] = { via: 'drawn', ends, ...(arrive[e.id] && arrive[e.id].bar ? { collector: arrive[e.id].bar } : {}) };
    eg.push(`<path data-edge="${e.id}" d="${!ownOf[e.id] ? edgePath(ra, rb) : emph ? pathOf[e.id] : ownOf[e.id].join('')}" style="${edgeStyle(e, emph, hoverTier(e, emph))};opacity:${f1(op * 100) / 100}"${arrive[e.id] && arrive[e.id].bar ? ' data-collected="1"' : ` marker-end="url(#${uid}-${hoverTier(e, emph) ? 't' + hoverTier(e, emph) : slotOf(e)}-${glyphOf(e)})"`}><title>${esc(edgeTitle(e))}</title></path>`);
  });
  Object.entries(sharedBy).forEach(([id, keys]) => { map.edges[id].shared = keys; });
  // A collector bar stands for the edges it gathers, so it opens to them (ADR 0029; critic F3: it opened to nothing).
  collectors.forEach(cl => { const c = v('edge-' + slotOf(cl.e)); eg.push(`<g data-holds="c:${esc(cl.key)}" data-count="${cl.n}" style="cursor:pointer"><title>${cl.n} edges arrive here. Click to list them.</title><line x1="${f1(cl.x)}" x2="${f1(cl.x)}" y1="${f1(cl.y1)}" y2="${f1(cl.y2)}" style="stroke:${c};stroke-width:${v('stroke-rail')};stroke-linecap:round"/><path d="M${f1(cl.x)} ${f1(cl.y)}H${f1(cl.to)}" style="stroke:${c};stroke-width:${v('stroke-edge-emph')};fill:none" marker-end="url(#${uid}-${slotOf(cl.e)}-${glyphOf(cl.e)})"/></g>`); });
  // rails, tethers, loops
  if (decor > 0 && !ovw) {
    eg.push(`<g style="opacity:${decor}">`);
    eg.push(...busEg); lg.push(...busLg);
    D.tethers.forEach(t => {
      const a = nodeRect(t.node), s = D.sections[t.section]; if (!a || !s) return;
      const r = S(s);
      eg.push(`<path d="M${f1(mid(a).x)} ${f1(a.y + a.h)}V${f1(r.y)}" style="stroke:${v('hub')};stroke-width:1px;stroke-dasharray:1 3;stroke-linecap:round;fill:none"><title>Home: ${esc(data.elements[t.section].label)}</title></path>`);
    });
    // intentional and unclassified loops: a return arc
    (data.byPrimitive.loop || []).forEach(id => {
      const el = data.elements[id];
      if (el.classification === 'circular') return;
      const rs = el.cycle.map(m => D.nodes[m] && S(D.nodes[m])).filter(Boolean);
      if (rs.length < 1) return;
      map.elements[id] = 'drawn';
      const first = rs[0], last = rs[rs.length - 1];
      const x = Math.max(...rs.map(r => r.x + r.w)), out = x + 40;
      const y1 = mid(last).y, y2 = mid(first).y;
      const intent = el.classification === 'intentional';
      const ce = data.edges.find(e => el.cycle.includes(e.src) && el.cycle.includes(e.dst));
      const slot = ce ? slotOf(ce) : 5;
      const c = intent ? v('edge-' + slot) : v('loop-unclassified');
      const on = focEl === id;
      eg.push(`<path data-el="${id}" d="M${f1(last.x + last.w)} ${f1(y1)}C${f1(out + 8)} ${f1(y1)} ${f1(out + 8)} ${f1(y2)} ${f1(first.x + first.w)} ${f1(y2)}" style="stroke:${on ? v('accent') : c};stroke-width:${v('stroke-edge-emph')};stroke-dasharray:${intent ? 'none' : '2 3'};fill:none" marker-end="url(#${uid}-${intent ? slot : 0}-arrow-filled)"><title>${esc(el.claim)}</title></path>`);
      const my = (y1 + y2) / 2, gx = out + 2;
      lg.push(intent
        ? `<g data-el="${id}"><title>Feedback through a state element${el.evidence ? ': ' + esc(el.evidence) : ''}</title><rect x="${f1(gx - 13)}" y="${f1(my - 9)}" width="26" height="18" rx="3" style="fill:${v('surface-panel')};stroke:${v('ink')};stroke-width:1px"/><text x="${f1(gx)}" y="${f1(my + 4)}" text-anchor="middle" style="font:500 11px/1 ${v('font-mono')};fill:${v('ink')}">z⁻¹</text></g>`
        : `<g data-el="${id}"><title>Loop not yet classified; raised in dialogue</title><circle cx="${f1(gx)}" cy="${f1(my)}" r="8" style="fill:${v('surface-panel')};stroke:${v('loop-unclassified')};stroke-width:1.25px;stroke-dasharray:2 2"/><text x="${f1(gx)}" y="${f1(my + 3.5)}" text-anchor="middle" style="font:700 10px/1 ${v('font-ui')};fill:${v('loop-unclassified')}">?</text></g>`);
    });
    eg.push('</g>');
  }

  // ---------- 3. nodes
  const hubs = {}; (data.byPrimitive.hub || []).forEach(h => { hubs[data.elements[h].node] = h; });
  const overlapOf = {}; (data.byPrimitive.overlap || []).forEach(o => data.elements[o].members.forEach(m => { (overlapOf[m] = overlapOf[m] || []).push(o); }));
  const fanIn = id => data.edges.filter(e => e.dst === id).length;
  const cfOf = {}; if (designish && detail) memo(data, 'cf', () => counterflow(data)).forEach(f => { cfOf[f.node] = f; });
  const ids = data.nodeIds.concat(df ? (df.removed || []).map(n => n.id) : []);
  // Labels cut for this frame: per kind and character budget, so two nodes of one kind never show the same text
  // when the full labels differ (Julian, 2026-10-17: unique at detail zoom; the render test checks the drawn text).
  const cutCache = new Map();
  const cutLabel = (id, n, kind, chars) => {
    if (chars < 3) return '';
    if (n.label.length <= chars) return n.label;
    const key = kind + '|' + chars;
    if (!cutCache.has(key)) {
      const same = ids.filter(x => { const m = nodeInfo(x); return m && kindStyle(m).kind === kind; });
      const cuts = distinctCuts(same.map(x => nodeInfo(x).label), chars);
      cutCache.set(key, new Map(same.map((x, i) => [x, cuts[i]])));
    }
    return cutCache.get(key).get(id) ?? fitMid(n.label, chars, 1);
  };
  ids.forEach(id => {
    const n = nodeInfo(id);
    if (iso && !iso.inside.has(id)) {
      const k = iso.portOf.in[id] || iso.portOf.out[id];
      if (!k) elsewhere.files++;
      map.nodes[id] = { state: k ? 'port' : 'elsewhere', proxy: k || 'elsewhere' }; return;
    }
    // Lens before overview: an outside file's home section is not laid out, so only the outside box can stand in.
    if (designish && D.lens && !D.lens.inside.has(id)) { map.nodes[id] = { state: 'outside', proxy: 'lens-outside' }; return; }
    // A loose node has no section to stand in for it when zoomed out, so it stays drawn as itself (Q-017).
    // Zoomed out a file stands in by its top drawn box, as its edges do (drawnTop), even inside a collapsed nested
    // section: else that section's box carried a second tally, and the top box's count came up short (Q-035 critic H3).
    if (ovw && data.home[id] && (!D.proxy[id] || drawnTop(id))) { map.nodes[id] = { state: 'lod', proxy: drawnTop(id) }; return; }
    // Zoomed out, fold rows are not drawn: a folded loose file is stood in for by the loose block itself.
    if (ovw && !D.nodes[id] && D.foldOf[id] === 'loose') { map.nodes[id] = { state: 'lod', proxy: 'loose' }; return; }
    if (designish && !D.nodes[id] && D.foldOf[id]) { map.nodes[id] = { state: 'folded', proxy: 'fold:' + D.foldOf[id] }; return; }
    if (designish && !D.nodes[id]) { map.nodes[id] = { state: 'collapsed', proxy: D.proxy[id] || null }; return; }
    const r = nodeRect(id); if (!r) return;
    const dm = diffOf[id];
    const ghost = dm === 'removed' || dm === 'ghost-added';
    map.nodes[id] = { state: ghost ? 'ghost' : 'drawn' };
    if (!data.nodes[id]) delete map.nodes[id];
    const sel = id === selNode, hov = id === hovNode, relN = rel && rel.has(id) && !sel && !hov;
    const dim = isDim(id) && !sel && !hov;
    const hub = designish && hubs[id] && decor > 0;
    const ks = kindStyle(n), isAbsent = ks.kind === 'missing' || ks.kind === 'external';
    // A ghost keeps its kind's shape but takes the diff colour, so it never reads as a missing node (critic).
    const strokeC = sel || hov || relN || (focEl && rel && rel.has(id)) ? 'accent' : ghost ? (dm === 'removed' ? 'diff-removed' : 'diff-added') : hub ? 'hub' : ks.stroke;
    const sw = sel || hov ? v('stroke-hub') : hub ? v('stroke-hub') : v('stroke-group');
    let g = `<g data-node="${esc(id)}" style="opacity:${dim ? v('opacity-dim') : 1};cursor:pointer"><title>${esc(nodeName(n, id) + (ks.name ? '. ' + ks.title : ''))}${hub ? ' · fan-in ' + fanIn(id) : ''}</title>`;
    if (sel) g += `<rect x="${f1(r.x - 4)}" y="${f1(r.y - 4)}" width="${f1(r.w + 8)}" height="${f1(r.h + 8)}" rx="7" style="fill:${v('accent-soft')}"/>`;
    if (hub) g += `<rect x="${f1(r.x - 3.5)}" y="${f1(r.y - 3.5)}" width="${f1(r.w + 7)}" height="${f1(r.h + 7)}" rx="6.5" style="fill:${v('hub-soft')};stroke:${v('hub')};stroke-width:${v('stroke-hub')};opacity:${decor}"/>`;
    if (designish && overlapOf[id] && decor > 0) g += `<rect x="${f1(r.x - 3)}" y="${f1(r.y - 3)}" width="${f1(r.w + 6)}" height="${f1(r.h + 6)}" rx="6" style="fill:${v('set-1')};stroke:${v('set-1')};stroke-width:4px;opacity:${decor}"/>`;
    const bodyFill = ghost ? v('surface-canvas') : v(ks.fill);
    const bodyDash = ghost ? SPEC.dash.gap : ks.dash; // the node spec's ghost part says dash: gap
    g += `<rect width="${f1(r.w)}" height="${f1(r.h)}" x="${f1(r.x)}" y="${f1(r.y)}" ${bodyShape(ks)}fill:${bodyFill};stroke:${v(strokeC)};stroke-width:${sw};stroke-dasharray:${bodyDash}"/>`;
    if (dm && !ghost) g += `<rect width="${f1(r.w)}" height="${f1(r.h)}" x="${f1(r.x)}" y="${f1(r.y)}" ${bodyShape(ks)}fill:${v('diff-' + dm + '-soft')}"/>`;
    if (dm === 'removed') g += `<rect width="${f1(r.w)}" height="${f1(r.h)}" x="${f1(r.x)}" y="${f1(r.y)}" ${bodyShape(ks)}fill:${v('diff-removed-soft')}"/>`;
    const tier = r.w < 34 || r.h < 7.6 ? 0 : (detail || !designish) && r.w >= 60 && r.h >= 14 ? 2 : 1;
    const showLabel = tier === 2, ncw = tier === 2 ? cw : cw * 0.8, nin = tier === 2 ? SPEC.node.inset : 4;
    if (tier) {
      const marks = [];
      // The kind chip shows wherever the label does, in both views: it is identity, not decoration.
      if (tier === 2 && designish && decor > 0) {
        if (hub) marks.push({ kind: 'fanin', t: String(fanIn(id)) });
        if (overlapOf[id]) marks.push({ kind: 'overlap', t: '∩' + data.elements[overlapOf[id][0]].sets.length });
        if (cfOf[id]) marks.push({ kind: 'cf', t: '↑' + cfOf[id].edges.length });
      }
      // The kind chip shows wherever the label does, but never at the label's expense: shape and dash already say the
      // kind at every zoom, so the chip shows only when the whole label still fits beside it and the other marks
      // (on the first try "engine_test" became "engin…" next to "engine").
      if (tier === 2 && ks.chip) {
        const others = marks.reduce((a, m) => a + (m.kind === 'fanin' ? m.t.length * cw + 2 : m.t.length * cw * 0.9 + 10) + 4, 0);
        const chipW = ks.chip.length * cw * 0.9 + 10 + 4, leadW = tier === 2 && routeStep[id] ? 20 : nin;
        if (fitMid(n.label, r.w - leadW - nin - others - chipW - 5, ncw) === n.label) marks.unshift({ kind: 'kindchip', t: ks.chip });
      }
      let mx = r.x + r.w - 5;
      marks.forEach(m => { m.w = m.kind === 'fanin' ? m.t.length * cw + 2 : m.t.length * cw * 0.9 + 10; m.x = mx - m.w; mx = m.x - 4; });
      const lead = tier === 2 && routeStep[id] ? 20 : nin;
      const reserve = r.x + r.w - mx - 5 + (marks.length ? 4 : 0);
      marks.forEach(m => {
        const cy = r.y + r.h / 2;
        if (m.kind === 'kindchip') { g += `<g><title>${esc(ks.title)}</title><rect x="${f1(m.x)}" y="${f1(cy - 7)}" width="${f1(m.w)}" height="14" style="rx:${v('radius-pill')};fill:${v('surface-panel')};stroke:${v('rule')};stroke-width:1px"/><text x="${f1(m.x + m.w / 2)}" y="${f1(cy + 3.5)}" text-anchor="middle" style="font:${v('type-count')};fill:${v('ink-muted')}">${esc(m.t)}</text></g>`; return; }
        if (m.kind === 'fanin') g += `<text x="${f1(m.x + m.w)}" y="${f1(cy + 3.5)}" text-anchor="end" style="font:${v('type-count')};fill:${v('hub')};opacity:${decor}">${m.t}</text>`;
        else if (m.kind === 'overlap') { const o = data.elements[overlapOf[id][0]]; g += `<g style="opacity:${decor}"><title>${esc('Overlap: ' + o.sets.map(x => data.elements[x].label).join(' ∩ '))}</title><rect x="${f1(m.x)}" y="${f1(cy - 7)}" width="${f1(m.w)}" height="14" rx="7" style="fill:${v('set-1')};stroke:${v('rule')};stroke-width:1px"/><text x="${f1(m.x + m.w / 2)}" y="${f1(cy + 3.5)}" text-anchor="middle" style="font:${v('type-count')};fill:${v('ink')}">${m.t}</text></g>`; }
        else { const f = cfOf[id], est = f.status === 'established', pend = f.status === 'pending'; g += `<g style="opacity:${decor}" ${f.exemption ? `data-el="${f.exemption}"` : ''}><title>${esc(`↑${f.edges.length} counterflow · ${est ? 'exempt' : pend ? 'pending' : 'flagged'}: ${f.edges.length} edges point up a level`)}</title><rect x="${f1(m.x)}" y="${f1(cy - 7)}" width="${f1(m.w)}" height="14" rx="7" style="fill:${v('surface-panel')};stroke:${est ? v('ink-faint') : v('state-warn')};stroke-width:1.25px;stroke-dasharray:${pend ? '3 2' : 'none'}"/><text x="${f1(m.x + m.w / 2)}" y="${f1(cy + 3.5)}" text-anchor="middle" style="font:${v('type-count')};fill:${est ? v('ink-muted') : v('ink')}">${m.t}</text></g>`; }
      });
      g += `<text x="${f1(r.x + lead)}" y="${f1(r.y + r.h / 2 + (tier === 2 ? 4 : 3))}" style="font:${tier === 2 ? v('type-node-label') : v('type-node-label-compact')};letter-spacing:${v('tracking-node-label')};fill:${ghost ? v('ink-faint') : v(ks.ink)};text-decoration:${dm === 'removed' ? 'line-through' : 'none'}">${esc(cutLabel(id, n, ks.kind, Math.floor((r.w - lead - nin - reserve) / ncw)))}</text>`;
    }
    if (dm) {
      const key = dm === 'ghost-added' ? 'added' : dm, gl = { added: '+', changed: '~', stale: '⧗', removed: '−' }[key];
      g += `<g><title>${{ added: 'Added since the last run', changed: 'Changed since the last run', stale: 'Explainer anchored to an older version', removed: 'Removed since the last run' }[key]}${dm === 'ghost-added' ? ' (not in the previous run)' : ''}</title><rect x="${f1(r.x + r.w - 7)}" y="${f1(r.y + r.h - 7)}" width="13" height="13" rx="3" style="fill:${v('surface-node')};stroke:${v('diff-' + key)};stroke-width:1.25px;opacity:${dm === 'ghost-added' ? 0.6 : 1}"/><text x="${f1(r.x + r.w - 0.5)}" y="${f1(r.y + r.h + 3)}" text-anchor="middle" style="font:700 10px/1 ${v('font-ui')};fill:${v('diff-' + key)}">${gl}</text></g>`;
    }
    ng.push(g + '</g>');
  });

  // ---------- 4. labels: counterflow flags, pins
  const pins = {};
  const addPin = (id, html) => { (pins[id] = pins[id] || []).push(html); };
  const ST = data.stages;
  if (ST && state.stage === 3) ST.dialogue.forEach(q => addPin(q.node, (x, y) => `<g data-node="${esc(q.node)}"><title>${esc(q.question)}</title><rect x="${f1(x - 7.5)}" y="${f1(y - 7.5)}" width="15" height="15" rx="3" style="fill:${q.answer ? v('surface-panel') : v('state-warn')};stroke:${q.answer ? v('ink-faint') : v('state-warn')};stroke-width:1px"/><text x="${f1(x)}" y="${f1(y + 3.5)}" text-anchor="middle" style="font:700 10px/1 ${v('font-ui')};fill:${q.answer ? v('ink-muted') : v('surface-node')}">?</text></g>`));
  if (ST && ST.audit && state.stage === 4) ST.audit.forEach(a => addPin(a.nodes[0], (x, y) => `<g><title>${esc(a.by + ': ' + a.text)}</title>${badge(x, y, { confirmed: 'pass', challenged: 'fail', open: 'warn' }[a.verdict])}</g>`));
  if (ST && ST.tours && state.stage === 6) {
    const tour = ST.tours[(state.tour && state.tour.index) || 0], cur = (state.tour && state.tour.step) || 0;
    if (tour) tour.steps.forEach((s, i) => addPin(s.node, (x, y) => `<g><title>${esc(s.text)}</title><circle cx="${f1(x)}" cy="${f1(y)}" r="8.5" style="fill:${i === cur ? v('accent') : v('ink')};stroke:${v('surface-canvas')};stroke-width:1.5px"/><text x="${f1(x)}" y="${f1(y + 3.5)}" text-anchor="middle" style="font:${v('type-count')};fill:${v('surface-node')}">${i + 1}</text></g>`));
  }
  Object.entries(pins).forEach(([id, list]) => {
    const r = whereIs(id);
    if (!r) return;
    list.forEach((fn, i) => lg.push(fn(r.x + r.w - 4 - i * 18, r.y - 1)));
  });

  // ---------- 4b. the re-run diff on stand-ins (Q-035; Julian, poll 2026-10-28)
  // A box, row or port that stands for files (zoomed out, collapsed, outside the lens, an isolate port; fold rows and the
  // loose block too, though under a diff layout pins every marked file out of them) shows a tally of their diff: one
  // chip per kind, +added ~changed ⧗stale −removed, the glyphs and colours files carry. Too narrow: one kind's chip or
  // one Δ total; with no clear spot inside, beside its right edge, then below or above it. Counts, tooltip and the
  // click's list are inspect.js diffHeld / diffBoxText, read off the map.nodes proxies the meter checks. With
  // settings.diffWaffle a box with room for one square per file shows them above the tally, changed first.
  if (df) {
    // Sizes, parts and colours from the diff-tally loupe-spec block (generated specs.js: Q-036). Where a tally sits (the
    // spot search's offsets and steps) is layout logic and stays here (Julian, poll 2026-10-30).
    const TS = SPECS['diff-tally'], TZ = TS.sizes, CH = TZ.chipHeight, IN = TZ.inset;
    const GL = { added: '+', changed: '~', stale: '⧗', removed: '−' }, KINDS = ['added', 'changed', 'stale', 'removed'];
    const proxies = [...new Set(Object.entries(map.nodes).filter(([id, m]) => m && m.proxy && diffOf[id]).map(([, m]) => m.proxy))].sort();
    const rectOfProxy = p => p.startsWith('fold:') ? (!ovw && D.folds[p.slice(5)] ? { r: S(D.folds[p.slice(5)]), row: true } : null)
      : p === 'loose' ? (D.loose ? { r: S(D.loose) } : null) : p === 'lens-outside' ? (D.lensOut ? { r: S(D.lensOut) } : null)
      : D.sections[p] ? { r: S(D.sections[p]) } : iso && iso.ports[p] ? { r: S(iso.ports[p]), row: true, port: iso.ports[p] } : null;
    // The box named, so a tally in a crowded gutter says whose it is (critic M5).
    const nameOf = p => p.startsWith('fold:') ? `the folded row of ${(data.elements[p.slice(5).split('#')[0]] || {}).label || p.slice(5)}` : p === 'loose' ? 'files in no section'
      : p === 'lens-outside' ? 'outside the lens' : data.elements[p] ? data.elements[p].label
      : iso && iso.ports[p] ? `the ${iso.ports[p].side === 'in' ? 'input' : 'output'} port ${iso.ports[p].kind === 'section' ? (data.elements[iso.ports[p].sec] || {}).label || iso.ports[p].sec : iso.ports[p].kind === 'rest' ? 'of more files' : (nodeInfo(iso.ports[p].file) || {}).label || iso.ports[p].file}` : p;
    // A pixel of air above and below: a chip that only just cleared a nested name still touched its letters (Q-050).
    const hits = b => [...placedPills, ...textBoxes, ...headerKeep].some(o => b.x < o.x + o.w && o.x < b.x + b.w && b.y - 1 < o.y + o.h && o.y < b.y + b.h + 1);
    map.diffTallies = {};
    proxies.forEach(p => {
      const at = rectOfProxy(p); if (!at) return;
      const T = diffBoxText(data, map, state, p, nameOf(p)), held = T.held, ks = KINDS.filter(k => held[k].length), n = T.n;
      if (!n) return;
      const r = at.r, chips = ks.map(k => ({ k, t: GL[k] + held[k].length })), cw6 = TZ.charWidth;
      const chipW = c => c.t.length * (c.small ? TZ.charWidthCompact : cw6) + (c.small ? TZ.chipPadCompact : TZ.chipPad);
      const width = cs => cs.reduce((a, c) => a + chipW(c), 0) + TZ.chipGap * (cs.length - 1);
      // A port row keeps its edge count (and +/−) at its right end, its name before: the tally goes left of the count
      // and the port's name gives way (render §5 reads map.diffTallies; critic H2: it covered the count).
      const portEnd = at.port ? r.x + r.w - 8 - String(at.port.edges).length * cw * 0.92 - (at.port.kind === 'section' ? 14 : 0) - 6 : r.x + r.w - 6;
      // Spots: a row's right end; a box's lower left (clear of its bottom tab when tall), lower right, then upper right.
      const spots = at.row ? [[portEnd, r.y + r.h / 2 - CH / 2, 'end']]
        : [[r.x + IN, r.y + r.h - (r.h > 70 ? 22 : 8) - CH, 'start'], [r.x + r.w - IN, r.y + r.h - (r.h > 70 ? 22 : 8) - CH, 'end'], [r.x + r.w - IN, r.y + 22, 'end']];
      let use = chips, w = width(chips), spot = null;
      // The narrow form: one kind is already a single chip; several become one Δ total in the changed colour.
      const narrow = ks.length === 1 ? chips : [{ k: 'changed', t: 'Δ' + n }];
      for (const cs of [chips, narrow]) {
        const ww = width(cs);
        spot = spots.map(([x, y, a]) => ({ x: a === 'end' ? x - ww : x, y })).find(b => b.x >= r.x + 4 && b.x + ww <= r.x + r.w - 4 && b.y >= r.y + 2 && b.y + CH <= r.y + r.h - 2 && !hits({ x: b.x, y: b.y, w: ww, h: CH }));
        if (spot) { use = cs; w = ww; break; }
      }
      let outside = false;
      // No clear spot inside (a collapsed box is header-high: inside, the tally could only cover its name): the full
      // tally just below the box, then just above it; then the narrow form straddling the right edge (its middle, then
      // up and down it), below, above. The first spot clear of tabs, labels, other tallies and every other box, so it
      // cannot read as a neighbour's; never the left edge (critic M5). With nothing clear: below, said in diffTallies.
      let clear = true;
      if (!spot) {
        outside = true;
        // Other boxes: neither this box's ancestors nor its own nested boxes (those are inside it anyway).
        const mine = new Set(D.sections[p] ? data.descendants(p) : []);
        const others = Object.entries(D.sections).filter(([sid]) => sid !== p && !mine.has(sid) && !data.descendants(sid).includes(p)).map(([, sr]) => S(sr));
        const free = (b, ww) => !hits({ x: b.x, y: b.y, w: ww, h: CH }) && !others.some(o => b.x < o.x + o.w && o.x < b.x + ww && b.y < o.y + o.h && o.y < b.y + CH);
        // Along the right edge: its middle, then outward in 16 px steps over the whole edge (a tall narrow box's turned
        // label covers its upper part: whole-repo).
        const ys = Array.from({ length: Math.max(1, Math.floor(r.h / 8)) }, (_, i) => r.y + r.h / 2 - CH / 2 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 16).filter(y => y >= r.y - 6 && y + CH <= r.y + r.h + 6);
        // Below or above: within the box's width, or centred on a box narrower than the chip, so it reads as this box's.
        const across = ww => { const x = ww <= r.w ? r.x + r.w - ww : r.x + r.w / 2 - ww / 2; return [{ x, y: r.y + r.h + 3 }, { x, y: r.y - CH - 3 }]; };
        // Inside a box barely wider than the chip, centred or at its left, scanning up from the bottom for a clear strip (whole-repo:
        // a narrow box's edges were all taken by heavy pills and its children's turned labels, its inside was not).
        const within = ww => ww <= r.w - 1 ? Array.from({ length: Math.max(0, Math.floor(r.h - 34 - CH)) }, (_, i) => [r.x + r.w / 2 - ww / 2, r.x + 0.5].map(x => ({ x, y: r.y + r.h - 4 - CH - i }))).flat() : [];
        // Last, the narrow form in the compact count face (whole-repo: one crowded box had room only for that).
        const small = narrow.map(c => ({ ...c, small: true }));
        const tries = [[chips, across], [narrow, ww => [...ys.map(y => ({ x: r.x + r.w - ww / 2, y })), ...within(ww), ...across(ww)]], [small, ww => [...within(ww), ...ys.map(y => ({ x: r.x + r.w - ww / 2, y }))]]];
        for (const [cs, at2] of tries) { const ww = width(cs), f = at2(ww).find(b => b.x >= 0 && free(b, ww)); if (f) { spot = f; use = cs; w = ww; break; } }
        // Zoomed out, then the nearest clear spot around the box, tied to it by a leader as tabs and pills are (Q-045: names now
        // take room beside the boxes, and tallies, placed last, were left under pills).
        if (!spot && ovw) {
          const ww = width(narrow), ax = r.x + r.w / 2, ay = r.y + r.h / 2;
          for (const test of [b => onPane({ ...b, w: ww, h: CH }), () => true]) for (let i = 1; i <= 600 && !spot; i++) { const a = i * 0.9, rr = 10 + i * 0.8, b = { x: ax + rr * Math.cos(a) - ww / 2, y: ay + rr * Math.sin(a) - CH / 2 }; if (test(b) && free(b, ww)) { spot = b; use = narrow; w = ww; } }
          if (spot) underLg.push(`<line data-tally-leader="${esc(p)}" x1="${f1(clamp(spot.x + w / 2, r.x, r.x + r.w))}" y1="${f1(clamp(spot.y + CH / 2, r.y, r.y + r.h))}" x2="${f1(spot.x + w / 2)}" y2="${f1(spot.y + CH / 2)}" style="stroke:${v('rule')};stroke-width:${v('stroke-group')};stroke-dasharray:2 2"/>`);
        }
        if (!spot) { use = narrow; w = width(narrow); spot = { x: r.x + r.w - w / 2, y: r.y + r.h / 2 - CH / 2 }; clear = false; }
      }
      let x = spot.x, out = '';
      use.forEach(c => { const cw = chipW(c), ks2 = TS.states['diff-' + c.k].chip; out += `<rect x="${f1(x)}" y="${f1(spot.y)}" width="${f1(cw)}" height="${CH}" rx="${TZ.chipRadius}" style="fill:${v(TS.parts.chip.fill)};stroke:${v(ks2.stroke)};stroke-width:${v(TS.parts.chip.strokeWidth)}"/><text x="${f1(x + cw / 2)}" y="${f1(spot.y + TZ.textBaseline)}" text-anchor="middle" style="font:${v('type-' + (c.small ? TS.parts['chip-compact'] : TS.parts.chip).textStyle)};fill:${v(ks2.textColor)}">${esc(c.t)}</text>`; x += cw + TZ.chipGap; });
      // The waffle: only when every file gets its own square (Julian, poll 2026-10-28: a square for several files
      // dropped whole kinds), in rows growing up from the tally while each row is clear of labels, tabs and tallies.
      let waffle = '', waffleNote = '';
      if (state.settings && state.settings.diffWaffle && !at.row) {
        const cells = [...KINDS.flatMap(k => held[k].map(() => k)), ...Array(Math.max(0, held.files + held.ghosts - n)).fill(null)];
        const sz = TZ.waffleSquare, gap = TZ.waffleGap, room = r.w - 2 * IN, cols = Math.max(1, Math.floor(room / (sz + gap)));
        let avail = 0; if (!outside) while (spot.y - 4 - (avail + 1) * (sz + gap) >= r.y + 34 && !hits({ x: r.x + IN, y: spot.y - 4 - (avail + 1) * (sz + gap), w: room, h: sz + gap })) avail++;
        if (cells.length <= cols * avail) {
          const rowsN = Math.ceil(cells.length / cols), top = spot.y - 4 - rowsN * (sz + gap);
          waffle = `<g data-waffle="${cells.length}" data-per="1">${cells.map((k, i) => `<rect x="${f1(r.x + IN + (i % cols) * (sz + gap))}" y="${f1(top + Math.floor(i / cols) * (sz + gap))}" width="${sz}" height="${sz}" rx="${TZ.waffleRadius}" style="fill:${v(k ? TS.states['diff-' + k].waffle.fill : TS.parts.waffle.fill)}"/>`).join('')}</g>`;
          textBoxes.push({ x: r.x + IN, y: top, w: room, h: rowsN * (sz + gap) });
        } else waffleNote = ' The waffle needs more room here: zoom in.';
      }
      placedPills.push({ x: spot.x, y: spot.y, w, h: CH });
      map.diffTallies[p] = { n, chips: use.map(c => c.t), outside, clear, w };
      lg.push(`<g data-diffbox="${esc(p)}" data-diff-n="${n}" style="cursor:pointer"><title>${esc(T.tip + waffleNote)}</title>${waffle}${out}</g>`);
    });
  }

  // ---------- 5. fold rows, isolate rails
  if (designish && !ovw) Object.entries(D.folds).forEach(([sec, f]) => {
    const r = S(f), n = f.members.length, ins = new Set(f.members);
    const ec = data.edges.filter(e => ins.has(e.src) || ins.has(e.dst)).length;
    // A lane's folded middle reads as steps, numbered, on the lane's spine (lane spec: "+N steps").
    // A lane's row is keyed '<lane>' or '<lane>#k' (layout: a claimed step splits the middle); a click unfolds the lane.
    const lane = f.lane && data.elements[f.lane], from = lane && lane.steps.indexOf(f.members[0]) + 1;
    const text = fit(lane ? `+${n} steps · ${ec} edges` : `+${n} more · ${ec} edges`, r.w - 14, cw * 0.92), held = selFiles.some(f => !D.nodes[f] && D.foldOf[f] === sec);
    const tip = lane ? `Steps ${from} to ${from + n - 1} of ${lane.label} folded here, with ${ec} edges. Click to show them; right-click to list the edges.` : `${n} less-connected files folded here, with ${ec} edges. Click to show all; right-click to list the edges.`;
    map.drawn.add('fold:' + sec);
    ng.push(`<g data-unfold="${esc(f.lane || sec)}" data-holds="f:${esc(sec)}" data-count="${ec}"${lane ? ` data-lane-fold="${n}"` : ''} style="cursor:pointer"><title>${esc(tip)}</title><rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" rx="4" style="fill:${v('surface-group-nested')};stroke:${v(held ? 'accent' : 'ink-faint')};stroke-width:${v('stroke-group')};stroke-dasharray:${held ? v('dash-holds') : '4 3'}"/>${r.h >= 12 ? `<text x="${f1(r.x + 8)}" y="${f1(r.y + r.h / 2 + 3.5)}" style="font:${v('type-count')};fill:${v('ink-muted')}">${esc(text)}</text>` : ''}</g>`);
  });
  if (designish && D.lens) {
    const Z = D.lens, c = Z.counts, r = S(D.lensOut), ln = (y, t, font, ink) => `<text x="${f1(r.x + 12)}" y="${f1(y)}" style="font:${v(font)};fill:${v(ink)}">${esc(fit(t, r.w - 24, cw * 0.92))}</text>`;
    const on = !!(state.selection && state.selection.type === 'lensout'), held = !on && selFiles.some(f => !Z.inside.has(f));
    let g = `<g data-lensout="${esc(Z.name)}" style="cursor:pointer"><title>${esc(`Outside the ${Z.label} lens: ${c.outsideFiles} nodes and the ${c.outsideEdges} edges among them. ${c.crossing} edges cross into the lens, drawn with counts.`)}</title><rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" rx="8" style="fill:${v('surface-group-nested')};stroke:${v(on || held ? 'accent' : 'ink-faint')};stroke-width:${on ? v('stroke-hub') : v('stroke-group')};stroke-dasharray:${held ? v('dash-holds') : '5 4'}"/>`;
    if (r.h >= 40) {
      g += ln(r.y + 18, `Outside · ${c.outsideFiles} nodes`, 'type-group-label-compact', 'ink');
      g += ln(r.y + 34, `${c.outsideEdges} edges inside · ${c.crossing} crossing`, 'type-count', 'ink-faint');
      // Text keeps a fixed screen size while the box scales with zoom: draw only the role lines that fit.
      // Classes the build decides come first, in full ink (Q-009): build-time code, and compiled sources no product target
      // builds in the crawled configurations. Then the rest by role, muted.
      // Count first: when a line is cut to fit, the number survives (critic L4).
      const cls = Z.outsideClass || {}, lines = [...(cls.buildTime ? [[`${cls.buildTime} build-time`, 'ink']] : []), ...(cls.notBuilt ? [[`${cls.notBuilt} not built here`, 'ink']] : []),
        ...Object.entries(Z.outsideRoles).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([role, n]) => [`${n} ${role}`, 'ink-muted'])];
      lines.forEach(([t, ink], i) => { const y = r.y + 52 + i * 16; if (y < r.y + r.h - 6) g += ln(y, t, 'type-count', ink); });
    }
    ng.push(g + '</g>');
    map.drawn.add('lens-outside');
    map.lens = { ...c, name: Z.name, label: Z.label };
    map.lensCheck = lensSeen;
  }
  if (iso) {
    const box = S(D.sections[iso.sec]);
    Object.values(iso.ports).forEach(P => {
      const r = S(P), lab = portName(P, nodeInfo);
      const tail = String(P.edges); // file count lives in the tooltip; the name gets the room
      const pks = kindStyle(P.kind === 'file' ? nodeInfo(P.file) : null); // a file port shows its node's kind (Q-019)
      const mark = P.kind === 'section' ? (P.open ? '−' : '+') : '';
      const dt = map.diffTallies && map.diffTallies[P.key], cnt = `${tail}`, room = r.w - 16 - cnt.length * cw * 0.92 - (mark ? 14 : 0) - (dt && !dt.outside ? dt.w + 6 : 0);
      const held = selFiles.some(f => !iso.inside.has(f) && (iso.portOf.in[f] === P.key || iso.portOf.out[f] === P.key));
      map.drawn.add(P.key);
      ng.push(`<g ${P.kind === 'file' ? `data-node="${esc(P.file)}"` : `data-port="${esc(P.key)}"`}${P.open ? '' : ` data-holds="p:${esc(P.key)}" data-count="${P.edges}"`} style="cursor:pointer"><title>${esc(`${P.side === 'in' ? 'Input from' : 'Output to'} ${lab}: ${P.edges} edge${P.edges === 1 ? '' : 's'}${pks.name ? '. ' + pks.title : ''}${P.kind === 'section' ? ', ' + P.files + ' files. Click to ' + (P.open ? 'close' : 'list the files') : ''}${P.open ? '' : '. Right-click to list the edges'}`)}</title><rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" rx="${P.kind === 'section' ? 9 : 4}" style="${P.kind === 'file' && pks.pill ? `rx:${v('radius-pill')};` : ''}fill:${v(P.kind === 'section' ? 'surface-panel' : P.kind === 'rest' ? 'surface-group-nested' : pks.fill)};stroke:${v(held || focPort === P.key ? 'accent' : P.kind === 'file' ? pks.stroke : 'ink-faint')};stroke-width:${v('stroke-group')};stroke-dasharray:${held ? v('dash-holds') : P.kind === 'rest' ? '4 3' : P.kind === 'file' ? pks.dash : 'none'}"/>${r.h >= 12 ? `<text x="${f1(r.x + 8 + (mark ? 12 : 0))}" y="${f1(r.y + r.h / 2 + 3.5)}" style="font:${P.kind === 'section' ? v('type-group-label-compact') : v('type-node-label')};fill:${v('ink')}">${esc(fit(lab, room, P.kind === 'section' ? 6.9 : cw))}</text><text x="${f1(r.x + r.w - 8)}" y="${f1(r.y + r.h / 2 + 3.5)}" text-anchor="end" style="font:${v('type-count')};fill:${v('ink-faint')}">${cnt}</text>${mark ? `<text x="${f1(r.x + 9)}" y="${f1(r.y + r.h / 2 + 4)}" style="font:500 13px/1 ${v('font-ui')};fill:${v('ink-muted')}">${mark}</text>` : ''}` : ''}</g>`);
    });
    ['in', 'out'].forEach(side => {
      const ps = Object.values(iso.ports).filter(p => p.side === side); if (!ps.length) return;
      const r = S(ps[0]);
      lg.push(`<text x="${f1(side === 'in' ? r.x : r.x + r.w)}" y="${f1(r.y - 10)}" text-anchor="${side === 'in' ? 'start' : 'end'}" style="font:${v('type-eyebrow')};letter-spacing:${v('tracking-eyebrow')};text-transform:uppercase;fill:${v('ink-faint')}">${side === 'in' ? 'Inputs' : 'Outputs'} · ${ps.filter(p => p.kind === 'section').length}</text>`);
    });
    if (elsewhere.edges || elsewhere.files) map.drawn.add('elsewhere');
    if (elsewhere.edges || elsewhere.files)
      lg.push(`<g data-exit="isolate" data-holds="elsewhere" data-count="${elsewhere.edges}" style="cursor:pointer">${pill(box.x + box.w / 2, box.y - 30, `Elsewhere: ${elsewhere.files} files · ${elsewhere.edges} edges not shown`, { anchor: 'middle', stroke: v('rule'), dash: '3 3', title: 'Files and edges that do not touch this section. Click to go back to the full map; right-click to list the edges.' })}</g>`);
    map.elsewhere = elsewhere;
  }

  // Q-031: where a selection is on screen in this frame, so a pane that does not show it can pan to it (split.js
  // followPan). Design frames an element by its own bounds; Flow, which draws files only, by its files.
  map.locate = sel => {
    if (!sel) return null;
    if (sel.type === 'node') return whereIs(sel.id);
    if (sel.type === 'edge') { const e = data.edgeById[sel.id]; return e ? union([whereIs(e.src), whereIs(e.dst)]) : null; }
    if (sel.type !== 'element' || !data.elements[sel.id]) return null;
    const b = designish && !iso ? elementBounds(data, D, sel.id) : null;
    return b ? S(b) : union(elementFiles(data, sel.id).map(whereIs));
  };
  svg.innerHTML = markerDefs(uid) + (inset ? `<clipPath id="${uid}-map"><rect x="${f1(view.x)}" y="0" width="${f1(Math.max(0, view.x2 - view.x))}" height="${H}"/></clipPath><g data-map="1" clip-path="url(#${uid}-map)">` : '<g data-map="1">') + `<g data-layer="backgrounds">${bg.join('')}</g><g data-layer="set-marks" style="opacity:${decor}">${setMarks.join('')}</g><g data-layer="edges">${eg.join('')}</g><g data-layer="pointers">${ptr.join('')}</g><g data-layer="nodes">${ng.join('')}</g><g data-layer="labels">${underLg.join('')}${lg.join('')}${matrix.join('')}</g></g><g data-layer="names">${outLg.join('')}</g>`;
  return map;
}

function internalCount(data, sec) {
  const files = new Set(data.descendants(sec).flatMap(s => data.elements[s].members));
  return data.edges.filter(e => files.has(e.src) && files.has(e.dst)).length;
}

// ---------- the matrix lens (Q-030; matrix.js holds the partition, this draws it)
// Rows are sources, columns targets. A cell's marks: one short vertical stroke per edge in its kind's colour and its
// provenance's dash, side by side; past MX.marks edges, or when a mark would be shorter than one dash period (its
// provenance would not read: Julian, poll 2026-10-29), the count instead, folded as any count is. Margins count the edges
// to and from files outside; one chip counts the files outside and the edges between them. Every mark, count and chip
// carries data-holds with the key its edges' `ends` name, so each opens to exactly them (ADR 0029). The re-run diff
// marks the heads and the chip says how many outside differ; the legend's dimmed kinds dim their marks. The lens does
// not apply: the matrix is its own lens.
const dashPeriod = d => (d === 'none' ? 0 : d.split(/\s+/).reduce((a, x) => a + +x, 0));
const DASH_PERIOD = Math.max(...Object.values(SPEC.dash).map(dashPeriod));
// A mark too short for one period folds into a count. The table's period holds for every crawl. A graph with declared
// edges also needs room for their whole visible pattern (the long dash and both dots: the trailing gap draws nothing,
// so 19 px of the 22 px period), or a mark would show one dot and read as annotated (Q-038; Julian, poll 2026-11-02).
const visibleLength = d => dashPeriod(d) - +d.split(/\s+/).pop();
export const marksPeriod = data => (data.edges.some(e => e.provenance === 'declared') ? Math.max(DASH_PERIOD, visibleLength(provDash('declared'))) : DASH_PERIOD);
function renderMatrix(svg, uid, W, H, data, state) {
  const P = matrixPartition(data, state.matrix), n = P.files.length, { cell, inset, rowHead, colHead, margin, gap, marks: MARKS } = MX;
  // Every stroke, radius, dash, opacity, font size and colour from the matrix's loupe-spec block (generated specs.js:
  // Q-036); MX is its sizes. Placement offsets (title band, strips, label gaps) are layout logic and stay here (Julian,
  // poll 2026-10-30).
  const MP = SPECS.matrix.parts, MSEL = SPECS.matrix.states.selected;
  const gx = rowHead, gy = colHead, gw = n * cell;
  const bounds = { x: 0, y: 0, w: rowHead + gw + gap + margin + 8, h: colHead + gw + gap + margin + 36 };
  const zs = state.zoom || { auto: true };
  // padT also holds the title and subtitle, drawn at a fixed size in screen space (scaled with the grid they overlapped).
  // The legend stands about 150 px tall over the bottom-left corner (more than the map's 96 px), where the in-margin
  // and the outside chip sit, so the matrix keeps clear of all of it.
  // In Both (Q-031) the pane's meter pushes the matrix bar down by zs.padTop, and a pane under 900 px wraps the subtitle
  // onto a second line: the band grows by both, so the bar never covers the title.
  const top = zs.padTop || 0, subLines = W < 900 ? 2 : 1;
  const padT = 52 + 36 + top + 14 * (subLines - 1), padB = zs.padBottom ? Math.max(zs.padBottom, 150) : 0;
  let z;
  // The room is floored as in render(): a short pane gave a negative k.
  if (zs.auto) { const k = Math.min(Math.max(24, W - 48) / bounds.w, Math.max(24, H - 48 - padT - padB) / bounds.h, 1.25); z = { k, x: (W - bounds.w * k) / 2 - bounds.x * k, y: padT + (H - padT - padB - bounds.h * k) / 2 - bounds.y * k }; }
  else z = { k: zs.k, x: zs.x, y: zs.y };
  const X = x => x * z.k + z.x, Y = y => y * z.k + z.y, K = d => d * z.k;
  const map = { zoom: z, lod: 'matrix', nodes: {}, edges: {}, elements: {}, drawn: new Set(), settled: true,
    layout: { view: 'design', nodes: {}, proxy: {}, folds: {}, foldOf: {}, sections: {}, lanes: {}, plates: {}, rails: {}, iso: null, matrix: P, bounds } };
  const sel = state.selection && state.selection.type === 'node' ? state.selection.id : null;
  const selE = state.selection && state.selection.type === 'edge' ? state.selection.id : null;
  const hk = state.selection && state.selection.type === 'holds' ? state.selection.id : null;
  const dimK = new Set(state.dimmedKinds || []), diffOf = diffKindOf(data, state), GL = { added: '+', changed: '~', stale: '⧗', removed: '−', 'ghost-added': '+' };
  const label = id => (data.nodes[id] && data.nodes[id].label) || id;
  const cw = charW(), bg = [], g = [], lab = [];
  // Text scales with the cells and stops where it cannot be read (critic M2: 6 px heads overlapped at 120 files); the
  // marks fold to counts below one dash period, the counts to shaded cells below readable text. The subtitle says so.
  const kc = K(cell), fs = Math.min(MX.headMax, kc * MX.headScale), heads = fs >= MX.headMin, nums = kc >= MX.countMin, markLen = K(cell - 2 * inset), marksRead = markLen >= marksPeriod(data);
  const removed = ((state.diff && data.diff && state.diff.side !== 'before' && data.diff.removed) || []).filter(r => P.secs.some(sid => data.descendants(sid).includes(r.home))).length;
  const title = P.bands.map(b => `${data.elements[b.sec].label} (${b.to - b.from} files)`).join(' × ');
  const sub = ['rows send, columns receive', marksRead ? 'one mark per edge' : 'counts per cell (zoom in for one mark per edge)', heads ? '' : 'zoom in to read the file names', 'click a cell to list its edges', removed ? `${removed} removed since the last run (no edges now)` : ''].filter(Boolean).join(' · ');
  // The subtitle wraps at its ' · ' joins to the pane's width, at most subLines lines; the tooltip holds all of it.
  const room = W - Math.max(12, X(0)) - 12, lines = [];
  sub.split(' · ').forEach(part => { const l = lines[lines.length - 1]; if (l !== undefined && (l + ' · ' + part).length * cw * 0.92 <= room) lines[lines.length - 1] = l + ' · ' + part; else lines.push(part); });
  const shown = lines.slice(0, subLines); if (lines.length > subLines) shown[subLines - 1] = fit(lines.slice(subLines - 1).join(' · '), room, cw * 0.92);
  const ty = Math.max(66 + top, Y(0) - 22 - 14 * (shown.length - 1)), tx = Math.max(12, X(0));
  lab.push(`<g><title>${esc(sub)}</title><text x="${f1(tx)}" y="${f1(ty)}" style="font:${v('type-' + MP.title.textStyle)};fill:${v(MP.title.textColor)}">${esc(fit('Matrix · ' + title, room, 7.4))}</text>${shown.map((t, i) => `<text x="${f1(tx)}" y="${f1(ty + 15 + 14 * i)}" style="font:${v('type-' + MP.subtitle.textStyle)};fill:${v(MP.subtitle.textColor)}">${esc(t)}</text>`).join('')}</g>`);
  // Grid: the bands (a pair's two sections) tinted apart, a rule every 5 rows, the diagonal shaded.
  P.bands.forEach((b, i) => {
    const fill = (i % 2 ? MP['band-alt'] : MP.band).fill;
    bg.push(`<rect x="${f1(X(gx))}" y="${f1(Y(gy + b.from * cell))}" width="${f1(K(gw))}" height="${f1(K((b.to - b.from) * cell))}" style="fill:${v(fill)}"/>`);
    bg.push(`<rect x="${f1(X(gx + b.from * cell))}" y="${f1(Y(gy))}" width="${f1(K((b.to - b.from) * cell))}" height="${f1(K(gw))}" style="fill:${v(fill)};opacity:${MX.bandColumnOpacity}"/>`);
    // A pair names each band in a strip at the far left, turned to read up along its rows (row names keep clear of it).
    if (P.bands.length > 1) { const lx = X(10), ly = Y(gy + b.to * cell) - 2; lab.push(`<text transform="rotate(-90 ${f1(lx)} ${f1(ly)})" x="${f1(lx)}" y="${f1(ly)}" style="font:${v('type-' + MP['band-label'].textStyle)};fill:${v(MP['band-label'].textColor)}">${esc(fit(data.elements[b.sec].label, K((b.to - b.from) * cell) - 4, 6.9))}</text>`);
      bg.push(`<line x1="${f1(X(14))}" x2="${f1(X(14))}" y1="${f1(Y(gy + b.from * cell) + 2)}" y2="${f1(Y(gy + b.to * cell) - 2)}" style="stroke:${v(MP['band-label'].stroke)};stroke-width:${MX.bandRuleWidth}px"/>`); }
  });
  for (let i = 0; i <= n; i++) {
    const strong = i % MX.ruleEvery === 0 || P.bands.some(b => b.from === i || b.to === i), st = `stroke:${v((strong ? MP['rule-strong'] : MP.rule).stroke)};stroke-width:${strong ? MX.ruleStrongWidth : MX.ruleWidth}px`;
    bg.push(`<line x1="${f1(X(gx))}" x2="${f1(X(gx + gw))}" y1="${f1(Y(gy + i * cell))}" y2="${f1(Y(gy + i * cell))}" style="${st}"/><line x1="${f1(X(gx + i * cell))}" x2="${f1(X(gx + i * cell))}" y1="${f1(Y(gy))}" y2="${f1(Y(gy + gw))}" style="${st}"/>`);
  }
  for (let i = 0; i < n; i++) bg.push(`<rect x="${f1(X(gx + i * cell))}" y="${f1(Y(gy + i * cell))}" width="${f1(K(cell))}" height="${f1(K(cell))}" style="fill:${v(MP.diagonal.fill)};opacity:${MX.diagonalOpacity}"/>`);
  // Heads: each file names its row (right-aligned) and its column (turned, reading up), its diff glyph first in the diff
  // colour; a selected file's row and column are marked across the grid. Too small to read: the head is its row's and
  // column's hit area alone, its name in the tooltip.
  P.files.forEach((f, i) => {
    map.nodes[f] = { state: 'drawn' }; map.drawn.add(f);
    const on = f === sel, dk = diffOf[f] ? (diffOf[f] === 'ghost-added' ? 'added' : diffOf[f]) : null, name = (dk ? GL[dk] + ' ' : '') + label(f);
    if (on) bg.push(`<rect x="${f1(X(gx))}" y="${f1(Y(gy + i * cell))}" width="${f1(K(gw))}" height="${f1(K(cell))}" style="fill:${v(MSEL.head.fill)}"/><rect x="${f1(X(gx + i * cell))}" y="${f1(Y(gy))}" width="${f1(K(cell))}" height="${f1(K(gw))}" style="fill:${v(MSEL.head.fill)}"/>`);
    const ink = v(on ? MSEL.head.textColor : dk ? 'diff-' + dk : MP.head.textColor), tip = `<title>${esc(((data.nodes[f] && nodeName(data.nodes[f])) || f) + (dk ? ` · ${dk} since the last run` : ''))}</title>`;
    if (!heads) { lab.push(`<g data-node="${esc(f)}" data-diff="${dk || ''}" style="cursor:pointer">${tip}<rect x="${f1(X(gx - rowHead + 18))}" y="${f1(Y(gy + i * cell))}" width="${f1(K(rowHead - 24))}" height="${f1(kc)}" style="fill:${dk ? v('diff-' + dk + '-soft') : 'transparent'}"/><rect x="${f1(X(gx + i * cell))}" y="${f1(Y(18))}" width="${f1(kc)}" height="${f1(K(colHead - 24))}" style="fill:${dk ? v('diff-' + dk + '-soft') : 'transparent'}"/></g>`); return; }
    const t = fit(name, K(rowHead - (P.bands.length > 1 ? 26 : 10)), cw * fs / 11), tc = fit(name, K(colHead - 10), cw * fs / 11);
    lab.push(`<g data-node="${esc(f)}" data-diff="${dk || ''}" style="cursor:pointer">${tip}<text x="${f1(X(gx - 6))}" y="${f1(Y(gy + i * cell + cell / 2) + fs * 0.35)}" text-anchor="end" style="font:${MX.headWeight} ${f1(fs)}px/1 ${v('font-mono')};fill:${ink}">${esc(t)}</text><text transform="rotate(-90 ${f1(X(gx + i * cell + cell / 2) + fs * 0.35)} ${f1(Y(gy - 6))})" x="${f1(X(gx + i * cell + cell / 2) + fs * 0.35)}" y="${f1(Y(gy - 6))}" style="font:${MX.headWeight} ${f1(fs)}px/1 ${v('font-mono')};fill:${ink}">${esc(tc)}</text></g>`);
  });
  const holds = (key, n2, inner, tip) => `<g data-holds="${esc(key)}" data-count="${n2}" style="cursor:pointer"><title>${esc(tip)}</title>${inner}</g>`;
  // A selected cell or margin is ringed solid; one holding the selected edge, dashed (token dash-holds: Q-031, the holds
  // look on every stand-in).
  const ring = (key, es) => key === hk ? `stroke:${v(MSEL.cell.stroke)};stroke-width:${MX.cellRingWidth}px;` : selE && es.some(e => e.id === selE) ? `stroke:${v(MSEL.cell.stroke)};stroke-width:${v('stroke-group')};stroke-dasharray:${v('dash-holds')};` : 'stroke:none;';
  // A count, readable or (cells too small for text) a cell shaded by how many edges it holds.
  const cfs = Math.min(MX.countMax, kc * MX.countScale);
  const countOf = (x, y, w, h, n2, mutedFill) => nums ? `<text x="${f1(X(x + w / 2))}" y="${f1(Y(y + h / 2) + cfs * 0.35)}" text-anchor="middle" style="font:${MX.countWeight} ${f1(cfs)}px/1 ${v('font-ui')};fill:${v(mutedFill ? MP.margin.textColor : MP.cell.textColor)}">${n2}</text>`
    : `<rect x="${f1(X(x + 0.5))}" y="${f1(Y(y + 0.5))}" width="${f1(K(w - 1))}" height="${f1(K(h - 1))}" style="fill:${v(MP.shade.fill)};opacity:${Math.min(MX.shadeMax, MX.shadeBase + MX.shadeStep * n2).toFixed(2)}"/>`;
  // Cells. The cell's ends come from its edges, not from splitting the key (a file id may hold '|': critic L3).
  P.cells.forEach((es, key) => {
    const src = es[0].src, dst = es[0].dst, r = P.idx.get(src), c = P.idx.get(dst), x = gx + c * cell, y = gy + r * cell;
    const many = es.length > MARKS || !marksRead, box = `<rect x="${f1(X(x + 1))}" y="${f1(Y(y + 1))}" width="${f1(K(cell - 2))}" height="${f1(K(cell - 2))}" style="fill:${many ? v(MP.cell.fill) : 'transparent'};${ring(key, es)}"/>`;
    es.forEach(e => { map.edges[e.id] = many ? { via: 'folded', bundle: key, ends: [key] } : { via: 'drawn', ends: [key] }; });
    const tip = `${label(src)} → ${label(dst)}: ${es.length} edge${es.length === 1 ? '' : 's'} (${es.map(e => `${e.kind}${e.role ? '/' + e.role : ''}, ${e.provenance}`).join('; ')}). Click to list them.`;
    const marks = many ? countOf(x, y, cell, cell, es.length)
      : es.map((e, i) => { const mx = x + cell / 2 + (i - (es.length - 1) / 2) * MX.markSpacing, on = e.id === selE; return `<line data-edge="${esc(e.id)}" x1="${f1(X(mx))}" x2="${f1(X(mx))}" y1="${f1(Y(y + inset))}" y2="${f1(Y(y + cell - inset))}" style="stroke:${MP.mark.stroke === 'edge-kind' ? v('edge-' + slotOf(e)) : v(MP.mark.stroke)};stroke-width:${on ? MX.markWidthSelected : MX.markWidth}px;stroke-dasharray:${MP.mark.dash === 'provenance' ? provDash(e.provenance) : MP.mark.dash === 'gap' ? SPEC.dash.gap : 'none'};stroke-linecap:${SPEC.cap[e.provenance] || 'butt'};opacity:${dimK.has(e.role || e.kind) ? MX.dimOpacity : 1}"/>`; }).join('');
    g.push(holds(key, es.length, box + marks, tip));
  });
  // Margins: edges to a file outside (right of each row), from one (below each column).
  const mx0 = gx + gw + gap, my0 = gy + gw + gap;
  if (heads) lab.push(`<text x="${f1(X(mx0))}" y="${f1(Y(gy - 6))}" style="font:${v('type-' + MP['margin-label'].textStyle)};fill:${v(MP['margin-label'].textColor)}">out</text><text x="${f1(X(gx - 6))}" y="${f1(Y(my0 + cell / 2) + 3.5)}" text-anchor="end" style="font:${v('type-' + MP['margin-label'].textStyle)};fill:${v(MP['margin-label'].textColor)}">in from outside</text>`);
  const marginCell = (key, es, x, y, w, h, what) => {
    es.forEach(e => { map.edges[e.id] = { via: 'folded', bundle: key, ends: [key] }; });
    g.push(holds(key, es.length, `<rect x="${f1(X(x + 1))}" y="${f1(Y(y + 1))}" width="${f1(K(w - 2))}" height="${f1(K(h - 2))}" rx="${MX.marginRadius}" style="fill:${v(MP.margin.fill)};${ring(key, es) === 'stroke:none;' ? `stroke:${v(MP.margin.stroke)};stroke-width:${MX.marginStrokeWidth}px;` : ring(key, es)}"/>${countOf(x, y, w, h, es.length, true)}`, what));
  };
  P.out.forEach((es, key) => { const f = es[0].src; marginCell(key, es, mx0, gy + P.idx.get(f) * cell, margin, cell, `${label(f)} sends ${es.length} edge${es.length === 1 ? '' : 's'} to files outside this matrix. Click to list them.`); });
  P.inn.forEach((es, key) => { const f = es[0].dst; marginCell(key, es, gx + P.idx.get(f) * cell, my0, cell, margin, `${label(f)} receives ${es.length} edge${es.length === 1 ? '' : 's'} from files outside this matrix. Click to list them.`); });
  // Everything else: the files outside stand in by one chip, which also counts the edges between them and, with the
  // re-run diff on, how many of those files differ (as the isolate's elsewhere count does: Q-035).
  let chipR = null;
  const outside = data.nodeIds.filter(id => !P.idx.has(id)), differ = outside.filter(id => diffOf[id]).length;
  // The chip holds the selection when a selected file (or an edge's end) is outside (Q-031 critic H2: it never said so).
  const chipHeld = selectionFiles(data, state.selection).some(f => data.nodes[f] && !P.idx.has(f));
  outside.forEach(id => { map.nodes[id] = { state: 'elsewhere', proxy: 'elsewhere' }; });
  P.elsewhere.forEach(e => { map.edges[e.id] = { via: 'folded', bundle: 'elsewhere', ends: ['elsewhere'] }; });
  if (outside.length || P.elsewhere.length) {
    map.drawn.add('elsewhere');
    // Below the in-margin, right-aligned to the grid: clear of the title, the heads and the margins.
    chipR = null;
    const t = `Outside: ${outside.length} files · ${P.elsewhere.length} edges between them${differ ? ` · ${differ} differ from the last run` : ''}`, w = t.length * cw * 0.92 + MX.chipPad, x = Math.max(X(0), X(gx + gw + gap + margin) - w), cy = Y(my0 + margin + 10);
    chipR = { x, y: cy, w, h: MX.chipHeight };
    lab.push(`<g data-holds="elsewhere" data-count="${P.elsewhere.length}" style="cursor:pointer"><title>Files outside this matrix, and the edges with both ends among them. Click to list the edges.</title><rect x="${f1(x)}" y="${f1(cy)}" width="${f1(w)}" height="${MX.chipHeight}" rx="${MX.chipHeight / 2}" style="fill:${v(MP.chip.fill)};stroke:${v(chipHeld ? MSEL.cell.stroke : MP.chip.stroke)};stroke-dasharray:${chipHeld ? v('dash-holds') : v('dash-outside')}"/><text x="${f1(x + w / 2)}" y="${f1(cy + MX.chipBaseline)}" text-anchor="middle" style="font:${v('type-' + MP.chip.textStyle)};fill:${v(MP.chip.textColor)}">${esc(t)}</text></g>`);
  }
  map.elsewhere = { files: outside.length, edges: P.elsewhere.length, differ };
  map.matrix = { files: n, cells: P.cells.size, out: P.out.size, in: P.inn.size, marksRead, heads, nums, removed };
  // Q-031 (critic H2): where a selection is in the matrix, so a pane can follow it here too. A file inside: its row; a
  // file outside: the chip. An edge: its cell, margin cell or the chip. An element: the rows of its files inside, else
  // the chip.
  const row = f => { const i = P.idx.get(f); return { x: X(gx - rowHead), y: Y(gy + i * cell), w: K(rowHead + gw), h: K(cell) }; };
  const urect = rs => { rs = rs.filter(Boolean); if (!rs.length) return null; const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y)); return { x, y, w: Math.max(...rs.map(r => r.x + r.w)) - x, h: Math.max(...rs.map(r => r.y + r.h)) - y }; };
  map.locate = sel2 => {
    if (!sel2) return null;
    if (sel2.type === 'node') return P.idx.has(sel2.id) ? row(sel2.id) : chipR;
    if (sel2.type === 'edge') {
      const e = data.edgeById[sel2.id]; if (!e) return null;
      const a = P.idx.get(e.src), b = P.idx.get(e.dst);
      if (a != null && b != null) return { x: X(gx + b * cell), y: Y(gy + a * cell), w: K(cell), h: K(cell) };
      if (a != null) return { x: X(mx0), y: Y(gy + a * cell), w: K(margin), h: K(cell) };
      if (b != null) return { x: X(gx + b * cell), y: Y(my0), w: K(cell), h: K(margin) };
      return chipR;
    }
    if (sel2.type !== 'element' || !data.elements[sel2.id]) return null;
    return urect(elementFiles(data, sel2.id).filter(f => P.idx.has(f)).map(row)) || chipR;
  };
  svg.innerHTML = markerDefs(uid) + `<g data-layer="backgrounds">${bg.join('')}</g><g data-layer="edges">${g.join('')}</g><g data-layer="labels">${lab.join('')}</g>`;
  return map;
}
