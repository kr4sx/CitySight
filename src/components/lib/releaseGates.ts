/**
 * Engine release gates (docs/DATA_ENGINE_RELEASE_REVIEW.md, tests/integration/engine-release.gate.ts).
 * While a gate is open the frontend holds the affected functionality rather than presenting
 * results that the engine cannot yet compute correctly:
 *  - "placement": excluded structures (bridges, crossings, steps…) can still yield installation
 *    candidates. Generation and manual installation are held when the dataset carries
 *    placement-exclusion evidence that the engine would ignore.
 *  - "walking": tied snaps at grade-separated crossings can resolve to the wrong level.
 *    Walking-distance planning is held.
 * Codex 2 flips these to true (or sets NEXT_PUBLIC_ENGINE_GATES=placement,walking for a build)
 * only for an engine revision on which the release-gate suite passes.
 */
const override = new Set((process.env.NEXT_PUBLIC_ENGINE_GATES ?? "").split(",").map((s) => s.trim()).filter(Boolean));
export const ENGINE_GATES = {
  placement: false || override.has("placement"),
  walking: false || override.has("walking"),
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
