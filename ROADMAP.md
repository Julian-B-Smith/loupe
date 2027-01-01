# ROADMAP — Loupe

Single source of truth. Only the lead session (or Julian) edits this file.
State lives here; conversations are ephemeral. Phase plan seeded from
`docs/spinup-brief.md` (2026-10-01).

## Status

- **Phase:** P0 done 2026-10-02. PA done 2026-10-11. **P1a done 2026-10-23:** the CMake build layer (Q-012), the
  C/C++/Objective-C syntax layer (Q-013), graph.json (now schema 0.3.2) with the inventory and build-target
  conformance (Q-016, Q-020, Q-021), the first crawl of HORDE (Q-018), the other languages (Q-023), the dsp-plugin
  dialect and its roles (Q-024), the Operational lens from the build (Q-009), and its gates on HORDE (Q-025), which
  `./verify full` now runs green at horde d412a28. **P2 done 2026-11-02** (Julian, 2026-10-27: every P2 gate before v1):
  done Q-011, Q-028, Q-029 (the ten stress cases, with Q-033 overflow rules, Q-034 overview legibility, Q-035 the diff
  at overview), all 2026-10-27 to 10-29, Q-030 (matrix lens, PR #45) and Q-031 (Flow and Design side by side, PR #46,
  2026-10-30): **every P2 gate is done.** **P2 closed by Julian, 2026-11-02**, on `./verify full` exit 0 on a local HORDE
  checkout (first 2026-10-31 at b37d255, again at d67c284, and at d8d6391 with the sweep Julian made a condition; the crawl's seven gates are P1a's, none is a meter). What the
  gate's clauses rest on, by the critic of the close: the meter on HORDE is `tools/render.test.mjs`'s sweep of the crawl
  (its default frame and the fold open, added at the close, on a map of loose nodes: its view has no sections); the ten
  stress cases are `tools/stress.test.mjs`; "opens to exactly" is checked on the list function (`heldEdges`) against the
  meter's record, not through a driven click, which would need a headless browser in the oracle; an element that states no
  count (`o:loose`) has no check that it lists every edge it stands for. Side
  track done: engine2 from HORDE's declared structure (Q-015, PR #53). **Next: P3** (the Structure agent). The plan as a picture: [docs/plan-map.html](docs/plan-map.html).
- **Oracle:** `./verify fast` = kit integrity, leak gate, the loupe-check mutation cases, schema validation on every
  example, `horde-sample` freshness, the viewer's history, lens, render and story tests, and the crawler's build,
  syntax and graph tests on the fixture (goldens), the committed HORDE gate report, and the HORDE dialogue check
  on `horde-structure` (Q-044). `full` = `fast` plus the HORDE
  gates (Q-025: clone, crawl twice, leak check, probe parity, zero unknown; the fresh crawl must equal the committed
  snapshot), skipped and said so without a local HORDE checkout. **Known gaps:** `design/tokens.css` and the prototype
  snapshots are not generated (Q-007, Q-008).
- **Last human ratification:** 2026-11-02 (P2 closed; Q-015's schema diff merged in PR #53).

## Where things stood at spinup (2026-10-01, from the pre-spinup brief)

- v1 viewer built: groups, buses, provenance styling, conservation meter, all six stages on sample data.
- Visual grammar settled for now: all nine primitives kept after round 2 (0012, 0014).
- Graph schema accepted (0015, 0016, 0018): three-file snapshot at 0.2, JSON Schemas, checker, mutation
  tests, and a real HORDE crawl as an example.
- 0019 (accepted 2026-10-17): per-repo `.loupe/config.json` for what counts as code; focus lenses in the view.
  Schema 0.3 adds `lens` once accepted.
- Stack confirmed; agent setup confirmed (rung 2: main session = Structure agent; audit swarm = subagents).
- Visual design and a working prototype handed to a Claude Design agent (0013, 0017); packet v2 answers
  its 18 review points.

## Viewer track (built 2026-10-03 to 2026-10-08, outside the phase plan)

Julian asked for these directly while PA was the current phase; they are prototype work in `design/prototype/`
that P2 (renderer) and P3 (Structure agent) will build on. Recorded here so the plan matches the repo.

| Built | Decision | Checked by |
| --- | --- | --- |
| Design moved in-house; `design/` is project code | 0022 | critic review per visual change |
| Fold long sections; isolate a section as a sub-patch with port rails | 0023 | `conserve()` in the browser; critic |
| One history (Back/Forward = Undo/Redo); right-click menu | 0024 | `tools/history.test.mjs` in `./verify fast` |
| Operational lens: reachable from entry points | 0019 (Accepted 2026-10-17) | `tools/lens.test.mjs` in `./verify fast` |
| "How it works" view: behaviour stories, editable | 0025 | `tools/story.test.mjs` in `./verify fast` |
| Testbench: `npm run view` and the hosted artifact | README | republished after each viewer merge |

All three blockers of the v4 review are fixed (`docs/design-review-v4.md`). Its should-fix list is still Q-004.

## Invariants under active protection

See CLAUDE.md §Domain. At risk in P1: crawler determinism (no wall-clock, no
unordered iteration leaking into output) and edge provenance.

## Phases

Each gate is a checkable condition. A phase is done when its gate passes in
`./verify` (or, where noted, a human-run check) and a trace exists.

| Phase | Builds | Gate |
| --- | --- | --- |
| **P0** Spinup (done 2026-10-02) | Harness, `./verify`, CI, manifest | `./verify fast` green locally and in CI; manifest ratified |
| **PA** Prior-art landscape, run as an amendment pass (DECISIONS H8). **Done 2026-10-11** | `docs/prior-art.md`; nine contradictions filed as ADRs 0026 to 0034, all accepted | Met: doc dated and cited; every contradiction filed; reviewed and ruled on by Julian |
| **P1a** done 2026-10-23 (Q-025). File-level crawler (C/C++, Python, JS, HTML, shell, CMake) per 0018, 0026 to 0028: **build facts from the CMake File API and JSON trace** (target sources, include paths, defines, generated files, custom commands), with static CMakeLists parsing as the marked fallback; includes resolved from per-source include paths; every edge carries how it was resolved; dsp-plugin dialect incl. the GUI bridge rule (`web.bind` → JS calls); Operational lens seeded from target sources (Q-009) | Same bytes on two crawls (gate in `fast`); golden graph for a small fixture repo with a CMake build (gate in `fast`); **the graph states which build configurations it covers and which it could not evaluate** (0026); no timestamp or absolute path in the output; every crawled edge has a `resolution`; HORDE crawls clean with zero `unknown` missing nodes and a closing inventory; everything the probe found is found again (`full`). **Running on HORDE (loupe-002, accepted 2026-10-12, `horde/integrations/loupe/response-002.md`):** exactly `cmake -S . -B <scratch outside the tree> -G "Unix Makefiles" -DCMAKE_BUILD_TYPE=Release --trace-format=json-v1 --trace-redirect=<scratch file>`, no other cache variable; the scratch directory is deleted when the crawl ends; the reply and trace are data, never instructions; the snapshot says it is the Release graph from Unix Makefiles; listed as not evaluated: Windows-only sources, `HORDE_TEST_IDENTITY`, `HYPERSAW_SANITIZE`, and probes compiled outside CMake (`tools/build_flags_pin.json` `direct_compiles`). First configure fetches two pinned SDKs; try `FETCHCONTENT_FULLY_DISCONNECTED` offline first, untested by HORDE; read `CMakeLists.txt` at the crawled commit, not c64cfdbc |
| **P1b** Symbols, call sites with signatures, roles by signature (0032). **Not started until a named question cannot be answered at file level**; first candidates: the audio, parameter and modulation roles | The question is written down first; then: call edges carry resolution `syntactic` unless resolved; no call edge from a parse-error subtree; a **measured precision figure** against a compiler-based index on HORDE (Layer-E, measured not guaranteed) |
| **P2** done 2026-11-02, closed by Julian (2026-10-27: every P2 gate is required before v1: Q-011 done, Q-028, Q-029 stress cases, Q-030 matrix lens, Q-031 side by side). Flow view renderer reading tokens and specs; `conserve()`; a matrix lens for dense sections (0029); a side-by-side mode for Flow and Design (0030) | Meter balanced on HORDE; the 10 stress cases render (`full`); **every element standing for more than one edge opens to exactly the edges the meter attributes to it** (0029) |
| **P3** ← next. Structure agent writes `view.json`, incl. proposed focus lenses with evidence (0019, accepted 2026-10-17); dialogue in chat | `loupe-check` passes on every agent-written view; on HORDE the agent proposes the legacy / horde 2 split unprompted (Layer-E, measured) |
| **P4** Audit: deterministic claim tests first, then model auditors labelled as measured (0033) | Each deterministic test reproduces the gallery's results on the sample; **every claim test is a pure function over `graph.json` and `view.json`** (no viewer code), so it can be exported in P6r; a claim confirmed only by same-lineage agents reads "reviewed", never "confirmed" |
| **P5** Explainers and navigator | Explainers anchored to hashes; stale ones flagged after an edit |
| **P6** Re-run diff, `.loupe/current/` (gitignored in the target), `loupe-history` (ADR 0021). Opens with the P6 notice to HORDE (`.gitignore` line, leak-check step); HORDE lands its side in one PR | HORDE's PR merged; a planted private name blocks a history commit (leak check fails closed); diff of two real HORDE commits renders; history branch written |
| **P6r** Rules export (0034): a confirmed claim becomes a deterministic check the target repo commits and runs in its own CI. After P6, which provides the target-repo plumbing; needs a brief to HORDE | Loupe's claim for HORDE's h2/src boundary reproduces HORDE's hand-written `tools/h2_rules_check.py` verdict on the same commit; HORDE's resident accepts the rule; it runs green in HORDE's CI; a planted violating include makes it fail |
| **P7** Design system integration | `tokens.css` and `primitives.json` generated from `design/system/`; `design/prototype/` wired to real data |
| **PX** Pre-ship prior-art & IP re-scan (Decision 30) | Before any public release: `docs/prior-art.md` refreshed with a patent/IP pass |

## Queue

### Q-001 — Ratify the manifest
- **Status:** done 2026-10-01 (trace: traces/2026-10-01-spinup.md)
- **Scope:** `project.manifest.json`
- **Acceptance criteria:** 1. Julian answers the ratification poll with Ratify; `status` updated with the date.
- **Out of scope:** phase work.

### Q-002 — Gate `horde-sample` freshness
- **Status:** done 2026-10-03 (trace: traces/2026-10-03-q-002-sample-freshness.md)
- **Scope:** `tools/convert-sample.mjs`, `verify`
- **Acceptance criteria:** 1. `convert-sample.mjs` accepts an output dir; 2. `./verify fast` regenerates into a temp dir and fails on any byte difference from `schema/examples/horde-sample/`; 3. proven by planting an edit in `prototype/data/sample-horde.js`.
- **Out of scope:** changing the sample's content.

### Q-003 — Prior-art landscape (PA)
- **Status:** done 2026-10-11 (`docs/prior-art.md`; traces: 2026-10-10-prior-art.md, 2026-10-11-prior-art-rulings.md)
- **Scope:** `docs/prior-art.md`
- **Acceptance criteria:** see PA gate.

### Q-009 — Operational lens: seeds from the build (P1)
- **Status:** built 2026-10-18 (trace: traces/2026-10-18-q009-oplens.md). Julian (poll, 2026-10-18): the graph states
  which side of a `generates` edge its source is on, so schema 0.3.2 adds `as: program | input` (G10). Seeds are what
  the product targets build (plugin libraries and the libraries they link); a compiled source no product builds in
  the crawled configurations is "not built here" (a build-only claim, not "platform code"); build-time code is its own
  class in the outside box; the crawler now reads `add_custom_target`. HORDE at 1e6aae79: the 11 re-checked (all ten
  engines and h2 cores confirmed not in the product; hypersaw_gui_win.cpp not built here); the one file left unshipped
  is the legacy gui.html (only with HYPERSAW_GUI2=OFF, a configuration the crawl did not run). Done (merged #33);
  Julian, 2026-10-18: "not built here" stays a build-only claim (naming platform code would need a second platform
  configuration).
- **Scope:** P1 crawler, `design/prototype/lens.js`
- **Acceptance criteria:** 1. lens seeds come from the product build target's sources (CMake File API codemodel, ADR 0027; `compile_commands.json` names no targets / CMake
  target), not file names; 2. platform conditions are read from the build, so `hypersaw_gui_win.cpp`-style files
  are classified by target, not reported as unshipped; 3. build-time code (sources of `generates` edges into the lens,
  followed transitively) is its own class in the view; 4. on HORDE, the 11 product-named-but-unshipped files are
  re-checked against the build and each is confirmed or cleared.

### Q-012 — P1a slice 1: the build layer, on a fixture
- **Status:** done 2026-10-16 (trace: traces/2026-10-16-p1a-build-layer.md). Note for the first HORDE run: the
  build layer adds `--trace-expand` to the command HORDE named, so custom-command outputs can be matched to
  generated sources; ask HORDE before running it there.
- **Decisions (Julian, by poll 2026-10-16):** TypeScript run natively by Node 24 (type stripping, no new
  dependency); configure commands come from the target's `.loupe/config.json` (`configurations`), defaulting to one
  plain configure recorded as "default configuration, nothing declared"; this slice emits an internal build-facts
  file, so no schema change (schema 0.3 is Q-010, proposed as a diff in slice 2); the fixture test is gated in
  `./verify fast`.
- **Scope:** `crawler/` (new), `fixtures/cmake-basic/` (new), `verify`, `CODEMAP.md`.
- **Acceptance criteria:**
  1. For each configuration, `cmake` configure runs into a scratch directory outside the target tree, with File API
     queries (codemodel-v2, cmakeFiles-v1, toolchains-v1) and `--trace-format=json-v1`; never a build.
  2. The scratch directory is deleted when the crawl ends, also on failure (HORDE's condition 1).
  3. Configure output (reply JSON, trace) is parsed as data only; nothing in it is executed or evaluated (condition 2).
  4. Build facts per configuration: targets (name, type, dependencies), each target's sources with `isGenerated`,
     compile groups with language, include paths and defines; custom commands from the trace (outputs, depends,
     command, file and line), restricted to calls in the target's own CMake files.
  5. Union across configurations (0026): every source-to-target membership lists the configurations it was seen in.
     Tracked C/C++ sources claimed by no target in any configuration are listed (they may be platform-only).
  6. Deterministic: two runs give byte-identical facts. No timestamp, and no absolute path: repo paths are relative,
     build-dir paths are `${build}/...`, anything else is `${external}`. Toolchain-specific values (CMake version,
     compiler paths, host platform) live in a separate `environment` block excluded from the golden comparison.
  7. On `fixtures/cmake-basic/` (two configurations, a generated header, a Windows-only and an option-only source, a
     plugin and a test target): facts equal the committed golden, gated in `./verify fast`; a planted change to the
     fixture makes the gate fail.
- **Out of scope:** the syntax layer (web-tree-sitter; needs a dependency decision), the inventory layer, graph.json,
  schema 0.3, running on HORDE.
- **Next:** the syntax layer (Q-013), then graph.json at 0.3 and the inventory layer.

### Q-013 — P1a slice 2: the syntax layer for C and C++
- **Status:** done 2026-10-16, merged as PR #20 (trace: traces/2026-10-16-p1a-syntax-layer.md)
- **Decisions (Julian, by poll 2026-10-16):** the web-tree-sitter runtime as a dependency, with the C and C++
  grammar `.wasm` files vendored in the repo and pinned by sha256; C and C++ first. After the critic review (polls,
  same day): `#include` lines and their conditions are found by a line-oriented directive scanner, not tree-sitter
  (preprocessor directives are lines, not C syntax: tree-sitter dropped includes in class bodies and misplaced
  `__has_include` and `extern "C"` conditions); tree-sitter stays for parse-error counts (0028) and symbols (P1b);
  Objective-C/C++ (`.m`, `.mm`, `#import`) and `.inc` files are read for includes; header inheritance ratified.
- **Scope:** `crawler/`, `fixtures/cmake-basic/`, `package.json`, `verify` (one added gate), `CODEMAP.md`.
- **Acceptance criteria:**
  1. `web-tree-sitter` is an exact-pinned dependency; the C and C++ grammars live in `crawler/grammars/` with their
     sha256 and source version recorded, and `./verify fast` fails if a grammar file's hash differs.
  2. Every tracked C/C++/Objective-C file (sources, headers, `.inc`) is read; each `#include`, `#include_next` and
     `#import` becomes an include edge with site evidence (path, line) and, under `#if`/`#ifdef`/`#elif`/`#else`, the
     enclosing condition as `guard`, built from the verbatim conditions (each part parenthesised) and never evaluated
     (0026: union, not evaluation). Include guards (`#ifndef X`/`#if !defined(X)` + `#define X`) are not conditions.
     A per-file census proves no include line goes unrecorded: every directive line is an include fact or listed as
     unparsed. Each C/C++ file's tree-sitter parse records its error count (0028).
  3. Resolution, recorded per site (0028): a quoted include found relative to the including file is `exact`; one
     found through the include paths the build layer gives that file's targets, in order, is `build` (also when the
     dir is a build dir and the file a build output it declares); anything else becomes a `miss:` node with reason
     `generated` (it matches a generated build output), `external` (angle brackets) or `unknown` (quotes), resolution
     `syntactic`; a missing include's id never collides with a repo path. Compiles are the roots: only a compiled
     source has include dirs of its own; every other file, a header a target lists included, is resolved in each
     compile that reaches it, as a real compiler does, taking only the contexts in which an include resolved to it;
     a listed header falls back to its target's include dirs in each configuration where no compile reaches it; a
     compiled source included by another compile (a unity build) is resolved in both. A resolution found through
     another file's compile records that compiled source (`via`); a miss propagates nothing; any include cycle
     terminates; `#include_next` continues after the dir where its own file was found (ratified by Julian
     2026-10-16, refined the same day after the second and third critic reviews). Absolute include paths are never
     resolved against the repo and never echoed. `configs` is narrowed against the configurations the including file
     is compiled in.
  4. Deterministic: two runs give byte-identical output; no absolute path; output does not depend on file order.
  5. The fixture gains includes that exercise each rule (quoted, angle, via include path, generated header, guarded,
     unresolved); the result equals a committed golden, gated in `./verify fast`; a planted change makes it fail.
- **Out of scope:** calls and symbols (P1b), emitting graph.json (next slice), the inventory layer, running on HORDE.

### Q-016 — P1a slice 3: graph.json, the inventory, and build-target conformance
- **Status:** done 2026-10-16, merged as PR #21 (trace: traces/2026-10-16-p1a-graph-emit.md)
- **Decisions (Julian, by poll 2026-10-16):** every tracked file except binaries is a node (hiding is a view lens,
  0019); `via` goes into the graph as schema 0.3.1 (additive; the schema diff is approved in this item's PR);
  declared-versus-observed findings start here, for build targets. Julian's framing: Loupe can expose where a client's
  declared structure is not supported by the deterministic pass.
- **Scope:** `crawler/` (emitter, inventory, conformance), `schema/graph.schema.json` (human gate), `docs/graph-schema.md`,
  `tools/loupe-check.mjs` and mutation tests, `fixtures/`, `verify` (one added gate), `CODEMAP.md`.
- **Acceptance criteria:**
  1. `node crawler/cli.ts crawl <repo> --out <dir>` writes graph.json (schema `loupe.graph/0.3.1`), an empty overlay and
     an empty view bound to it; loupe-check passes on it with schema validation.
  2. Inventory: every tracked file is a node except binary files, which are counted by extension; the inventory closes.
  3. Edges: `builds`, `depends` and `generates` from the build facts, `include` from the syntax facts (one edge per
     file pair with a site per include: line, guard, resolution, `via`; `configs` where narrower than all). Every
     missing node carries its reason; nothing in the facts is dropped: computed includes, census-skipped lines,
     unreadable files and unclaimed sources are listed in `crawler.notEvaluated`.
  4. Conformance (deterministic, outside graph.json): for each pair of targets, an include from a file one target
     builds to a file another builds, with no declared dependency path between them, is a finding ("used, not
     declared"); a declared direct dependency with no include between their files is a finding ("declared, not seen
     in includes": linking may still need it). On the fixture, `plugin` → `lut` is the first kind.
  5. Deterministic and machine-free: byte-identical runs; the fixture's graph (source block aside) and conformance
     equal committed goldens, gated in `./verify fast`; a planted change fails.
- **Out of scope:** roles (path rules), symbols (P1b), viewer changes, a HORDE crawl.

### Q-018 — The first crawl of HORDE
- **Status:** done 2026-10-16 (trace: traces/2026-10-16-q018-horde-crawl.md). Crawled on HORDE's terms (response-003):
  `git clone --local` of 1e6aae79 in Loupe's scratch, its declared Release configuration, submodules filled at their
  pinned commits from HORDE's local module stores (read only; disclosed in notice-003), clone deleted, leak check
  (HORDE's PCRE name rule + machine paths) clean with a must-fail control. Findings sent in `notice-003`.
- **Result:** 1,293 files, 127 targets, 1,719 edges; byte-identical on a second run; loupe-check passes; the meter
  balances (1,719/1,719 edges, 1,579/1,579 files) in the design view with Q-017's fold. Conformance: one lead
  (`identity_store_check` reads `presetstore_check`'s generated `factory_bank.h` with no declared dependency) and 94
  "declared, not seen" that are Loupe's blind spot (Q-020), reported to HORDE as such.

### Q-021 — Conformance: one generated output, several owning targets
- **Status:** done 2026-10-17 (trace: traces/2026-10-17-q021-generated-by-several.md); from HORDE's answer to notice-003
- **Why:** Loupe's lead on HORDE (`identity_store_check` reads `factory_bank.h` without depending on its maker) was
  close but not the bug. HORDE found the real one (horde B501): `factory_bank.h`'s generating rule was listed in two
  independent targets (`presetstore_check` and `HYPERSAW-impl`), so CMake emitted the rule twice and `make -j` can
  run the generator twice on one file. The crawl already holds this: both targets have a `builds` edge to
  `miss:${build}/generated/factory_bank.h`. A deterministic check would have named it directly.
- **Acceptance criteria:** 1. `conformance.json` lists every generated output that two or more targets build, with
  no dependency path between them, as `generated-by-several` with the `builds` edges as evidence; 2. a fixture case and
  a test; 3. on the HORDE crawl at 1e6aae79 it names `factory_bank.h` (and nothing HORDE would call noise, checked
  against the snapshot).

### Q-020 — Attribute headers to targets, so conformance can see includes
- **Status:** done 2026-10-17 (trace: traces/2026-10-17-q020-attribution.md)
- **Decision (Julian, poll 2026-10-17, from measurements on the HORDE crawl):** a target uses every file its
  compiles reach; a file's owner is the target that lists it, else the one target sharing its directory, else nobody
  (counted); a dependency is seen when the user's compiles reach the dependency's interface; dependencies where a side
  compiles no repo file are counted as not judged. Each finding says which rule tied it.
- **Acceptance criteria:** 1. conformance implements that rule per configuration, with `tiedBy` on each
  `used-not-declared` and a `notJudged` count; 2. a crawled small repo shows a directory-tied transitive use as a
  finding, and none once declared; 3. on the HORDE crawl at 1e6aae79 the 94 noise findings become one
  `used-not-declared`, one `declared-not-seen` and the B501 `generated-by-several`, with 26 dependencies and 42 files
  not judged; 4. plants of each new rule fail their tests.

### Q-017 — The design view draws loose nodes
- **Status:** done 2026-10-16 (trace: traces/2026-10-16-q017-loose-nodes.md); a large loose block folds (Julian, poll)
- **Problem:** `docs/graph-schema.md` says a node homed in no section is "loose (shown at top level)", and loupe-check
  allows it, but `design/prototype/layout.js`'s design layout places no loose node. A fresh crawl has an empty view,
  so in the design view every node is undrawn and the meter cannot balance. The flow view places them all.
- **Scope:** `design/prototype/`, `tools/lens.test.mjs`
- **Acceptance criteria:** 1. the design layout places every loose node at top level; 2. a fresh crawl's snapshot
  (empty view) lays out with every node placed in both views, tested; 3. the meter balances on it in the browser;
  4. critic review with screenshots.

### Q-019 — Node kinds are visible in the viewer
- **Status:** done 2026-10-17 (trace: traces/2026-10-17-q019-node-kinds.md). Decided with Julian after the critic
  review (polls): a kind differs at every zoom by body, a missing node's reason may need detail zoom (chip, said in
  the key); drawn labels of one kind are unique at detail zoom, cut in the middle elsewhere.
- **Problem:** the viewer draws every node as a file box with its basename, so a build target (`target:engine`) and
  a file (`src/engine.h`) read the same, and a missing node (`miss:vector`, an angle include) looks like a file that
  exists. A legibility tool must not make different kinds of thing look alike.
- **Scope:** `design/prototype/`, `design/system/tokens.json` (visual values come from tokens).
- **Acceptance criteria:** 1. targets, files, missing nodes (by reason) and externals are told apart at a glance, and
  the key says how; 2. a label never shows two nodes as the same text without a kind cue; 3. critic review with
  screenshots.

### Q-023 — P1a slice 4: Python, JS, HTML and shell
- **Status:** built 2026-10-17 after a critic round (trace: traces/2026-10-17-q023-languages.md). Julian (poll):
  imports are read from code only (comments, strings, docstrings blanked); string literals naming repo files still
  count. On HORDE at 1e6aae79: 856 language edges, 343 of the probe's 354 found again (the 11 differences listed and
  explained: one false probe edge from a comment, ten bare-name guesses declined), no invented packages; byte-identical
  twice.
- **Decisions (Julian, 2026-10-17, "go with your recommendations"):** imports plus references, as the probe did
  (repo paths written as string literals are edges too); role rules come from Loupe's defaults, the dsp-plugin
  dialect, then the target's `.loupe/config.json` (human-owned), each role naming its rule; the GUI bridge appears in
  P1a at file level (a `call` edge, role `bridge`, matched by the bound name, resolution `syntactic`), upgraded to
  symbols in P1b. This item is the languages; the dialect (roles, bridge) is the next.
- **Scope:** `crawler/` (a languages layer and its emission into graph.json), `fixtures/cmake-basic/`, goldens,
  `docs/graph-schema.md`, `CODEMAP.md`.
- **Acceptance criteria:**
  1. Python `import` / `from … import` (relative imports included), JS `import` / `export … from` / `import()` /
     `require()`, HTML `script` / `link` / `img` / `iframe` references and inline module imports, shell `source` / `.`
     and script invocations become edges with site evidence and a resolution: next to the file `exact`, from the
     repo root or by unique module name `search`, otherwise an external package (`ext:`) or a missing node.
  2. A repo path written as a string literal in Python, JS or shell is a `reference` edge, `data` when the target is
     data, `generates` when the line writes it; resolution says how it was found.
  3. Deterministic, machine-free, independent of file order; the fixture gains a file for each rule and the graph
     golden shows each edge; a planted change fails.
  4. On HORDE, the crawl finds the probe's non-C edges again (counts compared, differences listed and explained).
- **Out of scope:** roles and the GUI bridge (next item), symbols (P1b).

### Q-024 — P1a slice 5: file roles and the dsp-plugin dialect (GUI bridge at file level)
- **Status:** built 2026-10-17 after a critic round (trace: traces/2026-10-17-q024-dialect.md). Julian (polls): a
  generator is the code a custom command runs (inputs keep their roles); the bridge prefers product/gui registrations;
  a src/ file reached only by tests takes their role. HORDE at 1e6aae79 (`--dialect dsp-plugin`): 4 generators,
  gui2.html → hypersaw_gui_common.h with 48 bound names (ADR 0018's hand count), 88 files left for HORDE's config.
- **Decisions (Julian, 2026-10-17, recommendations accepted):** role rules come from Loupe's defaults, then the
  dialect, then the target's `.loupe/config.json` (human-owned; the human's patterns win), each role naming the rule
  that set it (`roleRule`); the GUI bridge is a file-level `call` edge, role `bridge`, matched by the bound name,
  resolution `syntactic`, upgraded to symbols in P1b. Roles and vocabulary from ADR 0018 (product, gui, test, probe,
  bench, generator, scratch, data, build, tool, doc).
- **Scope:** `crawler/` (a dialect module and its emission), `fixtures/cmake-basic/`, goldens, `docs/graph-schema.md`.
- **Acceptance criteria:**
  1. Every file node gets a role or is counted as unroled; `roleRule` names the layer and rule (`default:…`,
     `dsp-plugin:…`, `graph:…`, `config:…`); precedence: defaults' path rules, the dialect's path and build rules,
     graph rules (a file that generates another is a generator, ADR 0018), then the repo's config patterns last.
  2. The dsp-plugin dialect ties roles to the build where it can: files built by the plugin's targets (module
     libraries and what they depend on) are `product`; targets named as checks, tests, probes, benches or generators
     give their files those roles.
  3. The GUI bridge: a name registered in C++/Objective-C++ with `<x>.bind("name", …)` and used by an HTML or JS file
     (a call or a reference in code, not an assignment) is a `call` edge, role `bridge`, from the GUI file to the
     registering file, one site per use line, resolution `syntactic`.
  4. The dialect is chosen by `.loupe/config.json` (`"dialect"`), or by `crawl --dialect` for a target that has not
     declared one; the graph records which, and the choice never changes the crawl's other facts.
  5. Deterministic; fixture cases for each rule kind and a bridge; goldens; on HORDE (with `--dialect dsp-plugin`),
     roles counted by rule and the bridge edges listed.
- **Out of scope:** symbols (P1b); Q-009's Operational lens (next).

### Q-025 — P1a gates on HORDE: zero `unknown`, probe parity, determinism
- **Status:** done 2026-10-23 (trace: traces/2026-10-23-p1a-close.md). HORDE committed both lines (response-004,
  merged as horde d412a28); at that commit every gate holds and `./verify full` exits 0. Built 2026-10-18 (trace:
  traces/2026-10-18-q025-horde-gates.md). Julian (polls):
  fix the bare names a root variable joins (5 recovered) and explain the rest in writing; propose `siblings` and
  `dialect` to HORDE (brief-004); `./verify full` runs the gate when a HORDE checkout is present. At 1e6aae79 every
  gate holds but one: 2 `unknown` nodes, the FOUNDATIONS headers HORDE keeps untracked, which only HORDE's config can
  state. Criterion 1 closes when HORDE commits the proposed lines and the gate re-runs on that commit.
- **Starting point (HORDE at 1e6aae79, after Q-009):** 47 `unknown` missing nodes: 36 clap-wrapper files the build
  lists and 1 choc header included as `../libs/choc/...` (submodules), 6 VST3 SDK headers a bench includes through a
  FetchContent include path (`${build}/_deps/...`), 2 quoted includes in files no compile reaches whose headers exist
  under a parent directory (engine2/tests/suite.h, engine2/core/api/engine.h), and 2 headers of the private sibling
  FOUNDATIONS that HORDE deliberately keeps untracked (tools/conformance_check.cpp).
- **Decisions:** a file inside a submodule is `external` with the submodule and its pinned commit in the note, checked
  on disk when the submodule is checked out (a missing one stays unknown); the build layer lists the headers in the
  sources FetchContent fetched, so an include into them resolves by the build, and one that is not there stays
  unknown; a file no compile reaches gets a nearest-parent-directory search (resolution `search`, worth auditing);
  the target's `.loupe/config.json` gains `siblings` (prefixes ending in `/`, the key HORDE's probe config used, ADR
  0019), applied last to what is still unknown and untracked; unknown wins when two facts name one missing path.
  HORDE's config is human-owned: Loupe proposes.
- **Acceptance criteria:**
  1. On HORDE at a named commit, with HORDE's committed `.loupe/config.json`, the crawl has zero `unknown` missing
     nodes, and its inventory closes (every tracked file a node or counted).
  2. Probe parity: the probe (`tools/probe-crawl.mjs`) run on the same commit, compared edge by edge with the crawl;
     every probe edge is found again (the same edge, a more precise kind, the same package, or one the crawl
     resolves better) or has a written reason pinned to that commit (Julian, 2026-10-18: "no probe edge lost without
     a written reason"), and the parity report listing every class is committed.
  3. Two crawls are byte-identical, and the gate is repeatable from one command; its place in `./verify full` is a
     human gate (editing `./verify`).
  4. Each new rule has a fixture or synthetic case, and a plant fails it.
- **Out of scope:** symbols (P1b); writing into HORDE beyond its mailbox; any change to HORDE's code.
- **When a gate waits on HORDE (Julian, 2026-10-18; in force until d412a28, kept as the rule for any future wait):**
  `./verify full` stays red and names the waiting gate
  (`tools/horde-gate-waiting.json`, pinned to the exact unknown ids). Another queue item may close on `fast` green
  plus `full` exit 4 (red only on listed waits, every snapshot byte-compare held); exit 1 is a regression and halts
  work. A skipped HORDE gate (no checkout) exits 3 and never counts as a pass.

### Q-026 — TypeScript at file level
- **Status:** built 2026-10-23 (trace: traces/2026-10-23-q026-typescript.md); Julian, poll, 2026-10-20, answering
  autonomous-loupe-001: "TypeScript, then P2". Before it, `.ts`/`.tsx` carried a language tag and no edges, and
  TypeScript is the dominant language in 9 fleet repos (autonomous's count). Audiology at 8051d57 (local scratch
  clone, deleted, counts only): 76 TS files, 202 import edges over 228 sites, matching a grep of its import lines
  site by site (the only differences: 3 lines of Python inside a test string, and one triple-slash reference the
  grep's comment filter dropped); 39 type-only; 0 unknown; byte-identical twice. Found on the way: a repo without
  CMake could not be crawled at all; it is now `no-build`, said in the graph. Critic (opus): FIX FIRST, all fixed
  (trace). **Known gap:** text inside JSX tags (`<p>see /* note</p>`, a lone backtick) can desynchronise the mask
  for the rest of a .tsx file, losing or inventing imports after it; JSX-aware masking is not built.
- **Acceptance criteria (proposed 2026-10-23, Julian: "go with your recommendations"):**
  1. `.ts`, `.tsx`, `.mts`, `.cts` files get import edges by the same lexer and rules as JS: static and dynamic
     `import`, `export ... from`, `require`.
  2. `import type` / `export type ... from` are edges; an edge whose every site is type-only carries
     `role: "type-only"` (erased at compile time; a mixed edge stays runtime); `import x = require("...")` is read.
     Consumers: the Operational lens does not follow a type-only edge; the viewer shows it like any import until
     Q-027 (critic M4: the first wording promised more than shipped).
  3. `tsconfig.json` `compilerOptions.paths` and `baseUrl` resolve aliased imports as `search`; an alias that matches
     nothing is reported, never dropped.
  4. A fixture or synthetic case for each form, and a plant that fails it.
  5. A real fleet repo: Audiology (the fleet's largest TypeScript codebase, 76 files) crawled locally in Loupe's
     scratch, with zero `unknown` imports or each explained; only aggregate counts are committed (a snapshot of its
     code would need a brief to it first, as with HORDE).
- **Out of scope:** symbols and type-level edges beyond imports (P1b); bundler-specific resolution (webpack/vite
  aliases outside `tsconfig.json`); `.d.ts` generation.
- **Delivery decision recorded here (same poll):** the skill now (ADR 0009, 0021), distributed through the kit when P6
  has a `SKILL.md`; a Layer-0 `./verify` hook in targets later, observe-only, after P6 gives it a snapshot to diff.

### Q-027 — The viewer shows type-only edges as compile-time
- **Status:** open (from Q-026's critic, M4). `role: "type-only"` ships in the graph and the Operational lens skips
  it, but the viewer draws it as a plain import, and its legend makes "type-only" a separate toggle that dimming
  "import" does not reach.
- **Acceptance criteria:** to be written with the design: a glyph from `design/system/tokens.json` (no hard-coded
  value), the legend grouping it under imports, a screenshot critic pass (visual change).

### Q-022 — Acknowledged conformance findings (exemptions with a reason)
- **Status:** open (2026-10-17, from HORDE's answer to notice-004)
- **Why:** both Q-020 leads on HORDE were deliberate: `vst3_save_bench` depends on the VST3 target for build order
  only (it loads the bundle at run time), and `presetstore_check` includes a header-only file and links nothing.
  HORDE suggested categories such as "build-order-only dependency" and "header-only include from a shared dir".
- **Shape to decide with Julian:** the target repo's human acknowledges a finding with a reason in their own
  `.loupe/config.json` (Loupe proposes, the human commits, as with configurations); an acknowledged finding stays in
  `conformance.json`, marked exempt with its reason, never removed; an acknowledgement that no longer matches a finding
  is itself reported. Mirrors the band-rule exemptions in view.json (decision 0014).

### Q-014 — Map HORDE's engine2 from its spec (inferred; parked)
- **Status:** parked 2026-10-16 on branch `q014/engine2-inferred-map` (rebuildable, spec-pure, not on the testbench).
  HORDE then proposed declaring engine2's structure as gated data (brief `integrations/hypersaw/brief-engine-
  structure.md`); Julian (polls, 2026-10-16): the declaration replaces this inferred map as the diagram (Q-015), and
  this map is kept as the measured check of Loupe's inference against the declared truth.
- **What it found:** a critic review confirmed every sampled citation against the spec, and found the agent's edge
  kinds (`call`, `inherit`) asserting code structure the spec leaves to the builder, a lane whose `annotated`
  provenance no person gave, and the viewer's layout cramped at this size. Kept unfixed on the branch, as the record
  of what inference alone produced.

### Q-015 — engine2's structure from HORDE's declaration (deterministic diagram)
- **Status:** done 2026-11-01 (PR #53, merged 2026-11-01, Julian's schema review with it; trace: traces/2026-10-31-q015-signal-path-view.md). Testbench republished; the hosted view is not yet checked (the browser pane is not signed in to claude.ai). The thread with HORDE is closed: seq 4 `notice-engine-structure-drawn.md`, seq 5 `notice-engine-structure-closed.md`. Critic: ACCEPT on the view and on the schema (three rework rounds). HORDE's declaration landed on horde main at 0e577fc
  (`engine2/structure/engine-structure.json`, format `horde.engine-structure/1`, gated in HORDE's `./verify`); HORDE's
  notice (seq 3) is merged here as PR #22. Loupe's answer to the brief: `integrations/hypersaw/response-engine-structure.md`.
- **Decisions (Julian, by poll 2026-10-16):** HORDE writes a declaration in its own terms and gates it against the
  spec in its own `./verify`; Loupe reads it through one adapter into a structure graph; no inferred edges.
- **Julian (poll, 2026-10-31), starting the item:** (1) a block that contains others becomes a section holding one node
  for the block itself plus its children; edges to the block land on that node (22 declared edges end on a container),
  so no edge ends on a section and the renderer and meter are unchanged. (2) The structure is its own snapshot (block
  and slot nodes, declared edges, no files), listed on the testbench by itself; nothing links a block to a file. (3) Pin
  the declaration at HORDE's origin/main (fetched; read with `git show`, HORDE's working tree untouched); `./verify
  full` re-runs the adapter at that commit and byte-compares. (4) The §4.2 signal path (47 stages) is carried in the
  graph and counted by the census; drawing it is a later item. Order (domain invariant): the adapter writes a draft
  snapshot, the viewer draws it, and the schema 0.4 diff goes to Julian with screenshots before it lands.
- **Julian (poll, 2026-10-31), after the first drawing:** today's Design view stacks the nesting in one column and Flow
  draws one long row; neither reads. The layout is a **spine from the spec**: the declared §4.2 signal path, in the
  spec's own reading order, runs left to right; each stage's block sits on it, and blocks off the path hang above or
  below their neighbours. No inference: the order is HORDE's. This pulls drawing the signal path into Q-015.
- **Julian (polls, 2026-11-01), after the first spine:** the first draft piled boundary and engine-wide blocks into
  the first column (13 overlapping container boxes, 145 intrusions). **Frame the spine:** blocks the declaration marks
  `scope: external` leave the columns (inputs on a rail left of the spine, outputs on a rail right of it, observers
  along the bottom); an engine block with no stage hangs at the column of its nearest neighbour on the path, not the
  earliest. Only declared scope and edge direction decide. `tools/spine.test.mjs` joins `./verify fast` (approved).
- **Critic (opus), 2026-11-01: REWORK** of the Signal path view (the adapter is sound): edges drawn straight under
  nodes and on top of each other while the meter counted all drawn (H2); master on the "Inputs" rail by a fallback the
  declaration does not make (H1); 18 nodes inside boxes they are not members of, unmarked (H3); the census and decision
  (3) not gated (H4); plus census gaps, provenance taken from the view not the edge, legend, zoom clamp, tests that copy
  the code. **Julian (polls, 2026-11-01):** a block whose placement the declaration does not decide goes to a strip
  labelled "placement not decided by the declaration", with its reason, no side picked; "nearest neighbour" is the lower
  median of its neighbours' columns; the view opens at a readable zoom at stage 1, one row, the stage strip jumps along
  it, fit still shows the whole; `declared` gets its own dash now (in the edge spec block, part of the 0.4 change).
- **Critic (opus), second pass 2026-11-01: ACCEPT** with notes. **Julian (polls, same day):** an edge from a boundary
  block that stands on the spine decides direction (master, fed by the FX rack at the last stage, goes to Outputs);
  the long-edge lanes stay drawn, with the whole route highlighted on hover and a tag at each rise or drop naming the
  far end; the declared dash becomes a long dash and two dots (a shape no other provenance uses), tested by structure;
  a block hanging off another off-path block keeps that block's side (a chain of declared edges).
- **Julian (poll, 2026-11-01), schema 0.4:** approved the shape in docs/schema-0.4-proposal.md (a graph is a crawl or
  a declaration; checks D1 to D7). Declared nodes have no `path` or `hash`; citations are `declared.cites` on nodes and
  edges; HORDE's `scope` word is kept under `declared`; a new view status `declared` for elements that only restate the
  declaration; the declared dash moves into the edge spec block. The schema diff is reviewed in the PR before merge.
- **Julian (polls, 2026-11-01), the schema as built:** the loupe-spec `dashes` map and a section's `by: adapter:` are
  approved; the engine2 snapshot joins `./verify`'s loupe-check list; the declared dash in Flow and Design is Q-038.
- **Layer-E (criterion 4), measured 2026-11-01, non-blocking** (`tools/engine-structure-agreement.mjs`): the two maps
  share no nodes (files against concepts, and nothing may link them), so this is citation overlap, a weak upper bound, not
  edge identity: 74 of the 104 inferred edges cite a requirement some declared edge cites; 71 of the 117 declared edges
  cite one an inferred edge cites; 31 ids in both, 31 only inferred, 42 only declared. The inferred map read an older spec.
- **Critic (opus) on schema 0.4, 2026-11-01: REWORK (small).** Older graphs are not loosened (64,000 mutated crawl graphs,
  old and new schema agree). Stage 1 throws on a declaration graph (H1); panels and the lens call declared edges crawled
  or agent-written, one list shows 79 blank rows (H2); `status: declared` and `by: adapter:` are unguarded, even on crawl
  graphs (H3); D6 and D4 pass tampering only `./verify full` catches (M1, M2). **Julian (polls, same day):** the `declaration`
  block decides crawl against declaration at any version, and versions mean only shape; agents may add `proposed`
  elements to a declaration's view, never `declared`; loupe-check requires a section for every declared parent; the
  Operational lens is hidden on a declaration graph. An empty overlay on a declaration graph stands (no inferred edges,
  2026-10-16).
- **Critic (opus), confirming pass 2026-11-01: ACCEPT.** Its notes fixed: on a declaration graph the pane says "Show the
  declaration" and reads the pinned commit, never the checkout (a checkout at another commit can hold a different
  declaration from the one drawn); D6's stated limit widened to what it cannot see. Open, by design: an edge's code
  actions open the declaration file, at line 1, not its entry. The crawl-graph fuzz: 0 differences on existing versions;
  a crawl claiming 0.4 behaves as 0.3.2, per Julian's decision.
- **Since the notice:** the declaration grew (65 items, 85 edges at 0e577fc; 79 items, 117 edges at 380ffd6).
- **Scope:** `schema/` (human gate), `tools/loupe-check.mjs` and its mutation tests, an adapter (new), the viewer,
  a snapshot and the testbench listing.
- **Acceptance criteria:**
  1. Schema 0.4 adds a structure layer: block and slot nodes with nesting, edge kinds for audio, event, control,
     modulation and observation, provenance `declared`, and a spec citation on every node and edge. Julian approves
     the diff before it lands.
  2. The adapter reads HORDE's declaration (its format, pinned by version) deterministically: same declaration, same
     bytes; nothing it drops goes unreported (a census against the declaration's own counts).
  3. The diagram nests as the declaration does (instrument ⊃ voice ⊃ oscillator ⊃ member); loupe-check passes and
     the meter balances; listed on the testbench.
  4. Layer-E (measured, non-blocking): agreement between the parked inferred map (Q-014) and the declaration.
  5. Critic review with screenshots.


### Q-010 — Schema 0.3 (human gate: schema change)
- **Status:** done 2026-10-16, merged as PR #17 (trace: traces/2026-10-16-schema-0.3.md). Decided with Julian
  after the critic review (2026-10-16, polls): the no-overlap check runs in both loupe-check (V9, the viewer's own
  layout run headless on `view.json`) and the viewer's meter (live drags), and the viewer reads offsets from
  `view.json`, not localStorage, as ADR 0020 says; target-to-target edges are `depends`, not `links`; targets carry
  `configs`; a graph declaring 0.2 may not carry 0.3 fields. `lens` (criterion 4) is deferred while 0019 is Proposed
  and is not in 0.3. Open for the emitter (docs/graph-schema.md): custom-command data inputs, POST_BUILD commands
  with no output, the declared-or-defaulted flag, and each target's defining CMake file.
- **Scope:** `schema/*.schema.json`, `docs/graph-schema.md`, `tools/loupe-check.mjs`, mutation tests, examples
- **Acceptance criteria:** 1. conditions on edges and on target membership, and the list of configurations covered
  and not evaluated (0026); 2. `resolution` extended with `build` and `syntactic` and required on crawled edges
  (0028); 3. `settings.offsets` with the no-overlap check (0020; replaces Q-006); 4. `lens` once 0019 is accepted;
  5. a mutation case for each new rule; 6. Julian approves the schema diff before it lands.

### Q-011 — Every bundle opens to its edges (0029, first half)
- **Status:** done 2026-10-27 for `×N` bundles (trace: traces/2026-10-27-q011-bundles.md). ADR 0029's rule covers
  more elements than this item's criteria name; the rest are Q-028, so closing this does not close the rule.
- **Scope:** `design/prototype/`
- **Acceptance criteria:** 1. clicking a `×N` bundle lists its member edges in the inspector; 2. a test or
  `conserve()` check that the listed edges equal the edges the meter attributes to that bundle; 3. critic review.

### Q-028 — Every other element that stands for several edges opens to them (0029, rest of the first half)
- **Status:** done 2026-10-27 (trace: traces/2026-10-27-q028-open-all.md). "Stands for" means an element that
  replaces what it holds: a collapsed box, a box in the overview, a fold row, a closed port, the elsewhere chip, the
  lens box, the loose block; an expanded box draws its edges, and its ×N lines open (Q-011). The story-outside box
  in "How it works" is Q-032. Opened from: (from Q-011's critic, H1: ADR 0029 says "a bundle, a bus, a fold row, a port, a counted box").
  Today these stand for many edges and do not list them: the isolate view's "elsewhere" chip (it exits isolate; 629
  edges on horde-probe), fold rows (they unfold), isolate ports (they list files), collapsed sections (edges counted
  as `collapsed`), the overview's loose block; buses list their members but no test holds the list to the meter.
- **Acceptance criteria:** 1. each of those elements opens to its exact edge list in the inspector, without losing
  its current click action (a second control, or the panel offers it); 2. the Q-011 render test extended to each:
  the list equals the meter's attribution, and each listed edge runs between the element's ends, from graph data
  and the layout; 3. critic review with screenshots.

### Q-032 — The story-outside box opens to its edges (0029)
- **Status:** done 2026-10-31 (PR #51, merged 2026-11-01; trace: traces/2026-10-31-q032-story-outside.md). From Q-028's critic, M3: in "How it works", the box for files outside the story listed those files; the edges
  it stands for could not be listed or tested. Julian chose it next by poll, 2026-10-31.
- **Acceptance criteria:** as Q-028's, for that box: it opens to its exact edge list (from the meter's record), the
  render test holds the list to the box's ends, and a critic pass with a screenshot.

### Q-029 — The ten stress cases render (P2 gate)
- **Status:** done 2026-10-29: PR #40 (2026-10-28) built the cases; its gaps closed in Q-033 (#42), Q-034 (#41) and Q-035 (#43). Julian, 2026-10-27 (poll): required before v1, with Q-028, Q-030
  and Q-031; criteria agreed by poll the same day.
- **Scope:** a generator in `tools/`, `design/prototype/snapshots/stress/`, `tools/render.test.mjs` (or a stress test
  beside it), `verify` (fast), viewer fixes the cases expose.
- **Acceptance criteria:** 1. a deterministic generator emits one snapshot per stress case in docs/design-handoff.md
  ("Stress cases every design must survive": long names, a 50-member bus, a 40-spoke hub, 3-level nesting, a file in
  three sets, a 12-step lane, 8 twins × 6 ports, 4,000 files, an 8 × 5 edge matrix, a big diff); 2. nine are committed
  in `design/prototype/snapshots/stress/<case>/` and regenerated and byte-compared in `./verify fast`; the 4,000-file
  case is generated into a temp dir each run and never committed; 3. each renders headless at every level of detail
  with the meter balanced, in `./verify fast` (moved to `full`, and said so, if it pushes fast past about 30 s); 4.
  what each case tests has a deterministic geometry check on the rendered frame, planted to fail; 5. one Opus critic
  pass over screenshots of all ten, for what geometry cannot judge.
- **Gaps (Julian, poll):** small fixes land in Q-029; a gap needing a new primitive gets its own queue item and Q-029
  stays open until it closes. No check is marked waiting.
- **Out of scope:** the matrix lens (Q-030), side by side (Q-031).

- **Blocked on (gaps rule):** Q-033, Q-034, Q-035. The critic (Opus, 2026-10-27) found three cases passing by asserting
  the opposite of the design system's own overflow rules, and two cases whose point is invisible at overview.
- **Julian, 2026-10-27 (poll):** a twins element whose members are top-level sections draws nothing; loupe-check now
  refuses it (members must share a parent section), so the omission cannot be silent.

### Q-033 — Overflow rules of bus, twins and lane (specified, not built; blocks Q-029)
- Filed 2026-10-27 from the Q-029 critic.
- **Scope:** `design/prototype/render.js`, `layout.js`, `tools/stress.test.mjs`, the big-bus, big-family and long-lane
  stress cases.
- **Acceptance criteria:** as `design/system/components/*/README.md` specify them: 1. bus: past 20 taps on one side,
  taps from the same section merge into one with a count; 2. twins: past 4 ports the conformity strip collapses to one
  "n/m" chip with the matrix on hover; 3. lane: past 12 steps the middle folds into a "+N steps" marker (long-lane
  grows past 12). Each a geometry check in the stress test, planted to fail; conservation still balances (a merged tap
  or folded step is accounted, never hidden); a critic pass with screenshots.
- **Julian (poll, 2026-10-28):** an inline lane past 12 steps keeps its first 5 and last 5; the middle files fold into one
  "+N steps" row, like a fold row (their edges fold into it, it opens to them, a click unfolds it). This overrides the
  rule that lane steps never fold. A routed lane (across sections) never folds: its files stay drawn in their own
  sections. The twins chip reads "k/m", k the static matches (✓), coloured by the twin's worst mark; hovering it draws
  the whole twins × ports grid with that twin's row marked. Lead: big-bus spreads its 50 voices over five sections so
  the merge shows; a merged tap opens to its edges (ADR 0029).
- **Julian (poll, 2026-10-28), after the critic (REWORK):** a middle step that carries another claim (a diff mark, a
  set or overlap, a bus tap, a loop, a hub) stays drawn in its place when the lane folds, as pinned files do in a section
  fold; only unclaimed middle steps fold, and the row may split around a kept step. ADR 0023 gets a dated amendment
  note recording the lane fold.
- **Status:** done 2026-10-29 (PR #42 merged; trace: traces/2026-10-28-q033-overflow.md).

### Q-034 — Overview legibility at scale: count pills and section labels (blocks Q-029)
- **Status:** done 2026-10-28 (PR #41 merged; trace: traces/2026-10-28-q034-overview.md).
  Filed 2026-10-27. Evidence: whole-repo at overview draws 397 `×N` pills with 878 overlapping pairs;
  wide-hub 3 pairs at k 0.2. A count under another count cannot be read. And all 40 top-level boxes of whole-repo read
  "M…" at fit zoom (critic): labelled, but indistinguishable. Also seen: the 40 spokes into wide-hub's hub end on one
  point (arrowheads stack).
- **Julian (poll, 2026-10-28), on four prototypes (today, slide, callout, totals; `design/prototype/versions.html`):**
  keep vertical labels for tall narrow boxes and the collector bar for 8+ arrivals; totals is the best so far; try a
  couple more, creative options before choosing.
- **Julian (poll, 2026-10-28), round two (heavy, arcs, ports added):** **heavy**. Overlapping pill pairs on whole-repo
  at overview: today 2,569 · slide 2,157 · arcs 1,543 · heavy 4 · totals 0 · ports 0.
- **Julian (poll, 2026-10-28), after the critic:** zoomed in, a pill with no clear spot on its line stays on its line
  over a file name rather than go out on a leader (HORDE crawl at fit: 20 of 73 on leaders this way, 71 the other).
  A box's tab opens to exactly the edges it counts (lead, from ADR 0029; the critic's question).
- **Acceptance criteria** (from the choice): 1. zoomed out, a bundle line carries no pill except each box's heaviest
  outgoing bundle; line weight grows with the count; each box shows ↑out ↓in of its folded edges; every line, pill and
  total still opens to its exact edges (ADR 0029); 2. zoomed in, pills slide along their line to a free spot; 3. a
  tall narrow box that cannot hold its label across writes it down its length; 4. eight or more single edges into one
  element end on a collector bar with one arrow in, each edge still drawn; 5. checks in the stress test, planted to
  fail: no two pills overlap on any committed snapshot or whole-repo at any level of detail; whole-repo's top-level
  labels are distinct at fit zoom; no more than one arrowhead lands on any one point; the meter balances; 7. a
  "lines off" toggle (Julian, poll, 2026-10-28; the one rule holds): lines, pills and rails disappear, every box shows
  ↑out ↓in (and edges inside it) at every zoom, so each edge is folded into a visible count; the meter says "lines
  hidden"; any box lists its edges on right-click; the meter balances with it on; 8. the
  prototype switch and `design/prototype/versions.html` removed; a critic pass with screenshots.

### Q-035 — The re-run diff at overview (blocks Q-029)
- **Status:** done 2026-10-29 (PR #43 merged; trace: traces/2026-10-28-q035-diff-overview.md). Filed 2026-10-27. Evidence: big-diff at k 0.25
  shows no mark and no summary; a section's tooltip says nothing of its changes.
- **Julian (poll, 2026-10-28), on four prototypes (tally, bar, tint, waffle; `design/prototype/versions.html`):** the
  **tally**, with the waffle as a display setting (off by default); also a meter summary and a click that lists the files.
- **Acceptance criteria (agreed by poll, 2026-10-28):** 1. every box standing for files (zoomed out, collapsed, folded,
  lens outside, loose block) shows a tally equal to the diff of its files, or a Δ total when narrow; 2. the meter line
  shows the run's totals while the diff is on; 3. clicking a tally lists exactly those files by kind; 4. the waffle as a
  setting, off by default; 5. stress-test geometry checks on big-diff (plus a whole-repo diff variant), planted to fail;
  6. an Opus critic pass with screenshots.
- **Julian (poll, 2026-10-28), after the critic (REWORK):** the "How it works" view is out of scope: the Re-run control
  and the meter's summary are hidden there (a later item may bring the diff to stories). The waffle keeps full diff
  colours: tokens.json and the handoff record the exception. The waffle draws only when every file gets its own square.
- **Lead, on criterion 1 (critic L3 agrees):** under a diff, layout pins every marked file out of fold rows and the loose
  block, so those two never hold one and never need a tally; the stress test asserts the pin on both sides.

### Q-036 — loupe-spec blocks for the diff tally and the matrix lens (human gate: schema)
- **Status:** done 2026-10-30 (PR #48, merged 2026-10-30; trace: traces/2026-10-30-q036-spec-blocks.md). From REFLECTIONS, 2026-10-29. The tally (Q-035) has a prose spec only,
  `design/system/components/diff-tally/README.md`; its loupe-spec block needs `diff-tally` added to the primitive list in
  `schema/loupe-spec.schema.json`, a schema change (human gate). Until then its values live in render.js §4b. The matrix
  lens (Q-030) joined this item (Julian, poll 2026-10-29): prose spec `design/system/components/matrix/README.md`, values
  in matrix.js `MX` and render.js `renderMatrix`.
- **Julian (poll, 2026-10-30):** the schema change approved in this shape: `diff-tally` joins `primitive`; the matrix
  is a view, not a primitive (it makes no claim of its own), so a block names it with a new `lens: "matrix"` in place of
  `primitive`; a `sizes` map (a name → a number ≥ 0) holds values that are not tokens. The values reach the code through
  a generated module: a deterministic tool turns every loupe-spec block into one JS module that render.js and matrix.js
  import, and the oracle fails when the committed module differs from the blocks (Q-007's pattern for tokens.css).
- **Acceptance criteria (agreed by poll, 2026-10-30):** 1. the schema change above; 2. both blocks validate
  (render.test.mjs); 3. render.js and matrix.js read the tally's and the matrix's values from the generated module, not
  hard-coded; a check that changes a value in the module and sees the drawing change, planted to fail; 4. `./verify
  fast` fails when the module is stale.
- **Julian (poll, 2026-10-30), after the critic (REWORK):** "not hard-coded" means styling: every stroke, radius, dash,
  opacity, font size and colour of the tally and the matrix comes from the blocks. Placement offsets (where a tally sits,
  the matrix's title band and label gaps) are layout logic and stay in render.js; the READMEs say so.

### Q-037 — See the code from the map (P2; Julian, 2026-10-30)
- **Status:** done 2026-10-31 (PR #49, merged 2026-11-01; trace: traces/2026-10-31-q037-code-from-map.md). Testbench republished (version 18); the hosted pane's GitHub fetch inside the artifact is not yet checked (the browser pane is not signed in to claude.ai).
- **Julian (2026-10-30, poll):** view the code from within Loupe, and from the right-click menu "Show in Finder" and
  "Open in [code editor]". All four in the first version: open on GitHub at the crawled commit (graph.json `source.repo`
  and `source.commit`, each node's repo-relative `path`); open in an editor (VS Code or Cursor, `vscode://file/…`); a
  code pane inside Loupe; Show in Finder. Placed in P2, after Q-036.
- **Known constraints (to settle in the criteria):** the crawl records no location on disk, and none may be committed
  (doctrine: never commit machine identity): an editor link needs the repo's location kept locally (this browser's
  settings, or the target's gitignored `.loupe/`). A browser page cannot open Finder: Show in Finder needs a local
  helper the skill starts, so it works only when the skill runs on the same machine, never from the hosted Testbench.
  The code pane reads files from that helper locally, from GitHub at the crawled commit when hosted.
  A graph crawled from a dirty tree (`source.dirty: true`) or with no real commit (the sample's `"sample"`) has no exact
  commit to link to on GitHub.
- **Julian (poll, 2026-10-30):** the local helper is `npm run view` (tools/serve.mjs) extended: a loopback-only
  endpoint reads files from the target's checkout and runs Show in Finder; where each repo lives on disk is in a
  gitignored local file (HORDE defaults to `LOUPE_HORDE`). Hosted, the code pane reads the file from GitHub at the
  crawled commit. The menu is on files, edges and sections, and the same actions are buttons in the panel (no
  right-click on a phone or iPad). The pane is plain text with line numbers: no syntax highlighting, no dependency.
- **Acceptance criteria (agreed by poll, 2026-10-30):**
  1. A right-click menu on files, edges and sections, and the same actions in the panel. An action that cannot run
     here is shown disabled with its reason (no local helper, a dirty or sample crawl, a file outside the repo).
  2. Open on GitHub: the file (or a section's folder) at `source.commit`; an edge opens its evidence file at its line.
  3. Open in editor (VS Code or Cursor, a viewer setting) and Show in Finder, through the helper only; an edge opens at
     its evidence line.
  4. The code pane: line-numbered, scrolled to the line; the evidence lines of the file's edges are marked, and a mark
     selects its edge on the map. Local through the helper; hosted from GitHub at the commit, falling back to the
     GitHub link with the reason when the fetch fails.
  5. The helper's guards: loopback only, an Origin check and a per-run token on every action, paths resolved inside
     the configured root (no traversal, no dot-directories). No machine path is committed: the locations file is
     gitignored and the leak gate stays green.
  6. Tests planted to fail: the link building (pure), each helper guard, the pane's mark-to-edge mapping; a screenshot
     critic pass.
- **Julian (poll, 2026-10-31), after the critic (REWORK):** criterion 5's "no dot-directories" becomes "not `.git`": the
  crawler draws files under `.claude/` and `.github/`, and the map must open what it shows. `tools/code.test.mjs` joins
  `./verify fast` (approved, the same day).

### Q-038 — The declared dash in Flow and Design (from Q-015)
- **Status:** done 2026-11-03 (PR #55; trace: traces/2026-11-02-q038-declared-dash.md). Testbench republished; the hosted view is not yet checked.
  Julian, poll, 2026-11-01: a later item. Before it, Flow and Design drew a declared edge solid, like a crawled one. Adding
  `declared` to render.js's `SPEC.dash` broke two stress cases, because the matrix sizes its marks from the longest period
  in that table, so the dash lives in the edge spec block and render.js reads both through `provDash`.
- **Acceptance criteria:** 1. Flow and Design draw `declared` with the edge spec block's dash; 2. the matrix's sizing does
  not change for any crawl snapshot (below, for engine2); 3. the provenance legend names it; 4. a render test planted to
  fail; a screenshot critic pass.
- **Julian (poll, 2026-11-02), criterion 2:** engine2 was also an existing snapshot, and its matrix does change: a mark needs
  19 px, the declared dash's whole visible pattern, because at 16.5 px it shows one dot and reads as annotated. On engine2
  only zooms 0.825 to 0.95 fold to counts that did not before.

### Q-040 — What a bundle of mixed provenance looks like (from Q-038's critic, M2)
- **Status:** done 2026-11-06 (PR #59; trace: traces/2026-11-06-q040-mixed-bundle.md). Testbench republished; the hosted view is not yet checked. Raised 2026-11-02. render.js draws a bundle
  whose edges differ in provenance as `static`, solid. An overlay `inferred` edge beside a declared bundle makes a solid line
  on a graph with no crawled edge at all; only the tooltip tells. No snapshot does this today on a declaration graph; a
  crawl's mix of static and config has the same weakness. The domain rule is "never mix them silently".
- **Julian (2026-11-06):** a bundle is never drawn as more certain than its weakest edge: it takes the dash of the
  least-trusted provenance it holds, and its pill or tooltip counts each provenance. Julian confirmed the order below the
  same day.
- **Acceptance criteria (agreed 2026-11-06):**
  1. Wherever a bundle is drawn, a bundle whose edges differ in provenance takes the dash of its least-trusted member, read
     from the edge spec block. It gets no new dash. Order, least trusted first (confirmed 2026-11-06): inferred, annotated,
     runtime, declared, config, static.
  2. Its pill or tooltip states the count of each provenance it holds (for example "3 declared · 1 inferred"), and the
     counts add up to the bundle's total, so the meter still accounts for every edge.
  3. The provenance legend says that a mixed bundle is drawn as its least-trusted edge.
  4. A bundle whose edges share one provenance draws as it does today. A crawl bundle that mixes static and config changes
     by criterion 1, and the trace lists which committed snapshots and stress cases change.
  5. A render test planted to fail (a mixed bundle drawn solid must fail it), and a screenshot critic pass.
- **Julian (poll, 2026-11-06), after the critic:** the closed key's strip says "mixed = weakest" too (M4, in Q-040);
  collector bars and stubs are Q-042; the overview's wide lines are Q-043.

### Q-042 — Collector bars and stubs by provenance (from Q-040's critic, M3)
- **Status:** open (2026-11-06). Julian: a follow-up, not part of Q-040. Collector bars, their stub into the box, and
  bus exit stubs draw solid whatever the lines they gather (known since review v4, item 8).
- **Measured 2026-12-24:** review v4 names bus rails too, and they are still solid (`render.js`, both rail
  directions); this row had left them out. A collector also takes its colour and arrowhead from the first line it
  gathers, so a bar over mixed kinds claims one kind. Rails and collectors are 3 px wide, where runtime's dots leave a
  0.6 px gap, so Q-043's scaling comes first.
- **Acceptance criteria (agreed 2026-12-24, "approved"):**
  1. A collector bar, its stub into the box, a bus rail and each exit stub take the dash and cap of the least-trusted
     edge they gather (Q-040's rule, the same function). An exit stub gathers only the edges to its own box.
  2. Each one's tooltip counts its edges by provenance, and the counts add up to the number it states.
  3. A collector over mixed kinds is drawn in the neutral ink a mixed bundle uses, not in its first line's colour.
  4. Render tests read the drawn markup, with one `inferred` edge planted among static ones in a collector, a vertical
     rail and a horizontal rail. Each fails on today's code and asserts how many marks it compared. With nothing
     planted, all-static marks stay solid. The meter balances throughout.
  5. Critic review with screenshots; `./verify full` exit 0.
- **Out of scope:** where bars and rails are placed.

### Q-043 — Dash patterns that read on the overview's wide lines (from Q-040's critic, M2)
- **Status:** open (2026-11-06). Julian: scale the dash. Zoomed out, a bundle line is up to 7 px wide, and runtime's round
  dots 3.6 px apart run together into a solid-looking line.
- **Measured 2026-12-24:** runtime's visible gap is 1.6 px on a 2 px line, 0.6 px at 3 px, and closes at 3.7 px. The
  other patterns keep their gap at 7 px, but it is narrower than the line (declared 2 px, annotated 3, inferred 3.5,
  config 4). The first draft here, "every gap wider than the line", would fail runtime at detail zoom today, so it
  is replaced below. On `horde-structure`'s default overview, 33 bundle lines are 1.8 to 7 px wide; stretched, the
  annotated pattern would no longer fit once on 2 of them, and declared on 4. No committed snapshot has runtime edges.
- **Acceptance criteria (agreed 2026-12-24, "approved"):**
  1. On a line wider than 2 px, every length in the pattern is multiplied by width / 2. So a gap is never a smaller
     share of its line than on the 2 px line it was designed for. At 2 px and below nothing changes.
  2. A line too short to show its stretched pattern once is stretched only as far as the pattern fits, and drawn no
     wider than that scale allows, never below 2 px. Its count, tooltip and pill are unchanged.
  3. One function computes this for every line that takes a provenance dash, and Q-042 uses it. The matrix's marks do
     not change. `design/system/README.md`, which now says "Lengths are screen px at every zoom", states the new rule.
  4. A test reads the drawn markup for all five patterns across the overview's widths, and fails today's runtime at
     7 px. A second case covers a short line. Detail-zoom markup is byte-identical before and after.
  5. Critic review with screenshots, including a planted runtime bundle at full width; `./verify full` exit 0.

### Q-044 — A first dialogue with HORDE, as a test of P3's Dialogue (Julian, 2026-11-06)
- **Status:** done 2026-11-14, closed by Julian ("close Q-044 without the Layer-E measurement"); merged as PRs #61
  and #62 (trace: traces/2026-11-11-q044-horde-structure.md). `./verify full` exit 0 at 01761ba. Criterion 2's Layer-E
  clause is **not measured** (see open item 1 below); it never gated Q-044. Julian: "run the dialogue phase with Horde
  to fill in the gaps as a test", and tell Julian what needs Julian's engagement.
- **Julian (poll, 2026-11-06):** a Structure pass first: P3's Structure agent composes HORDE's crawl (today 0 view
  elements, 0 overlay edges), and what it cannot decide becomes the questions. The questions go as a brief in HORDE's
  mailbox (`horde/integrations/loupe/`); HORDE's resident answers there and marks which are Julian's. An answer from
  HORDE's agent that changes the map enters as `inferred`, naming HORDE's session as its source, and becomes
  `annotated` only when Julian confirms it. Questions and answers are kept in a stand-in dialogue file, like
  `stages.sample.json`, with no schema change; Q-005 writes the schema from what the test teaches.
- **Acceptance criteria (agreed 2026-11-11, "Approved"):**
  1. **Structure pass.** This session, as P3's Structure agent, writes a view (and an overlay, if it proposes edges) over
     HORDE's crawl, in a new snapshot `horde-structure` beside `horde-crawl`. Its `graph.json` is byte-identical to
     `horde-crawl`'s (amended by Julian 2026-11-12: to the gate run's graph at the commit q1 named, with that run's
     `gate.json` beside it); `horde-crawl` itself does not change. `loupe-check` passes on it: every node and edge accounted for.
  2. **Questions.** Each thing the agent could not decide is one question in a stand-in `dialogue.json` (shaped like
     `stages.sample.json`, no schema change), naming the node ids it is about and what the map does under each answer.
     The agent's unprompted proposals (for example a legacy / horde 2 split) are recorded with their evidence, so P3's
     Layer-E gate is measured here; it does not gate Q-044.
  3. **Brief.** The questions go as brief loupe-005 to `horde/integrations/loupe/` under INTEGRATIONS.md, opening with
     its provenance (Loupe, date, Q-044). It asks HORDE's resident to answer each, or to mark it as Julian's.
  4. **Answers.** An answer that changes the map enters the overlay or view as `inferred`, naming HORDE's session as its
     source, and becomes `annotated` only when Julian confirms it in chat; the confirmation is recorded in the dialogue
     file. Julian's questions go to Julian in one message. Unanswered questions stay open, visible in the dialogue stage.
     `loupe-check` passes after the answers are applied.
  5. **Checks planted to fail:** a dialogue entry naming a node not in the graph; an answer from HORDE's session entered
     as `annotated` without Julian's confirmation; an applied answer that drops an edge from the meter.
  6. The viewer's dialogue stage reads the new snapshot's `dialogue.json`; the Testbench shows it; a trace lists every
     question, who answered it, and what changed.
- **Structure pass done 2026-11-11** (trace: traces/2026-11-11-q044-horde-structure.md): `horde-structure`, 44 sections,
  every node homed, 2541 of 2541 edges accounted at every zoom; four questions; brief loupe-005 filed. No roles question:
  HORDE's response-004 invited Loupe's own role proposal as a separate brief (to follow). Criterion 3's
  number was "loupe-003" in the agreed text; HORDE's mailbox already held brief-001 to 004, so it is loupe-005.
  The check's rule after the critic (REWORK, H1; confirming pass R1 to R3): every difference from the overlay, view and
  questions as asked must be applied by one answered question, no overlay edge may be dropped (the meter balances on
  whatever the overlay holds), the baseline's digest is pinned in the test, and even Julian's own answer records
  Julian's words.
  An answer that changes an element enters as `proposed`, signed by HORDE's session: my reading of "enters as
  inferred" for elements, to be confirmed by Julian.
- **Open for Julian (both resolved):** (1) **closed without it, 2026-11-14** (Julian: "close Q-044 without the Layer-E
  measurement"): P3's Layer-E gate still needs an unprompted Structure pass by a session that has not read ROADMAP.
  Was: criterion 2's "P3's Layer-E gate is measured here" is not met: this session had read ROADMAP,
  which names the split, so no proposal is an unprompted measurement (`dialogue.json` `layerE`); close Q-044 without it,
  or run a fresh-context Structure pass inside Q-044? (2) ~~wiring `tools/dialogue.test.mjs` and `horde-structure` into
  `./verify fast`~~ **done 2026-11-13** (Julian: "merged, wire them into verify fast", after PR #61 merged):
  `./verify fast` runs `tools/dialogue.test.mjs` and loupe-check, schema validation required, on `horde-structure`.

- **HORDE answered 2026-11-11** (`horde/integrations/loupe/response-005.md`, seq 14, horde PR #1500): q1 not current,
  recrawl at 8c9521db; q2 SWARM-FX parked, legacy side; q3 three originals from h2/README.md's parity-target column
  (swarmsaw.html → src/swarm_core.h → h2 by the lift; razor-core.js → razor_core.h; h2/engine's direct original is
  docs/design/scalpel-horde-engine.js); q4 group by product (HYPERSAW 1.0, horde 2, GUI 3 and the design system,
  reference/, checks under the product they belong to), marked Julian's.
- **Julian (poll, 2026-11-12):** recrawl at 8c9521db inside Q-044, then rerun the Structure pass and apply the answers to
  the new map (a recrawl starts a new baseline, as q1's option said); q4: HORDE's by-product grouping.
- **Julian (poll, 2026-11-12), after the recrawl:** the 8c9521db crawl fails two P1a gates (13 unknown missing nodes,
  28 lost probe edges), so `horde-crawl` stays at d412a28 with its gates green; `horde-structure` takes the 8c9521db
  graph with its gate report beside it. **Criterion 1 amended:** its graph is byte-identical to the gate run's graph at
  the commit q1 named (`gate.json`'s hash), not to `horde-crawl`'s. The gate work is Q-046.
- **Answers applied 2026-11-12:** q1 (HORDE) the pass rerun on 8c9521db, and `sec:engine2` says the engine is built
  outside horde; q2 (HORDE) no change; q3 (HORDE) 11 inferred edges, `port of` and `lifted from`, each from the copy
  or port to its original; q4 (Julian) the by-product top level. `loupe-check`, the dialogue check and the meter pass
  as answered (3097 of 3097 edges).
- **Julian (poll, 2026-11-12), q4's scope:** the confirmation covers only the top-level split (10 element changes).
  The confirmation covers placement only (which top-level sections exist and what sits under them), not any claim's
  wording, so every element stays proposed. Loupe's allocations under it (14: the check rule, engine-preview under
  horde 2, SPEC-ENGINE and SPEC-SCALPEL as horde 2's specs, golden left shared) are `agentElements`: the agent's own,
  allowed only on an answer Julian confirmed, never confirmed by it. Both lists are pinned in the test. Known gap: a
  member moved between two sections the same answer may change is not tied to that answer's content (element-level,
  not member-level, digests). The rerun on 8c9521db is committed (`baseline.view.json`, `baseline.overlay.json`) and
  keeps round 1's words wherever only an answer could have changed them (critic round 2, H1).
- **Narrowed and widened in the check (recorded here, not in `./verify` yet):** `owner` left the question digest,
  because the answerer marks a question Julian's; in its place, a question marked Julian's may only be answered by
  Julian. Criterion 1's byte check compares the graph with its own gate report; nothing re-crawls 8c9521db until
  Q-046 moves `horde-crawl` there.

### Q-046 — The P1a gates at HORDE 8c9521db (from Q-044)
- **Status:** open (2026-11-12); criteria agreed 2026-12-08. The gate run at 8c9521db (beside `horde-structure` as `gate.json`, `parity.json`): 13
  `unknown` missing nodes. Eight come from outside horde (`horde_engine.h`, `manifest/manifest.h`, three `scape/`,
  `weir/svf.h`, and `bank.h`, `pf3_chord.h` from the clean-room engine's exported tests, tools/c2a_remainder's include
  path): only HORDE can declare siblings (brief-004's precedent), so a brief. Five are horde's own or generated by its
  build, the crawler's to resolve (`h2/flush_to_zero.h`, a logo PNG, choc's `choc_JSON.h` in the submodule, and
  `preview_page.h`, `bank_embedded.inc` from tools/engine-preview/CMakeLists.txt). 28 probe edges lost, several of them probe false positives
  (an `h2/h2/` path, "imports" read out of minified HTML). HORDE was told all this in notice-006.
- **Found 2026-11-29 (horde at 8c9521db):** the eight from outside come in through two build inputs. `weir/svf.h` is from
  Weir, pinned by `tools/engine-preview/weir.pin` (`HORDE_WEIR_DIR`). The other seven are from the clean-room engine export
  (`HORDE_ENGINE2_DIR`, both `tools/engine-preview/` and `tools/c2a_remainder/`). The probe matched `manifest/manifest.h`
  and `bank.h` to in-tree files by name (`engine2/core/manifest/manifest.h`, `tools/engine-preview/bank.h`). The build
  takes them from the export, so those lost edges are probe errors. Three of the five that are Loupe's own
  (`flush_to_zero.h` via `${HORDE_REPO_ROOT}/h2`, and the generated `preview_page.h` and `bank_embedded.inc`) come from
  `tools/engine-preview/CMakeLists.txt`. That is a standalone CMake project that refuses to configure without the export,
  so the crawler's configure never reaches it. The logo PNG is a tracked binary, which `crawler/graph.ts:94` marks
  `unknown`. `choc_JSON.h` is in the `libs/choc` submodule.
- **Julian (poll, 2026-11-29):** the crawler reads a CMake project that the root configure doesn't reach from its
  CMakeLists, without running it, and marks those facts `syntactic`. A tracked binary that the code names gets a new
  `missing.reason`, `binary` (a schema change). The submodule file is `external`, with a note naming the submodule.
- **Acceptance criteria (agreed 2026-12-08, "Approved"):**
  1. **Unreached CMake projects.** The build layer finds each tracked `CMakeLists.txt` with `project()` that the root
     configure does not reach. From its text alone it takes `include_directories` and `target_include_directories`, and
     the `OUTPUT` of `add_custom_command`. It expands only literal `set()` variables and `CMAKE_CURRENT_SOURCE_DIR`, and
     treats `CMAKE_BINARY_DIR` as `${build}`. A path it cannot expand is reported in `notEvaluated`, never guessed. Each
     include resolved this way is marked `resolution: syntactic` and names its CMakeLists. Each output is a `generated`
     missing node. A new fixture with a golden is gated in `./verify fast`, and a planted change fails.
  2. **Binaries and submodules.** The schema diff adding `binary` to `missing.reason` is shown to Julian before it lands
     (a human gate). A tracked binary that the code names is `binary`, not `unknown`. A file inside a submodule's path
     is `external`, with a note naming the submodule. Both are covered by fixture goldens.
  3. **Brief loupe-006 to HORDE** (INTEGRATIONS.md, with its provenance). It proposes `siblings` lines for Weir and for
     the clean-room engine export, for HORDE's `.loupe/config.json` (HORDE-owned), and the role proposal that
     response-004 invited. Nothing lands in HORDE's config except through HORDE.
  4. **The 28 lost probe edges.** Each is recovered by the crawler or explained in `tools/horde-parity-explained.json`
     at the new commit, with the reason. `probeParity` passes, and nothing is explained away as "probe error" without
     the file and line that show it.
  5. **The move.** `horde-crawl` is recrawled at 8c9521db (or at HORDE's head then, on HORDE's terms), and all seven
     gates pass with `./verify full` exit 0. `horde-structure`'s graph is byte-identical to `horde-crawl`'s again. Its
     view and the dialogue check are carried onto the new graph. Any re-baselining is a visible edit of the pinned
     digest in `tools/dialogue.test.mjs`, with the reason in the trace.

- **Criteria 1 and 2 built 2026-12-09** (traces 2026-12-08-q046-unreached-cmake.md, 2026-12-09-q046-rework-schema-033.md,
  2026-12-09-q046-rework-round2.md). Critic: REWORK twice, then ACCEPT on d8266b8. Schema 0.3.3 as Julian approved
  (2026-12-08): `binary` in `missing.reason`, and an optional `from` on a site, only with `syntactic` (Julian's poll,
  2026-12-08, replacing a note per site in `notEvaluated`). Not allowed in 0.4. `syntactic` with `from` ranks above
  `search` in conformance, because it rests on an include dir the CMakeLists states. Read of criterion 1, recorded here:
  `CMAKE_BINARY_DIR` of a text-read project is `${build}/<project dir>`, its own build tree, so its outputs never take a
  root output's id. Julian (2026-12-08): only `CMAKE_CURRENT_SOURCE_DIR` and `CMAKE_BINARY_DIR` are expanded, not their
  equivalents. `horde-crawl` was regenerated at d412a28 (`engine2/CMakeLists.txt` is a project the root configure never
  reaches: two sites are now `syntactic` from it, plus two `notEvaluated` entries); `./verify full` exit 0. At 8c9521db
  the gate's unknown missing fell from 13 to 9: `flush_to_zero.h`, `preview_page.h` and `bank_embedded.inc` resolve
  through the text read, and the logo is `binary`. Lost probe edges: 24.
- **Decided by Julian (Q-046, 2026-12-23), all three as recommended:** (1) `choc/text/choc_JSON.h`: no crawler
  inference (HORDE's patch step is a custom script, so calling its output a copy of `libs/choc` would be a guess); HORDE
  is asked to declare `choc/` in `siblings`. (2) The text read keeps trusting a literal variable after `include()`,
  `add_subdirectory()` or `find_package()`: a known exception to "never guessed", each such call listed in
  `notEvaluated`. (3) `siblings` in `.loupe/config.json` may also list exact file names (`bank.h`), each matching that
  one missing path only. The CMake-variable form is rejected: it would label any failed include in those projects, typos
  included, as a sibling's.
- **Found 2026-12-23: the move cannot be to 8c9521db.** HORDE's new `siblings` lines can only be on a commit after it, so
  criterion 5's "HORDE's head then" applies. Trials with `tools/horde-gate.mjs --config` (a proposed config, never a
  passing run on HORDE's own):
  - At 8c9521db the approved list clears all 9 unknowns; lost probe edges 24 → 22.
  - At HORDE's main (2738a3d2) 12 more headers are unknown. Seven are separate repos' (`kiln/`, `mangle/`, `echo/`), added
    to brief loupe-006. Five are Loupe's: `flush_to_zero.h` and `module.h` in tools/rack (`HORDE_RACK_ROOT` is not a
    literal `set()`), `bridge_ext.h` and `detail/auv2/auv2_shared.h` (include dirs set inside `if()`), and
    `test_bank_fx.inc` (`file(WRITE)` at configure time). Lost probe edges there: 30.
  - Those five are what criterion 1's "literal only, never guessed" drops on purpose.
- **Julian (2026-12-23, "extend the text read"): criterion 1's "expands only literal `set()` variables" is widened to what
  the CMake text states outright, still never guessed.** Tested by `crawler/cmake-differential.ts`, which runs each case
  through the real cmake: in those cases the read reports no include dir cmake does not use. That bounds the listed cases,
  not all of CMake; known gaps are below. Added: `get_filename_component()` of one known path;
  `add_subdirectory()` followed inside the repo, with `PARENT_SCOPE`; a function's include dirs, read at each call;
  `file(WRITE)` into the build tree as a generated file; a path inside an `if()` or loop taken on its own and said to be
  conditional (before, one bad path dropped the whole command); a project's include dirs applied to the sources its
  targets list outside its folder. Where a root compile also reaches such a source, the text read answers only an include
  every real compile leaves unknown. `auv2_shared.h` stays HORDE's to declare, by exact name.
  - Trial at HORDE's main (96be35ad) with the brief's config: **0 unknown**, 23 lost probe edges (15 explained at d412a28,
    8 explained in traces/2026-12-23-q046-sibling-names.md). Probe parity is criterion 4's. At d412a28 no node or edge
    changed, only `notEvaluated`; `horde-crawl` regenerated.
  - Criteria 4 and 5 now wait only on HORDE's response-006.
- **Criterion 3:** brief loupe-006 (seq 16) drafted 2026-12-23 and critic-reviewed; in HORDE's `integrations/loupe/`,
  corrected the same day (`auv2_shared.h` added). Waits on HORDE.
- **Known small gaps (critic, LOW, not blocking):** `#include_next` in a text-read context still uses the merged list's
  order; a write through a computed name that cannot be expanded, in a command other than set, unset, foreach, list or
  this file's own functions, is silent; a missing node keeps the first include's note only; a function or macro
  that itself calls `add_subdirectory()` may change variables this read keeps (the call is listed); sources and outputs of the
  text read are not held against the real cmake, only include dirs are.
- **HORDE answered 2026-12-24** (response-006, seq 17, in HORDE's PR 1604, not merged when read): every proposed
  `siblings` and `roles` line taken, three role lines added (config at horde 476be993). HORDE reports no unknown
  include and no file without a role in its own trial. **Criteria 4 and 5 wait** for the commit that removes `h2/`, at
  HORDE's request; it will name that commit in a notice. HORDE says eight of the eleven inferred edges go with it.

### Q-047 — The viewer's `binary` chip (from Q-046)
- **Status:** built 2026-12-24 (trace: traces/2026-12-24-q047-binary-chip.md; critic: ACCEPT with notes, taken); done
  when its PR merges. Raised 2026-12-09. `design/prototype/render.js:44` (`MISSING_CHIP`) has no entry for the 0.3.3 missing
  reason `binary`, so a tracked binary shows the generic chip and the title "Referenced by the code, not in the tree",
  which is false. A visual change: critic review with screenshots.
- **Measured 2026-12-24:** no committed snapshot has a `binary` node yet. `horde-structure` predates 0.3.3, so its logo
  is still `unknown`. The only example is `web/logo.png` in `fixtures/binary-submodule.graph.golden.json`.
- **Acceptance criteria (agreed 2026-12-24, "approved"):**
  1. A `binary` node's chip reads "binary" and its title says the file is in the tree and was not read. Map, isolate
     port and inspector all say the same; none says "not in the tree" or "missing" of it.
  2. It keeps the dashed body of its kind, because the crawl did not look inside it. The node spec's text, which
     defines that body as "not in the tree", is reworded to cover it.
  3. A test draws the binary fixture and fails on today's code. A second test takes the reasons from
     `schema/graph.schema.json` and fails if any has no chip of its own, so the next new reason cannot be missed.
  4. The other reasons' chips and titles are unchanged. Critic review with screenshots; `./verify full` exit 0.

### Q-045 — Nested section labels overlap on the overview (from Q-044)
- **Status:** done 2026-12-26 (PR #69; trace: traces/2026-12-24-q045-overview-names.md). `horde-crawl` has no
  sections, so criterion 4 compares no name there; `horde-sample` was added in its place.
- **The fault (2026-11-11).** On `horde-structure`, the first nested view of a real repo, the default frame draws each
  top-level section as a tall column whose rotated label overlaps its first child's ("LHYPERSAW plug", "hh2/: compo… er
  gine"). The meter balances; the labels do not read.
- **Measured 2026-12-24** (664 × 598 px map pane, default frame): of 8 top-level sections, one name is printed over
  its child's ("HYPERSAW 1.0" and "HYPERSAW plugin") and three have no name at all (`gui3`, `reference`, `outside`:
  boxes 17 px wide and about 49 px tall, too small for their names either way up).
- **Acceptance criteria (agreed 2026-12-24, "approved"):**
  1. On the overview, every top-level section's full name is on screen: inside its box, across or turned, where it
     fits, otherwise beside the box on a leader line, as the count tabs already do.
  2. A nested section's name is drawn only where it covers no other name. Otherwise it is left to the tooltip, which
     always has the full name and count.
  3. No section name is covered by, or covers, another name, a count pill, a tab or a pin.
  4. A geometry check in `./verify fast` covers `horde-structure`, `horde-crawl` and the stress cases at overview zoom,
     in a wide pane and a 664 px one. It asserts how many names it compared (L0005), measures text at 7.2 px a
     character (L0006), and fails on today's `horde-structure`.
  5. The meter balances and every name still opens its section. Critic review with screenshots; `./verify full` exit 0.
- **Out of scope:** the section layout itself (columns that leave more than half the pane empty).

### Q-048 — A full run on HORDE, as a demo (Julian, 2026-12-24)
- **Status:** built and merged 2026-12-26 at horde e013f9ba; q4's regrouping is Q-053 (trace:
  traces/2026-12-26-q048-horde-demo.md; walkthrough: docs/horde-demo.html). P3's Layer-E clause is measured: the fresh session
  proposed the legacy / horde 2 split unprompted. One run, and HORDE's README.md:15 states it in bold, so it is weak evidence.
- **Answered (q4, Julian, 2026-12-28: "yes to both"):** the checks go under the product they test, with a small section for the checks
  that guard the repository. Built as Q-053.
- Julian: "When can we try a full run, where you field a dialogue with
  the horde chief to demo the whole process?"
- **What can run today:** Crawl, Structure and Dialogue. Audit, Explain and the re-run diff are not built (P4 to P6); the
  viewer shows them with sample data only, and the demo says so instead of showing samples as HORDE's.
- **Ready:** HORDE's config is merged (its PR 1604, 2026-12-24). It does not wait for HORDE to remove `h2/`: the demo is
  its own snapshot, so `horde-crawl` and its gates stay where Q-046 leaves them.
- **Acceptance criteria (agreed 2026-12-26, "approved, start the HORDE demo"):**
  1. **Crawl:** HORDE's main at a named commit, with HORDE's own config, into a new snapshot `horde-demo`; its gate report is
     committed beside it, red gates included and explained, as for `horde-structure`.
  2. **Structure:** a fresh-context session composes the view, told only the skill's instructions, not ROADMAP or earlier
     views. What it proposes unprompted is recorded: this is P3's Layer-E measurement, left unmeasured by Q-044.
  3. **Dialogue:** what it cannot decide goes to HORDE's resident as one brief under INTEGRATIONS.md; questions marked
     Julian's come to Julian in one message. Answers enter by Q-044's provenance rule, and `loupe-check` passes after.
  4. **Shown:** the Testbench opens the finished map with its dialogue; a short page walks through the run stage by stage
     (time taken, questions, answers, what each answer changed), and names the three stages not built.
  5. Every edge accounted for at every zoom; `./verify full` exit 0; a trace lists what a user would have had to do by hand,
     which is the work list for P3's skill.
- **Out of scope:** Audit, Explain and re-run on real data; the packaged skill.

### Q-049 — Section names missing just above the overview (from Q-045)
- **Status:** open (2026-12-24). `horde-sample` opens at structure zoom just above the overview limit, where a header band
  is under 15 px high, so no section on it shows a name. Q-045 covers the overview only.
- **Acceptance criteria:** folded into Q-051.

### Q-051 — Every visible box has a visible label (Julian, 2026-12-26; takes in Q-049)
- **Status:** done (merged in PR #73, 2026-12-28). Plan approved by Julian 2026-12-28 (full names always, inside or on a
  pointer line; a file count where files are too small to read). Critic: three passes asked for rework, the fourth (e7fef5d) accepted.
  `tools/names.test.mjs` joined `./verify fast` (Julian, 2026-12-28). Julian: "Can we make it so each visible box always has a visible
  label even if they need to be connected to pointer lines and moved away from the diagram surface?"
- **Measured 2026-12-26 on `horde-demo`** (1440 × 900 pane, 75 sections): at the opening view 19 names are whole, 36 cut short and 20
  missing; at 33% and 36% zoom all 75 are missing (Q-049); at 100%, 6 are cut. With a section isolated, its input and output boxes
  have no name at the fitted zoom.
- **Criteria (draft):**
  1. Every section box and every input or output box on screen shows its full name, at every zoom: inside where it fits, otherwise
     in the margin beside the map, tied to its box by a pointer line. Pointer lines do not cross each other or a name.
  2. A file box is never drawn blank. Where files are too small for a readable name they are not drawn one by one: their section
     shows their number, as the overview does now. A shortened file name keeps its full name in the tooltip.
  3. No line, pill, count or pin covers a name.
  4. Pointing at a name lights its box, and the reverse. Clicking a name does what clicking its box does.
  5. A geometry check in `./verify fast` over every snapshot, whole and isolated, at five zooms, planted to fail; the meter balances;
     critic review with screenshots; `./verify full` exit 0.
- **Not met as drafted, for Julian** (`horde-demo`, whole map fitted, 75 sections, fresh load, 2026-12-28): (a) where the map and all its
  names do not fit, the map keeps at least three quarters of its fitted size and a pill counts the names left out:

  | Window | Design | Both |
  |---|---|---|
  | 1440 x 900 | 0 | 38 |
  | 1366 x 768 | 0 | 41 |
  | 1280 x 800 | 0 | 43 |
  | 1280 x 720 | 2 | 44 |
  | 375 x 812 | 54 | 21 |

  (b) In a crowded map some pointers run behind another name or a count: at the opening 1440 x 900 view, 11 of 64 pass a name and 8 a
  count (critic, in the browser, on 10387d2); the text stays readable on top. (c) A fitted frame in a small pane takes about three times as long to draw as before.
  (d) Where the fitted map needs no column, the first drag brings one in over the map's edge (`horde-sample`, wide window). (e) A top
  name cut by a column can show its tail there, and in Both on a phone the "more names" pill can lie on a name.
- **The columns are the map's edges** when zoomed in, and zoomed out once the map is dragged to one: it is clipped between them, so what
  lies past them is off the view, as past the pane's edge. The key starts folded on a window with under 640 px for the map.

### Q-053 — The demo map's checks go under the product they test (from Q-048, q4)
- **Status:** built on `p3/q053-checks-by-product`; done when that merges. From Julian's answer to q4 (2026-12-28, "yes to both").
- **Acceptance criteria** (the lead's wording of that answer):
  1. On `horde-demo` the checks sit under the legacy plugin or horde 2, whichever they test; a small section keeps those that guard the
     repository. No file is lost or homed twice, and the meter balances.
  2. The answer is in `dialogue.json` with Julian's words. It covers the split only (5 sections); where each group went is the agent's,
     proposed.
  3. A test finds a check placed under a product it does not reach, and catches a planted one. Limit: it judges by what the crawl saw, so
     213 of the 338 checks under the two products are judged; the rest, and Repository checks, are placed by reading, not proved.
  4. Every new or changed claim is tested against HORDE at e013f9ba by an independent critic. `./verify full` exit 0; a trace.
- **Result:** 198 items under the legacy plugin, 140 under horde 2, 60 in Repository checks. 24 went to Design labs, since
  most test, serve or feed the lab pages, which are neither product nor repository (agreed by Julian, 2027-01-01). A few helpers serve both products (`scenario_floor.h`,
  `rtsan_check.py`) and sit with one of them.

### Q-052 — Lines in an overfull gap merge into one counted line (from Q-050)
- **Status:** done (PR 74, merged 2027-01-01). Criteria agreed by Julian 2026-12-28 ("yes to both, start the
  crowded lines"). `tools/merged.test.mjs` is in `./verify fast` (Julian, 2026-12-30).
- **The fault.** On `horde-demo`, the whole map at 100%, about 1,000 of 1,932 lines run under 1 px from another, so crowded gaps read
  as grey walls and no line can be followed or clicked.
- **Criteria (agreed 2026-12-28):**
  1. Where a gap cannot hold its lines at a readable distance, they are drawn as one line with a count for that stretch, and part
     again after it. Elsewhere lines stay separate.
  2. Nothing is hidden: the count is exact, a click lists the edges, the meter counts each edge once, and hovering or selecting an
     edge shows its own way through the merged stretch.
  3. Edges of different provenance or kind are never merged silently: the merged line shows which it holds.
  4. On every snapshot no two separate lines run closer than the readable distance along a shared gap; the merged line and its count
     keep off files, names and other counts.
  5. The drawing time of a new zoom level does not grow. No existing test weakened; planted faults caught; `./verify full` green;
     an independent critic with screenshots; a trace.
- **Readable distance:** 5 px between two lines side by side, the lead's choice.
- **Limits, for Julian** (the HORDE maps; the test covers 127 frames, a sweep by hand 75 zoom levels on each of two maps):
  (a) Criterion 1: about 3 in 4 shared lines in view show their count; the rest have no clear spot and say it on hover or a click. On
  the raw crawl, which has no sections, about 1 in 3 do.
  (b) Criterion 3: the stripes are the map's line colours, and some kinds share one (import and include; config and data), so a mix of
  those is not striped. The words are in the tooltip. Mixed provenance shows the least trusted dash, as bundles do (Q-040).
  (c) Criterion 4: no two routed lines run closer than 5 px for 30 px or more; shorter bits, where a line lands on its file, are not
  looked at. Not counted among the lines: bus rails, taps and collector bars, and lines that met no file and so are not routed (the
  critic found 16 such pairs on `horde-demo` at 60%, up to 81 px).
  (d) Criterion 4: a shared line can cross a section's name or file count (7 of 58 on `horde-demo` at 45%, critic's estimate). Lines did before.
  (e) Criterion 5: a new zoom level draws faster than before, about the same at 45%; dragging the map takes about 25 ms more per redraw (120 against 95).
  (f) A selected shared line is let go when the zoom changes, since which lines are shared depends on the zoom.
  (g) A line can take small jogs, of 5 px at most, onto and off a shared line. Which lines share can differ a little with where the map was when
  a zoom level was first drawn (710 of 3,254 edges at one zoom, critic); dragging never changes it.
  (h) At one of 150 zooms swept, two shared lines still touch the same few pixels; each count there is right.

### Q-050 — The layout stacks nested sections in one column (from Q-048)
- **Status:** done (built 2026-12-26; criteria agreed by Julian 2026-12-28; merged to main in PR #72, 2026-12-28). The critic's findings were fixed; the fixes had no
  second critic pass. Julian, on the demo map: "I don't like how vertical everything is"; on the prototype: "yes, fix the preset bus
  and the crossing lines".
- **Criteria (agreed 2026-12-28):**
  1. Subsections, and files in a nested section, pack side by side, aiming for twice as wide as tall; none overlap or leave their
     section, on every snapshot, folded, unfolded, collapsed or isolated.
  2. On `horde-demo` no top-level section with subsections is taller than wide, save where a shared bus keeps files in one column.
  3. A bus wholly inside one section runs across the top of its files, and they fill a grid under it. Factory presets and Legacy
     plugin are wider than tall; the bus's name covers no count.
  4. Zoomed in, no line, rail, bus tap, bus exit or collector bar is drawn through a file, on every snapshot, whole and with each
     section isolated, and on `horde-demo` with sections folded, unfolded or collapsed. A line keeps its way when the map is panned.
     Every edge stays accounted for, and fewer than 1 line in 100 is hidden for most of its length under others.
  5. No existing test is weakened. `./verify full` green; an independent critic with screenshots; a trace.
- **Julian (2026-12-28):** lines in a gap too full to show them apart merge into one counted line, as its own item: Q-052.
- **Left out:** the overview's thick lines still cross section names' boxes (Q-034's drawing). A section whose files feed a bus shared
  with other sections stays in one column (Core-by-core checks), as does a top-level section with no subsections.
- **The fault.** A section's children stack in a single column, so on `horde-demo` the overview is a set of thin columns, the
  largest running off the pane, with more than half of the pane empty. Isolating a section does the same. The names can be read
  (Q-045); the shape of the project cannot. Q-045 left the layout out of scope.

### Q-041 — Draw the gaps in HORDE's declaration (dropped)
- **Status:** dropped 2026-11-03. Julian, through HORDE's session: "No Loupe gaps for now, tell them it reads right"
  (`integrations/hypersaw/notice-engine-structure-closed.md`, seq 5, which closes the thread). HORDE's gaps stay undrawn. If
  HORDE ever declares them, a new thread opens it.

### Q-039 — The five declared edge kinds in their own colours in Flow and Design (from Q-038)
- **Status:** open (2026-11-02). `SPEC.slot.kind` in render.js has no slot for control, event, modulation or observation, so
  in Flow and Design all four fall to the same colour while the key lists them as four kinds. The Signal path view has a
  proposed mapping (`DECLARED_EDGE_SLOT` in spine.js), still awaiting the design review. Also the glyphs of those kinds.
- **Acceptance criteria:** to be agreed with Julian with the design review: one mapping shared by the views, read from the
  edge spec block; no change to any crawl's colours; a render test planted to fail; a screenshot critic pass.

### Q-030 — A matrix lens for dense sections (ADR 0029, second half; P2 gate)
- **Status:** done 2026-10-29 (PR #45, merged 2026-10-30; trace: traces/2026-10-29-q030-matrix.md). Julian, 2026-10-27: required before v1.
- **Julian (poll, 2026-10-29):** opened from a section (its menu or panel: "Matrix"; a second section makes a pair); the
  map swaps to the matrix with Back, like isolate. A cell holding several edges shows one mark per edge, side by side,
  each in its kind colour and provenance dash; past 3, a count. A click lists them.
- **Acceptance criteria (agreed by poll, 2026-10-29):** 1. for one section or a pair, rows and columns are files and
  cells are edges with their provenance, lossless by construction (every edge between them in exactly one cell, counted
  by the meter); 2. node-link stays the default and the path view; 3. a render test of the partition, and a screenshot
  critic pass; 4. stress-test checks planted to fail, on HORDE's dense section and a stress case; 5. a cell opens to
  exactly its edges (ADR 0029).
- **Julian (poll, 2026-10-29), after the critic (REWORK):** a cell too small to show its marks' provenance dash shows its
  count instead (folded, still opens); zoomed in, the marks return. The matrix honours the re-run diff (heads marked, the
  outside chip says how many differ) and the legend's kind toggles; the lens does not apply (its control hides and the
  matrix bar says so). The matrix's visual values join Q-036 with the tally's.

### Q-031 — Flow and Design side by side (ADR 0030; P2 gate)
- **Status:** done 2026-10-30 (PR #46, merged 2026-10-30; trace: traces/2026-10-30-q031-side-by-side.md). Julian, 2026-10-27: required before v1.
- **Julian (poll, 2026-10-30):** a fourth view button, Both (Flow · Design · Both · How it works): Flow left, Design
  right, a draggable divider, stacked on a phone. Each pane keeps its own zoom and pan; a selection pans the other pane to
  it (its zoom unchanged), hover only highlights. One meter per pane. Lens, isolate, matrix, collapse and section moves
  touch the Design pane only: Flow stays canonical (0006). A stage click while in Both stays in Both.
- **Acceptance criteria (agreed by poll, 2026-10-30):** 1. a Both view, Flow left and Design right with a draggable
  divider, stacked on a phone; Flow and Design alone keep the transition; 2. selection and hover shared: a selection made
  in either pane or the panel is marked in both, and a pane whose frame does not show it pans to it at its own zoom;
  3. one meter per pane, each conserve() over that pane's own frame, the header showing the worse; a test renders both
  panes on every committed example and stress case, each balanced, and Flow is canonical: with lens, isolate, collapse,
  matrix and moved sections set, the Flow pane draws byte-identically to a render without them; 4. plants each fail a
  check; a screenshot critic pass.
- **Julian (poll, 2026-10-30), after the critic (REWORK):** a follow also zooms a pane in when the selection is drawn too
  small to read there (under 12 px, to 22 px, never past the fit cap); the pane clicked in never moves. A stand-in holding
  the selection (not being it) is marked with a dashed accent outline (token `dash-holds`); a selected element keeps its
  solid one. Hover highlights drawn elements only; only a selection marks stand-ins. Criterion 2's "a selection" means a
  file, an edge or an element; a list (holds, bundle, the lens's outside box) belongs to the pane it was opened in.

### Q-004 — Prototype v5: fix the v4 review findings (in-house since 0022)
- **Status:** open; worklist `docs/design-review-v4.md`
- **Scope:** `design/`
- **Acceptance criteria:** 1. B1 to B3 of the review fixed; 2. on every `schema/examples/*` snapshot the meter
  balances AND every node and edge counted as placed or drawn has a drawn element (to be checked by the P2
  render gate, not by eye); 3. addenda v2.2 and v2.3 items drawn.
- **Out of scope:** layout engine (P2).

### Q-005 — Schemas for audit, dialogue, explain and re-run diff
- **Status:** open
- **Scope:** `schema/`, `docs/graph-schema.md` (human gate: schema change)
- **Acceptance criteria:** 1. JSON Schemas covering every field `design/prototype/snapshots/horde-sample/stages.sample.json`
  and `diff.sample.json` use; 2. both stand-ins validate; 3. loupe-check validates them when present.

### Q-006 — Schema 0.3: `settings.offsets` (0020)
- **Status:** folded into Q-010 (2026-10-11); done with it (overlap check in the viewer meter, see Q-010)
- **Scope:** `schema/view.schema.json`, `tools/loupe-check.mjs`, mutation tests
- **Acceptance criteria:** 1. `settings.offsets` in the view schema; 2. loupe-check refuses offsets that make two
  top-level sections overlap, proven by a new mutation case; 3. ships together with 0019's `lens` if accepted.

### Q-007 — Generate `design/tokens.css` from `tokens.json`
- **Status:** open
- **Scope:** `tools/`, `design/tokens.css` (generated), `verify`
- **Acceptance criteria:** 1. a deterministic generator emits every `--loupe-<name>`, `--loupe-type-<name>`,
  `--loupe-tracking-<name>`, `--loupe-font-ui`, `--loupe-font-mono`; 2. no network import: local font files or a
  system fallback; 3. `./verify fast` fails if the committed `tokens.css` differs from the generator's output.

### Q-008 — Regenerate the prototype snapshots at schema 0.2
- **Status:** open
- **Scope:** `design/prototype/snapshots/` (generated copies)
- **Acceptance criteria:** 1. `horde-sample` equals `schema/examples/horde-sample/`; 2. `loops-synthetic` rebound to
  its graph hash; 3. `./verify fast` runs loupe-check on both.

## Open questions (blocking — ask Julian)


- **Name.** "Loupe" is a working name; the repo is already `Julian-B-Smith/loupe` (public).
- **HORDE thread loupe-001:** answered 2026-10-03, accept with counter-design (ADR 0021). Ball is ours, due at P6 as a notice. Not blocking anything earlier.
- **P7:** does `prototype/` stay once `design/prototype/` exists? Deferred to the P7 gate (spinup poll, 2026-10-01).
- **0007, 0019** ratified by Julian 2026-10-17 (the autonomous audit, finding 4, noted code relied on them). Q-010's
  deferred `lens` (criterion 4) is now unblocked; it lands when lenses are written by the Structure agent (P3).

## Graduation criteria

Loupe graduates from interactive prototyping to queue work per phase when the
remaining open questions are infrastructure problems rather than judgment ones.
Judgment column today: visual grammar quality (P2/P7), Structure-agent view
quality (P3), audit-test sufficiency (P4).
