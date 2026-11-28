# Pilot map framing, marker selection and relocation

Chromium exercised two local production builds using the genuine stored Siam–Chula snapshot. Each run opened Optimisation with an empty browser workspace. The experiment requested 100% straight-line modelled coverage with a maximum of 100 new bins, a 1,500,000 THB budget and the existing bins fixed.

| Measurement | Earlier preview source `ae94379` | Corrected source `15260e7` |
| --- | ---: | ---: |
| Study-area width / canvas width after shrinking from 1440 to 390 px | 175.3% | 92.3% |
| Study-area height / canvas height after growing to 1920 px | 80.5% | 92.3% |
| Map markers in generated layout | 67 | 54 |
| Visible marker diameter at 1440 px | 28 px | 11 px |
| Visible numbered rank text at overview zoom | 11 px | Hidden |
| Modelled coverage | 93.816743% | 93.816743% |

The earlier camera fitted the initial container, then kept the same zoom through viewport changes. Both MapLibre and a component observer handled resizing. Programmatic movement could enter the same autosave path as a user's gesture. The corrected map uses one size observer. It recalculates a geographical fit while the view is automatic. A manual pan or zoom switches to a saved camera scoped to the active study area and page. **Fit study area** clears that saved view and restores the geographical fit.

The earlier map drew every layout marker at 28 px and printed every proposed bin's rank. On the narrower desktop, the legend also covered a pair of real bins. Marker size now accounts for zoom and layout size. The legend and selected-bin inspector sit below the map. Close markers retain their exact positions and can be chosen individually from a geographic click or by keyboard.

The browser zoomed with the mouse wheel, resized the viewport, reloaded the page and verified the saved center and zoom. After refitting the camera and unlocking existing bins, it clicked the approximately 16 m pair of mapped baskets `osm:node/6206956285` and `osm:node/6206956286`, selected the former and dragged it to a free candidate returned by the genuine prepare operation. Exact server evaluation preserved its OSM identity and charged one 2,500 THB relocation. Coordinates and camera measurements are in the result files.

The corrected layout uses 49 installations plus the five existing bins. The solver's reduction in redundant installations is independent of marker rendering. Both layouts achieve the same sampled modelled coverage.

- [Earlier dense map](./before.png)
- [Corrected dense map](./after.png)
- [Selecting one of the two mapped bins](./nearby-bins.png)
- [Earlier browser measurements](./before.json)
- [Corrected browser measurements](./after.json)
- [Browser regression](../../../../tests/frontend/e2e/bin-markers.cjs)
