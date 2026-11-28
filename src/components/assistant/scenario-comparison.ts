import type { PlanningSettingsV2 } from "@/lib/contracts-v2";
import type { ComparisonVariant } from "@/lib/assistant/scenario-tools";
import { comparabilityIssues, costPerPP, type SavedScenario } from "../state/scenarios";

export function variantSettings(original: PlanningSettingsV2, change: ComparisonVariant) {
  const s = structuredClone(original);
  if (change.existingBins !== null) {
    s.mode = change.existingBins === "keep_fixed" ? "expansion" : "relocation";
    s.fixedBinIds = [];
  }
  if (change.targetCoveragePct !== null) {
    s.objective = "target";
    s.targetCoveragePct = change.targetCoveragePct;
  }
  if (change.budgetTHB !== null) {
    if (s.objective === "target") s.targetBudgetTHB = change.budgetTHB;
    else s.budgetTHB = change.budgetTHB;
  }
  if (change.coverageRadiusM !== null) s.coverageRadiusM = change.coverageRadiusM;
  if (change.distance !== null) s.distanceMode = change.distance === "walking" ? "network" : "euclidean";
  return s;
}

export function scenarioRow(s: SavedScenario) {
  const m=s.report.metrics;
  const target=s.kind==="v2" && !s.manuallyModified ? s.targetSearch : undefined;
  return {
    id:s.id,name:s.name,area:s.dataset.areaLabel,snapshotId:s.dataset.snapshotId ?? null,bbox:s.dataset.bbox,
    savedAt:s.savedAt,generatedAt:s.dataset.generatedAt,kind:s.kind,planningMode:s.planningMode,
    distanceMode:s.distanceMode,coverageRadiusM:s.coverageRadiusM,budgetTHB:m.budgetTHB,costTHB:m.totalCostTHB,
    baselineCoveragePct:m.baselineCoveragePct,coveragePct:m.proposedCoveragePct,improvementPP:m.coverageImprovementPP,
    newBins:m.newInstallations,movedBins:m.relocations,retainedBins:m.totalBins-m.relocations-m.newInstallations,
    reachableDemandPct:m.reachableDemandPct,costPerPP:costPerPP(m),feasible:m.feasible,
    savedTarget:target ? {requestedPct:target.requestedPct,status:target.status,certificate:target.certificate??null,
      screenedUpperBoundPct:target.upperBoundPct??null,
      lowerBoundNewBinsForRequestedTarget:target.status==="infeasible_on_candidates" ? null:target.lowerBoundNewBins,
      minimumNewBinsForAttainedCoverage:target.fallbackMinimumCertified ? target.installed:null} : null,
    assumptions:s.kind==="v2" ? {objective:s.settings.objective??"budget",maxNewBins:s.settings.maxNewBins,
      installationTHB:s.settings.installCostTHB,relocationTHB:s.settings.relocationCostTHB,
      minimumSeparationM:s.settings.minSeparationM??20,fixedBinCount:s.settings.mode==="expansion"?m.existingMappedBins:s.settings.fixedBinIds.length,
      demandMethod:s.demand.method,bandwidthM:s.demand.bandwidthM,adjustments:s.demand.adjustments,weights:s.demand.weights} : null,
    manuallyEdited:s.manuallyModified,
  };
}

function nonBudgetSettings(s: SavedScenario) {
  if (s.kind!=="v2") return null;
  const settings={...s.settings,budgetTHB:null,targetBudgetTHB:null,fixedBinIds:[...s.settings.fixedBinIds].sort()};
  return JSON.stringify(settings);
}

export function comparisonResult(plans: SavedScenario[]) {
  const first=plans[0];
  const rows=plans.map(scenarioRow);
  const warnings=plans.slice(1).flatMap(s=>comparabilityIssues(first,s).map(issue=>`${s.name}: ${issue}`));
  const comparableBudgets=plans.every(s=>s.kind==="v2" && s.settings.objective!=="target" && first.kind==="v2" &&
    s.dataset.snapshotId && s.dataset.snapshotId===first.dataset.snapshotId && s.modelVersion===first.modelVersion &&
    !s.manuallyModified && s.report.metrics.feasible && s.report.metrics.budgetTHB!==null &&
    s.report.metrics.proposedCoveragePct!==null && nonBudgetSettings(s)===nonBudgetSettings(first));
  const intervals=[];
  if(comparableBudgets) {
    const sorted=[...rows].sort((a,b)=>a.budgetTHB!-b.budgetTHB!);
    for(let i=1;i<sorted.length;i++) {
      const a=sorted[i-1], b=sorted[i];
      const budgetIncreaseTHB=b.budgetTHB!-a.budgetTHB!;
      if(budgetIncreaseTHB<=0) continue;
      const gainPP=b.coveragePct!-a.coveragePct!;
      const spendingIncreaseTHB=b.costTHB-a.costTHB;
      intervals.push({from:a.id,to:b.id,budgetIncreaseTHB,spendingIncreaseTHB,gainPP,
        ppPer100kAdditionalBudget:100000*gainPP/budgetIncreaseTHB,
        ppPer100kAdditionalSpending:spendingIncreaseTHB>0 ? 100000*gainPP/spendingIncreaseTHB : null});
    }
  }
  return {rows,intervals,warnings,path:"/scenarios"};
}

/** Preserve existing labels; repeated requests get distinguishable records. */
export function freshName(requested:string, names: Set<string>) {
  const key=(s:string)=>s.toLowerCase();
  let name=requested, suffix=2;
  while(names.has(key(name))) name=`${requested} (${suffix++})`;
  names.add(key(name));
  return name;
}
