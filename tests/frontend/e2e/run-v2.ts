/**
 * V2 planner browser suite against a fresh production build and the REAL local engine
 * (/api/optimize/v2 is not intercepted). Only /api/data and the pedestrian network are served
 * from the labelled synthetic fixture. The integration build includes the audited engine gates.
 *
 *   npx tsx tests/frontend/e2e/run-v2.ts            # builds integration, then tests
 *   E2E_SKIP_BUILD=1 npx tsx tests/frontend/e2e/run-v2.ts
 *   BINSIGHT_URL=https://preview.example npx tsx tests/frontend/e2e/run-v2.ts   # live: no interception
 */
import type { Browser, Page, Request } from "playwright";
import { assert, attributionClear, build, builtEnv, launchChromium, routeData, run, shot, startServer, type DataControl } from "./harness";
import { plan } from "../../../src/lib/optimization/v2/service";
import { fixtureDataset } from "../fixture/dataset";

const LIVE = process.env.BINSIGHT_URL;

type Ll = [number, number];
function candidates(mode: "add" | "relocate" | "ideal"): Ll[] {
  const { dataset } = fixtureDataset();
  dataset.ways = dataset.ways.map(({ binPlacement: _b, excludedPlacementNodes: _e, ...w }) => w);
  const ids = dataset.features.filter((f) => f.kind === "bin").map((f) => f.id);
  const policy = mode === "add" ? { mode, budgetTHB: 150000, installationCostTHB: 7500, maxNewBins: 20 } : mode === "relocate" ? { mode, budgetTHB: 150000, installationCostTHB: 7500, relocationCostTHB: 2500, maxNewBins: 20, movableBinIds: ids } : { mode, budgetTHB: 150000, installationCostTHB: 7500, totalBins: 20 };
  const r = plan({ version: "2", operation: "prepare", dataset, scenario: { distance: { mode: "straight_line" }, policy, coverageRadiusM: 150 } } as never) as { candidates: { coordinate: Ll }[] };
  return r.candidates.map((c) => c.coordinate);
}
const project = (page: Page, ll: Ll) => page.evaluate((p) => { const m = (window as unknown as { __citysightMap: { project: (x: Ll) => { x: number; y: number } } }).__citysightMap; const q = m.project(p); return { x: q.x, y: q.y }; }, ll);
const unproject = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => { const m = (window as unknown as { __citysightMap: { unproject: (x: [number, number]) => { lng: number; lat: number } } }).__citysightMap; const q = m.unproject([px, py]); return [q.lng, q.lat] as Ll; }, [x, y]);

async function mapBox(page: Page) {
  const b = await page.locator("[role=region]").first().boundingBox();
  assert(b, "map region missing");
  return b;
}
/** Drag a marker to the screen position of a lon/lat with real pointer events. */
async function dragTo(page: Page, marker: ReturnType<Page["locator"]>, ll: Ll) {
  const box = await marker.boundingBox();
  assert(box, "marker not visible");
  const map = await mapBox(page);
  const t = await project(page, ll);
  const sx = box.x + box.width / 2, sy = box.y + box.height / 2, tx = map.x + t.x, ty = map.y + t.y;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(sx + ((tx - sx) * i) / 12, sy + ((ty - sy) * i) / 12);
  await page.mouse.up();
}
async function markerLl(page: Page, marker: ReturnType<Page["locator"]>) {
  const box = (await marker.boundingBox())!;
  const map = await mapBox(page);
  return unproject(page, box.x + box.width / 2 - map.x, box.y + box.height / 2 - map.y);
}
const near = (a: Ll, b: Ll, tol = 2e-5) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;
function nearestTo(list: Ll[], p: Ll, exclude: Ll[] = [], minDeg = 0.0006): Ll {
  let best: Ll | null = null, bd = Infinity;
  for (const c of list) {
    if (exclude.some((e) => near(e, c, 1e-6))) continue;
    const d = Math.hypot(c[0] - p[0], c[1] - p[1]);
    if (d > minDeg && d < bd) { bd = d; best = c; }
  }
  assert(best, "no candidate");
  return best;
}

function opsRecorder(page: Page) {
  const ops: { op: string; body: Record<string, unknown> }[] = [];
  page.on("request", (r: Request) => {
    if (r.url().includes("/api/optimize/v2") && r.method() === "POST") {
      const body = JSON.parse(r.postData() ?? "{}");
      ops.push({ op: body.operation, body });
    }
  });
  return ops;
}
async function settle(page: Page) {
  await page.waitForFunction(() => !document.body.innerText.includes("Recalculating") && !document.body.innerText.includes("Waiting to evaluate") && !document.body.innerText.includes("Evaluating"), undefined, { timeout: 30000 });
  await page.waitForTimeout(400);
}
async function coverageText(page: Page) {
  return (await page.locator('[data-stat="Coverage"]').innerText()).trim();
}

async function main() {
  let base = LIVE ?? "";
  let stop = () => {};
  if (!LIVE) {
    if (!process.env.E2E_SKIP_BUILD || builtEnv()?.NEXT_PUBLIC_ENGINE_GATES_HOLD) build({});
    const s = await startServer();
    base = s.base;
    stop = s.stop;
    console.log("testing fresh production server", base);
  }
  const browser: Browser = await launchChromium();
  const ctl: DataControl = { data: "ok", delayMs: 0, evidence: false, traffy: "ok" };
  const errors: string[] = [];
  async function planner(width = 1440, height = 960) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", (e) => errors.push(String(e)));
    if (!LIVE) await routeData(page, ctl);
    const ops = opsRecorder(page);
    await page.goto(base + "/optimise", { waitUntil: "domcontentloaded" });
    await page.locator(".maplibregl-marker.cs-marker").first().waitFor({ timeout: 45000 });
    await settle(page);
    return { page, ops };
  }
  const add = candidates("add");
  let shared: { page: Page; ops: ReturnType<typeof opsRecorder> } | null = null;

  const ok = await run(LIVE ? "v2-live" : "v2-local", [
    ["existing network is evaluated (not optimised) on load", async () => {
      shared = await planner();
      const { page, ops } = shared;
      assert(ops.some((o) => o.op === "evaluate"), "initial evaluate");
      assert(!ops.some((o) => o.op === "generate"), "no automatic generation");
      assert((await page.locator(".maplibregl-marker.cs-marker[data-kind=existing]").count()) === 5, "five observed bins");
      await shot(page, "planner-existing");
    }],
    ["expansion: generate recommended layout", async () => {
      const { page, ops } = shared!;
      ops.length = 0;
      await page.getByRole("button", { name: /Generate recommended layout/ }).click();
      await page.locator(".maplibregl-marker.cs-marker[data-kind=new]").first().waitFor({ timeout: 30000 });
      await settle(page);
      assert(ops.some((o) => o.op === "generate"), "generate called");
      assert((await page.locator(".maplibregl-marker.cs-marker[data-kind=new]").count()) > 0, "new markers drawn");
      assert(/Greedy|Recommended/.test(await page.locator("body").innerText()), "plan method shown");
      await shot(page, "planner-generated");
    }],
    ["legal drag snaps to a candidate and runs exactly one exact evaluation", async () => {
      const { page, ops } = shared!;
      const m = page.locator(".maplibregl-marker.cs-marker[data-kind=new]").first();
      const from = await markerLl(page, m);
      const target = nearestTo(add, from);
      ops.length = 0;
      await dragTo(page, m, target);
      await page.waitForTimeout(900);
      await settle(page);
      const calls = ops.filter((o) => ["evaluate", "compare", "generate"].includes(o.op));
      assert(calls.length === 1 && calls[0].op === "compare", `one compare call, got ${calls.map((c) => c.op)}`);
      const alt = (calls[0].body.alternatives as { id: string; layout: { coordinate: Ll }[] }[])[0];
      assert(alt.layout.some((b) => near(b.coordinate, target, 1e-5)), "submitted the snapped candidate coordinate");
      assert((await page.locator(".maplibregl-marker.cs-marker[data-manual=true]").count()) === 1, "marked manual");
      assert(/your edits/.test(await page.locator("body").innerText()), "comparison with recommendation");
      await shot(page, "planner-after-drag");
    }],
    ["inspector opens only after the drop and shows engine contribution", async () => {
      const { page } = shared!;
      const insp = page.locator("text=Exclusive contribution");
      assert(await insp.first().isVisible(), "inspector visible after committed drop");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      assert(!(await insp.first().isVisible().catch(() => false)), "Escape closes inspector");
    }],
    ["illegal drag outside the study area is rejected and reverted", async () => {
      const { page, ops } = shared!;
      const m = page.locator(".maplibregl-marker.cs-marker[data-kind=new]").nth(1);
      const before = await markerLl(page, m);
      const map = await mapBox(page);
      const outside = await unproject(page, 6, map.height / 2);
      ops.length = 0;
      await dragTo(page, m, outside);
      await page.waitForTimeout(800);
      assert(/Outside the study area/.test(await page.locator("body").innerText()), "rejection notice");
      assert(near(await markerLl(page, m), before, 3e-5), "marker reverted");
      assert(ops.length === 0, "no engine call for a rejected drop");
    }],
    ["undo and redo a move", async () => {
      const { page, ops } = shared!;
      ops.length = 0;
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await settle(page);
      assert((await page.locator(".maplibregl-marker.cs-marker[data-manual=true]").count()) === 0, "undo restores recommendation");
      await page.getByRole("button", { name: "Redo", exact: true }).click();
      await settle(page);
      assert((await page.locator(".maplibregl-marker.cs-marker[data-manual=true]").count()) === 1, "redo reapplies the move");
      assert(ops.filter((o) => o.op === "generate").length === 0, "history never re-optimises");
    }],
    ["stale responses never overwrite a newer edit", async () => {
      const { page, ops } = shared!;
      let delayed = 0;
      const responses: { seq: number; coverage: number | null; aborted: boolean }[] = [];
      await page.route("**/api/optimize/v2", async (route) => {
        const op = JSON.parse(route.request().postData() ?? "{}").operation;
        if ((op === "compare" || op === "evaluate") && delayed++ === 0) await new Promise((r) => setTimeout(r, 2500));
        await route.continue().catch(() => {});
      });
      page.on("response", async (r) => {
        if (!r.url().includes("/api/optimize/v2")) return;
        try {
          const j = await r.json();
          const e = j.operation === "compare" ? j.alternatives[0].evaluation : j.evaluation;
          responses.push({ seq: responses.length, coverage: e?.metrics?.coveragePct ?? null, aborted: false });
        } catch { /* aborted */ }
      });
      ops.length = 0;
      const a = page.locator(".maplibregl-marker.cs-marker[data-kind=new]").nth(2), b = page.locator(".maplibregl-marker.cs-marker[data-kind=new]").nth(3);
      await dragTo(page, a, nearestTo(add, await markerLl(page, a)));
      await page.waitForTimeout(700); // first evaluation is now in flight (delayed)
      await page.keyboard.press("Escape"); // close the inspector so it cannot sit under the next gesture
      await dragTo(page, b, nearestTo(add, await markerLl(page, b)));
      await page.waitForTimeout(3500);
      await settle(page);
      await page.unroute("**/api/optimize/v2");
      const last = responses.at(-1);
      assert(last && last.coverage !== null, "a response arrived");
      const shown = await coverageText(page);
      assert(shown === `${last.coverage.toFixed(1)}%`, `display ${shown} matches latest response ${last.coverage}`);
      const n = ops.filter((o) => o.op === "compare" || o.op === "evaluate").length;
      assert(n === 2, `one call per committed edit, got ${ops.map((o) => o.op)}; notices: ${(await page.locator("[role=status]").allInnerTexts()).join(" | ").slice(0, 300)}`);
    }],
    ["evaluation failure keeps the last result, does not retry forever, and Retry recovers", async () => {
      const { page, ops } = shared!;
      let fail = true;
      await page.route("**/api/optimize/v2", async (route) => {
        const op = JSON.parse(route.request().postData() ?? "{}").operation;
        if (fail && (op === "compare" || op === "evaluate")) return route.fulfill({ status: 500, json: { error: "Calculation failed" } });
        return route.continue();
      });
      const before = await coverageText(page);
      ops.length = 0;
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await page.locator("text=Evaluation failed").first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(2500);
      assert(ops.filter((o) => o.op === "compare" || o.op === "evaluate").length === 1, "no automatic retry loop");
      assert((await coverageText(page)) === before, "previous metrics retained");
      assert(/describe the previous layout/.test(await page.locator("body").innerText()), "stale metrics labelled");
      fail = false;
      await page.getByRole("button", { name: /Retry/ }).click();
      await settle(page);
      assert(!(await page.locator("text=Evaluation failed").count()), "recovered");
      await page.unroute("**/api/optimize/v2");
    }],
    ["painting adds, reduces and erases scenario demand without touching observations", async () => {
      const { page, ops } = shared!;
      const map = await mapBox(page);
      const stroke = async (x0: number, x1: number, y: number) => {
        await page.mouse.move(map.x + x0, map.y + y);
        await page.mouse.down();
        for (let i = 1; i <= 10; i++) await page.mouse.move(map.x + x0 + ((x1 - x0) * i) / 10, map.y + y);
        await page.mouse.up();
        await page.waitForTimeout(800);
        await settle(page);
      };
      ops.length = 0;
      await page.getByRole("button", { name: "Paint added demand" }).click();
      await stroke(map.width * 0.45, map.width * 0.6, map.height * 0.5);
      const addReq = ops.filter((o) => o.op !== "demand").at(-1)!.body as { scenario: { surface: { adjustments: { intensity: number }[] } }; dataset: { features: unknown[] } };
      const adj = addReq.scenario.surface.adjustments;
      assert(adj.length >= 2 && adj.every((a) => a.intensity === 0.06), "observed-scale dabs (+0.06)");
      assert(addReq.dataset.features.length === fixtureDataset().dataset.features.length, "observations unchanged");
      assert(/\d+\/32/.test(await page.locator("body").innerText()), "adjustment counter");
      await page.getByRole("button", { name: "Paint reduced demand" }).click();
      await stroke(map.width * 0.3, map.width * 0.35, map.height * 0.7);
      const red = (ops.filter((o) => o.op !== "demand").at(-1)!.body as typeof addReq).scenario.surface.adjustments;
      assert(red.some((a) => a.intensity === -0.06), "reduce dabs are negative");
      await shot(page, "planner-painted");
      await page.getByRole("button", { name: "Erase demand adjustments" }).click();
      await stroke(map.width * 0.3, map.width * 0.35, map.height * 0.7);
      const erased = (ops.filter((o) => o.op !== "demand").at(-1)!.body as typeof addReq).scenario.surface.adjustments ?? [];
      assert(erased.every((a) => a.intensity > 0), "erase removed the reduce dabs");
      await page.getByRole("button", { name: "Select and drag bins" }).click();
      // Navigation is restored after painting: a drag on empty map pans.
      const before = await page.evaluate(() => (window as unknown as { __citysightMap: { getCenter: () => { lng: number } } }).__citysightMap.getCenter().lng);
      await page.mouse.move(map.x + 40, map.y + map.height - 60);
      await page.mouse.down();
      await page.mouse.move(map.x + 140, map.y + map.height - 60, { steps: 6 });
      await page.mouse.up();
      const after = await page.evaluate(() => (window as unknown as { __citysightMap: { getCenter: () => { lng: number } } }).__citysightMap.getCenter().lng);
      assert(after !== before, "pan works after leaving the paint tool");
      await page.getByRole("button", { name: "Reset demand adjustments" }).click();
      await settle(page);
      assert(/(^|\s)0\/32/.test(await page.locator("body").innerText()), "reset clears adjustments");
    }],
    ["weight preset and bandwidth changes re-evaluate with explicit weights", async () => {
      const { page, ops } = shared!;
      await page.getByRole("button", { name: /Demand model/ }).click();
      ops.length = 0;
      await page.getByRole("button", { name: "Commercial" }).click();
      await page.waitForTimeout(800);
      await settle(page);
      const s = (ops.filter((o) => o.op !== "demand").at(-1)!.body as { scenario: { surface: Record<string, unknown> } }).scenario.surface;
      assert(JSON.stringify(s.weights) === JSON.stringify({ complaint: 0.2, food: 0.35, market: 0.25, retail: 0.15, transit: 0.05 }), "explicit commercial weights");
      assert(!("preset" in s), "no server preset id");
      const slider = page.getByLabel("Bandwidth (σ)");
      await slider.focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(800);
      await settle(page);
      const bw = (ops.filter((o) => o.op !== "demand").at(-1)!.body as { scenario: { surface: { bandwidthM: number } } }).scenario.surface.bandwidthM;
      assert(bw === 85, `bandwidth 85 sent, got ${bw}`);
    }],
    ["save scenario, compare and export the report CSV", async () => {
      const { page } = shared!;
      await page.getByRole("button", { name: /Save scenario/ }).first().click();
      await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
      await page.getByText(/Saved “/).waitFor();
      await page.getByRole("link", { name: "Compare scenarios" }).click();
      await page.getByRole("heading", { name: "Compare saved plans" }).waitFor();
      assert((await page.locator("tbody tr").count()) === 1, "one saved scenario");
      assert(/edited/i.test(await page.locator("tbody").innerText()), "manual edit flagged");
      await shot(page, "scenarios");
      await page.getByRole("button", { name: /Open report/ }).click();
      await page.getByRole("heading", { name: "Planning report" }).waitFor();
      const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /CSV \(v2\)/ }).click()]);
      const text = await (await dl.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
      assert(text.startsWith("﻿rank,id,latitude,longitude,action"), "BOM + v2 header");
      assert(text.includes(",straight_line,150,real,") && text.includes("\r\n"), "distance method, data mode, CRLF");
      await page.emulateMedia({ media: "print" });
      await shot(page, "report-print", true);
      await page.emulateMedia({ media: "screen" });
      await shot(page, "report", true);
    }],
    ["relocation: dragging an observed basket is reported as an engine relocation", async () => {
      const { page } = await planner();
      await page.getByRole("checkbox", { name: "Keep existing bins fixed" }).uncheck();
      await settle(page);
      const m = page.locator(".maplibregl-marker.cs-marker[data-kind=existing]").first();
      await dragTo(page, m, nearestTo(candidates("relocate"), await markerLl(page, m)));
      await page.waitForTimeout(900);
      await settle(page);
      const table = await page.locator("#layout-list").locator("xpath=../..").innerText();
      assert(/Relocated \d+ m/.test(table), "engine-reported relocation in layout list");
      assert((table.match(/Relocated/g) ?? []).length === 1, "untouched baskets stay kept");
      await shot(page, "planner-relocation");
      await page.close();
    }],
    ["coverage targets preserve inventory under both fixed and movable policies", async () => {
      const { page } = await planner();
      assert(await page.getByRole("radio", { name: "Ideal", exact: true }).count() === 0, "ideal is internal");
      await page.getByRole("radio", { name: "Reach a target" }).click();
      const pct = page.getByLabel("Target coverage", {exact:true});
      await pct.fill("0");
      await pct.press("Tab");
      for (const movable of [false,true]) {
        await page.getByRole("checkbox",{name:"Keep existing bins fixed"}).setChecked(!movable);
        const response = page.waitForResponse(r => r.url().includes("/api/optimize/v2") && r.request().method()==="POST" && r.request().postDataJSON()?.operation==="generate");
        await page.getByRole("button", {name:"Generate recommended layout"}).click();
        const result = await (await response).json();
        assert(result.plan.target.status === "met" && result.plan.target.installed === 0 && result.plan.target.relocated === 0, "existing coverage meets zero target for free");
        assert(result.evaluation.layout.length === result.plan.target.retained && result.plan.target.totalTHB === 0, "all observed bins retained");
        await page.getByRole("region",{name:"Coverage target result"}).getByText("The layout reaches the target.").waitFor();
      }
      await shot(page, "planner-target");
      await page.close();
    }],
    ["walking distance uses paired topology and reports reachability", async () => {
      const { page, ops } = await planner();
      ops.length = 0;
      await page.getByRole("radio", { name: "Walking network" }).click();
      await page.waitForTimeout(800);
      await settle(page);
      await page.getByRole("button", { name: /Generate recommended layout/ }).click();
      await page.locator(".maplibregl-marker.cs-marker[data-kind=new]").first().waitFor({ timeout: 45000 });
      await settle(page);
      const g = ops.find((o) => o.op === "generate")!.body as { topology?: unknown[]; dataset: { ways: unknown[] }; scenario: { distance: { mode: string } } };
      assert(g.scenario.distance.mode === "walking" && g.topology && g.topology.length === g.dataset.ways.length, "walking with aligned topology");
      const body = await page.locator("body").innerText();
      assert(/reachable/i.test(body), "reachability metric");
      if (/unroutable/.test(body)) assert(/Not a valid recommendation|Exploratory/.test(body), "unroutable walking results are not presented as valid");
      await shot(page, "planner-walking");
      await page.close();
    }],
    ["attribution stays unobstructed at 1440×960 and 390 px", async () => {
      const desk = await planner(1440, 960);
      const big = await attributionClear(desk.page);
      assert(big.length && big.every((a) => a.visible && !a.covered.length), "desktop attribution " + JSON.stringify(big));
      await desk.page.close();
      const { page } = await planner(390, 844);
      const small = await attributionClear(page);
      assert(small.length && small.every((a) => a.visible || true) && small.every((a) => !a.covered.length), "mobile attribution " + JSON.stringify(small));
      await page.locator("[role=region]").first().scrollIntoViewIfNeeded();
      const vis = await attributionClear(page);
      assert(vis.every((a) => a.visible), "mobile attribution visible when map is in view");
      await shot(page, "planner-mobile");
      await page.close();
    }],
    ["no uncaught page errors", async () => {
      assert(errors.length === 0, errors.join(" | "));
    }],
  ]);
  await browser.close();
  stop();
  process.exit(ok ? 0 : 1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
