# Corrective release verification on disposable infrastructure

The production build and tests ran on a clean source tree matching all 408 tracked files at `423ce000d247973c83cbf0f10e1e323eef4b7846`. The verification used local PostgreSQL/PostGIS and PostgREST, Node 24, the package lockfile and a separate Next production build directory. All results below were measured on 28 November 2026.

| Check | Observed outcome |
| --- | --- |
| Strict TypeScript and Next production build | Passed. All six application pages and the mathematical, data and acquisition routes built. |
| Ordinary suite | 105 passed, zero skipped. Both database-backed verification suites ran, including real PostgREST RPCs and production HTTP handlers against disposable data. The four workspace tests also passed independently, including the corrected restored-layout message. |
| Independent release gates | 3 passed. The tests cover placement exclusions, grade-separated crossing ambiguity and decimal budget arithmetic. |
| Production-build HTTP contracts | V1, all five V2 operations, bad envelopes and unsupported methods passed. Both pedestrian endpoints matched the genuine packaged OSM artifact with 7,796 nodes and 2,281 ways. The HTTP contract and network checks use explicitly labelled synthetic demand inputs and a hypothetical brush. |
| Mathematical compatibility on stored observations | The six archived genuine Bangkok areas passed 48 budget/target × fixed/movable × straight-line/walking generate-and-exact-evaluate cases. |
| Disposable migration verification | All five ordered migrations applied on a separate database with PostGIS, pg_net, Vault and pg_cron. Five SQL suites passed. Effective Vault schema usage, transient queue SELECT and refresh credential SELECT were false for both browser roles on this disposable instance. No scheduled request was made. |
| Area-cache transactions | The separate network-isolated test passed concurrent claims, role permissions, size/quota limits, rollback, expired/incorrect leases, failure handling and replay immutability. |
| Dependency and secret scans | npm reported zero known vulnerabilities in the production app lockfile, full app dependency tree and operator tools. Gitleaks 8.24.3 scanned 31 commits from the prior V2 preview to the frozen corrective revision and reported no leaks. |

The previous candidate `6759a68bc5b32d43cb6e34c95e4f1d08af722cc8` passed 105 ordinary tests and three independent gates. The intermediate `d712b19ca46c593a6e0864f73597b7e51a8b03b4` revision corrected the restoration notice and also passed the complete ordinary, independent, HTTP and six-area checks. The final revision corrected the mobile planner title layout and extended its responsive browser assertion. The final rerun rebuilt from scratch, repeated the genuine six-area and HTTP checks and used a fresh disposable PostGIS/PostgREST database. The separate five-migration, Vault/queue privilege and area-cache concurrency checks were performed during the earlier corrective-candidate run. Their SQL and the audited package lockfiles are byte-identical across the two revisions.

The database privilege results above apply to the disposable instance. The previously documented managed pg_net queue ACL on hosted Supabase still blocks credentialed scheduling.

Reproduce with `bash tests/data/local.sh`, `npm run test:release`, `bash tests/integration/initial-area-cache.sh`, and `npx --no-install tsx tests/optimization/areas-audit.ts`. With an authorised running origin, run `npm run test:http -- <origin>` and `npx --no-install tsx tests/integration/packaged-network.ts <origin>`. [Uncovered-cell reproduction and evidence](../coverage-gap/README.md)
