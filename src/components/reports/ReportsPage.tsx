"use client";
import Link from "next/link";
import { useMemo } from "react";
import { Download, Printer } from "lucide-react";
import { useAppState } from "../state/AppState";
import { DISTANCE_LABEL, PLANNING_MODE_LABEL, stampDataset, type SavedScenario, type SavedV1 } from "../state/scenarios";
import { Button, ScrollableTable, Notice, PageHeader } from "../ui";
import { BRAND } from "../lib/config";
import { SourceEvidenceCards } from "../sources/SourceEvidenceCards";
import { ADVICE_NOTE, BIN_TYPES } from "@/lib/optimization/v2/bin-advice";
import { downloadText, legacyCsv, sourcesCsv, v2Csv } from "../lib/csv";
import { formatDateTime, formatDemand, formatInt, formatMetres, formatPct, formatPP, formatTHB, UNAVAILABLE } from "../lib/format";
import { V1_MODEL_VERSION } from "../lib/v1";
import { targetConclusion } from "../planner/coverage-diagnostics";
import { CitySketch, Wordmark } from "../brand/Brand";

const LIMITATIONS = [
  "Coverage is modelled: the share of a relative demand index within the stated distance of a bin. It is not measured waste, footfall or environmental impact.",
  "Mapped OpenStreetMap baskets are an incomplete inventory, not a municipal register; baseline coverage may be understated.",
  "Complaints are a bounded sample of public reports, classified from text. Absence of reports is not evidence of absence of waste.",
  "Food, retail, market and transit locations are demand proxies. A layer missing from a source means no input, not zero activity.",
  "Costs are procurement assumptions supplied by the planner, not quotations.",
  "The planner uses a bounded search. Each reported proof applies only to its stated objective, screened sites, distance method and demand snapshot.",
];
const FIELD_CHECKS = [
  "Confirm the exact point is public footway with adequate clear width and no obstruction of accessible routes.",
  "Check land ownership, utilities, drainage and existing street furniture.",
  "Confirm collection vehicle access and a servicing schedule.",
  "Survey existing baskets nearby (the mapped inventory is incomplete).",
  "For walking-distance layouts, confirm the pedestrian route on site, including crossings and level changes.",
];

function classicAsScenario(run: NonNullable<ReturnType<typeof useAppState>["data"]>, c: { settings: SavedV1["settings"]; result: import("@/lib/contracts").OptimizationResult; ranAt: string }, fixture: boolean): SavedV1 {
  const m = c.result.metrics;
  return {
    kind: "v1", id: "latest-classic", name: "Latest classic run (unsaved)", savedAt: c.ranAt, dataset: stampDataset(run, fixture), planningMode: "classic", distanceMode: "straight_line", coverageRadiusM: c.settings.coverageRadiusM, manuallyModified: false, modelVersion: c.result.modelVersion || V1_MODEL_VERSION, warnings: c.result.warnings,
    demand: { method: "grid", bandwidthM: null, weights: { complaint: 0.4, food: 0.25, market: 0.15, retail: 0.1, transit: 0.1 }, adjustments: 0, observedTotal: null, scenarioTotal: null },
    settings: c.settings,
    report: { rows: c.result.recommendations.map((x) => ({ rank: x.rank, id: x.id, lon: x.lon, lat: x.lat, action: "install" as const, costTHB: x.costTHB, marginalDemandCovered: x.marginalDemandCovered, coveredDemand: null, exclusiveDemand: null, siteStatus: x.siteStatus, reasons: x.reasons, originalLon: null, originalLat: null })),
      metrics: { existingMappedBins: m.existingMappedBins, newInstallations: m.recommendedNewBins, relocations: 0, totalBins: m.existingMappedBins + m.recommendedNewBins, totalCostTHB: m.totalCostTHB, budgetTHB: c.settings.budgetTHB, baselineCoveragePct: m.baselineCoveragePct, proposedCoveragePct: m.proposedCoveragePct, coverageImprovementPP: m.coverageImprovementPP, baselineMeanDistanceM: m.baselineMeanDistanceM, proposedMeanDistanceM: m.proposedMeanDistanceM, reachableDemandPct: null, baselineUncoveredHighDemandCells: m.baselineUncoveredHighDemandCells, proposedUncoveredHighDemandCells: m.proposedUncoveredHighDemandCells, feasible: null } },
  };
}

function Table({ rows }: { rows: [string, React.ReactNode, React.ReactNode?][] }) {
  return (
    <table className="w-full text-[13px]">
      <tbody>
        {rows.map(([k, a, b]) => (
          <tr key={k} className="border-b border-line last:border-0">
            <th scope="row" className="py-1.5 pr-4 text-left font-normal text-muted">{k}</th>
            <td className="num py-1.5 pr-4 text-right">{a}</td>
            {b !== undefined && <td className="num py-1.5 text-right font-medium">{b}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ReportsPage() {
  const { scenarios, selectedScenarioId, selectScenario, classic, data, version, fixture } = useAppState();
  const latest = classic.status === "ready" && data && classic.value.datasetVersion === version ? classicAsScenario(data, classic.value, fixture) : null;
  const options: SavedScenario[] = useMemo(() => [...scenarios, ...(latest ? [latest] : [])].filter(o => o.dataset.mode === "real"), [scenarios, latest]);
  const s = options.find((o) => o.id === selectedScenarioId) ?? options[0] ?? null;

  if (!s)
    return (
      <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader eyebrow="Reports" title="Planning reports" />
        <div className="card mt-6 flex flex-col items-center px-6 py-14 text-center">
          <CitySketch className="w-64 text-sage-deep" />
          <h2 className="mt-4 text-[22px]">Nothing to report yet</h2>
          <p className="mt-1 max-w-md text-[14px] text-muted">Save a scenario in the planner, or run the classic planner, to produce a printable report and CSV.</p>
          <Link href="/optimise" className="mt-5 inline-flex h-10 items-center rounded-lg bg-forest px-4 text-sm font-medium text-ivory hover:bg-forest-soft">Open the planner</Link>
        </div>
      </div>
    );

  const m = s.report.metrics;
  const walking = s.distanceMode === "walking";
  const v2 = s.kind === "v2" ? s : null;
  const target = v2?.settings.objective === "target" ? v2.settings.targetCoveragePct ?? 80 : null;
  const search = !s.manuallyModified ? v2?.targetSearch : undefined;
  const requestedLowerBound = search?.status === "infeasible_on_candidates" ? null : search?.lowerBoundNewBins ?? null;
  const fallbackMinimum = search?.fallbackMinimumCertified ? search.installed : null;
  const exploratory = s.warnings.filter((w) => w.startsWith("Not a valid recommendation"));
  const base = `${BRAND.toLowerCase()}-${s.planningMode}-${s.savedAt.slice(0, 10)}${s.dataset.fixture ? "-FIXTURE" : ""}`;
  const csvRows = s.report.rows;
  const exportLegacy = () => downloadText(`${base}-legacy.csv`, legacyCsv(csvRows.map((r) => ({ rank: s.kind === "v2" ? r.installation?.rank ?? null : r.rank, id: r.id, lat: r.lat, lon: r.lon, costTHB: r.costTHB, marginalDemandCovered: r.marginalDemandCovered, siteStatus: r.siteStatus, reasons: r.reasons })), s.coverageRadiusM, s.dataset.sources));
  const exportV2 = () => downloadText(`${base}-${s.distanceMode}.csv`, v2Csv(csvRows.map((r) => ({ rank: s.kind === "v2" ? r.installation?.rank ?? null : r.rank, id: r.id, lat: r.lat, lon: r.lon, action: r.action, installation:r.installation, costTHB: r.costTHB, coveredDemand: r.coveredDemand ?? r.marginalDemandCovered, exclusiveDemand: r.exclusiveDemand, siteStatus: r.siteStatus, reasons: r.reasons })), s.distanceMode, s.coverageRadiusM, s.dataset.fixture ? "fixture" : "real", s.dataset.sources, target === null ? undefined : { requestedPct: target, achievedPct: m.proposedCoveragePct, lowerBoundNewBins: requestedLowerBound, upperBoundPct: search?.upperBoundPct ?? null, certificate: search?.certificate ?? null, minimumNewBinsForAttainedCoverage: fallbackMinimum, status: search?.status ?? (s.manuallyModified ? "edited_layout" : "search_evidence_unavailable"), installationTHB: v2?.costs.installationTHB, relocationTHB: v2?.costs.relocationTHB, totalTHB: m.totalCostTHB }));

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 sm:px-8 sm:py-8">
      <div className="no-print">
        <PageHeader eyebrow="Reports" title="Planning report" actions={
          <>
            <Button onClick={() => window.print()}><Printer size={15} /> Print / PDF</Button>
            {!walking && <Button onClick={exportLegacy} disabled={!csvRows.length} title="Legacy columns, straight-line radius"><Download size={15} /> CSV (legacy)</Button>}
            <Button variant="primary" onClick={exportV2} disabled={!csvRows.length} title="Versioned columns including distance method and data mode"><Download size={15} /> CSV{walking ? " (walking)" : " (v2)"}</Button>
          </>
        }>
          A printable record of one saved result and the assumptions it was computed with.
        </PageHeader>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label htmlFor="report-select" className="field-label">Scenario</label>
          <select id="report-select" value={s.id} onChange={(e) => selectScenario(e.target.value)} className="h-9 max-w-full rounded-lg border border-line-strong bg-surface px-2 text-[13px]">
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {!csvRows.length && <span className="text-[12px] text-muted">No proposed locations, so CSV export is unavailable.</span>}
        </div>
      </div>

      <article className="cs-report card relative mt-6 p-6 sm:p-10 print:border-0 print:p-0">
        {s.dataset.fixture && <div className="mb-5 rounded-md border border-scenario-line px-3 py-2 text-center text-[12px] font-semibold text-scenario">LOCAL FIXTURE API — synthetic development data</div>}
        <header className="cs-report-head border-b border-line pb-5">
          <Wordmark />
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Public bin planning report</p>
            <h2 className="cs-report-title mt-1 text-[28px] leading-tight">{s.name}</h2>
            <p className="mt-1 text-[13px] text-muted">{s.dataset.areaLabel} · saved {formatDateTime(s.savedAt)} · dataset generated {formatDateTime(s.dataset.generatedAt)}</p>
            {s.dataset.snapshotId && <p className="mt-1 break-all text-xs text-muted">Saved snapshot <code data-report-snapshot-id={s.dataset.snapshotId}>{s.dataset.snapshotId}</code></p>}
          </div>
        </header>
        {(s.manuallyModified || exploratory.length > 0) && (
          <div className="mt-5 space-y-2">
            {s.manuallyModified && <Notice tone="info">This layout was edited by hand after the recommendation was generated. Figures describe the edited layout, scored exactly.</Notice>}
            {exploratory.length > 0 && <Notice tone="warning" title="Exploratory result — not a valid recommendation">{exploratory.map((w) => w.replace("Not a valid recommendation: ", "")).join(" ")}</Notice>}
          </div>
        )}

        <section className="print-break mt-7 grid gap-8 md:grid-cols-2">
          <div>
            <h3 className="text-[19px]">Modelled results</h3>
            <Table rows={[
              ["", "Today", "Proposed"],
              [`Coverage (${s.coverageRadiusM} m, ${DISTANCE_LABEL[s.distanceMode].toLowerCase()})`, formatPct(m.baselineCoveragePct), formatPct(m.proposedCoveragePct)],
              ["Change", "", formatPP(m.coverageImprovementPP)],
              ["Demand-weighted mean distance", formatMetres(m.baselineMeanDistanceM), formatMetres(m.proposedMeanDistanceM)],
              ...(walking ? [["Demand reachable on foot", "", formatPct(m.reachableDemandPct)] as [string, string, string]] : []),
              ["Uncovered high-demand cells", formatInt(m.baselineUncoveredHighDemandCells), formatInt(m.proposedUncoveredHighDemandCells)],
              ["Bins", formatInt(m.existingMappedBins), formatInt(m.totalBins)],
            ]} />
          </div>
          <div>
            <h3 className="text-[19px]">Budget and assumptions</h3>
            <Table rows={[
              ["Planning mode", PLANNING_MODE_LABEL[s.planningMode]],
              ["Objective", target === null ? "Maximise coverage within budget" : `Reach ${formatPct(target)} with the fewest installations`],
              ...(target !== null ? [
                ["Achieved coverage", formatPct(m.proposedCoveragePct, 2)],
                ...(search ? [["Target result", targetConclusion(search)]] : []),
                ...(search?.upperBoundPct != null ? [["Coverage upper bound on screened sites", formatPct(search.upperBoundPct, 2)]] : []),
                ...(requestedLowerBound != null ? [["New-installation lower bound for requested target", formatInt(requestedLowerBound)]] : []),
                ...(fallbackMinimum != null ? [["Certified minimum new installations for attained coverage", formatInt(fallbackMinimum)]] : []),
                ["Retained bins", formatInt(m.existingMappedBins - m.relocations)],
                ["Installation expenditure", formatTHB(v2?.costs.installationTHB, true)],
                ["Relocation expenditure", formatTHB(v2?.costs.relocationTHB, true)],
              ] as [string, string][] : []),
              ["Distance method", DISTANCE_LABEL[s.distanceMode]],
              ["Spending limit", m.budgetTHB === null ? "No explicit cap" : formatTHB(m.budgetTHB, true)],
              ["Total cost", formatTHB(m.totalCostTHB, true)],
              ["New installations / relocations", `${m.newInstallations} / ${m.relocations}`],
              ...(v2 ? [["Installation / relocation cost", `${formatTHB(v2.settings.installCostTHB, true)} / ${formatTHB(v2.settings.relocationCostTHB, true)}`] as [string, string]] : s.kind === "v1" ? [["Cost per bin", formatTHB(s.settings.costPerBinTHB, true)] as [string, string]] : []),
              ["Demand surface", s.demand.method === "gaussian" ? `Gaussian KDE, σ ${s.demand.bandwidthM} m` : "50 m grid"],
              ["Weights (normalised)", s.demand.weights ? Object.entries(s.demand.weights).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(", ") : UNAVAILABLE],
              ["Hypothetical adjustments", s.demand.adjustments ? `${s.demand.adjustments} (scenario inputs, not observations)` : "None"],
              ["Feasible", m.feasible === null ? "Not assessed (V1)" : m.feasible ? "Yes" : "No"],
              ["Model", s.modelVersion],
            ]} />
          </div>
        </section>

        <section className="print-break mt-8">
          <h3 className="text-[19px]">Proposed locations</h3>
          {csvRows.length === 0 ? <p className="mt-2 text-[13px] text-muted">No new or moved sites.</p> : (
            <ScrollableTable label="Proposed locations table" className="mt-2">
              <table className="w-full min-w-[720px] text-left text-[12.5px]">
                <thead className="border-b border-line-strong text-[11px] tracking-wide text-muted uppercase">
                  <tr><th className="py-1.5 pr-3">#</th><th className="pr-3">Action</th><th className="pr-3">Latitude, longitude</th><th className="pr-3 text-right">Cost</th><th className="pr-3 text-right">Demand covered</th><th className="pr-3">Status</th><th>Notes</th></tr>
                </thead>
                <tbody>
                  {csvRows.map((r) => (
                    <tr key={r.id} className="border-b border-line align-top last:border-0">
                      <td className="num py-1.5 pr-3">{(s.kind === "v2" ? r.installation?.rank : r.rank) ?? "—"}</td>
                      <td className="pr-3">{r.action === "install" ? "Install" : r.action === "relocate" ? "Relocate" : "Keep"}</td>
                      <td className="num pr-3">{r.lat.toFixed(6)}, {r.lon.toFixed(6)}{r.originalLat !== null && r.originalLon !== null && <span className="block text-muted">from {r.originalLat.toFixed(6)}, {r.originalLon.toFixed(6)}</span>}</td>
                      <td className="num pr-3 text-right">{formatTHB(r.costTHB, true)}</td>
                      <td className="num pr-3 text-right">{formatDemand(s.kind === "v1" ? r.marginalDemandCovered : r.coveredDemand, 4)}</td>
                      <td className="pr-3">Requires field verification</td>
                      <td className="text-muted">{r.installation && <><strong>{BIN_TYPES[r.installation.advice.type]}</strong><br/>{formatPP(r.installation.marginalPP,2)} marginal · {formatPct(r.installation.cumulativePct,2)} cumulative. {r.installation.advice.reason} {r.installation.coordinated && "Coordinated implementation required."} </>}{r.reasons.join(" ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>
          )}
          <p className="mt-2 text-[11.5px] text-muted">{s.kind === "v1" ? "Demand covered = marginal demand-index units added in greedy order (V1)." : "Demand covered = demand-index units within the radius of each site under the saved distance method. Installation priorities are available for scenarios saved with a verified sequence."}</p>
        </section>

        {s.kind === "v2" && csvRows.length > 0 && !csvRows.some(r=>r.installation) && <p className="mt-2 text-xs text-muted">Installation priorities and bin types were unavailable when this scenario was saved.</p>}
        {csvRows.some(r=>r.installation) && <p className="mt-2 text-xs text-muted">{ADVICE_NOTE}</p>}
        <section className="print-break mt-8 grid gap-8 md:grid-cols-2">
          <div>
            <h3 className="text-[19px]">Field verification required</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px]">{FIELD_CHECKS.map((c) => <li key={c}>{c}</li>)}</ul>
          </div>
          <div>
            <h3 className="text-[19px]">Limitations</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px]">{LIMITATIONS.map((c) => <li key={c}>{c}</li>)}</ul>
          </div>
        </section>

        <section className="print-break mt-8">
          <h3 className="text-[19px]">Sources and provenance</h3>
          <SourceEvidenceCards sources={s.dataset.sources} />
          <Button size="sm" className="no-print" onClick={() => downloadText(`${base}-sources.csv`, sourcesCsv(s.dataset.sources))}><Download size={14} /> Source metadata CSV</Button>
          {(s.dataset.warnings.length > 0 || s.warnings.length > 0) && (
            <>
              <p className="mt-4 text-[13px] font-semibold">Warnings recorded with this result</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12.5px] text-muted">{[...new Set([...s.dataset.warnings, ...s.warnings])].map((w) => <li key={w}>{w}</li>)}</ul>
            </>
          )}
          <p className="mt-4 text-[11.5px] leading-relaxed text-muted">Basemap © OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors (ODbL). Complaint data: Traffy Fondue and Bangkok Metropolitan Administration. Derived from the BinSight standalone specification; built with AI-assisted engineering.</p>
        </section>
      </article>
    </div>
  );
}
