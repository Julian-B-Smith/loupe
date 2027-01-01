// Headless render test (Q-017; critic, 2026-10-16: no oracle ran render(), so a crash at one zoom level passed every
// layout test). Renders the design view with a stub DOM at each level of detail and asserts the conservation meter
// balances: every node and edge accounted for in the frame that was actually built.
// Run: node tools/render.test.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

// The DOM render() touches: one canvas for text width, one <svg>, the container's size. Nothing else is needed.
const svg = { setAttribute() {}, getAttribute: () => 'l1', style: {}, innerHTML: '' };
globalThis.document = { createElement: () => ({ getContext: () => ({ font: '', measureText: () => ({ width: 27 * 7.2 }) }) }), createElementNS: () => svg, fonts: null };
const container = { querySelector: () => svg, appendChild() {}, clientWidth: 1440, clientHeight: 900 };

const { indexSnapshot } = await import('../design/prototype/snapshot.js');
const { render } = await import('../design/prototype/render.js');
const { conserve } = await import('../design/prototype/standins.js');

let failed = 0;
const check = (name, cond) => { console.log(`${cond ? 'pass' : 'FAIL'}  ${name}`); if (!cond) failed++; };
const j = (p) => JSON.parse(readFileSync(p, 'utf8'));
const snap = (dir, edit = (raw) => raw) => {
  const raw = edit({ graph: j(dir + 'graph.json'), overlay: j(dir + 'overlay.json'), view: j(dir + 'view.json') });
  return indexSnapshot({ ...raw, stages: null, diff: null, hashes: {} });
};
const ZOOMS = [{ auto: true }, { k: 1, x: 0, y: 0 }, { k: 0.5, x: 0, y: 0 }, { k: 0.2, x: 0, y: 0 }];
function sweep(name, data, extra = {}) {
  const bad = [];
  for (const zoom of ZOOMS) for (const lens of [null, 'operational']) {
    const state = { view: 'design', stage: 2, settings: {}, zoom, ...(lens ? { lens } : {}), ...extra };
    try {
      const map = render(container, data, state);
      const c = conserve(data, state, map);
      if (c.status === 'broken') bad.push(`${JSON.stringify(zoom)}${lens ? ' lens' : ''}: ${c.unaccounted.slice(0, 2).join(', ')}`);
    } catch (e) { bad.push(`${JSON.stringify(zoom)}${lens ? ' lens' : ''}: threw ${e.message}`); }
  }
  check(`${name}: renders and balances at every level of detail, with and without a lens${bad.length ? ' — ' + bad.join(' | ') : ''}`, bad.length === 0);
}

sweep('crawler snapshot, every file loose', snap('design/prototype/snapshots/cmake-basic-crawl/'));
// The critic's case: some files homed, some loose, an edge between them (structure zoom crashed here).
sweep('mixed view: sectioned and loose files', snap('schema/examples/horde-sample/', (raw) => {
  const top = raw.view.elements.find((e) => e.primitive === 'section' && !e.parent);
  top.members = top.members.slice(2);
  return raw;
}));
// HORDE's size with an empty view: the loose block folds; the fold row (or the block, zoomed out) stands in.
const big = snap('schema/examples/horde-probe/', (raw) => ({ ...raw, view: { ...raw.view, elements: [] } }));
sweep('large empty view (folded loose block)', big);
sweep('large empty view, unfolded', big, { unfolded: ['loose'] });
// The real crawl (P2's "meter balanced on HORDE"; critic on the close, 2026-11-02): its default frame and the fold open,
// lines on. stress.test.mjs meters it only with lines off and the lens on.
const hordeCrawl = snap('design/prototype/snapshots/horde-crawl/');
sweep('HORDE crawl', hordeCrawl);
sweep('HORDE crawl, unfolded', hordeCrawl, { unfolded: ['loose'] });

// Node kinds (Q-019): never two kinds that look alike, never two nodes of one kind with the same label.
for (const dir of ['design/prototype/snapshots/horde-crawl/', 'design/prototype/snapshots/cmake-basic-crawl/', 'schema/examples/horde-probe/', 'schema/examples/horde-sample/']) {
  const d = snap(dir), seen = new Map(), dups = [];
  for (const id of d.nodeIds) { const n = d.nodes[id], k = n.kind + '|' + n.label; if (seen.has(k)) dups.push(`${seen.get(k)} / ${id}`); else seen.set(k, id); }
  check(`${dir}: no two nodes of one kind share a label${dups.length ? ' — ' + dups.slice(0, 3).join(', ') : ''}`, dups.length === 0);
}
{
  const d = snap('design/prototype/snapshots/cmake-basic-crawl/');
  render(container, d, { view: 'design', stage: 2, settings: {}, zoom: { k: 1.2, x: 0, y: 0 } });
  const html = svg.innerHTML;
  const nodeG = (id) => (html.split(`data-node="${id}"`)[1] || '').split('</g>')[0];
  // The body itself must be the pill (the chip is a pill too, so matching "radius-pill" anywhere proved nothing).
  check('a build target\'s body is a pill, and a "target" chip names it', /style="rx:var\(--loupe-radius-pill\);fill:var\(--loupe-surface-group\)/.test(nodeG('target:lut')) && />target</.test(html));
  check('a missing node is drawn dashed, and a file is not', /stroke-dasharray:2 4/.test(nodeG('miss:vector')) && !/stroke-dasharray:2 4/.test(nodeG('file:src/engine.cpp')));
  check('engine.h and engine.cpp are told apart by their labels', />engine\.h</.test(html) && />engine\.cpp</.test(html));
}
// Drawn labels (Julian, 2026-10-17: unique at detail zoom): what the frame shows, not only the data. Middle-cut keeps
// the distinguishing end ("HYPERSAW-impl" and "HYPERSAW_auv2" both read "HYPERSAW…" with an end-cut).
const drawnLabels = (html) => {
  const out = new Map();
  for (const part of html.split('<g data-node="').slice(1)) {
    const id = part.slice(0, part.indexOf('"')), m = /letter-spacing:var\(--loupe-tracking-node-label\)[^>]*>([^<]*)<\/text>/.exec(part.split('<g data-node="')[0]);
    if (m && m[1]) out.set(id, m[1]);
  }
  return out;
};
for (const dir of ['design/prototype/snapshots/horde-crawl/', 'design/prototype/snapshots/cmake-basic-crawl/', 'schema/examples/horde-probe/', 'schema/examples/horde-sample/']) {
  const d = snap(dir), bad = [];
  for (const view of ['design', 'flow']) {
    render(container, d, { view, stage: 2, settings: {}, unfolded: ['loose', ...d.sections], zoom: { k: 1, x: 0, y: 0 } });
    const seen = new Map();
    for (const [id, t] of drawnLabels(svg.innerHTML)) { const k = (d.nodes[id] ? d.nodes[id].kind : '?') + '|' + t; if (seen.has(k)) bad.push(`${view}: ${seen.get(k)} / ${id} both "${t}"`); else seen.set(k, id); }
  }
  check(`${dir}: at detail zoom no two drawn labels of one kind read the same${bad.length ? ' — ' + bad.length + ', e.g. ' + bad.slice(0, 2).join('; ') : ''}`, bad.length === 0);
}
{ // kinds through every path: isolate ports, packages vs missing, artifacts, ghosts
  const { kindStyle } = await import('../design/prototype/render.js');
  const pk = kindStyle({ kind: 'external' }), ms = kindStyle({ kind: 'missing', missing: { reason: 'external' } });
  check('a package and a missing external file have different bodies (critic)', pk.fill !== ms.fill);
  check('an artifact is not described as missing (critic)', !/not in the tree/.test(kindStyle({ kind: 'artifact' }).title) && kindStyle({ kind: 'artifact' }).fill !== kindStyle({ kind: 'file' }).fill);
  const d = snap('schema/examples/horde-probe/'), sec = 'sec:artifacts';
  // Open every section port (by its key) so file ports, including the missing ones, are drawn.
  const first = render(container, d, { view: 'design', stage: 2, settings: {}, isolate: sec, zoom: { k: 1, x: 0, y: 0 } });
  const keys = Object.values(first.layout.iso.ports).filter((P) => P.kind === 'section').map((P) => P.key);
  render(container, d, { view: 'design', stage: 2, settings: {}, isolate: sec, isoOpen: keys, zoom: { k: 1, x: 0, y: 0 } });
  const html = svg.innerHTML, gen = d.nodeIds.find((id) => d.nodes[id].kind === 'missing' && /<g data-node="/.test(html) && html.includes(`data-node="${id}"`));
  const portG = gen ? (html.split(`data-node="${gen}"`)[1] || '').split('</g>')[0] : '';
  check('an isolate port of a missing node is drawn dashed, not as a file (critic)', !!gen && /stroke-dasharray:2 4/.test(portG));
}
// Q-047: a tracked binary the code names (missing.reason `binary`, schema 0.3.3) is in the tree and was not read. Before,
// the chip fell back to "missing" and its title, the key and the code actions said it was not in the tree. No committed
// snapshot holds one yet, so this draws the crawler's own fixture golden, homed by a section written here.
{
  const { kindStyle } = await import('../design/prototype/render.js');
  const { codeTarget } = await import('../design/prototype/code.js');
  const FALSE = /not in the tree|not found|missing/i, logo = 'miss:web/logo.png', page = 'file:web/index.html';
  const fx = (inSection) => {
    const base = 'design/prototype/snapshots/cmake-basic-crawl/', view = j(base + 'view.json');
    view.elements = [{ id: 'sec:web', primitive: 'section', label: 'web', by: 'agent:structure', status: 'proposed', claim: 'test', members: inSection }];
    return indexSnapshot({ graph: j('fixtures/binary-submodule.graph.golden.json'), overlay: j(base + 'overlay.json'), view, stages: null, diff: null, hashes: {} });
  };
  // Just the node's own group, to its matching </g>: the last node is followed by section buttons with titles of their own.
  const nodeG = (html, id) => {
    const at = html.indexOf(`<g data-node="${id}"`); if (at < 0) return '';
    let depth = 0;
    for (const m of html.slice(at).matchAll(/<g[\s>]|<\/g>/g)) { depth += m[0] === '</g>' ? -1 : 1; if (!depth) return html.slice(at, at + m.index); }
    return '';
  };
  const says = (words) => /in the tree, not read/.test(words) && !FALSE.test(words);
  const d = fx([page, logo]), state = { view: 'design', stage: 2, settings: {}, zoom: { k: 1.2, x: 0, y: 0 } };
  // Every tooltip the node carries, in both views: the body's too, because a chip that does not fit is not drawn and
  // the dashed body alone looks like a file that is not there (critic M1: HORDE's one binary, a long logo name).
  const titles = (g) => [...g.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1]);
  for (const view of ['design', 'flow']) {
    const map = render(container, d, { ...state, view }), g = nodeG(svg.innerHTML, logo), tt = titles(g);
    check(`Q-047 ${view}: a binary node's chip reads "binary"; its body and chip titles say it is in the tree, not read (${tt.length})`, />binary<\/text>/.test(g) && tt.length === 2 && tt.every(says));
    check(`Q-047 ${view}: it keeps the dashed body of its kind`, /stroke-dasharray:2 4/.test(g) && conserve(d, { ...state, view }, map).status !== 'broken');
    const long = fx([page, logo]); long.nodes[logo].label = 'mindlathe-saturated-long.png';
    render(container, long, { ...state, view });
    const lg = nodeG(svg.innerHTML, logo);
    check(`Q-047 ${view}: with a name too long for the chip, the body's title still says it`, !!lg && !/>binary<\/text>/.test(lg) && titles(lg).length === 1 && titles(lg).every(says));
  }
  render(container, fx([page]), { ...state, isolate: 'sec:web', isoOpen: ['out:s:(none)'] });
  const port = titles(nodeG(svg.innerHTML, logo));
  check('Q-047: its isolate port says the same', port.length === 1 && port.every(says));
  // The page's inline script cannot be imported, so what it shows is built by functions run here, and the page is
  // checked only for calling them and for importing every declared.js name it uses (critic M2: a dropped import passed).
  const D = await import('../design/prototype/declared.js');
  check('Q-047: the inspector says the same, in its path line and its code row', says(D.nodeLine(d.nodes[logo])) && says(codeTarget(d, { type: 'node', id: logo }).why));
  check('Q-047: the inspector\'s line for other nodes is as before', D.nodeLine({ kind: 'file', path: 'a/b.h', loc: 7, lang: 'cpp' }) === 'a/b.h · 7 lines · cpp' && D.nodeLine({ kind: 'missing', path: 'x.h', missing: { reason: 'unknown' } }) === 'x.h' && D.nodeLine({ kind: 'block', declared: { id: 'osc' } }) === 'block · osc');
  const rows = D.keyRows(d.nodeIds.map((id) => kindStyle(d.nodes[id]))).map((x) => `${x.words}|${x.ks.chip || ''}`);
  check(`Q-047: the key gives it its own row and words (${rows.join(', ')})`, JSON.stringify(rows) === JSON.stringify(['file|', 'in the tree, not read|binary', 'not in the tree|external', 'not in the tree|not found']));
  const src = readFileSync('design/prototype/index.html', 'utf8').replace(/^\s*\/\/.*$/gm, ''), imp = /import \{([^}]*)\} from '\.\/declared\.js';/.exec(src);
  const names = imp ? imp[1].split(',').map((x) => x.trim()) : [], body = imp ? src.replace(imp[0], '') : '';
  const unimported = Object.keys(D).filter((x) => new RegExp(`(?<![\\w.$])${x}(?![\\w$])`).test(body) && !names.includes(x));
  check(`Q-047: the page calls both, and imports every declared.js name it uses${unimported.length ? ' — not imported: ' + unimported.join(', ') : ''}`, body.includes('${esc(nodeLine(n))}') && body.includes('keyRows(data.nodeIds.map(id => kindStyle(data.nodes[id])))') && unimported.length === 0);
  // The next reason the schema adds must get a chip of its own, or it would repeat this fault. The enum is read, not copied.
  const reasons = [], walk = (o) => { if (o && typeof o === 'object') { if (o.reason && Array.isArray(o.reason.enum) && o.reason.enum.includes('sibling')) reasons.push(...o.reason.enum); Object.values(o).forEach(walk); } };
  walk(j('schema/graph.schema.json'));
  const chips = reasons.map((r) => kindStyle({ kind: 'missing', missing: { reason: r } }).chip);
  check(`Q-047: each of the schema's ${reasons.length} missing reasons has a chip of its own (${chips.join(', ')})`, reasons.length >= 5 && !chips.includes('missing') && new Set(chips).size === reasons.length);
  const old = { generated: 'generated', unknown: 'not found', sibling: 'sibling', external: 'external' };
  check('Q-047: the other reasons read as before', Object.entries(old).every(([r, c]) => { const k = kindStyle({ kind: 'missing', missing: { reason: r } }); return k.chip === c && k.title === `Referenced by the code, not in the tree: ${c}` && !k.name; }));
}
// Every component's loupe-spec block validates against schema/loupe-spec.schema.json. design/system/README.md says
// they are validated; until Q-019 nothing did (the node spec was edited to v3 here, so the gap mattered).
{
  const Ajv = createRequire(import.meta.url)('ajv');
  const validate = new Ajv({ strict: false, allErrors: true }).compile(j('schema/loupe-spec.schema.json'));
  const bad = [];
  for (const c of readdirSync('design/system/components')) {
    const f = `design/system/components/${c}/README.md`;
    if (!existsSync(f)) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/```loupe-spec\n([\s\S]*?)\n```/g)) {
      let spec; try { spec = JSON.parse(m[1]); } catch (e) { bad.push(`${c}: not JSON`); continue; }
      if (!validate(spec)) bad.push(`${c}: ${validate.errors[0].instancePath} ${validate.errors[0].message}`);
    }
  }
  check(`every component loupe-spec block validates against its schema${bad.length ? ' — ' + bad.join('; ') : ''}`, bad.length === 0);
  // Q-036: the renderer reads design values from design/prototype/specs.js, generated from these blocks; a block edited
  // without regenerating would leave the drawing on the old values.
  // Now that blocks drive the renderer, a token name with a typo would validate (the schema checks the pattern only) and
  // draw var(--loupe-<typo>), which resolves to nothing (critic M3): every token a block names must be declared.
  const css = readFileSync('design/tokens.css', 'utf8'), missing = new Set();
  const visit = (st) => { for (const [k, x] of Object.entries(st)) {
    if (['fill', 'stroke', 'textColor', 'halo', 'strokeWidth', 'opacity', 'radius'].includes(k) && typeof x === 'string' && !['edge-kind', 'none'].includes(x) && !css.includes(`--loupe-${x}:`)) missing.add(x);
    if (k === 'textStyle' && !css.includes(`--loupe-type-${x}:`)) missing.add('type-' + x);
  } };
  const blocks = [];
  for (const c of readdirSync('design/system/components')) {
    const f = `design/system/components/${c}/README.md`;
    if (existsSync(f)) for (const m of readFileSync(f, 'utf8').matchAll(/```loupe-spec\n([\s\S]*?)\n```/g)) { try { blocks.push(JSON.parse(m[1])); } catch { /* reported above */ } }
  }
  blocks.forEach((b) => { Object.values(b.parts || {}).forEach(visit); Object.values(b.states || {}).forEach((o) => Object.values(o).forEach(visit)); });
  check(`every token a loupe-spec block names is declared in design/tokens.css (${blocks.length} blocks)${missing.size ? ' — missing: ' + [...missing].join(', ') : ''}`, missing.size === 0 && blocks.length > 0);
  // Q-036: a block names exactly one of primitive or lens (Julian, poll 2026-10-30: the matrix is a lens, not a primitive).
  const base = { version: 1, parts: { a: {} }, states: {}, layout: {} };
  check('the loupe-spec schema refuses a block naming both a primitive and a lens, or neither, and a size that is not a number',
    validate({ ...base, primitive: 'node' }) && validate({ ...base, lens: 'matrix' }) && !validate({ ...base, primitive: 'node', lens: 'matrix' }) && !validate(base)
    && !validate({ ...base, lens: 'matrix', sizes: { cell: '26' } }) && !validate({ ...base, lens: 'matrix', sizes: { cell: -1 } }));
  const { generate, OUT } = await import('./specs.mjs');
  check(`${OUT} is fresh: it equals tools/specs.mjs's output from the blocks (run: npm run specs)`, existsSync(OUT) && readFileSync(OUT, 'utf8') === generate());
}
// ADR 0029, Q-011: every ×N bundle drawn opens to exactly the edges the meter attributes to it. For each frame: the
// N on the pill, the inspector's list (inspect.js bundleEdges) and the meter's record agree, and no edge the meter
// counts as folded into a bundle lacks a drawn bundle to open.
{
  const { bundleEdges } = await import('../design/prototype/inspect.js');
  const unesc = (x) => x.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  let frames = 0, bundles = 0, iso = 0;
  const bad = [];
  const dirs = ['design/prototype/snapshots/horde-crawl/', 'schema/examples/horde-probe/', 'schema/examples/horde-sample/', 'design/prototype/snapshots/cmake-basic-crawl/'];
  // The independent check (critic M1): from graph data and the layout alone, never from the meter's record, each
  // listed edge must run from the bundle's first end to its second. A wrong key in render() would make the line, the
  // pill, the list and the meter agree and all be wrong; this is what catches it (and the arrow's direction).
  const inEnd = (data, P, end, x) => {
    const k = end.slice(0, 2), id = end.slice(2);
    if (k === 'n:') return x === id;
    if (k === 's:') return data.descendants(id).includes(data.home[x]);
    if (k === 'f:') return !!(P.folds[id] && P.folds[id].members.includes(x));
    if (end === 'o:lens') return !!(P.lens && !P.lens.inside.has(x));
    if (end === 'o:loose') return !!(P.loose && P.loose.members.includes(x));
    if (k === 'p:') return !!(P.iso && (P.iso.portOf.in[x] === id || P.iso.portOf.out[x] === id));
    return false;
  };
  for (const dir of dirs) {
    const data = snap(dir), tops = data.sections.filter((s) => !data.parentOf[s]);
    const states = [...ZOOMS.flatMap((zoom) => [null, 'operational'].map((lens) => ({ zoom, ...(lens ? { lens } : {}) }))),
      ...tops.map((isolate) => ({ zoom: { auto: true }, isolate }))]; // isolate: port bundles and the elsewhere fold (critic M2)
    for (const extra of states) {
      const state = { view: 'design', stage: 2, settings: {}, ...extra };
      const map = render(container, data, state), html = svg.innerHTML, P = map.layout;
      frames++;
      const pills = [...html.matchAll(/<g data-bundle="([^"]*)" data-count="(\d+)"/g)].map((x) => [unesc(x[1]), Number(x[2])]);
      const paths = [...html.matchAll(/<path data-bundle="([^"]*)" data-count="(\d+)"/g)].map((x) => [unesc(x[1]), Number(x[2])]);
      const drawn = new Map(paths), pilled = new Map(pills);
      // One line per bundle, carrying its count; at most one pill per bundle, with the same count (critic L4). Zoomed in
      // every line has its pill; zoomed out only each box's heaviest outgoing line does (Q-034, Julian: "heavy").
      if (drawn.size !== paths.length || pilled.size !== pills.length || pills.some(([k, n]) => drawn.get(k) !== n)) bad.push(`${dir}: ${paths.length} lines (${drawn.size} distinct), ${pills.length} pills (${pilled.size} distinct), a pill off its line's count`);
      if (map.lod !== 'overview' && paths.some(([k]) => !pilled.has(k))) bad.push(`${dir} (${map.lod}): a line without its pill`);
      if (map.lod === 'overview') {
        const heavy = new Map(); for (const [k, n] of paths) { const a = k.slice(0, k.indexOf('>', 2)), h = heavy.get(a); if (!h || h[1] < n || (h[1] === n && k < h[0])) heavy.set(a, [k, n]); }
        const want = [...heavy.values()].map(([k]) => k).sort(), got = [...pilled.keys()].sort();
        if (JSON.stringify(want) !== JSON.stringify(got)) bad.push(`${dir} (overview): pills on ${got.length} lines, want each box's heaviest (${want.length})`);
      }
      for (const [key, n] of drawn) {
        bundles++;
        const listed = bundleEdges(data, map, key), ids = listed.map((e) => e.id).sort();
        const meter = Object.entries(map.edges).filter(([, m]) => m.via === 'folded' && m.bundle === key).map(([id]) => id).sort();
        if (listed.length !== n || JSON.stringify(ids) !== JSON.stringify(meter)) bad.push(`${dir} ${key}: line ${n}, listed ${listed.length}, meter ${meter.length}`);
        const cut = key.indexOf('>', 2), a = key.slice(0, cut), b = key.slice(cut + 1);
        const wrong = listed.filter((e) => !inEnd(data, P, a, e.src) || !inEnd(data, P, b, e.dst));
        if (wrong.length) bad.push(`${dir} ${key}: ${wrong.length} listed edges do not run from ${a} to ${b} (e.g. ${wrong[0].src} -> ${wrong[0].dst})`);
      }
      const orphan = [...new Set(Object.values(map.edges).filter((m) => m.via === 'folded' && m.bundle !== 'elsewhere').map((m) => m.bundle))].filter((k) => !drawn.has(k));
      if (orphan.length) bad.push(`${dir}: folded into a bundle nothing draws: ${orphan.slice(0, 2).join(', ')}`);
      if (extra.isolate) iso++;
    }
  }
  check(`every ×N bundle opens to exactly the edges the meter attributes to it, each running between its two ends (${bundles} bundles, ${frames} frames, ${iso} isolated)${bad.length ? ' — ' + bad.slice(0, 3).join(' | ') : ''}`, bad.length === 0 && bundles > 0 && iso > 0);
}

// Q-028 (ADR 0029, the rest of its rule): every drawn element that stands for several edges (fold row, port, elsewhere
// chip, overview loose block) opens to the edges whose recorded ends name it. Its stated count (data-count: the "N
// edges" it shows) equals that list, and each listed edge has an end inside the element by graph data and the layout
// alone. Over all recorded ends (section boxes too), no edge names an element it does not touch. Buses: the panel's
// list (the view's `edges`) equals the edges the meter counts in that bus.
{
  const { pathSegs } = await import('./path-segs.mjs');
  const { heldEdges } = await import('../design/prototype/inspect.js');
  const unesc = (x) => x.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const touches = (data, map, state, key, e) => {
    const P = map.layout;
    if (key === 'elsewhere') { const ins = P.iso && P.iso.inside; return !!ins && !ins.has(e.src) && !ins.has(e.dst); }
    // Q-034: a box's tab ('t:<box>') holds edges with that box at an end; a collector ('c:<end>') edges arriving at it.
    if (key.startsWith('t:')) return touches(data, map, state, key.slice(2), e);
    if (key.startsWith('c:')) { const k2 = key.slice(2); return touchAt(data, P, k2, e.dst); }
    // Q-033: a merged bus tap holds that bus's edges from one section with one provenance.
    // The side is checked against the layout's rail (world units): l/r of a vertical rail, a/b of a horizontal one.
    // Q-052: a shared line holds the edges that run there: each one's whole route, not the record of what was merged, must
    // pass the place the key names (somewhere along the line, for a key without one). 14 px: the corners are rounded.
    if (key.startsWith('g:')) {
      const m = map.edges[e.id], d = map.routes && map.routes[m.via === 'folded' ? 'b:' + m.bundle : e.id], [, o, pos, , place] = /^g:([vh])(-?[\d.]+):(-?[\d.]+)(?:@(-?[\d.]+))?$/.exec(key), z = map.zoom;
      const p = +pos * z.k + (o === 'v' ? z.x : z.y), t = place === undefined ? null : +place * z.k + (o === 'v' ? z.y : z.x);
      return !!d && pathSegs(d).some(([x0, y0, x1, y1]) => { const [a, b, lo, hi] = o === 'v' ? [x0, x1, Math.min(y0, y1), Math.max(y0, y1)] : [y0, y1, Math.min(x0, x1), Math.max(x0, x1)]; return Math.abs(a - p) < 0.2 && Math.abs(b - p) < 0.2 && (t === null || (t > lo - 14 && t < hi + 14)); });
    }
    if (key.startsWith('m:')) {
      const [bus, sec, prov, side] = key.slice(2).split('|'), R = P.rails[bus], r = P.nodes[e.src];
      const onSide = R && r && (R.o === 'v' ? (side === 'l') === (r.x + r.w <= R.x) : (side === 'a') === (r.y + r.h < R.y));
      return data.elements[bus].edges.includes(e.id) && (data.home[e.src] || '-') === sec && e.provenance === prov && onSide;
    }
    return touchAt(data, P, key, e.src) || touchAt(data, P, key, e.dst);
  };
  const touchAt = (data, P, key, x) => {
    {
      const k = key.slice(0, 2), id = key.slice(2);
      if (k === 'n:') return x === id;
      if (k === 's:') return data.descendants(id).includes(data.home[x]);
      if (k === 'f:') return !!(P.folds[id] && P.folds[id].members.includes(x));
      if (key === 'o:lens') return !!(P.lens && !P.lens.inside.has(x));
      if (key === 'o:loose') return !!(P.loose && P.loose.members.includes(x));
      if (k === 'p:') return !!(P.iso && (P.iso.portOf.in[x] === id || P.iso.portOf.out[x] === id));
      return false;
    }
  };
  let elements = 0, ends = 0, buses = 0;
  const bad = [];
  const dirs = ['design/prototype/snapshots/horde-crawl/', 'schema/examples/horde-probe/', 'schema/examples/horde-sample/', 'design/prototype/snapshots/horde-sample/', 'design/prototype/snapshots/cmake-basic-crawl/'];
  for (const dir of dirs) {
    // Only an optional snapshot may be absent: losing HORDE would pass this check on the others alone (critic M5).
    let data; try { data = snap(dir); } catch (err) { if (dir.includes('horde-crawl')) throw err; continue; }
    const tops = data.sections.filter((s) => !data.parentOf[s]);
    // Every top isolated, then with each of its section ports open (critic H2: the first test never opened a port);
    // collapsed tops, and a collapsed child inside a collapsed parent (critic M2).
    const openPorts = (isolate) => { const m = render(container, data, { view: 'design', stage: 2, settings: {}, zoom: { auto: true }, isolate });
      return Object.values(m.layout.iso.ports).filter((p) => p.kind === 'section').map((p) => p.key); };
    const child = data.sections.find((s) => data.parentOf[s]);
    const states = [...ZOOMS.flatMap((zoom) => [null, 'operational'].map((lens) => ({ zoom, ...(lens ? { lens } : {}) }))),
      ...tops.map((isolate) => ({ zoom: { auto: true }, isolate })), ...tops.map((isolate) => ({ zoom: { auto: true }, isolate, isoOpen: openPorts(isolate) })),
      { zoom: { auto: true }, collapsed: tops.slice(0, 3) }, ...(child ? [{ zoom: { auto: true }, collapsed: [child] }, { zoom: { auto: true }, collapsed: [child, data.parentOf[child]] }] : [])];
    for (const extra of states) {
      const state = { view: 'design', stage: 2, settings: {}, ...extra };
      const map = render(container, data, state), html = svg.innerHTML, P = map.layout;
      for (const x of html.matchAll(/data-holds="([^"]*)"(?: data-count="(\d+)")?/g)) {
        const key = unesc(x[1]), list = heldEdges(data, map, key);
        elements++;
        if (x[2] != null && Number(x[2]) !== list.length) bad.push(`${dir} ${key}: shows ${x[2]} edges, holds ${list.length}`);
        const wrong = list.filter((e) => !touches(data, map, state, key, e));
        if (wrong.length) bad.push(`${dir} ${key}: ${wrong.length} listed edges do not touch it (e.g. ${wrong[0].src} -> ${wrong[0].dst})`);
      }
      const keys = new Set(Object.values(map.edges).flatMap((m) => m.ends || []));
      for (const key of keys) {
        if (key.startsWith('n:')) continue; // a single file: its edges are its own, drawn as lines
        ends++;
        const wrong = heldEdges(data, map, key).filter((e) => !touches(data, map, state, key, e));
        if (wrong.length) bad.push(`${dir} end ${key}: ${wrong.length} edges name it but do not touch it`);
      }
      // Buses (critic H3, no filter): the count on the rail's label equals the edges the meter counts on that rail.
      const railCounts = new Map([...html.matchAll(/data-el="([^"]*)" data-bus-count="(\d+)"/g)].map((x) => [unesc(x[1]), Number(x[2])]));
      for (const b of (data.byPrimitive.bus || [])) {
        const counted = Object.entries(map.edges).filter(([, m]) => m.via === 'bus' && m.bus === b).length;
        if (!counted && !railCounts.has(b)) continue; // not drawn as a rail in this frame
        buses++;
        if (railCounts.get(b) !== counted) bad.push(`${dir} bus ${b}: the rail says ${railCounts.get(b)}, the meter counts ${counted} on it`);
      }
      // A box that replaces its contents (collapsed, or a top in the overview) holds every edge touching its files,
      // not merely edges that touch it (critic M2: under-listing passed). Without lens or isolate, which re-route.
      if (!extra.lens && !extra.isolate) {
        const outer = (x) => { for (let p = data.parentOf[x]; p; p = data.parentOf[p]) if ((extra.collapsed || []).includes(p)) return true; return false; };
        const boxes = [...(extra.collapsed || []).filter((x) => !outer(x)), ...(map.lod === 'overview' ? tops : [])];
        for (const X of new Set(boxes)) {
          if (!P.sections[X]) continue;
          const under = new Set(data.descendants(X));
          const want = data.edges.filter((e) => under.has(data.home[e.src]) || under.has(data.home[e.dst])).length, got = heldEdges(data, map, 's:' + X).length;
          if (want !== got) bad.push(`${dir} box ${X}${map.lod === 'overview' ? ' (overview)' : ' (collapsed)'}: ${want} edges touch its files, it holds ${got}`);
        }
      }
      const unrecorded = Object.entries(map.edges).filter(([, m]) => !m.ends).map(([id]) => id);
      if (unrecorded.length) bad.push(`${dir}: ${unrecorded.length} routed edges without recorded ends`);
    }
  }
  check(`every element standing for several edges opens to exactly them (${elements} elements, ${ends} element ends, ${buses} bus frames)${bad.length ? ' — ' + bad.slice(0, 3).join(' | ') : ''}`, bad.length === 0 && elements > 0);
}

// Q-032 (ADR 0029): in "How it works", the box of files not in the story opens to exactly the edges it stands for: every
// edge with an end off the story's cards (among the outside files, or crossing in), by the story's files alone
// (storyAccounting), never by what works.js recorded. Its stated count equals that list; every recorded end touches its
// edge; the meter balances. Each story plain, with a step deleted, and cut to its first step.
{
  const { heldEdges } = await import('../design/prototype/inspect.js');
  const { renderWorks } = await import('../design/prototype/works.js');
  const { applyEdits, layoutStory, storyAccounting } = await import('../design/prototype/story.js');
  const layer = { innerHTML: '', querySelectorAll: () => [] };
  const wc = { querySelector: () => layer, appendChild() {}, clientWidth: 1440, clientHeight: 900 };
  const data = snap('schema/examples/horde-probe/');
  let frames = 0, listed = 0;
  const bad = [];
  for (const raw of j('design/prototype/stories/horde-c64cfdbc.json').stories) {
    const first = raw.steps[0].id, edits = [{}, { steps: { [raw.steps[1].id]: { deleted: true } } },
      { steps: Object.fromEntries(raw.steps.slice(1).map((x) => [x.id, { deleted: true }])) },
      // Critic M2: a file not in the graph on a card, beside a known file that was outside; and every step deleted.
      { added: [{ id: 'q032-x', after: first, files: ['file:no/such.cpp', data.nodeIds.find((id) => !raw.steps.some((x) => x.files.includes(id)))] }] },
      { steps: Object.fromEntries(raw.steps.map((x) => [x.id, { deleted: true }])) }];
    for (const ed of edits) {
      const story = applyEdits(raw, ed), acc = storyAccounting(data, story), state = { view: 'works', stage: 2, settings: {}, zoom: { auto: true } };
      const map = renderWorks(wc, data, state, story, acc, layoutStory(story, ed));
      const tag = `${raw.title}${ed.steps ? ` (${Object.keys(ed.steps).length} deleted)` : ed.added ? ' (added step)' : ''}`;
      frames++;
      const x = layer.innerHTML.match(/data-holds="story-outside" data-count="(\d+)"/);
      const list = heldEdges(data, map, 'story-outside'), got = new Set(list.map((e) => e.id));
      const want = data.edges.filter((e) => !acc.inside.has(e.src) || !acc.inside.has(e.dst));
      listed += list.length;
      if (!x) bad.push(`${tag}: the box carries no data-holds`);
      else if (Number(x[1]) !== list.length) bad.push(`${tag}: the box says ${x[1]} edges, holds ${list.length}`);
      if (want.length !== list.length || want.some((e) => !got.has(e.id))) bad.push(`${tag}: ${want.length} edges have an end off the cards, the box holds ${list.length}`);
      for (const [id, m] of Object.entries(map.edges)) {
        const e = data.edgeById[id];
        if (!m.ends) { bad.push(`${tag}: ${id} has no recorded ends`); continue; }
        // Exactly its ends (critic L1: a dropped end passed): each end's card, or the box for an end off the cards.
        const wantEnds = [...new Set([e.src, e.dst].map((x) => (acc.inside.has(x) ? 'n:' + x : 'story-outside')))].sort();
        if (JSON.stringify([...m.ends].sort()) !== JSON.stringify(wantEnds)) bad.push(`${tag}: ${id} records ends ${m.ends.join(',')}, not ${wantEnds.join(',')}`);
      }
      const c = conserve(data, state, map);
      if (c.status === 'broken') bad.push(`${tag}: the meter does not balance`);
    }
  }
  check(`the story-outside box opens to exactly the edges it stands for (${frames} frames, ${listed} listed)${bad.length ? ' — ' + bad.slice(0, 3).join(' | ') : ''}`, bad.length === 0 && frames > 0 && listed > 0);
}

// Q-038: Flow and Design draw a declared edge with the edge spec block's dash, never as a crawled edge; a crawl's matrix
// sizing and markup do not change. Read off the drawn markup, not through provDash.
{
  const { SPECS } = await import('../design/prototype/specs.js');
  const { marksPeriod, SPEC: S } = await import('../design/prototype/render.js');
  const D = SPECS.edge.dashes.declared, sum = (d) => (d === 'none' ? 0 : d.split(/\s+/).reduce((a, x) => a + +x, 0));
  const E = snap('design/prototype/snapshots/engine2-structure/'), C = snap('design/prototype/snapshots/horde-crawl/');
  // Every visible stroke tagged with an edge or bundle: a transparent hit area carries no provenance.
  const strokes = (html) => [...html.matchAll(/<(?:path|line)\b[^>]*data-(?:edge|bundle)="[^"]*"[^>]*>/g)].map((m) => m[0]).filter((t) => !/stroke:transparent|stroke:none/.test(t));
  for (const view of ['flow', 'design']) {
    for (const k of [1, 0.2]) { // 0.2: the overview's bundles are drawn by another path
      render(container, E, { view, stage: 2, settings: {}, zoom: { k, x: 0, y: 0 } });
      const tags = strokes(svg.innerHTML), solid = tags.filter((t) => !t.includes(`stroke-dasharray:${D}`));
      check(`Q-038 ${view} at ${k}: every drawn declared edge has the declared dash (${tags.length} strokes)${solid.length ? ' — ' + solid[0].slice(0, 120) : ''}`, tags.length > 0 && solid.length === 0);
    }
    render(container, C, { view, stage: 2, settings: {}, zoom: { k: 1, x: 0, y: 0 } });
    check(`Q-038 ${view}: a crawl never shows the declared dash`, !svg.innerHTML.includes(`stroke-dasharray:${D}`) && strokes(svg.innerHTML).length > 0);
  }
  // Literals on purpose: the crawl's value is what it was before Q-038, and 19 is the declared dash's long dash and two dots.
  const tableMax = 16.5, visible = 19;
  check('Q-038: a crawl\'s matrix period is unchanged (16.5), so its marks size as before', marksPeriod(C) === tableMax && !('declared' in S.dash));
  check('Q-038: a declaration\'s matrix needs the declared dash\'s whole visible pattern (19), not its trailing gap (Julian, 2026-11-02)', marksPeriod(E) === visible);
  const { provList, NODE_KINDS } = await import('../design/prototype/declared.js');
  check('Q-038: a declaration\'s key names declared first; a crawl\'s key is the five it always showed', provList(E)[0] === 'declared' && JSON.stringify(provList(C)) === JSON.stringify(['static', 'config', 'runtime', 'annotated', 'inferred']));
  check('Q-038: the key has words for block and slot', !!NODE_KINDS.block && !!NODE_KINDS.slot);
  const pair = E.sections.find((x) => E.parentOf[x]);
  render(container, E, { view: 'design', stage: 2, settings: {}, zoom: { k: 4, x: 0, y: 0 }, matrix: { a: pair } });
  const big = svg.innerHTML;
  check('Q-038: zoomed in, a declaration\'s matrix marks carry the declared dash', big.includes(`stroke-dasharray:${D}`));
  // Between the two periods a declared mark is too short for one whole dash: it folds into a count, where a crawl's mark
  // of the same length still reads. Marks are the <line data-edge> in a cell.
  const { MX } = await import('../design/prototype/matrix.js');
  const between = (tableMax + visible) / 2 / (MX.cell - 2 * MX.inset);
  render(container, E, { view: 'design', stage: 2, settings: {}, zoom: { k: between, x: 0, y: 0 }, matrix: { a: pair } });
  check('Q-038: a matrix mark too short for the declared dash folds into a count', !/<line\b[^>]*data-edge=/.test(svg.innerHTML) && /<line\b[^>]*data-edge=/.test(big));
  // The stress case built for the matrix: its top-left cells hold marks in view at this zoom.
  const M = snap('design/prototype/snapshots/stress/edge-matrix/');
  const read = M.sections.some((x) => { render(container, M, { view: 'design', stage: 2, settings: {}, zoom: { k: between, x: 0, y: 0 }, matrix: { a: x } }); return /<line\b[^>]*data-edge=/.test(svg.innerHTML); });
  check('Q-038: a crawl\'s mark of that length still reads', read);
}

// Q-040: a bundle of mixed provenance takes its least-trusted edge's dash and counts each provenance. The plant is the
// case the critic named: one overlay-style `inferred` edge folded with declared ones, on a graph with no crawled edge.
// Before Q-040 this bundle drew solid (`static`). Read off the drawn markup.
{
  const { SPECS } = await import('../design/prototype/specs.js');
  const { SPEC: S, TRUST, leastTrusted, MIXED_NOTE } = await import('../design/prototype/render.js');
  const dir = 'design/prototype/snapshots/engine2-structure/', D = SPECS.edge.dashes.declared;
  check('Q-040: the order of trust is Julian\'s (2026-11-06), least trusted first', JSON.stringify(TRUST) === JSON.stringify(['inferred', 'annotated', 'runtime', 'declared', 'config', 'static']));
  check('Q-040: every provenance\'s least-trusted partner is itself or below it', TRUST.every((p, i) => TRUST.slice(i).every((q) => leastTrusted([p, q]) === p)));
  // Keys are written through esc(): a section key holds '>'.
  const attr = (key) => key.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const tagOf = (html, key) => (html.match(new RegExp(`<path data-bundle="${attr(key).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>(?:<title>[^<]*</title>)?`)) || [''])[0];
  for (const k of [0.5, 0.2]) { // 0.2: the overview's weighted bundle lines are drawn by another path
    const state = { view: 'design', stage: 2, settings: {}, zoom: { k, x: 0, y: 0 } };
    const map = render(container, snap(dir), state);
    const held = {}; Object.entries(map.edges).forEach(([id, m]) => { if (m.via === 'folded' && m.bundle && svg.innerHTML.includes(`<path data-bundle="${attr(m.bundle)}"`)) (held[m.bundle] = held[m.bundle] || []).push(id); });
    const key = Object.keys(held).sort().find((x) => held[x].length >= 2);
    if (!key) { check(`Q-040 at ${k}: engine2 has a bundle of two or more to plant in`, false); continue; }
    const plant = held[key].sort()[0];
    const mixed = snap(dir, (raw) => { raw.graph.edges.find((e) => e.id === plant).provenance = 'inferred'; return raw; });
    const m2 = render(container, mixed, state), tag = tagOf(svg.innerHTML, key), n = held[key].length;
    check(`Q-040 at ${k}: a declared bundle holding one inferred edge takes the inferred dash, not solid${tag ? '' : ' — bundle not drawn'}`, tag.includes(`stroke-dasharray:${S.dash.inferred}`));
    check(`Q-040 at ${k}: its tooltip counts each provenance, adding up to the bundle (${n})`, tag.includes(`1 inferred · ${n - 1} declared`));
    check(`Q-040 at ${k}: the meter still balances`, conserve(mixed, state, m2).status !== 'broken');
    const pills = [...svg.innerHTML.matchAll(/<g data-bundle="[^"]*"[^>]*>[\s\S]*?<\/g>/g)].map((m) => m[0]).filter((t) => t.includes(`data-bundle="${attr(key)}"`));
    // At 0.2 only each box's heaviest line keeps a pill; at 0.5 every bundle has one.
    check(`Q-040 at ${k}: its pill's tooltip says what it is drawn as, with the counts`, (k === 0.2 && pills.length === 0) || pills.some((t) => t.includes(`drawn as inferred: 1 inferred · ${n - 1} declared`)));
    // runtime's dash is dots only with a round cap (critic H1): a butt cap draws 0.1 px dashes, nearly no ink.
    const rt = snap(dir, (raw) => { raw.graph.edges.find((e) => e.id === plant).provenance = 'runtime'; return raw; });
    render(container, rt, state);
    const rtag = tagOf(svg.innerHTML, key);
    check(`Q-040 at ${k}: a bundle whose weakest edge is runtime draws runtime's dots, round-capped`, rtag.includes(`stroke-dasharray:${S.dash.runtime}`) && rtag.includes('stroke-linecap:round'));
    render(container, snap(dir), state);
    check(`Q-040 at ${k}: the same bundle unplanted keeps the declared dash`, tagOf(svg.innerHTML, key).includes(`stroke-dasharray:${D}`));
  }
  // The crawl case of criterion 4: HORDE's crawl folds config with static, which now draws as config.
  {
    const state = { view: 'design', stage: 2, settings: {}, zoom: { k: 1, x: 0, y: 0 } };
    render(container, snap('design/prototype/snapshots/horde-crawl/'), state);
    const tags = [...svg.innerHTML.matchAll(/<path data-bundle="[^"]*"[^>]*><title>[^<]*<\/title>/g)].map((m) => m[0]);
    const mixed = tags.filter((t) => /\d+ config · \d+ static/.test(t));
    check(`Q-040: HORDE's crawl bundles of config and static take the config dash (${mixed.length})`, mixed.length > 0 && mixed.every((t) => t.includes(`stroke-dasharray:${S.dash.config}`)));
    const statics = tags.filter((t) => /folded · \d+ static</.test(t));
    check(`Q-040: HORDE's one-provenance static bundles stay solid (${statics.length})`, statics.length > 0 && statics.every((t) => t.includes('stroke-dasharray:none')));
  }
  const page = readFileSync('design/prototype/index.html', 'utf8'), legendFn = page.slice(page.indexOf('function legend('), page.indexOf('$(\'legend\').onclick'));
  check('Q-040: the Flow and Design key says a mixed bundle is drawn as its least-trusted edge', /least-trusted/.test(MIXED_NOTE) && (legendFn.match(/\$\{MIXED_NOTE\}/g) || []).length === 1 && /strip\(mix\)/.test(legendFn));
}

// Every inline script in the viewers' HTML parses (Q-028: a template-literal slip broke the whole viewer while every
// other test, which imports only the .js modules, stayed green). Module scripts are checked as modules.
{
  const { spawnSync } = await import('node:child_process'), { mkdtempSync, writeFileSync: wf, rmSync } = await import('node:fs'), { join } = await import('node:path'), { tmpdir } = await import('node:os');
  const t = mkdtempSync(join(tmpdir(), 'loupe-pages-')), bad = [];
  let n = 0;
  try {
    for (const page of ['design/prototype/index.html', 'viewer/index.html', 'docs/plan-map.html', 'docs/horde-demo.html', 'prototype/index.html']) {
      let html; try { html = readFileSync(page, 'utf8'); } catch { continue; }
      for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
        if (/\ssrc=/.test(m[1] || '') || !m[2].trim()) continue;
        const f = join(t, `s${n++}.${/type=["']module["']/.test(m[1] || '') ? 'mjs' : 'cjs'}`);
        wf(f, m[2]);
        const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
        if (r.status !== 0) bad.push(`${page}: ${(r.stderr.split('\n').find((l) => /Error/.test(l)) || 'does not parse').trim()}`);
      }
    }
  } finally { rmSync(t, { recursive: true, force: true }); }
  check(`every inline script in the viewer pages parses (${n} scripts)${bad.length ? ' — ' + bad.join(' | ') : ''}`, bad.length === 0 && n > 0);
}

// ---- A declaration graph (schema 0.4, Q-015): Flow and Design at every zoom, a matrix, an isolate; no lens (the control is
// hidden on a declaration, so none is swept). Blocks and slots have no path: nothing may print "undefined".
{
  const E = snap('design/prototype/snapshots/engine2-structure/');
  const bad = [];
  const run = (what, state) => {
    try {
      const map = render(container, E, { stage: 2, settings: {}, zoom: { auto: true }, ...state });
      const c = conserve(E, state, map);
      if (c.status === 'broken') bad.push(`${what}: ${c.unaccounted.slice(0, 2).join(', ')}`);
      if (/undefined|NaN/.test(svg.innerHTML)) bad.push(`${what}: the markup says ${(/undefined|NaN/.exec(svg.innerHTML))[0]}`);
    } catch (e) { bad.push(`${what}: threw ${e.message}`); }
  };
  for (const view of ['flow', 'design']) for (const zoom of ZOOMS) run(`${view} ${JSON.stringify(zoom)}`, { view, zoom });
  const top = E.sections.find((s) => !E.parentOf[s]), inner = E.sections.find((s) => E.parentOf[s]);
  run('matrix of a section', { view: 'design', matrix: { a: top } });
  run('matrix of two sections', { view: 'design', matrix: { a: top, b: inner } });
  run('isolate a section', { view: 'design', isolate: inner });
  check(`engine2 structure (declaration graph): Flow and Design render and balance at every level of detail, plus a matrix and an isolate, with no "undefined" in the markup${bad.length ? ' — ' + bad.join(' | ') : ''}`, bad.length === 0);
  const { kindStyle } = await import('../design/prototype/render.js');
  const bs = kindStyle({ kind: 'block' }), ss = kindStyle({ kind: 'slot' });
  check('a slot does not look built: it takes the gap dash a block does not, and says so', ss.dash !== bs.dash && ss.dash === (await import('../design/prototype/render.js')).SPEC.dash.gap && /reserved/.test(ss.title) && !/not built/.test(bs.title));
  // The panels' pure parts (index.html is an inline script and cannot be imported): stage 1 of a declaration states the
  // declaration, not a crawler (it threw on graph.crawler); no name or word is blank; the declared words reach the panels.
  const D = await import('../design/prototype/declared.js');
  let h1 = '', err = null; try { h1 = D.declarationStageHtml(E); } catch (e) { err = e; }
  const decl = E.graph.declaration;
  check('stage 1 of a declaration graph does not throw, and states its format, declaration path, blob, spec, commit and counts', !err && [decl.format, decl.path, decl.blob.slice(0, 7), decl.spec.path, E.graph.source.commit.slice(0, 7), 'items'].every((x) => h1.includes(x)) && !/undefined|crawler/i.test(h1), err && err.message);
  check('stage 2 says the adapter restated the declaration, not that an agent composed the view', /adapter restated/.test(D.viewSentence(E)) && !/structure agent composed/.test(D.viewSentence(E)) && /structure agent composed/.test(D.viewSentence(snap('schema/examples/horde-sample/'))));
  const blk = E.nodes[E.nodeIds.find((id) => E.nodes[id].declared.multiplicity)], edge = E.edges[0];
  check('the node panel carries declared label, scope, multiplicity and cites; the edge panel its label and cites and its declared id in evidence', [blk.declared.label, blk.declared.scope, blk.declared.multiplicity, blk.declared.cites[0]].every((x) => D.declaredNodeHtml(blk).includes(x.replace(/&/g, '&amp;').replace(/`/g, '`'))) && D.declaredEdgeHtml(edge).includes(edge.declared.cites[0]) && D.evidenceNote(edge.evidence[0]).includes(edge.evidence[0].id));
  check('names: a declared node is named by its declared id, an edge from the declaration is "declared" not "crawled", a block is a "block"', E.nodeIds.every((id) => D.nodeName(E.nodes[id]) === E.nodes[id].declared.id && D.nounOf(E.nodes[id]) !== 'file') && E.edges.every((e) => D.edgeOrigin(e) === 'declared') && D.edgeOrigin({ origin: 'graph', provenance: 'static' }) === 'crawled' && D.edgeOrigin({ origin: 'overlay', provenance: 'inferred' }) === 'overlay');
  // Code actions on a declared block say why there is nothing to open.
  const { codeTarget } = await import('../design/prototype/code.js');
  check('a declared block has no code to open: "a declared block, not a file"', codeTarget(E, { type: 'node', id: E.nodeIds[0] }).why === 'a declared block, not a file');
}

// Q-050: sections and files pack side by side, so nothing but the packing keeps them apart. Every nested section and every
// file sits inside its section, and no two siblings touch. The first cut overlapped nested sections and every suite passed.
{
  const { readdirSync, existsSync } = await import('node:fs'), { layout: lay } = await import('../design/prototype/layout.js');
  const { indexSnapshot: idx } = await import('../design/prototype/snapshot.js');
  const root = 'design/prototype/snapshots/', dirs = [...readdirSync(root), ...readdirSync(root + 'stress').map((d) => 'stress/' + d)].filter((d) => existsSync(root + d + '/view.json'));
  const rd = (d, f) => (existsSync(root + d + '/' + f) ? JSON.parse(readFileSync(root + d + '/' + f, 'utf8')) : null);
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const within = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  const faults = (P, data) => {
    const boxes = {}, bad = []; let n = 0;
    const put = (sec, id, r) => { if (r && P.sections[sec]) (boxes[sec] = boxes[sec] || []).push({ id, ...r }); };
    Object.keys(P.sections).forEach((s) => put(data.parentOf[s], s, P.sections[s]));
    Object.entries(P.nodes).forEach(([id, r]) => { if (data.home[id]) put(data.home[id], id, r); });
    Object.entries(P.folds).forEach(([id, f]) => put(f.lane ? data.home[f.members[0]] : id, '+' + id, f));
    for (const [sec, bs] of Object.entries(boxes)) bs.forEach((a, i) => {
      n++; if (!within(a, P.sections[sec])) bad.push(`${a.id} leaves ${sec}`);
      for (let j = i + 1; j < bs.length; j++) if (hit(a, bs[j])) bad.push(`${a.id} overlaps ${bs[j].id}`);
    });
    return { bad, n };
  };
  let n = 0, plant = null; const bad = [], slim = [];
  for (const d of dirs) {
    const graph = rd(d, 'graph.json'), view = rd(d, 'view.json'); if (!graph || !graph.nodes) continue;
    const data = idx({ graph, view, overlay: rd(d, 'overlay.json'), stages: null, diff: null, hashes: {} });
    const every = data.sections.filter((s) => (data.children[s] || []).length);
    const bused = new Set(data.order.filter((id) => data.elements[id].primitive === 'bus').flatMap((id) => data.elements[id].edges).flatMap((e) => (data.edgeById[e] ? [data.edgeById[e].src, data.edgeById[e].dst] : [])));
    for (const st of [{}, { unfolded: data.sections }, { collapsed: data.sections.filter((s) => data.parentOf[s]) }, ...every.map((isolate) => ({ isolate }))]) {
      const P = lay(data, { view: 'design', settings: {}, ...st }), f = faults(P, data);
      n += f.n; f.bad.slice(0, 3).forEach((b) => bad.push(`${d} ${JSON.stringify(st).slice(0, 40)}: ${b}`));
      if (d === 'horde-demo' && !Object.keys(st).length) {
        every.filter((s) => !data.parentOf[s]).forEach((s) => { const r = P.sections[s]; if (r.w < r.h && !data.descendants(s).some((x) => data.elements[x].members.some((m) => bused.has(m)))) slim.push(s); });
        const k = every.find((s) => data.children[s].length > 1), [a, b] = data.children[k];
        P.sections[b] = { ...P.sections[a] }; plant = faults(P, data).bad.length;
      }
    }
  }
  check(`Q-050: nested sections and files stay inside their section and never overlap (${n} boxes)${bad.slice(0, 4).map((b) => ' — ' + b).join('')}`, n > 5000 && !bad.length);
  check('Q-050: plant caught: one nested section put on top of its sibling', plant > 0);
  check(`Q-050: on horde-demo no top-level section with subsections is taller than wide, save where a bus keeps its files in one column${slim.map((s) => ' — ' + s).join('')}`, plant !== null && !slim.length);
}

// Q-050 (Julian, 2026-12-26: "fix the preset bus and the crossing lines"): zoomed in, no line, bus tap or bus exit is drawn
// through a file, on every snapshot, whole and with each top-level section on its own. Read off the drawn paths. Before
// the router, 148 of horde 2's 231 lines ran through one.
{
  const { readdirSync, existsSync } = await import('node:fs'), { pathSegs, segIn } = await import('./path-segs.mjs');
  const { indexSnapshot: idx } = await import('../design/prototype/snapshot.js'), { conserve: meter } = await import('../design/prototype/standins.js');
  const root = 'design/prototype/snapshots/', dirs = [...readdirSync(root), ...readdirSync(root + 'stress').map((d) => 'stress/' + d)].filter((d) => existsSync(root + d + '/view.json'));
  const rd = (d, f) => (existsSync(root + d + '/' + f) ? JSON.parse(readFileSync(root + d + '/' + f, 'utf8')) : null);
  const S = (r, z) => ({ x: r.x * z.k + z.x, y: r.y * z.k + z.y, w: r.w * z.k, h: r.h * z.k });
  const crossing = (html, D, z) => {
    const files = Object.entries(D.nodes).map(([id, r]) => ({ id, ...S(r, z) })), bad = []; let n = 0;
    const lines = [...html.matchAll(/<path data-(?:edge|bundle|exit-of)="([^"]*)"[^>]*? d="([^"]*)"/g)].map((m) => [m[1], [m[2]]]);
    html.split('<g data-holds="m:').slice(1).forEach((g) => lines.push(['m:' + g.split('"')[0], [...g.split('<circle')[0].matchAll(/ d="([^"]*)"/g)].map((m) => m[1])]));
    lines.forEach(([id, ds]) => { n++; const segs = ds.flatMap(pathSegs), f = files.find((r) => segs.some((s) => segIn(s, r))); if (f) bad.push(`${id} through ${f.id}`); });
    return { n, bad };
  };
  let n = 0, frames = 0, planted = null; const bad = [], broken = [], moved = [];
  for (const d of dirs) {
    const graph = rd(d, 'graph.json'), view = rd(d, 'view.json'); if (!graph || !graph.nodes) continue;
    const data = idx({ graph, view, overlay: rd(d, 'overlay.json'), stages: null, diff: null, hashes: {} });
    for (const isolate of [null, ...data.sections.filter((s) => !data.parentOf[s] && !d.startsWith('stress/'))]) for (const k of isolate ? [0.7, 0.4] : [1, 0.45]) {
      const st = { view: 'design', stage: 2, settings: {}, zoom: { k, x: 0, y: 0 }, isolate }, map = render(container, data, st), html = svg.innerHTML, c = crossing(html, map.layout, map.zoom);
      n += c.n; frames++; c.bad.slice(0, 2).forEach((b) => bad.push(`${d} ${isolate || 'whole'} ${k}: ${b}`));
      const m = meter(data, st, map); if (m.status !== 'balanced') broken.push(`${d} ${isolate || 'whole'} ${k}: ${m.status}`);
      if (d === 'horde-demo' && isolate === 'sec:horde2' && k === 0.7) {
        // A file put on a drawn line must be caught; and the same view drawn again after others, panned, must not move a line.
        const real = Object.keys(map.layout.nodes)[5], r = map.layout.nodes[real], z = map.zoom, line = /<path data-edge="[^"]*" d="([^"]*)"/.exec(html), s = pathSegs(line[1])[Math.floor(pathSegs(line[1]).length / 2)];
        planted = crossing(html, { nodes: { ...map.layout.nodes, plant: { x: ((s[0] + s[2]) / 2 - z.x) / z.k - r.w / 2, y: ((s[1] + s[3]) / 2 - z.y) / z.k - r.h / 2, w: r.w, h: r.h } } }, z).bad.length;
        const a = pathEnds(html, 0, 0);
        render(container, data, { ...st, zoom: { k: 0.9, x: 0, y: 0 } }); render(container, data, { ...st, zoom: { k, x: 37, y: -11 } });
        const b = pathEnds(svg.innerHTML, 37, -11); a.forEach((p, i) => { if (!b[i] || p.some((v, j) => Math.abs(v - b[i][j]) > 0.35)) moved.push(i); });
        if (a.length !== b.length || a.length < 100) moved.push('count');
      }
    }
  }
  function pathEnds(h, dx, dy) { return [...h.matchAll(/<path data-(?:edge|bundle)="[^"]*"[^>]*? d="([^"]*)"/g)].map((q) => pathSegs(q[1]).flatMap((g) => g.map((v, i) => v - (i % 2 ? dy : dx)))); }
  check(`Q-050: zoomed in, no line, tap or bus exit runs through a file (${n} lines, ${frames} frames)${bad.slice(0, 4).map((b) => ' — ' + b).join('')}`, n > 10000 && !bad.length);
  check(`Q-050: every edge still accounted for in those frames${broken.slice(0, 3).map((b) => ' — ' + b).join('')}`, !broken.length);
  check('Q-050: plant caught: a file put across a drawn line', planted > 0);
  check(`Q-050: a line keeps its way when the map is panned, whatever was drawn in between${moved.slice(0, 3).map((b) => ' — ' + b).join('')}`, !moved.length);
  const demo = idx({ graph: rd('horde-demo', 'graph.json'), view: rd('horde-demo', 'view.json'), overlay: rd('horde-demo', 'overlay.json'), stages: null, diff: null, hashes: {} });
  const D = render(container, demo, { view: 'design', stage: 2, settings: {}, zoom: { k: 1, x: 0, y: 0 } }).layout, p = D.sections['sec:legacy-presets'], l = D.sections['sec:legacy'], rail = D.rails['bus:presets-embed'];
  const top = Math.min(...demo.elements['sec:legacy-presets'].members.filter((m) => D.nodes[m]).map((m) => D.nodes[m].y));
  check(`Q-050: the preset bus runs across the top of its own files, and Factory presets and Legacy plugin are wider than tall (${Math.round(p.w)} × ${Math.round(p.h)}, ${Math.round(l.w)} × ${Math.round(l.h)})`,
    rail.o === 'h' && rail.y > p.y && rail.y < top && p.w > p.h && l.w > l.h);
  // Its name covers no count: not its own taps' (it did at 45%) nor any line's.
  const over = [];
  for (const isolate of [null, 'sec:legacy']) for (const k of [1, 0.7, 0.45, 0.35]) {
    render(container, demo, { view: 'design', stage: 2, settings: {}, isolate, zoom: { k, x: 0, y: 0 } });
    const h = svg.innerHTML, box = (m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }), R4 = '<rect x="([\\d.-]+)" y="([\\d.-]+)" width="([\\d.]+)" height="([\\d.]+)"';
    const name = new RegExp('data-el="bus:presets-embed" data-bus-count="45"[^>]*>(?:<title>[^<]*</title>)?' + R4).exec(h), counts = [...h.matchAll(new RegExp('(?:data-taps="\\d+"[^>]*/>|<g data-bundle="[^"]*" data-count="\\d+"[^>]*>)<g >(?:<title>[^<]*</title>)?' + R4, 'g'))].map(box);
    if (!name || counts.length < 10) { over.push(`${isolate} ${k}: name ${!!name}, ${counts.length} counts read`); continue; }
    const b = box(name), c = counts.filter((q) => q.x < b.x + b.w && b.x < q.x + q.w && q.y < b.y + b.h && b.y < q.y + q.h); if (c.length) over.push(`${isolate} ${k}: ${c.length}`);
  }
  check(`Q-050: the preset bus's name covers no count${over.map((b) => ' — ' + b).join('')}`, !over.length);
}

// Q-050, after its critic: the shared bars must keep off files too, and in the states one click makes. Rails, merged taps
// and collector bars are read with the lines; sections are folded, unfolded and collapsed one at a time (every fifth, to
// keep this under half a minute; the critic's full sweep of 158 states is in the trace). A line must also stay in sight:
// one hidden under a later line for most of its length is an edge no one can see, though the meter counts it.
{
  const { existsSync } = await import('node:fs'), { pathSegs, segIn } = await import('./path-segs.mjs'), { indexSnapshot: idx } = await import('../design/prototype/snapshot.js'), { conserve: meter } = await import('../design/prototype/standins.js');
  const root = 'design/prototype/snapshots/horde-demo/', rd = (f) => (existsSync(root + f) ? JSON.parse(readFileSync(root + f, 'utf8')) : null);
  const data = idx({ graph: rd('graph.json'), view: rd('view.json'), overlay: rd('overlay.json'), stages: null, diff: null, hashes: {} });
  const S = (r, z) => ({ x: r.x * z.k + z.x, y: r.y * z.k + z.y, w: r.w * z.k, h: r.h * z.k });
  const drawn = (html) => {
    const out = [...html.matchAll(/<path data-(edge|bundle|exit-of)="([^"]*)"([^>]*?) d="([^"]*)"([^>]*)>/g)].map((m) => ({ t: m[1], id: m[2], ds: [m[4]], look: ((m[3] + m[5]).match(/stroke:[^;"]*|stroke-dasharray:[^;"]*/g) || []).join() }));
    html.split('<g data-holds="m:').slice(1).forEach((g) => out.push({ t: 'tap', id: g.split('"')[0], ds: [...g.split('<circle')[0].matchAll(/ d="([^"]*)"/g)].map((m) => m[1]) }));
    // Q-052: the lines several edges share, and the turns they make together.
    out.push(...[...html.matchAll(/<path data-holds="(g:[^"]*)" data-merged="." d="([^"]*)"/g)].map((m) => ({ t: 'shared', id: m[1], ds: [m[2]] })), ...[...html.matchAll(/<path data-merged-turn="\d+" d="([^"]*)"/g)].map((m) => ({ t: 'shared', id: 'turn', ds: [m[1]] })));
    html.split('<g data-holds="c:').slice(1).forEach((g) => { const l = /<line x1="([^"]*)" x2="([^"]*)" y1="([^"]*)" y2="([^"]*)"/.exec(g); out.push({ t: 'bar', id: g.split('"')[0], ds: [`M${l[1]} ${l[3]}L${l[2]} ${l[4]}`] }); });
    return out;
  };
  const through = (lines, map) => {
    const D = map.layout, z = map.zoom, bad = [];
    const solid = [...Object.entries(D.nodes), ...Object.entries(D.folds), ...Object.entries(D.plates), ...Object.entries(D.sections).filter(([, s]) => s.collapsed)].map(([id, r]) => ({ id, ...S(r, z) }));
    const all = [...lines, ...Object.entries(D.rails).map(([id, R]) => { const a = S({ x: R.o === 'v' ? R.x : R.x1, y: R.o === 'v' ? R.y1 : R.y, w: R.o === 'v' ? 0 : R.x2 - R.x1, h: R.o === 'v' ? R.y2 - R.y1 : 0 }, z); return { t: 'rail', id, ds: [`M${a.x} ${a.y}L${a.x + a.w} ${a.y + a.h}`] }; })];
    all.forEach((l) => {
      const segs = l.ds.flatMap(pathSegs), xs = segs.flatMap((s) => [s[0], s[2]]), ys = segs.flatMap((s) => [s[1], s[3]]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const f = solid.find((r) => r.x < x1 + 1 && r.x + r.w > x0 - 1 && r.y < y1 + 1 && r.y + r.h > y0 - 1 && segs.some((s) => segIn(s, r))); if (f) bad.push(`${l.t} ${l.id} through ${f.id}`);
    });
    return { n: all.length, bad };
  };
  // Lines hidden for more than half their length by lines drawn later: straight runs at the same place, to 0.1 px.
  const hidden = (lines) => {
    const by = new Map(), L = lines.filter((l) => l.t === 'edge' || l.t === 'bundle' || l.t === 'shared'), runs = L.map((l, i) => l.ds.flatMap(pathSegs).map(([x0, y0, x1, y1]) => {
      const v = Math.abs(x0 - x1) < 0.01, h = Math.abs(y0 - y1) < 0.01, s = { i, len: Math.hypot(x1 - x0, y1 - y0) }; if (v === h) return s;
      Object.assign(s, { key: (v ? 'v' : 'h') + Math.round((v ? x0 : y0) * 10), lo: v ? Math.min(y0, y1) : Math.min(x0, x1), hi: v ? Math.max(y0, y1) : Math.max(x0, x1) }); (by.get(s.key) || by.set(s.key, []).get(s.key)).push(s); return s;
    }));
    return L.filter((l, i) => {
      if (l.t === 'shared') return false; // it covers, and says what it holds
      let len = 0, under = 0;
      runs[i].forEach((s) => { len += s.len; if (!s.key) return; let end = -Infinity; by.get(s.key).filter((q) => q.i > i && q.hi > s.lo && q.lo < s.hi).map((q) => [Math.max(q.lo, s.lo), Math.min(q.hi, s.hi)]).sort((a, b) => a[0] - b[0]).forEach(([p, q]) => { if (q > end) { under += q - Math.max(p, end); end = q; } }); });
      return len > 100 && under / len > 0.5;
    }).length;
  };
  const cases = data.sections.filter((_, i) => i % 5 === 0).flatMap((s, i) => [i % 2 ? { unfolded: [s], k: 1 } : { collapsed: [s], k: 0.7 }]);
  cases.push({ unfolded: ['sec:chk-cores'], k: 1 }, ...[0.33, 0.36, 0.39, 0.6, 1].map((k) => ({ k })), { isolate: 'sec:checks', collapsed: data.sections.filter((s, i) => data.parentOf[s] && i % 2), k: 0.8 });
  let n = 0, planted = 0; const bad = [], broken = [], buried = [];
  for (const { k, ...c } of cases) {
    const st = { view: 'design', stage: 2, settings: {}, zoom: { k, x: 0, y: 0 }, ...c }, map = render(container, data, st), lines = drawn(svg.innerHTML), r = through(lines, map), name = JSON.stringify({ ...c, k }).slice(0, 60);
    n += r.n; r.bad.slice(0, 2).forEach((b) => bad.push(`${name}: ${b}`)); if (meter(data, st, map).status !== 'balanced') broken.push(name);
    if (!Object.keys(c).length && k >= 0.6) {
      const h = hidden(lines), all = lines.filter((l) => l.t === 'edge' || l.t === 'bundle'); buried.push([h, all.length]);
      if (k === 1) { const long = all.filter((l) => l.ds.flatMap(pathSegs).reduce((t, q) => t + Math.hypot(q[2] - q[0], q[3] - q[1]), 0) > 100); // Q-052: a line's own parts can be shorter than the check looks at
        planted = hidden([...lines, ...long.slice(0, 50).map((l) => ({ ...l }))]) - h; const R = Object.values(map.layout.rails).find((q) => q.o === 'v'); map.layout.nodes.plant = { x: R.x - 9, y: (R.y1 + R.y2) / 2, w: 18, h: 20 }; if (!through(lines, map).bad.some((b) => b.startsWith('rail'))) planted = -1; delete map.layout.nodes.plant; }
    }
  }
  check(`Q-050: no line, rail, tap or collector bar runs through a file, fold row or closed box, folded, unfolded, collapsed or zoomed out (${n} in ${cases.length} states)${bad.slice(0, 4).map((b) => ' — ' + b).join('')}`, n > 20000 && !bad.length);
  check(`Q-050: every edge accounted for in those states${broken.slice(0, 3).map((b) => ' — ' + b).join('')}`, !broken.length);
  check(`Q-050: fewer than 1 line in 100 is mostly hidden under others on the whole of HORDE (${buried.map((b) => b.join(' of ')).join(', ')})`, buried.length === 2 && buried.every(([h, all]) => all > 1500 && h < all / 100));
  check(`Q-050: plants caught: 50 lines drawn over, and a file put on a rail (${planted})`, planted > 20);

  // A merged tap's count stays readable: no ×N pill on it (critic H4: a ×2 covered the presets' 45).
  const R = '<rect x="([\\d.-]+)" y="([\\d.-]+)" width="([\\d.]+)" height="([\\d.]+)"', box = (m) => ({ x: +m[0], y: +m[1], w: +m[2], h: +m[3] }), hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  let counts = 0, pills = 0; const over = [];
  for (const [isolate, zoom] of [['sec:legacy', { auto: true }], ['sec:legacy', { k: 0.45, x: 0, y: 0 }], ['sec:legacy', { k: 0.7, x: 0, y: 0 }], [null, { k: 0.6, x: 0, y: 0 }]]) {
    render(container, data, { view: 'design', stage: 2, settings: {}, zoom, isolate }); const h = svg.innerHTML;
    const taps = [...h.matchAll(new RegExp(`data-taps="(\\d+)"[^>]*/><g >(?:<title>[^<]*</title>)?${R}`, 'g'))], ps = [...h.matchAll(new RegExp(`<g data-bundle="([^"]*)" data-count="\\d+"[^>]*><g >(?:<title>[^<]*</title>)?${R}`, 'g'))];
    counts += taps.length; pills += ps.length; taps.forEach((t) => ps.forEach((p) => { if (hit(box(t.slice(2)), box(p.slice(2)))) over.push(`${t[1]} under ${p[1]}`); }));
  }
  check(`Q-050: no ×N pill covers a merged tap's count (${counts} counts, ${pills} pills)${over.slice(0, 3).map((b) => ' — ' + b).join('')}`, counts >= 9 && pills > 100 && !over.length);

  // A bus's target that is not among its section's files (a hub drawn in the centre, or a file outside the lens) gets no
  // place there: it left an empty cell, arrows at nothing, and pushed a file out of the section (critic H2).
  const mk = (hub, prov) => {
    const nodes = [], edges = [], N = (p) => { nodes.push({ id: 'file:' + p, kind: 'file', path: p }); return 'file:' + p; }, dst = N('src/gen/bank.cpp'), src = Array.from({ length: 24 }, (_, i) => N(`presets/p${i}.h`)), main = N('src/a.cpp');
    const E = (s, d, p) => { const id = 'e:' + edges.length; edges.push({ id, src: s, dst: d, kind: 'include', provenance: p, evidence: [] }); return id; }, bus = src.map((s) => E(s, dst, prov)); src.forEach((s) => E(main, s, 'static'));
    const elements = [{ id: 'sec:top', primitive: 'section', label: 'Top', members: [main] }, { id: 'sec:in', primitive: 'section', label: 'Presets', parent: 'sec:top', members: [...src, dst] }, { id: 'bus:x', primitive: 'bus', label: 'Presets bus', edges: bus, contract: { dst, signature: 'sig' } }];
    if (hub) elements.push({ id: 'hub:d', primitive: 'hub', node: dst, label: 'hub', claim: '' }, { id: 'band:b', primitive: 'band', label: 'b', claim: '', levels: [{ label: 'L1', members: ['sec:top'] }] });
    return idx({ graph: { nodes, edges }, view: { elements, settings: {} }, overlay: null, stages: null, diff: null, hashes: {} });
  };
  const strays = (d, st) => { const D = render(container, d, { view: 'design', stage: 2, settings: {}, zoom: { k: 1, x: 0, y: 0 }, ...st }).layout, s = D.sections['sec:in']; return { strip: !!(D.rails['bus:x'] && D.rails['bus:x'].inside), out: Object.entries(D.nodes).filter(([i, r]) => /presets/.test(i) && (r.x + r.w > s.x + s.w || r.y + r.h > s.y + s.h)).length }; };
  const plain = strays(mk(false, 'static'), {}), centred = strays(mk(true, 'static'), { settings: { hubPlacement: 'center' } }), lens = strays(mk(false, 'runtime'), { lens: 'operational' });
  check(`Q-050: a bus runs inside a section only when its target is drawn there (${JSON.stringify({ plain, centred, lens })})`, plain.strip && !centred.strip && !lens.strip && !plain.out && !centred.out && !lens.out);
}

console.log(failed ? `${failed} failed` : 'all render cases behave');
process.exit(failed ? 1 : 0);
