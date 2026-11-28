/** Local fixture browser regression for durable drafts. The application engine evaluates each restored layout. */
import assert from "node:assert/strict";
import { launchChromium, routeData } from "./harness";
import { DEFAULT_BBOX } from "../../../src/lib/contracts";

async function main() {
  const base = new URL(process.env.WORKSPACE_TEST_URL ?? "http://127.0.0.1:3286");
  if (!["127.0.0.1","localhost"].includes(base.hostname)) throw new Error("Use an isolated local application for storage tests");
  const browser = await launchChromium();
  const cfg = { data:"ok", traffy:"ok", evidence:true, delayMs:0 } as const;
  const draft = "citysight.workspace.v2.draft:" + DEFAULT_BBOX.join(",");
  const source = "citysight.workspace.v2.workspace";
  try {
    const context = await browser.newContext();
    const first = await context.newPage();
    await routeData(first,cfg);
    await first.goto(base.origin+"/optimise");
    await first.getByLabel("Budget",{exact:true}).fill("23250");
    await first.getByLabel("Budget",{exact:true}).press("Tab");
    await first.waitForFunction(k=>JSON.parse(localStorage.getItem(k)??"null")?.settings?.budgetTHB===23250,draft);
    const state = await context.storageState();
    await context.close();
    const reopened = await browser.newContext({storageState:state});
    const page = await reopened.newPage();await routeData(page,cfg);
    await page.goto(base.origin);
    await page.waitForURL(base.origin+"/optimise",{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>{const e=document.querySelector<HTMLInputElement>('[aria-label="Budget"]');return e?.value==="23250" || [...document.querySelectorAll("input")].some(x=>x.value==="23250")});
    await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k)??"null")?.snapshotId,draft);
    assert.equal(await page.getByLabel("Budget",{exact:true}).inputValue(),"23250");
    await page.evaluate(k=>{const d=JSON.parse(localStorage.getItem(k)!);d.snapshotId="expired";localStorage.setItem(k,JSON.stringify(d))},draft);
    await page.reload();
    await page.getByText(/geographical snapshot or planning model changed/).waitFor();
    assert.equal(await page.getByLabel("Budget",{exact:true}).inputValue(),"150000");
    await page.waitForTimeout(350);
    await page.evaluate(([k,box])=>{localStorage.setItem(k,"{");localStorage.setItem(box,JSON.stringify({bbox:[100.50,13.70,100.51,13.71]}))},[draft,source]);
    await page.reload();
    await page.getByRole("button",{name:"Return to Siam–Chula"}).click();
    await page.getByLabel("Budget",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Reset workspace",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Cancel"}).click();
    assert.equal(await page.getByLabel("Budget",{exact:true}).inputValue(),"150000");
    await page.getByRole("button",{name:"Reset workspace",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Reset workspace",exact:true}).click();
    await page.waitForURL(base.origin+"/",{waitUntil:"domcontentloaded"});
    await page.getByRole("heading",{name:"Infrastructure overview"}).waitFor();
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),draft),null);
    console.log("PASS reopened tab restores active route/settings; stale snapshot discards old layout; corrupt draft recovers; unavailable-area fallback; cancellable workspace reset.");
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1});
