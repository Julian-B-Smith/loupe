// Cases for the CMake text read (build.ts readUnreachedCMake, Q-046), each also configured by the real cmake: the read
// may report LESS than cmake uses (it drops what it is unsure of), never a dir cmake does not. Most come from the critic
// review of 2026-12-23, which found wrong paths by exactly this comparison. Used by build.test.ts.
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { tmpdir } from 'node:os';
import { readUnreachedCMake } from './build.ts';

const C = '${CMAKE_CURRENT_SOURCE_DIR}', A = `set(D ${C}/a)\n`, SUB = 'add_subdirectory(s)\n', USE = 'target_include_directories(t INTERFACE ${D})\n';
const CACHE_A = `set(D ${C}/a CACHE PATH "")\n`;
// name, the project's text, what the read reports, the subdirectories' texts (by dir under p/), the minimum version.
export const CASES: [string, string, string, Record<string, string>?, string?][] = [
  ['control: a literal set()', A + USE, 'p/a'],
  ['control: PARENT_SCOPE from a subdirectory', A + SUB + USE, 'p/s/b', { s: `set(D ${C}/b PARENT_SCOPE)` }],
  ['control: the foreach hand-up', A + SUB + USE, 'p/s/b', { s: `set(D ${C}/b)\nforeach(v D)\nset(\${v} "\${\${v}}" PARENT_SCOPE)\nendforeach()` }],
  ["control: a subdirectory's own set() stays there", A + SUB + USE, 'p/a', { s: `set(D ${C}/b)` }],
  ["control: a subdirectory's function handing up to its own caller does not reach the parent", A + SUB + USE, 'p/a', { s: `function(f)\nset(D ${C}/b PARENT_SCOPE)\nendfunction()\nf()` }],
  ['control: a cache write under an ordinary variable changes nothing', A + SUB + USE, 'p/a', { s: `set(D ${C}/b CACHE PATH "" FORCE)` }],
  // H1: the parent of a root
  ['DIRECTORY of the repo root', `get_filename_component(R ${C}/.. REALPATH)\nget_filename_component(D \${R} DIRECTORY)\n${USE}`, ''],
  ['DIRECTORY of a dir above the repo', `get_filename_component(R ${C}/../.. ABSOLUTE)\nget_filename_component(D \${R} DIRECTORY)\n${USE}`, ''],
  ['DIRECTORY of the build root', 'get_filename_component(P ${CMAKE_BINARY_DIR} DIRECTORY)\nset(D ${P}/x)\n' + USE, ''],
  ['DIRECTORY below the root', `get_filename_component(D ${C}/a/f.h DIRECTORY)\n${USE}`, 'p/a'],
  // H2: what a subdirectory changes in its parent
  ['unset(PARENT_SCOPE)', A + SUB + USE, '', { s: 'unset(D PARENT_SCOPE)' }],
  ['unset(PARENT_SCOPE) after a set', A + SUB + USE, '', { s: `set(D ${C}/b PARENT_SCOPE)\nunset(D PARENT_SCOPE)` }],
  ['PARENT_SCOPE inside an if()', A + SUB + USE, '', { s: `if(1)\nset(D ${C}/b PARENT_SCOPE)\nendif()` }],
  ['a macro that hands up', A + SUB + USE, '', { s: `macro(m)\nset(D ${C}/b PARENT_SCOPE)\nendmacro()\nm()` }],
  ['a macro that hands up, through a macro, in an if()', A + SUB + USE, '', { s: `macro(m)\nset(D ${C}/b PARENT_SCOPE)\nendmacro()\nmacro(o)\nm()\nendmacro()\nif(1)\no()\nendif()` }],
  ['return(PROPAGATE)', A + SUB + USE, '', { s: `set(D ${C}/b)\nreturn(PROPAGATE D)` }, '3.25'],
  ['return(PROPAGATE) inside an if()', A + SUB + USE, '', { s: `set(D ${C}/b)\nif(1)\nreturn(PROPAGATE D)\nendif()` }, '3.25'],
  ['CACHE FORCE in a subdirectory', CACHE_A + SUB + USE, '', { s: `set(D ${C}/b CACHE PATH "" FORCE)` }],
  ['CACHE INTERNAL in a grandchild', CACHE_A + SUB + USE, '', { s: 'add_subdirectory(g)', 's/g': `set(D ${C}/b CACHE INTERNAL "")` }],
  ["CACHE INTERNAL in a grandchild's function", CACHE_A + SUB + USE, '', { s: 'add_subdirectory(g)', 's/g': `function(f)\nset(D ${C}/b CACHE INTERNAL "")\nendfunction()\nf()` }],
  ['unset(CACHE)', CACHE_A + SUB + 'target_include_directories(t INTERFACE ${D}/x)\n', '', { s: 'unset(D CACHE)' }],
  ['a cache write by a computed name', CACHE_A + SUB + USE, '', { s: `function(f n)\nset(\${n} ${C}/b CACHE PATH "" FORCE)\nendfunction()\nf(D)` }],
  ['cmake_language(EVAL)', A + SUB + USE, '', { s: `cmake_language(EVAL CODE "set(D ${C}/b PARENT_SCOPE)")` }],
  ['foreach(IN ITEMS) hand-up', A + SUB + USE, '', { s: `set(D ${C}/b)\nforeach(v IN ITEMS D)\nset(\${v} "\${\${v}}" PARENT_SCOPE)\nendforeach()` }],
  ['foreach hand-up with a suffix', A + SUB + USE, '', { s: `set(D ${C}/b)\nforeach(v D)\nset(\${v} "\${\${v}}/z" PARENT_SCOPE)\nendforeach()` }],
  // H3: a CACHE default beside an earlier value
  ['a subdirectory CACHE default under a parent value', A + SUB, '', { s: `set(D ${C}/dflt CACHE PATH "")\n${USE}` }, '3.21'],
  ['a second CACHE default', CACHE_A + SUB, '', { s: `set(D ${C}/dflt CACHE PATH "")\n${USE}` }],
  ['two subdirectories caching one name', 'add_subdirectory(s)\nadd_subdirectory(s2)\n', 'p/s/x', { s: `set(D ${C}/x CACHE PATH "")\n${USE}`, s2: `set(D ${C}/x CACHE PATH "")\n${USE}` }],
  // H4, H5, M2: what a call runs
  ['a function redefined after its call', `function(f)\ntarget_include_directories(t INTERFACE ${C}/a)\nendfunction()\nf()\nfunction(f)\ntarget_include_directories(t INTERFACE ${C}/b)\nendfunction()\n`, ''],
  ['a function redefined by a subdirectory', `function(f)\ntarget_include_directories(t INTERFACE ${C}/a)\nendfunction()\n${SUB}f()\n`, '', { s: `function(f)\ntarget_include_directories(t INTERFACE ${C}/b)\nendfunction()` }],
  ['a function that calls a function', `function(g)\ntarget_include_directories(t INTERFACE ${C}/a)\nendfunction()\nfunction(f)\ng()\nendfunction()\nf()\n`, 'p/a'],
  ['a definition nested in a called body has not run', `function(f)\nfunction(g)\ntarget_include_directories(t INTERFACE ${C}/a)\nendfunction()\nendfunction()\nf()\n`, ''],
  ['a macro writing through its argument', `${A}macro(m v)\nset(\${v} ${C}/b)\n${USE}endmacro()\nm(D)\n`, ''],
  ['a function writing through its argument', `${A}function(m v)\nset(\${v} ${C}/b)\n${USE}endfunction()\nm(D)\n`, ''],
  ['cmake_parse_arguments', `set(ARG_DIR ${C}/old)\nfunction(f)\ncmake_parse_arguments(ARG "" "DIR" "" \${ARGN})\ntarget_include_directories(t INTERFACE \${ARG_DIR})\nendfunction()\nf(DIR ${C}/new)\n`, ''],
  ['cmake_parse_arguments(PARSE_ARGV)', `set(ARG_DIR ${C}/old)\nfunction(f)\ncmake_parse_arguments(PARSE_ARGV 0 ARG "" "DIR" "")\ntarget_include_directories(t INTERFACE \${ARG_DIR})\nendfunction()\nf(DIR ${C}/new)\n`, ''],
  ['ARGN hides a variable of that name', `set(ARGN ${C}/old)\nfunction(f)\ntarget_include_directories(t INTERFACE \${ARGN})\nendfunction()\nf(${C}/new)\n`, ''],
  ['code after a return() in a body', `function(f)\ntarget_include_directories(t INTERFACE ${C}/a)\nreturn()\ntarget_include_directories(t INTERFACE ${C}/dead)\nendfunction()\nf()\n`, 'p/a'],
  ['a macro whose return() ends the file', `macro(m)\nreturn()\nendmacro()\ntarget_include_directories(t INTERFACE ${C}/a)\nm()\ntarget_include_directories(t INTERFACE ${C}/dead)\n`, 'p/a'],
  ["a macro whose return() ends its caller's body", `macro(m)\nreturn()\nendmacro()\nfunction(f)\nm()\ntarget_include_directories(t INTERFACE ${C}/dead)\nendfunction()\nf()\n`, ''],
  // M4, M5: stale values
  ['foreach(ZIP_LISTS) writes every loop variable', `set(b ${C}/old)\nset(L 1 2)\nset(M ${C}/m1 ${C}/m2)\nforeach(a b IN ZIP_LISTS L M)\ntarget_include_directories(t INTERFACE \${b})\nendforeach()\n`, ''],
  ['a body writing through a name set after its definition', `function(f)\nset(\${N} ${C}/b PARENT_SCOPE)\nendfunction()\nset(N D)\n${A}f()\n${USE}`, ''],
  ["a subdirectory's function that changes its caller's variable", `${SUB}${A}f()\n${USE}`, '', { s: `function(f)\nset(D ${C}/b PARENT_SCOPE)\nendfunction()` }],
  ['a computed PARENT_SCOPE name', A + SUB + USE, '', { s: `set(N D)\nset(\${N} ${C}/b PARENT_SCOPE)` }],
  // Second pass (critic, 2026-12-23)
  ['a function cached the name before the subdirectory', `function(f n)\nset(\${n} ${C}/a CACHE INTERNAL "")\nendfunction()\nf(D)\n${SUB}`, '', { s: `set(D ${C}/dflt CACHE PATH "")\n${USE}` }],
  ['a loop cached the name before the subdirectory', `foreach(v D)\nset(\${v} ${C}/a CACHE PATH "")\nendforeach()\n${SUB}`, '', { s: `set(D ${C}/dflt CACHE PATH "")\n${USE}` }],
  ['option() cached the name before the subdirectory', `option(D "x" ON)\n${SUB}`, '', { s: `set(D ${C}/dflt CACHE PATH "")\n${USE}` }],
  ['set_property(CACHE) in a subdirectory', CACHE_A + SUB + USE, '', { s: `set_property(CACHE D PROPERTY VALUE ${C}/b)` }],
  ["cmake_language() in a grandchild's function", CACHE_A + SUB + USE, '', { s: 'add_subdirectory(g)', 's/g': `function(f)\ncmake_language(EVAL CODE "set(D ${C}/b CACHE INTERNAL \\"\\")")\nendfunction()\nf()` }],
  ['PARENT_SCOPE passed to a macro', A + SUB + USE, '', { s: `macro(m k)\nset(D ${C}/b \${k})\nendmacro()\nm(PARENT_SCOPE)` }],
  ['text joined to the build root', 'set(D ${CMAKE_BINARY_DIR}_gen)\n' + USE, ''],
  ['text joined to the repo root', `get_filename_component(R ${C}/.. ABSOLUTE)\nset(D \${R}-sib/inc)\n${USE}`, ''],
  ['DIRECTORY of text joined to the build root', 'get_filename_component(D ${CMAKE_BINARY_DIR}_gen/x DIRECTORY)\n' + USE, ''],
  ['a body computes a name its caller sets', `function(g)\nset(\${N} ${C}/b PARENT_SCOPE)\nendfunction()\nset(N E)\nset(E x)\n${A}function(o)\nset(N D)\ng()\n${USE}endfunction()\no()\n`, ''],
  ['the same, inside an if()', `function(g)\nset(\${N} ${C}/b PARENT_SCOPE)\nendfunction()\nset(N E)\nset(E x)\n${A}if(1)\nset(N D)\ng()\nendif()\n${USE}`, ''],
  ['a name built from a parameter, read in the body', `set(X_DIR ${C}/a)\nfunction(f v)\nset(\${v}_DIR ${C}/b)\ntarget_include_directories(t INTERFACE \${X_DIR})\nendfunction()\nf(X)\n`, ''],
  ['a name built from a parameter, handed up', `set(X_DIR ${C}/a)\nfunction(f v)\nset(\${v}_DIR ${C}/b PARENT_SCOPE)\nendfunction()\nf(X)\ntarget_include_directories(t INTERFACE \${X_DIR})\n`, ''],
  ['control: a function writing a local through its parameter leaves other variables alone', `${A}function(f v)\nset(\${v} x)\n${USE}endfunction()\nf(Q)\n`, 'p/a'],
  ['a loop writing through its variable', `${A}foreach(v D)\nset(\${v} ${C}/b)\nendforeach()\n${USE}`, ''],
  ["the project's own include_directories()", `function(include_directories)\nendfunction()\nset(D ${C}/a)\ninclude_directories(\${D})\n`, ''],
];

// Runs every case through both. `bad`: cases where the read reports a dir cmake does not use; `off`: where it does not
// report what the table says. cmake runs six at a time, each in its own scratch directory.
export async function differential(): Promise<{ ran: number; bad: string[]; off: string[] }> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'loupe-cmake-diff-'))), bad: string[] = [], off: string[] = [];
  const dump = join(root, 'dump.cmake');
  // Injected at project(), run at the end of the top directory, so the texts under test stay as written.
  writeFileSync(dump, 'function(loupe_dump)\nget_target_property(x t INTERFACE_INCLUDE_DIRECTORIES)\nfile(WRITE "${LOUPE_OUT}" "${x}")\nendfunction()\ncmake_language(DEFER DIRECTORY "${CMAKE_SOURCE_DIR}" CALL loupe_dump)\n');
  try {
    const one = async (k: number) => {
      const [name, text, want, subs = {}, min = '3.20'] = CASES[k], repo = join(root, String(k), 'repo'), out = join(root, String(k), 'out.txt'), files: Record<string, string> = {};
      const top = `cmake_minimum_required(VERSION ${min})\nproject(p NONE)\nadd_library(t INTERFACE)\n${text}`;
      files['p/CMakeLists.txt'] = top;
      for (const [d, t] of Object.entries(subs)) files[`p/${d}/CMakeLists.txt`] = t + '\n';
      for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(repo, f)), { recursive: true }); writeFileSync(join(repo, f), t); }
      const build = join(root, String(k), 'build');
      const err = await new Promise<string>((ok) => execFile('cmake', ['-S', join(repo, 'p'), '-B', build, `-DCMAKE_PROJECT_INCLUDE=${dump}`, `-DLOUPE_OUT=${out}`], (e, _o, se) => ok(e ? se || String(e) : '')));
      if (err) { bad.push(`${name}: cmake failed: ${err.slice(0, 200)}`); return; }
      const raw = readFileSync(out, 'utf8'), real = raw === 'x-NOTFOUND' ? [] : raw.split(';').map((p) => {
        const n = posix.normalize(p);
        return n.startsWith(repo + '/') ? n.slice(repo.length + 1) : n.startsWith(build + '/') ? '${build}/p/' + n.slice(build.length + 1) : '${external}/' + posix.basename(n);
      });
      const got = readUnreachedCMake('p/CMakeLists.txt', top, { follow: (f) => files[f] ?? null, linked: () => false })!.includeDirs.map((d) => d.path);
      const wrong = got.filter((d) => !real.includes(d));
      if (wrong.length) bad.push(`${name}: reports ${wrong.join()}, cmake uses ${real.join() || 'none'}`);
      if (got.join() !== want) off.push(`${name}: reports "${got.join()}", the table says "${want}"`);
    };
    let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => { while (next < CASES.length) await one(next++); }));
    return { ran: CASES.length, bad, off };
  } finally { rmSync(root, { recursive: true, force: true }); }
}
