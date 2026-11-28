import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BBOX } from "@/lib/contracts";
import type { PreparedSnapshot } from "@/lib/data/areas/contract";
import { AreaStore } from "@/lib/data/areas/cache";
import { plan } from "@/lib/optimization/v2/service";
import { expandReference } from "@/lib/optimization/v2/resolve-reference";
import { handle, planning } from "@/lib/optimization/request";
import { scenarioSchemas } from "@/lib/assistant/scenario-tools";
import { checkedSavedRevision, openSaved, runVariants } from "@/components/assistant/scenario-actions";
import { comparisonResult, freshName, variantSettings } from "@/components/assistant/scenario-comparison";
import { initPlanner, plannerReducer } from "@/components/planner/state";
import { observedBins } from "@/components/planner/usePlanner";
import { registerSnapshot } from "@/components/lib/snapshot-reference";

const variant=(label:string,budgetTHB:number)=>({label,budgetTHB,coverageRadiusM:null,distance:null,existingBins:null,targetCoveragePct:null});

test("comparison schemas limit fanout, reject unknown inputs and preserve untouched assumptions",()=>{
  const three=[variant("A",10000),variant("B",20000),variant("C",30000)];
  assert.ok(scenarioSchemas.scenario_run_comparison.safeParse({variants:three}).success);
  assert.ok(!scenarioSchemas.scenario_run_comparison.safeParse({variants:[...three,...three]}).success);
  assert.ok(!scenarioSchemas.scenario_run_comparison.safeParse({variants:[three[0],{...three[1],price:0}]}).success);
  const settings=initPlanner([]).settings;
  const changed=variantSettings(settings,{...three[0],targetCoveragePct:80,existingBins:"allow_relocations",distance:"walking"});
  assert.equal(changed.objective,"target");assert.equal(changed.targetBudgetTHB,10000);
  assert.equal(changed.mode,"relocation");assert.equal(changed.distanceMode,"network");
  assert.deepEqual(changed.demand,settings.demand);assert.equal(settings.mode,"expansion");
  assert.equal(freshName("B",new Set(["b","b (2)"])),"B (3)");
});

test("three real Siam–Chula budget scenarios match engine results and reopen the exact saved geometry with undo",async(t)=>{
  const stored=await new AreaStore("data/bangkok").get(DEFAULT_BBOX);
  assert.ok(stored);
  const snapshot:PreparedSnapshot=JSON.parse(stored.plain.toString("utf8"));
  registerSnapshot(snapshot.dataset,snapshot.snapshotId);
  const requests:string[]=[];
  t.mock.method(globalThis,"fetch",async (path:string,options:RequestInit)=>{
    assert.equal(path,"/api/optimize/v2");
    requests.push(JSON.parse(options.body as string).operation);
    return handle(new Request("https://local.invalid/api/optimize/v2",options),planning,plan,value=>expandReference(value,async()=>snapshot));
  });
  const state=initPlanner(observedBins(snapshot.dataset));
  const editor={data:snapshot.dataset,network:snapshot.network,state,fixture:false,snapshotId:snapshot.snapshotId};
  const signal=new AbortController().signal;
  const plans=await runVariants(editor,[variant("Budget",15000),variant("Budget",30000),variant("Budget",45000)],new Set(["budget"]),signal,()=>{});
  assert.equal(new Set(plans.map(p=>p.id)).size,3);
  assert.deepEqual(plans.map(p=>p.name),["Budget (2)","Budget (3)","Budget (4)"]);
  assert.equal(requests.filter(op=>op==="generate").length,3);
  const saved=plans[0];
  assert.equal(checkedSavedRevision(plans,saved.id,saved.savedAt,editor.snapshotId,snapshot.bbox),saved);
  assert.throws(()=>checkedSavedRevision(plans,saved.id,"prior revision",editor.snapshotId,snapshot.bbox),/revision/);
  assert.throws(()=>checkedSavedRevision(plans,saved.id,saved.savedAt,"other snapshot",snapshot.bbox),/active area/);
  const comparison=comparisonResult(plans);
  assert.equal(comparison.intervals.length,2);assert.equal(comparison.warnings.length,0);
  for(const [i,p] of plans.entries()) {
    assert.equal(p.dataset.snapshotId,snapshot.snapshotId);
    assert.equal(comparison.rows[i].costTHB,p.costs.totalTHB);
    assert.equal(comparison.rows[i].coveragePct,p.metrics.coveragePct);
    assert.ok(p.report.metrics.newInstallations>0);assert.ok(p.costs.totalTHB<=p.settings.budgetTHB!);
  }
  const open=await openSaved(plans[0],editor,signal);
  assert.equal(open.result.evaluation.metrics.coveragePct,plans[0].metrics.coveragePct);
  assert.deepEqual(open.result.evaluation.layout.map(b=>[b.id,b.coordinate]),plans[0].evaluatedLayout.map(b=>[b.id,b.coordinate]));
  const applied=plannerReducer(state,{type:"openSaved",from:state.editSeq,...open});
  const undo=plannerReducer(applied,{type:"undo"}),redo=plannerReducer(undo,{type:"redo"});
  assert.deepEqual(undo.settings,state.settings);assert.deepEqual(undo.layout,state.layout);
  assert.deepEqual(redo.settings,applied.settings);assert.deepEqual(redo.layout,applied.layout);
  await assert.rejects(openSaved(plans[0],{...editor,snapshotId:"changed"},signal),/matching snapshot/);
  assert.equal(comparisonResult([plans[0],{...plans[1],dataset:{...plans[1].dataset,snapshotId:"changed"}}]).intervals.length,0);
  await assert.rejects(runVariants(editor,[variant("cancel",15000),variant("cancel",30000)],new Set(),AbortSignal.abort(),()=>{}));
  assert.equal(requests.filter(op=>op==="generate").length,3);
});
