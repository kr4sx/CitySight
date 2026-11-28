"use client";
import type { ReactNode } from "react";
import type { UrbanDataset } from "@/lib/contracts";
import { useAppState } from "../state/AppState";
import { Button, Notice, Spinner } from "../ui";
import { LogoMark } from "../brand/Brand";

/** Separates loading, error and empty states from pages; never falls back to demo silently. */
export function DatasetGate({ children, loading }: { children: (d: UrbanDataset) => ReactNode; loading?: ReactNode }) {
  const { dataset, mode, reloadDataset, setMode } = useAppState();
  if (dataset.status === "ready") return <>{children(dataset.value)}</>;
  if (dataset.status === "error")
    return (
      <div className="cs-data-error card mx-auto my-6 max-w-xl p-6 sm:p-8">
        <LogoMark size={50} className="mb-4" />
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
  if (loading) return <>{loading}</>;
  return (
    <div className="cs-data-loading grid min-h-[38vh] place-items-center">
      <div className="text-center"><LogoMark size={44} className="mx-auto mb-3"/><Spinner label="Loading dataset…" /></div>
    </div>
  );
}
