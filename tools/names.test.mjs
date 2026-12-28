#!/usr/bin/env node
// Q-051 (Julian, 2026-12-26): every section, input and output box on screen shows its whole name, in the box or beside the
// map on a pointer line; no file box is blank; nothing covers a name. Read off the drawn SVG, on every snapshot, whole and
// with each section isolated, at five zooms, in the viewer's pane. Planted faults show each check can fail.
// Run: node tools/names.test.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const svg = { setAttribute() {}, getAttribute: () => 'l1', style: {}, innerHTML: '' };
globalThis.document = { createElement: () => ({ getContext: () => ({ font: '', measureText: () => ({ width: 27 * 7.2 }) }) }), createElementNS: () => svg, fonts: null };
const container = { querySelector: () => svg, appendChild() {}, clientWidth: 1440, clientHeight: 900 };
const { indexSnapshot } = await import('../design/prototype/snapshot.js');
const { render } = await import('../design/prototype/render.js');
const { conserve } = await import('../design/prototype/standins.js');
const { crosses, placeOutside } = await import('../design/prototype/labels.js');

let failed = 0;
const check = (name, ok, why = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !why ? '' : ' — ' + why}`); if (!ok) failed++; };
const j = (p) => JSON.parse(readFileSync(p, 'utf8')), SN = 'design/prototype/snapshots/';
const dirs = [...readdirSync(SN).filter((d) => d !== 'stress').map((d) => SN + d), ...readdirSync(SN + 'stress').map((d) => SN + 'stress/' + d)].filter((d) => existsSync(d + '/view.json'));
const un = (x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const meet = (a, b) => a.x + 0.5 < b.x + b.w && b.x + 0.5 < a.x + a.w && a.y + 0.5 < b.y + b.h && b.y + 0.5 < a.y + a.h;
const num = (s, k) => +(new RegExp(`(?:^| )${k}="([\\d.-]+)"`).exec(s) || [0, NaN])[1];
const PAD = 96, ZOOMS = [{ auto: true }, { k: 0.2 }, { k: 0.33 }, { k: 0.45 }, { k: 1 }];

// Every fault in one drawn frame. `seen` counts what was looked at: a check that finds nothing to compare passes (L0005).
export function faults(data, map, html, seen = {}) {
  const bad = [], z = map.zoom, D = map.layout, S = (r) => ({ x: r.x * z.k + z.x, y: r.y * z.k + z.y, w: r.w * z.k, h: r.h * z.k });
  const g = map.outside && map.lod !== 'overview' ? map.outside.gutter : { left: 0, right: 0 };
  const at = html.indexOf('data-layer="names"'), cols = html.slice(at), inner = html.slice(html.indexOf('data-layer="nodes"'), at);
  const pane = { x: g.left + 2, y: 2, x2: 1440 - g.right - 2, y2: 900 - PAD - 2 };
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
  // Pills, tabs and counts on a name. Tabs may touch a header's border, so a name is its letters' height.
  const marks = [...inner.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="17" rx="8.5"/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: 17 }));
  for (const b of boxes) {
    seen.names = (seen.names || 0) + 1;
    const m = marks.find((q) => meet(b, q)); if (m && !(b.out && map.lod !== 'overview')) bad.push(`a pill or tab covers "${b.text}"`);
    const o = boxes.find((q) => q !== b && meet(b, q)); if (o && (b.out || !o.out) && (b.out || map.lod === 'overview')) bad.push(`"${b.text}" and "${o.text}" overlap`);
  }
  const rows = (map.outside || { rows: [] }).rows; seen.pointers = (seen.pointers || 0) + rows.length;
  rows.forEach((a, i) => {
    rows.slice(i + 1).forEach((b) => { if (crosses(a.line, b.line)) bad.push(`the pointers of "${a.item.text}" and "${b.item.text}" cross`); });
    const box = S(D.sections[a.item.id] || D.iso.ports[a.item.id]), [, , x, y] = a.line;
    if (!shown(box)) return; // under a strip: its pointer ends at the strip
    if (x < box.x - 1 || x > box.x + box.w + 1 || y < box.y - 1 || y > box.y + box.h + 1) bad.push(`the pointer of "${a.item.text}" misses its box`);
    if (a.x < 0 || a.x + a.w > 1440 || a.y < 0 || a.y + a.h > 900) bad.push(`"${a.item.text}" is off the pane`);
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
  const data = indexSnapshot({ graph: j(dir + '/graph.json'), overlay: j(dir + '/overlay.json'), view: j(dir + '/view.json'), stages: null, diff: null, hashes: {} });
  const seen = {}; let frames = 0;
  for (const isolate of [null, ...data.sections]) for (const zoom of ZOOMS) {
    const base = { view: 'design', stage: 2, settings: {}, isolate, linesOff: false, moving: true };
    // Fixed zooms look at the middle of the map, where boxes run off every side.
    let zm = { ...zoom, padBottom: PAD };
    if (!zoom.auto) { const b = render(container, data, { ...base, linesOff: true, zoom: { auto: true, padBottom: PAD } }).layout.bounds; zm = { ...zm, x: 720 - (b.x + b.w / 2) * zoom.k, y: 400 - (b.y + b.h / 2) * zoom.k }; }
    const state = { ...base, zoom: zm }, map = render(container, data, state); frames++;
    const f = faults(data, map, svg.innerHTML, seen); if (conserve(data, state, map).status !== 'balanced') f.push('the meter does not balance');
    f.forEach((x) => bad.push(`${n} ${isolate || 'whole'} ${zoom.auto ? 'fit' : zoom.k}: ${x}`));
  }
  Object.entries(seen).forEach(([k, v]) => { total[k] = (total[k] || 0) + v; });
  console.log(`note  ${n}: ${frames} frames, ${JSON.stringify(seen)}`);
}
check(`every section, input and output box on screen shows its whole name, clear of pills and other names; no file is blank; no pointers cross (${JSON.stringify(total)})`, bad.length === 0 && (only || (total.boxes > 1000 && total.pointers > 100 && total.files > 1000)), `${bad.length} faults: ${bad.slice(0, 5).join('; ')}`);
if (process.env.PROBE) bad.forEach((b) => console.log('fault', b));

{ // Plants: each fault is caught.
  const dir = SN + 'horde-structure/', data = indexSnapshot({ graph: j(dir + 'graph.json'), overlay: j(dir + 'overlay.json'), view: j(dir + 'view.json'), stages: null, diff: null, hashes: {} });
  const map = render(container, data, { view: 'design', stage: 2, settings: {}, zoom: { auto: true, padBottom: PAD } }), html = svg.innerHTML, clean = faults(data, map, html).length, row = map.outside.rows[0];
  const plant = (name, m, h) => check(`planted: ${name} is caught`, faults(data, m, h).length > clean);
  plant('a missing name', map, html.replace(new RegExp(`<g [^>]*data-out="${row.item.id}"[^]*?</g>`), ''));
  plant('a shortened name', map, html.replace(`>${row.item.text.replace(/&/g, '&amp;')}</text></g>`, '>Sh…</text></g>'));
  plant('a pointer that misses its box', { ...map, outside: { ...map.outside, rows: [{ ...row, line: [row.line[0], row.line[1], 5, 5] }, ...map.outside.rows.slice(1)] } }, html);
  const nm = /<g data-layer="labels">[^]*?<text x="([\d.-]+)" y="([\d.-]+)" style="font:var\(--loupe-type-group-label/.exec(html);
  plant('a pill on a name', map, html.replace('<g data-layer="labels">', `<g data-layer="labels"><rect x="${nm[1]}" y="${+nm[2] - 9}" width="40" height="17" rx="8.5"/>`));
  const it = (id, y) => ({ id, w: 40, box: { x: 300, y, w: 10, h: 10 }, at: { left: [300 + (id === 'a' ? 90 : 0), y], right: [310, y] } });
  const o = placeOutside([it('a', 100), it('b', 101), it('c', 99)], { x: 0, x2: 1000, left: 100, right: 100, span: { left: [0, 30], right: [0, 0] } });
  check('a column with no room for a name returns it as left over', o.rows.length === 2 && o.over.length === 1);
}
console.log(failed ? `${failed} failed` : 'all pass');
process.exit(failed ? 1 : 0);
