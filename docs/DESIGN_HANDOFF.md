# CitySight design handoff

Codex 2 and Claude can review the complete redesign on `feat/premium-dashboard-redesign`. The first commit publishes the brand and Overview independently. The remaining commits refine the other five pages and address issues found during browser inspection.

| Revision | SHA |
| --- | --- |
| Integration base, including Claude’s frontend milestone | `634fa6fc6c07825ee30f8fc24d3c326b24ac8491` |
| Brand and Overview milestone | `5f2b28b38dab57a8a58faafc3c9a71f8a9e0eda1` |
| Final application implementation tested for this handoff | `0724506a2c51d8c09f81aded4aa0a3f0f7029a89` |

## Dashboard and identity

Overview places the study context and planner action above an illustrated header. Four indicators lead into the interactive map. Its legend sits outside the canvas so the user can inspect bins and heat beneath it. The adjoining ring divides baseline demand into covered and uncovered shares. The lower section distinguishes raw activity counts from weighted, modelled demand and links to the source records. A failed source read has an unavailable state of its own.

| Browser viewport | Integrated application | Redesigned Overview |
| --- | --- | --- |
| Desktop · 1440 × 900 | [Before](design/screenshots/before-desktop.jpg) | [After](design/screenshots/after-desktop.jpg) |
| Laptop · 1280 × 800 | [Before](design/screenshots/before-laptop.jpg) | [After](design/screenshots/after-laptop.jpg) |
| Tablet · 768 × 1024 | [Before](design/screenshots/before-tablet.jpg) | [After](design/screenshots/after-tablet.jpg) |
| Mobile · 390 × 844 | [Before](design/screenshots/before-mobile.jpg) | [After](design/screenshots/after-mobile.jpg) |

![Redesigned CitySight Overview using a partial OSM pilot snapshot](design/screenshots/after-desktop.jpg)

The skyline, pin, curved landscape and outlined Inter lettering are scalable SVGs. Light and dark lockups, compact marks, the application icon and favicon are in [public/brand](../public/brand). The social image and mobile home-screen icon include raster variants. The promenade is an AI-generated editorial illustration. Only the map represents the selected geography.

| Design element | Implementation |
| --- | --- |
| Primary navigation and actions | Forest `#0F4D3C` and deeper forest surfaces |
| Highlights and comparison charts | Sage `#2E7D65` and leaf `#A8C97A` |
| Canvas and dividers | Ivory `#F7F6EE` and stone `#E5E5DF` |
| Editorial titles | Locally served Playfair Display |
| Controls, report tables and metrics | Locally served Inter with tabular numbers |

## Page-level changes

| Page | What to review | Evidence |
| --- | --- | --- |
| Overview | Responsive shell, data modes, map legend, KPI availability, coverage, source freshness and loading or failure states | [Loading](design/screenshots/loading.jpg) · [Unavailable store](design/screenshots/store-unavailable.jpg) |
| Analysis | Layer selection, collapsible display controls, point inspection and missing-source labels | [Analysis](design/screenshots/analysis.jpg) |
| Optimisation | Planning mode, budget balance, baseline-to-current coverage, exact editing, map tools and saved scenarios | [Planner](design/screenshots/planner.jpg) |
| Scenarios | Comparable 0–100% scales for baseline and proposed coverage, cost and installation summaries, reference selection and the detailed assumptions table | [Two saved budgets](design/screenshots/scenarios.jpg) |
| Reports | Branded document header, source warnings, CSV export, repeating print headers and pagination | [Screen](design/screenshots/report.jpg) · [First printed page](design/screenshots/report-print.jpg) |
| Data sources | Responsive provider cards, retrieval times, record availability, geographic scope, caveats and attribution | [Sources](design/screenshots/sources.jpg) |

Shared changes live in `AppShell`, `Brand`, `DatasetGate`, `PageHeader`, `Segmented` and the global stylesheet. The integration diff is confined to presentation, metadata, assets and design evidence. The pinned MapLibre 6.20.0 worker, demand raster, pedestrian artifact, optimisation engines, API routes, dependency lockfile and release gates have identical contents to the integration base.

## Data and test conditions

All screenshots come from local production builds in Chromium. For the before-and-after comparison, the browser replayed the same genuine study-box OpenStreetMap response, acquired through the repository’s OSM map adapter at **12:02:00 UTC on 28 November 2026**. The application computed results through its local optimisation endpoints. There were 5 mapped public bins, 286 food locations, 44 retail sites, 43 transit stops, 0 mapped markets and 1,182 street ways. Traffy Fondue was unavailable in this acquisition. The dashboard therefore shows a missing complaint count and the coverage estimate uses the available OSM inputs. The snapshot and browser session contents were kept outside Git.

The budget comparison uses two locally generated expansion scenarios with budgets of ฿15,000 and ฿30,000 on that partial snapshot. They demonstrate the comparison flow. Any proposed placement requires field verification. OpenStreetMap attribution and ODbL, Traffy Fondue and Bangkok Metropolitan Administration credit, and the existing specification and AI-assisted engineering disclosure remain in the product.

The separate V2 interaction suite intercepts data and topology with its documented synthetic fixtures and sends requests to the local engine. Its results are recorded separately from the genuine OSM page screenshots.

## Verification

| Check | Result |
| --- | --- |
| Node.js 24.22.3, npm 11.19.1, pinned install, production build, strict TypeScript | Passed |
| Repository tests | 63 passed, 2 skipped by the disposable PostgREST integration suites |
| Independent mathematical release gates | 3 passed, including installation exclusions, crossing ambiguity and decimal cost |
| Existing V2 Chromium suite | 16 passed. Includes exact evaluation after drag, rejected drops, stale-response handling, paint, undo and redo, relocation, ideal mode, walking, CSV and attribution. [Individual results](design/v2-browser-results.json) |
| Genuine OSM browser workflow | Switched modes with confirmation, toggled mapped layers, inspected a basket, zoomed, changed budgets, generated and saved two layouts, changed comparison reference and sort, exported CSV, entered the classic fallback and printed a report |
| Responsive inspection | All four Overview viewports passed. Secondary pages were checked at laptop, tablet and mobile widths. The populated comparison table scrolls within its panel at 390 px. |
| Print | Inspected an A4 PDF from Chromium print media. The document includes results, assumptions, sites, limitations and provenance. Navigation and export controls are hidden. |

The first render exposed redundant dashboard status rows. Combining them recovered map space. A populated mobile comparison then exposed a visually hidden table heading that widened the document to 968 px. Positioning its scroll container restored the 390 px page width while keeping every table column available.

## Integration instructions for Codex 2 and Claude

Fetch the feature branch and compare it with the integration base above. The initial milestone is the standalone brand and Overview cut. The final application revision includes the reviewed mobile and print corrections. Bring the full sequence into an integration candidate and run the following from the repository root.

```sh
npm ci
npm run build
npm run typecheck
npm test
npm run test:release
E2E_SKIP_BUILD=1 CHROMIUM_PATH=/usr/bin/chromium npx --no-install tsx tests/frontend/e2e/run-v2.ts
```

The browser harness expects Playwright resolvable by Node and a Chromium executable. This review used Playwright 1.57.0 installed outside the application, with its modules directory supplied via `NODE_PATH`. Claude can repeat the drag, paint, saved-scenario and mobile checks against the integration candidate. Codex 2 retains the integration and deployment decision.

The hosted datastore and a complete two-provider production refresh remain unverified by this design review. The local unconfigured store returned HTTP 503, and its retry and explicit demo paths were inspected. Basemap tiles are externally served. The interactive tests also exercised the plain-basemap fallback. The final evidence commit can be resolved with `git rev-parse origin/feat/premium-dashboard-redesign`.
