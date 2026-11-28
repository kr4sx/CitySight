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
export function pointColour(kind: PointKind, dark: boolean) {
  return dark && kind === "bin" ? "#DCE7DC" : POINT_COLOUR[kind];
}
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
    features: ways.map((w) => ({ type: "Feature", geometry: { type: "LineString", coordinates: w.coordinates }, properties: { id: w.id, walkable: w.walkable, highway: w.highway, placement: w.binPlacement ?? "unassessed" } })),
  };
}
/** Vertices the data marks as excluded for installation (crossings, barriers…); routing may still pass. */
export function excludedVerticesGeoJson(ways: StreetWay[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const w of ways) for (const i of w.excludedPlacementNodes ?? []) if (w.coordinates[i]) features.push({ type: "Feature", properties: { id: w.id }, geometry: { type: "Point", coordinates: w.coordinates[i] } });
  return { type: "FeatureCollection", features };
}
/** Street classes: pedestrian routing eligibility and bin-installation eligibility are distinct. */
export const STREET_CLASSES = [
  { id: "install", label: "Walkable · installation lead", colour: "#287A55", darkColour: "#9fc4a9", style: "solid" },
  { id: "routing", label: "Walkable · routing only (bridge, crossing, steps…)", colour: "#2C6C95", darkColour: "#9cc3dd", style: "dotted" },
  { id: "other", label: "Not walkable", colour: "#5F6B65", darkColour: "#8a9590", style: "dashed" },
] as const;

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
          "circle-color": pointColour(k, dark),
          "circle-radius": radius(k === "bin" ? 5.5 : k === "complaint" ? 4.5 : 3.5),
          "circle-stroke-color": k === "bin" && dark ? "#123A32" : "#FFFFFF",
          "circle-stroke-width": k === "bin" || k === "complaint" ? 1.6 : 1,
          "circle-opacity": k === "complaint" ? ["case", ["get", "resolved"], 0.55, 1] : 0.95,
        },
      })) as LayerSpecification[],
    [visibility, dark],
  );
  const streetLayers = useMemo<LayerSpecification[]>(() => {
    const v = visibility.streets ? "visible" : "none";
    const width = ["interpolate", ["linear"], ["zoom"], 13, 0.6, 17, 2.2];
    // Separate filtered layers with constant dash arrays (data-driven dasharray is invalid, F27).
    return [
      { id: "st-install", type: "line", source: "cs-streets", filter: ["all", ["==", ["get", "walkable"], true], ["!=", ["get", "placement"], "excluded"]], layout: { visibility: v, "line-cap": "round" }, paint: { "line-color": dark ? "#9fc4a9" : "#287A55", "line-width": width, "line-opacity": 0.8 } },
      { id: "st-routing", type: "line", source: "cs-streets", filter: ["all", ["==", ["get", "walkable"], true], ["==", ["get", "placement"], "excluded"]], layout: { visibility: v }, paint: { "line-color": dark ? "#9cc3dd" : "#2C6C95", "line-width": width, "line-dasharray": [0.6, 1.6], "line-opacity": 0.9 } },
      { id: "st-other", type: "line", source: "cs-streets", filter: ["==", ["get", "walkable"], false], layout: { visibility: v }, paint: { "line-color": dark ? "#8a9590" : "#5F6B65", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.5, 17, 1.6], "line-dasharray": [2, 2], "line-opacity": 0.7 } },
      { id: "st-excluded-vertex", type: "circle", source: "cs-excluded", layout: { visibility: v }, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 14, 1.5, 18, 4], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": dark ? "#9cc3dd" : "#2C6C95", "circle-stroke-width": 1.2 } },
    ] as LayerSpecification[];
  }, [visibility.streets, dark]);
  const excluded = useMemo(() => excludedVerticesGeoJson(dataset.ways), [dataset]);
  const streetLineLayers = useMemo(() => streetLayers.slice(0, 3), [streetLayers]);
  const vertexLayers = useMemo(() => streetLayers.slice(3), [streetLayers]);
  const studyLayers = useMemo<LayerSpecification[]>(() => [{ id: "study-outline", type: "line", source: "cs-study", paint: { "line-color": dark ? "#DCE7DC" : "#123A32", "line-width": 1.25, "line-dasharray": [4, 3], "line-opacity": 0.7 } }] as LayerSpecification[], [dark]);
  const selLayers = useMemo<LayerSpecification[]>(() => [{ id: "sel-ring", type: "circle", source: "cs-selection", paint: { "circle-radius": 11, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": dark ? "#F7F5F0" : "#172821", "circle-stroke-width": 2 } }] as LayerSpecification[], [dark]);

  useGeoJsonLayers("cs-streets", ways, streetLineLayers, "cs-anchor-streets");
  useGeoJsonLayers("cs-excluded", excluded, vertexLayers, "cs-anchor-streets");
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
