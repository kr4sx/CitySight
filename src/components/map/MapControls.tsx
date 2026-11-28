"use client";
import type { ReactNode } from "react";
import { rampCss, type HeatTone } from "./heatmap";
import { pointColour, type PointKind } from "./layers";
import type { Appearance } from "./BinMap";
import { Segmented, Slider } from "../ui";
import { formatDemand } from "../lib/format";

export function HeatLegend({ scale, tone, scaleNote, method, compact = false, children }: { scale: number | null; tone: HeatTone; scaleNote: string; method: "gaussian" | "grid" | null; compact?: boolean; children?: ReactNode }) {
  return (
    <div className={compact ? "" : "min-w-[200px]"}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[11px] font-semibold text-ink">Modelled demand</p>
        <p className="text-[10px] text-muted">{method === "gaussian" ? "Gaussian KDE" : method === "grid" ? "50 m grid" : ""}</p>
      </div>
      <div className="mt-1.5 h-2.5 rounded-sm border border-line" style={{ background: `${rampCss(tone)}, repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%) 0 0 / 6px 6px` }} aria-hidden="true" />
      <div className="num mt-1 flex justify-between text-[10px] text-muted">
        <span>0</span>
        <span>{scale ? formatDemand(scale / 2) : "—"}</span>
        <span>{scale ? `≥ ${formatDemand(scale)}` : "—"}</span>
      </div>
      <p className="mt-1 text-[10px] leading-snug text-muted">{scaleNote}</p>
      {children}
    </div>
  );
}

export function PointKey({ kinds, dark = false }: { dark?: boolean; kinds: { kind: PointKind; label: string; count: number }[] }) {
  return (
    <ul className="space-y-1">
      {kinds.map((k) => (
        <li key={k.kind} className="flex items-center gap-2 text-[11px] text-ink">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,.15)]" style={{ background: pointColour(k.kind, dark) }} aria-hidden="true" />
          <span className="flex-1">{k.label}</span>
          <span className="num text-muted">{k.count}</span>
        </li>
      ))}
    </ul>
  );
}

export interface DisplayState {
  appearance: Appearance;
  heat: boolean;
  opacity: number;
  method: "kde" | "grid";
  bandwidthM: number;
}
export const DEFAULT_DISPLAY: DisplayState = { appearance: "light", heat: true, opacity: 0.85, method: "kde", bandwidthM: 75 };

export function MapDisplayControls({ value, onChange, showSurface = true }: { value: DisplayState; onChange: (v: DisplayState) => void; showSurface?: boolean }) {
  const set = (p: Partial<DisplayState>) => onChange({ ...value, ...p });
  return (
    <div className="space-y-3">
      <div>
        <p className="field-label mb-1">Basemap</p>
        <Segmented
          label="Basemap appearance"
          size="sm"
          value={value.appearance}
          onChange={(appearance) => set({ appearance })}
          options={[
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
            { value: "focus", label: "Focus", title: "Subdued basemap that keeps labels while lowering visual competition" },
          ]}
        />
      </div>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={value.heat} onChange={(e) => set({ heat: e.target.checked })} className="h-4 w-4 accent-forest" />
        Show demand surface
      </label>
      <Slider label="Surface opacity" min={0.2} max={1} step={0.05} value={value.opacity} onChange={(opacity) => set({ opacity })} format={(v) => `${Math.round(v * 100)}%`} disabled={!value.heat} />
      {showSurface && (
        <>
          <div>
            <p className="field-label mb-1">Surface method</p>
            <Segmented
              label="Demand surface method"
              size="sm"
              value={value.method}
              onChange={(method) => set({ method })}
              options={[
                { value: "kde", label: "Gaussian KDE" },
                { value: "grid", label: "50 m grid" },
              ]}
            />
          </div>
          <Slider label="Gaussian bandwidth (σ)" min={15} max={300} step={5} value={value.bandwidthM} onChange={(bandwidthM) => set({ bandwidthM })} format={(v) => `${v} m`} disabled={value.method !== "kde"} />
        </>
      )}
    </div>
  );
}
