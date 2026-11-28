"use client";
import { useEffect, useRef, type Dispatch } from "react";
import { useRouter } from "next/navigation";
import { scenarioSchemas } from "@/lib/assistant/scenario-tools";
import type { UrbanDataset } from "@/lib/contracts";
import { useAppState } from "../state/AppState";
import type { SavedScenario } from "../state/scenarios";
import type { CompactNetwork } from "../planner/api-v2";
import { resultStatus, type PlannerState, type PlannerAction } from "../planner/state";
import { exportScenario } from "../reports/exports";
import { comparisonResult, freshName, scenarioRow } from "./scenario-comparison";
import { checkedSavedRevision, openSaved, runVariants, savedResult, type ScenarioEditor } from "./scenario-actions";
import { registerAssistantTools } from "./bus";
import { useAssistantEnabled } from "./Enabled";

const find = (list:SavedScenario[],id:string) => {
  const record=list.find(s=>s.id===id);
  if(!record) throw new Error("That saved scenario is unavailable. List saved plans to obtain its current ID.");
  return record;
};

export default function ScenarioBridge() {
  const app=useAppState(),router=useRouter(),enabled=useAssistantEnabled();
  const current=useRef(app); current.current=app;
  useEffect(()=>{
    if(!enabled) return;
    return registerAssistantTools({
      scenario_list(args,signal) {
        const {offset}=scenarioSchemas.scenario_list.parse(args);
        signal.throwIfAborted();
        const sorted=[...current.current.allScenarios].reverse(), start=offset??0;
        const plans=sorted.slice(start,start+5).map(s=>({id:s.id,name:s.name,area:s.dataset.areaLabel,bbox:s.dataset.bbox,snapshotId:s.dataset.snapshotId??null,savedAt:s.savedAt,costTHB:s.report.metrics.totalCostTHB,coveragePct:s.report.metrics.proposedCoveragePct}));
        return {plans,total:sorted.length,nextOffset:start+plans.length<sorted.length?start+plans.length:null};
      },
      scenario_delete(args,signal) {
        const {id,savedAt}=scenarioSchemas.scenario_delete.parse(args),state=current.current;
        const saved=checkedSavedRevision(state.allScenarios,id,savedAt,state.snapshotId,state.bbox);
        signal.throwIfAborted();state.deleteScenario(id);
        if(state.comparisonIds.includes(id)) state.setComparisonIds(state.comparisonIds.filter(selected=>selected!==id));
        return {removed:{id,name:saved.name,savedAt},path:"/scenarios"};
      },
      scenario_compare_saved(args,signal) {
        const {ids}=scenarioSchemas.scenario_compare_saved.parse(args);
        if(new Set(ids).size!==ids.length) throw new Error("Choose distinct scenario IDs.");
        const state=current.current, plans=ids.map(id=>find(state.allScenarios,id));
        signal.throwIfAborted();
        state.setComparisonIds(ids);router.push("/scenarios");
        return comparisonResult(plans);
      },
      scenario_report(args,signal) {
        const {id,format}=scenarioSchemas.scenario_report.parse(args),state=current.current,saved=find(state.allScenarios,id);
        signal.throwIfAborted();
        if(format==="csv" || format==="legacy_csv" || format==="sources_csv") exportScenario(saved,format);
        state.setComparisonIds([id]);state.selectScenario(id);router.push("/reports");
        return {scenario:scenarioRow(saved),format,path:"/reports",downloadRequested:format.endsWith("csv"),
          printAction:format==="print_view"?"Printable report opened. Use Print / PDF to choose a destination.":undefined,
          sources:saved.dataset.sources.map(s=>({id:s.id,status:s.status,fetchedAt:s.fetchedAt,attribution:s.attribution})),siteRows:saved.report.rows.length};
      },
    });
  },[enabled,router]);
  return null;
}

export function ScenarioPlannerBridge(props:{data:UrbanDataset;network:CompactNetwork|null;state:PlannerState;dispatch:Dispatch<PlannerAction>}) {
  const app=useAppState(),router=useRouter(),enabled=useAssistantEnabled();
  const live=useRef({props,app});live.current={props,app};
  useEffect(()=>{
    if(!enabled) return;
    let mounted=true;
    function editor():ScenarioEditor {
      const {app,props}=live.current;
      if(!app.snapshotId || app.data!==props.data) throw new Error("Wait for the selected study area to load.");
      return {...props,fixture:app.fixture,snapshotId:app.snapshotId};
    }
    function checked(e:ScenarioEditor,signal:AbortSignal) {
      signal.throwIfAborted();
      if(!mounted || live.current.app.snapshotId!==e.snapshotId || live.current.props.state.editSeq!==e.state.editSeq || live.current.props.state.generatingFrom!==null)
        throw new Error("The active planner changed. Review its current state and retry.");
    }
    async function evaluatedEditor(signal:AbortSignal) {
      const initial=editor(),deadline=Date.now()+20000;
      for(;;) {
        checked(initial,signal);
        const current=editor();
        if(current.state.result && resultStatus(current.state)==="current") return current;
        if(current.state.errorSeq===current.state.editSeq) throw new Error("Exact evaluation failed. Review the planner error and retry.");
        if(Date.now()>=deadline) throw new Error("Exact evaluation is still pending. Wait for the planner and retry.");
        await new Promise(resolve=>setTimeout(resolve,40));
      }
    }
    const names=()=>new Set(live.current.app.allScenarios.map(s=>s.name.toLowerCase()));
    function currentPlan(e:ScenarioEditor,name:string) {
      if(!e.state.result || resultStatus(e.state)!=="current" || e.state.generatingFrom!==null) throw new Error("Wait for the current layout to finish exact evaluation before saving or restoring a plan.");
      return savedResult(name,e,e.state,e.state.result);
    }
    const off=registerAssistantTools({
      async scenario_save(args,signal) {
        const {name}=scenarioSchemas.scenario_save.parse(args), e=await evaluatedEditor(signal);checked(e,signal);
        const record=currentPlan(e,freshName(name,names()));live.current.app.saveScenario(record);
        return {saved:scenarioRow(record),storageAvailable:live.current.app.storageAvailable,path:"/scenarios"};
      },
      async scenario_overwrite(args,signal) {
        const {id,savedAt}=scenarioSchemas.scenario_overwrite.parse(args), e=await evaluatedEditor(signal),state=live.current.app;
        const saved=checkedSavedRevision(state.allScenarios,id,savedAt,e.snapshotId,e.data.bbox);
        if(saved.kind!=="v2") throw new Error("An active V2 plan can only replace another V2 scenario.");
        checked(e,signal);
        const replacement=currentPlan(e,saved.name);
        const backup={...saved,id:replacement.id,name:freshName("Previous version of "+saved.name,names())};
        state.saveScenario(backup);
        state.saveScenario({...replacement,id:saved.id});
        return {updated:scenarioRow({...replacement,id:saved.id}),backupId:backup.id,backupName:backup.name,storageAvailable:state.storageAvailable,path:"/scenarios"};
      },
      async scenario_run_comparison(args,signal) {
        const {variants}=scenarioSchemas.scenario_run_comparison.parse(args),e=editor();
        const batch=await runVariants(e,variants,names(),signal,()=>checked(e,signal));
        checked(e,signal);
        const state=live.current.app, labels=names();
        for(const plan of batch){plan.name=freshName(plan.name,labels);state.saveScenario(plan);}
        state.setComparisonIds(batch.map(s=>s.id));router.push("/scenarios");
        return {...comparisonResult(batch),storageAvailable:state.storageAvailable};
      },
      async scenario_restore(args,signal) {
        const {id}=scenarioSchemas.scenario_restore.parse(args),e=await evaluatedEditor(signal),state=live.current.app;
        const saved=find(state.allScenarios,id),backup=currentPlan(e,freshName("Before opening "+saved.name,names()));
        checked(e,signal);
        const {restored,result}=await openSaved(saved,e,signal);
        checked(e,signal);
        state.saveScenario(backup);
        live.current.props.dispatch({type:"openSaved",from:e.state.editSeq,restored,result});
        // A manual edit may already be queued when this action dispatches. Report success only after React commits this exact result.
        const deadline=Date.now()+5000;
        while(live.current.props.state.result!==result) {
          signal.throwIfAborted();
          if(!mounted || Date.now()>=deadline || live.current.props.state.editSeq!==e.state.editSeq) throw new Error("The planner changed before this saved layout could be opened. Its backup remains in Scenarios.");
          await new Promise(resolve=>setTimeout(resolve,25));
        }
        state.selectScenario(id);
        return {loaded:id,name:saved.name,backupId:backup.id,backupName:backup.name,coveragePct:result.evaluation.metrics.coveragePct,costTHB:result.evaluation.costs.totalTHB,path:"/optimise"};
      },
    });
    return ()=>{mounted=false;off();};
  },[router,enabled]);
  return null;
}
