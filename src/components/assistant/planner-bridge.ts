"use client";

import { useEffect, useLayoutEffect, useRef, type Dispatch } from "react";
import { flushSync } from "react-dom";
import type { Coordinate } from "@/lib/contracts";
import type { PlanningSettingsV2 } from "@/lib/contracts-v2";
import { plannerSchemas } from "@/lib/assistant/planner-tools";
import type { LayoutEvaluation } from "@/lib/optimization/v2/contracts";
import { ADVICE_NOTE } from "@/lib/optimization/v2/bin-advice";
import { ENGINE_GATES, GATE_COPY } from "../lib/releaseGates";
import { insideBBox } from "../map/geo";
import {
  MAX_LAYOUT_BINS,
  PRESETS,
  evaluatePlan,
  preparePlan,
  type PlannerInputs,
  type PlannerResult,
} from "../planner/api-v2";
import { canDrag, dabAt } from "../planner/PlannerOverlay";
import type { BrushSettings, BrushTool } from "../planner/brush";
import { diagnosticCells } from "../planner/coverage-diagnostics";
import {
  resultStatus,
  wireRecommended,
  type EditBin,
  type PlannerAction,
  type PlannerState,
} from "../planner/state";
import type { Validity } from "../planner/validity";
import { registerAssistantTools } from "./bus";
import { useAssistantEnabled } from "./Enabled";

export interface PlannerDisplay {
  basemap: "theme" | "light" | "dark" | "focus";
  demandView: "scenario" | "observed";
  opacity: number;
  showHeat: boolean;
  showExisting: boolean;
  showProposed: boolean;
  showCandidates: boolean;
  showCoverage: boolean;
  showAdjustments: boolean;
  inspectionOpen: boolean;
  heatScale: number | null;
}
interface Controls extends PlannerInputs {
  display: PlannerDisplay;
  setDisplay: (
    value: Partial<Omit<PlannerDisplay, "heatScale">>,
    rescaleHeat: boolean,
  ) => void;
  state: PlannerState;
  dispatch: Dispatch<PlannerAction>;
  generateForCurrent: (signal: AbortSignal) => Promise<PlannerResult>;
  brush: BrushSettings;
  tool: BrushTool;
  setBrush: (value: BrushSettings) => void;
  setTool: (value: BrushTool) => void;
  walkingReason: string | null;
  placementHeld: boolean;
  validity: Validity;
  phase: number | null;
  setPhase: (value: number) => void;
  selectBin: (id: string) => void;
  selectCell: (id: string) => void;
  showCandidates: () => void;
  showDemand: () => void;
  showInspection: () => void;
  inspection: {
    basis: PlannerResult;
    exact?: LayoutEvaluation;
    error?: string;
  } | null;
}
const page = <T>(items: T[], offset: number | null, limit: number | null) =>
  items.slice(offset ?? 0, (offset ?? 0) + (limit ?? 5));
function active(c: Controls) {
  return resultStatus(c.state) === "current" && c.state.generatingFrom === null
    ? c.state.result
    : null;
}
function area(c: Controls) {
  return {
    areaLabel: c.dataset.areaLabel,
    bbox: c.dataset.bbox,
    datasetMode: c.dataset.mode,
    editSeq: c.state.editSeq,
  };
}
function settings(c: Controls) {
  const { demand, fixedBinIds, ...s } = c.state.settings;
  return {
    ...s,
    objective: s.objective ?? "budget",
    minSeparationM: s.minSeparationM ?? 20,
    targetCoveragePct: s.targetCoveragePct ?? 80,
    targetBudgetTHB: s.targetBudgetTHB ?? null,
    fixedBinCount: fixedBinIds.length,
    demand: {
      weights: demand.weights,
      method: demand.method,
      bandwidthM: demand.bandwidthM,
      adjustmentCount: demand.adjustments.length,
    },
  };
}
function summary(c: Controls, r: PlannerResult) {
  const e = r.evaluation;
  const counts = { retain: 0, install: 0, relocate: 0 };
  for (const b of e.layout) counts[b.action]++;
  return {
    ...area(c),
    operation: r.operation,
    settings: settings(c),
    baseline: e.baseline,
    metrics: e.metrics,
    costs: e.costs,
    counts,
    feasible: e.feasible,
    validRecommendation: c.validity.valid,
    limitations: c.validity.reasons,
    issueCount: e.issues.length,
    issues: e.issues.slice(0, 6),
    plan: r.plan,
    network: r.network,
    demand: {
      method: r.surface.method,
      normalizedWeights: r.surface.normalizedWeights,
      observedTotal: r.surface.observedTotal,
      scenarioTotal: r.surface.scenarioTotal,
      highDemandThreshold: r.surface.highDemandThreshold,
    },
    warnings: r.warnings.slice(0, 6),
    fieldVerificationRequired: true,
  };
}
function changed(): never {
  throw new Error(
    "The dashboard changed during this action. Inspect the current plan before retrying.",
  );
}
function coordinate(
  lon: number | null,
  lat: number | null,
  c: Controls,
): Coordinate {
  if (lon === null || lat === null || !insideBBox([lon, lat], c.dataset.bbox))
    throw new Error(
      "Use a verified longitude and latitude inside the selected study rectangle.",
    );
  return [lon, lat];
}
async function until<T>(check: () => T | null, signal: AbortSignal) {
  const deadline = performance.now() + 45000;
  for (;;) {
    signal.throwIfAborted();
    const value = check();
    if (value !== null) return value;
    if (performance.now() > deadline)
      throw new Error(
        "The dashboard has not completed this calculation. Inspect its progress before retrying.",
      );
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
const weights = ["complaint", "food", "market", "retail", "transit"] as const;
type Args = Record<string, unknown>;

export function usePlannerAssistant(controls: Controls) {
  const enabled = useAssistantEnabled();
  const latest = useRef(controls);
  useLayoutEffect(() => {
    latest.current = controls;
  });
  useEffect(() => {
    if (!enabled) return;
    const lifetime = new AbortController();
    const live = () => latest.current;
    const same = (start: Controls) => {
      const now = live();
      if (
        now.dataset !== start.dataset ||
        now.state.editSeq !== start.state.editSeq
      )
        changed();
      return now;
    };
    const apply = (start: Controls, action: PlannerAction) => {
      same(start);
      const mark = crypto.randomUUID();
      flushSync(() =>
        start.dispatch({
          type: "guardedEdit",
          from: start.state.editSeq,
          mark,
          action,
        }),
      );
      const now = live();
      if (now.dataset !== start.dataset || now.state.appliedEditMark !== mark)
        changed();
      return now;
    };
    const exact = async (start: Controls, signal: AbortSignal) => {
      if (start.state.generatingFrom !== null)
        throw new Error(
          "A recommendation is already running. Wait for it before requesting exact results.",
        );
      if (start.state.errorSeq === start.state.editSeq)
        flushSync(() => start.dispatch({ type: "retry" }));
      return until(() => {
        const c = same(start);
        if (c.state.errorSeq === c.state.editSeq)
          throw new Error(c.state.error ?? "Exact evaluation failed.");
        return active(c);
      }, signal);
    };
    const layoutRow = (b: EditBin, s: PlannerState) => ({
      ...b,
      pinned:
        !!b.existingBinId && s.settings.fixedBinIds.includes(b.existingBinId),
    });
    const handlers = {
      planner_display(args: Args) {
        const { rescaleHeat, ...fields } =
          plannerSchemas.planner_display.parse(args);
        const c = live();
        if (rescaleHeat && !active(c))
          throw new Error(
            "Wait for the current demand surface before rescaling its heatmap.",
          );
        const patch = Object.fromEntries(
          Object.entries(fields).filter(([, value]) => value !== null),
        ) as Partial<Omit<PlannerDisplay, "heatScale">>;
        if (Object.keys(patch).length || rescaleHeat)
          flushSync(() => c.setDisplay(patch, !!rescaleHeat));
        return { ...area(same(c)), display: live().display };
      },
      planner_inspect() {
        const c = live(),
          r = active(c);
        return {
          ...area(c),
          settings: settings(c),
          walkingAvailable: c.walkingReason === null,
          walkingLimitation: c.walkingReason,
          placementHeld: c.placementHeld,
          display: c.display,
          observedCount: c.state.observed.length,
          layoutCount: c.state.layout.length,
          selectedId: c.state.selectedId,
          canUndo: !!c.state.past.length,
          canRedo: !!c.state.future.length,
          brush: { ...c.brush, tool: c.tool },
          generating: c.state.generatingFrom !== null,
          evaluationStatus: resultStatus(c.state),
          evaluated: r ? summary(c, r) : null,
          sources: c.dataset.sources.map(
            ({ id, status, recordCount, fetchedAt, attribution }) => ({
              id,
              status,
              recordCount,
              fetchedAt,
              attribution,
            }),
          ),
        };
      },
      planner_settings(args: Args) {
        const a = plannerSchemas.planner_settings.parse(args),
          c = live();
        if (a.distanceMode === "network" && c.walkingReason)
          throw new Error(c.walkingReason);
        if (a.removeTargetBudget && a.targetBudgetTHB !== null)
          throw new Error(
            "Choose either a target budget or removal of its spending cap.",
          );
        for (const v of [
          a.budgetTHB,
          a.targetBudgetTHB,
          a.installCostTHB,
          a.relocationCostTHB,
        ])
          if (v !== null && Math.abs(v * 100 - Math.round(v * 100)) > 0.00002)
            throw new Error(
              "Use baht amounts with at most two decimal places.",
            );
        const { removeTargetBudget, ...fields } = a;
        const patch = Object.fromEntries(
          Object.entries(fields).filter(([, v]) => v !== null),
        ) as Partial<PlanningSettingsV2>;
        if (removeTargetBudget) patch.targetBudgetTHB = null;
        if (!Object.keys(patch).length)
          throw new Error("There is no setting to change.");
        const next = apply(c, { type: "settings", patch });
        return {
          ...area(next),
          settings: settings(next),
          evaluationStatus: resultStatus(next.state),
        };
      },
      async planner_demand(args: Args, signal: AbortSignal) {
        const a = plannerSchemas.planner_demand.parse(args),
          c = live();
        if (a.action === "hotspots") {
          const r = await exact(c, signal);
          const sorted = r.cells
            .filter((cell) => cell.demand > 0)
            .sort((x, y) => y.demand - x.demand || x.id.localeCompare(y.id));
          flushSync(c.showDemand);
          return {
            ...area(c),
            totalCells: sorted.length,
            cells: page(sorted, a.offset, a.limit),
            observedTotal: r.surface.observedTotal,
            scenarioTotal: r.surface.scenarioTotal,
          };
        }
        const preset = PRESETS.find((p) => p.id === a.preset);
        const patch: Partial<PlanningSettingsV2["demand"]> = {};
        if (preset || weights.some((k) => a[k] !== null)) {
          patch.weights = { ...(preset?.weights ?? c.settings.demand.weights) };
          for (const k of weights) if (a[k] !== null) patch.weights[k] = a[k];
        }
        if (a.method !== null) patch.method = a.method;
        if (a.bandwidthM !== null) patch.bandwidthM = a.bandwidthM;
        if (!Object.keys(patch).length)
          throw new Error("There is no demand setting to change.");
        const next = apply(c, { type: "demand", patch });
        flushSync(next.showDemand);
        return {
          ...area(next),
          demand: settings(next).demand,
          evaluationStatus: resultStatus(next.state),
        };
      },
      planner_brush(args: Args) {
        const a = plannerSchemas.planner_brush.parse(args),
          c = live();
        const marks = c.settings.demand.adjustments;
        if (a.action === "list")
          return {
            ...area(c),
            count: marks.length,
            adjustments: page(marks, a.offset, a.limit),
            brush: c.brush,
            tool: c.tool,
          };
        const brush = {
          radiusM: a.radiusM ?? c.brush.radiusM,
          amount: a.amount ?? c.brush.amount,
          intensity: a.intensity ?? c.brush.intensity,
        };
        const tool = a.tool ?? c.tool;
        let next = c;
        if (a.action === "dab") {
          const centre = coordinate(a.lon, a.lat, c);
          if (tool === "select")
            throw new Error(
              "A demand dab requires the add, reduce or erase brush.",
            );
          const stroke = dabAt(centre, tool, brush, marks, c.dataset.bbox);
          if (stroke.notice) throw new Error(stroke.notice);
          if (stroke.adjustments.length !== marks.length)
            next = apply(c, {
              type: "commitAdjustments",
              adjustments: stroke.adjustments,
            });
        } else if (a.action === "clear")
          next = apply(c, { type: "resetDemand" });
        else if (a.action === "remove_adjustment") {
          if (!a.id || !marks.some((m) => m.id === a.id))
            throw new Error(
              "That demand adjustment is not in the current layout.",
            );
          next = apply(c, {
            type: "commitAdjustments",
            adjustments: marks.filter((m) => m.id !== a.id),
          });
        }
        if (a.action === "configure" || a.action === "dab")
          flushSync(() => {
            c.setBrush(brush);
            c.setTool(tool);
          });
        flushSync(c.showDemand);
        const adjustments = next.settings.demand.adjustments;
        return {
          ...area(next),
          hypothetical: true,
          adjustmentCount: adjustments.length,
          applied:
            a.action === "dab" && tool !== "erase" ? adjustments.at(-1) : null,
          brush,
          tool,
          evaluationStatus: resultStatus(next.state),
        };
      },
      planner_layout(args: Args) {
        const a = plannerSchemas.planner_layout.parse(args),
          c = live(),
          s = c.state;
        if (a.action === "list")
          return {
            ...area(c),
            count: s.layout.length,
            bins: page(s.layout, a.offset, a.limit).map((b) => layoutRow(b, s)),
          };
        if (c.placementHeld && !["undo", "redo"].includes(a.action))
          throw new Error(GATE_COPY.placement);
        const bin = s.layout.find((b) => b.id === a.id);
        let action: PlannerAction;
        switch (a.action) {
          case "undo":
          case "redo":
            if (!(a.action === "undo" ? s.past : s.future).length)
              throw new Error("No " + a.action + " entry is available.");
            action = { type: a.action };
            break;
          case "reset_layout":
            action = { type: "resetLayout" };
            break;
          case "add": {
            if (s.layout.length >= MAX_LAYOUT_BINS)
              throw new Error("The editor has reached its layout limit.");
            const [lon, lat] = coordinate(a.lon, a.lat, c);
            action = { type: "addBin", lon, lat };
            break;
          }
          default: {
            if (!bin)
              throw new Error("Choose a bin ID from the current layout.");
            if (a.action === "pin" || a.action === "unpin") {
              if (!bin.existingBinId || s.settings.mode !== "relocation")
                throw new Error(
                  "Pinning requires a mapped bin in movable-bin mode.",
                );
              const ids = new Set(s.settings.fixedBinIds);
              if (a.action === "pin") {
                const origin = s.observed.find((o) => o.id === bin.id);
                if (
                  origin &&
                  (origin.lon !== bin.lon || origin.lat !== bin.lat)
                )
                  throw new Error(
                    "Restore this bin to its mapped position before pinning it.",
                  );
                ids.add(bin.existingBinId);
              } else ids.delete(bin.existingBinId);
              action = { type: "settings", patch: { fixedBinIds: [...ids] } };
            } else if (a.action === "remove") {
              if (bin.kind === "existing")
                throw new Error("The mapped inventory must be preserved.");
              action = { type: "removeBin", id: bin.id };
            } else if (a.action === "reset_bin") {
              if (
                !bin.existingBinId &&
                !s.recommended?.layout.some((b) => b.id === bin.id)
              )
                throw new Error(
                  "This site has no observed or recommended position to restore.",
                );
              action = { type: "resetBin", id: bin.id };
            } else {
              if (!canDrag(bin, s.settings.mode, s.settings.fixedBinIds))
                throw new Error("This bin is fixed in the current layout.");
              const [lon, lat] = coordinate(a.lon, a.lat, c);
              action = {
                type: "commitLayout",
                layout: s.layout.map((b) =>
                  b.id === bin.id ? { ...b, lon, lat, manual: true } : b,
                ),
                select: bin.id,
              };
            }
          }
        }
        const next = apply(c, action);
        return {
          ...area(next),
          count: next.state.layout.length,
          selectedId: next.state.selectedId,
          selected:
            next.state.layout.find((b) => b.id === next.state.selectedId) ??
            null,
          evaluationStatus: resultStatus(next.state),
        };
      },
      async planner_prepare(args: Args, signal: AbortSignal) {
        const a = plannerSchemas.planner_prepare.parse(args),
          c = live();
        if (c.placementHeld) throw new Error(GATE_COPY.placement);
        const result = await preparePlan(c, signal);
        signal.throwIfAborted();
        flushSync(same(c).showCandidates);
        return {
          ...area(c),
          candidateCount: result.candidates.length,
          candidates: page(result.candidates, a.offset, a.limit),
          network: result.network,
          warnings: result.warnings.slice(0, 6),
          fieldVerificationRequired: true,
        };
      },
      async planner_generate(_args: Args, signal: AbortSignal) {
        const c = live();
        if (c.placementHeld) throw new Error(GATE_COPY.placement);
        if (c.state.generatingFrom !== null)
          throw new Error("A recommendation is already running.");
        if (c.settings.distanceMode === "network" && c.walkingReason)
          throw new Error(c.walkingReason);
        const result = await c.generateForCurrent(signal);
        return until(() => {
          const now = live();
          if (now.dataset !== c.dataset) changed();
          if (active(now) === result) return summary(now, result);
          if (now.state.editSeq !== c.state.editSeq) changed();
          return null;
        }, signal);
      },
      async planner_evaluate(_args: Args, signal: AbortSignal) {
        const c = live(),
          result = await exact(c, signal);
        if (result.operation === "evaluate") return summary(same(c), result);
        // A generated result already includes an evaluation. An explicit evaluation
        // re-scores the exact submitted vertices and retains the search certificate
        // only while the original layout and assumptions are still current.
        const checked = await evaluatePlan(
          c,
          c.state.layout,
          wireRecommended(c.state),
          signal,
        );
        signal.throwIfAborted();
        const now = same(c);
        if (active(now) !== result) changed();
        const fresh = { ...checked, plan: result.plan };
        flushSync(() =>
          c.dispatch({
            type: "evalSuccess",
            seq: c.state.editSeq,
            result: fresh,
          }),
        );
        if (active(live()) !== fresh) changed();
        return summary(live(), fresh);
      },
      async planner_diagnostics(args: Args, signal: AbortSignal) {
        const a = plannerSchemas.planner_diagnostics.parse(args),
          c = live(),
          r = await exact(c, signal);
        flushSync(same(c).showInspection);
        const evaluation = await until(() => {
          const inspection = same(c).inspection;
          if (inspection?.basis !== r) return null;
          if (inspection.error) throw new Error(inspection.error);
          return inspection.exact ?? null;
        }, signal);
        const cells = diagnosticCells(r.cells, evaluation);
        const gaps = cells
          .filter((v) => v.classification !== "covered")
          .sort((x, y) => y.demand - x.demand || x.id.localeCompare(y.id));
        const selected = a.cellId ? cells.find((v) => v.id === a.cellId) : null;
        if (a.cellId && !selected)
          throw new Error(
            "That cell is not in this layout's positive-demand surface.",
          );
        if (selected) flushSync(() => same(c).selectCell(selected.id));
        return {
          ...area(c),
          diagnostics: evaluation.coverageDiagnostics,
          uncoveredCells: gaps.length,
          cells: page(gaps, a.offset, a.limit),
          selected,
        };
      },
      async planner_priorities(args: Args, signal: AbortSignal) {
        const a = plannerSchemas.planner_priorities.parse(args),
          c = live(),
          r = await exact(c, signal);
        const schedule = r.evaluation.installation;
        if (!schedule || schedule.unavailable)
          throw new Error(
            schedule?.unavailable ??
              "No evaluated installation schedule is available.",
          );
        const steps = schedule.steps,
          coordinated = steps.some((step) => step.coordinated);
        if (a.throughRank !== null && a.throughRank > steps.length)
          throw new Error(
            "The requested phase exceeds the current number of evaluated actions.",
          );
        const refused =
          coordinated && a.throughRank !== null && a.throughRank < steps.length;
        const through = coordinated
          ? steps.length
          : Math.min(a.throughRank ?? c.phase ?? steps.length, steps.length);
        if (!refused && a.throughRank !== null)
          flushSync(() => same(c).setPhase(through));
        const rows = page(steps, a.offset, a.limit).map((step) => {
          const site = r.evaluation.layout.find((b) => b.id === step.id);
          return {
            ...step,
            coordinate: site?.coordinate,
            action: site?.action,
          };
        });
        return {
          ...area(c),
          totalActions: steps.length,
          baselinePct: schedule.baselinePct,
          coordinated,
          phase: {
            throughRank: through,
            spentTHB: steps[through - 1]?.spentTHB ?? 0,
            coveragePct:
              steps[through - 1]?.cumulativePct ?? schedule.baselinePct,
          },
          requestedPhaseAvailable: !refused,
          steps: rows,
          fieldVerification: ADVICE_NOTE,
        };
      },
      async planner_select(args: Args, signal: AbortSignal) {
        const a = plannerSchemas.planner_select.parse(args),
          c = live();
        if ((a.id === null) === (a.rank === null))
          throw new Error("Choose exactly one bin ID or priority rank.");
        const r = await exact(c, signal),
          steps = r.evaluation.installation?.steps ?? [];
        const step = steps.find((v) =>
          a.rank !== null ? v.rank === a.rank : v.id === a.id,
        );
        const bin = r.evaluation.layout.find(
          (v) => v.id === (a.id ?? step?.id),
        );
        if (!bin)
          throw new Error(
            "That evaluated site or priority is unavailable in the current layout.",
          );
        flushSync(() => same(c).selectBin(bin.id));
        return {
          ...area(c),
          selected: bin,
          priority: step ?? null,
          issues: r.evaluation.issues
            .filter((i) => i.binIds.includes(bin.id))
            .slice(0, 6),
          fieldVerification: ADVICE_NOTE,
        };
      },
    };
    const unregister = registerAssistantTools(
      Object.fromEntries(
        Object.entries(handlers).map(([name, handler]) => [
          name,
          (args: Args, signal: AbortSignal) => {
            const combined = AbortSignal.any([signal, lifetime.signal]);
            combined.throwIfAborted();
            return handler(args, combined);
          },
        ]),
      ),
    );
    return () => {
      lifetime.abort();
      unregister();
    };
  }, [enabled]);
}
