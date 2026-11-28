import assert from "node:assert/strict";
import { DEFAULT_BBOX, type UrbanDataset } from "../../src/lib/contracts";
import type { PedestrianSnapshot } from "../../src/lib/data/pedestrian/contract";
import type { WayTopology } from "../../src/lib/optimization/v2/contracts";
import { networkStatistics } from "../../src/lib/data/pedestrian/statistics";
import { coordinate, inside, timestamp } from "../../src/lib/data/provider";
import { intersects } from "../../src/lib/data/osm";
import { directDataset, directNetwork } from "./direct-audit";
import { auditPilotEngine } from "./pilot-engine-audit";
const direct = process.argv.includes("--direct");
const origin = process.env.BINSIGHT_URL;
if (!direct && !origin)
  throw Error("Set BINSIGHT_URL to the authorized deployment");
async function get(path: string) {
  const r = await fetch(new URL(path, origin), {
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(r.status, 200, path);
  return r.json();
}
async function main() {
  const data: UrbanDataset = direct
    ? await directDataset()
    : await get("/api/data?mode=real");
  assert.equal(data.schemaVersion, "1");
  assert.equal(data.mode, "real");
  assert.deepEqual(data.bbox, DEFAULT_BBOX);
  assert.ok(timestamp(data.generatedAt));
  const occupancy = new Map<string, number>(),
    kinds = new Map<string, number>(),
    subtypes = new Map<string, number>();
  const increment = (m: Map<string, number>, k: string) =>
    m.set(k, (m.get(k) ?? 0) + 1);
  for (const list of [data.features, data.ways])
    assert.equal(new Set(list.map((x) => x.id)).size, list.length);
  for (const f of data.features) {
    assert.ok(coordinate(f.lon, f.lat) && inside([f.lon, f.lat], data.bbox));
    assert.ok(
      data.sources.some((s) => s.id === f.source) &&
        f.id.startsWith(f.source + ":"),
    );
    if (f.observedAt) assert.ok(timestamp(f.observedAt));
    if (f.kind === "complaint") {
      assert.ok(
        [
          "missing_bin",
          "overflow",
          "litter",
          "damaged_bin",
          "illegal_dumping",
          "missed_collection",
          "unknown",
        ].includes(f.complaintSubtype!),
      );
      increment(subtypes, f.complaintSubtype!);
    }
    increment(occupancy, [f.lon, f.lat].join(","));
    increment(kinds, f.kind);
  }
  for (const w of data.ways) {
    assert.ok(
      w.coordinates.length >= 2 &&
        w.coordinates.every((p) => coordinate(...p)) &&
        intersects(w.coordinates, data.bbox),
    );
    assert.ok(w.id.startsWith("osm:way/") && w.source === "osm");
  }
  assert.deepEqual(data.sources.map((s) => s.id).sort(), ["osm", "traffy"]);
  for (const s of data.sources) {
    assert.equal(
      s.recordCount,
      [...data.features, ...data.ways].filter((r) => r.source === s.id).length,
    );
    assert.ok(s.attribution);
    if (s.status === "unavailable") assert.equal(s.fetchedAt, null);
    else assert.ok(timestamp(s.fetchedAt));
  }
  console.log(
    JSON.stringify({
      bbox: data.bbox,
      sources: data.sources,
      features: data.features.length,
      ways: data.ways.length,
      kinds: Object.fromEntries(kinds),
      complaintSubtypes: Object.fromEntries(subtypes),
      coincidentPointLocations: [...occupancy.values()].filter((v) => v > 1)
        .length,
      warnings: data.warnings,
    }),
  );
  const { full, compact } = direct
    ? await directNetwork()
    : {
        full: await get("/api/data/pedestrian-network/v2"),
        compact: await get("/api/data/pedestrian-network/v2/planning"),
      };
  assert.deepEqual(full.ways, compact.ways);
  assert.deepEqual(full.topology, compact.topology);
  assert.equal(compact.mode, "real");
  const raw: PedestrianSnapshot = { ...full, ways: full.wayDetails };
  const nodes = new Map(raw.nodes.map((n) => [n.id, n.coordinate]));
  assert.equal(nodes.size, raw.nodes.length);
  const ts = new Map<string, WayTopology>(
    compact.topology.map((t: WayTopology) => [t.wayId, t]),
  );
  assert.equal(ts.size, full.ways.length);
  const details = new Map(raw.ways.map((w) => ["osm:way/" + w.id, w.nodeIds]));
  assert.equal(details.size, full.ways.length);
  for (const t of ts.values())
    assert.deepEqual(t.nodeIds, details.get(t.wayId));
  for (const w of full.ways)
    assert.deepEqual(
      w.coordinates,
      ts.get(w.id)?.nodeIds.map((id) => nodes.get(id)),
    );
  assert.ok(timestamp(raw.source.retrievedAt));
  assert.deepEqual(raw.studyBbox, DEFAULT_BBOX);
  assert.equal(raw.source.id, "osm");
  console.log(JSON.stringify(networkStatistics(raw)));
  assert.ok(
    data.sources.every((s) => s.status === "cached" || s.status === "live"),
    "Missing successful source snapshot",
  );
  if (process.argv.includes("--engine"))
    await auditPilotEngine(data, raw, direct ? undefined : origin);
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
