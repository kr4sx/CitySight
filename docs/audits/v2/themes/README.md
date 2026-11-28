# Theme and source verification

Chromium visited all six pages on a local production build of `9d248f7e1562c5e8b806cbaf187b888666ee9b11`. Each viewport used a fresh browser context. The suite switched to dark mode, reloaded, generated and saved a plan, opened the resulting report, exported its source CSV and returned to light mode. Both theme choices survived reload. There were no uncaught browser errors or horizontal page overflows across the twelve views.

The local application served the packaged, genuine Siam–Chula snapshot with its default resolver and optimisation API. The OSM retrieval was 13:24:57.786 UTC on 28 November 2026 and the Traffy retrieval was 13:25:15.165 UTC. The displayed inventory contained 5 mapped bins, 373 points of interest, 1,183 street ways and 32 classified complaints. All 32 complaints included an observation date. The OSM acquisition had no reported upstream epoch. External HTTPS tile requests went through the test machine’s proxy. The screenshots were captured on 28 November 2026.

| Page | 1,440 px | 390 px |
| --- | --- | --- |
| Overview | [Desktop](dark-1440-overview.jpg) | [Mobile](dark-390-overview.jpg) |
| Analysis | [Desktop](dark-1440-analysis.jpg) | [Mobile](dark-390-analysis.jpg) |
| Optimisation | [Desktop](dark-1440-optimise.jpg) | [Mobile](dark-390-optimise.jpg) |
| Scenarios | [Desktop](dark-1440-scenarios.jpg) | [Mobile](dark-390-scenarios.jpg) |
| Reports | [Desktop](dark-1440-reports.jpg) | [Mobile](dark-390-reports.jpg) |
| Data sources | [Desktop](dark-1440-data-sources.jpg) | [Mobile](dark-390-data-sources.jpg) |

Eight dark text/background token pairs were measured in each page context. The lowest ratio was 7.09:1. Print uses paper colours. A later patch aligns the Analysis basket and walking-street legend swatches with the rendered dark map layers. [Contrast measurements](contrast.json)

Run `tests/frontend/e2e/theme.cjs` with Playwright Core on Node's module path, a Chromium binary and `BINSIGHT_URL` set to the test deployment. The script supports a private preview's ephemeral automation credential via `CITY_CHECK_ACCESS` when `CITYSIGHT_BROWSER_PROXY=1` is set. Origin forwarding must be restricted to the authorised preview by the calling operator.
