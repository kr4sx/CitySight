import type { ScreenedStreet } from "./geometry";
import { installationSchedule } from "./installation";
import { diagnoseCoverage } from "./diagnostics";
import type { Context } from "./context";
import type {
  LayoutBin,
  LayoutEvaluation,
  LayoutMetrics,
  PlacementIssue,
  EvaluatedBin,
} from "./contracts";

function score(c: Context, layout: LayoutBin[], supported: boolean) {
  const cells = c.model.cells;
  const nearest = new Float64Array(cells.length).fill(Infinity),
    counts = new Uint16Array(cells.length);
  const members = layout.map((b) => {
    const hits: number[] = [];
    if (c.inArea(b))
      c.distances(b).forEach((d, i) => {
        nearest[i] = Math.min(nearest[i], d);
        if (d <= c.scenario.coverageRadiusM) {
          hits.push(i);
          counts[i]++;
        }
      });
    return hits;
  });
  let finite = 0,
    weighted = 0,
    covered = 0,
    overlap = 0,
    high = 0;
  const details: LayoutEvaluation["cells"] = cells.map((cell, i) => {
    const d = nearest[i],
      hit = counts[i] > 0;
    if (Number.isFinite(d)) {
      finite += cell.demand;
      weighted += d * cell.demand;
    }
    if (hit) covered += cell.demand;
    else if (
      c.model.highDemandThreshold !== null &&
      cell.demand >= c.model.highDemandThreshold
    )
      high++;
    if (counts[i] > 1) overlap += cell.demand;
    const cellSupported =
      supported &&
      (c.scenario.distance.mode !== "walking" || !!c.routes.snap(c.points[i]));
    return {
      id: cell.id,
      distanceM: cellSupported && Number.isFinite(d) ? d : null,
      covered: cellSupported ? hit : null,
      coveringBins: counts[i],
      status: !cellSupported
        ? "unsupported"
        : Number.isFinite(d)
          ? "reachable"
          : "unreachable",
    };
  });
  const total = c.model.scenarioTotal,
    known = total > 0 && supported;
  const metrics: LayoutMetrics = {
    coveragePct: known ? (100 * covered) / total : null,
    improvementPP: null,
    reachableDemandPct: known ? (100 * finite) / total : null,
    weightedMeanDistanceM: supported && finite ? weighted / finite : null,
    uncoveredHighDemandCells: known ? high : null,
    overlappingDemand: known ? overlap : null,
    overlappingDemandPct: known ? (100 * overlap) / total : null,
  };
  return { metrics, details, members, counts };
}
export function evaluate(c: Context, layout: LayoutBin[]): LayoutEvaluation {
  const issues: PlacementIssue[] = [];
  const issue = (
    code: PlacementIssue["code"],
    binIds: string[],
    message: string,
    severity: PlacementIssue["severity"] = "error",
  ) => issues.push({ code, binIds, message, severity });
  const policy = c.scenario.policy,
    supported = c.routes.network.status !== "unsupported";
  const existingScore = score(
    c,
    c.g.existing,
    supported && c.g.existing.length > 0,
  );
  const baseline = existingScore.metrics;
  const { metrics, details, members, counts } = score(c, layout, supported);
  metrics.improvementPP =
    metrics.coveragePct !== null && baseline.coveragePct !== null
      ? metrics.coveragePct - baseline.coveragePct
      : null;
  const used = new Set(layout.map((b) => b.existingBinId));
  if (policy.mode !== "ideal")
    for (const b of c.g.existing)
      if (!used.has(b.id))
        issue(
          "missing_existing_bin",
          [b.id],
          "Observed bin missing from layout.",
        );
  let installs = 0,
    installation = 0,
    relocation = 0;
  const streets = c.scenario.installationPriorities ? new Map<string, ScreenedStreet>() : null;
  const result = layout.map((b, i): EvaluatedBin => {
    const original = c.originals.get(b.existingBinId ?? ""),
      action = c.action(b),
      cost = c.cost(b),
      included = c.inArea(b),
      p = c.g.plane.project(b.coordinate);
    if (!included) issue("outside_area", [b.id], "Outside the study area.");
    if (action === "install") {
      installs++;
      installation += cost;
    } else relocation += cost;
    if (action === "relocate") {
      if (policy.mode === "ideal")
        issue(
          "ideal_existing_moved",
          [b.id],
          "Free reuse requires the original location.",
        );
      else if (
        policy.mode === "add" ||
        !policy.movableBinIds.includes(b.existingBinId!)
      )
        issue("fixed_bin_moved", [b.id], "Fixed observed bin moved.");
    }
    let suggestedSnap: EvaluatedBin["suggestedSnap"] = null;
    if (action !== "retain" || policy.mode === "ideal") {
      const s = c.g.placement(p);
      if (s && s.d <= 1) streets?.set(b.id, s.street);
      if (!s || s.d > 1) {
        issue(
          "off_eligible_way",
          [b.id],
          "Proposed position is off an eligible street.",
        );
        if (s)
          suggestedSnap = {
            coordinate: c.g.plane.invert(s.point),
            distanceM: s.d,
          };
      }
    }
    if (c.scenario.distance.mode === "walking" && !c.routes.snap(p))
      issue(
        "unroutable",
        [b.id],
        "No unambiguous pedestrian segment within snap tolerance.",
        "warning",
      );
    for (let j = 0; j < i; j++)
      if (
        c.metric(layout[j].coordinate, b.coordinate) <
        (c.scenario.minSeparationM ?? 20)
      ) {
        const inherited =
          policy.mode !== "ideal" &&
          action === "retain" &&
          c.action(layout[j]) === "retain";
        issue(
          "separation",
          [layout[j].id, b.id],
          "Below minimum separation.",
          inherited ? "warning" : "error",
        );
      }
    let coveredDemand = 0,
      exclusiveDemand = 0;
    for (const j of members[i]) {
      coveredDemand += c.model.cells[j].demand;
      if (counts[j] === 1) exclusiveDemand += c.model.cells[j].demand;
    }
    return {
      ...b,
      originalCoordinate: original?.coordinate ?? null,
      action,
      included,
      costTHB: cost / 100,
      suggestedSnap,
      coveredDemand,
      exclusiveDemand,
      status: "requires_field_verification",
    };
  });
  if (policy.mode !== "ideal" && installs > policy.maxNewBins)
    issue("new_bin_limit", [], "New installation count exceeds policy.");
  if (policy.mode === "ideal" && layout.length !== policy.totalBins)
    issue("total_bin_count", [], "Ideal network count differs from target.");
  const total = installation + relocation,
    budget = Math.round(policy.budgetTHB * 100);
  if (total > budget) issue("budget", [], "Layout exceeds budget.");
  const evaluation: LayoutEvaluation = {
    layout: result,
    issues,
    feasible: !issues.some((i) => i.severity === "error"),
    cells: details,
    metrics,
    baseline,
    highDemandThreshold: c.model.highDemandThreshold,
    costs: {
      installationTHB: installation / 100,
      relocationTHB: relocation / 100,
      totalTHB: total / 100,
      budgetTHB: budget / 100,
      utilizationPct: budget ? (100 * total) / budget : null,
    },
  };
  if (streets) evaluation.installation = installationSchedule(c, evaluation, members, existingScore.members, streets);
  if (c.scenario.coverageDiagnostics) evaluation.coverageDiagnostics = diagnoseCoverage(c, evaluation);
  return evaluation;
}
