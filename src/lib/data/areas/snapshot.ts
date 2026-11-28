import { createHash } from "node:crypto";
import { type UrbanDataset } from "../../contracts";
import type { StudyAreaSnapshot } from "../../study-area";
import { datasetSchema, planning } from "../../optimization/request";
import { intersects } from "../osm";
import { project } from "../pedestrian/planning";
import type { PedestrianSnapshot } from "../pedestrian/contract";
import { areaId, parseArea } from "./geography";

export const digest = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
export const MAX_ENGINE_BYTES = 2 * 1024 * 1024;
// Leave space in a walking POST for policy, saved edits and demand weights.
const PLAN_HEADROOM = 64 * 1024;
export interface PreparedSnapshot extends StudyAreaSnapshot {
  areaId: string;
  persistedAt: string;
  freshUntil: string;
  provenance: { sourceId: string; upstreamTimestamp: string | null }[];
  networkSha256: string | null;
  networkUnavailable: string | null;
}

export function scopedNetwork(raw: PedestrianSnapshot | null) {
  if (!raw) return null;
  const nodes = new Map(raw.nodes.map((n) => [n.id, n.coordinate]));
  const ways = raw.ways.filter((w) =>
    intersects(
      w.nodeIds.map((id) => {
        const coordinate = nodes.get(id);
        if (!coordinate) throw new Error("Missing ordered OSM member");
        return coordinate;
      }),
      raw.routingRequestBbox,
    ),
  );
  const used = new Set(ways.flatMap((w) => w.nodeIds));
  return ways.length
    ? { ...raw, ways, nodes: raw.nodes.filter((n) => used.has(n.id)) }
    : null;
}

export function prepare(
  dataset: UrbanDataset,
  raw: PedestrianSnapshot | null,
  upstreamTimestamp: string | null,
  persistedAt: string,
) {
  const bbox = parseArea(dataset.bbox.join(","));
  if (
    dataset.mode !== "real" ||
    !dataset.sources.some((s) => s.id === "osm" && !!s.fetchedAt) ||
    dataset.sources.some((s) => s.status === "demo") ||
    (raw && (raw.mode !== "real" || raw.studyBbox.join() !== bbox.join()))
  ) {
    throw new Error(
      "Genuine observations and matching study extent are required",
    );
  }
  const archive = scopedNetwork(raw);
  let network = archive ? project(archive) : null;
  if (network) {
    const ways = network.ways.filter((w) => intersects(w.coordinates, bbox));
    dataset = {
      ...dataset,
      ways,
      sources: dataset.sources.map((s) =>
        s.id === "osm"
          ? {
              ...s,
              recordCount:
                ways.length +
                dataset.features.filter((f) => f.source === "osm").length,
            }
          : s,
      ),
    };
  }
  datasetSchema.parse(dataset);
  const withinBudget = (v: unknown) =>
    Buffer.byteLength(JSON.stringify(v)) <= MAX_ENGINE_BYTES - PLAN_HEADROOM;
  const demand = { version: "2", operation: "demand", dataset };
  planning.parse(demand);
  if (!withinBudget(demand))
    throw new Error(
      "Study dataset exceeds engine request limit; select a smaller rectangle",
    );
  let networkUnavailable = network
    ? null
    : "No complete routing network available for this rectangle.";
  if (network) {
    const req = {
      ...demand,
      dataset: { ...dataset, ways: network.ways },
      topology: network.topology,
    };
    // Display-only metadata stays in the envelope, never inside the strict engine schema.
    try {
      if (!withinBudget(req) || !planning.safeParse(req).success)
        throw new Error("limit");
    } catch {
      network = null;
      networkUnavailable =
        "Walking input exceeds the engine contract. Select a smaller rectangle.";
    }
  }
  const dates = dataset.sources.flatMap((s) =>
    s.fetchedAt ? [Date.parse(s.fetchedAt)] : [],
  );
  if (archive) dates.push(Date.parse(archive.source.retrievedAt));
  const freshUntil = new Date(
    Math.min(...dates) +
      (dataset.sources.some((s) => s.status === "unavailable") ? 15 : 60) *
        60_000,
  ).toISOString();
  const rawText = archive ? JSON.stringify(archive) : null;
  const content = {
    schemaVersion: "1" as const,
    areaId: areaId(bbox),
    bbox,
    dataset,
    network,
    persistedAt,
    freshUntil,
    provenance: [
      { sourceId: "osm", upstreamTimestamp },
      { sourceId: "traffy", upstreamTimestamp: null },
    ],
    networkSha256: rawText ? digest(rawText) : null,
    networkUnavailable,
  };
  const snapshot: PreparedSnapshot = {
    ...content,
    snapshotId: digest(JSON.stringify(content)),
  };
  return { snapshot, rawText };
}
