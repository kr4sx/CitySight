"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAppState } from "../state/AppState";
import { DatasetUnavailable } from "../shell/DatasetGate";
import { SourceEvidenceCards } from "./SourceEvidenceCards";
import { describeSources } from "./provenance";
import { Button, Notice, PageHeader, Spinner } from "../ui";
import { formatDateTime, formatInt } from "../lib/format";
import { ENGINE_GATES, GATE_COPY, hasPlacementExclusions } from "../lib/releaseGates";
import { probeV2 } from "../planner/api-v2";

export function DataSourcesPage() {
  const { dataset, data, reloadDataset, areaNetwork } = useAppState();
  const [caps, setCaps] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    probeV2().then(v2 => { if (live) setCaps(v2); });
    return () => {
      live = false;
    };
  }, []);
  if (dataset.status === "error" && dataset.httpStatus === 404) return <DatasetUnavailable />;
  const evidence = data ? hasPlacementExclusions(data.ways) : false;
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader eyebrow="Data sources" title="Sources, freshness and limitations" actions={
        <>
          <Button onClick={reloadDataset} disabled={dataset.status === "loading"}>{dataset.status === "loading" ? <Spinner label="Reloading" size={14} /> : <><RefreshCw size={15} /> Reload cached data</>}</Button>
        </>
      }>
        Reloading re-reads the stored snapshot through the public data API. Source refreshes are an operator task and are not triggered from the browser.
      </PageHeader>

      {dataset.status === "error" && <Notice tone="critical" className="mt-5" title="Dataset unavailable">{dataset.error}</Notice>}
      {data && (
        <>
          <SourceEvidenceCards sources={describeSources(data)} />
          <p className="mt-2 text-[12px] text-muted">{data.areaLabel} · Dataset generated {formatDateTime(data.generatedAt)} · {formatInt(data.features.length)} point records and {formatInt(data.ways.length)} street ways in the study box. Observation, retrieval and generation times are distinct.</p>

          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <section className="card p-5">
              <h2 className="text-[20px]">Data caveats</h2>
              {data.warnings.length === 0 ? <p className="mt-2 text-[13px] text-muted">No warnings returned with this dataset.</p> : (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px]">{data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
              )}
            </section>
            <section className="card p-5">
              <h2 className="text-[20px]">Planner capabilities</h2>
              <dl className="mt-2 divide-y divide-line text-[13px]">
                <div className="flex justify-between py-1.5"><dt className="text-muted">V2 planning engine</dt><dd>{caps === null ? "Checking…" : caps ? "Available" : "Unavailable — classic V1 used"}</dd></div>
                <div className="flex justify-between py-1.5"><dt className="text-muted">Selected area pedestrian network</dt><dd>{areaNetwork ? "Available" : "Unavailable"}</dd></div>
                <div className="flex justify-between py-1.5"><dt className="text-muted">Placement-exclusion evidence in data</dt><dd>{evidence ? "Present" : "Not present"}</dd></div>
                <div className="flex justify-between gap-4 py-1.5"><dt className="text-muted">Placement release gate</dt><dd className={ENGINE_GATES.placement ? "text-success" : "text-warning-ink"}>{ENGINE_GATES.placement ? "Passed" : "Open — held"}</dd></div>
                <div className="flex justify-between gap-4 py-1.5"><dt className="text-muted">Walking release gate</dt><dd className={ENGINE_GATES.walking ? "text-success" : "text-warning-ink"}>{ENGINE_GATES.walking ? "Passed" : "Open — held"}</dd></div>
              </dl>
              {(!ENGINE_GATES.placement || !ENGINE_GATES.walking) && <p className="mt-2 text-[12px] leading-snug text-muted">{!ENGINE_GATES.walking && GATE_COPY.walking} {!ENGINE_GATES.placement && evidence && GATE_COPY.placement}</p>}
            </section>
          </div>
          <section className="mt-5 rounded-[14px] border border-warning-line bg-warning-soft p-5 text-warning-ink">
            <h2 className="text-[20px] text-warning-ink">Limitations</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px]">
              <li>OpenStreetMap public baskets (amenity=waste_basket, public access) are an incomplete inventory, not a municipal register.</li>
              <li>Traffy Fondue complaints are a bounded sample of available reports, classified from public text; descriptions, addresses and photos are not stored.</li>
              <li>A zero count or missing layer is an unknown-completeness signal, never evidence of zero activity.</li>
              <li>Pedestrian routing uses a static, versioned OSM extract. Missing accessibility tags are treated as unknown, so no step-free routing is offered.</li>
              <li>Routing eligibility and bin-installation eligibility differ: bridges, crossings and steps can carry walking routes but are excluded as bin sites.</li>
            </ul>
          </section>
          <p className="mt-4 text-[12px] text-muted">Basemap: OpenFreeMap (Positron and Dark styles), © OpenMapTiles, data © OpenStreetMap contributors under ODbL. Map attribution is shown on every map.</p>
        </>
      )}
      {!data && dataset.status !== "error" && <div className="grid min-h-[30vh] place-items-center"><Spinner label="Loading sources…" /></div>}
    </div>
  );
}
