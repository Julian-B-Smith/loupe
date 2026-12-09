#!/usr/bin/env node
// Loupe snapshot checker. Deterministic, no network, no clock.
// Usage: node tools/loupe-check.mjs <snapshot dir containing graph.json, overlay.json, view.json>
// Exit 0 = clean, 1 = errors. Schema validation runs when the `ajv` package is installed.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { canonicalGraph, canonicalDoc, sha256, edgeId } from './canon.mjs';
// V9 runs the viewer's own layout (pure: no DOM, no clock) so the no-overlap rule blocks an agent's view.json edit
// deterministically, not only when someone opens the viewer (ROADMAP Q-010, decided 2026-10-16).
import { indexSnapshot } from '../design/prototype/snapshot.js';
import { layout } from '../design/prototype/layout.js';
const require = createRequire(import.meta.url);

export function check(dir, { schemaDir } = {}) {
  const errors = [], notes = [];
  // `loupe.graph/X.Y[.Z]` as numbers; anything else (a draft, a typo) is no version and passes no `at least`.
  const versionAtLeast = (schema, min) => {
    const m = /^loupe\.graph\/(\d+)\.(\d+)(?:\.(\d+))?$/.exec(schema || '');
    if (!m) return false;
    const v = [+m[1], +m[2], +(m[3] || 0)];
    for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] > min[i];
    return true;
  };
  const err = (code, msg) => errors.push(`${code} ${msg}`);
  const read = (f) => readFileSync(join(dir, f), 'utf8');
  const gText = read('graph.json'), oText = read('overlay.json'), vText = read('view.json');
  const G = JSON.parse(gText), O = JSON.parse(oText), V = JSON.parse(vText);

  // ---- schema (optional dependency)
  if (schemaDir) {
    // Only a missing ajv may skip validation (and ./verify makes that note fatal, DECISIONS H2). A schema that fails
    // to compile is an error: catching it here once reported "install ajv", hiding a broken schema.
    let Ajv = null;
    try { Ajv = require('ajv'); } catch { notes.push('schema validation skipped (install ajv to enable)'); }
    if (Ajv) {
      const ajv = new Ajv({ strict: false, allErrors: true });
      for (const [name, doc] of [['graph', G], ['overlay', O], ['view', V]]) {
        let validate;
        try { validate = ajv.compile(JSON.parse(readFileSync(join(schemaDir, `${name}.schema.json`), 'utf8'))); }
        catch (e) { err('S0', `${name}.schema.json does not compile: ${e.message}`); continue; }
        if (!validate(doc)) for (const e of validate.errors.slice(0, 10)) err('S1', `${name}${e.instancePath} ${e.message}`);
      }
    }
  }

  // ---- graph: canonical, ids, references
  if (canonicalGraph(G) !== gText) err('G1', 'graph.json is not in canonical form');
  const gHash = sha256(gText);
  const nodes = new Map();
  for (const n of G.nodes) {
    if (nodes.has(n.id)) err('G2', `duplicate node ${n.id}`);
    nodes.set(n.id, n);
    const prefix = { file: 'file:', symbol: 'sym:', external: 'ext:', artifact: 'art:', missing: 'miss:', target: 'target:', block: 'decl:', slot: 'decl:' }[n.kind];
    if (!n.id.startsWith(prefix)) err('G2', `node ${n.id} id prefix does not match kind ${n.kind}`);
    if (n.parent && !G.nodes.some((m) => m.id === n.parent)) err('G2', `node ${n.id} parent ${n.parent} missing`);
  }
  const edges = new Map();
  for (const e of G.edges) {
    if (edges.has(e.id)) err('G3', `duplicate edge ${e.id}`);
    if (e.id !== edgeId(e.src, e.dst, e.kind)) err('G3', `edge ${e.id} id does not match sha256(src|dst|kind)`);
    if (!nodes.has(e.src) || !nodes.has(e.dst)) err('G3', `edge ${e.id} endpoint missing`);
    const types = new Set(e.evidence.map((x) => x.type));
    if (e.provenance === 'static' && !types.has('site')) err('G4', `static edge ${e.id} has no site evidence`);
    if (e.provenance === 'config' && !types.has('config')) err('G4', `config edge ${e.id} has no config evidence`);
    edges.set(e.id, { ...e, layer: 'graph' });
  }

  // ---- 0.4 declaration graphs (docs/schema-0.4-proposal.md): D1 to D6. A graph is a crawl or a declaration, never both.
  // The `declaration` block decides crawl against declaration at any version (Julian, 2026-11-01); the version says only
  // shape, and a declaration graph must say 0.4. One rule, the same one the viewer uses.
  const isDecl = !!G.declaration;
  const crawler = G.crawler || {};
  // D1: a declaration graph has `declaration` and no `crawler`; a crawl has the reverse.
  if (isDecl && (G.crawler || G.schema !== 'loupe.graph/0.4')) err('D1', `a declaration graph has declaration, no crawler, and says loupe.graph/0.4 (crawler: ${G.crawler ? 'present' : 'absent'}, schema: ${G.schema})`);
  if (!isDecl && !G.crawler) err('D1', 'a crawl has crawler (and no declaration): this graph has neither');
  if (isDecl) {
    const declared = G.declaration || {};
    // D2: every node is a block or slot carrying `declared` (its id agreeing with the node id, so D3's parent lookup means
    // what it says); every edge is `declared` provenance with declaration evidence.
    for (const n of G.nodes) {
      if (!['block', 'slot'].includes(n.kind) || !n.declared) err('D2', `node ${n.id} must be a block or slot with declared (kind ${n.kind}, declared ${n.declared ? 'present' : 'missing'})`);
      else if (n.id !== 'decl:' + n.declared.id) err('D2', `node ${n.id} does not match its declared id ${n.declared.id}`);
    }
    for (const e of G.edges) {
      if (e.provenance !== 'declared' || !e.declared || !e.evidence.length || e.evidence.some((x) => x.type !== 'declaration'))
        err('D2', `edge ${e.id} must be declared provenance with declared and declaration evidence only`);
      // The evidence points at the one declaration file this graph says it was read from.
      for (const x of e.evidence) if (x.type === 'declaration' && x.path !== declared.path) err('D2', `edge ${e.id} evidence path ${x.path} is not the declaration's ${declared.path}`);
    }
    // D3: every declared.parent names a node, and parents form no cycle (a cycle would send any consumer around forever).
    for (const n of G.nodes) {
      const p = n.declared && n.declared.parent;
      if (p != null && !nodes.has('decl:' + p)) err('D3', `node ${n.id} has parent ${p}, which is not a node`);
    }
    for (const n of G.nodes) {
      const seen = new Set([n.id]); let at = n;
      while (at && at.declared && at.declared.parent != null) {
        const up = nodes.get('decl:' + at.declared.parent);
        if (!up) break;
        if (seen.has(up.id)) { err('D3', `parent cycle through ${n.id}`); break; }
        seen.add(up.id); at = up;
      }
    }
    // D4: every stage ref names a node or an edge of this graph, and ids and refs run in step.
    // refs[i] must be what ids[i] resolves to: the node `decl:<id>`, or an edge whose evidence holds that declared id. The
    // limit: a stage emptied or reordered together with its refs stays consistent here; only the byte-compare against the
    // pinned declaration (./verify full) catches that.
    const edgeById = new Map(G.edges.map((e) => [e.id, e]));
    (declared.signalPath || []).forEach((st, i) => {
      if (st.ids.length !== st.refs.length) err('D4', `stage ${i} has ${st.ids.length} ids but ${st.refs.length} refs`);
      st.refs.forEach((r, k) => {
        const id = st.ids[k];
        if (!nodes.has(r) && !edgeById.has(r)) err('D4', `stage ${i} ref ${r} names no node or edge`);
        else if (id !== undefined && r !== 'decl:' + id && !(edgeById.get(r) || { evidence: [] }).evidence.some((x) => x.id === id)) err('D4', `stage ${i} ref ${r} is not what its id ${id} resolves to`);
      });
    });
    // D5: a spec citation on every node and edge (ROADMAP Q-015 criterion 1).
    for (const n of G.nodes) if (n.declared && !(n.declared.cites || []).length) err('D5', `node ${n.id} cites no spec id`);
    for (const e of G.edges) if (e.declared && !(e.declared.cites || []).length) err('D5', `edge ${e.id} cites no spec id`);
    // D6: the declaration's own counts equal what the graph holds (the census, in the checker as well as the adapter's
    // test). An edge counts once per distinct declared id it carries (a merged duplicate keeps one evidence each), and a
    // declared id may appear on only one evidence entry in the graph. Zero entries are dropped from both sides before
    // comparing. The limit: this checks the graph against itself. What the edges connect (a dropped edge with edited
    // counts or moved evidence, a re-pointed edge, an invented id) is caught only by the byte-compare against the pinned
    // declaration (./verify full, with a HORDE checkout).
    {
      const seenEv = new Set();
      for (const e of G.edges) for (const x of e.evidence) { if (seenEv.has(x.id)) err('D6', `declared id ${x.id} is on more than one evidence entry`); seenEv.add(x.id); }
      const tally = (xs) => Object.fromEntries(Object.entries(xs.reduce((a, k) => ((a[k] = (a[k] || 0) + 1), a), {})).sort());
      const nz = (o) => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => v !== 0).sort()) : o);
      const held = { items: tally(G.nodes.map((n) => n.kind)), scope: tally(G.nodes.map((n) => n.declared && n.declared.scope)), edges: tally(G.edges.flatMap((e) => [...new Set(e.evidence.map((x) => x.id))].map(() => e.kind))), stages: (declared.signalPath || []).length };
      const said = Object.fromEntries(Object.entries(declared.counts || {}).map(([k, v]) => [k, nz(v)]));
      for (const k of [...new Set([...Object.keys(held), ...Object.keys(said)])].sort())
        if (JSON.stringify(held[k] ?? null) !== JSON.stringify(said[k] ?? null)) err('D6', `declaration.counts.${k} says ${JSON.stringify(said[k] ?? null)} but the graph holds ${JSON.stringify(held[k] ?? null)}`);
    }
  } else {
    // A crawl carries none of the declaration's words (D2, the other way).
    for (const n of G.nodes) if (n.kind === 'block' || n.kind === 'slot' || n.declared) err('D2', `node ${n.id} is declared structure in a graph that is not a declaration graph`);
    for (const e of G.edges) if (e.provenance === 'declared' || e.declared) err('D2', `edge ${e.id} is declared structure in a graph that is not a declaration graph`);
  }

  // ---- inventory closes: every repo file is crawled or counted as excluded
  const inv = crawler.inventory;
  if (inv) {
    const excl = inv.excluded.reduce((a, x) => a + x.count, 0);
    if (inv.files !== inv.crawled + excl) err('G5', `inventory does not close: ${inv.files} files ≠ ${inv.crawled} crawled + ${excl} excluded`);
    const fileNodes = G.nodes.filter((n) => n.kind === 'file').length;
    if (inv.crawled !== fileNodes) err('G5', `inventory says ${inv.crawled} crawled but the graph has ${fileNodes} file nodes`);
    for (const x of inv.excluded) if (x.byExt && Object.values(x.byExt).reduce((a, b) => a + b, 0) !== x.count) err('G5', `excluded "${x.reason}" byExt does not sum to its count`);
  }
  // ---- missing nodes: referenced but absent, always with a reason
  // G7 (0.3, ADR 0026): configuration names are unique; `configs` (on edges and target nodes) names only declared
  // configurations, is sorted, and never lists all of them: "all" is spelled by omission, so one fact has one encoding
  // and diffs cannot flip between two (critic, 2026-10-16). An edge touching a target cannot hold where it is absent.
  const cfgNames = new Set();
  for (const c of crawler.configurations || []) { if (cfgNames.has(c.name)) err('G7', `configuration ${c.name} is declared twice`); cfgNames.add(c.name); }
  const checkConfigs = (what, cs) => {
    if (!cs) return;
    for (const c of cs) if (!cfgNames.has(c)) err('G7', `${what} holds in configuration ${c}, which the crawler does not declare`);
    if (cs.join('\u0000') !== [...cs].sort().join('\u0000')) err('G7', `${what} lists its configs unsorted`);
    if (cfgNames.size && cs.length === cfgNames.size) err('G7', `${what} lists every configuration; omit configs instead`);
  };
  for (const e of G.edges) checkConfigs(`edge ${e.id}`, e.configs);
  // 0.3.1: a site's configs follow the same rules, and the edge holds exactly where its sites do (their union).
  for (const e of G.edges) {
    const sites = e.evidence.filter((x) => x.type === 'site');
    for (const x of sites) checkConfigs(`edge ${e.id} site ${x.path}:${x.line}`, x.configs);
    if (sites.some((x) => x.configs)) {
      const union = sites.every((x) => x.configs) ? [...new Set(sites.flatMap((x) => x.configs))].sort() : null;
      const want = union && union.length < cfgNames.size ? union.join() : '';
      if ((e.configs || []).join() !== want) err('G7', `edge ${e.id} configs ${(e.configs || ['(all)']).join()} is not the union of its sites' configs`);
    }
  }
  for (const n of G.nodes) checkConfigs(`node ${n.id}`, n.configs);
  const holdsIn = (cs) => new Set(cs || cfgNames);
  for (const e of G.edges) for (const end of [e.src, e.dst]) {
    const n = nodes.get(end); if (!n || !n.configs) continue;
    const t = holdsIn(n.configs);
    for (const c of holdsIn(e.configs)) if (!t.has(c)) { err('G7', `edge ${e.id} holds in ${c}, where its target ${end} does not exist`); break; }
  }
  // G8 (0.3): build targets connect through builds (target -> a file it compiles or lists), depends (target -> another
  // target built first) and generates (a target's custom command produces a file; dropping it would hide an edge).
  // Nothing else touches a target. targetType and configs belong to targets only; a target's path is its name.
  const isTarget = (id) => nodes.get(id)?.kind === 'target';
  for (const n of G.nodes) {
    if (n.kind === 'target') {
      if (!n.targetType) err('G8', `target ${n.id} has no targetType`);
      if (n.path !== n.id.slice('target:'.length)) err('G8', `target ${n.id} has path ${n.path}; it must be the target's name`);
      for (const f of ['lang', 'loc', 'symbolKind', 'parent', 'missing']) if (n[f] != null) err('G8', `target ${n.id} carries ${f}, which only files and symbols have`);
    } else {
      if (n.targetType != null) err('G8', `node ${n.id} has a targetType but is kind ${n.kind}`);
      if (n.configs != null) err('G8', `node ${n.id} has configs but is kind ${n.kind}; only targets may`);
    }
  }
  for (const e of G.edges) {
    if (e.kind === 'builds' && (!isTarget(e.src) || isTarget(e.dst))) err('G8', `builds edge ${e.id} must run from a target to a non-target`);
    else if (e.kind === 'depends' && (!isTarget(e.src) || !isTarget(e.dst) || e.src === e.dst)) err('G8', `depends edge ${e.id} must join two different targets`);
    else if (e.kind === 'generates' && isTarget(e.dst)) err('G8', `generates edge ${e.id} ends at a target; a target is not a file`);
    else if (!['builds', 'depends', 'generates'].includes(e.kind) && (isTarget(e.src) || isTarget(e.dst))) err('G8', `${e.kind} edge ${e.id} touches a target; only builds, depends and generates may`);
    if ((e.kind === 'builds' || e.kind === 'depends') && e.evidence.some((x) => x.resolution && x.resolution !== 'build'))
      err('G8', `${e.kind} edge ${e.id} comes from the build system, so its evidence resolution must be build`);
  }

  // G9 (0.3.1): `via` names compiled sources the auditor can open (file nodes), and only on a site found through a
  // build include path; on any other resolution it would claim a compile that played no part.
  for (const e of G.edges) for (const x of e.evidence) if (x.via && x.type === 'site') {
    if (x.resolution !== 'build') err('G9', `edge ${e.id} site ${x.path}:${x.line} has via but resolution ${x.resolution}`);
    for (const v of x.via) if (nodes.get('file:' + v)?.kind !== 'file') err('G9', `edge ${e.id} site ${x.path}:${x.line} via ${v}, which is not a file in the graph`);
  }

  // G10 (0.3.2): `as` says which side of a generates edge the source is on, so the Operational lens reads the
  // crawler's fact instead of guessing from names or roles. Only on generates; in every crawl version from 0.3.2 on (a
  // version compare, not a list, so the next version cannot silently skip it) on every generates evidence (a missing
  // one would let the lens silently treat build-time code as product); code that writes a file is its program.
  for (const e of G.edges) for (const x of e.evidence) {
    if (x.as != null && e.kind !== 'generates') err('G10', `${e.kind} edge ${e.id} evidence carries as=${x.as}; only generates edges may`);
    if (e.kind === 'generates' && versionAtLeast(G.schema, [0, 3, 2]) && x.as == null) err('G10', `generates edge ${e.id} evidence ${x.path} does not say whether its source is program or input`);
    if (e.kind === 'generates' && x.type === 'site' && x.as === 'input') err('G10', `generates edge ${e.id} site ${x.path}:${x.line} is code writing a file, so its source is the program, not an input`);
  }

  // G11 (0.3.3, Q-046): a site's `from` names a CMakeLists.txt the graph holds as a file node (every tracked text file
  // is one, so the inventory needs no path list for this). A `binary` missing node is not a file node, and the
  // inventory counts a binary with its extension. The inventory holds counts by extension, not paths: whether THIS
  // path is a tracked binary cannot be checked from the graph, only that one of its kind was counted.
  for (const e of G.edges) for (const x of e.evidence) if (x.from != null) {
    if (!/(^|\/)CMakeLists\.txt$/.test(x.from) || nodes.get('file:' + x.from)?.kind !== 'file') err('G11', `edge ${e.id} site ${x.path}:${x.line} has from ${x.from}, which is not a CMakeLists.txt file in the graph`);
  }
  for (const n of G.nodes) if (n.kind === 'missing' && n.missing && n.missing.reason === 'binary') {
    const ext = (/\.[^./]+$/.exec(n.path || '')?.[0] || '(none)').toLowerCase();
    const bin = (crawler && crawler.inventory && crawler.inventory.excluded || []).find((x) => x.reason === 'binary');
    if (nodes.get('file:' + n.path)?.kind === 'file') err('G11', `missing node ${n.id} says binary, but ${n.path} is a file node`);
    else if (!bin || (bin.byExt && !bin.byExt[ext])) err('G11', `missing node ${n.id} says binary, but the inventory counts no binary ${ext} file`);
  }

  for (const n of G.nodes) {
    if (n.kind === 'missing' && !n.missing) err('G6', `missing node ${n.id} has no reason`);
    if (n.kind !== 'missing' && n.missing) err('G6', `node ${n.id} carries a missing reason but is kind ${n.kind}`);
    if (n.kind === 'missing' && n.missing && n.missing.reason === 'generated'
        && !G.edges.some((e) => e.dst === n.id && e.kind === 'generates') && !n.missing.note)
      err('G6', `missing node ${n.id} is marked generated but has no generates edge and no note`);
  }

  // ---- overlay: bound to this graph, adds but never overrides
  if (canonicalDoc(O) !== oText) err('O1', 'overlay.json is not in canonical form');
  if (O.graph.hash !== gHash) err('O1', 'overlay is bound to a different graph hash');
  const rank = { runtime: 3, annotated: 2, inferred: 1 };
  const evRank = { trace: 3, annotation: 2, inference: 1 };
  for (const e of O.edges) {
    if (e.id !== edgeId(e.src, e.dst, e.kind)) err('O2', `overlay edge ${e.id} id does not match sha256(src|dst|kind)`);
    if (edges.has(e.id)) err('O2', `overlay edge ${e.id} collides with an existing edge`);
    if (!nodes.has(e.src) || !nodes.has(e.dst)) err('O2', `overlay edge ${e.id} endpoint missing`);
    const strongest = Math.max(...e.evidence.map((x) => evRank[x.type]));
    if (rank[e.provenance] !== strongest) err('O3', `overlay edge ${e.id} provenance ${e.provenance} is not its strongest evidence`);
    edges.set(e.id, { ...e, layer: 'overlay' });
  }
  for (const r of O.roles) if (!edges.has(r.edge)) err('O4', `role on missing edge ${r.edge}`);
  for (const c of O.conditions) if (!edges.has(c.edge)) err('O4', `condition on missing edge ${c.edge}`);

  // ---- view
  if (canonicalDoc(V) !== vText) err('V1', 'view.json is not in canonical form');
  if (V.graph.hash !== gHash) err('V1', 'view is bound to a different graph hash');
  if (V.overlay && V.overlay.hash !== sha256(oText)) err('V1', 'view is bound to a different overlay hash');
  const els = new Map();
  for (const el of V.elements) { if (els.has(el.id)) err('V2', `duplicate element ${el.id}`); els.set(el.id, el); }
  // V8 (ADR 0020): drag offsets name a top-level section, a band level that exists, or the gutter. Levels count in
  // the first band only and are written without leading zeros, exactly as the layout reads them. Whether offsets make
  // anything overlap is V9, below, which runs the layout itself.
  {
    const offs = (V.settings && V.settings.offsets) || {};
    const band0 = V.elements.find((x) => x.primitive === 'band');
    const bandLevels = band0 ? (band0.levels || []).length : 0;
    for (const key of Object.keys(offs)) {
      const lv = /^level:(0|[1-9]\d*)$/.exec(key);
      const ok = key === 'gutter' || (lv ? +lv[1] < bandLevels : els.get(key)?.primitive === 'section' && !els.get(key).parent);
      if (!ok) err('V8', `offset key ${key} is not a top-level section, an existing level, or the gutter`);
    }
  }
  // D7: a view over a declaration graph may group but not invent: every section is a declared parent, holding that
  // parent's own node and its children that are not parents themselves, nested under its own declared parent's section,
  // and says `declared` (it restates the declaration; no agent claimed it). Exactly what the adapter builds.
  if (isDecl) {
    const kids = new Map(); // declared id -> child nodes
    for (const n of G.nodes) { const p = n.declared && n.declared.parent; if (p != null) (kids.get(p) ?? kids.set(p, []).get(p)).push(n); }
    // ... and every declared parent has one (Julian, 2026-11-01), so no declared nesting goes undrawn.
    for (const p of kids.keys()) if (!V.elements.some((x) => x.primitive === 'section' && x.id === 'sec:' + p)) err('D7', `declared parent ${p} has no section`);
    for (const el of V.elements.filter((x) => x.primitive === 'section')) {
      const p = el.id.startsWith('sec:') ? el.id.slice(4) : null, own = p != null && nodes.get('decl:' + p);
      if (!own || !kids.has(p)) { err('D7', `section ${el.id} is not a declared parent`); continue; }
      const want = ['decl:' + p, ...kids.get(p).filter((c) => !kids.has(c.declared.id)).map((c) => c.id)].sort();
      if (JSON.stringify([...el.members].sort()) !== JSON.stringify(want)) err('D7', `section ${el.id} members are not ${p} and its non-parent children`);
      const up = own.declared.parent != null ? 'sec:' + own.declared.parent : undefined;
      if (el.parent !== up) err('D7', `section ${el.id} is nested under ${el.parent ?? 'nothing'}, not under its declared parent's section ${up ?? '(none)'}`);
      if (el.status !== 'declared') err('D7', `section ${el.id} has status ${el.status}; a section over a declaration says declared`);
      // The section's words are the declaration's, built the way the adapter builds them: label = declared id, claim =
      // declared label (and its multiplicity). An invented label would be a claim no declaration states.
      const claim = own.declared.label + (own.declared.multiplicity ? ` (× ${own.declared.multiplicity})` : '');
      if (el.label !== p) err('D7', `section ${el.id} label is ${el.label}; it must be the declared id ${p}`);
      if (el.claim !== claim) err('D7', `section ${el.id} claim is not the declaration's words for ${p}`);
    }
  }
  // D8: `declared` is the adapter's word and nobody else's. status declared needs a declaration graph, a section, and
  // `by: adapter:*`; `by: adapter:*` needs status declared. Agents may add proposed elements (sets, lanes...) to a
  // declaration's view; they cannot say declared.
  for (const el of V.elements) {
    const adapter = typeof el.by === 'string' && el.by.startsWith('adapter:');
    if (el.status === 'declared' && !(isDecl && el.primitive === 'section' && adapter)) err('D8', `${el.id} says declared, which only an adapter section over a declaration graph may (primitive ${el.primitive}, by ${el.by}, ${isDecl ? 'declaration' : 'crawl'} graph)`);
    if (adapter && el.status !== 'declared') err('D8', `${el.id} is by ${el.by} but has status ${el.status}; an adapter's elements say declared`);
  }
  const isA = (id, ...kinds) => els.has(id) && kinds.includes(els.get(id).primitive);
  const needNode = (el, id) => { if (!nodes.has(id)) err('V2', `${el.id} references missing node ${id}`); };
  const needEdge = (el, id) => { if (!edges.has(id)) err('V2', `${el.id} references missing edge ${id}`); };
  const needEl = (el, id, ...kinds) => { if (!isA(id, ...kinds)) err('V2', `${el.id} references ${id}, which is not a ${kinds.join('/')}`); };
  const adj = new Set([...edges.values()].map((e) => `${e.src}>${e.dst}`));
  const home = new Map(), busOf = new Map();

  for (const el of V.elements) {
    switch (el.primitive) {
      case 'section':
        for (const m of el.members) {
          needNode(el, m);
          if (home.has(m)) err('V3', `node ${m} is in two sections: ${home.get(m)} and ${el.id}`);
          home.set(m, el.id);
        }
        if (el.parent) needEl(el, el.parent, 'section');
        break;
      case 'set': el.members.forEach((m) => needNode(el, m)); break;
      case 'overlap':
        el.sets.forEach((s) => needEl(el, s, 'section', 'set'));
        el.members.forEach((m) => needNode(el, m));
        break;
      case 'bus':
        for (const id of el.edges) {
          needEdge(el, id);
          if (busOf.has(id)) err('V4', `edge ${id} is in two buses: ${busOf.get(id)} and ${el.id}`);
          busOf.set(id, el.id);
          const e = edges.get(id);
          if (e && el.contract.dst && e.dst !== el.contract.dst) err('V4', `${el.id} member ${id} does not end at the contract target`);
        }
        break;
      case 'band':
        for (const lvl of el.levels) for (const m of lvl.members) {
          if (m.includes(':') && /^(file|sym|ext|art|miss|decl):/.test(m)) needNode(el, m); else needEl(el, m, 'section', 'set');
        }
        break;
      case 'lane':
        el.steps.forEach((s) => needNode(el, s));
        if (el.source.provenance === 'static') {
          for (let i = 0; i < el.steps.length - 1; i++)
            if (!adj.has(`${el.steps[i]}>${el.steps[i + 1]}`)) err('V5', `${el.id} claims a static order but has no edge ${el.steps[i]} → ${el.steps[i + 1]}`);
        } else if (!el.source.evidence) err('V5', `${el.id} rests on ${el.source.provenance} provenance but names no source`);
        break;
      case 'twins':
        el.members.forEach((m) => needEl(el, m, 'section'));
        // V10 (Julian, 2026-10-27): twins hang from a plate inside the section they share as parent; the layout draws
        // nothing for twins without one (stress case big-family), so the view is refused rather than drawn silently.
        if (new Set(el.members.map((m) => els.get(m)?.parent)).size !== 1 || !els.get(el.members[0])?.parent) err('V10', `${el.id}: its members must share one parent section (got ${el.members.map((m) => els.get(m)?.parent || 'none').join(', ')})`);
        el.interface.forEach((p) => p.peer && needNode(el, p.peer));
        break;
      case 'hub': needNode(el, el.node); break;
      case 'loop':
        el.cycle.forEach((n) => needNode(el, n));
        if (el.classification === 'intentional' && !(el.evidence && el.evidence.length)) err('V6', `${el.id} is marked intentional without evidence`);
        if (el.classification === 'circular')
          for (let i = 0; i < el.cycle.length; i++) {
            const a = el.cycle[i], b = el.cycle[(i + 1) % el.cycle.length];
            if (!adj.has(`${a}>${b}`)) err('V6', `${el.id} is not a real cycle: no edge ${a} → ${b}`);
          }
        break;
    }
  }
  // section tree must be acyclic
  for (const el of V.elements.filter((e) => e.primitive === 'section')) {
    const seen = new Set([el.id]); let p = el.parent;
    while (p) { if (seen.has(p)) { err('V3', `section parent cycle at ${el.id}`); break; } seen.add(p); p = els.get(p)?.parent; }
  }
  for (const x of V.exemptions) {
    if (x.pattern.srcIn) needEl(x, x.pattern.srcIn, 'section', 'set');
    if (x.pattern.dstIn) needEl(x, x.pattern.dstIn, 'section', 'set');
    if (x.pattern.src) needNode(x, x.pattern.src);
    if (x.pattern.dst) needNode(x, x.pattern.dst);
    const ok = (x.explicit && x.approvals.length >= 1) || x.approvals.length >= 3;
    if (x.status === 'established' && !ok) err('V7', `${x.id} is established with ${x.approvals.length} approval(s); needs 3, or 1 marked explicit`);
  }

  // V9 (ADR 0020): offsets in view.json must not make two top-level sections overlap or a section cover a centered
  // hub. Only checked on an otherwise clean snapshot: layout over broken references would report noise.
  const offs9 = (V.settings && V.settings.offsets) || {};
  if (!errors.length && Object.keys(offs9).length) {
    try {
      const d = indexSnapshot({ graph: G, overlay: O, view: V, stages: null, diff: null, hashes: {} });
      const P = layout(d, { view: 'design', settings: {}, offsets: offs9 });
      for (const [a, b] of P.overlaps) err('V9', `offsets make ${a} overlap ${b}; something may be hidden underneath`);
    } catch (e) { err('V9', `layout failed on this view: ${e.message}`); }
  }

  // ---- conservation summary (spec level): every node is homed or loose, every edge is bussed or free
  const loose = [...nodes.keys()].filter((id) => !home.has(id));
  const byProv = {};
  for (const e of edges.values()) byProv[e.provenance] = (byProv[e.provenance] || 0) + 1;
  const summary = {
    graph: gHash, nodes: nodes.size, homed: home.size, loose: loose.length,
    edges: edges.size, crawled: G.edges.length, overlay: O.edges.length, bussed: busOf.size, free: edges.size - busOf.size,
    provenance: Object.fromEntries(Object.entries(byProv).sort()), elements: els.size,
  };
  if (summary.homed + summary.loose !== summary.nodes || summary.bussed + summary.free !== summary.edges) err('C1', 'conservation arithmetic does not close');
  return { errors, notes, summary, loose };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.argv[2];
  if (!dir || !existsSync(join(dir, 'graph.json'))) { console.error('usage: loupe-check.mjs <snapshot dir>'); process.exit(2); }
  const schemaDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'schema');
  const { errors, notes, summary, loose } = check(dir, { schemaDir });
  console.log(JSON.stringify(summary, null, 2));
  if (loose.length) console.log(`loose nodes (allowed, shown at top level): ${loose.join(', ')}`);
  notes.forEach((n) => console.log(`note: ${n}`));
  if (errors.length) { errors.forEach((e) => console.log(`ERROR ${e}`)); process.exit(1); }
  console.log('OK');
}
