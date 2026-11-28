import test from "node:test";
import assert from "node:assert/strict";
import { diagnoseCoverage } from "../../src/lib/optimization/v2/diagnostics";
import { context } from "../../src/lib/optimization/v2/context";
import { evaluate } from "../../src/lib/optimization/v2/layout";
import { projection, Work } from "../../src/lib/optimization/spatial";
import { joinCells } from "../../src/components/planner/api-v2";
import { cellShapes, diagnosticCells, targetConclusion } from "../../src/components/planner/coverage-diagnostics";
import { dataset } from "../optimization/fixture";
import type { PlanningScenario, TargetCoverageResult } from "../../src/lib/optimization/v2/contracts";

test("map classes, gap causes and clipped cell shapes agree with exact evaluation, including a moved site", () => {
  const scenario:PlanningScenario = {distance:{mode:"straight_line"}, surface:{method:"gaussian",bandwidthM:50},
    policy:{mode:"add",budgetTHB:100,installationCostTHB:1,maxNewBins:100}, coverageRadiusM:50};
  const c = context(dataset,[],scenario,new Work());
  for (const site of [c.g.sites[0],c.g.sites.at(-1)!]) {
    const e = evaluate(c,[{id:"edited",coordinate:site.coordinate}]);
    const diagnosis=diagnoseCoverage(c,e);
    const ui=diagnosticCells(joinCells(c.model,e),e);
    assert.ok(ui.every(cell=>cell.demand>0));
    const covered=ui.filter(cell=>cell.classification==="covered").reduce((sum,cell)=>sum+cell.demand,0);
    assert.ok(Math.abs(100*covered/c.model.scenarioTotal-e.metrics.coveragePct!)<1e-7);
    const gaps=ui.filter(cell=>cell.classification!=="covered");
    assert.ok(Math.abs(gaps.reduce((sum,cell)=>sum+cell.demand,0)-diagnosis.uncoveredDemand)<1e-10);
    const shapes=cellShapes(dataset.bbox,ui,{covered:false,uncovered:true,unroutable:true});
    assert.deepEqual(shapes.features.map(f=>f.properties!.id),gaps.map(cell=>cell.id));
    const plane=projection(dataset.bbox);
    for(const shape of shapes.features) {
      assert.ok(shape.geometry.type==="Polygon");
      const points=shape.geometry.coordinates[0];
      const [[west,south],[east],[,north]]=points.map(p=>plane.project([p[0],p[1]]));
      assert.ok(east-west<=50.00001 && north-south<=50.00001 && east<=plane.width+1e-8 && north<=plane.height+1e-8);
    }
  }
});

test("infeasibility wording requires an engine certificate", () => {
  const legacy={status:"infeasible_on_candidates"} as TargetCoverageResult;
  assert.match(targetConclusion(legacy),/different feasible layout/);
  assert.match(targetConclusion({...legacy,certificate:"site_union"}),/union/);
  assert.match(targetConclusion({...legacy,certificate:"installation_bound"}),/allowed bin count/);
  assert.match(targetConclusion({...legacy,certificate:"budget_bound"}),/spending limit/);
});
