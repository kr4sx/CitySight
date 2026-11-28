import type { BBox, Coordinate } from "@/lib/contracts";

/** Display-only geodesy. Engine distances are authoritative; these are used for labels and drawing aids. */
const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: Coordinate, b: Coordinate): number {
  const dLat = rad(b[1] - a[1]),
    dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function insideBBox([lon, lat]: Coordinate, [w, s, e, n]: BBox) {
  return lon >= w && lon <= e && lat >= s && lat <= n;
}
/** Metric circle approximated as a polygon (straight-line display aid only). */
export function circlePolygon(center: Coordinate, radiusM: number, steps = 48): Coordinate[] {
  const dLat = radiusM / ((R * Math.PI) / 180);
  const dLon = dLat / Math.cos(rad(center[1]));
  const ring: Coordinate[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (2 * Math.PI * i) / steps;
    ring.push([center[0] + dLon * Math.cos(t), center[1] + dLat * Math.sin(t)]);
  }
  return ring;
}
export function bboxPolygon([w, s, e, n]: BBox): Coordinate[] {
  return [[w, s], [e, s], [e, n], [w, n], [w, s]];
}
/** Offset a coordinate by metres east/north (local tangent plane). */
export function offsetM([lon, lat]: Coordinate, east: number, north: number): Coordinate {
  const dLat = north / ((R * Math.PI) / 180);
  const dLon = east / ((R * Math.PI) / 180) / Math.cos(rad(lat));
  return [lon + dLon, lat + dLat];
}
export const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
