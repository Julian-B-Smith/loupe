// Lines in a gap too full to show them apart are drawn as one counted line (Q-052; Julian, 2026-12-28). Pure geometry in
// world units, like the router whose runs it places.
//
// The rule that makes it safe: runs sit on a lattice of tracks one `pitch` apart, the same for the whole map, and one that
// cannot (a file is in the way) joins the line it would crowd (`joinNear`). So two lines side by side are on one track,
// and then are drawn as one that says how many it holds, or are a readable distance apart. `sharedStretches` reads what
// coincides off the finished lines, not off what the placing meant to merge, so chance meetings are counted too.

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

// Finished lines, made to keep the rule: where one would run nearer than a track to another, it goes over to that line's
// place for just that stretch, by a small jog, and back after it. The place is clear of files there, since the other
// line runs along it. Each line joins what is laid down already; only bits under `least`, and a line's two ends, may break the
// rule. Last, places a hair apart (under 0.15 px) become one, so no two shared lines are drawn on the same pixels.
// `lines`: Map id -> { pts } of level and upright runs, changed in place. `least`: the shortest stretch worth a jog (two
// places under `same` apart look like one line, so those join at any length); `head`, `tail`: a line's first and last bit
// stay at its files' heights.
export function joinNear(lines, pitch, { least, same, head, tail }) {
  const laid = { v: new Map(), h: new Map() }, cell = x => Math.floor(x / 64), all = [];
  const lay = (o, pos, lo, hi) => { if (hi - lo > EPS) { const P = laid[o], c = cell(pos); (P.get(c) || P.set(c, []).get(c)).push({ pos, lo, hi }); } };
  lines.forEach((line, id) => {
    const p = line.pts.filter((q, i) => !i || Math.abs(q.x - line.pts[i - 1].x) > EPS || Math.abs(q.y - line.pts[i - 1].y) > EPS), segs = [];
    for (let i = 1; i < p.length; i++) { const o = Math.abs(p[i].x - p[i - 1].x) < EPS ? 'v' : 'h', last = segs[segs.length - 1], [pos, a, b] = o === 'v' ? [p[i].x, p[i - 1].y, p[i].y] : [p[i].y, p[i - 1].x, p[i].x]; if (last && last.o === o && Math.abs(last.pos - pos) < EPS) last.b = b; else segs.push({ id, o, pos: r2(pos), a, b }); }
    line.segs = segs; segs.forEach((s, i) => { s.len = Math.abs(s.b - s.a); s.first = !i; s.last = i === segs.length - 1; s.off = Math.abs(s.pos / pitch - Math.round(s.pos / pitch)) * pitch > 2 * EPS; all.push(s); });
  });
  // Lines on the tracks first, then the longest: the strays do the moving.
  all.sort((a, b) => a.off - b.off || b.len - a.len || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || a.pos - b.pos || a.a - b.a);
  all.forEach(s => {
    const lo = Math.min(s.a, s.b), hi = Math.max(s.a, s.b), up = s.b > s.a, near = [];
    for (let c = cell(s.pos - pitch); c <= cell(s.pos + pitch); c++) (laid[s.o].get(c) || []).forEach(q => { const d = Math.abs(q.pos - s.pos); if (d > 0 && d < pitch - EPS && q.lo < hi - EPS && q.hi > lo + EPS) near.push(q); });
    s.way = [{ pos: s.pos, lo, hi }];
    if (near.length) {
      const from = lo + (up ? (s.first ? head : 0) : (s.last ? tail : 0)), to = hi - (up ? (s.last ? tail : 0) : (s.first ? head : 0));
      const cuts = [...new Set([lo, hi, from, to, ...near.flatMap(q => [q.lo, q.hi])])].filter(x => x >= lo && x <= hi).sort((a, b) => a - b), way = [];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const [p, q] = [cuts[i], cuts[i + 1]], m = (p + q) / 2, last = way[way.length - 1]; if (q - p < EPS) continue;
        const here = m > from && m < to ? near.filter(n => n.lo < m && n.hi > m).map(n => n.pos) : [];
        const pos = !here.length ? s.pos : last && here.includes(last.pos) ? last.pos : here.reduce((x, y) => (Math.abs(y - s.pos) < Math.abs(x - s.pos) || (Math.abs(y - s.pos) === Math.abs(x - s.pos) && y < x) ? y : x));
        if (last && last.pos === pos) last.hi = q; else way.push({ pos, lo: p, hi: q });
      }
      // Too short for a jog: it stays where it was.
      way.forEach(w => { if (w.hi - w.lo < least && Math.abs(w.pos - s.pos) > same) w.pos = s.pos; });
      s.way = way.reduce((o, w) => { const l = o[o.length - 1]; if (l && l.pos === w.pos) l.hi = w.hi; else o.push(w); return o; }, []);
    }
    s.way.forEach(w => lay(s.o, w.pos, w.lo, w.hi)); if (!up) s.way.reverse();
  });
  const one = { v: new Map(), h: new Map() }, onTrack = x => Math.abs(x / pitch - Math.round(x / pitch)) * pitch < 2 * EPS;
  for (const o of ['v', 'h']) { // the runs' own places, and those of the jogs in runs of the other direction
    const xs = [...new Set(all.flatMap(s => (s.o === o ? s.way.map(w => w.pos) : s.way.length > 1 ? s.way.flatMap(w => [w.lo, w.hi]) : [])))].sort((p, q) => p - q);
    for (let i = 0, j; i < xs.length; i = j) { j = i + 1; while (j < xs.length && xs[j] - xs[i] < pitch * 0.03) j++; const L = xs.slice(i, j), to = L.find(onTrack) ?? L[0]; L.forEach(x => one[o].set(x, to)); }
  }
  all.forEach(s => s.way.forEach(w => { w.pos = one[s.o].get(w.pos); if (s.way.length > 1) { const t = one[s.o === 'v' ? 'h' : 'v']; w.lo = t.get(w.lo); w.hi = t.get(w.hi); } }));
  lines.forEach(line => {
    const P = (o, pos, t) => (o === 'v' ? { x: pos, y: t } : { x: t, y: pos }), S = line.segs, pts = [];
    S.forEach((s, i) => {
      const up = s.b > s.a, prev = S[i - 1];
      pts.push(P(s.o, s.way[0].pos, prev ? prev.way[prev.way.length - 1].pos : s.a));
      s.way.slice(1).forEach((w, j) => { const t = up ? w.lo : w.hi; pts.push(P(s.o, s.way[j].pos, t), P(s.o, w.pos, t)); });
    });
    const e = S[S.length - 1]; if (e) { pts.push(P(e.o, e.way[e.way.length - 1].pos, e.b)); line.pts = pts; } delete line.segs;
  });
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
