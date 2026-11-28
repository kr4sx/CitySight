import type { OptimizationResult, OptimizationSettings, UrbanDataset, UrbanFeature } from "@/lib/contracts";
import { postJson } from "./http";

/**
 * Classic V1 payload compaction: strips display-only fields and rounds coordinates to six
 * decimals. V1 only — V2 requests keep exact observed coordinates (risk F20).
 */
export function compactV1(d: UrbanDataset): UrbanDataset {
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  return {
    ...d,
    features: d.features.map((f) => {
      const out: UrbanFeature = { id: f.id, kind: f.kind, lon: r(f.lon), lat: r(f.lat), source: f.source };
      if (f.observedAt !== undefined) out.observedAt = f.observedAt;
      if (f.complaintSubtype !== undefined) out.complaintSubtype = f.complaintSubtype;
      if (f.resolved !== undefined) out.resolved = f.resolved;
      return out;
    }),
    ways: d.ways.map((w) => ({ ...w, coordinates: w.coordinates.map(([x, y]) => [r(x), r(y)] as [number, number]) })),
  };
}

export const V1_DEFAULTS: OptimizationSettings = { budgetTHB: 150000, costPerBinTHB: 7500, coverageRadiusM: 150, maxNewBins: 20 };
export const V1_PRESETS: { label: string; settings: Partial<OptimizationSettings> }[] = [
  { label: "฿60k · 8 bins", settings: { budgetTHB: 60000, maxNewBins: 8 } },
  { label: "฿300k · 40 bins", settings: { budgetTHB: 300000, maxNewBins: 40 } },
];
/** Classic UI bounds (engine accepts wider ranges). */
export function validateV1(s: OptimizationSettings): string | null {
  if (!Number.isFinite(s.budgetTHB) || s.budgetTHB < 0) return "Budget must be zero or more.";
  if (!Number.isFinite(s.costPerBinTHB) || s.costPerBinTHB <= 0) return "Cost per bin must be positive.";
  if (!Number.isFinite(s.coverageRadiusM) || s.coverageRadiusM < 25 || s.coverageRadiusM > 1000) return "Coverage radius must be 25–1,000 m.";
  if (!Number.isInteger(s.maxNewBins) || s.maxNewBins < 0 || s.maxNewBins > 500) return "Maximum new bins must be a whole number from 0 to 500.";
  return null;
}
export function optimizeV1(dataset: UrbanDataset, settings: OptimizationSettings, signal?: AbortSignal) {
  return postJson<OptimizationResult>("/api/optimize", { dataset: compactV1(dataset), settings }, signal);
}
export const V1_MODEL_VERSION = "1.0.0";
