import { z } from "zod";

const label = z.string().trim().min(1).max(80);
const id = z.string().min(1).max(160);
const variant = z.object({
  label,
  budgetTHB: z.number().min(0).max(1e9).multipleOf(0.01).nullable(),
  coverageRadiusM: z.number().int().min(25).max(1500).nullable(),
  distance: z.enum(["walking", "straight_line"]).nullable(),
  existingBins: z.enum(["keep_fixed", "allow_relocations"]).nullable(),
  targetCoveragePct: z.number().min(0).max(100).nullable(),
}).strict();

export const scenarioSchemas = {
  scenario_list: z.object({offset:z.number().int().min(0).max(100000).nullable()}).strict(),
  scenario_save: z.object({name:label}).strict(),
  scenario_restore: z.object({id}).strict(),
  scenario_delete: z.object({id,savedAt:z.string().min(1).max(60)}).strict(),
  scenario_overwrite: z.object({id,savedAt:z.string().min(1).max(60)}).strict(),
  scenario_run_comparison: z.object({variants:z.array(variant).min(2).max(3)}).strict(),
  scenario_compare_saved: z.object({ids:z.array(id).min(2).max(3)}).strict(),
  scenario_report: z.object({id,format:z.enum(["report","print_view","csv","legacy_csv","sources_csv"])}).strict(),
};

export type ComparisonVariant = z.infer<typeof variant>;
const descriptions: Record<keyof typeof scenarioSchemas,string> = {
  scenario_list:"List up to 5 saved CitySight plans (offset null for the first page) across areas with stable IDs, exact metrics and original snapshot identities. Use IDs for subsequent tools.",
  scenario_save:"Save the current exactly evaluated planner settings and layout under a new distinct name. Existing plans stay available.",
  scenario_restore:"Open a saved V2 plan in its matching current area and exact snapshot. Saves the current editor as a separate backup and re-evaluates the saved coordinates.",
  scenario_delete:"After explicit user confirmation, delete exactly one saved record from the matching active snapshot. Use its exact ID and savedAt revision returned by scenario_list. A different revision cannot be deleted by this request.",
  scenario_overwrite:"After explicit user confirmation, replace one saved V2 scenario with the active, exactly evaluated planner result from the same snapshot. Use the exact ID and savedAt revision. Preserve the original name and ID, and save a separate backup of its previous version.",
  scenario_run_comparison:"Generate, evaluate and save two or three labelled variants against the current area and common demand assumptions. Each null field inherits the current value. A non-null target sets the target objective; budgetTHB changes the active objective’s spending limit. The keep_fixed option fixes all originals; allow_relocations permits all originals to move. Returns actual results and opens the comparison dashboard. Use once per comparative request.",
  scenario_compare_saved:"Show two or three saved scenarios side-by-side, including across areas, with compatibility warnings. Compare their original saved metrics; use scenario_run_comparison for new settings.",
  scenario_report:"Select a saved plan and open its report. print_view opens its printable report, csv downloads the full versioned site schedule, legacy_csv is straight-line only and sources_csv downloads source metadata.",
};
export const scenarioTools = (Object.keys(scenarioSchemas) as (keyof typeof scenarioSchemas)[]).map(name=>{
  const { $schema: _, ...parameters } = z.toJSONSchema(scenarioSchemas[name],{target:"draft-7"});
  return { name,description:descriptions[name],parameters };
});
