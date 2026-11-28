// Production browser regression for objective labels and the planner/table boundary.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");
const origin = new URL(process.env.BINSIGHT_URL).origin;
const out =
  process.env.CITYSIGHT_SCREENSHOTS || "test-results/frontend/planner-bounds";
const baseline = process.env.CITYSIGHT_LAYOUT_BASELINE === "1";
const quick = process.env.CITYSIGHT_LAYOUT_QUICK === "1";
const sizes = quick
  ? [[1280, 720, 1]]
  : [
      [1024, 768, 1],
      [1280, 720, 1],
      [1440, 900, 1],
      [1920, 1080, 1],
      [390, 844, 1],
      [430, 932, 1],
      [1280, 720, 1.25],
      [1440, 900, 1.5],
      [1280, 720, 0.8],
    ];
async function main() {
  await fs.mkdir(out, { recursive: true });
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "citysight-layout-"));
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const access = process.env.CITY_CHECK_ACCESS;
  if (access)
    assert.match(
      origin,
      /^https:\/\/citysight-[a-z0-9]+-kris33814-1333\.vercel\.app$/,
    );
  if (
    access ||
    (process.env.CITYSIGHT_BROWSER_PROXY === "1" &&
      origin.startsWith("https://"))
  ) {
    // Match only the approved application origin. Node must not follow redirects
    // carrying the protection header to a different host.
    await ctx.route(origin + "/**", async (route) => {
      const req = route.request(),
        headers = { ...req.headers() };
      assert.equal(new URL(req.url()).origin, origin);
      for (const key of [
        "host",
        "content-length",
        "accept-encoding",
        "x-vercel-protection-bypass",
      ])
        delete headers[key];
      if (access) headers["x-vercel-protection-bypass"] = access;
      try {
        const res = await fetch(req.url(), {
          method: req.method(),
          headers,
          body: req.postDataBuffer() ?? undefined,
          redirect: "manual",
          signal: AbortSignal.timeout(60000),
        });
        const responseHeaders = Object.fromEntries(res.headers);
        for (const key of [
          "content-length",
          "content-encoding",
          "transfer-encoding",
        ])
          delete responseHeaders[key];
        await route.fulfill({
          status: res.status,
          headers: responseHeaders,
          body: Buffer.from(await res.arrayBuffer()),
        });
      } catch {
        await route.abort().catch(() => {});
      }
    });
  }
  // Chromium can reach the public tile provider through the task's approved HTTP
  // proxy. Forward only public tile GETs; no cookies or request credentials.
  if (process.env.NODE_USE_ENV_PROXY === "1") {
    await ctx.route("https://tiles.openfreemap.org/**", async (route) => {
      try {
        const res = await fetch(route.request().url(), {
          redirect: "error",
          signal: AbortSignal.timeout(18000),
        });
        await route.fulfill({
          status: res.status,
          contentType:
            res.headers.get("content-type") || "application/octet-stream",
          body: Buffer.from(await res.arrayBuffer()),
        });
      } catch {
        await route.abort().catch(() => {});
      }
    });
  }
  const rows = [];
  try {
    const prefs = await ctx.newPage();
    await prefs.goto("chrome://settings/appearance");
    const page = ctx.pages()[0];
    page.setDefaultTimeout(45000);
    await page.goto(origin + "/optimise", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () =>
        document.querySelector("button.cs-marker") &&
        window.__citysightMap?.getSource("cs-heat"),
    );
    await page
      .getByRole("radio", { name: "Reach a target", exact: true })
      .click();
    const target = page.getByLabel("Target coverage", { exact: true });
    await target.fill("100");
    await target.press("Tab");
    await page
      .getByRole("checkbox", { name: "Set a spending limit", exact: true })
      .check();
    const budget = page.getByLabel("Spending limit", { exact: true });
    await budget.fill("1500000");
    await budget.press("Tab");
    const limit = page.getByLabel("Max new bins", { exact: true });
    await limit.fill("100");
    await limit.press("Tab");
    const promise = page.waitForResponse(
      (r) =>
        r.url() === origin + "/api/optimize/v2" &&
        r.request().postDataJSON()?.operation === "generate" &&
        r.status() === 200,
    );
    await page
      .getByRole("button", { name: "Generate recommended layout", exact: true })
      .click();
    const generated = await (await promise).json();
    console.log(
      JSON.stringify({
        generatedBins: generated.evaluation.layout.length,
        coveredPct: generated.evaluation.metrics.coveragePct,
        target: generated.plan.target,
      }),
    );
    await page
      .getByRole("button", { name: "Save scenario", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Map display options", exact: true })
      .click();
    for (const [width, height, zoom] of sizes) {
      await page.setViewportSize({ width, height });
      await prefs.evaluate(
        (f) => chrome.settingsPrivate.setDefaultZoom(f),
        zoom,
      );
      await page.waitForFunction(
        ([w, z]) =>
          Math.abs(innerWidth - Math.ceil(w / z)) <= 1 &&
          Math.abs(devicePixelRatio - z) < 0.03,
        [width, zoom],
      );
      await page.waitForFunction(() => {
        const m = window.__citysightMap,
          c = m?.getCanvas();
        return (
          c &&
          Math.abs(
            c.getBoundingClientRect().width -
              c.parentElement.getBoundingClientRect().width,
          ) < 2
        );
      });
      const layout = page.locator("#layout-list");
      await layout.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      );
      const measure = await page.evaluate(() => {
        const canvas = document.querySelector("canvas.maplibregl-canvas"),
          heading = document.querySelector("#layout-list");
        const table = heading.closest("section");
        const objective = document.querySelector(
          '[role=radiogroup][aria-label="Planning objective"]',
        );
        const aside = document.querySelector(".cs-configuration");
        const full = (el) => {
          const r = el.getBoundingClientRect();
          return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          };
        };
        const map = full(canvas),
          tab = full(table),
          h = full(heading);
        const labelBounds = (b) => {
          const range = document.createRange();
          range.selectNodeContents(b);
          const bb = full(b),
            rr = range.getBoundingClientRect();
          return {
            label: b.textContent.trim(),
            height: bb.height,
            width: bb.width,
            lines: range.getClientRects().length,
            outside: Math.max(
              0,
              bb.left - rr.left,
              rr.right - bb.right,
              bb.top - rr.top,
              rr.bottom - bb.bottom,
            ),
          };
        };
        const labels = [...objective.querySelectorAll("button")].map(
          labelBounds,
        );
        const clippedOptions = [
          ...document.querySelectorAll("[role=radiogroup] button"),
        ]
          .filter((el) => el.getClientRects().length)
          .map(labelBounds)
          .filter((label) => label.outside > 1)
          .map((label) => label.label);
        const occludedRows = [
          ...table.querySelectorAll("thead tr,tbody tr"),
        ].filter((row) =>
          [...row.cells].some((cell) => {
            const r = cell.getBoundingClientRect();
            const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2,
              y = (r.top + r.bottom) / 2;
            if (
              r.width === 0 ||
              x < r.left ||
              x > r.right ||
              y < 0 ||
              y >= innerHeight
            )
              return false;
            const at = document.elementsFromPoint(x, y),
              cellDepth = at.indexOf(cell);
            return (
              cellDepth >= 0 &&
              at.slice(0, cellDepth).some((e) => e.closest(".maplibregl-map"))
            );
          }),
        ).length;
        const controlOverflow = [
          ...aside.querySelectorAll("input,button,select,[role=radiogroup]"),
        ]
          .filter((e) => {
            if (!e.getClientRects().length) return false;
            const b = e.getBoundingClientRect(),
              a = aside.getBoundingClientRect();
            return (
              b.left < a.left - 1 ||
              b.right > a.right + 1 ||
              e.scrollWidth > e.clientWidth + 2
            );
          })
          .map(
            (e) => e.getAttribute("aria-label") || e.textContent.trim() || e.id,
          );
        return {
          cssWidth: innerWidth,
          zoom: devicePixelRatio,
          mapBottom: map.bottom,
          tableTop: tab.top,
          headingTop: h.top,
          overlap: Math.max(0, map.bottom - tab.top),
          occludedRows,
          sidebarWidth: aside.clientWidth,
          labels,
          controlOverflow,
          clippedOptions,
          horizontalOverflow: document.documentElement.scrollWidth - innerWidth,
          mainOverflow:
            document.querySelector("main").scrollWidth -
            document.querySelector("main").clientWidth,
        };
      });
      rows.push({ width, height, zoom, ...measure });
      if ((width === 1280 && zoom === 1) || width === 390 || zoom === 1.25) {
        const id = width + "-" + zoom;
        await page.screenshot({
          path: path.join(out, "boundary-" + id + ".jpg"),
          type: "jpeg",
          quality: 76,
          fullPage: true,
        });
        await page
          .getByRole("radiogroup", { name: "Planning objective" })
          .evaluate((e) => e.scrollIntoView({ block: "center" }));
        await page.screenshot({
          path: path.join(out, "objective-" + id + ".jpg"),
          type: "jpeg",
          quality: 76,
          fullPage: true,
        });
      }
      console.log(JSON.stringify(rows.at(-1)));
    }
    await prefs.evaluate(() => chrome.settingsPrivate.setDefaultZoom(1));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForFunction(
      () => innerWidth === 1280 && devicePixelRatio === 1,
    );
    await page.getByRole("button", { name: /Demand model/ }).click();
    const lastSlider = page.getByRole("slider", { name: /Bandwidth/ });
    await lastSlider.scrollIntoViewIfNeeded();
    const lastControlReachable = await lastSlider.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (
        document.elementsFromPoint(
          (r.left + r.right) / 2,
          (r.top + r.bottom) / 2,
        )[0] === el
      );
    });
    const action = page.getByRole("button", {
      name: "Generate recommended layout",
    });
    await action.scrollIntoViewIfNeeded();
    const generateReachable = await action.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(
        document.elementFromPoint(
          (r.left + r.right) / 2,
          (r.top + r.bottom) / 2,
        ),
      );
    });
    const bbox = [100.53, 13.74, 100.537, 13.747];
    await page
      .getByRole("button", { name: "Change study area", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    for (const [i, name] of ["West", "South", "East", "North"].entries())
      await dialog.getByLabel(name, { exact: true }).fill(String(bbox[i]));
    const [resolved] = await Promise.all([
      page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === "/api/areas/resolve" &&
          new URL(r.url()).searchParams.get("bbox") === bbox.join(","),
      ),
      dialog.getByRole("button", { name: "Use this area" }).click(),
    ]);
    assert.equal(resolved.status(), 200);
    const area = await resolved.json();
    assert.deepEqual(area.bbox, bbox);
    assert.ok(area.dataset.mode === "real" && area.dataset.features.length > 0);
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page
      .locator(".cs-context-bar")
      .getByText(area.dataset.areaLabel, { exact: true })
      .waitFor();
    const observedBinCount = area.dataset.features.filter(
      (f) => f.kind === "bin",
    ).length;
    await page.waitForFunction(
      (count) =>
        document.querySelectorAll("button.cs-marker").length === count &&
        window.__citysightMap?.getCanvas()?.isConnected,
      observedBinCount,
    );
    const switched = await page.locator("#layout-list").evaluate((h) => {
      h.scrollIntoView({ block: "center" });
      const table = h.closest("section");
      return Math.max(
        0,
        document.querySelector(".maplibregl-canvas").getBoundingClientRect()
          .bottom - table.getBoundingClientRect().top,
      );
    });
    let keyboardScroll;
    if (!baseline) {
      await page.setViewportSize({ width: 390, height: 844 });
      const region = page.getByRole("region", {
        name: "Bin layout",
        exact: true,
      });
      await page.waitForFunction(
        () =>
          document.querySelector('[aria-label="Bin layout"]')?.tabIndex === 0,
      );
      await region.focus();
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") === "Bin layout" &&
          document.activeElement.scrollLeft > 0,
      );
      keyboardScroll = await region.evaluate((el) => ({
        scrollLeft: el.scrollLeft,
        width: el.clientWidth,
        contentWidth: el.scrollWidth,
      }));
    }
    const interaction = {
      ...(keyboardScroll ? { keyboardScroll } : {}),
      lastControlReachable,
      generateReachable,
      switchedArea: {
        bbox,
        snapshotId: area.snapshotId,
        features: area.dataset.features.length,
        overlap: switched,
      },
    };
    console.log(JSON.stringify(interaction));
    await fs.writeFile(
      path.join(out, "interactions.json"),
      JSON.stringify(interaction, null, 2) + "\n",
    );
    if (!baseline) {
      assert.ok(
        lastControlReachable && generateReachable,
        "Last sidebar control and generation action must be accessible",
      );
      assert.ok(
        switched <= 1,
        "Map overlaps table after a confirmed area switch",
      );
    }
    await fs.writeFile(
      path.join(out, "bounds.json"),
      JSON.stringify(rows, null, 2) + "\n",
    );
    if (!baseline)
      for (const v of rows) {
        assert.ok(
          v.overlap <= 1 && v.occludedRows === 0,
          `Map crosses the Layout section at ${v.width}/${v.zoom}`,
        );
        assert.ok(
          v.labels.every((l) => l.lines === 1 && l.outside <= 1),
          `Objective label clips or wraps at ${v.width}/${v.zoom}`,
        );
        assert.ok(
          Math.abs(v.labels[0].width - v.labels[1].width) < 2 &&
            Math.abs(v.labels[0].height - v.labels[1].height) < 2,
        );
        assert.deepEqual(
          v.clippedOptions,
          [],
          `Clipped segmented option at ${v.width}/${v.zoom}`,
        );
        assert.deepEqual(
          v.controlOverflow,
          [],
          `Sidebar control overflow at ${v.width}/${v.zoom}`,
        );
        assert.ok(v.horizontalOverflow <= 1 && v.mainOverflow <= 1);
      }
  } finally {
    await ctx.close();
    await fs.rm(profile, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
