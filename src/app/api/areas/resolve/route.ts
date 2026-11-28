import { resolveStudyArea } from "@/lib/study-area.server";
import { InputError } from "@/lib/optimization/spatial";
import { InvalidArea, parseArea } from "@/lib/data/areas/geography";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    if (params.size !== 1) throw new InvalidArea("Supply one bbox parameter");
    const box = parseArea(params.get("bbox"));
    const snapshot = await resolveStudyArea(box);
    const etag = 'W/"' + snapshot.snapshotId + '"';
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=0, s-maxage=60",
      Vary: "Accept-Encoding",
      ETag: etag,
    };
    if (
      request.headers
        .get("If-None-Match")
        ?.split(",")
        .some((token) => token.trim() === etag)
    )
      return new Response(null, { status: 304, headers });
    // Next and the CDN negotiate a single transport encoding for this JSON response.
    return Response.json(snapshot, { headers });
  } catch (e) {
    const invalid = e instanceof InvalidArea || e instanceof InputError;
    return Response.json(
      {
        error: invalid
          ? e.message
          : "Verified geographical snapshot temporarily unavailable.",
      },
      { status: e instanceof InputError ? e.status : invalid ? 400 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
