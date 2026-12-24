// graph.json emitter of the P1a crawler (ROADMAP Q-016). Turns the build layer's facts and the syntax layer's facts
// into a canonical `loupe.graph/0.3.3` graph, with the inventory that accounts for every tracked file.
//
// The one rule, applied here: every fact the layers produced lands somewhere. A membership is a `builds` edge, a
// target dependency a `depends` edge, a custom command's outputs `generates` edges, an include an `include` edge with
// one site per directive; what cannot be an edge (a computed include, a census-skipped line, an unreadable file, a
// source no target claims) is listed in `crawler.notEvaluated`. Every tracked file is a node except binary content,
// which the inventory counts by extension (Julian, 2026-10-16: hiding is a view lens, 0019, not a crawl exclusion).
//
// Mapping choices recorded in docs/graph-schema.md ("From the build layer's facts to 0.3"). Still open there, and
// kept as the example made them: a custom command's DEPENDS (script and data alike) each `generates` its outputs;
// a TARGET-form command with no outputs makes no edge. 0.3.2 (Q-009): each generates evidence says `as` program (what
// the command runs) or input (what it reads), because only the crawler sees the command line and the Operational lens
// must not guess: a program is build-time code, an input is compiled into whatever consumes the output.
// TypeScript is run by Node's built-in type stripping: only erasable syntax here.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, extname, basename } from 'node:path';
import { canonicalGraph, canonicalDoc, sha256, edgeId } from '../tools/canon.mjs';
import { langLayer } from './langs.ts';
import { assignRoles, guiBridge, readRoleConfig, DIALECTS } from './dialect.ts';

const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const LANG: Record<string, string> = { '.cjs': 'js', '.htm': 'html', '.bash': 'sh', '.c': 'c', '.h': 'cpp', '.cc': 'cpp', '.cpp': 'cpp', '.cxx': 'cpp', '.hh': 'cpp', '.hpp': 'cpp', '.hxx': 'cpp',
  '.inl': 'cpp', '.ipp': 'cpp', '.tpp': 'cpp', '.inc': 'cpp', '.m': 'objc', '.mm': 'objcpp', '.cmake': 'cmake', '.py': 'python', '.js': 'js', '.mjs': 'js',
  '.ts': 'ts', '.tsx': 'ts', '.mts': 'ts', '.cts': 'ts', '.sh': 'sh', '.json': 'json', '.md': 'markdown', '.txt': 'text', '.csv': 'csv', '.tsv': 'tsv', '.yml': 'yaml', '.yaml': 'yaml', '.html': 'html' };
const langOf = (p: string) => (basename(p) === 'CMakeLists.txt' ? 'cmake' : LANG[extname(p).toLowerCase()] || 'text');

// The repo's public identity: host/owner/name from the origin remote, and nothing else. Only a scheme URL
// (https://, ssh://, git://) or the scp form user@host:path, with a dotted host and a relative path, qualifies;
// userinfo is cut at the LAST '@' (a password may contain '@'). Anything else (a local path, ~/x, C:/x, a host with an
// absolute path) is 'local': the doctrine forbids machine identity in output (critic, 2026-10-16).
export function repoNameOf(url: string): string {
  const u = url.trim();
  let m = /^(?:https?|ssh|git|git\+ssh):\/\/(?:.*@)?([A-Za-z0-9.-]+\.[A-Za-z]{2,})(?::\d+)?\/([^\s?#]+?)(?:\.git)?\/?$/.exec(u);
  if (!m) m = /^[A-Za-z0-9._-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,}):(?!\/)([^\s]+?)(?:\.git)?\/?$/.exec(u);
  if (!m || /(^|\/)\.\.?(\/|$)/.test(m[2])) return 'local';
  return `${m[1]}/${m[2]}`;
}
function repoName(repo: string): string {
  try { return repoNameOf(execFileSync('git', ['-C', repo, 'remote', 'get-url', 'origin'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()); }
  catch { return 'local'; }
}
const git = (repo: string, args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();

export function emitGraph(repoIn: string, build: any, syntax: any, opts: { dialect?: string } = {}) {
  let repo = repoIn; try { repo = realpathSync(repoIn); } catch {}
  // Mode from the index: 160000 is a submodule (a gitlink, not a file here), 120000 a symlink (following it would make
  // the hash depend on this machine). Both are counted in the inventory, never read.
  const entries = git(repo, ['ls-files', '-s', '-z', '--', '.']).split('\0').filter(Boolean).map((l) => { const t = l.indexOf('\t'); return { mode: l.slice(0, 6), sha: l.split(' ')[1], path: l.slice(t + 1) }; });
  const subs = entries.filter((e) => e.mode === '160000');
  const subOf = (p: string) => subs.find((x) => p.startsWith(x.path + '/'));
  const tracked = entries.map((e) => e.path).sort(by);
  const special = new Map(entries.filter((e) => e.mode === '160000' || e.mode === '120000').map((e) => [e.path, e.mode === '160000' ? 'submodule' : 'symlink']));
  let commit: string, commitTime: string, dirty: boolean;
  try { commit = git(repo, ['rev-parse', 'HEAD']).trim(); commitTime = git(repo, ['log', '-1', '--format=%cI']).trim(); dirty = git(repo, ['status', '--porcelain', '--', '.']).trim().length > 0; }
  catch { throw new Error(`crawl: ${repoIn} has no commit to crawl (a graph names the commit it describes)`); }

  const nodes = new Map<string, any>(), edges = new Map<string, any>(), notEvaluated: { what: string; reason: string }[] = [];
  const binary: Record<string, number> = {}, specialCount: Record<string, Record<string, number>> = {};
  const binaryPaths = new Set<string>();
  // ---- inventory: every tracked file is a node, except binary content (a NUL byte in the first 8000 bytes)
  for (const p of tracked) {
    const sp = special.get(p);
    if (sp) { const e = extname(p).toLowerCase() || '(none)'; (specialCount[sp] ||= {})[e] = ((specialCount[sp] || {})[e] || 0) + 1; continue; }
    let buf: Buffer;
    try { buf = readFileSync(join(repo, p)); } catch { notEvaluated.push({ what: p, reason: 'tracked but not readable on disk' }); continue; }
    if (buf.subarray(0, 8000).includes(0)) { const e = extname(p).toLowerCase() || '(none)'; binary[e] = (binary[e] || 0) + 1; binaryPaths.add(p); continue; }
    const text = buf.toString('utf8');
    nodes.set('file:' + p, { id: 'file:' + p, kind: 'file', path: p, lang: langOf(p), hash: 'sha256:' + createHash('sha256').update(buf).digest('hex'),
      loc: text.length === 0 ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0) });
  }
  const unreadable = notEvaluated.length;
  const binaryCount = Object.values(binary).reduce((a, b) => a + b, 0);

  const allCfgs = build.configurations.map((c: any) => c.name).sort(by);
  const narrow = (cs: Iterable<string> | null | undefined) => { if (!cs) return undefined; const s = [...new Set(cs)].sort(by); return s.length && s.length < allCfgs.length ? s : undefined; };
  // Ids for paths the build reports: a repo file, a build output (missing: generated), or a file outside the repo.
  const genOut = new Set<string>();
  for (const m of build.membership) if (m.generated) genOut.add(m.source);
  for (const pc of build.perConfiguration) for (const c of pc.customCommands) for (const o of [...c.outputs, ...c.byproducts]) genOut.add(o);
  const missing = (path: string, reason: string, note?: string) => {
    const id = 'miss:' + path, was = nodes.get(id);
    if (!was) nodes.set(id, { id, kind: 'missing', path, hash: 'none', missing: note ? { reason, note } : { reason } });
    // Unknown wins a merge: two facts naming one missing path must not let an explained one absorb an unexplained one
    // (critic M3: a quoted "clap/clap.h" once sat in an angle include's external node).
    else if (reason === 'unknown' && was.missing.reason !== 'unknown') was.missing = note ? { reason, note } : { reason };
    return id;
  };
  const nodeFor = (p: string) => nodes.has('file:' + p) ? 'file:' + p
    : genOut.has(p) || p.startsWith('${build}/') ? missing(p, 'generated')
    : p.startsWith('${external}/') ? missing(p, 'external', 'a source outside the repo, listed by the build')
    // 0.3.3 (Q-046 criterion 2): a tracked binary the code names is `binary`, not `unknown`: it exists, it is not read.
    : binaryPaths.has(p) ? missing(p, 'binary', 'a tracked binary file: counted in the inventory, not a node')
    : special.has(p) ? missing(p, 'unknown', `a tracked ${special.get(p)}: counted in the inventory, not read`)
    // A file the build lists inside a submodule (HORDE's clap-wrapper sources): a pinned outside repo, not "not tracked".
    : subOf(p) ? missing(p, 'external', `in submodule ${subOf(p)!.path} (pinned ${subOf(p)!.sha.slice(0, 12)}), which the crawl does not read`)
    : missing(p, 'unknown', 'listed by the build but not a tracked file');
  const addEdge = (src: string, dst: string, kind: string, provenance: string, ev: any, configs?: string[] | null, site = false) => {
    const id = edgeId(src, dst, kind);
    const e = edges.get(id) || { id, src, dst, kind, provenance, evidence: [] as any[], cfg: new Set<string>(), all: false };
    // The same fact seen in several configurations is one piece of evidence, not several (configs says where).
    const same = e.evidence.find((x: any) => JSON.stringify({ ...x, configs: undefined }) === JSON.stringify({ ...ev, configs: undefined }));
    if (!same) e.evidence.push(ev);
    else if (site && same.configs) { if (ev.configs) same.configs = [...new Set([...same.configs, ...ev.configs])].sort(by); else delete same.configs; }
    if (configs && configs.length) for (const c of configs) e.cfg.add(c); else e.all = true;
    edges.set(id, e);
  };

  // ---- targets: one node each; configs where it exists in only some configurations
  const tseen = new Map<string, { types: Set<string>; cs: string[] }>();
  for (const pc of build.perConfiguration) for (const t of pc.targets) { const x = tseen.get(t.name) || { types: new Set(), cs: [] }; x.types.add(t.type); x.cs.push(pc.name); tseen.set(t.name, x); }
  for (const [name, x] of [...tseen].sort((a, b) => by(a[0], b[0]))) {
    const n: any = { id: 'target:' + name, kind: 'target', path: name, hash: 'none', targetType: [...x.types].sort(by).join('|') };
    if (x.types.size > 1) notEvaluated.push({ what: `target ${name}`, reason: `its type differs between configurations: ${[...x.types].sort(by).join(', ')}` });
    const c = narrow(x.cs); if (c) n.configs = c;
    nodes.set(n.id, n);
  }
  // Build evidence cites the CMake file and line that define the target (File API backtrace), not a guess.
  const defIn = new Map<string, { file: string; line: number }>();
  for (const pc of build.perConfiguration) for (const t of pc.targets) if (t.definedIn && !defIn.has(t.name)) defIn.set(t.name, t.definedIn);
  const tev = (t: string, what: string) => { const d = defIn.get(t); return { type: 'config', path: d ? d.file : 'CMakeLists.txt', key: `target ${t} ${what}${d ? ` (defined at line ${d.line})` : ' (definition not located)'}`, resolution: 'build' }; };
  // ---- builds: a target lists or compiles a source
  for (const m of build.membership)
    addEdge('target:' + m.target, nodeFor(m.source), 'builds', 'config', tev(m.target, 'sources'), m.configs);
  // ---- depends: target dependencies, per configuration
  const deps = new Map<string, string[]>();
  for (const pc of build.perConfiguration) for (const t of pc.targets) for (const d of t.dependencies) { const k = t.name + '\u0000' + d; deps.set(k, [...(deps.get(k) || []), pc.name]); }
  for (const [k, cs] of deps) { const [a, b] = k.split('\u0000'); addEdge('target:' + a, 'target:' + b, 'depends', 'config', tev(a, 'dependencies'), cs); }
  // ---- generates. Each tracked DEPENDS of a custom command -> each OUTPUT and BYPRODUCT; a TARGET-form command's
  // outputs come from its target; a `name:` DEPENDS is a target, or another command's output (matched by path), else
  // it is listed. A command that yields no edge at all is listed too: nothing the build reported is dropped (critic).
  // Languages first: a command's program is recognised by its language, and an extensionless script only has one
  // once the layer has read its shebang.
  const langs = langLayer(repo, tracked, new Set(tracked.filter((p) => nodes.has('file:' + p))));
  for (const [p, l] of Object.entries(langs.langOf)) { const n = nodes.get('file:' + p); if (n && n.lang === 'text') n.lang = l === 'js' ? 'js' : l; }
  // What a command runs: the first repo file in its command line that is code (python3 tools/gen.py ...), so a script
  // is never mistaken for one of its inputs (Julian, 2026-10-17); or an executable target the command line names.
  const runs = new Set<string>();
  // A target runs when a command starts with it: bare (COMMAND tool) or as a generator expression, which the trace keeps
  // unexpanded (HORDE's auv2 helper: COMMAND $<TARGET_FILE:HYPERSAW_auv2-build-helper> --explicit ...). Only the first
  // word runs: in `codesign -s - $<TARGET_FILE:x>` the target is an argument.
  const firstWords = (c: any) => (c.commands || []).map((cmd: string[]) => cmd[0]).filter(Boolean) as string[];
  // A script: code a command can run (cmake -P x.cmake, perl, ruby too). Any script in DEPENDS is marked program, not
  // only the one recognised in the command line: a misread program would otherwise be followed INTO the product by the
  // Operational lens, while a misread input only lands on the build-time side, the safe one (critic, 2026-10-18).
  const isScript = (id: string) => { const n = nodes.get(id); return !!n && n.kind === 'file' && (['python', 'js', 'sh', 'cmake'].includes(n.lang) || /\.(pl|rb)$/i.test(n.path)) && basename(n.path) !== 'CMakeLists.txt'; };
  const progOf = (c: any) => { for (const cmd of c.commands || []) { const a = cmd.find((w: string) => isScript('file:' + w)); if (a) return a; } return null; };
  const runsTarget = (c: any, t: string) => tseen.get(t)!.types.has('EXECUTABLE') && firstWords(c).some((w) => w === t || w === `$<TARGET_FILE:${t}>`);
  for (const pc of build.perConfiguration) for (const c of pc.customCommands) {
    const ev = { type: 'config', path: c.file, key: `${c.command || 'add_custom_command'} line ${c.line}`, resolution: 'build' };
    const as = (program: boolean) => ({ ...ev, as: program ? 'program' : 'input' });
    const outs = [...c.outputs, ...c.byproducts], prog = progOf(c);
    if (prog) runs.add('file:' + prog);
    let made = 0;
    for (const o of outs) {
      const dst = nodeFor(o);
      // The target that owns the command (TARGET form, add_custom_target) is what runs it: always the program side.
      if (c.target && tseen.has(c.target)) { addEdge('target:' + c.target, dst, 'generates', 'config', as(true), [pc.name]); made++; }
      // The program makes the output even when DEPENDS forgets to list it: dropping it would hide the edge.
      if (prog && !c.depends.includes(prog)) { addEdge('file:' + prog, dst, 'generates', 'config', as(true), [pc.name]); made++; }
      for (const d of c.depends) {
        if (!d.startsWith('name:')) { const id = nodeFor(d); addEdge(id, dst, 'generates', 'config', as(d === prog || isScript(id)), [pc.name]); made++; continue; }
        const nm = d.slice(5), out = [...genOut].filter((g) => g === nm || g.endsWith('/' + nm)).sort(by)[0];
        if (tseen.has(nm)) { addEdge('target:' + nm, dst, 'generates', 'config', as(runsTarget(c, nm)), [pc.name]); made++; }
        else if (out) { addEdge(nodeFor(out), dst, 'generates', 'config', as(false), [pc.name]); made++; }
        else notEvaluated.push({ what: `${c.file}:${c.line}`, reason: `custom command depends on "${nm}", which is neither a target nor a known output` });
      }
    }
    // A script in DEPENDS that is not the recognised program is marked program too (the safe side for the lens), but an
    // embedded script asset would be misread that way, so the graph says so (critic round 2, N2).
    const extra = c.depends.filter((d: string) => !d.startsWith('name:') && d !== prog && isScript(nodeFor(d)));
    if (outs.length && prog && extra.length)
      notEvaluated.push({ what: `${c.file}:${c.line}`, reason: `scripts in DEPENDS besides the program ${prog}, marked program: ${extra.join(', ')}` });
    const runsSomeTarget = c.depends.some((d: string) => d.startsWith('name:') && tseen.has(d.slice(5)) && runsTarget(c, d.slice(5)));
    if (outs.length && !prog && !runsSomeTarget && !(c.target && tseen.has(c.target)) && c.depends.some((d: string) => !d.startsWith('name:')))
      notEvaluated.push({ what: `${c.file}:${c.line}`, reason: 'no program recognised in the command line: scripts in DEPENDS are marked program, the other files input' });
    if (!made) notEvaluated.push({ what: `${c.file}:${c.line}`, reason: outs.length ? 'custom command with outputs but nothing it depends on in the build'
      : `custom command with no OUTPUT or BYPRODUCTS${c.target ? ` (${c.stage || 'TARGET'} step of ${c.target})` : ''}: makes no file Loupe can see` });
  }
  // ---- include: one edge per (file, target) pair, one site per directive. An include holds where its file is
  // compiled (Julian, 2026-10-16): a site with no configs of its own takes its file's; each site keeps its own configs
  // and the edge's are their union. A file no compile reaches keeps its edges, listed once as textual only.
  // CMake projects the root configure does not reach, read as text (Q-046): each OUTPUT is a generated missing node
  // whose note names the CMakeLists and line (made first, so an include reaching it keeps this fuller note); what the
  // text read could not expand is listed. Never a generates edge: no command line was read, so no program or input.
  const trackedOut = new Set(tracked), saidByText = new Set<string>();
  for (const u of build.unreached || []) {
    notEvaluated.push({ what: u.file, reason: 'a CMake project the root configure does not reach: read as text, never configured; its include dirs, add_custom_command OUTPUTs and file(WRITE) files are syntactic' });
    // An OUTPUT that is a tracked file (critic M2) is that file, whatever node or inventory entry it already has: no
    // second, `miss:` node for it. One outside the repo is `external`: made by the build, but not where the crawl reads.
    for (const o of u.outputs) {
      const how = `${o.how ? 'written by ' + o.how : 'an OUTPUT of add_custom_command'} at ${o.file || u.file} line ${o.line}, read as text (a CMake project the root configure does not reach)`;
      if (trackedOut.has(o.path)) continue;
      if (o.path.startsWith('${external}/')) missing(o.path, 'external', how + ', outside the repo');
      else missing(o.path, 'generated', how);
    }
    // A subdirectory two projects add is read with each: the same fact is listed once.
    for (const n of u.notEvaluated) if (!saidByText.has(n.what + '\u0000' + n.reason)) { saidByText.add(n.what + '\u0000' + n.reason); notEvaluated.push(n); }
  }
  const fileInfo = new Map<string, any>((syntax.files || []).map((f: any) => [f.path, f]));
  const textual = new Set<string>();
  for (const i of syntax.includes) {
    // A repo path that is not a node (a tracked binary, symlink or submodule entry) takes nodeFor's reason and note.
    const dst = i.to.startsWith('file:') ? (nodes.has(i.to) ? i.to : nodeFor(i.to.slice(5))) : missing(i.to.slice(5), i.missing || 'generated', i.note
      || (i.missing === 'external' ? 'outside the repo (angle include or absolute path)' : i.missing === 'unknown' ? 'not found next to the file or on any include path' : undefined));
    const fi = fileInfo.get(i.from);
    const cs = i.configs || (fi && fi.configs) || undefined;
    if (fi && fi.inCompile === false) textual.add(i.from);
    const site: any = { type: 'site', path: i.from, line: i.line, resolution: i.resolution };
    if (i.guard) site.guard = i.guard;
    if (i.via) site.via = i.via;
    // 0.3.3: resolved through include dirs read as text from this CMakeLists.txt (Q-046), always with `syntactic`.
    if (i.listfile) site.from = i.listfile;
    const n = narrow(cs); if (n) site.configs = n;
    addEdge('file:' + i.from, dst, 'include', 'static', site, n, true);
  }
  for (const f of [...textual].sort(by)) notEvaluated.push({ what: f, reason: 'in no compile of any configuration: its includes are textual only' });
  // ---- Python, JS, HTML, shell (Q-023): imports, references, data and generated files, one site per line.
  // The layer sees every tracked file (so a link to a tracked binary resolves) and knows which are text (it reads only
  // those); a target that is not a node (binary, submodule, symlink) gets nodeFor's note, never "not found".
  // TypeScript type-only imports (Q-026): an edge whose EVERY site is `import type` / `export type` is erased at compile
  // time, so it carries role "type-only"; one runtime site makes the whole edge runtime.
  const typeSites = new Map<string, { type: number; all: number }>();
  for (const e of langs.edges) {
    let dst = e.to;
    if (dst.startsWith('ext:') && !nodes.has(dst)) nodes.set(dst, { id: dst, kind: 'external', path: dst.slice(4), hash: 'none' });
    else if (dst.startsWith('file:') && !nodes.has(dst)) dst = nodeFor(dst.slice(5));
    else if (dst.startsWith('miss:')) dst = missing(dst.slice(5), e.missing || 'unknown', e.note || (e.missing === 'external' ? 'a path that leaves the repo' : 'named by the code, not found next to it or from the repo root'));
    // Code that writes a file is that file's program (0.3.2: every generates evidence says which side it is).
    addEdge('file:' + e.from, dst, e.kind, 'static', { type: 'site', path: e.from, line: e.line, resolution: e.resolution, ...(e.kind === 'generates' ? { as: 'program' } : {}) }, null, true);
    if (e.kind === 'import' && langs.langOf[e.from] === 'ts') { const id = edgeId('file:' + e.from, dst, e.kind), t = typeSites.get(id) || { type: 0, all: 0 }; t.all++; if (e.typeOnly) t.type++; typeSites.set(id, t); }
  }
  for (const [id, t] of typeSites) if (t.type === t.all) { const e = edges.get(id); e.role = 'type-only'; e.roleRule = 'ts:import-type'; }
  // The build layer's own notes (a repo with no build, an unlistable tree) are facts about coverage: said, not dropped.
  for (const n of build.notes || []) notEvaluated.push({ what: 'build', reason: n });
  for (const c of langs.computed) notEvaluated.push({ what: `${c.from}:${c.line}`, reason: `computed import ${c.text}: needs evaluation` });
  for (const n of langs.notes || []) notEvaluated.push(n); // tsconfig that does not parse, an alias with no file (Q-026)

  // ---- what cannot be an edge
  for (const c of syntax.computed) notEvaluated.push({ what: `${c.from}:${c.line}`, reason: `computed include ${c.text}: needs macro evaluation` });
  for (const x of syntax.ambiguous || []) notEvaluated.push({ what: `${x.from}:${x.line}`, reason: `ambiguous: include "${x.spelled}" is found by the include dirs read as text from ${x.listfile} in several places (${x.candidates.join(', ')}): not resolved through them` });
  for (const s of syntax.skipped) notEvaluated.push({ what: `${s.from}:${s.line}`, reason: `include-like line not read: ${s.reason}` });
  for (const p of syntax.problems) notEvaluated.push({ what: p.line ? `${p.from}:${p.line}` : p.from, reason: p.text });
  for (const u of build.unclaimedSources || []) notEvaluated.push({ what: u, reason: 'tracked source claimed by no target in any declared configuration (may be platform-only)' });
  // A no-build crawl ran no configure at all: its own note says so, and this one would contradict it (critic L5).
  if (!build.declared && !build.configurations.some((c: any) => c.name === 'no-build')) notEvaluated.push({ what: 'configurations', reason: 'none declared in .loupe/config.json: one default configure stands for all' });

  // A generated missing node needs a generates edge or a note (G6).
  for (const n of nodes.values()) if (n.kind === 'missing' && n.missing.reason === 'generated' && !n.missing.note && ![...edges.values()].some((e) => e.dst === n.id && e.kind === 'generates'))
    n.missing.note = 'a build output (the build lists it as generated)';

  // ---- dialect (Q-024): chosen by the repo's .loupe/config.json, else by `crawl --dialect` (said so), else none
  const rc = readRoleConfig(repo);
  // The repo's own fact about what lives outside it (Q-025: siblings, ADR 0019), applied last and only to what is still
  // unknown and is not a tracked path (a binary or symlink is there, never "a sibling repo"); an entry that matched
  // nothing is said, so a stale config shows.
  const usedPrefix = new Set<string>(), trackedPaths = new Set(tracked);
  for (const n of [...nodes.values()].sort((a, b) => by(a.id, b.id))) if (n.kind === 'missing' && n.missing.reason === 'unknown' && !trackedPaths.has(n.path)) {
    const hits = rc.siblings.filter((x) => (x.endsWith('/') ? n.path.startsWith(x) : n.path === x)), sib = hits[0];
    if (sib) { n.missing = { reason: 'sibling', note: `${sib.endsWith('/') ? `a sibling repo under ${sib}` : `a sibling repo's file, named exactly`} (the repo's .loupe/config.json, siblings)` }; for (const x of hits) usedPrefix.add(x); } // every match counts as used: an overlap is not stale
  }
  for (const k of rc.siblings) if (!usedPrefix.has(k)) notEvaluated.push({ what: '.loupe/config.json', reason: `siblings ${k.endsWith('/') ? 'prefix' : 'file name'} ${k} matched no missing file` });
  if (opts.dialect && !DIALECTS[opts.dialect]) throw new Error(`crawl: unknown dialect "${opts.dialect}" (have: ${Object.keys(DIALECTS).join(', ')})`);
  const dialect = rc.dialect || opts.dialect || 'none';
  if (!rc.dialect && opts.dialect) notEvaluated.push({ what: 'dialect', reason: `${opts.dialect} chosen by crawl --dialect: the target has not declared one in .loupe/config.json` });
  if (rc.dialect && opts.dialect && opts.dialect !== rc.dialect) notEvaluated.push({ what: 'dialect', reason: `crawl --dialect ${opts.dialect} ignored: the target declares ${rc.dialect}, and the human-owned config wins` });
  for (const pr of rc.problems) notEvaluated.push({ what: '.loupe/config.json', reason: pr });
  // `runs` (each command's program, from the generates pass above) makes `generator` name the program, never its inputs.
  const targetsUnion = new Map<string, any>();
  for (const pc of build.perConfiguration) for (const t of pc.targets) { const u = targetsUnion.get(t.name) || { name: t.name, type: t.type, dependencies: [] as string[] }; for (const d of t.dependencies) if (!u.dependencies.includes(d)) u.dependencies.push(d); targetsUnion.set(t.name, u); }
  const fileNodes = [...nodes.values()].filter((n) => n.kind === 'file');
  const rep = assignRoles(fileNodes, [...edges.values()], [...targetsUnion.values()], dialect, rc, runs);
  if (rep.unroled) notEvaluated.push({ what: 'roles', reason: `${rep.unroled} files match no role rule (defaults${dialect !== 'none' ? ', ' + dialect : ''}, graph, config)` });
  if (rep.unreachedSources) notEvaluated.push({ what: 'roles', reason: `${rep.unreachedSources} source-dir files are neither built nor reached by any compile (role from their path only)` });
  for (const g of rep.unusedConfig) notEvaluated.push({ what: '.loupe/config.json', reason: `roles pattern "${g}" matches no file` });
  if (dialect === 'dsp-plugin') { // after roles: the bridge prefers product/gui registrations
    const br = guiBridge(repo, fileNodes.map((n) => ({ path: n.path, lang: n.lang, role: n.role })));
    for (const b of br.edges) {
      addEdge('file:' + b.from, 'file:' + b.to, 'call', 'static', { type: 'site', path: b.from, line: b.line, resolution: 'syntactic', signature: b.names.join(',') }, null, true);
      const e = edges.get(edgeId('file:' + b.from, 'file:' + b.to, 'call')); e.role = 'bridge'; e.roleRule = 'dsp-plugin:bridge/bind';
    }
    if (br.nonLiteral) notEvaluated.push({ what: 'gui bridge', reason: `${br.nonLiteral} .bind(...) registrations name the function by a variable: not matched` });
    if (br.dropped) notEvaluated.push({ what: 'gui bridge', reason: `${br.dropped} registrations in test/tool files of names a product or gui file also registers: not drawn` });
  }

  const edgeList = [...edges.values()].map((e) => {
    const out: any = { id: e.id, src: e.src, dst: e.dst, kind: e.kind, provenance: e.provenance, evidence: e.evidence, count: e.evidence.length };
    if (e.role) { out.role = e.role; out.roleRule = e.roleRule; }
    const c = e.all ? undefined : narrow(e.cfg); if (c) out.configs = c;
    return out;
  });
  const fileCount = [...nodes.values()].filter((n) => n.kind === 'file').length;
  const graph = {
    schema: 'loupe.graph/0.3.3',
    source: { repo: repoName(repo), commit, commitTime, dirty },
    crawler: {
      name: 'loupe-crawler', version: '0.1.0', granularity: 'file',
      languages: [...new Set([...nodes.values()].filter((n) => n.kind === 'file').map((n) => n.lang))].sort(by),
      dialect: { name: dialect, version: DIALECTS[dialect] },
      scope: { include: ['every tracked file'], exclude: ['binary content (binary)', 'git submodules (submodule)', 'symlinks (symlink)', 'tracked files not readable on disk (unreadable)'], resolution: 'build' },
      inventory: { files: tracked.length, crawled: fileCount, excluded: [
        ...(binaryCount ? [{ reason: 'binary', count: binaryCount, byExt: Object.fromEntries(Object.entries(binary).sort()) }] : []),
        ...Object.entries(specialCount).sort().map(([reason, byExt]) => ({ reason, count: Object.values(byExt).reduce((a, b) => a + b, 0), byExt: Object.fromEntries(Object.entries(byExt).sort()) })),
        ...(unreadable ? [{ reason: 'unreadable', count: unreadable }] : []) ] },
      configurations: build.configurations.map((c: any) => ({ name: c.name, args: c.args, ...(c.buildType != null ? { buildType: c.buildType } : {}) })),
      // One entry per fact: the same command seen in every configuration is listed once.
      notEvaluated: [...new Map(notEvaluated.map((n) => [n.what + '\u0000' + n.reason, n])).values()].sort((a, b) => by(a.what, b.what) || by(a.reason, b.reason)),
    },
    nodes: [...nodes.values()],
    edges: edgeList,
  };
  const gText = canonicalGraph(graph);
  // An empty overlay and view bound to this graph, so the snapshot is complete and checkable before any agent runs.
  const overlay = { schema: 'loupe.overlay/0.2', graph: { hash: sha256(gText) }, edges: [], roles: [], conditions: [] };
  const oText = canonicalDoc(overlay);
  const view = { schema: 'loupe.view/0.2', graph: { hash: sha256(gText) }, overlay: { hash: sha256(oText) }, dialect: { name: dialect, version: DIALECTS[dialect] }, settings: { hubPlacement: 'group' }, elements: [], exemptions: [] };
  return { graph: gText, overlay: oText, view: canonicalDoc(view) };
}
