import "server-only";
import { jsonRequest } from "./provider";
export async function rpc<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const origin =
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!origin || !key) throw new Error("Data store is not configured");
  const url = new URL(origin);
  if (
    url.username ||
    url.password ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw new Error("Invalid store URL");
  const headers: Record<string, string> = {
    apikey: key,
    "Content-Type": "application/json",
  };
  if (key.split(".").length === 3) headers.Authorization = "Bearer " + key;
  return (await jsonRequest(
    new URL("/rest/v1/rpc/" + name, url).href,
    { method: "POST", headers, body: JSON.stringify(args) },
    10000,
  )) as T;
}
