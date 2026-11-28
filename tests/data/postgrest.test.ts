import test from "node:test";
import assert from "node:assert/strict";
const origin = process.env.BINSIGHT_TEST_POSTGREST_URL;
test(
  "concurrent claims, canonical persistence and spatial read through disposable PostgREST",
  { skip: !origin },
  async () => {
    const base = new URL(origin!);
    assert.ok(
      ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname),
      "Disposable loopback only",
    );
    const call = async (name: string, body: unknown) => {
      const r = await fetch(new URL("/rpc/binsight_" + name, base), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 200);
      return r.json();
    };
    // Distinct small footprint lets repeated runs respect the cooldown.
    const west = Number((10 + Math.random()).toFixed(8));
    const p_bbox = [west, 10, west + 0.01, 10.01];
    const args = { p_bbox, p_source: "traffy" };
    const claims = await Promise.all(
      Array.from({ length: 5 }, () => call("claim_refresh", args)),
    );
    assert.equal(claims.filter(Boolean).length, 1);
    const id = "fixture-" + west;
    const row = {
      source_record_id: id,
      family: "complaint",
      geometry: { type: "Point", coordinates: [west + 0.005, 10.005] },
      payload: { kind: "complaint", complaintSubtype: "overflow" },
    };
    assert.equal(
      await call("finish_refresh", {
        ...args,
        p_token: claims.find(Boolean),
        p_rows: [row, row],
        p_error: null,
      }),
      true,
    );
    const data = await call("read_dataset", {
      p_bbox: [west + 0.004, 10.004, west + 0.006, 10.006],
    });
    assert.equal(data.features.length, 1);
    assert.equal(data.features[0].id, "traffy:" + id);
    assert.equal(
      data.sources.find((s: { id: string }) => s.id === "traffy").recordCount,
      1,
    );
  },
);
