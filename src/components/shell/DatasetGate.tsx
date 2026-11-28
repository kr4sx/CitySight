"use client";
import type { ReactNode } from "react";
import type { UrbanDataset } from "@/lib/contracts";
import { useAppState } from "../state/AppState";
import { Button, Notice, Spinner } from "../ui";
import { CitySketch } from "../brand/Brand";

/** Separates loading, error and empty states from pages; never falls back to demo silently. */
export function DatasetGate({ children }: { children: (d: UrbanDataset) => ReactNode }) {
  const { dataset, mode, reloadDataset, setMode } = useAppState();
  if (dataset.status === "ready") return <>{children(dataset.value)}</>;
  if (dataset.status === "error")
    return (
      <div className="mx-auto max-w-xl px-4 py-16 sm:px-8">
        <CitySketch className="mb-6 w-56 text-sage-deep" />
        <h1 className="text-2xl">The {mode === "demo" ? "demonstration" : "real pilot"} dataset could not be loaded</h1>
        <Notice tone="critical" className="mt-4" title={dataset.httpStatus === 503 ? "Data store unavailable (HTTP 503)" : dataset.httpStatus ? `HTTP ${dataset.httpStatus}` : "Network error"}>
          {dataset.error}
        </Notice>
        <p className="mt-4 text-[14px] text-muted">CitySight does not substitute synthetic data automatically. Retry, or switch to the clearly labelled demonstration dataset.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="primary" onClick={reloadDataset}>
            Retry
          </Button>
          {mode === "real" && <Button onClick={() => setMode("demo")}>Use synthetic demo</Button>}
        </div>
      </div>
    );
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <Spinner label="Loading dataset…" />
    </div>
  );
}
