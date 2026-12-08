# q046-unreached-cmake — read CMake projects the root configure does not reach, as text

- **Queue item:** Q-046 criterion 1 (criteria approved by Julian 2026-12-08; lead brief of the same date)
- **Why:** HORDE's `tools/engine-preview/CMakeLists.txt` is a standalone project the root configure never processes, so
  its includes (`flush_to_zero.h` via `${HORDE_REPO_ROOT}/h2`, the generated `preview_page.h` and `bank_embedded.inc`)
  landed as `unknown` and failed a gate. Julian (poll 2026-11-29): read such projects' CMakeLists without running them,
  and mark what is learned that way `syntactic`.
- **What changed:**
  - `crawler/build.ts`: reads the File API `cmakeFiles` reply (already queried) for the CMake files each configure
    processed; a tracked `CMakeLists.txt` with a `project()` that no configuration processed is read as text by
    `readUnreachedCMake` (a small CMake command tokenizer, `cmakeCommands`). It takes `include_directories`,
    `target_include_directories` and the `OUTPUT` of `add_custom_command`, expanding only literal top-level `set()`
    (CACHE defaults included) top-down, `CMAKE_CURRENT_SOURCE_DIR`, and `CMAKE_BINARY_DIR` as `${build}/<project dir>`.
    Unexpandable paths go to the project's `notEvaluated`. Facts gain `unreached` only when there is one.
  - `crawler/syntax.ts`: a file in such a project's tree that no real compile or target fallback reaches resolves in a
    text-read context (union of the project's dirs; its `${build}` dirs hold only its own outputs). A hit is
    `syntactic` with a note naming the CMakeLists; a generated hit is a `generated` miss. Real contexts always win.
  - `crawler/graph.ts`: each text-read OUTPUT is a `generated` missing node whose note names the CMakeLists and line; the
    project and its unexpandable paths are listed in `crawler.notEvaluated`; the note of an include resolved to a repo
    file is listed in `notEvaluated` per site (a site has no note field).
  - New fixture `fixtures/cmake-unreached/` with facts, syntax and graph goldens, byte-compared in the existing
    `crawler/{build,syntax,graph}.test.ts` (already in `./verify fast`; `./verify` not edited). Plants: a changed
    `set()`, a `set()` moved into control flow, a dropped include dir — each fails the golden and its targeted check,
    with an unmutated copy as the control.
- **Choices at each open point:** control-flow-nested commands (if/foreach/while/block) are taken only if every path
  expands, else dropped whole and listed; at top level each path stands alone; function/macro bodies are not read and
  are listed. Any variable written inside a top-level block is unknown from the block's start on (a loop's second pass
  cannot see a stale value); a bare argument naming a defined variable in any non-condition command (list, string,
  option, a macro call) taints it. Union of the project's dirs, not per target (per-target needs source lists, loops
  and variables evaluated). Reached = processed by ANY configuration's configure.
- **Evidence consulted:** `crawler/build.ts`, `syntax.ts`, `graph.ts` and their tests; `schema/graph.schema.json`
  (site evidence: `additionalProperties: false`, no `note`; edge `count` = "Number of distinct sites");
  `fixtures/cmake-basic*`; HORDE's `tools/engine-preview/CMakeLists.txt`, read only: the reader yields `h2`,
  `${build}/tools/engine-preview/generated` and both generated outputs, with one unexpandable `${AU_BENCH_WRAPPER}`.
- **Alternatives rejected:** a `note` on the site (schema change, human gate); a second `config` evidence item on the
  include edge (schema-valid but breaks `count` = distinct sites); naming the CMakeLists in `via` (defined as compiled
  sources); configuring the unreached project (it FATAL_ERRORs, and HORDE's contract is configure the root only);
  tainting every variable after any unknown command call (would drop HORDE's `BANK_INC`, set after the rack macros).
- **Verify:** `./verify fast` exit 0 on the working tree over 1effabc (tree 87f8b374); `cmake-basic.*` goldens and the
  `cmake-basic-crawl` testbench snapshot byte-identical.
- **Open questions:** (1) the per-site note lives in `crawler.notEvaluated` — the lead/Julian should ratify that home or
  choose a schema change; (2) only `CMAKE_CURRENT_SOURCE_DIR`/`CMAKE_BINARY_DIR` are known, per the brief —
  `CMAKE_SOURCE_DIR`, `CMAKE_CURRENT_BINARY_DIR`, `CMAKE_CURRENT_LIST_DIR`, `PROJECT_SOURCE_DIR` equal them at a
  project's top level but are reported unexpandable; (3) known limit: a command defined in another file that sets a
  variable without naming it in its arguments is invisible to the text read; (4) HORDE not recrawled (out of scope).
