import "server-only";
import { createHash, createHmac } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import type { BBox } from "../../contracts";
import { InputError } from "../../optimization/spatial";
import { rpc } from "../store.server";
import { acquire, AreaSourceFailure, type ProviderBackoffs } from "./acquire";
import { AreaPolicyError, type AreaThrottle } from "./policy";
import { prepare, type PreparedSnapshot } from "./snapshot";

export const hasAreaStore = () => Boolean((process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)
  && (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY));
export async function readHostedArea(bbox: BBox): Promise<PreparedSnapshot | null> {
  if (!hasAreaStore()) return null;
  const row = await rpc<{snapshotId:string; payload:string} | null>("citysight_area_read",{p_bbox:bbox});
  if (!row) return null;
  const bytes = gunzipSync(Buffer.from(row.payload,"base64"),{maxOutputLength:4*1024*1024});
  const snap = JSON.parse(bytes.toString("utf8")) as PreparedSnapshot;
  const {snapshotId,...content} = snap;
  if (snapshotId !== row.snapshotId || snapshotId !== createHash("sha256").update(JSON.stringify(content)).digest("hex")
    || snap.dataset.mode !== "real" || snap.bbox.join() !== bbox.join() || snap.dataset.bbox.join() !== bbox.join()
    || (snap.network && snap.network.studyBbox.join() !== bbox.join())) throw new Error("Invalid stored snapshot");
  return snap;
}

export async function acquireInitialArea(bbox: BBox, client: string, requireComplete = false) {
  const secret =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new InputError("Area acquisition is unavailable.", 503);
  const bucket = createHmac("sha256", secret)
    .update("citysight-area-quota\0" + client)
    .digest("hex");
  const key = { p_bbox: bbox };
  const claim = await rpc<
    AreaThrottle | { state: "ready" } | { state: "claimed"; token: string }
  >("citysight_area_claim_v2", { ...key, p_client: bucket });
  if (claim.state === "ready") return;
  if (claim.state === "throttled") throw new AreaPolicyError(claim);
  if (claim.state !== "claimed" || !claim.token)
    throw new Error("Invalid acquisition lease");
  const lease = { ...key, p_token: claim.token };
  let backoffs: ProviderBackoffs = {};
  async function finish(id: string | null, blob: string | null) {
    const saved = await rpc<boolean>("citysight_area_finish_v2", {
      ...lease,
      p_id: id,
      p_blob: blob,
      p_provider_backoffs: backoffs,
    });
    if (!saved)
      throw new InputError(
        "CitySight could not save this acquisition within its lease and storage limits. Open a prepared area or try again later.",
        503,
      );
  }
  let id: string, blob: string;
  try {
    const label = "Bangkok · " + bbox.map((n) => n.toFixed(5)).join(", ");
    const acquisition = await acquire(bbox, label);
    backoffs = acquisition.backoffs;
    if (requireComplete && acquisition.complaintFailure) {
      if (backoffs.traffy) throw new AreaPolicyError({state:"throttled",reason:"provider",provider:"traffy",retryAfterSeconds:backoffs.traffy});
      throw new InputError("Traffy Fondue was unavailable. This request requires both sources; no new snapshot was stored.",503);
    }
    const { snapshot } = prepare(
      acquisition.dataset,
      acquisition.raw,
      acquisition.upstreamTimestamp,
      new Date().toISOString(),
    );
    const bytes = Buffer.from(JSON.stringify(snapshot));
    if (bytes.length > 4 * 1024 * 1024)
      throw new InputError(
        "The selected area is too dense. Choose a smaller rectangle.",
        413,
      );
    const compressed = gzipSync(bytes);
    if (compressed.length > 655360)
      throw new InputError(
        "The snapshot exceeds the storage limit. Choose a smaller rectangle.",
        413,
      );
    id = snapshot.snapshotId;
    blob = compressed.toString("base64");
  } catch (error) {
    if (error instanceof AreaSourceFailure) backoffs = error.backoffs;
    await finish(null, null);
    if (error instanceof AreaSourceFailure) {
      const provider =
        backoffs.osm && backoffs.osm >= (backoffs.traffy ?? 0)
          ? "osm"
          : "traffy";
      if (backoffs[provider])
        throw new AreaPolicyError({
          state: "throttled",
          reason: "provider",
          provider,
          retryAfterSeconds: backoffs[provider],
        });
      throw new InputError(
        "CitySight could not acquire usable OpenStreetMap data for this area. Open a prepared area or try again later.",
        503,
      );
    }
    throw error;
  }
  await finish(id, blob);
}
