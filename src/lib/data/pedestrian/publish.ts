import { access, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { loadOSM } from "../osm";
import { ingest, ROUTING_BOX } from "./ingest";
async function main() {
  const path = resolve("src/lib/data/pedestrian/siam-chula.v2.json");
  if (!process.argv.includes("--refresh")) {
    try {
      await access(path);
      console.log("Reusing pilot snapshot");
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  const data = await loadOSM(ROUTING_BOX, true, ingest);
  const tmp = path + "." + randomUUID() + ".tmp";
  await writeFile(tmp, JSON.stringify(data) + "\n", { flag: "wx" });
  await rename(tmp, path);
  console.log(
    JSON.stringify({
      source: data.source,
      nodes: data.nodes.length,
      ways: data.ways.length,
    }),
  );
}
main().catch(() => {
  console.error(
    "Pedestrian extraction failed. Check source access and member validity.",
  );
  process.exitCode = 1;
});
