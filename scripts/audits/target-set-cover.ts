// Offline input and independent exact-layout verification for the reported pilot scenario.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { PreparedSnapshot } from "../../src/lib/data/areas/contract";
import type { PlanningScenario } from "../../src/lib/optimization/v2/contracts";
import { plan } from "../../src/lib/optimization/v2/service";
import { wireDataset } from "../../src/lib/optimization/v2/transport";

const snapshotId = "51e5229e0b182d256f8c465ef4d2a56ef914eb177a91f6fd75958698e54495b9";
const archive: PreparedSnapshot = JSON.parse(gunzipSync(
  readFileSync("data/bangkok/objects/" + snapshotId + ".json.gz"),
).toString("utf8"));
assert.equal(archive.snapshotId, snapshotId);
const { dataset } = wireDataset(archive.dataset, null, false);
const scenario: PlanningScenario = {
  targetCoveragePct: 100, coverageRadiusM: 150, minSeparationM: 20,
  surface: { method: "gaussian", bandwidthM: 75, preset: "balanced" },
  distance: { mode: "straight_line" },
  policy: { mode: "add", maxNewBins: 100, installationCostTHB: 7500, budgetTHB: 1_500_000 },
};
const result = plan({ version: "2", operation: "prepare", dataset, scenario });
assert.equal(result.operation, "prepare");
const fixed = dataset.features.filter(f => f.kind === "bin").map(f => ({
  id: f.id, existingBinId: f.id, coordinate: [f.lon, f.lat] as [number, number],
}));
const solutionFile = process.argv[2];
if (solutionFile) {
  const solution = JSON.parse(readFileSync(solutionFile, "utf8"));
  assert.equal(solution.snapshotId, snapshotId);
  const selected = new Set<string>(solution.selectedSiteIds);
  const additions = result.candidates.filter(site => selected.has(site.id)).map(site => ({
    id: "audit:" + site.id, coordinate: site.coordinate,
  }));
  assert.equal(additions.length, selected.size);
  const scored = plan({ version: "2", operation: "evaluate", dataset, scenario, layout: [...fixed, ...additions] });
  assert.equal(scored.operation, "evaluate");
  assert.equal(scored.evaluation.feasible, true);
  const actual = scored.evaluation.metrics.coveragePct;
  assert.ok(actual !== null && Math.abs(actual - solution.coverageUpperBoundPct) < 1e-9);
  console.log(JSON.stringify({ actual, feasible: true, newBins: additions.length, costs: scored.evaluation.costs }));
} else {
  console.log(JSON.stringify({ snapshotId, bbox: dataset.bbox, radiusM: scenario.coverageRadiusM,
    separationM: scenario.minSeparationM, fixed, sites: result.candidates,
    cells: result.surface.cells.filter(c => c.demand > 0).map(({ id, coordinate, demand }) => ({ id, coordinate, demand })) }));
}
