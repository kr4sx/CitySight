"use client";
import Link from "next/link";
import { useDashboardTools } from "../assistant/useDashboardTools";
import { dashboardSchemas } from "@/lib/assistant/dashboard-tools";
import { useMemo, useState } from "react";
import { Save } from "lucide-react";
import type { UrbanDataset } from "@/lib/contracts";
import { useTheme, type Theme } from "../shell/ThemeToggle";
import { useAppState } from "../state/AppState";
import { stampDataset, type SavedV1 } from "../state/scenarios";
import { BinMap, useHeatLayer, useMapContext } from "../map/BinMap";
import { CoverageLayer, DataLayers, DEFAULT_VISIBILITY, attributionFor } from "../map/layers";
import { percentileScale, renderHeatImage } from "../map/heatmap";
import { circlePolygon } from "../map/geo";
import { HeatLegend } from "../map/MapControls";
import { Button, Dialog, Metric, Notice, NumberField, PageHeader, Spinner } from "../ui";
import { formatDemand, formatInt, formatMetres, formatPct, formatPP, formatTHB } from "../lib/format";
import { V1_DEFAULTS, V1_MODEL_VERSION, V1_PRESETS, validateV1 } from "../lib/v1";
import { ENGINE_GATES, GATE_COPY, hasPlacementExclusions } from "../lib/releaseGates";
import { useEffect, useRef } from "react";
import type { Marker } from "maplibre-gl";

function Heat({ cells, tone }: { tone: Theme; cells: { id: string; lon: number; lat: number; value: number }[] }) {
  const scale = useMemo(() => percentileScale(cells.map((c) => c.value)), [cells]);
  const image = useMemo(() => renderHeatImage(cells, scale, tone), [cells, scale, tone]);
  useHeatLayer("cs-heat", image, 0.8, true);
  return null;
}
function RankMarkers({ recs }: { recs: { id: string; lon: number; lat: number; rank: number }[] }) {
  const { map, ml } = useMapContext();
  const markers = useRef<Marker[]>([]);
  useEffect(() => {
    if (!map || !ml) return;
    for (const m of markers.current) m.remove();
    markers.current = recs.map((r) => {
      const el = document.createElement("span");
      el.className = "cs-marker";
      el.dataset.kind = "new";
      el.dataset.locked = "true";
      el.textContent = String(r.rank);
      el.setAttribute("aria-label", `Recommendation ${r.rank}`);
      return new ml.Marker({ element: el }).setLngLat([r.lon, r.lat]).addTo(map);
    });
    return () => {
      for (const m of markers.current) m.remove();
      markers.current = [];
    };
  }, [map, ml, recs]);
  return null;
}

export function ClassicOptimise({ data, v2Available }: { data: UrbanDataset; v2Available: boolean }) {
  const tone = useTheme();
  const { v1Settings, setV1Settings, classic, runClassic, version, baseline, saveScenario, fixture } = useAppState();
  const [showCoverage, setShowCoverage] = useState(true);
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const error = validateV1(v1Settings);
  const held = !ENGINE_GATES.placement && hasPlacementExclusions(data.ways);
  const run = classic.status === "ready" && classic.value.datasetVersion === version ? classic.value : classic.status === "loading" ? classic.previous : null;
  const stale = !!run && JSON.stringify(run.settings) !== JSON.stringify(v1Settings);
  const r = run?.result;
  const m = r?.metrics;
  const set = (p: Partial<typeof v1Settings>) => setV1Settings({ ...v1Settings, ...p });
  function saveClassic(label: string) {
        if (!run || stale) throw new Error("Run the classic planner with the current settings before saving.");
        const res = run.result, mm = res.metrics;
        const snap: SavedV1 = {
          kind: "v1", id: `v1:${crypto.randomUUID()}`, name: label, savedAt: new Date().toISOString(), dataset: stampDataset(data, fixture), planningMode: "classic", distanceMode: "straight_line", coverageRadiusM: run.settings.coverageRadiusM, manuallyModified: false, modelVersion: res.modelVersion || V1_MODEL_VERSION, warnings: res.warnings,
          demand: { method: "grid", bandwidthM: null, weights: { complaint: 0.4, food: 0.25, market: 0.15, retail: 0.1, transit: 0.1 }, adjustments: 0, observedTotal: null, scenarioTotal: null },
          settings: run.settings,
          report: { rows: res.recommendations.map((x) => ({ rank: x.rank, id: x.id, lon: x.lon, lat: x.lat, action: "install" as const, costTHB: x.costTHB, marginalDemandCovered: x.marginalDemandCovered, coveredDemand: null, exclusiveDemand: null, siteStatus: x.siteStatus, reasons: x.reasons, originalLon: null, originalLat: null })),
            metrics: { existingMappedBins: mm.existingMappedBins, newInstallations: mm.recommendedNewBins, relocations: 0, totalBins: mm.existingMappedBins + mm.recommendedNewBins, totalCostTHB: mm.totalCostTHB, budgetTHB: run.settings.budgetTHB, baselineCoveragePct: mm.baselineCoveragePct, proposedCoveragePct: mm.proposedCoveragePct, coverageImprovementPP: mm.coverageImprovementPP, baselineMeanDistanceM: mm.baselineMeanDistanceM, proposedMeanDistanceM: mm.proposedMeanDistanceM, reachableDemandPct: null, baselineUncoveredHighDemandCells: mm.baselineUncoveredHighDemandCells, proposedUncoveredHighDemandCells: mm.proposedUncoveredHighDemandCells, feasible: null } },
        };
        saveScenario(snap);
    return {id:snap.id,name:snap.name,metrics:snap.report.metrics};
  }
  useDashboardTools({
    classic_settings(input) {
      const args=dashboardSchemas.classic_settings.parse(input);
      const {showCoverage:nextCoverage,...rest}=args;
      const settings={...v1Settings,...Object.fromEntries(Object.entries(rest).filter(([,v])=>v!==null))};
      const problem=validateV1(settings);
      if (problem) throw new Error(problem);
      setV1Settings(settings);
      if(nextCoverage!==null) setShowCoverage(nextCoverage);
      return {settings,showCoverage:nextCoverage ?? showCoverage};
    },
    async classic_generate(_,signal) {
      if (held || error) throw new Error(error ?? "Existing placement evidence prevents classic generation.");
      const result=await runClassic(signal);
      signal.throwIfAborted();
      if(!result) throw new Error("Classic generation failed or the study area changed; check the classic planner.");
      return {settings:result.settings,metrics:result.result.metrics,recommendations:result.result.recommendations.slice(0,12),warnings:result.result.warnings};
    },
    classic_save(input) { return saveClassic(dashboardSchemas.classic_save.parse(input).name); },
  });
  const coverage = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!r || !showCoverage) return null;
    const bins = [...data.features.filter((f) => f.kind === "bin").map((b) => ({ lon: b.lon, lat: b.lat, state: "before" })), ...r.recommendations.map((x) => ({ lon: x.lon, lat: x.lat, state: "after" }))];
    return { type: "FeatureCollection", features: bins.map((b) => ({ type: "Feature", properties: { state: b.state }, geometry: { type: "Polygon", coordinates: [circlePolygon([b.lon, b.lat], run!.settings.coverageRadiusM)] } })) };
  }, [r, showCoverage, data, run]);
  const heatCells = useMemo(() => (r ?? (baseline.status === "ready" ? baseline.value : null))?.cells.map((c) => ({ id: c.id, lon: c.lon, lat: c.lat, value: c.score })) ?? [], [r, baseline]);

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-8">
      <PageHeader eyebrow="Optimisation · classic V1" title="Classic expansion planner" actions={v2Available ? <Link href="/optimise" className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-3.5 text-sm font-medium hover:bg-ivory-deep">Open the V2 planner</Link> : undefined}>
        Straight-line coverage on the 50 m grid with fixed weights. Recommendations are ranked by marginal demand covered (greedy heuristic).
        {!v2Available && " The V2 planner is unavailable, so the classic model is shown."}
      </PageHeader>
      {held && <Notice tone="warning" className="mt-4" title="Installation recommendations held">{GATE_COPY.placement}</Notice>}
      <div className="mt-6 grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="card h-fit space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Budget" prefix="฿" value={v1Settings.budgetTHB} min={0} onChange={(budgetTHB) => set({ budgetTHB })} />
            <NumberField label="Cost per bin" prefix="฿" value={v1Settings.costPerBinTHB} min={1} onChange={(costPerBinTHB) => set({ costPerBinTHB })} />
            <NumberField label="Coverage radius" suffix="m" value={v1Settings.coverageRadiusM} min={25} max={1000} onChange={(coverageRadiusM) => set({ coverageRadiusM })} />
            <NumberField label="Max new bins" value={v1Settings.maxNewBins} min={0} max={500} onChange={(v) => set({ maxNewBins: Math.round(v) })} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {V1_PRESETS.map((p) => <Button key={p.label} size="sm" onClick={() => setV1Settings({ ...v1Settings, ...p.settings })}>{p.label}</Button>)}
            <Button size="sm" variant="ghost" onClick={() => setV1Settings(V1_DEFAULTS)}>Defaults</Button>
          </div>
          {error && <p className="text-[12px] text-critical" role="alert">{error}</p>}
          <Button variant="primary" className="w-full" disabled={!!error || held || classic.status === "loading"} onClick={() => void runClassic()}>
            {classic.status === "loading" ? <Spinner label="Optimising…" /> : "Run optimisation"}
          </Button>
          {stale && <Notice tone="warning">Settings changed since this result was computed. Run again to update it.</Notice>}
          {classic.status === "error" && <Notice tone="critical" title="Optimisation failed" action={<Button size="sm" onClick={() => void runClassic()}>Retry</Button>}>{classic.error}</Notice>}
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="h-4 w-4 accent-[#123A32]" checked={showCoverage} onChange={(e) => setShowCoverage(e.target.checked)} /> Show coverage circles</label>
          {r && (
            <Button className="w-full" disabled={stale} onClick={() => { setName(`Classic · ${formatTHB(run!.settings.budgetTHB)} · ${run!.settings.coverageRadiusM} m`); setSaveOpen(true); }}>
              <Save size={15} /> Save scenario
            </Button>
          )}
        </div>
        <div className="space-y-5">
          {m && (
            <div className={`card grid grid-cols-2 gap-5 p-5 md:grid-cols-4 ${stale ? "opacity-60" : ""}`}>
              <Metric label="Coverage" provenance="modelled" value={formatPct(m.proposedCoveragePct)} detail={`From ${formatPct(m.baselineCoveragePct)} · ${formatPP(m.coverageImprovementPP)}`} tone="positive" />
              <Metric label="Mean distance" provenance="modelled" value={formatMetres(m.proposedMeanDistanceM)} detail={`From ${formatMetres(m.baselineMeanDistanceM)}`} />
              <Metric label="High-demand gaps" provenance="modelled" value={formatInt(m.proposedUncoveredHighDemandCells)} detail={`From ${formatInt(m.baselineUncoveredHighDemandCells)}`} />
              <Metric label="Cost" value={formatTHB(m.totalCostTHB)} detail={`${formatInt(m.recommendedNewBins)} new · model ${r!.modelVersion || V1_MODEL_VERSION}`} />
            </div>
          )}
          <div className="card relative h-[480px] overflow-hidden lg:h-[560px]">
            <BinMap bbox={data.bbox} appearance={tone} attribution={attributionFor(data)} label="Classic recommendations map" className="absolute inset-0">
              <Heat tone={tone} cells={heatCells} />
              <CoverageLayer data={coverage} visible={showCoverage} appearance={tone} />
              <DataLayers dataset={data} visibility={DEFAULT_VISIBILITY} selectedId={null} appearance={tone} />
              {r && <RankMarkers recs={r.recommendations} />}
            </BinMap>
            <div className="float-panel absolute top-3 left-3 z-10 hidden w-[220px] p-3 md:block">
              <HeatLegend scale={percentileScale(heatCells.map((c) => c.value))} tone={tone} method="grid" scaleNote="V1 50 m grid, fixed weights." />
            </div>
          </div>
          {r && (
            <div className="card p-5">
              <h2 className="text-[20px]">Ranked recommendations</h2>
              {r.recommendations.length === 0 ? <p className="mt-2 text-[13px] text-muted">No affordable site adds coverage under these settings.</p> : (
                <ol className="mt-3 divide-y divide-line">
                  {r.recommendations.map((x) => (
                    <li key={x.id} className="grid gap-1 py-2.5 text-[13px] sm:grid-cols-[40px_1fr_auto]">
                      <span className="num font-semibold text-demand">#{x.rank}</span>
                      <div><p className="num text-ink">{x.lat.toFixed(6)}, {x.lon.toFixed(6)}</p><p className="text-[12px] text-muted">{x.reasons.join(" · ")}</p></div>
                      <span className="num text-right">{formatTHB(x.costTHB)} · +{formatDemand(x.marginalDemandCovered, 3)}</span>
                    </li>
                  ))}
                </ol>
              )}
              <div className="mt-4 rounded-lg bg-ivory p-3 text-[12px] leading-relaxed">
                <p className="font-semibold">Field verification checklist (every site)</p>
                <ul className="mt-1 list-disc pl-5 text-muted">
                  <li>Footpath width, clearance and accessibility at the exact point.</li>
                  <li>Land ownership, utilities and existing street furniture.</li>
                  <li>Collection route access and servicing frequency.</li>
                  <li>Confirm the existing basket inventory nearby (OSM is incomplete).</li>
                </ul>
              </div>
              {r.warnings.length > 0 && <ul className="mt-3 list-disc pl-5 text-[12px] text-muted">{r.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
            </div>
          )}
        </div>
      </div>
      <Dialog open={saveOpen} title="Save classic scenario" onClose={() => setSaveOpen(false)} actions={<><Button onClick={() => setSaveOpen(false)}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={() => {
        saveClassic(name.trim());
        setSaveOpen(false);
      }}>Save</Button></>}>
        <label className="field-label mb-1 block" htmlFor="v1-name">Name</label>
        <input id="v1-name" value={name} onChange={(e) => setName(e.target.value)} className="h-9 w-full rounded-lg border border-line-strong px-2.5 text-sm outline-none focus:border-forest" />
      </Dialog>
    </div>
  );
}
