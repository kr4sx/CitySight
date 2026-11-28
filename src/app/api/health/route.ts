import "server-only";
export const dynamic = "force-dynamic";
export async function GET() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const privileged =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  const key = privileged || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const configured = Boolean(key && url);
  let reachable = false,
    latencyMs: number | null = null;
  if (url && key) {
    const start = performance.now();
    try {
      const endpoint = new URL(
        "/rest/v1/binsight_health_absent?select=*&limit=0",
        url,
      );
      if (
        endpoint.protocol !== "https:" &&
        !(
          endpoint.protocol === "http:" &&
          ["127.0.0.1", "localhost"].includes(endpoint.hostname)
        )
      )
        throw new Error();
      const response = await fetch(endpoint, {
        headers: {
          apikey: key,
          ...(key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {}),
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      reachable =
        response.status === 404 && (await response.json()).code === "PGRST205";
    } catch {
    } finally {
      latencyMs = Math.round(performance.now() - start);
    }
  }
  return Response.json(
    {
      status: reachable ? "ok" : "degraded",
      supabase: {
        configured,
        serviceRoleConfigured: !!privileged,
        reachable,
        latencyMs,
        ...(!reachable
          ? {
              error: configured
                ? "Database probe unavailable"
                : "Supabase is unconfigured",
            }
          : {}),
      },
      deployment: {
        environment: process.env.VERCEL_ENV ?? "local",
        region: process.env.VERCEL_REGION ?? null,
        commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
      },
      checkedAt: new Date().toISOString(),
    },
    { status: reachable ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
