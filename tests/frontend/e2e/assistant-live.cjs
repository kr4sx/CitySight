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
    const prompts=process.env.CITY_ASSISTANT_TRIAL==="location"?
      ["Find Siam Paragon, then show the study rectangle for 500 metres around it. Do not acquire data."]:
      ["Use the current study area. Set the maximum number of new bins to 3 with a budget of 22500 baht. Generate the budget-constrained layout and show coverage and total cost.","Which bin should we install first, and why? Use the evaluated installation priorities for the current plan."];
    const turns=[];
    for(const [i,message] of prompts.entries()){
      await field.fill(message);await page.getByRole("button",{name:"Send request"}).click();
      await page.waitForFunction(n=>{
        const a=JSON.parse(sessionStorage.getItem("citysight.assistant.thread.v1")||"[]");
        return a.length===n && ["done","failed","stopped"].includes(a.at(-1).state);
      },i+1,{timeout:185000});
      const turn=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("citysight.assistant.thread.v1")).at(-1));
      const compact={message,state:turn.state,fallback:turn.fallback,status:turn.status,answer:turn.answer,actions:turn.steps.map(s=>({name:s.name,ok:s.ok}))};
      turns.push(compact); console.log(JSON.stringify(compact));
      await fs.mkdir(output,{recursive:true});await fs.writeFile(output+"/turns.json",JSON.stringify(turns,null,2));
      assert.equal(turn.state,"done");assert.equal(turn.fallback,false);
      if(prompts.length===1) {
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
    assert.ok(!originRequests.some(r=>r.path==="/api/areas/prepare"));
    console.log("Live OpenAI to dashboard browser acceptance passed.");
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
