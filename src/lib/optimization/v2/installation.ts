import type { ScreenedStreet } from "./geometry";
import type { Context } from "./context";
import type { LayoutEvaluation } from "./contracts";
import { adviceLookup, SITE_RADIUS_M, type SiteAdvice } from "./bin-advice";
import { distance } from "../spatial";

export interface InstallationStep {
  id: string;
  rank: number;
  marginalPP: number;
  gainedPP: number;
  lostPP: number;
  cumulativePct: number;
  costTHB: number;
  spentTHB: number;
  efficiency: number | null;
  coordinated: boolean;
  coordinationReason: string | null;
  advice: SiteAdvice;
}
export interface InstallationSchedule {
  baselinePct: number | null;
  steps: InstallationStep[];
  unavailable: string | null;
}
const unavailable = (reason: string): InstallationSchedule => ({
  baselinePct: null,
  steps: [],
  unavailable: reason,
});

/** Coverage memberships come from the two exact scores already computed for this layout. */
export function installationSchedule(
  c: Context,
  evaluation: LayoutEvaluation,
  members: number[][],
  origins: number[][],
  streets: ReadonlyMap<string, ScreenedStreet>,
): InstallationSchedule {
  if (!evaluation.feasible)
    return unavailable(
      "Resolve layout constraints before scheduling installations.",
    );
  if (evaluation.metrics.coveragePct === null)
    return unavailable(
      "Coverage is undefined for this demand surface or distance model.",
    );
  const pending = evaluation.layout.flatMap((bin, index) =>
    bin.action === "retain" ? [] : [{ bin, index }],
  );
  const proposedIds = new Set(pending.map(({ bin }) => bin.id));
  if (
    evaluation.issues.some(
      (issue) =>
        issue.code === "unroutable" &&
        issue.binIds.some((id) => proposedIds.has(id)),
    )
  )
    return unavailable(
      "A proposed site lacks an unambiguous walking connection. Move the site before scheduling.",
    );
  const total = c.model.scenarioTotal;
  const pct = (d: number) => (100 * d) / total;
  const start =
    c.scenario.policy.mode === "ideal"
      ? members.filter((_, i) => evaluation.layout[i].action === "retain")
      : origins;
  const counts = new Uint16Array(c.model.cells.length);
  for (const group of start) for (const i of group) counts[i]++;
  let covered = c.model.cells.reduce(
    (s, cell, i) => s + (counts[i] ? cell.demand : 0),
    0,
  );
  const baselinePct = pct(covered);
  if (!pending.length) return { baselinePct, steps: [], unavailable: null };
  const originalHits = new Map(c.g.existing.map((b, i) => [b.id, origins[i]]));
  const estimate = pending.reduce(
    (sum, { bin, index }) =>
      sum +
      members[index].length +
      (originalHits.get(bin.existingBinId ?? "")?.length ?? 0),
    0,
  );
  if (
    pending.length *
      (estimate +
        pending.length * pending.length +
        c.model.cells.length +
        c.dataset.features.length) >
    8_000_000
  )
    return unavailable(
      "Installation sequencing exceeds the work limit. Evaluate a smaller layout.",
    );
  const actions = pending
    .map(({ bin, index }) => {
      const before =
        bin.action === "relocate"
          ? (originalHits.get(bin.existingBinId!) ?? [])
          : [];
      const old = new Set(before),
        next = new Set(members[index]);
      return {
        bin,
        centre: c.g.plane.project(bin.coordinate),
        origin:
          bin.originalCoordinate && c.g.plane.project(bin.originalCoordinate),
        add: members[index].filter((i) => !old.has(i)),
        remove: before.filter((i) => !next.has(i)),
      };
    })
    .sort((a, b) => (a.bin.id < b.bin.id ? -1 : a.bin.id > b.bin.id ? 1 : 0));
  const advice = adviceLookup(c.dataset);
  const steps: InstallationStep[] = [];
  const mustVacate = new Set<string>();
  let spent = 0;
  while (actions.length) {
    const scores = actions.map((action) => {
      const gained = action.add.reduce(
        (s, i) => s + (counts[i] === 0 ? c.model.cells[i].demand : 0),
        0,
      );
      const lost = action.remove.reduce(
        (s, i) => s + (counts[i] === 1 ? c.model.cells[i].demand : 0),
        0,
      );
      const net = gained - lost,
        cost = action.bin.costTHB;
      const efficiency =
        cost > 0 ? net / cost : Math.sign(net) * Number.MAX_VALUE;
      const blockers = actions.filter(
        (other) =>
          other !== action &&
          other.origin &&
          distance(action.centre, other.origin) <
            (c.scenario.minSeparationM ?? 20),
      );
      return {
        action,
        gained,
        lost,
        net,
        efficiency,
        blocked: blockers.length > 0,
        blockers,
      };
    });
    // Stable ID order resolves exact ties. Prefer independently executable actions.
    scores.sort(
      (a, b) =>
        Number(mustVacate.has(b.action.bin.id)) -
          Number(mustVacate.has(a.action.bin.id)) ||
        Number(a.blocked) - Number(b.blocked) ||
        b.efficiency - a.efficiency ||
        b.net - a.net,
    );
    const { action, gained, lost, net, blocked, blockers } = scores[0];
    const coordinationReason = blocked
      ? "An occupied original site must be vacated in the same phase."
      : mustVacate.has(action.bin.id)
        ? "Move this bin together with the earlier action that needs its original site."
        : net < 0
          ? "Executing this step alone temporarily reduces modelled coverage."
          : null;
    mustVacate.delete(action.bin.id);
    for (const other of blockers) mustVacate.add(other.bin.id);
    for (const i of action.remove) counts[i]--;
    for (const i of action.add) counts[i]++;
    covered += net;
    spent += Math.round(action.bin.costTHB * 100);
    const highDemand =
      c.model.highDemandThreshold !== null &&
      c.model.cells.some(
        (cell, i) =>
          cell.demand > 0 &&
          cell.demand >= c.model.highDemandThreshold! &&
          distance(c.points[i], action.centre) <= SITE_RADIUS_M,
      );
    steps.push({
      id: action.bin.id,
      rank: steps.length + 1,
      gainedPP: pct(gained),
      lostPP: pct(lost),
      marginalPP: pct(net),
      cumulativePct: pct(covered),
      costTHB: action.bin.costTHB,
      spentTHB: spent / 100,
      efficiency: action.bin.costTHB
        ? (1000 * pct(net)) / action.bin.costTHB
        : null,
      coordinated: coordinationReason !== null,
      coordinationReason,
      advice: advice(
        action.bin.coordinate,
        highDemand,
        streets.get(action.bin.id),
      ),
    });
    actions.splice(actions.indexOf(action), 1);
  }
  if (Math.abs(pct(covered) - evaluation.metrics.coveragePct) > 1e-8)
    return unavailable(
      "Phase coverage could not be reconciled with the exact layout. Recheck retained site coordinates.",
    );
  return { baselinePct, steps, unavailable: null };
}
