"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAppState } from "../state/AppState";
import { ModeSwitch } from "../shell/AppShell";
import { Button, Notice, PageHeader, Spinner } from "../ui";
import { formatAge, formatDateTime, formatInt } from "../lib/format";
import { ENGINE_GATES, GATE_COPY, hasPlacementExclusions } from "../lib/releaseGates";
import { probeNetwork, probeV2 } from "../planner/api-v2";

const STATUS_STYLE: Record<string, string> = {
  live: "bg-[#e3f1e8] text-success",
  cached: "bg-sage text-forest",
  unavailable: "bg-[#fbeeec] text-critical",
  demo: "bg-[#fbf3e4] text-warning-ink",
};

export function DataSourcesPage() {
  const { dataset, data, reloadDataset, mode } = useAppState();
  const [caps, setCaps] = useState<{ v2: boolean | null; network: boolean | null }>({ v2: null, network: null });
  useEffect(() => {
    let live = true;
    Promise.all([probeV2(), probeNetwork()]).then(([v2, network]) => live && setCaps({ v2, network }));
    return () => {
      live = false;
    };
  }, []);
  const evidence = data ? hasPlacementExclusions(data.ways) : false;
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader eyebrow="Data sources" title="Sources, freshness and limitations" actions={
        <>
          <div className="w-[180px]"><ModeSwitch /></div>
          <Button onClick={reloadDataset} disabled={dataset.status === "loading"}>{dataset.status === "loading" ? <Spinner label="Reloading" size={14} /> : <><RefreshCw size={15} /> Reload cached data</>}</Button>
        </>
      }>
        Reloading re-reads the stored snapshot through the public data API. Source refreshes are an operator task and are not triggered from the browser.
      </PageHeader>

      {dataset.status === "error" && <Notice tone="critical" className="mt-5" title="Dataset unavailable">{dataset.error}</Notice>}
      {data && (
        <>
          <div className="card mt-6 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="border-b border-line bg-ivory text-[11px] tracking-wide text-muted uppercase">
                <tr><th className="px-4 py-2.5 font-semibold">Source</th><th className="pr-4 font-semibold">Availability</th><th className="pr-4 text-right font-semibold">Records</th><th className="pr-4 font-semibold">Retrieved</th><th className="pr-4 font-semibold">Notes</th><th className="pr-4 font-semibold">Attribution</th></tr>
              </thead>
              <tbody>
                {data.sources.map((s) => (
                  <tr key={s.id} className="border-b border-line align-top last:border-0">
                    <td className="px-4 py-3 font-medium">{s.name}<span className="block text-[11px] font-normal text-muted">{s.id}</span></td>
                    <td className="pr-4 py-3"><span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold capitalize ${STATUS_STYLE[s.status] ?? ""}`}>{s.status}</span></td>
                    <td className="num pr-4 py-3 text-right">{formatInt(s.recordCount)}</td>
                    <td className="num pr-4 py-3">{s.status === "demo" ? "Synthetic" : formatDateTime(s.fetchedAt)}{s.fetchedAt && s.status !== "demo" && <span className="block text-[11px] text-muted">{formatAge(s.fetchedAt)}</span>}</td>
                    <td className="pr-4 py-3 text-[12.5px] text-muted">{s.note ?? "—"}</td>
                    <td className="pr-4 py-3 text-[12.5px]">{s.attribution}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[12px] text-muted">Dataset generated {formatDateTime(data.generatedAt)} · mode {mode} · {formatInt(data.features.length)} point records and {formatInt(data.ways.length)} street ways in the study box. Observation, retrieval and generation times are distinct.</p>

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
                <div className="flex justify-between py-1.5"><dt className="text-muted">V2 planning engine</dt><dd>{caps.v2 === null ? "Checking…" : caps.v2 ? "Available" : "Unavailable — classic V1 used"}</dd></div>
                <div className="flex justify-between py-1.5"><dt className="text-muted">Pilot pedestrian network</dt><dd>{caps.network === null ? "Checking…" : caps.network ? "Available" : "Unavailable"}</dd></div>
                <div className="flex justify-between py-1.5"><dt className="text-muted">Placement-exclusion evidence in data</dt><dd>{evidence ? "Present" : "Not present"}</dd></div>
                <div className="flex justify-between gap-4 py-1.5"><dt className="text-muted">Placement release gate</dt><dd className={ENGINE_GATES.placement ? "text-success" : "text-warning-ink"}>{ENGINE_GATES.placement ? "Passed" : "Open — held"}</dd></div>
                <div className="flex justify-between gap-4 py-1.5"><dt className="text-muted">Walking release gate</dt><dd className={ENGINE_GATES.walking ? "text-success" : "text-warning-ink"}>{ENGINE_GATES.walking ? "Passed" : "Open — held"}</dd></div>
              </dl>
              {(!ENGINE_GATES.placement || !ENGINE_GATES.walking) && <p className="mt-2 text-[12px] leading-snug text-muted">{!ENGINE_GATES.walking && GATE_COPY.walking} {!ENGINE_GATES.placement && evidence && GATE_COPY.placement}</p>}
            </section>
          </div>
          <section className="mt-5 rounded-[14px] border border-[#ecd3a8] bg-[#fbf3e4] p-5 text-warning-ink">
            <h2 className="text-[20px] text-warning-ink">Limitations</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px]">
              <li>OpenStreetMap public baskets (amenity=waste_basket, public access) are an incomplete inventory, not a municipal register.</li>
              <li>Traffy Fondue complaints are a bounded recent sample (Pathum Wan pages for the pilot), classified from public text; descriptions, addresses and photos are not stored.</li>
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
