import { z } from "zod";
import type { SavedScenario } from "./scenarios";
import { validStudyBox } from "@/lib/study-area";

export const areaBox = z.tuple([z.number(), z.number(), z.number(), z.number()]).refine(validStudyBox);
export const classicSettings = z.object({
  budgetTHB: z.number().min(0).max(1e9), costPerBinTHB: z.number().positive().max(1e9),
  coverageRadiusM: z.number().positive().max(1500), maxNewBins: z.number().int().min(0).max(150),
});
const strings = z.array(z.string());
const numberOrNull = z.number().nullable();
const money = z.number().min(0).max(1e9);
const weights = z.object({ complaint: z.number().nonnegative(), food: z.number().nonnegative(), market: z.number().nonnegative(), transit: z.number().nonnegative(), retail: z.number().nonnegative() });
export const editorSettings = z.object({
  mode: z.enum(["expansion", "relocation"]), objective: z.enum(["target", "budget"]).optional(),
  targetCoveragePct: z.number().min(0).max(100).optional(), targetBudgetTHB: money.nullable().optional(),
  budgetTHB: money.nullable(), installCostTHB: money.positive(), relocationCostTHB: money,
  maxNewBins: z.number().int().min(0).max(150), totalBins: z.number().int().min(0).max(150).nullable(), fixedBinIds: strings.max(150),
  minSeparationM: z.number().min(20).max(200).optional(),
  coverageRadiusM: z.number().min(1).max(1500), distanceMode: z.enum(["euclidean","network"]), accessibility: z.enum(["any","step_free"]),
  demand: z.object({ weights, method: z.enum(["grid","kde"]), bandwidthM: z.number().min(15).max(300).nullable(),
    adjustments: z.array(z.object({ id: z.string(), lon: z.number(), lat: z.number(), radiusM: z.number().min(15).max(500), delta: z.number().min(-5).max(5), profile: z.enum(["gaussian","flat"]) })).max(32) }),
});
const bin = z.object({ id: z.string().min(1), kind: z.enum(["existing","new"]), lon: z.number(), lat: z.number(), existingBinId: z.string().optional(), manual: z.boolean().optional() });
export const editorDraft = z.object({ model: z.string(), snapshotId: z.string(), settings: editorSettings, layout: z.array(bin).max(150),
  recommended: z.array(bin).max(150).nullable(), nextNewId: z.number().int().positive() });

// The detailed layout is historical report data; validate every field used for display before exposing a saved entry.
const stamp = z.object({
  mode: z.literal("real"), bbox: areaBox, areaLabel: z.string(), generatedAt: z.string(),
  fixture: z.boolean(), warnings: strings,
  sources: z.array(z.object({ id: z.string(), name: z.string(), attribution: z.string(), status: z.string(), recordCount: z.number(), fetchedAt: z.string().nullable() })),
});
const count = z.number().int().nonnegative();
const savedStep = z.object({
  id:z.string(), rank:count.min(1), costTHB:money, spentTHB:money,
  gainedPP:z.number(), lostPP:z.number(), marginalPP:z.number(), cumulativePct:z.number(),
  efficiency:numberOrNull, coordinated:z.boolean(), coordinationReason:z.string().nullable().optional(),
  advice:z.object({
    street:z.object({wayId:z.string(),highway:z.string()}).optional(),
    type:z.enum(["standard","capacity","dual","food","enclosed"]), reason:z.string(), highDemand:z.boolean(),
    evidence:z.enum(["Multiple supporting indicators","Limited supporting indicators","Insufficient specialised evidence"]),
    counts:z.object({food:count,retail:count,market:count,transit:count,bin:count,complaint:count,overflow:count}), unavailableSources:strings,
  }),
});
const report = z.object({
  rows: z.array(z.object({ installation:savedStep.optional(), id: z.string(), reasons: strings, lat: z.number(), lon: z.number(), originalLat: numberOrNull, originalLon: numberOrNull, action: z.enum(["install","retain","relocate"]) })),
  metrics: z.record(z.string(), z.union([z.number(),z.boolean(),z.null()])),
});
const scenario = z.object({ kind: z.enum(["v1","v2"]), id: z.string(), name: z.string(), savedAt: z.string(),
  dataset: stamp, report, warnings: strings, settings: z.record(z.string(),z.unknown()), modelVersion: z.string(),
  coverageRadiusM: z.number(), planningMode: z.enum(["classic","expansion","relocation","ideal"]), distanceMode: z.enum(["straight_line","walking"]),
  demand: z.object({ method:z.string(), bandwidthM:numberOrNull, weights: weights.nullable(), adjustments: z.number() }),
});
export function validScenario(input: unknown): input is SavedScenario {
  return scenario.safeParse(input).success;
}
