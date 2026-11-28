// Launch against a running CitySight build. Replay is optional and restricted to loopback.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright-core");

async function main() {
  const origin = new URL(process.env.BINSIGHT_URL).origin;
  if (process.env.CITY_CHECK_ACCESS) {
    assert.ok(/^https:\/\/citysight-[a-z0-9]+-kris33814-1333\.vercel\.app$/.test(origin), "Preview credential requires the authorised CitySight deployment hostname");
  }
  const out = process.env.CITYSIGHT_SCREENSHOTS || "test-results/frontend/themes";
  await fs.mkdir(out, { recursive: true });
  const replay = process.env.CITYSIGHT_THEME_REPLAY;
  if (replay) assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname));
  const snapshot = replay ? JSON.parse(await fs.readFile(replay, "utf8")) : null;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--use-angle=swiftshader","--enable-unsafe-swiftshader"] });
  const checks = [];
  try {
    for (const width of [1440,390]) {
      const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 940 }, colorScheme: "light" });
      if (snapshot) await ctx.route("**/api/areas/resolve?*", route => route.fulfill({ json: snapshot }));
      if (process.env.CITYSIGHT_BROWSER_PROXY === "1") await ctx.route("https://**/*", async route => {
        const req = route.request();
        const target = new URL(req.url());
        const headers = { ...req.headers() };
        for (const k of ["accept-encoding","host","content-length"]) delete headers[k];
        if (target.origin === origin && process.env.CITY_CHECK_ACCESS) headers["x-vercel-protection-bypass"] = process.env.CITY_CHECK_ACCESS;
        try {
          const response = await fetch(target, { headers, method: req.method(), body: req.postDataBuffer() ?? undefined, redirect: "manual", signal: AbortSignal.timeout(40000) });
          const h = Object.fromEntries(response.headers);
          for (const k of ["content-encoding","content-length","transfer-encoding"]) delete h[k];
          await route.fulfill({ status: response.status, headers: h, body: Buffer.from(await response.arrayBuffer()) });
        } catch { await route.abort().catch(() => {}); }
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(60000);
      page.setDefaultNavigationTimeout(90000);
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.goto(origin + "/", {waitUntil:"domcontentloaded"});
      const toggle = page.getByRole("button",{ name:"Dark theme", exact:true });
      await toggle.click();
      await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
      await page.reload({waitUntil:"domcontentloaded"});
      await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
      for (const route of ["/","/analysis","/optimise","/scenarios","/reports","/data-sources"]) {
        const res = await page.goto(origin + route, {waitUntil:"domcontentloaded"});
        assert.equal(res.status(),200);
        await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
        await page.locator("h1:visible").first().waitFor();
        if (route === "/") await page.getByRole("region",{name:"Pilot indicators"}).waitFor();
        if (route === "/analysis" || route === "/data-sources") await page.getByText("CitySight retrieval",{exact:true}).first().waitFor({state:"attached"});
        if (route === "/optimise") {
          const generate = page.getByRole("button",{name:"Generate recommended layout",exact:true});
          await generate.click();
          await page.locator('button.cs-marker[data-kind="new"]').first().waitFor();
          await page.getByRole("button",{name:"Save scenario",exact:true}).click();
          await page.locator("#scenario-name").fill("Theme acceptance");
          await page.getByRole("button",{name:"Save",exact:true}).click();
        }
        if (route === "/reports") {
          const download = page.waitForEvent("download");
          await page.getByRole("button",{name:"Source metadata CSV"}).click();
          const csv = await fs.readFile(await (await download).path(),"utf8");
          assert.ok(csv.includes("first_complaint_observation_utc") && csv.includes("OpenStreetMap"));
        }
        if (route === "/" || route === "/analysis") {
          await page.waitForFunction(() => !!window.__citysightMap?.getSource("cs-heat") && window.__citysightMap?.queryRenderedFeatures().length > 0);
        }
        const audit = await page.evaluate(() => {
          const rootStyle = getComputedStyle(document.documentElement);
          const css = n => rootStyle.getPropertyValue("--color-" + n).trim();
          function lum(hex) {
            const channels = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255)
              .map(v => v<=0.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));
            return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
          }
          const ratios = [["ink","ivory"],["ink","surface"],["muted","surface"],["warning-ink","warning-soft"],["critical","critical-soft"],["success","success-soft"],["forest","surface"],["primary-ink","forest"]].map(([a,b])=>{
            const A=lum(css(a)), B=lum(css(b));
            return {pair:a+"/"+b,ratio:(Math.max(A,B)+.05)/(Math.min(A,B)+.05)};
          });
          return { theme:rootStyle.colorScheme, width:innerWidth, scroll:document.documentElement.scrollWidth, ratios };
        });
        assert.equal(audit.theme,"dark");
        assert.ok(audit.ratios.every(r => r.ratio >= 4.5),JSON.stringify(audit));
        assert.ok(audit.scroll<=width,`${route} overflow ${audit.scroll}/${width}`);
        await page.screenshot({ path:path.join(out,`dark-${width}-${route.slice(1)||"overview"}.jpg`),type:"jpeg",quality:72 });
        console.log(`Passed dark ${width} ${route}`);
        checks.push({route,width,worstTextContrast:Math.min(...audit.ratios.map(r=>r.ratio))});
      }
      await toggle.click();
      await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
      await page.reload({waitUntil:"domcontentloaded"});
      await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
      assert.deepEqual(errors,[]);
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify(checks));
}
main().catch(e=>{ console.error(e); process.exitCode=1; });
