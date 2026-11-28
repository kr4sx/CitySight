# Planner layout regression

The screenshots show the real Siam–Chula stored acquisition in Chromium, with the Map Display panel open. Both runs submitted a 100% target, fixed existing bins, a 150 m straight-line radius, a limit of 100 new bins and a THB 1,500,000 spending limit. Installation cost was THB 7,500 per site.

## Before

At `ae94379`, the planner wrapper took the height of its parent. Its work row could shrink below the combined metrics, controls and map minimum height. The Layout section began at the end of the wrapper while the absolutely positioned MapLibre canvas continued painting below that boundary. Turning on additional controls and zooming increased the overlap. The objective selector split a 273 px control into two 136.5 px options with a fixed 32 px height. “Maximise coverage” required two lines and protruded 4.5 px outside its button at normal desktop zoom.

## Correction

The planner uses a content-sized grid row with an explicitly sized, clipped map viewport. Additional metrics and map tools push the table down. The desktop settings column scrolls inside this row and keeps its generation action accessible. On narrow screens the map and settings flow vertically. Objective options have equal dimensions and use two lines of controls when the sidebar cannot fit both labels side by side.

## Reproduction

Use an isolated production build and a Chromium installation with Playwright Core. For the original revision set `CITYSIGHT_LAYOUT_BASELINE=1` to record the failures. The corrected build asserts the results. Setting `NODE_USE_ENV_PROXY=1` lets the harness retrieve public basemap tiles through the environment's configured HTTPS proxy.

```sh
BINSIGHT_URL=http://127.0.0.1:3000 node tests/frontend/e2e/planner-bounds.cjs
```

The test measures label line boxes and document, sidebar and main-content bounds, scrolls the generated layout into view, and hit-tests visible table cells in each column. It changes actual browser zoom through a temporary Chromium profile. It also opens the demand controls, scrolls to the last slider, checks the generation action and switches to a different genuine study rectangle.
