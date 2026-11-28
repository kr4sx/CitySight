import { z } from "zod";
import { InputError, inside, limit } from "./spatial";
const num = z.number(),
  text = z.string(),
  id = text
    .min(1)
    .max(200)
    .refine((s) => s.trim().length > 0);
const coord = z.tuple([num.min(-180).max(180), num.min(-90).max(90)]);
const bbox = z
  .tuple([num, num, num, num])
  .refine(
    ([w, s, e, n]) =>
      w >= -180 &&
      s >= -90 &&
      e <= 180 &&
      n <= 90 &&
      w < e &&
      s < n &&
      e - w <= 0.050000000001 &&
      n - s <= 0.050000000001,
  );
const timestamp = z.iso.datetime({ offset: true });
function capped<T extends z.ZodType>(schema: T, max: number) {
  return z.array(schema).check((ctx) => {
    limit(ctx.value.length <= max, "array size");
  });
}
function unique(ids: string[]) {
  return new Set(ids).size === ids.length;
}
const feature = z.strictObject({
  id,
  kind: z.enum([
    "complaint",
    "bin",
    "market",
    "retail",
    "food",
    "transit",
    "other",
  ]),
  lon: num.min(-180).max(180),
  lat: num.min(-90).max(90),
  source: id,
  name: text.optional(),
  observedAt: text.optional(),
  complaintSubtype: z
    .enum([
      "missing_bin",
      "overflow",
      "litter",
      "damaged_bin",
      "illegal_dumping",
      "missed_collection",
      "unknown",
    ])
    .optional(),
  resolved: z.boolean().optional(),
  attributes: z
    .record(text, z.union([text, num, z.boolean(), z.null()]))
    .optional(),
});
const way = z
  .strictObject({
    binPlacement: z
      .enum(["excluded", "requires_field_verification"])
      .optional(),
    excludedPlacementNodes: capped(num.int().nonnegative(), 50000).optional(),
    id,
    coordinates: capped(coord, 50000).min(2),
    highway: text,
    walkable: z.boolean(),
    source: id,
  })
  .refine(
    (w) =>
      !w.excludedPlacementNodes ||
      (new Set(w.excludedPlacementNodes).size ===
        w.excludedPlacementNodes.length &&
        w.excludedPlacementNodes.every((i) => i < w.coordinates.length)),
  );
const source = z.strictObject({
  id,
  name: text,
  status: z.enum(["demo", "live", "cached", "unavailable"]),
  fetchedAt: timestamp.nullable(),
  upstreamTimestamp: timestamp.nullable().optional(),
  recordCount: num.int().nonnegative(),
  attribution: text,
  note: text.optional(),
});
export const datasetSchema = z
  .strictObject({
    schemaVersion: z.literal("1"),
    mode: z.enum(["demo", "real"]),
    areaLabel: text,
    bbox,
    generatedAt: timestamp,
    features: capped(feature, 10000),
    ways: capped(way, 3000),
    sources: capped(source, 64),
    warnings: z.array(text),
  })
  .refine((d) => {
    limit(
      d.ways.reduce((a, w) => a + w.coordinates.length, 0) <= 50000,
      "vertices",
    );
    const ids = new Set(d.sources.map((s) => s.id));
    return (
      ids.size === d.sources.length &&
      unique(d.features.map((f) => f.id)) &&
      unique(d.ways.map((w) => w.id)) &&
      d.sources.every(
        (s) =>
          s.status === "unavailable" ||
          (s.status === "demo") === (d.mode === "demo"),
      ) &&
      d.features.every(
        (f) => ids.has(f.source) && inside([f.lon, f.lat], d.bbox),
      ) &&
      d.ways.every((w) => ids.has(w.source))
    );
  });
export const classic = z.strictObject({
  dataset: datasetSchema,
  settings: z.strictObject({
    budgetTHB: num.nonnegative(),
    costPerBinTHB: num.positive(),
    coverageRadiusM: num.positive(),
    maxNewBins: num.int().nonnegative(),
  }),
});
const weight = num.nonnegative();
const surface = z.strictObject({
  method: z.enum(["grid", "gaussian"]).optional(),
  bandwidthM: num.min(15).max(300).optional(),
  preset: z
    .enum([
      "balanced",
      "custom",
      "commercial",
      "complaint_driven",
      "transit_focused",
    ])
    .optional(),
  weights: z
    .strictObject({
      complaint: weight,
      market: weight,
      retail: weight,
      transit: weight,
      food: weight,
    })
    .optional(),
  adjustments: capped(
    z.strictObject({
      center: coord,
      intensity: num.min(-1).max(1),
      radiusM: num.min(15).max(500),
    }),
    32,
  ).optional(),
});
const money = num
  .min(0)
  .max(1e9)
  .refine((v) => Math.round(v * 100) / 100 === v);
const costs = {
  budgetTHB: money,
  installationCostTHB: money.refine((v) => v >= 0.01),
};
const count = num
  .int()
  .nonnegative()
  .refine((v) => {
    limit(v <= 150, "bin count");
    return true;
  });
const policy = z.discriminatedUnion("mode", [
  z.strictObject({ ...costs, mode: z.literal("add"), maxNewBins: count }),
  z.strictObject({
    ...costs,
    mode: z.literal("relocate"),
    maxNewBins: count,
    relocationCostTHB: money,
    movableBinIds: capped(id, 150).refine(unique),
  }),
  z.strictObject({ ...costs, mode: z.literal("ideal"), totalBins: count }),
]);
const scenario = z.strictObject({
  targetCoveragePct: num.min(0).max(100).optional(),
  coverageDiagnostics: z.boolean().optional(),
  installationPriorities: z.boolean().optional(),
  surface: surface.optional(),
  distance: z.discriminatedUnion("mode", [
    z.strictObject({ mode: z.literal("straight_line") }),
    z.strictObject({
      mode: z.literal("walking"),
      profile: z.enum(["pedestrian", "wheelchair"]).optional(),
      maxSnapM: num.min(1).max(60).optional(),
    }),
  ]),
  policy,
  coverageRadiusM: num.min(1).max(1500),
  minSeparationM: num.min(20).max(200).optional(),
});
const topology = capped(
  z.strictObject({
    wayId: id,
    nodeIds: capped(id, 50000),
    pedestrianAccess: z.enum(["allowed", "restricted", "unknown"]).optional(),
    structure: z.enum(["at_grade", "bridge", "tunnel", "unknown"]).optional(),
    wheelchair: z.enum(["yes", "limited", "no", "unknown"]).optional(),
    sidewalk: z.enum(["yes", "no", "unknown"]).optional(),
  }),
  3000,
);
const base = {
  version: z.literal("2"),
  dataset: datasetSchema,
  topology: topology.optional(),
};
const layout = capped(
  z.strictObject({ id, coordinate: coord, existingBinId: id.optional() }),
  150,
);
export const planning = z
  .discriminatedUnion("operation", [
    z.strictObject({
      ...base,
      operation: z.literal("demand"),
      surface: surface.optional(),
    }),
    z.strictObject({ ...base, operation: z.literal("prepare"), scenario }),
    z.strictObject({ ...base, operation: z.literal("generate"), scenario }),
    z.strictObject({
      ...base,
      operation: z.literal("evaluate"),
      scenario,
      layout,
    }),
    z.strictObject({
      ...base,
      operation: z.literal("compare"),
      scenario,
      alternatives: capped(
        z.strictObject({ id, layout, scenario: scenario.optional() }),
        4,
      ).min(2),
    }),
  ])
  .refine((r) => {
    const ways = new Map(r.dataset.ways.map((w) => [w.id, w]));
    if (
      r.topology &&
      (!unique(r.topology.map((t) => t.wayId)) ||
        r.topology.some(
          (t) => ways.get(t.wayId)?.coordinates.length !== t.nodeIds.length,
        ))
    )
      return false;
    const validSurface = (o: z.infer<typeof surface> | undefined) =>
      o?.adjustments?.every((b) => inside(b.center, r.dataset.bbox)) ?? true;
    if (r.operation === "demand") return validSurface(r.surface);
    const bins = new Set(
      r.dataset.features.filter((f) => f.kind === "bin").map((f) => f.id),
    );
    limit(bins.size <= 150, "inventory");
    const validScenario = (s: z.infer<typeof scenario>) =>
      validSurface(s.surface) &&
      (s.targetCoveragePct === undefined || s.policy.mode !== "ideal") &&
      (s.policy.mode !== "relocate" ||
        s.policy.movableBinIds.every((i) => bins.has(i)));
    const validLayout = (l: z.infer<typeof layout>) => {
      const refs = l.flatMap((b) => (b.existingBinId ? [b.existingBinId] : []));
      return (
        unique(l.map((b) => b.id)) &&
        unique(refs) &&
        refs.every((i) => bins.has(i))
      );
    };
    return (
      validScenario(r.scenario) &&
      (r.operation !== "evaluate" || validLayout(r.layout)) &&
      (r.operation !== "compare" ||
        (unique(r.alternatives.map((a) => a.id)) &&
          r.alternatives.every(
            (a) =>
              validLayout(a.layout) &&
              (!a.scenario || validScenario(a.scenario)),
          )))
    );
  });
export async function handle<T, R>(
  req: Request,
  schema: z.ZodType<T>,
  run: (input: T) => R,
  preprocess?: (value: unknown) => Promise<unknown>,
) {
  try {
    const max = 2 * 1024 * 1024;
    limit(Number(req.headers.get("content-length")) <= max, "body");
    const reader = req.body?.getReader();
    if (!reader) throw new InputError("Missing request body");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        throw new InputError("Body too large", 413);
      }
      chunks.push(value);
    }
    let value: unknown;
    try {
      value = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
      );
    } catch {
      throw new InputError("Invalid JSON or UTF-8");
    }
    const parsed = schema.safeParse(preprocess ? await preprocess(value) : value);
    if (!parsed.success)
      throw new InputError(
        "Invalid request at " + parsed.error.issues[0].path.join("."),
      );
    return Response.json(run(parsed.data), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof InputError ? e.message : "Calculation failed" },
      { status: e instanceof InputError ? e.status : 500 },
    );
  }
}
