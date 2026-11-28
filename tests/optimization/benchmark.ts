// Synthetic bounded benchmark. Invoke with npm run benchmark (optional CitySight local server argument).
import assert from "node:assert/strict";
import type { UrbanDataset } from "../../src/lib/contracts";
import type { PlanningScenario } from "../../src/lib/optimization/v2/contracts";
import { context } from "../../src/lib/optimization/v2/context";
import { plan } from "../../src/lib/optimization/v2/service";
import { Work } from "../../src/lib/optimization/spatial";
import { dataset as fixture } from "./fixture";

const dataset: UrbanDataset = {
  ...fixture,
  bbox: [0, 0, 0.004, 0.002],
  features: [],
  ways: [],
};
for (let street = 0; street < 3; street++) {
  const lat = 0.00025 + street * 0.0007;
  dataset.ways.push({
    id: "street" + street,
    source: "demo",
    highway: "footway",
    walkable: true,
    coordinates: [
      [0, lat],
      [0.004, lat],
    ],
  });
  for (let shop = 0; shop < 12; shop++) {
    const lon = 0.00015 + ((shop * (street + 2) + street) % 12) * 0.0003;
    dataset.features.push({
      id: `synthetic-${street}-${shop}`,
      kind: "food",
      lon,
      lat,
      source: "demo",
    });
  }
}
const scenario: PlanningScenario = {
  policy: { mode: "add", budgetTHB: 3, installationCostTHB: 1, maxNewBins: 3 },
  distance: { mode: "straight_line" },
  surface: { method: "gaussian", bandwidthM: 35 },
  coverageRadiusM: 85,
};
const request = {
  operation: "generate" as const,
  version: "2" as const,
  scenario,
  dataset,
};
const ctx = context(dataset, [], scenario, new Work());
const sites = ctx.g.sites,
  rows = sites.map((site) =>
    ctx.distances(site).map((d) => d <= scenario.coverageRadiusM),
  );
function pct(indices: number[]) {
  const covered = ctx.model.cells.reduce(
    (a, c, i) => a + (indices.some((j) => rows[j][i]) ? c.demand : 0),
    0,
  );
  return (100 * covered) / ctx.model.scenarioTotal;
}
const order = sites.map((_, i) => i);
const highest = [...order].sort((a, b) => pct([b]) - pct([a])).slice(0, 3);
const uniform = [0, Math.floor(sites.length / 2), sites.length - 1];
let optimum = 0,
  combinations = 0;
for (let a = 0; a < sites.length; a++)
  for (let b = a + 1; b < sites.length; b++)
    for (let c = b + 1; c < sites.length; c++) {
      optimum = Math.max(optimum, pct([a, b, c]));
      combinations++;
    }
let random = 0;
for (let seed = 1; seed <= 100; seed++) {
  let state = (seed * 2654435761) >>> 0;
  const pool = [...order],
    selected: number[] = [];
  while (selected.length < 3) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    selected.push(
      ...pool.splice(Math.floor((state / 2 ** 32) * pool.length), 1),
    );
  }
  random += pct(selected) / 100;
}
const elapsed: number[] = [];
let achieved = 0;
for (let i = 0; i < 21; i++) {
  const t = performance.now(),
    out = plan(request);
  elapsed.push(performance.now() - t);
  assert.ok(out.operation === "generate" && out.evaluation.feasible);
  achieved = out.evaluation.metrics.coveragePct!;
}
assert.ok(achieved <= optimum + 1e-9);
const body = JSON.stringify(request);
console.log(
  JSON.stringify(
    {
      fixture: "synthetic 3 streets; 36 food observations; three installations",
      sites: sites.length,
      cells: ctx.model.cells.length,
      combinations,
      coveragePct: {
        greedy: achieved,
        standaloneHighest: pct(highest),
        uniform: pct(uniform),
        seededRandomMean: random,
        exhaustive: optimum,
      },
      requestBytes: Buffer.byteLength(body),
      medianComputeMs: elapsed.sort((a, b) => a - b)[10],
    },
    null,
    2,
  ),
);
async function benchHttp(base: string) {
  const times: number[] = [];
  for (let i = 0; i < 21; i++) {
    const start = performance.now(),
      response = await fetch(new URL("/api/optimize/v2", base), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.evaluation.metrics.coveragePct, achieved);
    times.push(performance.now() - start);
  }
  console.log("HTTP median/p95 ms", times.sort((a, b) => a - b)[10], times[19]);
}
if (process.argv[2]) void benchHttp(process.argv[2]);
