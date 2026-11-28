"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAppState } from "../state/AppState";
import { DatasetGate } from "../shell/DatasetGate";
import { Spinner } from "../ui";
import { probeNetwork, probeV2 } from "../planner/api-v2";
import { PlannerWorkspace } from "../planner/PlannerWorkspace";
import { ClassicOptimise } from "./ClassicOptimise";

/** Chooses the V2 planner when the engine route exists; `?classic=1` or a missing V2 uses classic V1. */
export function OptimisePage() {
  const params = useSearchParams();
  const classic = params.get("classic") === "1";
  const { data, version } = useAppState();
  const [v2, setV2] = useState<boolean | null>(null);
  const [network, setNetwork] = useState(false);
  useEffect(() => {
    let live = true;
    probeV2().then((ok) => live && setV2(ok));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    if (data?.mode === "real") probeNetwork().then((ok) => live && setNetwork(ok));
    else setNetwork(false);
    return () => {
      live = false;
    };
  }, [data?.mode]);
  return (
    <DatasetGate>
      {(d) => {
        if (classic) return <ClassicOptimise data={d} v2Available={v2 === true} />;
        if (v2 === null) return <div className="grid min-h-[50vh] place-items-center"><Spinner label="Checking planner capabilities…" /></div>;
        if (!v2) return <ClassicOptimise data={d} v2Available={false} />;
        return <PlannerWorkspace key={version ?? "none"} data={d} networkAvailable={network} />;
      }}
    </DatasetGate>
  );
}
