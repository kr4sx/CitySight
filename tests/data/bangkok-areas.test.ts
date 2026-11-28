import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { DEFAULT_BBOX, type BBox } from "../../src/lib/contracts";
import { AreaStore, persist } from "../../src/lib/data/areas/cache";
import {
  areaId,
  parseArea,
  routingBox,
} from "../../src/lib/data/areas/geography";
import { acquire, complaintSampler } from "../../src/lib/data/areas/acquire";
import { prepare } from "../../src/lib/data/areas/snapshot";
import { deriveContained } from "../../scripts/areas/contained";
import { auditArea } from "../../scripts/areas/audit";
import { examples } from "../../scripts/areas/examples";
import { GET } from "../../src/app/api/areas/resolve/route";
import { query } from "../../src/lib/data/osm";

const asok = examples[1][1],
  root = path.resolve("data/bangkok");
const emptyTickets = async () => ({
  features: [],
  retrievedAt: new Date().toISOString(),
});

test("rectangle identity, boundary containment and workload limits", () => {
  for (const [, b] of examples) assert.deepEqual(parseArea(b.join()), b);
  assert.equal(
    areaId(parseArea("100.557000,13.73300,100.5650,13.7410")),
    areaId(asok),
  );
  for (const box of [
    null,
    "",
    ",,,",
    "NaN,13,100,14",
    "100,13,101,14",
    "100.33,13.94,100.34,13.95",
    "100.531,13.74,100.53,13.75",
    "100.54,13.74,100.561,13.75",
  ]) {
    assert.throws(() => parseArea(box));
  }
  const r = routingBox(asok);
  assert(r[0] < asok[0] && r[1] < asok[1] && r[2] > asok[2] && r[3] > asok[3]);
  assert.match(query(r, "combined"), /out meta center/);
});

test("single Bangkok sample is shared, geographically filtered, and preserves original observation time", async () => {
  let calls = 0;
  const sample = complaintSampler(async () => {
    calls++;
    return [
      {
        ticket_id: "test",
        coords: [100.56, 13.737],
        type: "ขยะ",
        timestamp: "2021-01-10T12:00:00+07:00",
        description: "test text",
      },
    ];
  });
  const [inBox, outside] = await Promise.all([
    sample(asok),
    sample(examples[2][1]),
  ]);
  assert.equal(calls, 1);
  assert.equal(inBox.features.length, 1);
  assert.equal(outside.features.length, 0);
  assert.equal(inBox.features[0].observedAt, "2021-01-10T05:00:00.000Z");
  assert(!JSON.stringify(inBox).includes("test text"));
});

test("empty map, unavailable complaints, invalid topology and failed providers are distinct", async () => {
  const emptyMap = async () => ({ elements: [] });
  const empty = await acquire(asok, "Test", emptyTickets, emptyMap);
  assert.equal(empty.raw, null);
  assert.deepEqual(empty.dataset.features, []);
  assert.equal(empty.dataset.sources[1].status, "cached");
  const partial = await acquire(
    asok,
    "Test",
    async () => {
      throw Error("HTTP 503");
    },
    emptyMap,
  );
  assert.equal(partial.dataset.sources[1].status, "unavailable");
  assert.equal(partial.dataset.sources[1].fetchedAt, null);
  const prepared = prepare(
    partial.dataset,
    null,
    null,
    new Date().toISOString(),
  ).snapshot;
  assert.equal(prepared.network, null);
  assert(prepared.networkUnavailable);
  let attempts = 0;
  await assert.rejects(
    acquire(asok, "Test", emptyTickets, async () => {
      attempts++;
      throw Error("HTTP 429");
    }),
    /OSM acquisition failed/,
  );
  // Respect upstream throttling and never hammer the same provider.
  assert.equal(attempts, 2);
  await assert.rejects(
    acquire(asok, "Test", emptyTickets, async () => ({
      elements: [
        { type: "way", id: 12, nodes: [1, 2], tags: { highway: "footway" } },
      ],
    })),
  );
});

test("cold/warm readers, incomplete overlap, stale snapshots and atomic integrity", async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), "city-area-test-"));
  try {
    const from = new AreaStore(root),
      actual = await from.get(asok);
    assert(actual);
    const parent = JSON.parse(actual.plain.toString());
    const { gunzipSync } = await import("node:zlib");
    const rawText = gunzipSync(
      await readFile(
        path.join(root, "networks", parent.networkSha256 + ".json.gz"),
      ),
    ).toString();
    const raw = JSON.parse(rawText);
    assert.throws(
      () =>
        prepare(
          { ...parent.dataset, bbox: DEFAULT_BBOX },
          raw,
          null,
          parent.persistedAt,
        ),
      /matching study extent/,
    );
    await persist(tmp, parent, rawText);
    const store = new AreaStore(tmp);
    const concurrent = await Promise.all(
      Array.from({ length: 12 }, () => store.get(asok)),
    );
    assert(concurrent[0]);
    assert(concurrent.every((x) => x === concurrent[0]));
    const inner: BBox = [100.559, 13.735, 100.561, 13.737],
      crossing: BBox = [100.563, 13.736, 100.568, 13.738];
    assert.equal(await store.get(inner), null);
    const now = new Date(parent.persistedAt);
    assert.equal(await deriveContained(store, crossing, "Crossing", now), null);
    assert.equal(
      await deriveContained(
        store,
        inner,
        "Old",
        new Date(Date.parse(parent.freshUntil) + 1),
      ),
      null,
    );
    const child = await deriveContained(store, inner, "Inner", now);
    assert(child);
    assert.equal(child.snapshot.derivedFrom, parent.snapshotId);
    assert.notEqual(child.snapshot.snapshotId, parent.snapshotId);
    assert.equal(child.snapshot.freshUntil, parent.freshUntil);
    assert.deepEqual(
      child.snapshot.network?.routingRequestBbox,
      routingBox(inner),
    );
    assert.deepEqual(
      child.snapshot.dataset.sources.map((s) => s.fetchedAt),
      parent.dataset.sources.map((s: { fetchedAt: string }) => s.fetchedAt),
    );
    await persist(tmp, child.snapshot, child.rawText);
    await auditArea(tmp, inner);
    const object = path.join(tmp, "objects", parent.snapshotId + ".json.gz");
    await writeFile(object, "bad archive");
    await assert.rejects(new AreaStore(tmp).get(asok), /checksum/);
    await assert.rejects(new AreaStore(path.join(tmp, "missing")).get(asok));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("public resolver reads exact verified rectangles and validates ETags", async () => {
  const url = "http://localhost/api/areas/resolve?bbox=";
  assert.equal((await GET(new Request(url + "100,12,101,13"))).status, 400);
  assert.equal(
    (await GET(new Request(url + asok.join() + "&refresh=1"))).status,
    400,
  );
  assert.equal(
    (await GET(new Request(url + "100.559,13.735,100.561,13.737"))).status,
    404,
  );
  const compressed = await GET(
    new Request(url + asok.join(), { headers: { "Accept-Encoding": "gzip" } }),
  );
  assert.equal(compressed.status, 200);
  assert.equal((await compressed.json()).areaId,areaId(asok));
  assert.equal(
    (
      await GET(
        new Request(url + asok.join(), {
          headers: { "If-None-Match": compressed.headers.get("ETag")! },
        }),
      )
    ).status,
    304,
  );
  const plain = await GET(
    new Request(url + asok.join(), {
      headers: { "Accept-Encoding": "gzip;q=0" },
    }),
  );
  assert.equal(plain.headers.get("Content-Encoding"), null);
  assert.deepEqual((await plain.json()).dataset.bbox, asok);
});

test("all prepared genuine archives preserve membership, exclusions and source provenance", async () => {
  for (const [, box] of examples) {
    const r = await auditArea(root, box);
    assert(r.network?.compactAvailable);
    assert.equal(
      r.network.retrievedAt,
      r.sources.find((v) => v.id === "osm")?.fetchedAt,
    );
  }
});
