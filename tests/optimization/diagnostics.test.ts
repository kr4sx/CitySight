import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DEFAULT_BBOX, type Coordinate, type UrbanDataset } from "../../src/lib/contracts";
import { AreaStore } from "../../src/lib/data/areas/cache";
import { plan } from "../../src/lib/optimization/v2/service";
import { generate } from "../../src/lib/optimization/v2/generate";
import { evaluate } from "../../src/lib/optimization/v2/layout";
import { targetResult } from "../../src/lib/optimization/v2/target";
import { context } from "../../src/lib/optimization/v2/context";
import { Work } from "../../src/lib/optimization/spatial";
import { wireDataset } from "../../src/lib/optimization/v2/transport";
import type { LayoutBin, PlanningScenario } from "../../src/lib/optimization/v2/contracts";
import { dataset } from "./fixture";

const s:PlanningScenario = {distance:{mode:"straight_line"}, coverageRadiusM:40, coverageDiagnostics:true, targetCoveragePct:100,
  policy:{mode:"add",budgetTHB:2,installationCostTHB:1,maxNewBins:2}};
const empty = { ...dataset,ways:[] };

test("the public 93.8% regression preserves the exact union with a certified minimum fallback",async () => {
  const recorded = JSON.parse(await readFile("docs/audits/coverage-gap/reported-layout.json","utf8"));
  const file = await new AreaStore("data/bangkok").get(DEFAULT_BBOX);
  assert(file);
  const snapshot=JSON.parse(file.plain.toString());
  assert.equal(snapshot.snapshotId,recorded.snapshotId);
  const base={version:"2" as const, ...wireDataset(snapshot.dataset,null,false), scenario:{...recorded.scenario,coverageDiagnostics:true}};
  const old=plan({...base,operation:"evaluate",layout:recorded.layout});
  const now=plan({...base,operation:"generate"});
  assert(old.operation==="evaluate" && now.operation==="generate");
  assert.ok(now.evaluation.feasible);
  assert.deepEqual(now.evaluation.cells.map(c=>c.covered),old.evaluation.cells.map(c=>c.covered));
  assert.equal(now.evaluation.layout.filter(b=>b.action==="install").length,49);
  assert.equal(now.evaluation.costs.totalTHB,367500);
  assert.equal(now.plan.target?.fallbackMinimumCertified,true);
  assert.equal(now.plan.target?.certificate,"site_union");
  assert.ok(Math.abs(now.plan.target!.upperBoundPct!-93.81674319723712)<1e-9);
  const gaps=now.evaluation.cells.filter(c=>c.gap);
  assert.equal(gaps.length,107);
  assert.ok(gaps.every(c=>c.gap!.reason==="outside_candidate_radius" && c.gap!.nearestCandidateDistanceM!>150));
  assert.ok(now.evaluation.layout.filter(b=>b.action==="install").every(b=>b.exclusiveDemand>0));
  const diag=now.evaluation.coverageDiagnostics!;
  assert.ok(Math.abs(diag.uncoveredDemand-(diag.causes.outside_candidate_radius??0))<1e-12);
});

test("screened and manual-layout upper bounds have distinct domains",()=>{
  const bin:LayoutBin={id:"manual",coordinate:[0.00022,0.00022]};
  const r=plan({operation:"evaluate",version:"2",dataset:empty,scenario:s,layout:[bin]});
  assert(r.operation==="evaluate");
  assert.equal(r.evaluation.feasible,false);
  const diag=r.evaluation.coverageDiagnostics!;
  assert.equal(diag.screenedUpperBoundPct,0);
  assert.equal(diag.upperBoundPct,100);
  const noLayout=plan({operation:"evaluate",version:"2",dataset:empty,scenario:s,layout:[]});
  assert(noLayout.operation==="evaluate");
  assert.ok(noLayout.evaluation.coverageDiagnostics!.causes.no_candidates!>0);

  const noDiag=plan({operation:"evaluate",version:"2",dataset:empty,scenario:{...s,coverageDiagnostics:false},layout:[bin]});
  assert(noDiag.operation==="evaluate");
  assert.equal(noDiag.evaluation.coverageDiagnostics,undefined);
});

test("separation blocking further additions never masquerades as a site-union certificate",()=>{
  const d: UrbanDataset={...dataset,features:[0.00023,0.00162].map((lon,i)=>({id:"f"+i,lon,lat:0.0002,source:"demo",kind:"food"}))};
  const r=plan({operation:"generate",version:"2",dataset:d,scenario:{...s,minSeparationM:200}});
  assert(r.operation==="generate");
  assert.equal(r.plan.target?.status,"heuristic_shortfall");
  assert.ok(Math.abs(r.plan.target!.upperBoundPct!-100)<1e-10);
  assert.equal(r.plan.target?.certificate,null);
  assert.equal(r.plan.target?.fallbackMinimumCertified,false);
  assert.ok(r.evaluation.cells.some(cell=>cell.gap?.reason==="separation"));
  assert.ok(r.evaluation.cells.filter(cell=>cell.gap).every(cell=>cell.gap?.candidateCanCover && !cell.gap.eligibleAfterSeparation));
});

test("budget and maximum bin count report their own certificates; work ceilings cannot prove infeasibility",()=>{
  for (const [maxNewBins,budgetTHB,certificate,stop] of [[0,2,"installation_bound","installation_limit"],[2,0,"budget_bound","budget_exhausted"]] as const){
    const scenario={...s,policy:{mode:"add" as const,maxNewBins,budgetTHB,installationCostTHB:1}};
    const r=plan({operation:"generate",version:"2",dataset,scenario});
    assert(r.operation==="generate");
    assert.ok(Math.abs(r.plan.target!.upperBoundPct!-100)<1e-10);
    assert.equal(r.plan.target?.certificate,certificate);
    assert.equal(r.plan.stopReason,stop);
  }
  const work=new Work(), c=context(dataset,[],s,work);
  work.add("search",35000001);
  const interrupted=generate(c);
  assert.equal(interrupted.plan.stopReason,"work_limit");
  assert.equal(targetResult(c,evaluate(c,interrupted.layout),interrupted.bounds).status,"heuristic_shortfall");
});

test("multisource walking agrees with independent analytic positions, including same-edge and disconnected targets",()=>{
  const a=[0,0] as Coordinate,b=[0.002,0] as Coordinate,n=[0,0.001] as Coordinate,e=[0.002,0.001] as Coordinate;
  const d:UrbanDataset={...dataset,ways:[
    {...dataset.ways[0],id:"a",coordinates:[a,b]},{...dataset.ways[0],id:"b",coordinates:[n,e]}]};
  const topology=d.ways.map((w,i)=>({wayId:w.id,nodeIds:[i+"u",i+"v"]}));
  const c=context(d,topology,{...s,distance:{mode:"walking",maxSnapM:35}},new Work());
  const point=(x:number,y:number)=>c.g.plane.project([x,y]);
  const sources=[point(0.0005,0.00005),point(0.00175,0)];
  const targets=[point(0.00075,0.00004),point(0.0016,0),point(0.0004,0.001),point(0.0008,0.0005)];
  const nearest=c.routes.nearestSources(sources,targets);
  assert.ok(Math.abs(nearest[0] - (Math.abs(targets[0][0]-sources[0][0])+targets[0][1]+sources[0][1]))<1e-8);
  assert.ok(Math.abs(nearest[1] - Math.abs(targets[1][0]-sources[1][0]))<1e-8);
  assert.equal(nearest[2],Infinity);assert.equal(nearest[3],Infinity);
  for(const [i,v] of nearest.entries()) assert.equal(v,Math.min(...sources.map(p=>c.routes.distances(p,targets)[i])));
});

test("uncovered unsnappable cells do not acquire an artificial walking distance",()=>{
  const d:UrbanDataset={...dataset,features:[{id:"outside",source:"demo",kind:"food",lon:0.001,lat:0.00086}]};
  const r=plan({version:"2",operation:"generate",dataset:d,scenario:{...s,distance:{mode:"walking",maxSnapM:20}},
    topology:[{wayId:"foot",nodeIds:["a","b"]}]});
  assert(r.operation==="generate");
  assert.equal(r.plan.target?.upperBoundPct,0);
  const gap=r.evaluation.cells.find(cell=>cell.gap)?.gap;
  assert.equal(gap?.reason,"unsupported_snap");assert.equal(gap?.nearestCandidateDistanceM,null);
  assert.equal(gap?.candidateCanCover,false);
});
