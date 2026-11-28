import type { StudyAreaSnapshot } from "../../study-area";

/** Resolver metadata stays outside the strict UrbanDataset planner input. */
export interface PreparedSnapshot extends StudyAreaSnapshot {
  areaId: string;
  persistedAt: string;
  freshUntil: string;
  provenance: { sourceId: string; upstreamTimestamp: string | null }[];
  networkSha256: string | null;
  networkUnavailable: string | null;
  derivedFrom?: string;
}
