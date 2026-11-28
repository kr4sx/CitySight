import { z } from "zod";
import { plannerTools } from "./planner-tools";
import { areaTools } from "./area-tools";
import { scenarioTools } from "./scenario-tools";
import { dashboardTools } from "./dashboard-tools";

export const assistantTools = [...areaTools, ...plannerTools, ...scenarioTools, ...dashboardTools];
const validators = new Map(assistantTools.map(tool => [
  tool.name, z.fromJSONSchema(tool.parameters as Parameters<typeof z.fromJSONSchema>[0])
]));
if (validators.size !== assistantTools.length) throw new Error("Duplicate assistant tool.");

export function validateTool(name: string, args: unknown): Record<string, unknown> {
  const schema = validators.get(name);
  if (!schema) throw new Error("Unknown planning action.");
  const result = schema.safeParse(args);
  if (!result.success) throw new Error("The requested settings do not match this planning action.");
  return result.data as Record<string, unknown>;
}
