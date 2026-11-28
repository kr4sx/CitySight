// Audit-only adapter for authorized workstations without Supabase or Vercel.
import { readFile } from "node:fs/promises";
import {
  DEFAULT_AREA_LABEL,
  DEFAULT_BBOX,
  type UrbanDataset,
} from "../../src/lib/contracts";
import { loadOSM, parseOSM } from "../../src/lib/data/osm";
import { fetchTraffy } from "../../src/lib/data/traffy";
import type { PedestrianSnapshot } from "../../src/lib/data/pedestrian/contract";
import { project } from "../../src/lib/data/pedestrian/planning";

export async function directDataset(): Promise<UrbanDataset> {
  const [complaints, map] = await Promise.allSettled([
    fetchTraffy(DEFAULT_BBOX).then((features) => ({
      features,
      retrievedAt: new Date().toISOString(),
    })),
    loadOSM(DEFAULT_BBOX, false, (input) => ({
      ...parseOSM(input, DEFAULT_BBOX),
      adapter: input.adapter,
      retrievedAt: input.retrievedAt,
    })),
  ]);
  console.log(
    JSON.stringify({
      input: "direct provider reads",
      traffy: complaints.status,
      osm: map.status,
      checkedAt: new Date().toISOString(),
    }),
  );
  if (complaints.status === "rejected" || map.status === "rejected")
    throw Error(
      "A complete pair of source responses is required for the pilot audit",
    );
  const c = complaints.value,
    m = map.value;
  return {
    schemaVersion: "1",
    mode: "real",
    areaLabel: DEFAULT_AREA_LABEL,
    bbox: DEFAULT_BBOX,
    generatedAt: new Date().toISOString(),
    features: [...c.features, ...m.features],
    ways: m.ways,
    sources: [
      {
        id: "traffy",
        name: "Traffy Fondue",
        status: "live",
        attribution: "Traffy Fondue and Bangkok Metropolitan Administration",
        recordCount: c.features.length,
        fetchedAt: c.retrievedAt,
      },
      {
        id: "osm",
        name: "OpenStreetMap",
        status: "live",
        attribution: "© OpenStreetMap contributors",
        recordCount: m.features.length + m.ways.length,
        fetchedAt: m.retrievedAt,
        note: m.adapter,
      },
    ],
    warnings: [
      "Bounded public complaint sample and incomplete mapped inventory.",
    ],
  };
}

export async function directNetwork() {
  const raw: PedestrianSnapshot = JSON.parse(
    await readFile("src/lib/data/pedestrian/siam-chula.v2.json", "utf8"),
  );
  const compact = project(raw);
  return {
    full: { ...compact, nodes: raw.nodes, wayDetails: raw.ways },
    compact,
  };
}
