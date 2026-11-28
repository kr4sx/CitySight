// Run explicitly on each release candidate. These are expected-behaviour tests.
import assert from "node:assert/strict";
import test from "node:test";
import { dataset } from "../optimization/fixture";
import type { UrbanDataset, StreetWay } from "../../src/lib/contracts";
import type {
  PlanningScenario,
  WayTopology,
} from "../../src/lib/optimization/v2/contracts";
import { ingest } from "../../src/lib/data/pedestrian/ingest";
import { project } from "../../src/lib/data/pedestrian/planning";
import { context } from "../../src/lib/optimization/v2/context";
import { evaluate } from "../../src/lib/optimization/v2/layout";
import { Work } from "../../src/lib/optimization/spatial";
import { optimize } from "../../src/lib/optimization/engine";

const walking: PlanningScenario = {
  policy: { mode: "add", budgetTHB: 1, installationCostTHB: 1, maxNewBins: 1 },
  distance: { mode: "walking" },
  coverageRadiusM: 100,
};

test("a walkable bridge excluded by ingestion permits routing but no installation", () => {
  const raw = ingest({
    adapter: "osm-map",
    url: "https://example.invalid/fixture",
    retrievedAt: dataset.generatedAt,
    upstreamTimestamp: null,
    elements: [
      { type: "node", id: 1, lon: 0, lat: 0 },
      { type: "node", id: 2, lon: 0.002, lat: 0 },
      {
        type: "way",
        id: 3,
        nodes: [1, 2],
        tags: { highway: "footway", bridge: "yes" },
      },
    ],
  });
  assert.equal(raw.ways[0].binPlacement, "excluded");
  const compact = project(raw);
  const ways = compact.ways.map((w) => ({ ...w, source: "demo" }));
  const ctx = context(
    { ...dataset, ways },
    compact.topology,
    walking,
    new Work(),
  );
  assert.equal(ctx.routes.network.links, 1);
  const result = evaluate(ctx, [{ id: "fixture-bin", coordinate: [0.001, 0] }]);
  assert.deepEqual(
    { candidateCount: ctx.g.sites.length, feasible: result.feasible },
    { candidateCount: 0, feasible: false },
  );
});

test("equal-distance snaps at different grades remain ambiguous even with a remote connecting path", () => {
  const ways: StreetWay[] = [
    {
      ...dataset.ways[0],
      id: "deck",
      coordinates: [
        [0, 0.0005],
        [0.002, 0.0005],
      ],
    },
    {
      ...dataset.ways[0],
      id: "ground",
      coordinates: [
        [0.001, 0],
        [0.001, 0.001],
      ],
    },
    {
      ...dataset.ways[0],
      id: "ramp",
      coordinates: [
        [0.002, 0.0005],
        [0.001, 0],
      ],
    },
  ];
  const topology: WayTopology[] = [
    { wayId: "deck", nodeIds: ["1", "2"], structure: "bridge" },
    { wayId: "ground", nodeIds: ["3", "4"], structure: "at_grade" },
    { wayId: "ramp", nodeIds: ["2", "3"] },
  ];
  const c = context({ ...dataset, ways }, topology, walking, new Work());
  assert.equal(c.routes.network.components, 1);
  assert.equal(c.routes.network.nodes, 4);
  assert.ok(
    c.routes.snap(c.g.plane.project([0.002, 0.0005])),
    "shared ramp endpoint",
  );
  assert.equal(
    c.routes.snap(c.g.plane.project([0.001, 0.0005])) === null,
    true,
    "ambiguous crossing selected a single link",
  );
});

test("reported classic total respects an exactly affordable decimal budget", () => {
  const d: UrbanDataset = {
    ...dataset,
    bbox: [0, 0, 0.004, 0.001],
    ways: [
      {
        ...dataset.ways[0],
        coordinates: [
          [0, 0],
          [0.004, 0],
        ],
      },
    ],
    features: [0, 0.002, 0.004].map((lon, i) => ({
      kind: "food",
      lon,
      lat: 0,
      id: "food:" + i,
      source: "demo",
    })),
  };
  const result = optimize({
    dataset: d,
    settings: {
      budgetTHB: 0.3,
      costPerBinTHB: 0.1,
      coverageRadiusM: 45,
      maxNewBins: 3,
    },
  });
  assert.equal(result.recommendations.length, 3);
  assert.equal(result.metrics.totalCostTHB, 0.3);
});
