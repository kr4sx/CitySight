import path from "node:path";
import { readFile, readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { BBox } from "../../src/lib/contracts";
import { AreaStore, type Pointer } from "../../src/lib/data/areas/cache";
import type { PreparedSnapshot } from "../../src/lib/data/areas/contract";
import { areaId, routingBox } from "../../src/lib/data/areas/geography";
import { digest, prepare } from "../../src/lib/data/areas/snapshot";
import type { PedestrianSnapshot } from "../../src/lib/data/pedestrian/contract";
import { inside } from "../../src/lib/data/provider";

function covers(parent: BBox, child: BBox) {
  return (
    parent[0] <= child[0] &&
    parent[1] <= child[1] &&
    parent[2] >= child[2] &&
    parent[3] >= child[3]
  );
}
// Operator-only. Retain the parent sample scope, dates, identifiers and all complete way members.
export async function deriveContained(
  store: AreaStore,
  box: BBox,
  label: string,
  now = new Date(),
) {
  let files: string[];
  try {
    files = await readdir(path.join(store.root, "areas"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  const buffer = routingBox(box);
  for (const file of files.sort()) {
    if (!/^bkk-[0-9a-f]{64}\.json$/.test(file)) continue;
    const p: Pointer = JSON.parse(
      await readFile(path.join(store.root, "areas", file), "utf8"),
    );
    if (
      !Array.isArray(p.bbox) ||
      !p.complete ||
      Date.parse(p.freshUntil) <= now.getTime() ||
      !covers(p.bbox, box) ||
      file !== areaId(p.bbox) + ".json"
    )
      continue;
    const entry = await store.get(p.bbox);
    if (!entry) continue;
    const s: PreparedSnapshot = JSON.parse(entry.plain.toString());
    if (
      !s.networkSha256 ||
      !s.network ||
      !covers(s.network.routingRequestBbox, buffer)
    )
      continue;
    const rawText = gunzipSync(
      await readFile(
        path.join(store.root, "networks", s.networkSha256 + ".json.gz"),
      ),
    ).toString();
    if (digest(rawText) !== s.networkSha256)
      throw new Error("Covering network checksum mismatch");
    const raw: PedestrianSnapshot = JSON.parse(rawText);
    const features = s.dataset.features.filter((f) =>
      inside([f.lon, f.lat], box),
    );
    const dataset = {
      ...s.dataset,
      areaLabel: label,
      bbox: box,
      generatedAt: now.toISOString(),
      ways: [],
      features,
      sources: s.dataset.sources.map((v) => ({
        ...v,
        recordCount: features.filter((f) => f.source === v.id).length,
      })),
    };
    return prepare(
      dataset,
      { ...raw, studyBbox: box, routingRequestBbox: buffer },
      s.provenance.find((v) => v.sourceId === "osm")?.upstreamTimestamp ?? null,
      now.toISOString(),
      s.snapshotId,
    );
  }
  return null;
}
