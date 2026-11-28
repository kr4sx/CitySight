import assert from "node:assert/strict";
import test from "node:test";
import type { UrbanDataset } from "../../src/lib/contracts";
import { planning } from "../../src/lib/optimization/request";
import { Work } from "../../src/lib/optimization/spatial";
import { context } from "../../src/lib/optimization/v2/context";
import type { LayoutBin, PlanningScenario, WayTopology } from "../../src/lib/optimization/v2/contracts";
import { evaluate } from "../../src/lib/optimization/v2/layout";
import { plan } from "../../src/lib/optimization/v2/service";
import { dataset } from "./fixture";

const observed = { id: "mapped", kind: "bin" as const, lon: 0.002, lat: 0, source: "demo" };
const inventory = { ...dataset, features: [...dataset.features, observed] };
function scenario(target: number, movable = false, budgetTHB = 2): PlanningScenario {
  const base = { budgetTHB, installationCostTHB: 0.1, maxNewBins: 2 };
  return {
    policy: movable
      ? { ...base, mode: "relocate", relocationCostTHB: 1.01, movableBinIds: [observed.id] }
      : { ...base, mode: "add" },
    coverageRadiusM: 45, targetCoveragePct: target, distance: { mode: "straight_line" },
  };
}
function run(d: UrbanDataset, s: PlanningScenario, topology: WayTopology[] = []) {
  const generated = plan({ operation: "generate", version: "2", dataset: d, scenario: s, topology });
  assert.equal(generated.operation, "generate");
  const result = generated.plan.target!;
  assert.ok(result);
  const exact = evaluate(context(d, topology, s, new Work()), generated.evaluation.layout);
  assert.ok(exact.feasible, JSON.stringify(exact.issues));
  assert.deepEqual(generated.evaluation, exact);
  assert.equal(result.achievedPct, exact.metrics.coveragePct);
  assert.equal(result.totalTHB, exact.costs.totalTHB);
  assert.equal(result.installed + result.relocated + result.retained, exact.layout.length);
  return { result, exact };
}

// Exhaust all observed placements and 0–2 additional distinct sites on this small model.
// Score complete layouts with the exact evaluator, without using generate's search or bounds.
function exhaustive(d: UrbanDataset, s: PlanningScenario) {
  assert.ok(s.policy.mode !== "ideal" && s.policy.maxNewBins <= 2);
  const c = context(d, [], s, new Work());
  const obs = c.g.existing[0];
  const sites = c.g.sites.map((site, i) => ({ id: "proposal:" + i, coordinate: site.coordinate }));
  const placements: LayoutBin[][] = obs ? [[obs]] : [[]];
  if (obs && s.policy.mode === "relocate" && s.policy.movableBinIds.includes(obs.id))
    placements.push(...sites.map(site => [{ ...obs, coordinate: site.coordinate }]));
  let minCount = Infinity, minSpendAtCount = Infinity, independentSpend = Infinity, bestPct = 0;
  let feasible = 0;
  for (const placed of placements) {
    const consider = (adds: LayoutBin[]) => {
      const e = evaluate(c, [...placed, ...adds]);
      if (!e.feasible || e.metrics.coveragePct === null) return;
      ++feasible;
      bestPct = Math.max(bestPct, e.metrics.coveragePct);
      if (e.metrics.coveragePct + 1e-11 < s.targetCoveragePct!) return;
      independentSpend = Math.min(independentSpend, e.costs.totalTHB);
      if (adds.length < minCount) { minCount = adds.length; minSpendAtCount = Infinity; }
      if (adds.length === minCount) minSpendAtCount = Math.min(minSpendAtCount, e.costs.totalTHB);
    };
    consider([]);
    sites.forEach((site,i) => {
      consider([site]);
      sites.slice(i + 1).forEach(other => consider([site, other]));
    });
  }
  return { minCount, minSpendAtCount, independentSpend, bestPct, feasible };
}

test("zero budget and observed baseline stop immediately; no-demand coverage is undefined", () => {
  const d = { ...dataset, features: [...dataset.features, { ...observed, lon: 0 }] };
  const { result } = run(d, scenario(100, false, 0));
  assert.equal(result.status, "met"); assert.equal(result.baselinePct, 100);
  assert.equal(result.retained, 1); assert.equal(result.installed, 0);
  assert.equal(result.totalTHB, 0); assert.equal(result.lowerBoundNewBins, 0);
  const zero = run(dataset, scenario(0)).result;
  assert.equal(zero.status, "met"); assert.equal(zero.baselinePct, 0);
  assert.equal(zero.installed, 0);
  const empty = run({ ...dataset, features: [observed] }, scenario(0)).result;
  assert.equal(empty.status, "undefined"); assert.equal(empty.achievedPct, null);
  assert.equal(empty.baselinePct, null); assert.equal(empty.lowerBoundNewBins, null);
});

test("targets, bounds and expenditure agree with exhaustive feasible layouts on small fixtures", () => {
  for (const target of [0, 50, 85, 100])
    for (const movable of [true, false])
      for (const budget of [0, 0.09, 0.1, 0.3, 1.01, 2]) {
        const s = scenario(target, movable, budget), { result } = run(inventory, s);
        const exact = exhaustive(inventory, s);
        assert.ok(exact.feasible > 0);
        assert.ok(result.achievedPct! <= exact.bestPct + 1e-10);
        if (Number.isFinite(exact.minCount)) {
          assert.equal(result.status, "met");
          assert.ok(result.lowerBoundNewBins! <= exact.minCount);
          assert.equal(result.installed, exact.minCount);
          assert.equal(result.totalTHB, exact.minSpendAtCount);
        } else assert.ok(["infeasible_on_candidates", "heuristic_shortfall"].includes(result.status));
      }
});

test("minimum additional installations and independently cheapest target layout can differ", () => {
  const s = scenario(100, true), { result, exact } = run(inventory, s);
  assert.equal(result.relocated, 1);
  assert.equal(result.installed, 0); assert.equal(result.installationTHB, 0);
  assert.equal(result.relocationTHB, 1.01);
  assert.deepEqual(exact.layout[0].originalCoordinate, [0.002, 0]);
  assert.equal(exact.layout[0].existingBinId, observed.id);
  assert.equal(exhaustive(inventory, s).independentSpend, 0.1);
  assert.deepEqual(result, run(inventory, s).result);
});

test("zero inventory, cost limits and excluded sites yield explicit target outcomes", () => {
  const { result } = run(dataset, scenario(100));
  assert.equal(result.lowerBoundNewBins, 1); assert.equal(result.installed, 1); assert.equal(result.baselinePct, 0);
  assert.equal(run(dataset, scenario(100, false, 0.09)).result.status, "infeasible_on_candidates");
  const s = scenario(100); s.policy = { mode: "add", maxNewBins: 0, installationCostTHB: 1, budgetTHB: 100 };
  assert.equal(run(dataset, s).result.status, "infeasible_on_candidates");
  const blocked: UrbanDataset = { ...dataset, ways: dataset.ways.map(w => ({ ...w, binPlacement: "excluded" })) };
  const excluded = run(blocked, scenario(100)).result;
  assert.equal(excluded.status, "infeasible_on_candidates"); assert.equal(excluded.achievedPct, 0);
});

test("disconnected walking shortfall reports the best layout found; unreachable mass stays in the denominator", () => {
  const xs = [0.0002, 0.0038];
  const d: UrbanDataset = {
    ...dataset, bbox: [0, 0, 0.004, 0.0004],
    ways: xs.map((x,i) => ({ ...dataset.ways[0], id: "island:" + i, coordinates: [[x-0.00018,0.0002],[x+0.00018,0.0002]] })),
    features: [{ ...observed, lon: xs[0], lat: 0.0002 }, ...[0,1,1,1].map((k,i) => ({
      id: "food:" + i, kind: "food" as const, source: "demo", lon: xs[k], lat: 0.0002,
    }))],
  };
  const topology = d.ways.map((w,i) => ({ wayId: w.id, nodeIds: [i+"a",i+"b"] }));
  const s = scenario(100,true);
  s.distance = { mode: "walking", maxSnapM: 35 };
  s.coverageRadiusM = 60;
  s.policy = { mode: "relocate", budgetTHB: 1, installationCostTHB: 1, relocationCostTHB: 0.13, maxNewBins: 0, movableBinIds: [observed.id] };
  const { result, exact } = run(d,s,topology);
  assert.equal(result.status, "heuristic_shortfall");
  assert.ok(Math.abs(result.achievedPct! - 75) < 1e-10);
  assert.ok(Math.abs(result.baselinePct! - 25) < 1e-10);
  assert.ok(exact.cells.some(v => v.status === "unreachable"));
  const unreachable = { ...d, ways: d.ways.slice(0,1) };
  assert.equal(run(unreachable,s,topology.slice(0,1)).result.status,"infeasible_on_candidates");
  assert.equal(run({ ...d, ways: [] },s).result.status,"undefined");
});

test("positive tiny brush demand cannot be rounded into a satisfied target with no bins", () => {
  const s = scenario(100);
  s.surface = { method: "grid", adjustments: [{ center: [0.00022,0.00022], radiusM: 25, intensity: 1e-14 }] };
  const tiny = run({ ...dataset, features: [] }, s).result;
  assert.equal(tiny.installed, 1); assert.equal(tiny.status, "met");
  const subnormal = run(dataset, scenario(Number.MIN_VALUE)).result;
  assert.equal(subnormal.installed, 1); assert.equal(subnormal.status, "met");
});

test("target API rejects values outside the percent range and combining target mode with ideal regression mode", () => {
  for (const target of [-1,101,"50"])
    assert.equal(planning.safeParse({ version: "2", operation: "generate", dataset, scenario: { ...scenario(50), targetCoveragePct: target } }).success,false);
  assert.equal(planning.safeParse({ version: "2", operation: "generate", dataset, scenario: { ...scenario(40), policy: { mode:"ideal", totalBins:1, budgetTHB:100, installationCostTHB:50 } } }).success,false);
});

test("sampled multi-cell layouts respect exhaustive bounds across Bangkok projections", () => {
  for (const [west,south] of [[100.530,13.740],[100.613,13.820],[100.444,13.675]]) {
    const d: UrbanDataset = {
      ...dataset, bbox: [west,south,west+0.002,south+0.001],
      features: [1,1,1,3,3,5,7].map((k,i) => ({
        id: "food:" + i, kind: "food", source: "demo", lon: west+k*0.00025, lat: south+0.0002,
      })),
      ways: [{ ...dataset.ways[0], coordinates: [[west,south+0.0002],[west+0.002,south+0.0002]] }],
    };
    d.features.push({ ...observed, lon:west+0.001, lat:south+0.0002 });
    for (const movable of [false,true]) for (const t of [30,60,90,100]) {
      const s = scenario(t,movable);
      s.coverageRadiusM=40;
      const reference = exhaustive(d,s), {result} = run(d,s);
      assert.ok(result.achievedPct! <= reference.bestPct + 1e-10);
      assert.ok(result.lowerBoundNewBins! <= reference.minCount);
      if (result.status === "met") {
        assert.ok(result.installed >= reference.minCount);
        if (result.installed === reference.minCount) assert.ok(result.totalTHB >= reference.minSpendAtCount);
      }
      if (result.status === "infeasible_on_candidates") assert.equal(reference.minCount, Infinity);
    }
  }
});

test("the public planner schema accepts a distinct upstream snapshot timestamp", () => {
  const d = { ...dataset, sources: dataset.sources.map(s => ({ ...s, upstreamTimestamp: "2026-02-01T08:00:00+07:00" })) };
  const r = { operation: "generate", version: "2", dataset: d, scenario: scenario(50) };
  assert.equal(planning.safeParse(r).success, true);
  d.sources[0].upstreamTimestamp = "missing";
  assert.equal(planning.safeParse(r).success, false);
});
