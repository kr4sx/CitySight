// Aggregate local release evidence. Use the existing planner with its public wire contract.
import assert from "node:assert/strict";
import { examples } from "./examples";
import type { PreparedSnapshot } from "../../src/lib/data/areas/contract";
import { wireDataset } from "../../src/lib/optimization/v2/transport";
const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname))
  throw new Error("Use a local production build");
async function run() {
  for (const [label, bbox] of examples) {
    const url = new URL("/api/areas/resolve", base);
    url.searchParams.set("bbox", bbox.join());
    const start = performance.now();
    const first = await fetch(url, { headers: { "Accept-Encoding": "gzip" } });
    assert.equal(first.headers.get("Content-Encoding"), "gzip");
    assert.equal(first.status, 200);
    const s: PreparedSnapshot = await first.json();
    const initialMs = performance.now() - start;
    assert.deepEqual(s.bbox, bbox);
    assert(s.network);
    assert(first.headers.has("X-CitySight-Snapshot-Age-Seconds"));
    assert(["fresh", "stale"].includes(first.headers.get("X-CitySight-Freshness")!));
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
    const wire = {
      version: "2",
      operation: "prepare",
      ...wireDataset(s.dataset, s.network, true),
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
    };
    const body = JSON.stringify(wire);
    const t = performance.now(),
      response = await fetch(new URL("/api/optimize/v2", base), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
    const reply = await response.json();
    assert.equal(response.status, 200, JSON.stringify(reply.error));
    assert.equal(reply.operation, "prepare");
    const fullMs = performance.now() - t;
    const reference = JSON.stringify({
      version: wire.version, operation: wire.operation, scenario: wire.scenario,
      datasetRef: { snapshotId: s.snapshotId, bbox, geometry: "walking" },
    });
    const refStart = performance.now();
    const ref = await fetch(new URL("/api/optimize/v2", base), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: reference,
    });
    assert.equal(ref.status, 200);
    const refReply = await ref.json();
    assert.deepEqual(refReply.candidates, reply.candidates);
    const referenceMs = performance.now() - refStart;
    times.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        label,
        snapshotId: s.snapshotId,
        httpInitialMs: +initialMs.toFixed(2),
        httpWarmMedianMs: +((times[4] + times[5]) / 2).toFixed(2),
        walkingRequestBytes: Buffer.byteLength(body),
        walkingPrepareMs: +fullMs.toFixed(2),
        referenceBytes: Buffer.byteLength(reference),
        referencePrepareMs: +referenceMs.toFixed(2),
        candidates: reply.candidates.length,
        status: response.status,
      }),
    );
  }
  const lookup = (bbox: string) => fetch(new URL("/api/areas/resolve?bbox=" + bbox, base));
  const parent: PreparedSnapshot = await (await lookup(examples[1][1].join())).json();
  const child: PreparedSnapshot = await (await lookup("100.559,13.735,100.561,13.737")).json();
  assert.equal(child.derivedFrom, parent.snapshotId);
  assert.notEqual(child.areaId, parent.areaId);
  assert.deepEqual(child.provenance, parent.provenance);
  assert.equal(child.freshUntil, parent.freshUntil);
  assert.deepEqual(child.network?.studyBbox, child.bbox);
  assert.equal((await lookup("100.563,13.736,100.568,13.738")).status, 404);
  assert.equal((await lookup("100,12,101,13")).status, 400);
  assert.equal((await lookup(examples[1][1].join() + "&refresh=1")).status, 400);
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
