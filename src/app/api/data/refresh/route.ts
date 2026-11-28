import { createHash, timingSafeEqual } from "node:crypto";
import {
  parameters,
  refresh,
  InvalidQuery,
  response,
  failure,
} from "@/lib/data/dataset.server";
import { rpc } from "@/lib/data/store.server";
export const maxDuration = 120;
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const digest = (s: string) => createHash("sha256").update(s).digest();
export async function POST(req: Request) {
  try {
    const token = /^Bearer ([A-Za-z0-9._~+\/=-]{1,256})$/i.exec(
      req.headers.get("authorization") ?? "",
    )?.[1];
    // Hosted refresh is opt-in after the production database passes its privilege checks.
    if (process.env.VERCEL_ENV && (process.env.VERCEL_ENV !== "production" ||
        process.env.CITYSIGHT_REFRESH_ENABLED !== "true")) {
      return token ? response({ error: "Hosted refresh is disabled" }, 403) : response({ error: "Unauthorized" }, 401);
    }
    const operator = process.env.BINSIGHT_REFRESH_TOKEN;
    if (
      !token ||
      (!(operator && timingSafeEqual(digest(operator), digest(token))) &&
        !(
          token.length >= 32 &&
          (await rpc<boolean>("binsight_verify_refresh_token", {
            p_token: token,
          }))
        ))
    )
      return response({ error: "Unauthorized" }, 401);
    const { mode, bbox } = parameters(req.url);
    if (mode !== "real") throw new InvalidQuery("Refresh requires real mode");
    return response(await refresh(bbox));
  } catch (e) {
    return failure(e);
  }
}
