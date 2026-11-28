import type { UrbanDataset, UrbanFeature, Coordinate } from "../../contracts";
import { projection, distance, limit, Work } from "../spatial";
import type {
  PlanningWeights,
  SurfaceOptions,
  DemandSurface,
  SurfaceCell,
} from "./contracts";
export const factors = [
  "complaint",
  "food",
  "market",
  "retail",
  "transit",
] as const;
type Factor = (typeof factors)[number];
const presets = {
  balanced: [40, 25, 15, 10, 10],
  complaint_driven: [60, 16, 10, 8, 6],
  commercial: [20, 35, 20, 15, 10],
  transit_focused: [25, 15, 10, 10, 40],
};
const vector = (values: number[]): PlanningWeights => ({
  complaint: values[0],
  food: values[1],
  market: values[2],
  retail: values[3],
  transit: values[4],
});
export function weights(o: SurfaceOptions) {
  const v = o.weights
    ? factors.map((f) => o.weights![f])
    : presets[o.preset === "custom" ? "balanced" : (o.preset ?? "balanced")];
  const max = Math.max(...v);
  const ratios = v.map((n) => (max ? n / max : 0)),
    sum = ratios.reduce((a, b) => a + b, 0);
  return vector(ratios.map((n) => (sum ? n / sum : 0)));
}
export function intensity(f: UrbanFeature, now: number) {
  if (f.kind !== "complaint") return 1;
  const age = (now - Date.parse(f.observedAt ?? "")) / 86400000;
  const base = {
    missing_bin: 1,
    litter: 0.8,
    overflow: 0.35,
    damaged_bin: 0.1,
    illegal_dumping: 0,
    missed_collection: 0,
    unknown: 0.1,
  }[f.complaintSubtype ?? "unknown"];
  return base * (age >= 0 ? 2 ** (-age / 60) : 0.75) * (f.resolved ? 0.5 : 1);
}
export type SurfaceInputs = Pick<UrbanDataset, "bbox" | "features" | "sources" | "generatedAt">;

export function surface(
  dataset: SurfaceInputs,
  o: SurfaceOptions = {},
  work = new Work(),
): DemandSurface {
  const plane = projection(dataset.bbox),
    cols = Math.ceil(plane.width / 50),
    rows = Math.ceil(plane.height / 50);
  limit(cols * rows <= 12500, "grid");
  const normalizedWeights = weights(o),
    method = o.method ?? "grid",
    sigma = o.bandwidthM ?? 75;
  const cells: SurfaceCell[] = [],
    centres: Coordinate[] = [],
    totals: PlanningWeights[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const p: Coordinate = [
        (50 * c + Math.min(plane.width, 50 * (c + 1))) / 2,
        (50 * r + Math.min(plane.height, 50 * (r + 1))) / 2,
      ];
      centres.push(p);
      totals.push(vector([0, 0, 0, 0, 0]));
      cells.push({
        id: `cell:${c}:${r}`,
        coordinate: plane.invert(p),
        factors: vector([0, 0, 0, 0, 0]),
        observedDemand: 0,
        adjustment: 0,
        demand: 0,
      });
    }
  const unavailable = new Set(
    dataset.sources.filter((s) => s.status === "unavailable").map((s) => s.id),
  );
  const obs: { p: Coordinate; index: number; f: Factor; value: number }[] = [];
  const now = Date.parse(dataset.generatedAt);
  for (const feature of dataset.features) {
    const f = feature.kind;
    if (f === "bin" || f === "other" || unavailable.has(feature.source))
      continue;
    const value = intensity(feature, now);
    if (!value) continue;
    const p = plane.project([feature.lon, feature.lat]),
      index =
        Math.min(rows - 1, Math.floor(p[1] / 50)) * cols +
        Math.min(cols - 1, Math.floor(p[0] / 50));
    totals[index][f] += value;
    obs.push({ p, index, f, value });
  }
  for (const { p, index, f, value } of obs) {
    const mass = (value / Math.max(3, totals[index][f])) * normalizedWeights[f];
    const kernel: [number, number][] = [];
    let sum = 0;
    if (method === "gaussian" && mass > 0) {
      const c0 = Math.max(0, Math.floor((p[0] - 3 * sigma) / 50)),
        c1 = Math.min(cols - 1, Math.floor((p[0] + 3 * sigma) / 50));
      const r0 = Math.max(0, Math.floor((p[1] - 3 * sigma) / 50)),
        r1 = Math.min(rows - 1, Math.floor((p[1] + 3 * sigma) / 50));
      work.add("kernel", (r1 - r0 + 1) * (c1 - c0 + 1));
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c,
            d = distance(p, centres[i]);
          if (d > 3 * sigma) continue;
          const k = Math.exp(-0.5 * (d / sigma) ** 2);
          kernel.push([i, k]);
          sum += k;
        }
    }
    if (sum)
      for (const [i, k] of kernel) cells[i].factors[f] += (mass * k) / sum;
    else cells[index].factors[f] += mass;
  }
  let observedTotal = 0,
    scenarioTotal = 0;
  const brushes = (o.adjustments ?? []).map((b) => ({
    ...b,
    p: plane.project(b.center),
  }));
  const edge = Math.exp(-4.5);
  cells.forEach((cell, i) => {
    cell.observedDemand = Object.values(cell.factors).reduce(
      (a, b) => a + b,
      0,
    );
    let brush = 0;
    for (const b of brushes) {
      const q = (distance(b.p, centres[i]) / b.radiusM) ** 2;
      if (q < 1)
        brush += (b.intensity * (Math.exp(-4.5 * q) - edge)) / (1 - edge);
    }
    cell.demand = Math.max(
      0,
      cell.observedDemand + Math.max(-1, Math.min(1, brush)),
    );
    cell.adjustment = cell.demand - cell.observedDemand;
    observedTotal += cell.observedDemand;
    scenarioTotal += cell.demand;
  });
  const positive = cells
    .map((c) => c.demand)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  return {
    cells,
    method,
    normalizedWeights,
    bandwidthM: method === "grid" ? null : sigma,
    observedTotal,
    scenarioTotal,
    highDemandThreshold: positive.length
      ? method === "grid"
        ? 0.2
        : positive[Math.floor(0.9 * positive.length)]
      : null,
  };
}
