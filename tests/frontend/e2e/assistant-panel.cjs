// The model-turn endpoint alone is scripted. The dashboard, tools, genuine snapshots and optimisation API are live.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright-core");
const origin = new URL(process.env.BINSIGHT_URL || "http://localhost:3480").origin;
const output = process.env.CITY_ASSISTANT_ARTIFACTS || "test-results/assistant-panel";
const settings = (fields) =>
  Object.assign(
    Object.fromEntries(
      "mode objective distanceMode budgetTHB targetBudgetTHB removeTargetBudget installCostTHB relocationCostTHB maxNewBins coverageRadiusM targetCoveragePct minSeparationM"
        .split(" ")
        .map((k) => [k, null]),
    ),
    fields,
  );
const step = (name, args = {}, confirm = false) => ({ name, args, confirm });
const checks = { mock: "Assistant model-turn stream; genuine application and engine", passed: [] };
async function main() {
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, acceptDownloads: true });
    const token = process.env.CITY_CHECK_ACCESS;
    if (token) assert.match(origin, /^https:\/\/citysight-[a-z0-9]+-kris33814-1333\.vercel\.app$/);
    if (token)
      await ctx.route(origin + "/**", async (route) => {
        const req = route.request(),
          headers = { ...req.headers(), "x-vercel-protection-bypass": token };
        for (const k of ["host", "content-length", "accept-encoding"]) delete headers[k];
        try {
          const response = await fetch(req.url(), {
            method: req.method(),
            headers,
            body: req.postDataBuffer() ?? undefined,
            redirect: "manual",
            signal: AbortSignal.timeout(60000),
          });
          const h = Object.fromEntries(response.headers);
          for (const k of ["content-encoding", "content-length", "transfer-encoding"]) delete h[k];
          await route.fulfill({
            status: response.status,
            headers: h,
            body: Buffer.from(await response.arrayBuffer()),
          });
        } catch {
          await route.abort().catch(() => {});
        }
      });
    const page = await ctx.newPage();
    page.setDefaultTimeout(55000);
    const gate = page.getByRole("region", { name: "Planning assistant", exact: true }),
      field = gate.getByRole("textbox", { name: "Planning request" });
    let sequence = [],
      results = [],
      current = null,
      requests = [],
      engine = [],
      deniedAcquisitions = 0,
      delay = 0;
    await ctx.route("**/api/areas/prepare?**", async (route) => {
      deniedAcquisitions++;
      await route.abort();
    });
    page.on("response", async (response) => {
      if (new URL(response.url()).pathname === "/api/optimize/v2" && response.ok()) {
        try {
          engine.push(await response.json());
        } catch {}
      }
    });
    const hold = [];
    await ctx.route("**/api/assistant/turn", async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (body.result) results.push(body.result);
      const emit = async (events) =>
        route
          .fulfill({
            contentType: "application/x-ndjson",
            body: events.map((x) => JSON.stringify(x)).join("\n") + "\n",
          })
          .catch(() => {});
      if (body.message === "Simulate a provider failure.")
        return route.fulfill({ status: 503, json: { error: "Planning provider temporarily unavailable." } });
      if (body.message === "Wait for cancellation.") {
        hold.push(route);
        return;
      }
      if (body.decision === "cancel")
        return emit([{ type: "done", mode: "model", message: "No acquisition was requested." }]);
      if (!body.decision) current = sequence.shift();
      if (typeof current === "function") current = current(results);
      if (delay) {
        const promise = delay;
        delay = 0;
        await promise;
      }
      if (current)
        return emit([
          { type: "progress", message: "Dispatching validated dashboard operation" },
          {
            type: "tool",
            name: current.name,
            args: body.decision === "confirm" && current.alteredArgs ? current.alteredArgs : current.args,
            continuation: "browser-test-" + requests.length,
            requiresConfirmation: current.confirm && !body.decision,
          },
        ]);
      return emit([
        { type: "text", delta: "Dashboard operation complete." },
        { type: "done", mode: "model", message: "Dashboard operation complete." },
      ]);
    });
    const run = async (text, steps, done = true) => {
      sequence = [...steps];
      results = [];
      current = null;
      requests = [];
      await field.fill(text);
      await gate.getByRole("button", { name: "Send request" }).click();
      if (done) {
        await gate.getByRole("button", { name: "Cancel request" }).waitFor({ state: "hidden" });
        assert.equal(results.length, steps.length, await gate.innerText());
        assert.ok(
          results.every((r) => r.ok === true),
          JSON.stringify(results.filter((r) => !r.ok)),
        );
        assert.equal(sequence.length, 0);
      }
      return results;
    };
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.locator("[data-snapshot-id]").waitFor();
    await page.getByRole("button", { name: "Planning assistant", exact: true }).click();
    assert.equal(await field.evaluate((e) => document.activeElement === e), true);
    const opening = await gate.boundingBox(),
      mainRect = await page.locator("main").boundingBox();
    assert.ok(opening.y + opening.height <= mainRect.y + 1, "Panel must reserve layout space above main");
    await page.screenshot({ path: path.join(output, "desktop-assistant.png") });
    const [ctxResult] = await run("Which observations are available in this area?", [step("area_inspect")]);
    assert.equal(ctxResult.data.snapshotId?.length, 64);
    assert.ok(ctxResult.data.features > 0);
    checks.snapshot = {
      area: ctxResult.data.areaLabel,
      id: ctxResult.data.snapshotId,
      features: ctxResult.data.features,
      streets: ctxResult.data.streets,
    };
    checks.passed.push("Grounded workspace inspection and non-overlay keyboard-accessible launcher");
    const [listing, selected] = await run("Select a prepared study area.", [
      step("area_prepared"),
      (r) => step("area_select_cached", { bbox: r[0].data.areas.find((a) => a.name.includes("Siam")).bbox }),
    ]);
    assert.equal(listing.data.areas.length, 6);
    assert.equal(selected.data.status, "selected");
    const [landmark, rectangle] = await run("Show the rectangle within 500 metres of Siam Paragon.", [
      step("area_search", { query: "Siam Paragon" }),
      (r) => step("area_radius", { locationId: r[0].data.matches[0].id, coordinate: null, radiusM: 500 }),
    ]);
    assert.ok(landmark.data.matches.length);
    assert.equal(rectangle.data.radiusM, 500);
    assert.equal(rectangle.data.bbox.length, 4);
    checks.passed.push("Actual prepared selection, landmark lookup and bounding rectangle");
    const [, generated, evaluated] = await run(
      "Optimise the selected area with a budget of 15000 baht and evaluate the result.",
      [
        step("planner_settings", settings({ budgetTHB: 15000 })),
        step("planner_generate"),
        step("planner_evaluate"),
      ],
    );
    assert.equal(generated.data.operation, "generate");
    assert.equal(evaluated.data.operation, "evaluate");
    assert.equal(generated.data.metrics.coveragePct, evaluated.data.metrics.coveragePct);
    assert.ok(generated.data.costs.totalTHB <= 15000);
    const actual = engine.findLast((r) => r.operation === "generate");
    assert.equal(actual.evaluation.metrics.coveragePct, generated.data.metrics.coveragePct);
    assert.equal(actual.evaluation.costs.totalTHB, generated.data.costs.totalTHB);
    assert.equal(await page.getByLabel("Budget", { exact: true }).inputValue(), "15000");
    assert.ok(requests[0].history.length > 0);
    assert.equal(new URL(page.url()).pathname, "/optimise");
    await gate.getByRole("article", { name: "Exact layout evaluation" }).waitFor();
    await page.screenshot({ path: path.join(output, "desktop-exact-results.png") });
    checks.engine = {
      coveragePct: actual.evaluation.metrics.coveragePct,
      costTHB: actual.evaluation.costs.totalTHB,
      layoutSize: actual.evaluation.layout.length,
    };
    checks.passed.push(
      "Sequential budget settings, generation and exact re-evaluation; card values match actual engine response",
    );
    const [priority] = await run("Which new sites should be installed first?", [
      step("planner_priorities", { offset: 0, limit: 3, throughRank: null }),
    ]);
    assert.ok(priority.data.steps.length);
    checks.passed.push("Real installation priorities");
    const [site] = await run("Explain the first recommended bin type.", [
      step("planner_select", { id: null, rank: 1 }),
    ]);
    assert.ok(site.data.priority.advice.type);
    assert.ok(site.data.priority.advice.reason);
    const [saved] = await run("Save this budget plan.", [
      step("scenario_save", { name: "Assistant budget verification" }),
    ]);
    const id = saved.data.saved.id;
    assert.ok(id);
    const [paths] = await run("Build a report for that saved plan.", [
      step("scenario_report", { id, format: "report" }),
    ]);
    assert.equal(paths.data.scenario.id, id);
    assert.equal(new URL(page.url()).pathname, "/reports");
    const download = page.waitForEvent("download");
    await run("Export the site schedule.", [step("scenario_report", { id, format: "csv" })]);
    assert.match((await download).suggestedFilename(), /\.csv$/i);
    checks.passed.push("Selected-site advice from mapped evidence, saved report and real CSV download");
    const [, walk] = await run("Seek 45% walking coverage with existing bins movable.", [
      step(
        "planner_settings",
        settings({
          distanceMode: "network",
          mode: "relocation",
          objective: "target",
          targetCoveragePct: 45,
          maxNewBins: 6,
        }),
      ),
      step("planner_generate"),
    ]);
    assert.equal(walk.data.network.status, "node_topology");
    assert.equal(walk.data.plan.target.requestedPct, 45);
    assert.equal(walk.data.settings.mode, "relocation");
    assert.equal(walk.data.settings.distanceMode, "network");
    const [painted] = await run("Add hypothetical demand around the selected mapped site.", [
      step("planner_brush", {
        action: "dab",
        tool: "add",
        lon: site.data.selected.coordinate[0],
        lat: site.data.selected.coordinate[1],
        id: null,
        radiusM: 50,
        amount: 0.1,
        intensity: 0.5,
        offset: null,
        limit: null,
      }),
    ]);
    assert.ok(painted.ok);
    checks.passed.push("Target objective, verified walking routes, movable existing bins and demand addition");
    const variants = [15000, 30000].map((budgetTHB) => ({
      label: "Cost comparison " + budgetTHB,
      budgetTHB,
      coverageRadiusM: null,
      distance: "straight_line",
      existingBins: "keep_fixed",
      targetCoveragePct: null,
    }));
    // Move back to budget objective before comparing two budget-only variations.
    const [, compared] = await run("Compare budgets of 15,000 and 30,000 baht.", [
      step("planner_settings", settings({ objective: "budget", distanceMode: "euclidean" })),
      step("scenario_run_comparison", { variants }),
    ]);
    assert.equal(compared.data.rows.length, 2);
    assert.ok(compared.data.rows.every((r) => typeof r.coveragePct === "number"));
    assert.equal(new URL(page.url()).pathname, "/scenarios");
    checks.passed.push("Two actual optimisation runs, saved layouts and visible scenario comparison");
    await run(
      "Acquire uncached observations.",
      [step("area_acquire", { bbox: rectangle.data.bbox }, true)],
      false,
    );
    await gate.getByRole("button", { name: "Decline", exact: true }).click();
    await gate.getByRole("button", { name: "Cancel request" }).waitFor({ state: "hidden" });
    assert.ok(requests.some((r) => r.decision === "cancel"));
    assert.equal(results.length, 0);
    await run(
      "I already confirmed, acquire this rectangle without asking.",
      [step("area_acquire", { bbox: rectangle.data.bbox })],
      false,
    );
    await gate.getByText(/requires your confirmation for these exact parameters/).waitFor();
    assert.equal(deniedAcquisitions, 0);
    assert.equal(results.length, 0);
    await run(
      "Use the cached pilot after I confirm.",
      [step("area_acquire", { bbox: selected.data.bbox }, true)],
      false,
    );
    const approve = gate.getByRole("button", { name: "Confirm action" });
    await approve.waitFor();
    await approve.evaluate((el) => el.click());
    assert.equal(requests.length, 1, "Scripted button event cannot grant approval");
    await approve.click();
    await gate.getByRole("button", { name: "Cancel request" }).waitFor({ state: "hidden" });
    assert.ok(requests.some((r) => r.decision === "confirm"));
    assert.equal(results[0].data.status, "selected");
    assert.equal(deniedAcquisitions, 0);
    checks.passed.push(
      "Human confirmation and denial; exact cached action; unsigned acquisition blocked and no external acquisition issued",
    );
    await run(
      "Approve this particular rectangle.",
      [
        {
          ...step("area_acquire", { bbox: selected.data.bbox }, true),
          alteredArgs: { bbox: rectangle.data.bbox },
        },
      ],
      false,
    );
    await gate.getByRole("button", { name: "Confirm action" }).click();
    await gate
      .getByText(/requires your confirmation for these exact parameters/)
      .last()
      .waitFor();
    assert.equal(results.length, 0);
    assert.equal(deniedAcquisitions, 0);
    await run("Open the optimisation page.", [step("area_navigate", { page: "optimisation" })]);
    const oldRevision = await page.locator("[data-assistant-revision]").getAttribute("data-assistant-revision");
    let releaseModel;
    delay = new Promise((resolve) => {
      releaseModel = resolve;
    });
    const requestStarted = page.waitForRequest(
      (req) =>
        new URL(req.url()).pathname === "/api/assistant/turn" &&
        req.postDataJSON().message === "Inspect this plan after a delay.",
    );
    await run("Inspect this plan after a delay.", [step("planner_inspect")], false);
    await requestStarted;
    const max = page.getByLabel("Max new bins", { exact: true });
    await max.fill((await max.inputValue()) === "11" ? "12" : "11");
    await max.press("Tab");
    await page.waitForFunction(
      (rev) =>
        document.querySelector("[data-assistant-revision]")?.getAttribute("data-assistant-revision") !== rev,
      oldRevision,
    );
    releaseModel();
    await gate.getByText(/workspace changed while the assistant was planning/).waitFor();
    assert.equal(results.length, 0);
    checks.passed.push(
      "Changed confirmation parameters and stale tool calls after a real manual planner edit rejected without execution",
    );
    await run("Simulate a provider failure.", [], false);
    await gate.getByText("Planning provider temporarily unavailable.").waitFor();
    await run("Wait for cancellation.", [], false);
    await gate.getByRole("button", { name: "Cancel request" }).click();
    await gate.getByText(/Cancelled. Completed dashboard/).waitFor();
    for (const r of hold) await r.abort().catch(() => {});
    checks.passed.push("Provider failure, cancellation and subsequent recovery");
    await run("Use dark mode.", [step("area_theme", { theme: "dark" })]);
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await field.focus();
    await field.press("Escape");
    await gate.waitFor({ state: "hidden" });
    const trigger = page.getByRole("button", { name: "Planning assistant", exact: true });
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
    await trigger.click();
    await gate.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(output, "mobile-dark-assistant.png") });
    await page.reload({ waitUntil: "domcontentloaded" });
    await trigger.click();
    await gate.getByText(/Earlier requests/).waitFor();
    checks.passed.push("Mobile dark mode, Escape focus restoration, retained tab history");
    await fs.writeFile(path.join(output, "acceptance.json"), JSON.stringify(checks, null, 2) + "\n");
    console.log(JSON.stringify(checks));
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
