// Browser contract test: a deterministic transport selects tools. State, snapshots,
// optimisation, report export, navigation and undo all use the application implementation.
const assert=require("node:assert/strict");
async function assistantScenarioFlows(page,origin) {
  let action,resolveTurn,rejectTurn;
  const operations=[];
  page.on("response",async response=>{
    const req=response.request();
    if(new URL(req.url()).pathname==="/api/optimize/v2" && req.method()==="POST" && req.postDataJSON().operation==="generate" && response.ok())
      operations.push((await response.json()).evaluation.metrics.coveragePct);
  });
  await page.route("**/api/assistant/turn",async route=>{
    const request=route.request().postDataJSON();
    const confirmed=["scenario_delete","scenario_overwrite"].includes(action.name);
    if(request.message || request.decision==="confirm") {
      await route.fulfill({contentType:"application/x-ndjson",body:JSON.stringify({type:"tool",...action,continuation:"test-controlled",requiresConfirmation:confirmed && !request.decision})+"\n"});
    } else {
      await route.fulfill({contentType:"application/x-ndjson",body:JSON.stringify({type:"done",mode:"model",message:"Completed the dashboard action."})+"\n"});
      if(request.decision==="cancel") resolveTurn({cancelled:true});
      else if(!request.result?.ok) rejectTurn(new Error(request.result?.error??"Missing tool result"));
      else resolveTurn(request.result.data);
    }
  });
  async function ask(message,name,args,decision) {
    action={name,args};
    const done=new Promise((resolve,reject)=>{resolveTurn=resolve;rejectTurn=reject;});
    const input=page.getByRole("textbox",{name:"Planning request"});
    await input.fill(message);await input.press("Enter");
    if(decision) await page.getByRole("button",{name:decision==="accept"?"Confirm action":"Decline",exact:true}).click();
    return Promise.race([done,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error(name+" response timed out")),70000);timer.unref();})]);
  }
  await page.goto(origin+"/optimise");
  await page.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Save scenario"&&!b.disabled));
  await page.getByRole("button",{name:"Planning assistant",exact:true}).click();
  const base={distance:null,existingBins:null,targetCoveragePct:null,coverageRadiusM:null};
  const res=await ask("Compare 15,000 and 30,000 baht budgets.","scenario_run_comparison",{variants:[{...base,label:"15k pilot",budgetTHB:15000},{...base,label:"30k pilot",budgetTHB:30000}]});
  assert.equal(res.rows.length,2);assert.equal(res.intervals.length,1);
  assert.deepEqual(res.rows.map(row=>row.coveragePct),operations);
  await page.waitForURL("**/scenarios");
  await page.getByRole("region",{name:"Saved coverage comparisons"}).getByText("15k pilot",{exact:true}).waitFor();
  const first=res.rows[0],second=res.rows[1];
  const [download,report]=await Promise.all([page.waitForEvent("download"),ask("Export the lower budget's report.","scenario_report",{id:first.id,format:"csv"})]);
  assert.equal(report.scenario.id,first.id);
  assert.ok(download.suggestedFilename().endsWith("-straight_line.csv"));
  const chunks=[];for await(const chunk of await download.createReadStream()) chunks.push(chunk);
  const csv=Buffer.concat(chunks).toString("utf8");
  assert.ok(csv.includes("source_provenance_json") && csv.includes("straight_line"));
  await page.waitForURL("**/reports");
  assert.equal(await page.locator("#report-select").inputValue(),first.id);
  const restored=await ask("Use the higher budget plan in the editor.","scenario_restore",{id:second.id});
  assert.equal(restored.loaded,second.id);assert.equal(restored.coveragePct,second.coveragePct);
  await page.waitForURL("**/optimise");
  await page.waitForFunction(thb=>document.querySelector('[data-stat="Cost"]')?.textContent?.replace(/[^0-9.]/g,"")===String(thb),restored.costTHB);
  const list=await ask("List my saved plans.","scenario_list",{offset:null});
  assert.ok(list.plans.some(p=>p.id===restored.backupId));
  const comparison=await ask("Compare the saved alternatives in reverse order.","scenario_compare_saved",{ids:[second.id,first.id]});
  assert.deepEqual(comparison.rows.map(p=>p.id),[second.id,first.id]);
  const stored=list.plans.find(p=>p.id===first.id);
  const changes={id:stored.id,savedAt:stored.savedAt};
  const declined=await ask("Delete the lower-budget plan.","scenario_delete",changes,"decline");
  assert.ok(declined.cancelled);
  const stillThere=await ask("List saved plans.","scenario_list",{offset:null});
  assert.ok(stillThere.plans.some(p=>p.id===stored.id));
  const replacement=await ask("Replace that plan with the current higher-budget layout.","scenario_overwrite",changes,"accept");
  assert.equal(replacement.updated.id,first.id);assert.equal(replacement.updated.coveragePct,second.coveragePct);
  assert.notEqual(replacement.updated.savedAt,stored.savedAt);
  const backup=(await ask("List saved plans.","scenario_list",{offset:null})).plans.find(p=>p.id===replacement.backupId);
  assert.equal(backup.coveragePct,first.coveragePct);
  const deletion=await ask("Delete the old backup.","scenario_delete",{id:backup.id,savedAt:backup.savedAt},"accept");
  assert.equal(deletion.removed.id,backup.id);
  const remaining=(await ask("List saved plans.","scenario_list",{offset:null})).plans;
  assert.ok(!remaining.some(p=>p.id===backup.id));
  return {rows:res.rows.map(p=>({id:p.id,coveragePct:p.coveragePct,costTHB:p.costTHB})),restoredCoveragePct:restored.coveragePct,csvBytes:Buffer.byteLength(csv)};
}
module.exports={assistantScenarioFlows};
