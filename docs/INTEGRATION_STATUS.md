# CitySight integration status

**Backend release gates pass on integration. Hosted release remains blocked.** The latest tested implementation includes the data milestone `621e0f3239e29d1469529efe060536717b8b8fc0`, independent audit `6fe70800e5778c590c0de6c5e8f84c4b8489fd76`, engine fixes `45879a508f892ab24024a87c3acb727e64c349de` and patched map integration `44f97405e205c45e2462c9703d86dd81a4f793ae`. Main remains at the shared foundation. No preview URL, production URL or hosted commit has been verified.

| Capability | Verified on 28 November 2026 |
| --- | --- |
| Application build | Strict TypeScript passed. Next production build passed on Node 24.22.3. The combined ordinary suite with disposable PostGIS/PostgREST passed 32/32 with zero skips. |
| Planner | The three independent release gates failed on the audited revision and passed 3/3 after correction. Bridge and tunnel decks, crossings and excluded vertices can remain traversable while being unavailable for placement. Retained observed bins keep their coordinates. Remote graph connections cannot disambiguate a local grade tie. Classic spending correctly reports 0.30 THB for three 0.10 THB installations. |
| HTTP | Production-mode loopback checks passed V1, all five V2 operations, invalid envelopes and unsupported methods. Synthetic pilot-size walking generation returned 11 bins; separate evaluation matched. Over seven requests, median prepare/generate/evaluate times were 36.9/429.3/26.8 ms. |
| Database | Applied migrations 20261128104932, 20261128104933 and 20261128110522 in that order on a fresh disposable Supabase PostgreSQL 17 database. All four scheduler/store/database SQL verification files passed. Both browser roles lacked queue read, refresh credential read and Vault schema usage. Successful fixture ingestion, spatial reads and retention on source failure passed with real local persistence. Hosted grants, RPCs, migration ledger and scheduled execution remain unverified. |
| Security | GitHub advisory GHSA-jrc7-96c5-q579 affects MapLibre through 6.4.0; the first patched version is 6.4.1. Locked MapLibre 6.20.0. npm audit reported zero findings for the application and operator lockfiles. The latter uses the official native Vercel binary for Linux x64. |
| Browser | Chromium at 1440 px and 390 px loaded the patched library and self-hosted worker, queried a rendered GeoJSON layer, loaded a georeferenced raster, completed a pointer drag and removed the map. This is dependency-level coverage. The frontend branch, six pages, interactive scenario persistence, reports and exports still require acceptance on Claude's implementation. |
| Live data | Direct checks at 11:28 UTC returned no verified Traffy or OSM counts. HTTPS CONNECT to the official provider hosts was rejected by the cloud proxy, before provider HTTP responses. No genuine pilot artifact was available at verification. The GitHub acquisition workflow calls the data owner's generator and audit on an eligible runner and publishes a successful artifact to a review branch. No successful run or artifact has been confirmed. |
| Hosted infrastructure | This task exposes neither provider plugin. The running instance reported no custom egress hosts and no provider credentials. Supabase and Vercel management probes received proxy CONNECT 403; the GitHub deployments API also returned Forbidden. These results do not establish an outage at any provider or deployed site. No hosted refresh, scheduling, preview deployment or promotion occurred. |

Reproduce the ordinary checks with `bash tests/data/local.sh`, run `npm run test:release`, then run `npm run test:http -- <verified-origin>` against a running build. The map dependency harness is `tests/integration/maplibre-browser.cjs` and requires Playwright Core and Chromium. See [operations](OPERATIONS.md), [shared contracts](CONTRACTS.md) and [the agent handoff](AGENT_HANDOFF.md) for authorised targets, placement metadata, acquisition and fallback.

## Reproducible synthetic benchmark
Run npm run benchmark. Supply an authorised running server URL after -- to also time HTTP. The fixture has 36 synthetic food observations, 45 cells, 42 candidate sites, and a three-installation budget. Every method uses identical candidates, weights and radius. Uniform uses three even indices in ordered street samples; highest ranks standalone coverage; random reports the mean of 100 deterministic seeds. Exhaustive evaluates all 11,480 three-site layouts. All candidates satisfy the same separation rule.

| Method | Percentage of modelled demand covered |
| --- | ---: |
| Greedy marginal coverage | 69.35 |
| Highest standalone coverage | 55.56 |
| Uniform | 40.76 |
| Seeded random mean | 43.49 |
| Exhaustive optimum | 70.64 |

The 4,117-byte request measured 0.61 ms median direct compute and 4.84 ms median / 13.71 ms p95 loopback HTTP across 21 runs at the cache milestone. These values describe this small synthetic input. Production payloads, service latency and actual source coverage require separate measurement.

## Interaction performance
The server caches up to 24 immutable serialized demand surfaces, bounded to 8 MiB, keyed by a digest of the full dataset and options. Cold starts reconstruct results from each submitted dataset. Same-size datasets with different content and warm/cold work-limit equivalence have regression tests. Keep versioned server dataset references deferred until the data service can reproduce immutable snapshots by identity across serverless instances. The current wire contract requires an explicit dataset. Frontend can reuse prepared candidates/surfaces and debounce exact evaluation on committed edits.

## Provenance
CitySight derives its bin model and shared contracts from the supplied BinSight Standalone Build Specification and prior BinSight engineering work. The additive placement fields preserve evidence from Codex 1’s ingestion. Development uses AI assistance. Preserve OpenStreetMap contributors / ODbL, Traffy Fondue and Bangkok Metropolitan Administration credits. Competition rules and source-specific reuse clearance are pending. Published measurements above use this implementation's fixtures unless explicitly labelled otherwise.
