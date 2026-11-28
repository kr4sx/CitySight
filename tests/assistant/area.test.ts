import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import {
  areaTools,
  checkedBox,
  radiusRectangle,
} from "../../src/lib/assistant/area-tools";
import { placeById, searchPlaces } from "../../src/lib/assistant/places";
import { parseArea } from "../../src/lib/data/areas/geography";
import { projection } from "../../src/lib/optimization/spatial";
import {
  readArea,
  readOrAcquire,
} from "../../src/components/assistant/area-client";
import type { StudyAreaSnapshot } from "../../src/lib/study-area";
import type { BBox } from "../../src/lib/contracts";

const dir = "data/bangkok/objects";
const actual: StudyAreaSnapshot = JSON.parse(
  gunzipSync(readFileSync(dir + "/" + readdirSync(dir)[0])).toString(),
);
const bbox = actual.bbox,
  signal = new AbortController().signal;
test("Thai and English resolve to the same verified Wikidata point, ambiguity is disclosed and coordinates cannot be invented by ID", () => {
  for (const q of ["สยามพารากอน", "SIAM-PARAGON"]) {
    const found = searchPlaces(q);
    assert.equal(found.exactCount, 1);
    assert.equal(found.ambiguous, false);
    assert.deepEqual(found.matches[0].coordinate, [100.535, 13.746389]);
    assert.equal(found.matches[0].id, "wikidata:Q972334");
    assert.deepEqual(placeById(found.matches[0].id), found.matches[0]);
  }
  assert.equal(searchPlaces("Siam").ambiguous, true);
  assert.equal(placeById("geonames:999999999999999"), null);
  assert.equal(searchPlaces("nonexistent-landmark-123456").matches.length, 0);
  assert.throws(() => searchPlaces(""));
  assert.ok(
    searchPlaces("Chulalongkorn University").matches.some(
      (p) => p.id === "geonames:10124006",
    ),
  );
});
test("500m radius around Siam Paragon encloses a 1km square; refuses oversized or cross-boundary areas", () => {
  const place = placeById("wikidata:Q972334")!;
  const { bbox, approximation } = radiusRectangle(place.coordinate, 500);
  assert.deepEqual(parseArea(bbox.join(",")), bbox);
  const { width, height } = projection(bbox);
  assert.ok(
    width >= 1000 && width < 1000.05 && height >= 1000 && height < 1000.05,
  );
  assert.match(approximation, /corners/i);
  assert.throws(() => radiusRectangle(place.coordinate, 1250));
  assert.throws(() => checkedBox([100.12, 13, 100.13, 13.01]));
  const elsewhere = radiusRectangle([100.97 - 0.005, 13.49], 100);
  assert.throws(() => parseArea(elsewhere.bbox.join(",")), /inside Bangkok/);
});
test("area tool schemas reject unknown keys and preserve nullable alternatives", () => {
  const schema = (name: string) =>
    z.fromJSONSchema(
      areaTools.find((t) => t.name === name)!.parameters as Parameters<
        typeof z.fromJSONSchema
      >[0],
    );
  assert.ok(
    schema("area_radius").safeParse({
      locationId: "wikidata:Q972334",
      coordinate: null,
      radiusM: 500,
    }).success,
  );
  assert.ok(
    schema("area_radius").safeParse({
      locationId: null,
      coordinate: [100.535, 13.746389],
      radiusM: 500,
    }).success,
  );
  assert.equal(
    schema("area_acquire").safeParse({ bbox, confirmed: true }).success,
    false,
  );
  assert.equal(
    schema("area_navigate").safeParse({ page: "https://example.invalid" })
      .success,
    false,
  );
});
function transport(...responses: Response[]) {
  const calls: { method: string; url: string; headers: Headers }[] = [];
  const request: typeof fetch = async (input, options) => {
    calls.push({
      method: options?.method ?? "GET",
      url: String(input),
      headers: new Headers(options?.headers),
    });
    assert.ok(responses.length > 0);
    return responses.shift()!;
  };
  return { request, calls };
}
const miss = () =>
  Response.json({ error: "No stored observations" }, { status: 404 });
test("lookup is read-only; confirmed acquisition reuses genuine stored snapshots and propagates status", async () => {
  let t = transport(miss());
  assert.equal((await readArea(bbox, signal, t.request)).status, "uncached");
  assert.deepEqual(
    t.calls.map((c) => c.method),
    ["GET"],
  );
  t = transport(Response.json(actual));
  assert.equal(
    (await readOrAcquire(bbox, signal, () => true, t.request)).status,
    "cached",
  );
  assert.deepEqual(
    t.calls.map((c) => c.method),
    ["GET"],
  );
  for (const status of [400, 403, 429, 503]) {
    t = transport(
      Response.json(
        { error: "Provider unavailable", retryAfterSeconds: 45 },
        { status },
      ),
    );
    const r = await readOrAcquire(bbox, signal, () => true, t.request);
    assert.notEqual(r.status, "cached");
    assert.deepEqual(
      t.calls.map((c) => c.method),
      ["GET"],
    );
  }
});
test("uncached acquisition transmits precisely the confirmed rectangle, re-reads genuine data and rejects partial/mismatched results", async () => {
  const t = transport(
    miss(),
    Response.json({ ready: true }),
    Response.json(actual),
  );
  assert.equal(
    (await readOrAcquire(bbox, signal, () => true, t.request)).status,
    "cached",
  );
  assert.deepEqual(
    t.calls.map((c) => c.method),
    ["GET", "POST", "GET"],
  );
  assert.equal(
    t.calls[1].headers.get("x-citysight-complete-sources"),
    "required",
  );
  assert.ok(
    t.calls.every(
      (c) =>
        new URL(c.url, "https://example.invalid").searchParams.get("bbox") ===
        bbox.join(","),
    ),
  );
  const partial = {
    ...actual,
    dataset: {
      ...actual.dataset,
      sources: actual.dataset.sources.filter((s) => s.id !== "traffy"),
    },
  };
  const wronglyScoped = { ...actual, bbox: [100, 12, 100.1, 12.1] as BBox };
  for (const wrong of [
    partial,
    wronglyScoped,
    { ...actual, dataset: { ...actual.dataset, mode: "demo" } },
  ]) {
    assert.equal(
      (
        await readOrAcquire(
          bbox,
          signal,
          () => true,
          transport(
            miss(),
            Response.json({ ready: true }),
            Response.json(wrong),
          ).request,
        )
      ).status,
      "unavailable",
    );
  }
});
test("stale selection and provider-limited acquisitions preserve the active area without a retry", async () => {
  let t = transport(miss());
  assert.equal(
    (await readOrAcquire(bbox, signal, () => false, t.request)).status,
    "superseded",
  );
  assert.equal(t.calls.length, 1);
  t = transport(
    miss(),
    Response.json(
      { error: "Provider cooldown", retryAfterSeconds: 420 },
      { status: 429 },
    ),
  );
  const limited = await readOrAcquire(bbox, signal, () => true, t.request);
  assert.ok(limited.status === "throttled");
  assert.equal(limited.retryAfterSeconds, 420);
  assert.equal(t.calls.length, 2);
  t = transport(miss(), Response.json({ ready: true }));
  let checks = 0;
  assert.equal(
    (await readOrAcquire(bbox, signal, () => ++checks === 1, t.request)).status,
    "superseded",
  );
  assert.equal(t.calls.length, 2);
});
