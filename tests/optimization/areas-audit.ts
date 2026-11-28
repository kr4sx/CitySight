import assert from "node:assert/strict";
import path from "node:path";
import { auditArea } from "../../scripts/areas/audit";
import { preparedAreas } from "../../src/lib/area-catalog";
import { AreaStore } from "../../src/lib/data/areas/cache";
import type { PreparedSnapshot } from "../../src/lib/data/areas/snapshot";
import { planning } from "../../src/lib/optimization/request";
import { plan } from "../../src/lib/optimization/v2/service";
import { wireDataset } from "../../src/lib/optimization/v2/transport";
import type { LayoutPolicy, PlanningScenario } from "../../src/lib/optimization/v2/contracts";

async function main() {
  const directory = path.resolve("data/bangkok");
  const store = new AreaStore(directory);
  for (const area of preparedAreas) {
    const sourceAudit = await auditArea(directory, area.bbox);
    const item = await store.get(area.bbox);
    assert.ok(item);
    const snapshot: PreparedSnapshot = JSON.parse(item.plain.toString("utf8"));
    assert.ok(snapshot.network);
    const sources = snapshot.dataset.sources.map(source => {
      assert.ok(source.attribution && source.fetchedAt && Number.isFinite(Date.parse(source.fetchedAt)));
      const count = [...snapshot.dataset.features,...snapshot.dataset.ways].filter(f => f.source === source.id).length;
      assert.equal(count,source.recordCount);
      return { id:source.id, count, fetchedAt:source.fetchedAt, attribution:source.attribution,
        upstreamTimestamp:snapshot.provenance.find(s=>s.sourceId===source.id)?.upstreamTimestamp ?? null };
    });
    const results = [];
    for (const distance of ["straight_line","walking"] as const) {
      const walking = distance === "walking";
      const base = { version: "2" as const, ...wireDataset(snapshot.dataset,snapshot.network,walking) };
      const run = (operation: unknown) => plan(planning.parse(operation));
      const demand = (method: "grid"|"gaussian") => {
        const r = run({ ...base, operation: "demand", surface: { method,bandwidthM:75 } });
        assert.ok(r.operation==="demand"); return r.surface;
      };
      const grid=demand("grid"), kde=demand("gaussian");
      assert.ok(Math.abs(grid.observedTotal-kde.observedTotal)<1e-9);
      for (const movable of [false,true]) for (const target of [false,true]) {
        const prices = { budgetTHB:60000, installationCostTHB:7500, maxNewBins:8 };
        const policy:LayoutPolicy = movable ? {...prices, mode:"relocate", relocationCostTHB:2500,
          movableBinIds: snapshot.dataset.features.filter(f=>f.kind==="bin").map(f=>f.id)}
          : {...prices, mode:"add"};
        const scenario:PlanningScenario = { policy, coverageRadiusM:150,
          distance: walking?{mode:"walking",maxSnapM:35}:{mode:"straight_line"},
          surface:{method:"gaussian",bandwidthM:75}, ...(target?{targetCoveragePct:25}:{}) };
        const generated=run({...base, operation:"generate", scenario});
        assert.ok(generated.operation==="generate");
        const layout=generated.evaluation.layout.map(({id,coordinate,existingBinId})=>({id,coordinate,...(existingBinId?{existingBinId}:{})}));
        const exact=run({...base, operation:"evaluate",scenario,layout});
        assert.ok(exact.operation==="evaluate");
        assert.deepEqual(generated.evaluation,exact.evaluation);
        assert.ok(exact.evaluation.feasible);
        const counts=exact.evaluation.layout.reduce((c,b)=>{c[b.action]++;return c},{retain:0,relocate:0,install:0});
        assert.equal(counts.retain+counts.relocate,sourceAudit.counts.bin);
        if (!movable) assert.equal(counts.relocate,0);
        const status=generated.plan.target?.status;
        if(target) assert.ok(status);
        if(walking) assert.equal(generated.network.status,"node_topology");
        results.push({distance,movable,objective:target?"target_25pct":"budget",status,counts,totalTHB:exact.evaluation.costs.totalTHB,
          coveragePct:exact.evaluation.metrics.coveragePct,lowerBound:generated.plan.target?.lowerBoundNewBins,
          routedWays:walking?generated.network.routedWays:undefined});
      }
    }
    console.log(JSON.stringify({area:area.name,bbox:area.bbox,snapshotId:snapshot.snapshotId,
      points:snapshot.dataset.features.length,streets:snapshot.dataset.ways.length,counts:sourceAudit.counts,sources,
      originalDatedObservations:sourceAudit.observationsWithOriginalTimestamps,networkSha256:snapshot.networkSha256,results}));
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
