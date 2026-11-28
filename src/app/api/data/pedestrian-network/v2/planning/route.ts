import { network } from "@/lib/data/pedestrian/pilot.server";
export const GET = (req: Request) => network(true, req.url);
