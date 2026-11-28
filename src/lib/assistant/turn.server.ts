import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  AccountingDenied,
  assistantClientBucket,
  consumeContinuation,
  finishWork,
  reserveWork,
} from "./accounting.server";
import { answerText, decide, readText } from "./model.server";
import { requiresConfirmation } from "./permissions";
import { acquisitionRequested, comparisonRequest, standaloneGeneration } from "./workflows";
import { validateTool } from "./registry";
import {
  contextScope,
  MAX_ACTIONS,
  MAX_MODEL_CALLS,
  MAX_TURN_MS,
  openTicket,
  sessionFor,
  signTicket,
  TurnError,
  type Ticket,
  type Turn,
} from "./turn-state.server";
import type { AssistantEvent, AssistantResult } from "./protocol";

const data = z.record(z.string(), z.unknown());
const initial = z.strictObject({
  message: z.string().trim().min(1).max(1500),
  history: z
    .array(
      z.strictObject({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(512),
      }),
    )
    .max(6)
    .optional(),
  context: data,
});
const receipt = z.strictObject({
  continuation: z.string().min(1).max(48060),
  result: z.discriminatedUnion("ok", [
    z.strictObject({ ok: z.literal(true), data: z.unknown() }),
    z.strictObject({
      ok: z.literal(false),
      error: z.string().min(1).max(500),
      data: z.unknown().optional(),
    }),
  ]),
  context: data,
});
const approval = z.strictObject({
  continuation: z.string().min(1).max(48060),
  decision: z.enum(["confirm", "cancel"]),
  context: data,
});
const envelope = z.union([initial, receipt, approval]);
const jsonSize = (data: unknown) => Buffer.byteLength(JSON.stringify(data));
const fallback =
  "The OpenAI planner is unavailable. You can select a genuine study area in Overview, change demand in Analysis, and run or evaluate a layout in Optimisation. Saved scenarios and reports remain available.";
const object = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

function collectCoordinates(
  value: unknown,
  list: number[][],
  depth = 0,
  key = "",
) {
  if (!value || depth > 7 || list.length >= 72) return;
  if (Array.isArray(value)) {
    if (
      /^(bounds|bbox|extent|center|coordinate|coordinates|location|point|position)$/i.test(
        key,
      ) &&
      [2, 4].includes(value.length) &&
      value.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      if (
        !list.some(
          (x) => x.length === value.length && x.every((n, i) => n === value[i]),
        )
      )
        list.push(value as number[]);
    } else
      for (const item of value) collectCoordinates(item, list, depth + 1, key);
  } else if (typeof value === "object") {
    const row = object(value);
    if (typeof row.lon === "number" && typeof row.lat === "number")
      collectCoordinates([row.lon, row.lat], list, depth + 1, "point");
    for (const [k, v] of Object.entries(row))
      collectCoordinates(v, list, depth + 1, k);
  }
}

function checkGeography(
  args: Record<string, unknown>,
  turn: Turn,
  context: Record<string, unknown>,
) {
  const values = [
    args.bbox,
    args.coordinate,
    typeof args.lon === "number" && typeof args.lat === "number"
      ? [args.lon, args.lat]
      : null,
  ].filter(Array.isArray);
  if (!values.length) return;
  const known = turn.coordinates.slice();
  collectCoordinates(context, known);
  // Explicit numeric coordinates are allowed only as an ordered list, never inferred from a place name.
  const supplied =
    turn.message.match(
      /[-+]?\d+(?:\.\d+)?(?:\s*[,;\s]\s*[-+]?\d+(?:\.\d+)?){1,3}/g,
    ) ?? [];
  for (const group of supplied)
    known.push((group.match(/[-+]?\d+(?:\.\d+)?/g) ?? []).map(Number));
  if (
    values.some(
      (v) =>
        !known.some(
          (k) => k.length === v.length && k.every((n, i) => n === v[i]),
        ),
    )
  )
    throw new TurnError(
      400,
      "Those coordinates were not supplied or returned by a CitySight location or planning tool. Use a verified location first.",
    );
}
function traceResult(
  turn: Turn,
  action: Ticket["action"],
  result: AssistantResult,
) {
  if (result.ok) {
    // Most recent evidence takes priority when a turn inspects several inventories.
    const fresh: number[][] = [];
    collectCoordinates(result.data, fresh);
    turn.coordinates = [...fresh, ...turn.coordinates].slice(0, 72);
  }
  const source = result.ok
    ? result.data
    : { error: result.error, data: result.data };
  const text = JSON.stringify(source);
  const summary =
    text.length <= 2700
      ? text
      : text.slice(0, 2600) + " … [bounded dashboard result]";
  const evaluationSummary = result.ok ? describeReceipt(action.name, object(result.data)) : undefined;
  turn.trace.push({
    ...action,
    ok: result.ok,
    output: summary,
    evaluationSummary,
  });
}
/** Numeric fields come from the returned dashboard evaluation, before truncating lists for the model. */
function describeEvaluation(result: Record<string, unknown>) {
  const facts: string[] = [];
  function percentage(value: unknown, label: string) {
    if (
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 100
    )
      facts.push(label + " " + String(value) + "%.");
  }
  percentage(object(result.baseline).coveragePct, "The mapped baseline covers");
  percentage(object(result.metrics).coveragePct, "Modelled coverage is");
  const cost = object(result.costs).totalTHB;
  if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0)
    facts.push("Evaluated expenditure is THB " + String(cost) + ".");
  const counts = object(result.counts);
  if (
    ["install", "retain", "relocate"].every(
      (k) => Number.isSafeInteger(counts[k]) && Number(counts[k]) >= 0,
    )
  )
    facts.push(
      "The evaluated layout includes " +
        counts.install +
        " new, " +
        counts.retain +
        " retained and " +
        counts.relocate +
        " relocated bins.",
    );
  const target = object(object(result.plan).target);
  percentage(target.requestedPct, "The requested target is");
  percentage(target.upperBoundPct, "The screened-site coverage upper bound is");
  if (target.status === "met")
    facts.push("The evaluated feasible layout reaches the target.");
  if (target.status === "heuristic_shortfall")
    facts.push(
      "The search stopped below the target. Whether another feasible layout reaches it remains unresolved.",
    );
  if (target.status === "infeasible_on_candidates") {
    const reasons: Record<string, string> = {
      site_union:
        "Even the union of eligible sites cannot cover the target demand.",
      budget_bound:
        "The installation lower bound exceeds what the budget permits.",
      installation_bound:
        "The installation lower bound exceeds the permitted installation count.",
    };
    if (
      typeof target.certificate === "string" &&
      Object.hasOwn(reasons, target.certificate)
    )
      facts.push(reasons[target.certificate]);
    if (target.fallbackMinimumCertified === true)
      facts.push(
        "The engine certified the minimum number of installations for its attainable fallback coverage.",
      );
  }
  if (result.feasible === false)
    facts.push("The submitted layout fails at least one feasibility check.");
  facts.push("Proposed sites require field verification.");
  return facts.join(" ");
}
function describeReceipt(name: string, data: Record<string, unknown>): string | undefined {
  if (name === "planner_generate" || name === "planner_evaluate") return describeEvaluation(data);
  if (name === "scenario_run_comparison" || name === "scenario_compare_saved") {
    const rows = Array.isArray(data.rows) ? data.rows.slice(0,3).map(object) : [];
    const summary = rows.filter(r => Number.isFinite(r.coveragePct) && Number.isFinite(r.costTHB))
      .map(r => String(r.name).slice(0,80) + " achieved " + r.coveragePct + "% modelled coverage at THB " + r.costTHB + ".");
    return summary.length ? summary.join(" ") : undefined;
  }
  if (name === "planner_priorities") {
    if (data.requestedPhaseAvailable === false)
      return "This plan requires coordinated moves. Use the evaluated joint phase before implementing a partial schedule.";
    const phase = object(data.phase);
    if (Number.isSafeInteger(phase.throughRank) && Number.isFinite(phase.spentTHB) && Number.isFinite(phase.coveragePct))
      return "Through installation rank " + phase.throughRank + ", the evaluated phase costs THB " + phase.spentTHB +
        " and covers " + phase.coveragePct + "% of modelled demand. The installation table identifies the sites and their field checks.";
  }
  if (["area_check","area_select_cached","area_acquire"].includes(name) && Number.isSafeInteger(data.features) && Number.isSafeInteger(data.streets))
    return "This Bangkok study rectangle contains " + data.features + " stored observations and " + data.streets +
      " street geometries. The result card gives the source counts, attribution and retrieval times.";
  return undefined;
}
function groundedSummary(turn: Turn) {
  const last = turn.trace.at(-1);
  if (!last) return "No dashboard action has been executed.";
  if (!last.ok)
    return "The last dashboard operation could not be completed. Its result card shows the cause. Earlier completed changes are still available.";
  for (const step of turn.trace.slice().reverse()) {
    if (!step.ok) break;
    if (step.evaluationSummary) return step.evaluationSummary;
    if (!["planner_inspect","planner_display","planner_select","scenario_save","scenario_report","area_inspect","area_sources"].includes(step.name)) break;
  }
  return "The completed dashboard actions and their returned results are shown above.";
}
type Send = (event: AssistantEvent) => void;
function done(send: Send, message: string, mode: "model" | "fallback") {
  for (const sentence of message.match(/[^.!?]+[.!?]+(?:\s+|$)|.+$/g) ?? [
    message,
  ])
    send({ type: "text", delta: sentence });
  send({ type: "done", message, mode });
}
const common = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
function fail(error: unknown) {
  if (error instanceof TurnError || error instanceof AccountingDenied)
    return Response.json(
      { error: error.message },
      { status: error.status, headers: common },
    );
  return Response.json(
    { error: "The planning assistant is temporarily unavailable." },
    { status: 503, headers: common },
  );
}

export async function handleTurn(request: Request): Promise<Response> {
  try {
    if (
      request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("x-citysight-assistant") !== "turn" ||
      request.headers.get("sec-fetch-site") === "cross-site"
    )
      throw new TurnError(
        403,
        "Open the assistant in CitySight to make this request.",
      );
    if (
      request.headers
        .get("content-type")
        ?.split(";")[0]
        ?.trim()
        .toLowerCase() !== "application/json"
    )
      throw new TurnError(415, "Send a JSON planning request.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(
        await readText(
          request,
          64_000,
          AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
        ),
      );
    } catch (e) {
      throw new TurnError(
        e instanceof RangeError ? 413 : 400,
        "The assistant request is invalid or too large.",
      );
    }
    const valid = envelope.safeParse(parsed);
    if (!valid.success)
      throw new TurnError(400, "The assistant request is invalid.");
    const input = valid.data;
    if (
      jsonSize(input.context) > 6144 ||
      ("result" in input && jsonSize(input.result) > 6400)
    )
      throw new TurnError(413, "The dashboard context or result is too large.");
    if (!("continuation" in input) && !process.env.OPENAI_API_KEY) {
      const records: AssistantEvent[] = [];
      done(
        (e) => records.push(e),
        fallback + " No dashboard action has been executed.",
        "fallback",
      );
      return new Response(
        records.map((e) => JSON.stringify(e) + "\n").join(""),
        {
          headers: {
            ...common,
            "Content-Type": "application/x-ndjson; charset=utf-8",
          },
        },
      );
    }
    const session = sessionFor(request, "continuation" in input);
    const clientId = assistantClientBucket(request);
    let ticket: Ticket | undefined, turn: Turn;
    if ("continuation" in input) {
      ticket = openTicket(input.continuation, session.id);
      if ((ticket.phase === "approval") !== "decision" in input)
        throw new TurnError(
          409,
          "This action requires its own confirmation or execution receipt.",
        );
      if (
        "decision" in input &&
        input.decision === "confirm" &&
        contextScope(input.context) !== ticket.scope
      )
        throw new TurnError(
          409,
          "The visible study area or scenario changed. Review the action again.",
        );
      await consumeContinuation(
        session.id,
        ticket.nonce,
        ticket.turn.expiresAt,
      );
      turn = ticket.turn;
      if ("result" in input) {
        if (!ticket.workId)
          throw new TurnError(409, "Missing verified work receipt.");
        await finishWork(ticket.workId);
        traceResult(turn, ticket.action, input.result);
      }
    } else {
      turn = {
        id: randomUUID(),
        expiresAt: Date.now() + MAX_TURN_MS,
        message: input.message,
        history: input.history ?? [],
        calls: 0,
        trace: [],
        coordinates: [],
      };
    }
    const headers = new Headers({
      ...common,
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
    });
    if (session.cookie) headers.set("Set-Cookie", session.cookie);
    const cancelled = new AbortController();
    const signal = AbortSignal.any([
      request.signal,
      cancelled.signal,
      AbortSignal.timeout(45_000),
    ]);
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send: Send = (event) => {
          signal.throwIfAborted();
          controller.enqueue(
            new TextEncoder().encode(JSON.stringify(event) + "\n"),
          );
        };
        const emitTool = async (
          action: Ticket["action"],
          confirmed: boolean,
        ) => {
          const confirm =
            requiresConfirmation(action.name, action.args) && !confirmed;
          const workId = confirm ? undefined : randomUUID();
          const token = signTicket({
            session: session.id,
            turn,
            phase: confirm ? "approval" : "execution",
            scope: contextScope(input.context),
            action,
            workId,
          });
          if (workId) {
            const units =
              action.name === "scenario_run_comparison"
                ? 3
                : action.name === "area_acquire"
                  ? 2
                  : 1;
            await reserveWork({
              sessionId: session.id,
              clientId,
              turnId: turn.id,
              requestId: workId,
              units,
            });
          }
          send({
            type: "tool",
            ...action,
            continuation: token,
            requiresConfirmation: confirm,
          });
        };
        try {
          if (ticket && "decision" in input) {
            if (input.decision === "cancel") {
              done(
                send,
                "The proposed action was cancelled. Previously completed actions remain on the dashboard.",
                "model",
              );
              return;
            }
            const args = validateTool(ticket.action.name, ticket.action.args);
            await emitTool({ name: ticket.action.name, args }, true);
            return;
          }
          if (
            turn.calls < MAX_MODEL_CALLS &&
            turn.trace.length < MAX_ACTIONS &&
            Date.now() < turn.expiresAt
          ) {
            if ("result" in input && input.result.ok && ticket) {
              const operation = ticket.action.name;
              if (operation === "area_check" && object(input.result.data).status === "uncached" && acquisitionRequested(turn.message)) {
                const args=validateTool("area_acquire", {bbox:ticket.action.args.bbox});
                await emitTool({name:"area_acquire",args},false);
                return;
              }
              const comparisonComplete = operation === "scenario_run_comparison" && comparisonRequest(turn.message)
                && !/\b(report|export|download|print|restore|load|select|paint)\b/i.test(turn.message);
              const generationComplete = operation === "planner_generate" && standaloneGeneration(turn.message);
              const reportExported = operation === "scenario_report" && object(input.result.data).downloadRequested === true
                && /\bcsv\b/i.test(turn.message) && !/\b(both|all formats|multiple|also export|each|then|pdf)\b/i.test(turn.message);
              if (comparisonComplete || generationComplete || reportExported) { done(send,groundedSummary(turn),"model"); return; }
            }
            if (!process.env.OPENAI_API_KEY) {
              done(send, fallback + " " + groundedSummary(turn), "fallback");
              return;
            }
            send({
              type: "progress",
              message: "Selecting the next planning step.",
            });
            turn.calls++;
            const decision = await decide(
              turn,
              input.context,
              session.id,
              clientId,
              signal,
            );
            if (decision.type === "finish") {
              const message =
                decision.answer === "complete"
                  ? groundedSummary(turn)
                  : answerText(decision.answer);
              done(send, message, "model");
              return;
            }
            // The visible inventory mode and revision come from the mounted editor.
            // Leaving an already active mode alone cannot discard any moved bins.
            if (decision.name === "planner_settings" && decision.args.mode === input.context.plannerMode)
              decision.args.mode = null;
            checkGeography(decision.args, turn, input.context);
            // Immutable acquisitions, saved plans and downloads must never be
            // repeated merely because the model asks for the same action twice.
            if (["area_acquire","scenario_save","scenario_run_comparison","scenario_delete","scenario_overwrite","scenario_report","classic_save"].includes(decision.name)) {
              const duplicate = turn.trace.find(step => step.ok && step.name === decision.name &&
                JSON.stringify(step.args) === JSON.stringify(decision.args));
              if (duplicate) { done(send, duplicate.evaluationSummary ?? "This action already completed in this turn. Its receipt is shown above.", "model"); return; }
            }
            const last = turn.trace.at(-1);
            if (
              last &&
              !last.ok &&
              last.name === decision.name &&
              JSON.stringify(last.args) === JSON.stringify(decision.args)
            ) {
              done(
                send,
                "This operation already returned an error under these settings. Review its result before retrying.",
                "model",
              );
              return;
            }
            await emitTool({ name: decision.name, args: decision.args }, false);
            return;
          }
          done(
            send,
            "The bounded planning turn has ended. " + groundedSummary(turn),
            "model",
          );
        } catch (error) {
          if (!signal.aborted)
            done(
              send,
              error instanceof AccountingDenied || error instanceof TurnError
                ? error.message + " " + groundedSummary(turn)
                : fallback + " " + groundedSummary(turn),
              "fallback",
            );
        } finally {
          if (!cancelled.signal.aborted) controller.close();
        }
      },
      cancel() {
        cancelled.abort();
      },
    });
    return new Response(stream, { headers });
  } catch (error) {
    return fail(error);
  }
}
