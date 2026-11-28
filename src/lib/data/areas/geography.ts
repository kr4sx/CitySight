import { createHash } from "node:crypto";
import type { BBox } from "../../contracts";
import { validStudyBox } from "../../study-area";
import boundary from "./bangkok-boundary.json";
import { DEFAULT_BBOX } from "../../contracts";
import { ROUTING_BOX } from "../pedestrian/ingest";
import { intersects } from "../osm";
import type { Coordinate } from "../../contracts";

const rings = boundary.geometry.coordinates as Coordinate[][];

function inRing(x: number, y: number, ring: Coordinate[]) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = ring[i - 1],
      [c, d] = ring[i];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a)
      inside = !inside;
  }
  return inside;
}

export class InvalidArea extends Error {}
export function parseArea(input: string | null): BBox {
  const fields = input?.split(",") ?? [];
  if (fields.length !== 4 || fields.some((v) => !/^-?\d+(?:\.\d+)?$/.test(v)))
    throw new InvalidArea(
      "Expected four WGS84 decimal coordinates in west,south,east,north order",
    );
  const box = fields.map(Number);
  if (!validStudyBox(box))
    throw new InvalidArea(
      "Rectangle is outside the navigation extent, reversed or exceeds 0.02 degrees",
    );
  // One interior corner and no boundary touching the closed rectangle imply full containment.
  if (
    !inRing(box[0], box[1], rings[0]) ||
    rings.slice(1).some((r) => inRing(box[0], box[1], r)) ||
    rings.some((r) => intersects(r, box))
  )
    throw new InvalidArea("Rectangle must lie wholly inside Bangkok");
  return box;
}
export function areaId(box: BBox) {
  return (
    "bkk-" + createHash("sha256").update(JSON.stringify(box)).digest("hex")
  );
}
export function routingBox(box: BBox): BBox {
  if (box.join() === DEFAULT_BBOX.join()) return [...ROUTING_BOX];
  // Expand outward at the more northerly latitude, with margin for ellipsoidal scale.
  const dy = 300 / 110000,
    dx = dy / Math.cos(((box[3] + dy) * Math.PI) / 180);
  const floor = (n: number) => Math.floor(n * 1e6) / 1e6,
    ceil = (n: number) => Math.ceil(n * 1e6) / 1e6;
  return [
    floor(box[0] - dx),
    floor(box[1] - dy),
    ceil(box[2] + dx),
    ceil(box[3] + dy),
  ];
}
