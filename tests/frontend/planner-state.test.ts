import test from "node:test";
import assert from "node:assert/strict";
import { initPlanner, isModified, plannerReducer, resultStatus, HISTORY_LIMIT, type EditBin, type PlannerState } from "../../src/components/planner/state";
import type { PlannerResult } from "../../src/components/planner/api-v2";

const observed: EditBin[] = [{ id: "osm:node/1", kind: "existing", lon: 100.53, lat: 13.74, existingBinId: "osm:node/1" }];
const fakeResult = (tag: string, layout: { id: string; coordinate: [number, number]; existingBinId?: string }[] = []) =>
  ({ operation: "generate", evaluation: { layout: layout.map((b) => ({ ...b, action: b.existingBinId ? "retain" : "install" })), issues: [], cells: [], metrics: { coveragePct: 1 }, baseline: {}, costs: {} }, tag } as unknown as PlannerResult);
const move = (s: PlannerState, lon: number) => plannerReducer(s, { type: "commitLayout", layout: s.layout.map((b) => ({ ...b, lon })) });

test("expansion starts from observed bins; ideal starts empty", () => {
  assert.equal(initPlanner(observed).layout.length, 1);
  const s = plannerReducer(initPlanner(observed), { type: "settings", patch: { mode: "ideal" } });
  assert.equal(s.layout.length, 0);
});

test("only the exact current edit sequence may apply an evaluation", () => {
  let s = initPlanner(observed);
  const first = s.editSeq;
  s = plannerReducer(s, { type: "evalStart", seq: first });
  s = move(s, 100.531); // newer edit while the first is in flight
  s = plannerReducer(s, { type: "evalSuccess", seq: first, result: fakeResult("stale") });
  assert.equal(s.result, null, "stale response discarded");
  assert.equal(resultStatus(s), "none");
  s = plannerReducer(s, { type: "evalSuccess", seq: s.editSeq, result: fakeResult("fresh") });
  assert.equal((s.result as unknown as { tag: string }).tag, "fresh");
  assert.equal(resultStatus(s), "current");
});

test("a late success for an older sequence cannot overwrite a newer result", () => {
  let s = initPlanner(observed);
  const a = s.editSeq;
  s = move(s, 100.532);
  const b = s.editSeq;
  s = plannerReducer(s, { type: "evalSuccess", seq: b, result: fakeResult("b") });
  s = plannerReducer(s, { type: "evalSuccess", seq: a, result: fakeResult("a") });
  assert.equal((s.result as unknown as { tag: string }).tag, "b");
});

test("a failed sequence is remembered and only Retry or a new edit clears it", () => {
  let s = initPlanner(observed);
  s = plannerReducer(s, { type: "evalSuccess", seq: s.editSeq, result: fakeResult("ok") });
  s = move(s, 100.533);
  s = plannerReducer(s, { type: "evalFailure", seq: s.editSeq, error: "boom" });
  assert.equal(s.errorSeq, s.editSeq);
  assert.equal(resultStatus(s), "failed");
  assert.equal((s.result as unknown as { tag: string }).tag, "ok", "last valid result retained");
  const retried = plannerReducer(s, { type: "retry" });
  assert.equal(retried.errorSeq, null);
  const edited = move(s, 100.534);
  assert.equal(edited.errorSeq, null);
  assert.equal(resultStatus(edited), "stale");
});

test("undo/redo restore layout and adjustments; a new edit clears redo", () => {
  let s = initPlanner(observed);
  s = move(s, 100.535);
  s = plannerReducer(s, { type: "commitAdjustments", adjustments: [{ id: "d1", lon: 100.53, lat: 13.74, radiusM: 120, delta: 0.06, profile: "gaussian" }] });
  s = plannerReducer(s, { type: "undo" });
  assert.equal(s.settings.demand.adjustments.length, 0);
  assert.equal(s.layout[0].lon, 100.535);
  s = plannerReducer(s, { type: "undo" });
  assert.equal(s.layout[0].lon, 100.53);
  s = plannerReducer(s, { type: "redo" });
  assert.equal(s.layout[0].lon, 100.535);
  s = move(s, 100.536);
  assert.equal(s.future.length, 0);
});

test("history keeps at most 100 snapshots", () => {
  let s = initPlanner(observed);
  for (let i = 0; i < HISTORY_LIMIT + 20; i++) s = move(s, 100.53 + i * 1e-5);
  assert.equal(s.past.length, HISTORY_LIMIT);
});

test("a generation that finishes after a newer edit is discarded", () => {
  let s = initPlanner(observed);
  s = plannerReducer(s, { type: "generateStart" });
  const from = s.generatingFrom!;
  s = move(s, 100.537);
  s = plannerReducer(s, { type: "generateSuccess", from, result: fakeResult("gen", [{ id: "site:1", coordinate: [100.54, 13.745] }]) });
  assert.equal(s.recommended, null);
  assert.match(s.notice ?? "", /discarded/);
});

test("generation sets the recommendation; edits mark it modified; reset restores it", () => {
  let s = initPlanner(observed);
  s = plannerReducer(s, { type: "generateStart" });
  s = plannerReducer(s, { type: "generateSuccess", from: s.generatingFrom!, result: fakeResult("gen", [{ id: "osm:node/1", coordinate: [100.53, 13.74], existingBinId: "osm:node/1" }, { id: "site:4", coordinate: [100.54, 13.745] }]) });
  assert.equal(s.layout.length, 2);
  assert.equal(s.resultSeq, s.editSeq, "generated evaluation needs no extra evaluate call");
  assert.equal(isModified(s), false);
  s = plannerReducer(s, { type: "commitLayout", layout: s.layout.map((b) => (b.id === "site:4" ? { ...b, lon: 100.541, manual: true } : b)) });
  assert.equal(isModified(s), true);
  s = plannerReducer(s, { type: "resetBin", id: "site:4" });
  assert.equal(isModified(s), false);
  s = plannerReducer(s, { type: "settings", patch: { mode: "relocation" } });
  assert.equal(s.recommended, null, "mode change clears layout and history");
  assert.equal(s.past.length, 0);
});

test("expansion cannot remove observed bins; existing bins reset to observed coordinates", () => {
  let s = initPlanner(observed);
  assert.equal(plannerReducer(s, { type: "removeBin", id: "osm:node/1" }), s);
  s = plannerReducer(s, { type: "settings", patch: { mode: "relocation" } });
  s = move(s, 100.538);
  s = plannerReducer(s, { type: "resetBin", id: "osm:node/1" });
  assert.equal(s.layout[0].lon, 100.53);
});

test("changing fixed-bin policy preserves new sites and restores original mapped coordinates", () => {
  let s = plannerReducer(initPlanner(observed), {type:"addBin",lon:100.53,lat:13.742});
  const added = s.layout[1];
  s = plannerReducer(s,{type:"settings",patch:{mode:"relocation"}});
  assert.deepEqual(s.layout[1],added);
  s = plannerReducer(s,{type:"commitLayout",layout:[{...s.layout[0],lon:s.layout[0].lon+.001},added]});
  s = plannerReducer(s,{type:"settings",patch:{mode:"expansion"}});
  assert.deepEqual(s.layout,[observed[0],added]);
  assert.equal(s.past.length,0);
});
