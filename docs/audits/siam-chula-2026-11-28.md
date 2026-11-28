# Siam–Chula pilot acquisition, 28 November 2026

The pinned generator produced `src/lib/data/pedestrian/siam-chula.v2.json` at 11:33:25.531 UTC from the official OSM bbox map API. The 1,652,035-byte Git blob (file contents with LF ending) has SHA-256 `9f0ef0c50ab5130db353cdd08871d11291702cba9dfe9c23486cbf3f5d0a51bf`. The source response supplied no upstream epoch. The companion JSON records retrieval times, bounds, provenance, aggregate checks and local engine measurements.

All 2,281 ways intersect the 300 m routing box and 1,183 intersect the study box. The extract retains complete ways, including 921 member nodes outside the routing box. All 11,217 ordered references resolve to coordinates among 7,796 unique original OSM nodes. All 1,183 overlapping ways matched ordered memberships in a separate Overpass observation read. That query returned POI node bodies and street geometry, with no overlap between standalone POI nodes and the routing nodes. A separate official full-way lookup for bridge 33069214 confirmed all three original refs and coordinates and its bridge tag.

The compact walkable graph has 120 components. The pinned planner routes a subset with 137 components. Of 205 pairs of ways with unnoded interior crossings, 204 have bridge or tunnel evidence. The remaining pair has no verified junction. Ingestion excludes 1,727 ways and 697 nodes from placement. All 373 ways identified as a bridge, tunnel or stairs were excluded. Only two ways carry recognized wheelchair evidence.

The direct observation audit completed at 11:34:44.982 UTC with 32 classified complaints, 5 mapped baskets, 286 food, 46 retail, 43 transit and 0 market features, plus 1,183 streets. Two point locations had coincident observations. The complaint sample is bounded and the mapped baskets are an incomplete inventory. The direct data and engine checks passed using live source inputs through local handlers. Generation and exact evaluation agreed. The timing, cost and coverage figures are evidence for the pinned revision and its assumptions.

## Connectivity

All three initial HTTPS proxy tunnels returned HTTP 200 CONNECT. The one-record Traffy probe returned HTTP 500 with upstream headers via Kong and Google. All three actual paginated Traffy requests returned HTTP 201 Created. The Overpass status probe timed out after 25.002 seconds with no HTTP response. The buffered interpreter request also reached its 25-second timeout. The exact cause of those timeouts was undetermined. The OSM capabilities and buffered fallback reads both returned HTTP 200, and the later unbuffered Overpass interpreter POST returned HTTP 200. Cloud settings reported unrestricted egress enforced. There was no proxy access-denied response in this run.

## Codex 2 integration handoff

Review this artifact branch before integration. Verify the Git file hash and package the JSON with both pedestrian API routes. On an authorized preview compare the full and compact topology, retrieval timestamp, and counts with the companion audit. Recheck the previously reported placement and crossing-snap release gates on the release candidate before enabling recommendations. Hosted snapshot freshness requires its own successful refresh and may differ from this direct read.

Network and mapped observations © OpenStreetMap contributors, ODbL. Complaint aggregates are attributed to Traffy Fondue and Bangkok Metropolitan Administration. [OSM attribution and licence](https://www.openstreetmap.org/copyright)
