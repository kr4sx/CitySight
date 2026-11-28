import type { BBox, UrbanDataset } from "@/lib/contracts";
import { matchingSnapshot, type StudyAreaSnapshot } from "@/lib/study-area";

type Failure = {
  status: "uncached" | "invalid" | "throttled" | "unavailable" | "superseded";
  bbox: BBox;
  reason: string;
  retryAfterSeconds?: number;
};
type Cached = { status: "cached"; snapshot: StudyAreaSnapshot };
type Fetch = typeof fetch;

function summary(data: UrbanDataset) {
  const observedKinds: Record<string, number> = {};
  for (const feature of data.features)
    observedKinds[feature.kind] = (observedKinds[feature.kind] ?? 0) + 1;
  return {
    areaLabel: data.areaLabel,
    features: data.features.length,
    observedKinds,
    streets: data.ways.length,
    sources: data.sources,
    caveats: data.warnings,
    generatedAt: data.generatedAt,
  };
}
export function snapshotSummary(s: StudyAreaSnapshot) {
  return {
    bbox: s.bbox,
    snapshotId: s.snapshotId,
    walkingAvailable: !!s.network,
    ...summary(s.dataset),
  };
}
async function failure(
  response: Response,
  bbox: BBox,
  lookup: boolean,
): Promise<Failure> {
  const json = await response.json().catch(() => null);
  const retry = json?.retryAfterSeconds ?? response.headers.get("Retry-After");
  return {
    bbox,
    status:
      response.status === 404 && lookup
        ? "uncached"
        : response.status === 400
          ? "invalid"
          : response.status === 429
            ? "throttled"
            : "unavailable",
    reason:
      typeof json?.error === "string"
        ? json.error.slice(0, 400)
        : "CitySight returned HTTP " + response.status,
    ...(retry != null && Number.isFinite(Number(retry))
      ? { retryAfterSeconds: Number(retry) }
      : {}),
  };
}
export async function readArea(
  bbox: BBox,
  signal: AbortSignal,
  request: Fetch = fetch,
): Promise<Cached | Failure> {
  const r = await request(
    "/api/areas/resolve?bbox=" + encodeURIComponent(bbox.join(",")),
    { cache: "no-store", signal, headers: { Accept: "application/json" } },
  );
  if (!r.ok) return failure(r, bbox, true);
  const snapshot = await r.json();
  if (!matchingSnapshot(snapshot, bbox))
    return {
      bbox,
      status: "unavailable",
      reason:
        "The returned observations do not belong to this genuine snapshot.",
    };
  return { status: "cached", snapshot };
}

/** Called exclusively for a confirmed acquisition. Never sends a provider request on any result except an authoritative cache miss. */
export async function readOrAcquire(
  bbox: BBox,
  signal: AbortSignal,
  stillCurrent: () => boolean,
  request: Fetch = fetch,
) {
  const existing = await readArea(bbox, signal, request);
  if (existing.status !== "uncached") return existing;
  signal.throwIfAborted();
  if (!stillCurrent())
    return {
      bbox,
      status: "superseded",
      reason: "The workspace changed before acquisition began.",
    } as const;
  const prepared = await request(
    "/api/areas/prepare?bbox=" + encodeURIComponent(bbox.join(",")),
    {
      method: "POST",
      signal,
      headers: {
        "x-citysight-area-action": "initial",
        "x-citysight-complete-sources": "required",
      },
    },
  );
  if (!prepared.ok) return failure(prepared, bbox, false);
  if ((await prepared.json())?.ready !== true)
    return {
      bbox,
      status: "unavailable",
      reason: "Acquisition did not return a ready snapshot.",
    } as const;
  // The provider request may already have completed if the user cancelled or moved to a new area.
  signal.throwIfAborted();
  if (!stillCurrent())
    return {
      bbox,
      status: "superseded",
      reason:
        "The workspace changed during acquisition. Check the cache before retrying.",
    } as const;
  const result = await readArea(bbox, signal, request);
  if (
    result.status === "cached" &&
    !["osm", "traffy"].every((id) =>
      result.snapshot.dataset.sources.some(
        (s) => s.id === id && s.status !== "unavailable" && s.fetchedAt,
      ),
    )
  )
    return {
      bbox,
      status: "unavailable",
      reason:
        "Both source observations are required for the requested acquisition. The workspace has not switched.",
    } as const;
  return result;
}
