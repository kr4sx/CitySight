import {
  DEFAULT_AREA_LABEL,
  DEFAULT_BBOX,
  type BBox,
  type DataSourceStatus,
  type StreetWay,
  type UrbanDataset,
  type UrbanFeature,
} from "../contracts";
import { coordinate, numeric } from "./provider";
import { fetchTraffy } from "./traffy";
import { fetchOSM } from "./osm";
import { rpc } from "./store.server";
export class InvalidQuery extends Error {}
export function parameters(url: string) {
  const params = new URL(url).searchParams;
  const mode = params.get("mode") ?? "real";
  if (mode !== "real") throw new InvalidQuery("Only genuine data is available");
  const box = params.has("bbox")
    ? params.get("bbox")!.split(",").map(numeric)
    : DEFAULT_BBOX;
  const [w, s, e, n] = box;
  if (
    box.length !== 4 ||
    !coordinate(w, s) ||
    !coordinate(e, n) ||
    w >= e ||
    s >= n ||
    e - w > 0.0500000001 ||
    n - s > 0.0500000001
  )
    throw new InvalidQuery("Invalid bounding box");
  if (
    w < DEFAULT_BBOX[0] ||
    s < DEFAULT_BBOX[1] ||
    e > DEFAULT_BBOX[2] ||
    n > DEFAULT_BBOX[3]
  )
    throw new InvalidQuery(
      "Use /api/areas/resolve for Bangkok study areas outside the pilot",
    );
  return { mode, bbox: box as BBox };
}
export interface Records {
  features: UrbanFeature[];
  ways: StreetWay[];
}
type Stored = Records & {
  sources: (Omit<DataSourceStatus, "status"> & { lastError: string | null })[];
};
export async function readDataset(
  bbox: BBox,
  live = new Set<string>(),
): Promise<UrbanDataset> {
  const stored = await rpc<Stored>("binsight_read_dataset", { p_bbox: bbox });
  const warnings = [
    "Mapped baskets are an incomplete inventory. Commercial and transit locations are demand proxies.",
  ];
  const sources = stored.sources.map(
    ({ lastError, ...s }): DataSourceStatus => {
      const notes: string[] = [];
      if (!s.fetchedAt)
        notes.push("No successful covering snapshot. Activity is unknown.");
      else if (Date.now() - Date.parse(s.fetchedAt) >= 3600000)
        notes.push("Historical snapshot (at least one hour old).");
      if (lastError) notes.push("Recent refresh failed.");
      if (s.id === "traffy")
        notes.push("Bounded complaint sample, classified from public reports.");
      for (const note of notes) warnings.push(s.name + ": " + note);
      return {
        ...s,
        status: s.fetchedAt
          ? live.has(s.id)
            ? "live"
            : "cached"
          : "unavailable",
        note: notes.join(" ") || undefined,
      };
    },
  );
  return {
    schemaVersion: "1",
    mode: "real",
    areaLabel:
      bbox.toString() === DEFAULT_BBOX.toString()
        ? DEFAULT_AREA_LABEL
        : "Requested study area",
    bbox,
    generatedAt: new Date().toISOString(),
    sources,
    warnings,
    features: stored.features,
    ways: stored.ways,
  };
}
export function rows({ features, ways }: Records) {
  return [
    ...features.map(({ id, kind, source, lon, lat, observedAt, ...extra }) => ({
      source_record_id: id.slice(source.length + 1),
      family: kind === "complaint" || kind === "bin" ? kind : "poi",
      geometry: { type: "Point", coordinates: [lon, lat] },
      observed_at: observedAt,
      payload: { kind, ...extra },
    })),
    ...ways.map(
      ({
        id,
        source,
        coordinates,
        highway,
        walkable,
        binPlacement,
        excludedPlacementNodes,
      }) => ({
        source_record_id: id.slice(source.length + 1),
        family: "street",
        geometry: { type: "LineString", coordinates },
        payload: { highway, walkable, binPlacement, excludedPlacementNodes },
      }),
    ),
  ];
}
export async function refresh(bbox: BBox) {
  const live = new Set<string>();
  const jobs = await Promise.allSettled(
    ["traffy", "osm"].map(async (source) => {
      const args = { p_source: source, p_bbox: bbox };
      const token = await rpc<string | null>("binsight_claim_refresh", args);
      if (!token) return;
      let records: Records;
      try {
        records =
          source === "osm"
            ? await fetchOSM(bbox)
            : { features: await fetchTraffy(bbox), ways: [] };
      } catch {
        await rpc("binsight_finish_refresh", {
          ...args,
          p_token: token,
          p_rows: null,
          p_error: "Source retrieval failed or response incomplete",
        });
        return;
      }
      if (
        await rpc<boolean>("binsight_finish_refresh", {
          ...args,
          p_token: token,
          p_rows: rows(records),
          p_error: null,
        })
      )
        live.add(source);
    }),
  );
  if (jobs.some((r) => r.status === "rejected"))
    throw new Error("Snapshot storage failed");
  return readDataset(bbox, live);
}
export function response(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export const failure = (e: unknown) =>
  e instanceof InvalidQuery
    ? response({ error: e.message }, 400)
    : response(
        {
          error:
            "Persistent data store unavailable. Check server bindings and migrations.",
        },
        503,
      );
