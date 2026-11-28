import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { rpc } from "../data/store.server";

const reasons = {
  replay: [409, "This assistant action was already used. Start a new request."],
  expired: [409, "This action expired. Review a fresh proposal."],
  invalid: [400, "The assistant request exceeds its supported bounds."],
  missing: [503, "The assistant's usage receipt could not be verified."],
  budget: [429, "The shared assistant spending allowance cannot cover another request."],
  lifetime_calls: [429, "The demonstration's model-call allowance has been reached."],
  rate: [429, "The assistant request limit has been reached. Try again later."],
  concurrency: [429, "The assistant has work in progress. Try again later."],
  work_limit: [429, "The assistant's computation allowance is in use. Try again later."],
  turn_limit: [429, "This request reached its step limit. Review the current results."],
  pricing_review: [503, "The assistant is paused pending a usage review."],
  store_unavailable: [503, "The assistant's usage ledger is unavailable. Paid requests are paused."],
} as const;
type Reason = keyof typeof reasons;

export class AccountingDenied extends Error {
  readonly status: number;
  constructor(readonly reason: Reason) {
    super(reasons[reason][1]);
    this.status = reasons[reason][0];
  }
}

async function authorised(name: string, params: Record<string, unknown>) {
  let reply: unknown;
  try { reply = await rpc<unknown>(name, params); }
  catch { throw new AccountingDenied("store_unavailable"); }
  if (reply && typeof reply === "object" && "ok" in reply && reply.ok === true) return;
  if (reply && typeof reply === "object" && "reason" in reply && typeof reply.reason === "string" && Object.hasOwn(reasons,reply.reason))
    throw new AccountingDenied(reply.reason as Reason);
  throw new AccountingDenied("store_unavailable");
}

/** Only the server-derived HMAC reaches PostgreSQL. Non-Vercel requests share one bucket. */
export function assistantClientBucket(request: Request): string {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new AccountingDenied("store_unavailable");
  const ip = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() : null;
  return createHmac("sha256", secret).update("citysight-assistant/client/v1\0").update(ip && isIP(ip) ? ip : "shared").digest("hex");
}

interface Operation {
  sessionId: string;
  clientId: string;
  requestId: string;
  turnId?: string;
}

function ids(input: Operation) {
  return { p_session: input.sessionId, p_client: input.clientId, p_turn: input.turnId ?? input.requestId, p_request: input.requestId };
}

export async function reserveCall(input: Operation & { maxInputTokens: number; maxOutputTokens: number }) {
  await authorised("citysight_assistant_reserve", { ...ids(input), p_kind:"call", p_input:input.maxInputTokens,
    p_output:input.maxOutputTokens, p_units:1 });
  return { reservationId: input.requestId };
}

/** Unknown/ambiguous usage keeps the full hold, including if this RPC itself fails. */
export async function settleCall(input: { reservationId: string; inputTokens?: number | null; outputTokens?: number | null }) {
  const count = (n: number | null | undefined) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
  await authorised("citysight_assistant_finish", { p_kind:"call", p_request:input.reservationId,
    p_input:count(input.inputTokens), p_output:count(input.outputTokens) });
}

/** A changed model or service tier invalidates the published tariff. */
export async function flagPricingMismatch(reservationId: string) {
  await authorised("citysight_assistant_finish", { p_kind:"pricing_review", p_request:reservationId, p_input:null, p_output:null });
}

export async function reserveWork(input: Operation & {units: number}) {
  await authorised("citysight_assistant_reserve", { ...ids(input), p_kind:"work", p_input:0, p_output:0, p_units:input.units });
}
export async function finishWork(requestId: string) {
  await authorised("citysight_assistant_finish", { p_kind:"work", p_request:requestId, p_input:null, p_output:null });
}
export async function consumeContinuation(sessionId: string,id: string,expiresAt: number) {
  if (!Number.isFinite(new Date(expiresAt).getTime())) throw new AccountingDenied("expired");
  await authorised("citysight_assistant_consume", { p_session:sessionId, p_action:id, p_expires:new Date(expiresAt).toISOString() });
}
