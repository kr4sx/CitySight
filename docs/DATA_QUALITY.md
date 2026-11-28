# Siam–Chula data quality and integration

The foundation, migrations and pipeline derive from the supplied BinSight engineering specification and prior work. This implementation uses the frozen contracts on main. Longitude precedes latitude throughout the wire format. The pilot is [100.527, 13.738, 100.542, 13.751].

## Reproduce the checks

From the repository root run `npm ci` and `bash tests/data/local.sh` with Docker available. The script starts private disposable PostGIS 17 and loopback PostgREST, executes rollback-only SQL as owner, builds Next, runs the production routes with deterministic provider responses, and removes its containers. Fixture records exercise the real storage path. They describe no field observations. tests/data/database.sql also runs with `psql -X -v ON_ERROR_STOP=1 -f tests/data/database.sql` as owner after the base migration in a fresh disposable database.

Codex 2 should run the following from an authorized environment with access to the public providers and share the aggregate output and tested commit.

```sh
npx tsx tests/data/live-sources.ts
npx tsx src/lib/data/pedestrian/publish.ts
```

The generator uses Overpass then the official OSM map API, writes atomically and reuses an existing artifact. Use --refresh for deliberate regeneration. With a proxy on Node 24 use NODE_USE_ENV_PROXY=1 and the platform trust configuration. Commit src/lib/data/pedestrian/siam-chula.v2.json before building the deployment. Confirm both network routes include the same retrievedAt and version. A missing extract returns HTTP 503. The full endpoint preserves routing and installation evidence, including exclusions. The compact endpoint supplies aligned ways and topology for bidirectional routing. Codex 2 should consume the full placement evidence before presenting any site as screened. Claude should enable walking only on the real pilot after a successful compact read. For contract-compatible illustrative data, GET /api/data?mode=demo.

After an authorized refresh on the verified deployment:

```sh
BINSIGHT_URL="$AUTHORIZED_DEPLOYMENT" npx tsx tests/data/audit.ts
```

This read-only check compares returned counts and source timestamps, point bounds, unique IDs, co-located observations, street intersections, topology alignment and connected components. It reports wheelchair and sidewalk evidence and counts unjoined interior crossings, including pairs with bridge or tunnel evidence. Missing successful sources make the audit fail. A failed refresh must retain prior membership. Review SQL verification in DATABASE_HANDOFF.md and correlate source commits with pg_net response status and timeout. Production credential, Vault, Vercel, scheduler and genuine provider checks belong to Codex 2.

## Interpreting evidence

| Input | Limitation |
| --- | --- |
| Traffy | Three sequential pages at most. District selection applies inside the pilot. Free-text signals and ambiguous classifications create reporting and classification bias. Distinct tickets may coincide geographically. The service may omit event times. |
| OSM baskets | Mapped public basket nodes provide a partial inventory. A field survey is required before drawing conclusions about provision. |
| Commercial and transit features | Mapped POIs proxy activity. Counts and missing categories cannot establish pedestrian volumes. The fallback resolves member nodes of ways and omits relation-only centres. |
| Streets | Whole ways can extend beyond the request. Spatial membership uses exact segment intersection. Node identity alone establishes topological connections. Missing references invalidate a routing extract. |
| Access and placement | Missing wheelchair evidence is unknown. Directed, uncertain and blocked passages are excluded from the undirected walkable graph. Physical access and permission to install a bin require field verification. |

The cloud proxy denied reads of the official public endpoints during this run. Current pilot counts, measured geographic coverage, connected components and routability remain unverified. Historical benchmarks in the supplied specification are excluded from this report. Credit © OpenStreetMap contributors (ODbL) and Traffy Fondue / Bangkok Metropolitan Administration. Confirm Traffy reuse terms before redistribution.
