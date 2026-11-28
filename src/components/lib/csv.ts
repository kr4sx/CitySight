import { BIN_TYPES } from "@/lib/optimization/v2/bin-advice";
import type { InstallationStep } from "@/lib/optimization/v2/installation";
import type { SourceEvidence } from "../sources/provenance";
/**
 * UTF-8 CSV with BOM and CRLF line endings. The legacy header is retained for compatibility;
 * walking-distance exports use the versioned header that names the distance method explicitly
 * (risk F40: never label walking catchments as straight-line).
 */
export const LEGACY_HEADER = ["rank", "id", "latitude", "longitude", "cost_thb", "marginal_demand_covered", "site_status", "coverage_radius_m_straight_line", "reasons"] as const;
export const V2_HEADER = ["rank", "id", "latitude", "longitude", "action", "cost_thb", "covered_demand", "exclusive_demand", "site_status", "distance_method", "coverage_radius_m", "data_mode", "reasons"] as const;

export function csvField(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : String(v);
  // Quote text as spreadsheet text if a provider or saved site supplies a formula prefix.
  if (typeof v === "string" && /^[\s\uFEFF]*[=+@-]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(rows: unknown[][]): string {
  return "﻿" + rows.map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
}
export const coord6 = (v: number) => v.toFixed(6);
export const demand4 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "" : v.toFixed(4));

export interface CsvRecommendation {
  rank: number | null;
  id: string;
  lat: number;
  lon: number;
  costTHB: number;
  marginalDemandCovered: number | null;
  siteStatus: string;
  reasons: string[];
}
export function legacyCsv(recs: CsvRecommendation[], coverageRadiusM: number, sources?: SourceEvidence[]): string {
  return toCsv([
    [...LEGACY_HEADER],
    ...recs.map((r) => [r.rank ?? "", r.id, coord6(r.lat), coord6(r.lon), r.costTHB, demand4(r.marginalDemandCovered), r.siteStatus, coverageRadiusM, [...r.reasons, ...(sources ?? []).map(s => `${s.name} · CitySight retrieval ${s.fetchedAt ?? "unavailable"} · ${s.attribution}`)].join("; ")]),
  ]);
}
export interface CsvLayoutBin {
  installation?: InstallationStep;
  rank: number | null;
  id: string;
  lat: number;
  lon: number;
  action: string;
  costTHB: number;
  coveredDemand: number | null;
  exclusiveDemand: number | null;
  siteStatus: string;
  reasons: string[];
}
export function v2Csv(bins: CsvLayoutBin[], distanceMethod: "straight_line" | "walking", coverageRadiusM: number, dataMode: string, sources?: SourceEvidence[], target?: { requestedPct: number; achievedPct: number | null; lowerBoundNewBins: number | null; upperBoundPct?: number | null; certificate?: string | null; minimumNewBinsForAttainedCoverage?: number | null; status: string; installationTHB?: number; relocationTHB?: number; totalTHB: number }): string {
  return toCsv([
    [...V2_HEADER, ...(sources ? ["source_provenance_json"] : []), ...(target ? ["coverage_target_json"] : []), "installation_priority", "indicative_bin_type", "marginal_pp", "cumulative_pct", "pp_per_1000_thb", "coordinated", "site_evidence_json"],
    ...bins.map((b) => [b.rank ?? "", b.id, coord6(b.lat), coord6(b.lon), b.action, b.costTHB, demand4(b.coveredDemand), demand4(b.exclusiveDemand), b.siteStatus, distanceMethod, coverageRadiusM, dataMode, b.reasons.join("; "), ...(sources ? [JSON.stringify(sources)] : []), ...(target ? [JSON.stringify(target)] : []), b.installation?.rank, b.installation && BIN_TYPES[b.installation.advice.type], b.installation?.marginalPP, b.installation?.cumulativePct, b.installation?.efficiency, b.installation?.coordinated, b.installation && JSON.stringify(b.installation.advice)]),
  ]);
}
export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One row per source, including sources with no observation time or unavailable counts. */
export function sourcesCsv(sources: SourceEvidence[]): string {
  return toCsv([
    ["source", "status", "citysight_retrieved_at_utc", "provider_snapshot_utc", "first_complaint_observation_utc", "last_complaint_observation_utc", "records", "complaints", "dated_complaints", "bins", "points_of_interest", "street_ways", "attribution", "limitations"],
    ...sources.map(s => [s.name, s.status, s.fetchedAt, s.upstreamTimestamp, s.firstObservedAt, s.lastObservedAt, s.status === "unavailable" ? null : s.recordCount, s.complaints, s.datedComplaints, s.bins, s.pois, s.streets, s.attribution, s.note]),
  ]);
}
