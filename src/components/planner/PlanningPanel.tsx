"use client";
import type { Dispatch } from "react";
import { useAssistantEnabled } from "../assistant/Enabled";
import { Loader2, Sparkles } from "lucide-react";
import type { DemandWeights, PlanningSettingsV2 } from "@/lib/contracts-v2";
import { Button, Disclosure, NumberField, Segmented, Slider } from "../ui";
import { formatTHB } from "../lib/format";
import { BANDWIDTH_RANGE, PRESETS, presetFor, type PlannerResult } from "./api-v2";
import type { EditBin, PlannerAction } from "./state";

const FACTORS: { key: keyof DemandWeights; label: string }[] = [
  { key: "complaint", label: "Complaints" },
  { key: "food", label: "Food outlets" },
  { key: "market", label: "Markets" },
  { key: "retail", label: "Retail" },
  { key: "transit", label: "Transit" },
];

export function PlanningPanel({
  settings,
  dispatch,
  observed,
  hasMovedBins,
  result,
  walkingAvailable,
  walkingReason,
  walkingLoading,
  onDistance,
  onGenerate,
  generating,
  generationError,
  generateHeld,
}: {
  settings: PlanningSettingsV2;
  dispatch: Dispatch<PlannerAction>;
  observed: EditBin[];
  hasMovedBins: boolean;
  result: PlannerResult | null;
  walkingAvailable: boolean;
  walkingReason: string | null;
  walkingLoading: boolean;
  onDistance: (mode: PlanningSettingsV2["distanceMode"]) => void;
  onGenerate: () => void;
  generating: boolean;
  generationError: string | null;
  generateHeld: string | null;
}) {
  const assistantEnabled = useAssistantEnabled();
  const set = (patch: Partial<PlanningSettingsV2>) => dispatch({ type: "settings", patch });
  const w = settings.demand.weights;
  const preset = presetFor(w);
  const costs = result?.evaluation.costs;
  const target = settings.objective === "target";
  const norm = result?.surface.normalizedWeights;

  return (
    <div className="cs-planning-panel">
      <div className="cs-planning-fields">
        <section className="cs-plan-mode border-b border-line px-4 py-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="h-4 w-4 accent-forest" checked={settings.mode === "expansion"}
              onChange={e => {
                if (e.target.checked && hasMovedBins && !window.confirm("Return moved bins to their mapped locations? Your new installations will be kept.")) return;
                set({ mode: e.target.checked ? "expansion" : "relocation" });
              }}/>
            Keep existing bins fixed
          </label>
          <p className="mt-1 text-xs text-muted">
            {settings.mode === "expansion" ? "New bins can be added alongside the mapped inventory." : "Mapped bins can move at the relocation cost. Additional bins incur the installation cost."}
          </p>
          <p className="field-label mb-1.5 mt-4">Planning objective</p>
          <Segmented fit="objective" label="Planning objective" value={target ? "target" : "budget"} onChange={objective => set({ objective })}
            options={[{ value: "budget", label: "Maximise coverage" }, { value: "target", label: "Reach a target" }]} />
          <p className="mt-1 text-xs text-muted">{target
            ? "Seek the fewest new installations to reach the specified share of modelled demand. Expenditure is a secondary preference."
            : "Cover as much modelled demand as possible within your budget."}</p>
          {target && <div className="mt-3"><NumberField label="Target coverage" value={settings.targetCoveragePct ?? 80} min={0} max={100} step={0.1} suffix="%"
            onChange={targetCoveragePct => set({ targetCoveragePct })}/></div>}
        </section>
        <Disclosure title="Budget and costs" defaultOpen summary={target ? "Site costs and limits" : formatTHB(settings.budgetTHB)}>
          {target && <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" className="h-4 w-4 accent-forest" checked={settings.targetBudgetTHB != null}
              onChange={e => set({targetBudgetTHB:e.target.checked ? settings.budgetTHB ?? 150000 : null})}/>Set a spending limit
          </label>}
          <div className="grid grid-cols-2 gap-3">
            {(!target || settings.targetBudgetTHB != null) && <NumberField label={target ? "Spending limit" : "Budget"} value={target ? settings.targetBudgetTHB ?? null : settings.budgetTHB}
              min={0} max={1e9} onChange={v => set(target ? { targetBudgetTHB: Math.round(v * 100) / 100 } : {budgetTHB: Math.round(v * 100) / 100})} prefix="฿"/>}
            <NumberField label="Installation cost" value={settings.installCostTHB} min={0.01} max={1e9} onChange={(v) => set({ installCostTHB: Math.round(v * 100) / 100 })} prefix="฿" suffix="/bin" />
            {settings.mode === "relocation" && <NumberField label="Relocation cost" value={settings.relocationCostTHB} min={0} max={1e9} onChange={(v) => set({ relocationCostTHB: Math.round(v * 100) / 100 })} prefix="฿" suffix="/move" />}
            <NumberField label="Max new bins" value={settings.maxNewBins} min={0} max={150} onChange={(v) => set({ maxNewBins: Math.round(v) })} />
          </div>
          {target && settings.targetBudgetTHB == null && ((settings.maxNewBins * settings.installCostTHB) + (settings.mode === "relocation" ? observed.length * settings.relocationCostTHB : 0) > 1e9) && <p className="text-xs text-muted">The engine supports expenditure up to ฿1,000,000,000 per layout.</p>}
          {costs && (!target || settings.targetBudgetTHB != null) && (
            <div>
              <div className="flex justify-between text-[12px]">
                <span className="text-muted">Spent by current layout</span>
                <span className={`num font-medium ${costs.totalTHB > costs.budgetTHB ? "text-critical" : "text-ink"}`}>
                  {formatTHB(costs.totalTHB)} / {formatTHB(costs.budgetTHB)}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ivory-deep" role="meter" aria-label="Budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(costs.utilizationPct ?? 0)}>
                <div className={`h-full rounded-full ${costs.totalTHB > costs.budgetTHB ? "bg-critical" : "bg-forest"}`} style={{ width: `${Math.min(100, costs.utilizationPct ?? 0)}%` }} />
              </div>
              <p className="num mt-1 text-[11px] text-muted">
                {costs.totalTHB <= costs.budgetTHB ? "Remaining budget" : "Over budget"} <strong>{formatTHB(Math.abs(costs.budgetTHB - costs.totalTHB), true)}</strong><br/>
                Installations {formatTHB(costs.installationTHB, true)}
                {settings.mode === "relocation" ? ` · moves ${formatTHB(costs.relocationTHB, true)}` : ""}. Costs are procurement assumptions.
              </p>
            </div>
          )}
        </Disclosure>

        <Disclosure title="Coverage and distance" defaultOpen summary={`${settings.coverageRadiusM} m · ${settings.distanceMode === "network" ? "walking" : "straight-line"}`}>
          <Slider label="Coverage radius" min={25} max={600} step={5} value={settings.coverageRadiusM} onChange={(coverageRadiusM) => set({ coverageRadiusM })} format={(v) => `${v} m`} />
          {(assistantEnabled || settings.minSeparationM !== undefined) && <Slider label="Minimum bin separation" min={20} max={200} step={1} value={settings.minSeparationM ?? 20} onChange={(minSeparationM) => set({ minSeparationM })} format={(v) => `${v} m`} />}
          <div>
            <p className="field-label mb-1">Distance</p>
            <Segmented
              label="Distance method"
              value={settings.distanceMode}
              onChange={onDistance}
              options={[
                { value: "euclidean", label: "Straight-line" },
                { value: "network", label: walkingLoading ? "Loading network…" : "Walking network", disabled: !walkingAvailable || walkingLoading, title: walkingReason ?? undefined },
              ]}
            />
            <p className="mt-1.5 text-[11.5px] leading-snug text-muted">
              {walkingAvailable
                ? settings.distanceMode === "network"
                  ? "Shortest paths along mapped pedestrian ways (ordinary pedestrian profile). Cells farther than 35 m from a routable way are unsupported, not covered."
                  : "Walking routes follow this area’s verified OSM pedestrian extract. Turns require connected OSM nodes."
                : walkingReason}
            </p>
          </div>
        </Disclosure>

        <Disclosure title="Demand model" summary={`${preset ? PRESETS.find((p) => p.id === preset)?.label : "Custom"} · ${settings.demand.method === "kde" ? `KDE ${settings.demand.bandwidthM} m` : "grid"}`}>
          <div>
            <p className="field-label mb-1.5">Weight preset</p>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={preset === p.id}
                  onClick={() => dispatch({ type: "demand", patch: { weights: { ...p.weights } } })}
                  className={`h-7 rounded-md border px-2 text-[12px] font-medium ${preset === p.id ? "border-forest bg-forest text-ivory" : "border-line-strong bg-surface text-ink hover:bg-ivory-deep"}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          {FACTORS.map((f) => (
            <Slider
              key={f.key}
              label={f.label}
              min={0}
              max={1}
              step={0.05}
              value={w[f.key]}
              onChange={(v) => dispatch({ type: "demand", patch: { weights: { ...w, [f.key]: v } } })}
              format={(v) => (norm ? `${v.toFixed(2)} → ${(norm[f.key] * 100).toFixed(0)}%` : v.toFixed(2))}
            />
          ))}
          <p className="text-[11px] leading-snug text-muted">Explicit relative weights; the engine normalises them (shown after →). All-zero weights produce zero demand.</p>
          <div>
            <p className="field-label mb-1">Surface</p>
            <Segmented
              label="Demand surface method"
              size="sm"
              value={settings.demand.method}
              onChange={(method) => dispatch({ type: "demand", patch: { method, bandwidthM: method === "kde" ? settings.demand.bandwidthM ?? 75 : settings.demand.bandwidthM } })}
              options={[
                { value: "kde", label: "Gaussian KDE" },
                { value: "grid", label: "50 m grid" },
              ]}
            />
          </div>
          <Slider label="Bandwidth (σ)" min={BANDWIDTH_RANGE[0]} max={BANDWIDTH_RANGE[1]} step={5} value={settings.demand.bandwidthM ?? 75} disabled={settings.demand.method !== "kde"} onChange={(bandwidthM) => dispatch({ type: "demand", patch: { bandwidthM } })} format={(v) => `${v} m`} />
        </Disclosure>

        {settings.mode === "relocation" && (
          <Disclosure title="Mapped baskets" summary={`${settings.fixedBinIds.length} fixed of ${observed.length}`}>
            {observed.length === 0 ? (
              <p className="text-[12px] text-muted">No mapped baskets in this dataset.</p>
            ) : (
              <ul className="space-y-0.5">
                {observed.map((b, i) => {
                  const fixed = settings.fixedBinIds.includes(b.existingBinId!);
                  return (
                    <li key={b.id}>
                      <label className="flex min-h-8 items-center gap-2 text-[12.5px]">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[#123A32]"
                          checked={fixed}
                          onChange={(e) => set({ fixedBinIds: e.target.checked ? [...settings.fixedBinIds, b.existingBinId!] : settings.fixedBinIds.filter((x) => x !== b.existingBinId) })}
                        />
                        <span className="flex-1">Basket {i + 1}</span>
                        <span className="num truncate text-[11px] text-muted">{b.lat.toFixed(5)}, {b.lon.toFixed(5)}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-[11px] text-muted">Fixed baskets stay in place; all others may be moved by the optimiser or by dragging.</p>
          </Disclosure>
        )}
      </div>
      <div className="border-t border-line bg-surface p-4">
        <Button variant="primary" className="w-full" onClick={onGenerate} disabled={generating || !!generateHeld} title={generateHeld ?? undefined}>
          {generating ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
          {generating ? "Generating recommendation…" : "Generate recommended layout"}
        </Button>
        {generateHeld && <p className="mt-2 text-[12px] leading-snug text-warning-ink">{generateHeld}</p>}
        {generationError && <p className="mt-2 text-[12px] text-critical" role="alert">Generation failed: {generationError}</p>}
        <p className="mt-2 text-[11px] leading-snug text-muted">Changes you make to a generated layout are scored at the positions you choose.</p>
      </div>
    </div>
  );
}
