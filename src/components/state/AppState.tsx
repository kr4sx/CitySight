"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DEFAULT_BBOX, type OptimizationResult, type OptimizationSettings, type UrbanDataset } from "@/lib/contracts";
import { SESSION_KEY, USING_FIXTURE_API } from "../lib/config";
import { ApiFailure, describeError, getJson, isAbort } from "../lib/http";
import { optimizeV1, V1_DEFAULTS } from "../lib/v1";
import { datasetVersion, type SavedScenario } from "./scenarios";

export type DataMode = "real" | "demo";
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
  mode: DataMode;
  v1Settings: OptimizationSettings;
  scenarios: SavedScenario[];
  selectedScenarioId: string | null;
}
interface AppStateValue {
  hydrated: boolean;
  mode: DataMode;
  setMode: (m: DataMode) => void;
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
  runClassic: () => void;
  scenarios: SavedScenario[];
  saveScenario: (s: SavedScenario) => void;
  deleteScenario: (id: string) => void;
  selectedScenarioId: string | null;
  selectScenario: (id: string | null) => void;
  storageAvailable: boolean;
}
const Ctx = createContext<AppStateValue | null>(null);

function readSession(): Partial<Persisted> | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw) as Partial<Persisted>;
    return v && typeof v === "object" ? v : {};
  } catch {
    return null;
  }
}
const validSettings = (s: unknown): s is OptimizationSettings =>
  !!s && typeof s === "object" && ["budgetTHB", "costPerBinTHB", "coverageRadiusM", "maxNewBins"].every((k) => typeof (s as Record<string, unknown>)[k] === "number");

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [mode, setModeState] = useState<DataMode>("real");
  const [reloadToken, setReloadToken] = useState(0);
  const [dataset, setDataset] = useState<Load<UrbanDataset>>({ status: "idle" });
  const [v1Settings, setV1Settings] = useState<OptimizationSettings>(V1_DEFAULTS);
  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [selectedScenarioId, selectScenario] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<Load<OptimizationResult>>({ status: "idle" });
  const [baselineToken, setBaselineToken] = useState(0);
  const [classic, setClassic] = useState<Load<ClassicRun>>({ status: "idle" });
  const classicAbort = useRef<AbortController | null>(null);

  // Hydrate once on the client.
  useEffect(() => {
    const s = readSession();
    if (s === null) setStorageAvailable(false);
    else {
      if (s.mode === "real" || s.mode === "demo") setModeState(s.mode);
      if (validSettings(s.v1Settings)) setV1Settings(s.v1Settings);
      if (Array.isArray(s.scenarios)) setScenarios(s.scenarios.filter((x) => x && typeof x === "object" && typeof x.id === "string"));
      if (typeof s.selectedScenarioId === "string") selectScenario(s.selectedScenarioId);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const value: Persisted = { mode, v1Settings, scenarios, selectedScenarioId };
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
      setStorageAvailable(true);
    } catch {
      setStorageAvailable(false);
    }
  }, [hydrated, mode, v1Settings, scenarios, selectedScenarioId]);

  // Dataset load: one in-flight request per mode/reload; no silent demo fallback.
  useEffect(() => {
    if (!hydrated) return;
    const ac = new AbortController();
    setDataset((prev) => ({ status: "loading", previous: prev.status === "ready" && prev.value.mode === mode ? prev.value : null }));
    const q = mode === "demo" ? "mode=demo" : `mode=real&bbox=${DEFAULT_BBOX.join(",")}`;
    getJson<UrbanDataset>(`/api/data?${q}`, ac.signal)
      .then((d) => {
        if (d?.schemaVersion !== "1" || d.mode !== mode || !Array.isArray(d.features) || !Array.isArray(d.ways)) throw new ApiFailure("Data service returned an unexpected dataset shape.", 200);
        setDataset({ status: "ready", value: d });
      })
      .catch((e) => {
        if (isAbort(e)) return;
        setDataset({ status: "error", error: describeError(e), httpStatus: e instanceof ApiFailure ? e.status : null, previous: null });
      });
    return () => ac.abort();
  }, [hydrated, mode, reloadToken]);

  const data = dataset.status === "ready" ? dataset.value : null;
  const version = data ? datasetVersion(data) : null;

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
        .then((r) => setBaseline({ status: "ready", value: r }))
        .catch((e) => {
          if (!isAbort(e)) setBaseline({ status: "error", error: describeError(e), httpStatus: e instanceof ApiFailure ? e.status : null, previous: null });
        });
    }, 300);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [data, coverageRadiusM, costPerBinTHB, baselineToken]);

  const runClassic = useCallback(() => {
    if (!data || !version) return;
    classicAbort.current?.abort();
    const ac = new AbortController();
    classicAbort.current = ac;
    const settings = { ...v1Settings };
    setClassic((c) => ({ status: "loading", previous: c.status === "ready" ? c.value : c.status === "loading" ? c.previous : null }));
    optimizeV1(data, settings, ac.signal)
      .then((result) => {
        if (classicAbort.current === ac) setClassic({ status: "ready", value: { settings, result, datasetVersion: version, ranAt: new Date().toISOString() } });
      })
      .catch((e) => {
        if (!isAbort(e) && classicAbort.current === ac) setClassic({ status: "error", error: describeError(e), httpStatus: e instanceof ApiFailure ? e.status : null, previous: null });
      });
  }, [data, version, v1Settings]);
  useEffect(() => () => classicAbort.current?.abort(), []);

  const value = useMemo<AppStateValue>(
    () => ({
      hydrated,
      mode,
      setMode: (m) => setModeState(m),
      dataset,
      data,
      version,
      reloadDataset: () => setReloadToken((t) => t + 1),
      fixture: USING_FIXTURE_API,
      baseline,
      retryBaseline: () => setBaselineToken((t) => t + 1),
      v1Settings,
      setV1Settings,
      classic,
      runClassic,
      scenarios,
      saveScenario: (s) => setScenarios((list) => [...list.filter((x) => x.id !== s.id), s]),
      deleteScenario: (id) => {
        setScenarios((list) => list.filter((x) => x.id !== id));
        selectScenario((sel) => (sel === id ? null : sel));
      },
      selectedScenarioId,
      selectScenario,
      storageAvailable,
    }),
    [hydrated, mode, dataset, data, version, baseline, v1Settings, classic, runClassic, scenarios, selectedScenarioId, storageAvailable],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useAppState() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppState outside AppStateProvider");
  return v;
}
