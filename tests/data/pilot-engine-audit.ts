import assert from "node:assert/strict";
import type { UrbanDataset } from "../../src/lib/contracts";
import type { PedestrianSnapshot } from "../../src/lib/data/pedestrian/contract";
import { attachNetwork } from "../../src/lib/data/pedestrian/planning";
import { handle, planning } from "../../src/lib/optimization/request";
import { plan } from "../../src/lib/optimization/v2/service";
import type {
  PlanningRequest,
  PlanningResponse,
  PlanningScenario,
} from "../../src/lib/optimization/v2/contracts";

export async function auditPilotEngine(
  data: UrbanDataset,
  raw: PedestrianSnapshot,
  origin?: string,
) {
  const url = new URL("/api/optimize/v2", origin ?? "http://localhost");
  async function post(payload: PlanningRequest): Promise<PlanningResponse> {
    const body = JSON.stringify(payload),
      start = performance.now();
    const req = new Request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(120000),
    });
    const response = origin
      ? await fetch(req)
      : await handle(req, planning, plan);
    const reply = await response.text();
    console.log(
      JSON.stringify({
        transport: origin ? "HTTP" : "local handler",
        operation: payload.operation,
        requestBytes: Buffer.byteLength(body),
        responseBytes: Buffer.byteLength(reply),
        elapsedMs: Math.round(performance.now() - start),
        status: response.status,
      }),
    );
    assert.equal(response.status, 200, payload.operation + " failed");
    return JSON.parse(reply);
  }
  const input = attachNetwork(data, raw);
  const scenario: PlanningScenario = {
    distance: { mode: "walking", maxSnapM: 35 },
    surface: { method: "gaussian", bandwidthM: 75 },
    coverageRadiusM: 150,
    policy: {
      mode: "add",
      maxNewBins: 8,
      installationCostTHB: 7500,
      budgetTHB: 60000,
    },
  };
  const grid = await post({
    version: "2",
    operation: "demand",
    dataset: { ...data, ways: [] },
    surface: { method: "grid" },
  });
  const prepared = await post({
    version: "2",
    operation: "prepare",
    ...input,
    scenario,
  });
  assert.ok(grid.operation === "demand" && prepared.operation === "prepare");
  const difference =
    prepared.surface.observedTotal - grid.surface.observedTotal;
  assert.ok(
    Math.abs(difference) < 1e-9 * Math.max(1, grid.surface.observedTotal),
  );
  console.log(
    JSON.stringify({
      network: prepared.network,
      candidates: prepared.candidates.length,
      observedDemand: prepared.surface.observedTotal,
      massDifference: difference,
    }),
  );
  const generated = await post({
    version: "2",
    operation: "generate",
    ...input,
    scenario,
  });
  assert.ok(
    generated.operation === "generate" && generated.evaluation.feasible,
  );
  const layout = generated.evaluation.layout.map(
    ({ id, coordinate, existingBinId }) => ({ id, coordinate, existingBinId }),
  );
  const checked = await post({
    version: "2",
    operation: "evaluate",
    ...input,
    scenario,
    layout,
  });
  assert.ok(checked.operation === "evaluate");
  assert.deepEqual(generated.evaluation, checked.evaluation);
  console.log(
    JSON.stringify({
      metrics: checked.evaluation.metrics,
      costs: checked.evaluation.costs,
      stopReason: generated.plan.stopReason,
    }),
  );
}
