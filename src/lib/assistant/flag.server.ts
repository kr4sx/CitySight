import "server-only";

/** Production and unconfigured builds always serve the ordinary dashboard. */
export function assistantEnabled(): boolean {
  return process.env.CITYSIGHT_PLANNING_ASSISTANT === "true" &&
    process.env.VERCEL_ENV !== "production";
}
