#!/usr/bin/env node
// Q-052 (Julian, 2026-12-28): where a gap is too full to show its lines apart they are drawn as one counted line, and part
// again after it. Read off the drawn SVG, on every snapshot at four zooms and with sections isolated, folded and opened.
// What a shared line holds is held to each line's whole route (map.routes), never to the record of what was merged.
// Planted faults show each check can fail. Run: node tools/merged.test.mjs [snapshot]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { pathSegs } from './path-segs.mjs';
const svg = { setAttribute() {}, getAttribute: () => 'l1', style: {}, innerHTML: '' };
globalThis.document = { createElement: () => ({ getContext: () => ({ font: '', measureText: () => ({ width: 27 * 7.2 }) }) }), createElementNS: () => svg, fonts: null };
const pane = { querySelector: () => svg, appendChild() {}, clientWidth: 1440, clientHeight: 900 };
const { indexSnapshot } = await import('../design/prototype/snapshot.js');
const { render, slotOf, leastTrusted } = await import('../design/prototype/render.js');
const { heldEdges } = await import('../design/prototype/inspect.js');
const { conserve } = await import('../design/prototype/standins.js');
const { TRACK } = await import('../design/prototype/merge.js');

const LONG = 30; // px: a shorter bit beside another line is a turn or a landing, not a line to follow
let failed = 0;
const check = (name, ok, why = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !why ? '' : ' — ' + why}`); if (!ok) failed++; };
const SN = 'design/prototype/snapshots/', un = (x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const all = [...readdirSync(SN).filter((d) => d !== 'stress'), ...readdirSync(SN + 'stress').map((d) => 'stress/' + d)].filter((d) => existsSync(SN + d + '/graph.json'));
const dirs = process.argv[2] ? all.filter((d) => d === process.argv[2]) : all;
const load = (d) => { const rd = (f) => (existsSync(SN + d + '/' + f) ? JSON.parse(readFileSync(SN + d + '/' + f, 'utf8')) : null); return indexSnapshot({ graph: rd('graph.json'), view: rd('view.json'), overlay: rd('overlay.json'), stages: null, diff: null, hashes: {} }); };
// Level and upright runs: { o, p, lo, hi }.
const runs = (d) => pathSegs(d).flatMap(([x0, y0, x1, y1]) => (Math.abs(x0 - x1) < 0.15 ? [{ o: 'v', p: x0, lo: Math.min(y0, y1), hi: Math.max(y0, y1) }] : Math.abs(y0 - y1) < 0.15 ? [{ o: 'h', p: y0, lo: Math.min(x0, x1), hi: Math.max(x0, x1) }] : []));

// The frame as drawn: each line's own parts, the shared lines, the turns, the counts.
function read(html) {
  const own = new Map(), shared = new Map(), turns = [], counts = [];
  for (const m of html.matchAll(/<path data-(edge|bundle)="([^"]*)"[^>]*? d="([^"]*)"/g)) own.set((m[1] === 'bundle' ? 'b:' : '') + un(m[2]), m[3]);
  for (const m of html.matchAll(/<path data-holds="(g:[^"]*)" data-merged="(.)" d="([^"]*)" style="([^"]*)"/g)) { const g = shared.get(m[1]) || shared.set(m[1], { key: m[1], parts: new Map() }).get(m[1]), p = g.parts.get(m[3]) || g.parts.set(m[3], []).get(m[3]); p.push(m[4]); }
  for (const m of html.matchAll(/<path data-merged-turn="(\d+)" d="([^"]*)"/g)) turns.push(m[2]);
  for (const m of html.matchAll(/<g data-holds="(g:[^"]*)@(-?[\d.]+)" data-count="(\d+)" data-merged-count="1"[^>]*><g [^>]*>(?:<title>([^<]*)<\/title>)?<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*\/><text [^>]*>×(\d+)</g)) counts.push({ key: m[1], place: +m[2], n: +m[3], title: un(m[4] || ''), box: { x: +m[5], y: +m[6], w: +m[7], h: +m[8] }, text: +m[9] });
  const cores = new Map(); for (const m of html.matchAll(/<path data-core="1" d="([^"]*)" style="([^"]*)"/g)) cores.set(m[1], m[2]);
  return { own, shared, turns, counts, cores };
}
const spot = (map, key, place) => { const [, o, pos] = /^g:([vh])(-?[\d.]+):/.exec(key), z = map.zoom; return { o, p: +pos * z.k + (o === 'v' ? z.x : z.y), t: place * z.k + (o === 'v' ? z.y : z.x) }; };

export function faults(data, map, html, seen = {}) {
  const bad = [], F = read(html), z = map.zoom, R = map.routes || {}, S = (r) => ({ x: r.x * z.k + z.x, y: r.y * z.k + z.y, w: r.w * z.k, h: r.h * z.k }), add = (k, n = 1) => { seen[k] = (seen[k] || 0) + n; };
  const lineOf = (e) => { const m = map.edges[e.id]; return m && m.via === 'folded' ? 'b:' + m.bundle : e.id; }, edgesOf = new Map(); data.edges.forEach((e) => { const l = lineOf(e); if (R[l]) (edgesOf.get(l) || edgesOf.set(l, []).get(l)).push(e); });
  const way = new Map(Object.entries(R).map(([id, d]) => [id, runs(d)]));
  // 1. A count says how many edges run at its place, and lists them: by each line's route, both ways.
  const byTrack = new Map(); way.forEach((L, id) => L.forEach((s) => { const k = s.o + Math.round(s.p); (byTrack.get(k) || byTrack.set(k, []).get(k)).push({ id, ...s }); }));
  const passing = ({ o, p, t }, slack, off = 0.2) => new Set([-1, 0, 1].flatMap((d) => byTrack.get(o + (Math.round(p) + d)) || []).filter((s) => Math.abs(s.p - p) < off && s.lo - slack <= t && s.hi + slack >= t).map((s) => s.id));
  F.counts.forEach((c) => {
    add('counts'); const held = heldEdges(data, map, `${c.key}@${c.place}`), q = spot(map, c.key, c.place), sure = passing(q, -0.5, 0.06), may = passing(q, 14), lines = new Set(held.map(lineOf));
    if (c.n !== c.text || c.n !== held.length || !c.title.startsWith(`${c.n} edges`)) bad.push(`a count says ${c.text}, its line holds ${held.length}`);
    if ([...lines].some((l) => !may.has(l))) bad.push(`a count lists an edge that does not run there (${c.key})`);
    if ([...sure].some((l) => !lines.has(l))) bad.push(`a count leaves out an edge that runs there (${c.key}@${c.place} ×${c.n} ${JSON.stringify(q)} ${[...sure].filter((l) => !lines.has(l)).map((l) => l + ' ' + JSON.stringify(way.get(l).filter((r) => Math.abs(r.p - q.p) < 0.3)))})`);
  });
  // 2. Every line is drawn all the way: by its own parts, or by a shared line that lists it. Looked at every 12 px.
  const turnRuns = F.turns.flatMap(pathSegs), near = ([x0, y0, x1, y1], x, y, r) => { const dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l)) : 0; return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= r; };
  const cell = (x, y) => Math.floor(x / 40) + ',' + Math.floor(y / 40), turnAt = new Map(); turnRuns.forEach((s) => { for (let i = Math.floor((Math.min(s[0], s[2]) - 4) / 40); i <= Math.floor((Math.max(s[0], s[2]) + 4) / 40); i++) for (let j = Math.floor((Math.min(s[1], s[3]) - 4) / 40); j <= Math.floor((Math.max(s[1], s[3]) + 4) / 40); j++) { const k = i + ',' + j; (turnAt.get(k) || turnAt.set(k, []).get(k)).push(s); } });
  const drawnAt = new Map(); F.shared.forEach((g) => g.parts.forEach((_, d) => runs(d).forEach((s) => (drawnAt.get(g.key) || drawnAt.set(g.key, []).get(g.key)).push(s))));
  way.forEach((L, id) => {
    const es = edgesOf.get(id); if (!es) return; add('lines'); const own = F.own.has(id) ? pathSegs(F.own.get(id)) : [], mine = (map.edges[es[0].id].shared || []).flatMap(([k, lo, hi]) => { const a = spot(map, k, lo), b = spot(map, k, hi); return (drawnAt.get(k) || []).filter((s) => s.hi > a.t && s.lo < b.t).map((s) => { const p = Math.max(s.lo, a.t), q = Math.min(s.hi, b.t); return a.o === 'v' ? [a.p, p, a.p, q] : [p, a.p, q, a.p]; }); });
    if (es.some((e) => JSON.stringify(map.edges[e.id].shared) !== JSON.stringify(map.edges[es[0].id].shared))) bad.push(`edges of one line share different lines (${id})`);
    let gone = 0; L.forEach((s) => { for (let t = s.lo + 6; t < s.hi - 6; t += 12) { const [x, y] = s.o === 'v' ? [s.p, t] : [t, s.p]; add('places'); if (!own.some((q) => near(q, x, y, 3)) && !mine.some((q) => near(q, x, y, 3)) && !(turnAt.get(cell(x, y)) || []).some((q) => near(q, x, y, 5))) gone++; } });
    if (gone) bad.push(`a line is missing for ${gone * 12} px (${id})`);
  });
  // 3. No two separate lines run closer than a track side by side, nor on one another unsaid. Left out, and said in ROADMAP:
  // bus rails, taps and collector bars; lines that met no file and so were never routed; and the bits under LONG.
  const L = []; F.own.forEach((d, id) => { if (R[id]) runs(d).forEach((s) => L.push({ ...s, id })); }); drawnAt.forEach((a, key) => { const j = a.slice().sort((p, q) => p.lo - q.lo).reduce((o, s) => { const l = o[o.length - 1]; if (l && s.lo <= l.hi + 0.3) l.hi = Math.max(l.hi, s.hi); else o.push({ ...s, id: key }); return o; }, []); L.push(...j); });
  const on = new Map(); drawnAt.forEach((a, key) => a.forEach((s) => { if (s.o !== key[2]) return; const k = s.o + s.p.toFixed(1); (on.get(k) || on.set(k, []).get(k)).push({ ...s, key }); }));
  on.forEach((A) => { A.sort((a, b) => a.lo - b.lo); A.forEach((a, i) => { for (let j = i + 1; j < A.length && A[j].lo < a.hi - 1; j++) if (A[j].key !== a.key) bad.push(`two shared lines on the same pixels (${a.key}, ${A[j].key})`); }); });
  const long = LONG, by = new Map(); L.filter((s) => s.hi - s.lo > long).forEach((s) => { add('runs'); const k = s.o + Math.floor(s.p / 8); (by.get(k) || by.set(k, []).get(k)).push(s); });
  let close = 0, eg = ''; by.forEach((A, k) => { const B = [...A, ...(by.get(k[0] + (+k.slice(1) + 1)) || [])]; A.forEach((a, i) => B.slice(i + 1).forEach((b) => { if (a.id !== b.id && Math.abs(a.p - b.p) < TRACK - 0.3 && Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > long) { close++; eg += `; `; eg += `${a.id} and ${b.id}, ${Math.abs(a.p - b.p).toFixed(1)} px apart for ${Math.round(Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo))} px`; } })); });
  add('close', close); if (close) bad.push(`${close} pairs of separate lines too close (${eg})`);
  // 4. A shared line shows what it holds: a stripe for each kind, the least trusted provenance's dash, and both in words.
  F.shared.forEach((g) => { add('shared'); g.parts.forEach((styles, d) => {
    const s = runs(d)[0]; if (!s || s.hi - s.lo < 1) return; const q = spot(map, g.key, 0), mid = ((s.lo + s.hi) / 2 - (q.o === 'v' ? z.y : z.x)) / z.k, es = heldEdges(data, map, `${g.key}@${mid}`), kinds = new Set(es.map(slotOf)), prov = leastTrusted(new Set(es.map((e) => e.provenance)));
    if (kinds.size > 1) add('mixed'); const seenKinds = new Set(styles.map((x) => /stroke:([^;]*)/.exec(x)[1]));
    if (seenKinds.size !== kinds.size) bad.push(`a shared line of ${kinds.size} kinds shows ${seenKinds.size} (${g.key})`);
    const core = F.cores.get(d) || '', want = html.dash(prov); if (!core.includes(`stroke-dasharray:${want};`)) bad.push(`a shared line holding ${prov} edges is not drawn as ${prov} (${g.key})`);
  }); });
  // 5. Shared lines and counts keep off files; counts off one another and off every other pill.
  const files = [...Object.entries(map.layout.nodes), ...Object.entries(map.layout.folds)].map(([id, r]) => ({ id, ...S(r) })), hit = (a, b, e = 0.5) => a.x + e < b.x + b.w && b.x + e < a.x + a.w && a.y + e < b.y + b.h && b.y + e < a.y + a.h;
  // Files as drawn, to 0.1 px like the lines: a line that ends on a file's edge is not in it (Q-053: 1067.9 against 1067.85).
  const r1 = (n) => Math.round(n * 10) / 10, drawnFiles = files.map((r) => ({ id: r.id, x: r1(r.x), y: r1(r.y), w: r1(r.x + r.w) - r1(r.x), h: r1(r.y + r.h) - r1(r.y) }));
  drawnAt.forEach((a, key) => a.forEach((s) => { const b = s.o === 'v' ? { x: s.p - 0.1, y: s.lo, w: 0.2, h: s.hi - s.lo } : { x: s.lo, y: s.p - 0.1, w: s.hi - s.lo, h: 0.2 }, f = drawnFiles.find((r) => hit(b, r, 0.05)); if (f) bad.push(`a shared line runs through ${f.id}`); }));
  const pills = [...html.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)" rx="8.5"/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
  F.counts.forEach((c) => { const f = files.find((r) => hit(c.box, r)); if (f) bad.push(`a count lies on ${f.id}`); if (pills.filter((q) => hit(c.box, q)).length > 1) bad.push(`a count lies on another (${c.key}) ${JSON.stringify([c.box, ...pills.filter((q) => hit(c.box, q))])}`); });
  // How many of the shared lines one can see say their count (measured, with a floor below).
  const sees = new Map(); drawnAt.forEach((a, key) => a.forEach((s) => { const [w, h] = s.o === 'v' ? [900, 1440] : [1440, 900]; if (s.p > 0 && s.p < h) sees.set(key, (sees.get(key) || 0) + Math.max(0, Math.min(w, s.hi) - Math.max(0, s.lo))); }));
  const inView = [...sees].filter(([, l]) => l >= 60).map(([k]) => k), said = new Set(F.counts.map((c) => c.key)); const at = data.sections.length ? '' : ' (no sections)'; add('inView' + at, inView.length); add('said' + at, inView.filter((k) => said.has(k)).length);
  return bad;
}
const draw = (data, st) => { const map = render(pane, data, { view: 'design', stage: 2, settings: {}, ...st }), html = new String(svg.innerHTML); html.dash = dashOf; return { map, html }; };
const { provDash } = await import('../design/prototype/render.js'), dashOf = (p) => provDash(p);

const seen = {}, bad = []; let frames = 0, unsettled = 0;
for (const d of dirs) {
  const data = load(d), top = data.sections.filter((s) => !data.parentOf[s]), big = data.edges.length > 1500;
  const states = [0.33, 0.45, 0.6, 1].map((k) => ({ zoom: { k, x: 0, y: 0 } }));
  if (!big) states.push({ zoom: { k: 0.8, x: -200, y: -100 } }); if (top.length) states.push({ zoom: { k: 0.8, x: 0, y: 0 }, isolate: top[0] }, { zoom: { k: 0.7, x: 0, y: 0 }, collapsed: top.filter((_, i) => i % 2) });
  // The wheel stops anywhere: zooms between the round ones, the critic's failing ones among them (2026-12-28).
  if (d === 'horde-demo' || d === 'horde-structure') for (const k of process.env.SWEEP ? Array.from({ length: +process.env.SWEEP }, (_, i) => 0.33 * 1.021 ** i) : [0.3942, 0.4398, 0.4569, 0.4945, 0.5001, 0.6159, 0.6666, 0.6936, 0.7119, 1.1379, 1.3583]) states.push({ zoom: { k, x: 0, y: 0 } });
  for (const st of states) {
    const { map, html } = draw(data, st), name = `${d} ${JSON.stringify(st).slice(0, 70)}`; frames++;
    faults(data, map, html, seen).forEach((b) => bad.push(`${name}: ${b}`));
    if (conserve(data, { view: 'design', stage: 2, settings: {}, ...st }, map).status !== 'balanced') bad.push(`${name}: the meter does not balance`);
    // Dragged, the same lines are shared: the plan made at this zoom is kept. (A first draw elsewhere can differ: ROADMAP (g).)
    if (st.zoom.k === 0.45 || st.zoom.k === 1 && !big) { const a = [...read(html).shared.keys()].sort().join(), p = draw(data, { ...st, zoom: { ...st.zoom, x: 37, y: -210 } }), b = [...read(p.html).shared.keys()].sort().join(); if (a !== b) unsettled++; }
  }
}
if (process.env.PROBE) bad.slice(0, +process.env.PROBE).forEach((b) => console.log('fault ' + b));
check(`every shared line is counted, drawn, apart from its neighbours and off the files (${frames} frames, ${JSON.stringify(seen)})`, !bad.length && (process.argv[2] ? dirs.length === 1 : seen.lines > 5000), `${bad.length} faults: ${bad.slice(0, 5).join('; ')}`);
check('dragging the map does not change which lines are shared', !unsettled, `${unsettled} frames`);
if (seen.inView > 20) check(`most shared lines in view say their count (${seen.said} of ${seen.inView}); the rest say it on a click`, seen.said / seen.inView > (process.argv[2] ? 0.6 : 0.7)); // one map alone can be the most crowded
// A crawl nobody has grouped is one grid of files with no room between them; measured, and held to what it is.
const ns = ' (no sections)'; if (seen['inView' + ns] > 20) check(`with no sections, fewer do (${seen['said' + ns]} of ${seen['inView' + ns]})`, seen['said' + ns] / seen['inView' + ns] > 0.2);

// Planted faults, on the first big map asked for.
const pd = dirs.includes('horde-structure') ? 'horde-structure' : dirs.includes('horde-demo') ? 'horde-demo' : null;
if (pd) {
  const data = load(pd), { map, html } = draw(data, { zoom: { k: 0.45, x: 0, y: 0 } }), base = faults(data, map, html).length, F = read(html), wrap = (h) => { const s = new String(h); s.dash = dashOf; return s; };
  const plant = (name, h, m = map) => { const n = faults(data, m, wrap(h)), extra = n.length - base; check(`planted: ${name}`, extra > 0, 'not caught'); };
  const c = F.counts[0], reach = (d) => runs(d).reduce((t, q) => t + q.hi - q.lo, 0), gd = [...F.shared.values()].flatMap((q) => [...q.parts.keys()]).sort((a, b) => reach(b) - reach(a))[0], raw = String(html), eid = data.edges.find((e) => (map.edges[e.id].shared || []).length && F.own.get(e.id) && reach(F.own.get(e.id)) > 60).id;
  plant('a count one too many', raw.replace(`data-count="${c.n}" data-merged-count`, `data-count="${c.n + 1}" data-merged-count`));
  const cut = JSON.parse(JSON.stringify(map)); const lost = heldEdges(data, map, `${c.key}@${c.place}`)[0]; cut.edges[lost.id].shared = cut.edges[lost.id].shared.filter(([k]) => k !== c.key); plant('an edge dropped from the shared line it runs on', raw, cut);
  const more = JSON.parse(JSON.stringify(map)), out = data.edges.find((e) => map.routes[e.id] && !(map.edges[e.id].shared || []).some(([k]) => k === c.key)); more.edges[out.id].shared = [...(more.edges[out.id].shared || []), [c.key, -1e6, 1e6]]; plant('an edge listed on a line it does not run on', raw, more);
  plant('a shared line not drawn', raw.split(`d="${gd}"`).join('d="M0 0"'));
  plant("a line's own part not drawn", raw.replace(new RegExp(`(<path data-edge="${eid}"[^>]*? d=")[^"]*`), '$1M0 0'));
  const s = [...F.own].flatMap(([id, d]) => (map.routes[id] ? runs(d).map((r) => ({ id, ...r })) : [])).sort((a, b) => b.hi - b.lo - (a.hi - a.lo))[0], twin = [...F.own.keys()].find((id) => map.routes[id] && id !== s.id && !id.startsWith('b:'));
  plant('two separate lines 2 px apart', raw.replace(new RegExp(`(<path data-edge="${twin}"[^>]*? d="[^"]*)`), `$1${s.o === 'v' ? `M${s.p + 2} ${s.lo}L${s.p + 2} ${s.hi}` : `M${s.lo} ${s.p + 2}L${s.hi} ${s.p + 2}`}`));
  const mixed = [...F.shared.values()].flatMap((q) => [...q.parts].map(([d, st]) => ({ key: q.key, d, st }))).find((q) => new Set(q.st).size > 1); if (mixed) plant('a mixed shared line drawn in one kind only', raw.replace(`d="${mixed.d}" style="${mixed.st[0]}"`, `d="${mixed.d}" style="${mixed.st[1]}"`)); else check('planted: a mixed shared line exists to plant on', false);
  const f = Object.values(map.layout.nodes)[0], z = map.zoom; plant('a count on a file', raw.replace(`x="${c.box.x}" y="${c.box.y}" width="${c.box.w}"`, `x="${f.x * z.k + z.x}" y="${f.y * z.k + z.y}" width="${c.box.w}"`));
  const fx = f.x * z.k + z.x, fy = (f.y + f.h / 2) * z.k + z.y, into = (by) => faults(data, map, wrap(raw.split(`d="${gd}"`).join(`d="M${fx - 40} ${fy}L${fx + by} ${fy}"`))).filter((x) => x.includes('runs through')).length;
  check('planted: a shared line 1 px into a file', into(1) > 0 && into(0) === 0, 'not caught, or one that only touches the file is');
  // A selected line shows its own whole way through.
  const sel = draw(data, { zoom: { k: 0.45, x: 0, y: 0 }, selection: { type: 'edge', id: eid } }), d = read(sel.html).own.get(eid);
  check('a selected edge is drawn whole, through every shared line it runs on', d === sel.map.routes[eid] && d !== F.own.get(eid));
  const fold = data.edges.find((e) => map.edges[e.id].via === 'folded' && (map.edges[e.id].shared || []).length > 1), fb = 'b:' + map.edges[fold.id].bundle;
  for (const [what, selection] of [['selected', { type: 'edge', id: fold.id }], ['shown by its file', { type: 'node', id: fold.src }]]) { const q = draw(data, { zoom: { k: 0.45, x: 0, y: 0 }, selection }); check(`a folded edge ${what} shows its whole way too`, read(q.html).own.get(fb) === q.map.routes[fb] && F.own.get(fb) !== q.map.routes[fb]); }
  check('a turn several lines make together lets a click through to the shared line under it', F.turns.length > 0 && ![...raw.matchAll(/<path data-merged-turn[^>]*>/g)].some((m) => !m[0].includes('pointer-events:none')) );
}
console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
