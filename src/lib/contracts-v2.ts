/**
 * BinSight v2 PLANNER VIEW MODEL (frontend).
 *
 * Wire contract: src/lib/optimization/v2/contracts.ts, POST /api/optimize/v2.
 * This file is the UI internal model; the adapter in
 * src/components/planner/api-v2.ts translates between the two.
 * Keep the engine contract authoritative.
 *
 * Mathematical logic lives only in the engine. The frontend never computes coverage, distances,
 * demand scores or optimisation results; it only renders what the engine returns.
 */
import type { BBox, Coordinate, OptimizationMetrics, StreetWay, UrbanDataset } from "./contracts";

export const CONTRACT_V2 = "2" as const;

/* ------------------------------------------------------------------ settings */

export type PlanningMode =
  /** Keep every mapped bin where it is; add new bins within the budget. */
  | "expansion"
  /** Mapped bins may move (unless fixed); new bins may also be added; both cost money. */
  | "relocation"
  /** Place `totalBins` bins from scratch; compared against, never replacing, observed bins. */
  | "ideal";

/** "euclidean" = straight-line metres; "network" = shortest path along mapped walkable ways. */
export type DistanceMode = "euclidean" | "network";

/** Routing profile for network mode. Only values listed in capabilities may be sent. */
export type AccessibilityProfile = "any" | "step_free";

/** "grid" = v1 50 m cell aggregation; "kde" = Gaussian kernel density on a regular grid. */
export type DemandSurfaceMethod = "grid" | "kde";

/** Non-negative relative weights. The engine normalises them to sum to 1 and echoes the result. */
export interface DemandWeights {
  complaint: number;
  food: number;
  market: number;
  retail: number;
  transit: number;
}

/**
 * A hypothetical, user-painted demand change (e.g. a festival). Never stored as an observation.
 * Contribution to a cell = delta × profile(distance from centre to cell centre, radiusM).
 * "gaussian": exp(-d² / (2·(radiusM/2)²)) for d ≤ radiusM, else 0.  "flat": 1 for d ≤ radiusM.
 * Units: demand-index units, the same units as DemandCellV2.baseScore.
 */
export interface DemandAdjustment {
  id: string;
  lon: number;
  lat: number;
  radiusM: number; // 10–500
  delta: number; // positive adds demand, negative reduces it; |delta| ≤ 5
  profile: "gaussian" | "flat";
}

export interface DemandModelSettings {
  weights: DemandWeights;
  method: DemandSurfaceMethod;
  /** KDE Gaussian bandwidth (σ) in metres; required when method = "kde", ignored for "grid". */
  bandwidthM: number | null;
  adjustments: DemandAdjustment[];
}

export interface PlanningSettingsV2 {
  mode: PlanningMode;
  /** Absent on saved V1 workspaces, whose objective was budgeted coverage. */
  objective?: "budget" | "target";
  targetCoveragePct?: number;
  /** Optional spending limit specific to coverage-target planning. */
  targetBudgetTHB?: number | null;
  /** Expansion/relocation spending cap. Ideal mode may send null (no budget constraint). */
  budgetTHB: number | null;
  installCostTHB: number;
  /** Cost of moving one existing bin (relocation mode). */
  relocationCostTHB: number;
  /** Expansion/relocation: upper bound on new installations. */
  maxNewBins: number;
  /** Ideal mode: total number of bins in the network. Null otherwise. */
  totalBins: number | null;
  /** Relocation mode: ids of mapped bins (UrbanFeature.id) that must stay in place. */
  fixedBinIds: string[];
  coverageRadiusM: number;
  minSeparationM?: number;
  distanceMode: DistanceMode;
  accessibility: AccessibilityProfile;
  demand: DemandModelSettings;
}

/* -------------------------------------------------------------------- layout */

/** One bin in a layout the client asks the engine to evaluate. */
export interface LayoutBin {
  /** Mapped bins: their UrbanFeature.id. New bins: any stable client id (e.g. "new:3"). */
  id: string;
  kind: "existing" | "new";
  lon: number;
  lat: number;
  /** Relocation mode: pinned by the user. */
  fixed?: boolean;
  /** True when the user placed or dragged this bin by hand. */
  manual?: boolean;
  /** Observed bin identity (UrbanFeature.id) for existing bins; preserved across moves. */
  existingBinId?: string;
}

export interface EvaluatedBin extends LayoutBin {
  /** "relocated" when an existing bin is more than 1 m from its observed position. */
  status: "kept" | "relocated" | "new";
  originalLon: number | null;
  originalLat: number | null;
  /** Straight-line metres between original and proposed positions (existing bins only). */
  movedM: number | null;
  valid: boolean;
  invalidReason: null | "outside_study_area" | "not_on_eligible_way" | "too_close_to_other_bin" | "unreachable_on_network";
  costTHB: number;
  /** Demand cells within the coverage radius of this bin (null when the engine does not report it). */
  cellsCovered: number | null;
  /** Demand within this bin's coverage (index units). */
  coveredDemand?: number | null;
  /** Coverage lost if only this bin were removed (index units). */
  uniqueDemandCovered: number;
  /** Engine hint for an eligible nearby point; never applied without the user's action. */
  suggestedSnap?: { lon: number; lat: number; distanceM: number } | null;
  /** Greedy marginal gain in selection order. Null for evaluated (manual) layouts. */
  marginalDemandCovered: number | null;
  /** Optimiser selection order. Null for evaluated layouts and kept bins. */
  rank: number | null;
  reasons: string[];
  siteStatus: "requires_field_verification";
}

/** An eligible placement point (on a walkable mapped way, inside the study area). */
export interface CandidateSite {
  lon: number;
  lat: number;
  wayId: string;
}

/* ------------------------------------------------------------------- results */

export interface DemandCellV2 {
  id: string;
  lon: number;
  lat: number;
  /** Cell edge in metres (grid spacing). */
  sizeM: number;
  /** Demand from observations under the given weights and method (index units). */
  baseScore: number;
  /** Sum of hypothetical DemandAdjustment contributions (may be negative). */
  adjustment: number;
  /** max(0, baseScore + adjustment): the value the optimiser uses. */
  score: number;
  factors: Record<string, number>;
  coveredBefore: boolean | null;
  coveredAfter: boolean | null;
  /** Distance to the nearest bin by the selected distance mode; null when unknown or unreachable. */
  distanceBeforeM: number | null;
  distanceAfterM: number | null;
}

export interface DemandSurfaceInfo {
  method: DemandSurfaceMethod;
  bandwidthM: number | null;
  cellSizeM: number;
  weightsNormalised: DemandWeights;
  /**
   * Scores are ABSOLUTE index units, never re-normalised per response. KDE surfaces are
   * mass-preserving: sum of KDE baseScores equals the sum of grid baseScores for the same
   * dataset and weights, so methods and scenarios share one colour scale.
   */
  totalBaseScore: number;
  totalScore: number;
  maxScore: number;
}

export interface NetworkCoverage {
  /** Max distance from a cell centre or bin to the nearest walkable way for it to be routable. */
  snapToleranceM: number;
  /** Walkable way portions within coverageRadiusM of any bin (network distance). */
  coveredPathsBefore: Coordinate[][];
  coveredPathsAfter: Coordinate[][];
  /** Cells with no route to any bin (disconnected or too far from mapped ways). */
  unreachableCellIds: string[];
  /** Cells covered by walking distance (rendered instead of geometric circles). */
  coveredCellIds?: string[];
  /** Engine graph support: node_topology, partial_topology, geometry_only, unsupported. */
  status?: string;
  components?: number | null;
}

export interface PlanMetricsV2 extends OptimizationMetrics {
  distanceMode: DistanceMode;
  coverageRadiusM: number;
  newInstallations: number;
  relocations: number;
  keptBins: number;
  totalBins: number;
  installationCostTHB: number;
  relocationCostTHB: number;
  /** installationCostTHB + relocationCostTHB (also mirrored in v1 totalCostTHB). */
  expenditureTHB: number;
  /** budgetTHB − expenditureTHB; null when no budget applies. */
  remainingBudgetTHB: number | null;
  /** Network mode: share of demand with no route to any bin; null in euclidean mode. */
  unreachableDemandPct: number | null;
  reachableDemandPct?: number | null;
  /** Share of demand covered by two or more bins. */
  overlappingDemandPct?: number | null;
  /** False when the layout violates a hard constraint (budget, separation, eligibility...). */
  feasible?: boolean;
}

export interface PlanResultV2 {
  contractVersion: typeof CONTRACT_V2;
  modelVersion: string;
  mode: PlanningMode;
  distanceMode: DistanceMode;
  /** "optimised" from /plan; "evaluated" from /evaluate (layout preserved exactly). */
  evaluation: "optimised" | "evaluated";
  /** Optimised layouts are heuristic recommendations, not proven global optima. */
  solution: { method: string; guarantee: "heuristic" | "optimal"; note: string };
  demand: DemandSurfaceInfo;
  cells: DemandCellV2[];
  /** The complete proposed layout (expansion/relocation: existing + new; ideal: the ideal network). */
  layout: EvaluatedBin[];
  /** Observed mapped bins, unchanged, for comparison and ghost markers. */
  observedBins: { id: string; lon: number; lat: number }[];
  /** Eligible placement points for snapping (engine may cap the list; see capabilities.limits). */
  candidates: CandidateSite[];
  metrics: PlanMetricsV2;
  network: NetworkCoverage | null;
  /** Constraint findings for the evaluated layout (errors make it infeasible). */
  issues?: { severity: "warning" | "error"; code: string; binIds: string[]; message: string }[];
  highDemandThreshold?: number | null;
  stopReason?: string | null;
  warnings: string[];
}

/* ------------------------------------------------------------------ requests */

export interface PlanRequest {
  dataset: UrbanDataset | UrbanDatasetV2;
  settings: PlanningSettingsV2;
}

export interface EvaluateRequest {
  dataset: UrbanDataset | UrbanDatasetV2;
  settings: PlanningSettingsV2;
  /** The complete layout to score. Must include every existing bin that should count. */
  layout: LayoutBin[];
}

/* -------------------------------------------------------------- capabilities */

export interface PlannerCapabilities {
  contractVersion: typeof CONTRACT_V2;
  modelVersion: string;
  modes: PlanningMode[];
  distanceModes: DistanceMode[];
  accessibilityProfiles: AccessibilityProfile[];
  demandMethods: DemandSurfaceMethod[];
  defaults: {
    weights: DemandWeights;
    bandwidthM: number;
    cellSizeM: number;
    relocationCostTHB: number;
  };
  limits: {
    maxAdjustments: number;
    maxLayoutBins: number;
    maxCandidatesReturned: number;
    bandwidthM: [number, number];
  };
}

/* -------------------------------------------- optional data extension */

/**
 * Optional pedestrian-network attributes for network routing. A superset of v1 StreetWay;
 * v1 consumers ignore the extra fields. `nodeIds[i]` identifies `coordinates[i]` so shared
 * vertices define connectivity exactly.
 */
export interface StreetWayV2 extends StreetWay {
  nodeIds?: string[];
  attributes?: {
    footway?: string | null; // sidewalk | crossing | ...
    sidewalk?: string | null;
    steps?: boolean;
    wheelchair?: "yes" | "limited" | "no" | null;
    kerb?: string | null;
    surface?: string | null;
    incline?: string | null;
  };
}

export interface UrbanDatasetV2 extends Omit<UrbanDataset, "ways"> {
  ways: StreetWayV2[];
}

/* ------------------------------------------------------------------ defaults */

/** The v1 engine's fixed weights; v2 defaults must match. */
export const DEFAULT_WEIGHTS: DemandWeights = { complaint: 0.4, food: 0.25, market: 0.15, retail: 0.1, transit: 0.1 };

export type StudyBBox = BBox;

