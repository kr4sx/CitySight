import "server-only";

/** Production requires an explicit release opt-in in addition to the general feature flag. */
export function assistantEnabled(): boolean {
  return process.env.CITYSIGHT_PLANNING_ASSISTANT === "true" &&
    (process.env.VERCEL_ENV !== "production" || process.env.CITYSIGHT_PRODUCTION_ASSISTANT === "true");
}
