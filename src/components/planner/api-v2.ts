/**
 * V2 browser adapter: the only place that translates the UI view model
 * (src/lib/contracts-v2.ts) to and from the authoritative wire union
 * (src/lib/optimization/v2/contracts.ts, POST /api/optimize/v2).
 * It never computes coverage, distances or demand — it renames, validates and joins by ID.
 */
import type { BBox, Coordinate, StreetWay, UrbanDataset } from "@/lib/contracts";
import type { DemandAdjustment, DemandWeights, EvaluatedBin as ViewBin, PlanningSettingsV2 } from "@/lib/contracts-v2";
import type { CandidateSite, DemandBrush, DemandSurface, LayoutBin, LayoutEvaluation, NetworkSummary, PlacementIssue, PlanningRequest, PlanningResponse, PlanningScenario, SurfaceOptions, WayTopology } from "@/lib/optimization/v2/contracts";
import { apiUrl } from "../lib/config";
import { ApiFailure, postJson } from "../lib/http";
import { haversineM } from "../map/geo";

export const MAX_ADJUSTMENTS = 32; // wire validator cap (risk F37)
export const MAX_LAYOUT_BINS = 150;
export const BANDWIDTH_RANGE: [number, number] = [15, 300];
export const RADIUS_RANGE: [number, number] = [25, 1500];

/* ------------------------------------------------------------ capability probes */
let v2Probe: Promise<boolean> | null = null;
/** GET on the POST-only engine: 405 ⇒ present; 404 or network failure ⇒ use classic V1. */
export function probeV2(): Promise<boolean> {
  if (!v2Probe) {
    v2Probe = fetch(apiUrl("/api/optimize/v2"), { method: "GET", cache: "no-store" })
      .then((r) => r.status !== 404)
      .catch(() => false);
    v2Probe.then((ok) => {
      if (!ok) v2Probe = null;
    });
  }
  return v2Probe;
}
export interface CompactNetwork {
  schemaVersion: "2";
  policyVersion: string;
  mode: "real";
  studyBbox: BBox;
  routingRequestBbox: BBox;
  bufferMetres: number;
  source: { id: string; adapter: string; attribution: string; retrievedAt: string; url?: string; licenseUrl?: string; upstreamTimestamp?: string | null };
  ways: StreetWay[];
  topology: WayTopology[];
}
let networkHead: Promise<boolean> | null = null;
export function probeNetwork(): Promise<boolean> {
  if (!networkHead) {
    networkHead = fetch(apiUrl("/api/data/pedestrian-network/v2/planning"), { method: "HEAD" })
      .then((r) => r.ok)
      .catch(() => false);
    networkHead.then((ok) => {
      if (!ok) networkHead = null;
    });
  }
  return networkHead;
}
let networkPromise: Promise<CompactNetwork> | null = null;
export function loadNetwork(): Promise<CompactNetwork> {
  if (!networkPromise) {
    networkPromise = fetch(apiUrl("/api/data/pedestrian-network/v2/planning")).then(async (r) => {
      if (!r.ok) throw new ApiFailure(`Pedestrian network unavailable (HTTP ${r.status})`, r.status);
      const n = (await r.json()) as CompactNetwork;
      if (n?.schemaVersion !== "2" || !Array.isArray(n.ways) || !Array.isArray(n.topology) || n.ways.length !== n.topology.length) throw new ApiFailure("Pedestrian network has an unexpected shape.", r.status);
      return n;
    });
    networkPromise.catch(() => {
      networkPromise = null;
    });
  }
  return networkPromise;
}
/** Walking is offered only for the real pilot with a verified topology (risk F39: never for demo). */
export function walkingEligible(dataset: UrbanDataset, net: CompactNetwork | null): boolean {
  return !!net && dataset.mode === "real" && dataset.sources.some((s) => s.id === "osm" && s.status !== "unavailable") && net.studyBbox.join(",") === dataset.bbox.join(",");
}

/* ------------------------------------------------------------------ translation */
export const PRESETS: { id: "balanced" | "complaint_driven" | "commercial" | "transit_focused"; label: string; weights: DemandWeights }[] = [
  { id: "balanced", label: "Balanced", weights: { complaint: 0.4, food: 0.25, market: 0.15, retail: 0.1, transit: 0.1 } },
  { id: "complaint_driven", label: "Complaint-driven", weights: { complaint: 0.6, food: 0.15, market: 0.1, retail: 0.05, transit: 0.1 } },
  { id: "commercial", label: "Commercial", weights: { complaint: 0.2, food: 0.35, market: 0.25, retail: 0.15, transit: 0.05 } },
  { id: "transit_focused", label: "Transit-focused", weights: { complaint: 0.25, food: 0.15, market: 0.1, retail: 0.1, transit: 0.4 } },
];
export function presetFor(w: DemandWeights): string | null {
  return PRESETS.find((p) => (Object.keys(w) as (keyof DemandWeights)[]).every((k) => Math.abs(p.weights[k] - w[k]) < 1e-9))?.id ?? null;
}
const money = (v: number) => Math.round(Math.max(0, Math.min(1e9, v)) * 100) / 100;

export function toBrush(a: DemandAdjustment): DemandBrush {
  return { center: [a.lon, a.lat], radiusM: a.radiusM, intensity: Math.max(-1, Math.min(1, a.delta)) };
}
/** Explicit weights only — named UI presets are sent as their explicit values, never as server preset IDs. */
export function toSurface(s: PlanningSettingsV2): SurfaceOptions {
  const out: SurfaceOptions = { method: s.demand.method === "kde" ? "gaussian" : "grid", weights: { ...s.demand.weights } };
  if (s.demand.method === "kde") out.bandwidthM = s.demand.bandwidthM ?? 75;
  if (s.demand.adjustments.length) out.adjustments = s.demand.adjustments.slice(0, MAX_ADJUSTMENTS).map(toBrush);
  return out;
}
export function toScenario(s: PlanningSettingsV2, observedBinIds: string[]): PlanningScenario {
  const install = Math.max(0.01, money(s.installCostTHB));
  const movableIds = observedBinIds.filter((id) => !s.fixedBinIds.includes(id));
  const target = s.objective === "target" && s.mode !== "ideal";
  const budget = target
    ? money(s.targetBudgetTHB ?? (s.maxNewBins * install + (s.mode === "relocation" ? movableIds.length * s.relocationCostTHB : 0)))
    : money(s.budgetTHB ?? 0);
  const policy: PlanningScenario["policy"] =
    s.mode === "expansion"
      ? { mode: "add", budgetTHB: budget, installationCostTHB: install, maxNewBins: Math.max(0, Math.floor(s.maxNewBins)) }
      : s.mode === "relocation"
        ? { mode: "relocate", budgetTHB: budget, installationCostTHB: install, relocationCostTHB: money(s.relocationCostTHB), maxNewBins: Math.max(0, Math.floor(s.maxNewBins)), movableBinIds: movableIds }
        : { mode: "ideal", budgetTHB: money(s.budgetTHB ?? (s.totalBins ?? 0) * install), installationCostTHB: install, totalBins: Math.max(0, Math.floor(s.totalBins ?? 0)) };
  return {
    ...(target ? { targetCoveragePct: s.targetCoveragePct ?? 80 } : {}),
    surface: toSurface(s),
    distance: s.distanceMode === "network" ? { mode: "walking", profile: "pedestrian", maxSnapM: 35 } : { mode: "straight_line" },
    policy,
    coverageRadiusM: s.coverageRadiusM,
  };
}
export function toWireLayout(layout: { id: string; lon: number; lat: number; existingBinId?: string }[]): LayoutBin[] {
  return layout.map((b) => (b.existingBinId ? { id: b.id, coordinate: [b.lon, b.lat], existingBinId: b.existingBinId } : { id: b.id, coordinate: [b.lon, b.lat] }));
}
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
/** V2 keeps exact observation coordinates; only street vertices are rounded (risk F20). */
export function wireDataset(dataset: UrbanDataset, net: CompactNetwork | null, walking: boolean): { dataset: UrbanDataset; topology?: WayTopology[] } {
  const ways = walking && net ? net.ways : dataset.ways;
  const rounded = ways.map((w) => ({ ...w, coordinates: w.coordinates.map(([x, y]) => [r6(x), r6(y)] as Coordinate) }));
  return walking && net ? { dataset: { ...dataset, ways: rounded }, topology: net.topology } : { dataset: { ...dataset, ways: rounded } };
}

/* ------------------------------------------------------------------- view model */
export interface ViewCell {
  id: string;
  lon: number;
  lat: number;
  observed: number;
  adjustment: number;
  demand: number;
  factors: DemandWeights;
  distanceM: number | null;
  covered: boolean | null;
  coveringBins: number | null;
  status: "reachable" | "unreachable" | "unsupported" | null;
}
export interface ViewCandidate {
  id: string;
  lon: number;
  lat: number;
  existingBinId?: string;
}
export type PlannerBin = ViewBin & { action: "retain" | "install" | "relocate"; included: boolean; issues: PlacementIssue[] };
export interface PlannerResult {
  operation: "generate" | "evaluate";
  evaluation: LayoutEvaluation;
  /** Recommended layout evaluated under the same scenario (compare call), when it differs. */
  recommendedEvaluation: LayoutEvaluation | null;
  surface: DemandSurface;
  network: NetworkSummary;
  candidates: ViewCandidate[];
  cells: ViewCell[];
  bins: PlannerBin[];
  plan: Extract<PlanningResponse, { operation: "generate" }>["plan"] | null;
  warnings: string[];
  datasetMode: "real" | "demo";
}
const ISSUE_TO_REASON: Partial<Record<PlacementIssue["code"], ViewBin["invalidReason"]>> = {
  outside_area: "outside_study_area",
  off_eligible_way: "not_on_eligible_way",
  separation: "too_close_to_other_bin",
  unroutable: "unreachable_on_network",
};
export function joinCells(surface: DemandSurface, evaluation: LayoutEvaluation | null): ViewCell[] {
  const ev = new Map((evaluation?.cells ?? []).map((c) => [c.id, c]));
  return surface.cells.map((c) => {
    const e = ev.get(c.id);
    return {
      id: c.id,
      lon: c.coordinate[0],
      lat: c.coordinate[1],
      observed: c.observedDemand,
      adjustment: c.adjustment,
      demand: c.demand,
      factors: c.factors,
      distanceM: e ? e.distanceM : null,
      covered: e ? e.covered : null,
      coveringBins: e ? e.coveringBins : null,
      status: e ? e.status : null,
    };
  });
}
export function toViewBins(evaluation: LayoutEvaluation, generated: boolean, manualIds: Set<string>, fixedIds: Set<string>, radiusM: number, walking: boolean): PlannerBin[] {
  let order = 0;
  return evaluation.layout.map((b) => {
    const issues = evaluation.issues.filter((i) => i.binIds.includes(b.id));
    const error = issues.find((i) => i.severity === "error" && ISSUE_TO_REASON[i.code]);
    const moved = b.action === "relocate" && b.originalCoordinate ? haversineM(b.originalCoordinate, b.coordinate) : b.existingBinId ? 0 : null;
    const ranked = generated && b.action !== "retain" ? ++order : null;
    const reasons = [
      `Covers ${b.coveredDemand.toFixed(3)} demand-index units within ${radiusM} m (${walking ? "walking" : "straight-line"}).`,
      `${b.exclusiveDemand.toFixed(3)} units would be lost if only this site were removed.`,
    ];
    if (b.action === "relocate") reasons.push("Moves an observed basket; original identity retained.");
    return {
      id: b.id,
      kind: b.existingBinId ? "existing" : "new",
      lon: b.coordinate[0],
      lat: b.coordinate[1],
      existingBinId: b.existingBinId,
      fixed: b.existingBinId ? fixedIds.has(b.existingBinId) : false,
      manual: manualIds.has(b.id),
      status: b.action === "retain" ? "kept" : b.action === "relocate" ? "relocated" : "new",
      originalLon: b.originalCoordinate?.[0] ?? null,
      originalLat: b.originalCoordinate?.[1] ?? null,
      movedM: moved,
      valid: b.included && !issues.some((i) => i.severity === "error"),
      invalidReason: !b.included ? "outside_study_area" : (error ? ISSUE_TO_REASON[error.code] ?? null : null),
      costTHB: b.costTHB,
      cellsCovered: null,
      coveredDemand: b.coveredDemand,
      uniqueDemandCovered: b.exclusiveDemand,
      suggestedSnap: b.suggestedSnap ? { lon: b.suggestedSnap.coordinate[0], lat: b.suggestedSnap.coordinate[1], distanceM: b.suggestedSnap.distanceM } : null,
      marginalDemandCovered: null,
      rank: ranked,
      reasons,
      siteStatus: "requires_field_verification",
      action: b.action,
      included: b.included,
      issues,
    };
  });
}

/* ------------------------------------------------------------------ memo caches */
const CACHE_LIMIT = 24;
function memo<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit) return hit;
  const p = make();
  cache.set(key, p);
  p.catch(() => cache.get(key) === p && cache.delete(key));
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  return p;
}
const surfaces = new Map<string, Promise<DemandSurface>>();
const candidates = new Map<string, Promise<ViewCandidate[]>>();
export function clearPlannerCaches() {
  surfaces.clear();
  candidates.clear();
}
export const datasetKey = (d: UrbanDataset) => `${d.mode}|${d.generatedAt}|${d.features.length}|${d.ways.length}`;

async function call<T extends PlanningResponse["operation"]>(req: PlanningRequest, signal?: AbortSignal): Promise<Extract<PlanningResponse, { operation: T }>> {
  const res = await postJson<PlanningResponse>("/api/optimize/v2", req, signal);
  if (res?.version !== "2" || res.operation !== req.operation) throw new ApiFailure("Planner returned an unexpected response envelope.", 200);
  return res as Extract<PlanningResponse, { operation: T }>;
}

export interface PlannerInputs {
  dataset: UrbanDataset;
  network: CompactNetwork | null;
  settings: PlanningSettingsV2;
}
const observedIds = (d: UrbanDataset) => d.features.filter((f) => f.kind === "bin" && !d.sources.some((s) => s.id === f.source && s.status === "unavailable")).map((f) => f.id);
function request(inp: PlannerInputs) {
  const walking = inp.settings.distanceMode === "network";
  if (walking && !walkingEligible(inp.dataset, inp.network)) throw new ApiFailure("Walking distance needs the real pilot dataset and its pedestrian network.", 0);
  return { ...wireDataset(inp.dataset, inp.network, walking), scenario: toScenario(inp.settings, observedIds(inp.dataset)) };
}

/** Demand surface for display (memoised by dataset + full surface options). */
export function demandSurface(dataset: UrbanDataset, surface: SurfaceOptions): Promise<DemandSurface> {
  return memo(surfaces, datasetKey(dataset) + "|" + JSON.stringify(surface), async () => {
    const r = await call<"demand">({ version: "2", operation: "demand", dataset: wireDataset(dataset, null, false).dataset, surface });
    return r.surface;
  });
}
function candidateSites(inp: PlannerInputs): Promise<ViewCandidate[]> {
  const s = inp.settings;
  const key = `${datasetKey(inp.dataset)}|${s.mode}|${s.distanceMode}|${s.accessibility}`;
  return memo(candidates, key, async () => {
    const { scenario, ...rest } = request(inp);
    const r = await call<"prepare">({ version: "2", operation: "prepare", ...rest, scenario: { ...scenario, surface: { method: "grid" } } });
    return r.candidates.map((c: CandidateSite) => ({ id: c.id, lon: c.coordinate[0], lat: c.coordinate[1], existingBinId: c.existingBinId }));
  });
}

function assemble(
  operation: "generate" | "evaluate",
  inp: PlannerInputs,
  evaluation: LayoutEvaluation,
  recommendedEvaluation: LayoutEvaluation | null,
  surface: DemandSurface,
  network: NetworkSummary,
  cands: ViewCandidate[],
  plan: PlannerResult["plan"],
  warnings: string[],
  datasetMode: "real" | "demo",
  manualIds: Set<string>,
): PlannerResult {
  const s = inp.settings;
  return {
    operation,
    evaluation,
    recommendedEvaluation,
    surface,
    network,
    candidates: cands,
    cells: joinCells(surface, evaluation),
    bins: toViewBins(evaluation, operation === "generate", manualIds, new Set(s.fixedBinIds), s.coverageRadiusM, s.distanceMode === "network"),
    plan,
    warnings,
    datasetMode,
  };
}

export async function generatePlan(inp: PlannerInputs, signal?: AbortSignal): Promise<PlannerResult> {
  const base = request(inp);
  const [r, cands] = await Promise.all([call<"generate">({ version: "2", operation: "generate", ...base }, signal), candidateSites(inp)]);
  return assemble("generate", inp, r.evaluation, null, r.surface, r.network, cands, r.plan, r.warnings, r.datasetMode, new Set());
}

/**
 * Exact evaluation of the submitted layout (no optimisation). When a recommendation exists and
 * differs, a single compare call scores both under the same current assumptions.
 */
export async function evaluatePlan(inp: PlannerInputs, layout: { id: string; lon: number; lat: number; existingBinId?: string; manual?: boolean }[], recommended: LayoutBin[] | null, signal?: AbortSignal): Promise<PlannerResult> {
  const base = request(inp);
  const wire = toWireLayout(layout);
  const same = recommended && JSON.stringify(recommended) === JSON.stringify(wire);
  const manualIds = new Set(layout.filter((b) => b.manual).map((b) => b.id));
  const surfaceP = demandSurface(inp.dataset, base.scenario.surface ?? {});
  const candP = candidateSites(inp);
  if (recommended && !same) {
    const [r, surface, cands] = await Promise.all([
      call<"compare">({ version: "2", operation: "compare", ...base, alternatives: [{ id: "current", layout: wire }, { id: "recommended", layout: recommended }] }, signal),
      surfaceP,
      candP,
    ]);
    const cur = r.alternatives.find((a) => a.id === "current"), rec = r.alternatives.find((a) => a.id === "recommended");
    if (!cur || !rec) throw new ApiFailure("Comparison response missing an alternative.", 200);
    return assemble("evaluate", inp, cur.evaluation, rec.evaluation, surface, cur.network, cands, null, r.warnings, r.datasetMode, manualIds);
  }
  const [r, surface, cands] = await Promise.all([call<"evaluate">({ version: "2", operation: "evaluate", ...base, layout: wire }, signal), surfaceP, candP]);
  return assemble("evaluate", inp, r.evaluation, same ? r.evaluation : null, surface, r.network, cands, null, r.warnings, r.datasetMode, manualIds);
}
