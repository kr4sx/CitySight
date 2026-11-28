/* Measure a real browser against the supplied Vercel origin. Set NODE_PATH to the
 * external Playwright install, CHROMIUM_PATH to the system browser and optionally
 * NODE_USE_ENV_PROXY=1 for the cloud task's managed TLS proxy. */
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

async function sample(browser, origin, width) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  if (process.env.NODE_USE_ENV_PROXY === "1") {
    // Chromium in Codex lacks the proxy's CA. Node forwards real responses with TLS verification.
    await context.route("https://**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = { ...request.headers() };
      for (const name of ["host", "content-length", "accept-encoding"])
        delete headers[name];
      if (url.origin === origin && process.env.CITY_CHECK_ACCESS)
        headers["x-vercel-protection-bypass"] = process.env.CITY_CHECK_ACCESS;
      try {
        const response = await fetch(url, {
          method: request.method(),
          headers,
          body: request.postDataBuffer() ?? undefined,
          redirect: "manual",
        });
        const replyHeaders = Object.fromEntries(response.headers);
        for (const name of [
          "content-length",
          "content-encoding",
          "transfer-encoding",
        ])
          delete replyHeaders[name];
        await route.fulfill({
          status: response.status,
          headers: replyHeaders,
          body: Buffer.from(await response.arrayBuffer()),
        });
      } catch {
        await route.abort().catch(() => {});
      }
    });
  }
  const dataPath = (r) =>
    r.url().startsWith(origin + "/api/") &&
    ["/api/data", "/api/areas/resolve"].includes(new URL(r.url()).pathname) &&
    r.status() === 200;
  const start = performance.now(),
    metrics = { width };
  const timed = async (key, promise) => {
    const result = await promise;
    metrics[key] = Math.round(performance.now() - start);
    return result;
  };
  try {
    const [, response] = await Promise.all([
      timed(
        "domMs",
        page.goto(origin + "/optimise", { waitUntil: "domcontentloaded" }),
      ),
      timed("dataHeadersMs", page.waitForResponse(dataPath)),
    ]);
    const value = await response.json();
    const dataset = value.dataset ?? value;
    assert.equal(dataset.mode, "real");
    assert.ok(dataset.features.some((f) => f.kind === "bin"));
    await Promise.all([
      timed(
        "mapDragEnabledMs",
        page.waitForFunction(() => window.__citysightMap?.dragPan.isEnabled()),
      ),
      timed(
        "observedMarkersDisplayedMs",
        page.locator("button.cs-marker").first().waitFor({ state: "visible" }),
      ),
      timed(
        "heatmapMs",
        page.waitForFunction(
          () => window.__citysightMap?.getSource("cs-heat")?.type === "image",
        ),
      ),
    ]);
    const change = page
      .getByRole("button", { name: "Change study area" })
      .first();
    if (width === 1440 && (await change.isVisible())) {
      await change.click();
      await page
        .getByLabel("Prepared study areas")
        .selectOption({ label: "Asok" });
      const switchedAt = performance.now();
      const [switched] = await Promise.all([
        page.waitForResponse(dataPath),
        page.getByRole("button", { name: "Use this area" }).click(),
      ]);
      const selected = await switched.json();
      assert.equal(selected.dataset.mode, "real");
      assert.notDeepEqual(selected.bbox, dataset.bbox);
      await page.waitForFunction(([w, s, e, n]) => {
        const map = window.__citysightMap;
        if (!map?.getSource("cs-heat")) return false;
        const center = map.getCenter();
        return (
          center.lng >= w &&
          center.lng <= e &&
          center.lat >= s &&
          center.lat <= n
        );
      }, selected.bbox);
      metrics.asokSwitchToHeatmapMs = Math.round(
        performance.now() - switchedAt,
      );
    }
    return metrics;
  } finally {
    await context.close();
  }
}
async function main() {
  const target = new URL(process.argv[2]);
  const origin = target.origin;
  if (process.env.CITY_CHECK_ACCESS) {
    assert.equal(target.protocol, "https:");
    assert.match(
      target.hostname,
      /^citysight-[a-z0-9-]+-kris33814-1333\.vercel\.app$/,
    );
    assert.equal(process.env.CITY_CHECK_ORIGIN, origin);
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    for (const width of [1440, 390])
      console.log(JSON.stringify(await sample(browser, origin, width)));
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
