import type { BBox, Coordinate } from "@/lib/contracts";

import { readPreference, writePreference } from "../state/workspace-store";

interface Camera {
  center: Coordinate;
  zoom: number;
}
const key = "cameras";
const maximumViews = 24;
export function cameraKey(bbox: BBox) {
  const page = window.location.pathname;
  const classic = page === "/optimise" && new URLSearchParams(window.location.search).get("classic") === "1";
  return [classic ? "/optimise?classic=1" : page, bbox.join(",")].join("|");
}
function cameras(): Record<string, Camera> {
  const parsed = readPreference(key);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, Camera>)
    : {};
}
export function readCamera(id: string): Camera | undefined {
  try {
    const c = cameras()[id];
    if (
      c &&
      Array.isArray(c.center) &&
      c.center.length === 2 &&
      c.center.every(Number.isFinite) &&
      Math.abs(c.center[0]) <= 180 &&
      Math.abs(c.center[1]) <= 85 &&
      Number.isFinite(c.zoom) &&
      c.zoom >= 11 &&
      c.zoom <= 19
    )
      return c;
  } catch {
    /* An unavailable or damaged browser store leaves the map at the study box. */
  }
}
export function saveCamera(id: string, camera: Camera) {
  try {
    const previous = cameras();
    delete previous[id];
    const entries = Object.entries(previous).slice(1 - maximumViews);
    writePreference(key, Object.fromEntries([...entries, [id, camera]]));
  } catch {
    /* Camera persistence is optional in storage-restricted browsers. */
  }
}

/** Return this view to automatic study-area framing. Other views retain their own camera. */
export function clearCamera(id: string) {
  const views = cameras();
  if (Object.prototype.hasOwnProperty.call(views, id)) {
    delete views[id];
    writePreference(key, views);
  }
}
