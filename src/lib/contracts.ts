/**
 * BinSight shared contract — FROZEN after the initial scaffold.
 * Shared by the frontend, data ingestion engine (/api/data) and
 * optimisation engine (/api/optimize). Do not change without team coordination.
 */

export type BBox = [number, number, number, number];
// west, south, east, north

export type Coordinate = [number, number];
// longitude, latitude

export type FeatureKind =
  | "complaint"
  | "bin"
  | "food"
  | "retail"
  | "market"
  | "transit"
  | "other";

export type ComplaintSubtype =
  | "missing_bin"
  | "overflow"
  | "litter"
  | "damaged_bin"
  | "illegal_dumping"
  | "missed_collection"
  | "unknown";

export interface UrbanFeature {
  id: string;
  kind: FeatureKind;
  lon: number;
  lat: number;
  source: string;
  name?: string;
  observedAt?: string;
  complaintSubtype?: ComplaintSubtype;
  resolved?: boolean;
  attributes?: Record<string, string | number | boolean | null>;
}

export interface StreetWay {
  /** Optional placement evidence, independent of pedestrian passage. */
  binPlacement?: "excluded" | "requires_field_verification";
  /** Zero-based indices of excluded vertices in coordinates. */
  excludedPlacementNodes?: number[];
  id: string;
  coordinates: Coordinate[];
  highway: string;
  walkable: boolean;
  source: string;
}

export interface DataSourceStatus {
  /** Provider snapshot epoch for this acquisition, when supplied. */
  upstreamTimestamp?: string | null;
  id: string;
  name: string;
  status: "live" | "cached" | "unavailable" | "demo";
  fetchedAt: string | null;
  recordCount: number;
  attribution: string;
  note?: string;
}

export interface UrbanDataset {
  schemaVersion: "1";
  areaLabel: string;
  bbox: BBox;
  mode: "real" | "demo";
  generatedAt: string;
  features: UrbanFeature[];
  ways: StreetWay[];
  sources: DataSourceStatus[];
  warnings: string[];
}

export interface OptimizationSettings {
  budgetTHB: number;
  costPerBinTHB: number;
  coverageRadiusM: number;
  maxNewBins: number;
}

export interface DemandCell {
  id: string;
  lon: number;
  lat: number;
  score: number;
  factors: Record<string, number>;
  coveredBefore: boolean | null;
  coveredAfter: boolean | null;
}

export interface BinRecommendation {
  id: string;
  lon: number;
  lat: number;
  rank: number;
  costTHB: number;
  marginalDemandCovered: number;
  reasons: string[];
  siteStatus: "requires_field_verification";
}

export interface OptimizationMetrics {
  existingMappedBins: number;
  recommendedNewBins: number;
  totalCostTHB: number;
  baselineCoveragePct: number | null;
  proposedCoveragePct: number | null;
  coverageImprovementPP: number | null;
  baselineMeanDistanceM: number | null;
  proposedMeanDistanceM: number | null;
  baselineUncoveredHighDemandCells: number | null;
  proposedUncoveredHighDemandCells: number | null;
}

export interface OptimizationRequest {
  dataset: UrbanDataset;
  settings: OptimizationSettings;
}

export interface OptimizationResult {
  modelVersion: string;
  mode: "real" | "demo";
  cells: DemandCell[];
  recommendations: BinRecommendation[];
  metrics: OptimizationMetrics;
  warnings: string[];
}

/** API error body for every non-2xx response. */
export interface ApiError {
  error: string;
}

/** Default pilot study area: Siam–Chula, Bangkok (west, south, east, north). */
export const DEFAULT_AREA_LABEL = "Siam–Chula pilot area, Bangkok";
export const DEFAULT_BBOX: BBox = [100.527, 13.738, 100.542, 13.751];

