import type { BBox } from "@/lib/contracts";
import type { CoverageGap, CoverageGapReason, LayoutEvaluation, TargetCoverageResult } from "@/lib/optimization/v2/contracts";
import { projection } from "@/lib/optimization/spatial";
import type { ViewCell } from "./api-v2";

export type CoverageClass = "covered" | "uncovered" | "unroutable";
export type CoverageCell = ViewCell & { classification: CoverageClass; gap?: CoverageGap };

export const gapReasons: Record<CoverageGapReason, { label: string; detail: string }> = {
  unsupported_snap: {label: "Unsupported network position", detail: "The cell centre lacks a supported, unambiguous snap to the pedestrian graph."},
  no_candidates: {label: "No eligible sites", detail: "The screened candidate set has no usable installation site for this calculation."},
  disconnected: {label: "No connected candidate route", detail: "No screened candidate has a supported walking route to this cell."},
  outside_candidate_radius: {label: "Beyond candidate reach", detail: "The nearest screened candidate is beyond the selected coverage radius."},
  original_only: {label: "Original bin position only", detail: "An original mapped position can cover the cell, but the supplied layout leaves it uncovered."},
  separation: {label: "Minimum separation", detail: "Covering candidates conflict with the separation required by this layout. A different layout could leave different sites available."},
  installation_limit: {label: "Installation limit", detail: "A covering site exists, but this layout cannot add another bin under the count limit."},
  budget_limit: {label: "Spending limit", detail: "A covering site exists, but this layout has insufficient remaining installation budget."},
  available_site: {label: "Available covering site", detail: "A covering site remains available under the tested placement constraints. The supplied layout leaves this cell uncovered."},
};

export function targetConclusion(target: TargetCoverageResult) {
  if (target.status === "met") return "The layout reaches the target.";
  if (target.status === "undefined") return "Coverage is unavailable for this demand surface or routing network.";
  if (target.certificate === "site_union") return "Even the union of all screened sites and original bin positions falls below the target.";
  if (target.certificate === "budget_bound") return "The installation lower bound costs more than the spending limit.";
  if (target.certificate === "installation_bound") return "The installation lower bound exceeds the allowed bin count.";
  return "The search stopped below the target. A different feasible layout may reach it.";
}

export const coverageColours: Record<CoverageClass, string> = { covered: "#268873", uncovered: "#da8f22", unroutable: "#9266bd" };

export function diagnosticCells(surface: ViewCell[], exact: LayoutEvaluation): CoverageCell[] {
  const byId = new Map(exact.cells.map(c=>[c.id,c]));
  return surface.flatMap(cell => {
    const e = byId.get(cell.id);
    if (!e || cell.demand <= 0) return [];
    const reason = e.gap?.reason;
    const classification: CoverageClass = e.covered === true ? "covered" :
      reason === "unsupported_snap" || reason === "disconnected" ? "unroutable" : "uncovered";
    return [{...cell, distanceM:e.distanceM, covered:e.covered, coveringBins:e.coveringBins, status:e.status, classification, gap:e.gap}];
  });
}

export function cellShapes(bbox: BBox, cells: CoverageCell[], show: Record<CoverageClass,boolean>): GeoJSON.FeatureCollection {
  // Match the engine's southwest-origin 50 m grid, including narrow northern and eastern edge cells.
  const plane = projection(bbox);
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  for (const cell of cells) {
    if (!show[cell.classification]) continue;
    const [x,y] = plane.project([cell.lon,cell.lat]);
    const west = 50*Math.floor(x/50), south=50*Math.floor(y/50);
    const east=Math.min(west+50,plane.width), north=Math.min(south+50,plane.height);
    const sw=plane.invert([west,south]), ne=plane.invert([east,north]);
    features.push({type:"Feature", properties:{id:cell.id, classification:cell.classification},
      geometry:{type:"Polygon", coordinates:[[sw,[ne[0],sw[1]],ne,[sw[0],ne[1]],sw]]}});
  }
  return {type:"FeatureCollection",features};
}

export const stopExplanations = {
  target_reached: "Requested target or count reached.",
  no_marginal_gain: "No permitted next move increased coverage. This stopping rule alone cannot establish infeasibility.",
  constraints: "No further move was accepted under the current constraints.",
  routing_unsupported: "The supplied network cannot support the requested distance calculation.",
  budget_exhausted: "The remaining budget cannot fund another improving action.",
  installation_limit: "The installation or total-layout limit was reached.",
  work_limit: "The computational work limit was reached. Further search may improve this result.",
  no_eligible_sites: "No eligible candidate sites were available.",
  step_limit: "The bounded search exhausted its steps. Further search may improve this result.",
} satisfies Record<NonNullable<import("./api-v2").PlannerResult["plan"]>["stopReason"], string>;
