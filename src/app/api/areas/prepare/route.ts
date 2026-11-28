import { parseArea, InvalidArea } from "@/lib/data/areas/geography";
import { acquireInitialArea } from "@/lib/data/areas/hosted.server";
import { resolveStudyArea } from "@/lib/study-area.server";
import { InputError } from "@/lib/optimization/spatial";

export const runtime = "nodejs";
export const maxDuration = 180;
export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    if (process.env.CITYSIGHT_INITIAL_AREA !== "enabled")
      throw new InputError("Initial acquisition is disabled on this deployment.",403);
    if (request.headers.get("origin") !== url.origin || request.headers.get("x-citysight-area-action") !== "initial")
      throw new InputError("Confirm the rectangle in CitySight to request its initial acquisition.",403);
    if (url.search.length>100 || url.searchParams.size!==1) throw new InputError("Supply one bounding box.");
    if (Number(request.headers.get("content-length")) > 0) throw new InputError("Send the rectangle in the URL only.");
    // Vercel supplies an empty ReadableStream on a bodyless POST.
    if (request.body) {
      const reader = request.body.getReader();
      try {
        const first = await reader.read();
        if (!first.done) {
          await reader.cancel();
          throw new InputError("Send the rectangle in the URL only.");
        }
      } finally { reader.releaseLock(); }
    }
    const bbox = parseArea(url.searchParams.get("bbox"));
    try { await resolveStudyArea(bbox); }
    catch (e) {
      if (!(e instanceof InputError && e.status===404)) throw e;
      // Vercel supplies this value. Global DB quotas still apply independently of client identity.
      const client = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim().slice(0,64) || "shared";
      await acquireInitialArea(bbox,client);
    }
    return Response.json({ready:true},{headers:{"Cache-Control":"no-store"}});
  } catch (e) {
    const status=e instanceof InvalidArea ? 400 : e instanceof InputError ? e.status : 503;
    return Response.json({error:e instanceof InvalidArea || e instanceof InputError ? e.message : "The genuine source acquisition could not be completed. Choose a prepared area or retry later."},
      {status,headers:{"Cache-Control":"no-store",...(status===429?{"Retry-After":"300"}:{})}});
  }
}
