import type { BBox, Coordinate } from "@/lib/contracts";
import { BANGKOK_EXTENT, MAX_AREA_SPAN, validStudyBox } from "@/lib/study-area";
import { haversineM, round6 } from "./geo";

export function rectangleBetween(a: Coordinate, b: Coordinate): BBox {
  return [
    round6(Math.min(a[0], b[0])),
    round6(Math.min(a[1], b[1])),
    round6(Math.max(a[0], b[0])),
    round6(Math.max(a[1], b[1])),
  ];
}
export function rectangleCorners([w, s, e, n]: BBox): Coordinate[] {
  return [
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ];
}
export function rectangleMetrics([w, s, e, n]: BBox) {
  const y = (s + n) / 2;
  const width = haversineM([w, y], [e, y]),
    height = haversineM([w, s], [w, n]);
  return { width, height, squareKm: (width * height) / 1e6 };
}
export function rectangleError(b: BBox) {
  if (!b.every(Number.isFinite))
    return "Enter all four coordinates as decimal degrees.";
  const [w, s, e, n] = b,
    [minX, minY, maxX, maxY] = BANGKOK_EXTENT;
  if (w >= e || s >= n) return "Set west below east and south below north.";
  if (w < minX || s < minY || e > maxX || n > maxY)
    return "Move the rectangle inside the Bangkok selection extent.";
  if (validStudyBox(b)) return null;
  return `Reduce the rectangle to at most ${MAX_AREA_SPAN}° on each side (about 2.2 km).`;
}
