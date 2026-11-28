"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_BBOX, type BBox, type OptimizationResult, type OptimizationSettings, type UrbanDataset } from "@/lib/contracts";
import { USING_FIXTURE_API } from "../lib/config";
import { ApiFailure, describeError, getJson, isAbort } from "../lib/http";
import { optimizeV1, V1_DEFAULTS } from "../lib/v1";
import { type SavedScenario } from "./scenarios";

import { matchingSnapshot, validStudyBox, type AreaNetwork, type StudyAreaSnapshot } from "@/lib/study-area";
import { LEGACY_KEY, connectStorage, markRestored, readPreference, writePreference, flushWorkspace, storageStatus, serverStorageStatus, subscribeStorage } from "./workspace-store";
import { areaBox, classicSettings, validScenario } from "./restore";
import { registerSnapshot } from "../lib/snapshot-reference";
export type Load<T> =
  | { status: "idle" }
  | { status: "loading"; previous: T | null }
  | { status: "ready"; value: T }
  | { status: "error"; error: string; httpStatus: number | null; previous: T | null };

export interface ClassicRun {
  settings: OptimizationSettings;
  result: OptimizationResult;
  datasetVersion: string;
  ranAt: string;
}
interface Persisted {
  bbox: BBox;
  v1Settings: OptimizationSettings;
  scenarios: SavedScenario[];
  selectedScenarioId: string | null;
}
interface AppStateValue {
  hydrated: boolean;
  restored: boolean;
  bbox: BBox;
  setBbox: (b: BBox) => void;
  selectStoredSnapshot: (snapshot: StudyAreaSnapshot) => boolean;
  snapshotId: string | null;
  areaNetwork: AreaNetwork | null;
  dataset: Load<UrbanDataset>;
  /** The dataset currently in use, or null while unavailable. */
  data: UrbanDataset | null;
  version: string | null;
  reloadDataset: () => void;
  fixture: boolean;
  baseline: Load<OptimizationResult>;
  retryBaseline: () => void;
  v1Settings: OptimizationSettings;
  setV1Settings: (s: OptimizationSettings) => void;
  classic: Load<ClassicRun>;
  runClassic: (signal?: AbortSignal) => Promise<ClassicRun | null>;
  scenarios: SavedScenario[];
  allScenarios: SavedScenario[];
  comparisonIds: string[];
  setComparisonIds: (ids: string[]) => void;
  saveScenario: (s: SavedScenario) => void;
  deleteScenario: (id: string) => void;
  selectedScenarioId: string | null;
  selectScenario: (id: string | null) => void;
  storageAvailable: boolean;
}
const Ctx = createContext<AppStateValue | null>(null);

function readSession(): Partial<Persisted> {
  const saved = readPreference("workspace");
  if (saved && typeof saved === "object") return saved;
  try {
    const old = JSON.parse(sessionStorage.getItem(LEGACY_KEY) ?? "{}");
    return old && typeof old === "object" ? old : {};
  } catch { return {}; }
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [restored,setRestored] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [bbox, selectBox] = useState<BBox>(DEFAULT_BBOX);
  const [snapshot, setSnapshot] = useState<StudyAreaSnapshot | null>(null);
  const saveStatus = useSyncExternalStore(subscribeStorage, storageStatus, serverStorageStatus);
  const storageAvailable = saveStatus !== "unavailable";
  const [reloadToken, setReloadToken] = useState(0);
  const [dataset, setDataset] = useState<Load<UrbanDataset>>({ status: "idle" });
  const [v1Settings, setV1Settings] = useState<OptimizationSettings>(V1_DEFAULTS);
  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const [selectedScenarioId, selectScenario] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<Load<OptimizationResult>>({ status: "idle" });
  const [baselineToken, setBaselineToken] = useState(0);
  const [classic, setClassic] = useState<Load<ClassicRun>>({ status: "idle" });
  const classicAbort = useRef<AbortController | null>(null);
  const areaAbort = useRef<AbortController | null>(null);
  const pendingSnapshot = useRef<StudyAreaSnapshot | null>(null);

  useEffect(() => {
    const s = readSession();
    const box = areaBox.safeParse(s.bbox);
    if (box.success) selectBox(box.data);
    const classic = classicSettings.safeParse(s.v1Settings);
    if (classic.success) setV1Settings(classic.data);
    if (Array.isArray(s.scenarios)) {
      setScenarios(s.scenarios.filter(validScenario).filter(record => USING_FIXTURE_API || !record.dataset.fixture));
    }
    if (typeof s.selectedScenarioId === "string") selectScenario(s.selectedScenarioId);
    if (Object.keys(s).length) { markRestored(); setRestored(true); }
    setHydrated(true);
    return connectStorage();
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const value: Persisted = { bbox, v1Settings, scenarios, selectedScenarioId };
    writePreference("workspace", value);
  }, [hydrated, bbox, v1Settings, scenarios, selectedScenarioId]);

  const setBbox = useCallback((box: BBox) => {
    if (!validStudyBox(box)) return false;
    if (box.join(",") === bbox.join(",")) return true;
    if (!flushWorkspace() && !window.confirm("Local storage is unavailable. Leave this area with unsaved changes?")) return false;
    pendingSnapshot.current = null;
    areaAbort.current?.abort();
    classicAbort.current?.abort();
    classicAbort.current = null;
    setClassic({ status: "idle" });
    setBaseline({ status: "idle" });
    setDataset({ status: "loading", previous: null });
    setSnapshot(null);
    setComparisonIds([]);
    selectBox(box);
    return true;
  }, [bbox]);

  const selectStoredSnapshot = useCallback((s: StudyAreaSnapshot) => {
    if (!matchingSnapshot(s, s.bbox) || !setBbox(s.bbox)) return false;
    if (snapshot?.snapshotId === s.snapshotId && snapshot.bbox.join() === s.bbox.join()) return true;
    pendingSnapshot.current = s;
    if (bbox.join() === s.bbox.join()) setReloadToken(t => t + 1);
    return true;
  }, [bbox, setBbox, snapshot]);

  useEffect(() => {
    if (!hydrated) return;
    const ac = new AbortController();
    areaAbort.current = ac;
    setDataset({ status: "loading", previous: null });
    setSnapshot(null);
    const known = pendingSnapshot.current;
    pendingSnapshot.current = null;
    const response = known && matchingSnapshot(known,bbox)
      ? Promise.resolve(known)
      : getJson<StudyAreaSnapshot>(`/api/areas/resolve?bbox=${bbox.join(",")}`, ac.signal);
    response
      .then((s) => {
        if (ac.signal.aborted) return;
        const d = s.dataset;
        if (!matchingSnapshot(s,bbox)) throw new ApiFailure("The response does not contain a matching geographical snapshot.", 503);
        registerSnapshot(d, s.snapshotId);
        setSnapshot(s);
        setDataset({ status: "ready", value: d });
      }).catch((e) => {
        if (ac.signal.aborted || isAbort(e)) return;
        setDataset({ status: "error", error: describeError(e), httpStatus: e instanceof ApiFailure ? e.status : null, previous: null });
      });
    return () => ac.abort();
  }, [hydrated, bbox, reloadToken]);

  const data = dataset.status === "ready" ? dataset.value : null;
  const version = snapshot?.snapshotId ?? null;
  const areaScenarios = useMemo(() => scenarios.filter(s => s.dataset.bbox.join(",") === bbox.join(",")), [scenarios,bbox]);

  // Classic runs belong to one dataset: invalidate on change.
  useEffect(() => {
    setClassic((c) => (c.status === "ready" && c.value.datasetVersion !== version ? { status: "idle" } : c));
  }, [version]);

  // V1 baseline (zero budget) for KPIs, 300 ms after the inputs settle.
  const { coverageRadiusM, costPerBinTHB } = v1Settings;
  useEffect(() => {
    if (!data) {
      setBaseline({ status: "idle" });
      return;
    }
    const ac = new AbortController();
    setBaseline((b) => ({ status: "loading", previous: b.status === "ready" ? b.value : null }));
    const t = setTimeout(() => {
      optimizeV1(data, { budgetTHB: 0, maxNewBins: 0, coverageRadiusM, costPerBinTHB }, ac.signal)
        .then((r) => { if (!ac.signal.aborted) setBaseline({ status: "ready", value: r }); })
        .catch((e) => {
          if (!isAbort(e)) setBaseline({ status: "error", error: describeError(e), httpStatus: e instanceof ApiFailure ? e.status : null, previous: null });
        });
    }, 300);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [data, coverageRadiusM, costPerBinTHB, baselineToken]);

  const runClassic = useCallback(async (signal?: AbortSignal): Promise<ClassicRun | null> => {
    if (!data || !version || signal?.aborted) return null;
    classicAbort.current?.abort();
    const ac = new AbortController();
    classicAbort.current = ac;
    const cancel = () => ac.abort();
    signal?.addEventListener("abort", cancel, {once:true});
    const settings = { ...v1Settings };
    setClassic(c => ({status:"loading",previous:c.status === "ready" ? c.value : c.status === "loading" ? c.previous : null}));
    try {
      const result = await optimizeV1(data, settings, ac.signal);
      if (classicAbort.current !== ac || ac.signal.aborted) return null;
      const run = {settings,result,datasetVersion:version,ranAt:new Date().toISOString()};
      setClassic({status:"ready",value:run});
      return run;
    } catch (error) {
      if (classicAbort.current === ac) {
        if (isAbort(error)) setClassic(c => c.status === "loading" && c.previous ? {status:"ready",value:c.previous} : {status:"idle"});
        else setClassic({status:"error",error:describeError(error),httpStatus:error instanceof ApiFailure ? error.status : null,previous:null});
      }
      return null;
    } finally {
      signal?.removeEventListener("abort",cancel);
    }
  }, [data, version, v1Settings]);
  useEffect(() => () => classicAbort.current?.abort(), []);

  const value = useMemo<AppStateValue>(
    () => ({
      hydrated, restored,
      bbox, setBbox, selectStoredSnapshot, snapshotId: version, areaNetwork: snapshot?.network ?? null,
      dataset,
      data,
      version,
      reloadDataset: () => { areaAbort.current?.abort(); setReloadToken((t) => t + 1); },
      fixture: USING_FIXTURE_API,
      baseline,
      retryBaseline: () => setBaselineToken((t) => t + 1),
      v1Settings,
      setV1Settings,
      classic,
      runClassic,
      scenarios: areaScenarios, allScenarios: scenarios, comparisonIds, setComparisonIds,
      saveScenario: (s) => setScenarios((list) => [...list.filter((x) => x.id !== s.id), s]),
      deleteScenario: (id) => {
        setScenarios((list) => list.filter((x) => x.id !== id));
        selectScenario((sel) => (sel === id ? null : sel));
      },
      selectedScenarioId,
      selectScenario,
      storageAvailable,
    }),
    [hydrated, restored, bbox, setBbox, selectStoredSnapshot, snapshot, dataset, data, version, baseline, v1Settings, classic, runClassic, areaScenarios, scenarios, comparisonIds, selectedScenarioId, storageAvailable],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useAppState() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppState outside AppStateProvider");
  return v;
}
