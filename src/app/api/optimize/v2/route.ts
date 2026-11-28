import { handle, planning } from "@/lib/optimization/request";
import { plan } from "@/lib/optimization/v2/service";
export function POST(request: Request) {
  return handle(request, planning, plan);
}
