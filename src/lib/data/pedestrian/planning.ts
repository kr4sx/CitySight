import type { PedestrianSnapshot } from "./contract";
import type { StreetWay, UrbanDataset } from "../../contracts";
import type { WayTopology } from "../../optimization/v2/contracts";
export function project(snapshot: PedestrianSnapshot) {
  const { nodes, ways: details, ...metadata } = snapshot;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ways: StreetWay[] = [],
    topology: WayTopology[] = [];
  for (const w of details) {
    const members = w.nodeIds.map((id) => {
      const n = byId.get(id);
      if (!n) throw new Error("Missing node");
      return n;
    });
    const walkable =
      members.every((n) => n.passage === "allowed") &&
      Object.values(w.footDirections).every((v) => v === "allowed");
    const wayId = "osm:way/" + w.id;
    const excludedPlacementNodes = members.flatMap((node, i) =>
      node.binPlacement === "excluded" ? [i] : [],
    );
    ways.push({
      binPlacement: w.binPlacement,
      ...(excludedPlacementNodes.length ? { excludedPlacementNodes } : {}),
      id: wayId,
      coordinates: members.map((n) => n.coordinate),
      highway: w.highway,
      walkable,
      source: "osm",
    });
    const t = w.tags;
    const sidewalk = [
      t.sidewalk,
      t["sidewalk:left"],
      t["sidewalk:right"],
      t["sidewalk:both"],
    ];
    topology.push({
      wayId,
      nodeIds: w.nodeIds,
      pedestrianAccess: walkable
        ? "allowed"
        : members.some((n) => n.passage === "blocked") ||
            Object.values(w.footDirections).includes("blocked")
          ? "restricted"
          : "unknown",
      structure:
        t.bridge && t.bridge !== "no"
          ? "bridge"
          : t.tunnel && t.tunnel !== "no"
            ? "tunnel"
            : t.layer && t.layer !== "0"
              ? "unknown"
              : "at_grade",
      sidewalk: sidewalk.some((v) =>
        ["yes", "left", "right", "both", "separate"].includes(v),
      )
        ? "yes"
        : t.sidewalk === "no"
          ? "no"
          : "unknown",
      wheelchair:
        t.wheelchair === "yes" ||
        t.wheelchair === "limited" ||
        t.wheelchair === "no"
          ? t.wheelchair
          : "unknown",
    });
  }
  return { ...metadata, ways, topology };
}
export function attachNetwork(
  dataset: UrbanDataset,
  snapshot: PedestrianSnapshot,
) {
  if (
    dataset.mode !== "real" ||
    dataset.bbox.toString() !== snapshot.studyBbox.toString() ||
    !dataset.sources.some((s) => s.id === "osm")
  )
    throw new Error("Network requires the real pilot dataset");
  const { ways, topology } = project(snapshot);
  const sources = dataset.sources
    .filter((s) => s.id !== "osm-routing")
    .map((s) => ({
      ...s,
      recordCount: dataset.features.filter((f) => f.source === s.id).length,
    }));
  sources.push({
    id: "osm-routing",
    name: "Pilot pedestrian extract",
    status: "cached",
    recordCount: ways.length,
    attribution: snapshot.source.attribution,
    fetchedAt: snapshot.source.retrievedAt,
  });
  return {
    dataset: {
      ...dataset,
      ways: ways.map((w) => ({ ...w, source: "osm-routing" })),
      sources,
    },
    topology,
  };
}
