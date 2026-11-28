/** Independent direct enumeration of every positive grid cell for the reported Siam–Chula snapshot. */
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_BBOX, type Coordinate } from "../../src/lib/contracts";
import { AreaStore } from "../../src/lib/data/areas/cache";
import type { PreparedSnapshot } from "../../src/lib/data/areas/snapshot";
import type { LayoutBin, LayoutEvaluation, PlanningScenario } from "../../src/lib/optimization/v2/contracts";
import { plan } from "../../src/lib/optimization/v2/service";
import { wireDataset } from "../../src/lib/optimization/v2/transport";
const dir = "docs/audits/coverage-gap";
async function main() {
  const baseline = JSON.parse(await readFile(path.join(dir,"reported-layout.json"),"utf8")) as {
    snapshotId:string; scenario:PlanningScenario; layout:LayoutBin[];
  };
  const item=await new AreaStore("data/bangkok").get(DEFAULT_BBOX);
  assert(item);
  const snap:PreparedSnapshot=JSON.parse(item.plain.toString("utf8"));
  assert.equal(snap.snapshotId,baseline.snapshotId);
  const scenario={...baseline.scenario,coverageDiagnostics:true};
  const base={version:"2" as const,...wireDataset(snap.dataset,null,false),scenario};
  const prep=plan({...base,operation:"prepare"}), old=plan({...base,operation:"evaluate",layout:baseline.layout});
  const current=plan({...base,operation:"generate"});
  assert(prep.operation==="prepare" && old.operation==="evaluate" && current.operation==="generate");
  assert.equal(old.evaluation.layout.filter(b=>b.action==="install").length,62);
  const [w,s,e,n]=snap.bbox;
  const latScale=6371008.8*Math.PI/180,lonScale=latScale*Math.cos((s+n)*Math.PI/360);
  const xy=([x,y]:Coordinate):Coordinate=>[(x-w)*lonScale,(y-s)*latScale];
  const distance=(a:Coordinate,b:Coordinate)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const oldSites=baseline.layout.map(b=>xy(b.coordinate)), newSites=current.evaluation.layout.map(b=>xy(b.coordinate));
  const sampled=prep.candidates.map(v=>xy(v.coordinate)),observed=baseline.layout.filter(b=>b.existingBinId).map(b=>xy(b.coordinate));
  const radius=scenario.coverageRadiusM;
  const rows = [];
  let total=0,oldMass=0,newMass=0,unionMass=0,positive=0;
  const seen=new Map<string,number>();
  const nearest=(p:Coordinate, sites:Coordinate[])=>sites.reduce((d,q)=>Math.min(d,distance(p,q)),Infinity);
  // Independent continuous-segment relaxation. Ignores local placement exclusions,
  // samples or minimum separation on otherwise eligible way classes. A nearby
  // relaxed segment is only evidence that denser sampling might change a result.
  const classes=new Set(["footway","path","pedestrian","living_street","residential"]);
  const roadSegments=base.dataset.ways.filter(v=>v.walkable && classes.has(v.highway) && v.binPlacement!=="excluded")
    .flatMap(v=>v.coordinates.slice(1).map((q,i)=>[xy(v.coordinates[i]),xy(q)]));
  function nearestRoad(p:Coordinate) {
    let d=Infinity;
    for(const [a,b] of roadSegments) {
      const vx=b[0]-a[0],vy=b[1]-a[1],length=vx*vx+vy*vy;
      const t=length?Math.max(0,Math.min(1,((p[0]-a[0])*vx+(p[1]-a[1])*vy)/length)):0;
      d=Math.min(d,Math.hypot(p[0]-a[0]-t*vx,p[1]-a[1]-t*vy));
    }
    return d;
  }
  for(const [i,cell] of prep.surface.cells.entries()){
    if(cell.demand<=0)continue;
    positive++;
    const p=xy(cell.coordinate), oldM=nearest(p,oldSites), newM=nearest(p,newSites),candidateM=nearest(p,sampled),originalM=nearest(p,observed);
    const inUnion=Math.min(candidateM,originalM)<=radius;
    const a: LayoutEvaluation["cells"][number] = old.evaluation.cells[i];
    const b: LayoutEvaluation["cells"][number] = current.evaluation.cells[i];
    assert.equal(a.id,cell.id); assert.equal(b.id,cell.id);
    assert.equal(a.covered,oldM<=radius);assert.equal(b.covered,newM<=radius);
    assert.ok(Math.abs(a.distanceM!-oldM)<1e-7);assert.ok(Math.abs(b.distanceM!-newM)<1e-7);
    assert.equal(a.covered,inUnion);assert.equal(b.covered,inUnion);
    oldMass+=a.covered?cell.demand:0;newMass+=b.covered?cell.demand:0;unionMass+=inUnion?cell.demand:0;total+=cell.demand;
    if(a.covered) continue;
    assert.ok(a.gap && b.gap);assert.equal(a.gap.reason,b.gap.reason);
    assert.ok(Math.abs(a.gap.nearestCandidateDistanceM!-candidateM)<1e-7);
    seen.set(a.gap.reason,(seen.get(a.gap.reason)??0)+cell.demand);
    const road=nearestRoad(p);
    rows.push({cellId:cell.id,lon:cell.coordinate[0],lat:cell.coordinate[1],weight:cell.demand,
      originalLayoutDistanceM:oldM,correctedLayoutDistanceM:newM,nearestExistingM:originalM,nearestCandidateM:candidateM,
      candidateCanCover:candidateM<=radius,routingPreventsCoverage:false,screeningEvidenceWithinRadius:a.gap.screenedWayNearby,
      nearestRelaxedWayM:road,relaxedWayWithinRadius:road<=radius,separationPreventsAddition:false,
      betterCandidateCombinationCanCover:inUnion,primaryCause:a.gap.reason});
  }
  assert(Math.abs(100*oldMass/total-93.81674319723712)<1e-8);
  assert.equal(100*unionMass/total,current.plan.target?.upperBoundPct);
  const summary={snapshotId:snap.snapshotId,scenario:baseline.scenario,sources:snap.dataset.sources,
    candidates:sampled.length,cells:prep.surface.cells.length,positiveCells:positive,coverablePositiveCells:positive-rows.length,
    uncoveredPositiveCells:rows.length,totalDemand:total,uncoveredDemand:total-unionMass,partition:Object.fromEntries(seen),
    withinRadiusOfExcludedGeometry:rows.filter(r=>r.screeningEvidenceWithinRadius).length,
    withinRadiusOfRelaxedWay:rows.filter(r=>r.relaxedWayWithinRadius).length,
    independentUpperBoundPct:100*unionMass/total,reportedCoveragePct:100*oldMass/total,
    correctedCoveragePct:100*newMass/total,
    oldZeroExclusiveAdditions:old.evaluation.layout.filter(b=>b.action==="install" && b.exclusiveDemand===0).map(b=>b.id),
    reported:{count:old.evaluation.layout.length,totalTHB:old.evaluation.costs.totalTHB,metrics:old.evaluation.metrics},
    corrected:{count:current.evaluation.layout.length,totalTHB:current.evaluation.costs.totalTHB,metrics:current.evaluation.metrics,target:current.plan.target}};
  if(process.argv.includes("--write")){
    await writeFile(path.join(dir,"diagnosis.json"),JSON.stringify(summary,null,2)+"\n");
    await writeFile(path.join(dir,"uncovered-cells.csv"),[Object.keys(rows[0]).join(","),...rows.map(r=>Object.values(r).join(","))].join("\n")+"\n");
  }
  console.log(JSON.stringify(summary));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
