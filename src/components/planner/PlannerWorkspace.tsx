"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { Brush, Eraser, Eye, Minus, MousePointer2, Plus, Redo2, RefreshCw, RotateCcw, Save, Settings2, Undo2, X, Crosshair, Trash2, LocateFixed, Columns3 } from "lucide-react";
import type { UrbanDataset } from "@/lib/contracts";
import type { PlanningSettingsV2 } from "@/lib/contracts-v2";
import { useTheme } from "../shell/ThemeToggle";
import { useAreaPreference } from "../state/preferences";
import { useAppState } from "../state/AppState";
import { stampDataset, type SavedV2, type ReportRow } from "../state/scenarios";
import { BinMap, type Appearance } from "../map/BinMap";
import { DataLayers, attributionFor, DEFAULT_VISIBILITY, STREET_CLASSES } from "../map/layers";
import { HeatLegend } from "../map/MapControls";
import { maxScale, type HeatCell } from "../map/heatmap";
import { haversineM } from "../map/geo";
import { Button, Dialog, Notice, ScrollableTable, Segmented, Slider, Spinner } from "../ui";
import { formatDemand, formatInt, formatMetres, formatPct, formatPP, formatTHB, UNAVAILABLE } from "../lib/format";
import { ENGINE_GATES, GATE_COPY, hasPlacementExclusions } from "../lib/releaseGates";
import { MAX_ADJUSTMENTS, walkingEligible, type CompactNetwork, type PlannerBin, type PlannerResult } from "./api-v2";
import { usePlanner } from "./usePlanner";
import { isModified, wireRecommended, resultStatus, type EditBin, type PlannerAction, type PlannerState } from "./state";
import { InstallationPriorities, SiteDetails } from "./InstallationPriorities";
import { PlannerOverlay, canDrag, dabAt } from "./PlannerOverlay";
import { PlanningPanel } from "./PlanningPanel";
import { BRUSH_RANGE, DEFAULT_BRUSH, dabPeak, type BrushSettings, type BrushTool } from "./brush";
import { CoverageCellsLayer, CoverageInspection, COVERAGE_LAYER, useCoverageInspection } from "./CoverageInspection";
import { diagnosticCells, stopExplanations, targetConclusion, type CoverageClass } from "./coverage-diagnostics";
import { projection } from "@/lib/optimization/spatial";
import { ISSUE_COPY, recommendationValidity } from "./validity";

const MODE_LABEL = { expansion: "Fixed bins", relocation: "Movable bins", ideal: "Ideal network" } as const;
/* ------------------------------------------------------------------ metrics strip */
function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "bad" | "muted" }) {
  return (
    <div className="cs-stat min-w-0 px-3 py-2">
      <p className="eyebrow truncate">{label}</p>
      <p data-stat={label} className={`num mt-0.5 text-[18px] leading-tight font-medium ${tone === "good" ? "text-success" : tone === "bad" ? "text-critical" : tone === "muted" ? "text-muted" : "text-ink"}`}>{value}</p>
      {sub && <p className="num mt-0.5 text-[11px] leading-snug text-muted">{sub}</p>}
    </div>
  );
}

function MetricsStrip({ state, result, onRetry, validity, inspectionOpen, toggleInspection }: { inspectionOpen:boolean; toggleInspection:()=>void; state: PlannerState; result: PlannerResult | null; onRetry: () => void; validity: ReturnType<typeof recommendationValidity> }) {
  const status = resultStatus(state);
  const e = result?.evaluation;
  const walking = state.settings.distanceMode === "network";
  const targetMode = state.settings.objective === "target";
  const target = result?.plan?.target;
  const targetPct = state.settings.targetCoveragePct ?? 80;
  const hasCap = !targetMode || state.settings.targetBudgetTHB != null;
  const counts = useMemo(() => {
    const c = { retain: 0, install: 0, relocate: 0 };
    for (const b of e?.layout ?? []) c[b.action]++;
    return c;
  }, [e]);
  const rec = result?.recommendedEvaluation && isModified(state) ? result.recommendedEvaluation : null;
  const dim = status === "recalculating" || status === "failed" || status === "stale";
  return (
    <div className="border-b border-line bg-surface">
      <div className={`grid grid-cols-2 divide-line sm:grid-cols-3 xl:grid-cols-6 xl:divide-x ${dim ? "opacity-55" : ""}`} aria-live="polite" aria-busy={status === "recalculating"}>
        <Stat label="Coverage" value={formatPct(e?.metrics.coveragePct ?? null)} sub={e ? `${formatPP(e.metrics.improvementPP)} from ${formatPct(e.baseline.coveragePct)}` : "—"} tone={e?.metrics.improvementPP && e.metrics.improvementPP > 0 ? "good" : undefined} />
        <Stat label="Mean distance" value={formatMetres(e?.metrics.weightedMeanDistanceM ?? null)} sub={e ? `today ${formatMetres(e.baseline.weightedMeanDistanceM)}${walking ? " · reachable" : ""}` : "—"} />
        <Stat label={walking ? "Reachable" : "Demand gaps"} value={walking ? formatPct(e?.metrics.reachableDemandPct ?? null) : formatInt(e?.metrics.uncoveredHighDemandCells ?? null)} sub={walking ? "of demand, on foot" : e ? `today ${formatInt(e.baseline.uncoveredHighDemandCells)} high-demand cells` : "—"} />
        <Stat label="Cost" value={formatTHB(e?.costs.totalTHB ?? null)} sub={e ? hasCap ? `of ${formatTHB(e.costs.budgetTHB)}` : "required expenditure" : "—"} tone={e && e.costs.totalTHB > e.costs.budgetTHB ? "bad" : undefined} />
        <Stat label="Bins" value={e ? formatInt(e.layout.length) : UNAVAILABLE} sub={e ? `${counts.retain} kept · ${counts.install} new${counts.relocate ? ` · ${counts.relocate} moved` : ""}` : "—"} />
        <Stat label="Status" value={!e ? "—" : !state.recommended && !counts.install && !counts.relocate ? "Today" : validity.valid ? "Valid" : e.feasible ? "Exploratory" : "Infeasible"} sub={!e ? "" : !state.recommended && !counts.install && !counts.relocate ? "existing network" : validity.valid ? "field checks needed" : `${validity.reasons.length} issue${validity.reasons.length > 1 ? "s" : ""} below`} tone={!e || (!state.recommended && !counts.install && !counts.relocate) ? "muted" : validity.valid ? "good" : "bad"} />
      </div>
      {targetMode && status === "current" && e && (
        <section aria-label="Coverage target result" className="border-t border-line px-4 py-2 text-[12px]">
          <p className="font-medium text-ink">
            Target {formatPct(targetPct)} · layout {formatPct(e.metrics.coveragePct)} · baseline {formatPct(target?.baselinePct ?? e.baseline.coveragePct)}
          </p>
          {target?.upperBoundPct != null && <p>Screened-site coverage ceiling <strong>{formatPct(target.upperBoundPct,2)}</strong> before spending, count and separation limits.</p>}
          <p>{target ? targetConclusion(target) : e.metrics.coveragePct === null ? "Coverage is unavailable." :
            e.feasible && e.metrics.coveragePct + 1e-10 >= targetPct ? "This evaluated layout reaches the target." : "This evaluated layout does not meet the target and constraints."}</p>
          {target && target.status !== "met" && target.status !== "undefined" && <p>{target.fallbackMinimumCertified ? `Verified minimum: ${target.installed} new installations to attain the ${formatPct(target.achievedPct, 2)} screened-site ceiling.` : "The returned layout shows the best feasible coverage found in this search. Its bin count applies to that achieved coverage."}</p>}
          <p>{counts.retain} retained · {counts.relocate} relocated · {counts.install} new · {e.layout.length} total</p>
          <p>Installations {formatTHB(e.costs.installationTHB, true)} · relocation {formatTHB(e.costs.relocationTHB, true)} · required budget {formatTHB(e.costs.totalTHB, true)}</p>
          {target?.lowerBoundNewBins != null && target.status !== "infeasible_on_candidates" && <p className="text-muted">
            Lower bound on new installations: {target.lowerBoundNewBins}.
            {target.status === "met" && e.feasible && counts.install === target.lowerBoundNewBins ? " This layout attains that bound." : ""}
          </p>}
          {target && !target.fallbackMinimumCertified && target.status !== "undefined" && <p className="text-muted">The search prioritises fewer installations, then spending. An independent search for the lowest budget could choose a different layout.</p>}
        </section>
      )}
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-1.5 text-[12px]">
        <button type="button" aria-expanded={inspectionOpen} aria-controls="coverage-inspection" onClick={toggleInspection} className="rounded px-2 py-1 font-medium text-forest underline underline-offset-2">
          {inspectionOpen ? "Close coverage inspection" : "Inspect coverage"}
        </button>
        {status === "recalculating" && <Spinner label="Recalculating — figures above describe the previous layout" size={13} />}
        {status === "none" && (state.evaluatingSeq !== null || state.generatingFrom !== null) && <Spinner label="Evaluating layout…" size={13} />}
        {status === "stale" && <span className="text-warning-ink">Waiting to evaluate the latest edit…</span>}
        {status === "failed" && (
          <span className="flex flex-wrap items-center gap-2 text-critical" role="alert">
            Evaluation failed: {state.error}. {result ? "Figures describe the previous layout." : ""}
            <Button size="sm" onClick={onRetry}>
              <RefreshCw size={13} /> Retry
            </Button>
          </span>
        )}
        {status === "current" && rec && (
          <span className="num text-muted">
            Recommended layout under these settings: <strong className="font-medium text-ink">{formatPct(rec.metrics.coveragePct)}</strong> at {formatTHB(rec.costs.totalTHB)} · your edits {formatPP(e && rec.metrics.coveragePct !== null && e.metrics.coveragePct !== null ? e.metrics.coveragePct - rec.metrics.coveragePct : null)}
          </span>
        )}
        {status === "current" && !validity.valid && e && <span className="text-warning-ink">Not a valid recommendation: {validity.reasons.join(" ")}</span>}
        {status === "current" && validity.valid && result?.plan && !target?.fallbackMinimumCertified && !isModified(state) && <span className="text-muted">{result.plan.method}. {stopExplanations[result.plan.stopReason]}</span>}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- inspector */
function BinInspector({ bin, edit, state, dispatch, onClose, map, candidates, onRemove, editingHeld }: { bin: PlannerBin | null; edit: EditBin; state: PlannerState; dispatch: Dispatch<PlannerAction>; onClose: () => void; map: MLMap | null; candidates: { lon: number; lat: number }[]; onRemove: () => void; editingHeld: boolean }) {
  const settings = state.settings;
  const draggable = !editingHeld && canDrag(edit, settings.mode, settings.fixedBinIds);
  const title = edit.kind === "existing" ? "Mapped public basket" : edit.manual ? "Manually placed site" : "Recommended new site";
  const moveToCentre = () => {
    if (!map) return;
    const c = map.getCenter();
    const centre: [number, number] = [c.lng, c.lat];
    let best: { lon: number; lat: number } | null = null, bd = 60;
    for (const k of candidates) {
      const d = haversineM(centre, [k.lon, k.lat]);
      if (d <= bd) {
        bd = d;
        best = k;
      }
    }
    if (candidates.length && !best) return dispatch({ type: "notice", notice: "No eligible candidate within 60 m of the map centre. Pan the map closer to a street and try again." });
    const target = best ?? { lon: centre[0], lat: centre[1] };
    dispatch({ type: "commitLayout", layout: state.layout.map((b) => (b.id === edit.id ? { ...b, lon: target.lon, lat: target.lat, manual: true } : b)), select: edit.id });
  };
  const fixed = edit.existingBinId ? settings.fixedBinIds.includes(edit.existingBinId) : false;
  return (
    <div className="text-[13px]">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{bin ? (bin.status === "kept" ? "Kept" : bin.status === "relocated" ? "Relocated" : "New installation") : "Pending evaluation"}</p>
          <h3 className="mt-0.5 text-[17px] leading-tight">{title}</h3>
        </div>
        <button type="button" aria-label="Close inspector" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-ivory-deep">
          <X size={16} />
        </button>
      </div>
      {bin && (
        <dl className="mt-2 divide-y divide-line">
          {[
            ["Covered demand", formatDemand(bin.coveredDemand, 3)],
            ["Exclusive contribution", formatDemand(bin.uniqueDemandCovered, 3)],
            ["Cost", formatTHB(bin.costTHB)],
            ...(bin.kind === "existing" ? [["Moved", bin.movedM === null ? UNAVAILABLE : `${Math.round(bin.movedM)} m (display)`]] : []),
            ["Included in metrics", bin.included ? "Yes" : "No — outside study area"],
            ["Position", `${bin.lat.toFixed(6)}, ${bin.lon.toFixed(6)}`],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 py-1">
              <dt className="text-muted">{k}</dt>
              <dd className="num text-right">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {bin && bin.issues.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {bin.issues.map((i, k) => (
            <li key={k} className={`rounded-md border px-2 py-1.5 text-[12px] leading-snug ${i.severity === "error" ? "border-critical-line bg-critical-soft text-critical" : "border-warning-line bg-warning-soft text-warning-ink"}`}>
              <strong className="font-semibold">{i.severity === "error" ? "Invalid" : "Warning"}:</strong> {ISSUE_COPY[i.code] ?? i.message}
            </li>
          ))}
        </ul>
      )}
      {bin?.suggestedSnap && (
        <div className="mt-2 rounded-md border border-line bg-ivory px-2 py-1.5 text-[12px]">
          Engine suggests an eligible point {Math.round(bin.suggestedSnap.distanceM)} m away.
          <Button size="sm" className="mt-1.5 w-full" disabled={!draggable} onClick={() => dispatch({ type: "commitLayout", layout: state.layout.map((b) => (b.id === edit.id ? { ...b, lon: bin.suggestedSnap!.lon, lat: bin.suggestedSnap!.lat, manual: true } : b)), select: edit.id })}>
            Move to suggested point
          </Button>
        </div>
      )}
      <p className="mt-2 text-[11px] leading-snug text-muted">{edit.kind === "existing" ? "Observed identity and original coordinates are preserved." : "A lead for field verification, not an approved site."}</p>
      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <Button size="sm" onClick={() => dispatch({ type: "resetBin", id: edit.id })} disabled={editingHeld}>
          <RotateCcw size={13} /> Reset bin
        </Button>
        <Button size="sm" onClick={moveToCentre} disabled={!draggable} title="Keyboard alternative to dragging: moves to the nearest eligible candidate within 60 m of the map centre">
          <LocateFixed size={13} /> To map centre
        </Button>
        {edit.kind === "existing" && settings.mode === "relocation" && (
          <Button size="sm" className="col-span-2" onClick={() => dispatch({ type: "settings", patch: { fixedBinIds: fixed ? settings.fixedBinIds.filter((x) => x !== edit.existingBinId) : [...settings.fixedBinIds, edit.existingBinId!] } })}>
            {fixed ? "Allow this basket to move" : "Fix this basket in place"}
          </Button>
        )}
        {(edit.kind === "new" || settings.mode === "ideal") && (
          <Button size="sm" variant="danger" className="col-span-2" onClick={onRemove}>
            <Trash2 size={13} /> Remove from layout
          </Button>
        )}
      </div>
      {!draggable && <p className="mt-2 text-[11px] text-muted">{editingHeld ? "Editing is held (see notice above the map)." : edit.kind === "existing" && settings.mode === "expansion" ? "Expansion keeps mapped baskets in place." : fixed ? "Fixed baskets cannot be moved." : "This site cannot be moved in this mode."}</p>}
    </div>
  );
}

/* ---------------------------------------------------------------------- save */
function buildSnapshot(name: string, data: UrbanDataset, state: PlannerState, result: PlannerResult, fixture: boolean, validity: ReturnType<typeof recommendationValidity>): SavedV2 {
  const e = result.evaluation, s = state.settings;
  const byId = new Map(e.installation?.steps.map(step => [step.id,step]));
  const rows: ReportRow[] = result.bins
    .filter((b) => b.action !== "retain")
    .map((b): ReportRow => ({ installation: byId.get(b.id), rank: b.rank, id: b.id, lon: b.lon, lat: b.lat, action: b.action, costTHB: b.costTHB, marginalDemandCovered: byId.has(b.id) ? byId.get(b.id)!.marginalPP * result.surface.scenarioTotal / 100 : null, coveredDemand: b.coveredDemand ?? null, exclusiveDemand: b.uniqueDemandCovered, siteStatus: "requires_field_verification", reasons: b.reasons, originalLon: b.originalLon, originalLat: b.originalLat }))
    .sort((a,b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
  const counts = { retain: 0, install: 0, relocate: 0 };
  for (const b of e.layout) counts[b.action]++;
  const warnings = [...result.warnings, ...validity.reasons.map((r) => "Not a valid recommendation: " + r), ...e.issues.map((i) => `${i.severity}: ${i.message}`)];
  return {
    kind: "v2",
    id: `v2:${Date.now().toString(36)}`,
    name,
    savedAt: new Date().toISOString(),
    dataset: stampDataset(data, fixture),
    planningMode: s.mode,
    distanceMode: s.distanceMode === "network" ? "walking" : "straight_line",
    coverageRadiusM: s.coverageRadiusM,
    manuallyModified: isModified(state),
    modelVersion: "V2 engine (contract version 2)",
    warnings: [...new Set(warnings)],
    demand: { method: result.surface.method, bandwidthM: result.surface.bandwidthM, weights: result.surface.normalizedWeights, adjustments: s.demand.adjustments.length, observedTotal: result.surface.observedTotal, scenarioTotal: result.surface.scenarioTotal },
    report: {
      rows,
      metrics: {
        existingMappedBins: state.observed.length,
        newInstallations: counts.install,
        relocations: counts.relocate,
        totalBins: e.layout.length,
        totalCostTHB: e.costs.totalTHB,
        budgetTHB: s.objective === "target" && s.targetBudgetTHB == null ? null : e.costs.budgetTHB,
        baselineCoveragePct: e.baseline.coveragePct,
        proposedCoveragePct: e.metrics.coveragePct,
        coverageImprovementPP: e.metrics.improvementPP,
        baselineMeanDistanceM: e.baseline.weightedMeanDistanceM,
        proposedMeanDistanceM: e.metrics.weightedMeanDistanceM,
        reachableDemandPct: e.metrics.reachableDemandPct,
        baselineUncoveredHighDemandCells: e.baseline.uncoveredHighDemandCells,
        proposedUncoveredHighDemandCells: e.metrics.uncoveredHighDemandCells,
        feasible: e.feasible,
      },
    },
    settings: structuredClone(s),
    ...(result.plan?.target && !isModified(state) ? { targetSearch: result.plan.target } : {}),
    evaluatedLayout: e.layout,
    recommendedLayout: wireRecommended(state),
    metrics: e.metrics,
    baseline: e.baseline,
    recommendationMetrics: result.recommendedEvaluation?.metrics ?? (state.recommended && !isModified(state) ? e.metrics : null),
    costs: e.costs,
    issues: e.issues,
    network: result.network,
  };
}

/* ---------------------------------------------------------------------- workspace */
function ToolButton({ active, onClick, label, children, disabled }: { active: boolean; onClick: () => void; label: string; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={active} aria-label={label} title={label} disabled={disabled} onClick={onClick} className={`flex h-8 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium disabled:cursor-not-allowed disabled:opacity-40 ${active ? "bg-forest text-ivory" : "text-ink hover:bg-ivory-deep"}`}>
      {children}
    </button>
  );
}

export function PlannerWorkspace({ data, network }: { data: UrbanDataset; network: CompactNetwork | null }) {
  const { fixture, saveScenario } = useAppState();
  const networkAvailable = walkingEligible(data, network);
  const { state, dispatch, generate, retry, observed } = usePlanner(data, network);
  const [map, setMap] = useState<MLMap | null>(null);
  const [phase, setPhase] = useState<number | null>(null);
  const [tool, setTool] = useState<BrushTool>("select");
  const [brush, setBrush] = useState<BrushSettings>(DEFAULT_BRUSH);
  const theme = useTheme();
  const [mapTheme, setAppearance] = useAreaPreference<Appearance | "theme">("planner.appearance", "theme");
  const appearance = mapTheme === "theme" ? theme : mapTheme;
  const [showHeat, setShowHeat] = useAreaPreference("planner.showHeat", true);
  const [opacity, setOpacity] = useAreaPreference("planner.opacity", 0.85);
  const [showCoverage, setShowCoverage] = useAreaPreference("planner.showCoverage", true);
  const [showExisting,setShowExisting] = useAreaPreference("planner.showExisting",true);
  const [showProposed,setShowProposed] = useAreaPreference("planner.showProposed",true);
  const [showCandidates,setShowCandidates] = useAreaPreference("planner.showCandidates",false);
  const [inspectorOpen,setInspectorOpen] = useState(false);
  const [cellId,setCellId] = useState<string | null>(null);
  const [classes,setClasses] = useAreaPreference<Record<CoverageClass,boolean>>("planner.coverageClasses",{covered:true,uncovered:true,unroutable:true});
  const [showAdjustments, setShowAdjustments] = useAreaPreference("planner.showAdjustments", true);
  const [demandView, setDemandView] = useAreaPreference<"scenario" | "observed">("planner.demandView", "scenario");
  const [displayOpen, setDisplayOpen] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [heatScale, setHeatScale] = useState<number | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saved, setSaved] = useState<string | null>(null);

  const result = state.result;
  const s = state.settings;
  const walking = s.distanceMode === "network";
  const exactBasis = resultStatus(state) === "current" && state.generatingFrom===null ? result : null;
  const inspection = useCoverageInspection(inspectorOpen,exactBasis,{dataset:data,network,settings:s});
  const cells = useMemo(()=>inspection?.exact && exactBasis ? diagnosticCells(exactBasis.cells,inspection.exact) : [], [inspection,exactBasis]);
  const selectedCell = cells.find(c=>c.id===cellId && classes[c.classification]);
  const studyPlane = useMemo(()=>projection(data.bbox),[data.bbox]);
  const evidenceWays = walking && network ? network.ways : data.ways;
  const placementEvidence = useMemo(() => hasPlacementExclusions(evidenceWays), [evidenceWays]);
  const placementHeld = !ENGINE_GATES.placement && placementEvidence;
  const validity = useMemo(() => recommendationValidity(result, s, ENGINE_GATES, placementEvidence), [result, s, placementEvidence]);

  // Heat: frozen at the first non-zero maximum until an explicit Rescale.
  const heatCells = useMemo<HeatCell[]>(() => (result ? result.cells.map((c) => ({ id: c.id, lon: c.lon, lat: c.lat, value: demandView === "observed" ? c.observed : c.demand })) : []), [result, demandView]);
  useEffect(() => {
    if (heatScale === null && result) setHeatScale(maxScale(result.cells.map((c) => c.demand)));
  }, [result, heatScale]);
  const currentMax = useMemo(() => maxScale(heatCells.map((c) => c.value)), [heatCells]);

  const walkingReason = !ENGINE_GATES.walking ? GATE_COPY.walking : !networkAvailable ? "A verified pedestrian network is unavailable for this study area." : null;
  const onDistance = useCallback((mode: PlanningSettingsV2["distanceMode"]) => {
    if (mode === "euclidean" || networkAvailable) dispatch({ type: "settings", patch: { distanceMode: mode } });
  }, [networkAvailable, dispatch]);

  // Escape closes the inspector; Ctrl/Cmd+Z undo, Shift+Ctrl+Z redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input,textarea,select,[role=dialog]")) return;
      if (e.key === "Escape") {
        if (tool !== "select") setTool("select");
        else dispatch({ type: "select", id: null });
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "redo" : "undo" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tool, dispatch]);

  const schedule = exactBasis?.evaluation.installation;
  const selectedStep = schedule?.steps.find(step => step.id === state.selectedId);
  const selectedEdit = state.selectedId ? state.layout.find((b) => b.id === state.selectedId) ?? null : null;
  const selectedView = selectedEdit && result?.bins.find((b) => b.id === selectedEdit.id) ? result.bins.find((b) => b.id === selectedEdit.id)! : null;
  const inspecting = !!selectedEdit && !draggingId;
  const editingHeld = placementHeld;
  const brushActive = tool !== "select";

  const legend = (
    <HeatLegend
      scale={heatScale}
      tone={appearance === "light" ? "light" : "dark"}
      method={result?.surface.method ?? null}
      scaleNote={`${demandView === "observed" ? "Observed-only demand" : s.demand.adjustments.length ? "Scenario demand incl. adjustments" : "Scenario demand"} · interpolated between cell centres; scale fixed at first result${currentMax && heatScale && currentMax > heatScale * 1.001 ? " (some cells exceed it)" : ""}.`}
    >
      <ul className="mt-2 space-y-1 border-t border-line pt-2 text-[11px]">
        <li className="flex items-center gap-2"><span className="cs-marker !h-3.5 !w-3.5 !border" data-kind="existing" style={{ display: "inline-block" }} /> Mapped basket</li>
        <li className="flex items-center gap-2"><span className="cs-marker !h-3.5 !w-3.5 !border" data-kind="new" style={{ display: "inline-block" }} /> Proposed site · a number gives its installation priority</li>
        {s.mode === "ideal" && <li className="flex items-center gap-2"><span className="cs-ghost inline-block" /> Observed basket (comparison)</li>}
        {showCoverage && !inspectorOpen && <li className="flex items-center gap-2"><span className="inline-block h-2.5 w-3.5 rounded-sm bg-forest/20 ring-1 ring-forest/40" /> {walking ? "Covered cells (walking)" : `${s.coverageRadiusM} m catchment (display)`}</li>}
      </ul>
    </HeatLegend>
  );

  const layoutRows = result?.bins ?? [];
  const openSave = () => {
    setSaveName(`${MODE_LABEL[s.mode]} · ${s.objective === "target" ? `${s.targetCoveragePct ?? 80}% target` : formatTHB(s.budgetTHB)} · ${s.coverageRadiusM} m ${walking ? "walking" : "straight-line"}${isModified(state) ? " · edited" : ""}`);
    setSaveOpen(true);
  };
  const canSave = !!exactBasis;

  return (
    <div className="cs-planner-page">
    <div className="cs-planner">
      {/* header */}
      <header className="cs-work-header flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-ivory px-4 py-3 sm:px-6">
        <div className="min-w-0 flex-[1_1_16rem]">
          <p className="eyebrow">Optimisation · {data.areaLabel}</p>
          <h1 className="mt-0.5 text-[24px] leading-tight">
            Bin planner
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/optimise?classic=1" className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] text-muted hover:bg-ivory-deep hover:text-ink">
            Classic planner
          </Link>
          <Link href="/scenarios" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium hover:bg-ivory-deep">
            <Columns3 size={15} /> Compare
          </Link>
          <Button variant="primary" size="sm" className="!h-9" onClick={openSave} disabled={!canSave} title={canSave ? "Save this evaluated layout" : "Wait for the latest edit to be evaluated"}>
            <Save size={15} /> Save scenario
          </Button>
        </div>
      </header>
      {saved && (
        <div className="border-b border-line bg-success-soft px-4 py-1.5 text-[12.5px] text-success sm:px-6" role="status">
          Saved “{saved}”. <Link href="/scenarios" className="font-semibold underline">Compare scenarios</Link> or <Link href="/reports" className="font-semibold underline">open the report</Link>.
        </div>
      )}

      <div className="cs-planner-body">
        <aside className="cs-configuration border-line bg-surface lg:border-r" aria-label="Planning settings">
          <PlanningPanel
            settings={s}
            dispatch={dispatch}
            observed={observed}
            hasMovedBins={state.layout.some(bin => {
              const original = bin.existingBinId && observed.find(b => b.id === bin.existingBinId);
              return !!original && (bin.lon !== original.lon || bin.lat !== original.lat);
            })}
            result={result}
            walkingAvailable={!walkingReason}
            walkingReason={walkingReason}
            walkingLoading={false}
            onDistance={onDistance}
            onGenerate={generate}
            generating={state.generatingFrom !== null}
            generationError={state.generationError}
            generateHeld={placementHeld ? GATE_COPY.placement : null}
          />
        </aside>

        <section className="cs-planning-surface min-w-0">
          {!!schedule?.steps.length && <div className="border-b border-line bg-surface px-4 py-1.5 text-xs"><a className="font-semibold text-forest underline" href="#installation-priorities">Installation priorities ({schedule.steps.length}) ↓</a></div>}
          <MetricsStrip inspectionOpen={inspectorOpen} toggleInspection={()=>setInspectorOpen(v=>!v)} state={state} result={result} onRetry={retry} validity={validity} />
          {/* toolbar — outside the map so it never intercepts map gestures */}
          <div className="cs-map-tools flex flex-wrap items-center gap-1 border-b border-line bg-surface px-2 py-1.5">
            <div role="group" aria-label="Map tools" className="flex items-center gap-0.5 rounded-lg bg-ivory p-0.5">
              <ToolButton active={tool === "select"} onClick={() => setTool("select")} label="Select and drag bins">
                <MousePointer2 size={15} /> <span className="hidden sm:inline">Select</span>
              </ToolButton>
              <ToolButton active={tool === "add"} onClick={() => setTool("add")} label="Paint added demand">
                <Plus size={15} /> <span className="hidden sm:inline">Add demand</span>
              </ToolButton>
              <ToolButton active={tool === "reduce"} onClick={() => setTool("reduce")} label="Paint reduced demand">
                <Minus size={15} /> <span className="hidden sm:inline">Reduce</span>
              </ToolButton>
              <ToolButton active={tool === "erase"} onClick={() => setTool("erase")} label="Erase demand adjustments">
                <Eraser size={15} /> <span className="hidden sm:inline">Erase</span>
              </ToolButton>
            </div>
            {brushActive && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-ivory px-3 py-1">
                <div className="w-[120px]"><Slider label="Radius" min={BRUSH_RANGE.radiusM[0]} max={BRUSH_RANGE.radiusM[1]} step={5} value={brush.radiusM} onChange={(radiusM) => setBrush({ ...brush, radiusM })} format={(v) => `${v} m`} /></div>
                {tool !== "erase" && <div className="w-[110px]"><Slider label="Amount" min={BRUSH_RANGE.amount[0]} max={BRUSH_RANGE.amount[1]} step={0.01} value={brush.amount} onChange={(amount) => setBrush({ ...brush, amount })} format={(v) => v.toFixed(2)} /></div>}
                {tool !== "erase" && <div className="w-[110px]"><Slider label="Intensity" min={BRUSH_RANGE.intensity[0]} max={BRUSH_RANGE.intensity[1]} step={0.05} value={brush.intensity} onChange={(intensity) => setBrush({ ...brush, intensity })} format={(v) => v.toFixed(2)} /></div>}
                {tool !== "erase" && <span className="num text-[11px] text-muted">peak {dabPeak(brush, tool === "reduce" ? "reduce" : "add").toFixed(3)} / dab</span>}
                <Button size="sm" onClick={() => {
                  if (!map) return;
                  const c = map.getCenter();
                  const out = dabAt([c.lng, c.lat], tool, brush, s.demand.adjustments, data.bbox);
                  if (out.notice) dispatch({ type: "notice", notice: out.notice });
                  else if (out.adjustments !== s.demand.adjustments) dispatch({ type: "commitAdjustments", adjustments: out.adjustments });
                }} title="Touch and keyboard alternative: apply one dab at the crosshair">
                  <Crosshair size={13} /> Apply at centre
                </Button>
              </div>
            )}
            <span className={`num px-2 text-[11.5px] ${s.demand.adjustments.length >= MAX_ADJUSTMENTS ? "text-critical" : "text-muted"}`} title="Hypothetical demand adjustments (engine maximum 32)">
              <Brush size={12} className="mr-1 inline" />
              {s.demand.adjustments.length}/{MAX_ADJUSTMENTS}
            </span>
            <div className="ml-auto flex items-center gap-0.5">
              <ToolButton active={false} onClick={() => dispatch({ type: "undo" })} label="Undo" disabled={!state.past.length}><Undo2 size={15} /></ToolButton>
              <ToolButton active={false} onClick={() => dispatch({ type: "redo" })} label="Redo" disabled={!state.future.length}><Redo2 size={15} /></ToolButton>
              <ToolButton active={false} onClick={() => dispatch({ type: "resetLayout" })} label={state.recommended ? "Reset layout to recommendation" : "Reset layout"} disabled={editingHeld}><RotateCcw size={15} /> <span className="hidden xl:inline">Layout</span></ToolButton>
              <ToolButton active={false} onClick={() => dispatch({ type: "resetDemand" })} label="Reset demand adjustments" disabled={!s.demand.adjustments.length}><RotateCcw size={15} /> <span className="hidden xl:inline">Demand</span></ToolButton>
              {(
                <ToolButton active={false} disabled={editingHeld} label="Add a new site at the map centre (nearest candidate)" onClick={() => {
                  if (!map) return;
                  const c = map.getCenter();
                  const cands = result?.candidates ?? [];
                  let best = cands.length ? null : { lon: c.lng, lat: c.lat };
                  let bd = 60;
                  for (const k of cands) { const d = haversineM([c.lng, c.lat], [k.lon, k.lat]); if (d <= bd) { bd = d; best = k; } }
                  if (!best) return dispatch({ type: "notice", notice: "No eligible candidate within 60 m of the map centre." });
                  dispatch({ type: "addBin", lon: best.lon, lat: best.lat });
                }}><Plus size={15} /> <span className="hidden xl:inline">Site</span></ToolButton>
              )}
              <ToolButton active={displayOpen} onClick={() => setDisplayOpen(!displayOpen)} label="Map display options" disabled={brushActive}><Settings2 size={15} /></ToolButton>
            </div>
          </div>
          {displayOpen && !brushActive && (
            <div className="cs-map-options grid gap-3 border-b border-line bg-surface px-4 py-3">
              <div>
                <p className="field-label mb-1">Basemap</p>
                <Segmented label="Basemap appearance" size="sm" value={mapTheme} onChange={setAppearance} options={[{ value: "theme", label: "Theme" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "focus", label: "Focus" }]} />
              </div>
              <div>
                <p className="field-label mb-1">Demand shown</p>
                <Segmented label="Demand shown" size="sm" value={demandView} onChange={setDemandView} options={[{ value: "scenario", label: "Adjusted" }, { value: "observed", label: "Observed only" }]} />
              </div>
              <Slider label="Surface opacity" min={0.2} max={1} step={0.05} value={opacity} onChange={setOpacity} format={(v) => `${Math.round(v * 100)}%`} disabled={!showHeat} />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-forest" checked={showHeat} onChange={(e) => setShowHeat(e.target.checked)} /> Demand</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-forest" checked={showCoverage} onChange={(e) => setShowCoverage(e.target.checked)} /> {walking?"Covered cells":"Radius outlines"}</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-forest" checked={showAdjustments} onChange={(e) => setShowAdjustments(e.target.checked)} /> Edit outlines</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-forest" checked={showExisting} onChange={e=>setShowExisting(e.target.checked)}/>Existing bins</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-forest" checked={showProposed} onChange={e=>setShowProposed(e.target.checked)}/>Proposed bins</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" className="h-4 w-4 accent-forest" checked={showCandidates} onChange={e=>setShowCandidates(e.target.checked)}/>Screened candidate sites</label>
                <Button size="sm" onClick={() => setHeatScale(currentMax)} disabled={!currentMax}><Eye size={13} /> Rescale</Button>
              </div>
            </div>
          )}
          {(placementHeld || state.notice) && (
            <div className="space-y-1.5 border-b border-line bg-ivory px-3 py-2">
              {placementHeld && <Notice tone="warning" title="Installation recommendations held">{GATE_COPY.placement} You can still evaluate the existing network, change assumptions and paint demand.</Notice>}
              {state.notice && <Notice tone="info" action={<button type="button" aria-label="Dismiss" onClick={() => dispatch({ type: "notice", notice: null })} className="rounded p-1 text-muted hover:bg-ivory-deep"><X size={14} /></button>}>{state.notice}</Notice>}
            </div>
          )}

          <div className="cs-planning-map">
            <BinMap bbox={data.bbox} appearance={appearance} attribution={attributionFor(data)} label="Planning map. Bins are focusable buttons; use the inspector to move them by keyboard." className="absolute inset-0" onMap={setMap} pickLayers={inspectorOpen ? [COVERAGE_LAYER] : []}
              onPick={(hit,coordinate) => {
                if (tool !== "select" || draggingId) return;
                dispatch({type:"select",id:null});
                if (!inspectorOpen) return;
                const [x,y]=studyPlane.project(coordinate);
                setCellId(hit?.layer===COVERAGE_LAYER ? `cell:${Math.floor(x/50)}:${Math.floor(y/50)}` : null);
              }}>
              <DataLayers dataset={data} visibility={{ ...DEFAULT_VISIBILITY, bin: false, complaint: false }} selectedId={null} appearance={appearance} />
              {inspectorOpen && <CoverageCellsLayer bbox={data.bbox} cells={cells} show={classes} selectedId={selectedCell?.id ?? null}/>}
              <PlannerOverlay
                showExisting={showExisting}
                showProposed={showProposed}
                showCandidates={showCandidates}
                bbox={data.bbox}
                appearance={appearance}
                layout={state.layout}
                bins={result?.bins ?? []}
                observed={observed}
                mode={s.mode}
                fixedIds={s.fixedBinIds}
                candidates={result?.candidates ?? []}
                result={result}
                heatCells={heatCells}
                heatScale={heatScale}
                heatOpacity={opacity}
                heatVisible={showHeat}
                coverageVisible={showCoverage && !inspectorOpen}
                radiusM={s.coverageRadiusM}
                walking={walking}
                adjustments={s.demand.adjustments}
                showAdjustments={showAdjustments}
                priorities={schedule?.steps}
                phase={schedule?.steps.some(step=>step.coordinated) ? null : phase}
                selectedId={state.selectedId}
                tool={tool}
                brush={brush}
                dispatch={dispatch}
                onDragState={setDraggingId}
                draggingId={draggingId}
                dragDisabled={editingHeld}
              />
            </BinMap>
            {inspectorOpen && selectedCell && !inspecting && !brushActive && <a href="#coverage-inspection" className="float-panel absolute right-3 top-3 z-10 px-2 py-1 text-xs text-ink">Cell details · {selectedCell.id} ↓</a>}
            {brushActive && <div aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 z-10 h-6 w-6 -translate-x-1/2 -translate-y-1/2 opacity-60"><Crosshair size={24} /></div>}
            {!result && (state.evaluatingSeq !== null || state.generatingFrom !== null) && (
              <div className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-md bg-surface/95 px-2.5 py-1 shadow-sm"><Spinner label="Evaluating the current network…" size={14} /></div>
            )}
          </div>
          {inspecting && selectedEdit && (
            <div className="border-b border-line bg-surface p-4">
              {selectedStep && <SiteDetails step={selectedStep}/>}
              <BinInspector bin={selectedView} edit={selectedEdit} state={state} dispatch={dispatch} onClose={() => dispatch({ type: "select", id: null })} map={map} candidates={result?.candidates ?? []} onRemove={() => dispatch({ type: "removeBin", id: selectedEdit.id })} editingHeld={editingHeld} />
            </div>
          )}
          <details className="border-b border-line bg-surface px-4 py-2">
            <summary className="cursor-pointer text-sm font-medium text-ink">Map legend</summary>
            <div className="max-w-lg py-3">{legend}</div>
          </details>
        </section>
      </div>

    </div>
      {inspectorOpen && <CoverageInspection cells={cells} exact={inspection?.exact} error={inspection?.error} show={classes} setShow={setClasses} selected={selectedCell} onSelect={setCellId} walking={walking}/>}
      <InstallationPriorities phase={phase} setPhase={setPhase} evaluation={exactBasis?.evaluation} selected={state.selectedId} ideal={state.settings.mode === "ideal"}
        budget={state.settings.objective === "target" ? state.settings.targetBudgetTHB ?? null : state.settings.budgetTHB}
        onSelect={id => {
          const bin = state.layout.find(b => b.id === id);
          if (!bin) return;
          if (bin.kind === "new") setShowProposed(true); else setShowExisting(true);
          setTool("select"); dispatch({ type: "select", id });
          map?.easeTo({center:[bin.lon,bin.lat], duration:350});
        }}/>
      {/* selectable layout list */}
      <section className="border-t border-line bg-surface px-4 py-4 sm:px-6" aria-labelledby="layout-list">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="layout-list" className="text-[19px]">Layout</h2>
          <p className="text-[12px] text-muted">{walking ? "Distances by walking network." : "Distances straight-line."} Every site requires field verification.</p>
        </div>
        {layoutRows.length === 0 ? (
          <p className="mt-2 text-[13px] text-muted">{s.mode === "ideal" ? "The ideal network starts empty. Generate a recommended layout." : "No bins in the layout yet."}</p>
        ) : (
          <ScrollableTable label="Bin layout" className="mt-2">
            <table className="w-full min-w-[640px] text-left text-[12.5px]">
              <thead className="text-[11px] tracking-wide text-muted uppercase">
                <tr className="border-b border-line">
                  <th className="py-1.5 pr-3 font-semibold">Site</th><th className="pr-3 font-semibold">Status</th><th className="pr-3 text-right font-semibold">Covered</th><th className="pr-3 text-right font-semibold">Exclusive</th><th className="pr-3 text-right font-semibold">Cost</th><th className="pr-3 font-semibold">Checks</th><th className="font-semibold">Position</th>
                </tr>
              </thead>
              <tbody>
                {layoutRows.map((b) => (
                  <tr key={b.id} className={`border-b border-line last:border-0 ${state.selectedId === b.id ? "bg-sage/40" : ""}`}>
                    <td className="py-1.5 pr-3">
                      <button type="button" className="font-medium text-forest underline-offset-2 hover:underline" onClick={() => { dispatch({ type: "select", id: b.id }); map?.easeTo({ center: [b.lon, b.lat], duration: 400 }); }}>
                        {b.kind === "existing" ? `Basket ${observed.findIndex((o) => o.existingBinId === b.existingBinId) + 1}` : exactBasis && b.rank ? `Priority ${b.rank} · New site` : `New site · ${b.id}`}{b.manual ? " · manual" : ""}
                      </button>
                    </td>
                    <td className="pr-3">{b.status === "kept" ? "Kept" : b.status === "relocated" ? `Relocated ${b.movedM !== null ? Math.round(b.movedM) + " m" : ""}` : "New"}</td>
                    <td className="num pr-3 text-right">{formatDemand(b.coveredDemand, 3)}</td>
                    <td className="num pr-3 text-right">{formatDemand(b.uniqueDemandCovered, 3)}</td>
                    <td className="num pr-3 text-right">{formatTHB(b.costTHB)}</td>
                    <td className="pr-3">{b.issues.length ? <span className={b.issues.some((x) => x.severity === "error") ? "text-critical" : "text-warning-ink"}>{b.issues.map((x) => x.code.replace(/_/g, " ")).join(", ")}</span> : <span className="text-muted">—</span>}</td>
                    <td className="num text-muted">{b.lat.toFixed(5)}, {b.lon.toFixed(5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollableTable>
        )}
        {placementEvidence && (
          <details className="mt-3 text-[12px] text-muted">
            <summary className="cursor-pointer font-medium text-ink">Routing versus installation eligibility</summary>
            <ul className="mt-1.5 space-y-1">
              {STREET_CLASSES.map((c) => <li key={c.id} className="flex items-center gap-2"><span className="inline-block h-[3px] w-5 rounded" style={{ background: c.colour, opacity: c.style === "solid" ? 1 : 0.6 }} />{c.label}</li>)}
            </ul>
            <p className="mt-1">Walking routes may use bridges, crossings and steps; bins may not be installed on them. The engine is the authority on both.</p>
          </details>
        )}
      </section>

      <Dialog open={saveOpen} title="Save scenario" onClose={() => setSaveOpen(false)} actions={<><Button onClick={() => setSaveOpen(false)}>Cancel</Button><Button variant="primary" disabled={!saveName.trim() || !result} onClick={() => {
        if (!result) return;
        const snap = buildSnapshot(saveName.trim(), data, state, result, fixture, validity);
        saveScenario(snap);
        setSaved(snap.name);
        setSaveOpen(false);
      }}>Save</Button></>}>
        <label className="field-label mb-1 block" htmlFor="scenario-name">Name</label>
        <input id="scenario-name" value={saveName} onChange={(e) => setSaveName(e.target.value)} className="h-9 w-full rounded-lg border border-line-strong px-2.5 text-sm outline-none focus:border-forest" />
        <p className="mt-2 text-[12px] text-muted">Saves this evaluated layout, its installation priorities, settings and source dates on this device. The report preserves this result.</p>
        {!validity.valid && <p className="mt-2 text-[12px] text-warning-ink">This layout will be saved as exploratory: {validity.reasons.join(" ")}</p>}
      </Dialog>
    </div>
  );
}
