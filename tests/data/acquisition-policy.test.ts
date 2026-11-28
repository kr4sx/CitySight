import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { retryAfterSeconds } from "../../src/lib/data/provider";

test("Retry-After seconds and HTTP dates preserve the provider's requested pause", () => {
  const now = Date.parse("Sat, 28 Nov 2026 09:00:00 GMT");
  assert.equal(retryAfterSeconds("86401", now), 86401);
  assert.equal(
    retryAfterSeconds("Sat, 28 Nov 2026 10:00:01 GMT", now + 500),
    3601,
  );
  assert.equal(retryAfterSeconds("Sat, 28 Nov 2026 08:00:00 GMT", now), 1);
  for (const value of ["", null, "-5", "+1", "1.5", "nonsense"])
    assert.equal(retryAfterSeconds(value, now), undefined);
});

test("prepare HTTP route observes provider policy, durable backoffs, claims and safe errors", () => {
  // The route and RPC modules intentionally require the React server import condition.
  execFileSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/integration/acquisition-policy.ts",
    ],
    { stdio: "inherit" },
  );
});
