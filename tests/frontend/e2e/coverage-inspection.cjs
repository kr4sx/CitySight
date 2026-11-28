// Reproduce the inspected pilot settings, then verify diagnostic layers against the exact scoring response.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");

async function verifyCoverageInspection(page,origin,output) {
  const btn=(name)=>page.getByRole("button",{name,exact:true});
  const ready=()=>page.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Save scenario"&&!b.disabled));
  const score=(op,details=false,predicate=()=>true)=>page.waitForResponse(r=>{
    if (new URL(r.url()).pathname!=="/api/optimize/v2" || r.request().method()!=="POST" || !r.ok()) return false;
    const q=r.request().postDataJSON();
    return q.operation===op && Boolean(q.scenario?.coverageDiagnostics)===details && predicate(q);
  },{timeout:90000});
  const set=async(label,value)=>{const input=page.getByLabel(label,{exact:true});await input.fill(String(value));await input.press("Tab");};
  const snap=async(name)=>{await fs.mkdir(output,{recursive:true});await page.screenshot({path:path.join(output,name+".png")});};

  await page.goto(origin+"/optimise",{waitUntil:"domcontentloaded"});
  await ready();
  await page.getByRole("radio",{name:"Reach a target",exact:true}).click();
  await set("Target coverage",100);
  await set("Max new bins",100);
  await page.getByRole("checkbox",{name:"Set a spending limit"}).check();
  await set("Spending limit",1500000);
  assert.equal(await page.getByRole("checkbox",{name:"Keep existing bins fixed"}).isChecked(),true);
  const [g]=await Promise.all([score("generate"),btn("Generate recommended layout").click()]);
  const generated=await g.json();
  assert.equal(generated.plan.target.requestedPct,100);
  assert.equal(generated.plan.target.certificate,"site_union");
  assert.ok(generated.plan.target.upperBoundPct<100);
  const target=page.getByRole("region",{name:"Coverage target result"});
  await target.getByText(/union of all screened sites/).waitFor();
  assert.equal(generated.plan.target.fallbackMinimumCertified,true);
  await target.getByText(`Verified minimum: ${generated.plan.target.installed} new installations to attain the ${generated.plan.target.achievedPct.toFixed(2)}% screened-site ceiling.`,{exact:true}).waitFor();
  assert.doesNotMatch(await target.innerText(),/Lower bound on new installations|independent search/);
  await target.scrollIntoViewIfNeeded();await snap("target-certificate");
  const savedName="Certified pilot layout";
  await btn("Save scenario").click();await page.locator("#scenario-name").fill(savedName);
  await btn("Save").click();await page.getByRole("dialog").waitFor({state:"hidden"});

  const [r]=await Promise.all([score("evaluate",true),btn("Inspect coverage").click()]);
  const exact=(await r.json()).evaluation;
  const box=page.getByRole("region",{name:"Coverage inspection",exact:true});
  const select=box.getByLabel("Inspect an uncovered cell");
  await select.waitFor();
  const gaps=exact.cells.filter(c=>c.gap), summary=exact.coverageDiagnostics;
  assert.equal(await select.locator("option").count(),gaps.length+1);
  assert.ok(Math.abs(exact.metrics.coveragePct-generated.plan.target.achievedPct)<1e-8);
  assert.ok(Math.abs(summary.screenedUpperBoundPct-generated.plan.target.upperBoundPct)<1e-8);
  const id=gaps[0].id;
  await select.selectOption(id);
  const card=page.getByRole("region",{name:"Selected demand cell"});
  await card.getByText(id,{exact:false}).waitFor();
  const gap=gaps[0].gap;
  const formatM=d=>d==null?"Unavailable":d>=1000?(d/1000).toFixed(2)+" km":Math.round(d)+" m";
  assert.ok((await card.innerText()).includes("Nearest screened candidate · "+formatM(gap.nearestCandidateDistanceM)));
  await card.scrollIntoViewIfNeeded();await snap("cell-explanation");
  const sourceStates=await page.evaluate(()=>{
    const src=window.__citysightMap.getSource("pl-diagnostics");return src.getData().then(fc=>fc.features.map(f=>[f.properties.id,f.properties.classification]));
  });
  const plottedGaps=sourceStates.filter(([,state])=>state!=="covered").map(([id])=>id);
  assert.deepEqual(plottedGaps.sort(),gaps.map(c=>c.id).sort());
  await box.getByRole("checkbox",{name:"Covered demand",exact:true}).uncheck();
  await page.waitForFunction(async()=>(await window.__citysightMap.getSource("pl-diagnostics").getData()).features.every(f=>f.properties.classification!=="covered"));
  // Clear list selection, then pick an uncovered centre through the actual MapLibre canvas.
  await select.selectOption("");
  const centre=generated.surface.cells.find(c=>c.id===id).coordinate;
  const viewport=page.locator(".cs-planning-map");
  await viewport.scrollIntoViewIfNeeded();
  const cursor=await page.evaluate(async xy=>{
    const m=window.__citysightMap;
    m.jumpTo({center:xy,zoom:16});
    // Wait for the projected diagnostic cell itself, independent of remote basemap tile availability.
    await new Promise((resolve,reject)=>{
      const until=performance.now()+10000;
      function rendered() {
        if(m.queryRenderedFeatures(m.project(xy),{layers:["pl-diagnostic-cells"]}).length){resolve();return;}
        if(performance.now()>until){reject(new Error("Diagnostic cell did not render at the requested centre"));return;}
        requestAnimationFrame(rendered);
      }
      rendered();
    });
    const rect=m.getCanvas().getBoundingClientRect(),p=m.project(xy);
    return {x:rect.x+p.x,y:rect.y+p.y};
  },centre);
  await page.mouse.click(cursor.x,cursor.y);
  await card.getByText(id,{exact:false}).waitFor();
  await viewport.scrollIntoViewIfNeeded();await snap("uncovered-cells");
  await btn("Map display options").click();
  await page.getByRole("checkbox",{name:"Existing bins",exact:true}).uncheck();
  assert.equal(await page.locator('.cs-marker[data-kind="existing"][data-bin-id]:visible').count(),0);
  await page.getByRole("checkbox",{name:"Proposed bins",exact:true}).uncheck();
  assert.equal(await page.locator('.cs-marker[data-kind="new"][data-bin-id]:visible').count(),0);
  await page.getByRole("checkbox",{name:"Screened candidate sites",exact:true}).check();
  await page.waitForFunction(async()=>(await window.__citysightMap.getSource("pl-candidates").getData()).features.length>0);
  await page.getByRole("checkbox",{name:"Existing bins",exact:true}).check();
  await page.getByRole("checkbox",{name:"Proposed bins",exact:true}).check();
  await btn("Map display options").click();
  // Removing a proposed bin creates a different supplied layout. The old map/certificate must expire.
  const oldId=generated.evaluation.layout.find(b=>b.action==="install").id;
  const marker=page.locator('button.cs-marker[data-bin-id="'+oldId+'"]');
  await marker.focus();await marker.press("Enter");
  const [edit]=await Promise.all([score("evaluate",true,q=>!q.layout.some(b=>b.id===oldId)),btn("Remove from layout").click()]);
  const updated=(await edit.json()).evaluation;
  assert.equal(updated.layout.length,exact.layout.length-1);
  assert.ok(updated.metrics.coveragePct<=exact.metrics.coveragePct);
  await select.waitFor();assert.equal(await select.locator("option").count(),updated.cells.filter(c=>c.gap).length+1);
  // Start walking inspection from the baseline to avoid asking the engine to evaluate 60+ distant manually placed bins.
  await btn("Close coverage inspection").click();
  await page.goto(origin+"/optimise");
  await ready();
  await page.getByRole("radio",{name:"Walking network",exact:true}).click();
  await ready();
  const [walk]=await Promise.all([score("evaluate",true,q=>q.scenario.distance.mode==="walking"),btn("Inspect coverage").click()]);
  const walking=(await walk.json()).evaluation;
  await box.getByRole("checkbox",{name:"Unreachable or unsupported walking demand"}).waitFor();
  const disconnected=walking.cells.filter(c=>["disconnected","unsupported_snap"].includes(c.gap?.reason));
  assert.ok(disconnected.length>0);
  await page.waitForFunction(async()=>((await window.__citysightMap.getSource("pl-diagnostics").getData()).features.some(f=>f.properties.classification==="unroutable")));
  const networkPlot=await page.evaluate(async()=>(await window.__citysightMap.getSource("pl-diagnostics").getData()).features.filter(f=>f.properties.classification==="unroutable").map(f=>f.properties.id));
  assert.deepEqual(networkPlot.sort(),disconnected.map(c=>c.id).sort());
  assert.equal(await page.evaluate(()=>Boolean(window.__citysightMap.getLayer("pl-cov-line"))),false);
  await page.goto(origin+"/reports");
  await page.locator("#report-select").selectOption({label:savedName});
  await page.getByRole("row",{name:`Certified minimum new installations for attained coverage ${generated.plan.target.installed}`,exact:true}).waitFor();
  assert.equal(await page.getByRole("row",{name:/lower bound for requested target/i}).count(),0);
  const [csv]=await Promise.all([page.waitForEvent("download"),btn("CSV (v2)").click()]);
  const chunks=[];
  for await (const chunk of await csv.createReadStream()) chunks.push(chunk);
  const exported=Buffer.concat(chunks).toString("utf8").replaceAll('""','"');
  assert.ok(exported.includes('"certificate":"site_union"'));
  assert.ok(exported.includes('"lowerBoundNewBins":null'));
  assert.ok(exported.includes('"minimumNewBinsForAttainedCoverage":'+generated.plan.target.installed));
  const evidence={snapshot: g.request().postDataJSON().datasetRef?.snapshotId,target:100,achieved:exact.metrics.coveragePct,upperBound:summary.screenedUpperBoundPct,cost:exact.costs.totalTHB,
    installations:generated.plan.target.installed,gaps:gaps.length,causes:summary.causes,manualCoverage:updated.metrics.coveragePct,walkingUnsupportedCells:disconnected.length};
  await fs.writeFile(path.join(output,"coverage-inspection.json"),JSON.stringify(evidence,null,2));
  return evidence;
}
module.exports={verifyCoverageInspection};
