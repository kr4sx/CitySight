# CitySight V2 preview

The combined preview runs `2e730163a5929ca731f40912dd5b0a6a55ff8dab`. It includes the revised acquisition limits, installation priorities and site-specific bin recommendations. The public application serves `ee529f2508b6c6a83bdedcc7c3bc0ea1b1527dc7`. The hosted migration and browser acceptance passed, including a new Bangkok acquisition followed by quota-free reuse. [Combined preview](https://citysight-9c94g63lv-kris33814-1333.vercel.app/optimise) · [Public planner](https://citysight.vercel.app/optimise) · [Hosted results, capacity and screenshots](DEMO_ACQUISITION.md#hosted-acceptance-on-28-november-2026)

## Previous corrective preview

The previous protected build was `423ce000d247973c83cbf0f10e1e323eef4b7846`, Vercel deployment `dpl_61i5L82nhS3X3iHhntKtJZcSt5Xh`. Open it with an account that has project access. Production promotion requires separate manual approval. [Corrected preview](https://citysight-4gq7k514x-kris33814-1333.vercel.app) · [Mathematical, visual and release verification](audits/v2-corrections/README.md)

## Earlier preview and baseline

The earlier release candidate ran at [the protected Vercel preview](https://citysight-bn92ppan1-kris33814-1333.vercel.app). Sign in with project access to open it. The application commit is `f9467d5a647b244520a323fc2ec4606668a18d52`, deployment `dpl_9kHtxLVmgMWKJLeR6M2nQN9uRyWu`. Work is published on `integration-citysight-v2`. Git reserves the requested slash-separated name because the existing `integration` branch occupies its prefix.

## What to try

On Optimisation, select the budget or coverage-target objective and use **Keep existing bins fixed** to control relocation. In target mode the app prioritises fewer new installations, then spending, within the specified constraints. A bound can establish the minimum count in some cases. Other results retain their heuristic label. A layout achieving a target with fewer new bins can cost more than a different layout with more new bins. All proposed locations require field verification. [Mathematics and exhaustive comparisons](TARGET_COVERAGE.md)

Use **Change study area** on any page. Six prepared areas load immediately. Drag or resize a rectangle wholly inside Bangkok, up to 0.02° per side. Subrectangles of prepared regions use the parent observations and buffered routing network. For a new area, confirm the initial acquisition on the unavailable-area screen. Results retain their source timestamps. Successful zero-count samples and failed sources are distinguished. The public interface uses genuine observations. The bounded Traffy sample and mapped baskets are incomplete inventories. [Acquisition contract](GEOGRAPHICAL_API.md) · [Provider evidence](audits/bangkok-v2/README.md)

Analysis, Data Sources and saved reports distinguish retrieval dates from provider observation times. The workspace retains the area, view, theme, settings, painted demand, saved scenarios and positions locally. It re-evaluates restored layouts against matching snapshot and model versions. Clearing browser storage removes saved work. [Workspace verification](audits/v2/workspace) · [Theme and provenance verification](audits/v2/themes)

## Acceptance and performance

Strict TypeScript and the production build passed. All 94 ordinary tests passed with disposable PostGIS and PostgREST, with no skips. The independent mathematical release gates passed 3/3. The local Chromium suites passed 16/16 planner interactions, 13/13 release-hold checks and 4/4 heatmap visual checks. The isolated rectangle editor and late-response tests passed 3/3. The lockfile audit reported zero known dependency vulnerabilities. The credential scan found no leaks.

Chromium on the actual protected preview exercised all six pages with genuine observations, both objectives with bins fixed and movable, an exact manual relocation, walking, painting, CSV and PDF exports. Reopening a fresh browser context restored the selected objective, target, original bin identity, moved coordinates, brushes and theme. The browser checked six acquired areas and a hand-trimmed subrectangle. [Hosted browser results](audits/v2/hosted/browser.json) · [Desktop planner](audits/v2/hosted/planner-light.png) · [Mobile planner](audits/v2/hosted/planner-mobile-dark.png)

All twelve hosted dark-theme checks passed across six pages at 1,440 px and 390 px. The lowest sampled text contrast ratio was 7.09:1. The public mathematical API on the preview passed V1, all five V2 operations, invalid inputs and unsupported methods. [Desktop and mobile dark screenshots](audits/v2/hosted/themes)

On identical geographical inputs across five hosted comparison rounds, repeated walking generation fell from 2,563 ms to 939 ms and exact evaluation from 2,082 ms to 642 ms. The walking generation request fell from 1,085,290 bytes to 427 bytes with matching numerical results. These are measurements through the managed HTTPS proxy. The individual desktop and mobile browsing samples used each deployment’s actual dated snapshot. [Controlled measurements, per-operation timings and browser traces](PERFORMANCE_V2.md)

## Genuine geographical acceptance

| Prepared study area | Point observations | Street ways |
| --- | ---: | ---: |
| Siam–Chula | 410 | 1,183 |
| Asok | 222 | 450 |
| Silom | 300 | 523 |
| Chatuchak | 72 | 424 |
| Ari | 99 | 292 |
| Min Buri | 24 | 223 |

The preview served all six stored acquisitions with their original source dates. The current public fallback retains its earlier Siam–Chula snapshot of 410 points and 1,182 streets. Across the six V2 datasets, full evaluation reproduced all 48 generated layouts. The search met the 25% target in 22 of 24 target cases. Both Min Buri walking policies certified infeasibility on the screened candidate sites and returned 19.18% modelled coverage. [Hosted source records](audits/v2/hosted/prepared-areas.json) · [Independent mathematical audit](audits/bangkok-v2/RELEASE_CHECKS.md)

Two previously uncovered, manually specified study areas exercised the initial-acquisition workflow on the authorised previews. The Thonburi rectangle yielded zero observed points, 36 street ways and 277 buffered network ways. The Chinatown rectangle yielded 93 points, 91 street ways and 480 buffered network ways. The observed 404 changed to 200 only after the explicit action. Repeats preserved the snapshot digest. The Chinatown snapshot also completed a reference-based demand calculation. [Thonburi](audits/v2/hosted/initial-thonburi.json) · [Chinatown](audits/v2/hosted/initial-chinatown.json)

## Infrastructure controls

The authorised Supabase management ledger records `citysight_initial_area_cache` at `20261128133447`. The reviewed SQL SHA-256 is `23a2695e41e2369277028177b9eaead75cc86e4d16a40a2be1f058805d1177e7`. The new RLS-protected table stores immutable compressed snapshots. A narrowly scoped service-role RPC grants leases under a project-wide lock. Browser roles cannot call any of the three RPCs or read the table. The application translates confirmed same-origin actions into bounded provider reads. It never accepts provider URLs, credentials or arbitrary SQL. Empty, expired, duplicate and conflicting writes are checked independently in disposable PostgreSQL. [Migration checks](audits/bangkok-v2/RELEASE_CHECKS.md)

`CITYSIGHT_INITIAL_AREA` is enabled only in the Vercel Preview scope. Provider refresh, cron and authenticated pg_net traffic remain disabled. The original managed queue grant still blocks future credentialed pg_net use. Existing prepared areas and the six packaged snapshots require no provider refresh. A status of 429 can mean project capacity or quota exhaustion. Do not delete snapshots automatically to recover capacity.

## Promotion and rollback

1. Obtain explicit approval to replace production. Verify the existing project and team and the application SHA above. The current public fallback is `dpl_59Atb2v47muWaChQUFXEWdAtXw5A` at `e49de2e49c8e34eff6805de6a3a7eeecf8273f1d`. [Current production](https://citysight.vercel.app)
2. Stage this exact application commit with the production Supabase bindings. If approved for the public launch, enable `CITYSIGHT_INITIAL_AREA=enabled` in the Production scope. Preserve the absence of the refresh flag and bearer. Verify the health SHA, all prepared and acquired areas, domain ownership, RPC permissions, capacity limits and browser workflows on the staged target before assigning the public domain.
3. Recheck the public hostname without a bypass or credentials. For an application regression, restore the fallback deployment to the CitySight production domain and verify its health SHA and pilot data. For any acquisition incident disable the initial-acquisition flag and redeploy the approved build. Preserve the existing immutable snapshots and migration ledger. The optional GitHub login connection is still required only for automatic Vercel Git builds; this release used a direct source deployment.

CitySight derives from the supplied BinSight specification, with AI-assisted engineering. OSM and Bangkok source credits accompany the observations, maps and reports. Competition eligibility remains unverified pending the applicable rules.
