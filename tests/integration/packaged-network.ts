// HTTP acceptance for the versioned OSM artifact. The demand brush is hypothetical.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { UrbanDataset } from "../../src/lib/contracts";
import type { PedestrianSnapshot } from "../../src/lib/data/pedestrian/contract";
import { project } from "../../src/lib/data/pedestrian/planning";
import type { PlanningRequest, PlanningResponse, PlanningScenario } from "../../src/lib/optimization/v2/contracts";

async function main() {
  const origin = new URL(process.argv[2]);
  const read = async (path: string, options?: RequestInit) => {
    const response = await fetch(new URL(path, origin), {
      ...options, redirect: "error", signal: AbortSignal.timeout(120_000),
    });
    assert.equal(response.status, 200, path + " returned HTTP " + response.status);
    return response.json();
  };
  const path = "/api/data/pedestrian-network/v2";
  const [bytes, full, compact] = await Promise.all([
    readFile("src/lib/data/pedestrian/siam-chula.v2.json"),
    read(path), read(path + "/planning"),
  ]);
  const snapshot: PedestrianSnapshot = JSON.parse(bytes.toString("utf8"));
  const expected = project(snapshot);
  assert.deepEqual(compact, expected);
  assert.deepEqual(full, { ...expected, nodes: snapshot.nodes, wayDetails: snapshot.ways });
  assert.equal(snapshot.mode, "real");
  const dataset: UrbanDataset = {
    schemaVersion: "1", mode: "real", areaLabel: "Siam–Chula routing snapshot only",
    bbox: expected.studyBbox, generatedAt: expected.source.retrievedAt,
    features: [], ways: expected.ways,
    sources: [{
      id: "osm", name: "OSM pedestrian extract", status: "cached", recordCount: expected.ways.length,
      attribution: expected.source.attribution, fetchedAt: expected.source.retrievedAt,
    }],
    warnings: ["This packaging check supplies hypothetical brush demand and no observed point features."],
  };
  const scenario: PlanningScenario = {
    surface: { method: "gaussian", bandwidthM: 75, adjustments: [{ center: [100.5345, 13.7445], radiusM: 200, intensity: 0.8 }] },
    distance: { mode: "walking", maxSnapM: 35 }, coverageRadiusM: 150,
    policy: { mode: "add", maxNewBins: 3, installationCostTHB: 7500, budgetTHB: 22500 },
  };
  const base = { version: "2" as const, dataset, topology: expected.topology };
  const post = async (request: PlanningRequest): Promise<PlanningResponse> => read("/api/optimize/v2", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
  });

  const demand = await post({ ...base, operation: "demand", surface: scenario.surface });
  assert.ok(demand.operation === "demand");
  assert.equal(demand.surface.observedTotal, 0);
  assert.ok(demand.surface.scenarioTotal > 0);
  const prepared = await post({ ...base, operation: "prepare", scenario });
  assert.ok(prepared.operation === "prepare");
  assert.equal(prepared.network.status, "node_topology");
  const generated = await post({ ...base, operation: "generate", scenario });
  assert.ok(generated.operation === "generate" && generated.evaluation.feasible);
  const layout = generated.evaluation.layout.map(({ id, coordinate }) => ({ id, coordinate }));
  assert.ok(layout.length > 0);
  const evaluated = await post({ ...base, operation: "evaluate", scenario, layout });
  assert.ok(evaluated.operation === "evaluate");
  assert.deepEqual(evaluated.evaluation, generated.evaluation);
  const compared = await post({ ...base, operation: "compare", scenario, alternatives: [
    { id: "planned", layout }, { id: "empty", layout: [] },
  ] });
  assert.ok(compared.operation === "compare");
  assert.deepEqual(compared.alternatives[0].evaluation, evaluated.evaluation);
  console.log(JSON.stringify({
    sha256: createHash("sha256").update(bytes).digest("hex"), retrievedAt: expected.source.retrievedAt,
    nodes: snapshot.nodes.length, ways: snapshot.ways.length, network: prepared.network,
    candidates: prepared.candidates.length, installations: layout.length,
    hypotheticalCoveragePct: evaluated.evaluation.metrics.coveragePct, costTHB: evaluated.evaluation.costs.totalTHB,
  }));
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
