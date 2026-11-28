import type {
  BBox,
  Coordinate,
  StreetWay,
  UrbanDataset,
} from "../../contracts";
import type { PlanningRequest, WayTopology } from "./contracts";

export interface DatasetReference {
  snapshotId: string;
  bbox: BBox;
  geometry: "observations" | "walking";
}
export type ReferencedRequest = PlanningRequest extends infer R
  ? R extends PlanningRequest
    ? Omit<R, "dataset" | "topology"> & { datasetRef: DatasetReference }
    : never
  : never;

type Network = { ways: StreetWay[]; topology: WayTopology[] };
/** Preserve the previous V2 browser wire precision. Original bin coordinates stay exact. */
export function wireDataset(
  dataset: UrbanDataset,
  net: Network | null,
  walking: boolean,
): { dataset: UrbanDataset; topology?: WayTopology[] } {
  const ways = walking && net ? net.ways : dataset.ways;
  const rounded = ways.map((w) => ({
    ...w,
    coordinates: w.coordinates.map(([x, y]): Coordinate => [
      Math.round(x * 1e6) / 1e6,
      Math.round(y * 1e6) / 1e6,
    ]),
  }));
  return {
    dataset: { ...dataset, ways: rounded },
    ...(walking && net ? { topology: net.topology } : {}),
  };
}
