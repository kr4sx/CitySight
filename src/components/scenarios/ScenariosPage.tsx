"use client";
import Link from "next/link";
import { useAreaPreference } from "../state/preferences";
import { useMemo } from "react";
import { AlertTriangle, FileText, Trash2 } from "lucide-react";
import { useAppState } from "../state/AppState";
import { BIN_TYPES } from "@/lib/optimization/v2/bin-advice";
import { comparabilityIssues, costPerPP, DISTANCE_LABEL, PLANNING_MODE_LABEL, type SavedScenario } from "../state/scenarios";
import { Button, ScrollableTable, Notice, PageHeader, Segmented } from "../ui";
import { formatDateTime, formatMetres, formatPct, formatPP, formatTHB, UNAVAILABLE } from "../lib/format";
import { CitySketch } from "../brand/Brand";
import { useRouter } from "next/navigation";

function weightsLabel(s: SavedScenario) {
  const w = s.demand.weights;
  if (!w) return "Fixed V1 weights";
  return `C ${(w.complaint * 100).toFixed(0)} · F ${(w.food * 100).toFixed(0)} · M ${(w.market * 100).toFixed(0)} · R ${(w.retail * 100).toFixed(0)} · T ${(w.transit * 100).toFixed(0)}`;
}
function Badge({ children, tone }: { children: React.ReactNode; tone: "warn" | "info" }) {
  const cls = tone === "warn" ? "bg-critical-soft text-critical" : "bg-sage text-forest";
  return <span className={`rounded px-1.5 py-px text-[10px] font-bold tracking-wide uppercase ${cls}`}>{children}</span>;
}

export function ScenariosPage() {
  const { scenarios: areaScenarios, allScenarios, comparisonIds, setComparisonIds, deleteScenario, selectScenario, storageAvailable } = useAppState();
  const scenarios = useMemo(() => comparisonIds.length ? comparisonIds.flatMap(id => allScenarios.filter(s => s.id === id)) : areaScenarios, [allScenarios, comparisonIds, areaScenarios]);
  const router = useRouter();
  const [refId, setRefId] = useAreaPreference<string>("comparison-reference", "");
  const [sort, setSort] = useAreaPreference<"saved" | "gain" | "efficiency">("comparison-sort", "saved");
  const ref = scenarios.find((s) => s.id === refId) ?? scenarios[0] ?? null;
  const rows = useMemo(() => {
    const list = [...scenarios];
    if (sort === "gain") list.sort((a, b) => (b.report.metrics.coverageImprovementPP ?? -Infinity) - (a.report.metrics.coverageImprovementPP ?? -Infinity));
    if (sort === "efficiency") list.sort((a, b) => (costPerPP(a.report.metrics) ?? Infinity) - (costPerPP(b.report.metrics) ?? Infinity));
    return list;
  }, [scenarios, sort]);
  const anyIssues = ref ? scenarios.some((s) => comparabilityIssues(ref, s).length > 0) : false;

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader eyebrow="Scenarios" title="Compare saved plans" actions={<Link href="/optimise" className="inline-flex h-10 items-center rounded-lg bg-forest px-4 text-sm font-medium text-ivory hover:bg-forest-soft">New scenario</Link>}>
        Saved results keep the assumptions and source dates they were computed with; nothing here is recalculated. Gains are modelled coverage, not measured waste outcomes.
      </PageHeader>
      {!storageAvailable && <Notice tone="warning" className="mt-4">Browser storage is unavailable, so saved scenarios will be lost on reload.</Notice>}
      {scenarios.length === 0 ? (
        <div className="card mt-6 flex flex-col items-center px-6 py-14 text-center">
          <CitySketch className="w-64 text-sage-deep" />
          <h2 className="mt-4 text-[22px]">No saved scenarios yet</h2>
          <p className="mt-1 max-w-md text-[14px] text-muted">Generate or edit a layout in the planner, then save it to compare budgets, planning modes and distance methods side by side.</p>
          <Link href="/optimise" className="mt-5 inline-flex h-10 items-center rounded-lg bg-forest px-4 text-sm font-medium text-ivory hover:bg-forest-soft">Open the planner</Link>
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <div className="w-[360px] max-w-full">
              <Segmented label="Sort scenarios" size="sm" value={sort} onChange={setSort} options={[{ value: "saved", label: "Saved order" }, { value: "gain", label: "Largest gain" }, { value: "efficiency", label: "Lowest ฿ per pp" }]} />
            </div>
            {ref && <p className="text-[12px] text-muted">Comparability reference: <strong className="text-ink">{ref.name}</strong></p>}
          </div>
          {comparisonIds.length > 0 && <Button size="sm" className="mt-3" onClick={() => setComparisonIds([])}>Show all plans for this area</Button>}
          {anyIssues && <Notice tone="warning" className="mt-3" title="Some scenarios are not directly comparable">Rows marked with a warning differ from the reference in data, radius, distance method, demand model or manual edits. Compare their figures with care.</Notice>}
          <section className="cs-comparisons" aria-label="Saved coverage comparisons">
            {rows.map(s => {
              const m = s.report.metrics;
              return <article className="card" key={s.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2>{s.name}</h2>
                  {s.dataset.fixture && <Badge tone="info">Fixture</Badge>}
                </div>
                <p>{PLANNING_MODE_LABEL[s.planningMode]} · {DISTANCE_LABEL[s.distanceMode]} · {s.coverageRadiusM} m</p>
                {s.dataset.snapshotId && <p className="text-xs text-muted">Saved snapshot <code title={s.dataset.snapshotId}>{s.dataset.snapshotId.slice(0, 12)}</code></p>}
                {ref && comparabilityIssues(ref, s).length > 0 && <p className="text-warning-ink">Assumptions differ from the reference.</p>}
                {s.warnings.some(w => w.startsWith("Not a valid recommendation")) && <Badge tone="warn">Exploratory</Badge>}
                {m.feasible === false && <Badge tone="warn">Infeasible</Badge>}
                {[{label:"Baseline",value:m.baselineCoveragePct},{label:"Proposed",value:m.proposedCoveragePct}].map(row =>
                  <div className="cs-comparison-bar" key={row.label}><span>{row.label}</span><i>{row.value != null && <b style={{ width: `${row.value}%` }} />}</i><strong>{formatPct(row.value)}</strong></div>)}
                {s.report.rows[0]?.installation && <p>First priority · {BIN_TYPES[s.report.rows[0].installation.advice.type]}</p>}
                <div className="cs-scenario-cost"><strong>{formatTHB(m.totalCostTHB, true)}</strong> of {formatTHB(m.budgetTHB, true)} · {m.newInstallations} new · {m.relocations} moved</div>
              </article>;
            })}
          </section>
          <ScrollableTable label="Scenario comparison table" className="card relative mt-3">
            <table className="w-full min-w-[1100px] text-left text-[13px]">
              <thead className="border-b border-line bg-ivory text-[11px] tracking-wide text-muted uppercase">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Ref</th>
                  <th className="py-2.5 pr-4 font-semibold">Scenario</th>
                  <th className="pr-4 font-semibold">Assumptions</th>
                  <th className="pr-4 font-semibold">Demand</th>
                  <th className="pr-4 text-right font-semibold">Bins</th>
                  <th className="pr-4 text-right font-semibold">Cost</th>
                  <th className="pr-4 text-right font-semibold">Coverage</th>
                  <th className="pr-4 text-right font-semibold">Gain</th>
                  <th className="pr-4 text-right font-semibold">฿ per pp</th>
                  <th className="pr-4 font-semibold"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const m = s.report.metrics;
                  const issues = ref ? comparabilityIssues(ref, s) : [];
                  const cpp = costPerPP(m);
                  const exploratory = s.warnings.some((w) => w.startsWith("Not a valid recommendation"));
                  return (
                    <tr key={s.id} className="border-b border-line align-top last:border-0">
                      <td className="px-4 py-3"><input type="radio" name="ref" aria-label={`Use ${s.name} as comparison reference`} className="h-4 w-4 accent-forest" checked={ref?.id === s.id} onChange={() => setRefId(s.id)} /></td>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-ink">{s.name}</p>
                        <p className="mt-0.5 text-[11.5px] text-muted">{formatDateTime(s.savedAt)}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {s.dataset.fixture && <Badge tone="info">Fixture</Badge>}
                          {s.manuallyModified && <Badge tone="info">Edited</Badge>}
                          {exploratory && <Badge tone="warn">Exploratory</Badge>}
                          {m.feasible === false && <Badge tone="warn">Infeasible</Badge>}
                        </div>
                        {issues.length > 0 && (
                          <ul className="mt-1.5 space-y-0.5 text-[11.5px] text-warning-ink">
                            {issues.map((i) => <li key={i} className="flex gap-1"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{i}</li>)}
                          </ul>
                        )}
                      </td>
                      <td className="pr-4 py-3 text-[12.5px]">
                        <p>{PLANNING_MODE_LABEL[s.planningMode]}</p>
                        <p className="text-muted">{DISTANCE_LABEL[s.distanceMode]} · {s.coverageRadiusM} m</p>
                        <p className="num text-muted">Budget {formatTHB(m.budgetTHB)}</p>
                      </td>
                      <td className="pr-4 py-3 text-[12.5px]">
                        <p>{s.demand.method === "gaussian" ? `Gaussian σ ${s.demand.bandwidthM} m` : "50 m grid"}</p>
                        <p className="num text-muted">{weightsLabel(s)}</p>
                        {s.demand.adjustments > 0 && <p className="text-scenario">{s.demand.adjustments} hypothetical adjustment{s.demand.adjustments > 1 ? "s" : ""}</p>}
                      </td>
                      <td className="num pr-4 py-3 text-right">
                        <p>{m.totalBins}</p>
                        <p className="text-[11.5px] text-muted">{m.newInstallations} new{m.relocations ? ` · ${m.relocations} moved` : ""}</p>
                      </td>
                      <td className="num pr-4 py-3 text-right">{formatTHB(m.totalCostTHB)}</td>
                      <td className="num pr-4 py-3 text-right">
                        <p className="font-medium">{formatPct(m.proposedCoveragePct)}</p>
                        <p className="text-[11.5px] text-muted">from {formatPct(m.baselineCoveragePct)}</p>
                        {m.reachableDemandPct !== null && s.distanceMode === "walking" && <p className="text-[11.5px] text-muted">{formatPct(m.reachableDemandPct)} reachable</p>}
                        <p className="text-[11.5px] text-muted">mean {formatMetres(m.proposedMeanDistanceM)}</p>
                      </td>
                      <td className={`num pr-4 py-3 text-right font-medium ${m.coverageImprovementPP && m.coverageImprovementPP > 0 ? "text-success" : ""}`}>{formatPP(m.coverageImprovementPP)}</td>
                      <td className="num pr-4 py-3 text-right">{cpp === null ? <span className="text-muted" title="Defined only for a positive, known gain">{UNAVAILABLE}</span> : formatTHB(cpp)}</td>
                      <td className="pr-4 py-3">
                        <div className="flex gap-1">
                          <Button size="sm" onClick={() => { selectScenario(s.id); router.push("/reports"); }} aria-label={`Open report for ${s.name}`}><FileText size={14} /> Report</Button>
                          <Button size="sm" variant="danger" onClick={() => deleteScenario(s.id)} aria-label={`Delete ${s.name}`}><Trash2 size={14} /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollableTable>
          <p className="mt-3 text-[11.5px] text-muted">฿ per percentage point = total cost ÷ coverage gain, shown only for a positive gain. Percentages are shares of modelled demand; percentage points (pp) are differences between them.</p>
        </>
      )}
    </div>
  );
}
