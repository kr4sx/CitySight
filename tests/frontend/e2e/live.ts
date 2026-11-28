/**
 * Live smoke suite against an authorised deployment. NO interception or stubbing: every request
 * reaches the deployed data and engine routes.
 *   BINSIGHT_URL="https://<authorised-preview>" npx tsx tests/frontend/e2e/live.ts
 * Optional BINSIGHT_SHARE: a private preview share link opened first (never logged).
 */
import type { Page } from "playwright";
import { assert, attributionClear, playwright, run, shot } from "./harness";

const base = (process.env.BINSIGHT_URL ?? "").replace(/\/+$/, "");
if (!base) {
  console.error("Set BINSIGHT_URL to an authorised deployment origin.");
  process.exit(2);
}
(async () => {
  const browser = await playwright.chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  if (process.env.BINSIGHT_SHARE) await (await context.newPage()).goto(process.env.BINSIGHT_SHARE).catch(() => {});
  const errors: string[] = [];
  const page: Page = await context.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  const fixtureHeaders: string[] = [];
  page.on("response", (r) => r.headers()["x-fixture"] && fixtureHeaders.push(r.url()));
  const ok = await run("live", [
    ["real dataset loads without fixture or demo labels", async () => {
      await page.goto(base + "/", { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => /COVERAGE TODAY|could not be loaded/i.test(document.body.innerText), undefined, { timeout: 60000 });
      const body = await page.locator("body").innerText();
      assert(!/could not be loaded/.test(body), "real dataset unavailable: " + body.slice(0, 300));
      assert(!/LOCAL FIXTURE API|DEMO MODE/.test(body), "fixture or demo shown on a deployment");
      await shot(page, "live-overview");
    }],
    ["all six pages render", async () => {
      for (const p of ["/analysis", "/optimise", "/scenarios", "/reports", "/data-sources"]) {
        await page.goto(base + p, { waitUntil: "domcontentloaded" });
        await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 60000 });
      }
    }],
    ["planner evaluates the real network and generates a layout", async () => {
      await page.goto(base + "/optimise", { waitUntil: "domcontentloaded" });
      await page.locator(".maplibregl-marker.cs-marker").first().waitFor({ timeout: 90000 }).catch(() => {});
      const gen = page.getByRole("button", { name: /Generate recommended layout/ });
      await gen.waitFor({ timeout: 60000 });
      if (await gen.isDisabled()) return console.log("  (generation held by release gate on this deployment)");
      await gen.click();
      await page.locator('.maplibregl-marker.cs-marker[data-kind="new"]').first().waitFor({ timeout: 90000 });
      await shot(page, "live-planner");
      const att = await attributionClear(page);
      assert(att.every((a) => a.visible && !a.covered.length), "attribution " + JSON.stringify(att));
    }],
    ["walking network option", async () => {
      const walk = page.getByRole("radio", { name: "Walking network" });
      if (await walk.isDisabled()) return console.log("  (walking unavailable: " + ((await walk.getAttribute("title")) ?? "no reason") + ")");
      await walk.click();
      await page.waitForFunction(() => /reachable/i.test(document.body.innerText), undefined, { timeout: 90000 });
      await shot(page, "live-walking");
    }],
    ["no fixture responses and no page errors", async () => {
      assert(fixtureHeaders.length === 0, "fixture responses: " + fixtureHeaders.slice(0, 3).join(", "));
      assert(errors.length === 0, errors.join(" | "));
    }],
  ]);
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
