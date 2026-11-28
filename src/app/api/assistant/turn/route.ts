import { assistantEnabled } from "@/lib/assistant/flag.server";
import { handleTurn } from "@/lib/assistant/turn.server";

export const runtime = "nodejs";
export const maxDuration = 60;

export function POST(request: Request) {
  if (!assistantEnabled())
    return Response.json(
      { error: "The assistant is disabled." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  return handleTurn(request);
}
