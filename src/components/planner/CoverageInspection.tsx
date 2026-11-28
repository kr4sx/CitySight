"use client";
import { useEffect, useMemo, useState } from "react";
import type { ExpressionSpecification, LayerSpecification } from "maplibre-gl";
import type { BBox } from "@/lib/contracts";
import type { LayoutEvaluation } from "@/lib/optimization/v2/contracts";
import type { CoverageClass, CoverageCell } from "./coverage-diagnostics";
import { cellShapes, coverageColours, gapReasons } from "./coverage-diagnostics";
import { inspectCoverage, type PlannerInputs, type PlannerResult } from "./api-v2";
import { useGeoJsonLayers } from "../map/BinMap";
import { describeError } from "../lib/http";
import { formatDemand, formatMetres, formatPct } from "../lib/format";

export function useCoverageInspection(active: boolean, result: PlannerResult | null, {dataset,network,settings}: PlannerInputs) {
  const [out,setOut] = useState<{basis:PlannerResult;exact?:LayoutEvaluation;error?:string} | null>(null);
  useEffect(()=>{
    if (!active || !result) return;
    const ac = new AbortController();
    inspectCoverage({dataset,network,settings},result,ac.signal).then(exact=>{
      if (!ac.signal.aborted) setOut({basis:result,exact});
    }).catch(error=>{
      if (!ac.signal.aborted) setOut({basis:result,error:describeError(error)});
    });
    return ()=>ac.abort();
  },[active,result,dataset,network,settings]);
  return active && result && out?.basis===result ? out : null;
}

export const COVERAGE_LAYER = "pl-diagnostic-cells";
const colour: ExpressionSpecification = ["match",["get","classification"],"covered",coverageColours.covered,"unroutable",coverageColours.unroutable,coverageColours.uncovered];
const layers: LayerSpecification[]=[
  {id:COVERAGE_LAYER,type:"fill",source:"pl-diagnostics",paint:{"fill-color": colour,"fill-opacity":0.32}},
  {id:"pl-diagnostic-edges",type:"line",source:"pl-diagnostics",paint:{"line-color":colour,"line-width":0.8,"line-opacity":0.8}},
];
export function CoverageCellsLayer({bbox,cells,show,selectedId}:{bbox:BBox;cells:CoverageCell[];show:Record<CoverageClass,boolean>;selectedId:string|null}) {
  const features = useMemo(()=>cellShapes(bbox,cells,show),[bbox,cells,show]);
  const mapLayers=useMemo<LayerSpecification[]>(()=>[...layers,{
    id:"pl-selected-cell",type:"line",source:"pl-diagnostics",filter:["==",["get","id"],selectedId ?? ""],
    paint:{"line-color":"#175bb3","line-width":3},
  }],[selectedId]);
  useGeoJsonLayers("pl-diagnostics",features,mapLayers,"cs-anchor-coverage");
  return null;
}

const titles: Record<CoverageClass,string> = {covered:"Covered demand", uncovered:"Uncovered demand", unroutable:"Unreachable or unsupported walking demand"};

export function CoverageInspection({cells,exact,error,show,setShow,selected,onSelect,walking}:{cells:CoverageCell[];exact?:LayoutEvaluation;error?:string;show:Record<CoverageClass,boolean>;setShow:(v:Record<CoverageClass,boolean>)=>void;selected:CoverageCell | undefined;onSelect:(id:string | null)=>void;walking:boolean}) {
  const diagnostics=exact?.coverageDiagnostics;
  const sortedGaps=useMemo(()=>cells.filter(c=>c.classification!=="covered" && show[c.classification]).sort((a,b)=>b.demand-a.demand||a.id.localeCompare(b.id)),[cells,show]);
  const reasons=diagnostics?Object.entries(gapReasons).filter(([key])=>diagnostics.causes[key as keyof typeof gapReasons]!==undefined):[];
  return <section id="coverage-inspection" aria-label="Coverage inspection" className="border-b border-line bg-surface px-4 py-4 sm:px-6">
    <h2 className="text-xl">Coverage inspection</h2>
    <p className="mt-1 text-sm text-muted">The heatmap interpolates relative demand between cell centres. These squares show the exact {walking?"walking-network":"straight-line"} coverage decision at each positive-demand centre. Edge cells are clipped to the study area.</p>
    {error ? <p role="alert" className="mt-2 text-sm text-critical">Coverage inspection unavailable. {error}</p> :
    !diagnostics ? <p role="status" className="mt-2 text-sm text-muted">Evaluating the current layout for inspection…</p> : <>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        {(Object.keys(titles) as CoverageClass[]).filter(k=>walking||k!=="unroutable").map(k=><label key={k} className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-forest" checked={show[k]} onChange={e=>setShow({...show,[k]:e.target.checked})}/>
          <span aria-hidden="true" className="h-3 w-3 rounded-sm" style={{background:coverageColours[k]}}/>{titles[k]}
        </label>)}
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <p className="text-sm"><strong>{formatPct(diagnostics.screenedUpperBoundPct,2)}</strong> screened-site coverage ceiling across {diagnostics.candidateCount.toLocaleString()} eligible candidate locations and original bins, before budget and separation limits.</p>
          {diagnostics.upperBoundPct!==diagnostics.screenedUpperBoundPct && <p className="text-sm">Including the supplied layout’s extra positions raises the ceiling to {formatPct(diagnostics.upperBoundPct,2)}.</p>}
          <p className="mt-2 text-sm font-medium">{formatDemand(diagnostics.uncoveredDemand,4)} uncovered demand units</p>
          {!!reasons.length && <dl className="mt-1 space-y-1 text-xs">{reasons.map(([key,reason])=><div key={key} className="flex items-baseline justify-between gap-2 border-b border-line py-0.5">
            <dt>{reason.label}</dt><dd className="num">{formatDemand(diagnostics.causes[key as keyof typeof gapReasons],4)}</dd></div>)}</dl>}
        </div>
        <div>
          <label className="field-label block" htmlFor="inspect-gap">Inspect an uncovered cell</label>
          <select id="inspect-gap" className="mt-1 w-full rounded-md border border-line-strong bg-surface p-2 text-sm" value={selected?.classification==="covered"?"":selected?.id??""}
            onChange={e=>onSelect(e.target.value||null)}>
            <option value="">{sortedGaps.length? "Select a cell, highest demand first":"No visible uncovered cells"}</option>
            {sortedGaps.map(c=><option key={c.id} value={c.id}>{c.id} · {formatDemand(c.demand,4)} units</option>)}
          </select>
          {selected && <div role="region" aria-label="Selected demand cell" className="mt-2 rounded-lg border border-line p-3 text-sm">
            <p className="font-medium">{selected.gap?gapReasons[selected.gap.reason].label:"Covered by this layout"} · {selected.id}</p>
            <p className="num mt-1 text-xs text-muted">{selected.lat.toFixed(6)}° N, {selected.lon.toFixed(6)}° E · {formatDemand(selected.demand,5)} demand units</p>
            {selected.gap && <p className="mt-2">{gapReasons[selected.gap.reason].detail}</p>}
            <p className="mt-2">Nearest layout bin · {formatMetres(selected.distanceM)} {walking?"walking":"straight-line"}</p>
            {selected.gap && <>
              <p>Nearest screened candidate · {formatMetres(selected.gap.nearestCandidateDistanceM)} {walking?"walking":"straight-line"}</p>
              <p>Candidate within radius · {selected.gap.candidateCanCover?"Yes":"No"}</p>
              {selected.gap.candidateCanCover && <p>Covering candidate clears current separation · {selected.gap.eligibleAfterSeparation?"Yes":"No"}</p>}
              {selected.gap.screenedWayNearby && <p className="mt-1 text-xs text-muted">Nearby street evidence excludes installation at some positions.</p>}
            </>}
          </div>}
        </div>
      </div>
    </>}
  </section>;
}
