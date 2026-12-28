// layout(data, state) -> positions only, in world units. A simple placeholder engine;
// infrastructure replaces it. Reads structure from view.json and never invents it.
// Design rules it applies: band levels stack top to bottom; small sections stack in one column;
// a section alone in its level flows horizontally; files outside every level sit in a side gutter;
// twins hang from an interface plate; a lane inside one section wraps its steps in order.

export const L = {
  railStrip: 46, railDrop: 18, busGrid: 21,   // a bus wholly inside one section: room for its rail above the files, from this many taps (they merge past 20)
  node: { w: 156, h: 24 }, pad: 14, header: 36, rowGap: 14, colGap: 150, stackGap: 40,
  levelGap: 110, hubGap: 140, bandHead: 34, bandPadX: 20, flowGap: 44,
  laneHead: 54, laneGutter: 34, laneNotch: 10, lanePoint: 16,
  plateH: 56, twinGap: 18, stackSlack: 1.15,
  foldAt: 12, foldSlack: 2,                 // fold a section past foldAt rows, but only when that hides more than foldSlack files
  laneFoldAbove: 12, laneKeep: 5,           // the lane spec's foldAbove; an inline lane past it keeps this many steps at each end
  boxAspect: 2,                             // a nested section, and the files in one, aim for this width:height: wide enough for a name
  kidGap: 44,                               // between side-by-side subsections, room for a routed edge
  wrapAspect: 1.6,                          // with no band, top-level columns wrap into rows near this width:height
  looseKeep: 60,                            // the loose block shows this many files (most connected first) before folding the rest
  railGap: 170, portW: 250, portGap: 10,    // isolate: side rails of ports
  flow: { colGap: 56, rowGap: 8 }
};

import { computeLens } from './lens.js';

const lensCache = new WeakMap();
export function lensFor(data, name) {
  if (!name) return null;
  let c = lensCache.get(data); if (!c) lensCache.set(data, (c = {}));
  return c[name] || (c[name] = computeLens(data, name));
}

export function layout(data, state) {
  return state.view === 'flow' ? flowLayout(data, state) : designLayout(data, state);
}

function removedNodes(data, state) {
  return state.diff && data.diff ? data.diff.removed || [] : [];
}

function membersOf(data, state, sec) {
  return data.elements[sec].members.filter(m => data.nodes[m])
    .concat(removedNodes(data, state).filter(r => r.home === sec).map(r => r.id));
}

// Files some element makes a claim about (lane step, hub, set, overlap, loop) are never folded into a section's fold row:
// hiding them would hide the claim. Degree ranks the rest so a fold keeps the busiest files visible. A lane's own
// middle fold (Q-033) is the one fold that takes lane steps; `claims` says which elements claim each file, so it keeps
// a step some other element claims (Julian, poll 2026-10-28).
const foldInfo = new WeakMap();
function foldMeta(data) {
  let m = foldInfo.get(data); if (m) return m;
  const pinned = new Set(), bused = new Set(), deg = {}, claims = {}, busIn = {};
  const pin = (n, id) => { pinned.add(n); (claims[n] = claims[n] || new Set()).add(id); };
  data.order.forEach(id => { const el = data.elements[id];
    (el.steps || []).concat(el.node ? [el.node] : [], el.primitive === 'section' ? [] : el.members || [], el.cycle || []).forEach(n => pin(n, id));
    // Bus endpoints too: a bus edge landing on a fold row would leave its rail without an end.
    (el.primitive === 'bus' ? el.edges : []).forEach(x => { const e = data.edgeById[x]; if (e) { pin(e.src, id); pin(e.dst, id); bused.add(e.src).add(e.dst); } }); });
  // A section whose files meet one bus only, that starts and ends there: its rail can run above its files (Q-050).
  const at = {};
  (data.byPrimitive.bus || []).forEach(id => { const es = data.elements[id].edges.map(x => data.edgeById[x]).filter(Boolean), homes = new Set(es.flatMap(e => [data.home[e.src], data.home[e.dst]])); homes.forEach(h => (at[h] = at[h] || []).push({ id, whole: homes.size === 1, dsts: [...new Set(es.map(e => e.dst))], srcs: new Set(es.map(e => e.src)).size })); });
  Object.entries(at).forEach(([h, bs]) => { if (bs.length === 1 && bs[0].whole && bs[0].dsts.length === 1 && bs[0].srcs >= L.busGrid) busIn[h] = { id: bs[0].id, dst: bs[0].dsts[0] }; });
  data.edges.forEach(e => { deg[e.src] = (deg[e.src] || 0) + 1; deg[e.dst] = (deg[e.dst] || 0) + 1; });
  foldInfo.set(data, (m = { pinned, bused, deg, claims, busIn }));
  return m;
}

export function hubPlacement(data, state) {
  return (state.settings && state.settings.hubPlacement) || data.settings.hubPlacement || 'group';
}

function designLayout(data, state) {
  const N = L.node, collapsed = new Set(state.collapsed || []);
  const els = id => data.elements[id];
  // Isolate (state.isolate = section id): lay out only that section's subtree; everything else becomes ports.
  // Sections only: a lane id reached isolate from the '+N steps' row's menu and threw (Q-033 critic H1).
  const iso = state.isolate && data.elements[state.isolate] && data.elements[state.isolate].primitive === 'section' ? state.isolate : null;
  // A lens (0019) shows only its files; isolate takes precedence and always shows the section against the whole graph.
  const LZ = iso ? null : lensFor(data, state.lens);
  // Diff ghosts (removed files) are not graph nodes, so the lens cannot place them; they stay with their section.
  const memIn = sec => membersOf(data, state, sec).filter(m => !LZ || !data.nodes[m] || LZ.inside.has(m));
  const secHas = sec => !LZ || data.descendants(sec).some(d => memIn(d).length > 0);
  const lanes = (data.byPrimitive.lane || []).map(els);
  const twinsEls = LZ ? [] : (data.byPrimitive.twins || []).map(els); // twins compare whole sections; a lens would hollow them
  const band = iso ? null : (data.byPrimitive.band || []).map(els)[0] || null;
  const hubs = (data.byPrimitive.hub || []).map(els);
  const centered = hubPlacement(data, state) === 'center' && band ? new Set(hubs.map(h => h.node).filter(n => !LZ || LZ.inside.has(n))) : new Set();

  const unfolded = new Set(state.unfolded || []), FM = foldMeta(data);
  // While a re-run diff is shown, changed, added, stale and removed files keep their own rows (their marks are the point).
  const D0 = state.diff && data.diff ? data.diff : null;
  const marked = new Set(D0 ? [...(D0.added || []), ...(D0.changed || []), ...(D0.stale || []), ...(D0.removed || []).map(r => r.id)] : []);
  const pinned = D0 ? new Set([...FM.pinned, ...marked]) : FM.pinned;
  const P = { view: 'design', nodes: {}, proxy: {}, folds: {}, foldOf: {}, sections: {}, lanes: {}, plates: {}, strips: {}, levels: [], gutter: null, rails: {}, tethers: [], colOf: {}, levelOf: {}, bounds: null, iso: null };

  // ---- one section, returns {w,h}; target is P or a scratch object for measuring
  function place(T, sec, x, y, depth, flowWidth) {
    const el = els(sec);
    if (collapsed.has(sec)) {
      const w = N.w + 2 * L.pad;
      T.sections[sec] = { x, y, w, h: L.header, depth, collapsed: true };
      data.descendants(sec).forEach(s => memIn(s).forEach(m => { T.proxy[m] = sec; }));
      return { w, h: L.header };
    }
    const mem = memIn(sec).filter(m => !centered.has(m));
    const twins = twinsEls.find(t => t.members.every(m => data.parentOf[m] === sec));
    const lane = lanes.find(l => l.steps.length >= 2 && l.steps.every(s => mem.includes(s)));
    let cy = y + L.header, w = N.w + 2 * L.pad;

    if (flowWidth) { // horizontal flow, wrapping
      const inner = Math.max(N.w, flowWidth - 2 * L.pad);
      const perRow = Math.max(1, Math.floor((inner + L.flowGap) / (N.w + L.flowGap)));
      mem.forEach((m, i) => {
        const r = Math.floor(i / perRow), c = i % perRow;
        T.nodes[m] = { x: x + L.pad + c * (N.w + L.flowGap), y: cy + r * (N.h + L.rowGap), w: N.w, h: N.h };
      });
      const rows = Math.max(1, Math.ceil(mem.length / perRow));
      cy += rows * (N.h + L.rowGap) - L.rowGap;
      w = flowWidth;
    } else {
      const steps = lane ? lane.steps : [];
      let rows = mem.filter(m => !steps.includes(m)), hidden = [];
      if (!unfolded.has(sec) && rows.length > L.foldAt) {
        const free = rows.filter(m => !pinned.has(m));
        const keepN = Math.max(0, L.foldAt - (rows.length - free.length));
        const keep = new Set(free.slice().sort((a, b) => (FM.deg[b] || 0) - (FM.deg[a] || 0) || (a < b ? -1 : a > b ? 1 : 0)).slice(0, keepN));
        const h = free.filter(m => !keep.has(m));
        if (h.length > L.foldSlack) { hidden = h; rows = rows.filter(m => pinned.has(m) || keep.has(m)); }
      }
      // Files fill down, then across, in as many columns as bring the block nearest the screen's aspect (Q-050). A
      // section holding a lane keeps one column: the lane's order reads downwards and its rail runs beside it. So does
      // one a bus ends in (its taps and combs run beside the column, and would cross files in a grid), and a top-level
      // section: those already share columns, and a short box there has no room for its diff tally or overview name.
      const cells = rows.length + (hidden.length ? 1 : 0), pitch = N.h + L.rowGap;
      const off = n => Math.abs(Math.log((n * (N.w + L.flowGap) - L.flowGap + 2 * L.pad) / (L.header + Math.ceil(cells / n) * pitch) / L.boxAspect));
      let n = 1;
      const bus = FM.busIn[sec], own = bus && mem.includes(bus.dst) ? bus : null; // a hub moved to the centre, or a file outside the lens, is not here to feed
      if (!lane && depth > 0 && (own || !mem.some(m => FM.bused.has(m)))) for (let k = 2; k <= cells; k++) if (off(k) < off(n)) n = k;
      const per = Math.max(1, Math.ceil(cells / n)), used = Math.max(1, Math.ceil(cells / per));
      // Its own bus runs in a strip between the name and the files, and the file it feeds sits first, right under it.
      if (own && used > 1) { T.strips[own.id] = { x, y: cy + L.railDrop, sec }; cy += L.railStrip; rows = [own.dst, ...rows.filter(m => m !== own.dst)]; }
      const cell = i => ({ x: x + L.pad + Math.floor(i / per) * (N.w + L.flowGap), y: cy + (i % per) * pitch, w: N.w, h: N.h });
      rows.forEach((m, i) => { T.nodes[m] = cell(i); });
      if (hidden.length) {
        T.folds[sec] = { ...cell(rows.length), members: hidden };
        hidden.forEach(m => { T.foldOf[m] = sec; });
      }
      if (cells) { cy += per * pitch; w = Math.max(w, used * (N.w + L.flowGap) - L.flowGap + 2 * L.pad); }
      if (lane) {
        const top = cy; cy += L.laneHead;
        // Past laneFoldAbove steps the middle folds into a '+N steps' row (lane spec; Julian, poll 2026-10-28): the
        // first and last laneKeep stay, the folded files are proxied by the row like a section's fold row. A middle step
        // another element claims, or a diff marks, stays drawn in place, so the middle may fold into several rows: the
        // first keyed by the lane id, the next '<lane>#2' and on; state.unfolded holds the lane id for all of them. Only
        // inline lanes fold: a route's files stay in their own sections.
        const claimed = m => [...(FM.claims[m] || [])].some(c => c !== lane.id) || marked.has(m);
        const mid = new Set(!unfolded.has(lane.id) && steps.length > L.laneFoldAbove ? steps.slice(L.laneKeep, steps.length - L.laneKeep).filter(m => !claimed(m)) : []);
        let run = null, runs = 0;
        steps.forEach(m => {
          if (mid.has(m)) {
            if (!run) { const key = runs++ ? `${lane.id}#${runs}` : lane.id; run = T.folds[key] = { x: x + L.pad + L.laneGutter, y: cy, w: N.w, h: N.h, members: [], lane: lane.id }; cy += N.h + L.rowGap; }
            run.members.push(m); T.foldOf[m] = runs > 1 ? `${lane.id}#${runs}` : lane.id; return;
          }
          run = null;
          T.nodes[m] = { x: x + L.pad + L.laneGutter, y: cy, w: N.w, h: N.h }; cy += N.h + L.rowGap;
        });
        cy += L.lanePoint - L.rowGap + 4;
        const lw = N.w + L.laneGutter + 6;
        T.lanes[lane.id] = { mode: 'inline', x: x + L.pad, y: top, w: lw, h: cy - top, section: sec };
        w = Math.max(w, lw + 2 * L.pad); cy += L.rowGap;
      }
      if (mem.length || lane) cy -= L.rowGap;
    }

    const kids = (data.children[sec] || []).filter(secHas);
    if (twins) {
      const n = twins.members.length, cols = n <= 3 ? n : Math.ceil(Math.sqrt(n));
      const cw = N.w + 2 * L.pad, innerW = cols * cw + (cols - 1) * L.twinGap;
      cy += mem.length ? L.twinGap : 0;
      T.plates[twins.id] = { x: x + L.pad, y: cy, w: innerW, h: L.plateH, rowTops: [] };
      cy += L.plateH + L.twinGap;
      for (let r = 0; r * cols < n; r++) {
        const row = twins.members.slice(r * cols, r * cols + cols);
        let rowH = 0;
        row.forEach((m, c) => { const s = place(T, m, x + L.pad + c * (cw + L.twinGap), cy, depth + 1); rowH = Math.max(rowH, s.h); });
        row.forEach(m => { T.sections[m].h = rowH; });
        T.plates[twins.id].rowTops.push(cy);
        cy += rowH + L.twinGap;
      }
      cy -= L.twinGap;
      w = Math.max(w, innerW + 2 * L.pad);
    }
    // Subsections pack into side-by-side columns, each going to the shortest column so far, so reading order stays
    // roughly top-left to bottom-right. The column count is the one that brings this section nearest the screen's
    // aspect: one column made every nested section a sliver (Q-050; Julian, 2026-12-26: "I don't like how vertical
    // everything is"). Sizes are measured first, so the choice depends only on the view and never on where it lands.
    const rest = kids.filter(k => !twins || !twins.members.includes(k));
    if (rest.length) {
      const sizes = rest.map(k => ({ k, ...measure(k, depth + 1) })), gap = L.rowGap + 4, base = cy - y;
      const pack = n => {
        const cols = Array.from({ length: n }, () => ({ h: 0, w: 0, items: [] }));
        sizes.forEach(s => { const c = cols.reduce((a, b) => (b.h < a.h ? b : a)); c.items.push(s); c.h += gap + s.h; c.w = Math.max(c.w, s.w); });
        const pw = cols.reduce((a, c) => a + c.w, 0) + (n - 1) * L.kidGap;
        const W = Math.max(w, pw + 2 * L.pad), H = base + Math.max(...cols.map(c => c.h)) + L.pad;
        return { cols, pw, off: Math.abs(Math.log(W / H / L.boxAspect)) };
      };
      let best = pack(1);
      for (let n = 2; n <= rest.length; n++) { const p = pack(n); if (p.off < best.off) best = p; }
      let cx = x + L.pad;
      best.cols.forEach(c => {
        let ky = cy;
        c.items.forEach(s => { ky += gap; place(T, s.k, cx, ky, depth + 1); ky += s.h; });
        cx += c.w + L.kidGap;
      });
      cy += Math.max(...best.cols.map(c => c.h));
      w = Math.max(w, best.pw + 2 * L.pad);
    }
    const h = cy + L.pad - y;
    T.sections[sec] = { x, y, w, h, depth };
    return { w, h };
  }
  const scratch = () => ({ nodes: {}, proxy: {}, folds: {}, foldOf: {}, sections: {}, lanes: {}, plates: {}, strips: {} });
  const measure = (sec, depth = 0) => place(scratch(), sec, 0, 0, depth); // at its real depth: files grid only when nested

  // ---- levels and columns
  const tops = iso ? [iso] : data.sections.filter(s => !data.parentOf[s] && secHas(s));
  let levelDefs = band ? band.levels.map(l => ({ label: l.label, members: l.members.filter(m => tops.includes(m)) })) : [{ label: null, members: tops }];
  const inLevel = new Set(levelDefs.flatMap(l => l.members));
  const outside = band ? tops.filter(t => !inLevel.has(t)) : [];

  const columnsFor = members => {
    const sizes = members.map(m => ({ id: m, ...measure(m), small: !(data.children[m] || []).length }));
    const tallest = Math.max(0, ...sizes.map(s => s.h));
    const cols = [];
    sizes.forEach(s => {
      const col = cols[cols.length - 1];
      if (col && s.small && col.small && col.h + L.stackGap + s.h <= tallest * L.stackSlack) { col.items.push(s); col.h += L.stackGap + s.h; col.w = Math.max(col.w, s.w); }
      else cols.push({ items: [s], h: s.h, w: s.w, small: s.small });
    });
    return cols;
  };
  const colWidth = cols => cols.reduce((a, c) => a + c.w, 0) + Math.max(0, cols.length - 1) * L.colGap;
  // No band: the top sections are one row of columns. Many of them make that row far wider than a screen, and the
  // fitted zoom too small to label any box (stress case whole-repo: 40 columns, 8.6:1, every box 20 px wide). So the
  // columns break into unlabelled rows, in order, near the screen's aspect. A band's levels are the view's claim and
  // never wrap. Rows are levels with no label: bus rails between them route as between band levels.
  if (!band && !iso) {
    const cols = columnsFor(tops), area = cols.reduce((a, c) => a + (c.w + L.colGap) * (c.h + L.levelGap), 0);
    const rowW = Math.max(...cols.map(c => c.w), Math.sqrt(area * L.wrapAspect));
    if (colWidth(cols) > rowW * 1.5) {
      levelDefs = [];
      let row = null;
      cols.forEach(c => { if (!row || colWidth(row.cols.concat(c)) > rowW) levelDefs.push((row = { label: null, members: [], cols: [] })); row.cols.push(c); row.members.push(...c.items.map(it => it.id)); });
      levelDefs.forEach(l => delete l.cols);
    }
  }
  const plan = levelDefs.map(l => ({ ...l, alone: band && l.members.length === 1, cols: columnsFor(l.members) }));
  const contentW = Math.max(N.w * 4, ...plan.filter(l => !l.alone).map(l => colWidth(l.cols)));
  const x0 = band ? L.bandPadX : 0;

  let y = 0;
  plan.forEach((lv, i) => {
    const top = y, cy0 = y + (band ? L.bandHead : 0);
    let h = 0;
    const cols = [];
    if (lv.alone) {
      const s = place(P, lv.members[0], x0, cy0, 0, contentW);
      h = s.h; cols.push({ x: x0, w: contentW });
      data.descendants(lv.members[0]).forEach(d => { P.levelOf[d] = i; P.colOf[d] = 0; });
    } else {
      let cx = x0;
      lv.cols.forEach((col, ci) => {
        let cy = cy0;
        col.items.forEach(it => {
          const s = place(P, it.id, cx, cy, 0);
          data.descendants(it.id).forEach(d => { P.levelOf[d] = i; P.colOf[d] = ci; });
          cy += s.h + L.stackGap;
        });
        h = Math.max(h, cy - L.stackGap - cy0);
        cols.push({ x: cx, w: col.w });
        cx += col.w + L.colGap;
      });
    }
    const bottom = cy0 + h + (band ? 12 : 0);
    P.levels.push({ label: lv.label, x: 0, y: top, w: contentW + 2 * x0, h: bottom - top, cols });
    const next = plan[i + 1];
    const hubNext = next && hubs.some(hb => centered.has(hb.node) && next.members.includes(data.topOf(data.home[hb.node])));
    y = bottom + (hubNext ? L.hubGap : L.levelGap);
  });
  let levelsBottom = y - L.levelGap;

  // ---- loose nodes: homed in no section (allowed, docs/graph-schema.md: "shown at top level"). A fresh crawl's view
  // is empty, so this block is where everything sits until the Structure agent composes sections (Q-017). Not under
  // isolate (everything outside the isolated section is a port there) and, under a lens, only the lens's files.
  // Removed files that were loose keep their ghost here. At a fresh crawl's size (~1,000 files) the block is a
  // square-ish grid and folds like a big section: the most connected files stay, the rest are one '+N more' row
  // (Julian, 2026-10-16). Folded files are accounted for by that row, so the meter stays exact.
  const loose = iso ? [] : data.nodeIds.filter(id => !data.home[id] && (!LZ || LZ.inside.has(id)))
    .concat(removedNodes(data, state).filter(r => !r.home).map(r => r.id));
  if (loose.length) {
    let shown = loose, hidden = [];
    if (!unfolded.has('loose') && loose.length > L.looseKeep + L.foldSlack) {
      const free = loose.filter(m => !pinned.has(m));
      const keepN = Math.max(0, L.looseKeep - (loose.length - free.length));
      const keep = new Set(free.slice().sort((a, b) => (FM.deg[b] || 0) - (FM.deg[a] || 0) || (a < b ? -1 : a > b ? 1 : 0)).slice(0, keepN));
      hidden = free.filter(m => !keep.has(m)); shown = loose.filter(m => pinned.has(m) || keep.has(m));
    }
    const cells = shown.length + (hidden.length ? 1 : 0);
    const perRow = tops.length ? Math.max(1, Math.floor((contentW - 2 * L.pad + L.flowGap) / (N.w + L.flowGap))) : Math.max(3, Math.ceil(Math.sqrt(cells)));
    const lw = tops.length ? contentW : perRow * (N.w + L.flowGap) - L.flowGap + 2 * L.pad;
    const ly = levelsBottom + (tops.length ? L.levelGap : 0);
    const cell = i => ({ x: x0 + L.pad + (i % perRow) * (N.w + L.flowGap), y: ly + L.header + Math.floor(i / perRow) * (N.h + L.rowGap), w: N.w, h: N.h });
    shown.forEach((m, i) => { P.nodes[m] = cell(i); });
    if (hidden.length) { P.folds.loose = { ...cell(shown.length), members: hidden }; hidden.forEach(m => { P.foldOf[m] = 'loose'; }); }
    const rows = Math.ceil(cells / perRow);
    P.loose = { x: x0, y: ly, w: lw, h: L.header + rows * (N.h + L.rowGap) - L.rowGap + L.pad, label: `Not in a section · ${loose.length}`, members: loose };
    levelsBottom = P.loose.y + P.loose.h;
  }

  // ---- outside layers gutter
  // The loose block can be wider than the sections (a fresh crawl has none, and its grid is square): anything placed to
  // the right starts past it, or the lens's outside box lands on top of the files (Q-009, HORDE crawl).
  let right = Math.max(contentW + 2 * x0, P.loose ? P.loose.x + P.loose.w + x0 : 0);
  if (outside.length) {
    const gx = right + L.colGap;
    let gy = L.bandHead, gw = 0;
    outside.forEach(s => {
      const r = place(P, s, gx + 12, gy, 0);
      data.descendants(s).forEach(d => { P.levelOf[d] = -1; P.colOf[d] = 0; });
      gy += r.h + L.stackGap; gw = Math.max(gw, r.w);
    });
    P.gutter = { x: gx, y: 0, w: gw + 24, h: Math.max(levelsBottom, gy), label: 'Outside layers' };
    right = gx + gw + 24;
  }

  // ---- manual offsets (state.offsets: top-level section id -> {dx, dy}, world units). A view preference, not structure.
  // Keys: a top-level section id, 'level:<index>' for a band level, or 'gutter' for Outside layers.
  // A level or gutter offset carries every section in it.
  const raw = iso ? {} : state.offsets || {};
  const offs = {};
  tops.forEach(t => { offs[t] = { dx: (raw[t] || {}).dx || 0, dy: (raw[t] || {}).dy || 0 }; });
  const carry = (o, members) => members.forEach(m => { if (offs[m]) { offs[m].dx += o.dx || 0; offs[m].dy += o.dy || 0; } });
  plan.forEach((lv, i) => {
    const o = raw['level:' + i]; if (!o || (!o.dx && !o.dy)) return;
    const L0 = P.levels[i]; L0.x += o.dx || 0; L0.y += o.dy || 0; L0.cols.forEach(c => { c.x += o.dx || 0; });
    carry(o, lv.members);
  });
  if (raw.gutter && P.gutter) { P.gutter.x += raw.gutter.dx || 0; P.gutter.y += raw.gutter.dy || 0; carry(raw.gutter, outside); }
  const hasOffs = Object.keys(offs).some(k => offs[k] && (offs[k].dx || offs[k].dy));
  if (hasOffs) {
    tops.forEach(t => {
      const o = offs[t]; if (!o || (!o.dx && !o.dy)) return;
      const subtree = data.descendants(t), sh = r => { if (r) { r.x += o.dx; r.y += o.dy; } };
      subtree.forEach(s => { sh(P.sections[s]); sh(P.folds[s]); Object.values(P.strips).forEach(t => { if (t.sec === s) sh(t); }); memIn(s).forEach(m => { if (!centered.has(m)) sh(P.nodes[m]); }); });
      Object.entries(P.lanes).forEach(([id, ln]) => { if (ln.section && subtree.includes(ln.section)) { sh(ln); Object.values(P.folds).forEach(f => { if (f.lane === id) sh(f); }); } });
      twinsEls.forEach(tw => { if (tw.members.every(m => subtree.includes(m))) { const p = P.plates[tw.id]; if (p) { sh(p); p.rowTops = p.rowTops.map(y => y + o.dy); } } });
    });
    // levels and the gutter stretch to hold their sections, so a moved section never leaves its level
    plan.forEach((lv, i) => {
      const rs = lv.members.map(m => P.sections[m]).filter(Boolean); if (!rs.length) return;
      const L0 = P.levels[i];
      const x1 = Math.min(L0.x, ...rs.map(r => r.x - x0)), y1 = Math.min(L0.y, ...rs.map(r => r.y - (band ? L.bandHead : 0)));
      const x2 = Math.max(L0.x + L0.w, ...rs.map(r => r.x + r.w + x0)), y2 = Math.max(L0.y + L0.h, ...rs.map(r => r.y + r.h + 12));
      Object.assign(L0, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
    });
    if (P.gutter) {
      const rs = outside.map(m => P.sections[m]).filter(Boolean);
      const x1 = Math.min(P.gutter.x, ...rs.map(r => r.x - 12)), x2 = Math.max(P.gutter.x + P.gutter.w, ...rs.map(r => r.x + r.w + 12));
      P.gutter.x = x1; P.gutter.w = x2 - x1; P.gutter.h = Math.max(P.gutter.h, ...rs.map(r => r.y + r.h + 12)) - P.gutter.y;
    }
  }

  // ---- centered hubs: in the gap above their level, tethered to their home section
  hubs.filter(hb => centered.has(hb.node)).forEach(hb => {
    const lvIdx = P.levelOf[data.home[hb.node]], lv = P.levels[lvIdx];
    if (!lv) return;
    const prev = P.levels[lvIdx - 1];
    const gapTop = prev ? prev.y + prev.h : lv.y - L.hubGap;
    const cy = (gapTop + lv.y) / 2;
    P.nodes[hb.node] = { x: lv.x + lv.w / 2 - N.w / 2, y: cy - N.h / 2, w: N.w, h: N.h };
    P.tethers.push({ node: hb.node, section: data.home[hb.node] });
    P.levelOf[hb.node] = lvIdx;
  });

  // ---- no-overlap rule (0020, Q-010): offsets must not make two top-level sections overlap, nor a section cover a
  // centered hub (hubs are placed between levels, so a dragged section can land on one). Either could hide a node or
  // an edge. Computed after hubs are placed. loupe-check runs this same layout on view.json (V9); the meter counts
  // any pair as unaccounted for live drags. Touching edges do not count; area does.
  P.overlaps = [];
  const hit = (r, q) => r && q && r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h;
  tops.forEach((a, i) => tops.slice(i + 1).forEach(b => { if (hit(P.sections[a], P.sections[b])) P.overlaps.push([a, b]); }));
  hubs.filter(hb => centered.has(hb.node) && P.nodes[hb.node]).forEach(hb => tops.forEach(t => {
    if (hit(P.sections[t], P.nodes[hb.node])) P.overlaps.push([t, hb.node]);
  }));
  if (P.loose) tops.forEach(t => { if (hit(P.sections[t], P.loose)) P.overlaps.push([t, 'the Not-in-a-section block']); });

  // ---- bus rails
  const rectOf = id => P.nodes[id] || (P.proxy[id] && P.sections[P.proxy[id]]);
  const levelOfNode = id => P.levelOf[data.home[id]] ?? P.levelOf[id];
  const colOfNode = id => P.colOf[data.home[id]];
  const gutterUse = {};
  // A rail keeps clear of every file and stand-in it passes, not only of its own level's columns: rows of sections do not
  // line up, and folding one moves the rest. The nearest clear place to where it was wanted, 9 px from any other rail.
  const inWay = [...Object.values(P.nodes), ...Object.values(P.folds), ...Object.values(P.plates), ...Object.values(P.sections).filter(s => s.collapsed)];
  const clearRail = (o, want, lo, hi, skip) => {
    const [p, s, q, t] = o === 'v' ? ['x', 'w', 'y', 'h'] : ['y', 'h', 'x', 'w'], near = inWay.filter(r => r !== skip && r[q] < hi + 6 && r[q] + r[t] > lo - 6);
    const others = Object.values(P.rails).filter(r => r.o === o && !(o === 'v' ? r.y1 > hi || r.y2 < lo : r.x1 > hi || r.x2 < lo)).map(r => (o === 'v' ? r.x : r.y));
    const ok = at => !near.some(r => at > r[p] - 5 && at < r[p] + r[s] + 5) && !others.some(x => Math.abs(x - at) < 9);
    return [want, ...near.flatMap(r => [r[p] - 7, r[p] - 22, r[p] + r[s] + 7, r[p] + r[s] + 22]), ...others.flatMap(x => [x - 9, x + 9])].filter(ok).sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)[0] ?? want;
  };
  (data.byPrimitive.bus || []).map(els).forEach(bus => {
    const es = bus.edges.map(id => data.edgeById[id]).filter(e => e && rectOf(e.src) && rectOf(e.dst));
    if (!es.length) return;
    const mid = r => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    const dst = bus.contract && bus.contract.dst;
    const srcLv = es.map(e => levelOfNode(e.src)), dstLv = dst ? levelOfNode(dst) : null;
    if (P.strips[bus.id]) {
      const xs = es.flatMap(e => [mid(rectOf(e.src)).x, mid(rectOf(e.dst)).x]);
      P.rails[bus.id] = { o: 'h', y: P.strips[bus.id].y, x1: Math.min(...xs), x2: Math.max(...xs), inside: P.strips[bus.id].sec };
    } else if (dst && dstLv > -1 && srcLv.every(l => l > -1 && l < dstLv)) {
      const lv = P.levels[dstLv], prev = P.levels[dstLv - 1];
      const hubR = P.nodes[dst];
      const ry = centered.has(dst) ? hubR.y + hubR.h / 2 : (prev.y + prev.h + lv.y) / 2;
      const xs = es.map(e => mid(rectOf(e.src)).x).concat(mid(rectOf(dst)).x);
      P.rails[bus.id] = { o: 'h', y: clearRail('h', ry, Math.min(...xs), Math.max(...xs), hubR), x1: Math.min(...xs), x2: Math.max(...xs) };
    } else {
      const lvIdx = srcLv[0], lv = P.levels[lvIdx];
      if (!lv) return;
      const dstCols = es.map(e => colOfNode(e.dst)), srcCols = es.map(e => colOfNode(e.src));
      let c = Math.min(...dstCols);
      if (!(c > Math.max(...srcCols))) c = Math.max(...srcCols) + 1;
      c = Math.min(c, lv.cols.length);
      let gx = c < lv.cols.length ? lv.cols[c].x - L.colGap / 2 : lv.cols[lv.cols.length - 1].x + lv.cols[lv.cols.length - 1].w + L.colGap / 2;
      const sr = Math.max(...es.map(e => { const r = rectOf(e.src); return r.x + r.w; })), dl = Math.min(...es.map(e => rectOf(e.dst).x));
      if (dl > sr + 20) gx = (sr + dl) / 2;
      const key = lvIdx + ':' + c, k = gutterUse[key] = (gutterUse[key] || 0) + 1;
      const x = gx + [0, 9, -9, 18, -18][k - 1];
      const ys = es.flatMap(e => [mid(rectOf(e.src)).y, mid(rectOf(e.dst)).y]);
      P.rails[bus.id] = { o: 'v', x: clearRail('v', x, Math.min(...ys), Math.max(...ys)), y1: Math.min(...ys), y2: Math.max(...ys) };
    }
  });

  // ---- lanes across sections: a route through their steps
  lanes.forEach(l => { if (!P.lanes[l.id]) P.lanes[l.id] = { mode: 'route' }; });

  if (iso) P.iso = isolatePorts(data, state, iso, P.sections[iso]);
  if (LZ) {
    // One container for everything outside the lens: a header, a counts line, a line per build class, one per role.
    const roles = Object.keys(LZ.outsideRoles).length + (LZ.outsideClass ? (LZ.outsideClass.buildTime ? 1 : 0) + (LZ.outsideClass.notBuilt ? 1 : 0) : 0);
    P.lens = LZ;
    P.lensOut = { x: right + L.colGap, y: band ? L.bandHead : 0, w: L.portW + 110, h: L.header + 22 + roles * 18 + L.pad };
    right = P.lensOut.x + P.lensOut.w;
  }
  const allR = Object.values(P.nodes).concat(P.iso ? Object.values(P.iso.ports) : [], P.lensOut ? [P.lensOut] : [], P.loose ? [P.loose] : []).concat(Object.values(P.sections), P.levels, P.gutter ? [P.gutter] : []);
  const minX = Math.min(0, ...allR.map(r => r.x)), minY = Math.min(0, ...allR.map(r => r.y));
  const maxX = Math.max(right, ...allR.map(r => r.x + r.w)), maxY = Math.max(levelsBottom, ...allR.map(r => r.y + r.h));
  P.bounds = { x: minX - 8, y: minY - 24, w: maxX - minX + 64, h: maxY - minY + 48 };
  return P;
}

function flowLayout(data, state) {
  const N = L.node, F = L.flow;
  const ids = data.nodeIds.concat(removedNodes(data, state).map(r => r.id));
  const inc = {};
  data.edges.forEach(e => { (inc[e.dst] = inc[e.dst] || []).push(e.src); });
  const rank = {}, visiting = {};
  const r = id => {
    if (rank[id] != null) return rank[id];
    if (visiting[id]) return 0;
    visiting[id] = true;
    rank[id] = Math.max(-1, ...(inc[id] || []).map(r)) + 1;
    return rank[id];
  };
  ids.forEach(r);
  const secOrder = {};
  data.sections.forEach((s, i) => { secOrder[s] = i; });
  const ord = id => secOrder[data.topOf(data.home[id])] ?? 999;
  const cols = {};
  ids.forEach(id => (cols[rank[id]] = cols[rank[id]] || []).push(id));
  const P = { view: 'flow', nodes: {}, proxy: {}, sections: {}, lanes: {}, plates: {}, levels: [], gutter: null, rails: {}, tethers: [], bounds: null };
  let maxY = 0;
  const keys = Object.keys(cols).map(Number).sort((a, b) => a - b);
  keys.forEach(k => {
    cols[k].sort((a, b) => ord(a) - ord(b) || a.localeCompare(b));
    cols[k].forEach((id, i) => {
      const y = i * (N.h + F.rowGap);
      P.nodes[id] = { x: k * (N.w + F.colGap), y, w: N.w, h: N.h };
      maxY = Math.max(maxY, y + N.h);
    });
  });
  P.bounds = { x: -16, y: -16, w: keys.length * (N.w + F.colGap) - F.colGap + 32, h: maxY + 32 };
  return P;
}

// Ports for an isolated section. An edge with one end inside becomes an input (left rail) or output (right rail)
// on a port for the outside file's home section; an open port (state.isoOpen holds its key) lists one port per file.
// Edges with neither end inside are not drawn but are counted by the renderer as "elsewhere".
// Order is deterministic: most edges first, then id.
function isolatePorts(data, state, iso, box) {
  const subtree = new Set(data.descendants(iso));
  // Members, plus any id homed in the subtree: re-run ghosts of removed files are homed but are not members.
  const inside = new Set([...subtree].flatMap(s => data.elements[s].members).concat(Object.keys(data.home).filter(id => subtree.has(data.home[id]))));
  const open = new Set(state.isoOpen || []);
  const groups = { in: {}, out: {} };
  data.edges.forEach(e => {
    const si = inside.has(e.src), di = inside.has(e.dst);
    if (si === di) return;
    const side = di ? 'in' : 'out', file = di ? e.src : e.dst, sec = data.home[file] || '(none)';
    const g = groups[side][sec] = groups[side][sec] || { sec, edges: 0, files: {} };
    g.edges++; g.files[file] = (g.files[file] || 0) + 1;
  });
  const ports = {}, portOf = { in: {}, out: {} };
  const byCount = (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  ['in', 'out'].forEach(side => {
    const x = side === 'in' ? box.x - L.railGap - L.portW : box.x + box.w + L.railGap;
    let y = box.y;
    Object.values(groups[side]).map(g => [g.sec, g.edges, g]).sort(byCount).forEach(([sec, edges, g]) => {
      const key = side + ':s:' + sec, isOpen = open.has(key), files = Object.entries(g.files).sort(byCount);
      ports[key] = { key, side, kind: 'section', sec, x, y, w: L.portW, h: L.node.h, edges, files: files.length, open: isOpen };
      y += L.node.h + L.portGap;
      // An open port folds like a long section: its busiest files get their own ports, the rest stay in one
      // "+N more" port until that is opened too (key side:all:sec).
      const allKey = side + ':all:' + sec, showAll = open.has(allKey);
      const listed = !isOpen ? [] : showAll || files.length <= L.foldAt + L.foldSlack ? files : files.slice(0, L.foldAt);
      const rest = isOpen ? files.slice(listed.length) : files;
      listed.forEach(([f, n]) => {
        const fk = side + ':f:' + f;
        ports[fk] = { key: fk, side, kind: 'file', file: f, parent: key, x: x + (side === 'in' ? 0 : 14), y, w: L.portW - 14, h: L.node.h, edges: n, files: 1 };
        portOf[side][f] = fk; y += L.node.h + 4;
      });
      if (isOpen && rest.length) {
        ports[allKey] = { key: allKey, side, kind: 'rest', sec, parent: key, x: x + (side === 'in' ? 0 : 14), y, w: L.portW - 14, h: L.node.h,
          edges: rest.reduce((a, [, n]) => a + n, 0), files: rest.length };
        rest.forEach(([f]) => { portOf[side][f] = allKey; }); y += L.node.h + 4;
      } else if (!isOpen) rest.forEach(([f]) => { portOf[side][f] = key; });
      if (isOpen) y += L.portGap;
    });
  });
  return { sec: iso, inside, ports, portOf };
}

