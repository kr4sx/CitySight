// Run on an enabled, clean page. Only the model turn decisions and unavailable custom providers are scripted.
// The registry, confirmation UI, offline gazetteer, genuine prepared snapshots and AppState execute normally.
const assert = require("node:assert/strict");
const asok = [100.557, 13.733, 100.565, 13.741];
const custom = [100.5, 13.7, 100.506, 13.706];
async function areaAssistantBrowser(page, origin) {
  const results = [],
    decisions = [];
  let writes = 0;
  let pending;
  const tool = (name, args, requiresConfirmation = false) => ({
    type: "tool",
    name,
    args,
    requiresConfirmation,
    continuation: name,
  });
  const done = (message) => ({ type: "done", message, mode: "model" });
  await page.route("**/api/assistant/turn", async (route) => {
    const q = route.request().postDataJSON();
    let event;
    if (q.message === "Select the prepared Asok area")
      event = tool("area_prepared", {});
    else if (q.message === "Study a 500 metre radius around Siam Paragon")
      event = tool("area_search", { query: "Siam Paragon" });
    else if (q.message === "Acquire my custom rectangle")
      event = tool("area_acquire", { bbox: custom }, true);
    else if (q.message === "Check 100 metres around 100.965 E, 13.49 N")
      event = tool("area_radius", {
        locationId: null,
        coordinate: [100.965, 13.49],
        radiusM: 100,
      });
    else if (q.message === "Open data sources in dark theme")
      event = tool("area_theme", { theme: "dark" });
    else if (q.message === "Inspect the current view")
      event = tool("area_inspect", {});
    else if (q.decision) {
      decisions.push(q.decision);
      event =
        q.decision === "confirm"
          ? tool("area_acquire", { bbox: custom })
          : done("Declined.");
    } else {
      results.push({ name: q.continuation, result: q.result });
      const d = q.result.data;
      if (q.continuation === "area_prepared")
        event = tool("area_select_cached", {
          bbox: d.areas.find((a) => a.name === "Asok").bbox,
        });
      else if (q.continuation === "area_search")
        event = tool("area_radius", {
          locationId: d.matches[0].id,
          coordinate: null,
          radiusM: 500,
        });
      else if (q.continuation === "area_theme")
        event = tool("area_navigate", { page: "sources" });
      else if (q.continuation === "area_radius" && q.result.ok)
        event = tool("area_select_cached", { bbox: d.bbox });
      else event = done("Completed browser test step.");
    }
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify(event) + "\n",
    });
  });
  await page.route("**/api/areas/resolve?**", (route) => {
    if (
      new URL(route.request().url()).searchParams.get("bbox") !==
      custom.join(",")
    )
      return route.continue();
    return route.fulfill({
      status: 404,
      json: {
        error: "No stored snapshot in the controlled custom-area failure case.",
      },
    });
  });
  await page.route("**/api/areas/prepare?**", async (route) => {
    const req = route.request();
    assert.equal(new URL(req.url()).searchParams.get("bbox"), custom.join(","));
    assert.equal(req.method(), "POST");
    assert.equal(req.headers()["x-citysight-complete-sources"], "required");
    writes++;
    await route.fulfill({
      status: 429,
      json: {
        error: "Provider cooldown (controlled test).",
        retryAfterSeconds: 75,
      },
    });
  });
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const ready = page.getByRole("button", {
    name: "Snapshot details",
    exact: true,
  });
  await ready.waitFor();
  await page
    .getByRole("button", { name: "Planning assistant", exact: true })
    .click();
  async function say(message) {
    const field = page.getByRole("textbox", { name: "Planning request" });
    await field.fill(message);
    const finish = page.waitForResponse(
      async (r) => {
        if (!r.url().endsWith("/api/assistant/turn")) return false;
        try {
          return JSON.parse((await r.text()).trim()).type === "done";
        } catch {
          return false;
        }
      },
      { timeout: 30000 },
    );
    await page.getByRole("button", { name: "Send request" }).click();
    return { finish };
  }
  await (
    await say("Select the prepared Asok area")
  ).finish;
  const first = results.at(-1).result;
  assert.equal(first.ok, true);
  assert.deepEqual(first.data.bbox, asok);
  assert.equal(
    await ready.getAttribute("data-snapshot-id"),
    first.data.snapshotId,
  );
  await (
    await say("Study a 500 metre radius around Siam Paragon")
  ).finish;
  const second = results.at(-1).result;
  assert.equal(second.ok, true);
  assert.equal(
    await ready.getAttribute("data-snapshot-id"),
    second.data.snapshotId,
  );
  assert.notEqual(first.data.snapshotId, second.data.snapshotId);
  const geo = results.find((x) => x.name === "area_radius").result.data;
  assert.match(geo.approximation, /corners/i);
  assert.deepEqual(geo.bbox, second.data.bbox);
  pending = await say("Acquire my custom rectangle");
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await pending.finish;
  assert.equal(writes, 0);
  assert.equal(
    await ready.getAttribute("data-snapshot-id"),
    second.data.snapshotId,
  );
  pending = await say("Acquire my custom rectangle");
  const confirm = page.getByRole("button", {
    name: "Confirm action",
    exact: true,
  });
  await confirm.waitFor();
  await confirm.evaluate((button) => button.click());
  assert.equal(await confirm.isVisible(), true);
  assert.deepEqual(decisions, ["cancel"]);
  assert.equal(writes, 0);
  await confirm.click();
  await pending.finish;
  assert.deepEqual(decisions, ["cancel", "confirm"]);
  assert.equal(writes, 1);
  const failed = results.at(-1).result;
  assert.equal(failed.ok, false);
  assert.equal(failed.data.status, "throttled");
  assert.equal(failed.data.retryAfterSeconds, 75);
  assert.equal(
    await ready.getAttribute("data-snapshot-id"),
    second.data.snapshotId,
  );
  await (
    await say("Check 100 metres around 100.965 E, 13.49 N")
  ).finish;
  const invalid = results.at(-1).result;
  assert.equal(invalid.ok, false);
  assert.equal(invalid.data.status, "invalid");
  assert.equal(
    await ready.getAttribute("data-snapshot-id"),
    second.data.snapshotId,
  );
  await (
    await say("Open data sources in dark theme")
  ).finish;
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  assert.equal(new URL(page.url()).pathname, "/data-sources");
  assert.deepEqual(results.at(-1).result.data, {
    status: "selected",
    page: "/data-sources",
  });
  await page.getByRole("button", { name: "Dark theme", exact: true }).click();
  await (
    await say("Inspect the current view")
  ).finish;
  const manual = results.at(-1).result.data;
  assert.equal(manual.theme, "light");
  assert.equal(manual.page, "/data-sources");
  assert.equal(manual.snapshotId, second.data.snapshotId);
  return {
    rejectedRadius: invalid.data,
    manualTheme: manual.theme,
    navigated: manual.page,
    prepared: first.data,
    landmark: results.find((x) => x.name === "area_search").result.data
      .matches[0],
    radius: geo,
    subset: second.data,
    confirmedWrites: writes,
    providerFailure: failed.data,
    unchangedSnapshot: second.data.snapshotId,
  };
}
module.exports = { areaAssistantBrowser };
