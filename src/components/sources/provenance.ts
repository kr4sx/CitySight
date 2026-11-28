import type { UrbanDataset } from "../../lib/contracts";

export interface SourceEvidence {
  id: string;
  name: string;
  status: string;
  fetchedAt: string | null;
  recordCount: number;
  attribution: string;
  note?: string;
  upstreamTimestamp?: string | null;
  complaints?: number;
  datedComplaints?: number;
  firstObservedAt?: string | null;
  lastObservedAt?: string | null;
  bins?: number;
  pois?: number;
  streets?: number;
}

export function describeSources(data: UrbanDataset): SourceEvidence[] {
  return data.sources.map(source => {
    const summary: SourceEvidence = { ...source };
    if (source.status === "unavailable") return summary;
    if (source.id === "traffy") {
      const complaints = data.features.filter(f => f.source === source.id && f.kind === "complaint");
      const times = complaints.flatMap(f => f.observedAt && Number.isFinite(Date.parse(f.observedAt)) ? [Date.parse(f.observedAt)] : []);
      summary.complaints = complaints.length;
      summary.datedComplaints = times.length;
      summary.firstObservedAt = times.length ? new Date(times.reduce((a,b) => Math.min(a,b))).toISOString() : null;
      summary.lastObservedAt = times.length ? new Date(times.reduce((a,b) => Math.max(a,b))).toISOString() : null;
    }
    if (source.id === "osm") {
      const mapped = data.features.filter(f => f.source === source.id);
      summary.bins = mapped.filter(f => f.kind === "bin").length;
      summary.pois = mapped.filter(f => f.kind !== "bin" && f.kind !== "complaint").length;
      summary.streets = data.ways.filter(w => w.source === source.id).length;
    }
    return summary;
  });
}
