# Bangkok demo acquisition

The combined V2 preview includes installation priorities, site-specific bin advice, and the revised acquisition flow. An initial request for a new Bangkok rectangle takes one acquisition slot. Opening a stored rectangle, deriving a supported subrectangle, or rechecking a cached result uses zero slots. Failed acquisitions count because they can consume upstream capacity.

## Limits and provider pacing

| Control | Combined-preview behavior |
| --- | --- |
| Client allowance | 50 admitted attempts in the preceding 24 hours per keyed client bucket |
| Project allowance | 50 admitted attempts total in the preceding 24 hours |
| Minimum spacing | 10 seconds between admitted acquisition starts. One active, five-minute lease prevents overlapping provider fetches. |
| Provider pause | HTTP 429 and HTTP 503 with Retry-After can impose a longer shared pause. The server accepts seconds or an HTTP date. A 429 without a usable header sets a 60-second pause. A throttled Overpass request stops the OSM adapter from immediately trying its alternative. Partial Traffy failures retain a pause alongside any saved OSM snapshot and identify the unavailable source. |
| Geographical bounds | Existing Bangkok extent and maximum rectangle dimensions still apply. Custom requests require same-origin confirmation. |
| Retention | Stored snapshots are immutable. The cache reserves a full 640 KiB for a new result and limits retained data to 96 MiB or 256 completed snapshots. A separate guard stops admissions and writes near 400,000,000 database bytes. |

The previous public application calls the compatible legacy RPC, which retains its 90-second minimum because that application cannot record a fresh provider-directed pause. Both clients share the new daily counters, concurrency lock and stored provider pauses. The versioned RPC supplies a reason and a retry interval where timing is known. Cooldowns and provider errors can be retried after that interval. Storage and snapshot limits can require operator action. Retrying does not evict data.

The acquisition control shows an indeterminate progress indicator while the request is outstanding. It reports the specific admission decision or upstream error and supports keyboard operation and reduced motion. Changing to a prepared area and checking for an existing snapshot remain available. There is no automatic retry.

The Overpass service describes dynamic slots and cooldowns. OpenStreetMap's API usage policy requires a versioned application identifier and limits download concurrency. CitySight also retains bounded requests and serial pagination. The local allowance does not authorise exceeding a provider's current instructions. [Overpass resource management](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) · [OpenStreetMap API usage policy](https://operations.osmfoundation.org/policies/api/)

## Capacity

Before migration the authorised database used 22,116,019 bytes. The four hosted custom snapshots used 359,457 compressed payload bytes, and their table and indexes occupied 442,368 bytes. Previously, the 16 MiB payload limit could reject a full day of maximum-size snapshots. Fifty 640 KiB results require 32,768,000 payload bytes. The 96 MiB cap accommodates this day with the four existing snapshots, reserving space for TOAST, indexes and other database activity through the separate physical-size guard.

Supabase publishes 500 MB per project on Free. This compares measured database usage with that storage allowance. The organisation billing endpoint did not disclose the subscription tier to the management binding. Vercel confirmed Hobby. No plan, paid add-on, compute size or metered service was purchased or upgraded. At maximum payload size the total cache holds 153 snapshots, and small payloads can reach the 256-snapshot count limit. A 50-per-day allowance does not reserve fresh storage indefinitely. [Supabase free database allowance](https://supabase.com/docs/guides/platform/billing-on-supabase)

The migration imports the last 24 hours of historical attempts. Existing snapshot contents and IDs remain intact. Database privileges are restricted to server-side RPCs, browser roles have no direct access, and authenticated pg_net refresh and cron remain disabled. The disposable database suite exercises both capacity limits, growth during a fetch, concurrent admissions, late completions, transaction rollback and provider pauses.

## Hosted acceptance on 28 November 2026

The protected V2 application runs commit `2e730163a5929ca731f40912dd5b0a6a55ff8dab` on the existing CitySight Vercel project. Sign in with project access to open it. The public domain serves the installation-priorities and bin-type release at `ee529f2508b6c6a83bdedcc7c3bc0ea1b1527dc7`. [Combined preview](https://citysight-9c94g63lv-kris33814-1333.vercel.app/optimise) · [Public planner](https://citysight.vercel.app/optimise)

| Check | Observed result |
| --- | --- |
| Hosted database | The migration is recorded as `20261128152606`. RLS and service-only RPC grants passed. There were zero scheduled jobs, queued network requests or active leases after acceptance. [Migration and grants](audits/demo-acquisition/migration.json) · [Final counts](audits/demo-acquisition/hosted.json) |
| Admission | Hosted SQL admitted attempt 50 and rejected attempt 51 for the client and project limits. The lease, cooldown, longer provider pause and cache exemptions passed. Rolling back the probes restored the original four attempts and four snapshots before the browser test. [Repeatable assertions](../tests/integration/hosted-demo-allowance.sql) · [Rollback evidence](audits/demo-acquisition/rollback.json) |
| Genuine acquisition | A desktop browser acquired a previously unprepared Bangkok rectangle in 30.1 seconds. The immutable result contains one OSM observation, 58 street geometries and 417 topology ways. The bounded Traffy sample returned zero matching reports. Both sources retain their retrieval times and attribution. Reopening returned HTTP 200 with the same snapshot ID. The hosted ledger gained exactly one attempt and the database gained one snapshot. [Source details](audits/demo-acquisition/snapshot.json) · [Loading indicator](audits/demo-acquisition/acquiring.webp) |
| Capacity | All four earlier snapshot IDs and payload lengths matched. The five retained payloads now occupy 397,362 bytes. The whole hosted database uses 22,337,203 bytes. [Before and after](audits/demo-acquisition/hosted.json) |
| Browser and APIs | Chromium passed all six pages, desktop and mobile planning, exact relocation, walking, painting, persistence, comparisons and exports. The priority and bin-advice checks covered 20 desktop and 20 mobile walking suggestions. V1 and all five V2 operations passed. Desktop and mobile browsers separately exercised seven controlled failure reasons. [Browser checks](audits/demo-acquisition/browser.json) · [Installation priorities](audits/demo-acquisition/priorities.json) · [Walking graph](audits/demo-acquisition/walking.json) · [Controlled error checks](audits/demo-acquisition/feedback.json) · [Mobile provider pause](audits/demo-acquisition/provider-pause.webp) |
| Build and release gates | Strict type checking and the production build passed, along with 116 ordinary tests and all three independent mathematical release gates. The prior public release passed its anonymous six-page workflow and 108 visual checks. [Public browser acceptance](audits/demo-acquisition/public-browser.json) |

To suspend new acquisitions, disable the deployment's initial-area acquisition flag and redeploy the application. Keep the stored snapshots and the compatible database migration in place. Credentialed hosted refresh and pg_net scheduling remain disabled. [Operations](OPERATIONS.md)
