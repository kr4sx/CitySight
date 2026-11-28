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
    const etag = 'W/"' + item.key.split(":")[1] + '"';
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
    const compressed = request.headers
      .get("Accept-Encoding")
      ?.split(",")
      .some((token) =>
        /^\s*gzip\s*(?:;\s*q=(?:1(?:\.0+)?|0\.\d*[1-9]\d*))?\s*$/i.test(token),
      );
    if (compressed) headers["Content-Encoding"] = "gzip";
    return new Response(new Uint8Array(compressed ? item.gzip : item.plain), {
      headers,
    });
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
