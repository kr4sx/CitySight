// Read-only benchmark. A release operator may preload an origin-scoped HTTPS authenticator.
import assert from "node:assert/strict";
import { DEFAULT_BBOX } from "../../src/lib/contracts";
import type { LayoutBin, PlanningScenario } from "../../src/lib/optimization/v2/contracts";

const snapshotId = "51e5229e0b182d256f8c465ef4d2a56ef914eb177a91f6fd75958698e54495b9";
const [before, after] = process.argv.slice(2).map(value => new URL(value).origin);
assert.ok(before && after && before !== after);
const base = {
  targetCoveragePct: 100, coverageRadiusM: 150, minSeparationM: 20,
  surface: { method: "gaussian", bandwidthM: 75, preset: "balanced" },
  distance: { mode: "straight_line" },
  policy: { mode: "add", budgetTHB: 1_500_000, maxNewBins: 100, installationCostTHB: 7500 },
} satisfies PlanningScenario;

async function profile() {
  for (const origin of [before, after]) {
    const response = await fetch(origin + "/api/areas/resolve?bbox=" + DEFAULT_BBOX.join(","), {redirect:"error"});
    assert.equal(response.status, 200);
    const area = await response.json();
    assert.equal(area.snapshotId, snapshotId);
  }
  const samples: { build: string; round: number; operation: string; elapsedMs: number; responseBytes: number }[] = [];
  const layouts = new Map<string, {count: number; coverage: number; cost: number}>();
  for (let round=1; round<=5; round++) {
    for (const origin of round % 2 ? [before, after] : [after, before]) {
      const build = origin === before ? "previous" : "corrected";
      let layout: LayoutBin[] = [];
      for (const operation of (origin === after ? ["generate","evaluate","diagnostics"] : ["generate","evaluate"])) {
        const body = { version: "2", operation: operation === "diagnostics" ? "evaluate" : operation,
          datasetRef:{snapshotId,bbox:DEFAULT_BBOX,geometry:"observations"},
          scenario: operation === "diagnostics" ? {...base,coverageDiagnostics:true} : base,
          ...(operation !== "generate" ? {layout} : {}) };
        const start = performance.now();
        const response = await fetch(origin + "/api/optimize/v2", {method:"POST", redirect:"error",
          headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)});
        assert.equal(response.status, 200);
        const text = await response.text();
        const r = JSON.parse(text);
        samples.push({build,round,operation,elapsedMs:Math.round(performance.now()-start),responseBytes:Buffer.byteLength(text)});
        assert.ok(r.evaluation.feasible);
        assert.ok(Math.abs(r.evaluation.metrics.coveragePct - 93.81674319723712) < 1e-9);
        if (operation === "generate") {
          layout = r.evaluation.layout.map(({id,coordinate,existingBinId}: LayoutBin) => ({id,coordinate,...(existingBinId ? {existingBinId} : {})}));
          assert.equal(r.plan.target.installed, origin === before ? 62 : 49);
          assert.equal(r.plan.target.retained, 5);
          assert.equal(r.evaluation.costs.totalTHB, origin === before ? 465000 : 367500);
          if (origin === after) {
            assert.equal(r.plan.target.certificate, "site_union");
            assert.equal(r.plan.target.fallbackMinimumCertified, true);
            assert.ok(Math.abs(r.plan.target.upperBoundPct - r.evaluation.metrics.coveragePct) < 1e-9);
          }
          layouts.set(build,{count:r.plan.target.installed,coverage:r.plan.target.achievedPct,cost:r.plan.target.totalTHB});
        } else if(operation === "diagnostics") {
          const diagnostics = r.evaluation.coverageDiagnostics;
          assert.equal(diagnostics.candidateCount, 531);
          assert.ok(Math.abs(diagnostics.uncoveredDemand - 1.49756209650957) < 1e-9);
          assert.equal(r.evaluation.cells.filter((cell: { gap?: unknown }) => cell.gap).length, 107);
        }
      }
    }
  }
  const summary = [...new Set(samples.map(s => s.build + "." + s.operation))].map(key => {
    const group = samples.filter(s => key === s.build + "." + s.operation);
    const sorted = group.map(s => s.elapsedMs).sort((a,b)=>a-b);
    return { series:key,medianMs:sorted[2],minMs:sorted[0],maxMs:sorted[4],responseBytes:group[0].responseBytes };
  });
  console.log(JSON.stringify({snapshotId,before,after,layouts:Object.fromEntries(layouts),summary,samples}, null, 2));
}
profile().catch(error => { console.error(error.message); process.exitCode=1; });
