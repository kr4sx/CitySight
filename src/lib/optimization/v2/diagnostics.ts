import type { Context } from "./context";
import type { CoverageDiagnostics, CoverageGapReason, LayoutEvaluation } from "./contracts";

/** Classify uncovered positive demand. Distances use the exact active distance model.
 * The current-layout bound additionally includes submitted off-sample coordinates. */
export function diagnoseCoverage(c: Context, evaluation: LayoutEvaluation): CoverageDiagnostics {
  const radius = c.scenario.coverageRadiusM, separation = c.scenario.minSeparationM ?? 20;
  const sites = c.g.sites.filter(s => c.inArea(s));
  const points = sites.map(s => c.g.plane.project(s.coordinate));
  const nearestSite = c.routes.nearestSources(points, c.points);
  const nearestOriginal = c.routes.nearestSources(c.g.existing.map(b => c.g.plane.project(b.coordinate)), c.points);
  const remaining = sites.filter(s => evaluation.layout.every(b => c.metric(b.coordinate,s.coordinate) >= separation));
  const open = c.routes.nearestSources(remaining.map(s => c.g.plane.project(s.coordinate)), c.points);
  const count = evaluation.layout.filter(b => b.action === "install").length;
  const policy = c.scenario.policy;
  const noSlots = evaluation.layout.length >= 150 || (policy.mode === "ideal" ? evaluation.layout.length >= policy.totalBins : count >= policy.maxNewBins);
  const noBudget = Math.round(evaluation.costs.totalTHB * 100) + Math.round(policy.installationCostTHB * 100) > Math.round(policy.budgetTHB * 100);
  const known = c.routes.network.status !== "unsupported" && c.model.scenarioTotal > 0;
  const causes: CoverageDiagnostics["causes"] = {};
  let screenedMass = 0, augmentedMass = 0, uncoveredDemand = 0;
  evaluation.cells.forEach((cell,i) => {
    const mass = c.model.cells[i].demand;
    const candidateCanCover = nearestSite[i] <= radius;
    const inUnion = candidateCanCover || nearestOriginal[i] <= radius;
    if (inUnion) screenedMass += mass;
    if (inUnion || cell.covered === true) augmentedMass += mass;
    if (cell.covered || mass === 0) return;
    const eligibleAfterSeparation = open[i] <= radius;
    let reason: CoverageGapReason;
    if (cell.status === "unsupported") reason = "unsupported_snap";
    else if (!candidateCanCover && nearestOriginal[i] <= radius) reason = "original_only";
    else if (sites.length === 0) reason = "no_candidates";
    else if (!Number.isFinite(nearestSite[i])) reason = "disconnected";
    else if (!candidateCanCover) reason = "outside_candidate_radius";
    else if (!eligibleAfterSeparation) reason = "separation";
    else if (noSlots) reason = "installation_limit";
    else if (noBudget) reason = "budget_limit";
    else reason = "available_site";
    cell.gap = {reason, nearestCandidateDistanceM: Number.isFinite(nearestSite[i]) ? nearestSite[i] : null,
      candidateCanCover, eligibleAfterSeparation, screenedWayNearby: c.g.screenedWayNearby(c.points[i],radius)};
    causes[reason] = (causes[reason] ?? 0) + mass;
    uncoveredDemand += mass;
  });
  const percent = (mass: number) => known ? 100 * mass / c.model.scenarioTotal : null;
  return {screenedUpperBoundPct: percent(screenedMass), upperBoundPct: percent(augmentedMass),
    candidateCount: sites.length, uncoveredDemand, causes};
}
