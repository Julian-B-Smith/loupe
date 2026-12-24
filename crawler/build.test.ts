// Tests for the build layer (ROADMAP Q-012). Gated in ./verify fast.
// Run: node crawler/build.test.ts            (compare with the golden)
//      node crawler/build.test.ts --update   (rewrite the golden; a reviewed change only)
// Every case named "(critic)" holds a finding of the 2026-10-16 review, so the fix cannot silently regress.
import { differential } from './cmake-differential.ts';
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync, existsSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { canonicalDoc } from '../tools/canon.mjs';
import { buildLayer, readLoupeConfig, checkArgs, listFetched, cmakeCommands, readUnreachedCMake, unreachedProjects } from './build.ts';

let failed = 0;
const check = (name: string, cond: boolean) => { console.log(`${cond ? 'pass' : 'FAIL'}  ${name}`); if (!cond) failed++; };
const throws = (f: () => unknown) => { try { f(); return false; } catch { return true; } };
const FIXTURE = 'fixtures/cmake-basic', GOLDEN = 'fixtures/cmake-basic.facts.golden.json';
const MARKER = join(FIXTURE, 'lib', 'BUILD_RAN.marker');
const scratchCount = () => readdirSync(tmpdir()).filter((d) => d.startsWith('loupe-build-')).length;

const before = scratchCount();
const a = canonicalDoc(buildLayer(FIXTURE).facts), b = canonicalDoc(buildLayer(FIXTURE).facts);
check('two runs give byte-identical facts', a === b);
check('every scratch directory is deleted after the crawl', scratchCount() === before);
check('configure never builds: the post-build marker does not exist (critic)', !existsSync(MARKER));

if (process.argv.includes('--update')) { writeFileSync(GOLDEN, a); console.log(`wrote ${GOLDEN}`); }
check('facts equal the committed golden', a === readFileSync(GOLDEN, 'utf8'));

// No machine identity and no clock. Any absolute path anywhere in a string, not only right after a quote (critic).
check('no absolute path anywhere in the facts (critic)', !/(^|[\s"=:;,'(<])\/(?!\/)(Users|home|private|var|opt|tmp|Library|usr|Volumes|mnt|root|nix|srv)\b/m.test(a) && !/[A-Za-z]:\\\\/.test(a));
check('no timestamp in the facts', !/"time"\s*:/.test(a));

const f = JSON.parse(a);
const m = (src: string, tgt: string) => f.membership.find((x: { source: string; target: string }) => x.source === src && x.target === tgt);
const cfg0 = f.perConfiguration[0];
const T = (name: string) => cfg0.targets.find((t: { name: string }) => t.name === name);
check('both declared configurations ran', f.declared === true && f.configurations.map((c: { name: string }) => c.name).join() === 'release,extra');
check('an option-only source is a member only in its configuration (0026 union)', JSON.stringify(m('src/extra.cpp', 'engine')?.configs) === '["extra"]');
check('a source in every configuration lists them all', JSON.stringify(m('src/engine.cpp', 'engine')?.configs) === '["extra","release"]');
check('a platform-only source shows up as claimed by no target', JSON.stringify(f.unclaimedSources) === '["src/win_only.cpp"]');
check('the generated header is a generated member', m('${build}/generated/table.h', 'engine')?.generated === true);
check('two sources outside the repo stay two rows (critic)', !!m('${external}/outside_a.cpp', 'plugin') && !!m('${external}/outside_b.cpp', 'plugin'));
check('a path-valued define keeps no machine path (critic)', T('engine').compileGroups[0].defines.includes('DATA_DIR="${source}/data"'));
check("a custom target's CMakeFiles stamp is not a member (critic)", !f.membership.some((x: { source: string }) => /CMakeFiles/.test(x.source)));
check('include paths keep their search order', JSON.stringify(T('engine').compileGroups[0].includes) === '["src","${build}/generated"]');
check('target dependencies are named', JSON.stringify(T('plugin').dependencies) === '["engine","stamp"]');

const cc = cfg0.customCommands;
const top = cc.find((c: { file: string }) => c.file === 'CMakeLists.txt');
const lut = cc.find((c: { file: string; target: string | null }) => c.file === 'lib/CMakeLists.txt' && !c.target);
const post = cc.find((c: { target: string | null }) => c.target === 'lut');
check('the top-level custom command: file, line, output and generator', !!top && top.line === 9 && top.outputs[0] === '${build}/generated/table.h' && top.depends.includes('tools/gen_table.py'));
check('custom commands from CMake files outside the repo are filtered out (critic)', cc.length === 5 && !cc.some((c: { outputs: string[] }) => c.outputs.some((o) => o.includes('outside'))));
// add_custom_target is read (Q-009): HORDE's build stamp is one, and its BYPRODUCTS were dropped without a trace.
const stamp = cc.find((c: any) => c.target === 'stamp'), docs = cc.find((c: any) => c.target === 'lut_docs');
check('add_custom_target: its name owns the command, its BYPRODUCTS and its CMake script are read', !!stamp && stamp.stage === 'CUSTOM_TARGET'
  && JSON.stringify(stamp.byproducts) === '["${build}/generated/stamp.h"]' && stamp.commands[0].includes('tools/stamp.cmake'));
check('add_custom_target with the command right after its name (no COMMAND keyword)', !!docs && docs.commands.length === 1 && docs.commands[0].join(' ').endsWith('-E echo lut docs'));
check('a relative OUTPUT is in the subdirectory\'s build dir (critic)', !!lut && JSON.stringify(lut.outputs) === '["${build}/lib/lut.h"]');
check('BYPRODUCTS are kept (critic)', !!lut && JSON.stringify(lut.byproducts) === '["${build}/lib/lut.log"]');
check('a list-valued DEPENDS is split, and relative DEPENDS resolve against the caller\'s dir (critic)', !!lut && JSON.stringify(lut.depends) === '["lib/gen_lut.py","lib/lut.csv"]');
check('several COMMANDs stay separate commands (critic)', !!lut && lut.commands.length === 2 && lut.commands[0][0] === 'python3' && lut.commands[1].includes('touch'));
check('keywords such as COMMAND_EXPAND_LISTS and JOB_POOL do not leak into values (critic)', !!lut && !JSON.stringify(lut).includes('COMMAND_EXPAND_LISTS') && !JSON.stringify(lut).includes('console'));
check('the TARGET form keeps its target and stage (critic)', !!post && post.stage === 'POST_BUILD' && post.outputs.length === 0);

// Configuration args: an allowlist, so a config cannot move configure out of the scratch dir or make it something else.
check('allowed args pass', !throws(() => checkArgs(['-G', 'Unix Makefiles', '-DX=1', '-UY', '-Wno-dev', '--toolchain', 't.cmake', '-C', 'c.cmake'])));
for (const bad of [['-B', '/elsewhere'], ['--build', '.'], ['-E', 'rm', 'x'], ['-P', 'x.cmake'], ['--graphviz=g.dot'], ['--trace-redirect=t'], ['--preset', 'p'], ['--profiling-output=p'], ['-S', '.']])
  check(`refused arg ${bad[0]} (critic)`, throws(() => checkArgs(bad)));

const tmp = mkdtempSync(join(tmpdir(), 'loupe-test-'));
try {
  check('no .loupe/config.json: one default configuration, not declared', (() => { const c = readLoupeConfig(tmp); return c.configurations.length === 1 && c.configurations[0].name === 'default' && !c.declared; })());
  mkdirSync(join(tmp, '.loupe'));
  const cfg = (o: unknown) => writeFileSync(join(tmp, '.loupe', 'config.json'), JSON.stringify(o));
  cfg({ configurations: [{ name: 'x', args: '-DFOO' }] });
  check('a configuration whose args is not an array is refused', throws(() => readLoupeConfig(tmp)));
  cfg({ configurations: [{ name: 'x', args: [] }, { name: 'x', args: ['-DA=1'] }] });
  check('a configuration name used twice is refused (critic)', throws(() => readLoupeConfig(tmp)));

  // HORDE's condition 1 on the failure path: configure fails, the scratch directory still goes.
  writeFileSync(join(tmp, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(T NONE)\n');
  cfg({ configurations: [{ name: 'bad', args: ['-G', 'No Such Generator'] }] });
  const n = scratchCount();
  check('a failing configure throws and still deletes its scratch directory', throws(() => buildLayer(tmp)) && scratchCount() === n);

  // ...and on Ctrl-C (critic): a configure that sleeps, interrupted, must leave nothing behind.
  writeFileSync(join(tmp, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(T NONE)\nexecute_process(COMMAND ${CMAKE_COMMAND} -E sleep 20)\n');
  cfg({ configurations: [{ name: 'slow', args: [] }] });
  const n2 = scratchCount();
  const code = await new Promise<number | null>((resolve) => {
    const child = spawn(process.execPath, ['crawler/cli.ts', 'build', tmp], { stdio: 'ignore', detached: true });
    // Interrupt only once configure is running (its scratch dir exists), so the cleanup handler is armed. A fixed
    // 1.5 s timer raced Node's startup under load and could kill the process before the handler existed (2026-10-17).
    const t0 = Date.now(), sig = () => { try { process.kill(-(child.pid as number), 'SIGINT'); } catch { child.kill('SIGINT'); } };
    const poll = setInterval(() => { if (scratchCount() > n2 || Date.now() - t0 > 15000) { clearInterval(poll); setTimeout(sig, 300); } }, 50);
    child.on('exit', (c) => resolve(c));
  });
  check('Ctrl-C during configure exits 130 and deletes the scratch directory (critic)', code === 130 && scratchCount() === n2);
} finally { rmSync(tmp, { recursive: true, force: true }); }

// listFetched (Q-025, critic round 2 MED-4): headers in fetched sources the include path names, listed by name only.
{
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } = await import('node:fs'), { join } = await import('node:path'), { tmpdir } = await import('node:os');
  const b = mkdtempSync(join(tmpdir(), 'loupe-fetched-'));
  try {
    for (const p of ['_deps/sdk-src/inc/a.h', '_deps/sdk-src/inc/b.hpp', '_deps/sdk-src/LICENSE', '_deps/sdk-src/.git/x.h', '_deps/other-src/c.h', 'gen/d.h']) { mkdirSync(join(b, p, '..'), { recursive: true }); writeFileSync(join(b, p), '\n'); }
    symlinkSync(join(b, '_deps/sdk-src/inc/a.h'), join(b, '_deps/sdk-src/inc/link.h'));
    const got = listFetched(b, new Set(['${build}/_deps/sdk-src', '${build}/gen', 'src']));
    check('listFetched: headers under a ${build}/_deps include dir, by extension; not LICENSE, .git, symlinks, other dirs',
      JSON.stringify(got) === JSON.stringify(['${build}/_deps/sdk-src/inc/a.h', '${build}/_deps/sdk-src/inc/b.hpp']));
  } finally { rmSync(b, { recursive: true, force: true }); }
}

// ---- CMake projects the root configure does not reach, read as text (Q-046 criterion 1; critic rework 2026-12-09)
{
  const UF = 'fixtures/cmake-unreached', UG = 'fixtures/cmake-unreached.facts.golden.json';
  const u1 = canonicalDoc(buildLayer(UF).facts), u2 = canonicalDoc(buildLayer(UF).facts);
  check('unreached: two runs give byte-identical facts', u1 === u2);
  if (process.argv.includes('--update')) { writeFileSync(UG, u1); console.log(`wrote ${UG}`); }
  check('unreached: facts equal the committed golden', u1 === readFileSync(UG, 'utf8'));
  check('unreached: no absolute path anywhere in the facts', !/(^|[\s"=:;,'(<])\/(?!\/)(Users|home|private|var|opt|tmp|Library|usr|Volumes|mnt|root|nix|srv)\b/m.test(u1));
  check('cmake-basic has no unreached project, and its facts carry no unreached field', !('unreached' in f));
  const U = JSON.parse(u1).unreached || [], P = U.find((x: any) => x.file === 'tools/preview/CMakeLists.txt') || { includeDirs: [], outputs: [], notEvaluated: [] };
  const I = U.find((x: any) => x.file === 'tools/preview/inner/CMakeLists.txt');
  check('only unreached project()s are read: not the reached lib/ with its own project(), not a fragment without one; a nested one is read on its own',
    JSON.stringify(U.map((x: any) => x.file)) === '["tools/preview/CMakeLists.txt","tools/preview/inner/CMakeLists.txt"]'
    && !JSON.stringify(U).includes('should_not_appear') && !u1.includes('never_read') && JSON.stringify(I?.includeDirs.map((d: any) => d.path)) === '["tools/preview/inner/inner_inc"]');
  const dirsOf = P.includeDirs.map((d: any) => d.path);
  check('a literal set() chain expands: CMAKE_CURRENT_SOURCE_DIR/../.. then a CACHE default', dirsOf.includes('shared'));
  check("CMAKE_BINARY_DIR is the project's own build tree, ${build}/<project dir>", dirsOf[0] === '${build}/tools/preview/generated' && !u1.includes('"${build}/generated'));
  check('outputs: through a variable, in both branches of an if() (once), relative, a tracked file, above the repo root',
    JSON.stringify(P.outputs.map((o: any) => o.path)) === '["${build}/tools/preview/generated/bank.inc","${build}/tools/preview/generated/page.h","${build}/tools/preview/generated/written.h","${build}/tools/preview/stamp.h","${external}/outside_out.h","tools/preview/checked_in.h"]');
  check('a path above the repo root is external', dirsOf.includes('${external}/outside'));
  check('the include dirs are exactly these (nothing guessed from a dropped path)', JSON.stringify(dirsOf) === '["${build}/tools/preview/generated","tools/preview","shared","${external}/outside","mac","tools/preview/inner/inner_inc","addon_inc","fn_inc","handed"]');
  const ne = (re: RegExp) => P.notEvaluated.some((n: any) => re.test(n.reason));
  check('$ENV{} is not expanded: listed, the path dropped', ne(/\$ENV\{SDK_SUFFIX\} cannot be expanded.*path dropped/));
  check('a variable set only in control flow is not expanded', ne(/\$\{WRAPPER\} cannot be expanded \(set or changed inside if\(\) at line 23\)/));
  check('an empty CACHE default is not expanded, never ${external}/extra (critic M1)', ne(/\$\{EXTRA_DIR\} cannot be expanded \(an empty value/) && !dirsOf.some((d: string) => /extra$/.test(d)));
  check('a nested command keeps the path that expands, said to be conditional, and drops the one that does not', ne(/inside if\(\) at line 37: \$\{NEVER_SET\}.*path dropped, not guessed/) && ne(/^target_include_directories inside if\(\) at line 37: conditional/) && dirsOf.includes('mac'));
  check('a function of this file is applied at its CALL: a variable set after the definition is unknown after the call (critic H1)', ne(/\$\{SHARED2\} cannot be expanded \(may be changed by point_elsewhere\(\) called at line 46/) && !dirsOf.includes('shared2'));
  check('include() gets an entry saying it is not followed (critic H1); a followed add_subdirectory() says what it read', P.notEvaluated.some((n: any) => n.what.endsWith(':49') && /^include\(\): .*not followed/.test(n.reason))
    && P.notEvaluated.some((n: any) => n.what.endsWith(':50') && /^add_subdirectory\(\): tools\/preview\/inner\/CMakeLists\.txt is read as text with this project$/.test(n.reason)));
  check('a CACHE default used as the value says the command line could replace it', ne(/^set\(SHARED_DIR \.\.\. CACHE\): its default is used/));
  check('nothing after a top-level return() is read (critic L2)', !u1.includes('after_return'));
  check('a function body is not read, and says so', ne(/inside function\(\) at line 55: runs only when called/) && !dirsOf.includes('never'));

  // The extension of 2026-12-23: what the text states outright, still never guessed.
  const dirAt = (p: string) => P.includeDirs.find((d: any) => d.path === p);
  check('a subdirectory with no project() is read with the project that adds it, and its dirs name its own CMakeLists', dirAt('addon_inc')?.file === 'tools/addon/CMakeLists.txt' && JSON.stringify(P.covers) === '["tools/addon","tools/preview/inner"]');
  check("a function's include dir is read at its call; an uncalled one's is not, and is listed", dirAt('fn_inc')?.file === 'tools/addon/CMakeLists.txt' && !dirsOf.includes('uncalled')
    && P.notEvaluated.some((n: any) => n.what.startsWith('tools/addon/') && /inside function\(\) at line \d+: runs only when called, not read/.test(n.reason)));
  check('a parameter inside a function is never expanded', !dirsOf.includes('one') && P.notEvaluated.some((n: any) => /\$\{name\} cannot be expanded \(a parameter of addon_library\(\)/.test(n.reason)));
  check('a variable handed up with PARENT_SCOPE is known to the adding project; one not handed up is not', dirsOf.includes('handed') && !dirsOf.includes('hidden') && ne(/\$\{ADDON_HIDDEN\} cannot be expanded/));
  const wr = P.outputs.find((o: any) => o.path === '${build}/tools/preview/generated/written.h');
  check('file(WRITE) into the build tree is an output that says how; file(APPEND) is only listed', wr?.how === 'file(WRITE)' && !u1.includes('appended.h') && ne(/^file\(APPEND\): makes files/));
  check('sources the targets list are named, also outside the folder and inside an if()', ['tools/bench.cpp', 'tools/bench_both.cpp', 'tools/preview/main.cpp'].every((s) => P.sources.includes(s)) && !P.sources.some((s: string) => /STATIC|PRIVATE/.test(s)));

  // Planted changes: an unmutated copy equals the golden (the control), each plant does not, and fails its own check.
  const plant = (edit: ((t: string) => string) | null) => {
    const t = mkdtempSync(join(tmpdir(), 'loupe-unreached-'));
    try {
      cpSync(UF, t, { recursive: true });
      const p = join(t, 'tools/preview/CMakeLists.txt');
      if (edit) writeFileSync(p, edit(readFileSync(p, 'utf8')));
      execFileSync('git', ['-C', t, 'init', '-q']); execFileSync('git', ['-C', t, 'add', '.']);
      return canonicalDoc(buildLayer(t).facts);
    } finally { rmSync(t, { recursive: true, force: true }); }
  };
  check('plant control: an unmutated copy equals the golden', plant(null) === readFileSync(UG, 'utf8'));
  const p1 = plant((x) => x.replace('set(GEN_DIR ${CMAKE_BINARY_DIR}/generated)', 'set(GEN_DIR ${CMAKE_BINARY_DIR}/gen2)'));
  check('plant: a changed set() fails the golden and moves the outputs', p1 !== readFileSync(UG, 'utf8') && p1.includes('${build}/tools/preview/gen2/page.h') && !p1.includes('generated/page.h'));
  const p2 = plant((x) => x.replace('set(SHARED_DIR ${REPO_ROOT}/shared CACHE PATH "shared headers")', 'if(ON)\n  set(SHARED_DIR ${REPO_ROOT}/shared)\nendif()'));
  const P2 = (JSON.parse(p2).unreached || [])[0];
  check('plant: a set() moved into control flow fails the golden, and its path is dropped and listed, not guessed', p2 !== readFileSync(UG, 'utf8')
    && !P2.includeDirs.some((d: any) => d.path === 'shared') && P2.notEvaluated.some((n: any) => /\$\{SHARED_DIR\} cannot be expanded/.test(n.reason)));
  const p3 = plant((x) => x.replace('point_elsewhere()\n', ''));
  check('plant: without the call, SHARED2 expands (so the call is what made it unknown)', p3 !== readFileSync(UG, 'utf8') && (JSON.parse(p3).unreached || [])[0].includeDirs.some((d: any) => d.path === 'shared2'));

  // Reach is the union over configurations (critic M4): a subdirectory one configuration adds is reached, not text-read.
  const t = mkdtempSync(join(tmpdir(), 'loupe-unreached-'));
  try {
    mkdirSync(join(t, 'opt')); mkdirSync(join(t, '.loupe'));
    writeFileSync(join(t, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(T NONE)\noption(WITH_OPT "" OFF)\nif(WITH_OPT)\n  add_subdirectory(opt)\nendif()\n');
    writeFileSync(join(t, 'opt/CMakeLists.txt'), 'project(Opt NONE)\ninclude_directories(${CMAKE_CURRENT_SOURCE_DIR}/inc)\n');
    const cfg = (cs: any[]) => writeFileSync(join(t, '.loupe/config.json'), JSON.stringify({ configurations: cs }));
    execFileSync('git', ['-C', t, 'init', '-q']); execFileSync('git', ['-C', t, 'add', '.']);
    cfg([{ name: 'plain', args: [] }]);
    check('a subdirectory no configuration adds is read as text', (buildLayer(t).facts as any).unreached?.[0]?.file === 'opt/CMakeLists.txt');
    cfg([{ name: 'plain', args: [] }, { name: 'opt', args: ['-DWITH_OPT=ON'] }]);
    check('the same subdirectory, added in one of two configurations, is reached: real facts win (union over configurations)', !('unreached' in buildLayer(t).facts));
    const none = unreachedProjects(t, ['opt/CMakeLists.txt'], [['CMakeLists.txt'], null]);
    check('with no cmakeFiles reply from one configuration, nothing is called unreached, and the notes say so', none.unreached.length === 0 && /no cmakeFiles reply/.test(none.notes[0] || ''));
    check('with every reply present, the unreached one is read', unreachedProjects(t, ['opt/CMakeLists.txt'], [['CMakeLists.txt']]).unreached.length === 1);
  } finally { rmSync(t, { recursive: true, force: true }); }

  // The reader on single texts
  const R = (txt: string) => readUnreachedCMake('p/CMakeLists.txt', 'project(p)\n' + txt)!;
  const dirs = (txt: string) => R(txt).includeDirs.map((d) => d.path).join();
  check('cmakeCommands: comments, bracket comments, quoted and bracket arguments, nested parentheses', JSON.stringify(cmakeCommands('# c\n#[[ a(b) ]]\nfoo("x y" [=[z]=] (a) b) # t\nBar()\n').map((c) => [c.name, c.line, c.args.map((a) => a.v)]))
    === JSON.stringify([['foo', 3, ['x y', 'z', '(', 'a', ')', 'b']], ['bar', 4, []]]));
  check('an unquoted argument with an embedded quote stays one argument (critic L3)', JSON.stringify(cmakeCommands('f(-I"a b" c)').map((c) => c.args.map((a) => a.v))) === '[["-I\\"a b\\"","c"]]');
  check('a file without project() is not a project', readUnreachedCMake('p/CMakeLists.txt', 'include_directories(x)\n') === null);
  check('a relative include dir is taken from the source dir', dirs('include_directories(inc)') === 'p/inc');
  check('a variable changed by another command is unknown from there on (list APPEND)', dirs('set(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\ninclude_directories(${D})\nlist(APPEND D b)\ninclude_directories(${D}/c)') === 'p/a');
  check('a quoted name is a write too: list(APPEND "D" b) (critic H1)', dirs('set(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\nlist(APPEND "D" b)\ninclude_directories(${D})') === '');
  check('a macro call taints what its body writes, transitively through another macro (critic H1)',
    dirs('macro(inner)\n  set(D elsewhere)\nendmacro()\nfunction(outer)\n  inner()\nendfunction()\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\ninclude_directories(${D})\nouter()\ninclude_directories(${D}/b)') === 'p/a');
  check('a definition alone changes nothing: only a call does', dirs('function(f)\n  set(D x PARENT_SCOPE)\nendfunction()\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\ninclude_directories(${D})') === 'p/a');
  check('set(... PARENT_SCOPE) and a generator expression are not expanded', dirs('set(D x PARENT_SCOPE)\ninclude_directories(${D} $<BUILD_INTERFACE:y>)') === '' && R('include_directories($<BUILD_INTERFACE:y>)').notEvaluated.some((n) => /generator expression/.test(n.reason)));
  check('an empty value inside a path is unexpandable, never an absolute path (critic M1)', dirs('set(E "")\ninclude_directories(${E}/x)') === '' && dirs('set(E "" CACHE PATH "")\ninclude_directories(${E}/x)') === '');
  check('\\$ is a literal dollar, never a reference (critic L1)', dirs('include_directories(a\\${X}b)') === 'p/a${X}b');
  check('a quoted \\; is not a list separator (critic L1)', dirs('include_directories("a\\;b")') === 'p/a;b' && dirs('include_directories("a;b")') === 'p/a,p/b');
  check('a bracket argument is never expanded', dirs('include_directories([[a${X}]])') === 'p/a${X}');
  check('a computed variable name is listed', R('set(${N} x)').notEvaluated.some((n) => /\$\{N\} is a variable name that does not expand/.test(n.reason)));
  // Working out paths, following subdirectories, reading calls (2026-12-23)
  const gfc = (rest: string) => dirs(`get_filename_component(D ${rest})\ninclude_directories(\${D}/x)`);
  check('get_filename_component: ABSOLUTE and REALPATH fold "..", DIRECTORY takes the parent', gfc('${CMAKE_CURRENT_SOURCE_DIR}/a/../b ABSOLUTE') === 'p/b/x' && gfc('"${CMAKE_CURRENT_SOURCE_DIR}/.." REALPATH') === 'x' && gfc('${CMAKE_CURRENT_SOURCE_DIR}/a/f.h DIRECTORY') === 'p/a/x');
  check('get_filename_component is not worked out for NAME, extra arguments, a relative or an unknown value', ['${CMAKE_CURRENT_SOURCE_DIR}/a NAME', 'a ABSOLUTE BASE_DIR ${CMAKE_CURRENT_SOURCE_DIR}', 'a ABSOLUTE', '${NOPE}/a ABSOLUTE'].every((r) => gfc(r) === ''));
  check('REALPATH through a symlink is unknown, ABSOLUTE is not', (() => {
    const L = (m: string) => readUnreachedCMake('p/CMakeLists.txt', `project(p)\nget_filename_component(D \${CMAKE_CURRENT_SOURCE_DIR}/ln ${m})\ninclude_directories(\${D})`, { follow: () => null, linked: (r) => r === 'p/ln' })!.includeDirs.length;
    return L('REALPATH') === 0 && L('ABSOLUTE') === 1; })());
  const RR = (txt: string, files: Record<string, string>) => readUnreachedCMake('p/CMakeLists.txt', 'project(p)\n' + txt, { follow: (f) => files[f] ?? null, linked: () => false })!;
  const ddirs = (txt: string, files: Record<string, string>) => RR(txt, files).includeDirs.map((d) => d.path).join();
  check("a subdirectory's own set() does not leak into its parent; PARENT_SCOPE does", ddirs('set(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\nadd_subdirectory(s)\ninclude_directories(${D})', { 'p/s/CMakeLists.txt': 'set(D ${CMAKE_CURRENT_SOURCE_DIR}/b)' }) === 'p/a'
    && ddirs('set(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\nadd_subdirectory(s)\ninclude_directories(${D})', { 'p/s/CMakeLists.txt': 'set(D ${CMAKE_CURRENT_SOURCE_DIR}/b PARENT_SCOPE)' }) === 'p/s/b');
  check('a PARENT_SCOPE set inside an if(), or by a subdirectory added inside one, leaves the variable unknown', ['add_subdirectory(s)', 'if(X)\nadd_subdirectory(s)\nendif()'].every((a, k) => ddirs(`set(D \${CMAKE_CURRENT_SOURCE_DIR}/a)\n${a}\ninclude_directories(\${D})`,
    { 'p/s/CMakeLists.txt': k ? 'set(D ${CMAKE_CURRENT_SOURCE_DIR}/b PARENT_SCOPE)' : 'if(Y)\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/b PARENT_SCOPE)\nendif()' }) === ''));
  check('a subdirectory adding itself, or one the root reaches (follow says no), is not followed', RR('add_subdirectory(.)', { 'p/CMakeLists.txt': 'x()' }).covers === undefined && RR('add_subdirectory(s)', {}).notEvaluated.some((n) => /not followed/.test(n.reason)));
  check("a relative OUTPUT in a subdirectory is not placed in the project's own build dir", RR('add_subdirectory(s)', { 'p/s/CMakeLists.txt': 'add_custom_command(OUTPUT g.h COMMAND x)' }).outputs.length === 0);
  check("a function body reads the caller's value at the call, and what the body sets is unknown in it", dirs('function(f)\n  include_directories(${D})\nendfunction()\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\nf()\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/b)\nf()') === 'p/a,p/b'
    && dirs('function(f)\n  set(D x)\n  include_directories(${D})\nendfunction()\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\nf()') === '');
  check('a function that calls itself ends', dirs('function(f)\n  f()\n  include_directories(a)\nendfunction()\nf()') === 'p/a');
  check('file(WRITE) outside the build tree, or to a path that does not expand, is no output', R('file(WRITE ${CMAKE_CURRENT_SOURCE_DIR}/g.h x)\nfile(WRITE ${NOPE}/g.h x)').outputs.length === 0);
  check('an ALIAS or IMPORTED target lists no sources', R('add_library(a::b ALIAS b)\nadd_library(c SHARED IMPORTED)').sources === undefined);
  // Against the real cmake (critic, 2026-12-23): never a dir cmake does not use, and exactly what the table says
  const df = await differential();
  for (const x of [...df.bad, ...df.off]) console.log(`   ${x}`);
  check(`differential: ${df.ran} projects, no dir reported that the real cmake does not use`, df.ran > 40 && df.bad.length === 0);
  check('differential: each case reports exactly what its table row says', df.off.length === 0);
  const srcs = (txt: string, files: Record<string, string> = {}, min = '3.20') => (readUnreachedCMake('p/CMakeLists.txt', `cmake_minimum_required(VERSION ${min})\nproject(p)\n${txt}`, { follow: (f) => files[f] ?? null, linked: () => false })!.sources || []).join();
  check('source keywords are not sources; a FILE_SET is not read', srcs('add_library(l STATIC EXCLUDE_FROM_ALL a.cpp)\ntarget_sources(l PRIVATE b.cpp)') === 'p/a.cpp,p/b.cpp' && srcs('target_sources(l PUBLIC FILE_SET HEADERS BASE_DIRS inc FILES inc/x.h)') === ''
    && R('target_sources(l PUBLIC FILE_SET HEADERS FILES x.h)').notEvaluated.some((n) => /has a FILE_SET/.test(n.reason)));
  check("a relative target_sources() in a subdirectory is not placed below 3.13", srcs('add_subdirectory(s)', { 'p/s/CMakeLists.txt': 'target_sources(l PRIVATE b.cpp)' }) === 'p/s/b.cpp' && srcs('add_subdirectory(s)', { 'p/s/CMakeLists.txt': 'target_sources(l PRIVATE b.cpp)' }, '3.10') === '');
  check('target_sources() policy is the file\'s own (critic F5)', srcs('add_subdirectory(s)', { 'p/s/CMakeLists.txt': 'cmake_minimum_required(VERSION 3.10)\ntarget_sources(l PRIVATE b.cpp)' }) === '' && srcs('target_sources(u PRIVATE b.cpp)', {}, '3.10') === '' && srcs('add_library(u a.cpp)\ntarget_sources(u PRIVATE b.cpp)', {}, '3.10') === 'p/a.cpp,p/b.cpp');
  check('a file(WRITE) in a subdirectory added inside an if() is said to be conditional (critic F6)', RR('if(X)\nadd_subdirectory(s)\nendif()', { 'p/s/CMakeLists.txt': 'file(WRITE ${CMAKE_BINARY_DIR}/g.h x)' }).notEvaluated.some((n) => /^file\(WRITE\) inside if\(\) at line 2 of p\/CMakeLists\.txt: conditional/.test(n.reason)));
  check('a dir read at a call in a subdirectory added inside an if() is said to be conditional', RR('if(X)\nadd_subdirectory(s)\nendif()', { 'p/s/CMakeLists.txt': 'function(f)\ninclude_directories(a)\nendfunction()\nf()' }).notEvaluated.some((n) => /in f\(\), called at .* inside if\(\) at line 2 of p\/CMakeLists\.txt: conditional/.test(n.reason)));
  check('a source that does not expand is listed', R('add_executable(e ${NOPE}/a.cpp)').notEvaluated.some((n) => /the source \$\{NOPE\} cannot be expanded/.test(n.reason)));
  check('conditional is said of a file(WRITE), of a dir in a called body, and of a dir in a subdirectory added inside an if()', R('if(X)\nfile(WRITE ${CMAKE_BINARY_DIR}/g.h x)\nendif()').notEvaluated.some((n) => /^file\(WRITE\) inside if\(\) at line 2: conditional/.test(n.reason))
    && R('function(f)\nif(X)\ninclude_directories(a)\nendif()\nendfunction()\nf()').notEvaluated.some((n) => /in f\(\), called at .* inside if\(\) at line 3: conditional/.test(n.reason))
    && RR('if(X)\nadd_subdirectory(s)\nendif()', { 'p/s/CMakeLists.txt': 'include_directories(a)' }).notEvaluated.some((n) => n.what === 'p/s/CMakeLists.txt:1' && /inside if\(\) at line 2 of p\/CMakeLists\.txt: conditional/.test(n.reason)));
  // Second critic round (2026-12-09)
  check('H2a: a function defined inside an if() taints at its call', dirs('if(X)\n  function(f)\n    set(D x PARENT_SCOPE)\n  endfunction()\nendif()\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\ninclude_directories(${D})\nf()\ninclude_directories(${D}/b)') === 'p/a');
  check('H2b: cmake_language() is listed and taken to write every defined variable', dirs('set(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\ncmake_language(CALL g)\ninclude_directories(${D})') === ''
    && R('cmake_language(EVAL CODE "set(D x)")').notEvaluated.some((n) => /^cmake_language\(\): .*not followed/.test(n.reason)));
  check('H2c: a name that expands to a defined variable is written (list(APPEND ${N} ...) and a macro call m(${N}))',
    dirs('set(N D)\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\nlist(APPEND ${N} b)\ninclude_directories(${D})') === ''
    && dirs('macro(m v)\n  set(${v} x)\nendmacro()\nset(N D)\nset(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\nm(${N})\ninclude_directories(${D})') === '');
  check('H2c: a macro call or list() whose name does not expand is listed as a write it cannot name',
    R('macro(m v)\n  set(${v} x)\nendmacro()\nm(${UNSET})\nlist(APPEND ${ALSO_UNSET} b)').notEvaluated.filter((n) => /does not expand: a write this read cannot name/.test(n.reason)).map((n) => n.what.split(':')[1]).join() === '3,5,6'
    && !R('include_directories(${UNSET}/x)').notEvaluated.some((n) => /write this read cannot name/.test(n.reason)));
  check('H1: execute_process, configure_file and writing file() forms are listed; file(READ) is not',
    R('execute_process(COMMAND x)\nconfigure_file(a b)\nfile(COPY a DESTINATION b)\nfile(WRITE f x)\nfile(GENERATE OUTPUT f CONTENT x)\nfile(DOWNLOAD u f)\nfile(READ f v)').notEvaluated
      .filter((n) => /makes files in the build tree at configure time, not read/.test(n.reason)).map((n) => n.what.split(':')[1]).join() === '2,3,4,5,6,7');
  check('LOW a: an unquoted backslash-newline still counts the line', cmakeCommands('f(a\\\nb)\ng()').map((c) => c.line).join() === '1,3');
  check('LOW b: a variable expanding to a keyword is not a path', dirs('set(K BEFORE)\ninclude_directories(${K} inc)') === 'p/inc' && R('set(K SYSTEM)\ninclude_directories(${K})').notEvaluated.some((n) => /expands to the keyword SYSTEM, not a path/.test(n.reason)));
  check('absolute POSIX and Windows literals are external, last component only', dirs('include_directories(/opt/sdk/include C:\\\\sdk\\\\inc)') === '${external}/include,${external}/inc');
  check('an absolute OUTPUT is external', JSON.stringify(R('add_custom_command(OUTPUT /x/gen.h COMMAND y)').outputs.map((o) => o.path)) === '["${external}/gen.h"]');
  check("a value leaving the project's build tree is not placed", dirs('include_directories(${CMAKE_BINARY_DIR}/../x)') === '');
  check('a loop variable and anything set in a loop are unknown', dirs('foreach(d a b)\n  include_directories(${d})\nendforeach()') === '');
  check('the TARGET form of add_custom_command has no OUTPUT to read', R('add_custom_command(TARGET t POST_BUILD COMMAND x OUTPUT y)').outputs.length === 0);
  check('a return() inside an if() does not stop the read', dirs('if(X)\n  return()\nendif()\ninclude_directories(a)') === 'p/a');
}

console.log(failed ? `${failed} failed` : 'all build-layer cases behave');
process.exit(failed ? 1 : 0);
