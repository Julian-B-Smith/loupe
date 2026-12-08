// Tests for the build layer (ROADMAP Q-012). Gated in ./verify fast.
// Run: node crawler/build.test.ts            (compare with the golden)
//      node crawler/build.test.ts --update   (rewrite the golden; a reviewed change only)
// Every case named "(critic)" holds a finding of the 2026-10-16 review, so the fix cannot silently regress.
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync, existsSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { canonicalDoc } from '../tools/canon.mjs';
import { buildLayer, readLoupeConfig, checkArgs, listFetched, cmakeCommands, readUnreachedCMake } from './build.ts';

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

// ---- CMake projects the root configure does not reach, read as text (Q-046 criterion 1)
{
  const UF = 'fixtures/cmake-unreached', UG = 'fixtures/cmake-unreached.facts.golden.json';
  const u1 = canonicalDoc(buildLayer(UF).facts), u2 = canonicalDoc(buildLayer(UF).facts);
  check('unreached: two runs give byte-identical facts', u1 === u2);
  if (process.argv.includes('--update')) { writeFileSync(UG, u1); console.log(`wrote ${UG}`); }
  check('unreached: facts equal the committed golden', u1 === readFileSync(UG, 'utf8'));
  check('unreached: no absolute path anywhere in the facts', !/(^|[\s"=:;,'(<])\/(?!\/)(Users|home|private|var|opt|tmp|Library|usr|Volumes|mnt|root|nix|srv)\b/m.test(u1));
  check('cmake-basic has no unreached project, and its facts carry no unreached field', !('unreached' in f));
  const U = JSON.parse(u1).unreached || [], P = U[0] || { includeDirs: [], outputs: [], notEvaluated: [] };
  check('only the unreached project() is read: not the reached lib/ with its own project(), not a fragment without one', U.length === 1 && P.file === 'tools/preview/CMakeLists.txt'
    && !JSON.stringify(U).includes('should_not_appear') && !u1.includes('never_read'));
  check('a literal set() chain expands: CMAKE_CURRENT_SOURCE_DIR/../.. then a CACHE default', P.includeDirs.some((d: any) => d.path === 'shared'));
  check("CMAKE_BINARY_DIR is the project's own build tree, ${build}/<project dir>", P.includeDirs[0]?.path === '${build}/tools/preview/generated' && !u1.includes('"${build}/generated'));
  check('outputs: through a variable, in both branches of an if() (once), and a relative OUTPUT in the project binary dir',
    JSON.stringify(P.outputs.map((o: any) => o.path)) === '["${build}/tools/preview/generated/bank.inc","${build}/tools/preview/generated/page.h","${build}/tools/preview/stamp.h"]');
  check('a path above the repo root is external', P.includeDirs.some((d: any) => d.path === '${external}/outside'));
  const ne = (re: RegExp) => P.notEvaluated.some((n: any) => re.test(n.reason));
  check('$ENV{} is not expanded: listed, the path dropped', ne(/\$ENV\{SDK_ROOT\} cannot be expanded.*path dropped/) && !P.includeDirs.some((d: any) => /include$/.test(d.path)));
  check('a variable set only in control flow is not expanded', ne(/\$\{WRAPPER\} cannot be expanded \(set or changed inside if\(\) at line 23\)/));
  check('a nested command with one unexpandable path is dropped whole (mac/ is not an include dir)', ne(/inside if\(\) at line 33: \$\{NEVER_SET\}.*whole command dropped/) && !P.includeDirs.some((d: any) => d.path === 'mac'));
  check('a function body is not read, and says so', ne(/inside function\(\) at line 37: runs only when called/) && !u1.includes('never"'));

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

  // The reader on single texts
  const R = (txt: string) => readUnreachedCMake('p/CMakeLists.txt', 'project(p)\n' + txt)!;
  const dirs = (txt: string) => R(txt).includeDirs.map((d) => d.path).join();
  check('cmakeCommands: comments, bracket comments, quoted and bracket arguments, nested parentheses', JSON.stringify(cmakeCommands('# c\n#[[ a(b) ]]\nfoo("x y" [=[z]=] (a) b) # t\nBar()\n').map((c) => [c.name, c.line, c.args.map((a) => a.v)]))
    === JSON.stringify([['foo', 3, ['x y', 'z', '(', 'a', ')', 'b']], ['bar', 4, []]]));
  check('a file without project() is not a project', readUnreachedCMake('p/CMakeLists.txt', 'include_directories(x)\n') === null);
  check('a relative include dir is taken from the source dir', dirs('include_directories(inc)') === 'p/inc');
  check('a variable changed by another command is unknown from there on (list APPEND)', dirs('set(D ${CMAKE_CURRENT_SOURCE_DIR}/a)\ninclude_directories(${D})\nlist(APPEND D b)\ninclude_directories(${D}/c)') === 'p/a');
  check('set(... PARENT_SCOPE) and a generator expression are not expanded', dirs('set(D x PARENT_SCOPE)\ninclude_directories(${D} $<BUILD_INTERFACE:y>)') === '' && R('include_directories($<BUILD_INTERFACE:y>)').notEvaluated.some((n) => /generator expression/.test(n.reason)));
  check("a value leaving the project's build tree is not placed", dirs('include_directories(${CMAKE_BINARY_DIR}/../x)') === '');
  check('a loop variable and anything set in a loop are unknown', dirs('foreach(d a b)\n  include_directories(${d})\nendforeach()') === '');
  check('the TARGET form of add_custom_command has no OUTPUT to read', R('add_custom_command(TARGET t POST_BUILD COMMAND x OUTPUT y)').outputs.length === 0);
}

console.log(failed ? `${failed} failed` : 'all build-layer cases behave');
process.exit(failed ? 1 : 0);
