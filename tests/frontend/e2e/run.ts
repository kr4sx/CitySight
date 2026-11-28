/**
 * Application browser suite on a production build with NEXT_PUBLIC_ENGINE_GATES_HOLD=placement,walking,
 * so the held behaviour (rollback path) is exercised alongside every page.
 * /api/data and the pedestrian network are intercepted with the labelled synthetic fixture;
 * optimisation calls reach the real local engine routes.
 *
 *   npx tsx tests/frontend/e2e/run.ts          (builds with the hold flag)
 *   E2E_SKIP_BUILD=1 npx tsx tests/frontend/e2e/run.ts
 */
import type { Browser, Page } from "playwright";
import { assert, attributionClear, build, builtEnv, launchChromium, routeData, run, shot, startServer, type DataControl } from "./harness";

const HOLD = "placement,walking";
type M = { getStyle: () => { sources: Record<string, { coordinates?: number[][]; url?: string }> }; getSource: (id: string) => { url?: string; coordinates?: number[][] } | undefined; getLayoutProperty: (l: string, p: string) => string; getLayer: (id: string) => unknown; zoomTo: (z: number, o?: unknown) => void; panBy: (p: [number, number], o?: unknown) => void; getZoom: () => number; project: (ll: [number, number]) => { x: number; y: number } };
const heatState = (page: Page) => page.evaluate(() => {
  const m = (window as unknown as { __citysightMap: M }).__citysightMap;
  const s = m.getSource("cs-heat") as { url?: string; coordinates?: number[][] } | undefined;
  return s ? { url: (s.url ?? "").slice(-64), urlLength: (s.url ?? "").length, coordinates: s.coordinates } : null;
});

async function main() {
  if (!process.env.E2E_SKIP_BUILD || builtEnv()?.NEXT_PUBLIC_ENGINE_GATES_HOLD !== HOLD) build({ NEXT_PUBLIC_ENGINE_GATES_HOLD: HOLD });
  const { base, stop } = await startServer();
  console.log("testing fresh production server (gates held for this suite)", base);
  const browser: Browser = await launchChromium();
  const ctl: DataControl = { data: "ok", delayMs: 0, evidence: true, traffy: "ok" };
  const errors: string[] = [];
  const open = async (path: string, w = 1440, h = 960) => {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    page.on("pageerror", (e) => errors.push(String(e)));
    await routeData(page, ctl);
    await page.goto(base + path, { waitUntil: "domcontentloaded" });
    return page;
  };
  const reset = () => Object.assign(ctl, { data: "ok", delayMs: 0, evidence: true, traffy: "ok" });

  const ok = await run("app-local", [
    ["navigation reaches all six pages with aria-current", async () => {
      const page = await open("/");
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      for (const [label, heading] of [["Analysis", "Demand and infrastructure"], ["Optimisation", /planner/], ["Scenarios", "Compare saved plans"], ["Reports", "Planning reports"], ["Data sources", "Sources, freshness and limitations"], ["Overview", "Infrastructure overview"]] as const) {
        await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: label }).click();
        await page.getByRole("heading", { name: heading }).first().waitFor({ timeout: 30000 });
        assert((await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: label }).getAttribute("aria-current")) === "page", `${label} current`);
      }
      await page.close();
    }],
    ["loading state is shown while the dataset loads", async () => {
      let release!: () => void;
      ctl.waitForRead = new Promise<void>(resolve => { release = resolve; });
      const page = await open("/");
      try {
        await page.getByText("Loading dataset…").first().waitFor({timeout:20000});
      } finally {
        delete ctl.waitForRead;
        release();
      }
      await page.getByRole("region", { name: "Pilot indicators" }).getByText("Mapped public bins",{exact:true}).waitFor({ timeout:30000 });
      reset();
      await page.close();
    }],
    ["data-store failure shows an actionable error, never a silent demo, and Retry recovers", async () => {
      ctl.data = "503";
      const page = await open("/");
      await page.getByText(/could not be loaded/).waitFor({ timeout: 15000 });
      assert(/HTTP 503/.test(await page.locator("body").innerText()), "status shown");
      assert(!/DEMO MODE/.test(await page.locator("body").innerText()), "no silent demo fallback");
      await shot(page, "error-state");
      ctl.data = "ok";
      await page.getByRole("button", { name: "Retry" }).first().click();
      await page.getByRole("region", { name: "Pilot indicators" }).getByText("Mapped public bins", { exact: true }).waitFor({ timeout: 15000 });
      await page.close();
    }],
    ["legacy demo preferences restore the genuine area", async () => {
      const page = await open("/");
      await page.evaluate(() => {
        localStorage.removeItem("citysight.workspace.v2.workspace");
        sessionStorage.setItem("binsight.session.v1", JSON.stringify({mode:"demo"}));
      });
      await page.reload();
      await page.getByRole("region", { name: "Pilot indicators" }).getByText("Mapped public bins", { exact:true }).waitFor();
      await page.waitForFunction(() => !sessionStorage.getItem("binsight.session.v1") && !!localStorage.getItem("citysight.workspace.v2.workspace"));
      assert(await page.getByRole("radio", {name:"Demo",exact:true}).count() === 0, "demo selector removed");
      assert(!/DEMO MODE/.test(await page.locator("body").innerText()), "genuine mode maintained");
      await page.close();
    }],
    ["overview shows observed, mapped and modelled figures with a continuous georeferenced surface", async () => {
      const page = await open("/");
      await page.waitForFunction(() => !!(window as unknown as { __citysightMap?: M }).__citysightMap?.getSource("cs-heat"), undefined, { timeout: 30000 });
      await page.waitForFunction(() => /BASELINE COVERAGE\s*\d+\.\d%/i.test(document.body.innerText), undefined, { timeout: 20000 });
      const body = await page.locator("body").innerText();
      assert(/MAPPED PUBLIC BINS\s*5/i.test(body) && /COMPLAINTS\s*32/i.test(body), "mapped and observed counts");
      assert(/BASELINE COVERAGE\s*\d+\.\d%/i.test(body), "modelled baseline coverage");
      const a = await heatState(page);
      assert(a && a.coordinates?.length === 4 && a.urlLength > 1000, "one image source with four corners");
      await page.evaluate(() => { const m = (window as unknown as { __citysightMap: M }).__citysightMap; m.zoomTo(m.getZoom() + 1.5, { duration: 0 }); m.panBy([120, -80], { duration: 0 }); });
      await page.waitForTimeout(800);
      const b = await heatState(page);
      assert(JSON.stringify(a) === JSON.stringify(b), "surface image and corners unchanged by camera moves");
      await shot(page, "overview");
      const att = await attributionClear(page);
      assert(att.length && att.every((x) => !x.covered.length), "overview attribution clear " + JSON.stringify(att));
      await page.close();
    }],
    ["analysis layer toggles, surface method/bandwidth, inspection and basemap appearance", async () => {
      const page = await open("/analysis");
      const demandReqs: { method?: string; bandwidthM?: number }[] = [];
      page.on("request", (r) => { if (r.url().includes("/api/optimize/v2")) { const b = JSON.parse(r.postData() ?? "{}"); if (b.operation === "demand") demandReqs.push(b.surface ?? {}); } });
      await page.waitForFunction(() => !!(window as unknown as { __citysightMap?: M }).__citysightMap?.getLayer("pt-retail"), undefined, { timeout: 30000 });
      const vis = (id: string) => page.evaluate((l) => (window as unknown as { __citysightMap: M }).__citysightMap.getLayoutProperty(l, "visibility"), id);
      assert((await vis("pt-retail")) === "none", "retail hidden by default");
      await page.getByLabel(/^Retail/).first().check();
      await page.waitForTimeout(300);
      assert((await vis("pt-retail")) === "visible", "retail toggled on");
      assert((await vis("st-routing")) === "visible", "routing-only streets drawn separately");
      await page.getByRole("radio", { name: "50 m grid" }).first().click();
      await page.waitForTimeout(800);
      assert(demandReqs.some((r) => r.method === "grid"), "grid surface requested");
      await page.getByRole("radio", { name: "Gaussian KDE" }).first().click();
      const slider = page.getByLabel("Gaussian bandwidth (σ)");
      // Use the native control setter and await the server request after the debounce.
      // The asynchronous map renderer can consume keyboard events during a theme change.
      const demand95 = page.waitForRequest(r => {
        if (r.method() !== "POST" || !r.url().includes("/api/optimize/v2")) return false;
        const body = r.postDataJSON();
        return body.operation === "demand" && body.surface?.method === "gaussian" && body.surface.bandwidthM === 95;
      });
      await slider.evaluate((el: HTMLInputElement) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(el,"95");
        el.dispatchEvent(new Event("input",{bubbles:true}));
      });
      await demand95;
      // Click a mapped basket to inspect provenance.
      const pt = await page.evaluate(() => { const m = (window as unknown as { __citysightMap: M }).__citysightMap; return m.project([100.53413, 13.74512]); });
      const box = (await page.locator("[role=region]").first().boundingBox())!;
      await page.mouse.click(box.x + pt.x, box.y + pt.y);
      await page.waitForTimeout(500);
      assert(/Demand cell|Mapped public basket|Food outlet|Complaint/.test(await page.locator("body").innerText()), "selection detail shown");
      await page.getByRole("radio", { name: "Dark" }).first().click();
      await page.waitForFunction(() => { const m = (window as unknown as { __citysightMap: M }).__citysightMap; return !!m.getSource("cs-heat") && !!m.getLayer("pt-bin"); }, undefined, { timeout: 20000 });
      await shot(page, "analysis-dark");
      const att = await attributionClear(page);
      assert(att.every((x) => x.visible && !x.covered.length), "analysis attribution " + JSON.stringify(att));
      await page.close();
    }],
    ["an unavailable source is shown as missing input, not zero activity", async () => {
      ctl.traffy = "unavailable";
      const page = await open("/analysis");
      await page.getByText("Source unavailable", { exact: true }).first().waitFor({ timeout: 20000 });
      await page.goto(base + "/data-sources");
      await page.getByText("unavailable", { exact: true }).first().waitFor({ timeout: 20000 });
      reset();
      await page.close();
    }],
    ["release gates hold installations and walking when placement evidence is present", async () => {
      const page = await open("/optimise");
      await page.getByText("Installation recommendations held").first().waitFor({ timeout: 30000 });
      assert(await page.getByRole("button", { name: /Generate recommended layout/ }).isDisabled(), "generate held");
      assert(await page.getByRole("radio", { name: "Walking network" }).isDisabled(), "walking held");
      assert(/reachable on foot|existing network/i.test(await page.locator("body").innerText()), "existing network still evaluated");
      await shot(page, "planner-gate-held");
      await page.goto(base + "/optimise?classic=1");
      await page.getByText("Installation recommendations held").first().waitFor({ timeout: 30000 });
      assert(await page.getByRole("button", { name: "Run optimisation" }).isDisabled(), "classic held");
      await page.goto(base + "/data-sources");
      await page.getByText("Open — held").first().waitFor({ timeout: 20000 });
      await page.close();
    }],
    ["without exclusion evidence the defect cannot apply: generation runs, walking stays held", async () => {
      ctl.evidence = false;
      const page = await open("/optimise");
      const gen = page.getByRole("button", { name: /Generate recommended layout/ });
      await gen.waitFor({ timeout: 30000 });
      await page.waitForFunction(() => !document.body.innerText.includes("Evaluating"), undefined, { timeout: 30000 });
      assert(!(await gen.isDisabled()), "generation allowed");
      assert(await page.getByRole("radio", { name: "Walking network" }).isDisabled(), "walking still held");
      reset();
      await page.close();
    }],
    ["classic planner runs, saves and exports the legacy CSV", async () => {
      ctl.evidence = false;
      const page = await open("/optimise?classic=1");
      await page.getByRole("button", { name: "฿60k · 8 bins" }).click();
      await page.getByRole("button", { name: "Run optimisation" }).click();
      await page.getByText("Ranked recommendations").waitFor({ timeout: 30000 });
      assert((await page.locator("ol li").count()) === 8, "eight ranked sites");
      await shot(page, "classic");
      await page.getByRole("button", { name: /Save scenario/ }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
      await page.getByRole("link", { name: "Reports" }).click();
      await page.getByRole("heading", { name: "Planning report" }).waitFor();
      const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /CSV \(legacy\)/ }).click()]);
      const text = Buffer.concat(await (await dl.createReadStream()).toArray()).toString("utf8");
      assert(text.startsWith("﻿rank,id,latitude,longitude,cost_thb,marginal_demand_covered,site_status,coverage_radius_m_straight_line,reasons\r\n"), "legacy header");
      assert(text.split("\r\n").filter(Boolean).length === 9, "eight rows");
      reset();
      await page.close();
    }],
    ["mobile: drawer navigation, no horizontal overflow, attribution visible", async () => {
      const page = await open("/", 390, 844);
      await page.getByRole("button", { name: "Open navigation" }).click();
      await page.getByRole("dialog", { name: "Navigation" }).waitFor();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      assert(!(await page.getByRole("dialog", { name: "Navigation" }).count()), "Escape closes drawer");
      for (const p of ["/", "/analysis", "/optimise", "/scenarios", "/reports", "/data-sources"]) {
        await page.goto(base + p, { waitUntil: "networkidle" }).catch(() => {});
        await page.waitForTimeout(1500);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(over <= 1, `${p} overflows by ${over}px`);
        if (await page.locator(".maplibregl-ctrl-attrib-inner").count()) {
          await page.locator("[role=region]").first().scrollIntoViewIfNeeded();
          const att = await attributionClear(page);
          assert(att.every((a) => !a.covered.length), `${p} attribution covered ${JSON.stringify(att)}`);
        }
        await shot(page, `mobile${p === "/" ? "-overview" : p.replace("/", "-")}`, true);
      }
      await page.close();
    }],
    ["keyboard: skip link and focus indicators", async () => {
      const page = await open("/scenarios");
      await page.keyboard.press("Tab");
      assert((await page.evaluate(() => document.activeElement?.textContent)) === "Skip to content", "skip link first");
      await page.keyboard.press("Tab");
      const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
      assert(outline !== "none", "visible focus outline");
      await page.close();
    }],
    ["no uncaught page errors", async () => assert(errors.length === 0, errors.join(" | "))],
  ]);
  await browser.close();
  stop();
  process.exit(ok ? 0 : 1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
