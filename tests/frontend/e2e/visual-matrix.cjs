// Inspect a real deployment at actual Chromium page zoom. Desktop pages scroll #main independently
// of the shell, so full-length evidence joins viewport captures at measured scroll positions.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright-core");
const sharp = require("sharp");

const origin = new URL(process.env.BINSIGHT_URL).origin;
const output = process.env.CITYSIGHT_VISUAL_DIR || "test-results/frontend/visual-matrix";
const baseline = process.env.CITYSIGHT_VISUAL_BASELINE === "1";
const pages = {overview:"/",analysis:"/analysis",optimise:"/optimise",scenarios:"/scenarios",reports:"/reports",sources:"/data-sources"};
const sizes = (process.env.CITYSIGHT_VISUAL_SIZES || "1024:1,1280:1,1440:1,1920:1,390:1,430:1,1280:1.25,1024:1.5,1440:0.8").split(",").map(entry=>entry.split(":").map(Number));
const themes = (process.env.CITYSIGHT_VISUAL_THEMES || "light,dark").split(",");
const selected=(process.env.CITYSIGHT_VISUAL_PAGES||Object.keys(pages).join(",")).split(",");
assert.ok(selected.every(name=>Object.hasOwn(pages,name)),"Unknown visual page");
const results = [], errors = [], checks = {};
const expected = process.env.CITYSIGHT_EXPECTED_SHA;
const height = width => width < 700 ? 844 : 940;
const button = (p,name)=>p.getByRole("button",{name,exact:true});

function layout() {
  const d=document.documentElement, main=document.querySelector("main"), sc=getComputedStyle(main);
  const nested=main.scrollHeight>main.clientHeight+1 && /(auto|scroll)/.test(sc.overflowY);
  const root = nested ? main : document.scrollingElement;
  const bounds = nested ? main.getBoundingClientRect() : {left:0,top:0,width:innerWidth,height:innerHeight};
  const issues = [];
  for (const el of document.querySelectorAll('button, [role=radio], [role=tab], select, input, th, h1, h2, h3, .cs-context-bar')) {
    const r=el.getBoundingClientRect();
    if (!r.width || !r.height || el.closest("[hidden],.sr-only") || getComputedStyle(el).visibility==="hidden") continue;
    if(el.tagName !== "SELECT" && el.scrollWidth>el.clientWidth+3 && !el.classList.contains("maplibregl-ctrl-icon") && !/auto|scroll/.test(getComputedStyle(el).overflowX))
      issues.push({tag:el.tagName, label:(el.getAttribute("aria-label")||el.textContent).trim().slice(0,80),width:el.clientWidth,content:el.scrollWidth});
  }
  const plannerTitle=main.querySelector(".cs-work-header h1");
  if(plannerTitle){
    const group=plannerTitle.parentElement;
    const actions=group.nextElementSibling.getBoundingClientRect();
    for(const label of group.children) {
      const content=document.createRange();
      content.selectNodeContents(label);
      if([...content.getClientRects()].some(line=>line.right>actions.left+1 && line.left<actions.right-1 && line.bottom>actions.top+1 && line.top<actions.bottom-1)) {
        issues.push({tag:label.tagName,label:label.textContent,reason:"planner heading intersects actions"});
      }
    }
  }
  const tableScroll = [...main.querySelectorAll("table")].map(table=>{
    let el=table.parentElement;
    while(el && el!==main && !/auto|scroll/.test(getComputedStyle(el).overflowX))el=el.parentElement;
    return {width:Math.round(table.getBoundingClientRect().width),scrollable:el!==main && !!el && el.scrollWidth>el.clientWidth,available:el?.clientWidth};
  });
  return {cssWidth:innerWidth, cssHeight:innerHeight, zoom:devicePixelRatio, docWidth:d.scrollWidth, nested,
    height:root.scrollHeight, visibleHeight:root.clientHeight, scroll:root.scrollTop, mainTop:Math.round(bounds.top),
    mainLeft:Math.round(bounds.left),mainWidth:Math.round(bounds.width), clip:issues, tableScroll};
}
async function fullShot(page,devtools,id,initial) {
  const {cssWidth:w,cssHeight:h,nested,mainTop,mainLeft,mainWidth}=initial;
  const scroll=async(y)=>page.evaluate(({y,nested})=>{
    const el=nested ? document.querySelector("main") : document.scrollingElement;
    el.scrollTo({top:y,behavior:"instant"});
    return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(el.scrollTop))));
  },{nested,y});
  // A Playwright page screenshot applies a CSS clip to a device-pixel canvas at
  // page zoom. Direct compositor capture keeps sticky elements at their real positions.
  const image=async()=>{
    const shot=await devtools.send("Page.captureScreenshot",{format:"jpeg",quality:74,captureBeyondViewport:false});
    return sharp(Buffer.from(shot.data,"base64")).resize(w,h,{fit:"fill"}).jpeg({quality:78}).toBuffer();
  };
  await scroll(0);
  const strips=[{input:await image(),top:0,left:0}];
  let previous=0;
  const maximum=()=>page.evaluate(nested=>{
    const el=nested ? document.querySelector("main") : document.scrollingElement;
    return Math.max(0,el.scrollHeight-el.clientHeight);
  },nested);
  let max=await maximum();
  const stripeBottom = Math.min(h,mainTop + initial.visibleHeight);
  while(previous<max) {
    // Keep the sticky mobile nav in the first capture only.
    const y=await scroll(Math.min(max,previous+Math.max(80,initial.visibleHeight-110)));
    const delta=Math.round(y-previous);
    if(delta<=0) {
      max=await maximum();
      break;
    }
    const crop=await sharp(await image()).extract({left:mainLeft,top:stripeBottom-delta,width:Math.min(mainWidth,w-mainLeft),height:delta}).toBuffer();
    strips.push({input:crop,left:mainLeft,top:h+Math.round(previous)});
    previous=y;
    max=await maximum();
  }
  assert.ok(previous>=max-2,id+" scroll end unreachable ("+previous+" of "+max+")");
  const bg=await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  await sharp({create:{width:w,height:h+Math.round(previous),channels:3,background:bg.includes("rgba")?"#ffffff":bg}}).composite(strips).webp({quality:64,effort:1}).toFile(path.join(output,id+".webp"));
  await scroll(0);
  return strips.length;
}
async function registerTransport(ctx) {
  const token=process.env.CITY_CHECK_ACCESS;
  if(token)assert.ok(/^https:\/\/citysight-[a-z0-9]+-kris33814-1333\.vercel\.app$/.test(origin));
  if(process.env.CITYSIGHT_BROWSER_PROXY!=="1" && !token) return;
  await ctx.route("https://**/*",async route=>{
    const req=route.request(),url=new URL(req.url()),headers={...req.headers()};
    for(const k of ["host","content-length","accept-encoding"])delete headers[k];
    if(url.origin===origin && token)headers["x-vercel-protection-bypass"]=token;
    try {
      const r=await fetch(url,{method:req.method(),body:req.postDataBuffer()??undefined,headers,redirect:"manual",signal:AbortSignal.timeout(45000)});
      const h=Object.fromEntries(r.headers);for(const k of ["content-encoding","content-length","transfer-encoding"])delete h[k];
      await route.fulfill({status:r.status,headers:h,body:Buffer.from(await r.arrayBuffer())});
    }catch{await route.abort().catch(()=>{});}
  });
}
async function ready(p) {await p.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Save scenario"&&!b.disabled));}
async function prepare(p) {
  const snapshot=p.waitForResponse(r=>new URL(r.url()).pathname==="/api/areas/resolve" && r.status()===200);
  await p.goto(origin+"/optimise",{waitUntil:"domcontentloaded"});const s=await(await snapshot).json();
  assert.equal(s.dataset.mode,"real");
  checks.area={id:s.snapshotId,bbox:s.bbox,area:s.dataset.areaLabel,points:s.dataset.features.length,streets:s.dataset.ways.length,
    sources:s.dataset.sources.map(x=>({id:x.id,retrieved:x.fetchedAt,records:x.recordCount}))};
  for(const amount of [22500,37500]){
    const b=p.getByLabel("Budget",{exact:true});await b.fill(String(amount));await b.press("Tab");await ready(p);
    const result=p.waitForResponse(r=>new URL(r.url()).pathname==="/api/optimize/v2" && r.request().method()==="POST" && r.request().postDataJSON().operation==="generate" && r.status()===200);
    await button(p,"Generate recommended layout").click();const evalResult=(await(await result).json()).evaluation;assert.ok(evalResult.feasible);
    await ready(p);await button(p,"Save scenario").click();await p.locator("#scenario-name").fill("Visual review "+amount+" THB");await button(p,"Save").click();await p.getByRole("dialog").waitFor({state:"hidden"});
  }
  await p.reload({waitUntil:"domcontentloaded"});await ready(p);assert.equal(await p.getByLabel("Budget",{exact:true}).inputValue(),"37500");checks.autosave=true;
}
async function switchArea(page,option) {
  await button(page,"Change study area").click();
  const dialog=page.getByRole("dialog",{name:"Change study area"});
  await dialog.getByLabel("Prepared study areas").selectOption({index:option});
  const next=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/areas/resolve" && r.status()===200);
  await dialog.getByRole("button",{name:"Use this area"}).click();
  const area=await(await next).json();
  await page.locator('[data-snapshot-id="'+area.snapshotId+'"]').waitFor();
  return {area:area.dataset.areaLabel,id:area.snapshotId,points:area.dataset.features.length,streets:area.dataset.ways.length};
}
async function inspectAnalysis(page,devtools) {
  await page.setViewportSize({width:1280,height:940});
  await page.goto(origin+"/analysis",{waitUntil:"domcontentloaded"});
  await page.locator('[data-snapshot-id="'+checks.area.id+'"]').waitFor();
  const aside=page.locator("main aside:visible");
  await aside.hover();
  await page.mouse.wheel(0,4000);
  await page.waitForFunction(()=>{const el=document.querySelector("main aside");return el.scrollTop>=el.scrollHeight-el.clientHeight-2});
  checks.analysisSidebar=await aside.evaluate(el=>({height:el.scrollHeight,visible:el.clientHeight,bottom:el.scrollTop}));
  await fullShot(page,devtools,"analysis-desktop-controls",await page.evaluate(layout));
  await page.setViewportSize({width:390,height:844});
  const controls=page.getByRole("button",{name:/Layers and display/});
  if(await controls.getAttribute("aria-expanded")==="false")await controls.click();
  assert.equal(await controls.getAttribute("aria-expanded"),"true");
  await fullShot(page,devtools,"analysis-mobile-controls",await page.evaluate(layout));
}
async function run(){
  await fs.mkdir(output,{recursive:true});
  const ctx=await chromium.launchPersistentContext("",{executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",viewport:{width:1440,height:940},colorScheme:"light",args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  try{
    await registerTransport(ctx);const page=await ctx.newPage();const devtools=await ctx.newCDPSession(page);
    const zoomPage=await ctx.newPage();await zoomPage.goto("chrome://settings/appearance");await page.bringToFront();
    page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(60000);
    await prepare(page);
    const health=await page.evaluate(async()=>{const r=await fetch("/api/health");return(await r.json()).deployment});
    if(expected)assert.equal(health.commit,expected);checks.deployment=health;
    for(const [name,route] of (process.env.CITYSIGHT_VISUAL_INTERACTIONS_ONLY==="1"?[]:selected.map(name=>[name,pages[name]]))){
      await page.goto(origin+route,{waitUntil:"domcontentloaded"});
      await page.getByText(checks.area.area,{exact:true}).first().waitFor({state:"attached"});
      if(["overview","analysis","optimise"].includes(name)){
        await page.waitForFunction(()=>!!window.__citysightMap?.getSource("cs-heat"));if(name==="optimise")await ready(page);
      }
      if(name==="reports")await page.getByRole("heading",{name:"Planning report",exact:true}).waitFor();
      if(!baseline) {
        const details=button(page,"Snapshot details");
        await details.click();
        const evidence=page.getByRole("region",{name:"Selected snapshot evidence"});
        await evidence.getByText(checks.area.id,{exact:true}).waitFor();
        for(const source of checks.area.sources.filter(s=>s.retrieved)) {
          const time=evidence.locator("time").filter({hasText:"Bangkok"});
          assert.ok((await time.evaluateAll(els=>els.map(t=>t.title))).includes(new Date(source.retrieved).toISOString()),"UTC timestamp unavailable");
        }
        await details.click();
        if(name==="reports")assert.equal(await page.locator("[data-report-snapshot-id]").innerText(),checks.area.id);
      }
      if(name==="scenarios")await page.getByRole("heading",{name:"Visual review 22500 THB",exact:true}).waitFor();
      for(const theme of themes){
        if(await page.evaluate(()=>document.documentElement.dataset.theme)!==theme){
          await button(page,"Dark theme").click();
          await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
        }
        for(const [width,zoom] of sizes){
          await page.setViewportSize({width,height:height(width)});
          await zoomPage.evaluate(z=>chrome.settingsPrivate.setDefaultZoom(z),zoom);
          await page.waitForFunction(({w,z})=>Math.abs(innerWidth-w/z)<=2&&Math.abs(devicePixelRatio-z)<.01,{w:width,z:zoom});
          await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(180);
          const shape=await page.evaluate(layout),id=[name,theme,width,Math.round(zoom*100)].join("-");
          if(!baseline && width===390 && ["scenarios","reports"].includes(name)) {
            const table=page.getByRole("region",{name:name==="reports"?"Proposed locations table":"Scenario comparison table"});
            await table.focus();await table.press("ArrowRight");
            await page.waitForFunction(label=>document.querySelector('[aria-label="'+label+'"]').scrollLeft>0,await table.getAttribute("aria-label"));
            await table.evaluate(el=>el.scrollLeft=0);
          }
          const screens=await fullShot(page,devtools,id,shape);
          const evidence=await page.evaluate(()=>({area:document.querySelector("[data-snapshot-id]")?.getAttribute("data-snapshot-id")??null,
            dates:[...document.querySelectorAll("time[datetime]")].map(t=>t.dateTime)}));
          results.push({name,theme,width,zoom,id,screens,...shape,...evidence});
          console.log(id,"width",shape.cssWidth,"scroll",shape.height,"overflow",shape.docWidth-shape.cssWidth,"clips",shape.clip.length);
        }
      }
      await zoomPage.evaluate(()=>chrome.settingsPrivate.setDefaultZoom(1));await page.setViewportSize({width:1440,height:940});
    }
    if(!baseline)await inspectAnalysis(page,devtools);
    await page.setViewportSize({width:390,height:844});
    for(const route of Object.values(pages)) {
      await button(page,"Open navigation").click();
      await page.getByRole("dialog",{name:"Navigation"}).locator('nav a[href="'+route+'"]').click();
      await page.waitForURL(u=>u.pathname===route);
      await page.getByRole("dialog",{name:"Navigation"}).waitFor({state:"hidden"});
    }
    checks.mobileNavigation=6;
    if(!baseline) {
      const alternate=await switchArea(page,2);
      assert.notEqual(alternate.id,checks.area.id);
      await button(page,"Snapshot details").click();
      await fullShot(page,devtools,"asok-source-evidence",await page.evaluate(layout));
      const initial=await switchArea(page,1);
      assert.equal(initial.id,checks.area.id);
      checks.areaSwitch={alternate,restored:initial};
      await page.goto(origin+"/scenarios",{waitUntil:"domcontentloaded"});
      await page.getByRole("heading",{name:"Visual review 37500 THB",exact:true}).waitFor();
    }
  }finally{
    await fs.writeFile(path.join(output,"results.json"),JSON.stringify({checks,errors,results},null,2));
    await ctx.close();
  }
  assert.deepEqual(errors,[]);
  if(!baseline){
    assert.ok(results.every(r=>r.clip.length===0),"A control, heading or column label is clipped");
    assert.ok(results.every(r=>r.docWidth<=r.cssWidth+1),"Document overflows");
    assert.ok(results.every(r=>r.area===checks.area.id),"Visible snapshot identifier mismatches");
    assert.ok(results.every(r=>checks.area.sources.every(s=>!s.retrieved||r.dates.includes(s.retrieved))),"Source timestamps mismatch");
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
