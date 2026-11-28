/** Run against two local production builds or origin-scoped, read-authorised previews. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const [before, after] = process.argv.slice(2);
const bbox = [100.527, 13.738, 100.542, 13.751];
const resolve = async (origin) => {
  const response = await fetch(
    new URL("/api/areas/resolve?bbox=" + bbox.join(","), origin),
    { redirect: "error" },
  );
  assert.equal(response.status, 200);
  return response.json();
};
const [previous, current] = await Promise.all([
  resolve(before),
  resolve(after),
]);
assert.equal(previous.snapshotId, current.snapshotId);
const scenario = {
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
const base = {
  version: "2",
  scenario,
  datasetRef: { bbox, snapshotId: current.snapshotId, geometry: "walking" },
};
const post = async (origin, operation, extra = {}) => {
  const body = JSON.stringify({ ...base, operation, ...extra }),
    start = performance.now();
  const reply = await fetch(new URL("/api/optimize/v2", origin), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    redirect: "error",
  });
  assert.equal(reply.status, 200, operation + " HTTP " + reply.status);
  return {
    result: await reply.json(),
    ms: Math.round(performance.now() - start),
    bytes: Buffer.byteLength(body),
  };
};
const points = (value) =>
  value.evaluation.layout.map(({ id, coordinate, existingBinId }) => ({
    id,
    coordinate,
    ...(existingBinId ? { existingBinId } : {}),
  }));
const seed = (await post(before, "generate")).result;
const layout = points(seed),
  movable = layout.find((b) => !b.existingBinId);
assert.ok(movable);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const prep = (await post(before, "prepare")).result;
const nearby = prep.candidates
  .filter((c) =>
    layout.every((b) => distance(b.coordinate, c.coordinate) > 0.0002),
  )
  .sort(
    (a, b) =>
      distance(a.coordinate, movable.coordinate) -
      distance(b.coordinate, movable.coordinate),
  );
let edited;
for (const candidate of nearby.slice(0, 10)) {
  const test = layout.map((b) =>
    b.id === movable.id ? { ...b, coordinate: candidate.coordinate } : b,
  );
  if (
    (await post(before, "evaluate", { layout: test })).result.evaluation
      .feasible
  ) {
    edited = test;
    break;
  }
}
assert.ok(edited);
const results = {},
  identity = {};
for (let i = 0; i < 6; i++)
  for (const [label, origin] of i % 2
    ? [
        ["after", after],
        ["before", before],
      ]
    : [
        ["before", before],
        ["after", after],
      ]) {
    for (const operation of ["generate", "evaluate", "compare"]) {
      const extra =
        operation === "generate"
          ? {}
          : operation === "evaluate"
            ? { layout: edited }
            : {
                alternatives: [
                  { id: "manual", layout: edited },
                  { id: "recommended", layout },
                ],
              };
      const r = await post(origin, operation, extra);
      const evaluated =
        operation === "compare"
          ? r.result.alternatives.map((a) => a.evaluation)
          : [r.result.evaluation];
      for (const e of evaluated) assert.ok(e.feasible);
      if (operation === "evaluate") assert.deepEqual(points(r.result), edited);
      const projected = evaluated.map((e) => ({
        costs: e.costs,
        coverage: e.metrics.coveragePct,
        layout: e.layout.map((b) => [b.id, b.coordinate, b.existingBinId]),
      }));
      const hash = createHash("sha256")
        .update(JSON.stringify(projected))
        .digest("hex");
      if (identity[operation]) assert.equal(hash, identity[operation]);
      else identity[operation] = hash;
      const key = label + "." + operation;
      (results[key] ??= {
        samplesMs: [],
        bytes: r.bytes,
        coveragePct: evaluated.map((e) => e.metrics.coveragePct),
      }).samplesMs.push(r.ms);
    }
  }
for (const item of Object.values(results))
  item.repeatMedianMs = item.samplesMs.slice(1).sort((a, b) => a - b)[2];
console.log(
  JSON.stringify(
    {
      snapshotId: current.snapshotId,
      origins: [before, after],
      points: current.dataset.features.length,
      streetWays: current.dataset.ways.length,
      moved: {
        id: movable.id,
        before: movable.coordinate,
        after: edited.find((b) => b.id === movable.id).coordinate,
      },
      semanticHashes: identity,
      results,
    },
    null,
    2,
  ),
);
