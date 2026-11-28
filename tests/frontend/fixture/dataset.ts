/**
 * Deterministic, contract-compatible SYNTHETIC fixture for local frontend development and tests.
 * Shaped like the real pilot (same bbox, source ids and record families) but every record is
 * generated here. Never served by production: only `npm run mock:api` exposes it, and the UI
 * labels the fixture API on every page.
 */
import { DEFAULT_BBOX, type Coordinate, type StreetWay, type UrbanDataset, type UrbanFeature, type ComplaintSubtype } from "../../../src/lib/contracts";
import type { WayTopology } from "../../../src/lib/optimization/v2/contracts";

export const FIXTURE_GENERATED_AT = "2026-11-28T06:00:00.000Z";
export const FIXTURE_FETCHED_AT = "2026-11-28T05:40:00.000Z";
export const FIXTURE_WARNING = "LOCAL FIXTURE: synthetic records generated for frontend development. These are not real observations and must not inform placement decisions.";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const [W, S, E, N] = DEFAULT_BBOX;
const M_LAT = 1 / 111195;
const M_LON = 1 / (111195 * Math.cos(((S + N) / 2) * (Math.PI / 180)));
const at = (xM: number, yM: number): Coordinate => [W + xM * M_LON, S + yM * M_LAT];
const inside = ([x, y]: Coordinate) => x >= W && x <= E && y >= S && y <= N;

export interface FixtureNetwork {
  ways: StreetWay[];
  topology: WayTopology[];
  nodes: { id: string; coordinate: Coordinate }[];
}

/** Irregular street lattice ±300 m beyond the study area, sharing node IDs at junctions. */
function streets(rand: () => number): FixtureNetwork & { studyWays: StreetWay[] } {
  const xs = [-300, -140, 40, 210, 360, 520, 700, 860, 1010, 1180, 1340, 1500, 1660, 1830, 1950];
  const ys = [-300, -150, 20, 170, 330, 470, 640, 790, 950, 1100, 1260, 1420, 1600, 1750];
  const jitter = () => (rand() - 0.5) * 30;
  const grid: { id: string; c: Coordinate }[][] = xs.map((x, i) => ys.map((y, j) => ({ id: `fx${1000 + i * 100 + j}`, c: at(x + jitter() + j * 6, y + jitter() + i * 4) })));
  const nodes = new Map<string, Coordinate>();
  const ways: StreetWay[] = [], topology: WayTopology[] = [];
  let mid = 50000, wayN = 1;
  const add = (pts: { id: string; c: Coordinate }[], highway: string, walkable: boolean, extra: Partial<WayTopology> = {}) => {
    // Insert intermediate vertices (unique node ids) so long ways carry realistic geometry.
    const coords: Coordinate[] = [], ids: string[] = [];
    pts.forEach((p, k) => {
      if (k > 0) {
        const a = pts[k - 1].c, b = p.c;
        const m: Coordinate = [(a[0] + b[0]) / 2 + (rand() - 0.5) * 4e-5, (a[1] + b[1]) / 2 + (rand() - 0.5) * 4e-5];
        const id = `fx${mid++}`;
        coords.push(m); ids.push(id); nodes.set(id, m);
      }
      coords.push(p.c); ids.push(p.id); nodes.set(p.id, p.c);
    });
    const id = `osm:way/fx${wayN++}`;
    const bridge = extra.structure === "bridge";
    // Placement evidence (independent of routing): bridges excluded; some junctions marked as crossings.
    const crossings = bridge ? [] : ids.map((_, k) => k).filter((k) => k > 0 && k < ids.length - 1 && ids[k].length === 6 && rand() < 0.25);
    ways.push({ id, coordinates: coords, highway, walkable, source: "osm", binPlacement: bridge || !walkable ? "excluded" : "requires_field_verification", ...(crossings.length ? { excludedPlacementNodes: crossings } : {}) });
    topology.push({ wayId: id, nodeIds: ids, pedestrianAccess: walkable ? "allowed" : "restricted", structure: extra.structure ?? "at_grade", sidewalk: extra.sidewalk ?? (highway === "footway" ? "unknown" : rand() < 0.3 ? "yes" : "unknown"), wheelchair: "unknown" });
  };
  const majorX = new Set([4, 9]), majorY = new Set([5, 10]);
  // North–south ways split every three junctions (shared nodes at the split).
  xs.forEach((_, i) => {
    const col = grid[i];
    for (let j = 0; j < ys.length - 1; j += 3) {
      const seg = col.slice(j, Math.min(ys.length, j + 4));
      if (seg.length < 2) continue;
      const kind = majorX.has(i) ? "primary" : i % 3 === 0 ? "secondary" : i % 2 ? "residential" : "living_street";
      add(seg, kind, kind !== "primary" || i === 4);
    }
  });
  ys.forEach((_, j) => {
    for (let i = 0; i < xs.length - 1; i += 3) {
      const seg = grid.slice(i, Math.min(xs.length, i + 4)).map((col) => col[j]);
      if (seg.length < 2) continue;
      const kind = majorY.has(j) ? "secondary" : j % 2 ? "residential" : "footway";
      add(seg, kind, true);
    }
  });
  // Diagonal pedestrian lanes through the "university" block.
  for (const [a, b] of [[[6, 3], [8, 5]], [[10, 7], [12, 9]], [[2, 8], [4, 10]]] as [[number, number], [number, number]][]) {
    const pts: { id: string; c: Coordinate }[] = [];
    for (let k = 0; k <= b[0] - a[0]; k++) pts.push(grid[a[0] + k][a[1] + k]);
    add(pts, "footway", true);
  }
  // A footbridge that crosses streets WITHOUT shared nodes (must not create junctions).
  const fb: { id: string; c: Coordinate }[] = [
    { id: "fx90001", c: at(560, 600) },
    { id: "fx90002", c: at(760, 610) },
    { id: "fx90003", c: at(980, 625) },
  ];
  add(fb, "footway", true, { structure: "bridge", sidewalk: "unknown" });
  const studyWays = ways.filter((w) => w.coordinates.some(inside) || w.coordinates.some((c, k) => k > 0 && (inside([(c[0] + w.coordinates[k - 1][0]) / 2, (c[1] + w.coordinates[k - 1][1]) / 2]))));
  return { ways, topology, nodes: [...nodes].map(([id, coordinate]) => ({ id, coordinate })), studyWays };
}

function cluster(rand: () => number, centre: [number, number], sdM: number, n: number): Coordinate[] {
  const out: Coordinate[] = [];
  let guard = 0;
  while (out.length < n && guard++ < n * 20) {
    const u = Math.max(1e-9, rand()), v = rand();
    const r = sdM * Math.sqrt(-2 * Math.log(u));
    const p = at(centre[0] + r * Math.cos(2 * Math.PI * v), centre[1] + r * Math.sin(2 * Math.PI * v));
    if (inside(p)) out.push(p);
  }
  return out;
}

export function fixtureDataset(): { dataset: UrbanDataset; network: FixtureNetwork } {
  const rand = mulberry32(20261128);
  const net = streets(rand);
  const features: UrbanFeature[] = [];
  let n = 1;
  const push = (kind: UrbanFeature["kind"], p: Coordinate, extra: Partial<UrbanFeature> = {}) =>
    features.push({ id: `osm:node/fx${n++}`, kind, lon: p[0], lat: p[1], source: "osm", ...extra });
  // Activity centres (metres from the SW corner): mall hub, food lane, market street, campus edge.
  for (const p of cluster(rand, [760, 820], 120, 110)) push("food", p);
  for (const p of cluster(rand, [380, 380], 90, 60)) push("food", p);
  for (const p of cluster(rand, [1250, 1180], 110, 45)) push("food", p);
  for (const p of cluster(rand, [1300, 380], 160, 25)) push("food", p);
  for (const p of cluster(rand, [820, 790], 90, 30)) push("retail", p);
  for (const p of cluster(rand, [1200, 1150], 120, 12)) push("retail", p);
  for (const p of cluster(rand, [400, 400], 45, 2)) push("market", p);
  for (const [x, y] of [[180, 470], [520, 650], [880, 800], [1180, 795], [1450, 640]]) push("transit", at(x, y), { name: "Synthetic rail station" });
  for (const p of cluster(rand, [900, 700], 420, 22)) push("transit", p);
  // Existing mapped baskets (incomplete inventory), placed on or near streets.
  for (const [x, y] of [[720, 805], [905, 790], [365, 475], [1240, 1090], [1520, 330]]) push("bin", at(x, y));
  // Observed complaints: Traffy-shaped ids, subtype mix, dated within the last 100 days.
  const subtypes: ComplaintSubtype[] = ["overflow", "overflow", "overflow", "illegal_dumping", "unknown", "unknown", "missing_bin", "litter", "damaged_bin"];
  const spots = [...cluster(rand, [780, 860], 160, 14), ...cluster(rand, [400, 380], 110, 9), ...cluster(rand, [1280, 1180], 160, 6), ...cluster(rand, [1100, 300], 300, 3)];
  const gen = Date.parse(FIXTURE_GENERATED_AT);
  spots.forEach((p, k) => {
    const subtype = subtypes[k % subtypes.length];
    const age = Math.floor(rand() * 100);
    features.push({ id: `traffy:FX-${2026000 + k}`, kind: "complaint", lon: p[0], lat: p[1], source: "traffy", complaintSubtype: subtype, observedAt: new Date(gen - age * 86400000).toISOString(), resolved: rand() < 0.35 });
  });
  const dataset: UrbanDataset = {
    schemaVersion: "1",
    areaLabel: "Siam–Chula pilot area, Bangkok (local fixture)",
    bbox: DEFAULT_BBOX,
    mode: "real",
    generatedAt: FIXTURE_GENERATED_AT,
    features,
    ways: net.studyWays,
    sources: [
      { id: "osm", name: "OpenStreetMap — local fixture", status: "cached", fetchedAt: FIXTURE_FETCHED_AT, recordCount: features.filter((f) => f.source === "osm").length + net.studyWays.length, attribution: "© OpenStreetMap contributors", note: "Synthetic fixture records shaped like the OSM snapshot." },
      { id: "traffy", name: "Traffy Fondue — local fixture", status: "cached", fetchedAt: FIXTURE_FETCHED_AT, recordCount: features.filter((f) => f.source === "traffy").length, attribution: "Traffy Fondue and Bangkok Metropolitan Administration", note: "Synthetic complaint sample. Bounded complaint sample, classified from public reports." },
    ],
    warnings: [FIXTURE_WARNING, "Mapped baskets are an incomplete inventory. Commercial and transit locations are demand proxies."],
  };
  return { dataset, network: net };
}

/** Same shape as the production demo dataset: one complaint, bin, food outlet and footway. */
export function fixtureDemo(): UrbanDataset {
  const source = "demo", date = "2000-01-01T00:00:00.000Z";
  return {
    schemaVersion: "1",
    mode: "demo",
    areaLabel: "Siam–Chula pilot area, Bangkok",
    bbox: DEFAULT_BBOX,
    generatedAt: FIXTURE_GENERATED_AT,
    sources: [{ id: source, name: "Synthetic demonstration", status: "demo", attribution: "BinSight synthetic examples", fetchedAt: date, recordCount: 4 }],
    warnings: ["Synthetic demonstration. All four records are illustrative."],
    features: [
      { id: "demo:complaint", source, kind: "complaint", complaintSubtype: "overflow", lat: 13.742, lon: 100.53, observedAt: date },
      { id: "demo:bin", source, kind: "bin", lat: 13.742, lon: 100.531 },
      { id: "demo:food", source, kind: "food", lat: 13.742, lon: 100.532 },
    ],
    ways: [{ id: "demo:way", source, highway: "footway", walkable: true, coordinates: [[100.53, 13.742], [100.532, 13.742]] }],
  };
}

export function fixtureCompactNetwork() {
  const { network } = fixtureDataset();
  return {
    schemaVersion: "2" as const,
    policyVersion: "1" as const,
    mode: "real" as const,
    studyBbox: DEFAULT_BBOX,
    routingRequestBbox: [100.524222, 13.735302, 100.544778, 13.753698],
    bufferMetres: 300,
    source: { id: "osm", adapter: "overpass", url: "fixture://synthetic", attribution: "© OpenStreetMap contributors (fixture geometry is synthetic)", licenseUrl: "https://www.openstreetmap.org/copyright", retrievedAt: FIXTURE_FETCHED_AT, upstreamTimestamp: null },
    ways: network.ways,
    topology: network.topology,
  };
}
