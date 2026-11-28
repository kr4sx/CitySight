import test from "node:test";
import assert from "node:assert/strict";
import { dataset } from "./fixture";
import { surface, weights } from "../../src/lib/optimization/v2/surface";
import { projection } from "../../src/lib/optimization/spatial";
test("grid includes the clipped east/north edge and reproduces capped, decayed demand", () => {
  const s = surface(dataset),
    p = projection(dataset.bbox);
  assert.equal(s.cells.length, 15);
  assert.equal(s.cells.at(-1)?.id, "cell:4:2");
  assert.deepEqual(p.invert(p.project([0.001, 0.0005])), [0.001, 0.0005]);
  assert.ok(Math.abs(s.observedTotal - (0.25 + (0.4 * 0.2) / 3)) < 1e-12);
});
test("Gaussian conserves mass for observations exactly at the corner", () => {
  for (const bandwidthM of [15, 75, 300]) {
    const g = surface(dataset, { method: "gaussian", bandwidthM });
    assert.ok(
      Math.abs(g.observedTotal - surface(dataset).observedTotal) < 1e-12,
    );
  }
});
test("weights support zero, extreme values and missing sources", () => {
  assert.equal(
    surface({
      ...dataset,
      sources: [{ ...dataset.sources[0], status: "unavailable" }],
    }).observedTotal,
    0,
  );
  assert.equal(
    weights({
      weights: {
        food: 1e308,
        retail: 0,
        complaint: 1e308,
        transit: 0,
        market: 0,
      },
    }).food,
    0.5,
  );
  assert.equal(
    surface(dataset, {
      weights: { food: 0, retail: 0, complaint: 0, transit: 0, market: 0 },
    }).highDemandThreshold,
    null,
  );
});
test("signed brush conserves observations and reports clamped reduction", () => {
  const s = surface(dataset),
    center = s.cells[0].coordinate;
  for (const intensity of [0.06, -1]) {
    const result = surface(dataset, {
      adjustments: [{ center, intensity, radiusM: 15 }],
    });
    assert.equal(result.observedTotal, s.observedTotal);
    assert.equal(
      result.cells[0].demand,
      Math.max(0, s.observedTotal + intensity),
    );
  }
});
