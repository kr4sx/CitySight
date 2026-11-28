/** Both independent placement and walking checks pass in tests/integration/engine-release.gate.ts. */
export const ENGINE_GATES = {
  placement: true,
  walking: true,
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
