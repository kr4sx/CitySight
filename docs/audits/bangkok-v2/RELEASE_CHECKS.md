# Area cache and mathematical acceptance

## Disposable PostgreSQL

PostgreSQL 17.5 passed the area-cache migration and verification on 28 November 2026. The tested migration SHA-256 was `23a2695e41e2369277028177b9eaead75cc86e4d16a40a2be1f058805d1177e7`. The test container had networking disabled. Two independent PostgreSQL sessions connected over local Unix sockets. A service role with BYPASSRLS had no direct table privileges and could use the three definer RPCs. Neither browser role could use those RPCs or access the table. RLS was enabled.

One of two concurrent claims for different rectangles acquired a lease. The other waited and returned throttled. Tests passed for a 90-second global cooldown, one active lease, two claims per client and six overall per 24 hours, 64 persistent rows, a 16 MiB aggregate storage ceiling, expired or incorrect leases, a rolled-back transaction and a failed acquisition. The database accepted 655,360 compressed bytes and rejected 655,361. It rejected malformed, absent or empty successful payloads. Reading an existing snapshot required no new lease. Replaying the original finish could neither overwrite nor delete its data. The source observation and fetch tables stayed empty. The cache functions contain no provider, Vault, scheduler, pg_net or dblink calls. The test-only dblink extension creates the independently contending sessions.

Run `bash tests/integration/initial-area-cache.sh` from the repository root. It creates and removes its own network-isolated container. The SQL assertions require the dedicated disposable test database. Hosted migration history and runtime provider controls require separate deployment verification.

## Packaged genuine Bangkok acquisitions

The local audit read the versioned, content-verified acquisitions for six areas. It checked source counts, attribution and retrieval times, feature coordinates, source and network checksums, OSM way/node alignment and placement exclusions. The engine ran a budget objective and a 25% target in both checkbox states for each distance model. All 48 recommendations passed exact evaluation with identical coordinates, metrics, costs and feasibility. All 12 grid/Gaussian mass comparisons agreed to within 1e-9. The OSM archive supplied no upstream epoch. Traffy counts refer to the classified bounded sample.

| Area | Points | Streets | Mapped bins | Classified complaints | Fixed-bin walking target result | Relocatable walking target result |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Siam–Chula | 410 | 1,183 | 5 | 32 | 25.63% | 25.69% |
| Asok | 222 | 450 | 1 | 2 | 25.20% | 25.25% |
| Silom | 300 | 523 | 0 | 10 | 25.24% | 25.24% |
| Chatuchak | 72 | 424 | 6 | 0 | 26.91% | 26.91% |
| Custom rectangle near Ari | 99 | 292 | 0 | 3 | 26.78% | 26.78% |
| Min Buri | 24 | 223 | 0 | 1 | 19.18%, target infeasible on candidates | 19.18%, target infeasible on candidates |

The 25% target was met in 22 of the 24 target checks. Min Buri's walking upper bound excludes 25% for the screened candidate model. The straight-line planner met 25% there. Each scenario used a 60,000 THB budget, at most eight new installations, 7,500 THB installation cost, 2,500 THB relocation cost, a 150 m coverage radius, 75 m Gaussian bandwidth and maximum walking snap distance of 35 m. Results represent modelled coverage. Study areas with zero mapped bins may contain unrecorded facilities.

The V2 Siam–Chula snapshot was acquired from OSM at 13:24:57.786 UTC and includes 1,183 study-area streets. Its provider epoch and precise source counts are recorded separately from the older public fallback snapshot.

Run `npx --no-install tsx tests/optimization/areas-audit.ts`. The checked-in output includes every snapshot identity, source timestamp, street and observation count, objective, cost and achieved percentage. [Machine-readable local audit](target-and-budget.jsonl)
