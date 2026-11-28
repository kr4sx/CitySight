/**
 * Engine release gates. Both independent placement and walking checks pass in
 * tests/integration/engine-release.gate.ts on the audited engine revision, so both are open.
 * A build may re-impose a hold (rollback, or browser tests of held behaviour) with
 * NEXT_PUBLIC_ENGINE_GATES_HOLD=placement,walking.
 */
const hold = new Set((process.env.NEXT_PUBLIC_ENGINE_GATES_HOLD ?? "").split(",").map((s) => s.trim()).filter(Boolean));
export const ENGINE_GATES = {
  placement: !hold.has("placement"),
  walking: !hold.has("walking"),
} as const;
export const GATE_COPY = {
  placement:
    "Held: the current engine revision can propose installations on structures the data marks as excluded (bridges, crossings, steps). Recommendations resume once the engine release gate passes.",
  walking:
    "Held: the current engine revision can resolve snaps at grade-separated crossings to the wrong level. Walking-distance planning resumes once the engine release gate passes.",
};
/** True when the dataset carries installation-exclusion evidence the gated engine would ignore. */
export function hasPlacementExclusions(ways: { binPlacement?: string; excludedPlacementNodes?: number[] }[]): boolean {
  return ways.some((w) => w.binPlacement === "excluded" || (w.excludedPlacementNodes?.length ?? 0) > 0);
}
