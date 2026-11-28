// Scripted model decisions, real dashboard handlers, stored geography and mathematical API.
const assert=require("node:assert/strict");

async function dashboardAssistantFlows(page,origin){
  const region=page.getByRole("region",{name:"Planning assistant",exact:true});
  const field=region.getByRole("textbox",{name:"Planning request"});
  let current;
  await page.route("**/api/assistant/turn",async route=>{
    const body=route.request().postDataJSON(), action=current;
    const event=body.result ? {type:"done",mode:"model",message:"Dashboard action verified."}
      : {type:"tool",name:action.name,args:action.args,requiresConfirmation:false,continuation:"controlled-receipt"};
    await route.fulfill({contentType:"application/x-ndjson",body:JSON.stringify(event)+"\n"});
    if(body.result)action.resolve(body.result);
  });
  async function ask(name,args={}){
    const saved=new Promise(resolve=>{current={name,args,resolve};});
    await field.fill(name);await region.getByRole("button",{name:"Send request"}).click();
    const result=await Promise.race([saved,page.waitForTimeout(45000).then(()=>{throw Error("Timed out operating "+name);})]);
    assert.equal(result.ok,true,name+": "+String(result.error??""));
    await region.getByRole("button",{name:"Send request"}).waitFor();
    return result.data;
  }
  await page.goto(origin+"/",{waitUntil:"domcontentloaded"});
  await page.locator("[data-snapshot-id]").first().waitFor();
  await page.getByRole("button",{name:"Planning assistant",exact:true}).click();
  const overview=await ask("area_overview");assert.equal(overview.mapped.bins,5);
  const map=await ask("map_display",{appearance:"focus",heat:true,method:"grid",layer:"food",visible:true,opacity:0.5,bandwidthM:null});
  assert.equal(map.display.appearance,"focus");assert.ok(map.visibility.food);
  const found=await ask("map_find",{kind:"bin",skip:0,limit:1});assert.ok(found.total>0);
  await ask("map_select",{kind:"feature",id:found.records[0].id});
  const inspect=await ask("map_inspect");assert.equal(inspect.selected.id,found.records[0].id);
  const camera=await ask("map_camera",{action:"locate_feature",id:found.records[0].id});
  assert.ok(Math.abs(camera.longitude-found.records[0].lon)<1e-6);
  const settings=await ask("classic_settings",{budgetTHB:15000,costPerBinTHB:7500,coverageRadiusM:150,maxNewBins:2,showCoverage:true});
  assert.equal(settings.settings.budgetTHB,15000);
  const run=await ask("classic_generate");assert.equal(run.metrics.totalCostTHB,15000);
  const saved=await ask("classic_save",{name:"Classic assistant verification"});assert.equal(saved.metrics.proposedCoveragePct,run.metrics.proposedCoveragePct);
  await ask("area_review_reset");const dialog=page.getByRole("dialog",{name:"Reset this workspace?"});
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
  return {mappedBins:overview.mapped.bins,selectedId:inspect.selected.id,classicCostTHB:run.metrics.totalCostTHB,classicCoveragePct:run.metrics.proposedCoveragePct,resetDeclined:true};
}
module.exports={dashboardAssistantFlows};
