# 2026-12-28 · Q-052: lines in an overfull gap are drawn as one counted line

- **What:** every run of a routed line sits on a lattice of tracks 5 px apart. Where a gap has more lines than tracks they share one,
  drawn as a soft band with a count; each line keeps its own two ends. New: `design/prototype/merge.js`, `tools/merged.test.mjs`. Changed:
  `render.js` (placing, drawing, counts), `route.js` (the search's heap in flat arrays, same routes; unused `spreadTracks` removed),
  `inspect.js` and `index.html` (a click lists the edges at that place; the key).
- **Why:** Julian, 2026-12-28: "yes to both, start the crowded lines". On `horde-demo` up to 214 lines shared a gap with room for about 7.
- **The rule that keeps edges from hiding:** what is shared is read off the finished lines, not off what the placing meant to merge; and a line
  that would run within 5 px of another goes over to its place for that stretch (`joinNear`), which is clear since the other runs there.
- **Existing checks changed**, none to let a fault pass: `render.test.mjs` holds a shared line's list to each edge's whole route, and counts shared
  lines as covering others and as needing to miss files; its plant of 50 covered lines picks lines long enough for the check to look at.
  `names.test.mjs` also reads counts that stand upright.
- **What that check no longer sees:** Q-050's "hidden under others" looks at a line's own parts, many now under its 100 px. `merged.test.mjs`
  covers that ground, and joined `./verify fast` on 2026-12-30 (Julian: "yes, add the test and open the PR").

## Critic (Opus), on bdf101e: REWORK; then on 1578d53: ACCEPT with notes

| Finding | Now |
|---|---|
| At zooms between the round ones, edges lay under a shared line that did not count them (25 of 75 zooms failed on `horde-demo`) | `joinNear`; the same 75 zooms on two maps: no wrong count, 2 pairs of about 153,000 runs too close, 25 and 26 px |
| Separate lines too close for up to 396 px; the stated limit was untrue | as above; limits restated |
| Selecting a folded edge, or its file, no longer showed its way | drawn whole; tested |
| A click on a shared corner cleared the selection | passes through to the shared line: 853 of 855 points tried in the browser list something |
| Mixed kinds of one colour not said | in the line's tooltip; key and ROADMAP corrected |
| Lines cross names; tests leave out unrouted lines | stated in ROADMAP |


- **Notes of the second pass, settled after it:** two shared lines could lie on the same pixels for 2 to 5 px (places under 0.15 px apart are now
  one; tested at any length; the 75-zoom sweep on two maps still finds one such spot, `horde-structure` at 144%, and no wrong count); a floor lowered unsaid (0.7 again for all snapshots together, 0.6 for one map alone, `horde-demo` being
  0.70); the count check's margin is strict again; the pan check now claims only what it tests; small jogs and the first-draw difference are in ROADMAP.
- **Verify:** `./verify full`, 2026-12-29, on this code: exit 0, 1,068 pass lines, no fail lines, HORDE gates run (only this trace and
  ROADMAP changed after). `tools/merged.test.mjs`, not part of it: all pass on 127 frames.
- **In the gate, 2026-12-30:** the test replaced by one that fails turns `./verify fast` red (exit 1); restored, `./verify full` on 7d95aeb plus
  this change: exit 0, 1,084 pass lines, no fail lines, HORDE gates run.
