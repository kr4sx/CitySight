import { formatDateTime, formatInt } from "../lib/format";
import type { SourceEvidence } from "./provenance";

export function Timestamp({ iso }: { iso?: string | null }) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return <>Unavailable</>;
  return <time dateTime={iso} title={new Date(iso).toISOString()}>{formatDateTime(iso)}</time>;
}

export function SourceEvidenceCards({ sources, compact = false }: { sources: SourceEvidence[]; compact?: boolean }) {
  return (
    <div className={`cs-source-list${compact ? " cs-source-compact" : ""}`} aria-label="Source freshness">
      {sources.map(s => (
        <article key={s.id} className="card">
          <header><h3>{s.name}</h3><span className={s.status === "unavailable" ? "bg-critical-soft text-critical" : "bg-sage text-forest"}>{s.status}</span></header>
          <dl>
            <div><dt>CitySight retrieval</dt><dd><Timestamp iso={s.fetchedAt} /></dd></div>
            {s.id === "traffy" && <>
              <div><dt>Complaint observations</dt><dd>{s.firstObservedAt && s.lastObservedAt ? <><Timestamp iso={s.firstObservedAt} /> – <Timestamp iso={s.lastObservedAt} /></> : "Dates unavailable"}</dd></div>
              <div><dt>Complaints in area</dt><dd>{formatInt(s.complaints)}{s.datedComplaints !== undefined && ` (${formatInt(s.datedComplaints)} dated)`}</dd></div>
            </>}
            {s.id === "osm" && <>
              <div><dt>OSM upstream snapshot</dt><dd><Timestamp iso={s.upstreamTimestamp} /></dd></div>
              <div><dt>Mapped inventory</dt><dd>{s.bins === undefined ? "Counts unavailable" : `${formatInt(s.bins)} bins · ${formatInt(s.pois)} POIs · ${formatInt(s.streets)} street ways`}</dd></div>
            </>}
            {!["osm","traffy"].includes(s.id) && <div><dt>Source records</dt><dd>{s.status === "unavailable" ? "Unavailable" : formatInt(s.recordCount)}</dd></div>}
          </dl>
          {compact ? (
            <details className="cs-source-limit">
              <summary>Attribution and limits</summary>
              <SourceNotes source={s} />
            </details>
          ) : <SourceNotes source={s} />}
        </article>
      ))}
    </div>
  );
}

function SourceNotes({ source: s }: { source: SourceEvidence }) {
  return <>
    {s.id === "osm" && <p>Mapped baskets form a partial inventory. POIs are proxies for activity.</p>}
    {s.id === "traffy" && !s.note && <p>Dates cover the available reports in this bounded complaint sample.</p>}
    {s.note && <p>{s.note}</p>}
    <p>{s.attribution}</p>
  </>;
}
