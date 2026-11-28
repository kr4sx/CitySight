// Dependency integration check. Requires playwright-core and an installed Chromium.
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { dirname, join } = require("node:path");
const { chromium } = require("playwright-core");
const dist = join(dirname(require.resolve("maplibre-gl/package.json")), "dist");
const fixture = `<!doctype html><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/maplibre-gl.css"><style>body{margin:0}#map{width:100vw;height:80vh}</style><div id="map"></div>`;
async function main() {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(fixture);
      return;
    }
    const vendor = "/vendor/maplibre/";
    const filePath = path.startsWith(vendor) ? path.slice(vendor.length-1) : path;
    if (!/^\/maplibre-gl(?:-worker|-shared)?\.(?:css|mjs)$/.test(filePath)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const bytes = await readFile(join(path.startsWith(vendor) ? "public/vendor/maplibre" : dist, filePath.slice(1)));
      res.writeHead(200, {
        "content-type": path.endsWith("css") ? "text/css" : "text/javascript",
      });
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      const pageErrors=[];
      page.on("pageerror", e => pageErrors.push(e.message));
      page.on("requestfailed", (r) =>
        console.error(
          "Request failed",
          r.url().split("/").pop(),
          r.failure()?.errorText,
        ),
      );
      await page.goto("http://127.0.0.1:" + server.address().port);
      await page.evaluate(async () => {
        const lib = await import("/maplibre-gl.mjs");
        lib.setWorkerUrl(new URL("/vendor/maplibre/maplibre-gl-worker.mjs", location.href).href);
        const center = [100.535, 13.745],
          map = new lib.Map({
            container: "map",
            center,
            zoom: 14,
            style: { version: 8, sources: {}, layers: [] },
          });
        window.map = map;
        window.errors = [];
        map.on("error", (event) => {
          window.errors.push(event.error.message);
          console.error(event.error.message);
        });
        await map.once("load");
        map.addSource("point", {
          type: "geojson",
          data: {
            type: "Feature",
            properties: { label: "Synthetic map check" },
            geometry: { type: "Point", coordinates: center },
          },
        });
        map.addLayer({
          id: "point",
          type: "circle",
          source: "point",
          paint: { "circle-radius": 12 },
        });
        const raster = document.createElement("canvas");
        raster.width = raster.height = 2;
        raster.getContext("2d").fillRect(0, 0, 2, 2);
        map.addSource("image", {
          type: "image",
          url: raster.toDataURL(),
          coordinates: [
            [100.53, 13.75],
            [100.54, 13.75],
            [100.54, 13.74],
            [100.53, 13.74],
          ],
        });
        map.addLayer(
          {
            id: "surface",
            type: "raster",
            source: "image",
            paint: { "raster-opacity": 0.5 },
          },
          "point",
        );
        window.marker = new lib.Marker({ draggable: true })
          .setLngLat(center)
          .addTo(map);
        window.marker.on("dragend", () => (window.dropped = true));
      });
      page.on("console", (msg) => {
        if (msg.type() === "error") console.error(msg.text());
      });
      await page
        .waitForFunction(
          () =>
            map.isSourceLoaded("image") &&
            map.queryRenderedFeatures(map.project(map.getCenter()), {
              layers: ["point"],
            }).length > 0,
          undefined,
          { timeout: 12000 },
        )
        .catch(async (err) => {
          console.error(
            await page.evaluate(() => ({
              errors: errors,
              image: map.isSourceLoaded("image"),
              point: map.isSourceLoaded("point"),
              features: map.queryRenderedFeatures().length,
            })),
          );
          throw err;
        });
      const box = await page.locator(".maplibregl-marker").boundingBox();
      assert.ok(box);
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 35, y + 18, { steps: 8 });
      await page.mouse.up();
      await page.waitForFunction(() => window.dropped === true);
      assert.deepEqual(await page.evaluate(() => window.errors), []);
      await page.evaluate(() => {
        marker.remove();
        map.remove();
      });
      console.log(
        "MapLibre worker, GeoJSON, image layer, drag and teardown passed at " +
          width +
          "px",
      );
      assert.deepEqual(pageErrors, []);
      await page.close();
    }
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
