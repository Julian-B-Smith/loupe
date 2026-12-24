// Tests for the syntax layer (ROADMAP Q-013). Gated in ./verify fast.
// Run: node crawler/syntax.test.ts            (compare with the golden)
//      node crawler/syntax.test.ts --update   (rewrite the golden; a reviewed change only)
// Cases marked "(critic)" hold a finding of the 2026-10-16 review: each was a silent loss or a wrong condition.
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { canonicalDoc } from '../tools/canon.mjs';
import { buildLayer } from './build.ts';
import { syntaxLayer, scanIncludes, census, loadGrammar, grammarManifest } from './syntax.ts';

let failed = 0;
const check = (name: string, cond: boolean) => { console.log(`${cond ? 'pass' : 'FAIL'}  ${name}`); if (!cond) failed++; };
const rejects = async (f: () => Promise<unknown>) => { try { await f(); return false; } catch { return true; } };
const FIXTURE = 'fixtures/cmake-basic', GOLDEN = 'fixtures/cmake-basic.syntax.golden.json';

// ---- pinned grammars (criterion 1)
const man = grammarManifest();
for (const [k, g] of Object.entries(man))
  check(`grammar ${k} matches its pinned sha256`, createHash('sha256').update(readFileSync(join('crawler/grammars', g.file))).digest('hex') === g.sha256);
const tamper = mkdtempSync(join(tmpdir(), 'loupe-grammar-'));
try {
  const b = readFileSync(join('crawler/grammars', man.c.file)); b[b.length - 1] ^= 1; writeFileSync(join(tamper, man.c.file), b);
  check('a grammar whose bytes changed refuses to load', await rejects(() => loadGrammar('c', tamper)));
} finally { rmSync(tamper, { recursive: true, force: true }); }

// ---- the fixture (criteria 2, 3, 5)
const build = buildLayer(FIXTURE).facts;
const a = canonicalDoc(await syntaxLayer(FIXTURE, build)), b = canonicalDoc(await syntaxLayer(FIXTURE, build));
check('two runs give byte-identical facts', a === b);
if (process.argv.includes('--update')) { writeFileSync(GOLDEN, a); console.log(`wrote ${GOLDEN}`); }
check('facts equal the committed golden', a === readFileSync(GOLDEN, 'utf8'));
check('no absolute path anywhere in the facts', !/(^|[\s"=:;,'(<])\/(?!\/)(Users|home|private|var|opt|tmp|Library|usr|Volumes|mnt|root|nix|srv)\b/m.test(a));
const f = JSON.parse(a);
// `one` insists on exactly one match, so a check can never pass because the include went missing (critic).
const one = (from: string, spelled: string) => {
  const x = f.includes.filter((i: any) => i.from === from && i.spelled === spelled);
  if (x.length !== 1) { console.log(`   expected one include of ${spelled} in ${from}, got ${x.length}`); return {}; }
  return x[0];
};
check('a quoted include next to the file is exact', one('src/engine.cpp', 'engine.h').resolution === 'exact' && one('src/engine.cpp', 'engine.h').to === 'file:src/engine.h');
check("an include found through the target's include path is build", one('tests/engine_test.cpp', 'engine.h').resolution === 'build' && one('tests/engine_test.cpp', 'engine.h').to === 'file:src/engine.h');
check('a generated header on an include dir is build, to the build output', one('src/engine.cpp', 'table.h').resolution === 'build' && one('src/engine.cpp', 'table.h').to === 'miss:${build}/generated/table.h');
check('a generated header no include dir reaches is missing (generated), syntactic', one('src/plugin_entry.cpp', 'lut.h').missing === 'generated' && one('src/plugin_entry.cpp', 'lut.h').resolution === 'syntactic');
check('an angle include not in the repo is missing (external), in the miss: namespace', one('src/engine.cpp', 'vector').missing === 'external' && one('src/engine.cpp', 'vector').to === 'miss:vector');
check('an unresolved quoted include is missing (unknown)', one('src/engine.cpp', 'missing_extra.h').missing === 'unknown');
check("a header no target lists inherits its includer's include path, and says through whom", one('src/dsp/filter.h', 'platform.h').resolution === 'build' && JSON.stringify(one('src/dsp/filter.h', 'platform.h').via) === '["src/engine.cpp"]');
check('an include guard is not a condition', one('src/engine.h', 'platform.h').resolution === 'exact' && !('guard' in one('src/engine.h', 'platform.h')));
check('#ifdef becomes defined(X)', one('src/engine.cpp', 'missing_extra.h').guard === 'defined(FIX_EXTRA)');
check('#elif and #else carry the negation of every earlier branch, each part parenthesised',
  one('src/platform.h', 'windows.h').guard === '!(defined(__APPLE__)) && (defined(_WIN32))'
  && one('src/platform.h', 'platform_posix.h').guard === '!(defined(__APPLE__)) && !(defined(_WIN32))');
check('every tracked C/C++ file is read, headers included', f.files.length === 11 && f.files.some((x: any) => x.path === 'src/dsp/filter.h'));
check('every C/C++ file records its parse-error count (0028)', f.files.every((x: any) => Number.isInteger(x.parseErrors)));
check('the census finds no include line unaccounted for in the fixture', f.skipped.length === 0 && f.problems.length === 0);

// ---- the scanner on single files
const S = (src: string) => scanIncludes(src).includes;
const g = (src: string, spelled: string) => S(src).find((i) => i.spelled === spelled)?.guard;
check('an include inside a class body is found (critic)', S('class K {\n#ifdef A\n#include "a.inc"\n#endif\n};\n')[0]?.guard === 'defined(A)');
check('an X-macro include inside an initializer is found (critic)', S('int t[] = {\n#include "t.inc"\n};\n')[0]?.spelled === 't.inc');
check('#import and #include_next are includes (critic)', S('#import <Cocoa/Cocoa.h>\n#include_next <stdio.h>\n').map((i) => i.directive).join() === 'import,include_next');
check('#include<a.h> with no space, and # include with one', S('#include<a.h>\n# include "b.h"\n').map((i) => i.spelled).join() === 'a.h,b.h');
check('|| keeps its precedence under an outer condition (critic)', g('#if C\n#if A || B\n#include "a.h"\n#endif\n#endif\n', 'a.h') === '(C) && (A || B)');
check('__has_include branches keep their conditions (critic)', g('#if __has_include("a.h")\n#include "a.h"\n#else\n#include "b.h"\n#endif\n', 'b.h') === '!(__has_include("a.h"))');
check('extern "C" opened under #ifdef __cplusplus gives no condition after #endif (critic)', g('#ifdef __cplusplus\nextern "C" {\n#endif\n#include "a.h"\n', 'a.h') === '');
check('a computed include is kept as computed, not guessed', S('#define HDR "x.h"\n#include HDR\n')[0]?.computed === true);
check('a continued #if line reads as one condition', g('#if A && \\\n    B\n#include "a.h"\n#endif\n', 'a.h') === 'A && B');
for (const [name, src] of [['#define X_H 1', '#ifndef X_H\n#define X_H 1\n#include "a.h"\n#endif\n'], ['#if !defined(X_H)', '#if !defined(X_H)\n#define X_H\n#include "a.h"\n#endif\n'],
  ['#pragma once before the guard', '#pragma once\n// c\n#ifndef X_H\n#define X_H\n#include "a.h"\n#endif\n']] as const)
  check(`include guard form ${name} is not a condition (critic)`, g(src, 'a.h') === '');
check('an #ifndef with code before it is a real condition, not an include guard', g('int x;\n#ifndef FOO\n#define FOO\n#include "a.h"\n#endif\n', 'a.h') === '!defined(FOO)');
check('includes in comments are not includes', S('// #include "a.h"\n/*\n#include "b.h"\n*/\n').length === 0);
check('the census lists an include line the scanner did not read, with why', JSON.stringify(census('/*\n#include "b.h"\n*/\n', [])) === '[{"line":2,"reason":"inside a comment or literal"}]');
check('!(A) || B stays one part under an outer condition (second review)', g('#if C\n#if !(A) || B\n#include "a.h"\n#endif\n#endif\n', 'a.h') === '(C) && (!(A) || B)');
check('a digit separator is not a char literal (second review)', S("int x = 1'000; /* old:\n#include \"old.h\"\n*/\n").length === 0);
check('a // comment ending in a backslash continues onto the next line (second review)', S('// note \\\n#include "a.h"\n').length === 0);
check('a raw string holds no include and no condition (second review)', S('auto s = R"x(\n#include "fake.h"\n#if X\n)x";\n#include "real.h"\n').map((i) => i.spelled + '|' + i.guard).join() === 'real.h|');
check('%:include is an include (digraph)', S('%:include "a.h"\n')[0]?.spelled === 'a.h');
check('<foo//bar.h> is an angle include, not a comment', S('#include <foo//bar.h>\n')[0]?.spelled === 'foo//bar.h');
check('an #ifndef frame with an #else is not an include guard', g('#ifndef X\n#define X\n#else\n#include "a.h"\n#endif\n', 'a.h') === '!(!defined(X))');
check('a "/*" inside a string does not hide the next include', S('const char* s = "/*";\n#include "a.h"\n')[0]?.spelled === 'a.h');

// ---- small repos: resolution rules that need a tree
async function repo(files: Record<string, string>, facts: any) {
  const t = mkdtempSync(join(tmpdir(), 'loupe-syntax-'));
  for (const [p, txt] of Object.entries(files)) { mkdirSync(join(t, dirname(p)), { recursive: true }); writeFileSync(join(t, p), txt); }
  execFileSync('git', ['-C', t, 'init', '-q']); execFileSync('git', ['-C', t, 'add', '.']);
  try { return { s: await syntaxLayer(t, facts), again: (f2: any) => syntaxLayer(t, f2) }; } finally { rmSync(t, { recursive: true, force: true }); }
}
const tgt = (name: string, groups: { includes: string[]; sources: string[] }[]) => ({ name, sources: groups.flatMap((x) => x.sources).map((path) => ({ path })), compileGroups: groups });
const facts = (cfgs: [string, any[]][]) => ({ configurations: cfgs.map(([name]) => ({ name })), membership: [], perConfiguration: cfgs.map(([name, targets]) => ({ name, targets, customCommands: [] })) });

{ // configurations (0026): an include dir present in one configuration only
  const F = facts([['a', [tgt('t', [{ includes: ['inc'], sources: ['src/m.cpp'] }])]], ['b', [tgt('t', [{ includes: [], sources: ['src/m.cpp'] }])]]]);
  const { s } = await repo({ 'inc/cfg.h': '#pragma once\n', 'src/m.cpp': '#include "cfg.h"\n' }, F);
  const hit = s.includes.find((i) => i.resolution === 'build'), miss = s.includes.find((i) => i.missing);
  check('an include that resolves in one configuration holds there only, and is missing in the other',
    hit?.to === 'file:inc/cfg.h' && JSON.stringify(hit?.configs) === '["a"]' && JSON.stringify(miss?.configs) === '["b"]');
  const R = { ...F, perConfiguration: [...F.perConfiguration].reverse(), configurations: [...F.configurations].reverse() };
  const { s: s2 } = await repo({ 'inc/cfg.h': '#pragma once\n', 'src/m.cpp': '#include "cfg.h"\n' }, R);
  check('input order does not change the facts', canonicalDoc(s2) === canonicalDoc(s));
}
{ // a miss never propagates contexts, even when its name equals a repo file (critic H2)
  const F = facts([['a', [tgt('t', [{ includes: ['inc'], sources: ['src/a/x.cpp'] }])]]]);
  const { s } = await repo({ 'src/a/x.cpp': '#include "config.h"\n', 'config.h': '#include "dep.h"\n', 'inc/dep.h': '' }, F);
  const dep = s.includes.find((i) => i.from === 'config.h');
  check('a missing include does not hand its includer\'s paths to a same-named repo file (critic)', s.includes.find((i) => i.from === 'src/a/x.cpp')?.to === 'miss:config.h' && dep?.missing === 'unknown');
}
{ // two compile groups of one target, different include dirs (critic M2)
  const F = facts([['a', [tgt('t', [{ includes: ['i1'], sources: ['a.cpp'] }, { includes: ['i2'], sources: ['b.cpp'] }])]]]);
  const { s } = await repo({ 'a.cpp': '#include "h.h"\n', 'b.cpp': '#include "h.h"\n', 'h.h': '#include "q.h"\n', 'i2/q.h': '' }, F);
  const q = s.includes.find((i) => i.from === 'h.h' && i.resolution === 'build');
  check('each compile group keeps its own include dirs (critic)', q?.to === 'file:i2/q.h' && JSON.stringify(q?.via) === '["b.cpp"]');
}
{ // absolute and backslash spellings (critic M1, Low)
  const { s } = await repo({ 'src/a/x.cpp': '#include "/x.h"\n#include "..\\\\inc\\\\d.h"\n', 'src/a/x.h': '', 'src/inc/d.h': '' }, facts([['a', []]]));
  const abs = s.includes.find((i) => i.line === 1), bs = s.includes.find((i) => i.line === 2);
  check('an absolute include is never resolved against the repo, nor echoed (critic)', abs?.missing === 'external' && abs?.to === 'miss:${external}/x.h' && !JSON.stringify(s).includes('"/x.h"'));
  check('a backslash include resolves like a slash one', bs?.to === 'file:src/inc/d.h' && bs?.resolution === 'exact');
}
{ // Objective-C++ (Julian, 2026-10-16): read for includes, no grammar
  const { s } = await repo({ 'gui.mm': '#import <Cocoa/Cocoa.h>\n#include "gui.h"\n', 'gui.h': '' }, facts([['a', []]]));
  const mm = s.files.find((x) => x.path === 'gui.mm');
  check('an .mm file is read for #import and #include, and says it was not parsed', !!mm && mm.grammar === null && mm.parseErrors === null
    && s.includes.filter((i) => i.from === 'gui.mm').length === 2);
}
{ // census: an include-looking line inside a raw string is not an include, and the census says so
  const { s } = await repo({ 'r.cpp': 'const char* s = R"(\n#include "hidden.h"\n)";\n' }, facts([['a', []]]));
  check('a raw string\'s include-like line is listed by the census, not taken as an include', s.includes.length === 0 && s.skipped.length === 1 && s.skipped[0].line === 2);
}
// ---- the second review (2026-10-16): termination, propagation, reach
const timed = async (ms: number, f: () => Promise<any>) => { const t0 = Date.now(); const r = await f(); return { r, ok: Date.now() - t0 < ms }; };
{ // an include cycle among uncompiled headers ends
  const F = facts([['a', [tgt('t', [{ includes: [], sources: ['a.cpp'] }])]]]);
  const { r, ok } = await timed(5000, () => repo({ 'a.cpp': '#include "h1.h"\n', 'h1.h': '#pragma once\n#include "h2.h"\n', 'h2.h': '#pragma once\n#include "h1.h"\n' }, F));
  check('an include cycle ends (second review)', ok && r.s.includes.length === 3);
}
{ // #include_next continues after its own dir, and never finds itself (third review)
  const F = facts([['a', [tgt('t', [{ includes: ['compat', 'sys'], sources: ['a.cpp'] }])]]]);
  const { r, ok } = await timed(5000, () => repo({ 'a.cpp': '#include <stdio.h>\n', 'compat/stdio.h': '#include_next <stdio.h>\n', 'sys/stdio.h': '' }, F));
  const nx = r.s.includes.filter((i: any) => i.from === 'compat/stdio.h');
  check('#include_next finds the next header, not itself (third review)', ok && nx.length === 1 && nx[0].to === 'file:sys/stdio.h');
}
{ // two resolutions of one include in different configurations: output order must not depend on input order
  const mk = (rev: boolean) => { const p: [string, any[]][] = [['a', [tgt('t', [{ includes: ['${build}/generated'], sources: ['m.cpp'] }])]], ['b', [tgt('t', [{ includes: [], sources: ['m.cpp'] }])]]];
    const F: any = facts(rev ? [...p].reverse() : p); F.perConfiguration[0].customCommands = [{ outputs: ['${build}/generated/table.h'], byproducts: [] }]; return F; };
  const files = { 'm.cpp': '#include "h.h"\n', 'h.h': '#include "table.h"\n' };
  const A = await repo(files, mk(false)), B = await repo(files, mk(true));
  check('a build and a syntactic resolution of one include sort the same either way (third review)', canonicalDoc(A.s) === canonicalDoc(B.s));
}
{ // a header's configurations are stated, so an include without configs is readable
  const F = facts([['a', [tgt('t', [{ includes: ['inc'], sources: ['m.cpp'] }])]], ['b', [tgt('u', [{ includes: [], sources: ['n.cpp'] }])]]]);
  const { s } = await repo({ 'm.cpp': '#include "h.h"\n', 'n.cpp': '', 'h.h': '#include "q.h"\n', 'inc/q.h': '' }, F);
  check('a header reached in one configuration says so (third review)', JSON.stringify((s.files as any[]).find((x) => x.path === 'h.h')?.configs) === '["a"]');
}
{ // a listed header falls back per configuration (Julian, 2026-10-16)
  const L = (cfg: string) => ({ name: 'L', sources: [{ path: 'L.h' }], compileGroups: [{ includes: ['ib'], sources: ['l.cpp'] }] });
  const F = facts([['a', [L('a'), tgt('M', [{ includes: ['ia'], sources: ['m.cpp'] }])]], ['b', [L('b')]]]);
  const { s } = await repo({ 'm.cpp': '#include "L.h"\n', 'l.cpp': '', 'L.h': '#include "q.h"\n', 'ia/q.h': '', 'ib/q.h': '' }, F);
  const q = s.includes.filter((i) => i.from === 'L.h').map((i) => i.to + '@' + (i.configs || []).join('+')).sort().join();
  check('a listed header reached in one configuration falls back to its target\'s dirs in the other', q === 'file:ia/q.h@a,file:ib/q.h@b');
}
{ // unity build: a compiled source included by another compile is resolved in both (Julian, 2026-10-16)
  const F = facts([['a', [tgt('t', [{ includes: ['iu'], sources: ['u.cpp'] }, { includes: [], sources: ['a.cpp'] }])]]]);
  const { s } = await repo({ 'u.cpp': '#include "a.cpp"\n', 'a.cpp': '#include <q.h>\n', 'iu/q.h': '' }, F);
  const q = s.includes.filter((i) => i.from === 'a.cpp');
  check('a compiled source included by another compile is resolved in that compile too', q.some((i) => i.to === 'file:iu/q.h' && JSON.stringify(i.via) === '["u.cpp"]') && q.some((i) => i.missing === 'external'));
}
{ // a 20-layer diamond stays fast: contexts are per compile, not per path
  const files: Record<string, string> = { 'a.cpp': '#include "d0a.h"\n#include "d0b.h"\n' };
  for (let i = 0; i < 20; i++) for (const x of ['a', 'b']) files[`d${i}${x}.h`] = i < 19 ? `#include "d${i + 1}a.h"\n#include "d${i + 1}b.h"\n` : '';
  const { ok } = await timed(5000, () => repo(files, facts([['a', [tgt('t', [{ includes: [], sources: ['a.cpp'] }])]]])));
  check('a 20-layer include diamond finishes quickly', ok);
}
{ // a header takes only the contexts in which an include resolved to it
  const F = facts([['a', [tgt('t', [{ includes: ['ia', 'qa'], sources: ['m.cpp'] }])]], ['b', [tgt('t', [{ includes: ['ib', 'qb'], sources: ['m.cpp'] }])]]]);
  const { s } = await repo({ 'm.cpp': '#include "h.h"\n', 'ia/h.h': '#include "q.h"\n', 'ib/h.h': '#include "q.h"\n', 'qa/q.h': '', 'qb/q.h': '' }, F);
  const pairs = s.includes.filter((i) => i.from.endsWith('h.h')).map((i) => i.from + '>' + i.to).sort().join();
  check('no false edge between configurations (second review)', pairs === 'ia/h.h>file:qa/q.h,ib/h.h>file:qb/q.h');
}
{ // via names the compiled source two levels up
  const F = facts([['a', [tgt('t', [{ includes: ['inc'], sources: ['a.cpp'] }])]]]);
  const { s } = await repo({ 'a.cpp': '#include "h1.h"\n', 'h1.h': '#include "h2.h"\n', 'h2.h': '#include "q.h"\n', 'inc/q.h': '' }, F);
  check('via names the compiled source whose include path found it (Julian, 2026-10-16)', JSON.stringify(s.includes.find((i) => i.from === 'h2.h')?.via) === '["a.cpp"]');
}
{ // a header a target lists is resolved in another target's compile that includes it
  const F = facts([['a', [{ name: 'A', sources: [{ path: 'h.h' }], compileGroups: [] }, tgt('B', [{ includes: ['ib'], sources: ['b.cpp'] }])]]]);
  const { s } = await repo({ 'b.cpp': '#include "h.h"\n', 'h.h': '#include "q.h"\n', 'ib/q.h': '' }, F);
  check('a listed header is resolved in the compiles that reach it (Julian, 2026-10-16)', s.includes.find((i) => i.from === 'h.h')?.to === 'file:ib/q.h');
}
{ // files an include reaches are read whatever their extension; uppercase extensions too
  const { s } = await repo({ 'a.cpp': '#include "ops.def"\n#include "impl.tcc"\n#include "Up.HPP"\n', 'ops.def': '#include "h1.h"\n', 'impl.tcc': '#include "h2.h"\n', 'Up.HPP': '#include "h3.h"\n', 'B.CPP': '#include "h4.h"\n' }, facts([['a', []]]));
  check('includes inside .def, .tcc, .HPP and .CPP files are found (second review)', ['h1.h', 'h2.h', 'h3.h', 'h4.h'].every((h) => s.includes.some((i) => i.spelled === h)));
}
{ // absolute spellings never reach the output
  const { s } = await repo({ 'a.cpp': '#include "\\usr\\include\\x.h"\n#include "//server/share/y.h"\n#include /opt/sdk/z.h\n' }, facts([['a', []]]));
  const txt = JSON.stringify(s);
  check('backslash, UNC and unquoted absolute spellings are redacted (second review)', !/\/usr\/include|\/\/server|\/opt\/sdk/.test(txt) && txt.includes('${external}/x.h') && txt.includes('${external}/z.h'));
}
{ // a tracked file deleted on disk is a problem, not a crash
  const t = mkdtempSync(join(tmpdir(), 'loupe-syntax-'));
  try {
    writeFileSync(join(t, 'a.cpp'), ''); writeFileSync(join(t, 'gone.h'), '');
    execFileSync('git', ['-C', t, 'init', '-q']); execFileSync('git', ['-C', t, 'add', '.']); rmSync(join(t, 'gone.h'));
    const s = await syntaxLayer(t, facts([['a', []]]));
    check('a tracked file missing on disk is listed as a problem', s.problems.some((p) => p.from === 'gone.h'));
  } finally { rmSync(t, { recursive: true, force: true }); }
}

// ---- includes of a CMake project the root configure does not reach (Q-046 criterion 1; critic rework 2026-12-09)
{
  const UF = 'fixtures/cmake-unreached', UG = 'fixtures/cmake-unreached.syntax.golden.json';
  const ub = buildLayer(UF).facts;
  const u1 = canonicalDoc(await syntaxLayer(UF, ub)), u2 = canonicalDoc(await syntaxLayer(UF, ub));
  check('unreached: two runs give byte-identical facts', u1 === u2);
  if (process.argv.includes('--update')) { writeFileSync(UG, u1); console.log(`wrote ${UG}`); }
  check('unreached: facts equal the committed golden', u1 === readFileSync(UG, 'utf8'));
  const U = JSON.parse(u1);
  const at = (from: string, spelled: string) => U.includes.filter((i: any) => i.from === from && i.spelled === spelled);
  const only = (from: string, spelled: string) => { const x = at(from, spelled); if (x.length !== 1) console.log(`   expected one include of ${spelled} in ${from}, got ${x.length}`); return x.length === 1 ? x[0] : {}; };
  const LF = 'tools/preview/CMakeLists.txt';
  const sh = only('tools/preview/main.cpp', 'shared_util.h');
  check('an include through a text-read dir resolves, syntactic, naming its CMakeLists', sh.to === 'file:shared/shared_util.h' && sh.resolution === 'syntactic' && sh.listfile === LF);
  const pg = only('tools/preview/main.cpp', 'page.h');
  check("a text-read OUTPUT on a text-read ${build} dir is a generated miss in the project's own build tree", pg.to === 'miss:${build}/tools/preview/generated/page.h' && pg.missing === 'generated' && pg.resolution === 'syntactic' && pg.listfile === LF);
  check('an output made in an if() branch resolves too', only('tools/preview/main.cpp', 'bank.inc').to === 'miss:${build}/tools/preview/generated/bank.inc');
  check('next to the file stays exact, with no listfile', only('tools/preview/main.cpp', 'local.h').resolution === 'exact' && !('listfile' in only('tools/preview/main.cpp', 'local.h')));
  check('a file deeper in the project tree uses the project dirs', only('tools/preview/sub/helper.cpp', 'local.h').to === 'file:tools/preview/local.h' && only('tools/preview/sub/helper.cpp', 'local.h').listfile === LF);
  // Each header below EXISTS where a wrong expansion would put an include dir (critic M4): an unknown here is the
  // dropped path, not a header that is nowhere.
  const exists = (p: string) => U.files.some((x: any) => x.path === p) || existsSync(join(UF, p));
  check('$ENV{} left unexpanded: sdk_only.h stays unknown though tools/preview/sdk/sdk_only.h exists', only('tools/preview/main.cpp', 'sdk_only.h').missing === 'unknown' && exists('tools/preview/sdk/sdk_only.h'));
  check('a control-flow variable left unexpanded: wrapper_only.h stays unknown though it exists under wrapper/include', only('tools/preview/main.cpp', 'wrapper_only.h').missing === 'unknown' && exists('tools/preview/wrapper/include/wrapper_only.h'));
  check('a path taken from inside an if() resolves, syntactic', only('tools/preview/main.cpp', 'mac_only.h').to === 'file:mac/mac_only.h' && only('tools/preview/main.cpp', 'mac_only.h').resolution === 'syntactic');
  // The extension of 2026-12-23, each with its decoy: a header that exists where a guess would find it.
  const main = (h: string) => only('tools/preview/main.cpp', h), addon = (h: string) => only('tools/addon/addon.cpp', h);
  check('a file(WRITE) header is a generated miss; an appended one stays unknown', main('written.h').missing === 'generated' && main('written.h').to === 'miss:${build}/tools/preview/generated/written.h' && main('appended.h').missing === 'unknown');
  check('a handed-up variable resolves; one not handed up stays unknown though hidden/hidden_only.h exists', main('handed_only.h').to === 'file:handed/handed_only.h' && main('hidden_only.h').missing === 'unknown' && exists('hidden/hidden_only.h'));
  check('a file of an added subdirectory resolves through its dirs and a called function\'s, from the project that adds it', addon('addon_only.h').to === 'file:addon_inc/addon_only.h' && addon('fn_only.h').to === 'file:fn_inc/fn_only.h' && addon('fn_only.h').listfile === LF);
  check('an uncalled function and a parameter resolve nothing though both headers exist', addon('uncalled_only.h').missing === 'unknown' && addon('param_only.h').missing === 'unknown' && exists('uncalled/uncalled_only.h') && exists('one/param_only.h'));
  check("a source listed from outside the project's folder uses its dirs", only('tools/bench.cpp', 'bridge.h').to === 'file:tools/preview/bridge.h' && only('tools/bench.cpp', 'bridge.h').listfile === LF);
  check('a source both builds compile: the real hit is kept, the include every real compile misses comes from the text read, a true miss stays', only('tools/bench_both.cpp', 'core.h').resolution === 'build'
    && only('tools/bench_both.cpp', 'bridge.h').to === 'file:tools/preview/bridge.h' && only('tools/bench_both.cpp', 'bridge.h').resolution === 'syntactic' && only('tools/bench_both.cpp', 'nowhere.h').missing === 'unknown');
  check('a variable a function call may change: s2.h stays unknown though shared2/s2.h exists', only('tools/preview/main.cpp', 's2.h').missing === 'unknown' && exists('shared2/s2.h'));
  check('a dir after a top-level return(): after.h stays unknown though after_return/after.h exists', only('tools/preview/main.cpp', 'after.h').missing === 'unknown' && exists('after_return/after.h'));
  check("an output on no include dir is never matched by name, not even to the root's ${build}/root_gen/stamp.h (critic M4)",
    only('tools/preview/main.cpp', 'stamp.h').missing === 'unknown' && ub.perConfiguration[0].customCommands.some((c: any) => c.outputs.includes('${build}/root_gen/stamp.h')));
  check('nested projects: the innermost owns its files (inner_only.h from inner, and not the outer dirs: shared_util.h unknown)',
    only('tools/preview/inner/inner.cpp', 'inner_only.h').listfile === 'tools/preview/inner/CMakeLists.txt' && only('tools/preview/inner/inner.cpp', 'shared_util.h').missing === 'unknown');
  check('real configure facts win: a file in the project tree that a root compile reaches keeps that compile only', only('tools/preview/both.cpp', 'shared_util.h').missing === 'unknown'
    && only('tools/preview/both.cpp', 'core.h').resolution === 'build');
  check("a root compile never sees the project's outputs", only('core/core.cpp', 'page.h').missing === 'unknown');
  check('the text-read context is no configuration: files it serves stay inCompile: false, and no include carries configs',
    U.files.find((x: any) => x.path === 'tools/preview/main.cpp')?.inCompile === false && !U.includes.some((i: any) => i.configs));
  // Plant: drop SHARED_DIR from the include dirs in a copy; the include must fall back to unknown and fail the golden.
  const t = mkdtempSync(join(tmpdir(), 'loupe-unreached-'));
  try {
    cpSync(UF, t, { recursive: true });
    const p = join(t, 'tools/preview/CMakeLists.txt');
    writeFileSync(p, readFileSync(p, 'utf8').replace('${CMAKE_CURRENT_SOURCE_DIR} ${SHARED_DIR})', '${CMAKE_CURRENT_SOURCE_DIR})'));
    execFileSync('git', ['-C', t, 'init', '-q']); execFileSync('git', ['-C', t, 'add', '.']);
    const pl = await syntaxLayer(t, buildLayer(t).facts), x = pl.includes.find((i) => i.from === 'tools/preview/main.cpp' && i.spelled === 'shared_util.h');
    check('plant: a dropped include dir fails the golden and leaves the include unknown', canonicalDoc(pl) !== readFileSync(UG, 'utf8') && x?.missing === 'unknown' && !x?.listfile);
  } finally { rmSync(t, { recursive: true, force: true }); }
}
{ // a file two text-read projects cover (HORDE's tools/rack): a hit in one beats the other's miss; two hits are two edges
  const F: any = facts([['a', []]]), pr = (n: string, ds: string[]) => ({ file: `${n}/CMakeLists.txt`, dir: n, includeDirs: ds.map((path) => ({ path })), outputs: [], covers: ['r'] });
  F.unreached = [pr('p', ['i', 'p/x']), pr('q', ['q/x'])];
  const { s } = await repo({ 'p/CMakeLists.txt': '', 'q/CMakeLists.txt': '', 'r/r.cpp': '#include "one.h"\n#include "two.h"\n#include "none.h"\n', 'i/one.h': '', 'p/x/two.h': '', 'q/x/two.h': '' }, F);
  const of = (h: string) => s.includes.filter((i) => i.spelled === h).map((i) => `${i.to} ${i.listfile || ''}`.trim());
  check('covered by two projects: one hit resolves, two different hits are both kept, no hit is one miss', JSON.stringify([of('one.h'), of('two.h'), of('none.h')])
    === '[["file:i/one.h p/CMakeLists.txt"],["file:p/x/two.h p/CMakeLists.txt","file:q/x/two.h q/CMakeLists.txt"],["miss:none.h"]]');
}
{ // an ambiguity in one covering project stays listed though another resolves it (critic M1, 2026-12-23)
  const F: any = facts([['a', []]]), pr = (n: string, ds: string[]) => ({ file: `${n}/CMakeLists.txt`, dir: n, includeDirs: ds.map((path) => ({ path })), outputs: [], covers: ['r'] });
  F.unreached = [pr('p', ['i', 'j']), pr('q', ['i'])];
  const { s } = await repo({ 'p/CMakeLists.txt': '', 'q/CMakeLists.txt': '', 'r/r.cpp': '#include "h.h"\n', 'i/h.h': '', 'j/h.h': '' }, F);
  check("M1: one project's hit is an edge, the other's ambiguity is still listed", s.includes.length === 1 && s.includes[0].to === 'file:i/h.h' && s.includes[0].listfile === 'q/CMakeLists.txt' && (s as any).ambiguous?.[0]?.listfile === 'p/CMakeLists.txt');
}
{ // a real hit in ANY configuration keeps the text read out, though another real compile misses (critic M5, 2026-12-23)
  const F: any = facts([['a', [tgt('t', [{ includes: ['real'], sources: ['m.cpp'] }])]], ['b', [tgt('t', [{ includes: [], sources: ['m.cpp'] }])]]]);
  F.unreached = [{ file: 'q/CMakeLists.txt', dir: 'q', includeDirs: [{ path: 'q/inc' }], outputs: [], sources: ['m.cpp'] }];
  const { s } = await repo({ 'q/CMakeLists.txt': '', 'm.cpp': '#include "h.h"\n', 'real/h.h': '', 'q/inc/h.h': '' }, F);
  const m = s.includes.filter((i) => i.from === 'm.cpp');
  check('a source one real compile resolves and another misses never takes the text read\'s answer', m.length === 2 && m.some((i) => i.to === 'file:real/h.h') && !m.some((i) => i.listfile));
}
{ // #include_next in a text-read context continues after the dir that found the file (critic M4)
  const F: any = facts([['a', []]]);
  F.unreached = [{ file: 'p/CMakeLists.txt', dir: 'p', includeDirs: [{ path: 'p/compat' }, { path: 'p/sys' }], outputs: [] }];
  const { s } = await repo({ 'p/CMakeLists.txt': 'project(p)\n', 'p/m.cpp': '#include <stdio.h>\n', 'p/compat/stdio.h': '#include_next <stdio.h>\n', 'p/sys/stdio.h': '' }, F);
  const m = s.includes.find((i) => i.from === 'p/m.cpp'), nx = s.includes.find((i) => i.from === 'p/compat/stdio.h');
  check('a text-read context: #include_next finds the next dir after its own, syntactic, from the CMakeLists',
    nx?.to === 'file:p/sys/stdio.h' && nx?.resolution === 'syntactic' && nx?.listfile === 'p/CMakeLists.txt');
  check('M2: two text-read dirs that find one spelling in different files resolve it to none, listed as ambiguous',
    m?.to === 'miss:stdio.h' && m?.missing === 'unknown' && !m?.listfile && /^ambiguous: /.test(m?.note || '')
    && canonicalDoc((s as any).ambiguous) === canonicalDoc([{ from: 'p/m.cpp', line: 1, spelled: 'stdio.h', listfile: 'p/CMakeLists.txt', candidates: ['p/compat/stdio.h', 'p/sys/stdio.h'] }]));
}
{ // M2's other side: a spelling only one text-read dir finds is not ambiguous; one no dir finds says where it may be
  const F: any = facts([['a', []]]);
  F.unreached = [{ file: 'p/CMakeLists.txt', dir: 'p', includeDirs: [{ path: 'p/a' }, { path: 'p/b' }, { path: '${build}/p/gen' }], outputs: [] }];
  const { s } = await repo({ 'p/CMakeLists.txt': 'project(p)\n', 'p/m.cpp': '#include "x.h"\n#include "copied.h"\n', 'p/b/x.h': '' }, F);
  const x = s.includes.find((i) => i.spelled === 'x.h'), cp = s.includes.find((i) => i.spelled === 'copied.h');
  check('M2: one dir finds it: resolved, no ambiguity listed', x?.to === 'file:p/b/x.h' && !('ambiguous' in s));
  check('H1: a miss in a text-read context with a build-tree dir says it may be there, filled at configure time; reason unknown',
    cp?.missing === 'unknown' && cp?.note === 'not found next to the file or on the include dirs read as text from p/CMakeLists.txt; may be in ${build}/p/gen, filled at configure time, which the text read cannot see');
}
{ // a submodule only .gitmodules declares, directory absent (Q-046 criterion 2)
  const { s } = await repo({ '.gitmodules': '[submodule "libs/sdk"]\n\tpath = libs/sdk\n\turl = https://example.invalid/sdk.git\n', 'a.cpp': '#include "libs/sdk/sdk.h"\n#include "libs/sdkx/no.h"\n' }, facts([['a', []]]));
  const sub = s.includes.find((i) => i.spelled === 'libs/sdk/sdk.h'), other = s.includes.find((i) => i.spelled === 'libs/sdkx/no.h');
  check('an include inside a .gitmodules path is external, naming the submodule; a sibling prefix is not', sub?.missing === 'external' && sub?.note === 'inside the submodule libs/sdk (not crawled)' && other?.missing === 'unknown');
}

console.log(failed ? `${failed} failed` : 'all syntax-layer cases behave');
process.exit(failed ? 1 : 0);
