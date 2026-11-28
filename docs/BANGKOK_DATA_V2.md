# Bangkok data handoff for Codex 2

The V2 resolver serves six verified Bangkok rectangles from read-only, content-addressed files. Operators can prepare arbitrary additional rectangles within the supported Bangkok polygon. The resolver reads an exact prepared rectangle or derives a drawn subarea from a covering catalog entry. An uncovered selection returns 404 when there is no hosted copy. An explicit initial-acquisition action is separately controlled by Codex 2’s deployment switch and database quotas. Frontend map selection, hosted integration and deployment belong to Codex 2. [Shared API](GEOGRAPHICAL_API.md) · [Acquisition evidence](audits/bangkok-v2/README.md)

## Read a selected rectangle

`GET /api/areas/resolve?bbox=100.557,13.733,100.565,13.741` returns Asok. Use a single WGS84 west,south,east,north rectangle. Each dimension is limited to 0.02°. The rectangle must lie strictly inside the pinned Bangkok municipal polygon and the agreed navigation envelope. A routing buffer of approximately 300 m may extend beyond the municipal boundary. The pilot retains its published buffer. [Boundary source, vintage and license](audits/bangkok-v2/BOUNDARY.md)

Use `StudyAreaSnapshot` or its browser-safe extension `PreparedSnapshot` in `src/lib/data/areas/contract.ts`. The SHA-256 `areaId` identifies the exact numeric rectangle. The SHA-256 `snapshotId` binds its data, provider times, versioned topology and persistence metadata. The response supplies `dataset.areaLabel`. Cancel or ignore superseded reads, and key the current model and scenario to the returned snapshot ID. An unavailable network is explicit in `networkUnavailable`.

For the integrated V2 client, send a compact `datasetRef` containing `snapshotId`, `bbox` and `geometry` (walking or observations). For explicit classic or straight-line planning, submit `snapshot.dataset`. For walking, submit `{dataset: {...snapshot.dataset, ways: snapshot.network.ways}, topology: snapshot.network.topology}`. Pair by the same response. The legacy network endpoint only serves the pilot. Using the wrong network can preserve array lengths while moving paths to another city block.

| Read or input state | Client behaviour |
| --- | --- |
| Pending | Keep a visible loading state for the selected rectangle. |
| 200 | Use the selected genuine snapshot. A source labelled unavailable contributes no input. A successful source may contain zero matching records. |
| 304 | Reuse the representation corresponding to the supplied ETag. |
| 400 | Correct a malformed, reversed, oversized or out-of-Bangkok rectangle. |
| 404 | Show the requested rectangle as unprepared. Offer an explicit choice of a prepared rectangle or the genuine pilot. |
| 503 | A prepared file could not be verified or read. Keep any previously verified client copy labelled with its original dates. |

Source retrieval dates are `dataset.sources[].fetchedAt`. Individual complaint creation times and OSM element edit times are `feature.observedAt` where known. `provenance[].upstreamTimestamp` is a separate nullable provider-wide timestamp. The OSM map API did not supply this for the audited acquisitions. `persistedAt` dates local snapshot creation. `freshUntil` uses the oldest contributing read, including routing. Successful inputs have a one-hour freshness window, reduced to 15 minutes for partial inputs. A stale genuine version remains readable. The response includes X-CitySight-Freshness and X-CitySight-Snapshot-Age-Seconds, measured since persistence. Frontends should recompute freshness from the absolute times as the page remains open.

The legacy pilot data GET now rejects demo mode with HTTP 400. Synthetic test fixtures remain isolated. The integrated V2 frontend uses genuine selected areas. Packaged areas work with hosted acquisition disabled.

## Operator preparation

From the repository root on a Linux operator workspace with Node 24, pinned dependencies, `flock` and authorised provider access, run:

```sh
npm ci
bash scripts/areas/prepare.sh 'Custom rectangle near Ari' '100.54018,13.77531,100.54692,13.78163'
bash scripts/areas/prepare.sh --examples
npx --no-install tsx scripts/areas/audit.ts
```

Use `--refresh` to force an authorised provider read for a named selection. Without it, an exact fresh hit verifies and reuses stored bytes. A fresh complete covering snapshot may prepare a smaller selection when it contains both the new study rectangle and the entire new routing buffer. This path filters points, preserves complete ordered way members, original provider dates and the parent snapshot ID. Partial overlap or an expired parent requires acquisition. The public resolver can serve an ephemeral subset of a catalog area. The subset inherits the parent’s retrieval, persistence and freshness dates. Its network retains the parent routing graph for detours when the routing buffer is sufficient. Its network archive checksum refers to that parent archive.

Use one designated staging volume for writers. The kernel file lock serialises operators on that volume, rechecks freshness under the lock and releases on process exit. It does not coordinate independent operator machines. A batch shares one bounded set of Bangkok Traffy pages and filters locally. The pilot uses its existing Pathum Wan query. OSM and Traffy requests run independently. Each area requests OSM points, way members and routing evidence together, with one bounded Overpass attempt and one OSM map fallback. Provider responses are size- and time-limited. Raw complaint descriptions, reporter details and photos are discarded by the adapter.

The on-disk index uses the area digest for direct lookup. The operator writes a gzip snapshot and a separate archival network first, then atomically renames the area pointer. The API verifies the compressed checksum on cold reads, coalesces in-flight loads by immutable object and holds one decompressed byte representation per worker. The resolver caches up to two parsed snapshots. HTTP compression is handled by the serving stack. ETags support conditional reads. The public GET and optimisation handlers can look up previously acquired hosted snapshots. They perform zero provider calls. Additional operator-prepared files ship with the application. Codex 2 owns the separate hosted initial-acquisition action and its database-wide controls. This data milestone was exercised using packaged files and a local production server. [Hosted acquisition contract and limits](GEOGRAPHICAL_API.md#confirmed-initial-acquisition-in-v2-preview)

Each engine input must pass the existing schema and fit within the 2 MiB request limit with 64 KiB reserved for scenario settings and edits. The published resolver body is capped at 4 MiB before compression. The engine's operation-specific work limits still apply. A dense study can require a smaller selection. Both reference and explicit walking requests were tested for the same six genuine areas.

## Verification

```sh
npm run build
npm run typecheck
npm test
npm run test:release
npm run start -- -H 127.0.0.1 -p 3000
# In another terminal, using the running local production build
npx --no-install tsx scripts/areas/verify-http.ts http://127.0.0.1:3000
```

The audit verifies original node/way IDs, node order, exact coordinate agreement, buffered versus study ways, placement exclusions, checksums and source dates. Component counts refer to the existing bidirectionally routable graph profile. Map incompleteness, disconnected components and field-verification requirements remain material to interpretation. The V2 branch has been validated locally. Hosted rollout remains with Codex 2.
