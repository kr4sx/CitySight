# CitySight design handoff

## Integration acceptance · 28 November 2026

The normal push to `integration` published **`f484be47d6cca44f5aaa7156e142fbb9659c9a11`**. GitHub recorded this SHA as the merge of the coordination PR. The commit includes the six integrated screenshots and browser evidence. Hosted deployment remains under Codex 2’s ownership. [Published integration revision](https://github.com/kr4sx/CitySight/commit/f484be47d6cca44f5aaa7156e142fbb9659c9a11)

| Revision | Commit |
| --- | --- |
| Codex 2’s integration base, including hosted import controls and release evidence | `5514524dadda80ea652a4af6da701d22c14140d2` |
| Claude’s map overlay, release-hold support and browser suites | `83340c7` |
| Published premium dashboard | `e209ad6581598a34df9fb2824908d498478c5669` |
| Integrated merge containing all three histories | `d253a2a3e7b604d4ec6c421cf993cf7697368bed` |
| Tested candidate after updating the browser checks for the new labels and loading state | `4897ebefa16a07192b1473e1577bd0e0f6668d2d` |

The integration branch had gained four commits since the design work began. Both merges completed without source conflicts. The combined application keeps Claude’s overlay order and optional placement and walking holds. The source, security and deployment paths were compared directly with the integration base. The optimisation engine, real pedestrian artifact, API routes, database migrations, deployment configuration, lockfile and worker were byte-identical. The approved brand assets, Overview component and stylesheet matched the published design branch. Codex 2 was notified before publication. [Coordination PR](https://github.com/kr4sx/CitySight/pull/1)

### Integrated browser evidence

These six Chromium screenshots were captured at 1440 × 900 from the local production build. The browser replayed one HTTP 200 response from the public CitySight real-data API. The local application served the pedestrian network and evaluated the scenarios. The response contained 410 points and 1,182 street ways, including 5 mapped bins and 32 observed complaints. Both providers were present. The integration review supersedes the partial-source screenshot evidence below for this revision.

| Page | Interaction verified |
| --- | --- |
| [Overview](design/integration/overview.jpg) | Source status, modelled coverage, georeferenced demand surface and explicit demo selection |
| [Analysis](design/integration/analysis.jpg) | Observation-layer controls, basket inspection, zoom, surface method and bandwidth |
| [Optimisation](design/integration/planner.jpg) | Changed budgets, generated layouts, exact evaluation after legal drags, rejected drops, demand painting, undo and redo |
| [Scenarios](design/integration/scenarios.jpg) | Saved and compared ฿15,000 and ฿30,000 expansion plans, changed reference and sorted by gain |
| [Reports](design/integration/report.jpg) | Exported scenario CSV and rendered an A4 document with print controls hidden |
| [Data sources](design/integration/sources.jpg) | Displayed stored OSM and Traffy provenance, counts, timestamps and limitations |

### Verification and limits

- Strict TypeScript and the production build passed with Node 24.22.3. The separate release-hold build also compiled successfully.
- GitHub’s integration workflow passed on the published SHA, including the production handlers with disposable PostGIS and PostgREST and the independent release gates. [GitHub Actions run](https://github.com/kr4sx/CitySight/actions/runs/46146984595)
- Mathematical release gates passed 3/3. The local repository run passed 63 tests and skipped the two tests that require disposable PostgREST services.
- The release-hold application suite passed 13/13, including the classic planner, missing-source states, keyboard focus and disabled planning actions. [Individual browser results](design/integration/browser-results.json)
- The V2 planner suite passed 16/16, including walking reachability, relocation, exact manual evaluation and mobile attribution. The heatmap suite passed 4/4 across light, dark and focus maps, zoom levels and bandwidth changes.
- The independent six-page exercise passed for genuine stored data, scenario persistence, CSV export, print, classic planner entry and mobile navigation. All six pages fit the 390 px browser viewport. The browser reported zero uncaught page errors.
- The synthetic browser suites exercise the real local engines. The genuine-data screenshots exercise the public snapshot and local candidate. Hosted deployment and verification of the newly integrated UI remain with Codex 2. The existing production refresh limitation is documented in [integration status](INTEGRATION_STATUS.md).

## Original design-branch handoff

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
