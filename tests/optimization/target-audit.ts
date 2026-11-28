import { readFileSync } from "node:fs";
import type { StreetWay, UrbanDataset } from "../../src/lib/contracts";
import { plan } from "../../src/lib/optimization/v2/service";
import type { LayoutPolicy, WayTopology } from "../../src/lib/optimization/v2/contracts";

/** Point this audit at responses from the actual application. The script never acquires or modifies data. */
function audit() {
  const [dataFile, compactFile] = process.argv.slice(2);
  if (!dataFile || !compactFile) throw Error("Provide paths to the real dataset and its compact pedestrian network");
  const read = (path: string) => JSON.parse(readFileSync(path,"utf8"));
  const data: UrbanDataset = read(dataFile);
  const network: { studyBbox: number[]; ways: StreetWay[]; topology: WayTopology[] } = read(compactFile);
  if (data.mode !== "real" || data.bbox.join(",") !== network.studyBbox.join(",")) throw Error("Expected aligned real inputs");
  for (const walking of [false,true]) for (const movable of [false,true]) for (const targetCoveragePct of [25,80,100]) {
    const common = { maxNewBins: 20, budgetTHB: 150000, installationCostTHB: 7500 };
    const policy: LayoutPolicy = movable ? { mode: "relocate", ...common, relocationCostTHB: 2500,
      movableBinIds: data.features.filter(f => f.kind === "bin").map(f => f.id) } : { mode:"add", ...common };
    const result = plan({
      version:"2",operation:"generate",dataset: walking ? { ...data, ways: network.ways } : data,
      topology: walking ? network.topology : undefined,
      scenario: { policy, targetCoveragePct, coverageRadiusM: 150, surface:{ method:"gaussian",bandwidthM:75 },
        distance: walking ? { mode:"walking", maxSnapM:35 } : { mode:"straight_line" } },
    });
    if (result.operation !== "generate" || !result.plan.target || !result.evaluation.feasible) throw Error("Missing feasible target evaluation");
    console.log(JSON.stringify({ walking,movable,...result.plan.target }));
  }
}
audit();
