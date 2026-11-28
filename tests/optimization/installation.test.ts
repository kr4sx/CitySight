import test from "node:test";
import assert from "node:assert/strict";
import { dataset } from "./fixture";
import type { Coordinate, UrbanFeature } from "../../src/lib/contracts";
import type {
  LayoutBin,
  PlanningScenario,
} from "../../src/lib/optimization/v2/contracts";
import { Work } from "../../src/lib/optimization/spatial";
import { context } from "../../src/lib/optimization/v2/context";
import { generate } from "../../src/lib/optimization/v2/generate";
import { evaluate } from "../../src/lib/optimization/v2/layout";
import { adviceLookup } from "../../src/lib/optimization/v2/bin-advice";

const site = (id: string, x: number): LayoutBin => ({ id, coordinate: [x, 0] });
const point = (
  kind: UrbanFeature["kind"],
  x: number,
  i: number,
): UrbanFeature => ({ id: kind + i, kind, lon: x, lat: 0, source: "demo" });
const policy = {
  mode: "add",
  budgetTHB: 30,
  installationCostTHB: 1.25,
  maxNewBins: 10,
} as const;
const scenario: PlanningScenario = {
  distance: { mode: "straight_line" },
  policy,
  coverageRadiusM: 65,
  minSeparationM: 1,
  surface: { method: "grid" },
  installationPriorities: true,
};
const study = {
  ...dataset,
  bbox: [0, 0, 0.004, 0.001] as typeof dataset.bbox,
  ways: [
    {
      ...dataset.ways[0],
      coordinates: [
        [0, 0],
        [0.004, 0],
      ] as Coordinate[],
    },
  ],
};
function setup(features: UrbanFeature[], settings = scenario) {
  return context({ ...study, features }, [], settings, new Work());
}
test("requesting priorities preserves the generated plan, layout and exact score", () => {
  const food = [0, 0.002, 0.002, 0.0038].map((x, i) => point("food", x, i));
  const withAdvice = setup(food);
  const withoutAdvice = setup(food, { ...scenario, installationPriorities: false });
  const generated = generate(withAdvice);
  assert(generated.layout.length > 0);
  assert.deepEqual(generated, generate(withoutAdvice));
  const { installation, ...scored } = evaluate(withAdvice, generated.layout);
  const { installation: absent, ...original } = evaluate(withoutAdvice, generated.layout);
  assert(installation && installation.steps.length > 0);
  assert.equal(absent, undefined);
  assert.deepEqual(scored, original);
});
test("overlaps and existing coverage are removed sequentially, every phase equals exact evaluation, and moves invalidate ranks", () => {
  const food = [0, 0, 0, 0, 0.002, 0.002, 0.0038].map((x, i) =>
    point("food", x, i),
  );
  const c = setup([...food, point("bin", 0, 0)]);
  const layout = [
    ...c.g.existing,
    site("covered", 0.00005),
    site("b", 0.00204),
    site("a", 0.002),
    site("further", 0.0038),
  ];
  const s = evaluate(c, layout).installation!;
  assert.equal(s.unavailable, null);
  assert.deepEqual(s.steps[0].advice.street, {
    wayId: "foot",
    highway: "footway",
  });
  assert.deepEqual(
    s.steps.map((r) => r.id),
    ["a", "further", "b", "covered"],
  );
  assert(s.steps[0].marginalPP > 0 && s.steps[1].marginalPP > 0);
  assert.equal(s.steps[2].marginalPP, 0);
  assert.equal(s.steps[3].marginalPP, 0);
  assert.deepEqual(evaluate(c, [...layout].reverse()).installation, s);
  const phase: LayoutBin[] = [...c.g.existing];
  for (const r of s.steps) {
    phase.push(layout.find((b) => b.id === r.id)!);
    const e = evaluate(c, phase);
    assert(Math.abs(r.cumulativePct - e.metrics.coveragePct!) < 1e-9);
    assert.equal(r.spentTHB, e.costs.totalTHB);
  }
  assert.equal(
    evaluate(
      c,
      layout.map((b) => (b.id === "a" ? site("a", 0.0001) : b)),
    ).installation!.steps[0].id,
    "b",
  );
});
test("a relocation can lose demand, zero cost has no efficiency, and a constrained swap requires coordination", () => {
  const settings: PlanningScenario = {
    ...scenario,
    policy: {
      ...policy,
      mode: "relocate",
      relocationCostTHB: 0,
      movableBinIds: ["bin0", "bin1"],
    },
  };
  const c = setup([point("food", 0, 0), point("bin", 0, 0)], settings);
  const move = { ...site("m", 0.003), existingBinId: "bin0" };
  const e = evaluate(c, [move]),
    r = e.installation!.steps[0];
  assert(r.marginalPP < 0 && r.lostPP > 0 && r.coordinated);
  assert.equal(r.efficiency, null);
  assert.equal(r.cumulativePct, e.metrics.coveragePct);
  const swap = setup(
    [point("food", 0, 0), point("bin", 0, 0), point("bin", 0.003, 1)],
    settings,
  );
  const exchange = evaluate(swap, [
    move,
    { ...site("n", 0), existingBinId: "bin1" },
  ]);
  assert(
    exchange.feasible &&
      exchange.installation!.steps.every((step) => step.coordinated),
  );
});
test("ideal phases start with reused originals only, zero demand and invalid layouts withhold rankings", () => {
  const c = setup([point("food", 0, 0), point("bin", 0, 0)], {
    ...scenario,
    policy: {
      mode: "ideal",
      totalBins: 1,
      installationCostTHB: 1,
      budgetTHB: 1,
    },
  });
  const e = evaluate(c, [site("imagined", 0.003)]);
  assert.equal(e.installation!.baselinePct, 0);
  assert.equal(e.installation!.steps[0].cumulativePct, e.metrics.coveragePct);
  assert(evaluate(setup([]), [site("a", 0)]).installation!.unavailable);
  assert(evaluate(c, []).installation!.unavailable);
});
test("classification uses geographically scoped counts, actual high-demand evidence and source availability", () => {
  const at: Coordinate = [0, 0];
  const advice = (kinds: UrbanFeature["kind"][], high = false) =>
    adviceLookup({ ...study, features: kinds.map((k, i) => point(k, 0, i)) })(
      at,
      high,
    );
  assert.equal(advice(["food", "food", "food", "market"]).type, "food");
  assert.equal(advice(["retail", "retail", "retail"]).type, "dual");
  assert.equal(advice(["transit"], true).type, "capacity");
  assert.equal(advice(["transit", "transit"]).type, "enclosed");
  assert.equal(advice(["food"]).type, "standard");
  const missing = adviceLookup({
    ...study,
    features: [...dataset.features, point("retail", 0.003, 1)],
    sources: study.sources.map((s) => ({ ...s, status: "unavailable" })),
  })(at, true);
  assert.deepEqual(missing.unavailableSources, ["demo"]);
  assert.equal(missing.type, "standard");
  const distant = adviceLookup({
    ...study,
    features: [point("market", 0.003, 1)],
  })(at, false);
  assert.equal(distant.counts.market, 0);
});

test("different action costs rank a lower-gain relocation first when it covers more demand per baht", () => {
  const settings: PlanningScenario = {
    ...scenario,
    coverageRadiusM: 55,
    policy: {
      mode: "relocate",
      budgetTHB: 20,
      installationCostTHB: 10,
      relocationCostTHB: 1,
      maxNewBins: 1,
      movableBinIds: ["bin0"],
    },
  };
  const c = setup(
    [
      point("bin", 0, 0),
      point("food", 0.0018, 0),
      ...Array.from({ length: 4 }, (_, i) => point("food", 0.0036, i + 1)),
    ],
    settings,
  );
  const layout = [
    site("install", 0.0036),
    { ...site("relocate", 0.0018), existingBinId: "bin0" },
  ];
  const [first, second] = evaluate(c, layout).installation!.steps;
  assert.equal(first.id, "relocate");
  assert(
    first.marginalPP < second.marginalPP &&
      first.efficiency! > second.efficiency!,
  );
  assert.equal(second.spentTHB, 11);
});

test("walking with no routable links has no executable sequence", () => {
  const c = context(
    { ...study, ways: [], features: [point("food", 0, 0)] },
    [],
    { ...scenario, distance: { mode: "walking", maxSnapM: 25 } },
    new Work(),
  );
  const r = evaluate(c, [site("test", 0)]);
  assert.equal(r.metrics.coveragePct, null);
  assert(r.installation!.unavailable);
});
