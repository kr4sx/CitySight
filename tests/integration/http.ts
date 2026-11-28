// Run against a local or authorised deployment. This suite sends only synthetic model inputs.
import assert from "node:assert/strict";
import { dataset } from "../optimization/fixture";
import type { PlanningScenario } from "../../src/lib/optimization/v2/contracts";
const base = new URL(process.argv[2] ?? "http://127.0.0.1:3100");
const scenario: PlanningScenario = {
  distance: { mode: "straight_line" },
  policy: {
    mode: "add",
    budgetTHB: 100,
    installationCostTHB: 50,
    maxNewBins: 2,
  },
  coverageRadiusM: 50,
};
async function run() {
  async function post(path: string, body: unknown, expected = 200) {
    const r = await fetch(new URL(path, base), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
    });
    assert.equal(r.status, expected);
    return r.json();
  }
  const classic = await post("/api/optimize", {
    dataset,
    settings: {
      budgetTHB: 100,
      costPerBinTHB: 50,
      maxNewBins: 2,
      coverageRadiusM: 50,
    },
  });
  assert.equal(classic.modelVersion, "1.0.0");
  assert.equal(classic.recommendations.length, 1);
  const v2 = (operation: string, extra: object = {}) =>
    post("/api/optimize/v2", { version: "2", operation, dataset, ...extra });
  const demand = await v2("demand");
  assert.ok(demand.surface.observedTotal > 0);
  const prep = await v2("prepare", { scenario });
  assert.ok(prep.candidates.length > 0);
  const gen = await v2("generate", { scenario });
  assert.equal(gen.evaluation.metrics.coveragePct, 100);
  const layout = [{ id: "dragged", coordinate: [0.001, 0.0007] }],
    edited = await v2("evaluate", { scenario, layout });
  assert.equal(edited.evaluation.feasible, false);
  assert.deepEqual(
    edited.evaluation.layout[0].coordinate,
    layout[0].coordinate,
  );
  const comp = await v2("compare", {
    scenario,
    alternatives: [
      { id: "empty", layout: [] },
      { id: "edit", layout },
    ],
  });
  assert.equal(comp.deltas[0].costTHB, 50);
  const bad = await post("/api/optimize/v2", { version: "3" }, 400);
  assert.equal(typeof bad.error, "string");
  const wrong = await fetch(new URL("/api/optimize/v2", base));
  assert.equal(wrong.status, 405);
  console.log(
    "Passed V1, five V2 operations, invalid-envelope and method checks.",
  );
}
void run();
