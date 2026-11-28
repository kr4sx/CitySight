"use client";
import { useEffect, useRef } from "react";
import { useAssistantEnabled } from "./Enabled";
import { registerAssistantTools } from "./bus";

/** The current render owns the actual controls; registration lasts for this page mount. */
export function useDashboardTools(handlers: Parameters<typeof registerAssistantTools>[0]) {
  const enabled = useAssistantEnabled();
  const current = useRef(handlers);
  current.current = handlers;
  useEffect(() => {
    if (!enabled) return;
    return registerAssistantTools(Object.fromEntries(Object.keys(current.current).map(name => [
      name, (args, signal) => current.current[name](args, signal),
    ])));
  }, [enabled]);
}
