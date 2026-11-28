/** The provider can propose these actions. Only a separate user gesture can approve them. */
export function requiresConfirmation(name: string, args: Record<string, unknown>): boolean {
  if (["area_acquire", "scenario_delete", "scenario_overwrite", "workspace_reset"].includes(name)) return true;
  if (name === "planner_brush") return ["erase", "clear", "remove_adjustment"].includes(String(args.action)) || args.tool === "erase";
  if (name === "planner_layout") return ["remove", "reset_bin", "reset_layout"].includes(String(args.action));
  return name === "planner_settings" && args.mode === "expansion";
}
