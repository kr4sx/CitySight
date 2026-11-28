import { classic, handle } from "@/lib/optimization/request";
import { optimize } from "@/lib/optimization/engine";
export function POST(request: Request) {
  return handle(request, classic, optimize);
}
