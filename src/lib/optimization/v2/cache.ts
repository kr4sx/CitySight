import { createHash } from "node:crypto";
import type { UrbanDataset } from "../../contracts";
import type { DemandSurface, SurfaceOptions } from "./contracts";
import { Work } from "../spatial";
import { surface } from "./surface";

// Keep independently decoded surfaces so a caller cannot mutate another request's result.
const entries = new Map<string, { bytes: Buffer; kernelVisits: number }>();
const maxBytes = 8 * 1024 * 1024;
let retainedBytes = 0;
export function cachedSurface(
  dataset: UrbanDataset,
  options: SurfaceOptions | undefined,
  work: Work,
): DemandSurface {
  const key = createHash("sha256")
    .update(JSON.stringify([dataset, options ?? {}]))
    .digest("hex");
  const previous = entries.get(key);
  if (previous) {
    work.add("kernel", previous.kernelVisits);
    return JSON.parse(previous.bytes.toString("utf8"));
  }
  const before = work.kernelVisits,
    result = surface(dataset, options, work);
  const bytes = Buffer.from(JSON.stringify(result));
  if (bytes.length <= maxBytes / 2) {
    while (entries.size >= 24 || retainedBytes + bytes.length > maxBytes) {
      const oldest = entries.keys().next().value!;
      retainedBytes -= entries.get(oldest)!.bytes.length;
      entries.delete(oldest);
    }
    entries.set(key, { bytes, kernelVisits: work.kernelVisits - before });
    retainedBytes += bytes.length;
  }
  return result;
}
