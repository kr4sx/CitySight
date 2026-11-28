import type { Context } from "./context";
import type { LayoutBin, PlanningResponse } from "./contracts";
type Plan = Extract<PlanningResponse, { operation: "generate" }>["plan"];
export function generate(c: Context) {
  const p = c.scenario.policy,
    ideal = p.mode === "ideal",
    layout: LayoutBin[] = ideal ? [] : [...c.g.existing];
  const sep = c.scenario.minSeparationM ?? 20,
    budget = Math.round(p.budgetTHB * 100),
    price = Math.round(p.installationCostTHB * 100);
  const cells = c.model.cells,
    counts = new Uint16Array(cells.length),
    hits = new Map<string, number[]>();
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
    p.mode === "relocate"
      ? p.maxNewBins + 2 * p.movableBinIds.length + 6
      : countLimit;
  let spent = 0,
    installed = 0,
    reason: Plan["stopReason"] = "constraints",
    serial = 0;
  if (c.routes.network.status === "unsupported") reason = "routing_unsupported";
  else {
    layout.forEach((b) => adjust(b, 1));
    for (let step = 0; step < stepCap; step++) {
      const movable =
        p.mode === "relocate"
          ? layout
              .map((b, i) =>
                !b.existingBinId || p.movableBinIds.includes(b.existingBinId)
                  ? i
                  : -1,
              )
              .filter((i) => i >= 0)
          : [];
      let best:
          | {
              at: number;
              b: LayoutBin;
              gain: number;
              delta: number;
              reserved: boolean;
            }
          | undefined,
        zero = false;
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
          c.work.add("search");
          if (
            !allowed(s) ||
            (!ideal &&
              s.existingBinId &&
              old?.existingBinId !== s.existingBinId)
          )
            continue;
          const b: LayoutBin = old ? { ...old, coordinate: s.coordinate } : s;
          if (old && c.metric(b.coordinate, old.coordinate) <= 0.01) continue;
          const delta = c.cost(b) - (old ? c.cost(old) : 0);
          if (spent + delta > budget) continue;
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
          if (gain <= 1e-12 && !ideal) {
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
          if (
            !best ||
            (reserved && !best.reserved) ||
            (reserved === best.reserved &&
              (gain > best.gain + 1e-12 ||
                (Math.abs(gain - best.gain) <= 1e-12 && delta < best.delta)))
          )
            best = { at, b, gain, delta, reserved };
        }
        if (old) adjust(old, 1);
      }
      if (!best) {
        reason = zero ? "no_marginal_gain" : "constraints";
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
    }
    if ((ideal ? layout.length : installed) === countLimit)
      reason = "target_reached";
  }
  const plan: Plan = {
    method: "Greedy marginal coverage heuristic",
    requestedTotal: ideal ? p.totalBins : null,
    achievedTotal: layout.length,
    stopReason: reason,
  };
  return { layout, plan };
}
