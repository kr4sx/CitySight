"use client";
import { useMemo } from "react";
import type { LayerSpecification } from "maplibre-gl";
import type { BBox, StreetWay, UrbanDataset, UrbanFeature } from "@/lib/contracts";
import { useGeoJsonLayers, type Appearance } from "./BinMap";
import { bboxPolygon } from "./geo";

export const POINT_KINDS = ["complaint", "bin", "food", "retail", "market", "transit"] as const;
export type PointKind = (typeof POINT_KINDS)[number];
export const POINT_COLOUR: Record<PointKind, string> = {
  complaint: "#B74D43",
  bin: "#123A32",
  food: "#8A5A14",
  retail: "#4F6286",
  market: "#7A4E7E",
  transit: "#2C6C95",
};
export const POINT_GROUP: Record<PointKind, "observed" | "mapped"> = {
  complaint: "observed",
  bin: "mapped",
  food: "mapped",
  retail: "mapped",
  market: "mapped",
  transit: "mapped",
};
export const pointLayerId = (k: PointKind) => `pt-${k}`;

export type Visibility = Record<PointKind | "streets" | "heat" | "coverage", boolean>;
export const DEFAULT_VISIBILITY: Visibility = { complaint: true, bin: true, food: false, retail: false, market: false, transit: false, streets: false, heat: true, coverage: false };

export function pointsGeoJson(features: UrbanFeature[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: features.map((f) => ({ type: "Feature", geometry: { type: "Point", coordinates: [f.lon, f.lat] }, properties: { id: f.id, kind: f.kind, resolved: f.resolved === true } })),
  };
}
export function waysGeoJson(ways: StreetWay[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: ways.map((w) => ({ type: "Feature", geometry: { type: "LineString", coordinates: w.coordinates }, properties: { id: w.id, walkable: w.walkable, highway: w.highway } })),
  };
}

const radius = (base: number) => ["interpolate", ["linear"], ["zoom"], 13, base * 0.6, 15, base, 18, base * 1.7] as unknown as number;

/** Observed and mapped point layers, street network, study outline and selection ring. */
export function DataLayers({ dataset, visibility, selectedId, appearance }: { dataset: UrbanDataset; visibility: Visibility; selectedId: string | null; appearance: Appearance }) {
  const dark = appearance !== "light";
  const points = useMemo(() => pointsGeoJson(dataset.features.filter((f) => f.kind !== "other")), [dataset]);
  const ways = useMemo(() => waysGeoJson(dataset.ways), [dataset]);
  const study = useMemo<GeoJSON.FeatureCollection>(() => ({ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: bboxPolygon(dataset.bbox as BBox) } }] }), [dataset.bbox]);
  const selected = useMemo<GeoJSON.FeatureCollection>(() => {
    const f = selectedId ? dataset.features.find((x) => x.id === selectedId) : null;
    return { type: "FeatureCollection", features: f ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [f.lon, f.lat] } }] : [] };
  }, [dataset, selectedId]);

  const pointLayers = useMemo<LayerSpecification[]>(
    () =>
      POINT_KINDS.map((k) => ({
        id: pointLayerId(k),
        type: "circle",
        source: "cs-points",
        filter: ["==", ["get", "kind"], k],
        layout: { visibility: visibility[k] ? "visible" : "none" },
        paint: {
          "circle-color": k === "bin" && dark ? "#DCE7DC" : POINT_COLOUR[k],
          "circle-radius": radius(k === "bin" ? 5.5 : k === "complaint" ? 4.5 : 3.5),
          "circle-stroke-color": k === "bin" && dark ? "#123A32" : "#FFFFFF",
          "circle-stroke-width": k === "bin" || k === "complaint" ? 1.6 : 1,
          "circle-opacity": k === "complaint" ? ["case", ["get", "resolved"], 0.55, 1] : 0.95,
        },
      })) as LayerSpecification[],
    [visibility, dark],
  );
  const streetLayers = useMemo<LayerSpecification[]>(
    () => [
      { id: "st-walkable", type: "line", source: "cs-streets", filter: ["==", ["get", "walkable"], true], layout: { visibility: visibility.streets ? "visible" : "none", "line-cap": "round" }, paint: { "line-color": dark ? "#9fc4a9" : "#287A55", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.6, 17, 2.2], "line-opacity": 0.8 } },
      // Constant dash array on a separately filtered layer (data-driven dasharray is invalid, F27).
      { id: "st-other", type: "line", source: "cs-streets", filter: ["==", ["get", "walkable"], false], layout: { visibility: visibility.streets ? "visible" : "none" }, paint: { "line-color": dark ? "#8a9590" : "#5F6B65", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.5, 17, 1.6], "line-dasharray": [2, 2], "line-opacity": 0.7 } },
    ] as LayerSpecification[],
    [visibility.streets, dark],
  );
  const studyLayers = useMemo<LayerSpecification[]>(() => [{ id: "study-outline", type: "line", source: "cs-study", paint: { "line-color": dark ? "#DCE7DC" : "#123A32", "line-width": 1.25, "line-dasharray": [4, 3], "line-opacity": 0.7 } }] as LayerSpecification[], [dark]);
  const selLayers = useMemo<LayerSpecification[]>(() => [{ id: "sel-ring", type: "circle", source: "cs-selection", paint: { "circle-radius": 11, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": dark ? "#F7F5F0" : "#172821", "circle-stroke-width": 2 } }] as LayerSpecification[], [dark]);

  useGeoJsonLayers("cs-streets", ways, streetLayers, "cs-anchor-streets");
  useGeoJsonLayers("cs-study", study, studyLayers, "cs-anchor-streets");
  useGeoJsonLayers("cs-points", points, pointLayers, "cs-anchor-points");
  useGeoJsonLayers("cs-selection", selected, selLayers, "cs-anchor-overlay");
  return null;
}

/** Coverage polygons (straight-line display circles) or covered demand cells (walking). */
export function CoverageLayer({ data, visible, appearance, id = "cs-coverage" }: { data: GeoJSON.FeatureCollection | null; visible: boolean; appearance: Appearance; id?: string }) {
  const dark = appearance !== "light";
  const layers = useMemo<LayerSpecification[]>(
    () =>
      [
        { id: id + "-fill", type: "fill", source: id, layout: { visibility: visible ? "visible" : "none" }, paint: { "fill-color": dark ? "#DCE7DC" : "#123A32", "fill-opacity": ["case", ["==", ["get", "state"], "before"], 0.05, 0.09] } },
        { id: id + "-line", type: "line", source: id, layout: { visibility: visible ? "visible" : "none" }, paint: { "line-color": dark ? "#DCE7DC" : "#123A32", "line-opacity": 0.45, "line-width": 1, "line-dasharray": [1, 0] } },
      ] as LayerSpecification[],
    [visible, dark, id],
  );
  useGeoJsonLayers(id, data, layers, "cs-anchor-coverage");
  return null;
}

export function attributionFor(dataset: UrbanDataset | null): string[] {
  if (!dataset) return [];
  if (dataset.mode === "demo") return ["Synthetic demonstration data"];
  const ids = new Set(dataset.sources.map((s) => s.id));
  const out: string[] = [];
  const credits = dataset.sources.filter((s) => s.status !== "unavailable").map((s) => s.attribution);
  for (const c of credits) if (!out.includes(c)) out.push(c);
  if (ids.has("osm") && !out.some((c) => /OpenStreetMap/.test(c))) out.push("© OpenStreetMap contributors");
  return out.length ? ["Data: " + out.join(" · ")] : [];
}
