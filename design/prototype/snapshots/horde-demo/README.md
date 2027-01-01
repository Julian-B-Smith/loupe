# horde-demo: the full run of Q-048

HORDE at e013f9ba (2026-12-24), crawled on HORDE's own `.loupe/config.json`, composed by a fresh-context session, with its
questions put to HORDE's session (brief loupe-007). A demo snapshot: `horde-crawl` stays the gated crawl.

| File | What |
| --- | --- |
| `graph.json`, `gate.json`, `parity.json` | The crawl and its gate report, as `tools/horde-gate.mjs` wrote them |
| `view.json`, `overlay.json` | The map now: the checks are grouped by product, as Julian answered q4 (Q-053) |
| `handed-back.view.json` | The view as the Structure session returned it, and as the brief described it |
| `baseline.view.json`, `baseline.overlay.json` | That map after a critic's corrections (13 claims reworded, 17 members moved, the band removed), before any answer |
| `dialogue.json` | What it proposed and asked, who answered, and what each answer changed |

## The red gate: `probeParity`

Five of six gates pass. This one compares the crawl with the old regex probe, and the probe has 23 edges the crawl does not. The
gate only accepts reasons pinned to `horde-crawl`'s commit, so it stays red here. Each reason, read at e013f9ba:

| Edges | Reason |
| --- | --- |
| 9 imports or references read from comments and strings: `h2/harness/harness.mjs` (1), `tools/labharness/sandbox_check.mjs` (4), `tools/labharness/sandboxed_node.mjs` (2, line 34), `integrations/maw/shriek-xy-lab.html` (2, lines 104 and 1597) | Probe error: the text is not an import |
| 1 write, `sandbox_check.mjs` to `tools/registry_decl.py` | Probe error: it writes a stub in a scratch fixture |
| 3 uses of `index.html`: `tools/gen_lab_index.py` (2, lines 116 and 240), `tools/h2_ab.mjs` (1) | Probe error: another folder's `index.html`, not the root one |
| 3 includes matched by name: `tools/c2a_remainder/main.cpp` to `bank.h`, `demo_bank.cpp:13` and `frames_dump.cpp:29` to `manifest/manifest.h` | Probe error: the build takes these from the engine export, another repository |
| 2 generated files: `bank.h:23` to `bank_embedded.inc`, `preview_webview.mm:31` to `preview_page.h` | The crawl has both edges, under the preview project's own build folder |
| 1 embed, `src/gui/gui.html` | Only with `HYPERSAW_GUI2=OFF` (`CMakeLists.txt:143-147`); the declared build embeds `gui2.html` |
| 1 `tools/module_neutral_check.py:55` to `CMakeLists.txt` | Probe error: it compares a file name inside `tools/rack/` |
| 3 uses of the root `CMakeLists.txt`: `build_flags_check.py:143`, `test_identity_check.py:75`, `weakening_check.py:165` | **Missed by the crawl, and real.** The name is held in a constant or a list, which the crawl does not follow |
