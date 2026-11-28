"use client";
import { Fragment, type ReactNode } from "react";
import { DEFAULT_BBOX, type UrbanDataset } from "@/lib/contracts";
import { useAppState } from "../state/AppState";
import { Button, Notice, Spinner } from "../ui";
import { PrepareArea } from "./PrepareArea";
import { LogoMark } from "../brand/Brand";

/** Separates loading, error and empty states from pages; never falls back to demo silently. */
export function DatasetGate({ children, loading }: { children: (d: UrbanDataset) => ReactNode; loading?: ReactNode }) {
  const { dataset, bbox, setBbox, snapshotId, reloadDataset } = useAppState();
  if (dataset.status === "ready") return <Fragment key={snapshotId}>{children(dataset.value)}</Fragment>;
  if (dataset.status === "error")
    return (
      <div className="cs-data-error card mx-auto my-6 max-w-xl p-6 sm:p-8">
        <LogoMark size={50} className="mb-4" />
        <h1 className="text-2xl">The study area could not be loaded</h1>
        <Notice tone="critical" className="mt-4" title={dataset.httpStatus === 503 ? "Data store unavailable (HTTP 503)" : dataset.httpStatus ? `HTTP ${dataset.httpStatus}` : "Network error"}>
          {dataset.error}
        </Notice>
        <p className="mt-4 text-[14px] text-muted">{dataset.httpStatus === 404 ? "This rectangle has no prepared snapshot. Request a first snapshot or choose a prepared study area." : "Retry to load the stored geographical snapshot."}</p>
        {dataset.httpStatus === 404 && <PrepareArea bbox={bbox} onReady={reloadDataset} />}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="primary" onClick={reloadDataset}>
            Retry
          </Button>
          {bbox.join(",") !== DEFAULT_BBOX.join(",") && <Button onClick={() => setBbox(DEFAULT_BBOX)}>Return to Siam–Chula</Button>}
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
