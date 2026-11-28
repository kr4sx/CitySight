"use client";
import Link from "next/link";
import { useDashboardTools } from "../assistant/useDashboardTools";
import { useMemo, useState } from "react";
import { ArrowUpRight, Layers, MapPin, Store, MessageSquare, Trash2, ScanLine } from "lucide-react";
import type { UrbanDataset } from "@/lib/contracts";
import { useTheme, type Theme } from "../shell/ThemeToggle";
import { useAppState } from "../state/AppState";
import { DatasetGate } from "../shell/DatasetGate";
import { BinMap, useHeatLayer } from "../map/BinMap";
import { DataLayers, attributionFor, pointLayerId, DEFAULT_VISIBILITY } from "../map/layers";
import { percentileScale, renderHeatImage } from "../map/heatmap";
import { HeatLegend, PointKey } from "../map/MapControls";
import { useDemandSurface } from "../map/useDemandSurface";
import { FeatureDetail } from "../map/SelectionDetail";
import { COMPLAINT_LABEL, formatAge, formatDateTime, formatInt, formatMetres, formatPct } from "../lib/format";
import { Button, Notice, ProvenanceTag, Spinner } from "../ui";

const SURFACE = { method: "gaussian" as const, bandwidthM: 75 };

function Heat({ cells, scale, tone }: { tone: Theme; cells: { id: string; lon: number; lat: number; value: number }[]; scale: number | null }) {
  const image = useMemo(() => renderHeatImage(cells, scale, tone), [cells, scale, tone]);
  useHeatLayer("cs-heat", image, 0.85, true);
  return null;
}

function Overview({ data }: { data: UrbanDataset }) {
  const tone = useTheme();
  const { baseline, retryBaseline, v1Settings } = useAppState();
  const v1 = baseline.status === "ready" ? baseline.value : null;
  const surface = useDemandSurface(data, SURFACE, v1);
  const scale = useMemo(() => percentileScale(surface.cells.map((c) => c.value)), [surface.cells]);
  const [selected, setSelected] = useState<string | null>(null);
  const feature = selected ? (data.features.find((f) => f.id === selected) ?? null) : null;

  const counts = useMemo(() => {
    const by = (k: string) => data.features.filter((f) => f.kind === k).length;
    const subtypes = new Map<string, number>();
    for (const f of data.features)
      if (f.kind === "complaint")
        subtypes.set(f.complaintSubtype ?? "unknown", (subtypes.get(f.complaintSubtype ?? "unknown") ?? 0) + 1);
    return {
      bins: by("bin"),
      complaints: by("complaint"),
      food: by("food"),
      retail: by("retail"),
      market: by("market"),
      transit: by("transit"),
      subtypes: [...subtypes].sort((a, b) => b[1] - a[1]),
    };
  }, [data]);
  const unresolved = data.features.filter((f) => f.kind === "complaint" && f.resolved !== true).length;

  // Concentration of the engine's Gaussian surface (aggregation of returned values only).
  const concentration = useMemo(() => {
    const v = surface.cells
      .map((c) => c.value)
      .filter((x) => x > 0)
      .sort((a, b) => b - a);
    const total = v.reduce((a, b) => a + b, 0);
    if (!v.length || !total) return null;
    const top = v.slice(0, Math.max(1, Math.round(v.length * 0.1))).reduce((a, b) => a + b, 0);
    return { share: (100 * top) / total, cells: Math.max(1, Math.round(v.length * 0.1)), positive: v.length };
  }, [surface.cells]);

  const m = v1?.metrics;
  const traffy = data.sources.find((s) => s.id === "traffy");
  const osm = data.sources.find((s) => s.id === "osm");
  const unavailable = data.sources.filter((s) => s.status === "unavailable");

  const osmMissing = !osm || osm.status === "unavailable";
  const complaintMissing = !traffy || traffy.status === "unavailable";
  const coverage = osmMissing ? null : m?.baselineCoveragePct;
  const uncoveredShare = coverage == null ? null : 100 - coverage;
  useDashboardTools({
    area_overview: () => ({area:data.areaLabel,mode:data.mode,bbox:data.bbox,sources:data.sources,
      observed: {complaints:complaintMissing ? null : counts.complaints,unresolved:complaintMissing ? null : unresolved,subtypes:complaintMissing ? null : counts.subtypes},
      mapped:osmMissing ? null : {bins:counts.bins,food:counts.food,retail:counts.retail,transit:counts.transit,market:counts.market},
      modelled: {baselineCoveragePct:coverage ?? null,uncoveredPct:uncoveredShare,serviceRadiusM:v1Settings.coverageRadiusM,
        demandConcentration:surface.status === "ready" ? concentration : null,surfaceStatus:surface.status},
    }),
  });
  const kpis = [
    {
      icon: Trash2,
      label: "Mapped public bins",
      value: osmMissing ? "—" : formatInt(counts.bins),
      note: osmMissing
        ? "Inventory unavailable"
        : "Public baskets in OpenStreetMap",
    },
    {
      icon: MessageSquare,
      label: "Waste complaints",
      value: complaintMissing ? "—" : formatInt(counts.complaints),
      note: complaintMissing ? "Traffy Fondue unavailable" : `${formatInt(unresolved)} without a resolved status`,
    },
    {
      icon: Store,
      label: "Activity locations",
      value: osmMissing ? "—" : formatInt(counts.food + counts.retail + counts.market + counts.transit),
      note: "Food, retail, markets and transit",
    },
    {
      icon: ScanLine,
      label: "Baseline coverage",
      value: coverage == null ? "—" : formatPct(coverage),
      note: `Demand within ${v1Settings.coverageRadiusM} m of a bin`,
    },
  ];
  const mix = [
    { label: "Food outlets", value: counts.food },
    { label: "Retail sites", value: counts.retail },
    { label: "Transit stops", value: counts.transit },
    { label: "Markets", value: counts.market },
  ];
  const maxCount = Math.max(...mix.map((row) => row.value), 1);

  return (
    <>
      <section className="cs-kpis" aria-label="Pilot indicators">
        {kpis.map(({ icon: Icon, label, value, note }) => (
          <div key={label}>
            <p>
              <Icon size={15} aria-hidden="true" />
              {label}
            </p>
            <strong className="num">{value}</strong>
            <small>{note}</small>
          </div>
        ))}
      </section>
      {unavailable.length > 0 && (
        <div className="cs-source-note">
          <span aria-hidden="true">●</span> {unavailable.map((s) => s.name).join(", ")} unavailable. The model uses the available
          inputs.{" "}
          <Link href="/data-sources">
            Source details <ArrowUpRight className="inline" size={12} />
          </Link>
        </div>
      )}
      <section className="cs-dash-grid">
        <article className="card min-w-0 overflow-hidden">
          <header className="cs-panel-heading">
            <div>
              <h2>Demand landscape</h2>
              <p>Relative waste demand across the study area</p>
            </div>
            <Link href="/analysis" className="cs-text-link">
              Explore map <ArrowUpRight size={15} />
            </Link>
          </header>
          <div className="cs-overview-map relative">
            <BinMap
              bbox={data.bbox}
              appearance={tone}
              attribution={attributionFor(data)}
              label="Map of modelled demand, observed complaints and mapped bins"
              className="absolute inset-0"
              pickLayers={[pointLayerId("complaint"), pointLayerId("bin")]}
              onPick={(hit) => setSelected(hit?.id ?? null)}
            >
              <Heat tone={tone} cells={surface.cells} scale={scale} />
              <DataLayers dataset={data} visibility={DEFAULT_VISIBILITY} selectedId={selected} appearance={tone} />
            </BinMap>
            {feature && (
              <div className="float-panel absolute top-3 right-14 z-10 hidden w-[260px] p-3 md:block">
                <FeatureDetail feature={feature} dataset={data} onClose={() => setSelected(null)} />
              </div>
            )}
            {surface.status === "loading" && (
              <div className="float-panel pointer-events-none absolute top-3 left-3 p-2">
                <Spinner label="Computing demand surface…" size={14} />
              </div>
            )}
          </div>
          <div className="cs-map-key">
            <HeatLegend
              compact
              scale={scale}
              tone={tone}
              method={surface.source === "v1-grid" ? "grid" : "gaussian"}
              scaleNote={
                surface.source === "v1-grid"
                  ? "50 m grid fallback · 99.5th percentile scale"
                  : "Gaussian σ 75 m · 99.5th percentile scale"
              }
            />
            <PointKey dark={tone === "dark"}
              kinds={[
                ...(!osmMissing ? [{ kind: "bin" as const, label: "Mapped public bin", count: counts.bins }] : []),
                ...(!complaintMissing
                  ? [{ kind: "complaint" as const, label: "Observed complaint", count: counts.complaints }]
                  : []),
              ]}
            />
          </div>
          {feature && (
            <div className="border-t border-line p-3 md:hidden">
              <FeatureDetail feature={feature} dataset={data} onClose={() => setSelected(null)} />
            </div>
          )}
          {surface.status === "error" && (
            <Notice
              tone="critical"
              title="Demand surface unavailable"
              action={
                <Button size="sm" onClick={surface.retry}>
                  Retry
                </Button>
              }
            >
              {surface.error}
            </Notice>
          )}
        </article>
        <aside className="cs-coverage card">
          <div className="cs-panel-heading">
            <div>
              <h2>Coverage profile</h2>
              <p>Existing public bins</p>
            </div>
            <ProvenanceTag kind="modelled" />
          </div>
          <div
            className="cs-ring"
            style={{
              background: coverage == null ? "var(--color-line)" : `conic-gradient(var(--color-forest) ${coverage}%, var(--color-graph-rest) 0)`,
            }}
          >
            <div>
              <strong className="num">{coverage == null ? "—" : formatPct(coverage)}</strong>
              <span>covered demand</span>
            </div>
          </div>
          <dl className="cs-split">
            <div>
              <dt>Covered</dt>
              <dd>{formatPct(coverage ?? null)}</dd>
            </div>
            <div>
              <dt>Uncovered</dt>
              <dd>{formatPct(uncoveredShare)}</dd>
            </div>
          </dl>
          {baseline.status === "error" && (
            <Notice
              tone="critical"
              title="Coverage baseline failed"
              action={
                <Button size="sm" onClick={retryBaseline}>
                  Retry
                </Button>
              }
            >
              {baseline.error}
            </Notice>
          )}
          <div className="cs-insight">
            {uncoveredShare != null && (
              <p>
                <strong>{formatPct(uncoveredShare)}</strong> of modelled demand lies beyond the {v1Settings.coverageRadiusM} m
                straight-line service radius.
              </p>
            )}
            {m?.baselineMeanDistanceM != null && (
              <p>
                Demand-weighted mean distance <b>{formatMetres(m.baselineMeanDistanceM)}</b>
              </p>
            )}
          </div>
          <Link href="/optimise" className="cs-plan-link">
            Test a placement scenario <ArrowUpRight size={16} />
          </Link>
        </aside>
      </section>
      <section className="cs-dash-details">
        <article className="card">
          <h2>Mapped activity</h2>
          <p>Observation counts by type</p>
          {osmMissing ? (
            <p>OpenStreetMap unavailable.</p>
          ) : (
            mix.map((row) => (
              <div className="cs-bar" key={row.label}>
                <span>{row.label}</span>
                <i>
                  <b style={{ width: `${(row.value / maxCount) * 100}%` }} />
                </i>
                <strong>{formatInt(row.value)}</strong>
              </div>
            ))
          )}
        </article>
        <article className="card">
          <h2>Demand and gaps</h2>
          {!osmMissing && m?.baselineUncoveredHighDemandCells != null && (
            <p>
              <strong>{formatInt(m.baselineUncoveredHighDemandCells)} high-demand cells</strong> fall outside existing bin
              coverage on the 50 m grid (index ≥ 0.20).
            </p>
          )}
          {concentration && (
            <p>
              The densest {formatInt(concentration.cells)} cells account for <strong>{formatPct(concentration.share)}</strong> of
              positive demand.
            </p>
          )}
          {counts.subtypes.length > 0 && (
            <p>Reported complaints · {counts.subtypes.map(([k, n]) => `${COMPLAINT_LABEL[k] ?? k} ${n}`).join(" · ")}</p>
          )}
          {!concentration && !m && <p>Model results are unavailable.</p>}
        </article>
        <article className="card">
          <h2>Source provenance</h2>
          {data.sources.map((s) => (
            <div className="cs-source-row" key={s.id}>
              <strong>{s.name}</strong>
              <small title={formatDateTime(s.fetchedAt)}>
                {s.status === "unavailable"
                  ? "Unavailable"
                  : `${formatAge(s.fetchedAt) ?? "Undated"} · ${formatInt(s.recordCount)} records`}
              </small>
            </div>
          ))}
          <Link href="/data-sources" className="cs-text-link">
            Review data sources <ArrowUpRight size={13} />
          </Link>
        </article>
      </section>
      <p className="cs-method">
        Coverage uses the classic 50 m grid and a {v1Settings.coverageRadiusM} m straight-line radius. Map intensity represents
        relative modelled demand. Proposed sites require field verification.
      </p>
    </>
  );
}

function OverviewLoading() {
  return (
    <section aria-busy="true" aria-label="Loading infrastructure overview">
      <div className="cs-kpis" aria-hidden="true">
        {["Mapped public bins", "Waste complaints", "Activity locations", "Baseline coverage"].map((label) => (
          <div key={label}>
            <p>{label}</p>
            <span className="cs-placeholder" />
          </div>
        ))}
      </div>
      <div className="cs-dash-grid">
        <div className="card">
          <div className="cs-panel-heading">
            <h2>Demand landscape</h2>
          </div>
          <div className="cs-overview-map grid place-items-center">
            <Spinner label="Loading dataset…" />
          </div>
        </div>
        <div className="card">
          <div className="cs-panel-heading">
            <h2>Coverage profile</h2>
          </div>
          <div className="cs-ring bg-ivory-deep" aria-hidden="true">
            <div />
          </div>
        </div>
      </div>
    </section>
  );
}

export function OverviewPage() {
  const { data } = useAppState();
  return (
    <div className="cs-overview">
      <header className="cs-hero">
        <div className="cs-hero-copy">
          <p className="cs-module">
            <Layers size={14} /> Public bin planning
          </p>
          <h1>Infrastructure overview</h1>
          <p>Explore the demand for public bins and see where new sites could improve coverage.</p>
          <span className="cs-study">
            <MapPin size={14} />
            {data?.areaLabel ?? "Selected study area, Bangkok"}
          </span>
        </div>
      </header>
      <DatasetGate loading={<OverviewLoading />}>{(d) => <Overview data={d} />}</DatasetGate>
    </div>
  );
}
