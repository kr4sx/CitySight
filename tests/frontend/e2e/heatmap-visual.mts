/**
 * Heatmap visual scenes: light / dark / focus basemaps × two zoom levels × two bandwidths, on the
 * analysis map. Asserts the georeferenced image source (URL digest and corners) does not change
 * with camera moves, and that changing bandwidth replaces it. Screenshots go to
 * test-results/frontend/heatmap-*.png for human review.
 *   E2E_SKIP_BUILD=1 npx tsx tests/frontend/e2e/heatmap-visual.mts
 */
import h from "./harness.ts";
const { assert, build, builtEnv, playwright, routeData, run, shot, startServer } = h as typeof import("./harness");

type M = { getSource: (id: string) => { url?: string; coordinates?: number[][] } | undefined; getZoom: () => number; jumpTo: (o: unknown) => void; once: (e: string, f: () => void) => void; loaded: () => boolean };
if (!process.env.E2E_SKIP_BUILD || !builtEnv()) build({});
const { base, stop } = await startServer();
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2 });
await routeData(page, { data: "ok", delayMs: 0, evidence: true, traffy: "ok" });
await page.goto(base + "/analysis");
const source = () => page.evaluate(() => { const s = (window as unknown as { __citysightMap: M }).__citysightMap.getSource("cs-heat"); return s ? `${(s.url ?? "").length}:${(s.url ?? "").slice(-48)}|${JSON.stringify(s.coordinates)}` : null; });
const idle = () => page.evaluate(() => new Promise<void>((r) => { const m = (window as unknown as { __citysightMap: M }).__citysightMap; if (m.loaded()) setTimeout(r, 400); else m.once("idle", () => r()); }));
await page.waitForFunction(() => !!(window as unknown as { __citysightMap?: M }).__citysightMap?.getSource("cs-heat"), undefined, { timeout: 30000 });
for (const id of ["Food outlets", "Transit stops", "Street network"]) await page.getByLabel(new RegExp("^" + id)).first().uncheck();

const ok = await run("heatmap-visual", [
  ...(["Light", "Dark", "Focus"] as const).map((appearance) => [`${appearance}: surface stable across zoom`, async () => {
    await page.getByRole("radio", { name: appearance }).first().click();
    await page.waitForFunction(() => !!(window as unknown as { __citysightMap: M }).__citysightMap.getSource("cs-heat"), undefined, { timeout: 20000 });
    await page.waitForTimeout(3000);
    await idle();
    const a = await source();
    await shot(page, `heatmap-${appearance.toLowerCase()}-fit`);
    const z = await page.evaluate(() => (window as unknown as { __citysightMap: M }).__citysightMap.getZoom());
    await page.evaluate((zz) => (window as unknown as { __citysightMap: M }).__citysightMap.jumpTo({ zoom: zz + 2, center: [100.5345, 13.7455] }), z);
    await page.waitForTimeout(2500);
    await idle();
    const b = await source();
    await shot(page, `heatmap-${appearance.toLowerCase()}-zoom2`);
    assert(a && a === b, "image source unchanged by zoom/pan");
    await page.evaluate((zz) => (window as unknown as { __citysightMap: M }).__citysightMap.jumpTo({ zoom: zz }), z);
  }] as [string, () => Promise<void>]),
  ["bandwidth change replaces the surface; 40 m and 150 m scenes", async () => {
    await page.getByRole("radio", { name: "Light" }).first().click();
    await page.waitForTimeout(2000);
    const before = await source();
    for (const [target, name] of [[40, "40"], [150, "150"]] as const) {
      const slider = page.getByLabel("Gaussian bandwidth (σ)");
      await slider.focus();
      const cur = Number(await slider.inputValue());
      const steps = (target - cur) / 5;
      for (let i = 0; i < Math.abs(steps); i++) await page.keyboard.press(steps > 0 ? "ArrowRight" : "ArrowLeft");
      await page.waitForTimeout(2500);
      await idle();
      await shot(page, `heatmap-bandwidth-${name}`);
    }
    assert((await source()) !== before, "new bandwidth produced a new image");
  }],
]);
await browser.close();
stop();
process.exit(ok ? 0 : 1);
