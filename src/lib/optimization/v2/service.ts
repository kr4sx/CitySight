import { Work, limit } from "../spatial";
import type { PlanningRequest, PlanningResponse } from "./contracts";
import { cachedSurface } from "./cache";
import { context } from "./context";
import { evaluate } from "./layout";
import { generate } from "./generate";
import { targetResult } from "./target";
export function plan(r: PlanningRequest): PlanningResponse {
  const work = new Work(),
    base = {
      version: "2" as const,
      datasetMode: r.dataset.mode,
      warnings: [...r.dataset.warnings],
    };
  if (r.operation === "demand")
    return {
      ...base,
      operation: r.operation,
      surface: cachedSurface(r.dataset, r.surface, work),
    };
  const make = (s: typeof r.scenario) =>
    context(r.dataset, r.topology ?? [], s, work);
  if (r.operation === "compare") {
    let count = 0;
    const alternatives = r.alternatives.map((a) => {
      const c = make(a.scenario ?? r.scenario);
      count += c.points.length;
      limit(count <= 30000, "comparison cells");
      return {
        id: a.id,
        network: c.routes.network,
        evaluation: evaluate(c, a.layout),
      };
    });
    if (r.alternatives.some((a) => a.scenario))
      base.warnings.push(
        "Scenario overrides may change the basis of comparison.",
      );
    const reference = alternatives[0].evaluation,
      delta = (a: number | null, b: number | null) =>
        a === null || b === null ? null : a - b;
    return {
      ...base,
      operation: r.operation,
      alternatives,
      deltas: alternatives.slice(1).map(({ id, evaluation: e }) => ({
        id,
        coveragePP: delta(e.metrics.coveragePct, reference.metrics.coveragePct),
        meanDistanceM: delta(
          e.metrics.weightedMeanDistanceM,
          reference.metrics.weightedMeanDistanceM,
        ),
        costTHB:
          (Math.round(e.costs.totalTHB * 100) -
            Math.round(reference.costs.totalTHB * 100)) /
          100,
      })),
    };
  }
  const c = make(r.scenario),
    network = c.routes.network;
  if (r.operation === "prepare")
    return {
      ...base,
      operation: r.operation,
      network,
      surface: c.model,
      candidates: c.g.sites,
    };
  if (r.operation === "evaluate")
    return {
      ...base,
      operation: r.operation,
      network,
      evaluation: evaluate(c, r.layout),
    };
  const generated = generate(c);
  const evaluation = evaluate(c, generated.layout);
  if (r.scenario.targetCoveragePct !== undefined)
    generated.plan.target = targetResult(c, evaluation, generated.bounds);
  return {
    ...base,
    operation: r.operation,
    network,
    surface: c.model,
    evaluation,
    plan: generated.plan,
  };
}
