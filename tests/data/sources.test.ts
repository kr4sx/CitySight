import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BBOX } from "../../src/lib/contracts";
import { classify, fetchTraffy } from "../../src/lib/data/traffy";
import { fetchOSM, intersects, query } from "../../src/lib/data/osm";
import { timestamp } from "../../src/lib/data/provider";
const ticket = {
  ticket_id: "A-1",
  coords: ["13.740", "100.53"],
  description: "ขยะล้น",
  state: "เสร็จสิ้น",
  timestamp: "2026-10-01 01:02:03.123456+00",
  address: "private",
};
test("district selection, in-memory classification, spatial filtering, privacy and stable IDs", async () => {
  const rows = await fetchTraffy(DEFAULT_BBOX, async (url) => {
    const q = new URL(url).searchParams;
    assert.equal(q.get("district"), "ปทุมวัน");
    assert.equal(q.get("limit"), "1000");
    return {
      data: {
        results: [
          ticket,
          ticket,
          { ...ticket, ticket_id: "outside", coords: [100, 13] },
        ],
      },
    };
  });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    id: "traffy:A-1",
    source: "traffy",
    lon: 100.53,
    lat: 13.74,
    kind: "complaint",
    complaintSubtype: "overflow",
    resolved: true,
    observedAt: "2026-10-01T01:02:03.123Z",
  });
});
test("Thai categories and conflicting evidence", () => {
  for (const [text, sub] of [
    ["ลักลอบทิ้ง", "illegal_dumping"],
    ["รถขยะไม่มา", "missed_collection"],
    ["ไม่มีถังขยะ", "missing_bin"],
    ["ขยะล้น", "overflow"],
    ["ฝาถังขยะหัก", "damaged_bin"],
    ["เศษขยะบนทางเท้า", "litter"],
    ["ใครนำขยะมาทิ้งตรงนี้", "unknown"],
    ["ขยะล้น ไม่มีถังขยะ", "unknown"],
  ])
    assert.equal(classify("", text), sub);
  assert.equal(classify("", "รถขยะ"), undefined);
  assert.equal(timestamp("2026-03-04"), undefined);
});
test("malformed, repeated and failed later pages never return partial records", async () => {
  for (const response of [{}, [{ ticket_id: {} }], Array(1001).fill(ticket)])
    await assert.rejects(fetchTraffy(DEFAULT_BBOX, async () => response));
  for (const fail of [true, false]) {
    const offsets: string[] = [];
    await assert.rejects(
      fetchTraffy(DEFAULT_BBOX, async (url) => {
        offsets.push(new URL(url).searchParams.get("offset")!);
        if (fail && offsets.length === 2) throw Error("502");
        return Array(1000).fill(ticket);
      }),
    );
    assert.deepEqual(offsets, ["0", "1000"]);
  }
});
test("single OSM fallback preserves full crossing geometry and excludes incomplete ways and restricted bins", async () => {
  const calls: string[] = [];
  const data = await fetchOSM(DEFAULT_BBOX, async (url, init) => {
    calls.push(url);
    if (init.method === "POST") return { remark: "timeout", elements: [] };
    return {
      elements: [
        { type: "node", id: 1, lon: 100.52, lat: 13.74 },
        { type: "node", id: 2, lon: 100.55, lat: 13.74 },
        { type: "way", id: 4, nodes: [1, 2], tags: { highway: "footway" } },
        { type: "way", id: 5, nodes: [1, 3, 2], tags: { highway: "footway" } },
        {
          type: "node",
          id: 6,
          lon: 100.53,
          lat: 13.74,
          tags: { amenity: "waste_basket", access: "private" },
        },
        {
          type: "node",
          id: 7,
          lon: 100.53,
          lat: 13.74,
          tags: { amenity: "waste_basket" },
        },
      ],
    };
  });
  assert.equal(calls.length, 2);
  assert.equal(data.features[0].id, "osm:node/7");
  assert.equal(data.features.length, 1);
  assert.deepEqual(
    data.ways.map((w) => w.id),
    ["osm:way/4"],
  );
  assert.equal(
    intersects(
      [
        [100.52, 13.72],
        [100.53, 13.73],
      ],
      DEFAULT_BBOX,
    ),
    false,
  );
  assert.match(query(DEFAULT_BBOX, false), /out body center;/);
  assert.match(query(DEFAULT_BBOX, false), /out body geom;/);
});
test("tags-only Overpass response triggers the bounded fallback", async () => {
  let calls = 0;
  const data = await fetchOSM(DEFAULT_BBOX, async () => {
    calls++;
    return {
      elements: [
        {
          type: "node",
          id: 15,
          tags: { amenity: "restaurant" },
          ...(calls === 2 ? { lon: 100.53, lat: 13.74 } : {}),
        },
      ],
    };
  });
  assert.equal(calls, 2);
  assert.equal(data.features[0].kind, "food");
});
