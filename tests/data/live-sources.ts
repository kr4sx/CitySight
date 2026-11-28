import { DEFAULT_BBOX } from "../../src/lib/contracts";
import { fetchTraffy } from "../../src/lib/data/traffy";
import { fetchOSM } from "../../src/lib/data/osm";
// Single bounded retrieval per provider. Only aggregate counts leave memory.
async function main() {
  const [traffy, osm] = await Promise.allSettled([
    fetchTraffy(DEFAULT_BBOX),
    fetchOSM(DEFAULT_BBOX),
  ]);
  console.log(
    JSON.stringify({
      checkedAt: new Date().toISOString(),
      bbox: DEFAULT_BBOX,
      traffy:
        traffy.status === "fulfilled"
          ? { complaints: traffy.value.length }
          : "unavailable",
      osm:
        osm.status === "fulfilled"
          ? { features: osm.value.features.length, ways: osm.value.ways.length }
          : "unavailable",
    }),
  );
  if (traffy.status === "rejected" || osm.status === "rejected")
    process.exitCode = 1;
}
main();
