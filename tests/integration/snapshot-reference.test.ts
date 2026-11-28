import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BBOX, type UrbanDataset } from "../../src/lib/contracts";
import {
  datasetKey,
  registerSnapshot,
  snapshotReference,
} from "../../src/components/lib/snapshot-reference";
import { expandReference } from "../../src/lib/optimization/v2/resolve-reference";
import { wireDataset } from "../../src/lib/optimization/v2/transport";
import { handle, planning } from "../../src/lib/optimization/request";
import { plan } from "../../src/lib/optimization/v2/service";
import type { StudyAreaSnapshot } from "../../src/lib/study-area";

const data: UrbanDataset = {
  schemaVersion: "1",
  mode: "real",
  areaLabel: "Test fixture",
  bbox: DEFAULT_BBOX,
  generatedAt: "2026-11-28T12:00:00Z",
  sources: [
    {
      id: "test",
      name: "Test",
      status: "cached",
      recordCount: 1,
      attribution: "Test",
      fetchedAt: "2026-11-28T12:00:00Z",
    },
  ],
  warnings: [],
  ways: [],
  features: [
    { source: "test", kind: "food", id: "test:1", lon: 100.53, lat: 13.7414 },
  ],
};
const area: StudyAreaSnapshot = {
  schemaVersion: "1",
  bbox: DEFAULT_BBOX,
  snapshotId: "9".repeat(64),
  dataset: data,
  network: null,
};
const query = {
  version: "2",
  operation: "demand",
  datasetRef: {
    snapshotId: area.snapshotId,
    bbox: DEFAULT_BBOX,
    geometry: "observations",
  },
};

function dispatch(value: unknown, lookup = async () => area) {
  return handle(
    new Request("https://example.com/api/optimize/v2", {
      method: "POST",
      body: JSON.stringify(value),
    }),
    planning,
    plan,
    (v) => expandReference(v, lookup),
  );
}
test("explicit and referenced requests produce identical cold and repeated demand", async () => {
  const r = await dispatch({
    version: "2",
    operation: "demand",
    ...wireDataset(data, null, false),
  });
  const baseline = await r.json();
  for (let i = 0; i < 2; i++) {
    const ref = await dispatch(query);
    assert.equal(ref.status, 200);
    assert.deepEqual(await ref.json(), baseline);
  }
});
test("reject stale references and missing walking topology without substituting different data", async () => {
  assert.equal(
    (
      await dispatch({
        ...query,
        datasetRef: { ...query.datasetRef, snapshotId: "8".repeat(64) },
      })
    ).status,
    409,
  );
  const walking = {
    ...query,
    operation: "generate",
    datasetRef: { ...query.datasetRef, geometry: "walking" },
    scenario: { distance: { mode: "walking" } },
  };
  assert.equal((await dispatch(walking)).status, 409);
  assert.equal(
    (
      await dispatch(query, async () => ({
        ...area,
        bbox: [100.55, 13.74, 100.56, 13.75],
      }))
    ).status,
    409,
  );
});
test("malformed and mixed payloads fail before looking up any snapshot", async () => {
  let calls = 0;
  const lookup = async () => {
    calls++;
    return area;
  };
  for (const body of [
    { ...query, dataset: data },
    { ...query, topology: [] },
    { ...query, datasetRef: { ...query.datasetRef, bbox: [-1, 0, 1, 1] } },
    { ...query, datasetRef: { ...query.datasetRef, geometry: "walking" } },
    {
      ...query,
      datasetRef: { ...query.datasetRef, url: "https://example.com" },
    },
  ])
    assert.equal((await dispatch(body, lookup)).status, 400);
  assert.equal(calls, 0);
});
test("browser cache isolates equal-size input objects and coalesces only supported immutable identities", () => {
  const a = structuredClone(data),
    b = structuredClone(data);
  b.features[0].lat += 0.00001;
  assert.notEqual(datasetKey(a), datasetKey(b));
  registerSnapshot(a, "fixture-fake");
  assert.equal(snapshotReference(a, false), null);
  registerSnapshot(a, area.snapshotId);
  assert.deepEqual(snapshotReference(a, true), {
    snapshotId: area.snapshotId,
    bbox: a.bbox,
    geometry: "walking",
  });
  const copy = structuredClone(a);
  registerSnapshot(copy, area.snapshotId);
  assert.equal(datasetKey(copy), datasetKey(a));
  assert.notEqual(datasetKey(a), datasetKey(b));
});
