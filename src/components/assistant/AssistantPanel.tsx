"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { MAX_TURN_MS } from "@/lib/assistant/protocol";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUp, ChevronRight, Compass, MapPin, MessageSquare, Square, X } from "lucide-react";
import { useAppState } from "../state/AppState";
import { assistantToolRoute, executeAssistantTool } from "./bus";
import { converse, object, type Data } from "./conversation";
import ResultCard, { Evidence, toolLabel, type Activity } from "./ResultCard";
import styles from "./panel.module.css";

interface Turn {
  id: string;
  user: string;
  answer: string;
  steps: Activity[];
  state: "running" | "done" | "stopped" | "failed";
  status: string;
  fallback: boolean;
}
const examples = [
  "What data is available for this area?",
  "Optimise placement within a budget of 200,000 baht.",
  "Compare straight-line and walking coverage.",
];
const further = [
  "Which sites should be installed first?",
  "Explain the limits of this result.",
  "Prepare a report for this scenario.",
];
const key = "citysight.assistant.thread.v1";
function restore(): Turn[] {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw || raw.length > 160000) return [];
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored)) return [];
    return stored
      .filter(
        (v): v is Turn =>
          v &&
          typeof v.id === "string" &&
          typeof v.user === "string" &&
          typeof v.answer === "string" &&
          typeof v.status === "string" &&
          Array.isArray(v.steps) &&
          v.steps.every(
            (s: Activity) =>
              s && typeof s.name === "string" && typeof s.ok === "boolean" && s.data && typeof s.data === "object",
          ),
      )
      .slice(-6)
      .map((t) =>
        t.state === "running"
          ? {
              ...t,
              state: "stopped",
              status: "Interrupted on reload. Completed dashboard actions are listed below.",
            }
          : t,
      );
  } catch {
    return [];
  }
}
function saveRecent(turns: Turn[]) {
  const recent = turns.slice(-6);
  let raw = JSON.stringify(recent);
  while (raw.length > 155000 && recent.length > 1) {
    recent.shift();
    raw = JSON.stringify(recent);
  }
  if (raw.length > 155000 && recent[0])
    raw = JSON.stringify([
      { ...recent[0], answer: recent[0].answer.slice(0, 8000), steps: recent[0].steps.slice(-8) },
    ]);
  try {
    sessionStorage.setItem(key, raw);
  } catch {}
}
async function waitForRoute(path: string, signal: AbortSignal) {
  const deadline = Date.now() + 20000;
  while (window.location.pathname + window.location.search !== path) {
    signal.throwIfAborted();
    if (Date.now() > deadline)
      throw new Error("The requested dashboard page did not open. Retry from the dashboard.");
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}
export default function AssistantPanel() {
  const { data, bbox, snapshotId, selectedScenarioId, scenarios } = useAppState();
  const page = usePathname(),
    router = useRouter();
  const selected = scenarios.find((s) => s.id === selectedScenarioId);
  const context = useRef<Data>({});
  context.current = {
    page,
    area: data?.areaLabel ?? null,
    bbox,
    snapshotId,
    mode: data?.mode ?? null,
    selectedScenarioId,
    selectedScenarioName: selected?.name ?? null,
  };
  const [open, setOpen] = useState(false),
    [slot, setSlot] = useState<HTMLElement | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]),
    [input, setInput] = useState(""),
    [pending, setPending] = useState<{ name: string; args: Data } | null>(null);
  const run = useRef<AbortController | null>(null),
    consent = useRef<((accepted: boolean) => void) | null>(null);
  const field = useRef<HTMLTextAreaElement>(null),
    launcher = useRef<HTMLButtonElement>(null),
    thread = useRef<HTMLDivElement>(null),
    pinned = useRef(true);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    setSlot(document.getElementById("assistant-workspace-slot"));
    setTurns(restore());
    setRestored(true);
    return () => {
      run.current?.abort();
      consent.current?.(false);
    };
  }, []);
  useEffect(() => {
    if (restored) saveRecent(turns);
  }, [turns, restored]);
  useEffect(() => {
    if (open) {
      field.current?.focus({ preventScroll: true });
    }
  }, [open]);
  useEffect(() => {
    const el = thread.current;
    if (open && el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [turns, pending, open]);
  const running = !!run.current;
  const latest = turns.at(-1);
  function close() {
    setOpen(false);
    launcher.current?.focus({ preventScroll: true });
  }
  function answerConsent(accepted: boolean) {
    const resolve = consent.current;
    consent.current = null;
    setPending(null);
    resolve?.(accepted);
  }
  function cancel() {
    run.current?.abort();
    answerConsent(false);
  }
  async function submit(e?: FormEvent, suggestion?: string) {
    e?.preventDefault();
    const message = (suggestion ?? input).trim();
    if (!message || message.length > 1500 || run.current) return;
    const controller = new AbortController();
    run.current = controller;
    const id = crypto.randomUUID(),
      first: Turn = {
        id,
        user: message,
        answer: "",
        steps: [],
        state: "running",
        status: "Reading request",
        fallback: false,
      };
    pinned.current = true;
    setInput("");
    setTurns((prev) => [...prev.slice(-5), first]);
    const update = (fn: (t: Turn) => Turn) => setTurns((prev) => prev.map((t) => (t.id === id ? fn(t) : t)));
    const timer = setTimeout(
      () => controller.abort(new Error("The request timed out. Completed dashboard actions remain available.")),
      MAX_TURN_MS,
    );
    try {
      const history = turns
        .filter((t) => t.state === "done")
        .flatMap((t) => [
          { role: "user" as const, content: t.user.slice(0, 512) },
          { role: "assistant" as const, content: t.answer.slice(0, 512) },
        ])
        .slice(-6);
      const final = await converse(message, history, controller.signal, {
        context: () => ({
          ...context.current,
          page: window.location.pathname + window.location.search,
          plannerMode: document.querySelector("[data-assistant-mode]")?.getAttribute("data-assistant-mode") ?? null,
          editSeq:
            document.querySelector("[data-assistant-revision]")?.getAttribute("data-assistant-revision") ?? null,
        }),
        event: (event) =>
          update((t) =>
            event.type === "text" ? { ...t, answer: t.answer + event.delta } : { ...t, status: event.message },
          ),
        confirm: (name, args) =>
          new Promise((resolve) => {
            if (controller.signal.aborted) {
              resolve(false);
              return;
            }
            const aborted = () => answerConsent(false);
            controller.signal.addEventListener("abort", aborted, { once: true });
            consent.current = (decision) => {
              controller.signal.removeEventListener("abort", aborted);
              resolve(decision);
            };
            setPending({ name, args });
            update((t) => ({ ...t, status: "Waiting for your confirmation" }));
          }),
        execute: async (name, args, signal) => {
          const route = assistantToolRoute(name);
          update((t) => ({ ...t, status: toolLabel(name) }));
          if (route && window.location.pathname + window.location.search !== route) {
            router.push(route, { scroll: false });
            await waitForRoute(route, signal);
          }
          const result = await executeAssistantTool(name, args, signal);
          const output = object(result);
          const destination =
            name === "area_navigate"
              ? output.page
              : ["scenario_run_comparison", "scenario_compare_saved", "scenario_report"].includes(name)
                ? output.path
                : null;
          if (typeof destination === "string") await waitForRoute(destination, signal);
          return result;
        },
        result: (name, details, ok) => update((t) => ({ ...t, steps: [...t.steps, { name, data: details, ok }] })),
      });
      update((t) => ({
        ...t,
        answer: final.message,
        state: "done",
        status: "Complete",
        fallback: final.mode === "fallback",
      }));
    } catch (error) {
      const stopped = controller.signal.aborted;
      const explanation = stopped
        ? controller.signal.reason instanceof Error && controller.signal.reason.name !== "AbortError"
          ? controller.signal.reason.message
          : "Cancelled. Completed dashboard actions remain available."
        : error instanceof Error
          ? error.message
          : "The assistant could not connect. You can continue in the dashboard.";
      update((t) => ({ ...t, state: stopped ? "stopped" : "failed", status: explanation }));
    } finally {
      clearTimeout(timer);
      run.current = null;
      answerConsent(false);
    }
  }
  const navigation = () => close();
  const renderTurn = (turn: Turn) => (
    <>
      <div className="cs-assist-request">
        <span>You</span>
        <p>{turn.user}</p>
      </div>
      {turn.steps.map((s, i) => (
        <ResultCard key={i} step={s} onNavigate={navigation} />
      ))}
      {turn.answer && (
        <div className="cs-assist-answer">
          <strong>{turn.fallback ? "Dashboard guidance" : "Planning assistant"}</strong>
          <p>{turn.answer}</p>
        </div>
      )}
      {turn.state === "running" && (
        <p className="cs-assist-progress" role="status">
          <i aria-hidden="true" />
          {turn.status}
        </p>
      )}
      {(turn.state === "stopped" || turn.state === "failed") && (
        <p className="cs-assist-status" role="status">
          {turn.status}
        </p>
      )}
    </>
  );
  return (
    <>
      <button
        type="button"
        ref={launcher}
        className={styles.launch}
        aria-expanded={open}
        aria-controls="citysight-assistant-panel"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Compass size={16} aria-hidden="true" />
        Planning assistant{running && !open && <span className={styles.dot} />}
      </button>
      {open &&
        slot &&
        createPortal(
          <section
            id="citysight-assistant-panel"
            aria-label="Planning assistant"
            className={styles.panel}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                close();
              }
            }}
          >
            <header className="cs-assist-header">
              <div className="cs-assist-icon">
                <Compass size={22} />
              </div>
              <div className="cs-assist-heading">
                <h2>Planning assistant</h2>
                <div>
                  <MapPin size={12} />
                  <span>
                    {data?.areaLabel ?? "Study area pending"}
                    {selected?.name ? ` · ${selected.name}` : ""}
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Collapse planning assistant"
                className="cs-assist-close"
                onClick={close}
              >
                <X size={17} />
              </button>
            </header>
            <span className="sr-only" role="status">
              {latest?.state === "done" ? "Response ready. Dashboard results are in the conversation." : ""}
            </span>
            <div
              ref={thread}
              className="cs-assist-thread"
              onScroll={(e) => {
                const el = e.currentTarget;
                pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
              }}
            >
              {!latest ? (
                <div className="cs-assist-welcome">
                  <h3>What would you like to plan?</h3>
                  <p>Choose a study area, investigate demand or run a bin-placement scenario.</p>
                  <div className="cs-assist-presets">
                    {examples.map((s) => (
                      <button type="button" key={s} onClick={() => void submit(undefined, s)}>
                        {s}
                        <ChevronRight size={14} />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {turns.length > 1 && (
                    <details className="cs-assist-recent">
                      <summary>
                        <MessageSquare size={13} />
                        Earlier requests ({turns.length - 1})
                      </summary>
                      {turns.slice(0, -1).map((t) => (
                        <details key={t.id}>
                          <summary>{t.user}</summary>
                          {renderTurn(t)}
                        </details>
                      ))}
                    </details>
                  )}
                  {renderTurn(latest)}
                  {pending && (
                    <section className="cs-assist-consent" aria-label="Action confirmation">
                      <h3>Review this action</h3>
                      <strong>{toolLabel(pending.name)}</strong>
                      <p>
                        {pending.name === "area_acquire"
                          ? "This will request new data from external sources and can consume a shared acquisition allowance."
                          : "This action changes stored or existing work. Check the details before continuing."}
                      </p>
                      <Evidence data={pending.args} />
                      <div>
                        <button
                          type="button"
                          onClick={(e) => {
                            if (e.isTrusted) answerConsent(true);
                          }}
                        >
                          Confirm action
                        </button>
                        <button type="button" onClick={() => answerConsent(false)}>
                          Decline
                        </button>
                      </div>
                    </section>
                  )}
                  {latest.state === "done" && !latest.fallback && (
                    <div className="cs-assist-followups" aria-label="Suggested follow-ups">
                      {further.map((s) => (
                        <button key={s} type="button" onClick={() => void submit(undefined, s)}>
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
            <form onSubmit={submit} className="cs-assist-composer">
              <div>
                <textarea
                  aria-label="Planning request"
                  ref={field}
                  rows={2}
                  placeholder="Ask about this area or describe a plan…"
                  maxLength={1500}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void submit();
                    }
                  }}
                />
                {running ? (
                  <button type="button" className="cs-assist-send" aria-label="Cancel request" onClick={cancel}>
                    <Square size={15} />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="cs-assist-send"
                    aria-label="Send request"
                    disabled={!input.trim()}
                  >
                    <ArrowUp size={18} />
                  </button>
                )}
              </div>
              <p className="cs-assist-privacy">
                Requests and limited dashboard context are sent to OpenAI. Omit secrets and personal information.
              </p>
              <details className="cs-assist-method">
                <summary>How results are calculated</summary>
                <p>
                  Coverage and costs come from the dashboard’s mathematical engine. Demand uses mapped activity and
                  complaint proxies. Every proposed site requires field verification. A history of recent requests
                  is stored in this browser tab.
                </p>
              </details>
            </form>
          </section>,
          slot,
        )}
    </>
  );
}
