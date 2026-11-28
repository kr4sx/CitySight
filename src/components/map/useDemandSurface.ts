"use client";
import { useEffect, useMemo, useState } from "react";
import type { OptimizationResult, UrbanDataset } from "@/lib/contracts";
import type { DemandSurface, SurfaceOptions } from "@/lib/optimization/v2/contracts";
import { describeError } from "../lib/http";
import { demandSurface, probeV2 } from "../planner/api-v2";
import type { HeatCell } from "./heatmap";

export interface SurfaceState {
  status: "loading" | "ready" | "error";
  /** "v2" = engine demand surface; "v1-grid" = labelled classic fallback. */
  source: "v2" | "v1-grid" | null;
  surface: DemandSurface | null;
  cells: HeatCell[];
  error: string | null;
}

/** Display surface from the engine's V2 demand operation, with a labelled V1 grid fallback. */
export function useDemandSurface(dataset: UrbanDataset | null, options: SurfaceOptions, v1: OptimizationResult | null): SurfaceState & { retry: () => void } {
  const [token, setToken] = useState(0);
  const key = JSON.stringify(options);
  const [state, setState] = useState<SurfaceState>({ status: "loading", source: null, surface: null, cells: [], error: null });
  useEffect(() => {
    if (!dataset) return;
    let cancelled = false;
    setState((s) => ({ ...s, status: "loading", error: null }));
    (async () => {
      const v2 = await probeV2();
      if (cancelled) return;
      if (!v2) {
        setState({ status: v1 ? "ready" : "loading", source: "v1-grid", surface: null, cells: [], error: null });
        return;
      }
      try {
        const surface = await demandSurface(dataset, JSON.parse(key) as SurfaceOptions);
        if (!cancelled) setState({ status: "ready", source: "v2", surface, cells: surface.cells.map((c) => ({ id: c.id, lon: c.coordinate[0], lat: c.coordinate[1], value: c.demand })), error: null });
      } catch (e) {
        if (!cancelled) setState({ status: "error", source: null, surface: null, cells: [], error: describeError(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dataset, key, token, v1]);
  const fallbackCells = useMemo<HeatCell[]>(() => (v1 ? v1.cells.map((c) => ({ id: c.id, lon: c.lon, lat: c.lat, value: c.score })) : []), [v1]);
  const out = state.source === "v1-grid" ? { ...state, status: v1 ? ("ready" as const) : ("loading" as const), cells: fallbackCells } : state;
  return { ...out, retry: () => setToken((t) => t + 1) };
}
