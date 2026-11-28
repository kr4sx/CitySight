import assert from "node:assert/strict";
import { test } from "node:test";
import { markerDiameter } from "../../src/components/planner/marker-size";

test("overview glyphs shrink for crowded layouts and enlarge on inspection", () => {
  const zooms = [11, 12, 13, 14, 15, 16, 17, 18, 19];
  for (const count of [0, 1, 40, 41, 150]) {
    const sizes = zooms.map((z) => markerDiameter(z, count));
    assert.ok(sizes.every((d) => Number.isInteger(d) && d >= 8 && d <= 22));
    assert.deepEqual(
      [...sizes].sort((a, b) => a - b),
      sizes,
    );
    assert.ok(sizes.at(-1)! > sizes[0]);
  }
  assert.ok(markerDiameter(15, 67) < markerDiameter(15, 5));
});
