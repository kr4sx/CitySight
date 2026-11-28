import test from "node:test";
import assert from "node:assert/strict";
import { cachedSurface } from "../../src/lib/optimization/v2/cache";
import { Work } from "../../src/lib/optimization/spatial";
import { dataset } from "./fixture";
test("same-sized datasets with distinct content do not collide and warm/cold work limits agree", () => {
  const opts = { method: "gaussian" as const },
    cold = new Work(),
    warm = new Work();
  const first = cachedSurface(dataset, opts, cold),
    expected = first.cells[0].demand;
  first.cells[0].demand = 999;
  assert.equal(cachedSurface(dataset, opts, warm).cells[0].demand, expected);
  assert.equal(warm.kernelVisits, cold.kernelVisits);
  const altered = {
    ...dataset,
    features: dataset.features.map((f) => ({ ...f, lon: 0.0015 })),
  };
  assert.notEqual(
    cachedSurface(altered, opts, new Work()).cells[0].demand,
    expected,
  );
});
