import type { BBox, Coordinate } from "../contracts";
import { projection } from "../optimization/spatial";
import { validStudyBox } from "../study-area";

export const areaPages = {
  overview: "/",
  analysis: "/analysis",
  optimisation: "/optimise",
  classic: "/optimise?classic=1",
  scenarios: "/scenarios",
  reports: "/reports",
  sources: "/data-sources",
} as const;
const string = { type: "string" };
const bboxParam = {
  type: "array",
  items: { type: "number" },
  minItems: 4,
  maxItems: 4,
  description:
    "Exact WGS84 rectangle [west,south,east,north] from the user, prepared list, or area_radius.",
};
const tool = (
  name: string,
  description: string,
  properties: Record<string, unknown> = {},
) => ({
  name,
  description,
  parameters: {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  },
});
export const areaTools = [
  tool(
    "area_inspect",
    "Inspect the live workspace area, loaded snapshot, current page, source counts, walking support and theme.",
  ),
  tool(
    "area_prepared",
    "List the six genuine prepared planning rectangles and their exact coordinates. Select the matching rectangle with area_select_cached.",
  ),
  tool(
    "area_search",
    "Search genuine Bangkok landmark and neighbourhood names or aliases, including Thai. Use the returned ID for a radius. Ask which match the user intended if ambiguous; never invent a point.",
    { query: string },
  ),
  tool(
    "area_radius",
    "Construct the containing rectangle for the requested radius in metres. Set locationId from area_search OR coordinate directly supplied by the user; use null for the other input. Report the square approximation. Also checks polygon and cache availability.",
    {
      locationId: { type: ["string", "null"] },
      coordinate: {
        type: ["array", "null"],
        items: { type: "number" },
        minItems: 2,
        maxItems: 2,
        description:
          "[longitude,latitude] when explicitly supplied by the user.",
      },
      radiusM: { type: "number", exclusiveMinimum: 0 },
    },
  ),
  tool(
    "area_check",
    "Read-only: check a requested rectangle against CitySight's Bangkok boundary, size limits and stored observations.",
    { bbox: bboxParam },
  ),
  tool(
    "area_select_cached",
    "Switch the actual dashboard to this exact rectangle only if its genuine stored snapshot is available; otherwise leave the workspace unchanged.",
    { bbox: bboxParam },
  ),
  tool(
    "area_acquire",
    "After explicit user confirmation, acquire this uncached rectangle under the shared quotas, and select it after reading the complete matching snapshot. Can take three minutes. Existing cached data is reused.",
    { bbox: bboxParam },
  ),
  tool(
    "area_sources",
    "Read source availability, provider epochs, CitySight retrieval times, attribution, caveats and observed feature counts in this snapshot.",
  ),
  tool("area_navigate", "Navigate the dashboard to the specified page.", {
    page: { type: "string", enum: Object.keys(areaPages) },
  }),
  tool(
    "area_theme",
    "Apply the user's requested display theme and persist the preference when storage is available.",
    { theme: { type: "string", enum: ["light", "dark"] } },
  ),
];
export function checkedBox(value: unknown): BBox {
  if (!Array.isArray(value) || !validStudyBox(value))
    throw new Error(
      "Use four finite coordinates wholly inside the Bangkok navigation extent, west,south,east,north, spanning at most 0.02° per axis.",
    );
  return [...value];
}
export function radiusRectangle(center: Coordinate, radiusM: number) {
  if (
    !center.every(Number.isFinite) ||
    center.length !== 2 ||
    !Number.isFinite(radiusM) ||
    radiusM <= 0
  )
    throw new Error(
      "A finite longitude, latitude and positive radius in metres are required.",
    );
  const [lon, lat] = center;
  const { invert } = projection([lon, lat, lon, lat]);
  const [w, s] = invert([-radiusM, -radiusM]),
    [e, n] = invert([radiusM, radiusM]);
  const floor = (n: number) => Math.floor(n * 1e7) / 1e7;
  const ceil = (n: number) => Math.ceil(n * 1e7) / 1e7;
  const bbox = checkedBox([floor(w), floor(s), ceil(e), ceil(n)]);
  return {
    bbox,
    center,
    radiusM,
    approximation:
      "CitySight uses the bounding rectangle of the requested circle in its local metric projection. Corners extend approximately √2 times the radius from the centre; observations and optimisation include those corners.",
  };
}
