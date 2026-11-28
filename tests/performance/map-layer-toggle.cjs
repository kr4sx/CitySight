/** Measure real user checkbox change through the first MapLibre render with ready point data. */
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
async function main() {
  const origins = process.argv.slice(2);
  assert.equal(origins.length, 2);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const views = [];
    for (const origin of origins) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 960 },
        reducedMotion: "reduce",
      });
      if (process.env.NODE_USE_ENV_PROXY === "1")
        await page.route("https://**/*", async (route) => {
          try {
            const req = route.request();
            const r = await fetch(req.url(), {
              redirect: "error",
              signal: AbortSignal.timeout(30000),
            });
            const h = Object.fromEntries(r.headers);
            for (const k of [
              "content-encoding",
              "content-length",
              "transfer-encoding",
            ])
              delete h[k];
            await route.fulfill({
              status: r.status,
              headers: h,
              body: Buffer.from(await r.arrayBuffer()),
            });
          } catch {
            await route.abort().catch(() => {});
          }
        });
      assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin));
      await page.goto(origin + "/analysis", { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => {
        const m = window.__citysightMap;
        return (
          m?.getSource("cs-heat") &&
          m.getSource("cs-points") &&
          m.isSourceLoaded("cs-points")
        );
      });
      views.push({ page, origin, samples: [] });
    }
    for (let i = 0; i < 8; i++)
      for (const view of i % 2 ? views.slice().reverse() : views) {
        await view.page.bringToFront();
        await view.page.evaluate(() => {
          const m = window.__citysightMap;
          window.nextToggleTiming = new Promise((resolve) =>
            document.addEventListener(
              "change",
              (event) => {
                const start = performance.now(),
                  want = event.target.checked ? "visible" : "none";
                const finish = () => {
                  if (
                    m.getLayoutProperty("pt-food", "visibility") !== want ||
                    !m.isSourceLoaded("cs-points")
                  )
                    return;
                  m.off("render", finish);
                  resolve(Math.round(performance.now() - start));
                };
                m.on("render", finish);
              },
              { once: true },
            ),
          );
        });
        await view.page.getByRole("checkbox", { name: /Food outlets/ }).click();
        const elapsed = await view.page.evaluate(() =>
          Promise.race([
            window.nextToggleTiming,
            new Promise((_, reject) =>
              setTimeout(() => reject(Error("Toggle not rendered")), 20000),
            ),
          ]),
        );
        view.samples.push(elapsed);
      }
    console.log(
      JSON.stringify(
        views.map(({ origin, samples }) => ({
          origin,
          samplesMs: samples,
          medianMs:
            (samples.slice().sort((a, b) => a - b)[3] +
              samples.slice().sort((a, b) => a - b)[4]) /
            2,
        })),
      ),
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
