# Planner layout regression

The screenshots show the real Siam–Chula stored acquisition in Chromium, with the Map Display panel open. Both runs submitted a 100% target, fixed existing bins, a 150 m straight-line radius, a limit of 100 new bins and a THB 1,500,000 spending limit. Installation cost was THB 7,500 per site.

## Before

At `ae94379`, the planner wrapper took the height of its parent. Its work row could shrink below the combined metrics, controls and map minimum height. The Layout section began at the end of the wrapper while the absolutely positioned MapLibre canvas continued painting below that boundary. Turning on additional controls and zooming increased the overlap. The objective selector split a 273 px control into two 136.5 px options with a fixed 32 px height. “Maximise coverage” required two lines and protruded 4.5 px outside its button at normal desktop zoom.

## Correction

The planner uses a content-sized grid row with an explicitly sized, clipped map viewport. Additional metrics and map tools push the table down. The desktop settings column scrolls inside this row and keeps its generation action accessible. On narrow screens the map and settings flow vertically. Objective options have equal dimensions and use two lines of controls when the sidebar cannot fit both labels side by side.

## Screenshots

| Interaction | Original | Corrected |
| --- | --- | --- |
| Scroll the generated Layout heading to mid-screen at 1280 × 720 | [The map occupies the covered, exclusive, cost, checks and position columns](before-boundary-1280-1.jpg) | [The map ends above the first row](after-boundary-1280-1.jpg) |
| Return to the objective controls at 1280 × 720 | [The second word protrudes below the option](before-objective-1280-1.jpg) | [Both labels occupy their own equal-height option](after-objective-1280-1.jpg) |
| Scroll on the same 1280 × 720 browser at 125% native zoom | [The work pane overlaps the table](before-boundary-1280-1.25.jpg) | [The table remains below the work pane](after-boundary-1280-1.25.jpg) |

## Measurements

These are local production builds of `ae943790a6c88090020f164d08621bcf5c3a5d33` and `15260e7c9ab6af6986e9772491440e840c535889`, using Chromium 156.0.8078.79 and real vector tiles. Values are CSS pixels. The table counts rows where the map actually intercepted at least one visible cell, including the header.

| Browser viewport | Native zoom | Before overlap | Rows occluded before | After overlap | Rows occluded after |
| --- | --- | ---: | ---: | ---: | ---: |
| 1024 × 768 | 100% | 642.62 | 6 | 0.00 | 0 |
| 1280 × 720 | 100% | 396.00 | 10 | 0.00 | 0 |
| 1440 × 900 | 100% | 102.50 | 2 | 0.00 | 0 |
| 1920 × 1080 | 100% | 0.38 | 0 | 0.00 | 0 |
| 390 × 844 | 100% | 0.00 | 0 | 0.00 | 0 |
| 430 × 932 | 100% | 0.00 | 0 | 0.00 | 0 |
| 1280 × 720 | 125% | 833.23 | 0 | 0.00 | 0 |
| 1440 × 900 | 150% | 0.00 | 0 | 0.00 | 0 |
| 1280 × 720 | 80% | 88.61 | 1 | 0.00 | 0 |

All nine corrected sizes had equal-width, equal-height objective options, one line per objective, zero clipped segmented options, and zero unintended document or main-content horizontal overflow. At 1280 × 720 each objective was 273 px wide and 34.39 px high. Switching to the genuine 155-observation subrectangle `[100.53,13.74,100.537,13.747]` changed overlap from 172.375 px to zero. The last settings slider and the Generate action both remained reachable. The [before](before-bounds.json) and [after](after-bounds.json) records retain fractional measurements.

The original engine recommended 62 new bins alongside five existing bins at THB 465,000. The corrected engine recommended 49 new bins alongside the same five at THB 367,500. Both layouts covered 93.81674319723712% of modelled demand in this scenario.

A subsequent local production build of the frozen release `6759a68bc5b32d43cb6e34c95e4f1d08af722cc8` passed the 1280 × 720 geometry and area-switch checks again. At 390 px the 640 px table occupied a 358 px keyboard-focusable viewport. Pressing Right Arrow scrolled it 40 px while focus stayed in the named table region. [Recorded interaction](final-keyboard-and-area.json)

## Reproduction

Use an isolated production build and a Chromium installation with Playwright Core. For the original revision set `CITYSIGHT_LAYOUT_BASELINE=1` to record the failures. The corrected build asserts the results. Setting `NODE_USE_ENV_PROXY=1` lets the harness retrieve public basemap tiles through the environment's configured HTTPS proxy.

```sh
BINSIGHT_URL=http://127.0.0.1:3000 node tests/frontend/e2e/planner-bounds.cjs
```

The test measures label line boxes and document, sidebar and main-content bounds, scrolls the generated layout into view, and hit-tests visible table cells in each column. It changes actual browser zoom through a temporary Chromium profile. It also opens the demand controls, scrolls to the last slider, checks the generation action and switches to a different genuine study rectangle.
