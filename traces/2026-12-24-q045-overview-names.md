# Q-045: every top-level section's name can be read on the overview

- **What:** `design/prototype/render.js` places all overview names in one pass. Top-level names come first and are always
  whole: across the box, turned down it, or in a chip beside it on a leader. A nested name is drawn only where it covers
  no other; its tooltip always has it. Count pills, tabs and re-run tallies keep off names and pins, stay on the map, and
  draw their leaders under every name. `index.html` reserves at least 40 px for a pane's meter.
- **Why:** each box drew its own name without looking at any other. On `horde-structure`, one top-level name of eight was
  printed over its child's and three were not drawn at all.
- **Evidence:** a geometry check in `tools/stress.test.mjs`, written first: 809 faults on main's code. It covers the
  stress cases, `horde-structure` (also with every section audited), `horde-sample` with its audit, tours and diff, in
  1080, 664 and half-height panes. Fourteen deliberate breaks on copies each fail it. 468 frames at structure and detail
  zoom are byte-identical to main. Looked at in the browser: light, dark, lines off, Both, 1600 px.
- **Found by looking, not by the check:** a tab under a "?" pin, a leader crossing two other boxes, "Records Docs" reading as
  one name, a tab off the map, a name under a pane's meter, "FOUNDATIONS" hanging out of a short box. Each is now checked,
  except the meter's first-draw height, which lives in the page.
- **Critic (Opus): FIX FIRST**, then fixed, and not re-reviewed. H1: re-run tallies ended up under pills in small panes.
  H2: the check claimed audit badges and tour stops but saw none; three removals passed. M2: an isolated section's name lay
  on its port headings. M3: the printed figures misled. M4: the chip now uses tokens and the section spec describes it.
- **Known limits:** `horde-crawl` has no sections, so it compares no name (criterion 4 names it; `horde-sample` was added).
  With 40 modules in the half-height pane, 28 of 40 leaders cross a box or name and 5 of 80 counts are off the map:
  printed, not gated. Names beside boxes can jump while panning. Below about 480 px of height, 40 names overlap. A count's
  leader can still pass behind a name. The leader dash `2 2` is still a literal, as on the older leaders.
- **Verify:** see ROADMAP Q-045.
