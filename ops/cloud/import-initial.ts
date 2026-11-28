// Run from the CitySight root with Node 24 and --conditions=react-server.
// All SQL and source records remain in memory. Output contains source metadata only.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DEFAULT_BBOX } from "../../src/lib/contracts";
import { rows } from "../../src/lib/data/dataset.server";
import { loadOSM, parseOSM } from "../../src/lib/data/osm";
import { fetchTraffy } from "../../src/lib/data/traffy";

const ref = "uzvvtwkmqooienbgvzxl";
async function management(path: string, query?: string) {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error("Missing Supabase management binding");
  const response = await fetch("https://api.supabase.com/v1/projects/" + ref + path, {
    method: query ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: query ? JSON.stringify({ query }) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error("Supabase management returned HTTP " + response.status);
  return response.json();
}

async function main() {
  const target = await management("");
  assert.ok((target.ref ?? target.id) === ref && target.name === "citysight" &&
    target.organization_id === "wilgravspdblggosfskb" && target.region === "ap-southeast-1");
  const [store] = await management("/database/query",
    "select exists(select from binsight.source_fetches) or exists(select from binsight.observations) as occupied");
  if (store.occupied) throw new Error("The store already contains data or a refresh attempt");
  const startedAt = new Date().toISOString();
  const [traffy, osm] = await Promise.all([
    fetchTraffy(DEFAULT_BBOX).then(features => ({
      startedAt, retrievedAt: new Date().toISOString(), adapter: "traffy", rows: rows({ features, ways: [] }),
    })),
    loadOSM(DEFAULT_BBOX, false, source => ({
      startedAt, retrievedAt: source.retrievedAt, adapter: source.adapter,
      upstreamTimestamp: source.upstreamTimestamp, rows: rows(parseOSM(source, DEFAULT_BBOX)),
    })),
  ]);
  const snapshots = { traffy, osm };
  for (const [id, source] of Object.entries(snapshots)) {
    assert.ok(source.rows.length > 0);
    const identities = new Set(source.rows.map(r => r.family + "/" + r.source_record_id));
    assert.equal(identities.size, source.rows.length);
    const { rows: records, ...metadata } = source;
    console.log(JSON.stringify({ source: id, ...metadata, records: records.length }));
  }
  const template = await readFile("ops/cloud/import-initial.sql", "utf8");
  // Base64 has no SQL quote or dollar delimiter. The query uses a fixed
  // project, template and RPC names, regardless of upstream text.
  const argument = Buffer.from(JSON.stringify(snapshots)).toString("base64");
  await management("/database/query", template.replace("__SNAPSHOT_BASE64__", argument));
  console.log("Committed both initial source snapshots");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
