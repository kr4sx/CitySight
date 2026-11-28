import type { Coordinate, UrbanDataset } from "../../contracts";
import { Work, distance, inside } from "../spatial";
import type { WayTopology, PlanningScenario, LayoutBin } from "./contracts";
import { geometry } from "./geometry";
import { routing } from "./routing";
import { cachedSurface } from "./cache";
export function context(
  dataset: UrbanDataset,
  topology: WayTopology[],
  scenario: PlanningScenario,
  work: Work,
) {
  const model = cachedSurface(dataset, scenario.surface, work),
    g = geometry(dataset, topology, scenario.policy.mode === "add", work),
    routes = routing(g, scenario.distance, work);
  const points = model.cells.map((c) => g.plane.project(c.coordinate)),
    originals = new Map(g.existing.map((b) => [b.id, b]));
  const metric = (a: Coordinate, b: Coordinate) => {
    work.add("distance");
    return distance(g.plane.project(a), g.plane.project(b));
  };
  function action(b: LayoutBin) {
    const original = originals.get(b.existingBinId ?? "");
    if (!original) return "install";
    return metric(b.coordinate, original.coordinate) <= 0.01
      ? "retain"
      : "relocate";
  }
  function cost(b: LayoutBin) {
    const a = action(b),
      p = scenario.policy;
    return a === "install"
      ? Math.round(p.installationCostTHB * 100)
      : a === "relocate" && p.mode === "relocate"
        ? Math.round(p.relocationCostTHB * 100)
        : 0;
  }
  const distancesToGrid = routes.targetDistances(points);
  function distances(b: LayoutBin, radius = Infinity) {
    return distancesToGrid(g.plane.project(b.coordinate), radius);
  }
  return {
    model,
    g,
    routes,
    dataset,
    scenario,
    work,
    points,
    originals,
    metric,
    action,
    cost,
    distances,
    inArea: (b: LayoutBin) => inside(b.coordinate, dataset.bbox),
  };
}
export type Context = ReturnType<typeof context>;
