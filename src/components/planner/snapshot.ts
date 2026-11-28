import type { UrbanDataset } from "@/lib/contracts";
import type { PlannerResult } from "./api-v2";
import { isModified, wireRecommended, type PlannerState } from "./state";
import type { Validity } from "./validity";
import { stampDataset, type SavedV2, type ReportRow } from "../state/scenarios";

export function buildSnapshot(name: string, data: UrbanDataset, state: PlannerState, result: PlannerResult, fixture: boolean, validity: Validity): SavedV2 {
  const e = result.evaluation, s = state.settings;
  const byId = new Map(e.installation?.steps.map(step => [step.id,step]));
  const rows: ReportRow[] = result.bins
    .filter((b) => b.action !== "retain")
    .map((b): ReportRow => ({ installation: byId.get(b.id), rank: b.rank, id: b.id, lon: b.lon, lat: b.lat, action: b.action, costTHB: b.costTHB, marginalDemandCovered: byId.has(b.id) ? byId.get(b.id)!.marginalPP * result.surface.scenarioTotal / 100 : null, coveredDemand: b.coveredDemand ?? null, exclusiveDemand: b.uniqueDemandCovered, siteStatus: "requires_field_verification", reasons: b.reasons, originalLon: b.originalLon, originalLat: b.originalLat }))
    .sort((a,b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
  const counts = { retain: 0, install: 0, relocate: 0 };
  for (const b of e.layout) counts[b.action]++;
  const warnings = [...result.warnings, ...validity.reasons.map((r) => "Not a valid recommendation: " + r), ...e.issues.map((i) => `${i.severity}: ${i.message}`)];
  return {
    kind: "v2",
    id: `v2:${crypto.randomUUID()}`,
    name,
    savedAt: new Date().toISOString(),
    dataset: stampDataset(data, fixture),
    planningMode: s.mode,
    distanceMode: s.distanceMode === "network" ? "walking" : "straight_line",
    coverageRadiusM: s.coverageRadiusM,
    manuallyModified: isModified(state),
    modelVersion: "V2 engine (contract version 2)",
    warnings: [...new Set(warnings)],
    demand: { method: result.surface.method, bandwidthM: result.surface.bandwidthM, weights: result.surface.normalizedWeights, adjustments: s.demand.adjustments.length, observedTotal: result.surface.observedTotal, scenarioTotal: result.surface.scenarioTotal },
    report: {
      rows,
      metrics: {
        existingMappedBins: state.observed.length,
        newInstallations: counts.install,
        relocations: counts.relocate,
        totalBins: e.layout.length,
        totalCostTHB: e.costs.totalTHB,
        budgetTHB: s.objective === "target" && s.targetBudgetTHB == null ? null : e.costs.budgetTHB,
        baselineCoveragePct: e.baseline.coveragePct,
        proposedCoveragePct: e.metrics.coveragePct,
        coverageImprovementPP: e.metrics.improvementPP,
        baselineMeanDistanceM: e.baseline.weightedMeanDistanceM,
        proposedMeanDistanceM: e.metrics.weightedMeanDistanceM,
        reachableDemandPct: e.metrics.reachableDemandPct,
        baselineUncoveredHighDemandCells: e.baseline.uncoveredHighDemandCells,
        proposedUncoveredHighDemandCells: e.metrics.uncoveredHighDemandCells,
        feasible: e.feasible,
      },
    },
    settings: structuredClone(s),
    ...(result.plan?.target && !isModified(state) ? { targetSearch: result.plan.target } : {}),
    evaluatedLayout: e.layout,
    recommendedLayout: wireRecommended(state),
    metrics: e.metrics,
    baseline: e.baseline,
    recommendationMetrics: result.recommendedEvaluation?.metrics ?? (state.recommended && !isModified(state) ? e.metrics : null),
    costs: e.costs,
    issues: e.issues,
    network: result.network,
  };
}
