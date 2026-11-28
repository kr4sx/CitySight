import "server-only";
import path from "node:path";
import type { BBox } from "./contracts";
import { containsBox, deriveStudyArea } from "./derive-study-area";
import { InputError } from "./optimization/spatial";
import { preparedAreas } from "./area-catalog";
import { readHostedArea } from "./data/areas/hosted.server";
import { AreaStore } from "./data/areas/cache";
import { areaId, InvalidArea, parseArea, routingBox } from "./data/areas/geography";
import type { PreparedSnapshot } from "./data/areas/contract";

const store = new AreaStore(path.join(process.cwd(), "data/bangkok"));
const snapshots = new Map<string, PreparedSnapshot>();

export async function resolveStudyArea(bbox: BBox): Promise<PreparedSnapshot> {
  try {
    parseArea(bbox.join(","));
  } catch (e) {
    if (e instanceof InvalidArea) throw new InputError(e.message, 400);
    throw e;
  }
  let item = await store.get(bbox);
  if (!item) {
    const covering = preparedAreas.find(a => containsBox(a.bbox, bbox));
    if (covering) item = await store.get(covering.bbox);
  }
  const key = item?.key ?? "hosted:" + areaId(bbox);
  let parent = snapshots.get(key);
  if (!parent) {
    const acquired: PreparedSnapshot | null = item
      ? JSON.parse(item.plain.toString("utf8"))
      : await readHostedArea(bbox);
    if (!acquired) throw new InputError("No prepared observations cover this rectangle. Choose a prepared area or request its initial acquisition.", 404);
    const dates = new Map(acquired.provenance.map(p => [p.sourceId, p.upstreamTimestamp]));
    parent = {
      ...acquired,
      dataset: {
        ...acquired.dataset,
        sources: acquired.dataset.sources.map(s => ({ ...s, upstreamTimestamp: dates.get(s.id) ?? null })),
      },
    };
    if (snapshots.size >= 2) snapshots.delete(snapshots.keys().next().value!);
    snapshots.set(key, parent);
  }
  if (parent.bbox.join() === bbox.join()) return parent;
  const subset = deriveStudyArea(parent, bbox);
  const buffered = subset.network && containsBox(subset.network.routingRequestBbox, routingBox(bbox));
  return {
    ...parent, ...subset, areaId: areaId(bbox), derivedFrom: parent.snapshotId,
    network: buffered ? subset.network : null,
    networkUnavailable: buffered ? null : parent.networkUnavailable ?? "The acquired routing buffer does not cover this selection.",
  };
}
