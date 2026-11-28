import { snapshotReference } from "../lib/snapshot-reference";
import { describeSources, type SourceEvidence } from "../sources/provenance";
import type { BBox, OptimizationSettings, UrbanDataset } from "@/lib/contracts";
import type { PlanningSettingsV2 } from "@/lib/contracts-v2";
import type { EvaluatedBin, LayoutBin, LayoutMetrics, NetworkSummary, PlacementIssue, PlanningWeights } from "@/lib/optimization/v2/contracts";

/** Dated provenance kept with every saved result. The raw dataset is never stored. */
export interface DatasetStamp {
  snapshotId?: string;
  mode: UrbanDataset["mode"];
  generatedAt: string;
  areaLabel: string;
  bbox: BBox;
  sources: SourceEvidence[];
  warnings: string[];
  fixture: boolean;
}
export function stampDataset(d: UrbanDataset, fixture: boolean): DatasetStamp {
  return {
    mode: d.mode,
    snapshotId: snapshotReference(d, false)?.snapshotId,
    generatedAt: d.generatedAt,
    areaLabel: d.areaLabel,
    bbox: d.bbox,
    sources: describeSources(d),
    warnings: [...d.warnings],
    fixture,
  };
}
export const datasetVersion = (d: Pick<UrbanDataset, "mode" | "generatedAt">) => `${d.mode}:${d.generatedAt}`;

/** One recommended or evaluated site, in a shape shared by V1 and V2 reports. */
export interface ReportRow {
  installation?: import("@/lib/optimization/v2/installation").InstallationStep;
  rank: number | null;
  id: string;
  lon: number;
  lat: number;
  action: "install" | "relocate" | "retain";
  costTHB: number;
  marginalDemandCovered: number | null;
  coveredDemand: number | null;
  exclusiveDemand: number | null;
  siteStatus: "requires_field_verification";
  reasons: string[];
  originalLon: number | null;
  originalLat: number | null;
}
export interface ReportMetrics {
  existingMappedBins: number;
  newInstallations: number;
  relocations: number;
  totalBins: number;
  totalCostTHB: number;
  budgetTHB: number | null;
  baselineCoveragePct: number | null;
  proposedCoveragePct: number | null;
  coverageImprovementPP: number | null;
  baselineMeanDistanceM: number | null;
  proposedMeanDistanceM: number | null;
  reachableDemandPct: number | null;
  baselineUncoveredHighDemandCells: number | null;
  proposedUncoveredHighDemandCells: number | null;
  feasible: boolean | null;
}
export interface DemandStamp {
  method: "grid" | "gaussian";
  bandwidthM: number | null;
  weights: PlanningWeights | null;
  adjustments: number;
  observedTotal: number | null;
  scenarioTotal: number | null;
}
interface Base {
  id: string;
  name: string;
  savedAt: string;
  dataset: DatasetStamp;
  planningMode: "classic" | "expansion" | "relocation" | "ideal";
  distanceMode: "straight_line" | "walking";
  coverageRadiusM: number;
  manuallyModified: boolean;
  modelVersion: string;
  warnings: string[];
  demand: DemandStamp;
  /** V1-shaped projection consumed by Scenarios and Reports. */
  report: { rows: ReportRow[]; metrics: ReportMetrics };
}
export interface SavedV1 extends Base {
  kind: "v1";
  settings: OptimizationSettings;
}
export interface SavedV2 extends Base {
  targetSearch?: import("@/lib/optimization/v2/contracts").TargetCoverageResult;
  kind: "v2";
  settings: PlanningSettingsV2;
  evaluatedLayout: EvaluatedBin[];
  recommendedLayout: LayoutBin[] | null;
  metrics: LayoutMetrics;
  baseline: LayoutMetrics;
  recommendationMetrics: LayoutMetrics | null;
  costs: { installationTHB: number; relocationTHB: number; totalTHB: number; budgetTHB: number; utilizationPct: number | null };
  issues: PlacementIssue[];
  network: NetworkSummary | null;
}
export type SavedScenario = SavedV1 | SavedV2;

export const PLANNING_MODE_LABEL: Record<SavedScenario["planningMode"], string> = {
  classic: "Classic expansion (V1)",
  expansion: "Expansion",
  relocation: "Relocation",
  ideal: "Ideal network",
};
export const DISTANCE_LABEL: Record<SavedScenario["distanceMode"], string> = {
  straight_line: "Straight-line",
  walking: "Walking network",
};

const sameWeights = (a: PlanningWeights | null, b: PlanningWeights | null) =>
  a === b || (!!a && !!b && (Object.keys(a) as (keyof PlanningWeights)[]).every((k) => Math.abs(a[k] - b[k]) < 1e-9));

/** Reasons why `s` cannot be read as a like-for-like comparison against `ref`. */
export function comparabilityIssues(ref: SavedScenario, s: SavedScenario): string[] {
  if (ref.id === s.id) return [];
  const out: string[] = [];
  if (ref.dataset.mode !== s.dataset.mode) out.push("Real and demonstration data are mixed.");
  else if (ref.dataset.bbox.join(",") !== s.dataset.bbox.join(",") || ((ref.dataset.snapshotId && s.dataset.snapshotId) ? ref.dataset.snapshotId !== s.dataset.snapshotId : ref.dataset.generatedAt !== s.dataset.generatedAt)) out.push("Built from a different dataset snapshot.");
  if (ref.dataset.fixture !== s.dataset.fixture) out.push("One result uses the local fixture API.");
  if (ref.coverageRadiusM !== s.coverageRadiusM) out.push(`Coverage radius differs (${ref.coverageRadiusM} m vs ${s.coverageRadiusM} m).`);
  if (ref.distanceMode !== s.distanceMode) out.push("Distance method differs (straight-line vs walking).");
  if (ref.demand.method !== s.demand.method || ref.demand.bandwidthM !== s.demand.bandwidthM) out.push("Demand surface method or bandwidth differs.");
  if (!sameWeights(ref.demand.weights, s.demand.weights)) out.push("Demand weights differ.");
  if (ref.demand.adjustments > 0 || s.demand.adjustments > 0) out.push("Hypothetical demand adjustments change the denominator.");
  if (ref.manuallyModified !== s.manuallyModified) out.push("One layout was edited by hand.");
  return out;
}
/** Cost per percentage point, defined only for a positive, known gain. */
export function costPerPP(m: ReportMetrics): number | null {
  return m.coverageImprovementPP !== null && m.coverageImprovementPP > 0 ? m.totalCostTHB / m.coverageImprovementPP : null;
}
