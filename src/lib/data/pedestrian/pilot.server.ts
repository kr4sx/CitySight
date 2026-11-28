import "server-only";
import { DEFAULT_BBOX } from "../../contracts";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { project } from "./planning";
import type { PedestrianSnapshot } from "./contract";
export async function network(compact: boolean, url?: string) {
  if (url) {
    const q = new URL(url).searchParams;
    if (
      q.size &&
      !(
        q.size === 1 &&
        q.get("bbox")?.split(",").length === 4 &&
        q
          .get("bbox")!
          .split(",")
          .every((v, i) => Number(v) === DEFAULT_BBOX[i])
      )
    ) {
      return Response.json(
        {
          error:
            "This network is limited to Siam–Chula. Use the area resolver for a paired Bangkok snapshot.",
        },
        { status: 400 },
      );
    }
  }
  try {
    const raw: PedestrianSnapshot = JSON.parse(
      await readFile(
        path.join(process.cwd(), "src/lib/data/pedestrian/siam-chula.v2.json"),
        "utf8",
      ),
    );
    const data = project(raw);
    return Response.json(
      compact ? data : { ...data, nodes: raw.nodes, wayDetails: raw.ways },
      { headers: { "Cache-Control": "public, max-age=3600, s-maxage=21600" } },
    );
  } catch {
    return Response.json(
      { error: "Verified pilot pedestrian extract unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
