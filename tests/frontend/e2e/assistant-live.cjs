// Runs on an explicitly authorised, protected CitySight feature preview. Uses the real model and real dashboard.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { chromium } = require("playwright-core");

async function run() {
  const origin=new URL(process.env.CITY_CHECK_ORIGIN).origin;
  assert.match(origin,/^https:\/\/citysight-[a-z0-9-]+-kris33814-1333\.vercel\.app$/);
  assert.equal(process.env.CITYSIGHT_ALLOW_PAID_ACCEPTANCE,"1");
  const output=process.env.CITY_ASSISTANT_EVIDENCE;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox"]});
  try {
    const context=await browser.newContext({viewport:{width:1440,height:940},colorScheme:"light"});
    const originRequests=[];
    const engines=[];
    const acquired=[];
    const areaReads=[];
    let acquisitionsConfirmed=0;
    const errors=[];
    await context.route("https://**/*", async route => {
      const req=route.request(),url=new URL(req.url()),headers={...await req.allHeaders()};
      for(const key of ["host","content-length","accept-encoding","x-vercel-protection-bypass"])delete headers[key];
      if(url.origin===origin)headers["x-vercel-protection-bypass"]=process.env.CITY_CHECK_ACCESS;
      try{
        const r=await fetch(url,{method:req.method(),headers,body:req.postDataBuffer()??undefined,redirect:"manual",signal:AbortSignal.timeout(75000)});
        const data=Buffer.from(await r.arrayBuffer());
        if(url.origin===origin && url.pathname.startsWith("/api/")){
          originRequests.push({path:url.pathname,status:r.status});
          if(url.pathname==="/api/areas/resolve" && r.ok && acquisitionsConfirmed){
            const resolved=JSON.parse(data);
            if(resolved.bbox?.join(",")==="100.497,13.719,100.499,13.721")areaReads.push(resolved);
          }
          if(url.pathname==="/api/areas/prepare"){
            assert.equal(acquisitionsConfirmed,1);
            if(r.ok) acquired.push(JSON.parse(data));
          }
          if(url.pathname==="/api/optimize/v2" && r.ok){
            const value=JSON.parse(data);
            if(value.operation==="generate")engines.push(value.evaluation);
          }
        }
        const h=Object.fromEntries(r.headers);
        for(const key of ["content-length","content-encoding","transfer-encoding"])delete h[key];
        const cookies=r.headers.getSetCookie();if(cookies.length)h["set-cookie"]=cookies.join("\n");
        await route.fulfill({status:r.status,headers:h,body:data});
      }catch{await route.abort().catch(()=>{});}
    });
    const page=await context.newPage();
    page.on("pageerror", e=>errors.push(e.name));
    page.setDefaultTimeout(60000);
    await page.goto(origin+"/optimise",{waitUntil:"domcontentloaded"});
    const open=page.getByRole("button",{name:"Planning assistant",exact:true});
    await open.click();
    const field=page.getByRole("textbox",{name:"Planning request"});
    await page.locator("[data-snapshot-id]").first().waitFor();
    const trial=process.env.CITY_ASSISTANT_TRIAL || "planning";
    const tasks={
      acquisition:["Use the exact Bangkok study rectangle [100.4970, 13.7190, 100.4990, 13.7210]. Check storage first; if this area is missing, ask me for confirmation, acquire it, select it and show its source counts."],
      location:["Find Siam Paragon, then show the study rectangle for 500 metres around it. Do not acquire data."],
      comparison:["Compare budgets of 15000 and 30000 baht in this area. Keep other assumptions the same and save both alternatives.", "Open the report for the higher budget scenario and export its versioned site CSV."],
      target:["Aim for 50% walking coverage with existing bins fixed. Allow up to five new installations. Generate the layout and explain the target status."],
      demand:["In the current planner, use grid demand with food weighted at 0.6. Leave the other factors unchanged and identify the highest demand cells."],
      planning:["Use the current study area. Set the maximum number of new bins to 3 with a budget of 22500 baht. Generate the budget-constrained layout and show coverage and total cost.","Which bin should we install first, and why? Use the evaluated installation priorities for the current plan."],
    };
    const prompts=tasks[trial];assert.ok(prompts);
    const turns=[];
    for(const [i,message] of prompts.entries()){
      const download=trial==="comparison" && i===1 ? page.waitForEvent("download",{timeout:155000}).catch(()=>null) : null;
      await field.fill(message);await page.getByRole("button",{name:"Send request"}).click();
      const deadline=Date.now()+180000;
      for(;;){
        const state=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("citysight.assistant.thread.v1")||"[]").at(-1));
        if(state?.user===message && state.state!=="running")break;
        const prompt=page.getByRole("region",{name:"Action confirmation"});
        if(await prompt.isVisible()){
          const details=await prompt.innerText();
          if(trial==="acquisition"){
            assert.match(details,/acquisition/i);
            for(const coordinate of [100.497,13.719,100.499,13.721]) assert.ok(details.includes(String(coordinate)));
            acquisitionsConfirmed++; assert.equal(acquisitionsConfirmed,1);
            await prompt.getByRole("button",{name:"Confirm action",exact:true}).click();
            continue;
          }
          assert.match(details,/Planning settings|Planner settings/i);
          assert.match(details,/expansion/i);
          assert.ok(["planning","target"].includes(trial));
          await prompt.getByRole("button",{name:"Confirm action",exact:true}).click();
        }
        assert.ok(Date.now()<deadline,"Pending dashboard step: "+(state?.status??"opening"));
        await page.waitForTimeout(300);
      }
      const turn=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("citysight.assistant.thread.v1")).at(-1));
      const compact={message,state:turn.state,fallback:turn.fallback,status:turn.status,answer:turn.answer,actions:turn.steps.map(s=>({name:s.name,ok:s.ok}))};
      turns.push(compact); console.log(JSON.stringify(compact));
      await fs.mkdir(output,{recursive:true});await fs.writeFile(output+"/turns.json",JSON.stringify(turns,null,2));
      assert.equal(turn.state,"done");assert.equal(turn.fallback,false);
      if(trial==="acquisition"){
        const receipt=turn.steps.find(s=>s.name==="area_acquire"&&s.ok);
        assert.ok(receipt,"a confirmed genuine acquisition must complete");
        assert.equal(acquired.length,1);assert.equal(acquisitionsConfirmed,1);
        assert.equal(acquired[0].ready,true);const snap=areaReads.at(-1);assert.ok(snap);assert.equal(snap.snapshotId,receipt.data.snapshotId);
        assert.equal(snap.dataset.mode,"real");assert.ok(snap.dataset.ways.length);
        await fs.writeFile(output+"/snapshot.json",JSON.stringify({snapshotId:snap.snapshotId,bbox:snap.bbox,points:snap.dataset.features.length,streets:snap.dataset.ways.length,sources:snap.dataset.sources.map(({id,recordCount,fetchedAt,attribution})=>({id,recordCount,fetchedAt,attribution})),confirmed:acquisitionsConfirmed},null,2));
      }else if(trial==="comparison"){
        const tool=i?"scenario_report":"scenario_run_comparison";
        assert.ok(turn.steps.some(s=>s.name===tool&&s.ok),tool);
        if(download){const file=await download;assert.ok(file);assert.ok(file.suggestedFilename().endsWith(".csv"));const csv=await fs.readFile(await file.path(),"utf8");assert.ok(csv.length>100);await fs.writeFile(output+"/export.json",JSON.stringify({bytes:Buffer.byteLength(csv),format:"CSV"}));}
      }else if(trial==="target"){
        const step=turn.steps.find(s=>s.name==="planner_generate"&&s.ok);
        assert.ok(step);assert.equal(step.data.settings.distanceMode,"network");assert.equal(step.data.settings.objective,"target");assert.equal(step.data.settings.mode,"expansion");assert.equal(step.data.settings.targetCoveragePct,50);
        assert.ok(engines.some(e=>e.metrics.coveragePct===step.data.metrics.coveragePct));
      }else if(trial==="demand"){
        assert.ok(turn.steps.some(s=>s.name==="planner_demand"&&s.ok));
      }else if(trial==="location") {
        assert.ok(turn.steps.some(s=>s.name==="area_radius"&&s.ok));
        assert.ok(turn.steps.some(s=>s.name==="area_search"&&s.ok));
      } else if(!i){
        const receipt=turn.steps.find(s=>s.name==="planner_generate"&&s.ok);
        assert.ok(receipt,"the model must execute generation");
        const r=engines.find(e=>e.metrics.coveragePct===receipt.data.metrics.coveragePct && e.costs.totalTHB===receipt.data.costs.totalTHB);
        assert.ok(r,"both reported metrics must match the hosted engine response");
        assert.equal(receipt.data.settings.maxNewBins,3);
        assert.equal(receipt.data.settings.budgetTHB,22500);
        await fs.writeFile(output+"/grounding.json",JSON.stringify({costTHB:r.costs.totalTHB,coveragePct:r.metrics.coveragePct,baselinePct:r.baseline.coveragePct,actions:receipt.data.counts},null,2));
      } else assert.ok(turn.steps.some(s=>s.name==="planner_priorities"&&s.ok));
      await page.screenshot({path:output+"/turn-"+(i+1)+".png"});
    }
    assert.deepEqual(errors,[]);
    assert.ok(originRequests.some(r=>r.path==="/api/assistant/turn"&&r.status===200));
    const writes=originRequests.filter(r=>r.path==="/api/areas/prepare");assert.equal(writes.length,trial==="acquisition"?1:0);
    console.log("Live OpenAI to dashboard browser acceptance passed.");
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
