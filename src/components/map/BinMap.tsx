"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Map as MLMap, LayerSpecification, StyleSpecification, GeoJSONSourceSpecification, ImageSource, GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import type { BBox } from "@/lib/contracts";
import { cameraKey, readCamera, saveCamera } from "./camera";
import type { HeatImage } from "./heatmap";

export type Appearance = "light" | "dark" | "focus";
type ML = typeof import("maplibre-gl");
/** Byte-identical copy of node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs (checked by tests/frontend/assets.test.ts). */
export const MAPLIBRE_WORKER = "/vendor/maplibre-gl-worker-6.20.0.mjs";

const STYLE_URL: Record<Appearance, string> = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
  focus: "https://tiles.openfreemap.org/styles/dark",
};
/** Anchor layers keep our overlays in a stable order regardless of which hook adds first. */
export const ANCHORS = ["cs-anchor-heat", "cs-anchor-coverage", "cs-anchor-streets", "cs-anchor-points", "cs-anchor-overlay"] as const;
export type Anchor = (typeof ANCHORS)[number];

const styleCache = new Map<string, Promise<StyleSpecification | null>>();
function probeStyle(url: string): Promise<StyleSpecification | null> {
  let p = styleCache.get(url);
  if (!p) {
    p = (async () => {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 8000);
      try {
        const res = await fetch(url, { signal: ac.signal });
        if (!res.ok) return null;
        const json = (await res.json()) as StyleSpecification;
        return json?.version === 8 && Array.isArray(json.layers) ? json : null;
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    })();
    p.then((v) => v === null && styleCache.delete(url));
    styleCache.set(url, p);
  }
  return p;
}
/** Subdued "focus" basemap: dark style with fills/lines dimmed and labels preserved. */
function subdue(style: StyleSpecification): StyleSpecification {
  const s = structuredClone(style);
  for (const l of s.layers) {
    const paint = ((l as { paint?: Record<string, unknown> }).paint ??= {});
    if (l.type === "fill") paint["fill-opacity"] = 0.45;
    if (l.type === "line") paint["line-opacity"] = 0.4;
    if (l.type === "symbol") paint["text-opacity"] = 0.85;
  }
  return s;
}
function fallbackStyle(appearance: Appearance): StyleSpecification {
  return { version: 8, sources: {}, layers: [{ id: "cs-plain", type: "background", paint: { "background-color": appearance === "light" ? "#EFECE4" : "#1b2420" } }] };
}

interface MapCtx {
  map: MLMap | null;
  ml: ML | null;
  epoch: number;
}
const Ctx = createContext<MapCtx>({ map: null, ml: null, epoch: 0 });
export const useMapContext = () => useContext(Ctx);

const alive = (map: MLMap | null): map is MLMap => {
  if (!map) return false;
  try {
    return !!map.getStyle();
  } catch {
    return false;
  }
};

/** Adds (per style epoch) a GeoJSON source plus layers; updates data in place afterwards. */
export function useGeoJsonLayers(id: string, data: GeoJSON.FeatureCollection | null, layers: LayerSpecification[], anchor: Anchor, extra?: Partial<GeoJSONSourceSpecification>) {
  const { map, epoch } = useMapContext();
  const dataRef = useRef(data);
  dataRef.current = data;
  useEffect(() => {
    if (!alive(map)) return;
    const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
    if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: dataRef.current ?? empty, ...extra });
    for (const l of layers) if (!map.getLayer(l.id)) map.addLayer(l, map.getLayer(anchor) ? anchor : undefined);
    return () => {
      if (!alive(map)) return;
      try {
        for (const l of layers) if (map.getLayer(l.id)) map.removeLayer(l.id);
        if (map.getSource(id)) map.removeSource(id);
      } catch {
        /* map torn down */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, epoch, id, layers, anchor]);
  useEffect(() => {
    if (!alive(map)) return;
    const src = map.getSource(id) as GeoJSONSource | undefined;
    src?.setData(data ?? { type: "FeatureCollection", features: [] });
  }, [map, epoch, id, data]);
}

/** One georeferenced image source; the URL/corners change only when the cache key changes. */
export function useHeatLayer(id: string, image: HeatImage | null, opacity: number, visible: boolean) {
  const { map, epoch } = useMapContext();
  const key = useRef<string | null>(null);
  useEffect(() => {
    if (!alive(map)) return;
    const layerId = id + "-layer";
    const remove = () => {
      try {
        if (map.getLayer(layerId)) map.removeLayer(layerId);
        if (map.getSource(id)) map.removeSource(id);
      } catch {
        /* torn down */
      }
      key.current = null;
    };
    if (!image) {
      remove();
      return;
    }
    const src = map.getSource(id) as ImageSource | undefined;
    if (!src) {
      map.addSource(id, { type: "image", url: image.url, coordinates: image.coordinates });
      map.addLayer(
        { id: layerId, type: "raster", source: id, paint: { "raster-opacity": opacity, "raster-resampling": "linear", "raster-fade-duration": 0 }, layout: { visibility: visible ? "visible" : "none" } },
        map.getLayer("cs-anchor-heat") ? "cs-anchor-heat" : undefined,
      );
    } else if (key.current !== image.key) src.updateImage({ url: image.url, coordinates: image.coordinates });
    key.current = image.key;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, epoch, id, image?.key]);
  useEffect(() => {
    if (!alive(map) || !map.getLayer(id + "-layer")) return;
    map.setPaintProperty(id + "-layer", "raster-opacity", opacity);
    map.setLayoutProperty(id + "-layer", "visibility", visible ? "visible" : "none");
  }, [map, epoch, id, opacity, visible, image?.key]);
  useEffect(
    () => () => {
      if (!alive(map)) return;
      try {
        if (map.getLayer(id + "-layer")) map.removeLayer(id + "-layer");
        if (map.getSource(id)) map.removeSource(id);
      } catch {
        /* torn down */
      }
    },
    [map, id],
  );
}

export interface BinMapProps {
  bbox: BBox;
  appearance: Appearance;
  attribution: string[];
  className?: string;
  label: string;
  /** Point layers that may be picked by click (pointer only; keyboard users use the lists). */
  pickLayers?: string[];
  onPick?: (hit: { layer: string; id: string } | null, lngLat: [number, number], e: MapMouseEvent) => void;
  interactive?: boolean;
  areaNavigator?: boolean;
  children?: ReactNode;
  onMap?: (map: MLMap | null) => void;
}

export function BinMap({ bbox, appearance, attribution, className = "", label, pickLayers = [], onPick, interactive = true, areaNavigator = false, children, onMap }: BinMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<MapCtx>({ map: null, ml: null, epoch: 0 });
  const [basemap, setBasemap] = useState<"loading" | "ok" | "unavailable">("loading");
  const mapRef = useRef<MLMap | null>(null);
  const bboxKey = bbox.join(",");
  const activeBox = useRef(bbox);
  activeBox.current = bbox;
  const currentCameraKey = useRef("");
  const pickRef = useRef({ pickLayers, onPick });
  pickRef.current = { pickLayers, onPick };
  const attributionKey = attribution.join(" · ");
  const appearanceRef = useRef(appearance);

  // Create once.
  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;
    (async () => {
      const ml: ML = await import("maplibre-gl");
      // MapLibre 6 resolves its worker next to the bundled chunk; serve the pinned, self-contained worker asset instead.
      if (!ml.getWorkerUrl().includes(MAPLIBRE_WORKER)) ml.setWorkerUrl(new URL(MAPLIBRE_WORKER, window.location.origin).href);
      const first = appearanceRef.current;
      const probed = await probeStyle(STYLE_URL[first]);
      if (disposed || !container.current) return;
      setBasemap(probed ? "ok" : "unavailable");
      const style = probed ? (first === "focus" ? subdue(probed) : probed) : fallbackStyle(first);
      const bounds = activeBox.current;
      currentCameraKey.current = cameraKey(bounds);
      const previous = areaNavigator ? undefined : readCamera(currentCameraKey.current);
      const map = new ml.Map({
        container: container.current,
        style,
        ...(previous ? previous : { bounds: [[bounds[0], bounds[1]], [bounds[2], bounds[3]]] as [[number, number], [number, number]] }),
        fitBoundsOptions: { padding: 24 },
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxZoom: 19,
        minZoom: areaNavigator ? 6 : 11,
        interactive,
      });
      map.touchZoomRotate.disableRotation();
      map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new ml.AttributionControl({ compact: false, customAttribution: attributionKey }), "bottom-right");
      map.on("style.load", () => {
        if (disposed) return;
        const layers = map.getStyle().layers ?? [];
        // Keep overlays above every basemap fill/line (buildings, roads) and below the labels that follow them.
        let lastGeometry = -1;
        layers.forEach((l, i) => {
          if (l.type !== "symbol" && !l.id.startsWith("cs-")) lastGeometry = i;
        });
        const firstSymbol = layers.slice(lastGeometry + 1).find((l) => l.type === "symbol")?.id;
        const hidden = (id: string): LayerSpecification => ({ id, type: "background", layout: { visibility: "none" }, paint: {} });
        for (const a of ANCHORS.slice(0, 3)) if (!map.getLayer(a)) map.addLayer(hidden(a), firstSymbol);
        for (const a of ANCHORS.slice(3)) if (!map.getLayer(a)) map.addLayer(hidden(a));
        setState((s) => ({ map, ml, epoch: s.epoch + 1 }));
      });
      map.on("click", (e) => {
        const { pickLayers: ids, onPick: cb } = pickRef.current;
        if (!cb) return;
        const present = ids.filter((id) => map.getLayer(id));
        const box: [[number, number], [number, number]] = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]];
        const hits = present.length ? map.queryRenderedFeatures(box, { layers: present }) : [];
        const f = hits[0];
        cb(f ? { layer: f.layer.id, id: String(f.properties?.id ?? "") } : null, [e.lngLat.lng, e.lngLat.lat], e);
      });
      map.on("mousemove", (e) => {
        const ids = pickRef.current.pickLayers.filter((id) => map.getLayer(id));
        if (!ids.length) return;
        const hit = map.queryRenderedFeatures([[e.point.x - 4, e.point.y - 4], [e.point.x + 4, e.point.y + 4]], { layers: ids }).length > 0;
        map.getCanvas().style.cursor = hit ? "pointer" : "";
      });
      if (!areaNavigator) map.on("moveend", () => {
        if (mapRef.current !== map) return;
        const { lng, lat } = map.getCenter();
        saveCamera(currentCameraKey.current, { center: [lng, lat], zoom: map.getZoom() });
      });
      mapRef.current = map;
      // Read-only handle for browser tests (projecting engine coordinates to screen positions).
      if (!areaNavigator) (window as unknown as { __citysightMap?: MLMap }).__citysightMap = map;
      observer = new ResizeObserver(() => {
        if (alive(map)) map.resize();
      });
      observer.observe(container.current);
    })();
    return () => {
      disposed = true;
      observer?.disconnect();
      const map = mapRef.current;
      mapRef.current = null;
      setState({ map: null, ml: null, epoch: 0 });
      try {
        map?.remove();
      } catch {
        /* already removed */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    onMap?.(state.map);
  }, [state.map, onMap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || areaNavigator) return;
    const b = activeBox.current;
    const key = cameraKey(b);
    if (key === currentCameraKey.current) return;
    map.stop();
    currentCameraKey.current = key;
    const previous = readCamera(key);
    if (previous) map.jumpTo(previous);
    else map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 24, duration: 0 });
  }, [bboxKey, areaNavigator]);

  // Appearance change: swap the basemap; overlays re-add on the next style epoch.
  useEffect(() => {
    if (appearanceRef.current === appearance) return;
    appearanceRef.current = appearance;
    const map = mapRef.current;
    if (!alive(map)) return;
    let cancelled = false;
    probeStyle(STYLE_URL[appearance]).then((probed) => {
      if (cancelled || !alive(map)) return;
      setBasemap(probed ? "ok" : "unavailable");
      map.setStyle(probed ? (appearance === "focus" ? subdue(probed) : probed) : fallbackStyle(appearance), { diff: false });
    });
    return () => {
      cancelled = true;
    };
  }, [appearance]);

  return (
    <div className={`${/\b(absolute|fixed)\b/.test(className) ? "" : "relative"} isolate overflow-hidden bg-ivory-deep select-none ${className}`}>
      <div ref={container} className="h-full w-full" role="region" aria-label={label} />
      {basemap === "unavailable" && (
        <p className="pointer-events-none absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-md bg-surface/95 px-2.5 py-1 text-[11px] text-muted shadow-sm">
          Basemap unavailable — data layers shown on a plain background
        </p>
      )}
      {!state.map && (
        <div className="absolute inset-0 grid place-items-center text-[13px] text-muted" aria-hidden="true">
          Loading map…
        </div>
      )}
      <Ctx.Provider value={state}>{children}</Ctx.Provider>
    </div>
  );
}

/** Shared static layer specs (memoised once). */
export function useStaticSpecs<T>(factory: () => T): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(factory, []);
}
