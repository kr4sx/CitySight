"use client";
import { useEffect, useMemo, useState } from "react";
import { useDashboardTools } from "../assistant/useDashboardTools";
import { dashboardSchemas } from "@/lib/assistant/dashboard-tools";
import { MapCamera } from "../assistant/MapCamera";
import { useTheme } from "../shell/ThemeToggle";
import { useAreaPreference } from "../state/preferences";
import { SourceEvidenceCards } from "../sources/SourceEvidenceCards";
import { describeSources } from "../sources/provenance";
import { SlidersHorizontal } from "lucide-react";
import type { UrbanDataset } from "@/lib/contracts";
import { useAppState } from "../state/AppState";
import { DatasetGate } from "../shell/DatasetGate";
import { BinMap, useHeatLayer, type Appearance } from "../map/BinMap";
import { CoverageLayer, DataLayers, DEFAULT_VISIBILITY, pointColour, STREET_CLASSES, attributionFor, pointLayerId, type PointKind, type Visibility } from "../map/layers";
import { percentileScale, renderHeatImage, type HeatCell } from "../map/heatmap";
import { DEFAULT_DISPLAY, HeatLegend, MapDisplayControls, type DisplayState } from "../map/MapControls";
import { useDemandSurface } from "../map/useDemandSurface";
import { CellDetail, FeatureDetail, nearestCell, type CellInfo } from "../map/SelectionDetail";
import { circlePolygon } from "../map/geo";
import { formatDateTime, formatInt } from "../lib/format";
import { Button, Notice, ProvenanceTag, Spinner } from "../ui";

function Heat({ cells, scale, opacity, visible, tone }: { cells: HeatCell[]; scale: number | null; opacity: number; visible: boolean; tone: "light" | "dark" }) {
  const image = useMemo(() => renderHeatImage(cells, scale, tone), [cells, scale, tone]);
  useHeatLayer("cs-heat", image, opacity, visible);
  return null;
}

const GROUPS: { group: "observed" | "mapped"; title: string; items: { kind: PointKind; label: string; source: string }[] }[] = [
  { group: "observed", title: "Observed", items: [{ kind: "complaint", label: "Waste complaints", source: "traffy" }] },
  {
    group: "mapped",
    title: "Mapped",
    items: [
      { kind: "bin", label: "Public baskets", source: "osm" },
      { kind: "food", label: "Food outlets", source: "osm" },
      { kind: "retail", label: "Retail", source: "osm" },
      { kind: "market", label: "Markets", source: "osm" },
      { kind: "transit", label: "Transit stops", source: "osm" },
    ],
  },
];

function Toggle({ checked, onChange, label, count, colour, line, disabled, note }: { checked: boolean; onChange: (v: boolean) => void; label: string; count?: number; colour?: string; line?: boolean; disabled?: boolean; note?: string }) {
  return (
    <label className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13px] hover:bg-ivory ${disabled ? "cursor-not-allowed opacity-60" : ""}`}>
      <input type="checkbox" className="h-4 w-4 shrink-0 accent-forest" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {colour && <span aria-hidden="true" className={line ? "h-[3px] w-3.5 shrink-0 rounded-full" : "h-2.5 w-2.5 shrink-0 rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,.15)]"} style={{ background: colour }} />}
      <span className="min-w-0 flex-1 text-ink">
        {label}
        {note && <span className="block text-[11px] text-critical">{note}</span>}
      </span>
      {count !== undefined && <span className="num text-[12px] text-muted">{formatInt(count)}</span>}
    </label>
  );
}

function Analysis({ data }: { data: UrbanDataset }) {
  const { baseline, v1Settings } = useAppState();
  const v1 = baseline.status === "ready" ? baseline.value : null;
  const [vis, setVis] = useAreaPreference<Visibility>("analysis.visibility", { ...DEFAULT_VISIBILITY, food: true, transit: true, streets: true });
  const theme = useTheme();
  const [mapTheme, setMapTheme] = useAreaPreference<Appearance | "theme">("analysis.appearance", "theme");
  const [storedDisplay, setStoredDisplay] = useAreaPreference<DisplayState>("analysis.display", DEFAULT_DISPLAY);
  const display: DisplayState = { ...storedDisplay, appearance: mapTheme === "theme" ? theme : mapTheme };
  const setDisplay = (next: DisplayState) => {
    if (next.appearance !== display.appearance) setMapTheme(next.appearance);
    setStoredDisplay(next);
  };
  const [bandwidth, setBandwidth] = useState(display.bandwidthM);
  const [selected, setSelected] = useState<{ type: "feature" | "cell"; id: string } | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setBandwidth(display.bandwidthM), 250);
    return () => clearTimeout(t);
  }, [display.bandwidthM]);

  const surfaceOptions = useMemo(() => (display.method === "kde" ? { method: "gaussian" as const, bandwidthM: bandwidth } : { method: "grid" as const }), [display.method, bandwidth]);
  const surface = useDemandSurface(data, surfaceOptions, v1);
  const scale = useMemo(() => percentileScale(surface.cells.map((c) => c.value)), [surface.cells]);
  const tone = display.appearance === "light" ? "light" : "dark";
  const appearance: Appearance = display.appearance;

  const available = new Set(data.sources.filter((s) => s.status !== "unavailable").map((s) => s.id));
  const provenance = useMemo(() => describeSources(data), [data]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of data.features) c[f.kind] = (c[f.kind] ?? 0) + 1;
    return c;
  }, [data]);

  const coverage = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!vis.coverage) return null;
    return {
      type: "FeatureCollection",
      features: data.features.filter((f) => f.kind === "bin").map((b) => ({ type: "Feature", properties: { state: "before" }, geometry: { type: "Polygon", coordinates: [circlePolygon([b.lon, b.lat], v1Settings.coverageRadiusM)] } })),
    };
  }, [vis.coverage, data, v1Settings.coverageRadiusM]);

  const feature = selected?.type === "feature" ? data.features.find((f) => f.id === selected.id) ?? null : null;
  const cell: CellInfo | null = useMemo(() => {
    if (selected?.type !== "cell") return null;
    const sc = surface.surface?.cells.find((c) => c.id === selected.id);
    if (sc) return { id: sc.id, demand: sc.demand, observed: sc.observedDemand, adjustment: sc.adjustment, factors: { ...sc.factors } };
    const vc = v1?.cells.find((c) => c.id === selected.id);
    return vc ? { id: vc.id, demand: vc.score, factors: vc.factors, covered: vc.coveredBefore } : null;
  }, [selected, surface.surface, v1]);

  useDashboardTools({
    map_inspect: () => ({area:data.areaLabel,counts,visibility:vis,display,surface:surface.status,selected:feature ?? cell}),
    map_display(input) {
      const {layer,visible,...changes} = dashboardSchemas.map_display.parse(input);
      if ((layer === null) !== (visible === null)) throw new Error("Specify both a layer and its visibility.");
      if (layer && visible !== null) {
        const source = layer === "complaint" ? "traffy" : "osm";
        if (layer !== "coverage" && !available.has(source)) throw new Error("The selected layer's source is unavailable.");
        setVis({...vis,[layer]:visible});
      }
      const next = {...display,...Object.fromEntries(Object.entries(changes).filter(([,value]) => value !== null))};
      setDisplay(next);
      return {display:next,visibility:layer ? {...vis,[layer]:visible} : vis};
    },
    map_find(input) {
      const {kind,skip,limit}=dashboardSchemas.map_find.parse(input);
      if (kind === "hotspot" && surface.status !== "ready") throw new Error("The demand surface is still loading or unavailable.");
      const rows = kind === "hotspot" ? [...surface.cells].sort((a,b) => b.value-a.value || a.id.localeCompare(b.id))
        : data.features.filter(f => f.kind===kind);
      return {area:data.areaLabel,kind,total:rows.length,records:rows.slice(skip,skip+limit)};
    },
    map_select(input) {
      const {kind,id}=dashboardSchemas.map_select.parse(input);
      const record = kind === "feature" ? data.features.find(f => f.id===id) : surface.cells.find(c => c.id===id);
      if (!record) throw new Error("This ID does not appear in the current study area.");
      setSelected({type:kind,id});
      return {area:data.areaLabel,selection:record};
    },
  });
  const detail = feature ? <FeatureDetail feature={feature} dataset={data} onClose={() => setSelected(null)} /> : cell ? <CellDetail cell={cell} method={surface.source === "v1-grid" ? "V1 grid" : display.method === "kde" ? `KDE σ ${bandwidth} m` : "50 m grid"} onClose={() => setSelected(null)} /> : null;
  const methodLabel = surface.source === "v1-grid" ? "grid" : display.method === "kde" ? "gaussian" : "grid";

  const controls = (
    <div className="divide-y divide-line">
      {GROUPS.map((g) => (
        <section key={g.group} className="px-3 py-3">
          <div className="mb-1 flex items-center gap-2 px-2">
            <h2 className="font-sans text-[12px] font-semibold tracking-wide text-ink uppercase" style={{ fontFamily: "var(--font-sans)" }}>
              {g.title}
            </h2>
            <ProvenanceTag kind={g.group} />
          </div>
          {g.items.map((it) => {
            const off = !available.has(it.source);
            return (
              <Toggle
                key={it.kind}
                label={it.label}
                colour={pointColour(it.kind, tone === "dark")}
                count={off ? undefined : counts[it.kind] ?? 0}
                checked={vis[it.kind]}
                onChange={(v) => setVis({ ...vis, [it.kind]: v })}
                disabled={off}
                note={off ? "Source unavailable" : (counts[it.kind] ?? 0) === 0 ? "None mapped (completeness unknown)" : undefined}
              />
            );
          })}
          {g.group === "mapped" && <Toggle label="Street network" colour={tone === "dark" ? STREET_CLASSES[0].darkColour : STREET_CLASSES[0].colour} line count={data.ways.length} checked={vis.streets} onChange={(v) => setVis({ ...vis, streets: v })} />}
        </section>
      ))}
      <section className="px-3 py-3">
        <div className="mb-1 flex items-center gap-2 px-2">
          <h2 className="font-sans text-[12px] font-semibold tracking-wide text-ink uppercase" style={{ fontFamily: "var(--font-sans)" }}>
            Modelled
          </h2>
          <ProvenanceTag kind="modelled" />
        </div>
        <Toggle label="Demand surface" checked={display.heat} onChange={(heat) => setDisplay({ ...display, heat })} />
        <Toggle label={`Coverage today (${v1Settings.coverageRadiusM} m, straight-line)`} checked={vis.coverage} onChange={(v) => setVis({ ...vis, coverage: v })} />
      </section>
      <details className="cs-display-details px-5 py-4" open>
        <summary className="field-label mb-3 cursor-pointer">Map display</summary>
        <MapDisplayControls value={display} onChange={setDisplay} showSurface={surface.source !== "v1-grid"} />
      </details>
    </div>
  );

  const legend = (
    <HeatLegend
      scale={scale}
      tone={tone}
      method={methodLabel}
      scaleNote={surface.source === "v1-grid" ? "Labelled V1 50 m grid fallback: V2 demand surface unavailable." : `${display.method === "kde" ? `σ ${bandwidth} m. ` : ""}Scale: 99.5th percentile of positive cells (re-fitted per surface).`}
    >
      {vis.streets && (
        <ul className="mt-2 space-y-1 border-t border-line pt-2 text-[11px]">
          {STREET_CLASSES.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <svg width="18" height="6" aria-hidden="true"><line x1="1" y1="3" x2="17" y2="3" stroke={tone === "dark" ? c.darkColour : c.colour} strokeWidth="2" strokeDasharray={c.style === "solid" ? undefined : c.style === "dotted" ? "1 3" : "4 3"} strokeLinecap="round" /></svg>
              {c.label}
            </li>
          ))}
        </ul>
      )}
    </HeatLegend>
  );

  return (
    <div className="cs-analysis flex flex-col lg:h-full lg:flex-row">
      <aside className="no-print hidden w-[300px] shrink-0 overflow-y-auto border-r border-line bg-surface lg:block">
        <div className="cs-analysis-head px-5 pt-5 pb-4">
          <p className="eyebrow">Analysis</p>
          <h1 className="mt-1 text-[24px] leading-tight">Demand and infrastructure</h1>
          <p className="mt-1.5 text-[12px] leading-relaxed text-muted">Toggle observed, mapped and modelled layers. Click points or cells to inspect provenance.</p>
        </div>
        <SourceEvidenceCards compact sources={provenance} />
        {controls}
      </aside>
      <div className="relative min-w-0 flex-1">
        <div className="px-4 pt-4 pb-3 lg:hidden">
          <p className="eyebrow">Analysis</p>
          <h1 className="mt-1 text-[26px] leading-tight">Demand and infrastructure</h1>
          <details className="cs-mobile-sources">
            <summary>Source times and inventory</summary>
            <SourceEvidenceCards compact sources={provenance} />
          </details>
          <p className="mt-1 text-xs text-muted">{provenance.map(s => `${s.name} retrieved ${formatDateTime(s.fetchedAt)}`).join(" · ")}</p>
        </div>
        <div className="relative h-[62dvh] min-h-[440px] lg:h-full">
          <BinMap
            bbox={data.bbox}
            appearance={appearance}
            attribution={attributionFor(data)}
            label="Analysis map"
            className="absolute inset-0"
            pickLayers={(["complaint", "bin", "food", "retail", "market", "transit"] as PointKind[]).filter((k) => vis[k]).map(pointLayerId)}
            onPick={(hit, lngLat) => {
              if (hit) return setSelected({ type: "feature", id: hit.id });
              const c = nearestCell(surface.cells.length ? surface.cells : (v1?.cells ?? []).map((x) => ({ id: x.id, lon: x.lon, lat: x.lat, value: x.score })), lngLat);
              setSelected(c ? { type: "cell", id: c.id } : null);
            }}
          >
            <Heat cells={surface.cells} scale={scale} opacity={display.opacity} visible={display.heat} tone={tone} />
            <CoverageLayer data={coverage} visible={vis.coverage} appearance={appearance} />
            <MapCamera data={data} />
            <DataLayers dataset={data} visibility={vis} selectedId={feature?.id ?? null} appearance={appearance} />
          </BinMap>
          {!detail && <div className="float-panel pointer-events-none absolute top-3 left-3 z-10 hidden w-[240px] p-3 md:block">{legend}</div>}
          {detail && <div className="float-panel absolute top-3 left-3 z-10 hidden max-h-[calc(100%-60px)] w-[290px] overflow-y-auto p-3 md:block">{detail}</div>}
          {surface.status === "loading" && (
            <div className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-md bg-surface/95 px-2.5 py-1 shadow-sm">
              <Spinner label="Computing surface…" size={14} />
            </div>
          )}
        </div>
        <div className="space-y-3 border-b border-line bg-surface p-4 md:hidden">
          {detail}
          {legend}
        </div>
        {surface.status === "error" && (
          <div className="absolute right-3 bottom-10 left-3 z-10 md:left-auto md:w-[360px]">
            <Notice tone="critical" title="Demand surface failed" action={<Button size="sm" onClick={surface.retry}>Retry</Button>}>
              {surface.error}
            </Notice>
          </div>
        )}
        <div className="bg-surface lg:hidden">
          <button type="button" aria-expanded={controlsOpen} onClick={() => setControlsOpen(!controlsOpen)} className="flex w-full items-center gap-2 border-b border-line px-4 py-3 text-[14px] font-semibold">
            <SlidersHorizontal size={16} /> Layers and display
            <span className="ml-auto text-[12px] font-normal text-muted">{controlsOpen ? "Hide" : "Show"}</span>
          </button>
          {controlsOpen && controls}
        </div>
      </div>
    </div>
  );
}

export function AnalysisPage() {
  const { snapshotId } = useAppState();
  return <DatasetGate>{(d) => <Analysis key={snapshotId} data={d} />}</DatasetGate>;
}
