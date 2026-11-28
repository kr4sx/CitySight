import test from "node:test";
import assert from "node:assert/strict";
import { buildLattice, catmullRom, colourise, heatKey, interpolate, percentileScale, rampLUT, PAD, type HeatCell } from "../../src/components/map/heatmap";
import { surface } from "../../src/lib/optimization/v2/surface";
import { fixtureDataset } from "./fixture/dataset";

/** A regular lattice whose last column/row are clipped (centres pulled inward), like the engine grid. */
function grid(cols: number, rows: number, f: (c: number, r: number) => number): HeatCell[] {
  const out: HeatCell[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const lon = 100 + 0.0005 * c - (c === cols - 1 ? 0.0001 : 0);
      const lat = 13 + 0.00045 * r - (r === rows - 1 ? 0.0001 : 0);
      out.push({ id: `cell:${c}:${r}`, lon, lat, value: f(c, r) });
    }
  return out;
}

test("Catmull–Rom is clamped between neighbouring samples", () => {
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const v = catmullRom(0, 1, 0, 0, t);
    assert.ok(v >= 0 && v <= 1);
  }
  assert.equal(catmullRom(5, 1, 1, 5, 0.5), 1); // overshoot below a plateau is clamped
  assert.equal(catmullRom(0, 2, 4, 6, 0), 2);
  assert.equal(catmullRom(0, 2, 4, 6, 1), 4);
});

test("lattice uses interior spacing, north-up rows and 2-cell zero padding", () => {
  const l = buildLattice(grid(6, 5, (c, r) => c + 10 * r))!;
  assert.ok(l);
  assert.equal(l.width, 6 + 2 * PAD);
  assert.equal(l.height, 5 + 2 * PAD);
  assert.ok(Math.abs(l.dx - 0.0005) < 1e-12 && Math.abs(l.dy - 0.00045) < 1e-12);
  // Row 0 of the raster is the northernmost padded row; cell (0, rows-1) sits at y = PAD.
  assert.equal(l.values[PAD * l.width + PAD], 40);
  assert.equal(l.values[(l.height - 1 - PAD) * l.width + PAD], 0);
  assert.equal(l.values[0], 0);
  const [nw, ne, se, sw] = l.corners;
  assert.ok(nw[0] < ne[0] && sw[1] < nw[1] && se[0] === ne[0] && se[1] === sw[1]);
  assert.ok(Math.abs(nw[0] - (100 - PAD * 0.0005 - 0.00025)) < 1e-12);
});

test("missing or degenerate lattices produce no raster", () => {
  assert.equal(buildLattice([]), null);
  assert.equal(buildLattice([{ id: "x", lon: 0, lat: 0, value: 1 }, { id: "y", lon: 1, lat: 1, value: 1 }]), null);
  assert.equal(buildLattice(grid(1, 6, () => 1)), null);
});

test("interpolation reproduces cell values at centres and creates no new extrema", () => {
  const cells = grid(8, 7, (c, r) => Math.max(0, Math.sin(c) * Math.cos(r / 2)));
  const l = buildLattice(cells)!;
  const k = 5; // odd k puts a pixel exactly on each sample centre
  const f = interpolate(l, k);
  let max = -Infinity, min = Infinity;
  for (const v of f.data) {
    max = Math.max(max, v);
    min = Math.min(min, v);
  }
  const inMax = Math.max(...l.values), inMin = Math.min(...l.values);
  assert.ok(max <= inMax + 1e-6 && min >= inMin - 1e-6, "no overshoot");
  for (let y = 0; y < l.height; y++)
    for (let x = 0; x < l.width; x++) {
      const px = x * k + (k - 1) / 2, py = y * k + (k - 1) / 2;
      assert.ok(Math.abs(f.data[py * f.width + px] - l.values[y * l.width + x]) < 1e-5);
    }
});

test("the engine's own Gaussian surface is rendered without a second smoothing pass", () => {
  const { dataset } = fixtureDataset();
  const s = surface(dataset, { method: "gaussian", bandwidthM: 75 });
  const cells = s.cells.map((c) => ({ id: c.id, lon: c.coordinate[0], lat: c.coordinate[1], value: c.demand }));
  const l = buildLattice(cells)!;
  const f = interpolate(l);
  const engineMax = Math.max(...cells.map((c) => c.value));
  const rasterMax = f.data.reduce((a, b) => Math.max(a, b), 0);
  assert.ok(rasterMax <= engineMax + 1e-6, "raster never exceeds engine maximum");
  assert.ok(rasterMax > engineMax * 0.95, "peak preserved (no blur)");
  assert.equal(heatKey(cells, 0.2, "light"), heatKey(cells.map((c) => ({ ...c })), 0.2, "light"), "camera-independent cache key");
  assert.notEqual(heatKey(cells, 0.2, "light"), heatKey(cells.map(c => ({ ...c, lon: c.lon + 0.01 })), 0.2, "light"), "the same demand pattern in another neighbourhood has different image coordinates");
});

test("colour ramp fades to transparency at low demand and caps alpha", () => {
  const lut = rampLUT("light");
  assert.equal(lut[3], 0);
  assert.equal(lut[Math.floor(0.05 * 255) * 4 + 3], 0);
  assert.equal(lut[255 * 4 + 3], Math.round(0.86 * 255));
  assert.deepEqual([...lut.slice(255 * 4, 255 * 4 + 3)], [142, 14, 24]);
  const dark = rampLUT("dark");
  assert.ok(dark[128 * 4 + 3] > lut[128 * 4 + 3], "dark/focus lifts alpha with identical hue");
  assert.deepEqual([...dark.slice(128 * 4, 128 * 4 + 3)], [...lut.slice(128 * 4, 128 * 4 + 3)]);
  const px = colourise({ width: 2, height: 1, data: new Float32Array([0, 10]) }, 5, "light");
  assert.equal(px[3], 0);
  assert.equal(px[7], Math.round(0.86 * 255));
});

test("99.5th percentile scale uses the zero-based floor index of positive values", () => {
  const vals = Array.from({ length: 1000 }, (_, i) => i + 1);
  assert.equal(percentileScale(vals), vals[995]);
  assert.equal(percentileScale([0, 0, 3]), 3);
  assert.equal(percentileScale([0, 0]), null);
});
