"use client";
import { useCallback, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useAppState } from "./AppState";
import { readPreference, writePreference } from "./workspace-store";

function matchesShape(saved: unknown, fallback: unknown): boolean {
  if (fallback === null) return saved === null;
  if (typeof saved !== typeof fallback || saved === null) return false;
  if (typeof fallback === "object") {
    if (Array.isArray(saved) !== Array.isArray(fallback)) return false;
    return Object.entries(fallback).every(([k,v]) => matchesShape((saved as Record<string,unknown>)[k],v));
  }
  return typeof saved !== "number" || Number.isFinite(saved);
}
export function useAreaPreference<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const { bbox, hydrated } = useAppState();
  const key = "view:" + bbox.join(",") + ":" + name;
  const fallback = useRef(initial);
  const restored = useMemo(() => {
    const saved = hydrated ? readPreference(key) : undefined;
    return matchesShape(saved, fallback.current) ? saved as T : fallback.current;
  }, [key, hydrated]);
  const [last, setLast] = useState<{key:string;value:T} | null>(null);
  const value = last?.key === key ? last.value : restored;
  const latest = useRef(value);
  latest.current = value;
  const update = useCallback<Dispatch<SetStateAction<T>>>((change) => {
    const next = typeof change === "function" ? (change as (p: T) => T)(latest.current) : change;
    latest.current = next;
    setLast({key,value:next});
    writePreference(key,next);
  }, [key]);
  return [value, update];
}
