/** Isolated browser regressions for editing rectangles, out-of-order responses and per-area cameras. */
import assert from "node:assert/strict";
import type { BBox } from "../../../src/lib/contracts";
import { DEFAULT_BBOX } from "../../../src/lib/contracts";
import { launchChromium, run, startServer } from "./harness";

async function main() {
  const server = await startServer();
  const browser = await launchChromium();
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  page.setDefaultTimeout(15000);
  const slow: BBox = [100.56, 13.735, 100.562, 13.738],
    latest: BBox = [100.53, 13.726, 100.534, 13.73];
  let releaseSlow!: () => void;
  const release = new Promise<void>((resolve) => {
    releaseSlow = resolve;
  });
  let notifySlow!: () => void;
  const received = new Promise<void>((resolve) => {
    notifySlow = resolve;
  });

  try {
    // No external map provider or infrastructure credential is required for this regression suite.
    await page.route("https://tiles.openfreemap.org/**", (route) =>
      route.fulfill({
        json: {
          version: 8,
          sources: {},
          layers: [
            {
              id: "base",
              type: "background",
              paint: { "background-color": "#dae3d9" },
            },
          ],
        },
      }),
    );
    await page.route("**/api/areas/resolve?**", async (route) => {
      const bbox = new URL(route.request().url()).searchParams
        .get("bbox")!
        .split(",")
        .map(Number) as BBox;
      const id =
        bbox.join(",") === slow.join(",")
          ? "slow"
          : bbox.join(",") === latest.join(",")
            ? "latest"
            : "original";
      if (id === "slow") {
        notifySlow();
        await release;
      }
      const source = {
        id: "osm",
        name: "Synthetic test source",
        status: "cached",
        recordCount: 0,
        fetchedAt: "2026-11-28T10:00:00Z",
        attribution: "Automated test fixture",
      };
      await route
        .fulfill({
          json: {
            schemaVersion: "1",
            snapshotId: "area-test-" + id,
            bbox,
            network: null,
            dataset: {
              mode: "real",
              schemaVersion: "1",
              bbox,
              areaLabel: "Fixture area " + id,
              features: [],
              ways: [],
              sources: [source],
              generatedAt: source.fetchedAt,
              warnings: ["Automated test fixture"],
            },
          },
        })
        .catch(() => {
          /* Superseded responses can already be aborted by Chromium. */
        });
    });

    const toggle = () =>
      page
        .getByRole("button", { name: "Change study area", exact: true })
        .click();
    const dialog = page.getByRole("dialog", {
      name: "Change study area",
      exact: true,
    });
    const field = (label: string) =>
      dialog.getByRole("spinbutton", { name: label, exact: true });
    async function choose(bbox: BBox) {
      await toggle();
      for (const [i, label] of ["West", "South", "East", "North"].entries())
        await field(label).fill(String(bbox[i]));
      await dialog
        .getByRole("button", { name: "Use this area", exact: true })
        .click();
    }
    await page.goto(server.base);
    await page
      .getByText("Fixture area original", { exact: true })
      .first()
      .waitFor();
    const pass = await run("study-areas", [
      [
        "drawing and resizing update the rectangle, cancellation preserves the active snapshot",
        async () => {
          await toggle();
          await dialog
            .getByRole("button", { name: "Draw rectangle", exact: true })
            .click();
          const surface = await page
            .getByTestId("draw-study-area")
            .boundingBox();
          assert.ok(surface);
          const x = surface.x + surface.width * 0.38,
            y = surface.y + surface.height * 0.34;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + 51, y + 42, { steps: 8 });
          await page.mouse.up();
          const oldEast = await field("East").inputValue();
          assert.notEqual(oldEast, String(DEFAULT_BBOX[2]));
          const corner = await page.getByTestId("area-corner-1").boundingBox();
          assert.ok(corner);
          await page.mouse.move(corner.x + 14, corner.y + 14);
          await page.mouse.down();
          await page.mouse.move(corner.x + 32, corner.y + 10, { steps: 5 });
          await page.mouse.up();
          assert.notEqual(await field("East").inputValue(), oldEast);
          await field("East").fill("102");
          assert.equal(
            await dialog
              .getByRole("button", { name: "Use this area" })
              .isDisabled(),
            true,
          );
          await dialog.getByRole("alert").waitFor();
          await dialog
            .getByRole("button", { name: "Reset to Siam–Chula" })
            .click();
          assert.equal(
            await field("West").inputValue(),
            String(DEFAULT_BBOX[0]),
          );
          await dialog
            .getByRole("button", { name: "Cancel", exact: true })
            .click();
          await page
            .getByText("Fixture area original", { exact: true })
            .first()
            .waitFor();
        },
      ],
      [
        "rapid switching ignores the late snapshot and fits the selected rectangle",
        async () => {
          await choose(slow);
          await received;
          await choose(latest);
          await page
            .getByText("Fixture area latest", { exact: true })
            .first()
            .waitFor();
          releaseSlow();
          await page.waitForFunction((b) => {
            const map = (window as any).__citysightMap;
            if (!map) return false;
            const c = map.getCenter();
            return c.lng > b[0] && c.lng < b[2] && c.lat > b[1] && c.lat < b[3];
          }, latest);
          assert.equal(
            await page.getByText("Fixture area slow", { exact: true }).count(),
            0,
          );
        },
      ],
      [
        "reopening the page restores the area and camera without reusing another area’s view",
        async () => {
          const center = [latest[0] + 0.0005, latest[1] + 0.001];
          await page.evaluate(
            (c) =>
              (window as any).__citysightMap.jumpTo({ center: c, zoom: 16.5 }),
            center,
          );
          // In-memory writes flush on navigation and pagehide.
          await page.reload();
          await page
            .getByText("Fixture area latest", { exact: true })
            .first()
            .waitFor();
          await page.waitForFunction((c) => {
            const m = (window as any).__citysightMap;
            return (
              m &&
              Math.abs(m.getCenter().lng - c[0]) < 1e-5 &&
              Math.abs(m.getZoom() - 16.5) < 0.01
            );
          }, center);
          await choose(DEFAULT_BBOX);
          await page
            .getByText("Fixture area original", { exact: true })
            .first()
            .waitFor();
          await page.waitForFunction((b) => {
            const m = (window as any).__citysightMap;
            return m && m.getCenter().lat > b[1] && m.getCenter().lat < b[3];
          }, DEFAULT_BBOX);
        },
      ],
    ]);
    if (!pass) process.exitCode = 1;
  } finally {
    releaseSlow();
    await browser.close();
    server.stop();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
