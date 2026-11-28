import { compactFullUnion, reCover } from "./re-cover";
import { coveredMass, reaches, requiredMass, targetBounds, type TargetBounds } from "./target";
import type { Context } from "./context";
import type { LayoutBin, PlanningResponse } from "./contracts";
type Plan = Extract<PlanningResponse, { operation: "generate" }>["plan"];
interface Choice {
  at: number;
  b: LayoutBin;
  merit: number;
  delta: number;
  reserved: boolean;
  reusesBin: boolean;
}
function prefer(choice: Choice, best: Choice | undefined, target: boolean) {
  if (!best) return true;
  if (choice.reserved !== best.reserved) return choice.reserved;
  if (choice.reusesBin !== best.reusesBin) return choice.reusesBin;
  const tolerance = target
    ? Math.max(Math.abs(choice.merit), Math.abs(best.merit)) * 64 * Number.EPSILON
    : 1e-12;
  return choice.merit > best.merit + tolerance ||
    (Math.abs(choice.merit - best.merit) <= tolerance && choice.delta < best.delta);
}

function search(c: Context, memberships: (b: LayoutBin) => number[], allowMoves: boolean) {
  const p = c.scenario.policy,
    ideal = p.mode === "ideal",
    layout: LayoutBin[] = ideal ? [] : [...c.g.existing];
  const sep = c.scenario.minSeparationM ?? 20,
    budget = Math.round(p.budgetTHB * 100),
    price = Math.round(p.installationCostTHB * 100);
  const targetPct = c.scenario.targetCoveragePct;
  const required = targetPct === undefined ? null : requiredMass(c.model.scenarioTotal, targetPct);
  const cells = c.model.cells, counts = new Uint16Array(cells.length);
  const adjust = (b: LayoutBin, delta: number) => {
    for (const j of memberships(b)) counts[j] += delta;
  };
  const free = ideal
    ? c.g.existing.filter(
        (b) =>
          (c.g.placement(c.g.plane.project(b.coordinate))?.d ?? Infinity) <= 1,
      )
    : [];
  const sites: LayoutBin[] = [
    ...free,
    ...c.g.sites.map((s) => ({ coordinate: s.coordinate, id: s.id })),
  ];
  if (p.mode === "relocate")
    sites.push(...c.g.existing.filter((b) => p.movableBinIds.includes(b.id)));
  const allowed = (b: LayoutBin) =>
    c.scenario.distance.mode !== "walking" ||
    !!c.routes.snap(c.g.plane.project(b.coordinate));
  const countLimit = ideal ? p.totalBins : p.maxNewBins;
  const stepCap =
    allowMoves && p.mode === "relocate"
      ? p.maxNewBins + 2 * p.movableBinIds.length + 6
      : countLimit;
  let spent = 0,
    installed = 0,
    reason: Plan["stopReason"] = "constraints",
    serial = 0;
  let bounds: TargetBounds = { lowerBound: 0, impossible: false, upperBoundPct: null, certificate: null };
  if (c.routes.network.status === "unsupported") reason = "routing_unsupported";
  else {
    layout.forEach((b) => adjust(b, 1));
    if (required !== null && c.model.scenarioTotal > 0 && (p.mode !== "relocate" || allowMoves))
      bounds = targetBounds(c, counts, required, sites, memberships);
    for (let step = 0; step < stepCap; step++) {
      if (c.work.searchNearlySpent) { reason = "work_limit"; break; }
      const covered = required === null ? 0 : coveredMass(c, counts);
      if (required !== null && (c.model.scenarioTotal === 0 || reaches(covered, required))) break;
      const movable =
        allowMoves && p.mode === "relocate"
          ? layout
              .map((b, i) =>
                !b.existingBinId || p.movableBinIds.includes(b.existingBinId)
                  ? i
                  : -1,
              )
              .filter((i) => i >= 0)
          : [];
      let best: Choice | undefined;
      let zero = false, budgetBlocked = false, truncated = false;
      for (const at of [-1, ...movable]) {
        const old = layout[at];
        if (
          !old &&
          (layout.length >= 150 ||
            (ideal ? layout.length : installed) >= countLimit)
        )
          continue;
        let lost = 0;
        if (old) {
          adjust(old, -1);
          for (const j of memberships(old))
            if (!counts[j]) lost += cells[j].demand;
        }
        for (const s of sites) {
          if (c.work.searchNearlySpent) { truncated = true; break; }
          c.work.add("search");
          if (
            !c.inArea(s) || !allowed(s) ||
            (!ideal &&
              s.existingBinId &&
              old?.existingBinId !== s.existingBinId)
          )
            continue;
          const b: LayoutBin = old ? { ...old, coordinate: s.coordinate } : s;
          if (old && c.metric(b.coordinate, old.coordinate) <= 0.01) continue;
          const delta = c.cost(b) - (old ? c.cost(old) : 0);
          if (spent + delta > budget) { budgetBlocked = true; continue; }
          c.work.add("search", layout.length);
          if (
            layout.some(
              (l, i) => i !== at && c.metric(l.coordinate, b.coordinate) < sep,
            )
          )
            continue;
          const row = memberships(b);
          c.work.add("search", row.length);
          let gain = -lost;
          for (const j of row) if (!counts[j]) gain += cells[j].demand;
          const gainTolerance = required === null ? 1e-12 : 64 * Number.EPSILON * Math.max(0, lost);
          if (gain <= gainTolerance && !ideal) {
            zero = true;
            continue;
          }
          let reserved = true;
          if (ideal) {
            c.work.add("search", free.length * (layout.length + 1));
            const remainingFree = free.filter(
              (f) =>
                allowed(f) &&
                c.metric(f.coordinate, b.coordinate) >= sep &&
                layout.every(
                  (l) => c.metric(f.coordinate, l.coordinate) >= sep,
                ),
            ).length;
            reserved =
              spent +
                delta +
                Math.max(0, countLimit - layout.length - 1 - remainingFree) *
                  price <=
              budget;
          }
          const reusesBin = required !== null && !bounds.impossible && old !== undefined;
          const merit = required === null ? gain : Math.min(gain, required - covered);
          const choice = { at, b, merit, delta, reserved, reusesBin };
          if (prefer(choice, best, required !== null)) best = choice;
        }
        if (old) adjust(old, 1);
        if (truncated) break;
      }
      if (truncated) { reason = "work_limit"; break; }
      if (!best) {
        reason = !c.g.sites.length && !ideal ? "no_eligible_sites"
          : layout.length >= 150 || (!ideal && installed >= countLimit) ? "installation_limit"
          : budgetBlocked && budget - spent < price ? "budget_exhausted"
          : zero ? "no_marginal_gain" : "constraints";
        break;
      }
      const { at, b, delta } = best;
      if (at >= 0) {
        adjust(layout[at], -1);
        layout[at] = b;
      } else if (b.existingBinId) layout.push(b);
      else {
        let id: string;
        do {
          id = "new:" + ++serial;
        } while (c.originals.has(id));
        layout.push({ ...b, id });
        installed++;
      }
      adjust(b, 1);
      spent += delta;
      if (step+1 === stepCap) reason = !ideal && installed >= countLimit ? "installation_limit" : "step_limit";
    }
    if (required !== null && c.model.scenarioTotal > 0) {
      const attained = coveredMass(c, counts);
      const met = reaches(attained, required);
      const sufficient = (mass: number) => met ? reaches(mass, required) : mass >= attained;
      if (!met && !c.work.searchNearlySpent && layout.length > c.g.existing.length + 1) {
        const alternate = reCover(c, layout, counts, memberships);
        if (alternate) {
          layout.splice(0,layout.length,...alternate);
          counts.fill(0);
          layout.forEach(b => adjust(b,1));
        }
      }
      // Delete redundant new installations, then try returning charged relocations home.
      // Each accepted change monotonically reduces (installation count, expenditure).
      let changed: boolean;
      do {
        changed = false;
        for (let i = layout.length - 1; i >= 0; --i) {
          const b = layout[i];
          if (b.existingBinId) continue;
          adjust(b, -1);
          if (sufficient(coveredMass(c, counts))) {
            layout.splice(i, 1);
            changed = true;
          } else adjust(b, 1);
        }
        for (let i = 0; i < layout.length; ++i) {
          const b = layout[i], original = c.originals.get(b.existingBinId ?? "");
          if (!original || c.cost(b) === 0) continue;
          const invalid = layout.some((other, j) => j !== i && c.action(other) !== "retain"
            && c.metric(other.coordinate, original.coordinate) < sep);
          if (invalid) continue;
          adjust(b, -1);
          adjust(original, 1);
          if (sufficient(coveredMass(c, counts))) {
            layout[i] = original;
            changed = true;
          } else {
            adjust(original, -1);
            adjust(b, 1);
          }
        }
      } while (changed);
      if (!c.work.searchNearlySpent && (!met && bounds.certificate === "site_union" || targetPct === 100)) {
        const compact = compactFullUnion(c,layout,counts,memberships);
        if (compact) {
          bounds.fallbackMinimumCertified = !met && compact.proven;
          layout.splice(0, layout.length, ...compact.layout);
          counts.fill(0);
          layout.forEach(b => adjust(b, 1));
        }
      }
      if (met) reason = "target_reached";
      else if (!ideal && countLimit === 0 && reason === "constraints") reason = "installation_limit";
    } else if (required === null && ideal && layout.length === countLimit)
      reason = "target_reached";
  }
  const plan: Plan = {
    method: "Greedy marginal coverage heuristic",
    requestedTotal: ideal ? p.totalBins : null,
    achievedTotal: layout.length,
    stopReason: reason,
  };
  return { layout, plan, bounds, mass: required === null ? 0 : coveredMass(c, counts) };
}


// The relocation policy always permits retaining every bin. Check that feasible alternative
// so a costly early relocation cannot make the reported target solution worse than it.
export function generate(c: Context) {
  const cells = c.model.cells;
  const hits = new Map<string, number[]>();
  const memberships = (b: LayoutBin) => {
    const key = b.coordinate.join(",");
    let row = hits.get(key);
    if (!row) {
      row = [];
      c.distances(b, c.scenario.coverageRadiusM).forEach((d, i) => {
        if (d <= c.scenario.coverageRadiusM && cells[i].demand > 0)
          row!.push(i);
      });
      hits.set(key, row);
    }
    return row;
  };
  const primary = search(c, memberships, true);
  const target = c.scenario.targetCoveragePct;
  if (target === undefined || c.work.searchNearlySpent || c.scenario.policy.mode !== "relocate" ||
      !primary.layout.some(b => c.action(b) === "relocate")) return primary;
  const retained = search(c, memberships, false);
  const required = requiredMass(c.model.scenarioTotal, target);
  const met = reaches(primary.mass, required), fixedMet = reaches(retained.mass, required);
  const preference = (layout: LayoutBin[]) => {
    const installed = layout.filter(b => !b.existingBinId).length;
    const cost = layout.reduce((sum, b) => sum + c.cost(b), 0);
    return { installed, cost };
  };
  const a = preference(primary.layout), b = preference(retained.layout);
  const cheaper = b.installed < a.installed || (b.installed === a.installed && b.cost < a.cost);
  const preferRetained = met === fixedMet
    ? (met || primary.mass === retained.mass ? cheaper : retained.mass > primary.mass)
    : fixedMet;
  return preferRetained ? { ...retained, bounds: primary.bounds } : primary;
}
