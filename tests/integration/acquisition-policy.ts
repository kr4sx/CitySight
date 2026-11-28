/** Runs the production route against in-process provider and RPC fixtures. No external network. */
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { POST } from "../../src/app/api/areas/prepare/route";
import type { PreparedSnapshot } from "../../src/lib/data/areas/snapshot";
import { DEFAULT_BBOX } from "../../src/lib/contracts";

process.env.CITYSIGHT_INITIAL_AREA = "enabled";
process.env.SUPABASE_URL = "http://localhost:3001";
process.env.SUPABASE_SECRET_KEY = "fixture-only";
const bbox = [100.5, 13.7, 100.506, 13.706];
const origin = "https://test.invalid";
const post = (
  area = bbox,
  headers: Record<string, string> = {
    origin: origin,
    "x-citysight-area-action": "initial",
  },
) =>
  POST(
    new Request(origin + "/api/areas/prepare?bbox=" + area.join(","), {
      method: "POST",
      headers,
    }),
  );
async function main() {
  let claim: unknown = { state: "claimed", token: "test-lease" };
  let primary = () => Response.json({ elements: [] });
  let tickets = () => Response.json([]);
  let finishOkay = true;
  const calls: string[] = [];
  const finishes: {
    p_blob: string | null;
    p_id: string | null;
    p_provider_backoffs: Record<string, number>;
  }[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname.split("/").pop()!;
    calls.push(path);
    switch (url.hostname) {
      case "localhost":
        assert.equal(new Headers(init?.headers).get("apikey"), "fixture-only");
        switch (path) {
          case "citysight_area_read":
            return Response.json(null);
          case "citysight_area_claim_v2":
            return Response.json(claim);
          case "citysight_area_finish_v2":
            finishes.push(JSON.parse(String(init?.body)));
            return Response.json(finishOkay);
        }
        break;
      case "publicapi.traffy.in.th":
        return tickets();
      case "overpass-api.de":
        return primary();
      case "api.openstreetmap.org":
        return Response.json({ elements: [] });
    }
    throw new Error("Unexpected host/path");
  };
  assert.equal((await post(DEFAULT_BBOX)).status, 200);
  assert.equal(calls.length, 0);
  assert.equal((await post(bbox, {})).status, 403);
  assert.equal((await post([0, 0, 1, 1])).status, 400);
  assert.equal(calls.length, 0);
  const ready = claim;
  for (const reason of [
    "busy",
    "cooldown",
    "provider",
    "client_limit",
    "project_limit",
    "storage",
    "snapshot_limit",
  ]) {
    const delay = ["storage", "snapshot_limit"].includes(reason)
      ? {}
      : { retryAfterSeconds: 123 };
    claim = {
      state: "throttled",
      reason,
      ...delay,
      ...(reason === "provider" ? { provider: "osm" } : {}),
    };
    const response = await post();
    assert.equal(response.status, 429);
    const data = await response.json();
    assert.equal(data.reason, reason);
    assert.ok(
      data.error.includes(
        reason === "provider" ? "OpenStreetMap" : "prepared area",
      ),
    );
    assert.equal(data.retryAfterSeconds, delay.retryAfterSeconds);
    assert.equal(
      response.headers.get("Retry-After"),
      delay.retryAfterSeconds ? "123" : null,
    );
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(finishes.length, 0);
  assert.ok(!calls.includes("interpreter") && !calls.includes("search"));
  claim = ready;
  const fail = (status: number, delay?: string) =>
    new Response("private upstream content", {
      status,
      headers: delay ? { "retry-after": delay } : {},
    });
  let page = 0;
  tickets = () =>
    ++page === 1
      ? Response.json(
          Array(1000).fill({
            ticket_id: "fixture",
            coords: [100.503, 13.703],
            type: "ขยะ",
          }),
        )
      : fail(429, "86401");
  assert.equal((await post()).status, 200);
  const partial = finishes.at(-1)!;
  assert.deepEqual(partial.p_provider_backoffs, { traffy: 86401 });
  const snapshot = JSON.parse(
    gunzipSync(Buffer.from(partial.p_blob!, "base64")).toString(),
  ) as PreparedSnapshot;
  assert.equal(snapshot.snapshotId, partial.p_id);
  const traffy = snapshot.dataset.sources.find((s) => s.id === "traffy")!;
  assert.deepEqual(
    [traffy.status, traffy.recordCount, traffy.fetchedAt],
    ["unavailable", 0, null],
  );
  assert.equal(page, 2);
  assert.equal(snapshot.dataset.features.length, 0);

  primary = () => fail(503, new Date(Date.now() + 3600_000).toUTCString());
  tickets = () => fail(429, "180");
  calls.length = 0;
  const unavailable = await post();
  assert.equal(unavailable.status, 429);
  const error = await unavailable.json();
  assert.equal(error.reason, "provider");
  assert.equal(error.provider, "osm");
  assert.ok(error.retryAfterSeconds >= 3599 && error.retryAfterSeconds <= 3600);
  assert.equal(
    unavailable.headers.get("Retry-After"),
    String(error.retryAfterSeconds),
  );
  assert.ok(!JSON.stringify(error).includes("private upstream content"));
  const failed = finishes.at(-1)!;
  assert.equal(failed.p_blob, null);
  assert.equal(failed.p_id, null);
  assert.deepEqual(failed.p_provider_backoffs, {
    osm: error.retryAfterSeconds,
    traffy: 180,
  });
  assert.ok(!calls.includes("map.json"));
  primary = () => fail(429);
  tickets = () => Response.json([]);
  assert.equal((await post()).headers.get("Retry-After"), "60");
  // An invalid non-throttled Overpass reply still uses the existing single fallback.
  primary = () => Response.json({ remark: "timeout" });
  calls.length = 0;
  assert.equal((await post()).status, 200);
  assert.ok(calls.includes("map.json"));
  assert.deepEqual(finishes.at(-1)!.p_provider_backoffs, {});
  finishOkay = false;
  const expired = await post();
  assert.equal(expired.status, 503);
  assert.match((await expired.json()).error, /lease and storage limits/);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
