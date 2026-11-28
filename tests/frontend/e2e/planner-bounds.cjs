// Production browser regression for objective labels and the planner/table boundary.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {chromium} = require("playwright-core");
const origin = new URL(process.env.BINSIGHT_URL).origin;
const out = process.env.CITYSIGHT_SCREENSHOTS || "test-results/frontend/planner-bounds";
const baseline = process.env.CITYSIGHT_LAYOUT_BASELINE === "1";
const quick = process.env.CITYSIGHT_LAYOUT_QUICK === "1";
const sizes = quick ? [[1280,720,1]] : [[1024,768,1],[1280,720,1],[1440,900,1],[1920,1080,1],[390,844,1],[430,932,1],[1280,720,1.25],[1440,900,1.5],[1280,720,.8]];
async function main() {
  await fs.mkdir(out,{recursive:true});
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),"citysight-layout-"));
  const ctx = await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium",headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const rows=[];
  try {
    const prefs = await ctx.newPage();
    await prefs.goto("chrome://settings/appearance");
    const page=ctx.pages()[0];
    page.setDefaultTimeout(45000);
    await page.goto(origin+"/optimise",{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>document.querySelector("button.cs-marker") && window.__citysightMap?.getSource("cs-heat"));
    await page.getByRole("radio",{name:"Reach a target",exact:true}).click();
    const target=page.getByLabel("Target coverage",{exact:true});await target.fill("100");await target.press("Tab");
    await page.getByRole("checkbox",{name:"Set a spending limit",exact:true}).check();
    const budget=page.getByLabel("Spending limit",{exact:true});await budget.fill("1500000");await budget.press("Tab");
    const limit=page.getByLabel("Max new bins",{exact:true});await limit.fill("100");await limit.press("Tab");
    const promise=page.waitForResponse(r=>r.url()===origin+"/api/optimize/v2"&&r.request().postDataJSON()?.operation==="generate"&&r.status()===200);
    await page.getByRole("button",{name:"Generate recommended layout",exact:true}).click();const generated=await (await promise).json();console.log(JSON.stringify({generatedBins:generated.evaluation.layout.length,coveredPct:generated.evaluation.metrics.coveragePct,target:generated.plan.target}));
    await page.getByRole("button",{name:"Save scenario",exact:true}).waitFor();
    await page.getByRole("button",{name:"Map display options",exact:true}).click();
    for (const [width,height,zoom] of sizes) {
      await page.setViewportSize({width,height});
      await prefs.evaluate(f=>chrome.settingsPrivate.setDefaultZoom(f),zoom);
      await page.waitForFunction(([w,z])=>Math.abs(innerWidth-Math.ceil(w/z))<=1 && Math.abs(devicePixelRatio-z)<.03,[width,zoom]);
      await page.waitForFunction(()=>{const m=window.__citysightMap,c=m?.getCanvas();return c && Math.abs(c.getBoundingClientRect().width-c.parentElement.getBoundingClientRect().width)<2;});
      const layout=page.locator("#layout-list");
      await layout.evaluate(e=>e.scrollIntoView({block:"center"}));
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const measure=await page.evaluate(()=>{
        const canvas=document.querySelector("canvas.maplibregl-canvas"),heading=document.querySelector("#layout-list");
        const table=heading.closest("section");
        const objective=document.querySelector('[role=radiogroup][aria-label="Planning objective"]');
        const aside=document.querySelector(".cs-configuration");
        const full=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
        const map=full(canvas),tab=full(table),h=full(heading);
        const labels=[...objective.querySelectorAll("button")].map(b=>{
          const range=document.createRange();range.selectNodeContents(b);const bb=full(b),rr=range.getBoundingClientRect();
          return {label:b.textContent.trim(),height:bb.height,width:bb.width,lines:range.getClientRects().length,
            outside:Math.max(0,bb.left-rr.left,rr.right-bb.right,bb.top-rr.top,rr.bottom-bb.bottom)};
        });
        const occludedRows=[...table.querySelectorAll("h2,thead th,tbody tr")].filter(e=>{
          const r=e.getBoundingClientRect(),x=Math.max(0,r.left+8),y=(r.top+r.bottom)/2;
          if(y<0||y>=innerHeight||x>=innerWidth)return false;
          return document.elementsFromPoint(x,y).some((v,i,a)=>(v.tagName==="CANVAS"||v.classList.contains("maplibregl-canvas-container"))&&a.indexOf(e)>i);
        }).length;
        const controlOverflow=[...aside.querySelectorAll("input,button,select,[role=radiogroup]")].filter(e=>{
          if(!e.getClientRects().length)return false;
          const b=e.getBoundingClientRect(),a=aside.getBoundingClientRect();
          return b.left < a.left-1 || b.right>a.right+1 || e.scrollWidth>e.clientWidth+2;
        }).map(e=>e.getAttribute("aria-label")||e.textContent.trim()||e.id);
        return {cssWidth:innerWidth,zoom:devicePixelRatio,mapBottom:map.bottom,tableTop:tab.top,headingTop:h.top,
          overlap:Math.max(0,map.bottom-tab.top),occludedRows,sidebarWidth:aside.clientWidth,labels,controlOverflow,
          horizontalOverflow:document.documentElement.scrollWidth-innerWidth,
          mainOverflow:document.querySelector("main").scrollWidth-document.querySelector("main").clientWidth};
      });
      rows.push({width,height,zoom,...measure});
      if(width===1280 && zoom===1 || width===390 || zoom===1.25) {
        const id=width+"-"+zoom;
        await page.screenshot({path:path.join(out,"boundary-"+id+".jpg"),type:"jpeg",quality:76,fullPage:true});
        await page.getByRole("radiogroup",{name:"Planning objective"}).evaluate(e=>e.scrollIntoView({block:"center"}));
        await page.screenshot({path:path.join(out,"objective-"+id+".jpg"),type:"jpeg",quality:76,fullPage:true});
      }
      console.log(JSON.stringify(rows.at(-1)));
    }
    await fs.writeFile(path.join(out,"bounds.json"),JSON.stringify(rows,null,2)+"\n");
    if(!baseline) for(const v of rows){
      assert.ok(v.overlap<=1 && v.occludedRows===0,`Map crosses the Layout section at ${v.width}/${v.zoom}`);
      assert.ok(v.labels.every(l=>l.lines===1 && l.outside<=1),`Objective label clips or wraps at ${v.width}/${v.zoom}`);
      assert.ok(Math.abs(v.labels[0].width-v.labels[1].width)<2 && Math.abs(v.labels[0].height-v.labels[1].height)<2);
      assert.deepEqual(v.controlOverflow,[],`Sidebar control overflow at ${v.width}/${v.zoom}`);
      assert.ok(v.horizontalOverflow<=1 && v.mainOverflow<=1);
    }
  }finally{await ctx.close();await fs.rm(profile,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
