# CitySight integration status

**All six pages and the genuine Siam–Chula pedestrian network are on integration. Hosted release is pending.** The tested application merge is `92371ea6063bae7ae609bc1728329b2809c8e106`. It includes Claude’s frontend at `8d7bef5f9fd98fb630de359befb9ad3874fb6c51`, Codex 1’s acquisition at `ba207cdc738938f05037fca3b7cdd74a8f64500c` and the audited engine from the previous milestone. Both frontend branch heads agreed at integration. Main retains the shared foundation. The release has no verified Vercel URL or hosted SHA.

## Source and routing evidence, 28 November 2026

| Evidence | Result |
| --- | --- |
| Packaged OSM network | Retrieved at 11:33:25.531 UTC from the official OSM bbox API. SHA-256 `9f0ef0c50ab5130db353cdd08871d11291702cba9dfe9c23486cbf3f5d0a51bf`. All 11,217 ordered references resolve to their original coordinates across 7,796 nodes and 2,281 ways. Codex 1 independently matched 1,183 study-area ways against Overpass. Both pedestrian endpoints serve the artifact in the local production build and both serverless build traces include it. |
| Direct source counts from Codex 1 | Traffy at 11:34:44.982 UTC returned 32 classified complaints. OSM at 11:34:11.603 UTC returned 5 mapped baskets, 286 food, 46 retail, 43 transit and 0 market points, plus 1,183 streets. The total was 412 points. These counts describe the direct acquisition. Hosted persisted counts and timestamps are unknown. |
| Mathematical compatibility on direct observations | Codex 1’s acquisition audit measured a Gaussian mass difference of 2.49 × 10⁻¹⁴. Generation and exact evaluation agreed on modelled walking coverage of 27.62% with a 60,000 THB budget. Its reproducible source report records the filters, retrieval limits and heuristic. |
| Independent integration HTTP check | Full and compact responses matched the checked-in snapshot. Five V2 operations ran over the genuine graph with zero point observations and one hypothetical brush. The planner routed 913 ways, 3,385 nodes and 3,442 links in 137 components. It screened 532 candidates and proposed 3 installations for 22,500 THB. Generate, evaluate and compare agreed. The 76.32% coverage describes only the hypothetical brush. |
| GitHub Actions | The Actions API returned Forbidden and the public Actions page returned 404 to this task. Local verification and the checked-in acquisition report are available. The Actions conclusion is unverified. |

The OSM upstream epoch was unavailable. Of 205 unnoded crossing pairs, 204 had bridge or tunnel evidence. Mapped baskets form a partial inventory and demand is a relative model. Source attribution and acquisition details accompany the artifact. [Acquisition report](audits/siam-chula-2026-11-28.md) · [Source audit JSON](audits/siam-chula-2026-11-28.json)

## Acceptance on the local production build

| Area | Result |
| --- | --- |
| Build and tests | Strict TypeScript and the Next production build passed. The full ordinary suite passed 65/65 with disposable PostGIS and PostgREST, including frontend tests and production HTTP fixture ingestion. The independent engine release gates passed 3/3. |
| API | V1 and all five V2 operations, invalid envelopes and unsupported methods passed loopback HTTP acceptance. GET health returned 503 with explicit unconfigured database status. With real mode selected, GET data returned 503 and the UI offered an explicit demo switch. |
| Desktop and mobile | Claude’s 16/16 Chromium tests passed on loopback with fixture data and the integrated engine. They exercised drag and snap, invalid drop recovery, undo/redo, stale and failed evaluations, brush painting and erasing, weights, bandwidth, walking, saved reports and source attribution. Chromium checked widths of 1,440 and 390 pixels. |
| Unintercepted application run | Chromium visited Overview, Analysis, Optimisation, Scenarios, Reports and Data Sources. The explicit demo endpoint supplied observations. The Gaussian image source loaded in MapLibre. Expansion and relocation each cost 7,500 THB. The three-bin ideal plan cost 15,000 THB. A pointer drag changed the submitted coordinate and returned an exact comparison. Saving survived reload. Comparison reference selection, legacy and V2 CSV downloads, print-to-PDF and a classic V1 run passed. The V2 export identified the demo dataset. |
| Map tiles | The browser could not reach the external basemap in this environment. CitySight displayed the plain-background notice and rendered its local data layers. Tile loading on the deployment still requires acceptance. |
| Security | MapLibre 6.20.0 is locked. The first patched release for GHSA-jrc7-96c5-q579 is 6.4.1. Both npm dependency audits reported zero vulnerabilities. Gitleaks reported no leaks in the seven integrated commits through `4256915`. |
| Database permissions | All three SQL migrations applied in order on a fresh disposable Supabase PostgreSQL 17 instance. The two data SQL suites and two integration SQL suites passed. RLS, service-role RPC grants, Vault token verification and pg_net restrictions passed. Explicit checks returned false for both anon and authenticated for queue reads, refresh credential reads and Vault schema usage. No refresh job was enabled. |

The screenshots show application responses on loopback. All planner, comparison and report images use explicit demo mode. [Desktop planner](audits/screenshots/desktop-demo-planner.png) · [Mobile planner](audits/screenshots/mobile-demo-planner.png) · [Scenario comparison](audits/screenshots/desktop-demo-comparison.png) · [Report](audits/screenshots/desktop-demo-report.png) · [Unavailable real store](audits/screenshots/real-store-unavailable.png)

## Hosted release blockers

The explicit Supabase and Vercel plugin mentions reached this task, but its tool catalog exposes no operations for either provider. The running environment reports no bound management credentials and no custom network hosts. Both direct source reads from this task failed, including the permitted escalated attempt. Codex 1’s successful reads came from its separate environment.

The operator can attach the connected provider apps to a task that exposes their tools, or bind the management credentials in the CitySight environment settings and publish that configuration for a fresh task. The prepared configuration scopes the two HTTPS credential destinations to their respective management APIs. The first operator check verifies the existing Supabase project and Vercel team/project identity. It also inspects the migration ledger and GitHub link. The actual hosted ledger, RLS grants, runtime variables, persisted records, GitHub connection and deployment identity await that access. Scheduling and promotion await hosted acceptance. [Authorised targets, deployment and fallback instructions](OPERATIONS.md)

Reproduce the local suite with `bash tests/data/local.sh` and `npm run test:release`. Against a running origin, run `npm run test:http -- <origin>` and `npx --no-install tsx tests/integration/packaged-network.ts <origin>`. Claude’s fixture browser suite runs with `E2E_SKIP_BUILD=1 npx --no-install tsx tests/frontend/e2e/run-v2.ts` after building. It requires Playwright on the Node module path. Set `CHROMIUM_PATH` to use installed Chromium. A hosted source audit additionally requires successful persisted snapshots from both providers.

## Reproducible synthetic benchmark
Run npm run benchmark. Supply an authorised running server URL after -- to also time HTTP. The fixture has 36 synthetic food observations, 45 cells, 42 candidate sites, and a three-installation budget. Every method uses identical candidates, weights and radius. Uniform uses three even indices in ordered street samples; highest ranks standalone coverage; random reports the mean of 100 deterministic seeds. Exhaustive evaluates all 11,480 three-site layouts. All candidates satisfy the same separation rule.

| Method | Percentage of modelled demand covered |
| --- | ---: |
| Greedy marginal coverage | 69.35 |
| Highest standalone coverage | 55.56 |
| Uniform | 40.76 |
| Seeded random mean | 43.49 |
| Exhaustive optimum | 70.64 |

On the integrated build the 4,117-byte request measured 0.69 ms median direct compute, 5.43 ms median loopback HTTP and 17.58 ms p95 loopback HTTP across 21 runs. These values describe this small synthetic input. Production payloads, service latency and actual source coverage require separate measurement.

## Interaction performance
The server caches up to 24 immutable serialized demand surfaces, bounded to 8 MiB, keyed by a digest of the full dataset and options. Cold starts reconstruct results from each submitted dataset. Same-size datasets with different content and warm/cold work-limit equivalence have regression tests. Keep versioned server dataset references deferred until the data service can reproduce immutable snapshots by identity across serverless instances. The current wire contract requires an explicit dataset. Frontend can reuse prepared candidates/surfaces and debounce exact evaluation on committed edits.

## Provenance
CitySight derives its bin model and shared contracts from the supplied BinSight Standalone Build Specification and prior BinSight engineering work. The additive placement fields preserve evidence from Codex 1’s ingestion. Development uses AI assistance. Preserve OpenStreetMap contributors / ODbL, Traffy Fondue and Bangkok Metropolitan Administration credits. Competition rules and source-specific reuse clearance are pending. Published measurements above use this implementation's fixtures unless explicitly labelled otherwise.
