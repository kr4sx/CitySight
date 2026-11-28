import type { BBox, Coordinate } from "../contracts";

export class InputError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function limit(ok: boolean, resource: string) {
  if (!ok) throw new InputError(resource + " limit exceeded", 413);
}
export function inside([x, y]: Coordinate, [w, s, e, n]: BBox) {
  return w <= x && x <= e && s <= y && y <= n;
}
export const distance = (a: Coordinate, b: Coordinate) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);
export function projection([w, s, e, n]: BBox) {
  const dy = (6371008.8 * Math.PI) / 180,
    dx = dy * Math.cos(((s + n) * Math.PI) / 360);
  const project = ([lon, lat]: Coordinate): Coordinate => [
    (lon - w) * dx,
    (lat - s) * dy,
  ];
  const invert = ([x, y]: Coordinate): Coordinate => [w + x / dx, s + y / dy];
  const [width, height] = project([e, n]);
  return { project, invert, width, height };
}
export function nearest(p: Coordinate, a: Coordinate, b: Coordinate) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    len2 = dx * dx + dy * dy;
  const t = len2
    ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2))
    : 0;
  const point: Coordinate = [a[0] + dx * t, a[1] + dy * t];
  return { t, point, d: distance(p, point) };
}
export class Work {
  private counts = { distance: 0, route: 0, search: 0, kernel: 0, sample: 0 };
  // Generation can return the best completed step before consuming the budget
  // needed to exactly evaluate and explain its output.
  get searchNearlySpent() {
    return this.counts.search > 35e6 || this.counts.distance > 8e6 || this.counts.route > 12e6;
  }
  get kernelVisits() {
    return this.counts.kernel;
  }
  add(kind: keyof Work["counts"], n = 1) {
    this.counts[kind] += n;
    limit(
      this.counts[kind] <=
        {
          distance: 10e6,
          route: 14e6,
          search: 40e6,
          kernel: 3e6,
          sample: 250000,
        }[kind],
      kind,
    );
  }
}
