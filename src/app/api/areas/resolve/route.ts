import path from "node:path";
import { AreaStore } from "@/lib/data/areas/cache";
import { InvalidArea, parseArea } from "@/lib/data/areas/geography";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const store = new AreaStore(path.join(process.cwd(), "data/bangkok"));
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    if (params.size !== 1) throw new InvalidArea("Supply one bbox parameter");
    const box = parseArea(params.get("bbox"));
    const item = await store.get(box);
    if (!item)
      return Response.json(
        { error: "This Bangkok rectangle has not been prepared." },
        { status: 404, headers: { "Cache-Control": "public, max-age=15" } },
      );
    const etag = 'W/"' + item.snapshotId + '"';
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=0, s-maxage=60",
      Vary: "Accept-Encoding",
      ETag: etag,
      "X-CitySight-Freshness":
        Date.now() < Date.parse(item.freshUntil) ? "fresh" : "stale",
      "X-CitySight-Snapshot-Age-Seconds": String(
        Math.max(
          0,
          Math.floor((Date.now() - Date.parse(item.persistedAt)) / 1000),
        ),
      ),
    };
    if (
      request.headers
        .get("If-None-Match")
        ?.split(",")
        .some((token) => token.trim() === etag || token.trim() === "*")
    )
      return new Response(null, { status: 304, headers });
    // Next's HTTP server negotiates gzip for JSON. Supplying encoded bytes here double-compresses it.
    return new Response(new Uint8Array(item.plain), {headers});
  } catch (e) {
    const invalid = e instanceof InvalidArea;
    return Response.json(
      {
        error: invalid
          ? e.message
          : "Verified geographical snapshot temporarily unavailable.",
      },
      { status: invalid ? 400 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
