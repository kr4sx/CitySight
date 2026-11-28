// Deterministic model transport. Every planner tool still executes in the mounted
// application against the real optimisation API and the stored Bangkok dataset.
const assert = require("node:assert/strict");
require("tsx/cjs");
const { plannerTools } = require("../../../src/lib/assistant/planner-tools.ts");
const {
  requiresConfirmation,
} = require("../../../src/lib/assistant/permissions.ts");

async function assistantPlannerFlows(page, origin) {
  const tools = new Map(plannerTools.map((t) => [t.name, t]));
  let call;
  const engine = [];
  const route = async (route) => {
    const req = route.request().postDataJSON();
    assert.ok(call, "Unexpected turn during planner acceptance");
    const result = req.result;
    const event = result
      ? { type: "done", mode: "model", message: "Verified dashboard action." }
      : {
          type: "tool",
          name: call.name,
          args: call.args,
          requiresConfirmation:
            !req.decision && requiresConfirmation(call.name, call.args),
          continuation: "test-plan",
        };
    if (req.decision) assert.equal(req.decision, "confirm");
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify(event) + "\n",
    });
    if (result) call.done(result);
  };
  await page.route("**/api/assistant/turn", route);
  page.on("response", async (resp) => {
    const request = resp.request();
    if (
      new URL(request.url()).pathname === "/api/optimize/v2" &&
      request.method() === "POST" &&
      resp.ok()
    ) {
      const data = await resp.json().catch(() => null);
      if (data?.evaluation)
        engine.push({
          operation: data.operation,
          coverage: data.evaluation.metrics.coveragePct,
          cost: data.evaluation.costs.totalTHB,
        });
    }
  });
  async function ask(
    name,
    settings = {},
    message = name,
    expectSuccess = true,
  ) {
    const args = Object.assign(
      Object.fromEntries(
        Object.keys(tools.get(name).parameters.properties).map((k) => [
          k,
          null,
        ]),
      ),
      settings,
    );
    const result = new Promise((resolve) => {
      call = { name, args, done: resolve };
    });
    const box = page.getByRole("textbox", { name: "Planning request" });
    await box.fill(message);
    await box.press("Enter");
    if (requiresConfirmation(name, args))
      await page.getByRole("button", { name: "Confirm action" }).click();
    const value = await Promise.race([
      result,
      new Promise((_, reject) => {
        const t = setTimeout(
          () => reject(Error(name + " did not complete")),
          60000,
        );
        t.unref();
      }),
    ]);
    await page.getByRole("button", { name: "Send request" }).waitFor();
    assert.equal(value.ok, expectSuccess, name + " " + (value.error ?? ""));
    return value.ok ? value.data : value.error;
  }
  await page.goto(origin + "/optimise");
  await page.waitForFunction(
    () =>
      document.querySelector("[data-assistant-revision]") &&
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent.trim() === "Save scenario" && !b.disabled,
      ),
  );
  await page
    .getByRole("button", { name: "Planning assistant", exact: true })
    .click();
  const initial = await ask(
    "planner_inspect",
    {},
    "Describe the study area and its current assumptions.",
  );
  assert.equal(initial.datasetMode, "real");
  assert.ok(initial.observedCount > 0);
  assert.ok(initial.walkingAvailable);
  const display = await ask(
    "planner_display",
    {
      basemap: "focus",
      demandView: "observed",
      opacity: 0.45,
      showCandidates: true,
      showHeat: true,
      showCoverage: false,
      showExisting: false,
      showProposed: true,
      showAdjustments: false,
      rescaleHeat: true,
    },
    "Show observed demand against the focus basemap, leaving candidates visible.",
  );
  assert.equal(
    display.editSeq,
    initial.editSeq,
    "Map display must not invalidate the engine result",
  );
  assert.equal(display.display.demandView, "observed");
  assert.equal(display.display.opacity, 0.45);
  assert.equal(display.display.basemap, "focus");
  assert.equal(display.display.showCoverage, false);
  await page.getByRole("button", { name: "Map display options" }).click();
  assert.equal(
    Number(
      await page.getByRole("slider", { name: "Surface opacity" }).inputValue(),
    ),
    0.45,
  );
  assert.equal(
    await page.getByLabel("Existing bins", { exact: true }).isChecked(),
    false,
  );
  await page.getByLabel("Existing bins", { exact: true }).check();
  const fromDashboard = await ask(
    "planner_display",
    {},
    "Read my latest map preferences.",
  );
  assert.equal(fromDashboard.display.showExisting, true);
  await ask(
    "planner_display",
    {
      basemap: "theme",
      demandView: "scenario",
      opacity: 0.85,
      showCoverage: true,
      showExisting: true,
      showAdjustments: true,
    },
    "Restore the adjusted demand surface.",
  );
  const setup = await ask(
    "planner_settings",
    {
      objective: "budget",
      budgetTHB: 22500,
      maxNewBins: 3,
      minSeparationM: 30,
    },
    "Use a 22,500 baht budget and at least 30 m between bins.",
  );
  assert.equal(setup.settings.minSeparationM, 30);
  assert.equal(
    await page.getByLabel("Budget", { exact: true }).inputValue(),
    "22500",
  );
  const prepared = await ask(
    "planner_prepare",
    { limit: 1 },
    "Show me one screened candidate.",
  );
  assert.ok(prepared.candidateCount > 3);
  const [lon, lat] = prepared.candidates[0].coordinate;
  const gen = await ask("planner_generate", {}, "Generate the budget plan.");
  const ev = await ask(
    "planner_evaluate",
    {},
    "Exactly evaluate those placements.",
  );
  assert.equal(gen.operation, "generate");
  assert.equal(ev.operation, "evaluate");
  assert.equal(gen.costs.totalTHB, 22500);
  assert.equal(gen.counts.install, 3);
  assert.deepEqual(gen.metrics, ev.metrics);
  assert.equal(gen.costs.totalTHB, ev.costs.totalTHB);
  for (const [res, op] of [
    [gen, "generate"],
    [ev, "evaluate"],
  ])
    assert.ok(
      engine.some(
        (e) =>
          e.operation === op &&
          e.coverage === res.metrics.coveragePct &&
          e.cost === res.costs.totalTHB,
      ),
    );
  const displayed = await page.locator('[data-stat="Coverage"]').textContent();
  assert.ok(Math.abs(parseFloat(displayed) - ev.metrics.coveragePct) < 0.051);
  const priorities = await ask(
    "planner_priorities",
    { throughRank: 2, limit: 2 },
    "Show costs and coverage after two installations.",
  );
  assert.equal(priorities.totalActions, 3);
  assert.equal(priorities.phase.spentTHB, 15000);
  assert.equal(priorities.phase.coveragePct, priorities.steps[1].cumulativePct);
  const site = await ask(
    "planner_select",
    { rank: 1 },
    "Highlight the first priority and explain its bin type.",
  );
  assert.equal(site.selected.id, priorities.steps[0].id);
  assert.ok(site.priority.advice.type);
  assert.equal(
    await page
      .locator('[data-priority="1"] button')
      .getAttribute("aria-pressed"),
    "true",
  );
  const gaps = await ask(
    "planner_diagnostics",
    { limit: 1 },
    "Inspect uncovered demand and its upper bound.",
  );
  assert.ok(gaps.diagnostics.upperBoundPct >= ev.metrics.coveragePct);
  assert.ok(gaps.uncoveredCells > 0);
  const selectedGap = await ask(
    "planner_diagnostics",
    { cellId: gaps.cells[0].id, limit: 1 },
    "Inspect the first uncovered cell on the map.",
  );
  assert.equal(selectedGap.selected.id, gaps.cells[0].id);
  await page.getByRole("region", { name: "Selected demand cell" }).waitFor();
  await ask(
    "planner_demand",
    { action: "configure", preset: "commercial", bandwidthM: 100 },
    "Use commercial demand with a 100 m bandwidth.",
  );
  const surface = await ask(
    "planner_demand",
    { action: "hotspots", limit: 1 },
    "Where is the highest demand?",
  );
  assert.ok(surface.cells[0].observed > 0);
  const brush = await ask(
    "planner_brush",
    {
      action: "dab",
      tool: "add",
      lon,
      lat,
      radiusM: 75,
      amount: 0.2,
      intensity: 0.5,
    },
    "Add one hypothetical demand adjustment on that verified site.",
  );
  assert.equal(brush.adjustmentCount, 1);
  assert.equal(brush.applied.delta, 0.1);
  await ask("planner_layout", { action: "undo" }, "Undo that change.");
  assert.equal((await ask("planner_brush", { action: "list" })).count, 0);
  await ask("planner_layout", { action: "redo" }, "Restore my brush change.");
  assert.equal((await ask("planner_brush", { action: "list" })).count, 1);
  const b = await ask(
    "planner_layout",
    { action: "add", lon, lat },
    "Add a manual bin at that candidate.",
  );
  assert.ok(b.selected.manual);
  await ask(
    "planner_layout",
    { action: "remove", id: b.selected.id },
    "Remove that manual bin.",
  );
  await ask(
    "planner_settings",
    {
      mode: "relocation",
      objective: "target",
      targetCoveragePct: 80,
      distanceMode: "network",
      maxNewBins: 3,
      minSeparationM: 20,
    },
    "Let mapped baskets move and seek 80% walking coverage.",
  );
  const target = await ask(
    "planner_generate",
    {},
    "Generate a target-based walking recommendation.",
  );
  assert.equal(target.network.status, "node_topology");
  assert.equal(target.plan.target.requestedPct, 80);
  assert.equal(target.metrics.coveragePct, target.plan.target.achievedPct);
  const cost = target.costs.totalTHB;
  assert.equal(cost, target.plan.target.totalTHB);
  const err = await ask(
    "planner_brush",
    { action: "dab", tool: "reduce", lon: 105, lat: 15 },
    "Try an out-of-area point.",
    false,
  );
  assert.match(err, /inside the selected study rectangle/);
  await page.unroute("**/api/assistant/turn", route);
  return {
    area: initial.areaLabel,
    screenedSites: prepared.candidateCount,
    budget: { coverage: gen.metrics.coveragePct, cost: gen.costs.totalTHB },
    phaseCoverage: priorities.phase.coveragePct,
    target: {
      coverage: target.metrics.coveragePct,
      status: target.plan.target.status,
      cost,
    },
    upperBound: gaps.diagnostics.upperBoundPct,
  };
}
module.exports = { assistantPlannerFlows };

if (require.main === module) {
  (async () => {
    const { chromium } = require("playwright-core");
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 940 },
      });
      page.setDefaultTimeout(45000);
      console.log(
        JSON.stringify(
          await assistantPlannerFlows(
            page,
            process.env.BINSIGHT_URL || "http://localhost:3000",
          ),
        ),
      );
    } finally {
      await browser.close();
    }
  })().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
