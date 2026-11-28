import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BBOX, type UrbanDataset } from "../../src/lib/contracts";
import type { PlanningRequest } from "../../src/lib/optimization/v2/contracts";

test("a V1 pilot dataset is directly usable in a V2 demand request", () => {
  const dataset: UrbanDataset = {
    schemaVersion: "1",
    mode: "demo",
    areaLabel: "Contract fixture",
    bbox: DEFAULT_BBOX,
    generatedAt: "2026-01-01T00:00:00Z",
    features: [],
    ways: [],
    sources: [],
    warnings: [],
  };
  const request: PlanningRequest = {
    version: "2",
    operation: "demand",
    dataset,
  };
  assert.deepEqual(
    JSON.parse(JSON.stringify(request)).dataset.bbox,
    [100.527, 13.738, 100.542, 13.751],
  );
});
