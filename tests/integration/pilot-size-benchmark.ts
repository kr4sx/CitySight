// Deterministic synthetic geometry at the geographic extent of the pilot.
// Runs against a local built app, and submits normal prepare/generate/evaluate requests.
import assert from "node:assert/strict";
import {
  DEFAULT_BBOX,
  type Coordinate,
  type UrbanDataset,
} from "../../src/lib/contracts";
import type {
  PlanningRequest,
  PlanningScenario,
  WayTopology,
} from "../../src/lib/optimization/v2/contracts";
import { dataset as fixture } from "../optimization/fixture";

const side = 24;
const [w, s, e, n] = DEFAULT_BBOX;
const point = (x: number, y: number): Coordinate => [
  w + ((e - w) * (x + 0.5)) / side,
  s + ((n - s) * (y + 0.5)) / side,
];
const dataset: UrbanDataset = {
  ...fixture,
  areaLabel: "Synthetic regular grid at pilot extent",
  bbox: DEFAULT_BBOX,
  ways: [],
  features: [],
  sources: [{ ...fixture.sources[0] }],
  warnings: ["Synthetic benchmark. No field observations."],
};
const topology: WayTopology[] = [];
function street(nodes: [number, number][]) {
  const id = "test-way:" + dataset.ways.length;
  dataset.ways.push({
    id,
    coordinates: nodes.map(([x, y]) => point(x, y)),
    source: "demo",
    highway: "footway",
    walkable: true,
  });
  topology.push({ wayId: id, nodeIds: nodes.map(([x, y]) => x + "/" + y) });
}
for (let i = 0; i < side; i++) {
  street(Array.from({ length: side }, (_, j) => [i, j]));
  street(Array.from({ length: side }, (_, j) => [j, i]));
}
for (let i = 0; i < 120; i++) {
  const [lon, lat] = point(i % side, (Math.floor(i / side) * 5 + i * 7) % side);
  dataset.features.push({
    id: "test-point:" + i,
    lon,
    lat,
    source: "demo",
    kind: i % 40 === 0 ? "bin" : "food",
  });
}
dataset.sources[0].recordCount = dataset.features.length + dataset.ways.length;
const scenario: PlanningScenario = {
  policy: {
    mode: "add",
    budgetTHB: 60000,
    installationCostTHB: 7500,
    maxNewBins: 8,
  },
  surface: { method: "gaussian", bandwidthM: 75 },
  distance: { mode: "walking" },
  coverageRadiusM: 150,
};

async function main() {
  const base = new URL(process.argv[2] ?? "http://127.0.0.1:3100");
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
  async function measure(payload: PlanningRequest) {
    const body = JSON.stringify(payload),
      times: number[] = [];
    let responseBytes = 0;
    let value;
    for (let i = 0; i < 7; i++) {
      const start = performance.now();
      const r = await fetch(new URL("/api/optimize/v2", base), {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      const text = await r.text();
      value = JSON.parse(text);
      times.push(performance.now() - start);
      responseBytes = Buffer.byteLength(text);
      assert.equal(r.status, 200, JSON.stringify(value.error));
    }
    const firstMs = times[0];
    times.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        operation: payload.operation,
        samples: times.length,
        requestBytes: Buffer.byteLength(body),
        responseBytes,
        firstMs,
        medianMs: times[3],
        maxMs: times[6],
      }),
    );
    return value;
  }
  const shared = { version: "2" as const, dataset, topology, scenario };
  const prepared = await measure({ ...shared, operation: "prepare" });
  const generated = await measure({ ...shared, operation: "generate" });
  const layout = generated.evaluation.layout.map(
    ({
      id,
      coordinate,
      existingBinId,
    }: {
      id: string;
      coordinate: Coordinate;
      existingBinId?: string;
    }) => ({ id, coordinate, existingBinId }),
  );
  const evaluated = await measure({ ...shared, operation: "evaluate", layout });
  assert.ok(evaluated.evaluation.feasible);
  assert.deepEqual(generated.evaluation, evaluated.evaluation);
  console.log(
    JSON.stringify({
      fixture: "synthetic",
      ways: dataset.ways.length,
      features: dataset.features.length,
      cells: prepared.surface.cells.length,
      network: prepared.network,
      candidates: prepared.candidates.length,
      layoutBins: layout.length,
    }),
  );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
