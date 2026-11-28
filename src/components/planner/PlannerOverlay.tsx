"use client";
import { useEffect, useMemo, useRef, type Dispatch } from "react";
import type { Marker, Popup, LayerSpecification } from "maplibre-gl";
import type { BBox, Coordinate } from "@/lib/contracts";
import { useGeoJsonLayers, useHeatLayer, useMapContext, type Appearance } from "../map/BinMap";
import { renderHeatImage, type HeatCell } from "../map/heatmap";
import { circlePolygon, insideBBox } from "../map/geo";
import type { DemandAdjustment } from "@/lib/contracts-v2";
import type { PlannerBin, PlannerResult, ViewCandidate } from "./api-v2";
import type { EditBin, PlannerAction } from "./state";
import { eraseAlong, makeDabs, sampleStroke, type BrushSettings, type BrushTool } from "./brush";

import { markerDiameter } from "./marker-size";

export const SNAP_PX = 28;
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export interface OverlayProps {
  bbox: BBox;
  appearance: Appearance;
  layout: EditBin[];
  bins: PlannerBin[];
  observed: EditBin[];
  mode: "expansion" | "relocation" | "ideal";
  fixedIds: string[];
  candidates: ViewCandidate[];
  result: PlannerResult | null;
  heatCells: HeatCell[];
  heatScale: number | null;
  heatOpacity: number;
  heatVisible: boolean;
  coverageVisible: boolean;
  radiusM: number;
  walking: boolean;
  adjustments: DemandAdjustment[];
  showAdjustments: boolean;
  phase?: number | null;
  priorities?: import("@/lib/optimization/v2/installation").InstallationStep[];
  selectedId: string | null;
  tool: BrushTool;
  brush: BrushSettings;
  dispatch: Dispatch<PlannerAction>;
  onDragState: (id: string | null) => void;
  draggingId: string | null;
  showExisting?: boolean;
  showProposed?: boolean;
  showCandidates?: boolean;
  /** Release-gate hold: no bin may be moved. */
  dragDisabled?: boolean;
}

export function canDrag(bin: EditBin, mode: OverlayProps["mode"], fixed: string[]) {
  if (bin.kind === "new") return true;
  if (mode === "relocation") return !fixed.includes(bin.existingBinId ?? "");
  return false; // expansion keeps observed bins; ideal reuses originals only in place
}

function Heat({ cells, scale, opacity, visible, tone }: { cells: HeatCell[]; scale: number | null; opacity: number; visible: boolean; tone: "light" | "dark" }) {
  const image = useMemo(() => renderHeatImage(cells, scale, tone), [cells, scale, tone]);
  useHeatLayer("cs-heat", image, opacity, visible);
  return null;
}

/** Map overlays for the planner: demand, coverage, ghosts, arrows, candidates, DOM markers, brush. */
export function PlannerOverlay(p: OverlayProps) {
  const { map, ml } = useMapContext();
  const dark = p.appearance !== "light";
  const latest = useRef(p);
  latest.current = p;

  /* ---------------------------------------------------------------- coverage */
  const coverage = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!p.coverageVisible || !p.result) return null;
    if (p.walking) {
      // Covered demand cells under walking distance (never straight-line circles).
      const half = 25;
      return {
        type: "FeatureCollection",
        features: p.result.cells
          .filter((c) => c.covered)
          .map((c) => {
            const dLat = half / 111195, dLon = half / (111195 * Math.cos((c.lat * Math.PI) / 180));
            return { type: "Feature", properties: { state: "after" }, geometry: { type: "Polygon", coordinates: [[[c.lon - dLon, c.lat - dLat], [c.lon + dLon, c.lat - dLat], [c.lon + dLon, c.lat + dLat], [c.lon - dLon, c.lat + dLat], [c.lon - dLon, c.lat - dLat]]] } };
          }),
      };
    }
    return { type: "FeatureCollection", features: p.layout.map((b) => ({ type: "Feature", properties: { state: "after" }, geometry: { type: "Polygon", coordinates: [circlePolygon([b.lon, b.lat], p.radiusM)] } })) };
  }, [p.coverageVisible, p.result, p.walking, p.layout, p.radiusM]);
  const coverageLayers = useMemo<LayerSpecification[]>(
    () =>
      [
        { id: "pl-cov-fill", type: "fill", source: "pl-coverage", paint: { "fill-color": dark ? "#DCE7DC" : "#123A32", "fill-opacity": p.walking ? 0.16 : 0.07 } },
        ...(p.walking ? [] : [{ id: "pl-cov-line", type: "line", source: "pl-coverage", paint: { "line-color": dark ? "#DCE7DC" : "#123A32", "line-opacity": 0.4, "line-width": 1 } }]),
      ] as LayerSpecification[],
    [dark, p.walking],
  );
  useGeoJsonLayers("pl-coverage", coverage, coverageLayers, "cs-anchor-coverage");

  /* ------------------------------------------------- ghosts and relocation arrows */
  const ghosts = useMemo<GeoJSON.FeatureCollection>(() => {
    const feats: GeoJSON.Feature[] = [];
    if (p.showExisting === false) return EMPTY;
    if (p.mode === "ideal") for (const o of p.observed) feats.push({ type: "Feature", properties: { kind: "observed" }, geometry: { type: "Point", coordinates: [o.lon, o.lat] } });
    for (const b of p.bins)
      if (b.action === "relocate" && b.originalLon !== null && b.originalLat !== null) {
        feats.push({ type: "Feature", properties: { kind: "origin" }, geometry: { type: "Point", coordinates: [b.originalLon, b.originalLat] } });
        feats.push({ type: "Feature", properties: { kind: "arrow" }, geometry: { type: "LineString", coordinates: [[b.originalLon, b.originalLat], [b.lon, b.lat]] } });
      }
    return { type: "FeatureCollection", features: feats };
  }, [p.mode, p.observed, p.bins, p.showExisting]);
  const ghostLayers = useMemo<LayerSpecification[]>(
    () =>
      [
        { id: "pl-arrow", type: "line", source: "pl-ghosts", filter: ["==", ["get", "kind"], "arrow"], paint: { "line-color": dark ? "#F7F5F0" : "#123A32", "line-width": 1.6, "line-dasharray": [2, 1.5] } },
        { id: "pl-ghost", type: "circle", source: "pl-ghosts", filter: ["!=", ["get", "kind"], "arrow"], paint: { "circle-radius": 6, "circle-color": "rgba(255,255,255,0.75)", "circle-stroke-color": dark ? "#F7F5F0" : "#123A32", "circle-stroke-width": 1.5, "circle-stroke-opacity": 0.85 } },
      ] as LayerSpecification[],
    [dark],
  );
  useGeoJsonLayers("pl-ghosts", ghosts, ghostLayers, "cs-anchor-points");

  /* ------------------------------------------------ candidates + snap (during drag) */
  const candidateFC = useMemo<GeoJSON.FeatureCollection>(
    () => (p.draggingId || p.showCandidates ? { type: "FeatureCollection", features: p.candidates.map((c) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [c.lon, c.lat] } })) } : EMPTY),
    [p.draggingId, p.candidates, p.showCandidates],
  );
  const candLayers = useMemo<LayerSpecification[]>(
    () => [
      { id: "pl-cand", type: "circle", source: "pl-candidates", paint: { "circle-radius": 2.6, "circle-color": dark ? "#DCE7DC" : "#1C4A40", "circle-opacity": 0.55 } },
      { id: "pl-snap", type: "circle", source: "pl-snap", paint: { "circle-radius": 13, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#C27A2C", "circle-stroke-width": 2.5 } },
    ] as LayerSpecification[],
    [dark],
  );
  const candOnly = useMemo(() => candLayers.slice(0, 1), [candLayers]);
  const snapOnly = useMemo(() => candLayers.slice(1), [candLayers]);
  useGeoJsonLayers("pl-candidates", candidateFC, candOnly, "cs-anchor-overlay");
  useGeoJsonLayers("pl-snap", EMPTY, snapOnly, "cs-anchor-overlay");

  /* --------------------------------------------------------- adjustment outlines */
  const adjFC = useMemo<GeoJSON.FeatureCollection>(
    () => ({ type: "FeatureCollection", features: p.showAdjustments ? p.adjustments.map((a) => ({ type: "Feature", properties: { sign: a.delta >= 0 ? "add" : "reduce" }, geometry: { type: "LineString", coordinates: circlePolygon([a.lon, a.lat], a.radiusM, 36) } })) : [] }),
    [p.adjustments, p.showAdjustments],
  );
  const adjLayers = useMemo<LayerSpecification[]>(() => [{ id: "pl-adj", type: "line", source: "pl-adj", paint: { "line-color": ["case", ["==", ["get", "sign"], "add"], "#8A5A14", "#2C6C95"], "line-width": 1, "line-opacity": 0.7, "line-dasharray": [3, 2] } }] as LayerSpecification[], []);
  useGeoJsonLayers("pl-adj", adjFC, adjLayers, "cs-anchor-overlay");
  const brushLayers = useMemo<LayerSpecification[]>(
    () => [
      { id: "pl-brush-fill", type: "fill", source: "pl-brush", paint: { "fill-color": ["case", ["==", ["get", "tool"], "reduce"], "#2C6C95", ["==", ["get", "tool"], "erase"], "#5F6B65", "#C27A2C"], "fill-opacity": ["case", ["==", ["get", "kind"], "dab"], 0.12, 0.04] } },
      { id: "pl-brush-line", type: "line", source: "pl-brush", paint: { "line-color": ["case", ["==", ["get", "tool"], "reduce"], "#2C6C95", ["==", ["get", "tool"], "erase"], "#172821", "#8A5A14"], "line-width": 1.5 } },
    ] as LayerSpecification[],
    [],
  );
  useGeoJsonLayers("pl-brush", EMPTY, brushLayers, "cs-anchor-overlay");

  /* -------------------------------------------------------------------- heat */
  const tone = dark ? "dark" : "light";

  /* ----------------------------------------------------------------- markers */
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLButtonElement; lastDrop: number }>());
  const picker = useRef<Popup | null>(null);
  useEffect(() => () => { picker.current?.remove(); picker.current = null; }, [map, p.layout, p.tool, p.showExisting, p.showProposed]);
  useEffect(() => {
    if (!map) return;
    const element = map.getCanvasContainer();
    const count = p.layout.filter(b => b.kind === "new" ? p.showProposed !== false : p.showExisting !== false).length;
    const scale = () => {
      const diameter = markerDiameter(map.getZoom(), count);
      element.style.setProperty("--cs-bin-size", diameter + "px");
      element.style.setProperty("--cs-bin-rank-size", diameter < 17 ? "0px" : diameter < 20 ? "9px" : "10px");
    };
    scale();
    map.on("zoom", scale);
    return () => { map.off("zoom",scale); };
  }, [map,p.layout,p.showExisting,p.showProposed]);
  useEffect(() => {
    if (!map || !ml) return;
    const current = markers.current;
    const viewById = new Map(p.bins.map((b) => [b.id, b]));
    const seen = new Set<string>();
    const ranks = new Map(p.priorities?.map(step => [step.id, step.rank]));
    for (const b of p.layout) {
      const isNew = b.kind === "new";
      const rank = ranks.get(b.id);
      if (isNew ? p.showProposed === false : p.showExisting === false) continue;
      seen.add(b.id);
      const view = viewById.get(b.id);
      const draggable = !p.dragDisabled && canDrag(b, p.mode, p.fixedIds);
      let entry = current.get(b.id);
      if (!entry) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "cs-marker";
        const marker = new ml.Marker({ element: el, draggable, anchor: "center" }).setLngLat([b.lon, b.lat]).addTo(map);
        const rec = { marker, el, lastDrop: -Infinity };
        current.set(b.id, rec);
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          if (performance.now() - rec.lastDrop < 100) return;
          picker.current?.remove();
          if (e.detail > 0) {
            const pt = map.project(rec.marker.getLngLat());
            const hitRadius = Math.max(window.matchMedia("(pointer: coarse)").matches ? 28 : 14, el.offsetWidth + 4);
            const neighbours = [...current.entries()].filter(([,row]) => map.project(row.marker.getLngLat()).dist(pt) <= hitRadius);
            if (neighbours.length > 1) {
              // Keep every marker at its observed or modelled location. An explicit chooser
              // disambiguates overlapping targets, and selecting a row raises that real marker for dragging.
              const box = document.createElement("div");
              const title = document.createElement("strong");
              title.textContent = `Choose from ${neighbours.length} nearby bins`;
              const list = document.createElement("ol");
              box.append(title, list);
              for (const [id,row] of neighbours) {
                const item = document.createElement("li"), choice = document.createElement("button");
                choice.type = "button";
                choice.textContent = row.el.title;
                choice.dataset.binId = id;
                choice.addEventListener("click", event => {
                  event.stopPropagation();
                  picker.current?.remove();
                  latest.current.dispatch({ type: "select", id });
                  row.el.focus({preventScroll:true});
                });
                item.append(choice); list.append(item);
              }
              picker.current = new ml.Popup({closeOnClick:true, closeOnMove:true, offset:10, className:"cs-bin-picker"})
                .setLngLat(rec.marker.getLngLat()).setDOMContent(box).addTo(map);
              return;
            }
          }
          latest.current.dispatch({ type: "select", id: b.id });
        });
        el.addEventListener("keydown", (e) => {
          if (e.key === "Escape") latest.current.dispatch({ type: "select", id: null });
        });
        marker.on("dragstart", () => {
          picker.current?.remove();
          latest.current.onDragState(b.id); // never opens the inspector mid-gesture
        });
        marker.on("drag", () => {
          const hit = nearestSnap(rec.marker, b.id);
          const src = map.getSource("pl-snap") as { setData?: (d: GeoJSON.FeatureCollection) => void } | undefined;
          src?.setData?.(hit ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: hit } }] } : EMPTY);
        });
        marker.on("dragend", () => { rec.lastDrop = performance.now(); onDrop(rec.marker, b.id); });
        entry = rec;
      }
      const { marker, el } = entry;
      if (marker.isDraggable() !== draggable) marker.setDraggable(draggable);
      const ll = marker.getLngLat();
      if (latest.current.draggingId !== b.id && (ll.lng !== b.lon || ll.lat !== b.lat)) marker.setLngLat([b.lon, b.lat]);
      el.dataset.kind = b.kind;
      el.dataset.manual = String(!!b.manual);
      el.dataset.fixed = String(b.kind === "existing" && p.mode === "relocation" && p.fixedIds.includes(b.existingBinId ?? ""));
      el.dataset.locked = String(!draggable);
      el.dataset.invalid = String(!!view && !view.valid);
      el.dataset.selected = String(p.selectedId === b.id);
      el.dataset.binId = b.id;
      el.dataset.priorityLarge = String((rank ?? 0) >= 100);
      el.dataset.later = String(!!rank && p.phase != null && rank > p.phase);
      el.dataset.priority = rank ? String(rank) : "";
      const text = rank ? String(rank) : "";
      if (el.textContent !== text) el.textContent = text;
      const status = view ? (view.status === "kept" ? "kept" : view.status === "relocated" ? "relocated" : "new") : "pending evaluation";
      el.setAttribute("aria-label", `${rank ? `Priority ${rank} · ` : ""}${isNew ? "New site" : `Mapped basket ${b.existingBinId ?? b.id}`} (${status}${view && !view.valid ? ", invalid" : ""})${draggable ? ", draggable" : ""}. Press Enter to inspect.`);
      el.setAttribute("aria-pressed", String(p.selectedId === b.id));
      el.title = (rank ? `Priority ${rank} · ` : "") + (isNew ? "New site" : `Mapped basket · ${b.existingBinId ?? b.id}`);
    }
    for (const [id, entry] of current)
      if (!seen.has(id)) {
        entry.marker.remove();
        current.delete(id);
      }
  });
  useEffect(
    () => () => {
      for (const { marker } of markers.current.values()) marker.remove();
      markers.current.clear();
    },
    [map],
  );

  function snapTargets(id: string): Coordinate[] {
    const s = latest.current;
    const out: Coordinate[] = s.candidates.map((c) => [c.lon, c.lat]);
    const bin = s.layout.find((b) => b.id === id);
    const orig = bin?.existingBinId ? s.observed.find((o) => o.existingBinId === bin.existingBinId) : null;
    if (orig) out.push([orig.lon, orig.lat]);
    return out;
  }
  function nearestSnap(marker: Marker, id: string): Coordinate | null {
    if (!map) return null;
    const pt = map.project(marker.getLngLat());
    let best: Coordinate | null = null, bd = SNAP_PX;
    for (const c of snapTargets(id)) {
      const q = map.project(c);
      const d = Math.hypot(q.x - pt.x, q.y - pt.y);
      if (d <= bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }
  function onDrop(marker: Marker, id: string) {
    const s = latest.current;
    const bin = s.layout.find((b) => b.id === id);
    s.onDragState(null);
    (map?.getSource("pl-snap") as { setData?: (d: GeoJSON.FeatureCollection) => void } | undefined)?.setData?.(EMPTY);
    if (!bin) return;
    const ll = marker.getLngLat();
    const revert = (notice: string) => {
      marker.setLngLat([bin.lon, bin.lat]);
      s.dispatch({ type: "notice", notice });
    };
    if (!insideBBox([ll.lng, ll.lat], s.bbox)) return revert("Outside the study area — the bin returned to its previous position.");
    let target: Coordinate = [ll.lng, ll.lat];
    if (s.candidates.length) {
      const snap = nearestSnap(marker, id);
      if (!snap) return revert(`No eligible street position within ${SNAP_PX} px — drop the bin onto a highlighted candidate point.`);
      target = snap;
    }
    marker.setLngLat(target);
    s.dispatch({ type: "commitLayout", layout: s.layout.map((b) => (b.id === id ? { ...b, lon: target[0], lat: target[1], manual: true } : b)), select: id, notice: null });
  }

  /* ------------------------------------------------------------- brush input */
  useEffect(() => {
    if (!map) return;
    const painting = p.tool !== "select";
    const handlers = [map.dragPan, map.boxZoom, map.doubleClickZoom, map.touchZoomRotate, map.dragRotate];
    if (painting) handlers.forEach((h) => h.disable());
    else {
      handlers.forEach((h) => h.enable());
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
    }
    const el = map.getCanvasContainer();
    el.style.cursor = painting ? "crosshair" : "";
    // Markers must not swallow paint strokes (F23).
    map.getContainer().classList.toggle("cs-painting", painting);
    if (!painting) return;
    let path: Coordinate[] | null = null;
    let pointerId: number | null = null;
    const setBrush = (fc: GeoJSON.FeatureCollection) => (map.getSource("pl-brush") as { setData?: (d: GeoJSON.FeatureCollection) => void } | undefined)?.setData?.(fc);
    const lngLat = (e: PointerEvent): Coordinate => {
      const r = el.getBoundingClientRect();
      const ll = map.unproject([e.clientX - r.left, e.clientY - r.top]);
      return [ll.lng, ll.lat];
    };
    const preview = (cursor: Coordinate) => {
      const s = latest.current;
      const feats: GeoJSON.Feature[] = [{ type: "Feature", properties: { tool: s.tool, kind: "cursor" }, geometry: { type: "Polygon", coordinates: [circlePolygon(cursor, s.brush.radiusM, 40)] } }];
      if (path && s.tool !== "erase") for (const d of sampleStroke(path, s.brush.radiusM)) feats.push({ type: "Feature", properties: { tool: s.tool, kind: "dab" }, geometry: { type: "Polygon", coordinates: [circlePolygon(d, s.brush.radiusM, 32)] } });
      setBrush({ type: "FeatureCollection", features: feats });
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest(".maplibregl-ctrl")) return;
      e.preventDefault();
      pointerId = e.pointerId;
      el.setPointerCapture(e.pointerId);
      path = [lngLat(e)];
      preview(path[0]);
    };
    const move = (e: PointerEvent) => {
      const c = lngLat(e);
      if (path && e.pointerId === pointerId) path.push(c);
      preview(c);
    };
    const up = (e: PointerEvent) => {
      if (!path || e.pointerId !== pointerId) return;
      const s = latest.current;
      const stroke = path.filter((c) => insideBBox(c, s.bbox));
      path = null;
      pointerId = null;
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        /* released */
      }
      setBrush(EMPTY);
      if (!stroke.length) return s.dispatch({ type: "notice", notice: "Demand can only be painted inside the study area." });
      commitStroke(stroke);
    };
    const leave = () => {
      if (!path) setBrush(EMPTY);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave);
      el.style.cursor = "";
      try {
        map.getContainer().classList.remove("cs-painting");
        if (map.getStyle()) {
          handlers.forEach((h) => h.enable());
          map.dragRotate.disable();
          map.touchZoomRotate.disableRotation();
          setBrush(EMPTY);
        }
      } catch {
        /* map removed */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, p.tool]);

  function commitStroke(stroke: Coordinate[]) {
    const s = latest.current;
    if (s.tool === "erase") {
      const next = eraseAlong(s.adjustments, stroke, s.brush.radiusM);
      if (next.length === s.adjustments.length) return s.dispatch({ type: "notice", notice: "No demand adjustments under the eraser." });
      return s.dispatch({ type: "commitAdjustments", adjustments: next });
    }
    if (s.tool !== "add" && s.tool !== "reduce") return;
    const { dabs, truncated } = makeDabs(sampleStroke(stroke, s.brush.radiusM), s.brush, s.tool, s.adjustments.length);
    if (!dabs.length) return s.dispatch({ type: "notice", notice: "The engine accepts at most 32 demand adjustments. Erase or reset some before painting more." });
    s.dispatch({ type: "commitAdjustments", adjustments: [...s.adjustments, ...dabs], notice: truncated ? "Stroke shortened: the engine accepts at most 32 demand adjustments." : null });
  }

  return <Heat cells={p.heatCells} scale={p.heatScale} opacity={p.heatOpacity} visible={p.heatVisible} tone={tone} />;
}

/** Apply a brush dab at an explicit coordinate (touch / keyboard alternative to painting). */
export function dabAt(center: Coordinate, tool: BrushTool, brush: BrushSettings, adjustments: DemandAdjustment[], bbox: BBox): { adjustments: DemandAdjustment[]; notice: string | null } {
  if (!insideBBox(center, bbox)) return { adjustments, notice: "The map centre is outside the study area." };
  if (tool === "erase") return { adjustments: eraseAlong(adjustments, [center], brush.radiusM), notice: null };
  if (tool !== "add" && tool !== "reduce") return { adjustments, notice: null };
  const { dabs } = makeDabs([center], brush, tool, adjustments.length);
  return dabs.length ? { adjustments: [...adjustments, ...dabs], notice: null } : { adjustments, notice: "The engine accepts at most 32 demand adjustments." };
}
