// Genuine pilot browser regression. The caller supplies a fresh page without a saved workspace.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const box = [100.527, 13.738, 100.542, 13.751];
const closeBins = ["osm:node/6206956285", "osm:node/6206956286"];

async function stats(page) {
  return page.evaluate((b) => {
    const m = window.__citysightMap,
      canvas = m.getCanvas().getBoundingClientRect();
    const lo = m.project([b[0], b[3]]),
      hi = m.project([b[2], b[1]]);
    const markers = Array.from(document.querySelectorAll("button.cs-marker"));
    const size = markers[0].getBoundingClientRect();
    return {
      zoom: m.getZoom(),
      center: m.getCenter().toArray(),
      mapWidth: canvas.width,
      mapHeight: canvas.height,
      studyWidthRatio: (hi.x - lo.x) / canvas.width,
      studyHeightRatio: (hi.y - lo.y) / canvas.height,
      markers: markers.length,
      diameter: size.width,
      rankFont: getComputedStyle(
        markers.find((e) => e.dataset.kind === "new") ?? markers[0],
      ).fontSize,
    };
  }, box);
}

async function waitForMapPaint(page) {
  await page
    .locator("canvas.maplibregl-canvas")
    .first()
    .evaluate((canvas) =>
      canvas.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: "instant",
      }),
    );
  // Capture the real basemap once requested tiles have settled.
  await page.waitForFunction(
    () => window.__citysightMap?.areTilesLoaded(),
    null,
    { timeout: 25000 },
  );
}

async function markerFraming(page, origin, output, baseline = false) {
  await fs.mkdir(output, { recursive: true });
  const response = (op) =>
    page.waitForResponse(
      (r) => {
        if (
          new URL(r.url()).pathname !== "/api/optimize/v2" ||
          r.request().method() !== "POST"
        )
          return false;
        return (
          r.request().postDataJSON()?.operation === op && r.status() === 200
        );
      },
      { timeout: 60000 },
    );
  const button = (name) => page.getByRole("button", { name, exact: true });
  const marker = (id) =>
    page.locator('button.cs-marker[data-bin-id="' + id + '"]');
  const enable = () =>
    page.waitForFunction(() =>
      [...document.querySelectorAll("button")].some(
        (b) => !b.disabled && b.textContent.trim() === "Save scenario",
      ),
    );
  await page.goto(origin + "/optimise", { waitUntil: "domcontentloaded" });
  await marker(closeBins[0]).waitFor();
  await enable();
  const first = await stats(page);
  const automatic = [];
  for (const [width, height] of [
    [390, 844],
    [1920, 1040],
    [1440, 940],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction((w) => {
      const m = window.__citysightMap;
      return (
        window.innerWidth === w &&
        Math.abs(m.getCanvas().clientWidth - m.getContainer().clientWidth) < 1
      );
    }, width);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    automatic.push(await stats(page));
  }
  if (!baseline) {
    for (const f of automatic) {
      assert.ok(
        Math.max(f.studyWidthRatio, f.studyHeightRatio) > 0.83 &&
          Math.max(f.studyWidthRatio, f.studyHeightRatio) <= 1.001,
        JSON.stringify(f),
      );
    }
  }
  await page
    .getByRole("radio", { name: "Reach a target", exact: true })
    .click();
  const set = async (label, value) => {
    const inp = page.getByLabel(label, { exact: true });
    await inp.fill(value);
    await inp.press("Tab");
  };
  await set("Target coverage", "100");
  await set("Max new bins", "100");
  await page.getByRole("checkbox", { name: "Set a spending limit" }).check();
  await set("Spending limit", "1500000");
  const [generated] = await Promise.all([
    response("generate"),
    button("Generate recommended layout").click(),
  ]);
  const result = await generated.json();
  assert.ok(result.evaluation.feasible);
  await enable();
  const dense = await stats(page);
  await waitForMapPaint(page);
  await page.screenshot({ path: path.join(output, "dense-pilot.png") });
  if (!baseline) {
    assert.ok(dense.diameter < 20, JSON.stringify(dense));
    assert.equal(dense.rankFont, "0px");
    assert.ok(
      Math.max(first.studyHeightRatio, first.studyWidthRatio) > 0.86,
      JSON.stringify(first),
    );
    assert.ok(first.studyWidthRatio <= 1 && first.studyHeightRatio <= 1);
  }
  const evidence = {
    initial: first,
    automatic,
    dense,
    generatedTotal: result.evaluation.layout.length,
    coveragePct: result.evaluation.metrics.coveragePct,
  };
  if (baseline) return evidence;

  // Interact with the actual MapLibre canvas using a wheel, then preserve that camera over resize and reload.
  const canvas = page.locator("canvas.maplibregl-canvas").first();
  await canvas.scrollIntoViewIfNeeded();
  const rect = await canvas.boundingBox();
  await page.mouse.move(
    rect.x + rect.width * 0.58,
    rect.y + rect.height * 0.48,
  );
  await page.mouse.wheel(0, -400);
  await page.waitForFunction(
    (z) => window.__citysightMap.getZoom() > z + 0.5,
    first.zoom,
  );
  await page.waitForFunction(() => !window.__citysightMap.isMoving());
  const manual = await stats(page);
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForFunction(
    (w) => window.__citysightMap.getCanvas().clientWidth !== w,
    dense.mapWidth,
  );
  const resized = await stats(page);
  assert.ok(Math.abs(manual.zoom - resized.zoom) < 1e-4);
  await page.reload();
  await marker(closeBins[0]).waitFor();
  await enable();
  const restored = await stats(page);
  assert.ok(
    Math.abs(restored.zoom - manual.zoom) < 1e-4,
    JSON.stringify({ restored, manual }),
  );
  for (const axis of [0, 1]) {
    assert.ok(Math.abs(resized.center[axis] - manual.center[axis]) < 1e-6);
    assert.ok(Math.abs(restored.center[axis] - manual.center[axis]) < 1e-6);
  }
  await button("Fit study area").click();
  const refit = await stats(page);
  assert.ok(Math.abs(refit.zoom - manual.zoom) > 0.1);
  assert.ok(Math.max(refit.studyHeightRatio, refit.studyWidthRatio) > 0.86);

  // A known 16-metre pair of genuine Siam–Chula mapped bins overlap at this scale.
  await page
    .getByRole("checkbox", { name: "Keep existing bins fixed", exact: true })
    .uncheck();
  await enable();
  await canvas.scrollIntoViewIfNeeded();
  const point = await marker(closeBins[1]).boundingBox();
  await page.mouse.click(point.x + point.width / 2, point.y + point.height / 2);
  const chooser = page.locator(".cs-bin-picker");
  await chooser.waitFor();
  for (const id of closeBins)
    assert.equal(
      await chooser.locator('button[data-bin-id="' + id + '"]').count(),
      1,
    );
  await waitForMapPaint(page);
  await page.screenshot({ path: path.join(output, "nearby-bins.png") });
  await chooser.locator('button[data-bin-id="' + closeBins[0] + '"]').click();
  await page.waitForFunction(
    (id) =>
      document.querySelector('button.cs-marker[data-bin-id="' + id + '"]')
        ?.dataset.selected === "true",
    closeBins[0],
  );
  const at = await marker(closeBins[0]).boundingBox();

  // Pick an unoccupied eligible site directly from the real prepare response.
  const prepared = await page.evaluate(
    async (input) => {
      const r = await fetch("/api/optimize/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!r.ok) throw Error("prepare request returned " + r.status);
      return r.json();
    },
    { ...generated.request().postDataJSON(), operation: "prepare" },
  );
  const dest = await page.evaluate(
    ({ candidates, start }) => {
      const m = window.__citysightMap,
        rect = m.getCanvas().getBoundingClientRect();
      const screens = [...document.querySelectorAll("button.cs-marker")]
        .map((e) => e.getBoundingClientRect())
        .map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }));
      return candidates
        .map((c) => {
          const p = m.project(c.coordinate);
          return { coordinate: c.coordinate, x: p.x + rect.x, y: p.y + rect.y };
        })
        .filter(
          (p) =>
            Math.hypot(p.x - start.x, p.y - start.y) > 45 &&
            p.x > rect.left + 10 &&
            p.x < rect.right - 10 &&
            p.y > rect.top + 10 &&
            p.y < rect.bottom - 10 &&
            document.elementFromPoint(p.x, p.y)?.tagName === "CANVAS" &&
            screens.every(
              (other) => Math.hypot(p.x - other.x, p.y - other.y) > 15,
            ),
        )
        .sort(
          (a, b) =>
            Math.hypot(a.x - start.x, a.y - start.y) -
            Math.hypot(b.x - start.x, b.y - start.y),
        )[0];
    },
    {
      candidates: prepared.candidates,
      start: { x: at.x + at.width / 2, y: at.y + at.height / 2 },
    },
  );
  assert.ok(dest);
  const changed = page.waitForResponse(
    (r) => {
      if (
        new URL(r.url()).pathname !== "/api/optimize/v2" ||
        r.request().method() !== "POST" ||
        !r.ok()
      )
        return false;
      const q = r.request().postDataJSON();
      const all =
        q.operation === "evaluate"
          ? q.layout
          : q.operation === "compare"
            ? q.alternatives[0].layout
            : [];
      return all.some(
        (b) =>
          b.existingBinId === closeBins[0] &&
          Math.hypot(
            b.coordinate[0] - dest.coordinate[0],
            b.coordinate[1] - dest.coordinate[1],
          ) < 1e-6,
      );
    },
    { timeout: 30000 },
  );
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(dest.x, dest.y, { steps: 18 });
  await page.mouse.up();
  const scored = await (await changed).json();
  const evalResult = scored.evaluation ?? scored.alternatives[0].evaluation;
  const bin = evalResult.layout.find((b) => b.existingBinId === closeBins[0]);
  assert.equal(bin.action, "relocate");
  assert.ok(bin.costTHB > 0);
  Object.assign(evidence, {
    manual,
    resized,
    restored,
    refit,
    selectedExisting: closeBins[0],
    relocatedTo: bin.coordinate,
    costTHB: bin.costTHB,
  });
  return evidence;
}
module.exports = { markerFraming };
