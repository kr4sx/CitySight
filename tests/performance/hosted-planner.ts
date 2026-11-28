// Read-only end-to-end HTTP comparison. Caller may preload an origin-scoped preview authenticator.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DEFAULT_BBOX } from "../../src/lib/contracts";
import type { StudyAreaSnapshot } from "../../src/lib/study-area";
import type {
  LayoutBin,
  PlanningScenario,
} from "../../src/lib/optimization/v2/contracts";
import { wireDataset } from "../../src/lib/optimization/v2/transport";

async function main() {
  const preview = new URL(process.argv[2]);
  const baseline = new URL(process.argv[3] ?? "https://citysight.vercel.app");
  const path = "/api/areas/resolve?bbox=" + DEFAULT_BBOX.join(",");
  const t0 = performance.now();
  const snapshotReply = await fetch(new URL(path, preview), {
    redirect: "error",
  });
  assert.equal(snapshotReply.status, 200);
  const area: StudyAreaSnapshot = await snapshotReply.json();
  const fetchMs = Math.round(performance.now() - t0);
  const etag = snapshotReply.headers.get("etag");
  assert.ok(etag, "Missing snapshot ETag");
  const conditional = await fetch(new URL(path, preview), {
    headers: { "If-None-Match": etag },
    redirect: "error",
  });
  assert.equal(conditional.status, 304);
  assert.equal(await conditional.text(), "");
  assert.deepEqual(area.bbox, DEFAULT_BBOX);
  assert.equal(area.dataset.mode, "real");
  assert.ok(area.network);
  // The old strict envelope predates upstreamTimestamp. This metadata is display-only.
  const legacy = {
    ...area.dataset,
    sources: area.dataset.sources.map(
      ({ upstreamTimestamp: _epoch, ...source }) => source,
    ),
  };
  const explicit = wireDataset(legacy, area.network, true);
  const scenario: PlanningScenario = {
    distance: { mode: "walking", profile: "pedestrian", maxSnapM: 35 },
    surface: { method: "gaussian", bandwidthM: 75 },
    policy: {
      mode: "add",
      budgetTHB: 60000,
      installationCostTHB: 7500,
      maxNewBins: 8,
    },
    coverageRadiusM: 150,
  };
  const digest = (value: unknown) =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const samples: Record<string, number[]> = {},
    bytes: Record<string, number> = {},
    signatures: Record<string, string> = {};
  for (let run = 0; run < 5; run++) {
    // Alternate order to avoid systematically warming one path first.
    for (const mode of run % 2 ? ["ref", "explicit"] : ["explicit", "ref"]) {
      let layout: LayoutBin[] = [];
      for (const operation of ["demand", "prepare", "generate", "evaluate"]) {
        const walking = operation !== "demand";
        const spatial =
          mode === "ref"
            ? {
                datasetRef: {
                  snapshotId: area.snapshotId,
                  bbox: area.bbox,
                  geometry: walking ? "walking" : "observations",
                },
              }
            : walking
              ? explicit
              : wireDataset(legacy, null, false);
        const body = JSON.stringify({
          version: "2",
          operation,
          ...spatial,
          ...(walking ? { scenario } : { surface: scenario.surface }),
          ...(operation === "evaluate" ? { layout } : {}),
        });
        const t = performance.now();
        const reply = await fetch(
          new URL("/api/optimize/v2", mode === "ref" ? preview : baseline),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            redirect: "error",
          },
        );
        assert.equal(
          reply.status,
          200,
          mode + " " + operation + " " + reply.status,
        );
        const result = await reply.json();
        const key = mode + "." + operation;
        (samples[key] ??= []).push(performance.now() - t);
        bytes[key] = Buffer.byteLength(body);
        const checked =
          operation === "demand"
            ? result.surface
            : operation === "prepare"
              ? [result.candidates, result.network]
              : [
                  result.evaluation.metrics,
                  result.evaluation.layout,
                  result.evaluation.costs,
                ];
        const hash = digest(checked);
        if (operation === "generate")
          layout = result.evaluation.layout.map(
            ({ id, coordinate, existingBinId }: LayoutBin) => ({
              id,
              coordinate,
              ...(existingBinId ? { existingBinId } : {}),
            }),
          );
        if (signatures[operation])
          assert.equal(
            hash,
            signatures[operation],
            "Numerical or layout difference for " + operation,
          );
        else signatures[operation] = hash;
      }
    }
  }
  const stats = Object.fromEntries(
    Object.entries(samples).map(([key, s]) => {
      const warm = s.slice(1).sort((a, b) => a - b);
      return [
        key,
        {
          firstMs: Math.round(s[0]),
          repeatMedianMs: Math.round((warm[1] + warm[2]) / 2),
          requestBytes: bytes[key],
        },
      ];
    }),
  );
  console.log(
    JSON.stringify({
      snapshotId: area.snapshotId,
      points: area.dataset.features.length,
      streets: area.dataset.ways.length,
      areaLoadMs: fetchMs,
      rounds: 5,
      baseline: baseline.host,
      preview: preview.host,
      stats,
      signatures,
    }),
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
