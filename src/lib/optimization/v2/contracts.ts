import type { Coordinate, UrbanDataset } from "../../contracts";

export interface PlanningWeights { complaint: number; food: number; market: number; retail: number; transit: number }
export type WeightPreset = "balanced" | "complaint_driven" | "commercial" | "transit_focused" | "custom";

export interface DemandBrush {
  center: Coordinate;
  radiusM: number;
  /** Signed peak adjustment in relative demand units per cell. */
  intensity: number;
}

export interface SurfaceOptions {
  method?: "grid" | "gaussian";
  bandwidthM?: number;
  preset?: WeightPreset;
  weights?: PlanningWeights;
  adjustments?: DemandBrush[];
}

export interface WayTopology {
  wayId: string;
  /** Original ordered vertex IDs, aligned one-to-one with StreetWay.coordinates. */
  nodeIds: string[];
  pedestrianAccess?: "allowed" | "restricted" | "unknown";
  structure?: "at_grade" | "bridge" | "tunnel" | "unknown";
  wheelchair?: "yes" | "limited" | "no" | "unknown";
  sidewalk?: "yes" | "no" | "unknown";
}

export type DistanceOptions =
  | { mode: "straight_line" }
  | { mode: "walking"; profile?: "pedestrian" | "wheelchair"; maxSnapM?: number };

export type LayoutPolicy =
  | { mode: "add"; budgetTHB: number; installationCostTHB: number; maxNewBins: number }
  | { mode: "relocate"; budgetTHB: number; installationCostTHB: number; relocationCostTHB: number; maxNewBins: number; movableBinIds: string[] }
  | { mode: "ideal"; budgetTHB: number; installationCostTHB: number; totalBins: number };

export interface PlanningScenario {
  targetCoveragePct?: number;
  installationPriorities?: boolean;
  coverageDiagnostics?: boolean;
  surface?: SurfaceOptions;
  distance: DistanceOptions;
  policy: LayoutPolicy;
  coverageRadiusM: number;
  minSeparationM?: number;
}

export interface LayoutBin {
  id: string;
  coordinate: Coordinate;
  /** Links to the observed record. Original coordinates are never overwritten. */
  existingBinId?: string;
}

interface BaseRequest {
  version: "2";
  dataset: UrbanDataset;
  topology?: WayTopology[];
}

export type PlanningRequest = BaseRequest & (
  | { operation: "demand"; surface?: SurfaceOptions }
  | { operation: "prepare"; scenario: PlanningScenario }
  | { operation: "generate"; scenario: PlanningScenario }
  | { operation: "evaluate"; scenario: PlanningScenario; layout: LayoutBin[] }
  | { operation: "compare"; scenario: PlanningScenario; alternatives: { id: string; layout: LayoutBin[]; scenario?: PlanningScenario }[] }
);

export interface SurfaceCell {
  id: string;
  coordinate: Coordinate;
  factors: PlanningWeights;
  observedDemand: number;
  adjustment: number;
  demand: number;
}

export interface DemandSurface {
  method: "grid" | "gaussian";
  bandwidthM: number | null;
  normalizedWeights: PlanningWeights;
  cells: SurfaceCell[];
  observedTotal: number;
  scenarioTotal: number;
  /** Grid: 0.20 constant. Gaussian: 90th percentile of positive scenario demand. */
  highDemandThreshold: number | null;
}

export interface CandidateSite {
  id: string;
  coordinate: Coordinate;
  existingBinId?: string;
  status: "requires_field_verification";
}

export interface NetworkSummary {
  status: "not_requested" | "unsupported" | "geometry_only" | "partial_topology" | "node_topology";
  nodes: number;
  links: number;
  components: number;
  waysWithNodeIds: number;
  routedWays: number;
}

export interface PlacementIssue {
  severity: "warning" | "error";
  code: "outside_area" | "off_eligible_way" | "separation" | "unroutable" | "fixed_bin_moved" |
    "missing_existing_bin" | "new_bin_limit" | "budget" | "total_bin_count" | "ideal_existing_moved";
  binIds: string[];
  message: string;
}

export interface EvaluatedBin extends LayoutBin {
  originalCoordinate: Coordinate | null;
  action: "retain" | "install" | "relocate";
  included: boolean;
  costTHB: number;
  coveredDemand: number;
  exclusiveDemand: number;
  suggestedSnap: { coordinate: Coordinate; distanceM: number } | null;
  status: "requires_field_verification";
}

export interface LayoutMetrics {
  coveragePct: number | null;
  improvementPP: number | null;
  reachableDemandPct: number | null;
  /** Mean over finite reachable demand only. See reachableDemandPct. */
  weightedMeanDistanceM: number | null;
  uncoveredHighDemandCells: number | null;
  overlappingDemand: number | null;
  overlappingDemandPct: number | null;
}

export type CoverageGapReason = "unsupported_snap" | "no_candidates" | "disconnected" | "outside_candidate_radius"
  | "original_only" | "separation" | "installation_limit" | "budget_limit" | "available_site";
export interface CoverageGap {
  reason: CoverageGapReason;
  nearestCandidateDistanceM: number | null;
  candidateCanCover: boolean;
  eligibleAfterSeparation: boolean;
  screenedWayNearby: boolean;
}
export interface CoverageDiagnostics {
  screenedUpperBoundPct: number | null;
  upperBoundPct: number | null;
  candidateCount: number;
  uncoveredDemand: number;
  causes: Partial<Record<CoverageGapReason, number>>;
}
export interface LayoutEvaluation {
  installation?: import("./installation").InstallationSchedule;
  coverageDiagnostics?: CoverageDiagnostics;
  highDemandThreshold: number | null;
  layout: EvaluatedBin[];
  feasible: boolean;
  issues: PlacementIssue[];
  costs: { installationTHB: number; relocationTHB: number; totalTHB: number; budgetTHB: number; utilizationPct: number | null };
  baseline: LayoutMetrics;
  metrics: LayoutMetrics;
  cells: { id: string; gap?: CoverageGap; distanceM: number | null; covered: boolean | null; coveringBins: number; status: "reachable" | "unreachable" | "unsupported" }[];
}

export interface TargetCoverageResult {
  requestedPct: number;
  upperBoundPct?: number | null;
  fallbackMinimumCertified?: boolean;
  certificate?: "site_union" | "budget_bound" | "installation_bound" | null;
  achievedPct: number | null;
  baselinePct: number | null;
  status: "met" | "infeasible_on_candidates" | "heuristic_shortfall" | "undefined";
  lowerBoundNewBins: number | null;
  retained: number;
  relocated: number;
  installed: number;
  installationTHB: number;
  relocationTHB: number;
  totalTHB: number;
}

interface BaseResponse {
  version: "2";
  datasetMode: UrbanDataset["mode"];
  warnings: string[];
}

export type PlanningResponse = BaseResponse & (
  | { operation: "demand"; surface: DemandSurface }
  | { operation: "prepare"; surface: DemandSurface; network: NetworkSummary; candidates: CandidateSite[] }
  | { operation: "generate"; surface: DemandSurface; network: NetworkSummary; evaluation: LayoutEvaluation;
      plan: { target?: TargetCoverageResult; method: string; requestedTotal: number | null; achievedTotal: number; stopReason: "target_reached" | "no_marginal_gain" | "constraints" | "routing_unsupported" | "budget_exhausted" | "installation_limit" | "work_limit" | "no_eligible_sites" | "step_limit" } }
  | { operation: "evaluate"; network: NetworkSummary; evaluation: LayoutEvaluation }
  | { operation: "compare"; alternatives: { id: string; network: NetworkSummary; evaluation: LayoutEvaluation }[];
      /** One record per alternative after the first, which is the comparison reference. */
      deltas: { id: string; coveragePP: number | null; meanDistanceM: number | null; costTHB: number }[] }
);

