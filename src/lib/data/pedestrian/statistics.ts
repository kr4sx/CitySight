import type { PedestrianSnapshot } from "./contract";
import { crossingStatistics } from "./crossings";
import { project } from "./planning";
// Count components only in the compact, bidirectionally routable graph.
export function networkStatistics(raw: PedestrianSnapshot) {
  const { ways, topology } = project(raw);
  const parent = new Map<string, string>();
  function root(id: string) {
    let r = id;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(r, r);
    while (id !== r) {
      const next = parent.get(id)!;
      parent.set(id, r);
      id = next;
    }
    return r;
  }
  let segments = 0;
  for (const [i, w] of ways.entries()) {
    if (!w.walkable) continue;
    const ids = topology[i].nodeIds;
    for (let j = 1; j < ids.length; j++) {
      if (ids[j - 1] === ids[j]) continue;
      parent.set(root(ids[j]), root(ids[j - 1]));
      segments++;
    }
  }
  const sizes = new Map<string, number>();
  for (const id of parent.keys()) {
    const r = root(id);
    sizes.set(r, (sizes.get(r) ?? 0) + 1);
  }
  return {
    ...crossingStatistics(ways, topology),
    retrievedAt: raw.source.retrievedAt,
    adapter: raw.source.adapter,
    nodes: raw.nodes.length,
    ways: ways.length,
    walkableWays: ways.filter((w) => w.walkable).length,
    segments,
    components: sizes.size,
    largestComponentNodes: Math.max(0, ...sizes.values()),
    wheelchairEvidence: topology.filter((w) => w.wheelchair !== "unknown")
      .length,
    sidewalkEvidence: topology.filter((w) => w.sidewalk !== "unknown").length,
    excludedPlacementWays: raw.ways.filter((w) => w.binPlacement === "excluded")
      .length,
    ambiguousPassageNodes: raw.nodes.filter((n) => n.passage === "unknown")
      .length,
  };
}
