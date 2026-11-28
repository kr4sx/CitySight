// Observe the real MapLibre instance and perform real pointer gestures. Use --record for the archived before build.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { chromium } = require("playwright-core");
const origin = new URL(process.argv[2]).origin;
const before = process.argv.includes("--record");
const output =
  process.env.MAP_AUDIT_DIR ?? "test-results/frontend/map-stability";

function instrument() {
  const seen = new WeakSet();
  let current;
  window.cityMapAudit = {
    instances: 0,
    removed: 0,
    calls: [],
    frames: [],
    events: [],
    mapErrors: [],
  };
  const record = (name, id) => window.cityMapAudit.calls.push([name, id || ""]);
  Object.defineProperty(window, "__citysightMap", {
    configurable: true,
    get: () => current,
    set: (map) => {
      current = map;
      if (!map || seen.has(map)) return;
      seen.add(map);
      window.cityMapAudit.instances++;
      for (const name of [
        "fitBounds",
        "jumpTo",
        "setStyle",
        "resize",
        "addLayer",
        "removeLayer",
        "addSource",
        "removeSource",
        "setPaintProperty",
        "setLayoutProperty",
        "setFilter",
        "remove",
      ]) {
        const original = map[name];
        map[name] = function (...args) {
          if (name === "remove") window.cityMapAudit.removed++;
          record(name, typeof args[0] === "string" ? args[0] : args[0]?.id);
          const out = original.apply(this, args);
          if (name === "addSource") {
            const source = map.getSource(args[0]);
            for (const op of ["setData", "updateImage"]) {
              if (typeof source?.[op] !== "function") continue;
              const previous = source[op];
              source[op] = function (...params) {
                record(op, args[0]);
                return previous.apply(this, params);
              };
            }
          }
          return out;
        };
      }
      map.on("error", (e) =>
        window.cityMapAudit.mapErrors.push(
          String(e.error?.message ?? "map error"),
        ),
      );
      for (const name of [
        "style.load",
        "dragstart",
        "dragend",
        "zoomstart",
        "zoomend",
        "moveend",
      ]) {
        map.on(name, () => window.cityMapAudit.events.push(name));
      }
      map.on("render", () => {
        const a = window.cityMapAudit;
        if (!a.monitor) return;
        const points = !!map.getSource("cs-points");
        a.frames.push({
          heat: !!map.getSource("cs-heat"),
          points,
          pointsReady: points && !!map.isSourceLoaded("cs-points"),
          canvas:
            map.getCanvas().clientWidth * map.getCanvas().clientHeight > 0,
        });
      });
    },
  });
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      reducedMotion: "reduce",
    });
    if (process.env.CITY_CHECK_ACCESS) {
      assert.equal(new URL(origin).protocol, "https:");
      assert.match(
        new URL(origin).hostname,
        /^citysight-[a-z0-9-]+-kris33814-1333\.vercel\.app$/,
      );
    }
    if (process.env.NODE_USE_ENV_PROXY === "1")
      await context.route("https://**/*", async (route) => {
        try {
          const req = route.request(),
            url = new URL(req.url()),
            headers = { ...req.headers() };
          for (const key of [
            "host",
            "content-length",
            "accept-encoding",
            "x-vercel-protection-bypass",
          ])
            delete headers[key];
          if (url.origin === origin && process.env.CITY_CHECK_ACCESS)
            headers["x-vercel-protection-bypass"] =
              process.env.CITY_CHECK_ACCESS;
          const r = await fetch(url, {
            method: req.method(),
            headers,
            body: req.postDataBuffer() ?? undefined,
            redirect: "manual",
            signal: AbortSignal.timeout(50000),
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
    await context.addInitScript(instrument);
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    const result = { origin, mode: before ? "before" : "after", pages: {} };
    await fs.mkdir(output, { recursive: true });
    for (const [name, path] of [
      ["analysis", "/analysis"],
      ["overview", "/"],
      ["planner", "/optimise"],
      ["classic", "/optimise?classic=1"],
      ["scenarios", "/scenarios"],
      ["reports", "/reports"],
      ["sources", "/data-sources"],
    ]) {
      if (process.env.MAP_AUDIT_PAGE && process.env.MAP_AUDIT_PAGE !== name)
        continue;
      await page.goto(origin + path, { waitUntil: "domcontentloaded" });
      await page.locator("h1:visible").first().waitFor();
      if (["scenarios", "reports", "sources"].includes(name)) {
        assert.equal(await page.locator("canvas.maplibregl-canvas").count(), 0);
        result.pages[name] = { mapInstances: 0 };
        continue;
      }
      await page.waitForFunction(() =>
        window.__citysightMap?.getLayer("study-outline"),
      );
      const canvas = page.locator("canvas.maplibregl-canvas").first();
      await canvas.scrollIntoViewIfNeeded();
      await page
        .waitForFunction(
          () => window.__citysightMap?.getSource("cs-heat"),
          null,
          { timeout: 12000 },
        )
        .catch(() => {});
      const centre = () =>
        page.evaluate(() => {
          const m = window.__citysightMap;
          return [m.getCenter().lng, m.getCenter().lat, m.getZoom()];
        });
      const start = await centre();
      const reset = () =>
        page.evaluate(() => {
          window.cityMapAudit.calls = [];
          window.cityMapAudit.frames = [];
          window.cityMapAudit.events = [];
          window.cityMapAudit.monitor = true;
        });
      await reset();
      // Pick an exposed canvas pixel so MapLibre receives the intended gesture.
      const drag = async (point) => {
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
        await page.mouse.move(point.x + 65, point.y + 28, { steps: 16 });
        await page.mouse.up();
        await page.waitForFunction(() => !window.__citysightMap.isMoving());
        await pause(150);
      };
      const p = await canvas.evaluate((el) => {
        const b = el.getBoundingClientRect();
        for (const ax of [0.55, 0.35, 0.7, 0.25])
          for (const ay of [0.55, 0.72, 0.35]) {
            const x = b.left + b.width * ax,
              y = b.top + b.height * ay;
            if (
              x + 75 < innerWidth &&
              y + 38 < innerHeight &&
              document.elementFromPoint(x, y) === el
            )
              return { x, y };
          }
        throw Error("No exposed map canvas");
      });
      await drag(p);
      const moved = await centre();
      await page.mouse.move(p.x, p.y);
      await page.mouse.wheel(0, -320);
      await page.waitForFunction(
        (z) => window.__citysightMap.getZoom() > z + 0.05,
        moved[2],
      );
      await page.waitForFunction(() => !window.__citysightMap.isMoving());
      await pause(250);
      const userPose = await centre();
      const seen = {
        start,
        moved,
        userPose,
        mapInstances: await page.evaluate(() => window.cityMapAudit.instances),
      };
      assert.ok(Math.abs(moved[0] - start[0]) > 1e-5, name + " drag failed");
      if (name === "analysis") {
        const legend = page.locator(".float-panel:visible").first();
        if (await legend.count()) {
          const box = await legend.boundingBox();
          const hit = await page.evaluate(
            ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
            { x: box.x + 20, y: box.y + 10 },
          );
          await drag({ x: box.x + 20, y: box.y + 10 });
          const legendPose = await centre();
          seen.legendHit = hit;
          seen.legendPanDelta = Math.abs(legendPose[0] - userPose[0]);
          if (!before)
            assert.ok(
              seen.legendPanDelta > 1e-5,
              "Decorative legend captures the drag",
            );
        }
        const pose = await centre();
        await reset();
        const controlStart = performance.now();
        const check = page
          .getByRole("checkbox", { name: /Food outlets/ })
          .first();
        await check.uncheck();
        await page.waitForFunction(
          () =>
            window.__citysightMap.getLayoutProperty("pt-food", "visibility") ===
            "none",
        );
        await check.check();
        await page
          .getByRole("checkbox", { name: /Street network/ })
          .first()
          .uncheck();
        await page
          .getByRole("checkbox", { name: /Street network/ })
          .first()
          .check();
        const slider = page
          .getByRole("slider", { name: /Surface opacity/ })
          .first();
        await slider.press("ArrowLeft");
        await slider.press("ArrowLeft");
        const bandwidth = page
          .getByRole("slider", { name: /Gaussian bandwidth/ })
          .first();
        const prevKey = await page.evaluate(
          () => window.__citysightMap.getSource("cs-heat").serialize().url,
        );
        await bandwidth.press("ArrowRight");
        await page.waitForFunction(
          (previous) =>
            window.__citysightMap.getSource("cs-heat").serialize().url !==
            previous,
          prevKey,
        );
        seen.controlSequenceMs = Math.round(performance.now() - controlStart);
        await pause(350);
        const stat = await page.evaluate(() => {
          const a = window.cityMapAudit;
          return {
            counts: a.calls.reduce((s, [key, id]) => {
              if (!id || /^(cs-|pt-|st-|study-)/.test(id))
                s[key] = (s[key] ?? 0) + 1;
              return s;
            }, {}),
            events: a.events,
            frames: a.frames.length,
            pointSourcePending: a.frames.filter((f) => !f.pointsReady).length,
            absent: a.frames.filter((f) => !f.heat || !f.points || !f.canvas)
              .length,
            errors: a.mapErrors,
            removed: a.removed,
            instances: a.instances,
          };
        });
        seen.updates = stat;
        seen.poseAfterControls = await centre();
        assert.deepEqual(
          seen.poseAfterControls,
          pose,
          "Layer changes moved viewport",
        );
        if (!before) {
          assert.equal(stat.instances, 1);
          assert.equal(stat.removed, 0);
          assert.equal(stat.absent, 0);
          for (const op of [
            "removeSource",
            "removeLayer",
            "addSource",
            "addLayer",
            "fitBounds",
            "jumpTo",
            "setStyle",
          ])
            assert.equal(
              stat.counts[op] ?? 0,
              0,
              op + " during ordinary controls",
            );
        }
        await canvas.screenshot({ path: output + "/analysis-canvas.png" });
        // Deliberate basemap changes are allowed, but should retain the data overlays and camera.
        await reset();
        for (const theme of ["Dark", "Focus", "Light"]) {
          const previous = await page.evaluate(
            () =>
              window.cityMapAudit.calls.filter(([name]) => name === "setStyle")
                .length,
          );
          await page
            .getByRole("radio", { name: theme, exact: true })
            .first()
            .click();
          await page.waitForFunction(
            (prev) =>
              window.cityMapAudit.calls.filter(([name]) => name === "setStyle")
                .length > prev,
            previous,
          );
          await page.waitForFunction(
            () =>
              window.__citysightMap.getSource("cs-heat")?.type === "image" &&
              !!window.__citysightMap.getLayer("pt-bin"),
          );
          await pause(500);
        }
        seen.styleChanges = await page.evaluate(() => {
          const a = window.cityMapAudit;
          return {
            styleResets: a.calls.filter(([n]) => n === "setStyle").length,
            missingOverlayFrames: a.frames.filter((f) => !f.heat || !f.points)
              .length,
            errors: a.mapErrors,
            instances: a.instances,
          };
        });
        if (!before) {
          assert.equal(seen.styleChanges.missingOverlayFrames, 0);
          assert.deepEqual(await centre(), pose);
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await canvas.scrollIntoViewIfNeeded();
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setTouchEmulationEnabled", {
          enabled: true,
          maxTouchPoints: 5,
        });
        const mobileStart = await centre();
        const touch = await canvas.evaluate((el) => {
          const b = el.getBoundingClientRect();
          return {
            x: Math.round(b.left + b.width * 0.5),
            y: Math.round(b.top + b.height * 0.5),
          };
        });
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [touch],
        });
        for (let i = 1; i <= 12; i++) {
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: touch.x + i * 5, y: touch.y + i * 2 }],
          });
          await pause(16);
        }
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        await page.waitForFunction(() => !window.__citysightMap.isMoving());
        await pause(200);
        seen.mobileTouchPanDelta = Math.abs(
          (await centre())[0] - mobileStart[0],
        );
        assert.ok(
          seen.mobileTouchPanDelta > 1e-5,
          "Mobile touch drag did not move the map",
        );
        await cdp.send("Emulation.setTouchEmulationEnabled", {
          enabled: false,
        });
        await cdp.detach();
        await page.setViewportSize({ width: 1440, height: 960 });
      }
      result.pages[name] = seen;
      console.log(name, JSON.stringify(seen));
    }
    await fs.writeFile(
      output + "/stability.json",
      JSON.stringify(result, null, 2) + "\n",
    );
    await context.close();
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
