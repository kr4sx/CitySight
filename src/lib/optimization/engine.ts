import type {
  OptimizationRequest,
  OptimizationResult,
  BinRecommendation,
} from "../contracts";
import { affordable, installationTotal } from "./budget";
import { Work, distance, limit } from "./spatial";
import { surface } from "./v2/surface";
import { geometry } from "./v2/geometry";
export function optimize({
  dataset,
  settings,
}: OptimizationRequest): OptimizationResult {
  const work = new Work(),
    g = geometry(dataset, [], true, work),
    s = surface(dataset, {}, work);
  const occupied = s.cells.filter((c) => c.demand > 0),
    points = occupied.map((c) => g.plane.project(c.coordinate)),
    radius = settings.coverageRadiusM;
  limit(
    points.length * g.existing.length <= 16e6 &&
      points.length * g.sites.length <= 16e6,
    "distance pairs",
  );
  const before = points.map(() => Infinity);
  for (const b of g.existing) {
    const p = g.plane.project(b.coordinate);
    points.forEach((c, i) => {
      before[i] = Math.min(before[i], distance(c, p));
    });
  }
  const after = [...before],
    reverse = points.map(() => [] as number[]),
    rows: number[][] = [],
    gains: number[] = [];
  let links = 0;
  g.sites.forEach((b, j) => {
    const p = g.plane.project(b.coordinate),
      row: number[] = [];
    let gain = 0;
    points.forEach((c, i) => {
      if (before[i] > radius && distance(c, p) <= radius) {
        limit(++links <= 1e6, "coverage links");
        row.push(i);
        reverse[i].push(j);
        gain += occupied[i].demand;
      }
    });
    rows.push(row);
    gains.push(gain);
  });
  const recommendations: BinRecommendation[] = [],
    max = affordable(
      settings.budgetTHB,
      settings.costPerBinTHB,
      settings.maxNewBins,
    );
  while (recommendations.length < max) {
    let best = -1,
      highest = 1e-12;
    gains.forEach((v, i) => {
      if (v > highest + (best >= 0 ? 1e-12 : 0)) {
        best = i;
        highest = v;
      }
    });
    if (best < 0) break;
    const site = g.sites[best],
      p = g.plane.project(site.coordinate);
    for (const i of rows[best])
      if (after[i] > radius)
        for (const j of reverse[i]) gains[j] -= occupied[i].demand;
    points.forEach((c, i) => {
      after[i] = Math.min(after[i], distance(c, p));
    });
    gains[best] = -Infinity;
    recommendations.push({
      id: site.id,
      lon: site.coordinate[0],
      lat: site.coordinate[1],
      rank: recommendations.length + 1,
      costTHB: settings.costPerBinTHB,
      marginalDemandCovered: highest,
      reasons: ["Highest remaining modelled demand within the service radius."],
      siteStatus: site.status,
    });
  }
  const known = !!g.existing.length && s.scenarioTotal > 0;
  function summary(ds: number[]) {
    let covered = 0,
      sum = 0,
      uncovered = 0;
    ds.forEach((d, i) => {
      const score = occupied[i].demand;
      sum += score * d;
      if (d <= radius) covered += score;
      else if (score >= 0.2) uncovered++;
    });
    return {
      pct: known ? (100 * covered) / s.scenarioTotal : null,
      mean: known ? sum / s.scenarioTotal : null,
      high: known ? uncovered : null,
    };
  }
  const pre = summary(before),
    post = summary(after);
  return {
    modelVersion: "1.0.0",
    mode: dataset.mode,
    warnings: [
      ...dataset.warnings,
      ...(!g.existing.length
        ? ["No mapped inventory available for baseline coverage."]
        : []),
    ],
    recommendations,
    cells: occupied.map((c, i) => ({
      id: c.id,
      lon: c.coordinate[0],
      lat: c.coordinate[1],
      score: c.demand,
      factors: { ...c.factors },
      coveredBefore: known ? before[i] <= radius : null,
      coveredAfter: known ? after[i] <= radius : null,
    })),
    metrics: {
      existingMappedBins: g.existing.length,
      recommendedNewBins: recommendations.length,
      totalCostTHB: installationTotal(
        settings.costPerBinTHB,
        recommendations.length,
      ),
      baselineCoveragePct: pre.pct,
      proposedCoveragePct: post.pct,
      coverageImprovementPP:
        post.pct !== null && pre.pct !== null ? post.pct - pre.pct : null,
      baselineMeanDistanceM: pre.mean,
      proposedMeanDistanceM: post.mean,
      baselineUncoveredHighDemandCells: pre.high,
      proposedUncoveredHighDemandCells: post.high,
    },
  };
}
