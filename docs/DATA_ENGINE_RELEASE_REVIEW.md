# Data and planner release review

**Hold pilot installation recommendations and walking results at ambiguous crossings.** This review covers integration commit `82833e7ac1a03a0e64ac53f5afbffbbec79f318e`. The independent checks are published at `adc8740dadbf4b112ae5d0ddfed3ea34f733466a`. The examples below are deterministic synthetic fixtures. Genuine pilot prevalence and operational impact require a successful extract. Review date is 28 November 2026.

## Defects for Codex 2

Run `npx tsx --test tests/integration/engine-release.gate.ts`. This explicit release gate has three failing expected-behaviour tests on the reviewed revision. The ordinary suite runs separately. All 28 ordinary tests passed with zero skips in the disposable PostGIS/PostgREST workflow (bash tests/data/local.sh).

| Priority | Reproduction and impact | Action and acceptance |
| --- | --- | --- |
| High — excluded bridge yields feasible installations | A pedestrian footway with bridge=yes and two aligned OSM member nodes passes through the actual ingestion and projection functions. Raw placement is excluded. There is one walkable link. Prepare's candidate builder emits eight sites and exact evaluation accepts a new installation at the midpoint. Both consumers use the same placement segment index in src/lib/optimization/v2/geometry.ts. Compact topology already contains structure=bridge. Other exclusions such as a mapped crossing can be lost during compaction. | Codex 2 and the data owner should agree how to carry way and node placement exclusions through the wire. Filter candidate generation and manual placement using that evidence. Preserve the link for walking. Verify a bridge-only fixture produces zero candidates and off_eligible_way on a manual install. Check tunnels, crossings and node-specific exclusions before rollout. |
| High — a remote connection masks local ambiguity | A deck crosses an at-grade path without a common node. A ramp elsewhere connects the components. The graph correctly contains four nodes and one component, but routing.ts resolves an exactly tied snap at the crossing to one link. Component equality establishes a route around the block, while the local snap still has two possible levels. This can assign demand to the wrong level and change walking distance. | In src/lib/optimization/v2/routing.ts distinguish ties at a shared local node from ties between distinct local positions on the graph. Treat an unresolved grade tie as unsupported. Keep the test's shared ramp endpoint routable and confirm swapping way IDs cannot change coverage. This extends the existing regression for crossings in different components. |
| Low — classic reported spend can exceed its exact budget | At 0.10 THB each, three affordable placements under a 0.30 THB budget return totalCostTHB=0.30000000000000004. The count is correct. A strict comparison in an export or consumer can mark it over budget. | Use decimal multiplication at the wire boundary in src/lib/optimization/engine.ts consistent with the precision accepted by V1. Verify the raw numeric total equals 0.30. |

The integration branch now contains the third pg_net queue permissions migration from the data handoff. Codex 2 must still verify effective grants on the hosted database before activating refresh.

## Checks and measurements

- A full-grid independent Gaussian calculation at all four Siam–Chula bbox corners matched each cell's food factor within 1e-12 at bandwidths 15, 75 and 300 m. Total mass was 1/3 in each case. The unavailable market source contributed zero.
- Two disconnected fixture streets retained distinct node identities. Moving one bin between them changed coverage from 25% to 75%, a net gain of 50 percentage points. Reachable demand was 75%, the manual coordinate was preserved, the original coordinate remained attached, and the move cost exactly 3.41 THB. Generation and exact evaluation agreed.
- The production Next server passed the classic endpoint and all five V2 operations, including validation and HTTP method checks. The request suite verified the 2 MiB byte cap. TypeScript and the production build passed on Node 24.22.3.
- For the loopback benchmark run `npm run build`, start `npm run start -- -H 127.0.0.1 -p 3100`, then run `npx tsx tests/integration/pilot-size-benchmark.ts http://127.0.0.1:3100`. The synthetic 24-by-24 connected grid spans the actual pilot bbox and has 48 ways, 120 features, 576 routing nodes, 1,104 links, 957 demand cells and 1,677 candidates. Generate produced 11 layout bins including three existing bins. Exact evaluation reproduced the generated evaluation.

| Local HTTP operation | Request bytes | Response bytes | First call (ms) | Median of 7 (ms) | Maximum (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prepare | 62,624 | 405,310 | 231 | 41 | 231 |
| Generate | 62,625 | 335,582 | 724 | 722 | 921 |
| Evaluate | 63,425 | 103,192 | 109 | 42 | 109 |

Timings include reading the response on loopback. Calls ran sequentially in the same process with caching enabled. Geographic extent alone does not establish the real pilot's payload size, component count, latency or compliance with workload limits.

## Genuine source evidence and Windows extraction

The cloud extraction failed on the bounded Overpass and OSM fallback path. The direct audit reported Traffy and OSM reads rejected at 11:11:57 UTC. The enforced cloud network allowlist did not include the providers. The audit exited before computing any pilot counts. CodeRabbit's optional CLI installer also returned HTTP 403. All defect evidence above comes from the independent tests.

On an authorized Windows laptop with Node 24, run the following in PowerShell from a clean CitySight clone. The generator reuses an existing snapshot unless --refresh is supplied. The explicit refresh below requests one current buffered extract and replaces the local artifact only on successful ingestion.

```powershell
git fetch origin refs/heads/audit/data-engine-compatibility
if ($LASTEXITCODE -ne 0) { throw "Git fetch failed" }
git switch --detach FETCH_HEAD
if ($LASTEXITCODE -ne 0) { throw "Could not select the audit revision" }
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed" }
npx.cmd --no-install tsx src/lib/data/pedestrian/publish.ts --refresh
if ($LASTEXITCODE -ne 0) { throw "Pedestrian extraction failed" }
Get-FileHash -Algorithm SHA256 src/lib/data/pedestrian/siam-chula.v2.json
npx.cmd --no-install tsx tests/data/audit.ts --direct --engine
if ($LASTEXITCODE -ne 0) { throw "Pilot quality or engine audit failed" }
```

The artifact is src/lib/data/pedestrian/siam-chula.v2.json. The direct audit reads observations once from Traffy and OSM, checks spatial bounds, identity, source counts, full way membership, alignment, crossing and component statistics, then measures the planner requests through the local handler. It requires no database credentials. Preserve source URL, attribution, retrieval timestamp, artifact SHA-256, checkout SHA and aggregate audit output. Share the artifact on a topic branch for review before building the deployment. Keep complaint descriptions out of evidence.

## Infrastructure handoff

Codex 2 owns the hosted checks. On an authorized preview expose the same committed artifact, provision store access, and confirm the deployed SHA. After an authorized successful refresh, run the read-only audit and planning computations:

```powershell
$env:BINSIGHT_URL = Read-Host "Verified authorized preview origin"
npx.cmd --no-install tsx tests/data/audit.ts --engine
```

Send the deployed SHA, real source counts and timestamps, topology and routed component counts, request and response bytes, HTTP statuses, durations and evaluation results to the data owner. Compare direct and hosted reads with their respective retrieval times. A 413 requires identifying which capacity bound was reached before changing payload representation or model limits. No verified preview URL was published on the reviewed revision.
