import type { UrbanDataset } from "@/lib/contracts";
import type { PlanningSettingsV2 } from "@/lib/contracts-v2";
import { editorDraft } from "../state/restore";
import { initPlanner, type EditBin, type PlannerState } from "./state";

// Bump when geometry or demand semantics change in a way that invalidates an editable layout.
export const EDITOR_MODEL = "citysight-v2-target-1";
export const draftKey = (dataset: UrbanDataset) => "draft:" + dataset.bbox.join(",");

export function restorePlanner(raw: unknown, dataset: UrbanDataset, snapshotId: string, observed: EditBin[], initial?: PlanningSettingsV2): PlannerState {
  const clean = initPlanner(observed, initial);
  if (raw === undefined) return clean;
  const decoded = editorDraft.safeParse(raw);
  if (!decoded.success) return { ...clean, notice: "The stored editor draft is unreadable. A fresh workspace was opened." };
  const d = decoded.data;
  if (d.snapshotId !== snapshotId || d.model !== EDITOR_MODEL) {
    return { ...clean, notice: "The geographical snapshot or planning model changed. Previous placements and demand adjustments were cleared. Saved reports remain available." };
  }
  const inBox = ({lon,lat}:{lon:number;lat:number}) => lon >= dataset.bbox[0] && lon <= dataset.bbox[2] && lat >= dataset.bbox[1] && lat <= dataset.bbox[3];
  const validLayout = (layout: EditBin[]) => {
    if (new Set(layout.map(b => b.id)).size !== layout.length || !layout.every(inBox)) return false;
    const entries = new Map(layout.map(b => [b.id,b]));
    return observed.every(b => {
      const saved = entries.get(b.id);
      if (!saved || saved.kind !== "existing" || saved.existingBinId !== b.id) return false;
      const fixed = d.settings.mode === "expansion" || d.settings.fixedBinIds.includes(b.id);
      return !fixed || (saved.lon === b.lon && saved.lat === b.lat);
    }) && layout.every(b => b.kind === "new" ? !b.existingBinId : observed.some(o => o.id === b.id && o.id === b.existingBinId));
  };
  if (!d.settings.demand.adjustments.every(inBox) || !validLayout(d.layout) || (d.recommended && !validLayout(d.recommended))) {
    return { ...clean, notice: "Stored placements do not match this inventory. The observed layout has been restored." };
  }
  return {
    ...initPlanner(observed,d.settings), layout: d.layout, nextNewId: d.nextNewId,
    recommended: d.recommended ? { layout: d.recommended, settings: d.settings, seq: 0 } : null,
    notice: "Workspace restored. Re-evaluating this layout against the matching snapshot.",
  };
}

export function savePlanner(snapshotId: string, s: PlannerState) {
  return { model: EDITOR_MODEL, snapshotId, settings: s.settings, layout: s.layout,
    recommended: s.recommended?.layout ?? null, nextNewId: s.nextNewId };
}
