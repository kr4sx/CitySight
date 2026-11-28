/**
 * Browser test harness. Builds (optionally) and starts a FRESH production Next server on a free
 * port, verifies the served build ID matches .next/BUILD_ID (guards against orphaned servers with
 * stale chunks, risk F31) and cleans up only the process it started.
 * Playwright/Chromium are not project dependencies; they are resolved from the environment.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import type { Page, Route } from "playwright";
import { fixtureCompactNetwork, fixtureDataset, fixtureDemo } from "../fixture/dataset";

const require = createRequire(__filename);
export const playwright = require("playwright") as typeof import("playwright");
export function launchChromium() {
  return playwright.chromium.launch(process.env.CHROMIUM_PATH ? {
    executablePath: process.env.CHROMIUM_PATH,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  } : {});
}
export const ROOT = path.resolve(__dirname, "../../..");
export const OUT = path.join(ROOT, "test-results", "frontend");
mkdirSync(OUT, { recursive: true });

export function build(env: Record<string, string>) {
  const r = spawnSync("npx", ["next", "build", "--webpack"], { cwd: ROOT, env: { ...process.env, ...env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "inherit" });
  if (r.status !== 0) throw new Error("next build failed");
  writeFileSync(path.join(ROOT, ".next", "BUILD_ENV.json"), JSON.stringify(env));
}
export function builtEnv(): Record<string, string> | null {
  const f = path.join(ROOT, ".next", "BUILD_ENV.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
}
async function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => res(p));
    });
    s.on("error", rej);
  });
}
async function responds(url: string) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}
export async function startServer(): Promise<{ base: string; stop: () => void; child: ChildProcess }> {
  const port = Number(process.env.E2E_PORT) || (await freePort());
  const base = `http://127.0.0.1:${port}`;
  if (await responds(base)) throw new Error(`Port ${port} already responds — refusing to test an unknown server.`);
  const buildId = readFileSync(path.join(ROOT, ".next", "BUILD_ID"), "utf8").trim();
  const child = spawn("npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], { cwd: ROOT, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = "";
  child.stdout?.on("data", (d) => (log += d));
  child.stderr?.on("data", (d) => (log += d));
  const stop = () => {
    try {
      if (child.pid) process.kill(-child.pid, "SIGTERM");
    } catch {
      /* already exited */
    }
  };
  process.on("exit", stop);
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error("next start exited:\n" + log);
    const r = await fetch(`${base}/_next/static/${buildId}/_buildManifest.js`).catch(() => null);
    if (r?.ok) return { base, stop, child };
    if (r && r.status === 404 && (await fetch(base).catch(() => null))?.ok) throw new Error("Server is up but does not serve build " + buildId + " (stale server?)");
    await new Promise((s) => setTimeout(s, 500));
  }
  stop();
  throw new Error("Server did not become ready:\n" + log);
}

/* ----------------------------------------------------------- fixture interception */
export interface DataControl {
  data: "ok" | "503";
  delayMs: number;
  /** Strip placement evidence so placement-held paths can be exercised separately. */
  evidence: boolean;
  traffy: "ok" | "unavailable";
}
export async function routeData(page: Page, ctl: DataControl) {
  await page.route(url => ["/api/data", "/api/areas/resolve"].includes(url.pathname), async (route: Route) => {
    const url = new URL(route.request().url());
    if (ctl.delayMs) await new Promise((r) => setTimeout(r, ctl.delayMs));
    if (url.searchParams.get("mode") === "demo") return route.fulfill({ json: fixtureDemo() });
    if (ctl.data === "503") return route.fulfill({ status: 503, json: { error: "Persistent data store unavailable. Check server bindings and migrations." } });
    const { dataset } = fixtureDataset();
    if (!ctl.evidence) dataset.ways = dataset.ways.map(({ binPlacement: _b, excludedPlacementNodes: _e, ...w }) => w);
    if (ctl.traffy === "unavailable") {
      dataset.features = dataset.features.filter((f) => f.source !== "traffy");
      dataset.sources = dataset.sources.map((s) => (s.id === "traffy" ? { ...s, status: "unavailable" as const, fetchedAt: null, recordCount: 0 } : s));
    }
    if (url.pathname === "/api/areas/resolve") {
      if (url.searchParams.get("bbox") !== dataset.bbox.join(",")) {
        return route.fulfill({status:404,json:{error:"No matching test study area."}});
      }
      const network = fixtureCompactNetwork();
      if (!ctl.evidence) network.ways = network.ways.map(({binPlacement: _b, excludedPlacementNodes: _n, ...way}) => way);
      return route.fulfill({json:{schemaVersion:"1", snapshotId:`fixture-${ctl.evidence}-${ctl.traffy}`, bbox:dataset.bbox, dataset, network},headers:{"X-Fixture":"synthetic"}});
    }
    return route.fulfill({ json: dataset, headers: { "X-Fixture": "synthetic" } });
  });
  await page.route("**/api/data/pedestrian-network/v2/planning", async (route: Route) => {
    const n = fixtureCompactNetwork();
    if (!ctl.evidence) n.ways = n.ways.map(({ binPlacement: _b, excludedPlacementNodes: _e, ...w }) => w);
    return route.fulfill({ json: n });
  });
}

/* ------------------------------------------------------------------ test runner */
export interface Result {
  name: string;
  ok: boolean;
  ms: number;
  error?: string;
}
export async function run(suite: string, tests: [string, () => Promise<void>][]) {
  const results: Result[] = [];
  for (const [name, fn] of tests) {
    const t = Date.now();
    try {
      await fn();
      results.push({ name, ok: true, ms: Date.now() - t });
      console.log(`ok   ${name} (${Date.now() - t} ms)`);
    } catch (e) {
      results.push({ name, ok: false, ms: Date.now() - t, error: e instanceof Error ? e.message.split("\n").slice(0, 4).join(" ") : String(e) });
      console.log(`FAIL ${name}: ${results.at(-1)!.error}`);
    }
  }
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${suite}: ${passed}/${results.length} passed`);
  writeFileSync(path.join(OUT, `${suite}.json`), JSON.stringify({ suite, at: new Date().toISOString(), passed, total: results.length, results }, null, 2));
  return passed === results.length;
}
export function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
export const shot = (page: Page, name: string, full = false) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });

/** No map control or panel may cover the attribution text. */
export async function attributionClear(page: Page) {
  return page.evaluate(() => {
    const out: { visible: boolean; covered: string[] }[] = [];
    for (const a of Array.from(document.querySelectorAll<HTMLElement>(".maplibregl-ctrl-attrib-inner"))) {
      const r = a.getBoundingClientRect();
      const visible = r.width > 0 && r.height > 0 && r.bottom <= window.innerHeight + 1 && r.top >= 0;
      const covered: string[] = [];
      for (const [fx, fy] of [[0.1, 0.5], [0.5, 0.5], [0.9, 0.5]]) {
        const el = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        if (el && !a.contains(el) && !el.contains(a)) covered.push(el.className?.toString().slice(0, 60) || el.tagName);
      }
      out.push({ visible, covered });
    }
    return out;
  });
}
