// Lines in a gap too full to show them apart are drawn as one counted line (Q-052; Julian, 2026-12-28). Pure geometry in
// world units, like the router whose runs it places.
//
// The rule that makes it safe: every run sits on a lattice of tracks one `pitch` apart, the same lattice for the whole
// map. So two runs side by side are on one track, and then are drawn as one line that says how many it holds, or are at
// least a readable distance apart. `sharedStretches` reads what coincides from the finished lines, not from what the
// placing meant to merge, so lines that meet on a track by accident are counted too: none can lie unseen under another.

export const TRACK = 5; // px on screen between two lines that run side by side
const EPS = 0.01, r2 = n => Math.round(n * 100) / 100;

// Tracks inside a run's clear room, nearest its gap's middle first; the middle itself when the room holds no track.
export function tracksIn(at, slack, pitch) {
  const out = []; for (let i = Math.ceil((at + slack[0]) / pitch - 1e-6); i * pitch <= at + slack[1] + 1e-6; i++) out.push(r2(i * pitch));
  return out.length ? out.sort((a, b) => Math.abs(a - at) - Math.abs(b - at) || a - b) : [at];
}

// Give every run a track. `runs`: { line, cls, o: 'v' | 'h', at, lo, hi, slack: [least, most], set(offset) }; cls
// says how the line looks (kind and provenance). Where more lines run side by side than the gap has tracks, all of them go
// on one track, or on one per look when the gap has room for that; the others each take a free track. `bars` are what
// already stands, { o, pos, lo, hi } (a bus's rail and taps, a collector bar): no run shares its place or crowds it.
export function settleTracks(runs, pitch, bars = []) {
  const placed = { v: new Map(), h: new Map() };
  const put = (s, pos) => { const c = Math.floor(pos / 64), P = placed[s.o]; (P.get(c) || P.set(c, []).get(c)).push({ pos, lo: s.lo, hi: s.hi, cls: s.cls }); s.set(pos - s.at); };
  const beside = (o, x, lo, hi) => { const P = placed[o], out = []; for (let c = Math.floor((x - pitch) / 64); c <= Math.floor((x + pitch) / 64); c++) (P.get(c) || []).forEach(q => { if (q.lo < hi - EPS && q.hi > lo + EPS && Math.abs(q.pos - x) < pitch - EPS) out.push(q); }); return out; };
  bars.forEach(b => { const c = Math.floor(b.pos / 64), P = placed[b.o]; (P.get(c) || P.set(c, []).get(c)).push({ ...b, bar: true }); });
  const order = (a, b) => (a.o < b.o ? -1 : a.o > b.o ? 1 : 0) || a.at - b.at || a.lo - b.lo || a.hi - b.hi || (a.line < b.line ? -1 : 1);
  runs.sort(order);
  const groups = new Map(); runs.forEach(s => { const k = s.o + s.at; (groups.get(k) || groups.set(k, []).get(k)).push(s); });
  const apart = [];
  groups.forEach(g => {
    g.forEach(s => { const all = tracksIn(s.at, s.slack, pitch), open = all.filter(t => !beside(s.o, t, s.lo, s.hi).some(q => q.bar)); s.tracks = open.length ? open : all; });
    const full = overfull(g); g.forEach(s => { if (!full.has(s)) apart.push(s); });
    // Runs that overlap, in chains: each chain is one crowded piece of the gap.
    let chain = [], end = -Infinity; const flush = () => { if (chain.length) together(chain); chain = []; };
    g.filter(s => full.has(s)).forEach(s => { if (s.lo >= end - EPS) flush(); chain.push(s); end = Math.max(chain.length > 1 ? end : -Infinity, s.hi); }); flush();
  });
  function together(chain) {
    const lo = chain[0].lo, hi = Math.max(...chain.map(s => s.hi)), by = {}; chain.forEach(s => { (by[s.cls] = by[s.cls] || []).push(s); });
    const looks = Object.keys(by).sort((a, b) => by[b].length - by[a].length || (a < b ? -1 : 1)), common = chain[0].tracks.filter(t => chain.every(s => s.tracks.includes(t)));
    const free = common.filter(t => !beside(chain[0].o, t, lo, hi).length), room = free.length >= looks.length ? free : common;
    const at = {};
    if (looks.length > 1 && looks.length <= room.length) {
      // Two tracks between counted lines when there is room, since each is drawn wider than a plain line.
      const wide = room.filter(t => Math.round(Math.abs(t - room[0]) / pitch) % 2 === 0), use = wide.length >= looks.length ? wide : room;
      looks.forEach((c, i) => { at[c] = use[i]; });
    } else looks.forEach(c => { at[c] = room[0]; });
    chain.forEach(s => put(s, at[s.cls] != null && s.tracks.includes(at[s.cls]) ? at[s.cls] : s.tracks.find(t => Object.values(at).includes(t)) ?? s.tracks[0]));
  }
  // The rest: a free track; with none (a neighbouring gap reaches into this one), the track of a line that looks the same,
  // then any line's, and never within a track's width of one it does not share.
  apart.sort(order).forEach(s => {
    let best = null, cost = Infinity;
    s.tracks.forEach((t, i) => {
      const near = beside(s.o, t, s.lo, s.hi), on = near.filter(q => !q.bar && Math.abs(q.pos - t) < EPS);
      const c = (near.length - on.length) * 1e6 + (on.length ? (on.every(q => q.cls === s.cls) ? 1e3 : 2e3) : 0) + i; if (c < cost) { cost = c; best = t; }
    });
    put(s, best);
  });
}
// The runs of one gap that somewhere lie beside more lines than the gap has tracks.
function overfull(g) {
  const full = new Set(), cuts = [...new Set(g.flatMap(s => [s.lo, s.hi]))].sort((a, b) => a - b); let live = [], i = 0;
  for (let c = 0; c + 1 < cuts.length; c++) {
    live = live.filter(s => s.hi > cuts[c] + EPS); while (i < g.length && g[i].lo <= cuts[c] + EPS) { if (g[i].hi > cuts[c] + EPS) live.push(g[i]); i++; }
    if (live.length > Math.min(...live.map(s => s.tracks.length))) live.forEach(s => full.add(s));
  }
  return full;
}

// Runs nearer than a track to one they do not share, moved onto its track, or to a track clear of it. `now` on a run says
// where it lies; `fits(line)` whether the line still clears every file. A run that fits nowhere stays where it was.
export function joinStrays(runs, pitch, bars, fits) {
  const by = { v: new Map(), h: new Map() }, cell = x => Math.floor(x / 64), put = s => { s.pos = s.now(); const P = by[s.o], c = cell(s.pos); (P.get(c) || P.set(c, []).get(c)).push(s); };
  runs.forEach(put);
  bars.forEach(b => { const P = by[b.o], c = cell(b.pos); (P.get(c) || P.set(c, []).get(c)).push({ ...b, bar: true }); });
  const near = (s, x) => { const out = []; for (let c = cell(x - pitch); c <= cell(x + pitch); c++) (by[s.o].get(c) || []).forEach(q => { const d = Math.abs(q.pos - x); if (q !== s && (d > EPS || q.bar) && d < pitch - EPS && q.lo < s.hi - EPS && q.hi > s.lo + EPS) out.push(q); }); return out; };
  const onTrack = x => Math.abs(x / pitch - Math.round(x / pitch)) * pitch < 2 * EPS, move = (s, x) => {
    const was = s.pos; s.set(x - s.at); if (!fits(s.line)) { s.set(was - s.at); return false; }
    const L = by[s.o].get(cell(was)); L.splice(L.indexOf(s), 1); put(s); return true;
  };
  // A stray goes to its neighbour's place or to a track of its gap, whichever leaves the fewest lines crowding it.
  const settle = s => {
    if (onTrack(s.pos)) return false;
    const beside = near(s, s.pos); if (!beside.length) return false;
    const was = s.pos, tries = [...new Set([...beside.filter(q => !q.bar).map(q => q.pos), r2(Math.floor(was / pitch) * pitch), r2(Math.ceil(was / pitch) * pitch), ...tracksIn(s.at, s.slack, pitch)])].map(x => [near(s, x).length, Math.abs(x - was), x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [left, , x] of tries) { if (left >= beside.length) break; if (move(s, x)) return true; }
    return false;
  };
  // One that could not move draws its neighbours to it.
  const draw = s => {
    if (!onTrack(s.pos)) return false;
    const stray = near(s, s.pos).filter(q => !q.bar && !onTrack(q.pos)).sort((a, b) => Math.abs(a.pos - s.pos) - Math.abs(b.pos - s.pos) || a.pos - b.pos)[0];
    return !!stray && move(s, stray.pos);
  };
  // Each move can crowd or free another run, so both go round until nothing moves; eight rounds reach every line on HORDE.
  for (let pass = 0, moved = true; moved && pass < 8; pass++) { moved = false; runs.forEach(s => { if (settle(s)) moved = true; }); runs.forEach(s => { if (draw(s)) moved = true; }); }
}

// Where finished lines lie on one another. `lines`: Map id -> { pts } of level and upright runs. Returns the stretches,
// { key, o, pos, lo, hi, lines: [ids], pieces: [{ lo, hi, lines }] }, each the longest unbroken part of one track on which
// at least two lines lie, in pieces between the places where a line joins or leaves; and
// for every line the parts it does not share, as point lists (`own`), plus the turns two or more shared lines make
// together ({ pts, lines, from, to }).
export function sharedStretches(lines, bend, tail) {
  const tracks = new Map(), segs = new Map();
  lines.forEach(({ pts }, id) => {
    const p = pts.filter((q, i) => !i || Math.abs(q.x - pts[i - 1].x) > EPS || Math.abs(q.y - pts[i - 1].y) > EPS), out = [];
    for (let i = 1; i < p.length; i++) {
      const o = Math.abs(p[i].x - p[i - 1].x) < EPS ? 'v' : 'h', a = r2(o === 'v' ? p[i - 1].y : p[i - 1].x), b = r2(o === 'v' ? p[i].y : p[i].x), pos = r2(o === 'v' ? p[i].x : p[i].y);
      const last = out[out.length - 1]; if (last && last.o === o && last.pos === pos && (last.b - last.a) * (b - a) > 0) last.b = b; else out.push({ o, pos, a, b });
    }
    segs.set(id, out);
    out.forEach(s => { const k = s.o + s.pos; (tracks.get(k) || tracks.set(k, []).get(k)).push({ id, lo: Math.min(s.a, s.b), hi: Math.max(s.a, s.b) }); });
  });
  const stretches = [], at = new Map();
  [...tracks.keys()].sort().forEach(k => {
    const L = tracks.get(k); if (L.length < 2) return;
    const cuts = [...new Set(L.flatMap(s => [s.lo, s.hi]))].sort((a, b) => a - b), here = []; let cur = null, i = 0, live = []; L.sort((a, b) => a.lo - b.lo);
    for (let c = 0; c + 1 < cuts.length; c++) {
      live = live.filter(s => s.hi > cuts[c] + EPS); while (i < L.length && L[i].lo <= cuts[c] + EPS) { if (L[i].hi > cuts[c] + EPS) live.push(L[i]); i++; }
      const ids = new Set(live.map(s => s.id)); if (ids.size < 2) { cur = null; continue; }
      if (!cur) here.push(cur = { key: `g:${k}:${cuts[c]}`, o: k[0], pos: +k.slice(1), lo: cuts[c], hi: 0, lines: new Set(), pieces: [] });
      cur.hi = cuts[c + 1]; ids.forEach(id => cur.lines.add(id)); cur.pieces.push({ lo: cuts[c], hi: cuts[c + 1], lines: [...ids].sort() });
    }
    here.forEach(s => { s.lines = [...s.lines].sort(); stretches.push(s); }); at.set(k, here);
  });
  const own = new Map(), turns = new Map(), P = (s, t) => (s.o === 'v' ? { x: s.pos, y: t } : { x: t, y: s.pos });
  segs.forEach((list, id) => {
    const out = []; let open = null; const end = () => { if (open && open.length > 1) out.push(open); open = null; };
    list.forEach((s, i) => {
      const dir = Math.sign(s.b - s.a), last = i === list.length - 1, reach = Math.abs(s.b - s.a);
      // The line's end is always its own: there it lands, with its arrow.
      const stop = last ? s.b - dir * Math.min(tail, reach) : s.b, cover = (at.get(s.o + s.pos) || []).map(q => (dir > 0 ? [Math.max(q.lo, s.a), Math.min(q.hi, stop)] : [Math.min(q.hi, s.a), Math.max(q.lo, stop)])).filter(q => (q[1] - q[0]) * dir > EPS).sort((a, b) => (a[0] - b[0]) * dir);
      s.starts = cover.length > 0 && Math.abs(cover[0][0] - s.a) < EPS; s.ends = cover.length > 0 && Math.abs(cover[cover.length - 1][1] - s.b) < EPS;
      if (i && list[i - 1].ends) {
        const q = list[i - 1], back = q.b - Math.sign(q.b - q.a) * Math.min(bend, Math.abs(q.b - q.a));
        if (s.starts) { // from one shared piece straight into another: the lines that make this turn make it together
          const to = s.a + dir * Math.min(bend, reach), pts = [P(q, back), P(s, s.a), P(s, to)], k = [q.o, q.pos, Math.sign(q.b - q.a), s.pos, dir].join();
          const T = turns.get(k) || turns.set(k, { pts, lines: [], from: q.o + q.pos, to: s.o + s.pos }).get(k); T.lines.push(id); if (Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) > Math.hypot(T.pts[0].x - T.pts[1].x, T.pts[0].y - T.pts[1].y)) T.pts = pts;
        } else open = [P(q, back), P(s, s.a)];
      }
      let x = s.a; if (!open && !s.starts) open = [P(s, s.a)];
      cover.forEach(([p, q]) => {
        if (Math.abs(p - x) > EPS) { if (!open) open = [P(s, x)]; open.push(P(s, p)); end(); }
        else if (open) { open.push(P(s, p + dir * Math.min(bend, Math.abs(q - p)))); end(); }
        x = q;
      });
      if (Math.abs(s.b - x) > EPS) { if (!open) open = [P(s, x)]; open.push(P(s, s.b)); }
    });
    end(); own.set(id, out);
  });
  return { stretches, own, turns: [...turns.values()] };
}
