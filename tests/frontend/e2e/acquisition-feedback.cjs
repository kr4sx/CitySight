// The selected area's first lookup and every acquisition POST are intercepted.
// The success path and returning to the pilot fetch their genuine stored snapshots.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const asok = "100.557,13.733,100.565,13.741";
const pilot = "100.527,13.738,100.542,13.751";
const policyExamples = [
  ["busy","Another area is being prepared. Open a prepared area now or try again when acquisition is available."],
  ["cooldown","There is a short pause between new area requests. Open a prepared area now or try again after the pause."],
  ["provider","OpenStreetMap has asked CitySight to pause new requests. Prepared areas remain available."],
  ["client_limit","This client's acquisition allowance has been reached. Open a prepared area now or retry after the allowance renews."],
  ["project_limit","CitySight's shared acquisition allowance has been reached. Open a prepared area now or retry after the allowance renews."],
  ["storage","CitySight's shared area storage is full. Choose a prepared area."],
  ["snapshot_limit","CitySight has reached its stored area limit. Choose a prepared area."],
];

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return {promise, resolve};
}
const btn = (page,name) => page.getByRole("button",{name,exact:true});
async function choose(page, label) {
  await btn(page,"Change study area").click();
  const dialog = page.getByRole("dialog",{name:"Change study area"});
  await dialog.getByLabel("Prepared study areas").selectOption({label});
  await dialog.getByRole("button",{name:"Use this area"}).click();
}
function waitSnapshot(page, box) {
  return page.waitForResponse(r => r.status() === 200 && new URL(r.url()).pathname === "/api/areas/resolve"
    && new URL(r.url()).searchParams.get("bbox") === box);
}
async function inspectAcquisition(page, origin, options = {}) {
  const mode = options.theme || "light", width = options.width || 390;
  await page.setViewportSize({width,height:860});
  await page.emulateMedia({colorScheme:mode,reducedMotion:"reduce"});
  let mockMissing = true, pending, requests = 0;
  const readPattern = origin + "/api/areas/resolve?**";
  const writePattern = origin + "/api/areas/prepare?**";
  const interceptRead = async route => {
    if (mockMissing && new URL(route.request().url()).searchParams.get("bbox") === asok) {
      await route.fulfill({status:404,json:{error:"Area has no prepared snapshot"}});
    } else await route.fallback();
  };
  const interceptWrite = async route => {
    assert.equal(route.request().method(),"POST");
    assert.equal(new URL(route.request().url()).searchParams.get("bbox"),asok);
    ++requests;
    const receipt = await pending.promise;
    await route.fulfill(receipt).catch(() => {});
  };
  await page.route(readPattern,interceptRead);
  await page.route(writePattern,interceptWrite);
  const errors = [];
  const recordError = error => errors.push(error.message);
  page.on("pageerror",recordError);
  const progress = page.getByRole("progressbar",{name:"Snapshot acquisition in progress"});
  async function shot(label) {
    if (!options.out) return;
    await fs.mkdir(options.out,{recursive:true});
    await page.screenshot({path:path.join(options.out,`${label}-${mode}-${width}.png`),fullPage:true,animations:"disabled"});
  }
  async function start() {
    pending = deferred();
    const sent = page.waitForRequest(request => request.url().startsWith(origin+"/api/areas/prepare?"));
    await page.getByRole("button",{name:/^(Acquire observations for this rectangle|Retry acquisition)$/}).press("Enter");
    await sent;
    await progress.waitFor();
    assert.equal(await progress.getAttribute("aria-valuenow"),null);
    assert.ok(await progress.locator("xpath=ancestor::*[@role='status']").count());
    assert.equal(await progress.locator("svg").evaluate(el=>getComputedStyle(el).animationName),"none");
    assert.equal(await btn(page,"Acquiring observations…").evaluate(b=>b===document.activeElement),true);
  }
  try {
    const first = waitSnapshot(page,pilot);
    await page.goto(origin + (options.route || "/data-sources"),{waitUntil:"domcontentloaded"});
    const initial = await (await first).json();
    await page.locator('[data-snapshot-id="'+initial.snapshotId+'"]').waitFor();
    if (await page.locator("html").getAttribute("data-theme") !== mode) await btn(page,"Dark theme").click();
    await choose(page,"Asok");
    await page.getByRole("heading",{name:"Prepare this study area"}).waitFor();
    await start();
    const abandoned=pending, returning=waitSnapshot(page,pilot);
    await btn(page,"Return to Siam–Chula").click();
    assert.equal((await (await returning).json()).snapshotId,initial.snapshotId);
    abandoned.resolve({status:429,json:{error:"Discard the abandoned rectangle response",reason:"busy"}});
    await page.locator('[data-snapshot-id="'+initial.snapshotId+'"]').waitFor();
    assert.equal(await page.getByText("Discard the abandoned rectangle response").count(),0);
    await choose(page,"Asok");
    for (const [reason,error] of policyExamples) {
      await start();
      if (reason === "busy") {
        const count = requests;
        await btn(page,"Acquiring observations…").evaluate(b=>b.click());
        await page.waitForTimeout(250);
        assert.equal(requests,count,"Duplicate request while pending");
        await shot("waiting");
      }
      const timed = reason === "provider";
      pending.resolve({status:429,headers:timed?{"Retry-After":"2"}:{},json:{error,reason,...timed && {provider:"osm",retryAfterSeconds:2}}});
      const alert = page.getByRole("alert");
      await alert.getByText(error,{exact:true}).waitFor();
      assert.equal(await btn(page,"Retry acquisition").evaluate(b=>b===document.activeElement),true);
      if (timed) {
        await alert.getByText(/Bangkok \(UTC\+7\)/).waitFor();
        assert.equal(await btn(page,"Retry acquisition").getAttribute("aria-disabled"),"true");
        const count=requests;
        await btn(page,"Retry acquisition").evaluate(b=>b.click());
        assert.equal(count,requests);
        await shot("provider-pause");
        await page.waitForFunction(()=>document.querySelector('section[aria-label="Snapshot acquisition"] button').getAttribute("aria-disabled")==="false");
        assert.equal(count,requests,"Retry must remain an explicit action");
      } else assert.equal(await alert.locator("time").count(),0,"Invented retry time");
    }
    await start();
    pending.resolve({status:502,contentType:"text/html",body:"<p>untrusted upstream diagnostics</p>"});
    await page.getByRole("alert").getByText(/Check for a saved snapshot/).waitFor();
    assert.equal(await page.getByText("untrusted upstream diagnostics").count(),0);
    await start();
    mockMissing = false;
    const stored = waitSnapshot(page,asok);
    pending.resolve({status:200,json:{ready:true}});
    const result = await (await stored).json();
    assert.equal(result.dataset.mode,"real");
    assert.ok(result.dataset.features.length && result.dataset.ways.length);
    assert.equal(result.bbox.join(","),asok);
    await page.locator('[data-snapshot-id="'+result.snapshotId+'"]').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement?.id),"main");
    const count=requests, back=waitSnapshot(page,pilot);
    await choose(page,initial.dataset.areaLabel);
    assert.equal((await (await back).json()).snapshotId,initial.snapshotId);
    assert.equal(count,requests,"Prepared selection called acquisition");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.deepEqual(errors,[]);
    return {width,theme:mode,route:options.route||"/data-sources",policyReasons:policyExamples.length,simulatedPosts:count,actualCachedArea:result.dataset.areaLabel,
      actualSnapshot:result.snapshotId,points:result.dataset.features.length,streetGeometries:result.dataset.ways.length};
  } finally {
    pending?.resolve({status:503,json:{error:"Controlled test closed."}});
    page.off("pageerror",recordError);
    await page.unroute(readPattern,interceptRead);
    await page.unroute(writePattern,interceptWrite);
  }
}

module.exports = {inspectAcquisition};
if(require.main===module) (async()=>{
  const origin=new URL(process.env.BINSIGHT_URL).origin;
  assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname),"Use the authorised page wrapper for hosted verification");
  const {chromium}=require("playwright-core");
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  try {
    for(const [width,theme,route] of [[390,"light","/"],[390,"dark","/analysis"],[1280,"light","/optimise"],[1280,"dark","/data-sources"]]) {
      const page=await browser.newPage();
      try { console.log(JSON.stringify(await inspectAcquisition(page,origin,{width,theme,route,out:process.env.CITYSIGHT_VISUAL_DIR}))); }
      finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
