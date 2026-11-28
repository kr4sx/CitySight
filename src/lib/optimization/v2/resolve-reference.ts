import { validStudyBox, type StudyAreaSnapshot } from "../../study-area";
import type { BBox } from "../../contracts";
import { InputError } from "../spatial";
import { wireDataset } from "./transport";

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
type Lookup = (bbox: BBox) => Promise<StudyAreaSnapshot>;

export async function expandReference(
  input: unknown,
  lookup: Lookup,
): Promise<unknown> {
  if (!isObject(input) || !("datasetRef" in input)) return input;
  const { datasetRef: ref, ...request } = input;
  if (
    !isObject(ref) ||
    Object.keys(ref).length !== 3 ||
    request.version !== "2" ||
    typeof ref.snapshotId !== "string" ||
    !/^[A-Za-z0-9_.:-]{1,128}$/.test(ref.snapshotId) ||
    !Array.isArray(ref.bbox) ||
    !validStudyBox(ref.bbox) ||
    (ref.geometry !== "walking" && ref.geometry !== "observations") ||
    "dataset" in request ||
    "topology" in request ||
    !["demand", "prepare", "evaluate", "generate", "compare"].includes(
      String(request.operation),
    )
  )
    throw new InputError("Invalid dataset reference");
  const walking = ref.geometry === "walking";
  const wantsWalk = (s: unknown) =>
    isObject(s) && isObject(s.distance) && s.distance.mode === "walking";
  const needsNetwork =
    wantsWalk(request.scenario) ||
    (Array.isArray(request.alternatives) &&
      request.alternatives.some((a) => isObject(a) && wantsWalk(a.scenario)));
  if (walking !== needsNetwork)
    throw new InputError("Geometry does not match the distance policy");

  // This lookup reads operator-issued snapshots. A POST cannot initiate acquisition.
  const area = await lookup(ref.bbox);
  if (
    area.snapshotId !== ref.snapshotId ||
    area.bbox.join() !== ref.bbox.join() ||
    area.dataset.mode !== "real" ||
    area.dataset.bbox.join() !== ref.bbox.join()
  )
    throw new InputError(
      "Study area snapshot has changed. Reload the area before evaluating.",
      409,
    );
  if (
    walking &&
    (!area.network || area.network.studyBbox.join() !== ref.bbox.join())
  )
    throw new InputError("Matching pedestrian topology unavailable", 409);
  return { ...request, ...wireDataset(area.dataset, area.network, walking) };
}
