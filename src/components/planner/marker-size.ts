/** Diameter in CSS pixels. Sparse and magnified layouts can show ranks inside the marker. */
export function markerDiameter(zoom: number, visibleCount: number) {
  const densityFactor = visibleCount > 40 ? 0.83 : 1;
  return Math.max(
    8,
    Math.min(22, Math.round((11 + (zoom - 14) * 3) * densityFactor)),
  );
}
