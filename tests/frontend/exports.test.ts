import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { csvField, LEGACY_HEADER, legacyCsv, toCsv, v2Csv } from "../../src/components/lib/csv";
import { formatPP, formatPct, formatTHB, formatMetres, UNAVAILABLE } from "../../src/components/lib/format";
import { comparabilityIssues, costPerPP, type SavedScenario } from "../../src/components/state/scenarios";
import { eraseAlong, makeDabs, sampleStroke, dabPeak, DEFAULT_BRUSH } from "../../src/components/planner/brush";
import { haversineM } from "../../src/components/map/geo";
import { compactV1 } from "../../src/components/lib/v1";
import { hasPlacementExclusions } from "../../src/components/lib/releaseGates";
import { fixtureDataset } from "./fixture/dataset";

test("CSV is UTF-8 with BOM, CRLF and escaped fields", () => {
  const csv = toCsv([["a", "b,c", 'say "hi"', "line\nbreak", null, 1.5]]);
  assert.ok(csv.startsWith("﻿"));
  assert.ok(csv.endsWith("\r\n"));
  assert.equal(csv.slice(1), 'a,"b,c","say ""hi""","line\nbreak",,1.5\r\n');
  assert.equal(csvField(" padded"), '" padded"');
});

test("legacy CSV keeps the exact historical header; v2 CSV names the distance method", () => {
  const rec = { rank: 1, id: "site:1", lat: 13.7441234567, lon: 100.5321234567, costTHB: 7500, marginalDemandCovered: 0.123456, siteStatus: "requires_field_verification", reasons: ["Covers demand", "near market"] };
  const legacy = legacyCsv([rec], 150).slice(1).split("\r\n");
  assert.equal(legacy[0], LEGACY_HEADER.join(","));
  assert.equal(legacy[1], '1,site:1,13.744123,100.532123,7500,0.1235,requires_field_verification,150,Covers demand; near market');
  const walk = v2Csv([{ ...rec, action: "install", coveredDemand: 0.2, exclusiveDemand: 0.05 }], "walking", 150, "real").slice(1).split("\r\n");
  assert.ok(walk[0].includes("distance_method"));
  assert.ok(walk[1].includes(",walking,150,real,"));
});

test("formatting distinguishes percentages, percentage points and unavailable values", () => {
  assert.equal(formatPct(42.123), "42.1%");
  assert.equal(formatPP(3.25), "+3.3 pp");
  assert.equal(formatPP(-1), "-1.0 pp");
  assert.equal(formatPP(null), UNAVAILABLE);
  assert.equal(formatMetres(null), UNAVAILABLE);
  assert.equal(formatMetres(1234), "1.23 km");
  assert.match(formatTHB(150000), /฿150,000/);
});

const base = (over: Partial<SavedScenario>): SavedScenario =>
  ({
    kind: "v1", id: "a", name: "A", savedAt: "", planningMode: "classic", distanceMode: "straight_line", coverageRadiusM: 150, manuallyModified: false, modelVersion: "1", warnings: [],
    dataset: { mode: "real", generatedAt: "t1", areaLabel: "", bbox: [0, 0, 1, 1], sources: [], warnings: [], fixture: false },
    demand: { method: "grid", bandwidthM: null, weights: { complaint: 0.4, food: 0.25, market: 0.15, retail: 0.1, transit: 0.1 }, adjustments: 0, observedTotal: null, scenarioTotal: null },
    report: { rows: [], metrics: { existingMappedBins: 5, newInstallations: 8, relocations: 0, totalBins: 13, totalCostTHB: 60000, budgetTHB: 60000, baselineCoveragePct: 20, proposedCoveragePct: 70, coverageImprovementPP: 50, baselineMeanDistanceM: 300, proposedMeanDistanceM: 140, reachableDemandPct: null, baselineUncoveredHighDemandCells: 30, proposedUncoveredHighDemandCells: 5, feasible: null } },
    settings: { budgetTHB: 60000, costPerBinTHB: 7500, coverageRadiusM: 150, maxNewBins: 8 },
    ...over,
  }) as SavedScenario;

test("comparability warnings flag mixed data, radius, distance, demand and edits", () => {
  const a = base({});
  assert.deepEqual(comparabilityIssues(a, base({ id: "b" })), []);
  const b = base({ id: "b", coverageRadiusM: 200, distanceMode: "walking", manuallyModified: true, dataset: { ...a.dataset, mode: "demo" } });
  const issues = comparabilityIssues(a, b).join(" ");
  for (const k of ["Real and demonstration", "radius", "Distance method", "edited"]) assert.ok(issues.includes(k), k);
  assert.ok(comparabilityIssues(a, base({ id: "c", demand: { ...a.demand, adjustments: 2 } })).some((x) => x.includes("adjustments")));
});

test("cost per percentage point is defined only for positive gain", () => {
  assert.equal(costPerPP(base({}).report.metrics), 1200);
  assert.equal(costPerPP({ ...base({}).report.metrics, coverageImprovementPP: 0 }), null);
  assert.equal(costPerPP({ ...base({}).report.metrics, coverageImprovementPP: null }), null);
});

test("brush strokes sample every half radius, respect the 32 cap and use observed-scale peaks", () => {
  const path: [number, number][] = [[100.53, 13.744], [100.536, 13.744]];
  const pts = sampleStroke(path, 120);
  for (let i = 1; i < pts.length; i++) assert.ok(Math.abs(haversineM(pts[i - 1], pts[i]) - 60) < 0.5);
  assert.equal(dabPeak(DEFAULT_BRUSH, "add"), 0.06);
  assert.equal(dabPeak(DEFAULT_BRUSH, "reduce"), -0.06);
  const { dabs, truncated } = makeDabs(pts, DEFAULT_BRUSH, "add", 30);
  assert.equal(dabs.length, 2);
  assert.equal(truncated, true);
  assert.ok(dabs.every((d) => d.delta === 0.06 && Number.isInteger(d.lon * 1e6 + 1e-7 - ((d.lon * 1e6 + 1e-7) % 1))));
  const kept = eraseAlong(dabs, [[dabs[0].lon, dabs[0].lat]], 10);
  assert.equal(kept.length, 1);
});

test("classic compaction rounds V1 only and drops display-only fields", () => {
  const { dataset } = fixtureDataset();
  const c = compactV1({ ...dataset, features: [{ ...dataset.features[0], lon: 100.5301234567, name: "x", attributes: { a: 1 } }] });
  assert.equal(c.features[0].lon, 100.530123);
  assert.equal(c.features[0].name, undefined);
  assert.equal(c.features[0].attributes, undefined);
});

test("placement-exclusion evidence is detected for the release gate", () => {
  assert.equal(hasPlacementExclusions([{}]), false);
  assert.equal(hasPlacementExclusions([{ binPlacement: "excluded" }]), true);
  assert.equal(hasPlacementExclusions([{ binPlacement: "requires_field_verification", excludedPlacementNodes: [2] }]), true);
});

test("vendored MapLibre worker is byte-identical to the installed package", () => {
  const pkg = JSON.parse(readFileSync("node_modules/maplibre-gl/package.json", "utf8")) as { version: string };
  const vendored = readFileSync(`public/vendor/maplibre-gl-worker-${pkg.version}.mjs`);
  assert.ok(vendored.equals(readFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs")));
});

test("CSV preserves numeric coordinates and renders externally supplied formula-like labels as text",()=>{
  assert.equal(csvField("=site"), "'=site");
  assert.equal(csvField("-0.125"), "-0.125");
  assert.equal(csvField(-3.5), "-3.5");
});
