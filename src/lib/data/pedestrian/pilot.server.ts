import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { project } from "./planning";
import type { PedestrianSnapshot } from "./contract";
export async function network(compact: boolean) {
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
