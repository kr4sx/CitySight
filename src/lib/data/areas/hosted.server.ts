import "server-only";
import { createHash, createHmac } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import type { BBox } from "../../contracts";
import { InputError } from "../../optimization/spatial";
import { rpc } from "../store.server";
import { acquire } from "./acquire";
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

export async function acquireInitialArea(bbox:BBox, client:string) {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new InputError("Area acquisition is unavailable.",503);
  const bucket = createHmac("sha256",secret).update("citysight-area-quota\0"+client).digest("hex");
  const key = {p_bbox:bbox};
  const claim = await rpc<{state:string;token?:string}>("citysight_area_claim",{...key,p_client:bucket});
  if (claim.state==="ready") return;
  if (claim.state!=="claimed" || !claim.token) throw new InputError("The shared acquisition allowance is in use. Choose a prepared area or try later.",429);
  const lease = {...key,p_token:claim.token};
  try {
    const label = "Bangkok · "+bbox.map(n=>n.toFixed(5)).join(", ");
    const acquisition = await acquire(bbox,label);
    const {snapshot} = prepare(acquisition.dataset,acquisition.raw,acquisition.upstreamTimestamp,new Date().toISOString());
    const bytes = Buffer.from(JSON.stringify(snapshot));
    if (bytes.length>4*1024*1024) throw new InputError("The selected area is too dense. Choose a smaller rectangle.",413);
    const compressed = gzipSync(bytes);
    if (compressed.length>655360) throw new InputError("The snapshot exceeds the storage limit. Choose a smaller rectangle.",413);
    if (!await rpc<boolean>("citysight_area_finish",{...lease,p_id:snapshot.snapshotId,p_blob:compressed.toString("base64")}))
      throw new InputError("The acquisition lease expired. Choose a prepared area or retry later.",503);
  } catch (error) {
    await rpc("citysight_area_finish",{...lease,p_id:null,p_blob:null}).catch(()=>{});
    throw error;
  }
}
