import "server-only";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_BBOX, type BBox } from "./contracts";
import { containsBox, deriveStudyArea } from "./derive-study-area";
import { readDataset } from "./data/dataset.server";
import { project } from "./data/pedestrian/planning";
import type { PedestrianSnapshot } from "./data/pedestrian/contract";
import { validStudyBox, type StudyAreaSnapshot } from "./study-area";
import { InputError } from "./optimization/spatial";

let pendingPilot: Promise<StudyAreaSnapshot> | undefined;
let validUntil = 0;
async function readPilot(): Promise<StudyAreaSnapshot> {
  const [dataset, bytes] = await Promise.all([
    readDataset(DEFAULT_BBOX),
    readFile(join(process.cwd(), "src/lib/data/pedestrian/siam-chula.v2.json")),
  ]);
  const dates = dataset.sources.flatMap(source => source.fetchedAt ? [Date.parse(source.fetchedAt)] : []);
  if (!dates.length) throw new InputError("The verified stored pilot is unavailable",503);
  dataset.generatedAt = new Date(Math.max(...dates)).toISOString();
  // Freshness changes with the clock. It is displayed from the acquisition dates.
  dataset.warnings = dataset.warnings.filter(note => !note.includes("Historical snapshot (at least one hour old)."));
  dataset.sources = dataset.sources.map(source => ({
    ...source, note: source.note?.replace("Historical snapshot (at least one hour old).","").trim() || undefined,
  }));
  const network = project(JSON.parse(bytes.toString("utf8")) as PedestrianSnapshot);
  const snapshotId = createHash("sha256").update("stored-pilot-v1").update(JSON.stringify(dataset)).update(bytes).digest("hex");
  return {schemaVersion:"1", bbox:DEFAULT_BBOX, snapshotId, dataset, network};
}
export async function resolveStudyArea(bbox: BBox): Promise<StudyAreaSnapshot> {
  if (!validStudyBox(bbox)) throw new InputError("Select a Bangkok rectangle at most 0.02° on each axis",400);
  if (!containsBox(DEFAULT_BBOX,bbox)) throw new InputError("This rectangle has no prepared genuine snapshot. Choose a covered area or reset to Siam–Chula.",404);
  if (!pendingPilot || Date.now() >= validUntil) {
    validUntil = Date.now() + 60_000;
    const load = readPilot();
    pendingPilot = load;
    load.catch(() => { if (pendingPilot === load) pendingPilot = undefined; });
  }
  return deriveStudyArea(await pendingPilot,bbox);
}
