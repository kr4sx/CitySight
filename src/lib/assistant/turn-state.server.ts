import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { AssistantMessage } from "./protocol";

export const MAX_TURN_MS = 10 * 60_000;
export const MAX_MODEL_CALLS = 8;
export const MAX_ACTIONS = 7;
export const MAX_INPUT_TOKENS = 32768;
export const MAX_OUTPUT_TOKENS = 450;
const cookieName = "citysight_assistant_session";
type Action = { name: string; args: Record<string, unknown> };
export interface Trace extends Action {
  ok: boolean;
  output: string;
  evaluationSummary?: string;
}
export interface Turn {
  id: string;
  expiresAt: number;
  message: string;
  history: AssistantMessage[];
  calls: number;
  trace: Trace[];
  tools: string[];
  coordinates: number[][];
}
export interface Ticket {
  session: string;
  nonce: string;
  turn: Turn;
  action: Action;
  phase: "approval" | "execution";
  scope: string;
  workId?: string;
}
export class TurnError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
function mac(scope: string, input: string) {
  const secret = process.env.ASSISTANT_SIGNING_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32)
    throw new TurnError(503, "Assistant session signing is unavailable.");
  return createHmac("sha256", secret)
    .update("citysight-assistant-v1:" + scope + "\0")
    .update(input)
    .digest("base64url");
}
function equalMac(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function sessionFor(request: Request, existing: boolean) {
  const header = request.headers.get("cookie") || "";
  const cookie = header
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  if (cookie) {
    const [id, sig, ...rest] = cookie.split(".");
    if (
      id &&
      sig &&
      !rest.length &&
      /^[a-f0-9-]{36}$/.test(id) &&
      equalMac(mac("session", id), sig)
    )
      return { id };
  }
  if (existing)
    throw new TurnError(
      409,
      "This action belongs to a different or expired browser session. Start a new turn.",
    );
  const id = randomUUID(),
    secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return {
    id,
    cookie:
      cookieName +
      "=" +
      id +
      "." +
      mac("session", id) +
      "; HttpOnly; SameSite=Strict; Path=/api/assistant; Max-Age=43200" +
      secure,
  };
}
export function signTicket(ticket: Omit<Ticket, "nonce">) {
  const text = Buffer.from(
    JSON.stringify({ ...ticket, nonce: randomUUID() }),
  ).toString("base64url");
  if (text.length > 48_000)
    throw new TurnError(
      413,
      "The planning conversation is full. Start a new turn using the current dashboard.",
    );
  return text + "." + mac("ticket", text);
}
export function openTicket(
  token: string,
  session: string,
  now = Date.now(),
): Ticket {
  if (token.length > 48_060)
    throw new TurnError(413, "The action is too large.");
  const [text, sig, ...rest] = token.split(".");
  if (!text || !sig || rest.length || !equalMac(mac("ticket", text), sig))
    throw new TurnError(
      409,
      "This planning action could not be verified. Start a new turn.",
    );
  const ticket = JSON.parse(
    Buffer.from(text, "base64url").toString(),
  ) as Ticket;
  if (ticket.session !== session || ticket.turn.expiresAt <= now)
    throw new TurnError(
      409,
      "This planning action expired or belongs to a different session. Start a new turn.",
    );
  return ticket;
}
export function contextScope(context: Record<string, unknown>) {
  return JSON.stringify([
    context.snapshotId ?? null,
    context.selectedScenarioId ?? null,
    context.page ?? null,
    context.bbox ?? null,
  ]);
}
