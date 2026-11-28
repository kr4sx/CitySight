import { z } from "zod";

const id = z.string().min(1).max(180).nullable();
const longitude = z.number().min(-180).max(180).nullable();
const latitude = z.number().min(-90).max(90).nullable();
const offset = z.int().min(0).max(6000).nullable();
const limit = z.int().min(1).max(10).nullable();
const money = z.number().min(0).max(1e9);
const weight = z.number().min(0).max(1).nullable();

export const plannerSchemas = {
  planner_inspect: z.strictObject({}),
  planner_display: z.strictObject({
    basemap: z.enum(["theme", "light", "dark", "focus"]).nullable(),
    demandView: z.enum(["scenario", "observed"]).nullable(),
    opacity: z.number().min(0.2).max(1).nullable(),
    showHeat: z.boolean().nullable(),
    showExisting: z.boolean().nullable(),
    showProposed: z.boolean().nullable(),
    showCandidates: z.boolean().nullable(),
    showCoverage: z.boolean().nullable(),
    showAdjustments: z.boolean().nullable(),
    inspectionOpen: z.boolean().nullable(),
    rescaleHeat: z.boolean().nullable(),
  }),
  planner_settings: z.strictObject({
    mode: z.enum(["expansion", "relocation"]).nullable(),
    objective: z.enum(["budget", "target"]).nullable(),
    distanceMode: z.enum(["euclidean", "network"]).nullable(),
    budgetTHB: money.nullable(),
    targetBudgetTHB: money.nullable(),
    removeTargetBudget: z.boolean().nullable(),
    installCostTHB: z.number().min(0.01).max(1e9).nullable(),
    relocationCostTHB: money.nullable(),
    maxNewBins: z.int().min(0).max(150).nullable(),
    coverageRadiusM: z.number().min(25).max(600).nullable(),
    targetCoveragePct: z.number().min(0).max(100).nullable(),
    minSeparationM: z.number().min(20).max(200).nullable(),
  }),
  planner_demand: z.strictObject({
    action: z.enum(["configure", "hotspots"]),
    method: z.enum(["kde", "grid"]).nullable(),
    preset: z
      .enum(["balanced", "complaint_driven", "commercial", "transit_focused"])
      .nullable(),
    complaint: weight,
    food: weight,
    market: weight,
    retail: weight,
    transit: weight,
    bandwidthM: z.number().min(15).max(300).nullable(),
    offset,
    limit,
  }),
  planner_brush: z.strictObject({
    action: z.enum(["configure", "dab", "remove_adjustment", "clear", "list"]),
    tool: z.enum(["select", "add", "reduce", "erase"]).nullable(),
    lon: longitude,
    lat: latitude,
    id,
    radiusM: z.number().min(25).max(400).nullable(),
    amount: z.number().min(0.02).max(0.5).nullable(),
    intensity: z.number().min(0.1).max(1).nullable(),
    offset,
    limit,
  }),
  planner_layout: z.strictObject({
    action: z.enum([
      "list",
      "add",
      "move",
      "remove",
      "reset_bin",
      "reset_layout",
      "pin",
      "unpin",
      "undo",
      "redo",
    ]),
    id,
    lon: longitude,
    lat: latitude,
    offset,
    limit,
  }),
  planner_prepare: z.strictObject({ offset, limit }),
  planner_generate: z.strictObject({}),
  planner_evaluate: z.strictObject({}),
  planner_diagnostics: z.strictObject({ cellId: id, offset, limit }),
  planner_priorities: z.strictObject({
    throughRank: z.int().min(0).max(150).nullable(),
    offset,
    limit,
  }),
  planner_select: z.strictObject({
    id,
    rank: z.int().min(1).max(150).nullable(),
  }),
};
export type PlannerToolName = keyof typeof plannerSchemas;
const descriptions: Record<PlannerToolName, string> = {
  planner_display:
    "Set or inspect the live planning map's observed/scenario demand view, heat opacity, display layers and basemap. Null fields preserve current preferences. rescaleHeat explicitly recomputes the visual scale. The mathematical plan and observations remain unchanged.",
  planner_inspect:
    "Read the live study area, sources, current planner settings, editor state, selected site and latest evaluated metrics. Pending or stale metrics are omitted.",
  planner_settings:
    "Update only requested live controls; supply null for every unchanged field. Expansion fixes mapped bins, relocation permits moves. Budget maximises coverage. Target seeks the fewest additional installations, then expenditure; it does not minimise cost independently. Network uses verified walking routes. removeTargetBudget clears the optional target cap. Costs in THB.",
  planner_demand:
    "Configure actual demand weights, model or bandwidth; null preserves an existing setting. A preset may be followed by explicit factor overrides. Or list ranked engine cells with observed proxy demand and hypothetical adjustment. Longitude/latitude are genuine model-cell centres.",
  planner_brush:
    "Configure the dashboard demand brush, apply one hypothetical add/reduce/erase dab at a verified point, remove a named adjustment, list marks or clear them. Coordinates must be from this study area. Existing observations are immutable. Unused fields are null.",
  planner_layout:
    "List current bins or reversibly edit the actual dashboard layout. Move/add requires a known inside-area coordinate. Pin/unpin existing IDs in movable mode. Undo/redo traverses layout and brush history. Do not invent coordinates or bin IDs.",
  planner_prepare:
    "Prepare screened candidates through the planning API and show the candidate map layer. Return a bounded page of genuine proposed sites and routing support. They require field verification.",
  planner_generate:
    "Run the live mathematical optimiser under current settings and apply the generated layout on the dashboard. Return the exact evaluation, stop reason and any target certificate. A heuristic shortfall is not a proof of infeasibility.",
  planner_evaluate:
    "Obtain the exact engine evaluation of the current supplied layout without moving, adding or removing a bin. Returns baseline, modelled coverage, feasibility, costs, inventory and data limitations.",
  planner_diagnostics:
    "Open coverage inspection for the current exact layout. Return upper bounds, gap causes and a bounded page of uncovered model cells. Optionally select a specific cell by ID. Budget and reachability assumptions are those of the current scenario.",
  planner_priorities:
    "Read ranked installations and relocations, marginal modelled coverage, cost, coordinated steps and observed evidence for the recommended bin type. throughRank sets the visible implementation phase and returns cumulative evaluated cost/coverage. A coordinated plan cannot be split at an arbitrary rank.",
  planner_select:
    "Highlight a current bin on the map by ID or evaluated installation rank. Return its placement, exact contribution, bin-type advice and counted supporting observations when available. Pass exactly one selector.",
};

export const plannerTools = (
  Object.keys(plannerSchemas) as PlannerToolName[]
).map((name) => {
  const { $schema: _draft, ...parameters } = z.toJSONSchema(
    plannerSchemas[name],
    { target: "draft-7" },
  );
  return { name, description: descriptions[name], parameters };
});
