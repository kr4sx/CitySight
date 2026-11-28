import test from "node:test";
import assert from "node:assert/strict";
import { handle, planning } from "../../src/lib/optimization/request";
import { plan } from "../../src/lib/optimization/v2/service";
import { dataset } from "./fixture";
const req = { version: "2", dataset, operation: "demand" };
async function post(body: BodyInit) {
  return handle(
    new Request("http://localhost", { method: "POST", body }),
    planning,
    plan,
  );
}
test("V2 errors distinguish byte capacity from malformed envelopes", async () => {
  assert.equal((await post(JSON.stringify(req))).status, 200);
  for (const bad of [
    "{",
    new Uint8Array([255]),
    JSON.stringify({ ...req, version: 1 }),
    JSON.stringify({ ...req, dataset: { ...dataset, bbox: [0, 0, 1, 1] } }),
    JSON.stringify({
      ...req,
      surface: { adjustments: [{ center: [2, 3], intensity: 1, radiusM: 20 }] },
    }),
  ])
    assert.equal((await post(bad)).status, 400);
  assert.equal((await post(" ".repeat(2097153))).status, 413);
  const r = await post(
    JSON.stringify({
      ...req,
      surface: {
        adjustments: Array(33).fill({
          center: [0, 0],
          intensity: 1,
          radiusM: 20,
        }),
      },
    }),
  );
  assert.equal(r.status, 413);
});
