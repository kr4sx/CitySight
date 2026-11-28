/** Maximum lifetime of one multi-step conversation turn, including user approval and external acquisition. */
export const MAX_TURN_MS = 10 * 60_000;

/** Browser and route communicate one validated dashboard action at a time. */
export type AssistantEvent =
  | { type: "progress"; message: string }
  | { type: "text"; delta: string }
  | {
      type: "tool";
      name: string;
      args: Record<string, unknown>;
      continuation: string;
      requiresConfirmation: boolean;
    }
  | { type: "done"; message: string; mode: "model" | "fallback" }
  | { type: "error"; message: string };
export type AssistantResult =
  { ok: true; data: unknown } | { ok: false; error: string; data?: unknown };
export type AssistantMessage = { role: "user" | "assistant"; content: string };
export type AssistantTurnRequest =
  | {
      message: string;
      context: Record<string, unknown>;
      history?: AssistantMessage[];
    }
  | {
      continuation: string;
      context: Record<string, unknown>;
      result: AssistantResult;
    }
  | {
      continuation: string;
      context: Record<string, unknown>;
      decision: "confirm" | "cancel";
    };
