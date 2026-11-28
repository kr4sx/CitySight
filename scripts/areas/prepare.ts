import path from "node:path";
import type { BBox } from "../../src/lib/contracts";
import {
  acquire,
  complaintSampler,
  safeError,
} from "../../src/lib/data/areas/acquire";
import { AreaStore, persist, pointer } from "../../src/lib/data/areas/cache";
import { parseArea } from "../../src/lib/data/areas/geography";
import { prepare } from "../../src/lib/data/areas/snapshot";
import { deriveContained } from "./contained";
import { examples } from "./examples";

// Called by the flock-protected operator entry point; never imported by a route.
async function main() {
  const args = process.argv.slice(2);
  const refresh = args.includes("--refresh");
  const selections = args.filter((a) => a !== "--refresh");
  let jobs: [string, BBox][];
  if (selections.length === 1 && selections[0] === "--examples")
    jobs = examples;
  else if (selections.length === 2) {
    const [label, bbox] = selections;
    if (!label.trim() || label.length > 120 || /[\x00-\x1f]/.test(label))
      throw new Error("Invalid area label");
    jobs = [[label, parseArea(bbox)]];
  } else
    throw new Error(
      "Supply --examples or a label and W,S,E,N rectangle; optional --refresh",
    );
  const root = path.resolve("data/bangkok"),
    store = new AreaStore(root),
    sample = complaintSampler();
  for (const [label, box] of jobs) {
    try {
      parseArea(box.join(","));
      const old = await pointer(root, box);
      if (old && !refresh && Date.parse(old.freshUntil) > Date.now()) {
        await store.get(box);
        console.log(
          JSON.stringify({
            label,
            status: "verified-cache-hit",
            snapshotId: old.snapshotId,
          }),
        );
        continue;
      }
      if (!refresh) {
        const covered = await deriveContained(store, box, label);
        if (covered) {
          await persist(root, covered.snapshot, covered.rawText);
          console.log(
            JSON.stringify({
              label,
              status: "prepared-from-covering-snapshot",
              snapshotId: covered.snapshot.snapshotId,
              derivedFrom: covered.snapshot.derivedFrom,
            }),
          );
          continue;
        }
      }
      const start = performance.now(),
        data = await acquire(box, label, sample);
      if (old?.complete && data.complaintFailure)
        throw new Error(
          "Retained complete genuine snapshot: " + data.complaintFailure,
        );
      const { snapshot, rawText } = prepare(
        data.dataset,
        data.raw,
        data.upstreamTimestamp,
        new Date().toISOString(),
      );
      await persist(root, snapshot, rawText);
      console.log(
        JSON.stringify({
          label,
          status: "published",
          snapshotId: snapshot.snapshotId,
          acquisitionAndWriteMs: Math.round(performance.now() - start),
          complaintFailure: data.complaintFailure,
        }),
      );
    } catch (e) {
      console.error(JSON.stringify({ label, error: safeError(e) }));
      process.exitCode = 1;
    }
  }
}
main().catch((e) => {
  console.error(safeError(e));
  process.exitCode = 1;
});
