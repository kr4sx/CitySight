import type { BBox, UrbanDataset, UrbanFeature } from "../../contracts";
import { BANGKOK_EXTENT } from "../../study-area";
import { DEFAULT_BBOX } from "../../contracts";
import { loadOSM, parseOSM, street, tags } from "../osm";
import { ingest } from "../pedestrian/ingest";
import { inside, jsonRequest, type Transport } from "../provider";
import { fetchTraffy } from "../traffy";
import { routingBox } from "./geography";

interface Sample {
  features: UrbanFeature[];
  retrievedAt: string;
}
export function complaintSampler(request: Transport = jsonRequest) {
  // Share precisely the same bounded city-wide source pages across a single operator batch.
  let city: Promise<Sample> | undefined;
  const read = async (box: BBox) => ({
    features: await fetchTraffy(box, request),
    retrievedAt: new Date().toISOString(),
  });
  return async (box: BBox) => {
    if (box.join() === DEFAULT_BBOX.join()) return read(box);
    const sample = await (city ??= read(BANGKOK_EXTENT));
    return {
      ...sample,
      features: sample.features.filter((f) => inside([f.lon, f.lat], box)),
    };
  };
}
export async function acquire(
  box: BBox,
  areaLabel: string,
  complaints = complaintSampler(),
  request: Transport = jsonRequest,
) {
  const routing = routingBox(box);
  const [tickets, map] = await Promise.allSettled([
    complaints(box),
    loadOSM(
      routing,
      "combined",
      (input) => {
        const { features, ways } = parseOSM(input, box);
        // An empty, successful provider response is distinct from an invalid membership.
        const raw = input.elements.some(
          (r) => r.type === "way" && street(tags(r)),
        )
          ? ingest(input, box, routing)
          : null;
        return {
          features,
          ways,
          raw,
          adapter: input.adapter,
          retrievedAt: input.retrievedAt,
          upstreamTimestamp: input.upstreamTimestamp,
        };
      },
      request,
    ),
  ]);
  if (map.status === "rejected")
    throw new Error("OSM acquisition failed", { cause: map.reason });
  const m = map.value,
    c = tickets.status === "fulfilled" ? tickets.value : null;
  const complaintScope =
    box.join() === DEFAULT_BBOX.join() ? "Pathum Wan" : "Bangkok-wide";
  const note =
    "Up to 3,000 recent " +
    complaintScope +
    " reports, classified and filtered by coordinates; incomplete sample.";
  const dataset: UrbanDataset = {
    schemaVersion: "1",
    bbox: box,
    mode: "real",
    areaLabel,
    generatedAt: new Date().toISOString(),
    features: [...m.features, ...(c?.features ?? [])],
    ways: m.ways,
    sources: [
      {
        id: "osm",
        name: "OpenStreetMap",
        status: "cached",
        fetchedAt: m.retrievedAt,
        recordCount: m.features.length + m.ways.length,
        attribution: "© OpenStreetMap contributors (ODbL)",
        note: m.adapter,
      },
      {
        id: "traffy",
        name: "Traffy Fondue",
        status: c ? "cached" : "unavailable",
        fetchedAt: c?.retrievedAt ?? null,
        recordCount: c?.features.length ?? 0,
        attribution: "Traffy Fondue and Bangkok Metropolitan Administration",
        note: c ? note : "Provider unavailable. No complaint input.",
      },
    ],
    warnings: [
      "OpenStreetMap baskets are an incomplete inventory. All proposed sites require field verification.",
      c ? note : "Traffy Fondue unavailable. Complaint activity is unknown.",
    ],
  };
  return {
    dataset,
    raw: m.raw,
    upstreamTimestamp: m.upstreamTimestamp,
    complaintFailure:
      tickets.status === "rejected" ? safeError(tickets.reason) : null,
  };
}
export function safeError(err: unknown): string {
  if (!(err instanceof Error)) return "Provider request failed";
  const message = err.message
    .replace(/https?:\/\/\S+/g, "[provider]")
    .slice(0, 180);
  return message + (err.cause ? " (" + safeError(err.cause) + ")" : "");
}
