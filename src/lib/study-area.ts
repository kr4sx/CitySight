import type { BBox, UrbanDataset } from "./contracts";
import type { project } from "./data/pedestrian/planning";

/** Navigation envelope, not an administrative boundary or a promise of provider coverage. */
export const BANGKOK_EXTENT: BBox = [100.32, 13.48, 100.97, 13.96];
export const MAX_AREA_SPAN = 0.02;
export type AreaNetwork = ReturnType<typeof project>;
export interface StudyAreaSnapshot {
  schemaVersion: "1";
  snapshotId: string;
  bbox: BBox;
  dataset: UrbanDataset;
  /** Null when a matching genuine walking extract is unavailable. */
  network: AreaNetwork | null;
}
export function validStudyBox(box: readonly number[]): box is BBox {
  const [w,s,e,n] = box;
  return box.length === 4 && box.every(Number.isFinite) && w >= BANGKOK_EXTENT[0] && s >= BANGKOK_EXTENT[1]
    && e <= BANGKOK_EXTENT[2] && n <= BANGKOK_EXTENT[3] && e > w && n > s
    && e-w <= MAX_AREA_SPAN+1e-10 && n-s <= MAX_AREA_SPAN+1e-10;
}

/** Confirm a genuine resolver response belongs to the exact rectangle before publishing it to the workspace. */
export function matchingSnapshot(s: StudyAreaSnapshot | null, box: BBox): s is StudyAreaSnapshot {
  const d = s?.dataset;
  return !!(s && s.schemaVersion === "1" && typeof s.snapshotId === "string" && s.snapshotId &&
    Array.isArray(s.bbox) && s.bbox.join(",") === box.join(",") && d?.schemaVersion === "1" && d.mode === "real" &&
    Array.isArray(d.bbox) && d.bbox.join(",") === box.join(",") && Array.isArray(d.features) && Array.isArray(d.ways) &&
    Array.isArray(d.sources) && d.sources.every(src => src && src.status !== "demo") &&
    d.sources.some(src => src.fetchedAt && src.status !== "unavailable") &&
    (!s.network || (Array.isArray(s.network.studyBbox) && s.network.studyBbox.join(",") === box.join(","))));
}
