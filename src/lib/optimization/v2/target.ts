import type { Context } from "./context";
import type { LayoutBin, LayoutEvaluation, TargetCoverageResult } from "./contracts";

type Memberships = (site: LayoutBin) => number[];
type Counts = Uint16Array;

export function requiredMass(total: number, pct: number) {
  if (total === 0 || pct === 0) return 0;
  return Math.max(Number.MIN_VALUE, total * (pct / 100));
}

/** Relative tolerance on positive mass. Zero must never meet a positive target. */
export function reaches(actual: number, required: number) {
  return actual >= required || (actual > 0 && required - actual <= required * 64 * Number.EPSILON);
}

export function coveredMass(c: Context, counts: Counts) {
  c.work.add("search", counts.length);
  return c.model.cells.reduce((sum, cell, i) => sum + (counts[i] ? cell.demand : 0), 0);
}

export interface TargetBounds {
  lowerBound: number;
  impossible: boolean;
  upperBoundPct: number | null;
  fallbackMinimumCertified?: boolean;
  certificate: NonNullable<TargetCoverageResult["certificate"]> | null;
}

export function targetBounds(
  c: Context, baseline: Counts, required: number, sites: LayoutBin[], memberships: Memberships,
): TargetBounds {
  const baselineMass = coveredMass(c, baseline);

  const union = baseline.slice();
  let largestGain = 0;
  for (const site of sites) {
    let gain = 0;
    for (const i of memberships(site)) {
      c.work.add("search");
      union[i] = 1;
      if (!baseline[i]) gain += c.model.cells[i].demand;
    }
    largestGain = Math.max(largestGain, gain);
  }
  const p = c.scenario.policy;
  const movable = p.mode === "relocate" ? p.movableBinIds.length : 0;
  // Allow every move to retain ALL its original coverage and contribute a full extra site.
  // Disregarding mutual overlap, costs and separation makes this an optimistic relaxation.
  const gap = required - baselineMass;
  const ratio = largestGain > 0 ? gap / largestGain : 0;
  // Round the relaxed ratio conservatively; subtraction may cancel near the target.
  const tolerance = largestGain > 0 ? 64 * Number.EPSILON * required / largestGain : 0;
  // Every accepted layout has at most 150 bins; 151 suffices to certify exceeding that ceiling.
  const lowerBound = ratio === Infinity ? 151 : Math.min(151, Math.max(0, Math.ceil(ratio - tolerance) - movable));
  const installLimit = p.mode === "ideal" ? p.totalBins : p.maxNewBins;
  const affordable = Math.floor(Math.round(p.budgetTHB * 100) / Math.round(p.installationCostTHB * 100));
  const unionMass = coveredMass(c, union);
  const certificate = !reaches(unionMass,required) ? "site_union"
    : lowerBound > Math.min(installLimit, 150 - c.g.existing.length) ? "installation_bound"
    : lowerBound > affordable ? "budget_bound" : null;
  return {lowerBound, impossible: certificate !== null, certificate,
    upperBoundPct: c.model.scenarioTotal ? 100 * unionMass / c.model.scenarioTotal : null};

}

export function targetResult(c: Context, evaluation: LayoutEvaluation, bounds: TargetBounds): TargetCoverageResult {
  const requestedPct = c.scenario.targetCoveragePct!;
  const achievedPct = evaluation.metrics.coveragePct;
  const { installationTHB, relocationTHB, totalTHB } = evaluation.costs;
  const known = achievedPct !== null;
  const met = known && evaluation.feasible && reaches(achievedPct, requestedPct);
  return {
    requestedPct, achievedPct, fallbackMinimumCertified: !met && evaluation.feasible && bounds.fallbackMinimumCertified === true, certificate: known && !met ? bounds.certificate : null, upperBoundPct: bounds.upperBoundPct,
    // A known, positive surface with an empty observed inventory has zero mapped coverage.
    baselinePct: known ? evaluation.baseline.coveragePct ?? 0 : null,
    status: !known ? "undefined" : met ? "met" : bounds.impossible ? "infeasible_on_candidates" : "heuristic_shortfall",
    lowerBoundNewBins: known ? bounds.lowerBound : null,
    retained: evaluation.layout.filter(b => b.action === "retain").length,
    relocated: evaluation.layout.filter(b => b.action === "relocate").length,
    installed: evaluation.layout.filter(b => b.action === "install").length,
    installationTHB, relocationTHB, totalTHB,
  };
}
