import type { BBox, Coordinate } from "../contracts";

export type JsonObject = Record<string, unknown>;
export function object(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}
export function numeric(value: unknown) {
  if (typeof value === "number") return value;
  return typeof value === "string" &&
    /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())
    ? Number(value)
    : NaN;
}
export function coordinate(x: unknown, y: unknown): Coordinate | undefined {
  const lon = numeric(x),
    lat = numeric(y);
  if (Math.abs(lon) <= 180 && Math.abs(lat) <= 90) return [lon, lat];
}
export function inside([x, y]: Coordinate, [w, s, e, n]: BBox) {
  return w <= x && x <= e && s <= y && y <= n;
}
export function timestamp(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d(?::?\d\d)?)$/i.test(
      value,
    )
  )
    return;
  const date = new Date(
    value.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"),
  );
  if (
    Number.isFinite(date.getTime()) &&
    new Date(value.slice(0, 10) + "T00:00:00Z").toISOString().slice(0, 10) ===
      value.slice(0, 10)
  )
    return date.toISOString();
}
export type Transport = (
  url: string,
  init: RequestInit,
  timeout: number,
) => Promise<unknown>;
/** A provider's explicit pause applies to all acquisitions using the same source. */
export class ProviderBackoff extends Error {
  constructor(
    readonly status: 429 | 503,
    readonly retryAfterSeconds: number,
  ) {
    super("Provider requested a pause (HTTP " + status + ")");
  }
}

/** Retry-After accepts an integer number of seconds or an HTTP-date. */
export function retryAfterSeconds(
  header: string | null,
  now = Date.now(),
): number | undefined {
  if (!header) return;
  const value = header.trim();
  let delay: number;
  if (/^\d+$/.test(value)) {
    delay = Number(value);
  } else {
    // Date.parse also accepts strings like '1.5', which are invalid Retry-After values.
    if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*[, ]/i.test(value)) return;
    const deadline = Date.parse(value);
    if (!Number.isFinite(deadline)) return;
    delay = Math.ceil((deadline - now) / 1000);
  }
  return Math.max(1, Math.min(2147483647, delay));
}

export const jsonRequest: Transport = async (url, init, timeout) => {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
    headers: {
      "User-Agent": "BinSight/1.0 (+https://github.com/kr4sx/CitySight)",
      ...init.headers,
    },
  });
  const max = 12 * 1024 * 1024;
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > max
  ) {
    await response.body?.cancel();
    const delay = retryAfterSeconds(response.headers.get("retry-after"));
    if (
      response.status === 429 ||
      (response.status === 503 && delay !== undefined)
    ) {
      // A 429 without a usable Retry-After still needs a bounded shared pause.
      throw new ProviderBackoff(response.status, delay ?? 60);
    }
    throw new Error(
      "Provider response unavailable (HTTP " + response.status + ")",
    );
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error("Response exceeds limit");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    // Some parsers quote fragments of the upstream payload in their error messages.
    throw new Error("Invalid provider JSON");
  }
};
