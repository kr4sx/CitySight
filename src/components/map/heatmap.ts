/**
 * Continuous demand image: interpolates an ALREADY COMPUTED engine surface into one
 * georeferenced north-up raster. No kernel is applied here — the engine's Gaussian
 * (or grid) values are the only smoothing. Clamped Catmull–Rom never creates values
 * outside the range of the two neighbouring samples, so no artificial hotspots appear.
 */
import type { Coordinate } from "@/lib/contracts";

export interface HeatCell {
  id: string;
  lon: number;
  lat: number;
  value: number;
}
export interface Lattice {
  /** Padded dimensions (2 zero cells on every side). */
  width: number;
  height: number;
  /** Row-major, row 0 is the northernmost padded row. */
  values: Float32Array;
  /** NW, NE, SE, SW — half a cell beyond the outermost padded centres. */
  corners: [Coordinate, Coordinate, Coordinate, Coordinate];
  dx: number;
  dy: number;
  /** Centre of padded sample (x, y). */
  centre: (x: number, y: number) => Coordinate;
}
export const PAD = 2;

export function parseCellId(id: string): [number, number] | null {
  const m = /^cell:(-?\d+):(-?\d+)$/.exec(id);
  return m ? [Number(m[1]), Number(m[2])] : null;
}
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function buildLattice(cells: HeatCell[]): Lattice | null {
  const parsed = cells.flatMap((c) => {
    const ij = parseCellId(c.id);
    return ij && Number.isFinite(c.lon) && Number.isFinite(c.lat) && Number.isFinite(c.value) ? [{ c: ij[0], r: ij[1], cell: c }] : [];
  });
  if (parsed.length < 4) return null;
  let cmin = Infinity, cmax = -Infinity, rmin = Infinity, rmax = -Infinity;
  for (const p of parsed) {
    cmin = Math.min(cmin, p.c); cmax = Math.max(cmax, p.c);
    rmin = Math.min(rmin, p.r); rmax = Math.max(rmax, p.r);
  }
  if (cmax - cmin < 1 || rmax - rmin < 1) return null;
  const at = new Map(parsed.map((p) => [p.c + ":" + p.r, p]));
  const interiorC = (c: number) => c > cmin && c < cmax;
  const interiorR = (r: number) => r > rmin && r < rmax;
  // Spacing from adjacent interior centres (boundary cells may be clipped).
  const spacing = (strict: boolean) => {
    const dxs: number[] = [], dys: number[] = [];
    for (const p of parsed) {
      const e = at.get(p.c + 1 + ":" + p.r);
      if (e && (!strict || (interiorC(p.c) && interiorC(p.c + 1)))) dxs.push(e.cell.lon - p.cell.lon);
      const n = at.get(p.c + ":" + (p.r + 1));
      if (n && (!strict || (interiorR(p.r) && interiorR(p.r + 1)))) dys.push(n.cell.lat - p.cell.lat);
    }
    return [median(dxs), median(dys)];
  };
  let [dx, dy] = spacing(true);
  if (!(dx > 0) || !(dy > 0)) [dx, dy] = spacing(false);
  if (!(dx > 0) || !(dy > 0)) return null;
  const interior = parsed.filter((p) => interiorC(p.c) && interiorR(p.r));
  const ref = interior.length ? interior : parsed;
  const lon0 = median(ref.map((p) => p.cell.lon - (p.c - cmin) * dx));
  const lat0 = median(ref.map((p) => p.cell.lat - (p.r - rmin) * dy));
  const width = cmax - cmin + 1 + 2 * PAD, height = rmax - rmin + 1 + 2 * PAD;
  const values = new Float32Array(width * height);
  for (const p of parsed) values[(rmax - p.r + PAD) * width + (p.c - cmin + PAD)] = Math.max(0, p.cell.value);
  const centre = (x: number, y: number): Coordinate => [lon0 + (x - PAD) * dx, lat0 + (rmax - rmin - (y - PAD)) * dy];
  const nw = centre(0, 0), se = centre(width - 1, height - 1);
  const west = nw[0] - dx / 2, north = nw[1] + dy / 2, east = se[0] + dx / 2, south = se[1] - dy / 2;
  return { width, height, values, dx, dy, centre, corners: [[west, north], [east, north], [east, south], [west, south]] };
}

/** Clamped Catmull–Rom between p1 and p2 at t∈[0,1]. */
export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t, t3 = t2 * t;
  const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  const lo = p1 < p2 ? p1 : p2, hi = p1 < p2 ? p2 : p1;
  return v < lo ? lo : v > hi ? hi : v;
}
export const upsampleFactor = (l: Pick<Lattice, "width" | "height">) => Math.max(4, Math.min(16, Math.floor(1400 / Math.max(l.width, l.height))));

/** Separable interpolation to a (width·k)×(height·k) Float32 field, pixel-centre aligned. */
export function interpolate(l: Lattice, k = upsampleFactor(l)) {
  const W = l.width, H = l.height, OW = W * k, OH = H * k;
  const taps = (n: number, out: number) => {
    const idx = new Int32Array(out * 4), ts = new Float32Array(out);
    for (let p = 0; p < out; p++) {
      const g = (p + 0.5) / k - 0.5, i = Math.floor(g);
      ts[p] = g - i;
      for (let j = 0; j < 4; j++) idx[p * 4 + j] = Math.min(n - 1, Math.max(0, i - 1 + j));
    }
    return { idx, ts };
  };
  const X = taps(W, OW), Y = taps(H, OH);
  const tmp = new Float32Array(OW * H);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < OW; x++) {
      const b = x * 4;
      tmp[y * OW + x] = catmullRom(l.values[row + X.idx[b]], l.values[row + X.idx[b + 1]], l.values[row + X.idx[b + 2]], l.values[row + X.idx[b + 3]], X.ts[x]);
    }
  }
  const out = new Float32Array(OW * OH);
  for (let y = 0; y < OH; y++) {
    const b = y * 4, r0 = Y.idx[b] * OW, r1 = Y.idx[b + 1] * OW, r2 = Y.idx[b + 2] * OW, r3 = Y.idx[b + 3] * OW, t = Y.ts[y];
    for (let x = 0; x < OW; x++) out[y * OW + x] = catmullRom(tmp[r0 + x], tmp[r1 + x], tmp[r2 + x], tmp[r3 + x], t);
  }
  return { width: OW, height: OH, k, data: out };
}

/** Colour ramp stops: fraction → [r, g, b, alpha 0–1]. */
export const RAMP: [number, [number, number, number, number]][] = [
  [0, [255, 234, 140, 0]],
  [0.05, [255, 234, 140, 0]],
  [0.14, [255, 226, 118, 0.3]],
  [0.28, [252, 198, 74, 0.52]],
  [0.44, [246, 152, 46, 0.66]],
  [0.62, [232, 94, 38, 0.76]],
  [0.8, [204, 42, 32, 0.82]],
  [1, [142, 14, 24, 0.86]],
];
export type HeatTone = "light" | "dark";
const luts = new Map<HeatTone, Uint8ClampedArray>();
export function rampLUT(tone: HeatTone = "light"): Uint8ClampedArray {
  const cached = luts.get(tone);
  if (cached) return cached;
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const f = i / 255;
    let j = 0;
    while (j < RAMP.length - 2 && f > RAMP[j + 1][0]) j++;
    const [fa, a] = RAMP[j], [fb, b] = RAMP[j + 1];
    const u = fb > fa ? Math.min(1, Math.max(0, (f - fa) / (fb - fa))) : 0, s = u * u * (3 - 2 * u);
    for (let c = 0; c < 3; c++) lut[i * 4 + c] = Math.round(a[c] + (b[c] - a[c]) * s);
    let alpha = a[3] + (b[3] - a[3]) * s;
    if (tone === "dark") alpha = Math.pow(alpha, 0.8);
    lut[i * 4 + 3] = Math.round(alpha * 255);
  }
  luts.set(tone, lut);
  return lut;
}
export function rampCss(tone: HeatTone = "light", stops = 12): string {
  const lut = rampLUT(tone);
  const parts: string[] = [];
  for (let s = 0; s <= stops; s++) {
    const i = Math.round((255 * s) / stops);
    parts.push(`rgba(${lut[i * 4]},${lut[i * 4 + 1]},${lut[i * 4 + 2]},${(lut[i * 4 + 3] / 255).toFixed(3)}) ${((100 * s) / stops).toFixed(1)}%`);
  }
  return `linear-gradient(90deg, ${parts.join(", ")})`;
}

/** Standalone-map scale: 99.5th percentile of positive values (zero-based floor index, capped). */
export function percentileScale(values: number[], q = 0.995): number | null {
  const pos = values.filter((v) => v > 0 && Number.isFinite(v)).sort((a, b) => a - b);
  if (!pos.length) return null;
  return pos[Math.min(pos.length - 1, Math.floor(q * pos.length))];
}
export function maxScale(values: number[]): number | null {
  let m = 0;
  for (const v of values) if (Number.isFinite(v) && v > m) m = v;
  return m > 0 ? m : null;
}

export function colourise(field: { width: number; height: number; data: Float32Array }, scale: number, tone: HeatTone): Uint8ClampedArray {
  const lut = rampLUT(tone), px = new Uint8ClampedArray(field.width * field.height * 4);
  const inv = scale > 0 ? 1 / scale : 0;
  for (let i = 0; i < field.data.length; i++) {
    const f = Math.min(1, Math.max(0, field.data[i] * inv)), j = Math.round(f * 255) * 4;
    px[i * 4] = lut[j]; px[i * 4 + 1] = lut[j + 1]; px[i * 4 + 2] = lut[j + 2]; px[i * 4 + 3] = lut[j + 3];
  }
  return px;
}

/** FNV-1a over cell identity, scores quantised to 1e-6, scale and tone. */
export function heatKey(cells: HeatCell[], scale: number, tone: HeatTone): string {
  let h = 0x811c9dc5;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  for (const c of cells) mix(c.id + "=" + Math.round(c.value * 1e6) + ";");
  mix(`|${Math.round(scale * 1e6)}|${tone}`);
  return `${cells.length}:${h.toString(16)}`;
}

export interface HeatImage {
  key: string;
  url: string;
  coordinates: [Coordinate, Coordinate, Coordinate, Coordinate];
  width: number;
  height: number;
}
const imageCache = new Map<string, HeatImage>();
const CACHE_LIMIT = 24;
/** Browser only. Returns a cached PNG data URL + corners; null for a missing/degenerate lattice. */
export function renderHeatImage(cells: HeatCell[], scale: number | null, tone: HeatTone): HeatImage | null {
  if (!scale || !(scale > 0) || typeof document === "undefined") return null;
  const key = heatKey(cells, scale, tone);
  const hit = imageCache.get(key);
  if (hit) {
    imageCache.delete(key);
    imageCache.set(key, hit);
    return hit;
  }
  const lattice = buildLattice(cells);
  if (!lattice) return null;
  const field = interpolate(lattice);
  const canvas = document.createElement("canvas");
  canvas.width = field.width;
  canvas.height = field.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(field.width, field.height);
  img.data.set(colourise(field, scale, tone));
  ctx.putImageData(img, 0, 0);
  const out: HeatImage = { key, url: canvas.toDataURL("image/png"), coordinates: lattice.corners, width: field.width, height: field.height };
  imageCache.set(key, out);
  while (imageCache.size > CACHE_LIMIT) imageCache.delete(imageCache.keys().next().value as string);
  return out;
}
