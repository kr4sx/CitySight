import { assistantEnabled } from "@/lib/assistant/flag.server";
import { placeById, searchPlaces } from "@/lib/assistant/places";

export function GET(request: Request) {
  if (!assistantEnabled())
    return Response.json(
      { error: "Planning assistant unavailable." },
      { status: 404 },
    );
  const params = new URL(request.url).searchParams;
  if (params.size === 1 && params.has("id")) {
    const place = placeById(params.get("id")!);
    return place
      ? Response.json(place)
      : Response.json({ error: "Unknown location ID." }, { status: 404 });
  }
  if (params.size === 1 && params.has("q")) {
    try {
      return Response.json(searchPlaces(params.get("q")!));
    } catch {
      /* invalid query */
    }
  }
  return Response.json(
    { error: "Use one verified place ID or a 2–80 character name." },
    { status: 400 },
  );
}
