"use client";
import { Fragment, type ReactNode } from "react";
import { DEFAULT_BBOX, type UrbanDataset } from "@/lib/contracts";
import { useAppState } from "../state/AppState";
import { Button, Notice, Spinner } from "../ui";
import { PrepareArea } from "./PrepareArea";
import { LogoMark } from "../brand/Brand";

export function DatasetUnavailable() {
  const { dataset, bbox, setBbox, reloadDataset } = useAppState();
  if (dataset.status !== "error") return null;
  const unprepared = dataset.httpStatus === 404;
  return (
    <div className="cs-data-error card mx-auto my-6 max-w-xl p-6 sm:p-8">
      <LogoMark size={50} className="mb-4" />
      <h1 className="text-2xl">{unprepared ? "Prepare this study area" : "The study area could not be loaded"}</h1>
      {!unprepared && <Notice tone="critical" className="mt-4" title={dataset.httpStatus === 503 ? "Data store unavailable (HTTP 503)" : dataset.httpStatus ? `HTTP ${dataset.httpStatus}` : "Network error"}>
        {dataset.error}
      </Notice>}
      <p className="mt-4 text-[14px] text-muted">{unprepared ? "This rectangle has no stored snapshot yet." : "Retry to load the stored geographical snapshot."}</p>
      {unprepared && <PrepareArea key={bbox.join(",")} bbox={bbox} onReady={reloadDataset} />}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant={unprepared ? "secondary" : "primary"} onClick={reloadDataset}>
          {unprepared ? "Check for a saved snapshot" : "Retry"}
        </Button>
        {bbox.join(",") !== DEFAULT_BBOX.join(",") && <Button onClick={() => setBbox(DEFAULT_BBOX)}>Return to Siam–Chula</Button>}
      </div>
    </div>
  );
}

/** Separates loading, error and empty states from pages; never falls back to demo silently. */
export function DatasetGate({ children, loading }: { children: (d: UrbanDataset) => ReactNode; loading?: ReactNode }) {
  const { dataset, snapshotId } = useAppState();
  if (dataset.status === "ready") return <Fragment key={snapshotId}>{children(dataset.value)}</Fragment>;
  if (dataset.status === "error") return <DatasetUnavailable />;
  if (loading) return <>{loading}</>;
  return (
    <div className="cs-data-loading grid min-h-[38vh] place-items-center">
      <div className="text-center"><LogoMark size={44} className="mx-auto mb-3"/><Spinner label="Loading dataset…" /></div>
    </div>
  );
}
