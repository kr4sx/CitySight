"use client";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import type { UrbanDataset } from "@/lib/contracts";
import type { PlanningSettingsV2 } from "@/lib/contracts-v2";
import { describeError, isAbort } from "../lib/http";
import { evaluatePlan, generatePlan, type CompactNetwork, type PlannerInputs } from "./api-v2";
import { useAppState } from "../state/AppState";
import { readPreference, writePreference } from "../state/workspace-store";
import { draftKey, restorePlanner, savePlanner } from "./draft";
import { plannerReducer, wireRecommended, type EditBin } from "./state";

export const EVAL_DEBOUNCE_MS = 300;

export function observedBins(dataset: UrbanDataset): EditBin[] {
  const unavailable = new Set(dataset.sources.filter((s) => s.status === "unavailable").map((s) => s.id));
  return dataset.features
    .filter((f) => f.kind === "bin" && !unavailable.has(f.source))
    .map((f) => ({ id: f.id, kind: "existing" as const, lon: f.lon, lat: f.lat, existingBinId: f.id }));
}

/**
 * Orchestrates exact evaluation and explicit generation. One debounced evaluation per committed
 * edit; responses are accepted only for the exact current edit sequence (reducer); a failed
 * sequence is not retried until the user edits again or presses Retry.
 */
export function usePlanner(dataset: UrbanDataset, network: CompactNetwork | null, initialSettings?: PlanningSettingsV2) {
  const observed = useMemo(() => observedBins(dataset), [dataset]);
  const { snapshotId } = useAppState();
  const key = draftKey(dataset);
  const [state, dispatch] = useReducer(plannerReducer, undefined, () => restorePlanner(readPreference(key), dataset, snapshotId ?? "", observed, initialSettings));
  useEffect(() => {
    if (snapshotId) writePreference(key, savePlanner(snapshotId, state));
  }, [key, snapshotId, state.settings, state.layout, state.recommended, state.nextNewId]);
  const latest = useRef(state);
  latest.current = state;
  const evalAbort = useRef<AbortController | null>(null);
  const genAbort = useRef<AbortController | null>(null);
  const inFlight = useRef<number | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      evalAbort.current?.abort();
      genAbort.current?.abort();
    };
  }, []);

  const inputs = useCallback((s = latest.current): PlannerInputs => ({ dataset, network, settings: s.settings }), [dataset, network]);

  const { editSeq, resultSeq, errorSeq, generatingFrom } = state;
  useEffect(() => {
    if (resultSeq === editSeq || errorSeq === editSeq || generatingFrom !== null || inFlight.current === editSeq) return;
    const seq = editSeq;
    const timer = setTimeout(() => {
      const s = latest.current;
      if (s.editSeq !== seq) return;
      evalAbort.current?.abort();
      const ac = new AbortController();
      evalAbort.current = ac;
      inFlight.current = seq;
      dispatch({ type: "evalStart", seq });
      evaluatePlan(inputs(s), s.layout, wireRecommended(s), ac.signal)
        .then((result) => mounted.current && dispatch({ type: "evalSuccess", seq, result }))
        .catch((e) => {
          if (!isAbort(e) && mounted.current) dispatch({ type: "evalFailure", seq, error: describeError(e) });
        })
        .finally(() => {
          if (inFlight.current === seq) inFlight.current = null;
        });
    }, EVAL_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [editSeq, resultSeq, errorSeq, generatingFrom, inputs]);

  const generateForCurrent = useCallback(async (signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const s = latest.current;
    genAbort.current?.abort();
    evalAbort.current?.abort();
    inFlight.current = null;
    const ac = new AbortController();
    genAbort.current = ac;
    const generationSignal = signal ? AbortSignal.any([signal, ac.signal]) : ac.signal;
    const from = s.editSeq;
    dispatch({ type: "generateStart" });
    try {
      const result = await generatePlan(inputs(s), generationSignal);
      generationSignal.throwIfAborted();
      if (!mounted.current) throw new Error("The planner closed during optimisation.");
      dispatch({ type: "generateSuccess", from, result });
      return result;
    } catch (error) {
      if (mounted.current && genAbort.current === ac)
        dispatch({ type: "generateFailure", from, error: generationSignal.aborted ? "Generation cancelled." : describeError(error) });
      throw error;
    }
  }, [inputs]);
  const generate = useCallback(() => { void generateForCurrent().catch(() => {}); }, [generateForCurrent]);
  const retry = useCallback(() => dispatch({ type: "retry" }), []);
  return { state, dispatch, generate, generateForCurrent, retry, observed };
}
