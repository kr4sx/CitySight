/** Run only inside the disposable, network-isolated database created by initial-area-cache.sh. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { POST } from "../../src/app/api/areas/prepare/route";

async function run() {
  const container = process.env.CITYSIGHT_TEST_DB_CONTAINER ?? "";
  assert.match(container, /^citysight-area-cache-test-\d+$/);
  const db = "citysight_area_cache_test";
  const sql = (query: string) =>
    execFileSync(
      "docker",
      [
        "exec",
        "-i",
        container,
        "psql",
        "-XqAt",
        "-U",
        "postgres",
        "-d",
        db,
        "-v",
        "ON_ERROR_STOP=1",
      ],
      {
        input: query,
        encoding: "utf8",
      },
    ).trim();
  assert.equal(sql("select current_database()"), db);
  sql(
    "truncate binsight.area_acquisition_attempts,binsight.prepared_areas,binsight.area_provider_backoffs",
  );
  process.env.CITYSIGHT_INITIAL_AREA = "enabled";
  process.env.SUPABASE_URL = "http://127.0.0.1:3001";
  process.env.SUPABASE_SECRET_KEY = "local-route-test-only";
  const bbox = [100.5, 13.7, 100.506, 13.706];
  const rect = "array[100.5,13.7,100.506,13.706]::float8[]";
  const origin = "https://assistant.test.invalid";
  let finishes = 0;
  globalThis.fetch = async (input, init) => {
    const target = new URL(String(input));
    if (target.hostname === "publicapi.traffy.in.th")
      return new Response("", {
        status: 429,
        headers: { "Retry-After": "75" },
      });
    if (target.hostname === "overpass-api.de")
      return Response.json({ elements: [] });
    assert.equal(target.origin, "http://127.0.0.1:3001");
    const args = JSON.parse(String(init?.body));
    assert.deepEqual(args.p_bbox, bbox);
    const rpc = target.pathname.split("/").at(-1);
    if (rpc === "citysight_area_read")
      return Response.json(
        JSON.parse(
          sql(
            "set role service_role; select coalesce(public.citysight_area_read(" +
              rect +
              "),'null'::jsonb)",
          ),
        ),
      );
    if (rpc === "citysight_area_claim_v2") {
      assert.match(args.p_client, /^[a-f0-9]{64}$/);
      return Response.json(
        JSON.parse(
          sql(
            "set role service_role; select public.citysight_area_claim_v2(" +
              rect +
              ",'" +
              args.p_client +
              "')",
          ),
        ),
      );
    }
    assert.equal(rpc, "citysight_area_finish_v2");
    assert.match(args.p_token, /^[a-f0-9-]{36}$/);
    assert.equal(args.p_id, null);
    assert.equal(args.p_blob, null);
    assert.deepEqual(args.p_provider_backoffs, { traffy: 75 });
    finishes++;
    return Response.json(
      sql(
        "set role service_role; select public.citysight_area_finish_v2(" +
          rect +
          ",'" +
          args.p_token +
          "',null,null,'{\"traffy\":75}')",
      ) === "t",
    );
  };
  const request = new Request(
    origin + "/api/areas/prepare?bbox=" + bbox.join(","),
    {
      method: "POST",
      headers: {
        origin,
        "x-citysight-area-action": "initial",
        "x-citysight-complete-sources": "required",
      },
    },
  );
  const result = await POST(request);
  assert.equal(result.status, 429);
  const detail = await result.json();
  assert.equal(detail.provider, "traffy");
  assert.equal(detail.retryAfterSeconds, 75);
  assert.equal(finishes, 1);
  assert.equal(
    sql("select count(*) from binsight.area_acquisition_attempts"),
    "1",
  );
  assert.equal(
    sql(
      "select count(*) from binsight.prepared_areas where lease is not null or payload is not null or snapshot_id is not null",
    ),
    "0",
  );
  assert.equal(
    sql(
      "set role service_role; select public.citysight_area_read(" +
        rect +
        ") is null",
    ),
    "t",
  );
  assert.equal(
    sql(
      "select count(*) from binsight.area_provider_backoffs where provider='traffy' and retry_at>now()",
    ),
    "1",
  );
  console.log(
    "Confirmed strict acquisition: one charged attempt, provider cooldown preserved, no published snapshot or active lease.",
  );
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
