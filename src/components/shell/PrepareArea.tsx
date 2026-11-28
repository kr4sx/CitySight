"use client";
import { useEffect, useRef, useState } from "react";
import type { BBox } from "@/lib/contracts";
import { Button } from "../ui";
export function PrepareArea({bbox,onReady}:{bbox:BBox;onReady:()=>void}) {
  const [busy,setBusy] = useState(false), [error,setError] = useState("");
  const active=useRef<AbortController|null>(null);
  const key=bbox.join(",");
  useEffect(()=>{setBusy(false);setError("");return ()=>active.current?.abort();},[key]);
  async function begin(){
    const controller=new AbortController();active.current=controller;setBusy(true);setError("");
    try {
      const response=await fetch("/api/areas/prepare?bbox="+encodeURIComponent(key),{method:"POST",headers:{"x-citysight-area-action":"initial"},signal:controller.signal});
      if(!response.ok) throw new Error((await response.json()).error || "Area acquisition failed.");
      if(!controller.signal.aborted)onReady();
    } catch(e){if(!controller.signal.aborted)setError(e instanceof Error ? e.message : "Area acquisition failed.");}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <div className="mt-3"><Button onClick={begin} disabled={busy}>{busy?"Acquiring genuine observations…":"Acquire observations for this rectangle"}</Button>
    <p className="mt-1 text-sm text-muted">Uses public OSM and Traffy sources. A new snapshot can take up to three minutes. Prepared areas are available immediately.</p>
    {error && <p role="alert" className="text-critical">{error}</p>}</div>;
}
