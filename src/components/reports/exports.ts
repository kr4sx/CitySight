import type { SavedScenario } from "../state/scenarios";
import { BRAND } from "../lib/config";
import { downloadText, legacyCsv, sourcesCsv, v2Csv } from "../lib/csv";

export function exportScenario(s: SavedScenario, format: "csv" | "legacy_csv" | "sources_csv") {
  const m = s.report.metrics;
  const v2 = s.kind === "v2" ? s : null;
  const target = v2?.settings.objective === "target" ? v2.settings.targetCoveragePct ?? 80 : null;
  const search = !s.manuallyModified ? v2?.targetSearch : undefined;
  const requestedLowerBound = search?.status === "infeasible_on_candidates" ? null : search?.lowerBoundNewBins ?? null;
  const fallbackMinimum = search?.fallbackMinimumCertified ? search.installed : null;
  const base = `${BRAND.toLowerCase()}-${s.planningMode}-${s.savedAt.slice(0, 10)}${s.dataset.fixture ? "-FIXTURE" : ""}`;
  const csvRows = s.report.rows;
  if (format === "sources_csv") return downloadText(`${base}-sources.csv`, sourcesCsv(s.dataset.sources));
  if (!csvRows.length) throw new Error("This plan has no proposed locations to export.");
  if (format === "legacy_csv" && s.distanceMode === "walking") throw new Error("Walking plans require the versioned CSV format.");
  if (format === "legacy_csv") return downloadText(`${base}-legacy.csv`, legacyCsv(csvRows.map((r) => ({ rank: s.kind === "v2" ? r.installation?.rank ?? null : r.rank, id: r.id, lat: r.lat, lon: r.lon, costTHB: r.costTHB, marginalDemandCovered: r.marginalDemandCovered, siteStatus: r.siteStatus, reasons: r.reasons })), s.coverageRadiusM, s.dataset.sources));
  return downloadText(`${base}-${s.distanceMode}.csv`, v2Csv(csvRows.map((r) => ({ rank: s.kind === "v2" ? r.installation?.rank ?? null : r.rank, id: r.id, lat: r.lat, lon: r.lon, action: r.action, installation:r.installation, costTHB: r.costTHB, coveredDemand: r.coveredDemand ?? r.marginalDemandCovered, exclusiveDemand: r.exclusiveDemand, siteStatus: r.siteStatus, reasons: r.reasons })), s.distanceMode, s.coverageRadiusM, s.dataset.fixture ? "fixture" : "real", s.dataset.sources, target === null ? undefined : { requestedPct: target, achievedPct: m.proposedCoveragePct, lowerBoundNewBins: requestedLowerBound, upperBoundPct: search?.upperBoundPct ?? null, certificate: search?.certificate ?? null, minimumNewBinsForAttainedCoverage: fallbackMinimum, status: search?.status ?? (s.manuallyModified ? "edited_layout" : "search_evidence_unavailable"), installationTHB: v2?.costs.installationTHB, relocationTHB: v2?.costs.relocationTHB, totalTHB: m.totalCostTHB }));
}
