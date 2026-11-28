"use client";
import { validateTool } from "@/lib/assistant/registry";

type Handler = (args: Record<string, unknown>, signal: AbortSignal) => unknown | Promise<unknown>;
const handlers = new Map<string, Handler>();
const changes = new EventTarget();

export function registerAssistantTools(group: Record<string, Handler>) {
  for (const [name, handler] of Object.entries(group)) handlers.set(name, handler);
  changes.dispatchEvent(new Event("ready"));
  return () => {
    for (const [name, handler] of Object.entries(group)) {
      if (handlers.get(name) === handler) handlers.delete(name);
    }
  };
}

export function assistantToolRoute(name: string): string | null {
  if (name.startsWith("planner_") || ["scenario_save","scenario_restore","scenario_overwrite","scenario_run_comparison"].includes(name)) return "/optimise";
  if (name === "area_overview") return "/";
  if (name.startsWith("map_")) return "/analysis";
  if (name.startsWith("classic_")) return "/optimise?classic=1";
  return null;
}

export async function executeAssistantTool(name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  const args = validateTool(name, input);
  if (!handlers.has(name)) {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        changes.removeEventListener("ready", ready);
        signal.removeEventListener("abort", cancel);
      };
      const ready = () => { if (handlers.has(name)) { cleanup(); resolve(); } };
      const cancel = () => { cleanup(); reject(signal.reason); };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("This control is unavailable for the current area or page. Check the dataset and retry."));
      }, 15000);
      changes.addEventListener("ready", ready);
      signal.addEventListener("abort", cancel, { once: true });
      if (signal.aborted) cancel(); else ready();
    });
  }
  signal.throwIfAborted();
  const handle = handlers.get(name);
  if (!handle) throw new Error("The dashboard changed while opening this control. Retry on the current page.");
  return handle(args, signal);
}
