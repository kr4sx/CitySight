import type { Coordinate, UrbanDataset } from "../../contracts";
import { projection, Work, distance, limit, nearest } from "../spatial";
import type { CandidateSite, WayTopology } from "./contracts";
export type Point = Coordinate;
export type ScreenedStreet = { wayId: string; highway: string };
export type Segment = { a: Point; b: Point };
export const siteClasses = new Set([
  "footway",
  "pedestrian",
  "path",
  "living_street",
  "residential",
]);
export function clip(
  { a, b }: Segment,
  width: number,
  height: number,
  margin = 0,
): Segment | null {
  let lo = 0,
    hi = 1;
  for (const axis of [0, 1]) {
    const d = b[axis] - a[axis],
      upper = (axis === 0 ? width : height) + margin;
    if (!d) {
      if (a[axis] < -margin || a[axis] > upper) return null;
      continue;
    }
    const t0 = (-margin - a[axis]) / d,
      t1 = (upper - a[axis]) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  if (lo >= hi) return null;
  const at = (t: number): Point => [
    a[0] + t * (b[0] - a[0]),
    a[1] + t * (b[1] - a[1]),
  ];
  return { a: at(lo), b: at(hi) };
}
export class Buckets<T> {
  private buckets = new Map<string, T[]>();
  constructor(private size: number) {}
  insert(a: Point, b: Point, item: T) {
    for (
      let x = Math.floor(a[0] / this.size);
      x <= Math.floor(b[0] / this.size);
      x++
    )
      for (
        let y = Math.floor(a[1] / this.size);
        y <= Math.floor(b[1] / this.size);
        y++
      ) {
        const key = x + "," + y,
          bucket = this.buckets.get(key);
        if (bucket) bucket.push(item);
        else this.buckets.set(key, [item]);
      }
  }
  query(p: Point, r: number) {
    const out = new Set<T>();
    for (
      let x = Math.floor((p[0] - r) / this.size);
      x <= Math.floor((p[0] + r) / this.size);
      x++
    )
      for (
        let y = Math.floor((p[1] - r) / this.size);
        y <= Math.floor((p[1] + r) / this.size);
        y++
      )
        for (const item of this.buckets.get(x + "," + y) ?? []) out.add(item);
    return out;
  }
}
export function indexSegment<T extends Segment>(
  buckets: Buckets<T>,
  s: T,
  p: ReturnType<typeof projection>,
  work: Work,
) {
  const c = clip(s, p.width, p.height, 65);
  if (!c) return;
  const n = Math.max(1, Math.ceil(distance(c.a, c.b) / 90));
  work.add("search", n);
  for (let i = 0; i < n; i++) {
    const point = (t: number): Point => [
      c.a[0] + (c.b[0] - c.a[0]) * t,
      c.a[1] + (c.b[1] - c.a[1]) * t,
    ];
    const a = point(i / n),
      b = point((i + 1) / n);
    buckets.insert(
      [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
      [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
      s,
    );
  }
}
export function geometry(
  d: UrbanDataset,
  topology: WayTopology[],
  excludeExisting: boolean,
  work: Work,
) {
  const plane = projection(d.bbox),
    unavailable = new Set(
      d.sources.filter((s) => s.status === "unavailable").map((s) => s.id),
    );
  const existing = d.features
    .filter((f) => f.kind === "bin" && !unavailable.has(f.source))
    .map((f) => ({
      id: f.id,
      existingBinId: f.id,
      coordinate: [f.lon, f.lat] as Coordinate,
    }));
  const ways = d.ways
    .filter((w) => w.walkable && !unavailable.has(w.source))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const tags = new Map(topology.map((t) => [t.wayId, t]));
  const sites: CandidateSite[] = [],
    seen = new Buckets<Point>(20),
    segments = new Buckets<Segment & { street: ScreenedStreet }>(96);
  // Screen in the same local metre tolerance used by exact layout evaluation.
  // Separate indices keep exclusion evidence independent of graph connectivity.
  const blockedWays = new Set<string>();
  const blockedNodes = new Buckets<Point>(20);
  const blockedSegments = new Buckets<Segment>(96);
  for (const w of d.ways) {
    if (unavailable.has(w.source)) continue;
    for (const i of w.excludedPlacementNodes ?? []) {
      const point = plane.project(w.coordinates[i]);
      blockedNodes.insert(point, point, point);
    }
    const structure = tags.get(w.id)?.structure;
    if (
      w.binPlacement !== "excluded" &&
      structure !== "bridge" &&
      structure !== "tunnel"
    )
      continue;
    blockedWays.add(w.id);
    for (let i = 1; i < w.coordinates.length; i++) {
      indexSegment(
        blockedSegments,
        {
          a: plane.project(w.coordinates[i - 1]),
          b: plane.project(w.coordinates[i]),
        },
        plane,
        work,
      );
    }
  }
  function excluded(p: Point) {
    for (const node of blockedNodes.query(p, 1)) {
      work.add("distance");
      if (distance(p, node) <= 1) return true;
    }
    for (const segment of blockedSegments.query(p, 1)) {
      work.add("distance");
      if (nearest(p, segment.a, segment.b).d <= 1) return true;
    }
    return false;
  }
  if (excludeExisting)
    for (const b of existing) {
      const p = plane.project(b.coordinate);
      seen.insert(p, p, p);
    }
  for (const w of ways) {
    if (
      blockedWays.has(w.id) ||
      !siteClasses.has(w.highway) ||
      tags.get(w.id)?.pedestrianAccess === "restricted"
    )
      continue;
    for (let i = 1; i < w.coordinates.length; i++) {
      const seg = clip(
        {
          a: plane.project(w.coordinates[i - 1]),
          b: plane.project(w.coordinates[i]),
        },
        plane.width,
        plane.height,
      );
      if (!seg) continue;
      const { a, b } = seg,
        n = Math.ceil(distance(a, b) / 35);
      if (!n) continue;
      indexSegment(segments, { ...seg, street: { wayId: w.id, highway: w.highway } }, plane, work);
      work.add("sample", n + 1);
      for (let j = 0; j <= n; j++) {
        const p: Point = [
          a[0] + ((b[0] - a[0]) * j) / n,
          a[1] + ((b[1] - a[1]) * j) / n,
        ];
        if (excluded(p)) continue;
        if ([...seen.query(p, 20)].some((prior) => distance(prior, p) < 20))
          continue;
        seen.insert(p, p, p);
        sites.push({
          id: `site:${sites.length + 1}`,
          coordinate: plane.invert(p),
          status: "requires_field_verification",
        });
        limit(sites.length <= 6000, "candidates");
      }
    }
  }
  function placement(p: Point) {
    if (excluded(p)) return null;
    let best: (ReturnType<typeof nearest> & { street: ScreenedStreet }) | null = null;
    for (const s of segments.query(p, 25)) {
      work.add("distance");
      const hit = nearest(p, s.a, s.b);
      if (hit.d <= 25 && (!best || hit.d < best.d) && !excluded(hit.point))
        best = { ...hit, street: s.street };
    }
    return best;
  }
  let rejected: Buckets<Segment> | undefined;
  function screenedWayNearby(p: Point, radius: number) {
    // Proximity is evidence of screening only. It does not establish that the
    // excluded facility would be installable or cover this cell on foot.
    if (!rejected) {
      rejected = new Buckets<Segment>(96);
      for (const w of d.ways) {
        if (unavailable.has(w.source) || w.walkable && siteClasses.has(w.highway) &&
          !blockedWays.has(w.id) && tags.get(w.id)?.pedestrianAccess !== "restricted") continue;
        for (let i = 1; i < w.coordinates.length; ++i) {
          const s = clip({a:plane.project(w.coordinates[i-1]), b:plane.project(w.coordinates[i])}, plane.width, plane.height);
          if (s) indexSegment(rejected, s, plane, work);
        }
      }
    }
    for (const node of blockedNodes.query(p, radius)) {
      work.add("distance");
      if (distance(p,node) <= radius) return true;
    }
    for (const s of rejected.query(p,radius)) {
      work.add("distance");
      if (nearest(p,s.a,s.b).d <= radius) return true;
    }
    return false;
  }
  return { plane, existing, ways, tags, sites, placement, screenedWayNearby };
}
