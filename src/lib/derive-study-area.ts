import { createHash } from "node:crypto";
import type { BBox } from "./contracts";
import type { StudyAreaSnapshot } from "./study-area";
import { intersects } from "./data/osm";
import { inside } from "./data/provider";

export function containsBox(parent: BBox, child: BBox) {
  return parent[0] <= child[0] && parent[1] <= child[1] && parent[2] >= child[2] && parent[3] >= child[3];
}

/** Select observations from one complete covering acquisition. Retain the entire buffered
 * routing graph: clipping graph edges to the smaller study rectangle would break valid detours. */
export function deriveStudyArea(parent: StudyAreaSnapshot, bbox: BBox): StudyAreaSnapshot {
  if (!containsBox(parent.bbox, bbox)) throw new RangeError("Outside acquired study area");
  if (parent.bbox.every((value,i) => value === bbox[i])) return parent;
  const features = parent.dataset.features.filter(f => inside([f.lon, f.lat], bbox));
  const ways = parent.dataset.ways.filter(w => intersects(w.coordinates, bbox));
  const counts = new Map<string, number>();
  for (const row of [...features, ...ways]) counts.set(row.source, (counts.get(row.source) ?? 0) + 1);
  const sources = parent.dataset.sources.map(s => ({...s, recordCount: counts.get(s.id) ?? 0}));
  const id = createHash("sha256").update(JSON.stringify(["area-subset-v1",parent.snapshotId,bbox])).digest("hex");
  return {
    schemaVersion: "1", bbox, snapshotId: id,
    dataset: {...parent.dataset, areaLabel: `Bangkok · ${bbox.map(n => n.toFixed(5)).join(", ")}`, bbox, features, ways, sources},
    network: parent.network && {...parent.network, studyBbox: bbox},
  };
}
