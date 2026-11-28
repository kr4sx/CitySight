import { resolveStudyArea } from "@/lib/study-area.server";
import { validStudyBox } from "@/lib/study-area";
import { InputError } from "@/lib/optimization/spatial";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const keys = [...query.keys()];
    const raw = query.get("bbox") ?? "";
    const bbox = raw.split(",").map(Number);
    if (keys.length !== 1 || keys[0] !== "bbox" || raw.length > 90 ||
      !raw.split(",").every(part => /^\d+(?:\.\d+)?$/.test(part)) || !validStudyBox(bbox))
      throw new InputError("Invalid Bangkok study rectangle");
    const snapshot = await resolveStudyArea(bbox);
    return Response.json(snapshot, { headers: {"Cache-Control":"public, max-age=30, s-maxage=60", ETag: '"'+snapshot.snapshotId+'"'} });
  } catch (error) {
    return Response.json({error: error instanceof InputError ? error.message : "Stored geographical data is unavailable."},
      {status: error instanceof InputError ? error.status : 503, headers: {"Cache-Control":"no-store"}});
  }
}
