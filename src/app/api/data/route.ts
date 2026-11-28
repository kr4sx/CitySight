import {
  parameters,
  readDataset,
  response,
  failure,
} from "@/lib/data/dataset.server";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    const { bbox } = parameters(req.url);
    return response(await readDataset(bbox));
  } catch (e) {
    return failure(e);
  }
}
