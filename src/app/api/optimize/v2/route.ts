import { handle, planning } from "@/lib/optimization/request";
import { plan } from "@/lib/optimization/v2/service";
import { expandReference } from "@/lib/optimization/v2/resolve-reference";
import { resolveStudyArea } from "@/lib/study-area.server";
export function POST(request: Request) {
  return handle(request, planning, plan, value => expandReference(value, resolveStudyArea));
}
