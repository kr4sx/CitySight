import { test } from "node:test";
import { execFileSync } from "node:child_process";
test("production assistant HTTP route enforces the bounded signed tool and accounting protocol", () => {
  execFileSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/integration/assistant-turn.ts",
    ],
    { stdio: "inherit" },
  );
});
