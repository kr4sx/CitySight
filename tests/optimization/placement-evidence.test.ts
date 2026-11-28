import assert from "node:assert/strict";
import test from "node:test";
import type { Coordinate, StreetWay } from "../../src/lib/contracts";
import { ingest } from "../../src/lib/data/pedestrian/ingest";
import { project } from "../../src/lib/data/pedestrian/planning";
import { parseOSM, type OsmInput } from "../../src/lib/data/osm";
import { plan } from "../../src/lib/optimization/v2/service";
import { context } from "../../src/lib/optimization/v2/context";
import { Work } from "../../src/lib/optimization/spatial";
import type {
  LayoutPolicy,
  PlanningScenario,
  WayTopology,
} from "../../src/lib/optimization/v2/contracts";
import { dataset } from "./fixture";

const middle: Coordinate = [0.001, 0];
const policies: LayoutPolicy[] = [
  { mode: "add", budgetTHB: 3, installationCostTHB: 1, maxNewBins: 2 },
  {
    mode: "relocate",
    budgetTHB: 3,
    installationCostTHB: 1,
    relocationCostTHB: 0.1,
    maxNewBins: 2,
    movableBinIds: ["observed"],
  },
  { mode: "ideal", budgetTHB: 3, installationCostTHB: 1, totalBins: 2 },
];
function input(
  extra: Record<string, string>,
  nodeTags: Record<string, string>,
): OsmInput {
  return {
    adapter: "osm-map",
    url: "https://example.invalid/fixture",
    retrievedAt: dataset.generatedAt,
    upstreamTimestamp: null,
    elements: [
      { type: "node", id: 1, lon: 0, lat: 0 },
      { type: "node", id: 2, lon: middle[0], lat: middle[1], tags: nodeTags },
      { type: "node", id: 3, lon: 0.002, lat: 0 },
      {
        type: "way",
        id: 4,
        nodes: [1, 2, 3],
        tags: { highway: "footway", ...extra },
      },
    ],
  };
}
for (const kind of ["tunnel", "crossing", "excluded vertex"])
  test(
    kind +
      " screens installations without breaking passage or observed identity",
    () => {
      const source = input(
        kind === "tunnel"
          ? { tunnel: "yes" }
          : kind === "crossing"
            ? { footway: "crossing" }
            : {},
        kind === "excluded vertex" ? { highway: "crossing" } : {},
      );
      const compact = project(ingest(source));
      const ordinary = parseOSM(source, dataset.bbox);
      const onlyNode = kind === "excluded vertex";
      for (const result of [compact, ordinary]) {
        if (onlyNode)
          assert.deepEqual(result.ways[0].excludedPlacementNodes, [1]);
        else assert.equal(result.ways[0].binPlacement, "excluded");
      }
      const data = {
        ...dataset,
        ways: compact.ways.map((w) => ({ ...w, source: "demo" })),
        features: [
          ...dataset.features,
          {
            id: "observed",
            kind: "bin" as const,
            source: "demo",
            lon: middle[0],
            lat: middle[1],
          },
        ],
      };
      for (const policy of policies) {
        const scenario: PlanningScenario = {
          distance: { mode: "walking" },
          policy,
          coverageRadiusM: 50,
        };
        const req = {
          version: "2" as const,
          dataset: data,
          topology: compact.topology,
          scenario,
        };
        const pre = plan({ ...req, operation: "prepare" });
        assert.ok(pre.operation === "prepare");
        assert.equal(pre.network.links, 2);
        assert.equal(pre.candidates.length > 0, onlyNode);
        assert.ok(pre.candidates.every((b) => b.coordinate[0] !== middle[0]));
        const g = plan({ ...req, operation: "generate" });
        assert.ok(g.operation === "generate");
        if (policy.mode !== "ideal")
          assert.deepEqual(
            g.evaluation.layout.find((b) => b.existingBinId === "observed")
              ?.originalCoordinate,
            middle,
          );
        for (const b of g.evaluation.layout)
          if (b.action !== "retain" || policy.mode === "ideal")
            assert.notDeepEqual(b.coordinate, middle);
        const edit = plan({
          ...req,
          operation: "evaluate",
          layout: [
            { id: "retain", existingBinId: "observed", coordinate: middle },
            { id: "manual", coordinate: middle },
          ],
        });
        assert.ok(edit.operation === "evaluate");
        assert.ok(
          edit.evaluation.issues.some(
            (i) => i.code === "off_eligible_way" && i.binIds.includes("manual"),
          ),
        );
        if (policy.mode !== "ideal")
          assert.ok(
            !edit.evaluation.issues.some(
              (i) =>
                i.code === "off_eligible_way" && i.binIds.includes("retain"),
            ),
          );
        assert.equal(edit.evaluation.layout[1].suggestedSnap, null);
      }
    },
  );
test("permuting way IDs preserves ambiguous snaps, exact coverage and shared-node traversal", () => {
  const run = (names: string[]) => {
    const coords: Coordinate[][] = [
      [
        [0, 0.0005],
        [0.002, 0.0005],
      ],
      [
        [0.001, 0],
        [0.001, 0.001],
      ],
      [
        [0.002, 0.0005],
        [0.001, 0],
      ],
    ];
    const ways: StreetWay[] = coords.map((coordinates, i) => ({
      ...dataset.ways[0],
      id: names[i],
      coordinates,
    }));
    const topology: WayTopology[] = ways.map((w, i) => ({
      wayId: w.id,
      nodeIds: [
        ["a", "b"],
        ["c", "d"],
        ["b", "c"],
      ][i],
      structure: i === 0 ? "bridge" : "at_grade",
    }));
    const scenario: PlanningScenario = {
      distance: { mode: "walking" },
      policy: policies[0],
      coverageRadiusM: 120,
    };
    const data = { ...dataset, ways },
      ctx = context(data, topology, scenario, new Work());
    assert.equal(ctx.routes.snap(ctx.g.plane.project([0.001, 0.0005])), null);
    assert.ok(ctx.routes.snap(ctx.g.plane.project([0.002, 0.0005])));
    const r = plan({
      version: "2",
      operation: "evaluate",
      dataset: data,
      topology,
      scenario,
      layout: [{ id: "observed-position", coordinate: [0.001, 0] }],
    });
    assert.ok(r.operation === "evaluate");
    return r.evaluation.metrics;
  };
  assert.deepEqual(run(["a", "b", "c"]), run(["z", "y", "x"]));
});
