"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { UrbanDataset } from "@/lib/contracts";
import { useAppState } from "../state/AppState";
import { DatasetGate } from "../shell/DatasetGate";
import { BinMap, useHeatLayer } from "../map/BinMap";
import { DataLayers, attributionFor, pointLayerId, DEFAULT_VISIBILITY } from "../map/layers";
import { percentileScale, renderHeatImage } from "../map/heatmap";
import { HeatLegend, PointKey } from "../map/MapControls";
import { useDemandSurface } from "../map/useDemandSurface";
import { FeatureDetail } from "../map/SelectionDetail";
import { COMPLAINT_LABEL, formatAge, formatDateTime, formatInt, formatMetres, formatPct, plural } from "../lib/format";
import { Button, Metric, Notice, ProvenanceTag, Spinner } from "../ui";
import { CitySketch } from "../brand/Brand";

const SURFACE = { method: "gaussian" as const, bandwidthM: 75 };

function Heat({ cells, scale }: { cells: { id: string; lon: number; lat: number; value: number }[]; scale: number | null }) {
  const image = useMemo(() => renderHeatImage(cells, scale, "light"), [cells, scale]);
  useHeatLayer("cs-heat", image, 0.85, true);
  return null;
}

function Overview({ data }: { data: UrbanDataset }) {
  const { baseline, retryBaseline, v1Settings } = useAppState();
  const v1 = baseline.status === "ready" ? baseline.value : null;
  const surface = useDemandSurface(data, SURFACE, v1);
  const scale = useMemo(() => percentileScale(surface.cells.map((c) => c.value)), [surface.cells]);
  const [selected, setSelected] = useState<string | null>(null);
  const feature = selected ? data.features.find((f) => f.id === selected) ?? null : null;

  const counts = useMemo(() => {
    const by = (k: string) => data.features.filter((f) => f.kind === k).length;
    const subtypes = new Map<string, number>();
    for (const f of data.features) if (f.kind === "complaint") subtypes.set(f.complaintSubtype ?? "unknown", (subtypes.get(f.complaintSubtype ?? "unknown") ?? 0) + 1);
    return { bins: by("bin"), complaints: by("complaint"), food: by("food"), retail: by("retail"), market: by("market"), transit: by("transit"), subtypes: [...subtypes].sort((a, b) => b[1] - a[1]) };
  }, [data]);
  const unresolved = data.features.filter((f) => f.kind === "complaint" && f.resolved !== true).length;

  // Concentration of the engine's Gaussian surface (aggregation of returned values only).
  const concentration = useMemo(() => {
    const v = surface.cells.map((c) => c.value).filter((x) => x > 0).sort((a, b) => b - a);
    const total = v.reduce((a, b) => a + b, 0);
    if (!v.length || !total) return null;
    const top = v.slice(0, Math.max(1, Math.round(v.length * 0.1))).reduce((a, b) => a + b, 0);
    return { share: (100 * top) / total, cells: Math.max(1, Math.round(v.length * 0.1)), positive: v.length };
  }, [surface.cells]);

  const m = v1?.metrics;
  const uncoveredShare = m?.baselineCoveragePct !== null && m?.baselineCoveragePct !== undefined ? 100 - m.baselineCoveragePct : null;
  const traffy = data.sources.find((s) => s.id === "traffy");
  const osm = data.sources.find((s) => s.id === "osm");
  const unavailable = data.sources.filter((s) => s.status === "unavailable");

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-8 sm:py-8">
      <header className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
        <div className="min-w-0">
          <p className="eyebrow mb-1.5">{data.areaLabel}</p>
          <h1 className="max-w-3xl text-[30px] leading-[1.1] sm:text-[38px]">
            {uncoveredShare !== null && uncoveredShare > 0 ? (
              <>
                <span className="num">{formatPct(uncoveredShare, 0)}</span> of modelled waste demand lies more than {v1Settings.coverageRadiusM} m from a mapped public bin
              </>
            ) : (
              <>Public-bin demand and coverage for the Siam–Chula pilot</>
            )}
          </h1>
          <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
            Demand is modelled from observed complaints and mapped food, retail, market and transit locations. Coverage counts demand within {v1Settings.coverageRadiusM} m (straight-line) of a mapped basket. Neither is a measured waste quantity.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/analysis" className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface px-3.5 text-sm font-medium hover:bg-ivory-deep">
            Explore layers
          </Link>
          <Link href="/optimise" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-forest px-4 text-sm font-medium text-ivory hover:bg-forest-soft">
            Plan improvements <ArrowRight size={16} />
          </Link>
        </div>
      </header>

      {unavailable.length > 0 && (
        <Notice tone="warning" className="mt-5" title={`${unavailable.map((s) => s.name).join(", ")} unavailable`}>
          No layer from an unavailable source means no input, not zero activity. Modelled demand excludes it.
        </Notice>
      )}

      <section className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="card overflow-hidden">
          <div className="relative h-[440px] sm:h-[560px] xl:h-[620px]">
            <BinMap bbox={data.bbox} appearance="light" attribution={attributionFor(data)} label="Map of modelled demand, observed complaints and mapped bins" className="absolute inset-0" pickLayers={[pointLayerId("complaint"), pointLayerId("bin")]} onPick={(hit) => setSelected(hit?.id ?? null)}>
              <Heat cells={surface.cells} scale={scale} />
              <DataLayers dataset={data} visibility={DEFAULT_VISIBILITY} selectedId={selected} appearance="light" />
            </BinMap>
            <div className="float-panel pointer-events-auto absolute top-3 left-3 z-10 hidden w-[230px] p-3 sm:block">
              <HeatLegend scale={scale} tone="light" method={surface.source === "v1-grid" ? "grid" : "gaussian"} scaleNote={surface.source === "v1-grid" ? "V1 50 m grid fallback (V2 unavailable)." : "Gaussian σ 75 m. Colour scale: 99.5th percentile of positive cells."} />
              <div className="mt-3 border-t border-line pt-2.5">
                <PointKey kinds={[{ kind: "complaint", label: "Observed complaint", count: counts.complaints }, { kind: "bin", label: "Mapped public basket", count: counts.bins }]} />
              </div>
            </div>
            {feature && (
              <div className="float-panel absolute top-3 right-14 z-10 hidden w-[280px] p-3 md:block">
                <FeatureDetail feature={feature} dataset={data} onClose={() => setSelected(null)} />
              </div>
            )}
            {surface.status === "loading" && (
              <div className="pointer-events-none absolute bottom-10 left-3 z-10 rounded-md bg-surface/95 px-2 py-1 shadow-sm">
                <Spinner label="Computing demand surface…" size={14} />
              </div>
            )}
          </div>
          <div className="border-t border-line p-3 sm:hidden">
            <HeatLegend compact scale={scale} tone="light" method={surface.source === "v1-grid" ? "grid" : "gaussian"} scaleNote="Gaussian σ 75 m · 99.5th percentile scale" />
            <div className="mt-3">
              <PointKey kinds={[{ kind: "complaint", label: "Observed complaint", count: counts.complaints }, { kind: "bin", label: "Mapped public basket", count: counts.bins }]} />
            </div>
          </div>
          {feature && (
            <div className="border-t border-line p-3 md:hidden">
              <FeatureDetail feature={feature} dataset={data} onClose={() => setSelected(null)} />
            </div>
          )}
          {surface.status === "error" && (
            <div className="border-t border-line p-3">
              <Notice tone="critical" title="Demand surface unavailable" action={<Button size="sm" onClick={surface.retry}>Retry</Button>}>
                {surface.error}
              </Notice>
            </div>
          )}
        </div>

        <aside className="card divide-y divide-line">
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 p-5">
            <Metric provenance="mapped" label="Mapped bins" value={formatInt(counts.bins)} detail="OSM public baskets — an incomplete inventory" />
            <Metric provenance="observed" label="Complaints" value={formatInt(counts.complaints)} detail={`${formatInt(unresolved)} not marked resolved`} />
            <Metric
              provenance="modelled"
              label="Coverage today"
              value={baseline.status === "ready" ? formatPct(m?.baselineCoveragePct ?? null) : baseline.status === "error" ? "—" : "…"}
              detail={`Demand within ${v1Settings.coverageRadiusM} m of a mapped bin`}
            />
            <Metric
              provenance="modelled"
              label="High-demand gaps"
              value={baseline.status === "ready" ? formatInt(m?.baselineUncoveredHighDemandCells ?? null) : "…"}
              detail="Uncovered 50 m cells at demand ≥ 0.20"
            />
          </div>
          {baseline.status === "error" && (
            <div className="p-4">
              <Notice tone="critical" title="Coverage baseline failed" action={<Button size="sm" onClick={retryBaseline}>Retry</Button>}>
                {baseline.error}
              </Notice>
            </div>
          )}
          <div className="p-5">
            <h2 className="text-[19px]">What the model shows</h2>
            <ul className="mt-3 space-y-3 text-[13px] leading-relaxed text-ink">
              {concentration && (
                <li className="flex items-start gap-2.5">
                  <ProvenanceTag kind="modelled" />
                  <span>
                    The densest {formatInt(concentration.cells)} cells hold <strong className="num font-semibold">{formatPct(concentration.share, 0)}</strong> of modelled demand: it is concentrated, not spread evenly.
                  </span>
                </li>
              )}
              {m?.baselineMeanDistanceM !== null && m?.baselineMeanDistanceM !== undefined && (
                <li className="flex items-start gap-2.5">
                  <ProvenanceTag kind="modelled" />
                  <span>
                    Demand-weighted mean distance to the nearest mapped bin is <strong className="num font-semibold">{formatMetres(m.baselineMeanDistanceM)}</strong> (straight-line).
                  </span>
                </li>
              )}
              {counts.subtypes.length > 0 && (
                <li className="flex items-start gap-2.5">
                  <ProvenanceTag kind="observed" />
                  <span>
                    Complaint mix: {counts.subtypes.slice(0, 3).map(([k, n]) => `${COMPLAINT_LABEL[k] ?? k} ${n}`).join(", ")}
                    {counts.subtypes.length > 3 ? ", other " + counts.subtypes.slice(3).reduce((a, [, n]) => a + n, 0) : ""}.
                  </span>
                </li>
              )}
              <li className="flex items-start gap-2.5">
                <ProvenanceTag kind="mapped" />
                <span>
                  {plural(counts.food, "food outlet")}, {plural(counts.retail, "retail site")}, {plural(counts.market, "market")} and {plural(counts.transit, "transit stop")} act as demand proxies.
                </span>
              </li>
            </ul>
          </div>
          <div className="p-5">
            <h2 className="text-[19px]">Data freshness</h2>
            <dl className="mt-2 space-y-1.5 text-[13px]">
              {[traffy, osm, ...data.sources.filter((s) => s.id !== "traffy" && s.id !== "osm")].filter(Boolean).map((s) => (
                <div key={s!.id} className="flex items-baseline justify-between gap-3">
                  <dt className="min-w-0 truncate text-ink">{s!.name}</dt>
                  <dd className={`num shrink-0 text-right ${s!.status === "unavailable" ? "text-critical" : "text-muted"}`} title={formatDateTime(s!.fetchedAt)}>
                    {s!.status === "unavailable" ? "Unavailable" : s!.status === "demo" ? "Synthetic" : `${formatAge(s!.fetchedAt) ?? "Undated"} · ${formatInt(s!.recordCount)}`}
                  </dd>
                </div>
              ))}
            </dl>
            <Link href="/data-sources" className="mt-3 inline-block text-[13px] font-medium text-forest underline underline-offset-2">
              Source quality and limitations
            </Link>
          </div>
          <div className="relative overflow-hidden bg-forest p-5 text-ivory">
            <CitySketch className="pointer-events-none absolute -right-6 -bottom-3 w-64 text-sage/20" />
            <h2 className="relative text-[19px] text-ivory">Test a budget</h2>
            <p className="relative mt-1.5 max-w-[34ch] text-[13px] leading-relaxed text-sage/85">Expand, relocate or design an ideal network under a fixed budget, then refine sites by hand.</p>
            <Link href="/optimise" className="on-dark relative mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-sage px-3.5 text-[13px] font-semibold text-forest-deep hover:bg-ivory">
              Open the planner <ArrowRight size={15} />
            </Link>
          </div>
        </aside>
      </section>
      <p className="mt-4 text-[11.5px] leading-relaxed text-muted">
        Method note: KPIs use the classic V1 model (50 m grid, straight-line {v1Settings.coverageRadiusM} m radius, fixed weights); the map shows the V2 Gaussian surface (σ 75 m) for the same observations. Values are relative demand-index units, not tonnage.
      </p>
    </div>
  );
}

export function OverviewPage() {
  return <DatasetGate>{(d) => <Overview data={d} />}</DatasetGate>;
}
