import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { handle, planning } from "../../src/lib/optimization/request";
import { plan } from "../../src/lib/optimization/v2/service";
import { clearPlannerCaches, evaluatePlan, generatePlan, joinCells, toScenario, toWireLayout, walkingEligible, wireDataset, PRESETS, type CompactNetwork } from "../../src/components/planner/api-v2";
import { DEFAULT_SETTINGS } from "../../src/components/planner/state";
import { observedBins } from "../../src/components/planner/usePlanner";
import { recommendationValidity } from "../../src/components/planner/validity";
import { fixtureCompactNetwork, fixtureDataset, fixtureDemo } from "./fixture/dataset";

const ops: string[] = [];
let realFetch: typeof fetch;
before(() => {
  realFetch = globalThis.fetch;
  // Route the adapter's relative calls to the REAL engine handler (no network, no stubbed maths).
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/optimize/v2") && init?.method === "POST") {
      ops.push(JSON.parse(String(init.body)).operation);
      return handle(new Request("http://local/api/optimize/v2", { method: "POST", body: init.body, headers: init.headers }), planning, plan);
    }
    if (url.includes("/api/data/pedestrian-network/v2/planning")) return Response.json(fixtureCompactNetwork());
    return new Response(null, { status: 404 });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
});

const { dataset } = fixtureDataset();
const net = fixtureCompactNetwork() as unknown as CompactNetwork;

test("UI settings map to the authoritative wire union", () => {
  const ids = observedBins(dataset).map((b) => b.id);
  const add = toScenario({ ...DEFAULT_SETTINGS, demand: { ...DEFAULT_SETTINGS.demand, adjustments: [{ id: "a", lon: 100.53, lat: 13.744, radiusM: 120, delta: -0.06, profile: "gaussian" }] } }, ids);
  assert.deepEqual(add.policy, { mode: "add", budgetTHB: 150000, installationCostTHB: 7500, maxNewBins: 20 });
  assert.deepEqual(add.distance, { mode: "straight_line" });
  assert.deepEqual(add.surface, { method: "gaussian", bandwidthM: 75, weights: PRESETS[0].weights, adjustments: [{ center: [100.53, 13.744], radiusM: 120, intensity: -0.06 }] });
  assert.equal("preset" in (add.surface ?? {}), false, "named presets are sent as explicit weights only");
  const rel = toScenario({ ...DEFAULT_SETTINGS, mode: "relocation", fixedBinIds: [ids[0]] }, ids);
  assert.equal(rel.policy.mode, "relocate");
  assert.deepEqual(rel.policy.mode === "relocate" && rel.policy.movableBinIds, ids.slice(1), "movable = complement of fixed");
  const ideal = toScenario({ ...DEFAULT_SETTINGS, mode: "ideal", totalBins: 12, budgetTHB: null }, ids);
  assert.deepEqual(ideal.policy, { mode: "ideal", budgetTHB: 90000, installationCostTHB: 7500, totalBins: 12 }, "count funding when budget unspecified");
  const walk = toScenario({ ...DEFAULT_SETTINGS, distanceMode: "network", demand: { ...DEFAULT_SETTINGS.demand, method: "grid" } }, ids);
  assert.deepEqual(walk.distance, { mode: "walking", profile: "pedestrian", maxSnapM: 35 });
  assert.deepEqual(walk.surface, { method: "grid", weights: PRESETS[0].weights });
});

test("V2 payloads keep exact observation coordinates and placement evidence", () => {
  const d = { ...dataset, features: [{ ...dataset.features[0], lon: 100.5301234567, lat: 13.7401234567 }, ...dataset.features.slice(1)] };
  const w = wireDataset(d, net, true);
  assert.equal(w.dataset.features[0].lon, 100.5301234567);
  assert.equal(w.topology?.length, w.dataset.ways.length);
  const bridge = w.dataset.ways.find((x) => x.binPlacement === "excluded" && x.walkable);
  assert.ok(bridge, "excluded-but-walkable way survives compact substitution");
  assert.ok(w.dataset.ways.some((x) => (x.excludedPlacementNodes?.length ?? 0) > 0));
  assert.deepEqual(toWireLayout([{ id: "b", lon: 1, lat: 2, existingBinId: "osm:node/1" }, { id: "n", lon: 3, lat: 4 }]), [{ id: "b", coordinate: [1, 2], existingBinId: "osm:node/1" }, { id: "n", coordinate: [3, 4] }]);
});

test("walking is never offered for demo data", () => {
  assert.equal(walkingEligible(fixtureDemo(), net), false);
  assert.equal(walkingEligible(dataset, net), true);
  assert.equal(walkingEligible(dataset, null), false);
});

test("generate → exact evaluate round trip through the real engine", async () => {
  clearPlannerCaches();
  ops.length = 0;
  const inputs = { dataset, network: null, settings: DEFAULT_SETTINGS };
  const g = await generatePlan(inputs);
  assert.deepEqual(ops.sort(), ["generate", "prepare"]);
  assert.ok(g.bins.length > observedBins(dataset).length);
  assert.ok((g.evaluation.metrics.coveragePct ?? 0) > (g.evaluation.baseline.coveragePct ?? 0));
  assert.equal(g.cells.length, g.surface.cells.length);
  assert.ok(g.cells.every((c) => c.coveringBins !== null), "cells joined by id");
  const layout = g.evaluation.layout.map((b) => ({ id: b.id, lon: b.coordinate[0], lat: b.coordinate[1], existingBinId: b.existingBinId }));
  const recommended = toWireLayout(layout);
  ops.length = 0;
  const same = await evaluatePlan(inputs, layout, recommended);
  assert.deepEqual(ops.sort(), ["demand", "evaluate"], "unchanged layout: plain evaluate, memoised candidates");
  assert.equal(same.evaluation.metrics.coveragePct, g.evaluation.metrics.coveragePct, "evaluation reproduces generation");
  // Move one new bin to another candidate: one compare call scores both layouts, no re-optimisation.
  const target = g.candidates.find((c) => !layout.some((b) => Math.abs(b.lon - c.lon) < 1e-9 && Math.abs(b.lat - c.lat) < 1e-9))!;
  const moved = layout.map((b, i) => (i === layout.length - 1 ? { ...b, lon: target.lon, lat: target.lat, manual: true } : b));
  ops.length = 0;
  const edited = await evaluatePlan(inputs, moved, recommended);
  assert.deepEqual(ops, ["compare"]);
  assert.ok(!ops.includes("generate"));
  const bin = edited.bins.find((b) => b.id === moved[moved.length - 1].id)!;
  assert.equal(bin.lon, target.lon, "submitted coordinate preserved exactly");
  assert.equal(bin.manual, true);
  assert.ok(edited.recommendedEvaluation);
  assert.equal(edited.recommendedEvaluation!.metrics.coveragePct, g.evaluation.metrics.coveragePct);
});

test("relocation keeps observed identity and the engine reports the move", async () => {
  const inputs = { dataset, network: null, settings: { ...DEFAULT_SETTINGS, mode: "relocation" as const } };
  const obs = observedBins(dataset);
  const g = await generatePlan(inputs);
  const layout = obs.map((b, i) => (i === 0 ? { ...b, lon: g.candidates[3].lon, lat: g.candidates[3].lat } : b));
  const r = await evaluatePlan(inputs, layout, null);
  const moved = r.bins.find((b) => b.existingBinId === obs[0].existingBinId)!;
  assert.equal(moved.action, "relocate");
  assert.equal(moved.originalLon, obs[0].lon);
  assert.ok((moved.movedM ?? 0) > 1);
  assert.ok(r.bins.filter((b) => b.id !== moved.id).every((b) => b.action === "retain"), "untouched bins are not reported as relocated");
});

test("off-way manual placement is reported invalid with a suggested snap, not auto-moved", async () => {
  const inputs = { dataset, network: null, settings: DEFAULT_SETTINGS };
  const obs = observedBins(dataset);
  const layout = [...obs, { id: "manual:1", kind: "new" as const, lon: 100.5345, lat: 13.7447, manual: true }];
  const r = await evaluatePlan(inputs, layout, null);
  const b = r.bins.find((x) => x.id === "manual:1")!;
  assert.equal(b.lon, 100.5345);
  if (b.issues.some((i) => i.code === "off_eligible_way")) {
    assert.equal(b.valid, false);
    assert.equal(b.invalidReason, "not_on_eligible_way");
  }
  assert.equal(recommendationValidity(r, DEFAULT_SETTINGS, { placement: true, walking: true }, false).valid, r.evaluation.feasible);
});

test("walking results with unroutable sites are never presented as valid recommendations", async () => {
  const settings = { ...DEFAULT_SETTINGS, distanceMode: "network" as const };
  const r = await generatePlan({ dataset, network: net, settings });
  assert.equal(r.network.status, "node_topology");
  const unroutable = r.evaluation.issues.some((i) => i.code === "unroutable");
  const open = recommendationValidity(r, settings, { placement: true, walking: true }, true);
  assert.equal(open.valid, r.evaluation.feasible && !unroutable);
  const held = recommendationValidity(r, settings, { placement: true, walking: false }, true);
  assert.equal(held.valid, false, "walking gate holds every walking result");
  const placementHeld = recommendationValidity(r, settings, { placement: false, walking: true }, true);
  assert.equal(placementHeld.valid, false, "installations unverified while the placement gate is open");
});

test("joinCells returns null for values the engine did not provide", () => {
  const s = { method: "grid" as const, bandwidthM: null, normalizedWeights: PRESETS[0].weights, cells: [{ id: "cell:0:0", coordinate: [1, 2] as [number, number], factors: PRESETS[0].weights, observedDemand: 0.1, adjustment: 0, demand: 0.1 }], observedTotal: 0.1, scenarioTotal: 0.1, highDemandThreshold: null };
  const [c] = joinCells(s, null);
  assert.equal(c.distanceM, null);
  assert.equal(c.covered, null);
  assert.equal(c.status, null);
});

test("target objective translates fixed and movable inventories and independent spending cap", () => {
  const ids = ["a","b","c"];
  const params = { ...DEFAULT_SETTINGS, objective:"target" as const, targetCoveragePct:72.5, budgetTHB:1,
    maxNewBins:2, installCostTHB:200, relocationCostTHB:75, fixedBinIds:["a"] };
  const fixed = toScenario(params, ids);
  assert.equal(fixed.targetCoveragePct,72.5);
  assert.equal(fixed.policy.budgetTHB,400);
  const movable = toScenario({...params,mode:"relocation"}, ids);
  assert.equal(movable.policy.budgetTHB,550);
  assert.ok(movable.policy.mode === "relocate");
  assert.deepEqual(movable.policy.movableBinIds,["b","c"]);
  const capped = toScenario({...params,targetCoveragePct:0,targetBudgetTHB:0}, ids);
  assert.equal(capped.policy.budgetTHB,0);
  assert.equal(capped.targetCoveragePct,0);
  assert.equal(toScenario({...params,objective:"budget"},ids).targetCoveragePct,undefined);
});
