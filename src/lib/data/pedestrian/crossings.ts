import type { Coordinate, StreetWay } from "../../contracts";
import type { WayTopology } from "../../optimization/v2/contracts";
type Segment = {
  way: number;
  a: Coordinate;
  b: Coordinate;
  start: string;
  end: string;
  west: number;
  east: number;
  south: number;
  north: number;
};
const side = (a: Coordinate, b: Coordinate, c: Coordinate) =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
// Longitude sweep counts distinct way pairs with strict interior crossings.
// Endpoint touches and collinear overlaps are outside this diagnostic.
export function crossingStatistics(ways: StreetWay[], topology: WayTopology[]) {
  const segments: Segment[] = [];
  for (const [way, w] of ways.entries()) {
    for (let i = 1; i < w.coordinates.length; i++) {
      const a = w.coordinates[i - 1],
        b = w.coordinates[i],
        ids = topology[way].nodeIds;
      segments.push({
        way,
        a,
        b,
        start: ids[i - 1],
        end: ids[i],
        west: Math.min(a[0], b[0]),
        east: Math.max(a[0], b[0]),
        south: Math.min(a[1], b[1]),
        north: Math.max(a[1], b[1]),
      });
    }
  }
  segments.sort((a, b) => a.west - b.west);
  let active: Segment[] = [];
  const pairs = new Set<string>(),
    structured = new Set<string>();
  for (const s of segments) {
    active = active.filter((o) => o.east >= s.west);
    for (const o of active) {
      if (
        o.way === s.way ||
        s.south > o.north ||
        s.north < o.south ||
        [s.start, s.end].some((id) => id === o.start || id === o.end)
      )
        continue;
      if (
        side(s.a, s.b, o.a) * side(s.a, s.b, o.b) >= 0 ||
        side(o.a, o.b, s.a) * side(o.a, o.b, s.b) >= 0
      )
        continue;
      const pair = [Math.min(s.way, o.way), Math.max(s.way, o.way)].join("/");
      pairs.add(pair);
      if (
        [s.way, o.way].some((i) =>
          ["bridge", "tunnel"].includes(topology[i].structure ?? ""),
        )
      )
        structured.add(pair);
    }
    active.push(s);
  }
  return {
    unnodedInteriorCrossingPairs: pairs.size,
    withBridgeOrTunnelEvidence: structured.size,
  };
}
