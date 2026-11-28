import type { UrbanDataset } from "@/lib/contracts";
import type { LayoutBin } from "@/lib/optimization/v2/contracts";
import type { ComparisonVariant } from "@/lib/assistant/scenario-tools";
import type { SavedScenario, SavedV2 } from "../state/scenarios";
import { generatePlan, evaluatePlan, walkingEligible, type CompactNetwork, type PlannerResult } from "../planner/api-v2";
import { buildSnapshot } from "../planner/snapshot";
import { restorePlanner, EDITOR_MODEL } from "../planner/draft";
import { initPlanner, plannerReducer, wireRecommended, type PlannerState, type EditBin } from "../planner/state";
import { recommendationValidity } from "../planner/validity";
import { ENGINE_GATES, hasPlacementExclusions } from "../lib/releaseGates";
import { freshName,variantSettings } from "./scenario-comparison";

export interface ScenarioEditor {
  data:UrbanDataset;
  network:CompactNetwork|null;
  state:PlannerState;
  fixture:boolean;
  snapshotId:string;
}

export function checkedSavedRevision(list:SavedScenario[], id:string, savedAt:string, snapshotId:string|null, bbox:number[]) {
  const saved=list.find(s=>s.id===id);
  if(!saved || saved.savedAt!==savedAt) throw new Error("The specified saved revision is unavailable. List current plans and review the intended record.");
  if(!snapshotId || saved.dataset.snapshotId!==snapshotId || saved.dataset.bbox.join(",")!==bbox.join(","))
    throw new Error("This change requires the exact active area and snapshot of the saved plan.");
  return saved;
}

export function savedResult(name:string,editor:ScenarioEditor,state:PlannerState,result:PlannerResult) {
  const ways=state.settings.distanceMode==="network" && editor.network ? editor.network.ways : editor.data.ways;
  const validity=recommendationValidity(result,state.settings,ENGINE_GATES,hasPlacementExclusions(ways));
  return buildSnapshot(name,editor.data,state,result,editor.fixture,validity);
}

/** All generated results stay private to the batch until its original editor is still current. */
export async function runVariants(editor:ScenarioEditor, variants:ComparisonVariant[],existingNames:Set<string>,signal:AbortSignal,checkCurrent:()=>void) {
  const staged:SavedV2[]=[];
  for(const variant of variants) {
    checkCurrent(); signal.throwIfAborted();
    const settings=variantSettings(editor.state.settings,variant);
    const walking=settings.distanceMode==="network";
    if(walking && (!ENGINE_GATES.walking || !walkingEligible(editor.data,editor.network))) throw new Error("This study area lacks an available verified walking network.");
    const ways=walking && editor.network ? editor.network.ways : editor.data.ways;
    if(!ENGINE_GATES.placement && hasPlacementExclusions(ways)) throw new Error("The current placement release gate holds this recommendation.");
    const result=await generatePlan({dataset:editor.data,network:editor.network,settings},signal);
    checkCurrent(); signal.throwIfAborted();
    const pending=plannerReducer(initPlanner(editor.state.observed,settings),{type:"generateStart"});
    const state=plannerReducer(pending,{type:"generateSuccess",from:pending.editSeq,result});
    staged.push(savedResult(freshName(variant.label,existingNames),editor,state,result));
  }
  return staged;
}

function editBin(bin:LayoutBin):EditBin {
  return {id:bin.id,kind:bin.existingBinId ? "existing":"new",existingBinId:bin.existingBinId,lon:bin.coordinate[0],lat:bin.coordinate[1]};
}

export async function openSaved(saved:SavedScenario, editor:ScenarioEditor, signal:AbortSignal) {
  if(saved.kind!=="v2") throw new Error("A classic V1 plan can be opened as a report. It has no V2 editor layout.");
  if(saved.dataset.snapshotId!==editor.snapshotId || saved.dataset.bbox.join(",")!==editor.data.bbox.join(","))
    throw new Error("Select the plan's saved study area and matching snapshot before opening it. Its historical report remains available.");
  if(!Array.isArray(saved.evaluatedLayout) || saved.evaluatedLayout.length>150 || !saved.evaluatedLayout.every(b=>Array.isArray(b.coordinate) && b.coordinate.length===2) ||
     (saved.recommendedLayout!=null && (!Array.isArray(saved.recommendedLayout) || saved.recommendedLayout.length>150 || !saved.recommendedLayout.every(b=>Array.isArray(b.coordinate) && b.coordinate.length===2))))
    throw new Error("This saved report has no valid restorable layout.");
  const layout=saved.evaluatedLayout.map(editBin);
  const recommended=saved.recommendedLayout?.map(editBin) ?? null;
  const originals=new Map((recommended ?? []).map(b=>[b.id,b]));
  for(const b of layout) {
    const rec=originals.get(b.id);
    b.manual=saved.manuallyModified && (!rec || rec.lon!==b.lon || rec.lat!==b.lat);
  }
  const nextNewId=1+Math.max(0,...layout.flatMap(b=>/^manual:\d+$/.test(b.id)?[Number(b.id.slice(7))]:[]));
  const restored=restorePlanner({settings:saved.settings,layout,recommended,nextNewId,model:EDITOR_MODEL,snapshotId:editor.snapshotId},editor.data,editor.snapshotId,editor.state.observed);
  if(restored.notice!=="Workspace restored from the matching geographical snapshot.") throw new Error("Saved positions or settings failed validation against this snapshot.");
  const result=await evaluatePlan({dataset:editor.data,network:editor.network,settings:restored.settings},restored.layout,wireRecommended(restored),signal);
  return {restored,result};
}
