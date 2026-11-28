# CitySight integration status

Foundation on main at 025792886bb7be62df5c040690231b2ffead637f. Use integration for the current combined backend. Mathematical implementation milestone 9736ac5a5f984b26d81c76a3a0ce6af05eb5280b. Bounded cache and integrated data handlers at 057d170fc71e3c9a3362aea7a0e585a8bb08d1f9. No accepted hosted release or preview URL yet.

| Capability | Verification on 28 November 2026 |
| --- | --- |
| Shared contracts and build | Supplied four source contracts, strict TypeScript, npm lockfile, production build, Node 24.22.3 and npm 11.19.1 |
| Classic and V2 APIs | Local production server passed V1 and all five V2 operations. HTTP checks covered preserved drag coordinates, infeasibility with HTTP 200, signed comparison cost, invalid envelope 400 and method 405. |
| Mathematical model | 16 contract, model, validation and cache tests passed. The combined data and engine suite ran 25 tests with 25 passes and zero skips. They include Gaussian boundary mass, signed brush and negative clamp, unchanged relocation cost, deterministic allocation, grade-separated crossings, budget and missing data. |
| Database | Both Codex 1 migrations reviewed and applied in order on disposable Supabase PostgreSQL 17.6 with PostGIS 3.3.7, Vault 0.3.1, pg_cron 1.6.4, pg_net 0.19.5 and pgcrypto 1.3. Read-only scheduler checks verified token digest presence, verifier permissions and denied service-role trigger execution. No live refresh target or cron job was installed. Disposable Postgres 17/PostGIS base schema and transaction tests passed for grants/RLS, leases, spatial reads, source failure and empty snapshot replacement. Hosted migrations, permissions, credentials and record counts remain unverified. |
| Data and topology | Merged source adapters, data reads, protected refresh and topology routes. Local demo GET returned exactly three labelled synthetic point records and one street. Real GET and topology GET returned 503 without a store and verified extract. Missing bearer returned 401. With isolated PostgREST and labelled fixture providers the protected refresh, persistence and spatial reads passed through the production Next handlers. Attempts to retrieve live pilot sources returned unavailable for both Traffy and OSM; no real source counts or real extract are available. |
| Browser | Foundation page rendered in Chromium at widths 1440 and 390 without horizontal overflow. Six-page planner, map, editable layouts, comparisons, accessibility and exports await frontend branch and browser acceptance. |
| Security | Gitleaks 8.24.3 redacted scans of Git history and generated browser chunks found no matches at the scanned revision. npm audit flagged the specified MapLibre GL 5.24.1 for GHSA-jrc7-96c5-q579. Frontend integration and a patched-version compatibility review are release gates. |
| Deployment | Authorised target identifiers are in OPERATIONS.md. Management API probes were blocked at the egress proxy; this runtime has no scoped Vercel/Supabase credential bindings. Project creation reported by the operator. No hosted SHA, data counts or scheduler success verified. |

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

Current data milestone 72c9630e2daf87baa081474f65e1405653ebe0a2 and walking search milestone 9dbc60ce084e0db1aa5be9ad08496a47456c1a7e were included in the 25-test run. Reproduce it with `npm ci` and `bash tests/data/local.sh`.

## Interaction performance
The server caches up to 24 immutable serialized demand surfaces, bounded to 8 MiB, keyed by a digest of the full dataset and options. Cold starts reconstruct results from each submitted dataset. Same-size datasets with different content and warm/cold work-limit equivalence have regression tests. Keep versioned server dataset references deferred until the data service can reproduce immutable snapshots by identity across serverless instances. The current wire contract requires an explicit dataset. Frontend can reuse prepared candidates/surfaces and debounce exact evaluation on committed edits.

## Provenance
Derived from the supplied BinSight Standalone Build Specification and its prior engineering work. The four TypeScript contracts reproduce the supplied definitions. This project uses AI-assisted engineering. Preserve OpenStreetMap contributors / ODbL, Traffy Fondue and Bangkok Metropolitan Administration credits. Competition rules and source-specific reuse clearance are pending. All numbers in this report are from this implementation's checks.

## Infrastructure handoff update
The third migration from Codex 1 restricts access to the transient pg_net queue before a refresh can enqueue a bearer. The combined data/engine suite passed 26 of 26 tests. All three ordered migrations and the scheduler and store verification SQL passed on a fresh disposable Supabase PostgreSQL 17 database. Hosted migration history, live ingestion, project bindings and deployment still require provider access. The operator runbook now covers OAuth, the unattended HTTPS alternative, scoped network access and the pinned operator CLI dependencies.
