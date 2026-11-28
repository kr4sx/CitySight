// Run from the checkout under measurement. Supply the same captured genuine JSON files to both revisions.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import type { UrbanDataset } from "../../src/lib/contracts";
import type { CompactNetwork } from "../../src/components/planner/api-v2";
import type {
  LayoutBin,
  PlanningScenario,
} from "../../src/lib/optimization/v2/contracts";

async function main() {
  const [datasetFile, networkFile, url] = process.argv.slice(2);
  const load = (path: string) => import(pathToFileURL(resolve(path)).href);
  const [{ geometry }, { routing }, { Work }, { plan }, { wireDataset }] =
    await Promise.all([
      load("src/lib/optimization/v2/geometry.ts"),
      load("src/lib/optimization/v2/routing.ts"),
      load("src/lib/optimization/spatial.ts"),
      load("src/lib/optimization/v2/service.ts"),
      load("src/components/planner/api-v2.ts"),
    ]);
  const dataset: UrbanDataset = JSON.parse(await readFile(datasetFile, "utf8"));
  const network: CompactNetwork = JSON.parse(
    await readFile(networkFile, "utf8"),
  );
  if (
    dataset.mode !== "real" ||
    network.studyBbox.join() !== dataset.bbox.join()
  )
    throw Error("Incompatible snapshot");
  const base = { version: "2", ...wireDataset(dataset, network, true) };
  const timings: Record<string, number[]> = {};
  const time = async <T>(name: string, f: () => T | Promise<T>) => {
    const start = performance.now();
    const result = await f();
    (timings[name] ??= []).push(performance.now() - start);
    return result;
  };
  const scenario: PlanningScenario = {
    policy: {
      mode: "add",
      budgetTHB: 60000,
      installationCostTHB: 7500,
      maxNewBins: 8,
    },
    distance: { mode: "walking", profile: "pedestrian", maxSnapM: 35 },
    coverageRadiusM: 150,
    surface: { method: "gaussian", bandwidthM: 75 },
  };
  const ask = async (operation: string, layout?: LayoutBin[]) => {
    const request =
      operation === "demand"
        ? { ...base, operation, surface: scenario.surface }
        : { ...base, operation, scenario, ...(layout ? { layout } : {}) };
    const key = operation;
    if (!url) return time(key, () => plan(request));
    const bytes = JSON.stringify(request);
    const answer = await time(key, async () => {
      const response = await fetch(new URL("/api/optimize/v2", url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bytes,
      });
      if (!response.ok) throw Error(key + " HTTP " + response.status);
      return response.json();
    });
    return answer;
  };
  let coverage = 0,
    layoutHash = "",
    candidateCount = 0;
  for (let run = 0; run < 6; run++) {
    const work = new Work();
    const g = await time("geometry", () =>
      geometry(base.dataset, base.topology, true, work),
    );
    await time("graph", () => routing(g, scenario.distance, work));
    await ask("demand");
    const p = await ask("prepare");
    candidateCount = p.candidates.length;
    const gen = await ask("generate");
    const layout = gen.evaluation.layout.map(
      ({ id, coordinate, existingBinId }: LayoutBin) => ({
        id,
        coordinate,
        ...(existingBinId ? { existingBinId } : {}),
      }),
    );
    const ev = await ask("evaluate", layout);
    if (
      !ev.evaluation.feasible ||
      gen.evaluation.metrics.coveragePct !== ev.evaluation.metrics.coveragePct
    )
      throw Error("Evaluation mismatch");
    coverage = ev.evaluation.metrics.coveragePct;
    layoutHash = createHash("sha256")
      .update(JSON.stringify(layout))
      .digest("hex");
  }
  console.log(
    JSON.stringify({
      transport: url ? "https" : "compute",
      points: dataset.features.length,
      ways: dataset.ways.length,
      candidateCount,
      coverage,
      layoutHash,
      timingsMs: Object.fromEntries(
        Object.entries(timings).map(([key, series]) => [
          key,
          {
            cold: +series[0].toFixed(2),
            repeatMedian: +series
              .slice(1)
              .sort((a, b) => a - b)[2]
              .toFixed(2),
          },
        ]),
      ),
    }),
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
