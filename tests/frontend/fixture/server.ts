/**
 * Local fixture API (`npm run mock:api`, default port 4010). Serves SYNTHETIC datasets and
 * the pedestrian network, and forwards optimisation requests to the REAL pure TypeScript
 * engine modules so UI arithmetic always comes from the engine.
 *
 * Control endpoint (tests only): POST /__fixture {"data":"ok"|"503","traffy":"ok"|"unavailable",
 * "v2":"ok"|"404","delayMs":{"evaluate":0,...},"failNext":{"evaluate":1}}
 */
import http from "node:http";
import { Readable } from "node:stream";
import { classic, handle, planning } from "../../../src/lib/optimization/request";
import { optimize } from "../../../src/lib/optimization/engine";
import { plan } from "../../../src/lib/optimization/v2/service";
import { fixtureCompactNetwork, fixtureDataset, fixtureDemo } from "./dataset";

const port = Number(process.env.FIXTURE_PORT ?? process.argv[2] ?? 4010);
interface Control {
  data: "ok" | "503";
  traffy: "ok" | "unavailable";
  v2: "ok" | "404";
  network: "ok" | "503";
  delayMs: Record<string, number>;
  failNext: Record<string, number>;
}
const fresh = (): Control => ({ data: "ok", traffy: "ok", v2: "ok", network: "ok", delayMs: {}, failNext: {} });
let control = fresh();
const log: { op: string; at: number }[] = [];

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,HEAD,OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Expose-Headers": "X-Fixture" };
function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "X-Fixture": "synthetic", ...cors, ...headers });
  res.end(res.req.method === "HEAD" ? undefined : text);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function forward(req: http.IncomingMessage, res: http.ServerResponse, run: (r: Request) => Promise<Response>) {
  const request = new Request(`http://localhost${req.url}`, { method: "POST", headers: req.headers as Record<string, string>, body: Readable.toWeb(req) as ReadableStream, duplex: "half" } as RequestInit);
  const out = await run(request);
  const text = await out.text();
  let op = "v1";
  try {
    op = (JSON.parse(text) as { operation?: string }).operation ?? op;
  } catch {
    /* error body */
  }
  return { status: out.status, text, op };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (req.method === "OPTIONS") return send(res, 204, undefined);
    if (url.pathname === "/__fixture" && req.method === "POST") {
      let raw = "";
      for await (const c of req) raw += c;
      const patch = raw ? (JSON.parse(raw) as Partial<Control> & { reset?: boolean }) : {};
      control = patch.reset ? fresh() : { ...control, ...patch, delayMs: { ...control.delayMs, ...patch.delayMs }, failNext: { ...control.failNext, ...patch.failNext } };
      return send(res, 200, { control, log: log.slice(-200) });
    }
    if (url.pathname === "/__fixture/log") return send(res, 200, { log });
    if (url.pathname === "/api/health") return send(res, 200, { status: "ok", fixture: true, supabase: { configured: false, serviceRoleConfigured: false, reachable: false, latencyMs: null }, deployment: { environment: "local-fixture", region: null, commit: null }, checkedAt: new Date().toISOString() });
    if (url.pathname === "/api/data" && req.method === "GET") {
      const mode = url.searchParams.get("mode") ?? "real";
      if (mode !== "real" && mode !== "demo") return send(res, 400, { error: "Expected real or demo mode" });
      if (mode === "demo") return send(res, 200, fixtureDemo(), { "Cache-Control": "no-store" });
      if (control.data === "503") return send(res, 503, { error: "Persistent data store unavailable. Check server bindings and migrations." });
      const { dataset } = fixtureDataset();
      if (control.traffy === "unavailable") {
        dataset.features = dataset.features.filter((f) => f.source !== "traffy");
        dataset.sources = dataset.sources.map((s) => (s.id === "traffy" ? { ...s, status: "unavailable" as const, fetchedAt: null, recordCount: 0, note: "No successful covering snapshot. Activity is unknown." } : s));
        dataset.warnings.push("Traffy Fondue — local fixture: No successful covering snapshot. Activity is unknown.");
      }
      return send(res, 200, dataset, { "Cache-Control": "no-store" });
    }
    if (url.pathname.startsWith("/api/data/pedestrian-network/v2")) {
      if (control.network === "503") return send(res, 503, { error: "Verified pilot pedestrian extract unavailable" });
      const compact = fixtureCompactNetwork();
      const full = url.pathname.endsWith("/planning") ? compact : { ...compact, nodes: fixtureDataset().network.nodes, wayDetails: [] };
      return send(res, 200, full, { "Cache-Control": "public, max-age=3600, s-maxage=21600" });
    }
    if (url.pathname === "/api/optimize" || url.pathname === "/api/optimize/v2") {
      const v2 = url.pathname.endsWith("/v2");
      if (v2 && control.v2 === "404") return send(res, 404, { error: "Not found" });
      if (req.method !== "POST") return send(res, 405, undefined);
      const { status, text, op } = await forward(req, res, (r) => (v2 ? handle(r, planning, plan) : handle(r, classic, optimize)));
      log.push({ op, at: Date.now() });
      const delay = control.delayMs[op] ?? 0;
      if (delay) await sleep(delay);
      if ((control.failNext[op] ?? 0) > 0) {
        control.failNext[op]--;
        return send(res, 500, { error: "Calculation failed (fixture-injected failure)" });
      }
      res.writeHead(status, { "Content-Type": "application/json", "X-Fixture": "synthetic", "Cache-Control": "no-store", ...cors });
      return res.end(text);
    }
    send(res, 404, { error: "Not found" });
  } catch (e) {
    send(res, 500, { error: e instanceof Error ? e.message : "fixture error" });
  }
});
server.listen(port, () => console.log(`fixture API on http://localhost:${port} (synthetic data, real engine)`));
