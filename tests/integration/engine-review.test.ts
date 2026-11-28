import assert from "node:assert/strict";
import test from "node:test";
import type { Coordinate, UrbanDataset } from "../../src/lib/contracts";
import { DEFAULT_BBOX } from "../../src/lib/contracts";
import { surface } from "../../src/lib/optimization/v2/surface";
import { context } from "../../src/lib/optimization/v2/context";
import { evaluate } from "../../src/lib/optimization/v2/layout";
import { generate } from "../../src/lib/optimization/v2/generate";
import { Work } from "../../src/lib/optimization/spatial";
import { dataset } from "../optimization/fixture";

test("Gaussian factor mass and support at all four pilot corners, with one unavailable source", () => {
  const [w, s, e, n] = DEFAULT_BBOX,
    points: Coordinate[] = [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
    ];
  const missing = {
    ...dataset.sources[0],
    status: "unavailable" as const,
    id: "missing",
  };
  const data: UrbanDataset = {
    ...dataset,
    bbox: DEFAULT_BBOX,
    ways: [],
    sources: [dataset.sources[0], missing],
    features: [
      ...points.map(([lon, lat], i) => ({
        id: String(i),
        kind: "food" as const,
        lon,
        lat,
        source: "demo",
      })),
      { id: "missing:1", kind: "market", lon: w, lat: s, source: "missing" },
    ],
  };
  const metres = (Math.PI * 6371008.8) / 180,
    xscale = metres * Math.cos(((s + n) * Math.PI) / 360);
  for (const sigma of [15, 75, 300]) {
    const result = surface(data, { method: "gaussian", bandwidthM: sigma });
    const expected = new Float64Array(result.cells.length);
    for (const [x, y] of points) {
      const kernel = result.cells.map(({ coordinate: [lon, lat] }) => {
        const d = Math.hypot((lon - x) * xscale, (lat - y) * metres);
        return d <= 3 * sigma ? Math.exp((-d * d) / (2 * sigma * sigma)) : 0;
      });
      const total = kernel.reduce((a, b) => a + b);
      assert.ok(total > 0);
      kernel.forEach((v, i) => (expected[i] += v / total / 12));
    }
    result.cells.forEach((cell, i) => {
      assert.ok(Math.abs(cell.factors.food - expected[i]) < 1e-12);
      assert.equal(cell.factors.market, 0);
    });
    assert.ok(Math.abs(result.observedTotal - 1 / 3) < 1e-12);
  }
});

test("relocation replaces coverage, preserves coordinates and charges the final move once", () => {
  const points = [0.0002, 0.0038];
  const data: UrbanDataset = {
    ...dataset,
    bbox: [0, 0, 0.004, 0.0004],
    ways: points.map((x, i) => ({
      ...dataset.ways[0],
      id: "island:" + i,
      coordinates: [
        [x - 0.00018, 0.0002],
        [x + 0.00018, 0.0002],
      ],
    })),
    features: [
      { id: "bin", kind: "bin", source: "demo", lon: points[0], lat: 0.0002 },
      ...Array.from({ length: 4 }, (_, i) => ({
        id: "food:" + i,
        kind: "food" as const,
        source: "demo",
        lon: points[i === 0 ? 0 : 1],
        lat: 0.0002,
      })),
    ],
  };
  const topology = data.ways.map((w, i) => ({
    wayId: w.id,
    nodeIds: ["a" + i, "b" + i],
  }));
  const c = context(
    data,
    topology,
    {
      distance: { mode: "walking", maxSnapM: 35 },
      coverageRadiusM: 60,
      policy: {
        mode: "relocate",
        installationCostTHB: 12.23,
        relocationCostTHB: 3.41,
        budgetTHB: 3.41,
        maxNewBins: 0,
        movableBinIds: ["bin"],
      },
    },
    new Work(),
  );
  assert.equal(c.routes.network.components, 2);
  const move = {
    id: "bin",
    existingBinId: "bin",
    coordinate: [points[1], 0.0002] as Coordinate,
  };
  const r = evaluate(c, [move]);
  assert.deepEqual(r.layout[0].coordinate, move.coordinate);
  assert.deepEqual(r.layout[0].originalCoordinate, [points[0], 0.0002]);
  assert.ok(r.feasible);
  assert.equal(r.costs.relocationTHB, 3.41);
  assert.ok(Math.abs(r.baseline.coveragePct! - 25) < 1e-10);
  assert.ok(Math.abs(r.metrics.coveragePct! - 75) < 1e-10);
  assert.ok(Math.abs(r.metrics.improvementPP! - 50) < 1e-10);
  assert.ok(Math.abs(r.metrics.reachableDemandPct! - 75) < 1e-10);
  assert.ok(
    r.cells.some(
      (cell) => cell.status === "unreachable" && cell.distanceM === null,
    ),
  );
  const auto = evaluate(c, generate(c).layout);
  assert.deepEqual(auto.costs, r.costs);
  assert.equal(auto.metrics.coveragePct, r.metrics.coveragePct);
});
