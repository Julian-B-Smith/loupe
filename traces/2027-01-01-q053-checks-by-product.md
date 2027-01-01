# 2027-01-01 · Q-053: the demo map's checks go under the product they test

- **What:** on `horde-demo` the one section of 422 checks is split: 198 items under the legacy plugin, 140 under horde 2, 24 with the
  design labs, 60 in Repository checks. Julian's answer to q4 is in `dialogue.json`. The walkthrough and its picture are redrawn.
- **Why:** Julian, 2026-12-28: "yes to both". HORDE asked for the same (response-007): a product's checks leave with it.
- **Who decided what:** Julian the split (5 sections); the lead where each group went (16 sections, `agentElements`, proposed).
- **How placed:** by what each file reaches in the crawl, then by file headers at e013f9ba where the crawl is silent or reaches both.
- **Tests:** `dialogue.test.mjs` finds a check under a product it does not reach, and catches a planted one; its plant of an unanswered
  edit moved from `sec:checks`, which q4 changed, to `sec:records`. `merged.test.mjs` compares lines with files as drawn, to 0.1 px: on the
  new layout a line ending on a file's edge (1067.85, drawn at 1067.9) read as crossing it. Same tolerance; a crossing of 1 px is planted.

## Critic (Opus), on 2d7ecce: REWORK, small. Fixed after it

| Finding | Now |
|---|---|
| "The only thread-race test" is false: the preview's and the rack's tests race a second thread | "The only ThreadSanitizer run" |
| "Everything that tests horde 2" is false: the rack's, preview's and engine2's own test programs sit with their code | said so; "everything" dropped for both |
| Three checks of horde 2 alone sat in Repository checks | moved under horde 2 |
| The placement test missed targets that reach a product only through their sources, and did not say what it cannot judge | fixed; it prints the count |
| `gen_random_roles_data.py` feeds a lab page; `clap_wrapper_patch_check.py` covers both products; smaller wording | moved; said in the claims |

Second pass, on 397ed89: ACCEPT with notes. The test's printed count overstated what it judges: now 213 of 338. Left as it is: three lists
in the test tables (`engines.json`, `feature_tests.tsv`, a soak report) are about one product; the section's claim fits them.

- **Verify:** `./verify full`, 2027-01-01, on 397ed89 plus that count: exit 0, 1,088 pass lines, no fail lines, HORDE gates run (only this
  trace changed after).
