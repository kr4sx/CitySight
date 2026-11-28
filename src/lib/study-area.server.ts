import "server-only";
import path from "node:path";
import type { BBox } from "./contracts";
import { containsBox, deriveStudyArea } from "./derive-study-area";
import { type StudyAreaSnapshot } from "./study-area";
import { InputError } from "./optimization/spatial";
import { preparedAreas } from "./area-catalog";
import { readHostedArea } from "./data/areas/hosted.server";
import { AreaStore } from "./data/areas/cache";
import { InvalidArea, parseArea } from "./data/areas/geography";
import type { PreparedSnapshot } from "./data/areas/snapshot";

const store = new AreaStore(path.join(process.cwd(), "data/bangkok"));
const snapshots = new Map<string,PreparedSnapshot>();

export async function resolveStudyArea(bbox: BBox): Promise<StudyAreaSnapshot> {
  try { parseArea(bbox.join(",")); } catch (e) {
    if (e instanceof InvalidArea) throw new InputError(e.message,400);
    throw e;
  }
  const parentBox = preparedAreas.find(a => containsBox(a.bbox,bbox))?.bbox ?? bbox;
  const key = parentBox.join(",");
  let parent = snapshots.get(key);
  if (!parent) {
    const item = await store.get(parentBox);
    parent = item ? JSON.parse(item.plain.toString("utf8")) as PreparedSnapshot : await readHostedArea(parentBox) ?? undefined;
    if (!parent) throw new InputError("No prepared observations cover this rectangle. Choose a prepared area or request its initial acquisition.",404);
    const provenance = new Map(parent.provenance.map(source => [source.sourceId,source.upstreamTimestamp]));
    parent = {...parent, dataset:{...parent.dataset, sources:parent.dataset.sources.map(source =>
      ({...source, upstreamTimestamp:provenance.get(source.id) ?? null}))}};
    if (snapshots.size >= 2) snapshots.delete(snapshots.keys().next().value!);
    snapshots.set(key,parent);
  }
  return deriveStudyArea(parent, bbox);
}
