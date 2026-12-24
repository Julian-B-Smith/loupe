# q046-sibling-names — `siblings` takes exact file names; brief loupe-006; what the move really needs

- **Queue item:** Q-046 (criterion 3, and groundwork for 4 and 5).
- **What changed:** `.loupe/config.json` `siblings` accepts exact file names beside folder prefixes (crawler/dialect.ts
  `readRoleConfig`, crawler/graph.ts). A name matches one whole missing path, never a prefix or a basename. An entry with
  neither a trailing `/` nor an extension is still refused. Tests in crawler/graph.test.ts; docs/graph-schema.md.
- **Why:** Julian approved all three recommendations on 2026-12-23 (ROADMAP Q-046, "Decided by Julian"). `bank.h`,
  `pf3_chord.h` and `horde_engine.h` are spelled bare, so no prefix can name them.
- **Evidence consulted:** HORDE at 8c9521db and at origin/main 2738a3d2, read only; `tools/horde-gate.mjs --config` trials
  at both; HORDE responses 004 and 005, notice-006.
- **Alternatives rejected:** a CMake variable in `siblings` (it would label any failed include in those projects, typos
  included); inferring choc's origin from the patch step (a custom script: a guess); declaring HORDE's own five files as
  siblings (false).
- **Lost probe edges (criterion 4), read but not yet entered.** tools/horde-parity-explained.json is pinned to one commit,
  so entries wait for the move. The 15 already explained at d412a28 are still lost and need their lines re-checked at the
  new commit. The new ones, with lines at 2738a3d2:
  - tools/c2a_remainder/main.cpp → tools/engine-preview/bank.h: probe error, matched by name. CMakeLists.txt:19 there takes
    `${HORDE_ENGINE2_DIR}/tests*`, and build.sh:17 fills that by `git archive` of another repo.
  - demo_bank.cpp:13 and frames_dump.cpp:29 → engine2/core/manifest/manifest.h: the same error, build.sh:29.
  - bank.h:23 → bank_embedded.inc and preview_webview.mm:31 → preview_page.h: the crawl has both, under the text-read
    project's own build tree; the probe names them under the root's `${build}/generated/`.
  - integrations/maw/shriek-xy-lab.html, two npm "imports": markup and strings. Line 104 is a label "import…" before
    `accept=`; line 1597 is `$('#xy-import').onchange`.
  - tools/module_neutral_check.py → CMakeLists.txt: probe error. Line 55 compares a file name inside tools/rack/.
  - Seven real includes the crawler should recover, not explain: five in tools/rack/, two of bridge_ext.h.
- **Critic (Opus, on ee0a2e8): REWORK, small; all findings taken.** The crawler logic was right. Fixed: each safety
  condition (still `unknown`; not tracked) now has a test of its own, where before removing either one passed; overlapping
  entries are no longer called stale; `*`, `?` and `./` are refused in exact names; the brief's role for h2/cores/ is
  `test`, as HORDE's docs/armor/engines.json says, not `product`; two includers it missed are named. Shown by mutation:
  removing either guard now fails graph.test.
- **Verify:** `./verify full` exit 0 on this tree (all seven gates true at d412a28), before only this line was written. An earlier
  `full` failed "every scratch directory is deleted after the crawl": it counts `loupe-build-*` in the shared temp dir and
  a trial crawl was running beside it; rerun with its own TMPDIR. The final brief config was tried at 2738a3d2: every file
  has a role, no existing role changed, and only the five includes above stay unknown (that trial exits 1, as expected).
- **Open questions:** how far the text read goes for the five HORDE-owned includes (Julian); HORDE's answer to loupe-006.
