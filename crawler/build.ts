// Build layer of the P1a crawler (ROADMAP Q-012; ADRs 0026, 0027, 0028).
// Runs `cmake` configure (never a build) once per declared configuration, into a scratch directory OUTSIDE the
// target tree, with File API queries and an expanded JSON trace, then reads the reply as data.
//
// Contract with the target repo (HORDE response-002): the scratch directory is always deleted, also on failure and
// on Ctrl-C; configure output is parsed as JSON and nothing in it is executed or evaluated; configuration args are
// limited to an allowlist, so a config file cannot turn "configure into a scratch dir" into anything else.
// Determinism (Q-012 criterion 6): no timestamps; every path is repo-relative, `${build}/...`, or `${external}/…`;
// CMake-affecting environment variables are cleared (they would silently override a declared configuration);
// arrays with no order meaning are sorted; toolchain-specific values go to `environment`, not compared.
//
// Revised 2026-10-16 after critic review: define leaks, external sources collapsing, args escaping the scratch dir,
// custom-command parsing (TARGET form, several COMMANDs, list values, relative paths, byproducts), Ctrl-C cleanup,
// multi-config generators, pseudo-sources of custom targets.
//
// TypeScript is run by Node's built-in type stripping (no compiler, no dependency): only erasable syntax here.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, realpathSync, existsSync, lstatSync,
  openSync, readSync, closeSync } from 'node:fs';
import { join, relative, isAbsolute, sep, posix, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';

export type Configuration = { name: string; args: string[] };
type Source = { path: string; generated: boolean; compiled: boolean; language: string | null };
type Target = { name: string; type: string; definedIn: { file: string; line: number } | null; dependencies: string[]; sources: Source[];
  compileGroups: { language: string; includes: string[]; defines: string[]; sources: string[] }[] };
type CustomCommand = { file: string; line: number; target: string | null; stage: string | null; outputs: string[];
  byproducts: string[]; depends: string[]; commands: string[][]; command?: string };

const DEFAULT: Configuration[] = [{ name: 'default', args: [] }];
// "Unclaimed" covers files a compiler would compile (headers are usually not listed in targets, so they would flood
// the list and say nothing).
const COMPILED_EXT = /\.(c|cc|cpp|cxx|c\+\+|m|mm)$/i;
const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ---- configuration: human-owned, but held to what "configure into a scratch directory" means
// Flags that take their value as the next argument, and flags that carry it inline. Anything else (-B, -S, --build,
// -E, -P, --preset, --trace*, --graphviz, --profiling-*, --install, --fresh ...) is refused: each could write outside
// the scratch directory, run something other than a configure, or override what the crawler controls.
const ALLOW_WITH_VALUE = new Set(['-G', '-T', '-A', '-C', '--toolchain']);
const ALLOW_INLINE = [/^-D./, /^-U./, /^-W(no-)?(dev|deprecated)$/, /^-W(no-)?error=(dev|deprecated)$/, /^--toolchain=./, /^-G./, /^-T./, /^-A./];

export function checkArgs(args: string[]): void {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (typeof a !== 'string') throw new Error('.loupe/config.json: args must be strings');
    if (ALLOW_WITH_VALUE.has(a)) { if (i + 1 >= args.length) throw new Error(`.loupe/config.json: ${a} needs a value`); i++; continue; }
    if (ALLOW_INLINE.some((r) => r.test(a))) continue;
    throw new Error(`.loupe/config.json: argument "${a}" is not allowed (allowed: -G -T -A -C --toolchain -D -U -W)`);
  }
}

export function readLoupeConfig(repo: string): { configurations: Configuration[]; declared: boolean } {
  const p = join(repo, '.loupe', 'config.json');
  if (!existsSync(p)) return { configurations: DEFAULT, declared: false };
  const cfg = JSON.parse(readFileSync(p, 'utf8')) as { configurations?: Configuration[] };
  const list = cfg.configurations && cfg.configurations.length ? cfg.configurations : DEFAULT;
  const names = new Set<string>();
  for (const c of list) {
    if (typeof c.name !== 'string' || !c.name || !Array.isArray(c.args)) throw new Error('.loupe/config.json: each configuration needs a name and an args array');
    if (names.has(c.name)) throw new Error(`.loupe/config.json: configuration name "${c.name}" is used twice`);
    names.add(c.name);
    checkArgs(c.args);
  }
  return { configurations: list, declared: !!(cfg.configurations && cfg.configurations.length) };
}

// ---- paths
const realCache = new Map<string, string>();
function safeReal(p: string): string {
  let r = realCache.get(p);
  if (r === undefined) { try { r = realpathSync(p); } catch { r = p; } realCache.set(p, r); }
  return r;
}
// An absolute path outside the repo and the build dir keeps only its last component: enough to keep two external
// files apart and readable, without this machine's directory layout (doctrine: never commit machine identity).
const externalName = (p: string) => '${external}/' + basename(p.replace(/[\\/]+$/, ''));

function makeNormalizer(repo: string, build: string) {
  const roots: [string, string][] = [];
  for (const r of new Set([repo, safeReal(repo)])) roots.push([r, '']);
  for (const b of new Set([build, safeReal(build)])) roots.push([b, '${build}']);
  roots.sort((a, b) => b[0].length - a[0].length);
  return (p: string): string => {
    if (!isAbsolute(p)) return posix.normalize(p.split(sep).join('/'));
    for (const [root, tag] of roots) {
      if (p === root || p.startsWith(root + sep) || p.startsWith(root + '/')) {
        const rel = relative(root, p).split(sep).join('/');
        return tag ? (rel ? `${tag}/${rel}` : tag) : rel || '.';
      }
    }
    return externalName(p);
  };
}

// Free text (defines, command arguments): the repo becomes `${source}`, the build dir `${build}`, and every other
// absolute path token becomes `${external}/<last component>`. Token-wise, so `X=/abs/path` is caught too.
// `\/(?!\/)`: a `//` after `:` is a URL (https://...), not a path, and is left alone.
const ABS_TOKEN = /(^|[\s=:;,"'(<])((?:\/(?!\/)|[A-Za-z]:[\\/])[^\s;,"')>]*)/g;
function makeTextNormalizer(repo: string, build: string) {
  const pairs: [string, string][] = [];
  for (const b of new Set([build, safeReal(build)])) pairs.push([b, '${build}']);
  for (const r of new Set([repo, safeReal(repo)])) pairs.push([r, '${source}']);
  pairs.sort((a, b) => b[0].length - a[0].length);
  return (s: string): string => {
    let out = s;
    for (const [from, to] of pairs) out = out.split(from).join(to);
    return out.replace(ABS_TOKEN, (_m, pre: string, path: string) => pre + externalName(path));
  };
}

// ---- configure
function writeQueries(build: string) {
  const q = join(build, '.cmake', 'api', 'v1', 'query');
  mkdirSync(q, { recursive: true });
  for (const k of ['codemodel-v2', 'cmakeFiles-v1', 'toolchains-v1']) writeFileSync(join(q, k), '');
}

function readReply(build: string) {
  const dir = join(build, '.cmake', 'api', 'v1', 'reply');
  const idxName = readdirSync(dir).filter((f) => f.startsWith('index-') && f.endsWith('.json')).sort().pop();
  if (!idxName) throw new Error('cmake wrote no File API reply index');
  const index = JSON.parse(readFileSync(join(dir, idxName), 'utf8'));
  const obj = (kind: string) => {
    const o = index.objects.find((x: { kind: string }) => x.kind === kind);
    return o ? JSON.parse(readFileSync(join(dir, o.jsonFile), 'utf8')) : null;
  };
  return { index, dir, codemodel: obj('codemodel'), toolchains: obj('toolchains'), cmakeFiles: obj('cmakeFiles') };
}

// Environment variables CMake reads at configure time that would silently override a declared configuration.
const CLEARED_ENV = ['CMAKE_GENERATOR', 'CMAKE_GENERATOR_PLATFORM', 'CMAKE_GENERATOR_TOOLSET', 'CMAKE_GENERATOR_INSTANCE',
  'CMAKE_BUILD_TYPE', 'CMAKE_CONFIGURATION_TYPES', 'CMAKE_TOOLCHAIN_FILE', 'CMAKE_EXPORT_COMPILE_COMMANDS', 'CMAKE_PREFIX_PATH'];
// Variables that change the toolchain: kept (the build needs them), but their NAMES are recorded in `environment`.
const RECORDED_ENV = ['CC', 'CXX', 'CFLAGS', 'CXXFLAGS', 'CPPFLAGS', 'LDFLAGS', 'SDKROOT', 'MACOSX_DEPLOYMENT_TARGET', 'DEVELOPER_DIR'];

// Every scratch directory currently alive, so a signal handler can remove them. execFileSync blocks the event loop:
// the JS handler runs once the child has died and `finally` has run; without any handler Node would exit at once.
const liveScratch = new Set<string>();
const SIGNAL_EXIT: Record<string, number> = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
let handlersOn = false;
function installSignalCleanup() {
  if (handlersOn) return; handlersOn = true;
  const codes = SIGNAL_EXIT;
  for (const sig of Object.keys(codes)) {
    process.on(sig, () => { for (const d of liveScratch) rmSync(d, { recursive: true, force: true }); process.exit(codes[sig]); });
  }
}

// ---- trace: streamed line by line (a JUCE-sized trace is large); cheap substring test before JSON.parse.
function* traceLines(file: string): Generator<string> {
  const fd = openSync(file, 'r'), buf = Buffer.alloc(1 << 20);
  let rest = '';
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      const parts = (rest + buf.toString('utf8', 0, n)).split('\n');
      rest = parts.pop() as string;
      yield* parts;
    }
    if (rest) yield rest;
  } finally { closeSync(fd); }
}

// add_custom_command and add_custom_target keywords (CMake docs). Flags take no value; ONE_KW take exactly one; the
// rest take a list (ALL is a flag of add_custom_target only, handled there). add_custom_target is read too (Q-009): HORDE's build stamp is one, and its BYPRODUCTS were dropped
// without a trace when only add_custom_command was read.
const FLAG_KW = new Set(['VERBATIM', 'APPEND', 'USES_TERMINAL', 'CODEGEN', 'COMMAND_EXPAND_LISTS', 'DEPENDS_EXPLICIT_ONLY', 'PRE_BUILD', 'PRE_LINK', 'POST_BUILD']);
const ONE_KW = new Set(['WORKING_DIRECTORY', 'COMMENT', 'DEPFILE', 'MAIN_DEPENDENCY', 'JOB_POOL', 'JOB_SERVER_AWARE', 'TARGET']);
const MULTI_KW = new Set(['OUTPUT', 'COMMAND', 'ARGS', 'DEPENDS', 'BYPRODUCTS', 'IMPLICIT_DEPENDS', 'SOURCES']);

function parseTrace(file: string, repo: string, build: string, normPath: (p: string) => string, normText: (s: string) => string): CustomCommand[] {
  if (!existsSync(file)) return [];
  const out: CustomCommand[] = [];
  const realRepo = safeReal(repo);
  for (const line of traceLines(file)) {
    if (!line.includes('add_custom_')) continue;
    let ev: { cmd?: string; file?: string; line?: number; args?: string[] };
    try { ev = JSON.parse(line); } catch { continue; } // non-JSON lines are data we skip
    const cmd = (ev.cmd || '').toLowerCase();
    if ((cmd !== 'add_custom_command' && cmd !== 'add_custom_target') || !ev.file || !Array.isArray(ev.args)) continue;
    // Only the target's own CMake files: CMake modules and included files outside the repo are not its rules.
    const f = safeReal(ev.file);
    if (!(f === realRepo || f.startsWith(realRepo + sep))) continue;
    const srcDir = dirname(f), relDir = relative(realRepo, srcDir);
    const binDir = relDir ? join(build, relDir) : build;
    const one: Record<string, string> = {};
    const multi: Record<string, string[]> = { OUTPUT: [], DEPENDS: [], BYPRODUCTS: [], IMPLICIT_DEPENDS: [], SOURCES: [] };
    const commands: string[][] = [];
    let key = '', stage: string | null = null;
    // add_custom_target(Name [ALL] [command args...] KEYWORDS...): the name is the owning target, and words before the
    // first keyword are a command of their own.
    const args = ev.args.slice();
    if (cmd === 'add_custom_target') { one.TARGET = args.shift() || ''; stage = 'CUSTOM_TARGET'; key = 'COMMAND'; commands.push([]); }
    for (const a of args) {
      if (a === 'ALL' && cmd === 'add_custom_target') continue; // ALL builds it by default; the command words go on
      if (FLAG_KW.has(a)) { if (a === 'PRE_BUILD' || a === 'PRE_LINK' || a === 'POST_BUILD') stage = a; key = ''; continue; }
      if (ONE_KW.has(a) || MULTI_KW.has(a)) { key = a; if (a === 'COMMAND') commands.push([]); continue; }
      if (!key) continue;
      if (ONE_KW.has(key)) { one[key] = a; key = ''; continue; }
      if (key === 'COMMAND' || key === 'ARGS') { if (!commands.length) commands.push([]); commands[commands.length - 1].push(a); continue; }
      multi[key].push(a);
    }
    // With --trace-expand a list variable arrives as one "a;b" argument: split it where a list of paths is meant.
    const split = (xs: string[]) => xs.flatMap((x) => x.split(';')).filter(Boolean);
    // CMake's rules: relative OUTPUT and BYPRODUCTS are in the current BINARY dir; a relative DEPENDS names a file in
    // the current SOURCE dir if one exists there, otherwise a target or a file made elsewhere (kept as a name).
    const inBin = (p: string) => normPath(isAbsolute(p) ? p : join(binDir, p));
    const dep = (p: string) => (isAbsolute(p) ? normPath(p) : existsSync(join(srcDir, p)) ? normPath(join(srcDir, p)) : `name:${p}`);
    const deps = split([...multi.DEPENDS, ...(one.MAIN_DEPENDENCY ? [one.MAIN_DEPENDENCY] : [])]).map(dep);
    out.push({
      file: normPath(f), line: ev.line ?? 0, command: cmd,
      target: one.TARGET ?? null, stage: one.TARGET ? stage ?? 'POST_BUILD' : null,
      outputs: split(multi.OUTPUT).map(inBin).sort(by),
      byproducts: split(multi.BYPRODUCTS).map(inBin).sort(by),
      depends: [...new Set(deps)].sort(by),
      commands: commands.filter((c) => c.length).map((c) => c.map((a) => (isAbsolute(a) ? normPath(a) : normText(a)))),
    });
  }
  return out.sort((a, b) => by(a.file, b.file) || a.line - b.line);
}

// ---- CMake projects the root configure does not reach, read as TEXT (ROADMAP Q-046 criterion 1; Julian, poll
// 2026-11-29). HORDE's tools/engine-preview/CMakeLists.txt is a project of its own that FATAL_ERRORs without an
// external input, so configuring it is not an option; nothing in it is ever executed. From its text alone: the dirs of
// include_directories and target_include_directories, the OUTPUT of add_custom_command, and a file(WRITE) into the build
// tree. A subdirectory it adds is read with it, and a function's include dirs at each call (Julian, 2026-12-23).
// cmake-differential.ts holds this read against the real cmake on a list of cases: there it reports no dir cmake does
// not use. That bounds those cases, not CMake. A path inside an if() or loop is taken and said to be conditional. Everything learned this
// way is `syntactic` downstream (a site's `from` names the CMakeLists), never `build`.
//
// Variables: only literal top-level set() (CACHE defaults included), evaluated top-down in file order, whose value is
// literal text and references to CMAKE_CURRENT_SOURCE_DIR, CMAKE_BINARY_DIR or variables already defined this way, and
// get_filename_component() of one such path (ABSOLUTE, REALPATH, DIRECTORY, PATH).
// Anything else ($ENV{}, $CACHE{}, generator expressions, an empty value, a variable set in control flow, by another
// command, by a function or macro of this file when it is called, or from outside) is unexpandable: the path is dropped
// and listed in `notEvaluated`, never guessed.
// Known blind spots, each made visible in `notEvaluated` rather than guessed around (critic rounds of 2026-12-09). This
// list is what the read KNOWS it cannot see; it does not claim to be complete (CMake can change state in more ways). Where
// it is unsure it drops: a CACHE default beside an earlier value, a function defined twice, whatever a subdirectory may
// change in its parent other than by a plain PARENT_SCOPE:
//  - include(), find_package(), cmake_language() and an add_subdirectory() whose path does not expand, is outside the repo
//    or is reached by the root configure run CMake code this read does not follow: it may set variables or define commands. One entry per call. Not followed as "taint everything": most paths
//    set after one would be lost for a risk the entry already states.
//    cmake_language() is the exception: it is taken to write every defined variable (it can call anything by name).
//  - execute_process(), configure_file() and the other file() forms that write make files in the build tree at configure time
//    (HORDE's choc-patched copy): what they make is not read, so an include dir in the build tree may hold more than
//    the outputs listed here. One entry per call.
//  - A CACHE default is used as the value, but a -D on the command line would replace it. One entry per such set().
//  - A write to a computed name (set(${X} ...), list(APPEND ${X} ...), a call m(${X}) of this file's function or macro)
//    whose name does not expand: a variable this read cannot name. One entry per call.
export type CMakeArg = { v: string; kind: 'unquoted' | 'quoted' | 'bracket' };
export type CMakeCommand = { name: string; line: number; args: CMakeArg[] };

// Escaped characters that must stay literal through expansion and list splitting: `\$` (never a reference) and `\;`
// (never a list separator). Also every `$` of a bracket argument, which CMake never expands. Control characters, so no
// source text can forge one; `lit` turns them back once a value is final.
const LIT_DOLLAR = '\u0003', LIT_SEMI = '\u0004';
const lit = (s: string) => s.split(LIT_DOLLAR).join('$').split(LIT_SEMI).join(';');

// The CMake language's command invocations: `name(args)`, line and bracket comments, quoted and bracket arguments,
// nested parentheses (kept as `(`/`)` arguments, as in if() conditions). Names are lowercased (CMake's are not
// case-sensitive). A stray character outside a command is skipped: this reads, it does not validate.
export function cmakeCommands(text: string): CMakeCommand[] {
  const out: CMakeCommand[] = [], n = text.length;
  let i = 0, line = 1;
  const lines = (a: number, b: number) => { for (let k = a; k < b; k++) if (text[k] === '\n') line++; };
  const bracket = (j: number) => /^\[(=*)\[/.exec(text.slice(j, j + 64));
  const skipComment = () => { // at '#': a bracket comment #[[...]] or a line comment
    const b = bracket(i + 1);
    if (b) { const close = ']' + b[1] + ']', k = text.indexOf(close, i + 1 + b[0].length), e = k < 0 ? n : k + close.length; lines(i, e); i = e; }
    else while (i < n && text[i] !== '\n') i++;
  };
  const escaped = (e: string) => (e === '$' ? LIT_DOLLAR : e === ';' ? LIT_SEMI : e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e);
  while (i < n) {
    const c = text[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '#') { skipComment(); continue; }
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i, i + 256));
    if (!m) { i++; continue; }
    const name = m[0].toLowerCase(), at = line;
    i += m[0].length;
    while (i < n && (text[i] === ' ' || text[i] === '\t')) i++;
    if (text[i] !== '(') continue;
    i++;
    const args: CMakeArg[] = [];
    for (let depth = 1; i < n && depth > 0;) {
      const d = text[i];
      if (d === '\n') { line++; i++; continue; }
      if (/\s/.test(d)) { i++; continue; }
      if (d === '#') { skipComment(); continue; }
      if (d === '(') { depth++; args.push({ v: '(', kind: 'unquoted' }); i++; continue; }
      if (d === ')') { if (--depth > 0) args.push({ v: ')', kind: 'unquoted' }); i++; continue; }
      if (d === '"') {
        let s = ''; i++;
        while (i < n && text[i] !== '"') {
          if (text[i] === '\\') { const e = text[i + 1] ?? ''; if (e === '\n') line++; else s += escaped(e); i += 2; continue; }
          if (text[i] === '\n') line++;
          s += text[i++];
        }
        i++; args.push({ v: s, kind: 'quoted' }); continue;
      }
      const b = bracket(i);
      if (b) {
        const close = ']' + b[1] + ']', start = i + b[0].length, k = text.indexOf(close, start), e = k < 0 ? n : k;
        lines(i, e); args.push({ v: text.slice(start, e).replace(/^\r?\n/, '').split('$').join(LIT_DOLLAR), kind: 'bracket' }); i = k < 0 ? n : k + close.length; continue;
      }
      // Unquoted. A quote inside one (-I"foo", CMake's legacy form) is part of it, kept with its quotes, up to the
      // closing quote: it neither ends the argument nor starts a new one.
      let s = '';
      while (i < n && !/[\s()#]/.test(text[i])) {
        if (text[i] === '\\') { if (text[i + 1] === '\n') line++; s += escaped(text[i + 1] ?? ''); i += 2; continue; } // a continued line still counts (critic LOW a)
        if (text[i] === '"') { const k = text.indexOf('"', i + 1), e = k < 0 ? n : k + 1; lines(i, e); s += text.slice(i, e); i = e; continue; }
        s += text[i++];
      }
      args.push({ v: s, kind: 'unquoted' });
    }
    out.push({ name, line: at, args });
  }
  return out;
}

// Stand-ins for the two roots a value may start from. Control characters, so no literal text can forge one.
const SRC_ROOT = '\u0001', BIN_ROOT = '\u0002';
type Val = string | { why: string };
// One argument, expanded against the literal variables known at this point. Returns the value or the first reference
// that cannot be expanded and why. Values in `env` are already expanded, and their literal `$` are LIT_DOLLAR, so a
// substituted value is never expanded a second time.
function expandArg(a: CMakeArg, env: Map<string, Val>): { v: string } | { ref: string; why: string } {
  if (a.kind === 'bracket') return { v: a.v }; // bracket arguments are never expanded (CMake's rule)
  let s = a.v;
  for (let guard = 0; guard < 1000; guard++) {
    const e = /\$(ENV|CACHE)\{([^}]*)\}/.exec(s);
    if (e) return { ref: e[0], why: e[1] === 'ENV' ? 'an environment variable, not text' : 'a cache entry, which the command line may set' };
    if (s.includes('$<')) return { ref: s.slice(s.indexOf('$<')).split(/[\s;]/)[0], why: 'a generator expression, evaluated only at generate time' };
    const m = /\$\{([^${}]*)\}/.exec(s);
    if (!m) { if (/\$\{/.test(s)) return { ref: s.slice(s.indexOf('${')), why: 'a nested or unterminated reference' }; return { v: s }; }
    const val = env.get(m[1]);
    if (val === undefined) return { ref: m[0], why: 'not set by a literal top-level set() earlier in this file' };
    if (typeof val !== 'string') return { ref: m[0], why: val.why };
    // An empty value in a path (critic M1): `${EXTRA}/inc` with an empty CACHE default would read as the absolute
    // `/inc`. Empty is what the command line is meant to fill, so it is unknown, never a path.
    if (val === '') return { ref: m[0], why: 'an empty value, which the command line is meant to fill' };
    s = s.slice(0, m.index) + val + s.slice(m.index + m[0].length);
  }
  return { ref: a.v, why: 'expands without end' };
}

const BLOCK_END: Record<string, string> = { if: 'endif', foreach: 'endforeach', while: 'endwhile', function: 'endfunction', macro: 'endmacro', block: 'endblock' };
const BLOCK_CLOSERS = new Set(Object.values(BLOCK_END));
// Commands that only read the bare names in their arguments (conditions, loop lists, definitions' parameter lists).
const READS_NAMES = new Set(['if', 'elseif', 'else', 'endif', 'while', 'endwhile', 'endforeach', 'function', 'endfunction', 'macro', 'endmacro', 'endblock']);
// What a function or macro sees of its arguments, whatever a variable of the name holds outside.
const ARG_VARS = ['ARGC', 'ARGV', 'ARGN', ...Array.from({ length: 10 }, (_, i) => `ARGV${i}`)];
// A path under a root, the root itself with nothing after it: text joined to it later must not look like a path inside.
const rooted = (root: string, rel: string) => (rel === '.' || rel === './' ? root : `${root}/${rel}`);
const ANY = '\u0000any'; // a cache write whose name does not expand
const SRC_KW = new Set(['STATIC', 'SHARED', 'MODULE', 'OBJECT', 'INTERFACE', 'UNKNOWN', 'EXCLUDE_FROM_ALL', 'WIN32', 'MACOSX_BUNDLE', 'PUBLIC', 'PRIVATE']);
const TID_KW = new Set(['SYSTEM', 'AFTER', 'BEFORE', 'INTERFACE', 'PUBLIC', 'PRIVATE']);
const NOT_FOLLOWED: Record<string, string> = {
  include: 'the CMake file it reads is not followed: variables it sets and commands it defines are not seen',
  add_subdirectory: "the subdirectory's CMakeLists.txt is not followed: its include dirs, outputs and PARENT_SCOPE variables are not seen",
  find_package: 'the package script it runs is not followed: variables it sets and commands it defines are not seen',
  cmake_language: 'the CMake code it calls or evaluates is not followed: every variable defined so far is taken as possibly changed',
};
// Commands that make files in the build tree at configure time (critic H1): not read, so an include dir there may hold
// files no OUTPUT names. file() only in its forms that write or copy.
const MAKES_FILES = new Set(['execute_process', 'configure_file']);
const FILE_WRITES = new Set(['WRITE', 'APPEND', 'TOUCH', 'TOUCH_NOCREATE', 'GENERATE', 'CONFIGURE', 'COPY', 'INSTALL', 'COPY_FILE', 'RENAME',
  'MAKE_DIRECTORY', 'DOWNLOAD', 'ARCHIVE_EXTRACT', 'ARCHIVE_CREATE', 'CREATE_LINK']);
// `file` on a dir or output: the CMakeLists.txt that states it, when it is not the project's own (a followed
// subdirectory). `how`: an output not made by add_custom_command. `covers`: dirs of followed subdirectories.
// `sources`: repo paths the project's targets list (by text: not checked to exist). The last two only when non-empty.
type Unreached = { file: string; dir: string; includeDirs: { path: string; line: number; file?: string }[];
  outputs: { path: string; line: number; file?: string; how?: 'file(WRITE)' }[]; covers?: string[]; sources?: string[];
  notEvaluated: { what: string; reason: string }[] };
// What the reader may ask about the repo: the text of a CMakeLists.txt it may follow (tracked, and not reached by the
// root configure: real facts win), or null; and whether a repo path passes through a symlink.
export type ReadRepo = { follow: (file: string) => string | null; linked: (rel: string) => boolean };
type FnDef = { file: string; line: number; macro: boolean; params: string[]; body: CMakeCommand[] };
type Block = { name: string; line: number; file?: string }; // `file`: when it is not in the file being read

const lineOf = (what: string) => Number(what.slice(what.lastIndexOf(':') + 1)) || 0;
const fileOf = (what: string) => what.slice(0, what.lastIndexOf(':'));
// An unconditional return() ends a file, or a function's body, for CMake: nothing after it runs, so nothing after it is
// read (critic L2). The return() itself is kept: its PROPAGATE hands variables up.
function liveCommands(all: CMakeCommand[]): CMakeCommand[] {
  const cmds: CMakeCommand[] = [];
  let d = 0;
  for (const c of all) { if (c.name === 'return' && d === 0) { cmds.push(c); break; } if (BLOCK_END[c.name]) d++; else if (BLOCK_CLOSERS.has(c.name)) d--; cmds.push(c); }
  return cmds;
}
// Reads one unreached CMake project from its CMakeLists.txt. `file` is repo-relative. With `repo`, the subdirectories
// it adds by a path that expands are read with it (Julian, 2026-12-23), as CMake runs them: with a copy of its
// variables, handing back only what they set with PARENT_SCOPE, and the functions they define.
export function readUnreachedCMake(file: string, text: string, repo: ReadRepo | null = null): Unreached | null {
  // "A CMake project" = a project() call outside any function/macro body. Without one it is a fragment of some other
  // project, not a build of its own: read only where a project adds it (criterion 1).
  let fdepth = 0, isProject = false;
  for (const c of liveCommands(cmakeCommands(text))) {
    if (c.name === 'function' || c.name === 'macro') fdepth++;
    else if (c.name === 'endfunction' || c.name === 'endmacro') fdepth--;
    else if (c.name === 'project' && fdepth === 0) isProject = true;
  }
  if (!isProject) return null;
  const top = posix.dirname(file);
  const res: Unreached = { file, dir: top, includeDirs: [], outputs: [], notEvaluated: [] };
  const covers = new Set<string>(), sources = new Set<string>();
  // Names some file of the project may have put in the cache (one namespace for all of them, the first entry wins), and
  // every one a CACHE write touched, in reading order.
  const cached = new Set<string>(), cacheTouched: string[] = [];
  // Below 3.13 (CMP0076 OLD) a relative target_sources() path belongs to the target's dir, not the file's.
  // Judged per file: its own cmake_minimum_required(), else that of the file that adds it. Null: none states one.
  const oldPolicy = (text: string): boolean | null => {
    const m = cmakeCommands(text).find((c) => c.name === 'cmake_minimum_required')?.args[1]?.v.match(/^(\d+)\.(\d+)/);
    return m ? Number(m[1]) < 3 || (Number(m[1]) === 3 && Number(m[2]) < 13) : null;
  };
  const oldIn = new Map<string, boolean>();
  // Commands in function bodies, listed at the end unless the function was called and the command read there.
  const unread: { def: string; what: string; reason: string }[] = [], called = new Set<string>();
  // CMAKE_BINARY_DIR of an unreached project is ITS OWN build tree, never the root's: it is mapped to
  // `${build}/<project dir>`, so its outputs can never take the id of a root output of the same name in `${build}/`.
  // A subdirectory shares it (CMake's CMAKE_BINARY_DIR is the top project's).
  readList(file, text, new Map<string, Val>([['CMAKE_BINARY_DIR', BIN_ROOT]]), new Map(), [file], null);
  for (const u of unread) if (!called.has(u.def)) res.notEvaluated.push({ what: u.what, reason: u.reason });

  // A value that expanded, made into a path the crawl can name. `base`: where a relative path is taken from (the
  // source dir for include dirs, the project's binary dir for OUTPUT, as CMake does). `cur`: the dir being read.
  function place(v: string, base: 'src' | 'bin', cur: string): { path: string } | { why: string } {
    if (v.slice(1).includes(SRC_ROOT) || v.slice(1).includes(BIN_ROOT)) return { why: 'a directory variable in the middle of a value is not a path' };
    if ((v[0] === SRC_ROOT || v[0] === BIN_ROOT) && v.length > 1 && !/[\\/]/.test(v[1])) return { why: 'text is joined to a root directory\'s own name, which is not known' };
    if (v[0] !== SRC_ROOT && v[0] !== BIN_ROOT) {
      // An absolute literal is outside the repo: its last component only, as the crawler's other external paths.
      if (/^([\\/]|[A-Za-z]:[\\/])/.test(v)) return { path: '${external}/' + posix.basename(v.replace(/\\/g, '/').replace(/\/+$/, '')) };
      if (base === 'bin' && cur !== top) return { why: "it is relative to the subdirectory's own build dir, which is not read" };
      v = (base === 'src' ? `${SRC_ROOT}/${cur}/` : `${BIN_ROOT}/`) + v;
    }
    const rel = posix.normalize('./' + v.slice(1).replace(/\\/g, '/')).replace(/\/+$/, '');
    if (v[0] === BIN_ROOT) {
      if (rel === '..' || rel.startsWith('../')) return { why: "it leaves the project's own build tree" };
      return { path: rel === '.' ? `\${build}/${top}` : `\${build}/${top}/${rel}` };
    }
    // Above the repo root (HORDE's ${HORDE_REPO_ROOT}/.. ): outside the repo, the crawler's external handling.
    if (rel === '..' || rel.startsWith('../')) return { path: '${external}/' + posix.basename(rel) };
    return { path: rel };
  }

  // One CMakeLists.txt. `inherited`: the variables it starts with (copied); `fns`: the functions defined so far, by
  // lowercased name, shared by every file of the project as CMake shares them. `outer`: the block it was added inside.
  // Returns what it hands to its parent; `all`: why nothing its parent holds can be trusted any more, if so.
  function readList(file: string, text: string, inherited: Map<string, Val>, fns: Map<string, FnDef[]>, active: string[], outer: Block | null): { handed: Map<string, Val>; all: string | null } {
    const dir = posix.dirname(file), cmds = liveCommands(cmakeCommands(text)), handed = new Map<string, Val>();
    const env = new Map(inherited); env.set('CMAKE_CURRENT_SOURCE_DIR', `${SRC_ROOT}/${dir}`);
    const own = file === res.file ? {} : { file };
    oldIn.set(file, oldPolicy(text) ?? oldIn.get(active[active.length - 2] ?? '') ?? true);
    const targetsHere = new Set(cmds.filter((c) => /^add_(executable|library)$/.test(c.name) && c.args[0]).map((c) => c.args[0].v));
    const say = (line: number, reason: string, f = file) => res.notEvaluated.push({ what: `${f}:${line}`, reason });
    const defined = new Set<string>([...inherited.keys()].filter((n) => n !== 'CMAKE_BINARY_DIR' && n !== 'CMAKE_CURRENT_SOURCE_DIR')); // names a top-level set() defines anywhere, or inherited: candidates for tainting
    { let d = 0; for (const c of cmds) { if (BLOCK_END[c.name]) d++; else if (BLOCK_CLOSERS.has(c.name)) d--; else if ((c.name === 'set' || c.name === 'get_filename_component') && d === 0 && c.args[0]) defined.add(lit(c.args[0].v)); } }
    // Definitions at ANY depth (critic H2: one inside an if() is still callable); a body includes any definition nested
    // in it (over-tainting the outer one, the safe side). A name defined twice keeps both bodies.
    for (let k = 0; k < cmds.length; k++) {
      const c = cmds[k];
      if ((c.name !== 'function' && c.name !== 'macro') || !c.args[0]) continue;
      const name = lit(c.args[0].v).toLowerCase(), body: CMakeCommand[] = [];
      for (let j = k + 1, d = 1; j < cmds.length; j++) {
        const x = cmds[j];
        if (BLOCK_END[x.name]) d++; else if (BLOCK_CLOSERS.has(x.name) && --d === 0) break;
        body.push(x);
      }
      if (!(fns.get(name) || []).some((f) => f.file === file && f.line === c.line)) fns.set(name, [...(fns.get(name) || []), { file, line: c.line, macro: c.name === 'macro', params: c.args.slice(1).map((a) => lit(a.v)), body }]);
    }
    // Names a command may write: set/unset/foreach name theirs first (any argument kind: set("D" x) names D too);
    // any other command (list, string, option, file, get_filename_component, a call...) is taken to write every literal
    // argument, quoted or not, that names a defined variable (critic H1: list(APPEND "D" b) writes D). Over-tainting
    // only drops a path to notEvaluated; under-tainting would guess, so the rule leans this way.
    // An argument holding `${` (critic H2) is a name only once expanded: written if it expands to a defined variable.
    const nameOf = (a: CMakeArg): string | null => {
      if (a.kind === 'bracket' || !a.v.includes('${')) return lit(a.v);
      const e = expandArg(a, env);
      return 'ref' in e ? null : lit(e.v);
    };
    const plain = (a: CMakeArg) => (a.kind !== 'bracket' && a.v.includes('${') ? null : lit(a.v));
    // Every name these commands, or any known body, may write to the cache; ANY for one that is not literal.
    const cacheWrites = (list: CMakeCommand[]): string[] => [...list, ...[...fns.values()].flatMap((l) => l.flatMap((f) => f.body))].flatMap((x) => {
      if (x.name === 'cmake_language') return [ANY];
      if (x.name === 'set_property') { const p = x.args.findIndex((a) => a.v === 'PROPERTY'); return x.args[0]?.v === 'CACHE' ? x.args.slice(1, p < 0 ? undefined : p).map((a) => plain(a) ?? ANY) : []; }
      return x.args[0] && (x.args.some((a) => a.v === 'CACHE') || x.name === 'option' || /^find_(path|file|library|program)$/.test(x.name)) ? [plain(x.args[0]) ?? ANY] : [];
    });
    // Writes through a name a body computes (critic F4). `at`: the parameters it writes through as `${param}`, which a
    // call's arguments name; any other computed name could be any variable: `inside` the body, and `outside`, in its
    // caller (a macro's every write, a function's PARENT_SCOPE and PROPAGATE).
    type Wild = { inside: boolean; outside: boolean; at: Set<number> };
    let wild = new Map<string, Wild>();
    const nameArgs = (c: CMakeCommand): CMakeArg[] => {
      if (c.name === 'set' || c.name === 'unset' || c.name === 'foreach' || c.name === 'get_filename_component') return c.args.slice(0, 1);
      if (c.name === 'list' || c.name === 'math' || (c.name === 'string' && ['JSON', 'APPEND', 'PREPEND', 'CONCAT'].includes(c.args[0]?.v))) return c.args.slice(1, 2);
      if (c.name === 'return') return c.args.slice(1);
      return [...(wild.get(c.name)?.at || [])].flatMap((i) => (c.args[i] ? [c.args[i]] : []));
    };
    const learnWild = () => {
      wild = new Map([...fns.keys()].map((k) => [k, { inside: false, outside: false, at: new Set<number>() }]));
      for (let grew = true; grew;) {
        grew = false;
        for (const [k, defs] of fns) for (const f of defs) for (const x of f.body) {
          const w = wild.get(k)!, was = `${w.inside}${w.outside}${w.at.size}`, up = f.macro || x.name === 'return' || x.args.some((a) => a.v === 'PARENT_SCOPE');
          if (wild.get(x.name)?.outside) { w.inside = true; if (f.macro) w.outside = true; }
          for (const a of nameArgs(x)) if (plain(a) === null) {
            const i = f.params.findIndex((p) => a.v === `\${${p}}`);
            if (i >= 0) w.at.add(i); else { w.inside = true; if (up) w.outside = true; }
          }
          if (`${w.inside}${w.outside}${w.at.size}` !== was) grew = true;
        }
      }
    };
    // A call that may write any variable of its caller, by what its body computes or by an argument that does not expand.
    const wildCall = (c: CMakeCommand) => !!wild.get(c.name) && (wild.get(c.name)!.outside || nameArgs(c).some((a) => nameOf(a) === null));
    // What each function or macro may write when called (its body's writes, PARENT_SCOPE or not, and those of the
    // functions it calls, to a fixed point). Applied at each CALL, not at the definition (critic H1): a variable
    // defined between the definition and the call would otherwise keep a value the call changes. Recomputed when a
    // subdirectory adds functions: which names count as variables depends on the file that calls.
    let fnWrites = new Map<string, Set<string>>();
    const writes = (c: CMakeCommand): string[] => {
      const w = fnWrites.get(c.name), out = w ? [...w] : [];
      if (c.name === 'cmake_language') return [...out, ...defined]; // can call or evaluate anything by name
      if (c.name === 'foreach') { const k = c.args.findIndex((a) => a.v === 'IN'); return [...out, ...c.args.slice(0, k > 0 ? k : 1).map(nameOf).filter((n): n is string => !!n)]; } // several with ZIP_LISTS
      if (c.name === 'cmake_parse_arguments') { // writes <prefix>_<keyword>, for keywords not worth reading: every such name
        const a = c.args[c.args[0]?.v === 'PARSE_ARGV' ? 2 : 0], n = a ? nameOf(a) : null;
        return [...out, ...[...defined].filter((d) => n === null || d.startsWith(n + '_'))];
      }
      if (c.name === 'set' || c.name === 'unset') { const n = c.args[0] ? nameOf(c.args[0]) : null; return n ? [...out, n] : out; }
      if (READS_NAMES.has(c.name)) return out;
      return [...out, ...c.args.map(nameOf).filter((n): n is string => !!n && defined.has(n))];
    };
    const learnWrites = () => {
      learnWild();
      fnWrites = new Map([...fns.keys()].map((k) => [k, new Set<string>()]));
      for (let grew = true; grew;) {
        grew = false;
        for (const [k, defs] of fns) { const s = fnWrites.get(k)!, n0 = s.size; for (const f of defs) for (const c of f.body) for (const w of writes(c)) s.add(w); if (s.size > n0) grew = true; }
      }
    };
    learnWrites();
    // The name positions whose name does not expand: a write this read cannot name (listed, critic H2). Only where an
    // argument is a name for sure (set/unset/foreach, list's variable) or may be (any argument of this project's
    // function or macro); elsewhere a `${X}` argument is a value, and listing every one would bury the real cases.
    const computedNames = (c: CMakeCommand): string[] => {
      const at = c.name === 'set' || c.name === 'unset' || c.name === 'foreach' ? c.args.slice(0, 1) : c.name === 'list' ? c.args.slice(1, 2) : fns.has(c.name) ? c.args : [];
      return at.filter((a) => a.kind !== 'bracket' && a.v.includes('${') && nameOf(a) === null).map((a) => lit(a.v));
    };
    // foreach(v A B) set(${v} "${${v}}" PARENT_SCOPE) endforeach(): each named variable handed up as it stands
    // (HORDE's tools/rack hands its root to the project that adds it so). Only this exact shape, over literal names.
    const handUpLoop = (k: number): string[] | null => {
      const [f, s, e] = cmds.slice(k, k + 3);
      if (f.name !== 'foreach' || s?.name !== 'set' || e?.name !== 'endforeach' || f.args.length < 2 || s.args.length !== 3) return null;
      const v = f.args[0].v, names = f.args.slice(1);
      if (names.some((a) => a.kind !== 'unquoted' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(a.v)) || ['IN', 'RANGE'].includes(names[0].v)) return null;
      return s.args[0].v === `\${${v}}` && s.args[1].v === `\${\${${v}}}` && s.args[1].kind !== 'bracket' && s.args[2].v === 'PARENT_SCOPE' ? names.map((a) => a.v) : null;
    };
    const dirItems = (c: CMakeCommand): CMakeArg[] | null => {
      if (fns.has(c.name)) return null; // the project's own function of that name: read as a call
      const a = c.name === 'include_directories' ? c.args : c.name === 'target_include_directories' ? c.args.slice(1) : null;
      return a && a.filter((x) => !(x.kind === 'unquoted' && TID_KW.has(x.v)));
    };
    // Takes a command's paths, each on its own: one that expands is taken, one that does not is dropped and listed.
    // `cond`: the if/foreach/while/block it is in, if any. The graph is the union over configurations (0026), so a
    // path taken from a branch is said to be conditional, never passed off as always there (Julian, 2026-12-23).
    const take = (c: CMakeCommand, items: CMakeArg[], base: 'src' | 'bin', vars: Map<string, Val>, cond: Block | null, at: { file: string; via: string }) => {
      const into = base === 'bin' ? res.outputs : res.includeDirs, where = at.file === res.file ? {} : { file: at.file };
      const within = cond ? ` inside ${cond.name}() at line ${cond.line}${cond.file ? ` of ${cond.file}` : ''}` : '';
      let got = 0;
      for (const a of items) {
        const drop = (why: string) => say(c.line, `${c.name}${at.via}${within}: ${why}: path dropped, not guessed`, at.file);
        const e = expandArg(a, vars);
        if ('ref' in e) { drop(`${lit(e.ref)} cannot be expanded (${e.why})`); continue; }
        for (const v of e.v.split(';').filter(Boolean).map(lit)) {
          // A variable that expands to a keyword (BEFORE, SYSTEM, PRIVATE...) is the keyword to CMake, not a path (critic LOW b).
          if (base === 'src' && TID_KW.has(v)) { drop(`${lit(a.v)} expands to the keyword ${v}, not a path`); continue; }
          const p = place(v, base, posix.dirname(file));
          if ('why' in p) { drop(`${lit(a.v)} is not placed: ${p.why}`); continue; }
          got++;
          if (!into.some((x) => x.path === p.path)) into.push({ path: p.path, line: c.line, ...where });
        }
      }
      if (cond && got) say(c.line, `${c.name}${at.via}${within}: conditional: its paths are taken, whichever branch would run`, at.file);
    };
    // A call of this project's function: its include dirs are read with the CALLER's variables, as CMake runs it, the
    // parameters and everything the body writes unknown. A body's outputs and sources stay unread (listed).
    // A name defined more than once is not read: which definition a call runs depends on what ran before it.
    const readCall = (c: CMakeCommand, vars: Map<string, Val>, cond: Block | null, chain: string[]) => {
      if (chain.includes(c.name)) return;
      const defs = fns.get(c.name) || [];
      if (defs.length > 1) { say(c.line, `${c.name}(): defined ${defs.length} times (${defs.map((f) => `${f.file}:${f.line}`).join(', ')}): which one this call runs is not known, so its include dirs are not read`); return; }
      for (const f of defs) {
        called.add(`${f.file}:${f.line}`);
        const inner = new Map(vars), blocks: Block[] = [];
        // Its parameters, what its body writes, and any variable an argument names (a body may write through it: critic H5).
        for (const n of [...f.params, ...ARG_VARS, ...writes(c), ...(wild.get(c.name)!.inside || wildCall(c) ? defined : [])]) inner.set(n, { why: `a parameter of ${c.name}(), or a variable it sets` });
        for (const x of liveCommands(f.body)) {
          if (BLOCK_END[x.name]) { blocks.push({ name: x.name, line: x.line }); continue; }
          if (BLOCK_CLOSERS.has(x.name)) { blocks.pop(); continue; }
          if (blocks.some((b) => b.name === 'function' || b.name === 'macro')) continue; // a nested definition runs when it is called
          const items = dirItems(x), within = blocks[0] || cond;
          if (items) take(x, items, 'src', inner, within, { file: f.file, via: ` in ${c.name}(), called at ${file}:${c.line}` });
          else if (fns.has(x.name)) { readCall(x, inner, within, [...chain, c.name]); if (!blocks.length && returns(x.name)) break; }
        }
      }
    };
    // A macro runs in its caller's place, so its unconditional return() ends the caller too.
    const returns = (name: string, seen: string[] = []): boolean => !seen.includes(name) && (fns.get(name) || []).some((f) => {
      let d = 0;
      return f.macro && f.body.some((x) => { if (BLOCK_END[x.name]) d++; else if (BLOCK_CLOSERS.has(x.name)) d--; return d === 0 && (x.name === 'return' || returns(x.name, [...seen, name])); });
    });
    const stack: Block[] = [], plainUps = new Set<CMakeCommand>(); // the PARENT_SCOPE writes read exactly
    let all: string | null = null;
    let skipTo = -1;
    for (let k = 0; k < cmds.length; k++) {
      if (k < skipTo) continue;
      const c = cmds[k];
      const inBody = stack.some((s) => s.name === 'function' || s.name === 'macro');
      if (!stack.length) {
        const up = handUpLoop(k);
        if (up) { plainUps.add(cmds[k + 1]); for (const n of up) handed.set(n, env.get(n) ?? { why: `handed up by ${file}, which does not set it` }); skipTo = k + 3; continue; }
      }
      // A subdirectory by a path that expands, whose CMakeLists.txt the root configure does not reach, is read here.
      let followed = false;
      if (c.name === 'add_subdirectory' && !inBody && repo && c.args[0]) {
        const e = expandArg(c.args[0], env), p = 'ref' in e ? null : place(lit(e.v), 'src', dir);
        const sub = p && 'path' in p && !p.path.startsWith('${') ? posix.join(p.path, 'CMakeLists.txt') : null;
        const subText = sub && !active.includes(sub) ? repo.follow(sub) : null;
        if (sub && subText !== null) {
          followed = true;
          say(c.line, `add_subdirectory()${stack.length ? ` inside ${stack[0].name}() at line ${stack[0].line}` : ''}: ${sub} is read as text with this project`);
          covers.add(posix.dirname(sub));
          for (const n of cacheWrites(cmds.slice(0, k))) cached.add(n); // also what this read does not evaluate (critic F1)
          const before = new Set(cached), from = cacheTouched.length;
          const { handed: up, all: lost } = readList(sub, subText, env, fns, [...active, sub], stack[0] ? { file, ...stack[0] } : outer);
          // Inside a block the hand-up may not happen: what it names is unknown, as any write in a block is.
          for (const [n, v] of up) { defined.add(n); env.set(n, stack.length ? { why: `set by ${sub}, added inside ${stack[0].name}() at line ${stack[0].line}` } : v); }
          // What it wrote to the cache may change a value this file took from there, and only that: an ordinary variable
          // hides a cache entry of its name. By a name that does not expand: any value from the cache. By a route this read
          // cannot follow at all: any variable of this file (critic H2).
          const touched = new Set(cacheTouched.slice(from));
          for (const n of env.keys()) if (before.has(n) && (touched.has(n) || touched.has(ANY))) env.set(n, { why: `a cache variable ${sub} may change` });
          if (lost) { say(c.line, `add_subdirectory(): ${lost}: every variable set before it is unknown from here on`); for (const n of env.keys()) if (defined.has(n)) env.set(n, { why: lost }); }
        }
      }
      if (NOT_FOLLOWED[c.name] && !followed) say(c.line, `${c.name}(): ${NOT_FOLLOWED[c.name]}`);
      for (const n of computedNames(c)) say(c.line, `${c.name}(): ${n} is a variable name that does not expand: a write this read cannot name`);
      // file(WRITE) of a path in the build tree names one file outright: an output. Any other form, or place, is only listed.
      let wrote = false;
      if (c.name === 'file' && c.args[0]?.v === 'WRITE' && c.args[1] && !inBody) {
        const e = expandArg(c.args[1], env), p = 'ref' in e || lit(e.v).includes(';') ? null : place(lit(e.v), 'src', dir);
        if (p && 'path' in p && p.path.startsWith('${build}/')) {
          wrote = true;
          if (!res.outputs.some((x) => x.path === p.path)) res.outputs.push({ path: p.path, line: c.line, ...own, how: 'file(WRITE)' });
          const b = stack[0] || outer;
          if (b) say(c.line, `file(WRITE) inside ${b.name}() at line ${b.line}${b.file ? ` of ${b.file}` : ''}: conditional: its paths are taken, whichever branch would run`);
        }
      }
      if (!wrote && (MAKES_FILES.has(c.name) || (c.name === 'file' && c.args[0] && FILE_WRITES.has(c.args[0].v))))
        say(c.line, `${c.name}(${c.name === 'file' ? c.args[0].v : ''}): makes files in the build tree at configure time, not read`);
      if (BLOCK_END[c.name]) {
        // Entering a top-level if/foreach/while/block: every variable written anywhere in it is unknown from here on, so
        // a loop's second pass, or code after the block, never sees a value one branch may have changed. A function or
        // macro body runs only when called: its writes are applied at each call instead (fnWrites).
        if (!stack.length && c.name !== 'function' && c.name !== 'macro') {
          learnWrites(); // a computed name in a body may expand by now
          let d = 0, bodies = 0;
          for (let j = k; j < cmds.length; j++) {
            const x = cmds[j];
            if (BLOCK_END[x.name]) d++; else if (BLOCK_CLOSERS.has(x.name)) d--;
            if (x.name === 'function' || x.name === 'macro') bodies++; else if (x.name === 'endfunction' || x.name === 'endmacro') bodies--;
            const any = wildCall(x) || (!bodies && ['set', 'unset', 'list'].includes(x.name) && nameArgs(x).some((a) => nameOf(a) === null)); // set(${v} ...) in a foreach(v ...)
            for (const w of [...writes(x), ...(any ? defined : [])]) env.set(w, { why: `set or changed inside ${c.name}() at line ${c.line}` });
            if (d === 0) break;
          }
        }
        stack.push({ name: c.name, line: c.line });
        continue;
      }
      if (BLOCK_CLOSERS.has(c.name)) { stack.pop(); continue; }
      if (!stack.length && c.name === 'set') {
        if (!c.args[0]) continue;
        // A computed name is never a literal set(): what it names (if it expands) is only taken as changed.
        if (c.args[0].kind !== 'bracket' && c.args[0].v.includes('${')) { const n = nameOf(c.args[0]); if (n) env.set(n, { why: `set through a computed name at line ${c.line}` }); continue; }
        const name = lit(c.args[0].v);
        if (!name) continue;
        let vals = c.args.slice(1);
        const cache = vals.findIndex((a) => a.kind === 'unquoted' && (a.v === 'CACHE' || a.v === 'PARENT_SCOPE'));
        const up = cache >= 0 && vals[cache].v === 'PARENT_SCOPE';
        if (cache >= 0) { vals = vals.slice(0, cache); if (!up) say(c.line, `set(${name} ... CACHE): its default is used; a -D on the command line would replace it`); }
        const parts: string[] = [];
        let bad: { ref: string; why: string } | null = null;
        for (const a of vals) { const e = expandArg(a, env); if ('ref' in e) { bad = e; break; } parts.push(e.v); }
        // The cache keeps its first entry, and whether a normal variable of the name hides it depends on a policy: a CACHE
        // default is the value only for a name nothing has set before (critic H3).
        const taken = cache >= 0 && !up && (env.has(name) || cached.has(name) || cached.has(ANY));
        if (cache >= 0 && !up) cached.add(name);
        const val: Val = taken ? { why: `its set(... CACHE) at line ${c.line} may not replace an earlier value` } : !vals.length ? { why: `unset by set() at line ${c.line}` } : bad ? { why: `its set() at line ${c.line} uses ${lit(bad.ref)} (${bad.why})` } : parts.join(';');
        // PARENT_SCOPE sets the caller's variable, not this file's: handed up, and unknown here (the safe side).
        if (up) { plainUps.add(c); handed.set(name, val); env.set(name, { why: `set with PARENT_SCOPE at line ${c.line}` }); } else env.set(name, val);
        continue;
      }
      // get_filename_component(VAR <path> ABSOLUTE|REALPATH|DIRECTORY|PATH): a path worked out from text alone. Not with
      // more arguments (BASE_DIR, CACHE), not from a value that is not under a known root, not through a symlink.
      if (!stack.length && c.name === 'get_filename_component' && c.args.length === 3 && c.args[0].v && !c.args[0].v.includes('${') && ['ABSOLUTE', 'REALPATH', 'DIRECTORY', 'PATH'].includes(c.args[2].v)) {
        const e = expandArg(c.args[1], env), root = 'ref' in e ? '' : e.v[0], rest = 'ref' in e ? '' : e.v.slice(1);
        const why = 'ref' in e ? `uses ${lit(e.ref)} (${e.why})` : (root !== SRC_ROOT && root !== BIN_ROOT) || (rest && rest[0] !== '/') || rest.includes(';') || rest.includes(SRC_ROOT) || rest.includes(BIN_ROOT) ? 'is not of one path under a known directory'
          // The parent of the repo root or the build tree, or of a dir above them, has no name here (critic H1).
          : ['DIRECTORY', 'PATH'].includes(c.args[2].v) && /^\.{1,2}(\/\.\.)*\/?$/.test(posix.normalize('./' + rest)) ? 'is above a directory this read can name'
          : c.args[2].v === 'REALPATH' && root === SRC_ROOT && repo && repo.linked(rest.replace(/^\//, '')) ? 'passes through a symlink' : null;
        env.set(lit(c.args[0].v), why ? { why: `its get_filename_component() at line ${c.line} ${why}` }
          : rooted(root, posix.normalize(['DIRECTORY', 'PATH'].includes(c.args[2].v) ? posix.dirname('.' + rest) : '.' + (rest || '/'))));
        continue;
      }
      if (!inBody && fns.has(c.name)) {
        learnWrites();
        readCall(c, env, stack[0] || outer, []);
        if (!stack.length && returns(c.name)) break;
      }
      if (!stack.length) for (const w of [...writes(c), ...(wildCall(c) ? defined : [])]) env.set(w, { why: fnWrites.has(c.name) ? `may be changed by ${c.name}() called at line ${c.line} (defined at ${fns.get(c.name)![0].file === file ? 'line ' : fns.get(c.name)![0].file + ':'}${fns.get(c.name)![0].line})` : `changed by ${c.name}() at line ${c.line}` });
      // Files a target lists (HORDE's benches in tools/, outside engine-preview's own dir): the project's include dirs
      // apply to them too. An ALIAS or IMPORTED target has no sources. Relative to the dir being read; an item that does not expand is listed.
      if (!inBody && ['add_executable', 'add_library', 'target_sources'].includes(c.name) && !c.args.some((a) => a.v === 'ALIAS' || a.v === 'IMPORTED')) {
        if (c.args.some((a) => a.v === 'FILE_SET')) say(c.line, `${c.name}: has a FILE_SET: its files are not read as sources`);
        else for (const a of c.args.slice(1)) {
        if (a.kind === 'unquoted' && SRC_KW.has(a.v)) continue;
        const e = expandArg(a, env);
        if ('ref' in e) { say(c.line, `${c.name}: the source ${lit(e.ref)} cannot be expanded (${e.why}): not read as one of its sources`); continue; }
        for (const v of e.v.split(';').filter(Boolean).map(lit)) {
          if (c.name === 'target_sources' && oldIn.get(file) && !targetsHere.has(c.args[0].v) && v[0] !== SRC_ROOT && v[0] !== BIN_ROOT) { say(c.line, `target_sources: ${v} is relative to its target's dir below CMake 3.13: not read as a source`); continue; }
          const p = place(v, 'src', dir); if ('path' in p && !p.path.startsWith('${')) sources.add(p.path);
        }
      } }
      let items = dirItems(c), base: 'src' | 'bin' = 'src';
      if (c.name === 'add_custom_command' && c.args[0]?.v !== 'TARGET') {
        base = 'bin'; items = [];
        let on = false;
        for (const a of c.args) {
          if (a.kind === 'unquoted' && (FLAG_KW.has(a.v) || ONE_KW.has(a.v) || MULTI_KW.has(a.v))) { on = a.v === 'OUTPUT'; continue; }
          if (on) items.push(a);
        }
      }
      if (!items || !items.length) continue;
      const fn = inBody ? stack.find((s) => s.name === 'function' || s.name === 'macro')! : null;
      if (fn) {
        // Read at each call (readCall), so listed only if there is none; an OUTPUT in a body is never read.
        const u = { what: `${file}:${c.line}`, reason: `${c.name} inside ${fn.name}() at line ${fn.line}: runs only when called, not read` };
        if (base === 'bin') res.notEvaluated.push(u); else unread.push({ def: `${file}:${fn.line}`, ...u });
        continue;
      }
      take(c, items, base, env, stack[0] || outer, { file, via: '' });
    }
    // What this file may change in its parent by any other route than those read exactly above (critic H2): PARENT_SCOPE
    // or return(PROPAGATE) in a block, in a macro it calls (a macro runs in this file's scope; a function's PARENT_SCOPE
    // stops here), or by unset(); the cache, from anywhere. Each name becomes unknown there; one that cannot be read, or
    // cmake_language(), makes every name unknown.
    const runs: CMakeCommand[] = [], macros = new Set<string>();
    const gather = (list: CMakeCommand[]) => {
      let body = 0;
      for (const x of list) {
        if (x.name === 'function' || x.name === 'macro') body++; else if (x.name === 'endfunction' || x.name === 'endmacro') body--;
        else if (!body) { runs.push(x); if (!macros.has(x.name)) for (const f of fns.get(x.name) || []) if (f.macro) { macros.add(x.name); gather(f.body); } }
      }
    };
    gather(cmds);
    for (const x of runs) {
      const up = x.name === 'return' ? x.args.slice(1) : (x.name === 'set' || x.name === 'unset') && x.args.some((a) => a.v === 'PARENT_SCOPE') && !plainUps.has(x) ? x.args.slice(0, 1) : [];
      if (fns.has(x.name) && x.args.some((a) => a.v === 'PARENT_SCOPE')) all = `${file} passes PARENT_SCOPE to ${x.name}()`;
      if (x.name === 'cmake_language') all = `${file} runs cmake_language(), which may set anything`;
      for (const a of up) { const n = plain(a); if (n) handed.set(n, { why: `may be changed by ${x.name}() in ${file}, by a route this read does not follow` }); else all = `${file} hands up a variable whose name does not expand`; }
    }
    for (const n of cacheWrites(cmds)) { cached.add(n); cacheTouched.push(n); }
    return { handed, all };
  }
  // Include dirs keep file order (their search order); outputs are a set, sorted.
  res.outputs.sort((a, b) => by(a.path, b.path) || a.line - b.line);
  if (covers.size) res.covers = [...covers].sort(by);
  if (sources.size) res.sources = [...sources].sort(by);
  // One entry per fact: a reference repeated in one command (HORDE's ${AU_BENCH_WRAPPER}/src ${AU_BENCH_WRAPPER}/include)
  // is one. The project's own file first, then followed ones, each in line order.
  res.notEvaluated = [...new Map(res.notEvaluated.map((x) => [x.what + '\u0000' + x.reason, x])).values()]
    .sort((a, b) => Number(fileOf(a.what) !== res.file) - Number(fileOf(b.what) !== res.file) || by(fileOf(a.what), fileOf(b.what)) || lineOf(a.what) - lineOf(b.what) || by(a.reason, b.reason));
  return res;
}

// Which tracked CMakeLists.txt the root configure does not reach, read as text. `reachedPerRun`: the CMake files each
// configuration's configure processed, or null where cmake wrote no cmakeFiles reply. Reached = processed by ANY
// configuration (a project an option adds in one configuration has real facts there, and real facts win). With one
// reply missing, nothing can be called unreached: said in the notes, nothing read.
export function unreachedProjects(repo: string, trackedCMake: string[], reachedPerRun: (string[] | null)[]): { unreached: Unreached[]; notes: string[] } {
  if (reachedPerRun.some((r) => r === null)) return { unreached: [], notes: ['cmake wrote no cmakeFiles reply: CMake projects the root configure does not reach could not be found'] };
  const reached = new Set(reachedPerRun.flatMap((r) => r as string[])), tracked = new Set(trackedCMake), unreached: Unreached[] = [];
  const textOf = (f: string) => { try { return readFileSync(join(repo, f), 'utf8'); } catch { return null; } }; // unreadable: graph.ts lists it
  const ask: ReadRepo = {
    follow: (f) => (tracked.has(f) && !reached.has(f) ? textOf(f) : null),
    linked: (rel) => { const parts = rel.split('/'); return parts.some((_, i) => { try { return lstatSync(join(repo, ...parts.slice(0, i + 1))).isSymbolicLink(); } catch { return false; } }); },
  };
  for (const f of [...trackedCMake].sort(by)) if (!reached.has(f)) {
    const text = textOf(f), u = text === null ? null : readUnreachedCMake(f, text, ask);
    if (u) unreached.push(u);
  }
  return { unreached, notes: [] };
}

type RunFacts = { name: string; args: string[]; buildType: string | null; targets: Target[]; customCommands: CustomCommand[]; fetched: string[] };

// Headers in the sources the build fetched (FetchContent, under ${build}/_deps) that a compile's include path names.
// Configure has populated them, and the scratch is deleted after this run, so this is the only moment they can be
// read: listed here, an include into them is found (or shown missing) instead of guessed (Q-025, critic M2). Names
// only, never contents; headers only, to keep a large SDK's listing small.
const FETCHED_HEADER = /\.(h|hh|hpp|hxx|inc|inl|ipp|tpp)$/i; // by extension: an extensionless file is a LICENSE, not a header
export function listFetched(build: string, includeDirs: Set<string>): string[] {
  const out = new Set<string>();
  for (const d of [...includeDirs].sort(by)) {
    if (!d.startsWith('${build}/_deps/')) continue;
    const real = join(build, d.slice('${build}/'.length));
    const walk = (abs: string, rel: string) => {
      let ents; try { ents = readdirSync(abs, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (e.name === '.git') continue;
        const r = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) walk(join(abs, e.name), r);
        else if (e.isFile() && FETCHED_HEADER.test(r)) out.add(d + '/' + r); // a symlink is neither: not followed
      }
    };
    walk(real, '');
  }
  return [...out].sort(by);
}

function configureOnce(repo: string, cfg: Configuration) {
  installSignalCleanup();
  const scratch = mkdtempSync(join(tmpdir(), 'loupe-build-'));
  liveScratch.add(scratch);
  const build = join(scratch, 'b'), trace = join(scratch, 'trace.json');
  try {
    mkdirSync(build);
    writeQueries(build);
    const env: Record<string, string | undefined> = { ...process.env };
    for (const k of CLEARED_ENV) delete env[k];
    // execFile, never a shell: args are passed as-is and nothing is interpolated. --trace-expand gives arguments with
    // variables expanded, so a custom command's OUTPUT matches the generated source the codemodel reports.
    // (It adds one flag to the command HORDE named in response-002: ask before running there.)
    execFileSync('cmake', ['-S', repo, '-B', build, ...cfg.args, '--trace-expand', '--trace-format=json-v1', `--trace-redirect=${trace}`],
      { stdio: ['ignore', 'pipe', 'pipe'], timeout: 600_000, env });
    const reply = readReply(build);
    const norm = makeNormalizer(repo, build), text = makeTextNormalizer(repo, build);
    const cm = reply.codemodel;
    if (!cm || !cm.configurations || !cm.configurations.length) throw new Error('File API reply has no codemodel configuration');
    const customCommands = parseTrace(trace, repo, build, norm, text);
    const multiConfig = cm.configurations.length > 1; // Xcode, Ninja Multi-Config, Visual Studio: one per build type
    const runs: RunFacts[] = [], envOut: Record<string, unknown>[] = [];
    for (const c of cm.configurations) {
      const idToName: Record<string, string> = {};
      for (const t of c.targets) idToName[t.id] = t.name;
      const raw = c.targets.map((ref: { jsonFile: string }) => JSON.parse(readFileSync(join(reply.dir, ref.jsonFile), 'utf8')));
      const abs = (p: string) => (isAbsolute(p) ? p : join(repo, p));
      const targets: Target[] = raw.map((T: any) => {
        const groups = T.compileGroups || [];
        const sources: Source[] = (T.sources || [])
          // CMake's own bookkeeping, not project files: `.rule` entries of custom commands and the
          // `CMakeFiles/<target>` stamps of custom targets.
          .filter((s: { path: string; isGenerated?: boolean }) => !(s.isGenerated && (s.path.endsWith('.rule') || /[\\/]CMakeFiles[\\/][^\\/]+$/.test(s.path))))
          .map((s: { path: string; isGenerated?: boolean; compileGroupIndex?: number }) => ({
            path: norm(abs(s.path)), generated: !!s.isGenerated, compiled: s.compileGroupIndex != null,
            language: s.compileGroupIndex != null ? groups[s.compileGroupIndex].language : null,
          }))
          .sort((a: Source, b: Source) => by(a.path, b.path));
        // Where the target is defined (the add_library/add_executable line), from the File API backtrace, so build
        // evidence can cite the right CMake file (Q-016: the first emitter cited the top-level file for every target).
        const bg = T.backtraceGraph, bn = bg && T.backtrace != null ? bg.nodes[T.backtrace] : null;
        const definedIn = bn ? { file: norm(abs(bg.files[bn.file])), line: bn.line ?? 0 } : null;
        return {
          name: T.name, type: T.type, definedIn,
          dependencies: (T.dependencies || []).map((d: { id: string }) => idToName[d.id] || d.id).sort(by),
          sources,
          compileGroups: groups.map((g: any) => ({
            language: g.language,
            includes: (g.includes || []).map((i: { path: string }) => norm(i.path)), // order kept: it is the search order
            defines: (g.defines || []).map((d: { define: string }) => text(d.define)).sort(by),
            sources: g.sourceIndexes.map((i: number) => norm(abs(T.sources[i].path))).sort(by),
          })),
        };
      }).sort((a: Target, b: Target) => by(a.name, b.name));
      const name = multiConfig ? `${cfg.name}/${c.name}` : cfg.name;
      const fetched = listFetched(build, new Set(targets.flatMap((t) => t.compileGroups.flatMap((g) => g.includes))));
      runs.push({ name, args: cfg.args.map(text), buildType: c.name || null, targets, customCommands, fetched });
      envOut.push({
        name,
        cmake: reply.index.cmake?.version?.string ?? null,
        generator: reply.index.cmake?.generator?.name ?? null,
        compilers: ((reply.toolchains && reply.toolchains.toolchains) || [])
          .map((t: any) => ({ language: t.language, id: t.compiler.id || null, version: t.compiler.version || null }))
          .sort((a: { language: string }, b: { language: string }) => by(a.language, b.language)),
        compileFragments: Object.fromEntries(raw.map((T: any) => [T.name, (T.compileGroups || [])
          .map((g: any) => (g.compileCommandFragments || []).map((fr: { fragment: string }) => text(fr.fragment)).join(' '))])
          .sort((a: [string, unknown], b: [string, unknown]) => by(a[0], b[0]))),
        toolchainEnvSet: RECORDED_ENV.filter((k) => process.env[k] != null),
      });
    }
    // The CMake files this configure processed (File API cmakeFiles): a tracked CMakeLists.txt not among them is one
    // the root configure does not reach (Q-046). null: cmake wrote no such reply, and nothing can be called unreached.
    const reached = reply.cmakeFiles ? (reply.cmakeFiles.inputs || []).map((x: { path: string }) => norm(isAbsolute(x.path) ? x.path : join(repo, x.path))) as string[] : null;
    return { runs, env: envOut, reached };
  } catch (e) {
    // Ctrl-C reaches cmake too (same process group): execFileSync then throws with the signal. Exit the way the
    // shell expects (128 + signal), AFTER the `finally` below has removed the scratch directory.
    const sig = (e as { signal?: string }).signal;
    if (sig && SIGNAL_EXIT[sig]) interrupted = SIGNAL_EXIT[sig];
    throw e;
  } finally {
    // HORDE's condition 1: never leave a build directory behind.
    rmSync(scratch, { recursive: true, force: true });
    liveScratch.delete(scratch);
    if (interrupted) process.exit(interrupted);
  }
}
let interrupted = 0;

// Tracked compiled-language sources under the repo, for "claimed by no target" (platform- or option-only files).
function trackedSources(repo: string): { files: string[] | null; note: string | null } {
  try {
    const out = execFileSync('git', ['-C', repo, 'ls-files', '-z', '--', '.'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    return { files: out.split('\0').filter((p) => p && COMPILED_EXT.test(p)).sort(by), note: null };
  } catch { return { files: null, note: 'git ls-files failed: unclaimed sources could not be listed' }; }
}

export function buildLayer(repoIn: string) {
  const repo = safeReal(repoIn);
  const { configurations, declared } = readLoupeConfig(repo);
  // A repo with no CMake build (most of the fleet: Python, TypeScript, shell) is crawled as its tracked files, under
  // one configuration named `no-build`, said in the notes (Q-026). A configuration the repo DECLARES still needs a
  // CMakeLists.txt: that is a misconfiguration, and configure's error says so.
  // Tracked, not on disk: an untracked CMakeLists.txt must not change what the crawl is (critic L5).
  let trackedCMake: string[] = [];
  try { trackedCMake = execFileSync('git', ['-C', repo, 'ls-files', '-z', '--', 'CMakeLists.txt', '*/CMakeLists.txt'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\0').filter(Boolean).sort(by); } catch {}
  const noBuild = !declared && !trackedCMake.includes('CMakeLists.txt');
  const all = noBuild ? [{ runs: [{ name: 'no-build', args: [] as string[], buildType: null, targets: [] as Target[], customCommands: [] as CustomCommand[], fetched: [] as string[] }], env: [] as Record<string, unknown>[], reached: [] as string[] | null }]
    : configurations.map((c) => configureOnce(repo, c));
  // Unreached CMake projects (Q-046; unreachedProjects says what "reached" means). A no-build crawl reads none this
  // way: with no root configure, "unreached" has no meaning (its note already names the CMake projects lying deeper).
  const { unreached, notes: unreachedNotes } = noBuild ? { unreached: [] as Unreached[], notes: [] as string[] } : unreachedProjects(repo, trackedCMake, all.map((r) => r.reached));
  const runs = all.flatMap((r) => r.runs);
  // Union across configurations (0026): membership is (source, target) with the configurations it was seen in.
  const member = new Map<string, { source: string; target: string; generated: boolean; configs: Set<string> }>();
  for (const r of runs) for (const t of r.targets) for (const s of t.sources) {
    const k = s.path + '\u0000' + t.name;
    const m = member.get(k) || { source: s.path, target: t.name, generated: false, configs: new Set<string>() };
    m.generated = m.generated || s.generated; // generated in any configuration
    m.configs.add(r.name); member.set(k, m);
  }
  const membership = [...member.values()]
    .map((m) => ({ source: m.source, target: m.target, generated: m.generated, configs: [...m.configs].sort(by) }))
    .sort((a, b) => by(a.source, b.source) || by(a.target, b.target));
  const claimed = new Set(membership.map((m) => m.source));
  const tracked = trackedSources(repo);
  const facts = {
    schema: 'loupe.buildfacts/0.0-internal',
    configurations: runs.map((r) => ({ name: r.name, args: r.args, buildType: r.buildType })),
    declared,
    membership,
    unclaimedSources: tracked.files ? tracked.files.filter((p) => !claimed.has(p)) : null,
    notes: [...(tracked.note ? [tracked.note] : []), ...unreachedNotes, ...(noBuild ? ['no CMakeLists.txt at the repo root and no configuration declared: no build was run; files are read as tracked, with no build targets'
      + (trackedCMake.length ? ` (a CMake project lies deeper: ${trackedCMake.slice(0, 3).join(', ')}${trackedCMake.length > 3 ? ', ...' : ''}; declaring a configuration in .loupe/config.json would crawl it)` : '')] : [])],
    perConfiguration: runs,
    // Only when there is one: a repo whose every CMake project is reached keeps the facts it had before Q-046.
    ...(unreached.length ? { unreached } : {}),
  };
  const environment = { host: process.platform, clearedEnv: CLEARED_ENV, perConfiguration: all.flatMap((r) => r.env) };
  return { facts, environment };
}
