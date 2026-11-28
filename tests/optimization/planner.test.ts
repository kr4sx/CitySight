import test from "node:test";
import assert from "node:assert/strict";
import { dataset } from "./fixture";
import { optimize } from "../../src/lib/optimization/engine";
import { affordable } from "../../src/lib/optimization/budget";
import { context } from "../../src/lib/optimization/v2/context";
import { evaluate } from "../../src/lib/optimization/v2/layout";
import { generate } from "../../src/lib/optimization/v2/generate";
import { Work } from "../../src/lib/optimization/spatial";
import { plan } from "../../src/lib/optimization/v2/service";
import type {
  PlanningScenario,
  WayTopology,
} from "../../src/lib/optimization/v2/contracts";
import type { Coordinate, UrbanDataset } from "../../src/lib/contracts";

const scenario: PlanningScenario = {
  distance: { mode: "straight_line" },
  policy: {
    mode: "add",
    budgetTHB: 1,
    installationCostTHB: 0.5,
    maxNewBins: 2,
  },
  coverageRadiusM: 45,
};
const observed = {
  id: "observed",
  kind: "bin" as const,
  lon: 0.002,
  lat: 0,
  source: "demo",
};
const d = { ...dataset, features: [...dataset.features, observed] };
test("decimal affordability and V1 incremental coverage", () => {
  assert.equal(affordable(0.3, 0.1, 10), 3);
  const r = optimize({
    dataset: d,
    settings: {
      budgetTHB: 0.3,
      costPerBinTHB: 0.1,
      coverageRadiusM: 45,
      maxNewBins: 3,
    },
  });
  assert.equal(r.metrics.baselineCoveragePct, 0);
  assert.equal(r.metrics.proposedCoveragePct, 100);
  assert.equal(r.recommendations.length, 1);
  assert.ok(r.recommendations[0].marginalDemandCovered > 0);
});
test("candidate clipping, spacing and deterministic gain", () => {
  const c = context(d, [], scenario, new Work()),
    a = generate(c);
  assert.equal(a.layout[0].existingBinId, "observed");
  assert.deepEqual(a, generate(c));
  for (const site of c.g.sites)
    for (const other of [...c.g.sites, ...c.g.existing])
      if (other.id !== site.id)
        assert.ok(c.metric(site.coordinate, other.coordinate) >= 20 - 1e-8);
  const r = evaluate(c, a.layout);
  assert.equal(r.feasible, true);
  assert.equal(r.metrics.coveragePct, 100);
  assert.equal(r.costs.totalTHB, 0.5);
});
test("exact evaluation preserves invalid/outside layout and reports independent issues", () => {
  const c = context(d, [], scenario, new Work()),
    layout = [
      { id: "a", coordinate: [0.001, 0.0008] as Coordinate },
      { id: "b", coordinate: [-0.001, 0] as Coordinate },
      { id: "c", coordinate: [0.001, 0.0008] as Coordinate },
    ];
  const result = evaluate(c, layout);
  assert.deepEqual(
    result.layout.map((b) => b.coordinate),
    layout.map((b) => b.coordinate),
  );
  for (const code of [
    "outside_area",
    "budget",
    "new_bin_limit",
    "missing_existing_bin",
    "separation",
    "off_eligible_way",
  ])
    assert.ok(result.issues.some((i) => i.code === code));
  assert.equal(result.layout[1].included, false);
});
test("relocation gains outweigh losses and an unchanged observed bin is free", () => {
  const c = context(
    d,
    [],
    {
      ...scenario,
      policy: {
        mode: "relocate",
        budgetTHB: 1,
        installationCostTHB: 1,
        relocationCostTHB: 0.1,
        maxNewBins: 0,
        movableBinIds: ["observed"],
      },
    },
    new Work(),
  );
  assert.equal(evaluate(c, c.g.existing).costs.totalTHB, 0);
  const r = evaluate(c, generate(c).layout);
  assert.equal(r.layout.length, 1);
  assert.equal(r.layout[0].existingBinId, "observed");
  assert.deepEqual(r.layout[0].originalCoordinate, [0.002, 0]);
  assert.equal(r.metrics.coveragePct, 100);
  assert.equal(r.costs.totalTHB, 0.1);
});
test("ideal can fill zero gain and reuse observed sites under budget", () => {
  const c = context(
    d,
    [],
    {
      ...scenario,
      policy: {
        mode: "ideal",
        totalBins: 2,
        budgetTHB: 1,
        installationCostTHB: 1,
      },
    },
    new Work(),
  );
  const r = evaluate(c, generate(c).layout);
  assert.ok(r.feasible);
  assert.equal(r.costs.totalTHB, 1);
  assert.equal(r.layout.length, 2);
});
test("walking connectors, direction-independent shared nodes and grade separation", () => {
  const w = d.ways[0];
  const cross: UrbanDataset = {
    ...d,
    ways: [
      {
        ...w,
        id: "x",
        coordinates: [
          [0, 0.0005],
          [0.001, 0.0005],
          [0.002, 0.0005],
        ],
      },
      {
        ...w,
        id: "y",
        coordinates: [
          [0.001, 0],
          [0.001, 0.0005],
          [0.001, 0.001],
        ],
      },
    ],
  };
  const walk = {
    ...scenario,
    distance: { mode: "walking" as const, maxSnapM: 20 },
  };
  const topo: WayTopology[] = [
    { wayId: "x", nodeIds: ["a", "middle", "b"] },
    { wayId: "y", nodeIds: ["c", "bridge", "d"], structure: "bridge" },
  ];
  const origin: Coordinate = [0, 0.00058],
    target: Coordinate = [0.001, 0.001];
  function measure(t: WayTopology[]) {
    const c = context(cross, t, walk, new Work()),
      p = c.g.plane.project;
    return {
      distance: c.routes.distances(p(origin), [p(target)])[0],
      network: c.routes.network,
      ambiguous: c.routes.snap(p([0.001, 0.0005])) === null,
    };
  }
  assert.equal(measure([]).network.components, 2);
  assert.equal(measure(topo).distance, Infinity);
  assert.equal(measure(topo).ambiguous, true);
  const connected = measure([
    topo[0],
    { ...topo[1], nodeIds: ["c", "middle", "d"] },
  ]);
  assert.equal(connected.network.components, 1);
  assert.ok(connected.distance > 174 && connected.distance < 177);
  const wc = context(
    cross,
    topo,
    { ...scenario, distance: { mode: "walking", profile: "wheelchair" } },
    new Work(),
  );
  assert.equal(wc.routes.network.status, "unsupported");
});
test("compare returns signed deltas against first input", () => {
  const r = plan({
    version: "2",
    operation: "compare",
    dataset,
    scenario,
    alternatives: [
      { id: "none", layout: [] },
      { id: "one", layout: [{ id: "site", coordinate: [0, 0] }] },
    ],
  });
  assert.ok(r.operation === "compare");
  assert.equal(r.deltas[0].coveragePP, 100);
  assert.equal(r.deltas[0].costTHB, 0.5);
  assert.equal(r.deltas[0].meanDistanceM, null);
});

test("replacement rejects a move that gains less demand than the site would lose", () => {
  const start = { ...observed, lon: 0 },
    data = {
      ...d,
      features: [
        ...dataset.features,
        start,
        {
          id: "less",
          kind: "food" as const,
          source: "demo",
          lon: 0.002,
          lat: 0,
        },
      ],
    };
  const c = context(
    data,
    [],
    {
      ...scenario,
      policy: {
        mode: "relocate",
        budgetTHB: 5,
        relocationCostTHB: 0.2,
        installationCostTHB: 1,
        maxNewBins: 0,
        movableBinIds: [start.id],
      },
    },
    new Work(),
  );
  const out = evaluate(c, generate(c).layout);
  assert.deepEqual(out.layout[0].coordinate, [0, 0]);
  assert.equal(out.costs.relocationTHB, 0);
  assert.equal(out.metrics.improvementPP, 0);
});

test("overlap, exclusive coverage, and unreachable demand retain their denominators", () => {
  const c = context(dataset, [], scenario, new Work()),
    cells = c.model.cells.slice(0, 3);
  c.model = {
    ...c.model,
    cells: cells.map((cell, i) => ({ ...cell, demand: [0.5, 0.3, 0.2][i] })),
    scenarioTotal: 1,
  };
  c.scenario = { ...scenario, coverageRadiusM: 100 };
  c.distances = (b) =>
    b.id === "A" ? [50, 100, Infinity] : [Infinity, 100, Infinity];
  const r = evaluate(c, [
    { id: "A", coordinate: [0, 0] },
    { id: "B", coordinate: [0.002, 0] },
  ]);
  assert.equal(r.metrics.coveragePct, 80);
  assert.equal(r.metrics.reachableDemandPct, 80);
  assert.equal(r.metrics.weightedMeanDistanceM, 68.75);
  assert.equal(r.metrics.overlappingDemand, 0.3);
  assert.deepEqual(
    r.layout.map((b) => b.exclusiveDemand),
    [0.5, 0],
  );
});
