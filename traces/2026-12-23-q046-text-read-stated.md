# Q-046: the text read takes what the CMake text states outright

- **Date:** 2026-12-23. **Item:** ROADMAP Q-046, criterion 1 as widened by Julian the same day ("extend the text read").
- **What changed:** `crawler/build.ts` (`readUnreachedCMake`, `unreachedProjects`), `crawler/syntax.ts` (which text-read
  contexts a file gets), `crawler/graph.ts` (notes), the `fixtures/cmake-unreached` fixture and its three goldens,
  `design/prototype/snapshots/horde-crawl` regenerated at d412a28.
- **Why:** four includes at HORDE's main were unknown although HORDE's CMake text says where they are.

| Include | HORDE's text (96be35ad) | Now read by |
|---|---|---|
| `flush_to_zero.h`, `module.h` | tools/rack/CMakeLists.txt:29, 79, 88; added at tools/rack/tests/CMakeLists.txt:20 | `get_filename_component`, followed subdirectory, a function's dirs at its call |
| `bridge_ext.h` | tools/engine-preview/CMakeLists.txt:532, 552 (inside `if()`) | conditional paths; sources listed outside the folder |
| `test_bank_fx.inc` | tools/engine-preview/CMakeLists.txt:175 | `file(WRITE)` as an output |

## Decisions in the code

- A real compile's answer is never overridden. `tools/vst3_save_bench.cpp` is compiled by the root build, which truly does
  not find `bridge_ext.h`, and by engine-preview, which does. The text read answers only when every real compile leaves the
  include `unknown` and the project's text lists that file as a source.
- A file two projects cover (tools/rack) is resolved in both. A hit beats the other's miss; two different hits are two edges.
- `from` names the project's CMakeLists, not the subdirectory's. `notEvaluated` says which files were read with it.
- Include dirs stay one union per project, as before. Following subdirectories makes that union wider; two dirs that
  disagree on a spelling still resolve it to none.
- Still not read: outputs and sources inside a function body, and a relative OUTPUT in a subdirectory (listed or unplaced).

## Critic (Opus, 2026-12-23): REWORK twice, findings fixed

It ran about 90 small projects through the real cmake and found dirs we reported that no cmake branch uses: the parent of
the repo root, most ways a subdirectory changes its parent's variables, a CACHE default over an earlier value, a function
defined twice, a variable written through an argument, code after a `return()`. Where cmake's own rule is
simple it is followed (nothing after `return()` is read); otherwise the path is dropped and listed. `unknown` spreads only as far as cmake's own rules let a write reach: a cache write leaves an ordinary variable
alone, a function's `PARENT_SCOPE` stops at its caller.

Its method is now a test: `crawler/cmake-differential.ts` runs 60 projects through both. The first commit of
this branch reported a wrong dir in 32 of the first 44; the second pass added 16 more, from new faults it found: names cached
by a function, loop or `option()`, `set_property(CACHE)`, text joined to a root's name, names a body or loop computes. It bounds the include dirs of those cases only; it proves nothing about CMake the
cases do not use.

## Evidence

- Each new ability has a fixture case and a decoy header placed where a guess would find it; `crawler/build.test.ts`,
  `syntax.test.ts` and `graph.test.ts` pass.
- Trial, `tools/horde-gate.mjs` at 96be35ad with brief loupe-006's config: 0 unknown, 23 lost probe edges (was 30 at
  2738a3d2). It fails on probe parity, as expected (criterion 4). A trial never counts as a pass on HORDE's own config.
- d412a28: all seven gates true. No node or edge changed against the committed snapshot; three `notEvaluated` lines new,
  two gone.
