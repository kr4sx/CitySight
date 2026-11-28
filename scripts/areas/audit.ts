import { gunzipSync } from "node:zlib";
import path from "node:path";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import type { PreparedSnapshot } from "../../src/lib/data/areas/contract";
import { AreaStore } from "../../src/lib/data/areas/cache";
import { digest } from "../../src/lib/data/areas/snapshot";
import { networkStatistics } from "../../src/lib/data/pedestrian/statistics";
import type { PedestrianSnapshot } from "../../src/lib/data/pedestrian/contract";
import { inside } from "../../src/lib/data/provider";
import { project } from "../../src/lib/data/pedestrian/planning";
import { placement } from "../../src/lib/data/pedestrian/placement";
import { areaId, parseArea } from "../../src/lib/data/areas/geography";
import type { BBox } from "../../src/lib/contracts";

export async function auditArea(root: string, box: BBox) {
  const start = performance.now(),
    store = new AreaStore(root);
  const item = await store.get(box);
  assert(item);
  const coldReadMs = performance.now() - start;
  const warmStart = performance.now();
  for (let i = 0; i < 20; i++) assert.equal(await store.get(box), item);
  const warmReadMs = (performance.now() - warmStart) / 20;
  const s: PreparedSnapshot = JSON.parse(item.plain.toString());
  const { snapshotId, ...content } = s;
  assert.equal(snapshotId, digest(JSON.stringify(content)));
  assert.deepEqual(parseArea(s.bbox.join()), box);
  assert.equal(s.areaId, areaId(box));
  const counts: Record<string, number> = {
    bin: 0,
    complaint: 0,
    food: 0,
    retail: 0,
    market: 0,
    transit: 0,
  };
  const dated: Record<string, number> = { traffy: 0, osm: 0 };
  for (const f of s.dataset.features) {
    assert(inside([f.lon, f.lat], box));
    assert(f.id.startsWith(f.source + ":"));
    counts[f.kind]++;
    if (f.observedAt) {
      assert(Number.isFinite(Date.parse(f.observedAt)));
      dated[f.source]++;
    }
  }
  let network = null;
  if (s.networkSha256) {
    const rawBytes = gunzipSync(
      await readFile(path.join(root, "networks", s.networkSha256 + ".json.gz")),
    );
    assert.equal(digest(rawBytes.toString()), s.networkSha256);
    const raw: PedestrianSnapshot = JSON.parse(rawBytes.toString());
    assert.deepEqual(raw.studyBbox, box);
    const compact = project(raw);
    if (s.network) assert.deepEqual(s.network, compact);
    const points = new Map(raw.nodes.map((n) => [n.id, n.coordinate]));
    for (const [i, w] of raw.ways.entries()) {
      const out = compact.ways[i];
      assert.match(w.id, /^[1-9]\d*$/);
      assert.equal(out.id, "osm:way/" + w.id);
      assert.deepEqual(compact.topology[i].nodeIds, w.nodeIds);
      assert.deepEqual(
        out.coordinates,
        w.nodeIds.map((id) => points.get(id)),
      );
      if (placement(w.tags, true) === "excluded")
        assert.equal(out.binPlacement, "excluded");
    }
    const ways = new Map(compact.ways.map((w) => [w.id, w]));
    for (const way of s.dataset.ways) assert.deepEqual(ways.get(way.id), way);
    network = {
      ...networkStatistics(raw),
      studyBbox: raw.studyBbox,
      routingBbox: raw.routingRequestBbox,
      sha256: s.networkSha256,
      fetchedAt: raw.source.retrievedAt,
      upstreamTimestamp: raw.source.upstreamTimestamp,
      compactAvailable: !!s.network,
      unavailableReason: s.networkUnavailable,
    };
  }
  return {
    area: s.dataset.areaLabel,
    bbox: box,
    areaId: s.areaId,
    snapshotId,
    counts,
    studyWays: s.dataset.ways.length,
    observationsWithOriginalTimestamps: dated,
    sources: s.dataset.sources,
    provenance: s.provenance,
    persistedAt: s.persistedAt,
    freshUntil: s.freshUntil,
    network,
    jsonBytes: item.plain.length,
    gzipBytes: item.gzipBytes,
    coldReadMs: +coldReadMs.toFixed(2),
    warmReadMeanMs: +warmReadMs.toFixed(3),
  };
}

async function main() {
  const root = path.resolve("data/bangkok");
  for (const file of (await readdir(path.join(root, "areas")))
    .filter((n) => n.endsWith(".json"))
    .sort()) {
    const p = JSON.parse(
      await readFile(path.join(root, "areas", file), "utf8"),
    );
    const s = JSON.parse(
      gunzipSync(
        await readFile(path.join(root, "objects", p.snapshotId + ".json.gz")),
      ).toString(),
    );
    console.log(JSON.stringify(await auditArea(root, s.bbox)));
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
