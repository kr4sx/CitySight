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
