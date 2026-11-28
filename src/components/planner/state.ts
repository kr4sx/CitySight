/**
 * Planner editor state (pure reducer). Owns the editable layout, demand adjustments, settings,
 * undo/redo history and the sequencing that keeps engine responses aligned with edits:
 * every committed edit increments `editSeq`; an evaluation result is applied only when its
 * sequence equals the current `editSeq` exactly; a failed sequence is remembered so it is
 * never retried automatically.
 */
import type { DemandAdjustment, PlanningSettingsV2 } from "@/lib/contracts-v2";
import { DEFAULT_WEIGHTS } from "@/lib/contracts-v2";
import type { LayoutBin } from "@/lib/optimization/v2/contracts";
import type { PlannerResult } from "./api-v2";

export interface EditBin {
  id: string;
  kind: "existing" | "new";
  lon: number;
  lat: number;
  existingBinId?: string;
  manual?: boolean;
}
export interface Snapshot {
  layout: EditBin[];
  adjustments: DemandAdjustment[];
  planner?: Pick<PlannerState, "settings" | "recommended" | "nextNewId">;
}
export interface PlannerState {
  settings: PlanningSettingsV2;
  layout: EditBin[];
  observed: EditBin[];
  past: Snapshot[];
  future: Snapshot[];
  recommended: { layout: EditBin[]; result?: PlannerResult; settings: PlanningSettingsV2; seq: number } | null;
  editSeq: number;
  result: PlannerResult | null;
  resultSeq: number | null;
  /** Sequence currently being evaluated, if any. */
  evaluatingSeq: number | null;
  error: string | null;
  errorSeq: number | null;
  /** Edit sequence at which an in-flight generation started. */
  generatingFrom: number | null;
  generationError: string | null;
  selectedId: string | null;
  notice: string | null;
  nextNewId: number;
  /** Transient acknowledgement of an assistant edit against a specific revision. */
  appliedEditMark?: string;
}
export const HISTORY_LIMIT = 100;

export const DEFAULT_SETTINGS: PlanningSettingsV2 = {
  mode: "expansion",
  budgetTHB: 150000,
  installCostTHB: 7500,
  relocationCostTHB: 2500,
  maxNewBins: 20,
  totalBins: 20,
  fixedBinIds: [],
  coverageRadiusM: 150,
  distanceMode: "euclidean",
  accessibility: "any",
  demand: { weights: { ...DEFAULT_WEIGHTS }, method: "kde", bandwidthM: 75, adjustments: [] },
};

export function initialLayout(mode: PlanningSettingsV2["mode"], observed: EditBin[]): EditBin[] {
  return mode === "ideal" ? [] : observed.map((b) => ({ ...b }));
}
export function initPlanner(observed: EditBin[], settings: PlanningSettingsV2 = DEFAULT_SETTINGS): PlannerState {
  return {
    settings,
    layout: initialLayout(settings.mode, observed),
    observed,
    past: [],
    future: [],
    recommended: null,
    editSeq: 1,
    result: null,
    resultSeq: null,
    evaluatingSeq: null,
    error: null,
    errorSeq: null,
    generatingFrom: null,
    generationError: null,
    selectedId: null,
    notice: null,
    nextNewId: 1,
  };
}

export type PlannerAction =
  | { type: "openSaved"; from: number; restored: PlannerState; result: PlannerResult }
  | { type: "settings"; patch: Partial<PlanningSettingsV2> }
  | { type: "demand"; patch: Partial<PlanningSettingsV2["demand"]> }
  | { type: "commitLayout"; layout: EditBin[]; select?: string | null; notice?: string | null }
  | { type: "commitAdjustments"; adjustments: DemandAdjustment[]; notice?: string | null }
  | { type: "addBin"; lon: number; lat: number }
  | { type: "removeBin"; id: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "resetBin"; id: string }
  | { type: "resetLayout" }
  | { type: "resetDemand" }
  | { type: "evalStart"; seq: number }
  | { type: "evalSuccess"; seq: number; result: PlannerResult }
  | { type: "evalFailure"; seq: number; error: string }
  | { type: "retry" }
  | { type: "generateStart" }
  | { type: "generateSuccess"; from: number; result: PlannerResult }
  | { type: "generateFailure"; from: number; error: string }
  | { type: "select"; id: string | null }
  | { type: "notice"; notice: string | null }
  | { type: "guardedEdit"; from: number; action: PlannerAction; mark: string };

const snap = (s: PlannerState): Snapshot => ({ layout: s.layout, adjustments: s.settings.demand.adjustments });
function fullSnap(s: PlannerState): Snapshot {
  return {...snap(s), planner:{settings:s.settings, nextNewId:s.nextNewId, recommended:s.recommended ? {...s.recommended,result:undefined} : null}};
}
function pushEdit(s: PlannerState, next: Partial<PlannerState> & { layout?: EditBin[] }, adjustments?: DemandAdjustment[]): PlannerState {
  const past = [...s.past, snap(s)].slice(-HISTORY_LIMIT);
  const settings = adjustments ? { ...s.settings, demand: { ...s.settings.demand, adjustments } } : s.settings;
  return { ...s, ...next, settings, past, future: [], editSeq: s.editSeq + 1, errorSeq: null };
}
const sameLayout = (a: EditBin[], b: EditBin[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.lon === b[i].lon && x.lat === b[i].lat && x.existingBinId === b[i].existingBinId);

export function plannerReducer(s: PlannerState, a: PlannerAction): PlannerState {
  switch (a.type) {
    case "guardedEdit":
      return a.from !== s.editSeq ? s : { ...plannerReducer(s, a.action), appliedEditMark: a.mark };
    case "openSaved": {
      if (a.from !== s.editSeq) return s;
      const seq = s.editSeq + 1;
      return { ...a.restored, observed:s.observed, editSeq:seq, result:a.result, resultSeq:seq, past:[...s.past,fullSnap(s)].slice(-HISTORY_LIMIT), future:[], notice:"Saved layout opened and evaluated at its saved coordinates." };
    }
    case "settings": {
      const settings = { ...s.settings, ...a.patch };
      if (a.patch.mode && a.patch.mode !== s.settings.mode) {
        if (settings.mode !== "ideal" && s.settings.mode !== "ideal") {
          const original = new Map(s.observed.map(b => [b.id, b]));
          const layout = settings.mode === "expansion"
            ? s.layout.map(b => original.get(b.id) ?? b)
            : s.layout;
          return { ...s, settings, layout, past: [], future: [], recommended: null, editSeq: s.editSeq + 1,
            errorSeq: null, generationError: null };
        }
        // Internal ideal-network regression and legacy comparisons use a different inventory.
        return { ...s, settings, layout: initialLayout(settings.mode, s.observed), past: [], future: [], recommended: null, editSeq: s.editSeq + 1, errorSeq: null, selectedId: null, notice: null, generationError: null };
      }
      return { ...s, settings, editSeq: s.editSeq + 1, errorSeq: null };
    }
    case "demand":
      return { ...s, settings: { ...s.settings, demand: { ...s.settings.demand, ...a.patch } }, editSeq: s.editSeq + 1, errorSeq: null };
    case "commitLayout":
      if (sameLayout(a.layout, s.layout)) return a.notice !== undefined ? { ...s, notice: a.notice } : s;
      return pushEdit(s, { layout: a.layout, selectedId: a.select === undefined ? s.selectedId : a.select, notice: a.notice ?? null });
    case "commitAdjustments":
      return pushEdit(s, { notice: a.notice ?? null }, a.adjustments);
    case "addBin": {
      const id = `manual:${s.nextNewId}`;
      return { ...pushEdit(s, { layout: [...s.layout, { id, kind: "new", lon: a.lon, lat: a.lat, manual: true }], selectedId: id }), nextNewId: s.nextNewId + 1 };
    }
    case "removeBin": {
      const bin = s.layout.find((b) => b.id === a.id);
      if (!bin || (bin.kind === "existing" && s.settings.mode !== "ideal")) return s;
      return pushEdit(s, { layout: s.layout.filter((b) => b.id !== a.id), selectedId: null });
    }
    case "undo": {
      const prev = s.past[s.past.length - 1];
      if (!prev) return s;
      return { ...s, ...prev.planner, layout: prev.layout, settings: prev.planner?.settings ?? { ...s.settings, demand: { ...s.settings.demand, adjustments: prev.adjustments } }, past: s.past.slice(0, -1), future: [prev.planner ? fullSnap(s) : snap(s), ...s.future].slice(0, HISTORY_LIMIT), editSeq: s.editSeq + 1, errorSeq: null };
    }
    case "redo": {
      const next = s.future[0];
      if (!next) return s;
      return { ...s, ...next.planner, layout: next.layout, settings: next.planner?.settings ?? { ...s.settings, demand: { ...s.settings.demand, adjustments: next.adjustments } }, past: [...s.past, next.planner ? fullSnap(s) : snap(s)].slice(-HISTORY_LIMIT), future: s.future.slice(1), editSeq: s.editSeq + 1, errorSeq: null };
    }
    case "resetBin": {
      const bin = s.layout.find((b) => b.id === a.id);
      if (!bin) return s;
      const origin = bin.existingBinId ? s.observed.find((o) => o.existingBinId === bin.existingBinId) : s.recommended?.layout.find((r) => r.id === bin.id);
      if (!origin) return { ...s, notice: "This bin has no recommended or observed position to return to." };
      return plannerReducer(s, { type: "commitLayout", layout: s.layout.map((b) => (b.id === a.id ? { ...b, lon: origin.lon, lat: origin.lat, manual: false } : b)) });
    }
    case "resetLayout":
      return plannerReducer(s, { type: "commitLayout", layout: s.recommended ? s.recommended.layout.map((b) => ({ ...b })) : initialLayout(s.settings.mode, s.observed), select: null });
    case "resetDemand":
      if (!s.settings.demand.adjustments.length) return s;
      return plannerReducer(s, { type: "commitAdjustments", adjustments: [] });
    case "evalStart":
      return a.seq === s.editSeq ? { ...s, evaluatingSeq: a.seq } : s;
    case "evalSuccess":
      // Exact equality: a response for any other edit is stale and discarded.
      if (a.seq !== s.editSeq) return s.evaluatingSeq === a.seq ? { ...s, evaluatingSeq: null } : s;
      return { ...s, result: a.result, resultSeq: a.seq, evaluatingSeq: null, error: null, errorSeq: null };
    case "evalFailure":
      if (a.seq !== s.editSeq) return s.evaluatingSeq === a.seq ? { ...s, evaluatingSeq: null } : s;
      return { ...s, evaluatingSeq: null, error: a.error, errorSeq: a.seq };
    case "retry":
      return { ...s, errorSeq: null, error: null, generationError: null };
    case "generateStart":
      return { ...s, generatingFrom: s.editSeq, generationError: null, notice: null };
    case "generateSuccess": {
      if (a.from !== s.editSeq || s.generatingFrom !== a.from) return { ...s, generatingFrom: s.generatingFrom === a.from ? null : s.generatingFrom, notice: "A recommendation finished after you changed the plan, so it was discarded. Generate again to use it." };
      const layout: EditBin[] = a.result.evaluation.layout.map((b) => ({ id: b.id, kind: b.existingBinId ? "existing" : "new", lon: b.coordinate[0], lat: b.coordinate[1], existingBinId: b.existingBinId, manual: false }));
      const next = pushEdit(s, { layout, generatingFrom: null, selectedId: null, notice: null });
      return { ...next, recommended: { layout, result: a.result, settings: s.settings, seq: next.editSeq }, result: a.result, resultSeq: next.editSeq, error: null };
    }
    case "generateFailure":
      if (s.generatingFrom !== a.from) return s;
      return { ...s, generatingFrom: null, generationError: a.error };
    case "select":
      return { ...s, selectedId: a.id };
    case "notice":
      return { ...s, notice: a.notice };
  }
}

/** True when the current layout differs from the generated recommendation. */
export function isModified(s: PlannerState): boolean {
  return !!s.recommended && !sameLayout(s.layout, s.recommended.layout);
}
export function wireRecommended(s: PlannerState): LayoutBin[] | null {
  return s.recommended ? s.recommended.layout.map((b) => (b.existingBinId ? { id: b.id, coordinate: [b.lon, b.lat], existingBinId: b.existingBinId } : { id: b.id, coordinate: [b.lon, b.lat] })) : null;
}
/** What the metrics on screen describe. */
export function resultStatus(s: PlannerState): "none" | "current" | "recalculating" | "failed" | "stale" {
  if (!s.result) return s.errorSeq === s.editSeq ? "failed" : "none";
  if (s.resultSeq === s.editSeq) return "current";
  if (s.errorSeq === s.editSeq) return "failed";
  if (s.evaluatingSeq !== null || s.generatingFrom !== null) return "recalculating";
  return "stale";
}
