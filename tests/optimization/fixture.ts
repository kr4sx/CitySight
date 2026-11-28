import type { UrbanDataset } from "../../src/lib/contracts";
export const dataset: UrbanDataset = {
  schemaVersion: "1",
  mode: "demo",
  areaLabel: "Synthetic test",
  bbox: [0, 0, 0.002, 0.001],
  generatedAt: "2026-03-02T00:00:00Z",
  features: [
    {
      id: "complaint",
      kind: "complaint",
      source: "demo",
      lon: 0,
      lat: 0,
      complaintSubtype: "litter",
      observedAt: "2026-01-01T00:00:00Z",
      resolved: true,
    },
    ...[1, 2, 3, 4].map((n) => ({
      id: "food" + n,
      kind: "food" as const,
      source: "demo",
      lon: 0,
      lat: 0,
    })),
  ],
  ways: [
    {
      id: "foot",
      source: "demo",
      highway: "footway",
      walkable: true,
      coordinates: [
        [0, 0],
        [0.002, 0],
      ],
    },
  ],
  sources: [
    {
      id: "demo",
      name: "Synthetic fixture",
      status: "demo",
      fetchedAt: null,
      recordCount: 6,
      attribution: "BinSight synthetic test",
    },
  ],
  warnings: [],
};
