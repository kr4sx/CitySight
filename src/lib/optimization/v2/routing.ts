import { InputError, Work, distance, nearest } from "../spatial";
import {
  Buckets,
  indexSegment,
  siteClasses,
  type geometry,
  type Point,
} from "./geometry";
import type { DistanceOptions, NetworkSummary } from "./contracts";
type Edge = { a: Point; b: Point; u: number; v: number; len: number };
export class Queue {
  private items: [number, number][] = [];
  push(item: [number, number]) {
    let i = this.items.length;
    this.items.push(item);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p][0] <= item[0]) break;
      this.items[i] = this.items[p];
      i = p;
    }
    this.items[i] = item;
  }
  pop() {
    const root = this.items[0],
      tail = this.items.pop();
    if (!tail || !this.items.length) return root;
    let i = 0;
    while (i * 2 + 1 < this.items.length) {
      let c = i * 2 + 1;
      if (c + 1 < this.items.length && this.items[c + 1][0] < this.items[c][0])
        c++;
      if (this.items[c][0] >= tail[0]) break;
      this.items[i] = this.items[c];
      i = c;
    }
    this.items[i] = tail;
    return root;
  }
}
export function routing(
  g: ReturnType<typeof geometry>,
  options: DistanceOptions,
  work: Work,
) {
  const network: NetworkSummary = {
    status: "not_requested",
    nodes: 0,
    links: 0,
    components: 0,
    waysWithNodeIds: 0,
    routedWays: 0,
  };
  const ids = new Map<string, number>(),
    coords: Point[] = [],
    adj: [number, number][][] = [],
    parent: number[] = [],
    index = new Buckets<Edge>(96);
  const component = (i: number) => {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const node = (id: string, p: Point) => {
    const old = ids.get(id);
    if (old !== undefined) {
      if (distance(coords[old], p) > 0.25)
        throw new InputError("Inconsistent shared node coordinates");
      return old;
    }
    const i = coords.length;
    coords.push(p);
    ids.set(id, i);
    adj.push([]);
    parent.push(i);
    return i;
  };
  if (options.mode === "walking") {
    for (const w of g.ways) {
      const t = g.tags.get(w.id);
      if (
        (!siteClasses.has(w.highway) && w.highway !== "steps") ||
        t?.pedestrianAccess === "restricted"
      )
        continue;
      if (
        options.profile === "wheelchair" &&
        (t?.wheelchair !== "yes" ||
          w.highway === "steps" ||
          t.sidewalk === "no" ||
          (["residential", "living_street"].includes(w.highway) &&
            t.sidewalk !== "yes"))
      )
        continue;
      const vertices = w.coordinates.map((c, i) =>
        node(
          t ? "node:" + t.nodeIds[i] : JSON.stringify([w.id, i]),
          g.plane.project(c),
        ),
      );
      let used = false;
      for (let i = 1; i < vertices.length; i++) {
        const u = vertices[i - 1],
          v = vertices[i],
          a = coords[u],
          b = coords[v],
          len = distance(a, b);
        if (!len) continue;
        used = true;
        adj[u].push([v, len]);
        adj[v].push([u, len]);
        parent[component(u)] = component(v);
        indexSegment(index, { u, v, a, b, len }, g.plane, work);
        network.links++;
      }
      if (used) {
        network.routedWays++;
        if (t) network.waysWithNodeIds++;
      }
    }
    network.nodes = coords.length;
    network.components = new Set(parent.map((_, i) => component(i))).size;
    network.status = !network.links
      ? "unsupported"
      : !network.waysWithNodeIds
        ? "geometry_only"
        : network.waysWithNodeIds === network.routedWays
          ? "node_topology"
          : "partial_topology";
  }
  type Snap = { e: Edge; t: number; d: number };
  const snaps = new Map<string, Snap | null>();
  // Only identical local graph positions can resolve a tie. A route elsewhere
  // in the graph supplies no evidence about the level at this coordinate.
  function samePosition(a: Snap, b: Snap) {
    const endpoint = (s: Snap) =>
      s.t * s.e.len <= 1e-8
        ? s.e.u
        : (1 - s.t) * s.e.len <= 1e-8
          ? s.e.v
          : null;
    const u = endpoint(a),
      v = endpoint(b);
    if (u !== null && u === v) return true;
    if (a.e.u === b.e.u && a.e.v === b.e.v)
      return Math.abs(a.t - b.t) * a.e.len <= 1e-8;
    if (a.e.u === b.e.v && a.e.v === b.e.u)
      return Math.abs(a.t + b.t - 1) * a.e.len <= 1e-8;
    return false;
  }
  function snap(p: Point) {
    const key = p.join(",");
    if (snaps.has(key)) return snaps.get(key)!;
    const r = options.mode === "walking" ? (options.maxSnapM ?? 35) : 0;
    let best: Snap | null = null;
    const nearby: Snap[] = [];
    for (const e of index.query(p, r)) {
      work.add("distance");
      const { t, d } = nearest(p, e.a, e.b);
      if (d > r) continue;
      const hit = { e, t, d };
      nearby.push(hit);
      if (!best || d < best.d) best = hit;
    }
    const closest = best;
    if (
      closest &&
      nearby.some(
        (hit) => hit.d - closest.d <= 1e-8 && !samePosition(hit, closest),
      )
    )
      best = null;
    snaps.set(key, best);
    return best;
  }
  // One context owns one immutable projected demand grid. Resolve its graph positions
  // when the first routable source is encountered, then reuse them for every candidate.
  function targetDistances(targets: Point[]) {
    let targetSnaps: (Snap | null)[] | undefined;
    return (origin: Point, radius = Infinity) =>
      distances(origin, targets, radius, () => targetSnaps ??= targets.map(snap));
  }
  function distances(origin: Point, targets: Point[], radius = Infinity, targetSnaps = () => targets.map(snap)) {
    work.add("distance", targets.length);
    if (options.mode === "straight_line")
      return targets.map((p) => distance(origin, p));
    const from = snap(origin);
    if (!from) return targets.map(() => Infinity);
    const costs = new Float64Array(coords.length).fill(Infinity),
      q = new Queue();
    const remaining = radius - from.d;
    function update(i: number, d: number) {
      if (d <= remaining && d < costs[i]) {
        costs[i] = d;
        q.push([d, i]);
      }
    }
    update(from.e.u, from.t * from.e.len);
    update(from.e.v, (1 - from.t) * from.e.len);
    for (let entry = q.pop(); entry; entry = q.pop()) {
      const [d, i] = entry;
      work.add("route");
      if (d !== costs[i]) continue;
      work.add("route", adj[i].length);
      for (const [j, len] of adj[i]) update(j, d + len);
    }
    return targetSnaps().map((to) => {
      if (!to) return Infinity;
      return (
        from.d +
        to.d +
        Math.min(
          costs[to.e.u] + to.t * to.e.len,
          costs[to.e.v] + (1 - to.t) * to.e.len,
          from.e === to.e ? Math.abs(from.t - to.t) * to.e.len : Infinity,
        )
      );
    });
  }
  // One shortest-path tree for all candidate sources. Include interior-to-interior
  // travel on the same edge; a path via either endpoint may be substantially longer.
  function nearestSources(origins: Point[], targets: Point[]) {
    if (!origins.length) return targets.map(() => Infinity);
    if (options.mode === "straight_line") {
      work.add("distance", origins.length * targets.length);
      return targets.map(p => {
        let best = Infinity;
        for (const other of origins) best = Math.min(best, distance(p, other));
        return best;
      });
    }
    const costs = new Float64Array(adj.length).fill(Infinity);
    const sourcesByEdge = new Map<Edge, Snap[]>();
    const heap = new Queue();
    function update(node: number, d: number) {
      if (d < costs[node]) {
        costs[node] = d;
        heap.push([d, node]);
      }
    }
    for (const point of origins) {
      const from = snap(point);
      if (!from) continue;
      const bucket = sourcesByEdge.get(from.e) ?? [];
      bucket.push(from);
      sourcesByEdge.set(from.e, bucket);
      update(from.e.u, from.d + from.t * from.e.len);
      update(from.e.v, from.d + (1 - from.t) * from.e.len);
    }
    for (let item = heap.pop(); item; item = heap.pop()) {
      const [d,node] = item;
      work.add("route");
      if (costs[node] !== d) continue;
      work.add("route", adj[node].length);
      for (const [next,len] of adj[node]) update(next, d + len);
    }
    return targets.map(p => {
      const to = snap(p);
      if (!to) return Infinity;
      let best = Math.min(costs[to.e.u] + to.t * to.e.len, costs[to.e.v] + (1-to.t) * to.e.len);
      const local = sourcesByEdge.get(to.e) ?? [];
      work.add("distance", local.length);
      for (const from of local) best = Math.min(best, from.d + Math.abs(from.t-to.t)*to.e.len);
      return best + to.d;
    });
  }
  return { network, snap, distances, targetDistances, nearestSources };
}
