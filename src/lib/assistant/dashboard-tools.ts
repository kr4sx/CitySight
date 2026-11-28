import { z } from "zod";

const id = z.string().min(1).max(200);
const layer = z.enum(["complaint","food","bin","retail","market","transit","streets","coverage"]);
export const dashboardSchemas = {
  area_overview: z.strictObject({}),
  area_review_reset: z.strictObject({}),
  map_inspect: z.strictObject({}),
  map_display: z.strictObject({
    layer: layer.nullable(), visible: z.boolean().nullable(), appearance: z.enum(["light","dark","focus"]).nullable(),
    heat: z.boolean().nullable(), opacity: z.number().min(0.2).max(1).nullable(),
    method: z.enum(["kde","grid"]).nullable(), bandwidthM: z.number().min(15).max(300).nullable(),
  }),
  map_find: z.strictObject({kind:z.enum(["complaint","food","bin","retail","market","transit","hotspot"]), skip:z.int().min(0).max(20000), limit:z.int().min(1).max(15)}),
  map_select: z.strictObject({kind:z.enum(["feature","cell"]),id}),
  map_camera: z.strictObject({action:z.enum(["fit_area","zoom_in","zoom_out","locate_feature"]),id:id.nullable()}),
  classic_settings: z.strictObject({budgetTHB:z.number().min(0).max(100000000).nullable(),costPerBinTHB:z.number().positive().max(10000000).nullable(),coverageRadiusM:z.number().min(25).max(1000).nullable(),maxNewBins:z.int().min(0).max(500).nullable(),showCoverage:z.boolean().nullable()}),
  classic_generate:z.strictObject({}),
  classic_save:z.strictObject({name:z.string().trim().min(1).max(80)}),
};
const descriptions: Record<keyof typeof dashboardSchemas,string> = {
  area_overview:"Read the current Overview indicators, genuine observations and source gaps, unresolved complaints, demand concentration and baseline modelled service.",
  area_review_reset:"Open the dashboard's own device workspace reset dialog only on an explicit request. The user must confirm in that dialog to delete local plans, scenarios and preferences. Opening it does not reset anything.",
  map_inspect:"Read live Analysis display, source counts, selected observation or cell and displayed heatmap status.",
  map_display:"Modify Analysis map layers or heatmap styling. Null preserves current settings. Layer and visible must both be set to change a layer.",
  map_find:"Find real study-area observations by kind or ranked modelled heatmap hotspots. Use returned IDs in map_select or map_camera.",
  map_select:"Select a genuine observation or heatmap cell in Analysis using its returned ID and open its actual inspector.",
  map_camera:"Fit current study area, zoom, or centre Analysis on an existing feature ID.",
  classic_settings:"Change the legacy V1 planner settings and catchment display. Null keeps the current value. V2 is preferred for normal planning.",
  classic_generate:"Run the classic straight-line V1 engine with the displayed settings. Return actual cost, coverage, and a page of ranked sites.",
  classic_save:"Save the last current classic result to a new unique local scenario, with a user-supplied label.",
};
export const dashboardTools = (Object.keys(dashboardSchemas) as (keyof typeof dashboardSchemas)[]).map(name => {
  const { $schema, ...parameters } = z.toJSONSchema(dashboardSchemas[name], {target:"draft-7"});
  return { name, description: descriptions[name], parameters };
});
