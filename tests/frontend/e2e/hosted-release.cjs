// Node 24. Set CITY_CHECK_ORIGIN to the authorised V2 preview and optionally CITY_CHECK_ACCESS.
// NODE_USE_ENV_PROXY=1 enables an enterprise proxy without disabling TLS checks.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { tourStoredAreas } = require("./tour-stored-areas.cjs");

const origin = new URL(process.env.CITY_CHECK_ORIGIN).origin;
const pilot = [100.527,13.738,100.542,13.751];
const other = JSON.parse(process.env.CITY_CHECK_OTHER_BBOX || "[100.529,13.74,100.539,13.749]");
const output = process.env.CITY_CHECK_OUTPUT || "test-results/frontend/hosted-release";
const received = [];
const errors = [];
const checks = [];
const dataCounts = {};
const addCheck = name => { checks.push(name); console.log("Passed", name); };
assert.equal(new URL(origin).protocol, "https:");
if (process.env.CITY_CHECK_ACCESS) {
  assert.match(new URL(origin).hostname,/^citysight-[a-z0-9-]+-kris33814-1333\.vercel\.app$/, "Automation credentials require the authorised CitySight preview hostname");
}
assert.ok(Array.isArray(other) && other.length === 4 && other.every(Number.isFinite));
assert.notDeepEqual(other,pilot);

async function prepareContext(browser, storageState) {
  const context = await browser.newContext({ viewport:{width:1440,height:940}, colorScheme:"light", storageState });
  // The cloud browser lacks the environment proxy CA. Relay unchanged HTTPS responses through
  // Node's trusted HTTPS client. Restrict the Vercel credential to the authorised origin.
  await context.route("https://**/*", async route => {
    const req = route.request(), url = new URL(req.url()), headers = { ...req.headers() };
    for (const key of ["host","content-length","accept-encoding","x-vercel-protection-bypass"]) delete headers[key];
    if (url.origin === origin && process.env.CITY_CHECK_ACCESS) headers["x-vercel-protection-bypass"] = process.env.CITY_CHECK_ACCESS;
    try {
      const response = await fetch(url, {
        method:req.method(), headers, body:req.postDataBuffer() ?? undefined,
        redirect:"manual", signal:AbortSignal.timeout(60000),
      });
      const outgoing = Object.fromEntries(response.headers);
      for (const key of ["content-length","content-encoding","transfer-encoding"]) delete outgoing[key];
      await route.fulfill({status:response.status,headers:outgoing,body:Buffer.from(await response.arrayBuffer())});
    } catch {
      await route.abort().catch(() => {});
    }
  });
  return context;
}
function watch(page) {
  page.setDefaultTimeout(60000);
  page.on("pageerror", error => errors.push(error.name));
  page.on("dialog", async d => {
    if (d.type() === "confirm" && d.message().startsWith("Return moved bins to their mapped locations?")) {
      await d.accept();
    } else {
      errors.push("Unexpected native dialog");
      await d.dismiss();
    }
  });
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.origin !== origin || !url.pathname.startsWith("/api/")) return;
    assert.notEqual(url.searchParams.get("mode"),"demo");
    assert.equal(response.headers()["x-fixture"], undefined);
    received.push({path:url.pathname,status:response.status()});
  });
}
function responseFor(page, operation, predicate = () => true) {
  return page.waitForResponse(r => {
    if (new URL(r.url()).pathname!=="/api/optimize/v2" || r.request().method() !== "POST" || r.status()!==200) return false;
    const body = r.request().postDataJSON();
    return body.operation===operation && predicate(body);
  });
}
async function areaResponse(response, expected) {
  assert.equal(response.status(),200);
  const a=await response.json();
  assert.match(a.snapshotId,/^[a-f0-9]{64}$/);
  assert.deepEqual(a.bbox,expected);assert.deepEqual(a.dataset.bbox,expected);assert.equal(a.dataset.mode,"real");
  assert.ok(a.dataset.sources.some(s=>["cached","live"].includes(s.status)&&s.fetchedAt));
  if(a.network)assert.deepEqual(a.network.studyBbox,expected);
  dataCounts[a.snapshotId]={bbox:expected,points:a.dataset.features.length,streets:a.dataset.ways.length,sources:a.dataset.sources.map(s=>({id:s.id,status:s.status,count:s.recordCount,retrieved:s.fetchedAt})),networkWays:a.network?.ways.length??0};
  return a;
}
const datasetResponse = (page, bbox) => page.waitForResponse(r => {
  const u=new URL(r.url());
  return u.pathname==="/api/areas/resolve" && u.searchParams.get("bbox")===bbox.join(",");
});
const button=(page,name)=>page.getByRole("button",{name,exact:true});
async function ready(page) {await page.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Save scenario"&&!b.disabled));}
async function inputNumber(page,label,value) {
  const input=page.getByLabel(label,{exact:true});await input.fill(String(value));await input.press("Tab");
}
async function save(page,name) {
  await ready(page);await button(page,"Save scenario").click();await page.locator("#scenario-name").fill(name);
  await button(page,"Save").click();await page.getByRole("dialog").waitFor({state:"hidden"});
}
async function goArea(page,bbox) {
  await button(page,"Change study area").first().click();
  const dlg=page.getByRole("dialog");
  if (bbox.join(",")===pilot.join(",")) await dlg.getByRole("button",{name:"Reset to Siam–Chula"}).click();
  else for(const [i,label] of ["West","South","East","North"].entries())await dlg.getByLabel(label,{exact:true}).fill(String(bbox[i]));
  const [r]=await Promise.all([datasetResponse(page,bbox),dlg.getByRole("button",{name:"Use this area"}).click()]);
  return areaResponse(r,bbox);
}
async function capture(page,name) {await page.screenshot({path:path.join(output,name+".png")});}
async function release() {
  await fs.mkdir(output,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  try {
    let ctx=await prepareContext(browser), page=await ctx.newPage();watch(page);
    const [r]=await Promise.all([datasetResponse(page,pilot),page.goto(origin+"/optimise")]);
    const original=await areaResponse(r,pilot);
    const allExisting=original.dataset.features.filter(f=>f.kind==="bin");
    assert.ok(allExisting.length>0);
    await ready(page);
    await page.waitForFunction(()=>window.__citysightMap?.getSource("cs-heat")?.type==="image");
    addCheck("Pilot real records, paired topology and Gaussian heatmap");
    for(const objective of ["budget","target"]){
      if(objective==="target"){
        await page.getByRole("radio",{name:"Reach a target",exact:true}).click();
        await inputNumber(page,"Target coverage",40);
      }
      for(const fixed of [true,false]){
        await page.getByRole("checkbox",{name:"Keep existing bins fixed"}).setChecked(fixed);
        const [res]=await Promise.all([responseFor(page,"generate"), button(page,"Generate recommended layout").click()]);
        const result=await res.json(), e=result.evaluation;
        assert.equal(e.feasible,true);assert.ok(e.costs.totalTHB<=e.costs.budgetTHB);
        const retained=e.layout.filter(b=>b.existingBinId);
        assert.equal(retained.length,allExisting.length);
        for(const b of retained) {
          const recorded=allExisting.find(f=>f.id===b.existingBinId);assert.ok(recorded);
          if(fixed)assert.deepEqual(b.coordinate,[recorded.lon,recorded.lat]);
        }
        if(objective==="target"){
          assert.equal(result.plan.target.requestedPct,40);assert.equal(result.plan.target.achievedPct,e.metrics.coveragePct);
          assert.equal(result.plan.target.totalTHB,e.costs.totalTHB);
          await page.getByRole("region",{name:"Coverage target result"}).waitFor();
        }
        await ready(page);
        if(fixed && objective==="budget")await save(page,"V2 release budget");
        if(!fixed && objective==="target")await save(page,"V2 release target");
        addCheck(objective+" objective with "+(fixed?"fixed":"movable")+" inventory");
      }
    }
    const [prepared] = await Promise.all([
      responseFor(page,"prepare",q=>q.scenario.distance.mode==="walking"),
      page.getByRole("radio",{name:"Walking network",exact:true}).click(),
    ]);
    const [walk]=await Promise.all([responseFor(page,"generate",q=>q.scenario.distance.mode==="walking"), button(page,"Generate recommended layout").click()]);
    const walked=await walk.json();assert.equal(walked.network.status,"node_topology");assert.ok(walked.network.routedWays>0);
    await ready(page);
    // Exercise the accessible alternative to drag and drop with a point supplied by this
    // snapshot's walking planner. The independent pointer suite checks mouse drag behaviour.
    const observedMarker = page.locator('button.cs-marker[data-kind="existing"][data-locked="false"]').first();
    const movedId = await observedMarker.getAttribute("data-bin-id");
    const before = walked.evaluation.layout.find(b=>b.id===movedId);
    assert.ok(before?.existingBinId);
    const candidates = (await prepared.json()).candidates;
    const separation = (a,b) => Math.hypot(108000*(a[0]-b[0]),111000*(a[1]-b[1]));
    const dest = candidates.filter(c=>walked.evaluation.layout.every(b=>separation(c.coordinate,b.coordinate)>25))
      .sort((a,b)=>separation(a.coordinate,before.coordinate)-separation(b.coordinate,before.coordinate))[0];
    assert.ok(dest,"A distinct eligible site must exist for the manual move check");
    await observedMarker.focus();
    await observedMarker.press("Enter");
    await page.evaluate(coordinate=>window.__citysightMap.jumpTo({center:coordinate}),dest.coordinate);
    const [edited] = await Promise.all([responseFor(page,"compare"),button(page,"To map centre").click()]);
    const changed = (await edited.json()).alternatives[0].evaluation.layout.find(b=>b.id===movedId);
    assert.deepEqual(changed.coordinate,dest.coordinate);
    assert.equal(changed.existingBinId,before.existingBinId);
    await button(page,"Close inspector").click();await ready(page);
    addCheck("Manual relocation snapped to an eligible site and retained the observed identity");
    await button(page,"Paint added demand").click();
    const [painted]=await Promise.all([responseFor(page,"demand",q=>q.surface?.adjustments?.length>0),button(page,"Apply at centre").click()]);
    const surface=(await painted.json()).surface;assert.ok(surface.scenarioTotal>surface.observedTotal);
    await ready(page);await page.locator("h1").scrollIntoViewIfNeeded();await capture(page,"planner-light");
    await button(page,"Dark theme").first().click();await page.waitForFunction(()=>document.documentElement.dataset.theme==="dark");
    // A new browser context recreates a returning user from first-party localStorage only.
    // No browser cookies, sessionStorage, management headers or storage dumps are written to disk.
    await page.waitForTimeout(650);
    const saved=(await ctx.storageState()).origins.filter(o=>o.origin===origin);
    const editor=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/optimize/v2"&&r.request().method()==="POST"&&["compare","evaluate"].includes(r.request().postDataJSON()?.operation)&&r.status()===200);
    await page.reload();await editor;await ready(page);
    await ctx.close();ctx=await prepareContext(browser,{cookies:[],origins:saved});page=await ctx.newPage();watch(page);
    const exact=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/optimize/v2"&&r.request().method()==="POST"&&["compare","evaluate"].includes(r.request().postDataJSON()?.operation)&&r.status()===200);
    await page.goto(origin+"/optimise");const restored=await exact;await ready(page);
    const restoredBody = restored.request().postDataJSON();
    const restoredInputs=restoredBody.scenario;
    const restoredLayout = restoredBody.operation === "compare" ? restoredBody.alternatives[0].layout : restoredBody.layout;
    const restoredBin = restoredLayout.find(b=>b.id===movedId);
    assert.deepEqual(restoredBin.coordinate,changed.coordinate);assert.equal(restoredBin.existingBinId,changed.existingBinId);
    assert.equal(restoredInputs.targetCoveragePct,40);assert.equal(restoredInputs.policy.mode,"relocate");
    assert.equal(restoredInputs.distance.mode,"walking");assert.ok(restoredInputs.surface.adjustments.length>0);
    assert.equal(await page.locator("html").getAttribute("data-theme"),"dark");
    addCheck("Walking, signed painting, exact reload and reopening target workspace with dark theme");
    for (const p of ["/","/analysis","/optimise","/scenarios","/reports","/data-sources"]){
      await page.goto(origin+p);await page.getByRole("heading",{level:1}).first().waitFor();
      if(p==="/"||p==="/analysis")await page.locator("canvas.maplibregl-canvas").first().waitFor();
      if(p==="/optimise")await ready(page);
      if(p==="/scenarios"){
        await page.getByRole("radio",{name:"Use V2 release budget as comparison reference"}).check();
        assert.equal(await page.locator("tbody tr").count(),2);
      }
      if(p==="/reports"){
        await page.locator("#report-select").selectOption({label:"V2 release budget"});
        const [d]=await Promise.all([page.waitForEvent("download"),button(page,"CSV (v2)").click()]);
        assert.ok((await fs.readFile(await d.path(),"utf8")).includes(",real,"));
        const [s]=await Promise.all([page.waitForEvent("download"),button(page,"Source metadata CSV").click()]);
        assert.match(await fs.readFile(await s.path(),"utf8"),/OpenStreetMap/i);assert.ok((await page.pdf()).length>10000);
      }
      if(p==="/data-sources")await page.getByText(/OpenStreetMap contributors/i).first().waitFor();
      await capture(page,"dark-"+(p.slice(1)||"overview"));
    }
    addCheck("Six dark-mode desktop pages, saved scenario comparison, provenance CSV, plan CSV and PDF");
    await page.setViewportSize({width:390,height:844});await page.goto(origin+"/optimise");await ready(page);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await capture(page,"planner-mobile-dark");
    await page.goto(origin+"/analysis");const area=await goArea(page,other);assert.notEqual(area.snapshotId,original.snapshotId);
    const [repeat]=await Promise.all([datasetResponse(page,other),page.reload()]);assert.equal((await areaResponse(repeat,other)).snapshotId,area.snapshotId);
    await page.goto(origin+"/optimise");await ready(page);
    assert.equal(await page.getByRole("checkbox",{name:"Keep existing bins fixed"}).isChecked(),true);
    assert.equal(await page.getByRole("radio",{name:"Maximise coverage"}).getAttribute("aria-checked"),"true");
    await goArea(page,pilot);await ready(page);
    assert.equal(await page.getByRole("radio",{name:"Reach a target"}).getAttribute("aria-checked"),"true");
    addCheck("Mobile layout, confirmed area switch, area persisted through reload, independent planner settings and pilot reset");
    assert.deepEqual(errors,[]);assert.ok(received.length);await ctx.close();
    const tourContext = await prepareContext(browser);
    const tourPage = await tourContext.newPage();
    watch(tourPage);
    const storedAreas = await tourStoredAreas(tourPage,origin);
    await tourContext.close();
    assert.deepEqual(errors,[]);
    addCheck("Six complete Bangkok acquisitions and one drawn subarea matched stored evidence");
    await fs.writeFile(path.join(output,"acceptance.json"),JSON.stringify({origin,checks,dataCounts,storedAreas},null,2));
  }finally{await browser.close();}
}
release().catch(error=>{console.error(String(error.message).replaceAll(process.env.CITY_CHECK_ACCESS || "[no-test-credential]","[redacted]"));process.exitCode=1;});
