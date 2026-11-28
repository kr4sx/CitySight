import type { UrbanDataset } from "@/lib/contracts";
import type { DatasetReference } from "@/lib/optimization/v2/transport";

// Only the verified area loader registers references. Other callers keep explicit-dataset transport.
const snapshots = new WeakMap<UrbanDataset, string>();
const identities = new WeakMap<UrbanDataset, number>();
let nextIdentity = 0;
export function registerSnapshot(dataset: UrbanDataset, snapshotId: string) {
  // The supported transport version uses a SHA-256 content digest. Other formats remain usable explicitly.
  if (dataset.mode === "real" && /^[a-f0-9]{64}$/.test(snapshotId))
    snapshots.set(dataset, snapshotId);
}
export function snapshotReference(
  dataset: UrbanDataset,
  walking: boolean,
): DatasetReference | null {
  const snapshotId = snapshots.get(dataset);
  return snapshotId
    ? {
        snapshotId,
        bbox: dataset.bbox,
        geometry: walking ? "walking" : "observations",
      }
    : null;
}
export function datasetKey(dataset: UrbanDataset) {
  const snapshotId = snapshots.get(dataset);
  if (snapshotId) return JSON.stringify([snapshotId, dataset.bbox]);
  if (!identities.has(dataset)) identities.set(dataset, ++nextIdentity);
  return "explicit:" + identities.get(dataset);
}
