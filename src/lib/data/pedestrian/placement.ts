type Tags = Record<string, string>;
export function placement(t: Tags, eligible: boolean) {
  const elevated =
    [t.bridge, t.tunnel, t.conveying].some((v) => v && v !== "no") ||
    [t.layer, t.level].some((v) => v && v !== "0");
  return eligible &&
    !elevated &&
    (!t.barrier || t.barrier === "no") &&
    !t.crossing &&
    !["steps", "crossing"].includes(t.highway) &&
    t.footway !== "crossing" &&
    t.sidewalk !== "separate"
    ? "requires_field_verification"
    : "excluded";
}
