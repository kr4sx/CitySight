# Analysis map stability and navigation

Two isolated production builds used the same genuine Siam–Chula snapshot and real MapLibre 6.20.0. The first checkout used the original V2 branch at `ae943790a6c88090020f164d08621bcf5c3a5d33`. The second added the corrected map code and camera controls published at `b81092b`. Both used a fresh Chromium context with a 1,440 × 960 px viewport, the same pointer and wheel sequence and a 390 × 844 px touch check. The browser instrumented the actual map's source, layer, style, camera and render events without substituting data or tiles.

**Observed causes.** Changing the visibility of a single point class changed a layer specification array, which triggered React effect cleanup for every layer in that group. This discarded previously decoded GeoJSON before rebuilding the worker source. Toggling streets also recreated the installation-exclusion and point layers. The fixed version changes the affected layout or paint properties, and calls setData only when the geometry actually changes. The passive Analysis legend intercepted mouse input. In the before screenshot the test drag selected the legend text and left the camera stationary. The corrected legend lets the map receive that drag. Interactive inspectors and map controls retain their own pointer targets.

A deliberate change of basemap previously rebuilt the entire MapLibre style. Three successive style changes produced rendered frames without the application overlays. A style transform now carries the existing application sources and layer ordering into the next style. The map keeps the same geographic image and updates that image when the demand surface changes. Raster cache identity includes the study coordinates even when two areas have identical cell IDs and demand values. An independently arriving classic baseline no longer restarts a completed V2 demand read. A single size observer owns framing, and user gestures and camera restoration follow a separate path from an automatic fit.

The test first dragged an exposed map pixel and zoomed using the wheel. On Analysis it also dragged across the legend, hid and restored food points and streets, decreased opacity twice and changed bandwidth from 75 to 80 m. It checked that the resulting image URL changed, that the manually selected camera pose survived all updates, and that the map stayed visible. Three deliberate basemap changes followed. Both desktop and emulated touch input moved the geographical camera. Overview, Optimisation and the classic fallback each passed real pan and zoom gestures. The empty Scenarios and Reports pages and Data Sources rendered without a map canvas.

[Before screenshot](analysis-before.png) · [After screenshot](analysis-after.png) · [Before trace](before.json) · [After trace](after.json)

## Map render observations

| Observation | Before | Corrected |
| --- | ---: | ---: |
| Map instances on Analysis | 1 | 1 |
| Sources removed / added during controls | 8 / 8 | 0 / 0 |
| Layers removed / added during controls | 32 / 32 | 0 / 0 |
| Image updates for a changed bandwidth | 1 | 1 |
| Rendered frames with overlay layers absent during three style changes | 2 | 0 |
| Unexpected camera changes after adjusting controls | 0 | 0 |
| Longitude change from dragging the passive legend | 0° | 0.000832° |
| Longitude change from a touch drag | 0.000768° | 0.000768° |

Raster alignment, targeted layer updates and gesture handling can be reproduced with `tests/frontend/e2e/map-stability.cjs`. The control sequence took 3.08 s before and 9.51 s after in these separate desktop runs. A second probe alternated the builds and measured the interval from the food checkbox change until MapLibre rendered with the requested visibility and a ready point source. Eight events per build had medians of 2,704 ms before and 2,854 ms after. The corrected samples ranged from 194 to 7,200 ms on this shared machine with software rendering. The traces establish the reduction in source churn and dropped overlays. Input-to-render latency remains variable in this environment. [Paired samples](toggle.json) · [Reproduction script](../../../../tests/performance/map-layer-toggle.cjs)

## Walking edits and comparison

Two local production servers handled the same versioned genuine Siam–Chula snapshot (`51e5229e0b182d256f8c465ef4d2a56ef914eb177a91f6fd75958698e54495b9`), with 410 observations and 1,183 street ways. The comparison used the original V2 checkout above and the consolidated correction at `15260e7c9ab6af6986e9772491440e840c535889`. The scenario retained the existing bins, capped installations at eight with a THB 60,000 budget and used pedestrian routing with 35 m maximum snapping, 150 m service radius and 75 m Gaussian bandwidth. The manual edit moved the first proposed installation to another eligible candidate. Each server completed six rounds, alternating build order. The times include HTTP and response decoding. Five measurements following the first round contributed to each median.

| HTTP operation | Request bytes | Before median | Corrected median |
| --- | ---: | ---: | ---: |
| Generate using walking routes | 427 | 695 ms | 1,073 ms |
| Evaluate the exact manual edit | 1,380 | 668 ms | 405 ms |
| Compare generated and edited alternatives | 2,386 | 764 ms | 882 ms |

All 36 responses were feasible and matched across builds on evaluated identities, exact coordinates, cost and coverage for each operation. The original and edited layouts covered 25.7145% and 25.5540% of modelled demand respectively. The measurements record slower median generation and comparison and faster manual evaluation under concurrent load. [HTTP measurements, inputs and hashes](walking.json) · [Reproduction script](../../../../tests/performance/corrected-walking.mjs)

## Existing browser regressions

Chromium passed all 16 normal V2 planner tests on the consolidated `15260e7c9ab6af6986e9772491440e840c535889` production build. These exercised pointer-based drag and snapping, illegal placements, exact evaluation, undo and redo, stale replies and retry, positive and negative painting, weights, bandwidth, walking routes, policy changes, scenario comparison and CSV export. An independent production build from the same commit with the placement and walking recommendation holds enabled passed all 13 application tests, including the classic planner, all six routes, loading and retry, report export, source provenance, map controls, mobile attribution and keyboard navigation. Both suites used the repository's labelled synthetic browser fixtures with actual local optimisation routes. The genuine Siam–Chula evidence is reported above. [Planner results](v2-planner-fixtures.json) · [Application and fallback results](held-app-fixtures.json)
