import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_BBOX } from "../../src/lib/contracts";
import { BANGKOK_EXTENT } from "../../src/lib/study-area";
import {
  rectangleBetween,
  rectangleCorners,
  rectangleError,
  rectangleMetrics,
} from "../../src/components/map/study-rectangle";

test("dragging any diagonal produces the same WGS84 rectangle", () => {
  const c = rectangleCorners(DEFAULT_BBOX);
  for (let i = 0; i < 4; i++)
    assert.deepEqual(rectangleBetween(c[i], c[(i + 2) % 4]), DEFAULT_BBOX);
  assert.equal(rectangleError(DEFAULT_BBOX), null);
});
test("rectangle validation covers navigation extremes, size, reversed and incomplete inputs", () => {
  const [w, s, e, n] = BANGKOK_EXTENT;
  assert.equal(rectangleError([w, s, w + 0.02, s + 0.02]), null);
  assert.equal(rectangleError([e - 0.02, n - 0.02, e, n]), null);
  assert.match(rectangleError([w - 0.0001, s, w + 0.01, s + 0.01])!, /inside/);
  assert.match(rectangleError([w, s, w + 0.0201, s + 0.01])!, /Reduce/);
  assert.match(rectangleError([w, s, w, s + 0.01])!, /below/);
  assert.match(rectangleError([NaN, s, e, n])!, /all four/);
});
test("width uses local Bangkok latitude and height is independent of longitude", () => {
  const south = rectangleMetrics([100.33, 13.5, 100.34, 13.51]);
  const north = rectangleMetrics([100.85, 13.94, 100.86, 13.95]);
  assert.ok(
    north.width > 1060 && north.width < south.width && south.width < 1090,
  );
  assert.ok(Math.abs(north.height - south.height) < 1e-5);
  assert.ok(north.height > 1110 && north.height < 1113);
  assert.ok(
    Math.abs(north.squareKm - (north.width * north.height) / 1e6) < 1e-9,
  );
});
