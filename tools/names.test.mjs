#!/usr/bin/env node
// Q-051 (Julian, 2026-12-26): every section, input and output box on screen shows its whole name, in the box or beside the
// map on a pointer line; no file box is blank; nothing covers a name. Read off the drawn SVG, on every snapshot, whole and
// with each section isolated, at five zooms, in the viewer's pane. Planted faults show each check can fail.
// Run: node tools/names.test.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const svg = { setAttribute() {}, getAttribute: () => 'l1', style: {}, innerHTML: '' };
globalThis.document = { createElement: () => ({ getContext: () => ({ font: '', measureText: () => ({ width: 27 * 7.2 }) }) }), createElementNS: () => svg, fonts: null };
const paneOf = (w, h) => ({ querySelector: () => svg, appendChild() {}, clientWidth: w, clientHeight: h });
const { indexSnapshot, dialogueStages } = await import('../design/prototype/snapshot.js');
const { render } = await import('../design/prototype/render.js');
const { conserve } = await import('../design/prototype/standins.js');
const { pathSegs } = await import('./path-segs.mjs');
const { crosses, through, placeOutside, columns, OUT } = await import('../design/prototype/labels.js');

let failed = 0;
const check = (name, ok, why = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !why ? '' : ' — ' + why}`); if (!ok) failed++; };
const j = (p) => JSON.parse(readFileSync(p, 'utf8')), SN = 'design/prototype/snapshots/';
const dirs = [...readdirSync(SN).filter((d) => d !== 'stress').map((d) => SN + d), ...readdirSync(SN + 'stress').map((d) => SN + 'stress/' + d)].filter((d) => existsSync(d + '/view.json'));
const un = (x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const meet = (a, b) => a.x + 0.5 < b.x + b.w && b.x + 0.5 < a.x + a.w && a.y + 0.5 < b.y + b.h && b.y + 0.5 < a.y + a.h;
const num = (s, k) => +(new RegExp(`(?:^| )${k}="([\\d.-]+)"`).exec(s) || [0, NaN])[1];
const PAD = 96, ZOOMS = [{ auto: true }, { k: 0.2 }, { k: 0.33 }, { k: 0.45 }, { k: 0.6 }, { k: 1 }];
// The viewer's pane, a small laptop's, and the two halves the review found ruined: Both on a laptop, and a phone.
const PANES = [[1440, 900, 0], [1120, 800, 0], [664, 598, 40], [375, 700, 0], [375, 430, 40]];

// Every fault in one drawn frame. `seen` counts what was looked at: a check that finds nothing to compare passes (L0005).
export function faults(data, map, html, seen = {}, [W, H, top] = [1440, 900, 0]) {
  const bad = [], z = map.zoom, D = map.layout, S = (r) => ({ x: r.x * z.k + z.x, y: r.y * z.k + z.y, w: r.w * z.k, h: r.h * z.k });
  const g = map.inset || map.lod !== 'overview' ? map.gutter : { left: 0, right: 0 };
  const at = html.indexOf('data-layer="names"'), cols = html.slice(at), inner = html.slice(html.indexOf('data-layer="nodes"'), at);
  const pane = { x: g.left + 2, y: top + 2, x2: W - g.right - 2, y2: H - PAD - 2 };
  const shown = (r) => { const w = Math.min(r.x + r.w, pane.x2) - Math.max(r.x, pane.x), h = Math.min(r.y + r.h, pane.y2) - Math.max(r.y, pane.y); return w >= Math.min(8, r.w) && h >= Math.min(8, r.h) && w > 0 && h > 0; };
  // Whole names by box: a <g> naming it, its text lines joined. A name inside the map counts only when it is on the pane.
  const names = {}, boxes = [];
  const read = (part, out) => { for (const m of part.matchAll(/<g ((?:data-el|data-port|data-node)="([^"]*)"[^>]*)>([^]*?)(?=<g data-|<g [^>]*data-out|$)/g)) {
    const id = un(m[2]), lines = [...m[3].matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].filter((t) => /type-(group-label|node-label)/.test(t[1]));
    if (!lines.length) continue;
    const text = lines.map((t) => un(t[2])).join(' '), turned = /rotate\(90/.test(lines[0][1]), w = Math.max(...lines.map((t) => un(t[2]).length)) * 6.6, x = num(lines[0][1], 'x'), y = num(lines[0][1], 'y');
    const b = turned ? { x: x - 2, y, w: 11, h: un(lines[0][2]).length * 6.6 } : { x: /text-anchor="end"/.test(lines[0][1]) ? x - w : /text-anchor="middle"/.test(lines[0][1]) ? x - w / 2 : x, y: y - 8, w, h: 10 + (lines.length - 1) * 13 };
    if (!out && (b.x < pane.x - 1 || b.y < pane.y - 2 || b.x + b.w > pane.x2 + 1 || b.y + b.h > pane.y2 + 1)) continue;
    (names[id] = names[id] || []).push(text); if (D.sections[id] || out) boxes.push({ id, text, out, ...b });
  } };
  read(inner, false); read(cols, true);
  const over = new Set(((map.outside || {}).over || []).map((o) => o.id));
  const want = Object.entries(D.sections).map(([id, r]) => [id, id, (data.elements[id] || {}).label, r]);
  if (D.iso) Object.values(D.iso.ports).forEach((P) => want.push([P.key, P.kind === 'file' ? P.file : P.key, P.kind === 'section' ? (data.elements[P.sec] || {}).label || P.sec : P.kind === 'rest' ? `+${P.files} more files` : data.nodes[P.file].label, P]));
  for (const [key, id, label, r] of want) {
    if (!label || !shown(S(r))) continue; seen.boxes = (seen.boxes || 0) + 1;
    if (over.has(key)) { seen.over = (seen.over || 0) + 1; continue; }
    if (!(names[id] || []).includes(label)) bad.push(`"${label}" reads ${JSON.stringify(names[id] || 'nothing')}`);
  }
  if (over.size && !/data-names-over/.test(cols)) bad.push(`${over.size} names left out without saying so`);
  const told = />(\d+) more names: zoom in</.exec(cols); if (told && +told[1] !== over.size) bad.push(`the pill says ${told[1]} names are left out, not ${over.size}`);
  // Pills, tabs and counts on a name. Tabs may touch a header's border, so a name is its letters' height.
  const marksIn = (part) => [...part.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="17" rx="8.5"/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: 17 }));
  // Q-052: a count on an upright line may stand upright; its box is read the same way.
  const upright = (part) => [...part.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="17" height="([\d.]+)" rx="8.5"/g)].map((m) => ({ x: +m[1], y: +m[2], w: 17, h: +m[3] }));
  const mapMarks = [...marksIn(inner), ...upright(inner)], nameMarks = marksIn(cols);
  // Zoomed in the map is clipped between the columns, so nothing of it lies under them, and a count is never cut there.
  const clip = /<clipPath id="([^"]*-map)"><rect x="([\d.-]+)" y="0" width="([\d.-]+)"/.exec(html), inset = g.left + g.right > 0;
  if (inset && !(clip && html.includes(`<g data-map="1" clip-path="url(#${clip[1]})"`) && +clip[2] >= g.left && +clip[2] + +clip[3] <= W - g.right)) bad.push('the map runs under the columns of names');
  if (inset && clip) mapMarks.forEach((q) => { for (const [e, on] of [[+clip[2], g.left], [+clip[2] + +clip[3], g.right]]) if (on && q.x < e - 0.5 && q.x + q.w > e + 0.5) bad.push(`a count is cut at ${e.toFixed(0)} by a column of names`); });
  for (const b of boxes) {
    seen.names = (seen.names || 0) + 1;
    const m = (b.out && inset ? nameMarks : [...mapMarks, ...nameMarks]).find((q) => meet(b, q)); if (m) bad.push(`a pill or tab covers "${b.text}"`);
    const o = boxes.find((q) => q !== b && meet(b, q)); if (o && (b.out || !o.out) && (b.out || map.lod === 'overview')) bad.push(`"${b.text}" and "${o.text}" overlap`);
  }
  // Zoomed out the names stand on the map's own ground: none lies on a line or a box (critic H-A: a drag slid the map under them).
  if (!inset && map.outside) {
    const outs = boxes.filter((b) => b.out), lines = [...html.slice(html.indexOf('data-layer="edges"'), html.indexOf('data-layer="pointers"')).matchAll(/<path data-(?:edge|bundle)="([^"]*)"[^>]*? d="([^"]*)"/g)];
    for (const m of lines) { const sg = pathSegs(m[2]); seen.under = (seen.under || 0) + 1; const b = outs.find((q) => sg.some((l) => through(l, q))); if (b) bad.push(`"${b.text}" lies on the line ${m[1]}`); }
    for (const [id, r] of Object.entries(D.sections)) { const b = outs.find((q) => meet(q, S(r))); if (b) bad.push(`"${b.text}" lies on the box ${id}`); }
  }
  // Room: the columns take at most their share, and on a pane of 1120 px or more no name is left out.
  if (map.gutter.left + map.gutter.right > Math.max(OUT.min, W * OUT.share) + 1) bad.push(`the columns take ${Math.round(map.gutter.left + map.gutter.right)} of ${W} px`);
  if (over.size && W >= 1120) bad.push(`${over.size} names left out of a wide pane`);
  // Pins and badges are drawn over names.
  const pins = [...html.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="15" height="15" rx="3"/g)].map((m) => ({ x: +m[1], y: +m[2], w: 15, h: 15 })); seen.pins = (seen.pins || 0) + pins.length;
  for (const b of boxes) if (!(b.out && inset) && names[b.id].filter((t) => t === (data.elements[b.id] || {}).label).length === 1 && b.text === (data.elements[b.id] || {}).label && pins.some((q) => meet(b, q))) bad.push(`a pin covers "${b.text}"`);
  const rows = (map.outside || { rows: [] }).rows; seen.pointers = (seen.pointers || 0) + rows.length;
  // The pointers as drawn: one per name beside the map, each a dotted line with a dot at its end.
  const drawn = [...html.matchAll(/<g data-out-line="([^"]*)"><line x1="([\d.-]+)" y1="([\d.-]+)" x2="([\d.-]+)" y2="([\d.-]+)"/g)].map((m) => ({ id: un(m[1]), line: m.slice(2, 6).map(Number) }));
  const outs = [...cols.matchAll(/data-out="([^"]*)"/g)].map((m) => un(m[1])); seen.lines = (seen.lines || 0) + drawn.length;
  if (outs.length !== drawn.length || outs.some((id) => drawn.filter((l) => l.id === id).length !== 1)) bad.push(`${outs.length} names beside the map, ${drawn.length} pointer lines`);
  rows.forEach((a, i) => {
    const dl = drawn.find((l) => l.id === a.item.id); if (dl && dl.line.some((v, n) => Math.abs(v - a.line[n]) > 0.11)) bad.push(`the pointer of "${a.item.text}" is drawn elsewhere`);
    rows.slice(i + 1).forEach((b) => { if (crosses(a.line, b.line)) bad.push(`the pointers of "${a.item.text}" and "${b.item.text}" cross`); });
    const behind = boxes.find((q) => !q.out && q.id !== a.item.id && through(a.line, q)); if (behind) seen.behind = (seen.behind || 0) + 1;
    const box = S(D.sections[a.item.id] || D.iso.ports[a.item.id]), [, , x, y] = a.line;
    if (!shown(box)) bad.push(`"${a.item.text}" names a box that is not on the map`);
    if (x < box.x - 1 || x > box.x + box.w + 1 || y < box.y - 1 || y > box.y + box.h + 1) bad.push(`the pointer of "${a.item.text}" misses its box`);
    if (a.x < 0 || a.x + a.w > W || a.y < 0 || a.y + a.h > H) bad.push(`"${a.item.text}" is off the pane`);
  });
  for (const [id, r] of Object.entries(D.nodes)) {
    if (map.lod === 'overview' || !shown(S(r)) || !map.nodes[id] || map.nodes[id].state !== 'drawn') continue;
    seen.files = (seen.files || 0) + 1;
    if (!(names[id] || []).some((t) => t.trim())) { const q = S(r); if (q.x >= pane.x && q.y >= pane.y && q.x + q.w <= pane.x2 && q.y + q.h <= pane.y2) bad.push(`file ${id} is blank`); }
  }
  return bad;
}

const only = process.argv[2]; // one snapshot, to run several side by side
const total = {}, bad = [];
for (const dir of dirs) {
  const n = dir.replace(SN, ''); if (only && n !== only) continue;
  const data = indexSnapshot({ graph: j(dir + '/graph.json'), overlay: j(dir + '/overlay.json'), view: j(dir + '/view.json'), stages: existsSync(dir + '/dialogue.json') ? { dialogue: dialogueStages(j(dir + '/dialogue.json')) } : null, diff: null, hashes: {} });
  const seen = {}; let frames = 0;
  const run = (pane, zoom, extra = {}, at = [0.5, 0.45], drag = 0) => {
    const [w, h, padTop] = pane, box = paneOf(w, h), base = { view: 'design', stage: 2, settings: {}, isolate: null, moving: true, ...extra };
    let zm = { ...zoom, padBottom: PAD, padTop };
    // Fixed zooms put one point of the map at the middle of the pane, so boxes run off every side.
    if (!zoom.auto) { const b = render(box, data, { ...base, linesOff: true, zoom: { auto: true, padBottom: PAD, padTop } }).layout.bounds; zm = { ...zm, x: w / 2 - (b.x + b.w * at[0]) * zoom.k, y: h * 0.45 - (b.y + b.h * at[1]) * zoom.k }; }
    if (drag) { const q = render(box, data, { ...base, zoom: zm }).zoom; zm = { k: q.k, x: q.x + drag, y: q.y, padBottom: PAD, padTop }; }
    const state = { ...base, zoom: zm }, map = render(box, data, state), html = svg.innerHTML; frames++;
    const f = faults(data, map, html, seen, pane); if (conserve(data, state, map).status !== 'balanced') f.push('the meter does not balance');
    if (zoom.auto && !drag) { // the names may cost the fitted map a quarter of its size, no more
      const b = map.layout.bounds, bare = Math.min((w - 48) / b.w, (h - 48 - PAD - padTop) / b.h, 1.25); if (map.zoom.k < bare * OUT.keep - 1e-6 && map.zoom.k * b.w < w - OUT.min - 20) f.push(`the map is fitted at ${map.zoom.k.toFixed(3)}, ${bare.toFixed(3)} without names`);
    }
    f.forEach((x) => bad.push(`${n} ${extra.isolate || 'whole'} ${w}x${h} ${zoom.auto ? 'fit' : zoom.k}${drag ? ' dragged ' + drag : ''}${extra.stage ? ' stage ' + extra.stage : ''}${extra.lens ? ' lens' : ''}${extra.collapsed ? ' collapsed' : ''}${at[0] === 0.5 ? '' : ' panned'}: ${x}`));
  };
  for (const zoom of ZOOMS) for (const pane of PANES) {
    run(pane, zoom); run(pane, zoom, { collapsed: data.sections.filter((_, i) => i % 3 === 0) }); run(pane, zoom, { stage: 3 }); run(pane, zoom, { lens: 'operational' });
    if (zoom.auto) for (const drag of [5, 90, -90]) run(pane, zoom, {}, undefined, drag);
    if (!zoom.auto) for (const at of [[0.2, 0.15], [0.8, 0.7]]) run(pane, zoom, {}, at);
  }
  for (const isolate of data.sections) { for (const zoom of ZOOMS) run(PANES[0], zoom, { isolate }); for (const pane of PANES.slice(1)) run(pane, ZOOMS[0], { isolate }); }
  Object.entries(seen).forEach(([k, v]) => { total[k] = (total[k] || 0) + v; });
  console.log(`note  ${n}: ${frames} frames, ${JSON.stringify(seen)}`);
}
check(`every section, input and output box on screen shows its whole name, clear of pills and other names; no file is blank; no pointers cross; the map keeps three quarters of its fitted size (${JSON.stringify(total)})`, bad.length === 0 && (only || (total.boxes > 1000 && total.pointers > 100 && total.files > 1000 && total.pins > 10 && total.lines > 1000)), `${bad.length} faults: ${bad.slice(0, 5).join('; ')}`);
if (process.env.PROBE) bad.forEach((b) => console.log('fault', b));

{ // Plants: each fault is caught.
  const dir = SN + 'horde-structure/', data = indexSnapshot({ graph: j(dir + 'graph.json'), overlay: j(dir + 'overlay.json'), view: j(dir + 'view.json'), stages: null, diff: null, hashes: {} });
  const map = render(paneOf(1440, 900), data, { view: 'design', stage: 2, settings: {}, zoom: { auto: true, padBottom: PAD } }), html = svg.innerHTML, clean = faults(data, map, html).length, row = map.outside.rows[0];
  const plant = (name, m, h) => check(`planted: ${name} is caught`, faults(data, m, h).length > clean);
  plant('a missing name', map, html.replace(new RegExp(`<g [^>]*data-out="${row.item.id}"[^]*?</g>`), ''));
  plant('a shortened name', map, html.replace(`>${row.item.text.replace(/&/g, '&amp;')}</text></g>`, '>Sh…</text></g>'));
  plant('a pointer that misses its box', { ...map, outside: { ...map.outside, rows: [{ ...row, line: [row.line[0], row.line[1], 5, 5] }, ...map.outside.rows.slice(1)] } }, html);
  const nm = /<g data-layer="labels">[^]*?<text x="([\d.-]+)" y="([\d.-]+)" style="font:var\(--loupe-type-group-label/.exec(html);
  plant('a pill on a name', map, html.replace('<g data-layer="labels">', `<g data-layer="labels"><rect x="${nm[1]}" y="${+nm[2] - 9}" width="40" height="17" rx="8.5"/>`));
  plant('no pointer lines', map, html.replace(/<g data-out-line="[^"]*"><line [^>]*><\/g>/g, ''));
  plant('crossing pointers', { ...map, outside: { ...map.outside, rows: map.outside.rows.map((q, i, a) => (i < 2 ? { ...q, line: [...q.line.slice(0, 2), ...a[1 - i].line.slice(2)] } : q)) } }, html);
  plant('a name left out of a wide pane', { ...map, outside: { ...map.outside, over: [{ id: 'x', text: 'x' }] } }, html);
  plant('a name lying on a line', map, html.replace(/(<path data-bundle="[^"]*"[^>]*? d=")[^"]*/, `$1M${row.x} ${row.y + 6}L${row.x + row.w} ${row.y + 6}`));
  plant('a pin on a name', map, html.replace('<g data-layer="labels">', `<g data-layer="labels"><rect x="${nm[1]}" y="${+nm[2] - 12}" width="15" height="15" rx="3"/>`));
  const b1 = map.layout.bounds, zin = { k: 0.6, x: 720 - (b1.x + b1.w / 2) * 0.6, y: 405 - (b1.y + b1.h * 0.45) * 0.6, padBottom: PAD };
  const mz = render(paneOf(1440, 900), data, { view: 'design', stage: 2, settings: {}, moving: true, zoom: zin }), hz = svg.innerHTML, cz = faults(data, mz, hz).length, plantZ = (name, h) => check(`planted: ${name} is caught`, faults(data, mz, h).length > cz);
  plantZ('the map running under the names', hz.replace(/ clip-path="[^"]*"/, ''));
  plantZ('a clip that names no clip path', hz.replace(/(<g data-map="1" clip-path="url\(#)/, '$1x'));
  plantZ('a count cut by a column', hz.replace('<g data-layer="labels">', `<g data-layer="labels"><rect x="${mz.gutter.left - 5}" y="300" width="40" height="17" rx="8.5"/>`));
  plantZ('a blank file', hz.replace(/(<g data-node="[^>]*>(?:(?!<\/g>)[^])*?<text [^>]*type-node-label[^>]*>)[^<]*/g, '$1'));
  const small = render(paneOf(375, 700), data, { view: 'design', stage: 2, settings: {}, zoom: { auto: true, padBottom: PAD } }), hs = svg.innerHTML, P = [375, 700, 0];
  check('planted: a wrong count of names left out is caught', /\d+ more names/.test(hs) && faults(data, small, hs.replace(/\d+ more names/, '999 more names'), {}, P).length > faults(data, small, hs, {}, P).length);
  plant('columns that take the whole pane', { ...map, gutter: { left: 700, right: 700 } }, html);
  const it = (id, y, area) => ({ id, text: id, area, box: { x: 300, y, w: 10, h: 10 }, at: { left: [303, y], right: [307, y] } });
  const o = placeOutside([it('a', 100, 9), it('b', 101, 1), it('c', 99, 5)], { x: 0, x2: 1000, left: 100, right: 0, span: { left: [0, 30], right: [0, 0] } });
  check('a column with no room for every name leaves out the smallest box and says so', o.rows.length === 2 && o.over.length === 1 && o.over[0].id === 'b');
  const phone = columns({ W: 375, count: 60, longest: 36, mapW: 245 });
  check('a phone keeps most of its width for the map', phone.left + phone.right <= 375 * OUT.share);
}
console.log(failed ? `${failed} failed` : 'all pass');
process.exit(failed ? 1 : 0);
