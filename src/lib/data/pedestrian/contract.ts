import type { BBox, Coordinate } from "../../contracts";

export type Access = "allowed" | "blocked" | "unknown";
export type Placement = "requires_field_verification" | "excluded";

export interface PedestrianNode {
  /** Original OSM node ID in decimal string form. */
  id: string;
  coordinate: Coordinate;
  tags: Record<string, string>;
  passage: Access;
  binPlacement: Placement;
}

export interface PedestrianWay {
  /** Original OSM way ID. Its namespace is separate from node IDs. */
  id: string;
  /** Original order, including repeated closing nodes. */
  nodeIds: string[];
  highway: string;
  tags: Record<string, string>;
  /** Directions relative to nodeIds order, for the general pedestrian profile. */
  footDirections: { forward: Access; backward: Access };
  binPlacement: Placement;
}

export interface PedestrianSnapshot {
  schemaVersion: "2";
  policyVersion: "1";
  mode: "real";
  studyBbox: BBox;
  routingRequestBbox: BBox;
  bufferMetres: number;
  source: {
    id: "osm";
    adapter: "overpass" | "osm-map";
    url: string;
    attribution: string;
    licenseUrl: string;
    retrievedAt: string;
    upstreamTimestamp: string | null;
  };
  nodes: PedestrianNode[];
  ways: PedestrianWay[];
}

