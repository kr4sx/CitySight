"use client";
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { Loader2 } from "lucide-react";
import type { BBox } from "@/lib/contracts";
import { Button } from "../ui";

type Problem = { message: string; retryAt: number | null };

function problemFor(response: Response, body: { error?: unknown; retryAfterSeconds?: unknown }): Problem {
  const defaults: Record<number, string> = {
    400: "This rectangle cannot be acquired. Choose another Bangkok rectangle.",
    403: "Acquisition is unavailable for this request. Choose a prepared study area.",
    413: "The selected area exceeds the snapshot size limit. Choose a smaller rectangle.",
    429: "The acquisition allowance is in use. Choose a prepared area or retry later.",
    503: "A source or the snapshot store is unavailable. Check for a saved snapshot or retry later.",
  };
  const message = typeof body.error === "string" && body.error.trim()
    ? body.error : defaults[response.status] ?? "The request could not finish. Check for a saved snapshot before trying again.";
  const header = response.headers.get("Retry-After");
  const seconds = header && /^\d+$/.test(header) ? Number(header) : body.retryAfterSeconds;
  const when = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0
    ? Date.now() + seconds * 1000 : header ? Date.parse(header) : NaN;
  return { message, retryAt: when > Date.now() && Number.isFinite(new Date(when).getTime()) ? when : null };
}

export function PrepareArea({ bbox, onReady }: { bbox: BBox; onReady: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const active = useRef<AbortController | null>(null);
  const helpId = useId();
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (retryAt === null) return;
    const deadline = retryAt;
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      const remaining = deadline - Date.now();
      if (remaining <= 0) setRetryAt(null);
      else timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
    }
    check();
    return () => clearTimeout(timer);
  }, [retryAt]);

  async function begin(event: MouseEvent<HTMLButtonElement>) {
    if (active.current || (retryAt !== null && Date.now() < retryAt)) return;
    const trigger = event.currentTarget;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch("/api/areas/prepare?bbox=" + encodeURIComponent(bbox.join(",")), {
        method: "POST", headers: { "x-citysight-area-action": "initial" }, signal: controller.signal,
      });
      const json: unknown = await response.json().catch(() => null);
      const body = json && typeof json === "object" ? json : {};
      if (controller.signal.aborted) return;
      if (response.ok && "ready" in body && body.ready === true) {
        if (document.activeElement === trigger) document.getElementById("main")?.focus({ preventScroll: true });
        onReady();
        return;
      }
      const failure = problemFor(response, {
        error: "error" in body ? body.error : undefined,
        retryAfterSeconds: "retryAfterSeconds" in body ? body.retryAfterSeconds : undefined,
      });
      setProblem(failure);
      setRetryAt(failure.retryAt);
    } catch {
      if (!controller.signal.aborted) {
        setProblem({ message: "Connection interrupted. Check for a saved snapshot before requesting another acquisition.", retryAt: null });
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      active.current = null;
    }
  }

  const blocked = busy || retryAt !== null;
  return (
    <section aria-label="Snapshot acquisition" className="mt-4">
      <p id={helpId} className="mb-3 text-sm text-muted">
        Request a snapshot from OpenStreetMap and Traffy Fondue. This can take up to three minutes. Prepared areas remain available.
      </p>
      <Button variant="primary" onClick={begin} aria-disabled={blocked} aria-describedby={helpId}
        className="max-w-full whitespace-normal text-left aria-disabled:opacity-70">
        {busy ? "Acquiring observations…" : problem ? "Retry acquisition" : "Acquire observations for this rectangle"}
      </Button>
      <div role="status" aria-atomic="true">
        {busy && <p className="mt-3 flex items-center gap-2 text-sm text-ink">
          <span role="progressbar" aria-label="Snapshot acquisition in progress" className="shrink-0">
            <Loader2 aria-hidden="true" size={20} className="animate-spin text-forest motion-reduce:animate-none" />
          </span>
          Waiting for the snapshot. It will load here when ready.
        </p>}
      </div>
      {problem && <div role="alert" className="mt-3 rounded-lg border border-line bg-critical-soft p-3 text-sm text-critical">
        <p>{problem.message}</p>
        {retryAt !== null && <p className="mt-1">Retry after <time dateTime={new Date(retryAt).toISOString()}>
          {new Date(retryAt).toLocaleString("en-GB", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })} Bangkok (UTC+7)
        </time>.</p>}
      </div>}
    </section>
  );
}
