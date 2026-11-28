import test from "node:test";
import assert from "node:assert/strict";
import { describeSources } from "../../src/components/sources/provenance";
import { stampDataset } from "../../src/components/state/scenarios";
import { sourcesCsv } from "../../src/components/lib/csv";
import { formatDateTime } from "../../src/components/lib/format";
import { DEFAULT_BBOX, type UrbanDataset } from "../../src/lib/contracts";

const fetchedAt = "2026-11-28T12:25:27Z";
const sample: UrbanDataset = {
  schemaVersion: "1", bbox: DEFAULT_BBOX, mode: "real", generatedAt: "2026-11-29T01:00:00Z", areaLabel: "Test area",
  features: [
    { kind: "complaint", id: "t1", source: "traffy", observedAt: "2026-10-20T12:30:00+07:00", lon: 100.53, lat: 13.74 },
    { kind: "complaint", id: "t2", source: "traffy", observedAt: "2026-09-28T01:00:00Z", lon: 100.53, lat: 13.74 },
    { kind: "complaint", id: "t3", source: "traffy", lon: 100.53, lat: 13.74 },
    { kind: "food", id: "n1", source: "osm", observedAt: fetchedAt, lon: 100.53, lat: 13.74 },
  ],
  ways: [], warnings: [],
  sources: [
    { id: "traffy", name: "Traffy", status: "cached", fetchedAt, attribution: "Traffy and BMA", recordCount: 3 },
    { id: "osm", name: "OpenStreetMap", status: "cached", fetchedAt, attribution: "© OpenStreetMap contributors", recordCount: 1 },
  ],
};

test("source evidence preserves original dates independently of retrieval, latest row edit and rendered time", () => {
  const [complaints, osm] = describeSources(sample);
  assert.equal(complaints.firstObservedAt, "2026-09-28T01:00:00.000Z");
  assert.equal(complaints.lastObservedAt, "2026-10-20T05:30:00.000Z");
  assert.equal(complaints.datedComplaints, 2);
  assert.equal(complaints.complaints, 3);
  assert.equal(complaints.fetchedAt, fetchedAt);
  assert.deepEqual([osm.bins, osm.pois, osm.streets, osm.upstreamTimestamp], [0, 1, 0, undefined]);
  assert.match(formatDateTime(fetchedAt), /19:25 Bangkok \(UTC\+7\)/);
  const saved = stampDataset(sample, false);
  assert.deepEqual(saved.sources, [complaints, osm]);
  const csv = sourcesCsv(saved.sources);
  for (const value of [fetchedAt, complaints.firstObservedAt!, complaints.lastObservedAt!, osm.attribution]) assert.ok(csv.includes(value));
});

test("unavailable sources retain unknown counts and supplied provider epochs survive snapshotting", () => {
  const unavailable = describeSources({ ...sample, sources: [{ ...sample.sources[0], status: "unavailable", fetchedAt: null }] })[0];
  assert.equal(unavailable.complaints, undefined);
  assert.equal(unavailable.firstObservedAt, undefined);
  const upstreamTimestamp = "2026-11-27T11:00:00Z";
  const saved = stampDataset({ ...sample, sources: [{ ...sample.sources[1], upstreamTimestamp }] }, false);
  assert.equal(saved.sources[0].upstreamTimestamp, upstreamTimestamp);
});
