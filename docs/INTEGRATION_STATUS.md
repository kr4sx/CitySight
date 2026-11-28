# CitySight integration status

## Protected planning assistant, 28 November 2026

The feature branch serves 40 dashboard tools on protected Vercel deployment `dpl_DDavC5aXUPqnz5hrgn1HLUboe3FK`, application commit `8abed2e762b7d9d8fbffcc306d5ca06974886039`. OpenAI, the hosted optimiser, confirmed acquisition, genuine cached data, six dashboard pages and the persistent USD 5 allowance have been exercised. The public site runs `ee529f2`. [Assistant preview and verification](assistant/RELEASE.md) · [Capability matrix](assistant/CAPABILITIES.md)

## Combined V2 baseline

The combined preview runs `2e730163a5929ca731f40912dd5b0a6a55ff8dab`. It includes the revised acquisition limits, installation priorities and site-specific bin recommendations. The public application serves `ee529f2508b6c6a83bdedcc7c3bc0ea1b1527dc7`. The hosted migration and browser acceptance passed, including a new Bangkok acquisition followed by quota-free reuse. [Combined preview](https://citysight-9c94g63lv-kris33814-1333.vercel.app/optimise) · [Public planner](https://citysight.vercel.app/optimise) · [Hosted results, capacity and screenshots](DEMO_ACQUISITION.md#hosted-acceptance-on-28-november-2026)

## Earlier integration milestones

The earlier corrective V2 preview on `integration-citysight-v2` served application commit `423ce000d247973c83cbf0f10e1e323eef4b7846`. The corrected Siam–Chula target reaches the same 93.816743% coverage with 49 new installations. The public deployment remains the approved earlier release. [Protected corrective preview](https://citysight-4gq7k514x-kris33814-1333.vercel.app) · [Audit, screenshots and acceptance](audits/v2-corrections/README.md)

The V2 release candidate is published separately on the Bangkok planning branch. Preview evidence, source counts, acceptance, promotion and recovery instructions are in the [V2 release handoff](V2_RELEASE.md). The public deployment described below is the approved fallback.

**Codex 1’s dashboard redesign is live on the public CitySight domain.** The production health check confirmed application commit `e49de2e49c8e34eff6805de6a3a7eeecf8273f1d`, region `sin1` and Supabase connectivity. The Vercel production deployment is `dpl_59Atb2v47muWaChQUFXEWdAtXw5A`. The public API returned the original import of 410 genuine points and 1,182 street ways, with both source timestamps intact. The SQL snapshot security checks passed and hosted refresh remained disabled. [Public application](https://citysight.vercel.app) · [Production health](https://citysight.vercel.app/api/health) · [Integrated design and test evidence](DESIGN_HANDOFF.md)

Chromium passed all six redesigned pages on the protected preview and again as an anonymous public visitor. Checks covered the new Overview and pilot indicators, expansion, relocation, ideal layouts, drag and paint interactions, walking on 913 routed ways, two saved scenarios, CSV exports, PDF rendering, the classic planner and a 390 px mobile viewport. The production API passed V1, all five V2 operations and invalid-request checks. [Public Overview screenshot](design/integration/public-overview.png)

## First public release acceptance, 28 November 2026

| Check on the public hostname | Observed result |
| --- | --- |
| Default data | A fresh visitor session loaded real data on all six pages. Every dataset request in the browser selected real mode. Both source counts and timestamps matched the committed Supabase snapshot. |
| Browser workflows | Chromium passed Overview, Analysis, Optimisation, Scenarios, Reports and Data Sources. Expansion and relocation produced feasible layouts under 150,000 THB, and the three-bin ideal layout cost 22,500 THB. Pointer dragging, exact re-evaluation, demand painting, walking routes and the classic V1 planner passed. Two locally saved scenarios survived navigation and could be compared. Both CSV downloads and the PDF print layout passed. The V2 CSV identified the real dataset. |
| Map and screens | Desktop 1,440 px and mobile 390 px passed. Mobile optimisation generated a layout with no horizontal overflow. The map rendered the continuous image heatmap, received HTTP 200 from OpenFreeMap and rendered 1,056 vector basemap features in an independently sampled planner viewport. |
| Public APIs | V1 and all five V2 operations, invalid-input and method checks passed. The real-data walking audit routed 913 ways in 137 connected components. Generation and exact evaluation agreed at 25.71% modelled demand coverage for 60,000 THB. Both topology endpoints matched the checked-in OSM artifact. |
| Writes and queue | Public refresh returned 401 without authorisation and 403 for a bearer probe. The hosted snapshot security assertions passed immediately before attaching the public domain and again after public browser acceptance. Temporary Vercel acceptance credentials were revoked. Scheduled and authenticated hosted refresh remain disabled. |

The public browser used an empty profile and no automation bypass. Its network requests used the cloud environment’s trusted HTTPS proxy to reach the real application and tile service. The public release uses the existing production build from the same commit exercised on the protected Singapore preview. Vercel returned HTTP 422 for explicit promotion of that preview. The operator verified the production build under protection, attached the project’s verified domain, then repeated acceptance through the public hostname.

[Desktop planner](audits/public-release/desktop-real-planner.png) · [Mobile planner](audits/public-release/mobile-real-planner.png) · [Scenario comparison](audits/public-release/desktop-real-comparison.png) · [Report](audits/public-release/desktop-real-report.png) · [Source attribution](audits/public-release/desktop-real-sources.png) · [Public stored-data and walking audit](audits/public-release/stored-data-audit.jsonl)

## One-time genuine import, 28 November 2026

| Source | Retrieval time (UTC) | Persisted records in the Siam–Chula study box |
| --- | --- | --- |
| Traffy Fondue / Bangkok Metropolitan Administration | 12:25:27.394 | 32 classified complaints |
| OpenStreetMap contributors (ODbL), official map API | 12:24:30.391 | 5 mapped public baskets, 286 food, 44 retail, 43 transit, 0 market features and 1,182 streets |
| Total | | **410 point observations and 1,182 street geometries** |

Both acquisitions began at 12:24:01.711 UTC. The operator used the existing adapters, row normaliser, claim RPC and transactional finish RPC without using pg_net or the hosted refresh endpoint. Both sources committed in a single database transaction. Exactly 1,592 snapshot memberships matched their source acquisition times. All geometries were valid EPSG:4326 and intersected the study box. Provider observation times were preserved when available. A repeated initialisation refused the occupied store before contacting the providers.

**Snapshot security acceptance.** The managed pg_net SQL queue retains its broad grant. It is empty, has no active cron jobs or outbound user triggers, and is absent from Realtime. The fourth reviewed function definition, hosted ledger version `20261128122319`, disarms even owner invocation of the former Vault-to-network refresh function. All nine application tables have RLS. Neither browser role can log in to PostgreSQL, access the private or Vault schemas, or execute any public application RPC. A live request using the browser key for the net schema returned HTTP 406 / PGRST106. The GraphQL endpoint reported that the extension is disabled. Vercel has neither hosted-refresh enable flag nor operator bearer configured. Unauthorised POST returned 401 and a bearer probe returned 403. Under these verified public access paths the unused queue poses no identified material risk to this static-snapshot release. The residual SQL grant still blocks any future credentialed pg_net use. [Database assertions](../tests/integration/direct-import-security.sql)

The preview returned both sources as cached with the exact database counts and timestamps. The served full and compact OSM topology matched. The stored-data audit sent the preview’s own observations to its walking planner. Generate and exact evaluate agreed at 25.71% modelled coverage under the audit’s 60,000 THB budget. The displayed coverage and mapped baskets remain model estimates and an incomplete inventory, respectively.

The application includes Claude’s six-page frontend at `8d7bef5f9fd98fb630de359befb9ad3874fb6c51`, Codex 1’s network acquisition at `ba207cdc738938f05037fca3b7cdd74a8f64500c` and the audited mathematical engine.

## Source and routing evidence, 28 November 2026

| Evidence | Result |
| --- | --- |
| Packaged OSM network | Retrieved at 11:33:25.531 UTC from the official OSM bbox API. SHA-256 `9f0ef0c50ab5130db353cdd08871d11291702cba9dfe9c23486cbf3f5d0a51bf`. All 11,217 ordered references resolve to their original coordinates across 7,796 nodes and 2,281 ways. Codex 1 independently matched 1,183 study-area ways against Overpass. Both pedestrian endpoints serve the artifact in the local production build and both serverless build traces include it. |
| Direct source counts from Codex 1 | Traffy at 11:34:44.982 UTC returned 32 classified complaints. OSM at 11:34:11.603 UTC returned 5 mapped baskets, 286 food, 46 retail, 43 transit and 0 market points, plus 1,183 streets. The total was 412 points. These counts describe the direct acquisition. The later hosted check found zero persisted observations and no successful source timestamps. |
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

## Earlier hosted verification before the direct import, 28 November 2026

The running CitySight environment matches the onboarding draft’s published base version. Both domain-scoped HTTP credentials are bound and ready. No direct provider plugin tools were exposed. Requests using the proxy bindings in Bearer headers returned HTTP 200 for the expected Supabase project and organisation, its migration ledger, the Vercel team and project, and its deployment history. The active network policy permits both management API domains. The release uses the existing Vercel Hobby project.

| Reviewed file version | Name | Hosted ledger version |
| --- | --- | --- |
| 20261128104932 | binsight_data | 20261128120255 |
| 20261128104933 | binsight_refresh_scheduler | 20261128120302 |
| 20261128110522 | binsight_refresh_queue_permissions | 20261128120308 |

The hosted schema and ledger were empty before migration. Supabase's migration API assigned the versions above. Reconcile by file name and recorded content before using a CLI runner. PostgreSQL 17.12 has PostGIS 3.3.7, pgcrypto 1.3, Vault 0.3.2, pg_cron 1.6.4 and pg_net 0.20.4. RLS is enabled on all nine application tables. Both browser roles lack private schema, Vault, refresh-credential and data-read RPC access. Server RPC and Vault verifier checks passed.

**Scheduled-refresh security gate failed.** `tests/data/scheduler.sql` detected effective SELECT on `net.http_request_queue` for anon, authenticated and service_role. The table owner and PUBLIC grantor are `supabase_admin`. The management SQL identity `postgres` lacks owner membership and grant option. The migration appeared in history without clearing that grant. Only metadata was inspected. No bearer was queued. Before the one-time import, hosted source membership, observations and CitySight scheduled jobs were all zero. The state was independently confirmed through the real dataset API. [Owner remediation and resumption](OPERATIONS.md#hosted-pg_net-owner-remediation)

The server credential is sensitive on Vercel. The URL and publishable key are configured for preview and production. Node 24 and Next.js are configured. Hosted refresh requires an explicit production-only enable flag after the security gate passes. The preview returned 401 without a credential and 403 with a test bearer. V1, all five V2 operations, HTTP error handling and the packaged genuine network passed against the protected preview. The packaged-network check matched 7,796 nodes, 2,281 ways and the recorded SHA-256.

Both source adapters also worked directly from this cloud task at 12:05 UTC. The bounded Traffy sample had 32 complaints. OSM supplied 5 mapped baskets, 286 food, 44 retail, 43 transit and 0 market points, plus 1,182 streets. This was a fresh direct read with 410 points. The direct mathematical audit passed. No source counts from this acquisition were recorded as hosted database observations.

A second genuine acquisition was sent explicitly to the preview’s walking engine at 12:13 UTC. Demand, prepare, generate and evaluate returned HTTP 200. Using a 60,000 THB budget, the heuristic reported 25.71% modelled coverage and 47.24% reachable demand. Re-evaluation of its exact layout agreed. The client measured 1.16 s for demand, 2.20 s for prepare, 2.27 s for generate and 1.71 s for evaluate over HTTPS. These are single-request measurements from the cloud task.

**Hosted browser acceptance.** Chromium exercised all six pages on the protected preview with the explicit demonstration dataset. Expansion, relocation, a three-bin ideal network, heatmap rendering, pointer dragging, painting, two saved scenarios, reference selection, two downloaded CSV formats, a printable PDF and V1 passed. Mobile document width matched the 390 px viewport. The browser harness forwarded its HTTPS requests through the cloud runtime’s trusted TLS client because Chromium lacked the proxy CA. Responses came from the actual deployment. Temporary Vercel automation credentials were revoked. A browser session loading genuine stored observations remains pending. After the hosted refresh guard change, the ordinary suite passed 65/65 with zero skips and all three independent mathematical gates passed.

[Hosted desktop planner](audits/hosted-preview/desktop-demo-planner.png) · [Hosted mobile planner](audits/hosted-preview/mobile-demo-planner.png) · [Hosted scenario comparison](audits/hosted-preview/desktop-demo-comparison.png) · [Hosted report](audits/hosted-preview/desktop-demo-report.png)

**Production routing.** Vercel automatically classified the first source upload as production although the request omitted the target. The initial deployment served health successfully. The operator detached its newly assigned public alias immediately after detecting the assignment. The public hostname `citysight.vercel.app` then returned 404. The initial deployment remains protected on Vercel. The second deployment is explicitly reported by Vercel as a preview and its health response reports `sin1`. The Git link API returned 400 because a Vercel account GitHub Login Connection is required. Direct deployment from the exact Git commit works independently of that optional link.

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
