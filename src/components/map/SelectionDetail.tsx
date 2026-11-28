"use client";
import { X } from "lucide-react";
import type { UrbanDataset, UrbanFeature } from "@/lib/contracts";
import { COMPLAINT_LABEL, formatDateTime, formatDemand, KIND_LABEL } from "../lib/format";
import { ProvenanceTag } from "../ui";
import type { HeatCell } from "./heatmap";

export interface CellInfo {
  id: string;
  observed?: number | null;
  adjustment?: number | null;
  demand: number;
  factors?: Record<string, number> | null;
  covered?: boolean | null;
  distanceM?: number | null;
  status?: string | null;
}
export function nearestCell(cells: HeatCell[], [lon, lat]: [number, number], maxDeg = 0.0006): HeatCell | null {
  let best: HeatCell | null = null, bd = Infinity;
  for (const c of cells) {
    const d = Math.hypot((c.lon - lon) * Math.cos((lat * Math.PI) / 180), c.lat - lat);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best && bd <= maxDeg ? best : null;
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-[12px]">
      <dt className="text-muted">{k}</dt>
      <dd className="num text-right text-ink">{v}</dd>
    </div>
  );
}

export function FeatureDetail({ feature, dataset, onClose }: { feature: UrbanFeature; dataset: UrbanDataset; onClose: () => void }) {
  const src = dataset.sources.find((s) => s.id === feature.source);
  const group = feature.kind === "complaint" ? "observed" : "mapped";
  return (
    <div>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <ProvenanceTag kind={group} />
            <span className="text-[11px] text-muted">{src?.name ?? feature.source}</span>
          </div>
          <p className="mt-1 text-[14px] font-semibold text-ink">{feature.kind === "complaint" ? COMPLAINT_LABEL[feature.complaintSubtype ?? "unknown"] : feature.name || KIND_LABEL[feature.kind]}</p>
        </div>
        <button type="button" aria-label="Close details" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-ivory-deep">
          <X size={16} />
        </button>
      </div>
      <dl className="mt-2 divide-y divide-line">
        <Row k="Type" v={KIND_LABEL[feature.kind]} />
        {feature.kind === "complaint" && <Row k="Status" v={feature.resolved === true ? "Resolved" : feature.resolved === false ? "Open" : "Unknown"} />}
        <Row k={feature.kind === "complaint" ? "Reported" : "Map edit"} v={feature.observedAt ? formatDateTime(feature.observedAt) : "Unavailable"} />
        <Row k="Retrieved" v={formatDateTime(src?.fetchedAt)} />
        <Row k="Coordinates" v={`${feature.lat.toFixed(6)}, ${feature.lon.toFixed(6)}`} />
        <Row k="Record" v={<span className="break-all">{feature.id}</span>} />
      </dl>
      <p className="mt-2 text-[11px] leading-snug text-muted">
        {feature.kind === "complaint" ? "A public report, classified from its text. Separate reports at one location are not assumed to be the same event." : feature.kind === "bin" ? "A mapped OSM public basket. The OSM inventory is incomplete and is not a municipal register." : "A mapped place used as a demand proxy, not a measurement of waste."}
      </p>
    </div>
  );
}

export function CellDetail({ cell, onClose, method }: { cell: CellInfo; onClose: () => void; method: string }) {
  const f = cell.factors ?? null;
  return (
    <div>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <ProvenanceTag kind="modelled" />
          <p className="mt-1 text-[14px] font-semibold text-ink">Demand cell {cell.id.replace("cell:", "").replace(":", " · ")}</p>
        </div>
        <button type="button" aria-label="Close details" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-ivory-deep">
          <X size={16} />
        </button>
      </div>
      <dl className="mt-2 divide-y divide-line">
        <Row k={`Demand (${method})`} v={formatDemand(cell.demand, 4)} />
        {cell.observed !== undefined && cell.observed !== null && <Row k="From observations" v={formatDemand(cell.observed, 4)} />}
        {!!cell.adjustment && <Row k="Scenario adjustment" v={(cell.adjustment > 0 ? "+" : "") + cell.adjustment.toFixed(4)} />}
        {f && Object.entries(f).map(([k, v]) => <Row key={k} k={`· ${k}`} v={formatDemand(v, 4)} />)}
        {cell.covered !== undefined && <Row k="Covered" v={cell.covered === null ? "Unsupported" : cell.covered ? "Yes" : "No"} />}
        {cell.distanceM !== undefined && <Row k="Distance to nearest bin" v={cell.distanceM === null ? (cell.status === "unreachable" ? "Unreachable" : "Unavailable") : `${Math.round(cell.distanceM)} m`} />}
      </dl>
      <p className="mt-2 text-[11px] leading-snug text-muted">Relative demand-index units per 50 m cell, combining weighted factors. Not a measured waste quantity.</p>
    </div>
  );
}
