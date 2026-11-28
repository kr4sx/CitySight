// Against a local production build and its packaged, genuine Bangkok snapshots.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright-core");
const origin = new URL(process.argv[2] || "http://127.0.0.1:3000");
assert(["localhost", "127.0.0.1"].includes(origin.hostname));
const output =
  process.env.CITY_INSTALL_SHOTS || "docs/audits/installation-intelligence";
const ready = (p) =>
  p.waitForFunction(() =>
    [...document.querySelectorAll("button")].some(
      (b) => b.textContent.trim() === "Save scenario" && !b.disabled,
    ),
  );
const btn = (p, name) => p.getByRole("button", { name, exact: true });
const response = (p, op) =>
  p
    .waitForResponse(
      (r) =>
        r.url().endsWith("/api/optimize/v2") &&
        r.request().postDataJSON()?.operation === op &&
        r.ok(),
    )
    .then((r) => r.json());

async function generate(p) {
  const [r] = await Promise.all([
    response(p, "generate"),
    btn(p, "Generate recommended layout").click(),
  ]);
  assert(r.evaluation.feasible);
  await ready(p);
  const steps = r.evaluation.installation.steps;
  assert(steps.length >= 2);
  await p.locator('.cs-marker[data-priority="1"]').waitFor();
  return steps;
}
async function save(p, name) {
  await btn(p, "Save scenario").click();
  await p.locator("#scenario-name").fill(name);
  await btn(p, "Save").click();
  await p.getByRole("dialog").waitFor({ state: "hidden" });
}
// The workspace scrolls inside main. Capture each visible slice at its real size.
async function captureFullWorkspace(page) {
  const main = page.locator("#main");
  const box = await main.boundingBox();
  const { height, viewport } = await main.evaluate((e) => ({
    height: e.scrollHeight,
    viewport: e.clientHeight,
  }));
  const width = Math.floor(box.width);
  const pieces = [];
  for (let offset = 0; offset < height; ) {
    const top = await main.evaluate((e, y) => {
      e.scrollTo({ top: y, behavior: "instant" });
      return e.scrollTop;
    }, offset);
    await main.evaluate(() => new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    ));
    const skip = offset - top;
    const rows = Math.min(viewport - skip, height - offset);
    assert(rows > 0);
    const input = await page.screenshot({
      clip: { x: Math.ceil(box.x), y: Math.ceil(box.y) + skip, width, height: rows },
      animations: "disabled",
    });
    pieces.push({ input, left: 0, top: offset });
    offset += rows;
  }
  await require("sharp")({ create: { width, height, channels: 3, background: "white" } })
    .composite(pieces).jpeg({ quality: 78 }).toFile(path.join(output, "workspace-full.jpg"));
  await main.evaluate((e) => e.scrollTo({ top: 0, behavior: "instant" }));
}
async function main() {
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    colorScheme: "light",
  });
  page.setDefaultTimeout(18000);
  // Chrome on the managed runner lacks the provider proxy trust chain. Relay only
  // published OpenFreeMap assets through Node and preserve the provider's bytes.
  await page.route("https://tiles.openfreemap.org/**", async (route) => {
    try {
      const reply = await fetch(route.request().url(), {
        signal: AbortSignal.timeout(15000),
      });
      await route.fulfill({
        status: reply.status,
        contentType:
          reply.headers.get("content-type") || "application/octet-stream",
        body: Buffer.from(await reply.arrayBuffer()),
      });
    } catch {
      await route.abort().catch(() => {});
    }
  });
  const failures = [],
    fonts = new Set(),
    areas = [];
  const captureReview = async (name) => {
    if (process.env.CITY_INSTALL_SIX_PAGES)
      await page.screenshot({
        path: path.join(process.env.CITY_INSTALL_SIX_PAGES, name + ".jpg"),
        quality: 72,
      });
  };
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("response", (r) => {
    if (r.url().includes(".woff") && r.ok()) fonts.add(new URL(r.url()).origin);
  });
  const shot = async (name) =>
    page.screenshot({
      path: path.join(output, name + ".jpg"),
      quality: 83,
      animations: "disabled",
    });
  try {
    const first = page
      .waitForResponse((r) => r.url().includes("/api/areas/resolve?") && r.ok())
      .then((r) => r.json());
    await page.goto(origin + "/optimise");
    const pilot = await first;
    areas.push(pilot.dataset.areaLabel);
    assert.equal(pilot.dataset.mode, "real");
    await ready(page);
    const steps = await generate(page);
    await page.waitForFunction(
      () => window.__citysightMap?.getSource("openmaptiles"),
      null,
      { timeout: 20000 },
    );
    await page.waitForFunction(
      () => window.__citysightMap?.areTilesLoaded(),
      null,
      { timeout: 30000 },
    );
    await page.locator("h1").scrollIntoViewIfNeeded();
    await shot("workspace");
    await captureFullWorkspace(page);
    const section = page.getByRole("region", {
      name: "Installation Priorities",
    });
    await section.locator("h2").scrollIntoViewIfNeeded();
    await page
      .locator("#installation-priorities")
      .evaluate((e) => e.scrollIntoView({ block: "start" }));
    await shot("priorities");
    await section.getByLabel("Phase through priority").selectOption("2");
    assert.equal(await section.locator('li[data-phase="true"]').count(), 2);
    await section.locator(".cs-priority-pick").first().click();
    assert.equal(
      await page
        .locator(".cs-marker[data-selected=true]")
        .getAttribute("data-bin-id"),
      steps[0].id,
    );
    const chosen = section.locator("li[data-selected=true]");
    assert.match(await chosen.innerText(), /Within 100 m straight-line/);
    await chosen.screenshot({
      path: path.join(output, "site-detail.jpg"),
      quality: 86,
    });
    const primary = page.locator('.cs-marker[data-priority="1"]');
    await primary.press("Escape");
    await primary.click();
    const chooser = page.locator(".cs-bin-picker");
    if (await chooser.isVisible())
      await chooser
        .locator("button")
        .filter({ hasText: "Priority 1 ·" })
        .click();
    assert.equal(await chosen.getAttribute("data-priority"), "1");
    const marker = page.locator('.cs-marker[data-priority="2"]');
    await marker.focus();
    await marker.press("Enter"); // keyboard needs no proximity disambiguation
    assert.equal(await chosen.getAttribute("data-priority"), "2");
    await page.locator(".maplibregl-map").first().scrollIntoViewIfNeeded();
    await shot("selected-marker");
    await save(page, "Installation audit – baseline");
    // Move to another eligible nearby site using the planner's keyboard alternative.
    const current = await page
      .locator(".cs-marker[data-selected=true]")
      .getAttribute("data-bin-id");
    const ll = await page.evaluate(() => {
      const map = window.__citysightMap,
        centre = map.getCenter();
      return [centre.lng + 0.00035, centre.lat + 0.00018];
    });
    await page.evaluate(
      (pos) => window.__citysightMap.jumpTo({ center: pos }),
      ll,
    );
    let release, notify;
    const gate = new Promise((resolve) => {
        release = resolve;
      }),
      waiting = new Promise((resolve) => {
        notify = resolve;
      });
    const holdEdit = async (route) => {
      if (route.request().postDataJSON()?.operation === "compare") {
        notify();
        await gate;
      }
      await route.continue();
    };
    await page.route("**/api/optimize/v2", holdEdit);
    const edit = response(page, "compare");
    await btn(page, "To map centre").click();
    await Promise.race([
      waiting,
      new Promise((_, reject) =>
        AbortSignal.timeout(18000).addEventListener(
          "abort",
          () => reject(Error("Move did not submit an exact comparison")),
          { once: true },
        ),
      ),
    ]);
    try {
      assert.equal(await section.locator(".cs-priority-pick").count(), 0);
      assert.equal(
        await page
          .locator('.cs-marker[data-priority]:not([data-priority=""])')
          .count(),
        0,
      );
    } finally {
      release();
    }
    const changed = await edit;
    await page.unroute("**/api/optimize/v2", holdEdit);
    assert(
      changed.alternatives
        .find((a) => a.id === "current")
        .evaluation.layout.some((b) => b.id === current),
    );
    const exact = changed.alternatives.find(
      (a) => a.id === "current",
    ).evaluation;
    assert(exact.installation);
    await ready(page);
    await btn(page, "Undo").click();
    await ready(page);
    await save(page, "Installation audit – restored");
    await page.reload();
    await ready(page);
    assert.equal(
      await section.locator(".cs-priority-pick").count(),
      steps.length,
    );
    await btn(page, "Dark theme").first().click();
    await page.waitForFunction(
      () => document.documentElement.dataset.theme === "dark",
    );
    await page
      .locator("#installation-priorities")
      .evaluate((e) => e.scrollIntoView({ block: "start" }));
    await shot("dark");
    await btn(page, "Dark theme").first().click();
    await page.goto(origin + "/scenarios");
    await page
      .getByRole("radio", {
        name: "Use Installation audit – baseline as comparison reference",
      })
      .check();
    await btn(page, "Open report for Installation audit – baseline").click();
    await page
      .getByText("Proposed locations", { exact: true })
      .scrollIntoViewIfNeeded();
    await shot("report");
    const download = page.waitForEvent("download");
    await btn(page, "CSV (v2)").click();
    const file = await (await download).path();
    const csv = await fs.readFile(file, "utf8");
    assert(csv.split("\n")[0].includes("indicative_bin_type"));
    assert(csv.includes(steps[0].advice.reason));
    await page.emulateMedia({ media: "print" });
    assert.match(
      await page.locator("article.cs-report").innerText(),
      /marginal/,
    );
    const pdf = await page.pdf({ format: "A4", printBackground: true });
    assert(pdf.length > 10000 && pdf.subarray(0, 4).toString() === "%PDF");
    await page.emulateMedia({ media: "screen" });
    for (const route of [
      "/",
      "/analysis",
      "/optimise",
      "/scenarios",
      "/reports",
      "/data-sources",
    ]) {
      await page.goto(origin + route);
      await page.locator("h1").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      if (route === "/optimise") await ready(page);
      if (["/", "/analysis", "/optimise"].includes(route)) {
        await page.waitForFunction(
          () =>
            window.__citysightMap?.getSource("openmaptiles") &&
            window.__citysightMap.areTilesLoaded() &&
            window.__citysightMap.queryRenderedFeatures().some((f) => f.source === "openmaptiles"),
          null,
          { timeout: 30000 },
        );
      }
      if (route === "/data-sources")
        await page
          .getByRole("heading", { name: "OpenStreetMap", exact: true })
          .waitFor();
      await captureReview(route.slice(1) || "overview");
      const measured = await page.evaluate(() => ({
        heading: getComputedStyle(document.querySelector("h1")).fontFamily,
        body: getComputedStyle(document.body).fontFamily,
        button: getComputedStyle(document.querySelector("button")).fontFamily,
        inter: document.fonts.check('14px "Inter Variable"'),
        playfair: document.fonts.check('24px "Playfair Display"'),
      }));
      assert(
        measured.inter &&
          measured.playfair &&
          measured.heading.includes("Playfair") &&
          measured.body.includes("Inter") &&
          measured.button.includes("Inter"),
        route + JSON.stringify(measured),
      );
    }
    // Reopen the historical report shape at hydration, after the previous document has flushed its drafts.
    await page.addInitScript(() => {
      if (location.pathname !== "/reports") return;
      const key = "citysight.workspace.v2.workspace";
      const workspace = JSON.parse(localStorage.getItem(key));
      if (
        !workspace ||
        workspace.scenarios.some((s) => s.id === "historical-audit")
      )
        return;
      const old = structuredClone(workspace.scenarios[0]);
      old.id = "historical-audit";
      old.name = "Historical audit";
      for (const row of old.report.rows) delete row.installation;
      workspace.scenarios.push(old);
      localStorage.setItem(key, JSON.stringify(workspace));
    });
    await page.goto(origin + "/reports");
    await page
      .locator("#report-select")
      .selectOption({ label: "Historical audit" });
    await page
      .getByText(
        "Installation priorities and bin types were unavailable when this scenario was saved.",
      )
      .waitFor();
    await page.goto(origin + "/optimise");
    await ready(page);
    await btn(page, "Change study area").first().click();
    const dialog = page.getByRole("dialog"),
      bbox = [100.557, 13.733, 100.565, 13.741];
    for (const [i, l] of ["West", "South", "East", "North"].entries())
      await dialog.getByLabel(l, { exact: true }).fill(String(bbox[i]));
    const next = page
      .waitForResponse((r) => r.url().includes("/api/areas/resolve?") && r.ok())
      .then((r) => r.json());
    await btn(dialog, "Use this area").click();
    const asok = await next;
    assert.deepEqual(asok.bbox, bbox);
    areas.push(asok.dataset.areaLabel);
    await ready(page);
    await page
      .getByRole("radio", { name: "Walking network", exact: true })
      .click();
    await ready(page);
    const walking = await generate(page);
    assert(walking[0].advice.counts);
    await page.setViewportSize({ width: 390, height: 844 });
    await section.locator(".cs-priority-pick").first().click();
    await page
      .locator("#installation-priorities")
      .evaluate((e) => e.scrollIntoView({ block: "start" }));
    await shot("mobile");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(failures, []);
    assert.deepEqual([...fonts], [origin.origin]);
    console.log(
      JSON.stringify({
        areas,
        desktopPriorities: steps.length,
        mobileWalkingPriorities: walking.length,
        pagesWithLocalFonts: 6,
        scriptErrors: failures,
      }),
    );
  } catch (e) {
    console.error("Current page:", page.url());
    await page.screenshot({ path: "/tmp/city-int-browser-error.jpg" });
    throw e;
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
