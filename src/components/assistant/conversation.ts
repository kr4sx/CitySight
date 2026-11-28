import type { AssistantEvent as StreamEvent } from "@/lib/assistant/protocol";
import { requiresConfirmation } from "@/lib/assistant/permissions";

export type Data = Record<string, unknown>;

export function object(value: unknown): Data {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Data) : {};
}

const important = [
  "status",
  "reason",
  "areaLabel",
  "snapshotId",
  "bbox",
  "metrics",
  "baseline",
  "counts",
  "costs",
  "plan",
  "phase",
  "rows",
  "steps",
  "feasible",
  "issues",
  "warnings",
  "sources",
  "path",
];

// Preserve summary fields before truncating large result lists for model context.
export function compactResult(value: unknown): Data {
  function limit(input: unknown, depth: number, listLimit: number): unknown {
    if (input == null || typeof input === "boolean" || typeof input === "number") return input;
    if (typeof input === "string") return input.slice(0, 380);
    if (depth === 0) return undefined;
    if (Array.isArray(input)) return input.slice(0, listLimit).map((entry) => limit(entry, depth - 1, listLimit));
    const obj = object(input);
    const keys = [...new Set([...important.filter((k) => k in obj), ...Object.keys(obj)])].slice(0, 32);
    return Object.fromEntries(keys.map((k) => [k, limit(obj[k], depth - 1, listLimit)]));
  }
  const source = Array.isArray(value) ? { items: value } : object(value);
  const bytes = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj)).length;
  for (const limitList of [10, 5, 2]) {
    const out = limit(source, 4, limitList) as Data;
    if (bytes(out) < 5400) return out;
  }
  const out: Data = { abridged: true };
  for (const [key, v] of Object.entries(limit(source, 3, 2) as Data)) {
    if (bytes({ ...out, [key]: v }) < 5400) out[key] = v;
  }
  return out;
}

async function readTurn(payload: Data, signal: AbortSignal, report: (e: StreamEvent) => void) {
  const response = await fetch("/api/assistant/turn", {
    method: "POST",
    credentials: "same-origin",
    signal,
    headers: { "content-type": "application/json", "x-citysight-assistant": "turn" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = typeof body?.error === "string" ? body.error : body?.error?.message;
    throw new Error(
      typeof message === "string" ? message.slice(0, 420) : `Assistant request failed (HTTP ${response.status}).`,
    );
  }
  if (!response.body) throw new Error("The assistant returned an empty response.");
  const stream = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = "",
    total = 0;
  let outcome: Extract<StreamEvent, { type: "done" | "tool" }> | undefined;
  const processLine = (line: string) => {
    if (!line.trim()) return;
    const entry = JSON.parse(line);
    if (outcome || !entry || typeof entry.type !== "string") throw new Error("Invalid assistant event sequence.");
    if (entry.type === "error")
      throw new Error(
        typeof entry.message === "string"
          ? entry.message.slice(0, 420)
          : "The assistant could not complete this request.",
      );
    if (
      (entry.type === "progress" && typeof entry.message === "string") ||
      (entry.type === "text" && typeof entry.delta === "string")
    )
      return report(entry);
    if (
      (entry.type === "done" && typeof entry.message === "string" && ["model", "fallback"].includes(entry.mode)) ||
      (entry.type === "tool" &&
        typeof entry.name === "string" &&
        typeof entry.continuation === "string" &&
        entry.args &&
        typeof entry.args === "object" &&
        !Array.isArray(entry.args) &&
        typeof entry.requiresConfirmation === "boolean")
    ) {
      outcome = entry;
      return;
    }
    throw new Error("The assistant returned an unsupported response.");
  };
  try {
    while (true) {
      const chunk = await stream.read();
      if (chunk.done) break;
      total += chunk.value.byteLength;
      if (total > 100_000) throw new Error("Assistant response exceeded the size limit.");
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) processLine(line);
    }
    processLine(buffer + decoder.decode());
  } finally {
    await stream.cancel().catch(() => {});
    stream.releaseLock();
  }
  if (!outcome) throw new Error("The connection ended before the assistant finished.");
  return outcome;
}

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, entry) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)))
      : entry,
  );

function sameWorkspace(a: Data, b: Data) {
  return ["page", "snapshotId", "bbox", "selectedScenarioId", "editSeq"].every(
    (key) => canonical(a[key]) === canonical(b[key]),
  );
}

export interface ConversationHandlers {
  context(): Data;
  event(event: Extract<StreamEvent, { type: "text" | "progress" }>): void;
  confirm(name: string, args: Data): Promise<boolean>;
  execute(name: string, args: Data, signal: AbortSignal): Promise<unknown>;
  result(name: string, data: Data, ok: boolean): void;
}

export async function converse(
  message: string,
  history: { role: "assistant" | "user"; content: string }[],
  signal: AbortSignal,
  handlers: ConversationHandlers,
) {
  let payload: Data = { message, history, context: handlers.context() };
  let grant: string | null = null,
    approved = false;
  for (let round = 0; round < 24; round++) {
    signal.throwIfAborted();
    const event = await readTurn(payload, signal, (e) => {
      if (e.type === "progress" || e.type === "text") handlers.event(e);
    });
    if (event.type === "done") return event;
    if (!sameWorkspace(object(payload.context), handlers.context()))
      throw new Error(
        "The workspace changed while the assistant was planning. Review the current area and settings, then resend your request.",
      );
    const { name, args, continuation } = event;
    const key = name + "\n" + canonical(args);
    if (event.requiresConfirmation) {
      grant = null;
      approved = false;
      const original = handlers.context();
      approved = await handlers.confirm(name, args);
      signal.throwIfAborted();
      const now = handlers.context();
      if (!sameWorkspace(original, now))
        throw new Error("The dashboard changed during confirmation. Please review the action again.");
      grant = key;
      payload = { continuation, decision: approved ? "confirm" : "cancel", context: now };
      continue;
    }
    if ((grant !== null && (!approved || key !== grant)) || (requiresConfirmation(name, args) && key !== grant)) {
      throw new Error("This action requires your confirmation for these exact parameters. No action was taken.");
    }
    grant = null;
    approved = false;
    let result: Data;
    try {
      const raw = await handlers.execute(name, args, signal);
      signal.throwIfAborted();
      const data = compactResult(raw);
      const ok = !(
        (name !== "area_check" && data.status === "uncached") ||
        ["invalid", "unavailable", "throttled", "superseded", "error"].includes(String(data.status)) ||
        data.ok === false
      );
      handlers.result(name, data, ok);
      result = ok
        ? { ok: true, data }
        : {
            ok: false,
            error:
              typeof data.reason === "string"
                ? data.reason
                : `The dashboard returned ${String(data.status ?? "an error")}.`,
            data,
          };
    } catch (error) {
      signal.throwIfAborted();
      const reason =
        error instanceof Error ? error.message.slice(0, 350) : "The dashboard could not complete that operation.";
      handlers.result(name, { reason }, false);
      result = { ok: false, error: reason };
    }
    payload = { continuation, result, context: handlers.context() };
  }
  throw new Error("This request reached the assistant’s step limit. Completed actions are listed above.");
}
