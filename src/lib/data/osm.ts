import { placement } from "./pedestrian/placement";
import type { BBox, Coordinate, StreetWay, UrbanFeature } from "../contracts";
import {
  coordinate,
  inside,
  ProviderBackoff,
  jsonRequest,
  object,
  timestamp,
  type Transport,
  type JsonObject,
} from "./provider";

export const OVERPASS = "https://overpass-api.de/api/interpreter";
export const MAP = "https://api.openstreetmap.org/api/0.6/map.json";
export const highways =
  "footway pedestrian path living_street steps residential unclassified service tertiary secondary primary track cycleway".split(
    " ",
  );
export const restricted =
  /^(private|no|customers|destination|delivery|permit|agricultural|forestry|use_sidepath)$/;
export function tags(row: JsonObject): Record<string, string> {
  return Object.fromEntries(
    Object.entries(object(row.tags)).filter(
      ([, v]) => typeof v === "string" && v.length <= 255,
    ),
  ) as Record<string, string>;
}
export function osmId(id: unknown) {
  if (
    (typeof id === "number" && Number.isSafeInteger(id) && id > 0) ||
    (typeof id === "string" && /^[1-9]\d{0,18}$/.test(id))
  )
    return String(id);
}
export function point(row: unknown) {
  return coordinate(object(row).lon, object(row).lat);
}
export function street(t: Record<string, string>) {
  return (
    highways.includes(t.highway) &&
    t.area !== "yes" &&
    t.indoor !== "yes" &&
    !t.construction &&
    t.disused !== "yes" &&
    t.abandoned !== "yes"
  );
}
export function plausible(t: Record<string, string>) {
  return (
    !restricted.test(t.foot) &&
    (!restricted.test(t.access) ||
      /^(yes|designated|permissive)$/.test(t.foot)) &&
    (/^(yes|designated|permissive)$/.test(t.foot) ||
      /^(footway|pedestrian|path|living_street|steps)$/.test(t.highway) ||
      [
        t.sidewalk,
        t["sidewalk:left"],
        t["sidewalk:right"],
        t["sidewalk:both"],
      ].some((value) => /^(yes|both|left|right|separate)$/.test(value)))
  );
}
export function query(b: BBox, network: boolean | "combined") {
  const box = [b[1], b[0], b[3], b[2]].join(",");
  const ways = 'way["highway"~"^(' + highways.join("|") + ')$"](' + box + ");";
  if (network === true)
    return "[out:json][timeout:25];" + ways + "(._;>;);out body;";
  const pois = [
    'nwr["amenity"~"^(waste_basket|marketplace|restaurant|fast_food|cafe|food_court|ice_cream)$"]',
    'nwr["shop"~"^(convenience|supermarket|department_store|mall)$"]',
    'nwr["railway"~"^(station|halt)$"]',
    'nwr["public_transport"="station"]',
    'node["highway"="bus_stop"]',
  ]
    .map((filter) => filter + "(" + box + ");")
    .join("");
  // Return member nodes once, with IDs and timestamps, for both geometry and routing.
  if (network === "combined")
    return (
      "[out:json][timeout:25];(" + pois + ways + ");(._;>;);out meta center;"
    );
  return (
    "[out:json][timeout:25];(" +
    pois +
    ");out body center;" +
    ways +
    "out body geom;"
  );
}
export interface OsmInput {
  elements: JsonObject[];
  adapter: "overpass" | "osm-map";
  url: string;
  retrievedAt: string;
  upstreamTimestamp: string | null;
}
export async function loadOSM<T>(
  bbox: BBox,
  network: boolean | "combined",
  parse: (input: OsmInput) => T,
  request: Transport = jsonRequest,
) {
  async function load(adapter: OsmInput["adapter"]) {
    const url =
      adapter === "overpass" ? OVERPASS : MAP + "?bbox=" + bbox.join(",");
    const init =
      adapter === "overpass"
        ? {
            method: "POST",
            body: new URLSearchParams({ data: query(bbox, network) }),
          }
        : {};
    const raw = object(
      await request(url, init, adapter === "overpass" ? 25000 : 45000),
    );
    if (
      raw.remark ||
      !Array.isArray(raw.elements) ||
      raw.elements.some(
        (e) =>
          !osmId(object(e).id) ||
          !["way", "node", "relation"].includes(String(object(e).type)),
      )
    )
      throw new Error("Invalid OSM elements");
    return parse({
      elements: raw.elements.map(object),
      adapter,
      url,
      retrievedAt: new Date().toISOString(),
      upstreamTimestamp:
        timestamp(object(raw.osm3s).timestamp_osm_base) ?? null,
    });
  }
  try {
    return await load("overpass");
  } catch (error) {
    if (error instanceof ProviderBackoff) throw error;
    return load("osm-map");
  }
}
// Clip the segment's parametric interval against each axis of the rectangle.
export function intersects(coords: Coordinate[], box: BBox) {
  return coords.some(([x, y], i) => {
    if (inside([x, y], box)) return true;
    if (!i) return false;
    const [a, b] = coords[i - 1];
    let lo = 0,
      hi = 1;
    for (const [start, delta, min, max] of [
      [a, x - a, box[0], box[2]],
      [b, y - b, box[1], box[3]],
    ]) {
      if (!delta) {
        if (start < min || start > max) return false;
        continue;
      }
      const t = (min - start) / delta,
        u = (max - start) / delta;
      lo = Math.max(lo, Math.min(t, u));
      hi = Math.min(hi, Math.max(t, u));
    }
    return lo <= hi;
  });
}
function kind(
  t: Record<string, string>,
  type: unknown,
): UrbanFeature["kind"] | undefined {
  if (
    type === "node" &&
    t.amenity === "waste_basket" &&
    !restricted.test(t.access) &&
    ![t.disused, t.abandoned, t.indoor].includes("yes")
  )
    return "bin";
  if (t.amenity === "marketplace") return "market";
  if (/^(restaurant|fast_food|cafe|food_court|ice_cream)$/.test(t.amenity))
    return "food";
  if (/^(convenience|supermarket|department_store|mall)$/.test(t.shop))
    return "retail";
  if (
    /^(station|halt)$/.test(t.railway) ||
    t.public_transport === "station" ||
    (type === "node" && t.highway === "bus_stop")
  )
    return "transit";
}
export function parseOSM(input: OsmInput, box: BBox) {
  const nodes = new Map(
    input.elements
      .filter((r) => r.type === "node")
      .map((r) => [osmId(r.id), point(r)]),
  );
  const features = new Map<string, UrbanFeature>(),
    ways = new Map<string, StreetWay>();
  const excludedNodes = new Set(
    input.elements
      .filter(
        (r) => r.type === "node" && placement(tags(r), true) === "excluded",
      )
      .map((r) => osmId(r.id)),
  );
  let candidates = 0,
    located = 0;
  for (const r of input.elements) {
    const t = tags(r),
      id = "osm:" + r.type + "/" + r.id;
    const k = kind(t, r.type);
    if (k || (r.type === "way" && street(t))) candidates++;
    let geometry: Coordinate[] | undefined;
    if (r.type === "way") {
      const pts = Array.isArray(r.geometry)
        ? r.geometry.map(point)
        : Array.isArray(r.nodes)
          ? r.nodes.map((ref) => nodes.get(osmId(ref)))
          : [];
      if (
        pts.length >= 2 &&
        pts.every((p): p is Coordinate => !!p) &&
        pts.some((p) => p[0] !== pts[0][0] || p[1] !== pts[0][1])
      )
        geometry = pts;
      if (input.adapter === "osm-map" && !geometry) continue;
      if (geometry && street(t)) located++;
      if (geometry && street(t) && intersects(geometry, box)) {
        const excludedPlacementNodes =
          Array.isArray(r.nodes) && r.nodes.length === geometry.length
            ? r.nodes.flatMap((ref, i) =>
                excludedNodes.has(osmId(ref)) ? [i] : [],
              )
            : [];
        ways.set(id, {
          id,
          source: "osm",
          highway: t.highway,
          walkable: plausible(t),
          coordinates: geometry,
          ...(placement(t, true) === "excluded"
            ? { binPlacement: "excluded" as const }
            : {}),
          ...(excludedPlacementNodes.length ? { excludedPlacementNodes } : {}),
        });
      }
    }
    if (!k) continue;
    let p = r.type === "node" ? point(r) : point(r.center);
    if (!p && geometry) {
      const sum = geometry.reduce(
        ([x, y], [a, b]) => [x + a, y + b] as Coordinate,
        [0, 0] as Coordinate,
      );
      p = [sum[0] / geometry.length, sum[1] / geometry.length];
    }
    if (p) located++;
    if (p && inside(p, box))
      features.set(id, {
        id,
        source: "osm",
        kind: k,
        lon: p[0],
        lat: p[1],
        observedAt: timestamp(r.timestamp),
      });
  }
  if (candidates && !located)
    throw new Error("OSM response has no usable coordinates");
  return { features: [...features.values()], ways: [...ways.values()] };
}
export const fetchOSM = (box: BBox, request?: Transport) =>
  loadOSM(box, false, (i) => parseOSM(i, box), request);
