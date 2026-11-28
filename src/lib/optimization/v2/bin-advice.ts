import type { ScreenedStreet } from "./geometry";
import type { Coordinate, UrbanDataset } from "../../contracts";
import { distance, projection } from "../spatial";

export const SITE_RADIUS_M = 100;
export const BIN_TYPES = {
  standard: "Standard mixed-waste bin",
  capacity: "High-capacity mixed-waste bin",
  dual: "Dual-stream waste and recycling station",
  food: "Food-oriented waste separation station",
  enclosed: "Covered or enclosed public bin",
} as const;
export type BinType = keyof typeof BIN_TYPES;
export const ADVICE_NOTE =
  "Recommended bin types are indicative planning suggestions based on surrounding mapped activity. Actual specifications, capacity, cost and collection arrangements require field verification.";
export interface SiteAdvice {
  type: BinType;
  reason: string;
  evidence:
    | "Multiple supporting indicators"
    | "Limited supporting indicators"
    | "Insufficient specialised evidence";
  counts: {
    food: number;
    retail: number;
    market: number;
    transit: number;
    bin: number;
    complaint: number;
    overflow: number;
  };
  highDemand: boolean;
  unavailableSources: string[];
  street?: ScreenedStreet;
}
export function adviceLookup(dataset: UrbanDataset) {
  const plane = projection(dataset.bbox);
  const missing = new Set(
    dataset.sources.filter((s) => s.status === "unavailable").map((s) => s.id),
  );
  const available = new Set(
    dataset.sources.filter((s) => s.status !== "unavailable").map((s) => s.id),
  );
  if (dataset.mode === "real") {
    for (const source of ["osm", "traffy"])
      if (!available.has(source)) missing.add(source);
  }
  const observations = dataset.features
    .filter((f) => available.has(f.source))
    .map((f) => ({
      kind: f.kind,
      subtype: f.complaintSubtype,
      point: plane.project([f.lon, f.lat]),
    }));
  return (
    coordinate: Coordinate,
    highDemand: boolean,
    street?: ScreenedStreet,
  ): SiteAdvice => {
    const centre = plane.project(coordinate);
    const counts = {
      food: 0,
      retail: 0,
      market: 0,
      transit: 0,
      bin: 0,
      complaint: 0,
      overflow: 0,
    };
    for (const f of observations) {
      if (distance(centre, f.point) > SITE_RADIUS_M) continue;
      if (f.kind !== "other") counts[f.kind]++;
      if (f.kind === "complaint" && f.subtype === "overflow") counts.overflow++;
    }
    const { food, market, retail, transit, overflow } = counts;
    let type: BinType = "standard",
      evidence: SiteAdvice["evidence"] = "Insufficient specialised evidence";
    let reason =
      "Nearby mapped activity provides insufficient evidence for a specialised unit.";
    if (
      food + market >= 3 &&
      food + market > retail &&
      (market > 0 || food >= 4)
    ) {
      type = "food";
      evidence =
        market && food
          ? "Multiple supporting indicators"
          : "Limited supporting indicators";
      reason = `Mapped food outlets (${food}) and markets (${market}) suggest checking separated food collection and hygiene.`;
    } else if (retail >= 3 && retail >= food + market) {
      type = "dual";
      evidence =
        food || market
          ? "Multiple supporting indicators"
          : "Limited supporting indicators";
      reason = `The ${retail} mapped retail sites nearby suggest checking packaging streams and separate collection.`;
    } else if (transit >= 1 && highDemand) {
      type = "capacity";
      evidence = "Multiple supporting indicators";
      reason = `Transit observations (${transit}) coincide with elevated modelled demand. Check space and required capacity.`;
    } else if (overflow >= 1 || transit >= 2) {
      type = "enclosed";
      evidence =
        overflow && transit
          ? "Multiple supporting indicators"
          : "Limited supporting indicators";
      reason = overflow
        ? `Nearby overflow reports (${overflow}) suggest checking containment and collection arrangements.`
        : `Transit observations (${transit}) suggest checking containment and access at this location.`;
    }
    return {
      type,
      reason,
      evidence,
      counts,
      highDemand,
      unavailableSources: [...missing],
      ...(street ? { street } : {}),
    };
  };
}
