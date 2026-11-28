import type { Coordinate } from "@/lib/contracts";
import type { DemandAdjustment } from "@/lib/contracts-v2";
import { haversineM, round6 } from "../map/geo";
import { MAX_ADJUSTMENTS } from "./api-v2";

export type BrushTool = "select" | "add" | "reduce" | "erase";
export interface BrushSettings {
  radiusM: number;
  amount: number;
  intensity: number;
}
/** Observed-scale defaults: peak .10 × .6 = .06 demand-index units per dab (risk F36). */
export const DEFAULT_BRUSH: BrushSettings = { radiusM: 120, amount: 0.1, intensity: 0.6 };
export const BRUSH_RANGE = { radiusM: [25, 400], amount: [0.02, 0.5], intensity: [0.1, 1] } as const;
export const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
export const dabPeak = (b: BrushSettings, tool: "add" | "reduce") => round4((tool === "reduce" ? -1 : 1) * b.amount * b.intensity);

/** Resample a stroke so consecutive dab centres are half a brush radius apart. */
export function sampleStroke(path: Coordinate[], radiusM: number): Coordinate[] {
  if (!path.length) return [];
  const step = radiusM / 2;
  const out: Coordinate[] = [path[0]];
  let last = path[0];
  for (let i = 1; i < path.length; i++) {
    let a = last;
    const b = path[i];
    let d = haversineM(a, b);
    while (d >= step) {
      const t = step / d;
      const p: Coordinate = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      out.push(p);
      a = p;
      d = haversineM(a, b);
    }
    last = a;
  }
  return out;
}
let counter = 0;
export function makeDabs(points: Coordinate[], brush: BrushSettings, tool: "add" | "reduce", existing: number): { dabs: DemandAdjustment[]; truncated: boolean } {
  const room = Math.max(0, MAX_ADJUSTMENTS - existing);
  const delta = dabPeak(brush, tool);
  const dabs = points.slice(0, room).map((p) => ({ id: `dab:${Date.now().toString(36)}:${++counter}`, lon: round6(p[0]), lat: round6(p[1]), radiusM: brush.radiusM, delta, profile: "gaussian" as const }));
  return { dabs, truncated: points.length > room };
}
/** Erase removes whole adjustments whose centres fall within the eraser radius; observations are untouched. */
export function eraseAlong(adjustments: DemandAdjustment[], path: Coordinate[], radiusM: number): DemandAdjustment[] {
  return adjustments.filter((a) => !path.some((p) => haversineM(p, [a.lon, a.lat]) <= radiusM));
}
