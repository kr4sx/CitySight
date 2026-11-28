import test from "node:test";
import assert from "node:assert/strict";
import { ingest } from "../../src/lib/data/pedestrian/ingest";
import { attachNetwork, project } from "../../src/lib/data/pedestrian/planning";
import type { OsmInput } from "../../src/lib/data/osm";
import type { UrbanDataset } from "../../src/lib/contracts";
import { networkStatistics } from "../../src/lib/data/pedestrian/statistics";
const nodes = [
  [100.53, 13.74],
  [100.532, 13.74],
  [100.531, 13.739],
  [100.531, 13.741],
].map(([lon, lat], i) => ({ type: "node", id: i + 1, lon, lat }));
const base = {
  type: "way",
  id: 1,
  nodes: [1, 2],
  tags: { highway: "footway", oneway: "yes" },
};
const input: OsmInput = {
  adapter: "osm-map",
  url: "https://api.openstreetmap.org/api/0.6/map.json",
  retrievedAt: "2026-11-28T00:00:00Z",
  upstreamTimestamp: null,
  elements: [
    ...nodes,
    base,
    {
      ...base,
      id: 2,
      nodes: [3, 4],
      tags: { highway: "steps", bridge: "yes" },
    },
  ],
};
test("original IDs determine adjacency even when a bridge and footway cross", () => {
  const raw = ingest(input),
    full = project(raw);
  assert.deepEqual(
    full.topology.map((w) => w.nodeIds),
    [
      ["1", "2"],
      ["3", "4"],
    ],
  );
  assert.equal(raw.ways[1].binPlacement, "excluded");
  assert.equal(full.ways[1].walkable, true);
  assert.equal(full.topology[0].wheelchair, "unknown");
  assert.deepEqual(full.ways[0].coordinates, [
    [100.53, 13.74],
    [100.532, 13.74],
  ]);
  assert.equal(networkStatistics(raw).components, 2);
  assert.equal(networkStatistics(raw).withBridgeOrTunnelEvidence, 1);
  assert.throws(() => attachNetwork({ mode: "demo" } as UrbanDataset, raw));
});
test("dangling or conflicting identities fail closed", () => {
  for (const elements of [
    input.elements.slice(1),
    [...input.elements, { ...nodes[0], lat: 12 }],
    [...input.elements, { ...base, nodes: [2, 1] }],
  ])
    assert.throws(() => ingest({ ...input, elements }));
});
test("barriers, foot directions, conditionals and vehicle oneway", () => {
  for (const [extra, walkable] of [
    [{ "oneway:foot": "yes" }, false],
    [{ oneway: "yes" }, true],
    [{ "foot:conditional": "yes @ (sunrise-sunset)" }, false],
    [{ sidewalk: "separate" }, true],
  ] as const) {
    const raw = ingest({
      ...input,
      elements: [...nodes, { ...base, tags: { ...base.tags, ...extra } }],
    });
    assert.equal(project(raw).ways[0].walkable, walkable);
  }
  const raw = ingest({
    ...input,
    elements: [
      { ...nodes[0], tags: { barrier: "gate" } },
      ...nodes.slice(1),
      base,
    ],
  });
  assert.equal(raw.nodes[0].passage, "unknown");
  assert.equal(raw.nodes[0].binPlacement, "excluded");
  assert.equal(project(raw).ways[0].walkable, false);
});
