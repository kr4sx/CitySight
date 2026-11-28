import {
  parameters,
  readDataset,
  demonstration,
  response,
  failure,
} from "@/lib/data/dataset.server";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    const { mode, bbox } = parameters(req.url);
    return response(
      mode === "demo" ? demonstration() : await readDataset(bbox),
    );
  } catch (e) {
    return failure(e);
  }
}
