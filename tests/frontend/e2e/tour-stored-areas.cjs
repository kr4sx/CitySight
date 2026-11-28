// Genuine-data acceptance. The caller supplies a fresh Playwright page on the authorised deployment.
// Each switch uses the real resolver, with the acquisition audit as its independent expectation.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const audits = Array.from({ length: 6 }, (_, i) =>
  JSON.parse(
    fs.readFileSync(
      path.resolve(
        __dirname,
        "../../../docs/audits/bangkok-v2/area-" + i + ".json",
      ),
      "utf8",
    ),
  ),
);

function responseFor(page, expected) {
  return page.waitForResponse(
    (response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/areas/resolve" &&
        url.searchParams.get("bbox") === expected.join(",")
      );
    },
    { timeout: 60000 },
  );
}

async function tourStoredAreas(page, origin) {
  const results = [];
  async function verify(response, expected, audit, started) {
    assert.equal(
      response.status(),
      200,
      "study-area resolver status for " + expected.join(","),
    );
    assert.ok(!response.headers()["x-fixture"]);
    const { dataset: d, network, bbox, snapshotId } = await response.json();
    const responseDecodedMs = Math.round(performance.now() - started);
    assert.deepEqual(bbox, expected);
    assert.deepEqual(d.bbox, bbox);
    assert.equal(d.mode, "real");
    assert.match(snapshotId, /^[0-9a-f]{64}$/);
    assert.deepEqual(network?.studyBbox, bbox);
    assert.equal(network.ways.length, network.topology.length);
    assert.ok(
      network.ways.every(
        (way, i) =>
          way.id === network.topology[i].wayId &&
          way.coordinates.length === network.topology[i].nodeIds.length,
      ),
    );
    assert.ok(
      d.features.every(
        (f) =>
          f.lon >= bbox[0] &&
          f.lon <= bbox[2] &&
          f.lat >= bbox[1] &&
          f.lat <= bbox[3],
      ),
    );
    for (const s of d.sources) {
      assert.ok(s.attribution);
      assert.ok(Number.isFinite(Date.parse(s.fetchedAt)));
      assert.equal(s.status, "cached");
    }
    if (audit) {
      assert.equal(snapshotId, audit.snapshotId);
      assert.equal(
        d.features.length,
        Object.values(audit.counts).reduce((n, count) => n + count, 0),
      );
      assert.equal(d.ways.length, audit.studyWays);
      for (const before of audit.sources) {
        const source = d.sources.find((row) => row.id === before.id);
        assert.equal(source.recordCount, before.recordCount);
        assert.equal(
          Date.parse(source.fetchedAt),
          Date.parse(before.fetchedAt),
        );
      }
    }
    await page.waitForFunction(
      (b) => {
        const map = window.__citysightMap;
        if (
          !map ||
          !document.contains(map.getCanvas()) ||
          (!map.isStyleLoaded() && !map.getSource("cs-heat"))
        )
          return false;
        const { lng, lat } = map.getCenter();
        return lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3];
      },
      bbox,
      { timeout: 60000 },
    );
    const status = page.locator(".cs-study");
    await status.filter({ hasText: d.areaLabel }).waitFor();
    results.push({
      name: audit?.area ?? "Hand-drawn subrectangle",
      bbox,
      responseDecodedMs,
      overviewMapReadyMs: Math.round(performance.now() - started),
      snapshotId,
      points: d.features.length,
      streets: d.ways.length,
      sources: d.sources.map((s) => ({
        id: s.id,
        count: s.recordCount,
        fetchedAt: s.fetchedAt,
      })),
      routingWays: network.ways.length,
    });
    return d;
  }
  const navigationStarted = performance.now();
  const [initial] = await Promise.all([
    responseFor(page, audits[0].bbox),
    page.goto(origin + "/"),
  ]);
  await verify(initial, audits[0].bbox, audits[0], navigationStarted);
  let previous;
  for (const a of audits.slice(1)) {
    await page
      .getByRole("button", { name: "Change study area", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Change study area",
      exact: true,
    });
    await dialog
      .getByRole("combobox", { name: "Prepared study areas" })
      .selectOption(a.area);
    const selectionStarted = performance.now();
    const [r] = await Promise.all([
      responseFor(page, a.bbox),
      dialog.getByRole("button", { name: "Use this area" }).click(),
    ]);
    previous = await verify(r, a.bbox, a, selectionStarted);
  }
  const parent = audits.at(-1);
  const [w, s, e, n] = parent.bbox;
  const box = [w + 0.001, s + 0.001, e - 0.001, n - 0.001].map((v) =>
    Number(v.toFixed(6)),
  );
  await page
    .getByRole("button", { name: "Change study area", exact: true })
    .first()
    .click();
  const dlg = page.getByRole("dialog");
  for (const [i, label] of ["West", "South", "East", "North"].entries())
    await dlg
      .getByRole("spinbutton", { name: label, exact: true })
      .fill(String(box[i]));
  const customStarted = performance.now();
  const [reply] = await Promise.all([
    responseFor(page, box),
    dlg.getByRole("button", { name: "Use this area" }).click(),
  ]);
  const sub = await verify(reply, box, undefined, customStarted);
  const subset = previous.features.filter(
    (f) =>
      f.lon >= box[0] && f.lon <= box[2] && f.lat >= box[1] && f.lat <= box[3],
  );
  assert.deepEqual(
    sub.features.map((f) => f.id).sort(),
    subset.map((f) => f.id).sort(),
  );
  assert.notEqual(results.at(-1).snapshotId, parent.snapshotId);
  assert.ok(sub.ways.length <= previous.ways.length);
  return results;
}
module.exports = { tourStoredAreas };
