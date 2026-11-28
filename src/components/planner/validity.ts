import type { PlanningSettingsV2 } from "@/lib/contracts-v2";
import type { PlacementIssue } from "@/lib/optimization/v2/contracts";
import type { PlannerResult } from "./api-v2";

export const ISSUE_COPY: Record<PlacementIssue["code"], string> = {
  outside_area: "Outside the study area — excluded from all metrics.",
  off_eligible_way: "Not on an installation-eligible way. Bridges, crossings, steps and other excluded structures can carry pedestrian routes but are not bin sites.",
  separation: "Closer than the minimum separation to another bin.",
  unroutable: "Walking distance unsupported here: no unambiguous pedestrian segment within the snap tolerance. Its catchment is not counted as reachable.",
  fixed_bin_moved: "A fixed mapped basket was moved.",
  missing_existing_bin: "A mapped basket is missing from the layout.",
  new_bin_limit: "More new installations than the policy allows.",
  budget: "The layout costs more than the budget.",
  total_bin_count: "The ideal network does not have the requested number of bins.",
  ideal_existing_moved: "Free reuse of an original basket requires its original location.",
};

export interface Validity {
  /** True only when the result may be presented as a recommendation. */
  valid: boolean;
  reasons: string[];
}
/**
 * Whether the latest engine result can be presented as a valid recommendation. Exploratory
 * metrics stay visible either way, but invalid or unsupported results are labelled as such.
 */
export function recommendationValidity(result: PlannerResult | null, settings: PlanningSettingsV2, gates: { placement: boolean; walking: boolean }, placementEvidence: boolean): Validity {
  if (!result) return { valid: false, reasons: ["No evaluated result yet."] };
  const reasons: string[] = [];
  const e = result.evaluation;
  const walking = settings.distanceMode === "network";
  const errors = e.issues.filter((i) => i.severity === "error");
  if (errors.length) reasons.push(`Constraint violations: ${[...new Set(errors.map((i) => i.code.replace(/_/g, " ")))].join(", ")}.`);
  if (walking) {
    if (!gates.walking) reasons.push("Walking-distance results are held pending the engine release gate.");
    if (result.network.status === "unsupported" || result.plan?.stopReason === "routing_unsupported") reasons.push("Walking routing is unsupported for this input.");
    const unroutable = e.issues.filter((i) => i.code === "unroutable").flatMap((i) => i.binIds);
    if (unroutable.length) reasons.push(`${unroutable.length} site${unroutable.length > 1 ? "s" : ""} cannot be routed unambiguously on the pedestrian network.`);
  }
  if (!gates.placement && placementEvidence && e.layout.some((b) => b.action !== "retain")) reasons.push("Installation eligibility is unverified: the engine does not yet honour placement exclusions.");
  if (e.metrics.coveragePct === null) reasons.push("Coverage is unavailable for this layout.");
  return { valid: reasons.length === 0, reasons };
}
