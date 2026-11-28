import { createClient } from "@supabase/supabase-js";
export function browserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key)
    throw new Error("Public Supabase configuration unavailable");
  return createClient(url, key);
}
