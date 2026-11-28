import { apiUrl } from "./config";

/** A failed API call with an actionable message. `status` is 0 for network failure. */
export class ApiFailure extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiFailure";
  }
}
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body?.error === "string" && body.error) return body.error;
  } catch {
    /* non-JSON body (e.g. 405) */
  }
  return `HTTP ${res.status}`;
}

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { signal, cache: "no-store", headers: { Accept: "application/json" } });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new ApiFailure("Network request failed. Check your connection and retry.", 0);
  }
  if (!res.ok) throw new ApiFailure(await readError(res), res.status);
  return (await res.json()) as T;
}

export async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      method: "POST",
      signal,
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new ApiFailure("Network request failed. Check your connection and retry.", 0);
  }
  if (!res.ok) {
    const msg = await readError(res);
    const prefix = res.status === 413 ? "Request exceeds engine capacity: " : res.status >= 500 ? "Engine error: " : "Request rejected: ";
    throw new ApiFailure(prefix + msg, res.status);
  }
  return (await res.json()) as T;
}

export function describeError(e: unknown): string {
  if (e instanceof ApiFailure) return e.message;
  if (e instanceof Error) return e.message;
  return "Unexpected error";
}
