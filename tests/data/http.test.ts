import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
const rest = process.env.BINSIGHT_TEST_POSTGREST_URL;
test(
  "Next production routes persist a complete fixture refresh through PostgREST",
  { skip: !rest || process.env.BINSIGHT_TEST_BUILD !== "1", timeout: 30000 },
  async () => {
    assert.equal(new URL(rest!).hostname, "127.0.0.1");
    const listener = createServer().listen(0, "127.0.0.1");
    await once(listener, "listening");
    const port = (listener.address() as AddressInfo).port;
    await new Promise<void>((r) => listener.close(() => r()));
    const token = randomBytes(32).toString("hex");
    const child = spawn(
      process.execPath,
      [
        "--require",
        resolve("tests/data/fixture-providers.cjs"),
        "node_modules/next/dist/bin/next",
        "start",
        "-H",
        "127.0.0.1",
        "-p",
        String(port),
      ],
      {
        env: {
          ...process.env,
          SUPABASE_URL: rest,
          SUPABASE_SECRET_KEY: "local-test",
          BINSIGHT_REFRESH_TOKEN: token,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const closed = once(child, "close");
    const path = "http://127.0.0.1:" + port + "/api/data";
    try {
      await new Promise<void>((res, rej) => {
        const timer = setTimeout(
          () => rej(Error("Next startup deadline")),
          10000,
        );
        child.stdout.on("data", (chunk) => {
          if (String(chunk).includes("Ready")) {
            clearTimeout(timer);
            res();
          }
        });
        child.once("exit", () => {
          clearTimeout(timer);
          rej(Error("Next exited"));
        });
      });
      const demo = await (await fetch(path + "?mode=demo")).json();
      assert.equal(demo.mode, "demo");
      assert.equal(demo.features.length, 3);
      assert.equal(demo.ways.length, 1);
      for (const q of [
        "mode=typo",
        "bbox=180,0,181,1",
        "bbox=,,1,2",
        "mode=demo&bbox=1,2,1.01,2.01",
      ])
        assert.equal((await fetch(path + "?" + q)).status, 400);
      assert.equal(
        (await fetch(path + "/refresh", { method: "POST" })).status,
        401,
      );
      const west = 100.528 + Math.random() * 0.001;
      const query = "?bbox=" + [west, 13.739, 100.532, 13.742].join(",");
      const refreshed = await fetch(path + "/refresh" + query, {
        method: "POST",
        headers: { authorization: "Bearer " + token },
      });
      assert.equal(refreshed.status, 200);
      const first = await refreshed.json();
      assert.equal(first.mode, "real");
      assert.deepEqual(
        first.sources.map((s: { status: string }) => s.status),
        ["live", "live"],
      );
      assert.deepEqual(
        first.features.map((f: { id: string }) => f.id),
        ["osm:node/123", "traffy:fixture-api"],
      );
      const cached = await (await fetch(path + query)).json();
      assert.deepEqual(cached.features, first.features);
      assert.deepEqual(
        cached.sources.map((s: { status: string }) => s.status),
        ["cached", "cached"],
      );
      assert.equal(
        (
          await (
            await fetch(path + "?bbox=100.531,13.74,100.532,13.741")
          ).json()
        ).features.length,
        0,
      );
    } finally {
      child.kill("SIGTERM");
      await closed;
    }
  },
);
