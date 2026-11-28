// Aggregate local release evidence. Use the existing planner with its public wire contract.
import assert from "node:assert/strict";
import { examples } from "./examples";
import type { PreparedSnapshot } from "../../src/lib/data/areas/contract";
const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname))
  throw new Error("Use a local production build");
async function run() {
  for (const [label, bbox] of examples) {
    const url = new URL("/api/areas/resolve", base);
    url.searchParams.set("bbox", bbox.join());
    const start = performance.now();
    const first = await fetch(url,{headers:{"Accept-Encoding":"gzip"}});
    assert.equal(first.headers.get("Content-Encoding"),"gzip");
    assert.equal(first.status, 200);
    const s: PreparedSnapshot = await first.json();
    const initialMs = performance.now() - start;
    assert.deepEqual(s.bbox, bbox);
    assert(s.network);
    const times = [];
    for (let i = 0; i < 10; i++) {
      const t = performance.now();
      const repeat = await fetch(url);
      assert.equal(repeat.headers.get("etag"), first.headers.get("etag"));
      await repeat.arrayBuffer();
      times.push(performance.now() - t);
    }
    const conditional = await fetch(url, {
      headers: { "If-None-Match": first.headers.get("etag")! },
    });
    assert.equal(conditional.status, 304);
    const dataset = { ...s.dataset, ways: s.network.ways };
    const body = JSON.stringify({
      version: "2",
      operation: "prepare",
      dataset,
      topology: s.network.topology,
      scenario: {
        distance: { mode: "walking", maxSnapM: 35 },
        surface: { method: "gaussian", bandwidthM: 75 },
        coverageRadiusM: 150,
        policy: {
          mode: "add",
          maxNewBins: 8,
          installationCostTHB: 7500,
          budgetTHB: 60000,
        },
      },
    });
    const t = performance.now(),
      response = await fetch(new URL("/api/optimize/v2", base), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
    const reply = await response.json();
    assert.equal(response.status, 200, JSON.stringify(reply.error));
    assert.equal(reply.operation, "prepare");
    times.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        label,
        snapshotId: s.snapshotId,
        httpInitialMs: +initialMs.toFixed(2),
        httpWarmMedianMs: +((times[4] + times[5]) / 2).toFixed(2),
        walkingRequestBytes: Buffer.byteLength(body),
        walkingPrepareMs: +(performance.now() - t).toFixed(2),
        candidates: reply.candidates.length,
        status: response.status,
      }),
    );
  }
  assert.equal((await fetch(new URL("/api/data?mode=demo", base))).status, 400);
  assert.equal(
    (
      await fetch(
        new URL(
          "/api/data/pedestrian-network/v2/planning?bbox=" +
            examples[1][1].join(),
          base,
        ),
      )
    ).status,
    400,
  );
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
