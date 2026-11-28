import test from "node:test";
import assert from "node:assert/strict";
import { fixtureDataset } from "./fixture/dataset";
import { EDITOR_MODEL, restorePlanner, savePlanner } from "../../src/components/planner/draft";
import { DEFAULT_SETTINGS, initPlanner, type EditBin } from "../../src/components/planner/state";
import { validScenario } from "../../src/components/state/restore";

const { dataset } = fixtureDataset();
const existing: EditBin[] = dataset.features.filter(f => f.kind === "bin").map(f => ({id:f.id,lon:f.lon,lat:f.lat,kind:"existing",existingBinId:f.id}));
const settings = {...DEFAULT_SETTINGS,objective:"target" as const,targetCoveragePct:45,budgetTHB:80000, mode:"relocation" as const, demand:{ ...DEFAULT_SETTINGS.demand, adjustments:[{id:"paint",lon:100.533,lat:13.745,radiusM:60,delta:0.25,profile:"gaussian" as const}]}};
const base = initPlanner(existing,settings);
const edited = { ...base,layout:[{...existing[0],lon:existing[0].lon+0.0001,manual:true},...existing.slice(1),{id:"manual:2",lon:100.533,lat:13.745,kind:"new" as const,manual:true}],nextNewId:3 };
const draft = savePlanner("snapshot-a",edited);
test("restore user inputs, original links and exact edited geometry without cached numerical results", ()=>{
  const s=restorePlanner(draft,dataset,"snapshot-a",existing);
  assert.equal(s.notice,"Workspace restored from the matching geographical snapshot.");
  assert.deepEqual(s.layout,edited.layout);assert.deepEqual(s.observed,existing);assert.deepEqual(s.settings,settings);
  assert.equal(s.nextNewId,3);assert.equal(s.result,null);assert.equal(s.resultSeq,null);
  const serialized=JSON.stringify(draft);
  for(const field of ["features","topology","cells","metrics","sources","serverToken"]) assert.ok(!serialized.includes('"'+field+'"'));
});
test("corrupt, stale or geographically incompatible drafts never restore old proposals",()=>{
  for(const value of [null,{}, {...draft,model:EDITOR_MODEL+"-old"},{...draft,snapshotId:"older-snapshot"},
    {...draft,layout:draft.layout.slice(1)}, {...draft,layout:[...draft.layout,{...draft.layout[0]}]},
    {...draft,settings:{...draft.settings,mode:"expansion"}},{...draft,layout:[...draft.layout,{id:"outside",kind:"new",lon:0,lat:0}]}]){
    const fresh=restorePlanner(value,dataset,"snapshot-a",existing);
    assert.deepEqual(fresh.layout,existing);assert.equal(fresh.result,null);assert.ok(fresh.notice);
  }
});
test("report hydration excludes corrupt and legacy artificial scenarios", () => {
  for(const v of [null,{}, { id:"legacy",dataset:{mode:"demo"} },{id:"broken",dataset:{mode:"real"}}]) assert.equal(validScenario(v),false);
});

test("a full storage quota keeps the edit pending and retries it successfully", async () => {
  const { flushWorkspace, readPreference, storageStatus, writePreference, WORKSPACE_PREFIX } = await import("../../src/components/state/workspace-store");
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalLocal = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const entries = new Map<string,string>();
  let blocked = true;
  const disk = {
    getItem(name: string) { return entries.get(name) ?? null; },
    setItem(name: string,value: string) {
      if (blocked) throw new Error("Quota exceeded");
      entries.set(name,value);
    },
  };
  try {
    Object.defineProperty(globalThis,"window",{value:{localStorage:disk},configurable:true});
    Object.defineProperty(globalThis,"localStorage",{value:disk,configurable:true});
    writePreference("test-draft",{budget:123});
    assert.equal(flushWorkspace(),false);
    assert.equal(storageStatus(),"unavailable");
    assert.deepEqual(readPreference("test-draft"),{budget:123});
    blocked = false;
    assert.equal(flushWorkspace(),true);
    assert.deepEqual(JSON.parse(entries.get(WORKSPACE_PREFIX+"test-draft")!),{budget:123});
  } finally {
    if (originalWindow) Object.defineProperty(globalThis,"window",originalWindow); else Reflect.deleteProperty(globalThis,"window");
    if (originalLocal) Object.defineProperty(globalThis,"localStorage",originalLocal); else Reflect.deleteProperty(globalThis,"localStorage");
  }
});

test("historical genuine reports without priorities still restore; malformed saved advice is rejected",()=>{
  const row={id:"site",lat:13.74,lon:100.53,originalLat:null,originalLon:null,action:"install",reasons:[]};
  const report={kind:"v2",id:"old",name:"Earlier",savedAt:dataset.generatedAt,dataset:{...dataset,mode:"real",fixture:false},
    report:{rows:[row],metrics:{}},warnings:[],settings:{},modelVersion:"v2",coverageRadiusM:150,planningMode:"expansion",distanceMode:"walking",
    demand:{method:"gaussian",bandwidthM:75,weights:null,adjustments:0}};
  assert.equal(validScenario(report),true);
  assert.equal(validScenario({...report,report:{...report.report,rows:[{...row,installation:{rank:1,advice:null}}]}}),false);
});
