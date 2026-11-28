import { DEFAULT_BBOX, type BBox } from "../../contracts";
import {
  osmId,
  point,
  street,
  plausible,
  restricted,
  tags,
  type OsmInput,
} from "../osm";
import type {
  Access,
  PedestrianNode,
  PedestrianSnapshot,
  PedestrianWay,
} from "./contract";
export const ROUTING_BOX: BBox = [100.524222, 13.735302, 100.544778, 13.753698];
type Tags = Record<string, string>;
const positive = /^(yes|designated|permissive|official)$/;
const evidence =
  /^(?:highway|access|foot|footway|oneway|sidewalk|crossing|traffic_signals|steps|step_count|bridge|tunnel|layer|level|wheelchair|surface|incline|ramp|barrier|kerb|conveying|area|construction|motorroad|indoor|entrance|railway|smoothness|tactile_paving|lit)(?::[a-z_]+)*$/;
function access(t: Tags, node: boolean): Access {
  if (
    t.area === "yes" ||
    t.indoor === "yes" ||
    t.motorroad === "yes" ||
    t.construction ||
    restricted.test(t.foot)
  )
    return "blocked";
  if (Object.keys(t).some((k) => k.includes(":conditional"))) return "unknown";
  if (positive.test(t.foot)) return "allowed";
  if (restricted.test(t.access)) return "blocked";
  if (t.barrier && !["no", "entrance"].includes(t.barrier)) return "unknown";
  return node || plausible(t) ? "allowed" : "unknown";
}
function direction(t: Tags, base: Access, forward: boolean): Access {
  if (base === "blocked") return base;
  const foot = t[forward ? "foot:forward" : "foot:backward"];
  if (
    restricted.test(foot) ||
    (forward
      ? t["oneway:foot"] === "-1" || t.conveying === "backward"
      : /^(yes|true|1)$/.test(t["oneway:foot"]) || t.conveying === "forward")
  )
    return "blocked";
  if (Object.keys(t).some((k) => k.includes(":conditional"))) return "unknown";
  return positive.test(foot) ? "allowed" : base;
}
function placement(t: Tags, eligible: boolean) {
  const elevated =
    [t.bridge, t.tunnel, t.conveying].some((v) => v && v !== "no") ||
    [t.layer, t.level].some((v) => v && v !== "0");
  return eligible &&
    !elevated &&
    (!t.barrier || t.barrier === "no") &&
    !t.crossing &&
    !["steps", "crossing"].includes(t.highway) &&
    t.footway !== "crossing" &&
    t.sidewalk !== "separate"
    ? "requires_field_verification"
    : "excluded";
}
function insert<T extends { id: string }>(map: Map<string, T>, item: T) {
  const old = map.get(item.id);
  if (old && JSON.stringify(old) !== JSON.stringify(item))
    throw new Error("Conflicting OSM identity");
  map.set(item.id, item);
}
export function ingest(input: OsmInput): PedestrianSnapshot {
  const nodes = new Map<string, PedestrianNode>(),
    ways = new Map<string, PedestrianWay>();
  for (const r of input.elements) {
    const id = osmId(r.id);
    if (!id) throw new Error("Invalid OSM identity");
    const t = Object.fromEntries(
      Object.entries(tags(r))
        .filter(([k]) => evidence.test(k))
        .sort(([a], [b]) => a.localeCompare(b)),
    );
    if (r.type === "node") {
      const coordinate = point(r);
      if (!coordinate) continue;
      const passage = access(t, true);
      insert(nodes, {
        id,
        coordinate,
        tags: t,
        passage,
        binPlacement: placement(t, passage === "allowed"),
      });
    } else if (r.type === "way" && street(tags(r))) {
      const ids = Array.isArray(r.nodes) ? r.nodes.map(osmId) : [];
      if (ids.length < 2 || !ids.every((v): v is string => !!v))
        throw new Error("Invalid way membership");
      const base = access(t, false);
      const footDirections = {
        forward: direction(t, base, true),
        backward: direction(t, base, false),
      };
      insert(ways, {
        id,
        nodeIds: ids,
        highway: t.highway,
        tags: t,
        footDirections,
        binPlacement: placement(
          t,
          [
            "footway",
            "pedestrian",
            "path",
            "living_street",
            "residential",
          ].includes(t.highway) &&
            Object.values(footDirections).every((v) => v === "allowed"),
        ),
      });
    }
  }
  const used = new Set([...ways.values()].flatMap((w) => w.nodeIds));
  if (!ways.size || [...used].some((id) => !nodes.has(id)))
    throw new Error("Missing pedestrian ways or member nodes");
  return {
    schemaVersion: "2",
    policyVersion: "1",
    mode: "real",
    studyBbox: DEFAULT_BBOX,
    routingRequestBbox: ROUTING_BOX,
    bufferMetres: 300,
    source: {
      id: "osm",
      adapter: input.adapter,
      url: input.url,
      attribution: "© OpenStreetMap contributors",
      licenseUrl: "https://www.openstreetmap.org/copyright",
      retrievedAt: input.retrievedAt,
      upstreamTimestamp: input.upstreamTimestamp,
    },
    nodes: [...used].map((id) => nodes.get(id)!),
    ways: [...ways.values()],
  };
}
