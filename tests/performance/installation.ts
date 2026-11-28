// Run with tsx from the repository root. Only the ranking + local advice are timed.
import assert from "node:assert/strict";
import path from "node:path";
import { preparedAreas } from "../../src/lib/area-catalog";
import { AreaStore } from "../../src/lib/data/areas/cache";
import type { PreparedSnapshot } from "../../src/lib/data/areas/contract";
import { wireDataset } from "../../src/lib/optimization/v2/transport";
import { Work } from "../../src/lib/optimization/spatial";
import { context } from "../../src/lib/optimization/v2/context";
import { evaluate } from "../../src/lib/optimization/v2/layout";
import { generate } from "../../src/lib/optimization/v2/generate";
import type {
  LayoutBin,
  PlanningScenario,
} from "../../src/lib/optimization/v2/contracts";
import { installationSchedule } from "../../src/lib/optimization/v2/installation";

async function main() {
  const store = new AreaStore(path.resolve("data/bangkok"));
  for (const { name, bbox } of preparedAreas) {
    const saved = await store.get(bbox);
    assert(saved);
    const snap: PreparedSnapshot = JSON.parse(saved.plain.toString());
    for (const walking of [false, true]) {
      const { dataset, topology } = wireDataset(
        snap.dataset,
        snap.network,
        walking,
      );
      const scenario: PlanningScenario = {
        policy: {
          mode: "relocate",
          movableBinIds: dataset.features
            .filter((b) => b.kind === "bin")
            .map((b) => b.id),
          installationCostTHB: 7500,
          relocationCostTHB: 2500,
          budgetTHB: 60000,
          maxNewBins: 8,
        },
        distance: walking
          ? { mode: "walking", maxSnapM: 35 }
          : { mode: "straight_line" },
        surface: { method: "gaussian", bandwidthM: 75 },
        coverageRadiusM: 150,
      };
      const make = () => context(dataset, topology ?? [], scenario, new Work());
      const c = make(),
        layout = generate(c).layout,
        exact = evaluate(c, layout);
      const hits = (b: LayoutBin) =>
        [...c.distances(b)].flatMap((d, i) =>
          d <= scenario.coverageRadiusM ? [i] : [],
        );
      const members = layout.map(hits),
        originals = c.g.existing.map(hits);
      const streets = new Map(
        layout.flatMap((bin) => {
          const hit = c.g.placement(c.g.plane.project(bin.coordinate));
          return hit && hit.d <= 1 ? [[bin.id, hit.street] as const] : [];
        }),
      );
      const run = () =>
        installationSchedule(c, exact, members, originals, streets);
      const sequence = run();
      assert.equal(sequence.unavailable, null);
      let phase: LayoutBin[] = c.g.existing.slice(),
        maxDifferencePP = 0;
      for (const step of sequence.steps) {
        const bin = layout.find((b) => b.id === step.id)!;
        phase = [
          ...phase.filter(
            (b) => !bin.existingBinId || b.existingBinId !== bin.existingBinId,
          ),
          bin,
        ];
        const evaluated = evaluate(make(), phase);
        const difference = Math.abs(
          evaluated.metrics.coveragePct! - step.cumulativePct,
        );
        maxDifferencePP = Math.max(maxDifferencePP, difference);
        assert(difference < 1e-8);
        assert.equal(evaluated.costs.totalTHB, step.spentTHB);
        if (!step.coordinated) assert(evaluated.feasible);
      }
      const timings = Array.from({ length: 21 }, () => {
        const t = performance.now();
        run();
        return performance.now() - t;
      }).sort((a, b) => a - b);
      console.log(
        JSON.stringify({
          area: name,
          snapshotId: snap.snapshotId,
          distance: scenario.distance.mode,
          actions: sequence.steps.length,
          coveragePct: exact.metrics.coveragePct,
          costTHB: exact.costs.totalTHB,
          maxDifferencePP,
          rankMedianMs: +timings[10].toFixed(3),
          rankP95Ms: +timings[19].toFixed(3),
        }),
      );
    }
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
